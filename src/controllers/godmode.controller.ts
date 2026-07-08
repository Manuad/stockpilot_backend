import { z } from 'zod';
import type { RequestHandler } from 'express';
import { authService } from '../services/auth.service.js';
import { godmodeService } from '../services/godmode.service.js';

const uuidSchema = z.string().uuid();

export const getHealth: RequestHandler = async (_req, res, next) => {
  try {
    const data = await godmodeService.getHealthData();
    res.status(200).json({ data });
  } catch (err) {
    next(err);
  }
};

export const impersonate: RequestHandler = async (req, res, next) => {
  try {
    const parsed = uuidSchema.safeParse(req.params['tenantId']);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'tenantId debe ser un UUID válido' } });
      return;
    }
    const result = await authService.impersonateTenant(
      req.tenant!.actorId,
      req.tenant!.id,
      parsed.data,
    );
    res.status(200).json({ data: result });
  } catch (err) {
    next(err);
  }
};
