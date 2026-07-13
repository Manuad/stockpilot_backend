export type PaymentMode = 'prepaid' | 'credit';
export type TierSuggestionStatus = 'pending' | 'approved' | 'rejected';

export interface ExternalClient {
  id: string;
  tenantId: string;
  name: string;
  rfc: string;
  cfdiUse: string;
  fiscalRegime: string;
  fiscalAddress: string;
  email: string;
  phone1: string;
  phone2: string;
  paymentMode: PaymentMode;
  notes: string | null;
  isActive: boolean;
  customerTierId: string | null;
  bimonthlyConsumption: number;
  createdAt: string;
  updatedAt: string;
}

export interface TierSuggestion {
  id: string;
  tenantId: string;
  clientId: string;
  currentTierId: string | null;
  suggestedTierId: string;
  accumulatedConsumption: number;
  status: TierSuggestionStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export interface CreateExternalClientDto {
  name: string;
  rfc: string;
  cfdiUse?: string;
  fiscalRegime?: string;
  fiscalAddress?: string;
  email?: string;
  phone1?: string;
  phone2?: string;
  paymentMode?: PaymentMode;
  notes?: string;
}

export interface UpdateExternalClientDto {
  name?: string;
  rfc?: string;
  cfdiUse?: string;
  fiscalRegime?: string;
  fiscalAddress?: string;
  email?: string;
  phone1?: string;
  phone2?: string;
  paymentMode?: PaymentMode;
  notes?: string;
  isActive?: boolean;
  customerTierId?: string | null;
}

export type ClientListParams = {
  page?: number;
  limit?: number;
  q?: string;
};

export type ApiTokenStatus = 'active' | 'paused' | 'revoked';

export interface ApiToken {
  id: string;
  tenantId: string;
  externalClientId: string;
  tokenHash: string;
  status: ApiTokenStatus;
  createdAt: string;
  revokedAt: string | null;
}
