import { z } from 'zod';
import type { RequestHandler } from 'express';
import { userService } from '../services/user.service.js';
import { db } from '../config/index.js';
import { userRepository } from '../repositories/user.repository.js';

const CreateUserSchema = z.object({
  email: z.string().email(),
  role: z.enum(['operativo', 'admin', 'super_admin']),
  password: z.string().min(8),
});

export const listUsers: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = req.tenant!.id;
    const users = await userRepository(db).listByTenant(tenantId);
    res.json({ data: users });
  } catch (err) {
    next(err);
  }
};

export const createUser: RequestHandler = async (req, res, next) => {
  const parsed = CreateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos' } });
    return;
  }
  try {
    const { email, role, password } = parsed.data;
    const tenantId = req.tenant!.id;
    const user = await userService.createUser(tenantId, email, role, password);
    res.status(201).json({ data: { userId: user.id, email: user.email, role: user.role } });
  } catch (err) {
    next(err);
  }
};
