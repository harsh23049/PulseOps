import { Readable } from 'node:stream';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import { z } from 'zod';
import { AppError } from '../../utils/AppError';

const limit = 2 * 1024 * 1024;
export function objectStore(config: {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}) {
  const { endpoint, region, bucket: Bucket, accessKeyId, secretAccessKey } = config;
  const client = new S3Client({
    endpoint,
    region,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    maxAttempts: 3,
    followRegionRedirects: false,
    requestHandler: { connectionTimeout: 2000, requestTimeout: 10000, throwOnRequestTimeout: true },
  });
  const key = (id: string) => ({ Bucket, Key: 'documents/' + z.string().uuid().parse(id) });
  async function bounded<T>(operation: (signal: AbortSignal) => Promise<T>) {
    try {
      return await operation(AbortSignal.timeout(15000));
    } catch {
      throw new AppError('Private storage unavailable', 503, 'STORAGE_UNAVAILABLE');
    }
  }
  return {
    async ready() {
      await bounded((signal) =>
        client.send(new HeadBucketCommand({ Bucket }), { abortSignal: signal }),
      );
    },
    async put(id: string, Body: Buffer) {
      if (Body.length > limit) throw new AppError('File exceeds 2 MiB', 413, 'UPLOAD_INVALID');
      await bounded((signal) =>
        client.send(new PutObjectCommand({ ...key(id), Body, IfNoneMatch: '*' }), {
          abortSignal: signal,
        }),
      );
    },
    get(id: string) {
      return bounded(async (signal) => {
        const { Body, ContentLength } = await client.send(new GetObjectCommand(key(id)), {
          abortSignal: signal,
        });
        if (!(Body instanceof Readable)) throw Error();
        const chunks: Buffer[] = [];
        let size = 0;
        try {
          if (!ContentLength || ContentLength > limit) throw Error();
          for await (const chunk of Body) {
            size += chunk.length;
            if (size > limit) throw Error();
            chunks.push(chunk);
          }
          if (size !== ContentLength) throw Error();
          return Buffer.concat(chunks, size);
        } finally {
          Body.destroy();
        }
      });
    },
    async remove(id: string) {
      await bounded((signal) =>
        client.send(new DeleteObjectCommand(key(id)), { abortSignal: signal }),
      );
    },
    // Durable processing jobs reconcile archived documents. Never sweep an entire remote bucket.
    async sweep() {
      await this.ready();
    },
  };
}
