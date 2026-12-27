import request from 'supertest';
import { expect, it, vi, afterEach } from 'vitest';
import * as database from './infrastructure/database/prisma';
import { createApp } from './app';

afterEach(() => {
  vi.restoreAllMocks();
});
it('keeps liveness independent and reports database failure without details', async () => {
  const probe = vi.spyOn(database, 'checkDatabaseConnection').mockResolvedValue(false);
  const app = createApp();
  await request(app).get('/api/v1/health/live').expect(200);
  expect(probe).not.toHaveBeenCalled();
  for (const path of ['/api/v1/health', '/api/v1/health/ready']) {
    const res = await request(app).get(path).expect(503);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'NOT_READY', message: 'Service unavailable' },
    });
  }
});
it('reports healthy dependencies', async () => {
  const res = await request(createApp()).get('/api/v1/health/ready').expect(200);
  expect(res.body.data.database).toBe('connected');
});
