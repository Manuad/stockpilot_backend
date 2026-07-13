import { Router } from 'express';
import { listClients, getClient, createClient, updateClient, approveTier, rejectTier, getPendingTierSuggestion } from '../controllers/client.controller.js';
import { generateToken, updateTokenStatus, listTokens } from '../controllers/token.controller.js';
import { listAddresses, createAddress, updateAddress, deleteAddress } from '../controllers/delivery-address.controller.js';
import { requireRole } from '../middlewares/role-check.js';

export const clientRouter = Router();

clientRouter.get('/', listClients);
clientRouter.get('/:id', getClient);
clientRouter.post('/', createClient);
clientRouter.patch('/:id', updateClient);

clientRouter.get('/:id/tier-suggestion', getPendingTierSuggestion);
clientRouter.post('/:id/approve-tier', approveTier);
clientRouter.post('/:id/reject-tier', rejectTier);

clientRouter.get('/:id/tokens', listTokens);
clientRouter.post('/:id/tokens', generateToken);
clientRouter.patch('/:id/tokens/:tokenId', updateTokenStatus);

clientRouter.get('/:id/addresses', listAddresses);
clientRouter.post('/:id/addresses', requireRole('admin', 'super_admin', 'godmode'), createAddress);
clientRouter.patch('/:id/addresses/:addressId', requireRole('admin', 'super_admin', 'godmode'), updateAddress);
clientRouter.delete('/:id/addresses/:addressId', requireRole('admin', 'super_admin', 'godmode'), deleteAddress);
