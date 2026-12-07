import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    CORS_ORIGIN: z
      .string()
      .url('CORS_ORIGIN must be a valid origin URL')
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
  })
  .superRefine((data, ctx) => {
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
  COOKIE_SECURE: parsed.data.REFRESH_COOKIE_SECURE ?? parsed.data.NODE_ENV === 'production',
};
