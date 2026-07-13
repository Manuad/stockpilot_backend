export interface Tenant {
  id: string;
  name: string;
  smtpConfigEncrypted?: string;
  maxUsers: number;
  tierProximityThreshold: number;
  createdAt: Date;
}
