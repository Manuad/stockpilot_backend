export type LeadDiscoveryStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface ApifyPlaceResult {
  title: string;
  address: string;
  phone: string;
  totalScore: number;
  reviewsCount: number;
  website?: string;
  location?: { lat: number; lng: number };
  neighborhood?: string;
  city?: string;
}

export interface LeadDiscoveryResult {
  id: string;
  tenantId: string;
  taskId: string;
  keyword: string;
  location: string;
  status: LeadDiscoveryStatus;
  results: ApifyPlaceResult[] | null;
  resultCount: number;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLeadDiscoveryDto {
  keyword: string;
  location: string;
}
