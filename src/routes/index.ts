import { Router } from 'express';
import { authRouter } from './auth.routes.js';
import { clientRouter } from './client.routes.js';
import { userRouter } from './user.routes.js';
import { godmodeRouter } from './godmode.routes.js';
import { inventoryRouter } from './inventory.routes.js';
import { entriesRouter } from './entries.routes.js';
import { importRouter } from './import.routes.js';
import { auditLogRouter } from './audit-log.routes.js';
import { kanbanRouter } from './kanban.routes.js';
import { orderRouter } from './order.routes.js';
import { openapiRouter } from './openapi.routes.js';
import { imapSettingsRouter } from './imap-settings.routes.js';
import { tenantSettingsRouter } from './tenant-settings.routes.js';
import { notificationsRouter } from './notifications.routes.js';
import { dashboardRouter } from './dashboard.routes.js';
import { campaignRouter } from './campaign.routes.js';
import { kanbanPolicyRouter } from './kanban-policy.routes.js';
import { tierRouter } from './tier.routes.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireRole, ADMIN_ROLES, SUPER_ADMIN_ONLY } from '../middlewares/role-check.js';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({ data: { status: 'ok' } });
});

apiRouter.use('/auth', authRouter);
apiRouter.use('/clients', requireAuth, requireRole(...ADMIN_ROLES), clientRouter);
apiRouter.use('/users', requireAuth, userRouter);
apiRouter.use('/godmode', requireAuth, requireRole('godmode'), godmodeRouter);
apiRouter.use('/audit-log', requireAuth, requireRole(...ADMIN_ROLES, 'godmode'), auditLogRouter);
// sub-routes MUST be registered before inventory-items to avoid /:id collision
apiRouter.use('/inventory-items/entries', requireAuth, entriesRouter);
apiRouter.use('/inventory-items/import', requireAuth, importRouter);
apiRouter.use('/inventory-items', requireAuth, inventoryRouter);
apiRouter.use('/kanban-cards', requireAuth, kanbanRouter);
apiRouter.use('/kanban-policies', requireAuth, requireRole(...ADMIN_ROLES), kanbanPolicyRouter);
apiRouter.use('/orders', orderRouter);
apiRouter.use('/openapi.json', openapiRouter);
apiRouter.use('/settings/imap',   requireAuth, requireRole(...SUPER_ADMIN_ONLY), imapSettingsRouter);
apiRouter.use('/settings/tenant', tenantSettingsRouter);
// /sse sub-route auths internally via query param; REST sub-routes use requireAuth inline
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/dashboard', dashboardRouter);
apiRouter.use('/campaigns', requireAuth, requireRole(...ADMIN_ROLES), campaignRouter);
apiRouter.use('/tiers', requireAuth, requireRole(...ADMIN_ROLES), tierRouter);
