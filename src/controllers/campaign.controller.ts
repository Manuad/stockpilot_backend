import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import * as campaignService from '../services/campaign.service.js';
import type { CreateCampaignDto, UpdateCampaignDto, AutosaveCampaignDto, RecipientsSort, CreateTemplateDto, UpdateTemplateDto, SaveAsTemplateDto } from '../models/campaign.model.js';


const sendSchema = z.object({
  recipientIds: z.array(z.string().uuid()).min(1, 'Debe seleccionar al menos 1 destinatario.'),
});

const createSchema = z.object({
  name: z.string().min(1).max(200),
  subject: z.string().min(0).max(500),
  body: z.string().optional(),
  templateId: z.string().uuid().optional(),
});

const updateSchema = z.object({
  name: z.string().min(1).max(200),
  subject: z.string().min(1).max(500),
  body: z.string().optional(),
  templateId: z.string().uuid().optional(),
});

const autosaveSchema = z.object({
  name: z.string().max(200).optional(),
  subject: z.string().max(500).optional(),
  body: z.string().optional(),
});

export async function listCampaigns(req: Request, res: Response, next: NextFunction) {
  try {
    const page = parseInt(req.query['page'] as string, 10) || 1;
    const limit = parseInt(req.query['limit'] as string, 10) || 20;
    const { items, total } = await campaignService.listCampaigns(req.tenant!.id, { page, limit });
    res.json({ data: items, meta: { total, page, limit } });
  } catch (e) {
    next(e);
  }
}

export async function getCampaign(req: Request, res: Response, next: NextFunction) {
  try {
    const campaign = await campaignService.getCampaignById(req.tenant!.id, req.params['id'] as string);
    res.json({ data: campaign });
  } catch (e) {
    next(e);
  }
}

export async function createCampaign(req: Request, res: Response, next: NextFunction) {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const dto: CreateCampaignDto = {
      name: d.name,
      subject: d.subject,
      ...(d.body !== undefined ? { body: d.body } : {}),
      ...(d.templateId !== undefined ? { templateId: d.templateId } : {}),
    };
    const campaign = await campaignService.createCampaign(req.tenant!.id, req.tenant!.actorId, dto);
    res.status(201).json({ data: campaign });
  } catch (e) {
    next(e);
  }
}

export async function getRecipients(req: Request, res: Response, next: NextFunction) {
  try {
    const zones = req.query['zone'];
    const zoneList = Array.isArray(zones) ? (zones as string[]) : zones ? [zones as string] : undefined;
    const excludeDebt = req.query['excludeDebt'] === 'true';
    const sortRaw = req.query['sort'] as string | undefined;
    const sort: RecipientsSort | undefined =
      sortRaw === 'consumption_asc' || sortRaw === 'consumption_desc' ? sortRaw : undefined;
    const page = parseInt(req.query['page'] as string, 10) || 1;
    const limit = parseInt(req.query['limit'] as string, 10) || 50;

    const { items, total } = await campaignService.getRecipients(req.tenant!.id, {
      ...(zoneList !== undefined ? { zone: zoneList } : {}),
      excludeDebt,
      ...(sort !== undefined ? { sort } : {}),
      page,
      limit,
    });
    res.json({ data: items, meta: { total, page, limit } });
  } catch (e) {
    next(e);
  }
}

export async function getRecipientZones(req: Request, res: Response, next: NextFunction) {
  try {
    const zones = await campaignService.getRecipientZones(req.tenant!.id);
    res.json({ data: zones });
  } catch (e) {
    next(e);
  }
}

export async function updateCampaign(req: Request, res: Response, next: NextFunction) {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const dto: UpdateCampaignDto = {
      name: d.name,
      subject: d.subject,
      ...(d.body !== undefined ? { body: d.body } : {}),
      ...(d.templateId !== undefined ? { templateId: d.templateId } : {}),
    };
    const campaign = await campaignService.updateCampaign(req.tenant!.id, req.params['id'] as string, dto);
    res.json({ data: campaign });
  } catch (e) {
    next(e);
  }
}

