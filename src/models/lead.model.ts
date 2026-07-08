export type LeadStatus = 'COLD_PROSPECT' | 'CONTACTED' | 'INVALID' | 'CLIENT';

export interface Lead {
  id: string;
  tenantId: string;
  name: string;
  address: string;
  phone: string;
  rating: number | null;
  reviewsCount: number | null;
  priority: number;
  status: LeadStatus;
  assignedTo: string | null;
  createdAt: string;
}

export interface CreateLeadDto {
  name: string;
  address: string;
  phone: string;
  rating?: number;
  reviewsCount?: number;
  priority?: number;
  assignedTo?: string;
}
