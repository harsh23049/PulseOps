import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/apiResponse';
import { list, history, detail, type History } from './incidents.repository';
import { filters, page, uuid, type Action } from './incidents.validation';
import { change } from './incidents.service';

export const overview = (summary = false) =>
  asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await list(req.workspaceContext!.workspaceId, filters.parse(req.query), summary),
    ),
  );
export const get = (kind?: History) =>
  asyncHandler(async (req, res) => {
    const workspace = req.workspaceContext!.workspaceId,
      id = uuid.parse(req.params.incidentId);
    return sendSuccess(
      res,
      kind
        ? await history(workspace, id, kind, page.parse(req.query))
        : await detail(workspace, id),
    );
  });
export const mutate = (action: Action) =>
  asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await change(
        req.workspaceContext!.workspaceId,
        uuid.parse(req.params.incidentId),
        req.user!.id,
        action,
        req.body,
      ),
      action === 'comments' ? 201 : 200,
    ),
  );
