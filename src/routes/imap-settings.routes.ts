import { Router } from 'express';
import { getImapSettings, saveImapSettings } from '../controllers/imap-settings.controller.js';

export const imapSettingsRouter = Router();

imapSettingsRouter.get('/', getImapSettings);
imapSettingsRouter.put('/', saveImapSettings);
