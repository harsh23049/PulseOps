import type { IncidentEventType, Prisma } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';
import { AppError } from '../../utils/AppError';
import { notificationsRepository } from '../notifications/notifications.repository';
import { deliverIncidents } from '../notifications/notifications.service';
import { parseAction, type Action } from './incidents.validation';
import { detail } from './incidents.repository';

export async function change(
  workspaceId: string,
  id: string,
  userId: string,
  action: Action,
  input: unknown,
) {
  const values = parseAction(action, input);
  const conflict = new AppError(
    'Incident changed or action unavailable. Refresh and retry.',
    409,
    'INCIDENT_CONFLICT',
  );
  const { result, ids } = await prisma.$transaction(async (tx) => {
    const actor = await tx.workspaceMember.findUniqueOrThrow({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { user: { select: { name: true } } },
    });
    const actorName = actor.user.name;
    const current = await detail(workspaceId, id, tx);
    const common = { incidentId: id, actorId: userId, actorName };
    if ('body' in values) {
      const comment = await tx.incidentComment.create({
        data: { incidentId: id, authorId: userId, authorName: actorName, body: values.body },
      });
      await tx.incidentEvent.create({
        data: { ...common, type: 'COMMENTED', metadata: { commentId: comment.id } },
      });
      return { result: comment, ids: [] };
    }
    if (current.status === 'RESOLVED' || current.version !== values.version) throw conflict;
    let type: IncidentEventType;
    let data: Prisma.IncidentUncheckedUpdateManyInput;
    let metadata: Prisma.InputJsonObject = {};
    let target: string | undefined;
    if ('assigneeId' in values) {
      const { assigneeId } = values;
      if (assigneeId === current.assigneeId) throw conflict;
      if (assigneeId) {
        const rows = await tx.$queryRaw<
          unknown[]
        >`SELECT id FROM workspace_members WHERE id=${assigneeId}::uuid AND workspace_id=${workspaceId}::uuid FOR KEY SHARE`;
        if (!rows.length) throw new AppError('Member not found', 404, 'MEMBER_NOT_FOUND');
        target = assigneeId;
      }
      type = 'ASSIGNED';
      data = { assigneeId };
      metadata = { previous: current.assigneeId, assigneeId };
    } else if ('severity' in values) {
      if (values.severity === current.severity) throw conflict;
      type = 'SEVERITY_CHANGED';
      data = { severity: values.severity };
      metadata = { previous: current.severity, severity: values.severity };
    } else if (values.kind === 'resolve') {
      type = 'RESOLVED';
      data = {
        status: type,
        resolvedAt: new Date(),
        resolvedById: userId,
        resolutionNotes: values.resolutionNotes,
      };
      metadata = { conditionActive: current.conditionActive };
    } else {
      if (current.status !== 'OPEN') throw conflict;
      type = 'ACKNOWLEDGED';
      data = { status: type, acknowledgedAt: new Date(), acknowledgedById: userId };
    }
    const updated = await tx.incident.updateMany({
      where: { id, version: values.version },
      data: { ...data, version: { increment: 1 } },
    });
    if (!updated.count) throw conflict;
    const entry = await tx.incidentEvent.create({ data: { ...common, type, metadata } });
    const ids =
      type === 'ACKNOWLEDGED' || (type === 'ASSIGNED' && !target)
        ? []
        : await notificationsRepository.incident(tx, workspaceId, entry, target);
    return { result: await detail(workspaceId, id, tx), ids };
  });
  await deliverIncidents(ids);
  return result;
}
