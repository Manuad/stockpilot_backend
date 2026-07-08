import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { imapSettingsService } from '../services/imap-settings.service.js';

const SmtpConfigSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  user: z.string().min(1),
  password: z.string().min(1),
  tls: z.boolean(),
});

export async function getImapSettings(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const config = await imapSettingsService.getSmtpPublicConfig(tenantId);
    res.json({ data: config });
  } catch (e) {
    next(e);
  }
}

export async function saveImapSettings(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const actorId = req.tenant!.actorId;

    const parsed = SmtpConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Datos inválidos' } });
      return;
    }

    const result = await imapSettingsService.verifyAndSaveSmtpConfig(tenantId, actorId, parsed.data);

    if (!result.success) {
      res.status(422).json({ error: { code: 'SMTP_ERROR', message: result.message } });
      return;
    }

    res.json({ data: { success: true } });
  } catch (e) {
    next(e);
  }
}
