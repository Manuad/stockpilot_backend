import { Router } from 'express';
import { listClients, getClient, createClient, updateClient } from '../controllers/client.controller.js';
import { generateToken, updateTokenStatus, listTokens } from '../controllers/token.controller.js';

export const clientRouter = Router();

clientRouter.get('/', listClients);
clientRouter.get('/:id', getClient);
clientRouter.post('/', createClient);
clientRouter.patch('/:id', updateClient);

clientRouter.get('/:id/tokens', listTokens);
clientRouter.post('/:id/tokens', generateToken);
clientRouter.patch('/:id/tokens/:tokenId', updateTokenStatus);
