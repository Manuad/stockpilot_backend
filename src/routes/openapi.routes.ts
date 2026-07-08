import { Router } from 'express';
import { spec } from '../openapi/spec.js';

export const openapiRouter = Router();

openapiRouter.get('/', (_req, res) => {
  res.json(spec);
});
