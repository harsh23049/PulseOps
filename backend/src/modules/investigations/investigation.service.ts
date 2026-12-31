import { budget, reservation } from './budget';
import type { IncidentInvestigation, Prisma } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma as db } from '../../infrastructure/database/prisma';
import { AppError } from '../../utils/AppError';
import { call } from '../knowledge-base/processor';
import { detail } from '../incidents/incidents.repository';
import { collect } from './evidence';

const active = { completedAt: null };
const disabled = { enabled: false, model: null };
export async function availability() {
  if (env.AI_INVESTIGATION_ENABLED !== 'true' || !env.KNOWLEDGE_SECRET) return disabled;
  return call(
    'availability',
    {},
    z
      .object({
        enabled: z.boolean(),
        model: z
          .string()
          .regex(/^[a-z0-9.-]{1,80}$/)
          .nullable(),
      })
      .strict(),
  ).catch(() => disabled);
}
export const conflict = () =>
  new AppError('Investigation state changed or already active', 409, 'INVESTIGATION_CONFLICT');
const lock = (tx: Prisma.TransactionClient, id: string) =>
  tx.$queryRaw`SELECT id FROM workspaces WHERE id=${id}::uuid FOR UPDATE`;
export async function requestRun(
  workspaceId: string,
  incidentId: string,
  requesterId: string,
  automatic = false,
) {
  const i = await detail(workspaceId, incidentId);
  const { model, enabled } = await availability();
  if (!enabled || !model)
    throw new AppError('Configure AI investigation first', 503, 'AI_DISABLED');
  const e = (i.rule ?? i.healthCheck!).environment;
  return db.$transaction(async (tx) => {
    await lock(tx, workspaceId);
    const cfg = await tx.investigationSettings.findUnique({ where: { workspaceId } });
    const jobs = tx.incidentInvestigation;
    if (await jobs.findFirst({ where: { incidentId, ...(automatic ? {} : active) } }))
      throw conflict();
    if (
      automatic &&
      (!cfg?.severities.includes(i.severity) ||
        i.createdAt < cfg.enabledSince ||
        i.status === 'RESOLVED' ||
        (await jobs.findFirst({
          where: {
            workspaceId,
            automatic: true,
            createdAt: { gt: new Date(Date.now() - cfg.intervalMinutes * 60000) },
          },
        })))
    )
      throw conflict();
    if (
      (await jobs.count({
        where: { workspaceId, createdAt: { gte: new Date(Date.now() - 86400000) } },
      })) >= (cfg?.dailyLimit ?? 10)
    )
      throw new AppError('Daily investigation limit reached', 429, 'AI_QUOTA');
    return jobs.create({
      data: {
        workspaceId,
        incidentId,
        requesterId,
        automatic,
        model,
        provider: model === 'fixture' ? 'test' : 'gemini',
        environmentId: e.id,
        projectId: e.project.id,
      },
    });
  });
}
export async function automaticRuns(now: Date) {
  const configs = await db.investigationSettings.findMany({
    where: { severities: { isEmpty: false }, workspace: { archivedAt: null } },
  });
  for (const cfg of configs) {
    const { workspaceId } = cfg;
    const source = { environment: { project: { workspaceId, archivedAt: null } } };
    const i = await db.incident.findFirst({
      where: {
        OR: [{ rule: source }, { healthCheck: source }],
        status: { not: 'RESOLVED' },
        severity: { in: cfg.severities },
        createdAt: { gte: new Date(Math.max(+cfg.enabledSince, +now - 300000)) },
        investigations: { none: {} },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!i) continue;
    const owner = await db.workspaceMember.findFirst({ where: { workspaceId, role: 'OWNER' } });
    if (owner) await requestRun(workspaceId, i.id, owner.userId, true).catch(() => undefined);
  }
}
const text = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((s) => !/[<>@0-9]|confirmed|bearer |https?:/i.test(s));
const level = z.enum(['LOW', 'MEDIUM', 'HIGH']);
const usage = z.number().int().nonnegative().nullish();
export function responseSchema(labels: string[]) {
  const refs = z.array(z.string().refine((r) => labels.includes(r))).max(6);
  const support = refs.min(1);
  return z.union([
    z
      .object({
        error: z.enum([
          'DISABLED',
          'INVALID_REPORT',
          'TEMPORARY',
          'RATE_LIMIT',
          'INPUT_LIMIT',
          'MODEL_UNAVAILABLE',
          'PROVIDER_REJECTED',
        ]),
      })
      .strict(),
    z
      .object({
        tokens: usage,
        inputTokens: usage,
        outputTokens: usage,
        report: z
          .object({
            observations: support,
            hypotheses: z
              .array(
                z
                  .object({
                    title: text,
                    explanation: text,
                    confidence: level,
                    support,
                    contrary: refs,
                    missing: text,
                    verify: text,
                  })
                  .strict(),
              )
              .max(3),
            recommendations: z
              .array(
                z
                  .object({
                    action: text,
                    rationale: text,
                    priority: level,
                    benefit: text,
                    risk: text,
                    support,
                  })
                  .strict(),
              )
              .max(3),
            missing: text,
            limitations: text,
          })
          .strict(),
      })
      .strict(),
  ]);
}
export async function dueRuns(now: Date) {
  return db.incidentInvestigation.findMany({
    where: { ...active, due: { lte: now } },
    select: { id: true },
    orderBy: { due: 'asc' },
    take: 100,
  });
}
async function member(row: IncidentInvestigation) {
  return (
    row.requesterId &&
    db.workspaceMember.findFirst({
      where: {
        workspaceId: row.workspaceId,
        userId: row.requesterId,
        role: { in: row.automatic ? ['OWNER'] : ['OWNER', 'ADMIN'] },
        workspace: { archivedAt: null },
      },
    })
  );
}
export async function processInvestigation(id: string) {
  const row = await db.$transaction(async (tx) => {
    const prev = await tx.incidentInvestigation.findUnique({ where: { id } });
    if (!prev) return;
    await lock(tx, prev.workspaceId);
    const now = new Date();
    const current = await tx.incidentInvestigation.findFirst({
      where: { id, ...active, due: { lte: now } },
    });
    if (
      !current ||
      (await tx.incidentInvestigation.findFirst({
        where: {
          workspaceId: prev.workspaceId,
          ...active,
          status: { in: ['ANALYZING', 'COLLECTING_EVIDENCE'] },
          due: { gt: now },
        },
      }))
    )
      return;
    await tx.investigationExecution.updateMany({
      where: { investigationId: id, endedAt: null },
      data: { endedAt: now, error: 'INTERRUPTED' },
    });
    const won = await tx.incidentInvestigation.updateMany({
      where: { id, ...active, attempts: current.attempts },
      data: {
        status: 'COLLECTING_EVIDENCE',
        attempts: { increment: 1 },
        startedAt: current.startedAt ?? now,
        due: new Date(+now + 135000),
      },
    });
    if (!won.count) return;
    await tx.investigationExecution.create({
      data: { investigationId: id, attempt: current.attempts + 1 },
    });
    return tx.incidentInvestigation.findUniqueOrThrow({ where: { id } });
  });
  if (!row) return;
  const { attempts, workspaceId, incidentId } = row;
  const fence = { id, attempts, ...active };
  const execution = { investigationId: id, attempt: attempts };
  async function finish(
    error: string | null,
    data: Prisma.IncidentInvestigationUpdateManyMutationInput = {},
  ) {
    const now = new Date();
    const retry =
      error && ['TEMPORARY', 'RATE_LIMIT'].includes(error) && attempts < env.AI_MAX_ATTEMPTS;
    const status = retry ? 'QUEUED' : error ? 'FAILED' : 'COMPLETED';
    await db.$transaction(async (tx) => {
      const saved = await tx.incidentInvestigation.updateMany({
        where: { ...fence, due: { gt: new Date() } },
        data: {
          ...data,
          status,
          failure: error,
          completedAt: retry ? null : now,
          durationMs: +now - +row!.startedAt!,
          due: new Date(+now + (error === 'RATE_LIMIT' ? 60000 : 3000) * 2 ** (attempts - 1)),
        },
      });
      if (!saved.count) return;
      await tx.investigationExecution.updateMany({
        where: execution,
        data: {
          error,
          endedAt: now,
          ...(!error
            ? {
                inputTokens: Number.isInteger(data.inputTokens) ? Number(data.inputTokens) : null,
                outputTokens: Number.isInteger(data.outputTokens)
                  ? Number(data.outputTokens)
                  : null,
                totalTokens: Number.isInteger(data.tokens) ? Number(data.tokens) : null,
              }
            : {}),
        },
      });
      if (retry) return;
      const cfg = await tx.investigationSettings.findUnique({ where: { workspaceId } });
      const members = await tx.workspaceMember.findMany({
        where: { workspaceId, workspace: { archivedAt: null } },
      });
      const eventType = error
        ? 'INVESTIGATION_FAILED'
        : cfg?.review
          ? 'INVESTIGATION_REVIEW_REQUIRED'
          : 'INVESTIGATION_COMPLETED';
      await tx.notification.createMany({
        skipDuplicates: true,
        data: members.map((m) => ({
          type: 'INCIDENT',
          investigationId: id,
          recipientMemberId: m.id,
          userId: m.userId,
          dispatchPending: true,
          title: eventType.replaceAll('_', ' '),
          message: 'Review incident ' + incidentId.slice(0, 8),
          metadata: { workspaceId, incidentId, eventType },
        })),
      });
    });
  }
  try {
    if (attempts > env.AI_MAX_ATTEMPTS) return finish('INTERRUPTED');
    if (env.AI_INVESTIGATION_ENABLED !== 'true' || !(await member(row))) return finish('DISABLED');
    const { evidence, tools } = await collect(row, row.requesterId!);
    if (
      !evidence.some((e) => e.kind === 'INCIDENT') ||
      !evidence.some((e) => ['HEALTH_CHECK_RESULT', 'ALERT_EVALUATION'].includes(e.kind))
    )
      return finish('INPUT_LIMIT');
    const ready = await db.$transaction(async (tx) => {
      const won = await tx.incidentInvestigation.updateMany({
        where: { ...fence, due: { gt: new Date() } },
        data: { status: 'ANALYZING' },
      });
      if (!won.count) return false;
      await tx.investigationEvidence.deleteMany({ where: { investigationId: id } });
      await tx.investigationEvidence.createMany({
        data: evidence.map((e) => ({ ...e, investigationId: id })),
      });
      await tx.investigationExecution.updateMany({ where: execution, data: { tools } });
      return true;
    });
    if (!ready) return;
    if (!(await member(row))) return finish('ACCESS_REVOKED');
    if (
      !(await db.incidentInvestigation.findFirst({
        where: { ...fence, due: { gt: new Date(Date.now() + 95000) } },
      }))
    )
      return finish('TEMPORARY');
    const payload = evidence.map(({ label, kind, content }) => ({
      label,
      kind,
      value: JSON.stringify(content),
    }));
    const allowed = await db.$transaction(async (tx) => {
      await lock(tx, workspaceId);
      const b = await budget(workspaceId, tx);
      if (b.charged + reservation > b.limit) return false;
      const claimed = await tx.investigationExecution.updateMany({
        where: {
          ...execution,
          endedAt: null,
          dispatchedAt: null,
          investigation: { ...fence, due: { gt: new Date(Date.now() + 95000) } },
        },
        data: { reserved: reservation, dispatchedAt: new Date() },
      });
      return claimed.count === 1;
    });
    if (!allowed) return finish('TOKEN_BUDGET');
    const result = await call(
      'investigate',
      { model: row.model, evidence: payload },
      responseSchema(evidence.map((e) => e.label)),
    );
    if ('error' in result) return finish(result.error);
    const { report, ...usage } = result;
    if (!(await member(row))) return finish('ACCESS_REVOKED');
    const measured = evidence.find((e) =>
      ['ALERT_EVALUATION', 'HEALTH_CHECK_RESULT'].includes(e.kind),
    );
    if (!measured) return finish('INSUFFICIENT_EVIDENCE');
    const impact = evidence.filter((e) => e.kind === 'TELEMETRY_AGGREGATE').map((e) => e.label);
    const documentation = evidence.filter((e) => e.kind === 'KNOWLEDGE_CHUNK').map((e) => e.label);
    return finish(null, {
      ...usage,
      result: {
        ...report,
        summary: [evidence[0].label, measured.label],
        impact,
        documentation,
        approvalRequired: true,
      },
    });
  } catch {
    return finish('TEMPORARY');
  }
}
