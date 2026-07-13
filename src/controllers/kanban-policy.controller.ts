import type { RequestHandler } from 'express';
import { kanbanPolicyService } from '../services/kanban-policy.service.js';

export const getPolicies: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = req.tenant!.id;
    const policies = await kanbanPolicyService.getPolicies(tenantId);
    res.json({ data: policies });
  } catch (e) {
    next(e);
  }
};

export const updatePolicies: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = req.tenant!.id;
    const actorId = req.tenant!.actorId;
    const { policies } = req.body as { policies?: unknown };

    if (!Array.isArray(policies)) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'El campo "policies" debe ser un array.' } });
      return;
    }

    const updated = await kanbanPolicyService.updatePolicies(tenantId, actorId, { policies });
    res.json({ data: updated });
  } catch (e) {
    next(e);
  }
};
