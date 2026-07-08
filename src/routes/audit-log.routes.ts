import { Router } from 'express';
import { listAuditLog } from '../controllers/audit-log.controller.js';

export const auditLogRouter = Router();

auditLogRouter.get('/', listAuditLog);
