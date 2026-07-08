import type { RequestHandler } from 'express';
import type { UserRole } from '../models/user.model.js';

type AllowedRole = UserRole | 'external_client';

export const requireRole = (...roles: AllowedRole[]): RequestHandler => (req, res, next) => {
  const role = req.tenant?.role;
  if (!role || !roles.includes(role)) {
    res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Permisos insuficientes' } });
    return;
  }
  next();
};

export const ADMIN_ROLES: AllowedRole[] = ['admin', 'super_admin'];
export const SUPER_ADMIN_ONLY: AllowedRole[] = ['super_admin'];
export const ALL_INTERNAL_ROLES: AllowedRole[] = ['operativo', 'admin', 'super_admin'];
