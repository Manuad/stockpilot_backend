import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';
import { db, env } from '../config/index.js';
import { imapSettingsRepository } from '../repositories/imap-settings.repository.js';
import { userRepository } from '../repositories/user.repository.js';

const ALGORITHM = 'aes-256-gcm';

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  tls: boolean;
}

export interface SmtpPublicConfig {
  configured: true;
  host: string;
  port: number;
  user: string;
  tls: boolean;
}

export interface SmtpNotConfigured {
  configured: false;
}

function getEncryptionKey(): Buffer {
  return Buffer.from(env.smtpEncryptionKey, 'hex');
}

export function encryptSmtpConfig(config: SmtpConfig): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const payload = Buffer.from(JSON.stringify(config));
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

export function decryptSmtpConfig(ciphertext: string): SmtpConfig {
  const key = getEncryptionKey();
  const buf = Buffer.from(ciphertext, 'base64');
  const iv = buf.subarray(0, 12);
  const authTag = buf.subarray(12, 28);
  const encrypted = buf.subarray(28);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(decrypted.toString()) as SmtpConfig;
}

export const imapSettingsService = {
  async verifyAndSaveSmtpConfig(
    tenantId: string,
    actorId: string,
    config: SmtpConfig,
  ): Promise<{ success: true } | { success: false; message: string }> {
    const userRepo = userRepository(db);
    const actor = await userRepo.findById(tenantId, actorId);
    const superAdminEmail = actor?.email ?? config.user;
    try {
      const transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.tls,
        auth: { user: config.user, pass: config.password },
      });

      await transporter.verify();
      await transporter.sendMail({
        from: config.user,
        to: superAdminEmail,
        subject: 'StockPilot — Verificación de correo',
        text: 'Su servidor de correo está configurado correctamente en StockPilot.',
      });

      const encrypted = encryptSmtpConfig(config);
      await imapSettingsRepository.saveSmtpConfig(db, tenantId, encrypted);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error desconocido al conectar con el servidor SMTP';
      return { success: false, message };
    }
  },

  async getSmtpPublicConfig(tenantId: string): Promise<SmtpPublicConfig | SmtpNotConfigured> {
    const encrypted = await imapSettingsRepository.getSmtpConfig(db, tenantId);
    if (!encrypted) return { configured: false };

    const config = decryptSmtpConfig(encrypted);
    return {
      configured: true,
      host: config.host,
      port: config.port,
      user: config.user,
      tls: config.tls,
    };
  },
};
