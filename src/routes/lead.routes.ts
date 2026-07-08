import { Router } from 'express';
import { createLead } from '../controllers/lead.controller.js';
import { startDiscovery, getDiscoveryStatus } from '../controllers/lead-discovery.controller.js';

export const leadRouter = Router();

// Discovery routes — must come before generic routes
leadRouter.post('/discover', startDiscovery);
leadRouter.get('/discover/:taskId', getDiscoveryStatus);

leadRouter.post('/', createLead);
