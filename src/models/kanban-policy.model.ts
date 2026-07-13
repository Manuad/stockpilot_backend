export type PolicyColumnName = 'backlog' | 'new' | 'todo' | 'awaiting_restock' | 'done';

export interface KanbanColumnPolicy {
  id: string;
  tenantId: string;
  columnName: PolicyColumnName;
  wipLimit: number | null;
  maxTimeHours: number | null;
  updatedAt: Date;
}

export interface KanbanPolicyEntry {
  columnName: PolicyColumnName;
  wipLimit: number | null;
  maxTimeHours: number | null;
}

export interface UpdateKanbanPoliciesDto {
  policies: KanbanPolicyEntry[];
}