export async function autosaveCampaign(req: Request, res: Response, next: NextFunction) {
  const parsed = autosaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const dto: AutosaveCampaignDto = {
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.subject !== undefined ? { subject: d.subject } : {}),
      ...(d.body !== undefined ? { body: d.body } : {}),
    };
    const campaign = await campaignService.autosaveCampaign(req.tenant!.id, req.params['id'] as string, dto);
    res.json({ data: campaign });
  } catch (e) {
    next(e);
  }
}

const createTemplateSchema = z.object({
  name: z.string().min(1, 'El nombre es obligatorio.').max(200),
  subject: z.string().min(1, 'El asunto es obligatorio.').max(500),
  body: z.string().optional(),
});

const updateTemplateSchema = z.object({
  name: z.string().min(1, 'El nombre es obligatorio.').max(200),
  subject: z.string().min(1, 'El asunto es obligatorio.').max(500),
  body: z.string().optional(),
});

const saveAsTemplateSchema = z.object({
  name: z.string().min(1, 'El nombre es obligatorio.').max(200),
});

export async function listTemplates(req: Request, res: Response, next: NextFunction) {
  try {
    const templates = await campaignService.listTemplates(req.tenant!.id);
    res.json({ data: templates, meta: { total: templates.length } });
  } catch (e) {
    next(e);
  }
}

export async function createTemplate(req: Request, res: Response, next: NextFunction) {
  const parsed = createTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const dto: CreateTemplateDto = {
      name: d.name,
      subject: d.subject,
      ...(d.body !== undefined ? { body: d.body } : {}),
    };
    const template = await campaignService.createTemplate(req.tenant!.id, req.tenant!.actorId, dto);
    res.status(201).json({ data: template });
  } catch (e) {
    next(e);
  }
}

export async function updateTemplate(req: Request, res: Response, next: NextFunction) {
  const parsed = updateTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const d = parsed.data;
    const dto: UpdateTemplateDto = {
      name: d.name,
      subject: d.subject,
      ...(d.body !== undefined ? { body: d.body } : {}),
    };
    const template = await campaignService.updateTemplate(req.tenant!.id, req.params['id'] as string, dto);
    res.json({ data: template });
  } catch (e) {
    next(e);
  }
}

export async function deleteTemplate(req: Request, res: Response, next: NextFunction) {
  try {
    await campaignService.deleteTemplate(req.tenant!.id, req.params['id'] as string);
    res.status(204).send();
  } catch (e) {
    next(e);
  }
}

export async function saveAsTemplate(req: Request, res: Response, next: NextFunction) {
  const parsed = saveAsTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const dto: SaveAsTemplateDto = { name: parsed.data.name };
    const template = await campaignService.saveAsTemplate(req.tenant!.id, req.tenant!.actorId, req.params['id'] as string, dto);
    res.status(201).json({ data: template });
  } catch (e) {
    next(e);
  }
}

export async function deleteCampaign(req: Request, res: Response, next: NextFunction) {
  try {
    await campaignService.deleteCampaign(req.tenant!.id, req.params['id'] as string);
    res.status(204).send();
  } catch (e) {
    next(e);
  }
}

export async function duplicateCampaign(req: Request, res: Response, next: NextFunction) {
  try {
    const copy = await campaignService.duplicateCampaign(req.tenant!.id, req.params['id'] as string, req.tenant!.actorId);
    res.status(201).json({ data: copy });
  } catch (e) {
    next(e);
  }
}

export async function sendCampaign(req: Request, res: Response, next: NextFunction) {
  const parsed = sendSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const result = await campaignService.sendCampaign(
      req.tenant!.id,
      req.params['id'] as string,
      parsed.data.recipientIds,
    );
    res.status(202).json({ data: result });
  } catch (e) {
    next(e);
  }
}
