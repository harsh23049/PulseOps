import type { Request, Response } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../utils/apiResponse';
import { monitoringService } from './monitoring.service';
import {
  monitoringOverviewQuerySchema,
  monitoringPaginatedQuerySchema,
} from './monitoring.validation';

const paramsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
});

export const monitoringController = {
  async overview(req: Request, res: Response) {
    const { workspaceId, projectId } = paramsSchema.parse(req.params);
    const { environmentId, range } = monitoringOverviewQuerySchema.parse(req.query);

    const data = await monitoringService.getOverview({
      workspaceId,
      projectId,
      environmentId,
      range,
    });

    return sendSuccess(res, data);
  },

  async endpoints(req: Request, res: Response) {
    const { workspaceId, projectId } = paramsSchema.parse(req.params);
    const { environmentId, range, page, limit } = monitoringPaginatedQuerySchema.parse(req.query);

    const data = await monitoringService.getEndpoints({
      workspaceId,
      projectId,
      environmentId,
      range,
      page,
      limit,
    });

    return sendSuccess(res, data);
  },

  async errors(req: Request, res: Response) {
    const { workspaceId, projectId } = paramsSchema.parse(req.params);
    const { environmentId, range, page, limit } = monitoringPaginatedQuerySchema.parse(req.query);

    const data = await monitoringService.getRecentErrors({
      workspaceId,
      projectId,
      environmentId,
      range,
      page,
      limit,
    });

    return sendSuccess(res, data);
  },
};
