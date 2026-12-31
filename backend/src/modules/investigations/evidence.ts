import type { IncidentInvestigation, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma as db } from '../../infrastructure/database/prisma';
import { env } from '../../config/env';
import { detail } from '../incidents/incidents.repository';
import { retrieve } from '../knowledge-base/knowledge.service';

// Project only known engineering terms from untrusted text. Never send raw routes or comments.
const vocabulary = new Set(
  'no not without never before after during despite healthy failed because denied refused exhausted connections tls dns rollback retry retries api server error errors spike failures failure failed unavailable service availability health check timeout latency response slow time high elevated rate request requests connection connections pooling pool saturation exhaustion database sql query queue backlog cache memory cpu pressure network upstream downstream dependency dependencies outage recovery recovered rollback release deployment version increase decrease limit retry retries traffic load capacity status inspect verify reduce restore restart monitor trace logs authentication payment checkout login billing gateway proxy redis postgres worker incident resolved'.split(
    ' ',
  ),
);
export function terms(text?: string | null) {
  return (
    text
      ?.toLowerCase()
      .replace(/\S*[@:=/0-9]\S*/g, ' ')
      .match(/[a-z]+/g) ?? []
  )
    .filter((w) => vocabulary.has(w))
    .slice(0, 32)
    .join(' ');
}
const timestamp = z.string().datetime();
const number = z.number().finite();
const token = z.string().max(80);
const topic = z.string().max(500);
const status = number.nullable();
const observed = { scheduledAt: timestamp, status, latencyMs: status, failure: token.nullable() };
const counts = z.array(z.tuple([topic, number])).max(12);
// Validate serialized projections before persisting or sending any field to Python.
const schemas = {
  INCIDENT: z
    .object({
      title: topic,
      description: topic,
      severity: token,
      status: token,
      active: z.boolean(),
      detectedAt: timestamp,
      recoveredAt: timestamp.nullable(),
      timeline: z.array(z.object({ type: token, createdAt: timestamp }).strict()).max(5),
      comments: z.array(topic).max(5),
      resolution: topic,
    })
    .strict(),
  ALERT_EVALUATION: z
    .object({
      metric: token,
      threshold: number,
      operator: token,
      value: status,
      samples: number,
      from: timestamp,
      to: timestamp,
      currentRule: z.object({ breaches: number, breachCount: number, version: number }).strict(),
      related: z
        .array(
          z
            .object({
              scheduledAt: timestamp,
              value: status,
              outcome: token,
              state: token,
              event: z.object({ type: token }).strict().nullable(),
            })
            .strict(),
        )
        .max(5),
    })
    .strict(),
  HEALTH_CHECK_RESULT: z
    .object({
      ...observed,
      expectedStatus: number,
      check: z.object({ state: token, failures: number, failureCount: number }).strict(),
      observations: z
        .array(z.object({ ...observed, transition: token.nullable() }).strict())
        .max(6),
    })
    .strict(),
  TELEMETRY_AGGREGATE: z
    .object({
      from: timestamp,
      to: timestamp,
      capped: z.boolean(),
      requests: number,
      errors: number,
      errorPercent: status,
      statuses: counts,
      affected: counts,
      averageMs: status,
      p50: status,
      p95: status,
      p99: status,
    })
    .strict(),
  HISTORICAL_INCIDENT: z
    .object({
      at: timestamp,
      title: topic,
      description: topic,
      status: token,
      humanResolution: topic,
    })
    .strict(),
  KNOWLEDGE_CHUNK: z
    .object({
      documentId: z.string().uuid(),
      version: number,
      page: status,
      section: topic,
      sequence: number,
      score: number,
      topics: topic,
    })
    .strict(),
};
type Evidence = {
  label: string;
  kind: keyof typeof schemas;
  reference: string;
  content: Prisma.InputJsonObject;
};
export async function collect(
  row: Pick<IncidentInvestigation, 'workspaceId' | 'projectId' | 'environmentId' | 'incidentId'>,
  userId: string,
) {
  const { workspaceId, projectId, environmentId, incidentId } = row;
  z.object({
    workspaceId: z.string().uuid(),
    projectId: z.string().uuid(),
    environmentId: z.string().uuid(),
    incidentId: z.string().uuid(),
    userId: z.string().uuid(),
  })
    .strict()
    .parse({ workspaceId, projectId, environmentId, incidentId, userId });
  const scope = { workspaceId, projectId, environmentId };
  const start = Date.now();
  const evidence: Evidence[] = [];
  const tools: { kind: string; ms: number; count: number }[] = [];
  let last = start,
    bytes = 0,
    limited = false;
  function add(kind: Evidence['kind'], reference: string, values: object) {
    const content = JSON.parse(JSON.stringify(values)) as Prisma.InputJsonObject;
    const entry = { kind, reference, content, label: 'E' + (evidence.length + 1) };
    schemas[kind].parse(content);
    const size = Buffer.byteLength(JSON.stringify(entry));
    if (size > 2300 || bytes + size > env.AI_EVIDENCE_BYTES || evidence.length >= 16) {
      limited = true;
      return;
    }
    bytes += size;
    evidence.push(entry);
  }
  function record(kind: string) {
    const now = Date.now();
    tools.push({ kind, count: evidence.filter((e) => e.kind === kind).length, ms: now - last });
    last = now;
    if (now - start > 20000) throw Error('collection deadline');
  }
  const i = await detail(workspaceId, incidentId);
  const source = i.rule ?? i.healthCheck!;
  if (source.environment.id !== environmentId || source.environment.project.id !== projectId)
    throw Error('scope');
  const recent = { where: { incidentId }, orderBy: { createdAt: 'desc' as const }, take: 5 };
  const timeline = await db.incidentEvent.findMany({
    ...recent,
    select: { type: true, createdAt: true },
  });
  const comments = await db.incidentComment.findMany({ ...recent, select: { body: true } });
  add('INCIDENT', incidentId, {
    title: terms(i.title),
    description: terms(i.description),
    severity: i.severity,
    status: i.status,
    active: i.conditionActive,
    detectedAt: i.detectedAt,
    recoveredAt: i.recoveredAt,
    timeline,
    comments: comments.map((c) => terms(c.body).slice(0, 90)),
    resolution: terms(i.resolutionNotes),
  });
  record('INCIDENT');
  if (i.trigger && i.ruleId) {
    const a = i.trigger.evaluation;
    const rule = await db.alertRule.findUniqueOrThrow({
      where: { id: i.ruleId },
      select: { breaches: true, breachCount: true, version: true },
    });
    const related = await db.alertEvaluation.findMany({
      where: { ruleId: i.ruleId, version: a.version, scheduledAt: { gte: a.scheduledAt } },
      orderBy: { scheduledAt: 'desc' },
      take: 5,
      select: {
        scheduledAt: true,
        value: true,
        outcome: true,
        state: true,
        event: { select: { type: true } },
      },
    });
    add('ALERT_EVALUATION', a.id, {
      metric: a.metric,
      threshold: a.threshold,
      operator: a.operator,
      value: a.value,
      samples: a.samples,
      from: a.windowStart,
      to: a.scheduledAt,
      currentRule: rule,
      related,
    });
    record('ALERT_EVALUATION');
  }
  if (i.healthTrigger && i.healthCheckId) {
    const check = await db.healthCheck.findUniqueOrThrow({
      where: { id: i.healthCheckId },
      select: { state: true, failures: true, failureCount: true },
    });
    const observations = await db.healthCheckResult.findMany({
      where: { checkId: i.healthCheckId, scheduledAt: { gte: new Date(+i.detectedAt - 300000) } },
      orderBy: { scheduledAt: 'desc' },
      take: 6,
      select: { scheduledAt: true, status: true, latencyMs: true, failure: true, transition: true },
    });
    const { scheduledAt, status, failure, expectedStatus, latencyMs } = i.healthTrigger;
    add('HEALTH_CHECK_RESULT', i.healthTrigger.id, {
      scheduledAt,
      status,
      failure,
      expectedStatus,
      latencyMs,
      check,
      observations,
    });
    record('HEALTH_CHECK_RESULT');
  }
  for (const offset of [-300000, 0]) {
    const from = new Date(+i.detectedAt + offset),
      to = new Date(Math.min(Date.now(), +from + 300000));
    if (to <= from) continue;
    const rows = await db.telemetryEvent.findMany({
      where: { ...scope, timestamp: { gte: from, lt: to } },
      select: { statusCode: true, durationMs: true, route: true, method: true },
      orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      take: 2001,
    });
    const capped = rows.length > 2000;
    if (capped) rows.pop();
    const n = rows.length;
    const times = rows.map((r) => r.durationMs).sort((a, b) => a - b);
    const percentile = (p: number) => times[Math.ceil(p * n) - 1] ?? null;
    const statuses: Record<number, number> = {};
    const endpoints = new Map<string, number>();
    let errors = 0;
    for (const r of rows) {
      statuses[r.statusCode] = (statuses[r.statusCode] ?? 0) + 1;
      if (r.statusCode >= 400) {
        errors++;
        const key =
          (/^(GET|POST|HEAD|PUT|PATCH|DELETE|OPTIONS)$/.test(r.method) ? r.method : 'HTTP') +
          ' ' +
          (terms(r.route.replaceAll('/', ' ')).slice(0, 60) || 'other');
        endpoints.set(key, (endpoints.get(key) ?? 0) + 1);
      }
    }
    add('TELEMETRY_AGGREGATE', offset ? 'before' : 'after', {
      from,
      to,
      capped,
      requests: n,
      errors,
      errorPercent: n ? (100 * errors) / n : null,
      statuses: Object.entries(statuses)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12),
      affected: [...endpoints].sort((a, b) => b[1] - a[1]).slice(0, 5),
      averageMs: n ? times.reduce((a, b) => a + b, 0) / n : null,
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
    });
  }
  record('TELEMETRY_AGGREGATE');
  const past = await db.incident.findMany({
    where: {
      detectedAt: { lt: i.detectedAt },
      ...(i.ruleId ? { ruleId: i.ruleId } : { healthCheckId: i.healthCheckId }),
    },
    orderBy: { detectedAt: 'desc' },
    take: 3,
  });
  for (const p of past)
    add('HISTORICAL_INCIDENT', p.id, {
      at: p.detectedAt,
      title: terms(p.title),
      description: terms(p.description),
      status: p.status,
      humanResolution: terms(p.resolutionNotes),
    });
  record('HISTORICAL_INCIDENT');
  let retrieval = 'available';
  const query = [
    terms(i.title),
    terms(i.description),
    i.trigger?.evaluation.metric.replaceAll('_', ' '),
    i.healthTrigger?.failure,
    i.healthTrigger?.status,
    'API troubleshooting',
  ]
    .join(' ')
    .slice(0, 500);
  try {
    const hits = await retrieve(workspaceId, userId, {
      projectId,
      environmentId,
      query,
      limit: 3,
      threshold: 0.25,
      budget: 3000,
    });
    for (const h of hits.results)
      add('KNOWLEDGE_CHUNK', h.citation, {
        documentId: h.documentId,
        version: h.version,
        page: h.page,
        section: terms(h.heading),
        sequence: h.sequence,
        score: h.score,
        topics: terms(h.content),
      });
    if (!hits.results.length) retrieval = 'empty';
  } catch {
    retrieval = 'unavailable';
  }
  record('KNOWLEDGE_CHUNK');
  return { evidence, tools: { steps: tools, bytes, limited, retrieval } };
}
