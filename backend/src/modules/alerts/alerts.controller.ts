import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import { authorizeEnvironment, getRule, changeRule } from './alerts.service';
import { alertsRepository } from './alerts.repository';
import { listQuery, ruleConfig, eventQuery, evaluationQuery } from './alerts.validation';

export const alertsController = {
  async create(req: Request, res: Response) {
    return sendSuccess(
      res,
      await alertsRepository.create(
        await authorizeEnvironment(req.params),
        ruleConfig.parse(req.body),
      ),
      201,
    );
  },
  async list(req: Request, res: Response) {
    return sendSuccess(
      res,
      await alertsRepository.list(
        await authorizeEnvironment(req.params),
        listQuery.parse(req.query),
      ),
    );
  },
  async get(req: Request, res: Response) {
    return sendSuccess(res, await getRule(req.params));
  },
  async update(req: Request, res: Response) {
    return sendSuccess(res, await changeRule(req.params, req.body));
  },
  async archive(req: Request, res: Response) {
    return sendSuccess(res, await changeRule(req.params, null, true));
  },
  async evaluations(req: Request, res: Response) {
    const rule = await getRule(req.params);
    return sendSuccess(
      res,
      await alertsRepository.evaluations(rule.id, evaluationQuery.parse(req.query)),
    );
  },
  async events(req: Request, res: Response) {
    const rule = await getRule(req.params);
    return sendSuccess(res, await alertsRepository.events(rule.id, eventQuery.parse(req.query)));
  },
};
