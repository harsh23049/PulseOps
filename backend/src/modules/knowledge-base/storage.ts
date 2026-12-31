import { objectStore } from './objectStore';
import { mkdir, writeFile, readFile, rm, opendir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../infrastructure/database/prisma';
const root = resolve(env.KNOWLEDGE_STORAGE, env.NODE_ENV);
const key = z.string().uuid();
const path = (id: string) => join(root, key.parse(id));
interface Storage {
  put(id: string, bytes: Buffer): Promise<void>;
  get(id: string): Promise<Buffer>;
  remove(id: string): Promise<void>;
  sweep(): Promise<void>;
}
const local: Storage = {
  async put(id, data) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writeFile(path(id), data, { flag: 'wx', mode: 0o600 });
  },
  get: (id) => readFile(path(id)),
  remove: (id) => rm(path(id), { force: true }),
  async sweep() {
    await mkdir(root, { recursive: true, mode: 0o700 });
    for await (const entry of await opendir(root)) {
      if (!entry.isFile() || !key.safeParse(entry.name).success) continue;
      if ((await stat(path(entry.name))).mtimeMs > Date.now() - 3600000) continue;
      if (
        !(await prisma.knowledgeDocument.findUnique({
          where: { storageKey: entry.name },
          select: { id: true },
        }))
      )
        await storage.remove(entry.name);
    }
  },
};

export const remote = env.S3_ENDPOINT
  ? objectStore({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET!,
      accessKeyId: env.S3_ACCESS_KEY!,
      secretAccessKey: env.S3_SECRET_KEY!,
    })
  : undefined;
export const storage: Storage = remote ?? local;
