import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import * as tierService from '../services/tier.service.js';

const createSchema = z.object({
  name: z.string().min(1).max(200),
  minBimonthlyConsumption: z.number().min(0),
  fixedDiscountPercentage: z.number().min(0).max(100),
  markupPercentage: z.number().min(0).max(1000).optional(),
  logisticsEnabled: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  minBimonthlyConsumption: z.number().min(0).optional(),
  fixedDiscountPercentage: z.number().min(0).max(100).optional(),
  markupPercentage: z.number().min(0).max(1000).optional(),
  logisticsEnabled: z.boolean().optional(),
});

export async function listTiers(req: Request, res: Response, next: NextFunction) {
  try {
    const tiers = await tierService.listTiers(req.tenant!.id);
    res.json({ data: tiers });
  } catch (e) {
    next(e);
  }
}

export async function createTier(req: Request, res: Response, next: NextFunction) {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const tier = await tierService.createTier(req.tenant!.id, parsed.data);
    res.status(201).json({ data: tier });
  } catch (e) {
    next(e);
  }
}

export async function updateTier(req: Request, res: Response, next: NextFunction) {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const tier = await tierService.updateTier(req.tenant!.id, req.params['id'] as string, parsed.data);
    res.json({ data: tier });
  } catch (e) {
    next(e);
  }
}

export async function deleteTier(req: Request, res: Response, next: NextFunction) {
  try {
    await tierService.deleteTier(req.tenant!.id, req.params['id'] as string);
    res.status(204).send();
  } catch (e) {
    next(e);
  }
}
