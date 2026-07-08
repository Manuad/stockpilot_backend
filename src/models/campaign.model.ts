export type CampaignStatus = 'draft' | 'sending' | 'sent' | 'failed';

export interface Campaign {
  id: string;
  tenantId: string;
  name: string;
  subject: string;
  body: string;
  status: CampaignStatus;
  sentAt: string | null;
  recipientCount: number | null;
  templateId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCampaignDto {
  name: string;
  subject: string;
  body?: string;
  templateId?: string;
}

export interface UpdateCampaignDto {
  name: string;
  subject: string;
  body?: string;
  templateId?: string;
}

export interface AutosaveCampaignDto {
  name?: string;
  subject?: string;
  body?: string;
}

export type CampaignListParams = {
  page?: number;
  limit?: number;
};

export type ConsumptionLevel = 'high' | 'medium' | 'low';

export interface CampaignRecipient {
  id: string;
  name: string;
  email: string;
  locality: string | null;
  consumptionLevel: ConsumptionLevel;
  debt: number;
}

export interface CampaignZone {
  zone: string;
  count: number;
}

export type RecipientsSort = 'consumption_asc' | 'consumption_desc';

export type RecipientsFilters = {
  zone?: string[];
  excludeDebt?: boolean;
  sort?: RecipientsSort;
  page?: number;
  limit?: number;
};

export interface CampaignTemplate {
  id: string;
  tenantId: string;
  name: string;
  subject: string;
  body: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTemplateDto {
  name: string;
  subject: string;
  body?: string;
}

export interface UpdateTemplateDto {
  name: string;
  subject: string;
  body?: string;
}

export interface SaveAsTemplateDto {
  name: string;
}
