import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { orderService } from '../services/order.service.js';

const createOrderSchema = z.object({
  type: z.enum(['order', 'quote']).optional().default('order'),
  items: z.array(
    z.object({
      sku: z.string().min(1, 'El SKU no puede estar vacío.'),
      quantity: z
        .number()
        .int('La cantidad debe ser un entero.')
        .positive('La cantidad debe ser mayor a 0.'),
    }),
  ).min(1, 'Se requiere al menos un artículo.'),
});

export async function createOrder(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Datos inválidos en la solicitud.',
          details: parsed.error.flatten().fieldErrors,
        },
      });
      return;
    }

    const tenantId = req.tenant!.id;
    const externalClientId = req.tenant!.actorId;
    const result = await orderService.createB2bOrder(tenantId, externalClientId, parsed.data.items, parsed.data.type);

    res.status(201).json({ data: result });
  } catch (e) {
    next(e);
  }
}

export async function getOrder(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const externalClientId = req.tenant!.actorId;
    const orderId = req.params['id'] as string;

    const card = await orderService.getB2bOrder(tenantId, externalClientId, orderId);

    res.json({
      data: {
        id: card.id,
        orderNumber: card.orderNumber,
        status: card.status,
        createdAt: card.createdAt,
        items: (card.items as Array<Record<string, unknown>>).map(item => ({
          sku: item['sku'] ?? null,
          name: item['name'],
          requestedQuantity: item['requestedQuantity'] ?? item['quantity'],
          confirmedQuantity: item['quantity'],
        })),
      },
    });
  } catch (e) {
    next(e);
  }
}
