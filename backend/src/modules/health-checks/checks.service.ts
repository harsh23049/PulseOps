import type { HealthCheck } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../infrastructure/database/prisma';
import { AppError } from '../../utils/AppError';
import { config, patch, fields } from './checks.validation';
import { destination } from './probe';

export const hidden = { leaseId: true, leaseUntil: true } as const;
export async function find(environmentId: string, id: string) {
  const row = await prisma.healthCheck.findFirst({
    where: { environmentId, id, archivedAt: null },
    omit: hidden,
  });
  if (!row) throw new AppError('Health check not found', 404, 'CHECK_NOT_FOUND');
  return row;
}
export async function save(
  workspaceId: string,
  environmentId: string,
  input: unknown,
  existing?: Omit<HealthCheck, 'leaseId' | 'leaseUntil'>,
  archive = false,
) {
  const changes = existing
    ? patch.parse(archive ? { version: existing.version, enabled: false } : input)
    : null;
  const conflict = new AppError('Check changed. Refresh and retry.', 409, 'CHECK_CONFLICT');
  if (changes && changes.version !== existing?.version) throw conflict;
  const stopping = existing && changes?.enabled === false && Object.keys(changes).length === 2;
  if (!stopping && env.NODE_ENV === 'production' && !env.CHECK_SCHEDULER_ENABLED)
    throw new AppError('Uptime probes require isolated network egress', 503, 'CHECKS_DISABLED');
  const data = stopping
    ? { enabled: false as const }
    : config.parse(existing ? fields.parse({ ...existing, ...changes }) : input);
  // Always allow stopping a target whose DNS has become unsafe.
  if ('url' in data) {
    try {
      await destination(data.url, AbortSignal.timeout(3000));
    } catch {
      throw new AppError(
        'Use a resolvable public HTTP or HTTPS URL on its default port without credentials, query, or fragment.',
        400,
        'INVALID_TARGET',
      );
    }
  }
  const reset = {
    ...data,
    state: data.enabled ? ('UNKNOWN' as const) : ('DISABLED' as const),
    nextCheckAt: data.enabled ? new Date(Date.now() + data.intervalSeconds * 1000) : null,
  };
  return prisma.$transaction(async (tx) => {
    if (!existing && 'url' in reset) {
      await tx.$queryRaw`SELECT id FROM workspaces WHERE id=${workspaceId}::uuid FOR UPDATE`;
      const live = { archivedAt: null };
      if (
        (await tx.healthCheck.count({ where: { ...live, environmentId } })) >=
          env.CHECK_ENV_LIMIT ||
        (await tx.healthCheck.count({
          where: { ...live, environment: { project: { workspaceId } } },
        })) >= env.CHECK_WORKSPACE_LIMIT
      )
        throw new AppError('Health check quota reached', 409, 'CHECK_LIMIT');
      return tx.healthCheck.create({ data: { ...reset, environmentId }, omit: hidden });
    }
    if (!existing) throw conflict;
    const [row] = await tx.healthCheck.updateManyAndReturn({
      where: { environmentId, id: existing.id, version: existing.version, archivedAt: null },
      data: {
        ...reset,
        version: { increment: 1 },
        archivedAt: archive ? new Date() : null,
        failures: 0,
        successes: 0,
        active: false,
        notifyAfter: null,
        lastCheckedAt: null,
      },
      omit: hidden,
    });
    if (!row) throw conflict;
    const incidents = await tx.incident.updateManyAndReturn({
      where: {
        healthCheckId: row.id,
        OR: [{ status: { not: 'RESOLVED' } }, { conditionActive: true }],
      },
      data: { conditionActive: false, version: { increment: 1 } },
    });
    await tx.incidentEvent.createMany({
      data: incidents.map((i) => ({
        incidentId: i.id,
        type: archive ? 'CHECK_ARCHIVED' : row.enabled ? 'CHECK_CHANGED' : 'CHECK_DISABLED',
        metadata: { version: row.version },
      })),
    });
    return row;
  });
}
