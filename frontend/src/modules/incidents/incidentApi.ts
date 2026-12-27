import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../lib/axios';
export type Incident = {
  id: string;
  title: string;
  description: string | null;
  source: string;
  status: string;
  severity: string;
  version: number;
  detectedAt: string;
  recoveredAt: string | null;
  conditionActive: boolean;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  resolutionNotes: string | null;
  assigneeId: string | null;
  assignee: { user: { name: string } } | null;
  rule: {
    name: string;
    archivedAt: string | null;
    enabled: boolean;
    environment: { type: string; project: { name: string } };
  };
};
export type Evidence = {
  type: string;
  notificationSuppressed: boolean;
  evaluation: {
    scheduledAt: string;
    windowStart: string;
    metric: string;
    operator: string;
    threshold: number;
    value: number;
    samples: number;
  };
};
export type Entry = { id: string; createdAt: string } & (
  | { authorName: string; body: string }
  | {
      type: string;
      actorName: string | null;
      metadata: { severity?: string; previous?: string; assigneeId?: string; reason?: string };
      alertEvent?: Evidence;
    }
);
export type Collection<T> = { items: T[]; total: number; limit: number };
export function useIncidents<T>(path: string, params: object = {}) {
  return useQuery({
    queryKey: ['incidents', path, params],
    queryFn: async () => (await apiClient.get<{ data: T }>(path, { params })).data.data,
    refetchInterval: 30000,
    retry: false,
  });
}
