import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import { uuidParamSchema } from '../workspaces/workspaces.validation';
import { projectsService } from './projects.service';
import {
  createEnvironmentSchema,
  createProjectSchema,
  updateProjectSchema,
} from './projects.validation';

export const projectsController = {
  async create(req: Request, res: Response): Promise<Response> {
    const input = createProjectSchema.parse(req.body);
    const project = await projectsService.createProject(req.workspaceContext!.workspaceId, input);
    return sendSuccess(res, { project }, 201);
  },

  async list(req: Request, res: Response): Promise<Response> {
    const projects = await projectsService.listProjects(req.workspaceContext!.workspaceId);
    return sendSuccess(res, { projects });
  },

  async getOne(req: Request, res: Response): Promise<Response> {
    const projectId = uuidParamSchema.parse(req.params.projectId);
    const project = await projectsService.getProject(req.workspaceContext!.workspaceId, projectId);
    return sendSuccess(res, { project });
  },

  async update(req: Request, res: Response): Promise<Response> {
    const projectId = uuidParamSchema.parse(req.params.projectId);
    const input = updateProjectSchema.parse(req.body);
    const project = await projectsService.updateProject(
      req.workspaceContext!.workspaceId,
      projectId,
      input,
    );
    return sendSuccess(res, { project });
  },

  async archive(req: Request, res: Response): Promise<Response> {
    const projectId = uuidParamSchema.parse(req.params.projectId);
    const result = await projectsService.archiveProject(
      req.workspaceContext!.workspaceId,
      projectId,
    );
    return sendSuccess(res, result);
  },

  async listEnvironments(req: Request, res: Response): Promise<Response> {
    const projectId = uuidParamSchema.parse(req.params.projectId);
    const environments = await projectsService.listEnvironments(
      req.workspaceContext!.workspaceId,
      projectId,
    );
    return sendSuccess(res, { environments });
  },

  async createEnvironment(req: Request, res: Response): Promise<Response> {
    const projectId = uuidParamSchema.parse(req.params.projectId);
    const input = createEnvironmentSchema.parse(req.body);
    const environment = await projectsService.createEnvironment(
      req.workspaceContext!.workspaceId,
      projectId,
      input.type,
    );
    return sendSuccess(res, { environment }, 201);
  },
};
