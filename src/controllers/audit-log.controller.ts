import type { Request, Response, NextFunction } from 'express';
import { auditLogService } from '../services/audit-log.service.js';

export async function listAuditLog(req: Request, res: Response, next: NextFunction) {
  try {
    const page = parseInt(req.query['page'] as string, 10) || 1;
    const limit = parseInt(req.query['limit'] as string, 10) || 20;
    const result = await auditLogService.listAuditLog(req.tenant!.id, { page, limit });
    res.json({ data: result.entries, meta: { total: result.total, page: result.page, limit: result.limit } });
  } catch (e) {
    next(e);
  }
}
