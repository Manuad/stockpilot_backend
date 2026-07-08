import { z } from 'zod';
import type { RequestHandler } from 'express';
import { authService } from '../services/auth.service.js';

const RegisterSchema = z.object({
  tenantName: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export const register: RequestHandler = async (req, res, next) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos' } });
    return;
  }
  try {
    const { tenantName, email, password } = parsed.data;
    const result = await authService.register(tenantName, email, password);
    res.status(201).json({ data: result });
  } catch (err) {
    next(err);
  }
};

export const login: RequestHandler = async (req, res, next) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos' } });
    return;
  }
  try {
    const { email, password } = parsed.data;
    const result = await authService.login(email, password);
    res.status(200).json({ data: result });
  } catch (err) {
    next(err);
  }
};

export const me: RequestHandler = (req, res) => {
  const tenant = req.tenant!;
  res.json({ data: { userId: tenant.actorId, tenantId: tenant.id, role: tenant.role } });
};
