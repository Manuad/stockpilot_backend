import { db } from '../config/index.js';
import { campaignRepository } from '../repositories/campaign.repository.js';
import { clientRepository } from '../repositories/client.repository.js';
import { campaignQueueService } from './campaign-queue.service.js';
import type { CreateCampaignDto, UpdateCampaignDto, AutosaveCampaignDto, CampaignListParams, RecipientsFilters, CreateTemplateDto, UpdateTemplateDto, SaveAsTemplateDto } from '../models/campaign.model.js';

export async function listCampaigns(tenantId: string, params: CampaignListParams) {
  return campaignRepository(db).findAll(tenantId, params);
}

export async function getCampaignById(tenantId: string, id: string) {
  const campaign = await campaignRepository(db).findById(tenantId, id);
  if (!campaign) {
    throw Object.assign(new Error('No se encontró la campaña solicitada.'), { code: 'NOT_FOUND', status: 404 });
  }
  return campaign;
}

export async function createCampaign(tenantId: string, actorId: string, dto: CreateCampaignDto) {
  return campaignRepository(db).create(tenantId, actorId, dto);
}

export async function updateCampaign(tenantId: string, id: string, dto: UpdateCampaignDto) {
  const campaign = await campaignRepository(db).update(tenantId, id, dto);
  if (!campaign) {
    throw Object.assign(new Error('No se encontró la campaña solicitada.'), { code: 'NOT_FOUND', status: 404 });
  }
  return campaign;
}

export async function autosaveCampaign(tenantId: string, id: string, dto: AutosaveCampaignDto) {
  const campaign = await campaignRepository(db).autosave(tenantId, id, dto);
  if (!campaign) {
    throw Object.assign(new Error('No se encontró la campaña solicitada.'), { code: 'NOT_FOUND', status: 404 });
  }
  return campaign;
}

export async function listTemplates(tenantId: string) {
  return campaignRepository(db).findTemplates(tenantId);
}

export async function createTemplate(tenantId: string, actorId: string, dto: CreateTemplateDto) {
  return campaignRepository(db).createTemplate(tenantId, actorId, dto);
}

export async function updateTemplate(tenantId: string, id: string, dto: UpdateTemplateDto) {
  const template = await campaignRepository(db).updateTemplate(tenantId, id, dto);
  if (!template) {
    throw Object.assign(new Error('No se encontró la plantilla solicitada.'), { code: 'NOT_FOUND', status: 404 });
  }
  return template;
}

export async function deleteTemplate(tenantId: string, id: string) {
  const deleted = await campaignRepository(db).deleteTemplate(tenantId, id);
  if (!deleted) {
    throw Object.assign(new Error('No se encontró la plantilla solicitada.'), { code: 'NOT_FOUND', status: 404 });
  }
}

export async function saveAsTemplate(tenantId: string, actorId: string, campaignId: string, dto: SaveAsTemplateDto) {
  const campaign = await campaignRepository(db).findById(tenantId, campaignId);
  if (!campaign) {
    throw Object.assign(new Error('No se encontró la campaña solicitada.'), { code: 'NOT_FOUND', status: 404 });
  }
  return campaignRepository(db).createTemplate(tenantId, actorId, {
    name: dto.name,
    subject: campaign.subject,
    body: campaign.body,
  });
}

export async function getRecipients(tenantId: string, filters: RecipientsFilters) {
  return clientRepository(db).findForCampaign(tenantId, filters);
}

export async function getRecipientZones(tenantId: string) {
  return clientRepository(db).findZones(tenantId);
}

export async function duplicateCampaign(tenantId: string, id: string, actorId: string) {
  const copy = await campaignRepository(db).duplicate(tenantId, id, actorId);
  if (!copy) {
    throw Object.assign(new Error('No se encontró la campaña solicitada.'), { code: 'NOT_FOUND', status: 404 });
  }
  return copy;
}

export async function deleteCampaign(tenantId: string, id: string): Promise<void> {
  const result = await campaignRepository(db).delete(tenantId, id);
  if (result === null) {
    throw Object.assign(new Error('No se encontró la campaña solicitada.'), { code: 'NOT_FOUND', status: 404 });
  }
  if (result === 'not_draft') {
    throw Object.assign(new Error('Solo se pueden eliminar campañas en borrador.'), { code: 'CAMPAIGN_NOT_DRAFT', status: 409 });
  }
}

export async function sendCampaign(tenantId: string, campaignId: string, recipientIds: string[]): Promise<{ campaignId: string; status: 'sending' }> {
  const campaign = await campaignRepository(db).findById(tenantId, campaignId);
  if (!campaign) {
    throw Object.assign(new Error('No se encontró la campaña solicitada.'), { code: 'NOT_FOUND', status: 404 });
  }
  if (!campaign.name || !campaign.name.trim()) {
    throw Object.assign(new Error('La campaña debe tener un nombre.'), { code: 'VALIDATION_ERROR', status: 400 });
  }
  if (!campaign.subject || !campaign.subject.trim()) {
    throw Object.assign(new Error('La campaña debe tener un asunto.'), { code: 'VALIDATION_ERROR', status: 400 });
  }
  if (recipientIds.length === 0) {
    throw Object.assign(new Error('La campaña debe tener al menos 1 destinatario.'), { code: 'VALIDATION_ERROR', status: 400 });
  }

  // Resolve emails for each recipient from external_clients
  const recipientData: Array<{ externalClientId: string; email: string }> = [];
  for (const clientId of recipientIds) {
    const email = await clientRepository(db).findEmailById(tenantId, clientId);
    if (email) {
      recipientData.push({ externalClientId: clientId, email });
    }
  }

  if (recipientData.length === 0) {
    throw Object.assign(new Error('Ninguno de los destinatarios tiene correo electrónico registrado.'), { code: 'VALIDATION_ERROR', status: 400 });
  }

  const updated = await campaignRepository(db).setSending(tenantId, campaignId);
  if (!updated) {
    throw Object.assign(new Error('La campaña no puede enviarse en su estado actual.'), { code: 'CONFLICT', status: 409 });
  }

  await campaignRepository(db).clearRecipients(tenantId, campaignId);
  await campaignRepository(db).insertRecipients(tenantId, campaignId, recipientData);
  await campaignQueueService.enqueueCampaignSend({ tenantId, campaignId });

  return { campaignId, status: 'sending' };
}
