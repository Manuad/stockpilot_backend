import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireRole } from '../middlewares/role-check.js';
import { getSummary, getAdminWidgets, getOperativoWidgets, getCampaignSignals, getTierProximity } from '../controllers/dashboard.controller.js';

export const dashboardRouter = Router();

dashboardRouter.get('/admin-widgets',     requireAuth, requireRole('admin', 'super_admin'), getAdminWidgets);
dashboardRouter.get('/operativo-widgets', requireAuth, requireRole('operativo'),            getOperativoWidgets);
dashboardRouter.get('/campaign-signals',  requireAuth, requireRole('admin', 'super_admin'), getCampaignSignals);
dashboardRouter.get('/tier-proximity',    requireAuth, requireRole('admin', 'super_admin'), getTierProximity);
dashboardRouter.get('/',                  requireAuth, requireRole('super_admin'),          getSummary);
