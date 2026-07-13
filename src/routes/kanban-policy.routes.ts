import { Router } from 'express';
import { getPolicies, updatePolicies } from '../controllers/kanban-policy.controller.js';

export const kanbanPolicyRouter = Router();

kanbanPolicyRouter.get('/', getPolicies);
kanbanPolicyRouter.put('/', updatePolicies);
