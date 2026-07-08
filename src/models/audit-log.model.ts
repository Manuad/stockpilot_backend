export interface AuditLog {
  id: string;
  tenantId: string;
  actorId: string;
  action: string;
  payload: Record<string, unknown>;
  createdAt: Date;
}

export interface CreateAuditLogDto {
  actorId: string;
  action: string;
  payload: Record<string, unknown>;
}

export interface AuditLogEntry extends AuditLog {
  actorEmail: string | null;
}

export interface AuditLogEntryWithLabel {
  id: string;
  actorLabel: string;
  action: string;
  payloadSummary: string;
  createdAt: Date;
}
