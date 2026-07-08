import { Router } from 'express';
import { requireRole } from '../middlewares/role-check.js';
import { listItems, getItem, createItem, updateItem, patchItem } from '../controllers/inventory.controller.js';

export const inventoryRouter = Router();

inventoryRouter.get('/', listItems);
inventoryRouter.get('/:id', getItem);
inventoryRouter.post('/', requireRole('admin', 'super_admin'), createItem);
inventoryRouter.put('/:id', requireRole('admin', 'super_admin'), updateItem);
inventoryRouter.patch('/:id', requireRole('admin', 'super_admin'), patchItem);
