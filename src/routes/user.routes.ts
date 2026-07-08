import { Router } from 'express';
import { createUser, listUsers } from '../controllers/user.controller.js';
import { requireRole } from '../middlewares/role-check.js';

export const userRouter = Router();

userRouter.post('/', requireRole('super_admin'), createUser);
userRouter.get('/', requireRole('operativo', 'admin', 'super_admin', 'godmode'), listUsers);
