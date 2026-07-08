import { Router } from 'express';
import { discoverySse } from '../controllers/lead-discovery.controller.js';

export const leadDiscoverySseRouter = Router();

// SSE auth is handled internally via query param (EventSource cannot set headers)
leadDiscoverySseRouter.get('/:taskId/sse', discoverySse);
