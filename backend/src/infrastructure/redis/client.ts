import Redis from 'ioredis';
import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';

export const prefix = env.QUEUE_NAMESPACE + ':' + env.NODE_ENV;
export function connection(background = false) {
  const client = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    connectTimeout: 1500,
    maxRetriesPerRequest: background ? null : 1,
    enableOfflineQueue: background,
    commandTimeout: background ? undefined : 1500,
    retryStrategy: (n) => Math.min(250 * n, 3000),
  });
  client.on('error', () => console.warn({ event: 'redis.connection_error' }));
  return client;
}
const client = connection();
let connecting: Promise<void> | undefined;
export async function coordination<T>(operation: (r: Redis) => Promise<T>) {
  try {
    if (client.status === 'wait' || client.status === 'end')
      connecting = client.connect().finally(() => {
        connecting = undefined;
      });
    if (connecting) await connecting;
    if (client.status !== 'ready') throw Error();
    return await operation(client);
  } catch {
    throw new AppError('Coordination temporarily unavailable', 503, 'REDIS_UNAVAILABLE');
  }
}
export async function redisReady() {
  try {
    return (await coordination((r) => r.ping())) === 'PONG';
  } catch {
    return false;
  }
}
export function closeRedis() {
  client.disconnect();
}
