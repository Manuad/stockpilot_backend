import { Router } from 'express';
import { requireApiToken } from '../middlewares/api-token-auth.js';
import { apiTokenRateLimiter } from '../middlewares/rate-limiter.js';
import { createOrder, getOrder } from '../controllers/order.controller.js';

export const orderRouter = Router();

orderRouter.post('/', requireApiToken, apiTokenRateLimiter, createOrder);
orderRouter.get('/:id', requireApiToken, apiTokenRateLimiter, getOrder);
