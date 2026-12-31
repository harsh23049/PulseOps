import { randomUUID } from 'node:crypto';
import { knowledgeRouter } from './modules/knowledge-base/knowledge.routes';
import { managementRateLimiter } from './middleware/rateLimiters';
import { redisReady } from './infrastructure/redis/client';
import { checksRouter } from './modules/health-checks/checks.routes';
import { incidentsRouter } from './modules/incidents/incidents.routes';
import { alertsRouter } from './modules/alerts/alerts.routes';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { checkDatabaseConnection } from './infrastructure/database/prisma';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { apiKeysRouter } from './modules/api-keys/api-keys.routes';
import { authRouter } from './modules/auth/auth.routes';
import { monitoringRouter } from './modules/monitoring/monitoring.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { projectsRouter } from './modules/projects/projects.routes';
import { telemetryRouter } from './modules/telemetry/telemetry.routes';
import { invitationsRouter } from './modules/workspaces/invitations.routes';
import { workspacesRouter } from './modules/workspaces/workspaces.routes';
import { sendSuccess } from './utils/apiResponse';

export function createApp(): express.Application {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY_SETTING);
  app.use(helmet());
  if (env.NODE_ENV === 'production')
    app.use((req, res, next) => {
      const id = randomUUID(),
        start = performance.now();
      res.set('X-Request-ID', id);
      res.on('finish', () => {
        if (res.statusCode >= 400)
          console.warn(
            JSON.stringify({
              event: 'request.failed',
              id,
              status: res.statusCode,
              method: req.method,
              ms: Math.round(performance.now() - start),
            }),
          );
      });
      next();
    });
  app.use(
    cors({
      origin: env.CORS_ORIGIN,
      credentials: true,
    }),
  );
  // Telemetry ingestion enforces its own 256 KB body limit and API-key auth.
  app.use('/api/v1/telemetry', telemetryRouter);

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/v1/health/live', (_req, res) => sendSuccess(res, { status: 'ok' }));
  app.get(['/api/v1/health', '/api/v1/health/ready'], async (_req, res) => {
    const dbConnected = await checkDatabaseConnection();

    if (!dbConnected)
      return res
        .status(503)
        .json({ success: false, error: { code: 'NOT_READY', message: 'Service unavailable' } });
    const ready = await redisReady();
    if (!ready && _req.path.endsWith('/ready'))
      return res.status(503).json({
        success: false,
        error: { code: 'REDIS_UNAVAILABLE', message: 'Coordination unavailable' },
      });
    return sendSuccess(res, {
      redis: ready ? 'connected' : 'unavailable',
      status: 'ok',
      service: 'pulseops-backend',
      environment: env.NODE_ENV,
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/workspaces', (req, res, next) =>
    ['POST', 'PATCH', 'DELETE', 'PUT'].includes(req.method)
      ? managementRateLimiter(req, res, next)
      : next(),
  );
  app.use('/api/v1/workspaces/:workspaceId/knowledge', knowledgeRouter);
  app.use('/api/v1/workspaces/:workspaceId/incidents', incidentsRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/invitations', invitationsRouter);
  app.use('/api/v1/workspaces', workspacesRouter);
  app.use('/api/v1/workspaces/:workspaceId/projects', projectsRouter);
  app.use('/api/v1/workspaces/:workspaceId/projects/:projectId/monitoring', monitoringRouter);
  app.use(
    '/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/api-keys',
    apiKeysRouter,
  );

  app.use(
    '/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/alerts',
    alertsRouter,
  );
  app.use(
    '/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/health-checks',
    checksRouter,
  );
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
