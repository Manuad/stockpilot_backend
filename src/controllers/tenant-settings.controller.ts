import type { Request, Response, NextFunction } from 'express';
import { db } from '../config/index.js';
import { tenantRepository } from '../repositories/tenant.repository.js';

export async function getTenantSettings(req: Request, res: Response, next: NextFunction) {
  try {
    const tenant = await tenantRepository(db).findById(req.tenant!.id);
    if (!tenant) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tenant no encontrado' } }); return; }
    res.json({ data: { tierProximityThreshold: tenant.tierProximityThreshold } });
  } catch (e) {
    next(e);
  }
}

export async function updateTenantSettings(req: Request, res: Response, next: NextFunction) {
  try {
    const { tierProximityThreshold } = req.body as { tierProximityThreshold?: unknown };
    const threshold = Number(tierProximityThreshold);
    if (!Number.isFinite(threshold) || threshold <= 0) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'tierProximityThreshold debe ser un número positivo' } });
      return;
    }
    const tenant = await tenantRepository(db).updateTierProximityThreshold(req.tenant!.id, threshold);
    res.json({ data: { tierProximityThreshold: tenant.tierProximityThreshold } });
  } catch (e) {
    next(e);
  }
}
