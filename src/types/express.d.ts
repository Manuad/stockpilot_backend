import type { ReqTenant } from '../models/req-tenant.model.js';

declare global {
  namespace Express {
    interface Request {
      tenant?: ReqTenant;
      b2bTokenHash?: string;
    }
  }
}
