import { IncidentSeverity, IncidentSource, IncidentStatus } from '@prisma/client';
import { z } from 'zod';
export const uuid = z.string().uuid();
const severity = z.nativeEnum(IncidentSeverity);
export const page = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
const date = z.string().datetime({ offset: true }).pipe(z.coerce.date()).optional();
export const filters = page
  .extend({
    projectId: uuid.optional(),
    environmentId: uuid.optional(),
    assigneeId: uuid.optional(),
    severity: severity.optional(),
    status: z.nativeEnum(IncidentStatus).optional(),
    source: z.nativeEnum(IncidentSource).optional(),
    from: date,
    to: date,
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, 'Invalid date range');
export type Filters = z.infer<typeof filters>;
const version = z.number().int().positive().max(2147483647);
const note = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((s) => !s.includes('\0'));
const actions = {
  acknowledge: z.object({ version }).strict(),
  resolve: z.object({ version, resolutionNotes: note.optional() }).strict(),
  assign: z.object({ version, assigneeId: uuid.nullable() }).strict(),
  severity: z.object({ version, severity }).strict(),
  comments: z.object({ body: note }).strict(),
};
export type Action = keyof typeof actions;

export function parseAction(action: Action, input: unknown) {
  switch (action) {
    case 'assign':
      return { kind: action, ...actions.assign.parse(input) };
    case 'resolve':
      return { kind: action, ...actions.resolve.parse(input) };
    case 'severity':
      return { kind: action, ...actions.severity.parse(input) };
    case 'comments':
      return { kind: action, ...actions.comments.parse(input) };
    case 'acknowledge':
      return { kind: action, ...actions.acknowledge.parse(input) };
  }
}
