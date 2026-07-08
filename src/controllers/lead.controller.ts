import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import * as leadService from '../services/lead.service.js';
import type { CreateLeadDto } from '../models/lead.model.js';

const createSchema = z.object({
  name: z.string().min(1).max(300),
  address: z.string().min(1).max(500),
  phone: z.string().min(1).max(30),
  rating: z.number().min(0).max(5).optional(),
  reviewsCount: z.number().int().min(0).optional(),
  priority: z.number().int().min(1).max(5).optional(),
  assignedTo: z.string().uuid().optional(),
});

export async function createLead(req: Request, res: Response, next: NextFunction) {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const dto: CreateLeadDto = {
      name: d.name,
      address: d.address,
      phone: d.phone,
      ...(d.rating !== undefined ? { rating: d.rating } : {}),
      ...(d.reviewsCount !== undefined ? { reviewsCount: d.reviewsCount } : {}),
      ...(d.priority !== undefined ? { priority: d.priority } : {}),
      ...(d.assignedTo !== undefined ? { assignedTo: d.assignedTo } : {}),
    };
    const lead = await leadService.createLead(req.tenant!.id, dto);
    res.status(201).json({ data: lead });
  } catch (e) {
    next(e);
  }
}
