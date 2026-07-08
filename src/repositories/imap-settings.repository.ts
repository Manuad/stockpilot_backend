import type { DbClient } from './base.repository.js';

export const imapSettingsRepository = {
  async saveSmtpConfig(db: DbClient, tenantId: string, encrypted: string): Promise<void> {
    await db.query(
      'UPDATE tenants SET smtp_config_encrypted = $2 WHERE id = $1',
      [tenantId, encrypted],
    );
  },

  async getSmtpConfig(db: DbClient, tenantId: string): Promise<string | null> {
    const result = await db.query<{ smtp_config_encrypted: string | null }>(
      'SELECT smtp_config_encrypted FROM tenants WHERE id = $1',
      [tenantId],
    );
    return result.rows[0]?.smtp_config_encrypted ?? null;
  },
};
