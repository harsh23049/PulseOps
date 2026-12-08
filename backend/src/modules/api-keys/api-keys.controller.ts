import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import { uuidParamSchema } from '../workspaces/workspaces.validation';
import { apiKeysService } from './api-keys.service';
import { createApiKeySchema, rotateApiKeySchema } from './api-keys.validation';

export const apiKeysController = {
  async list(req: Request, res: Response): Promise<Response> {
    const projectId = uuidParamSchema.parse(req.params.projectId);
    const environmentId = uuidParamSchema.parse(req.params.environmentId);

    const apiKeys = await apiKeysService.listKeys({
      workspaceId: req.workspaceContext!.workspaceId,
      projectId,
      environmentId,
    });

    return sendSuccess(res, { apiKeys });
  },

  async create(req: Request, res: Response): Promise<Response> {
    const projectId = uuidParamSchema.parse(req.params.projectId);
    const environmentId = uuidParamSchema.parse(req.params.environmentId);
    const input = createApiKeySchema.parse(req.body);

    const result = await apiKeysService.createKey({
      workspaceId: req.workspaceContext!.workspaceId,
      projectId,
      environmentId,
      name: input.name,
      expiresInDays: input.expiresInDays,
    });

    return sendSuccess(res, result, 201);
  },

  async revoke(req: Request, res: Response): Promise<Response> {
    const projectId = uuidParamSchema.parse(req.params.projectId);
    const environmentId = uuidParamSchema.parse(req.params.environmentId);
    const keyId = uuidParamSchema.parse(req.params.keyId);

    const apiKey = await apiKeysService.revokeKey({
      workspaceId: req.workspaceContext!.workspaceId,
      projectId,
      environmentId,
      keyId,
    });

    return sendSuccess(res, { apiKey });
  },

  async rotate(req: Request, res: Response): Promise<Response> {
    const projectId = uuidParamSchema.parse(req.params.projectId);
    const environmentId = uuidParamSchema.parse(req.params.environmentId);
    const keyId = uuidParamSchema.parse(req.params.keyId);
    const input = rotateApiKeySchema.parse(req.body ?? {});

    const result = await apiKeysService.rotateKey({
      workspaceId: req.workspaceContext!.workspaceId,
      projectId,
      environmentId,
      keyId,
      name: input.name,
      expiresInDays: input.expiresInDays,
    });

    return sendSuccess(res, result, 201);
  },
};
