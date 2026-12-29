import { createHash } from 'node:crypto';
import { coordination, prefix } from '../infrastructure/redis/client';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

interface AuthRateLimiterOptions {
  limit?: number;
  windowMs?: number;
  message: string;
  byWorkspace?: boolean;
}

export function createAuthRateLimiter({
  limit = 10,
  windowMs = env.RATE_LIMIT_WINDOW_MS,
  message,
  byWorkspace = false,
}: AuthRateLimiterOptions) {
  return rateLimit({
    windowMs,
    limit,
    ...(byWorkspace
      ? { keyGenerator: (req: import('express').Request) => req.workspaceContext!.workspaceId }
      : {}),
    store: {
      async increment(ip: string) {
        const key =
          prefix +
          ':limit:' +
          createHash('sha256')
            .update(message + '|' + ip)
            .digest('hex');
        const [totalHits, ttl] = await coordination(
          (client) =>
            client.eval(
              `local n=redis.call('incr',KEYS[1])
 if n==1 then redis.call('pexpire',KEYS[1],ARGV[1]) end
 return {n,redis.call('pttl',KEYS[1])}`,
              1,
              key,
              windowMs,
            ) as Promise<[number, number]>,
        );
        return { totalHits, resetTime: new Date(Date.now() + ttl) };
      },
      async decrement() {
        throw Error('Fixed windows count every attempt');
      },
      async resetKey() {
        throw Error('Manual reset is disabled');
      },
    },
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, _next, options) => {
      const resetTime = (req as { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
      const retryAfterSeconds = resetTime
        ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
        : Math.ceil(options.windowMs / 1000);

      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message,
        },
      });
    },
  });
}

export const loginRateLimiter = createAuthRateLimiter({
  limit: env.AUTH_LOGIN_RATE_LIMIT,
  message: 'Too many login attempts. Please try again later.',
});

export const registerRateLimiter = createAuthRateLimiter({
  limit: env.AUTH_REGISTER_RATE_LIMIT,
  message: 'Too many registration attempts. Please try again later.',
});

export const refreshRateLimiter = createAuthRateLimiter({
  limit: env.AUTH_REFRESH_RATE_LIMIT,
  message: 'Too many token refresh attempts. Please try again later.',
});

export const oauthRateLimiter = createAuthRateLimiter({
  limit: 20,
  message: 'Too many OAuth attempts. Please try again later.',
});

export const telemetryIngestRateLimiter = createAuthRateLimiter({
  limit: env.TELEMETRY_INGEST_RATE_LIMIT,
  windowMs: 60 * 1000,
  message: 'Telemetry ingestion rate limit exceeded. Please retry later.',
});

export const managementRateLimiter = createAuthRateLimiter({
  limit: 120,
  windowMs: 60000,
  message: 'Too many configuration changes. Retry later.',
});
