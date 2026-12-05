import http from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './infrastructure/database/prisma';
import { initializeSockets } from './sockets';

const app = createApp();
const server = http.createServer(app);

initializeSockets(server);

server.listen(env.PORT, () => {
  console.info(`PulseOps backend listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

async function shutdown(signal: string): Promise<void> {
  console.info(`Received ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
