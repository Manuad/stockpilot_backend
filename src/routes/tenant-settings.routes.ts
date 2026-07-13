import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireRole } from '../middlewares/role-check.js';
import { getTenantSettings, updateTenantSettings } from '../controllers/tenant-settings.controller.js';

export const tenantSettingsRouter = Router();

tenantSettingsRouter.get('/',  requireAuth, requireRole('admin', 'super_admin'), getTenantSettings);
tenantSettingsRouter.patch('/', requireAuth, requireRole('super_admin'),          updateTenantSettings);
