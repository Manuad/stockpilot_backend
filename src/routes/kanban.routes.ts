import { Router } from 'express';
import { listCards, getCard, createCard, moveCard, assignCard, confirmQuote, rejectQuote, deleteKanbanCard, updateKanbanCardLogistics, sendQuoteEmail, getRemision } from '../controllers/kanban.controller.js';
import { requireRole } from '../middlewares/role-check.js';

export const kanbanRouter = Router();

kanbanRouter.get('/', listCards);
kanbanRouter.get('/:id/remision', requireRole('operativo', 'admin', 'super_admin', 'godmode'), getRemision);
kanbanRouter.get('/:id', getCard);
kanbanRouter.post('/', requireRole('operativo', 'admin', 'super_admin', 'godmode'), createCard);
kanbanRouter.patch('/:id/assign', requireRole('operativo', 'admin', 'super_admin', 'godmode'), assignCard);
kanbanRouter.patch('/:id/status', requireRole('operativo', 'admin', 'super_admin', 'godmode'), moveCard);
kanbanRouter.patch('/:id', requireRole('operativo', 'admin', 'super_admin', 'godmode'), updateKanbanCardLogistics);
kanbanRouter.post('/:id/confirm-quote', requireRole('operativo', 'admin', 'super_admin', 'godmode'), confirmQuote);
kanbanRouter.post('/:id/reject-quote', requireRole('operativo', 'admin', 'super_admin', 'godmode'), rejectQuote);
kanbanRouter.post('/:id/send-quote', requireRole('operativo', 'admin', 'super_admin', 'godmode'), sendQuoteEmail);
kanbanRouter.delete('/:id', requireRole('admin', 'super_admin', 'godmode'), deleteKanbanCard);
