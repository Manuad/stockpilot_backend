import { Router } from 'express';
import { requireRole } from '../middlewares/role-check.js';
import { registerEntry } from '../controllers/inventory.controller.js';

export const entriesRouter = Router();

entriesRouter.post('/', requireRole('operativo', 'admin', 'super_admin'), registerEntry);
