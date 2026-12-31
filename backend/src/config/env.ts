import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const envFile = process.env.NODE_ENV === 'test' ? '.env.test' : '.env';
dotenv.config({ path: path.resolve(process.cwd(), envFile) });

function parseTrustProxy(value: string): boolean | number {
  if (value === 'false') return false;
  return Number(value);
}

const optionalNonEmptyString = z
  .string()
  .trim()
  .transform((val) => (val === '' ? undefined : val))
  .optional();

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    SMTP_HOST: optionalNonEmptyString,
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_FROM: optionalNonEmptyString.pipe(z.string().email().optional()),
    SMTP_USER: optionalNonEmptyString,
    SMTP_PASSWORD: optionalNonEmptyString,
    AI_INVESTIGATION_ENABLED: z.enum(['true', 'false']).default('false'),
    AI_CONCURRENCY: z.coerce.number().int().min(1).max(6).default(2),
    AI_EVIDENCE_BYTES: z.coerce.number().int().min(3000).max(16000).default(9000),
    AI_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(3).default(2),
    KNOWLEDGE_SECRET: z.string().min(32).optional(),
    KNOWLEDGE_URL: z
      .string()
      .url()
      .refine((value) => {
        try {
          const u = new URL(value);
          return (
            !u.username &&
            !u.password &&
            !u.search &&
            !u.hash &&
            (u.protocol === 'https:' ||
              (u.protocol === 'http:' &&
                (['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) ||
                  u.origin === 'http://ai:8000')))
          );
        } catch {
          return false;
        }
      }, 'Expected HTTPS or local loopback')
      .default('http://127.0.0.1:8000'),
    S3_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_BUCKET: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)
      .optional(),
    S3_ACCESS_KEY: optionalNonEmptyString,
    S3_SECRET_KEY: optionalNonEmptyString,
    KNOWLEDGE_STORAGE: z.string().min(1).default('.knowledge'),
    KNOWLEDGE_LIMIT: z.coerce.number().int().min(1).max(200).default(100),
    KNOWLEDGE_MB: z.coerce.number().int().positive().max(400).default(100),
    KNOWLEDGE_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
    REDIS_URL: z
      .string()
      .refine((value) => {
        try {
          const u = new URL(value);
          return (
            ['redis:', 'rediss:'].includes(u.protocol) &&
            !!u.hostname &&
            u.port !== '0' &&
            !u.search &&
            !u.hash &&
            /^\/?\d*$/.test(u.pathname)
          );
        } catch {
          return false;
        }
      }, 'Invalid Redis connection')
      .default(
        process.env.NODE_ENV === 'test' ? 'redis://127.0.0.1:6379/15' : 'redis://127.0.0.1:6379/0',
      ),
    QUEUE_NAMESPACE: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .default('pulseops'),
    RETENTION_ENABLED: z.enum(['true', 'false']).default('false'),
    RETENTION_DRY_RUN: z.enum(['true', 'false']).default('true'),
    JOB_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(4),
    JOB_BACKOFF_MS: z.coerce.number().int().min(100).max(60000).default(1000),
    JOB_HISTORY_LIMIT: z.coerce.number().int().min(1).max(5000).default(500),
    JOB_HISTORY_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    NOTIFICATION_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
    WORKER_SHUTDOWN_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
    MAINTENANCE_INTERVAL_SECONDS: z.coerce.number().int().min(60).max(86400).default(3600),
    RETENTION_BATCH_SIZE: z.coerce.number().int().min(1).max(2000).default(250),
    TELEMETRY_RETENTION_DAYS: z.coerce.number().int().min(31).max(3650).default(45),
    EVALUATION_RETENTION_DAYS: z.coerce.number().int().min(31).max(3650).default(90),
    OBSERVATION_RETENTION_DAYS: z.coerce.number().int().min(31).max(3650).default(90),
    ALERT_SCHEDULER_ENABLED: z.enum(['true', 'false']).optional(),
    CHECK_SCHEDULER_ENABLED: z.enum(['true', 'false']).optional(),
    CHECK_POLL_MS: z.coerce.number().int().min(250).max(60000).default(1000),
    CHECK_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(25),
    CHECK_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(6),
    CHECK_TENANT_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
    CHECK_ENV_LIMIT: z.coerce.number().int().min(1).max(200).default(20),
    CHECK_WORKSPACE_LIMIT: z.coerce.number().int().min(1).max(1000).default(100),
    CHECK_MIN_INTERVAL_SECONDS: z.coerce.number().int().min(2).max(3600).default(30),
    CHECK_MAX_TIMEOUT_MS: z.coerce.number().int().min(250).max(30000).default(10000),
    ALERT_POLL_MS: z.coerce.number().int().min(250).max(60000).default(1000),
    ALERT_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(25),
    ALERT_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(3),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    CORS_ORIGIN: z
      .string()
      .url('CORS_ORIGIN must be a valid origin URL')
      .default('http://localhost:5173'),
    FRONTEND_URL: z
      .string()
      .url('FRONTEND_URL must be a valid URL')
      .default('http://localhost:5173'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_ACCESS_EXPIRES_IN: z.string().min(1).default('15m'),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().max(90).default(7),
    REFRESH_COOKIE_NAME: z.string().min(1).default('pulseops_refresh_token'),
    REFRESH_COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    REFRESH_COOKIE_SECURE: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => (val === undefined ? undefined : val === 'true')),
    TRUST_PROXY: z
      .string()
      .refine((v) => v === 'false' || /^\d{1,2}$/.test(v), {
        message: 'TRUST_PROXY must be false or a non-negative integer hop count',
      })
      .default('false'),
    RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),
    AUTH_LOGIN_RATE_LIMIT: z.coerce.number().int().positive().default(10),
    AUTH_REGISTER_RATE_LIMIT: z.coerce.number().int().positive().default(10),
    AUTH_REFRESH_RATE_LIMIT: z.coerce.number().int().positive().default(30),
    TELEMETRY_INGEST_RATE_LIMIT: z.coerce.number().int().positive().default(120),
    GOOGLE_CLIENT_ID: optionalNonEmptyString,
    GOOGLE_CLIENT_SECRET: optionalNonEmptyString,
    GOOGLE_CALLBACK_URL: z
      .string()
      .url('GOOGLE_CALLBACK_URL must be a valid URL')
      .default('http://localhost:4000/api/v1/auth/google/callback'),
    GOOGLE_LINK_CALLBACK_URL: z
      .string()
      .url('GOOGLE_LINK_CALLBACK_URL must be a valid URL')
      .default('http://localhost:4000/api/v1/auth/google/link/callback'),
  })
  .superRefine((data, ctx) => {
    const fail = (message: string) =>
      ctx.addIssue({ code: 'custom', path: ['configuration'], message });
    if (data.S3_ENDPOINT && URL.canParse(data.S3_ENDPOINT)) {
      const endpoint = new URL(data.S3_ENDPOINT);
      if (
        !data.S3_BUCKET ||
        !data.S3_ACCESS_KEY ||
        !data.S3_SECRET_KEY ||
        endpoint.origin !== data.S3_ENDPOINT ||
        (endpoint.protocol !== 'https:' && endpoint.origin !== 'http://objects:9000')
      )
        fail('Invalid object store configuration');
    }
    if (data.NODE_ENV === 'production') {
      if (
        !!data.SMTP_FROM !== !!data.SMTP_HOST ||
        !!data.SMTP_USER !== !!data.SMTP_PASSWORD ||
        !!data.GOOGLE_CLIENT_ID !== !!data.GOOGLE_CLIENT_SECRET
      )
        fail('Incomplete mail or OAuth settings');
      if (
        !URL.canParse(data.DATABASE_URL) ||
        !URL.canParse(data.REDIS_URL) ||
        !URL.canParse(data.FRONTEND_URL)
      )
        return fail('Invalid service URL');

      const web = new URL(data.FRONTEND_URL),
        db = new URL(data.DATABASE_URL),
        redis = new URL(data.REDIS_URL);
      if (
        web.protocol !== 'https:' ||
        web.origin !== data.FRONTEND_URL ||
        data.CORS_ORIGIN !== web.origin ||
        data.REFRESH_COOKIE_SECURE === false
      )
        fail('Use a single HTTPS origin with secure cookies');
      if (
        !data.KNOWLEDGE_SECRET ||
        data.JWT_SECRET === data.KNOWLEDGE_SECRET ||
        !data.S3_ENDPOINT ||
        data.QUEUE_NAMESPACE === 'pulseops'
      )
        fail('Dedicated secrets, namespace and storage required');
      if (
        !db.password ||
        !['postgresql:', 'postgres:'].includes(db.protocol) ||
        !/^([1-9]|1[0-6])$/.test(db.searchParams.get('connection_limit') ?? '') ||
        (db.hostname !== 'postgres' && db.searchParams.get('sslmode') !== 'require')
      )
        fail('Expected bounded private or TLS database');
      if (!redis.password || (redis.hostname !== 'redis' && redis.protocol !== 'rediss:'))
        fail('Authenticated private or TLS Redis required');
      if (data.CHECK_SCHEDULER_ENABLED !== 'false' || data.RETENTION_ENABLED === 'true')
        fail('Probe egress and retention are locked for this release');
      if (
        data.GOOGLE_CLIENT_ID &&
        (data.GOOGLE_CALLBACK_URL !== web.origin + '/api/v1/auth/google/callback' ||
          data.GOOGLE_LINK_CALLBACK_URL !== web.origin + '/api/v1/auth/google/link/callback')
      )
        fail('Invalid OAuth callbacks');
    }
    const isSecure = data.REFRESH_COOKIE_SECURE ?? data.NODE_ENV === 'production';
    if (data.REFRESH_COOKIE_SAMESITE === 'none' && !isSecure) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REFRESH_COOKIE_SECURE'],
        message: 'REFRESH_COOKIE_SECURE must be true when REFRESH_COOKIE_SAMESITE is none',
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  CHECK_SCHEDULER_ENABLED:
    parsed.data.CHECK_SCHEDULER_ENABLED === undefined
      ? parsed.data.NODE_ENV !== 'test'
      : parsed.data.CHECK_SCHEDULER_ENABLED === 'true',
  ALERT_SCHEDULER_ENABLED:
    parsed.data.ALERT_SCHEDULER_ENABLED === undefined
      ? parsed.data.NODE_ENV !== 'test'
      : parsed.data.ALERT_SCHEDULER_ENABLED === 'true',
  COOKIE_SECURE: parsed.data.REFRESH_COOKIE_SECURE ?? parsed.data.NODE_ENV === 'production',
  TRUST_PROXY_SETTING: parseTrustProxy(parsed.data.TRUST_PROXY),
  IS_GOOGLE_OAUTH_CONFIGURED: Boolean(
    parsed.data.GOOGLE_CLIENT_ID && parsed.data.GOOGLE_CLIENT_SECRET,
  ),
};
