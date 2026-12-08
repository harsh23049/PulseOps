import type { WorkspaceRole } from '../types/workspace.types';

const ROLE_STYLES: Record<WorkspaceRole, string> = {
  OWNER: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  ADMIN: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  MEMBER: 'border-slate-600 bg-slate-800/70 text-slate-300',
};

export function RoleBadge({ role }: { role: WorkspaceRole }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${ROLE_STYLES[role]}`}
    >
      {role}
    </span>
  );
}
