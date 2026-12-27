import { AlertScheduler } from './jobs/alerts.scheduler';
import http from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './infrastructure/database/prisma';
import { initializeSockets } from './sockets';

const app = createApp();
const server = http.createServer(app);

const sockets = initializeSockets(server);
const scheduler = new AlertScheduler();

async function start() {
  if (env.NODE_ENV === 'test') {
    const [db] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    if (db?.name !== 'pulseops_test') throw new Error('Expected pulseops_test');
  }
  server.listen(env.PORT, () => {
    if (env.ALERT_SCHEDULER_ENABLED) scheduler.start();
    console.info(`PulseOps backend listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });
}
void start().catch(() => {
  console.error({ event: 'server.start_failed' });
  process.exit(1);
});
async function shutdown(signal: string): Promise<void> {
  console.info(`Received ${signal}. Shutting down gracefully...`);
  const stopped = scheduler.stop();
  sockets.close(async () => {
    await stopped;
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
