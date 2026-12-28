import { env } from './config/env';
import { closeRedis } from './infrastructure/redis/client';
import http from 'node:http';
import { createApp } from './app';
import { prisma } from './infrastructure/database/prisma';
import { initializeSockets } from './sockets';

export function startBackend() {
  const app = createApp();
  const server = http.createServer(app);

  const sockets = initializeSockets(server);

  async function start() {
    if (env.NODE_ENV === 'test') {
      const [db] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
      if (db?.name !== 'pulseops_test') throw new Error('Expected pulseops_test');
    }
    server.listen(env.PORT, () => {
      console.info(`PulseOps backend listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
    });
  }
  void start().catch(() => {
    console.error({ event: 'server.start_failed' });
    process.exit(1);
  });
  let closing = false;
  async function shutdown(signal: string): Promise<void> {
    if (closing) return;
    closing = true;
    console.info(`Received ${signal}. Shutting down gracefully...`);
    setTimeout(() => process.exit(1), env.WORKER_SHUTDOWN_MS).unref();
    sockets.close(async () => {
      closeRedis();
      await prisma.$disconnect();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
if (require.main === module) startBackend();
