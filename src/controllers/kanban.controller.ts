import type { Request, Response, NextFunction } from 'express';
import { kanbanService } from '../services/kanban.service.js';
import { orderService } from '../services/order.service.js';
import type { KanbanCardItem, KanbanStatus } from '../models/kanban-card.model.js';

const VALID_STATUSES: KanbanStatus[] = ['backlog', 'new', 'todo', 'done', 'canceled'];

export async function listCards(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const actorId = req.tenant!.actorId;
    const statusParam = req.query['status'] as string | undefined;
    const statuses = statusParam ? statusParam.split(',').map(s => s.trim()).filter(Boolean) : undefined;
    const assignedUserId = req.query['assignedToMe'] === 'true' ? actorId : undefined;
    const grouped = await kanbanService.listCards(tenantId, statuses, assignedUserId);
    res.json({ data: grouped });
  } catch (e) {
    next(e);
  }
}

export async function getCard(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const cardId = req.params['id'] as string;
    const card = await kanbanService.getCard(tenantId, cardId);
    res.json({ data: card });
  } catch (e) {
    next(e);
  }
}

export async function createCard(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const actorId = req.tenant!.actorId;
    const body = req.body as { items?: KanbanCardItem[]; externalClientId?: string | null };

    if (!body.items || !Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Se requiere al menos un artículo en la tarjeta.' } });
      return;
    }

    for (const item of body.items) {
      if (!item.name || typeof item.name !== 'string' || !item.name.trim()) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Cada artículo debe tener un nombre.' } });
        return;
      }
      if (typeof item.quantity !== 'number' || item.quantity <= 0) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'La cantidad de cada artículo debe ser un número positivo.' } });
        return;
      }
    }

    const card = await kanbanService.createCard(tenantId, actorId, {
      items: body.items,
      externalClientId: body.externalClientId ?? null,
    });
    res.status(201).json({ data: card });
  } catch (e) {
    next(e);
  }
}

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function assignCard(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const actorId = req.tenant!.actorId;
    const cardId = req.params['id'] as string;
    const body = req.body as { assignedUserId?: unknown };

    const { assignedUserId } = body;

    if (assignedUserId !== null && assignedUserId !== undefined) {
      if (typeof assignedUserId !== 'string' || !UUID_V4_REGEX.test(assignedUserId)) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'El campo "assignedUserId" debe ser un UUID v4 válido o null.' } });
        return;
      }
    }

    const card = await kanbanService.assignCard(tenantId, actorId, cardId, assignedUserId ?? null);
    res.json({ data: card });
  } catch (e) {
    next(e);
  }
}

export async function moveCard(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const actorId = req.tenant!.actorId;
    const actorRole = req.tenant!.role;
    const cardId = req.params['id'] as string;
    const body = req.body as { status?: string };

    if (!body.status || !VALID_STATUSES.includes(body.status as KanbanStatus)) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'El campo "status" es requerido y debe ser un estado válido.' } });
      return;
    }

    const card = await kanbanService.moveCard(tenantId, actorId, actorRole, cardId, body.status as KanbanStatus);
    res.json({ data: card });
  } catch (e) {
    next(e);
  }
}

export async function confirmQuote(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const actorId = req.tenant!.actorId;
    const cardId = req.params['id'] as string;
    const body = req.body as { items?: Array<{ itemId?: unknown; quantity?: unknown }> };

    if (!body.items || !Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Se requiere al menos un artículo.' } });
      return;
    }
    for (const item of body.items) {
      if (typeof item.itemId !== 'string' || !item.itemId) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Cada artículo debe tener un itemId.' } });
        return;
      }
      if (typeof item.quantity !== 'number' || item.quantity <= 0 || !Number.isInteger(item.quantity)) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'La cantidad de cada artículo debe ser un entero positivo.' } });
        return;
      }
    }

    const result = await orderService.confirmQuote(
      tenantId,
      actorId,
      cardId,
      body.items as Array<{ itemId: string; quantity: number }>,
    );
    res.json({ data: result });
  } catch (e) {
    next(e);
  }
}

export async function rejectQuote(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const actorId = req.tenant!.actorId;
    const cardId = req.params['id'] as string;

    const card = await orderService.rejectQuote(tenantId, actorId, cardId);
    res.json({ data: card });
  } catch (e) {
    next(e);
  }
}
