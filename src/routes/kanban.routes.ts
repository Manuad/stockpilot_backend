import { Router } from 'express';
import { listCards, getCard, createCard, moveCard, assignCard, confirmQuote, rejectQuote } from '../controllers/kanban.controller.js';
import { requireRole } from '../middlewares/role-check.js';

export const kanbanRouter = Router();

kanbanRouter.get('/', listCards);
kanbanRouter.get('/:id', getCard);
kanbanRouter.post('/', requireRole('operativo', 'admin', 'super_admin', 'godmode'), createCard);
kanbanRouter.patch('/:id/assign', requireRole('operativo', 'admin', 'super_admin', 'godmode'), assignCard);
kanbanRouter.patch('/:id/status', requireRole('operativo', 'admin', 'super_admin', 'godmode'), moveCard);
kanbanRouter.post('/:id/confirm-quote', requireRole('operativo', 'admin', 'super_admin', 'godmode'), confirmQuote);
kanbanRouter.post('/:id/reject-quote', requireRole('operativo', 'admin', 'super_admin', 'godmode'), rejectQuote);
