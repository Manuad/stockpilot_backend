import { Router } from 'express';
import { listTiers, createTier, updateTier, deleteTier } from '../controllers/tier.controller.js';

export const tierRouter = Router();

tierRouter.get('/', listTiers);
tierRouter.post('/', createTier);
tierRouter.patch('/:id', updateTier);
tierRouter.delete('/:id', deleteTier);
