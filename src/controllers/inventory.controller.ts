import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import * as inventoryService from '../services/inventory.service.js';
import * as importService from '../services/import.service.js';
import type { CreateInventoryItemDto, UpdateInventoryItemDto } from '../models/inventory-item.model.js';
import type { CreateStockEntryDto } from '../models/stock-entry.model.js';

const createSchema = z.object({
  sku: z.string().min(1).max(50),
  name: z.string().min(1).max(200),
  description: z.string().max(500).optional(),
  price: z.number().min(0).optional(),
  cost: z.number().min(0).optional(),
  quantity: z.number().int().min(0).optional(),
  warningThreshold: z.number().int().min(0),
  criticalThreshold: z.number().int().min(0),
  safeThreshold: z.number().int().min(0),
});

const updateSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(500).optional(),
  price: z.number().min(0).optional(),
  cost: z.number().min(0).optional(),
  warningThreshold: z.number().int().min(0).optional(),
  criticalThreshold: z.number().int().min(0).optional(),
  safeThreshold: z.number().int().min(0).optional(),
});

const patchSchema = z.object({
  isActive: z.boolean(),
});

export async function listItems(req: Request, res: Response, next: NextFunction) {
  try {
    const page = parseInt(req.query['page'] as string, 10) || 1;
    const limit = parseInt(req.query['limit'] as string, 10) || 20;
    const rawQ = req.query['q'];
    const params = typeof rawQ === 'string'
      ? { page, limit, q: rawQ }
      : { page, limit };
    const { items, total } = await inventoryService.listInventoryItems(req.tenant!.id, params);
    res.json({ data: items, meta: { total, page, limit } });
  } catch (e) {
    next(e);
  }
}

export async function getItem(req: Request, res: Response, next: NextFunction) {
  try {
    const item = await inventoryService.getInventoryItemById(req.tenant!.id, req.params['id'] as string);
    res.json({ data: item });
  } catch (e) {
    next(e);
  }
}

export async function createItem(req: Request, res: Response, next: NextFunction) {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const dto: CreateInventoryItemDto = {
      sku: d.sku,
      name: d.name,
      warningThreshold: d.warningThreshold,
      criticalThreshold: d.criticalThreshold,
      safeThreshold: d.safeThreshold,
      ...(typeof d.description === 'string' ? { description: d.description } : {}),
      ...(typeof d.price === 'number' ? { price: d.price } : {}),
      ...(typeof d.cost === 'number' ? { cost: d.cost } : {}),
      ...(typeof d.quantity === 'number' ? { quantity: d.quantity } : {}),
    };
    const item = await inventoryService.createInventoryItem(req.tenant!.id, req.tenant!.actorId, dto);
    res.status(201).json({ data: item });
  } catch (e) {
    next(e);
  }
}

export async function updateItem(req: Request, res: Response, next: NextFunction) {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const dto: UpdateInventoryItemDto = {
      ...(typeof d.name === 'string' ? { name: d.name } : {}),
      ...(typeof d.description === 'string' ? { description: d.description } : {}),
      ...(typeof d.price === 'number' ? { price: d.price } : {}),
      ...(typeof d.cost === 'number' ? { cost: d.cost } : {}),
      ...(typeof d.warningThreshold === 'number' ? { warningThreshold: d.warningThreshold } : {}),
      ...(typeof d.criticalThreshold === 'number' ? { criticalThreshold: d.criticalThreshold } : {}),
      ...(typeof d.safeThreshold === 'number' ? { safeThreshold: d.safeThreshold } : {}),
    };
    const item = await inventoryService.updateInventoryItem(req.tenant!.id, req.tenant!.actorId, req.params['id'] as string, dto);
    res.json({ data: item });
  } catch (e) {
    next(e);
  }
}

export async function patchItem(req: Request, res: Response, next: NextFunction) {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const item = await inventoryService.updateInventoryItem(req.tenant!.id, req.tenant!.actorId, req.params['id'] as string, { isActive: parsed.data.isActive });
    res.json({ data: item });
  } catch (e) {
    next(e);
  }
}

const entrySchema = z.object({
  items: z.array(
    z.object({
      itemId: z.string().uuid(),
      quantity: z.number().int().min(1),
    }),
  ).min(1),
});

export async function registerEntry(req: Request, res: Response, next: NextFunction) {
  const parsed = entrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const dto: CreateStockEntryDto = { items: parsed.data.items };
    const result = await inventoryService.registerStockEntry(req.tenant!.id, req.tenant!.actorId, dto);
    res.status(201).json({ data: result });
  } catch (e) {
    next(e);
  }
}

export async function previewImport(req: Request, res: Response, next: NextFunction) {
  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Se requiere un archivo.' } });
    return;
  }
  try {
    const result = await importService.previewImport(req.tenant!.id, file.buffer, file.mimetype);
    res.json({ data: result });
  } catch (e) {
    next(e);
  }
}

export async function importItems(req: Request, res: Response, next: NextFunction) {
  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Se requiere un archivo.' } });
    return;
  }
  try {
    const result = await importService.bulkImportInventory(
      req.tenant!.id,
      req.tenant!.actorId,
      file.buffer,
      file.mimetype,
    );
    res.json({ data: result });
  } catch (e) {
    next(e);
  }
}

export function downloadTemplate(_req: Request, res: Response) {
  const csv = 'sku,name,description,quantity,warning_threshold,critical_threshold,safe_threshold,price,cost\n'
    + 'EJEMPLO-001,Nombre del Artículo,Descripción opcional,100,10,5,20,150.00,90.00\n';
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="plantilla-importacion.csv"');
  res.send(csv);
}
