import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import * as clientService from '../services/client.service.js';
import type { CreateExternalClientDto, UpdateExternalClientDto } from '../models/client.model.js';

export async function approveTier(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await clientService.approveTierSuggestion(req.tenant!.id, req.tenant!.actorId, req.params['id'] as string);
    res.json({ data: result });
  } catch (e) {
    next(e);
  }
}

export async function rejectTier(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await clientService.rejectTierSuggestion(req.tenant!.id, req.tenant!.actorId, req.params['id'] as string);
    res.json({ data: result });
  } catch (e) {
    next(e);
  }
}

export async function getPendingTierSuggestion(req: Request, res: Response, next: NextFunction) {
  try {
    const suggestion = await clientService.getPendingTierSuggestion(req.tenant!.id, req.params['id'] as string);
    res.json({ data: suggestion });
  } catch (e) {
    next(e);
  }
}

const paymentModeValues = ['prepaid', 'credit'] as const;

const createSchema = z.object({
  name: z.string().min(1).max(200),
  rfc: z.string().min(1).max(50),
  cfdiUse: z.string().max(100).optional(),
  fiscalRegime: z.string().max(200).optional(),
  fiscalAddress: z.string().max(500).optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone1: z.string().max(20).optional(),
  phone2: z.string().max(20).optional(),
  paymentMode: z.enum(paymentModeValues).optional(),
  notes: z.string().max(2000).optional(),
});

const updateSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  rfc: z.string().min(1).max(50).optional(),
  cfdiUse: z.string().max(100).optional(),
  fiscalRegime: z.string().max(200).optional(),
  fiscalAddress: z.string().max(500).optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone1: z.string().max(20).optional(),
  phone2: z.string().max(20).optional(),
  paymentMode: z.enum(paymentModeValues).optional(),
  notes: z.string().max(2000).optional(),
  isActive: z.boolean().optional(),
  customerTierId: z.string().uuid().nullable().optional(),
});

export async function listClients(req: Request, res: Response, next: NextFunction) {
  try {
    const page = parseInt(req.query['page'] as string, 10) || 1;
    const limit = parseInt(req.query['limit'] as string, 10) || 20;
    const rawQ = req.query['q'];
    const params = typeof rawQ === 'string' ? { page, limit, q: rawQ } : { page, limit };
    const { items, total } = await clientService.listClients(req.tenant!.id, params);
    res.json({ data: items, meta: { total, page, limit } });
  } catch (e) {
    next(e);
  }
}

export async function getClient(req: Request, res: Response, next: NextFunction) {
  try {
    const client = await clientService.getClientById(req.tenant!.id, req.params['id'] as string);
    res.json({ data: client });
  } catch (e) {
    next(e);
  }
}

export async function createClient(req: Request, res: Response, next: NextFunction) {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const dto: CreateExternalClientDto = {
      name: d.name,
      rfc: d.rfc,
      ...(d.cfdiUse !== undefined ? { cfdiUse: d.cfdiUse } : {}),
      ...(d.fiscalRegime !== undefined ? { fiscalRegime: d.fiscalRegime } : {}),
      ...(d.fiscalAddress !== undefined ? { fiscalAddress: d.fiscalAddress } : {}),
      ...(d.email !== undefined ? { email: d.email } : {}),
      ...(d.phone1 !== undefined ? { phone1: d.phone1 } : {}),
      ...(d.phone2 !== undefined ? { phone2: d.phone2 } : {}),
      ...(d.paymentMode !== undefined ? { paymentMode: d.paymentMode } : {}),
      ...(d.notes !== undefined ? { notes: d.notes } : {}),
    };
    const client = await clientService.createClient(req.tenant!.id, req.tenant!.actorId, dto);
    res.status(201).json({ data: client });
  } catch (e) {
    next(e);
  }
}

const EMAIL_WRITE_ROLES = new Set(['admin', 'super_admin', 'godmode']);

export async function updateClient(req: Request, res: Response, next: NextFunction) {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const actorRole = req.tenant!.role;

    if (d.email !== undefined && !EMAIL_WRITE_ROLES.has(actorRole)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Solo administradores pueden actualizar el correo del cliente.' } });
      return;
    }

    const dto: UpdateExternalClientDto = {
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.rfc !== undefined ? { rfc: d.rfc } : {}),
      ...(d.cfdiUse !== undefined ? { cfdiUse: d.cfdiUse } : {}),
      ...(d.fiscalRegime !== undefined ? { fiscalRegime: d.fiscalRegime } : {}),
      ...(d.fiscalAddress !== undefined ? { fiscalAddress: d.fiscalAddress } : {}),
      ...(d.email !== undefined ? { email: d.email } : {}),
      ...(d.phone1 !== undefined ? { phone1: d.phone1 } : {}),
      ...(d.phone2 !== undefined ? { phone2: d.phone2 } : {}),
      ...(d.paymentMode !== undefined ? { paymentMode: d.paymentMode } : {}),
      ...(d.notes !== undefined ? { notes: d.notes } : {}),
      ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
      ...('customerTierId' in d ? { customerTierId: d.customerTierId ?? null } : {}),
    };
    const client = await clientService.updateClient(req.tenant!.id, req.tenant!.actorId, req.params['id'] as string, dto);
    res.json({ data: client });
  } catch (e) {
    next(e);
  }
}
