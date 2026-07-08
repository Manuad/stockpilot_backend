import { Router } from 'express';
import { listCampaigns, getCampaign, createCampaign, getRecipients, getRecipientZones, updateCampaign, autosaveCampaign, listTemplates, createTemplate, updateTemplate, deleteTemplate, saveAsTemplate, sendCampaign, duplicateCampaign, deleteCampaign } from '../controllers/campaign.controller.js';
import { imageUploadHandler } from '../controllers/campaign-image.controller.js';

export const campaignRouter = Router();

campaignRouter.get('/recipients/zones', getRecipientZones);
campaignRouter.get('/recipients', getRecipients);
campaignRouter.get('/templates', listTemplates);
campaignRouter.post('/templates', createTemplate);
campaignRouter.put('/templates/:id', updateTemplate);
campaignRouter.delete('/templates/:id', deleteTemplate);
campaignRouter.post('/images', imageUploadHandler);
campaignRouter.get('/', listCampaigns);
campaignRouter.get('/:id', getCampaign);
campaignRouter.post('/', createCampaign);
campaignRouter.put('/:id', updateCampaign);
campaignRouter.delete('/:id', deleteCampaign);
campaignRouter.post('/:id/autosave', autosaveCampaign);
campaignRouter.post('/:id/duplicate', duplicateCampaign);
campaignRouter.post('/:id/save-as-template', saveAsTemplate);
campaignRouter.post('/:id/send', sendCampaign);
