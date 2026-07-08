import { Router } from 'express';
import { getHealth, impersonate } from '../controllers/godmode.controller.js';

export const godmodeRouter = Router();

godmodeRouter.get('/health', getHealth);
godmodeRouter.post('/impersonate/:tenantId', impersonate);
