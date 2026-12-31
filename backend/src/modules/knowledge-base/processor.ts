import { randomUUID } from 'node:crypto';
import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';
import { z } from 'zod';
export class InvalidContent extends Error {}
export async function call<T>(
  path: 'availability' | 'investigate' | 'index' | 'search' | 'remove',
  body: object,
  schema: z.ZodType<T>,
): Promise<T> {
  const correlation = randomUUID();
  try {
    if (!env.KNOWLEDGE_SECRET) throw Error();
    const response = await fetch(new URL('/' + path, env.KNOWLEDGE_URL), {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + env.KNOWLEDGE_SECRET,
        'content-type': 'application/json',
        'x-request-id': correlation,
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(
        path === 'investigate' ? 95000 : path === 'index' ? 65000 : 10000,
      ),
    });
    if (!response.body || response.headers.get('x-request-id') !== correlation) {
      await response.body?.cancel();
      throw Error();
    }
    const reader = response.body.getReader();
    const parts: Buffer[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 3000000) {
        await reader.cancel();
        throw Error();
      }
      parts.push(Buffer.from(value));
    }
    const data = JSON.parse(Buffer.concat(parts).toString());
    if (response.status === 422 && data.error === 'UNSUPPORTED_CONTENT') throw new InvalidContent();
    if (!response.ok) throw Error();
    // Refuse oversized remote collections before recursive schema validation.
    if (path === 'index' && Array.isArray(data?.chunks) && data.chunks.length > 256) throw Error();
    if (path === 'search' && Array.isArray(data) && data.length > 30) throw Error();
    if (path === 'investigate') {
      const report = data?.report;
      if (
        size > 64000 ||
        [report?.hypotheses, report?.recommendations].some((a) => Array.isArray(a) && a.length > 3)
      )
        throw Error();
      for (const entry of [...(report?.hypotheses ?? []), ...(report?.recommendations ?? [])])
        if ([entry?.support, entry?.contrary].some((a) => Array.isArray(a) && a.length > 6))
          throw Error();
      if (Array.isArray(report?.observations) && report.observations.length > 6) throw Error();
    }
    return schema.parse(data);
  } catch (error) {
    if (error instanceof InvalidContent) throw error;
    console.warn({ event: 'knowledge.unavailable', correlation });
    throw new AppError('Knowledge service temporarily unavailable', 503, 'PROCESSOR_UNAVAILABLE');
  }
}
