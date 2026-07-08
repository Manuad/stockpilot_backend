import type { UserRole } from './user.model.js';

export interface ReqTenant {
  id: string;
  actorId: string;
  role: UserRole | 'external_client';
  isImpersonating?: true;
}
