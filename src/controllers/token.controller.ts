import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import * as tokenService from '../services/token.service.js';

const updateStatusSchema = z.object({
  status: z.enum(['paused', 'revoked', 'active']),
});

export async function generateToken(req: Request, res: Response, next: NextFunction) {
  try {
    const clientId = req.params['id'] as string;
    const { token, plainText } = await tokenService.createToken(req.tenant!.id, req.tenant!.actorId, clientId);
    res.status(201).json({
      data: {
        token: plainText,
        id: token.id,
        status: token.status,
        createdAt: token.createdAt,
      },
    });
  } catch (e) {
    next(e);
  }
}

export async function updateTokenStatus(req: Request, res: Response, next: NextFunction) {
  const parsed = updateStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }
  try {
    const clientId = req.params['id'] as string;
    const tokenId = req.params['tokenId'] as string;
    const { status } = parsed.data;

    let updated;
    if (status === 'paused') {
      updated = await tokenService.pauseToken(req.tenant!.id, req.tenant!.actorId, clientId, tokenId);
    } else if (status === 'revoked') {
      updated = await tokenService.revokeToken(req.tenant!.id, req.tenant!.actorId, clientId, tokenId);
    } else {
      updated = await tokenService.reactivateToken(req.tenant!.id, req.tenant!.actorId, clientId, tokenId);
    }

    res.json({ data: updated });
  } catch (e) {
    next(e);
  }
}

export async function listTokens(req: Request, res: Response, next: NextFunction) {
  try {
    const clientId = req.params['id'] as string;
    const tokens = await tokenService.listTokens(req.tenant!.id, clientId);
    const safeTokens = tokens.map(t => ({
      id: t.id,
      status: t.status,
      createdAt: t.createdAt,
      revokedAt: t.revokedAt,
      externalClientId: t.externalClientId,
    }));
    res.json({ data: safeTokens });
  } catch (e) {
    next(e);
  }
}
