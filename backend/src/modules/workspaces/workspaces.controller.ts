import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import { workspacesService } from './workspaces.service';
import {
  acceptInvitationSchema,
  changeMemberRoleSchema,
  createWorkspaceSchema,
  inviteMemberSchema,
  transferOwnershipSchema,
  updateWorkspaceSchema,
  uuidParamSchema,
} from './workspaces.validation';

export const workspacesController = {
  async create(req: Request, res: Response): Promise<Response> {
    const input = createWorkspaceSchema.parse(req.body);
    const workspace = await workspacesService.createWorkspace(req.user!.id, input);
    return sendSuccess(res, { workspace }, 201);
  },

  async listMy(req: Request, res: Response): Promise<Response> {
    const workspaces = await workspacesService.listMyWorkspaces(req.user!.id);
    return sendSuccess(res, { workspaces });
  },

  async getOne(req: Request, res: Response): Promise<Response> {
    const workspace = await workspacesService.getWorkspace(
      req.workspaceContext!.workspaceId,
      req.workspaceContext!.role,
    );
    return sendSuccess(res, { workspace });
  },

  async update(req: Request, res: Response): Promise<Response> {
    const input = updateWorkspaceSchema.parse(req.body);
    const workspace = await workspacesService.updateWorkspace(
      req.workspaceContext!.workspaceId,
      req.workspaceContext!.role,
      input,
    );
    return sendSuccess(res, { workspace });
  },

  async archive(req: Request, res: Response): Promise<Response> {
    const result = await workspacesService.archiveWorkspace(req.workspaceContext!.workspaceId);
    return sendSuccess(res, result);
  },

  async listMembers(req: Request, res: Response): Promise<Response> {
    const members = await workspacesService.listMembers(req.workspaceContext!.workspaceId);
    return sendSuccess(res, { members });
  },

  async changeMemberRole(req: Request, res: Response): Promise<Response> {
    const memberId = uuidParamSchema.parse(req.params.memberId);
    const input = changeMemberRoleSchema.parse(req.body);
    const member = await workspacesService.changeMemberRole({
      workspaceId: req.workspaceContext!.workspaceId,
      actorRole: req.workspaceContext!.role,
      memberId,
      newRole: input.role,
    });
    return sendSuccess(res, { member });
  },

  async removeMember(req: Request, res: Response): Promise<Response> {
    const memberId = uuidParamSchema.parse(req.params.memberId);
    const result = await workspacesService.removeMember({
      workspaceId: req.workspaceContext!.workspaceId,
      actorRole: req.workspaceContext!.role,
      memberId,
    });
    return sendSuccess(res, result);
  },

  async transferOwnership(req: Request, res: Response): Promise<Response> {
    const input = transferOwnershipSchema.parse(req.body);
    const result = await workspacesService.transferOwnership({
      workspaceId: req.workspaceContext!.workspaceId,
      currentOwnerUserId: req.user!.id,
      targetUserId: input.targetUserId,
    });
    return sendSuccess(res, result);
  },

  async inviteMember(req: Request, res: Response): Promise<Response> {
    const input = inviteMemberSchema.parse(req.body);
    const result = await workspacesService.inviteMember({
      workspaceId: req.workspaceContext!.workspaceId,
      actorUserId: req.user!.id,
      actorRole: req.workspaceContext!.role,
      email: input.email,
      role: input.role,
    });
    return sendSuccess(res, result, 201);
  },

  async listInvitations(req: Request, res: Response): Promise<Response> {
    const invitations = await workspacesService.listPendingInvitations(
      req.workspaceContext!.workspaceId,
    );
    return sendSuccess(res, { invitations });
  },

  async revokeInvitation(req: Request, res: Response): Promise<Response> {
    const invitationId = uuidParamSchema.parse(req.params.invitationId);
    const result = await workspacesService.revokeInvitation(
      req.workspaceContext!.workspaceId,
      invitationId,
    );
    return sendSuccess(res, result);
  },

  async acceptInvitation(req: Request, res: Response): Promise<Response> {
    const input = acceptInvitationSchema.parse(req.body);
    const workspace = await workspacesService.acceptInvitation(req.user!.id, input.token);
    return sendSuccess(res, { workspace });
  },

  async acceptInvitationById(req: Request, res: Response): Promise<Response> {
    const invitationId = uuidParamSchema.parse(req.params.id);
    const workspace = await workspacesService.acceptInvitationById(req.user!.id, invitationId);
    return sendSuccess(res, { workspace });
  },

  async declineInvitationById(req: Request, res: Response): Promise<Response> {
    const invitationId = uuidParamSchema.parse(req.params.id);
    const result = await workspacesService.declineInvitationById(req.user!.id, invitationId);
    return sendSuccess(res, result);
  },
};
