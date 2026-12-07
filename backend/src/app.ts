import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { checkDatabaseConnection } from './infrastructure/database/prisma';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { authRouter } from './modules/auth/auth.routes';
import { sendSuccess } from './utils/apiResponse';

export function createApp(): express.Application {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY_SETTING);
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/v1/health', async (_req, res) => {
    const dbConnected = await checkDatabaseConnection();

    return sendSuccess(res, {
      status: 'ok',
      service: 'pulseops-backend',
      environment: env.NODE_ENV,
      database: dbConnected ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', authRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
