import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { objectStore } from './objectStore';
const store = objectStore({
  endpoint: 'http://127.0.0.1:1',
  region: 'us-east-1',
  bucket: 'fixture',
  accessKeyId: 'test',
  secretAccessKey: 'fixture',
});
it('rejects paths before S3 dispatch and sanitizes errors', async () => {
  for (const id of ['../other', 'https://example.invalid', 'customer/file.pdf']) {
    await expect(store.get(id)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
      message: 'Private storage unavailable',
    });
  }
});
it('limits object size before upload', async () => {
  await expect(store.put(randomUUID(), Buffer.alloc(2097153))).rejects.toMatchObject({
    statusCode: 413,
  });
});
