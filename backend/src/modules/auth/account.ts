import { Router } from 'express';
import { z } from 'zod';
import { prisma as db } from '../../infrastructure/database/prisma';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/AppError';
import { env } from '../../config/env';
import { createAuthRateLimiter } from '../../middleware/rateLimiters';
import { authenticateSession } from '../../middleware/authenticate';
import { available, digest, requireMail } from '../mail/delivery';
import { registerSchema } from './auth.validation';
import { hashPassword, verifyPassword } from './auth.crypto';
import { disconnectSessionSockets, disconnectUserSockets } from '../../sockets';
import { notificationsService } from '../notifications/notifications.service';

export const account = Router();
const limit = createAuthRateLimiter({
  message: 'Too many account changes',
  limit: 12,
  windowMs: 900000,
});
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const password = registerSchema.shape.password;
const invalid = () => new AppError('Link is invalid or expired', 400, 'INVALID_LINK');
const credentials = () => new AppError('Current password required', 403, 'CHECK_PASSWORD');
const revokedAt = () => ({ revokedAt: new Date() });
async function change(
  userId: string,
  newPassword: string,
  proof: { tokenHash: string } | { passwordHash: string },
) {
  const passwordHash = await hashPassword(newPassword);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId}::uuid FOR UPDATE`;
    const now = new Date();
    if ('tokenHash' in proof) {
      const used = await tx.mailDelivery.updateMany({
        where: { ...proof, userId, purpose: 'RESET', consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (!used.count) throw invalid();
    } else if (!(await tx.user.findFirst({ where: { id: userId, ...proof } }))) throw credentials();
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.mailDelivery.updateMany({
      where: { userId, purpose: 'RESET', consumedAt: null },
      data: { consumedAt: now, tokenHash: null },
    });
    await tx.userSession.updateMany({ where: { userId, revokedAt: null }, data: revokedAt() });
  });
  disconnectUserSockets(userId);
}
account.post(
  '/forgot',
  limit,
  asyncHandler(async (req, res) => {
    requireMail();
    const email = registerSchema.shape.email.parse(req.body?.email);
    // A single statement and identical response even for unknown or recently requested addresses.
    await db.$executeRaw`INSERT INTO "MailDelivery" (id,purpose,"userId") SELECT gen_random_uuid(),'RESET',u.id FROM users u WHERE u.email=${email} AND u.password_hash IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "MailDelivery" m WHERE m."userId"=u.id AND m.purpose='RESET' AND m."createdAt">timezone('utc',now())-interval '1 minute')`;
    sendSuccess(res, { accepted: true }, 202);
  }),
);
account.post(
  '/reset',
  limit,
  asyncHandler(async (req, res) => {
    const data = z.object({ token, password }).strict().parse(req.body);
    const tokenHash = digest(data.token);
    const row = await db.mailDelivery.findUnique({ where: { tokenHash } });
    if (
      !row?.userId ||
      row.purpose !== 'RESET' ||
      row.consumedAt ||
      !row.expiresAt ||
      row.expiresAt <= new Date()
    )
      throw invalid();
    await change(row.userId, data.password, { tokenHash });
    sendSuccess(res, { reset: true });
  }),
);
account.use(authenticateSession);
account.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const user = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        name: true,
        email: true,
        emailVerified: true,
        passwordHash: true,
        incidentMail: true,
        investigationMail: true,
        oauthAccounts: { select: { provider: true } },
      },
    });
    const sessions = await db.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { sessionFamilyId: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const { passwordHash, oauthAccounts, ...profile } = user;
    sendSuccess(res, {
      ...profile,
      password: !!passwordHash,
      mail: available(),
      google: env.IS_GOOGLE_OAUTH_CONFIGURED,
      linked: oauthAccounts.some((x) => x.provider === 'google'),
      sessions: sessions.map((s) => ({
        ...s,
        current: s.sessionFamilyId === req.user!.sessionFamilyId,
      })),
    });
  }),
);
account.patch(
  '/',
  limit,
  asyncHandler(async (req, res) => {
    const data = z
      .object({
        name: registerSchema.shape.name,
        incidentMail: z.boolean(),
        investigationMail: z.boolean(),
      })
      .strict()
      .parse(req.body);
    await db.user.update({ where: { id: req.user!.id }, data });
    sendSuccess(res, { saved: true });
  }),
);
account.post(
  '/send',
  limit,
  asyncHandler(async (req, res) => {
    requireMail();
    const userId = req.user!.id;
    if (await db.user.findFirst({ where: { id: userId, emailVerified: false } }))
      await db.mailDelivery.create({ data: { userId, purpose: 'VERIFY' } });
    sendSuccess(res, { queued: true }, 202);
  }),
);
account.post(
  '/verify',
  limit,
  asyncHandler(async (req, res) => {
    const tokenHash = digest(token.parse(req.body?.token)),
      userId = req.user!.id;
    const user = await db.$transaction(async (tx) => {
      const now = new Date();
      const used = await tx.mailDelivery.updateMany({
        where: { userId, purpose: 'VERIFY', tokenHash, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now, tokenHash: null },
      });
      if (!used.count) throw invalid();
      return tx.user.update({ where: { id: userId }, data: { emailVerified: true } });
    });
    await notificationsService.associatePendingInvitationsForUser(user);
    sendSuccess(res, { verified: true });
  }),
);
account.delete(
  '/sessions/:id',
  limit,
  asyncHandler(async (req, res) => {
    const userId = req.user!.id,
      sessionFamilyId = z.string().uuid().parse(req.params.id);
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${userId}::uuid FOR UPDATE`;
      const r = await tx.userSession.updateMany({
        where: { userId, sessionFamilyId, revokedAt: null },
        data: revokedAt(),
      });
      if (!r.count) throw new AppError('Session unavailable', 404, 'SESSION_MISSING');
    });
    disconnectSessionSockets(sessionFamilyId);
    sendSuccess(res, { revoked: true });
  }),
);
for (const action of ['password', 'unlink']) {
  account.post(
    '/' + action,
    limit,
    asyncHandler(async (req, res) => {
      const userId = req.user!.id;
      const { passwordHash } = await db.user.findUniqueOrThrow({
        where: { id: userId },
        select: { passwordHash: true },
      });
      if (
        !passwordHash ||
        !(await verifyPassword(z.string().min(1).max(128).parse(req.body?.current), passwordHash))
      )
        throw credentials();
      if (action === 'password')
        await change(userId, password.parse(req.body?.password), { passwordHash });
      else
        await db.oAuthAccount.deleteMany({
          where: { userId, provider: 'google', user: { passwordHash } },
        });
      sendSuccess(res, { saved: true });
    }),
  );
}
