import { db } from '../config/index.js';
import { godmodeRepository } from '../repositories/godmode.repository.js';
import type { GodmodeHealthData } from '../models/godmode.model.js';

export const godmodeService = {
  async getHealthData(): Promise<GodmodeHealthData> {
    const repo = godmodeRepository(db);
    const [activeTenantCount, tenantsWithCriticalAlerts, tenantsWithApiErrors] = await Promise.all([
      repo.getActiveTenantCount(),
      repo.getTenantsWithCriticalAlerts(),
      repo.getTenantsWithApiErrors(),
    ]);
    return {
      activeTenantCount,
      tenantsWithCriticalAlerts,
      tenantsWithApiErrors,
      avgLatencyMs: null,
    };
  },
};
