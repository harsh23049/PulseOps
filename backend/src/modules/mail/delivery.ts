import { randomBytes, createHash } from 'node:crypto';
import { createTransport } from 'nodemailer';
import { env } from '../../config/env';
import { prisma as db } from '../../infrastructure/database/prisma';
import { AppError } from '../../utils/AppError';

export function available() {
  return !!(
    env.SMTP_FROM &&
    env.SMTP_HOST &&
    !env.SMTP_USER === !env.SMTP_PASSWORD &&
    (env.NODE_ENV !== 'test' || env.SMTP_HOST === '127.0.0.1') &&
    (env.NODE_ENV !== 'production' || env.FRONTEND_URL.startsWith('https://'))
  );
}
export function requireMail() {
  if (!available()) throw new AppError('Email delivery is not configured', 503, 'MAIL_UNAVAILABLE');
}
export const digest = (raw: string) => createHash('sha256').update(raw).digest('hex');
const pending = { sentAt: null, failedAt: null, consumedAt: null };
export async function dueMail(now: Date) {
  if (!available()) return [];
  // Catch up on committed notices without coupling SMTP to the incident transaction.
  const notices = await db.$queryRaw<{ id: string; userId: string }[]>`
 SELECT n.id,n.user_id AS "userId" FROM notifications n
 JOIN users u ON u.id=n.user_id
 JOIN workspace_members m ON m.id=n."recipientMemberId" AND m.user_id=u.id
 JOIN workspaces w ON w.id=m.workspace_id
 WHERE n.type='INCIDENT' AND n.created_at >= ${new Date(+now - 3600000)}
 AND w.archived_at IS NULL AND u.email_verified
 AND CASE WHEN n."investigationId" IS NULL THEN u."incidentMail" ELSE u."investigationMail" END
 AND NOT EXISTS(SELECT 1 FROM "MailDelivery" d WHERE d."noticeId"=n.id)
 ORDER BY n.created_at LIMIT 100`;
  if (notices.length)
    await db.mailDelivery.createMany({
      skipDuplicates: true,
      data: notices.map((n) => ({ purpose: 'NOTICE', userId: n.userId, noticeId: n.id })),
    });
  return db.mailDelivery.findMany({
    where: { ...pending, due: { lte: now } },
    orderBy: { due: 'asc' },
    take: 50,
    select: { id: true },
  });
}
export async function deliver(id: string) {
  if (!available()) return;
  const now = new Date();
  const won = await db.mailDelivery.updateMany({
    where: { id, ...pending, due: { lte: now } },
    data: { attempts: { increment: 1 }, due: new Date(+now + 120000) },
  });
  if (!won.count) return;
  const m = await db.mailDelivery.findUniqueOrThrow({
    where: { id },
    include: {
      user: {
        select: { email: true, emailVerified: true, incidentMail: true, investigationMail: true },
      },
    },
  });
  const fence = { id, ...pending, attempts: m.attempts };
  const stop = () =>
    db.mailDelivery.updateMany({ where: fence, data: { failedAt: new Date(), tokenHash: null } });
  if (m.attempts > 3 || +now - +m.createdAt > 3600000) {
    await stop();
    return;
  }
  let to = m.user?.email,
    subject = '',
    path = '/dashboard';
  if (m.invitationId) {
    const inv = await db.workspaceInvitation.findFirst({
      where: {
        id: m.invitationId,
        status: 'PENDING',
        expiresAt: { gt: now },
        workspace: { archivedAt: null },
      },
    });
    if (!inv) {
      await stop();
      return;
    }
    to = inv.email;
    subject = 'Workspace invitation';
  } else if (m.noticeId) {
    const n = await db.notification.findFirst({
      where: {
        id: m.noticeId,
        userId: m.userId!,
        recipientMember: { userId: m.userId!, workspace: { archivedAt: null } },
      },
    });
    if (
      !n ||
      !m.user?.emailVerified ||
      !(n.investigationId ? m.user.investigationMail : m.user.incidentMail)
    ) {
      await stop();
      return;
    }
    subject = n.investigationId ? 'Investigation update' : 'Incident update';
  } else {
    if (!to || (m.purpose === 'VERIFY' && m.user?.emailVerified)) {
      await stop();
      return;
    }
    const reset = m.purpose === 'RESET';
    const token = randomBytes(32).toString('base64url');
    subject = reset ? 'Reset your password' : 'Verify your email';
    path = (reset ? '/reset' : '/verify') + '#' + token;
    const updated = await db.mailDelivery.updateMany({
      where: fence,
      data: { tokenHash: digest(token), expiresAt: new Date(+now + (reset ? 1800000 : 86400000)) },
    });
    if (!updated.count) return;
  }
  const local = env.NODE_ENV !== 'production' && env.SMTP_HOST === '127.0.0.1';
  const smtp = createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    requireTLS: !local,
    ignoreTLS: local,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    await smtp.sendMail({
      from: env.SMTP_FROM,
      to,
      messageId: '<' + id + '@' + env.SMTP_FROM!.split('@')[1] + '>',
      subject: 'PulseOps · ' + subject,
      text:
        subject +
        '\n\n' +
        (m.invitationId
          ? 'Sign in or register with this address, verify your email and open notifications.\n'
          : '') +
        new URL(path, env.FRONTEND_URL).href +
        '\n\nIf this was unexpected, ignore this email.',
    });
  } catch {
    if (m.attempts >= 3) await stop();
    else
      await db.mailDelivery.updateMany({
        where: fence,
        data: { due: new Date(Date.now() + 15000 * 2 ** m.attempts), tokenHash: null },
      });
    return;
  } finally {
    smtp.close();
  }
  await db.mailDelivery.updateMany({ where: fence, data: { sentAt: new Date() } });
}
