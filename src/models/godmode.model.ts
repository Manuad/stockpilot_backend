export interface TenantHealthSummary {
  id: string;
  name: string;
}

export interface GodmodeHealthData {
  activeTenantCount: number;
  tenantsWithCriticalAlerts: TenantHealthSummary[];
  tenantsWithApiErrors: TenantHealthSummary[];
  avgLatencyMs: null;
}

// Internal type for repository rows
export interface TenantRow {
  id: string;
  name: string;
}
