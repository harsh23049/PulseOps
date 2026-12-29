import { investigations } from '../investigations/investigation.routes';
import { Router } from 'express';
import { authenticateSession } from '../../middleware/authenticate';
import { authorizeWorkspace as allow } from '../../middleware/authorizeWorkspace';
import { overview, get, mutate } from './incidents.controller';
export const incidentsRouter = Router({ mergeParams: true });
const router = incidentsRouter;
router.use(authenticateSession);
router.use('/:incidentId/investigations', investigations);
router.get('/', allow('incident:read'), overview());
router.get('/summary', allow('incident:read'), overview(true));
router.get('/:incidentId', allow('incident:read'), get());
for (const kind of ['timeline', 'events', 'comments'] as const)
  router.get('/:incidentId/' + kind, allow('incident:read'), get(kind));
router.post('/:incidentId/comments', allow('incident:comment'), mutate('comments'));
router.post('/:incidentId/resolve', allow('incident:resolve'), mutate('resolve'));
router.post('/:incidentId/acknowledge', allow('incident:acknowledge'), mutate('acknowledge'));
router.post('/:incidentId/assign', allow('incident:manage'), mutate('assign'));
router.post('/:incidentId/severity', allow('incident:manage'), mutate('severity'));
