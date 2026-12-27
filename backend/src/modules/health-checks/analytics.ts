import { Prisma } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';
import type { Range } from './checks.validation';
export function bounds(range: Range, end: Date) {
  const hours = { '1h': 1, '24h': 24, '7d': 168, '30d': 720 }[range];
  return { gte: new Date(end.getTime() - hours * 3600000), lte: end };
}
type Stats = {
  id: string;
  completed: number;
  successful: number;
  failed: number;
  blocked: number;
  missing: number;
  episodes: number;
  average: number | null;
  p95: number | null;
  lastSuccess: Date | null;
  lastFailure: Date | null;
};
export async function analytics(
  environmentId: string,
  ids: string[],
  range: Range,
  end = new Date(),
) {
  if (!ids.length) return [];
  const { gte: start } = bounds(range, end);
  const rows = await prisma.$queryRaw<Stats[]>`
 SELECT c.id,count(r.id)::int completed,
 count(*) FILTER(WHERE r.success)::int successful,
 count(*) FILTER(WHERE NOT r.success AND r.failure <> 'POLICY')::int failed,
 count(*) FILTER(WHERE r.failure='POLICY')::int blocked,
 count(*) FILTER(WHERE r.transition='BREACH')::int episodes,
 avg(r."latencyMs") FILTER(WHERE r.status IS NOT NULL) average,
 percentile_cont(0.95) within group(order by r."latencyMs") FILTER(WHERE r.status IS NOT NULL) p95,
 max(r."executedAt") FILTER(WHERE r.success) "lastSuccess",
 max(r."executedAt") FILTER(WHERE NOT r.success AND r.failure <> 'POLICY') "lastFailure",
 (coalesce(sum(least(r.skipped,greatest(0,floor(extract(epoch from (r."scheduledAt"-${start}::timestamptz))/r."intervalSeconds")))) FILTER(WHERE r.id IS NOT NULL),0)
 + CASE WHEN c."nextCheckAt"<=${end} THEN greatest(0,1+floor(extract(epoch from (${end}::timestamptz-c."nextCheckAt"))/c."intervalSeconds")-greatest(0,ceil(extract(epoch from (${start}::timestamptz-c."nextCheckAt"))/c."intervalSeconds"))) ELSE 0 END)::int missing
 FROM health_checks c LEFT JOIN health_check_results r ON r."checkId"=c.id AND r."executedAt" BETWEEN ${start} AND ${end}
 WHERE c."environmentId"=${environmentId}::uuid AND c.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) GROUP BY c.id`;
  return rows.map((row) => {
    const eligible = row.successful + row.failed;
    const slots = row.completed + row.missing;
    return {
      ...row,
      start,
      end,
      uptime: eligible ? (100 * row.successful) / eligible : null,
      coverage: slots ? (100 * row.completed) / slots : null,
    };
  });
}
