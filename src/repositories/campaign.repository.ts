import type { DbClient } from './base.repository.js';
import type { Campaign, CampaignTemplate, CreateCampaignDto, UpdateCampaignDto, AutosaveCampaignDto, CampaignListParams, CreateTemplateDto, UpdateTemplateDto } from '../models/campaign.model.js';

function mapTemplateRow(row: Record<string, unknown>): CampaignTemplate {
  return {
    id: row['id'] as string,
    tenantId: row['tenant_id'] as string,
    name: row['name'] as string,
    subject: row['subject'] as string,
    body: row['body'] as string,
    createdBy: row['created_by'] as string,
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
  };
}

function mapRow(row: Record<string, unknown>): Campaign {
  return {
    id: row['id'] as string,
    tenantId: row['tenant_id'] as string,
    name: row['name'] as string,
    subject: row['subject'] as string,
    body: row['body'] as string,
    status: row['status'] as Campaign['status'],
    sentAt: (row['sent_at'] as string) ?? null,
    recipientCount: row['recipient_count'] !== null ? parseInt(row['recipient_count'] as string, 10) : null,
    templateId: (row['template_id'] as string) ?? null,
    createdBy: row['created_by'] as string,
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
  };
}

export function campaignRepository(db: DbClient) {
  return {
    async findAll(tenantId: string, params: CampaignListParams): Promise<{ items: Campaign[]; total: number }> {
      const page = params.page ?? 1;
      const limit = params.limit ?? 20;
      const offset = (page - 1) * limit;

      const countResult = await db.query<Record<string, unknown>>(
        'SELECT COUNT(*) FROM campaigns WHERE tenant_id = $1',
        [tenantId],
      );
      const total = parseInt(countResult.rows[0]?.['count'] as string, 10);

      const result = await db.query<Record<string, unknown>>(
        `SELECT * FROM campaigns WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
        [tenantId, limit, offset],
      );
      return { items: result.rows.map(mapRow), total };
    },

    async findById(tenantId: string, id: string): Promise<Campaign | null> {
      const result = await db.query<Record<string, unknown>>(
        'SELECT * FROM campaigns WHERE tenant_id = $1 AND id = $2',
        [tenantId, id],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async create(tenantId: string, createdBy: string, dto: CreateCampaignDto): Promise<Campaign> {
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO campaigns (tenant_id, name, subject, body, created_by, template_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          tenantId,
          dto.name,
          dto.subject,
          dto.body ?? '',
          createdBy,
          dto.templateId ?? null,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapRow(row);
    },

    async update(tenantId: string, id: string, dto: UpdateCampaignDto): Promise<Campaign | null> {
      const result = await db.query<Record<string, unknown>>(
        `UPDATE campaigns
         SET name = $3, subject = $4, body = $5, template_id = $6, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2
         RETURNING *`,
        [tenantId, id, dto.name, dto.subject, dto.body ?? '', dto.templateId ?? null],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async autosave(tenantId: string, id: string, dto: AutosaveCampaignDto): Promise<Campaign | null> {
      const sets: string[] = ['updated_at = NOW()'];
      const values: unknown[] = [tenantId, id];
      let idx = 3;
      if (dto.name !== undefined) { sets.push(`name = $${idx++}`); values.push(dto.name); }
      if (dto.subject !== undefined) { sets.push(`subject = $${idx++}`); values.push(dto.subject); }
      if (dto.body !== undefined) { sets.push(`body = $${idx++}`); values.push(dto.body); }

      const result = await db.query<Record<string, unknown>>(
        `UPDATE campaigns SET ${sets.join(', ')} WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        values,
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async findTemplates(tenantId: string): Promise<CampaignTemplate[]> {
      const result = await db.query<Record<string, unknown>>(
        `SELECT * FROM campaign_templates WHERE tenant_id = $1 ORDER BY created_at DESC`,
        [tenantId],
      );
      return result.rows.map(mapTemplateRow);
    },

    async findTemplateById(tenantId: string, id: string): Promise<CampaignTemplate | null> {
      const result = await db.query<Record<string, unknown>>(
        `SELECT * FROM campaign_templates WHERE tenant_id = $1 AND id = $2`,
        [tenantId, id],
      );
      const row = result.rows[0];
      return row ? mapTemplateRow(row) : null;
    },

    async createTemplate(tenantId: string, createdBy: string, dto: CreateTemplateDto): Promise<CampaignTemplate> {
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO campaign_templates (tenant_id, name, subject, body, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [tenantId, dto.name, dto.subject, dto.body ?? '', createdBy],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapTemplateRow(row);
    },

    async updateTemplate(tenantId: string, id: string, dto: UpdateTemplateDto): Promise<CampaignTemplate | null> {
      const result = await db.query<Record<string, unknown>>(
        `UPDATE campaign_templates
         SET name = $3, subject = $4, body = $5, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2
         RETURNING *`,
        [tenantId, id, dto.name, dto.subject, dto.body ?? ''],
      );
      const row = result.rows[0];
      return row ? mapTemplateRow(row) : null;
    },

    async deleteTemplate(tenantId: string, id: string): Promise<boolean> {
      const result = await db.query<Record<string, unknown>>(
        `DELETE FROM campaign_templates WHERE tenant_id = $1 AND id = $2 RETURNING id`,
        [tenantId, id],
      );
      return (result.rowCount ?? 0) > 0;
    },

    async setSending(tenantId: string, id: string): Promise<Campaign | null> {
      const result = await db.query<Record<string, unknown>>(
        `UPDATE campaigns SET status = 'sending', updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2 AND status IN ('draft', 'failed')
         RETURNING *`,
        [tenantId, id],
      );
      const row = result.rows[0];
      return row ? mapRow(row) : null;
    },

    async clearRecipients(tenantId: string, campaignId: string): Promise<void> {
      await db.query(
        `DELETE FROM campaign_recipients WHERE tenant_id = $1 AND campaign_id = $2`,
        [tenantId, campaignId],
      );
    },

    async insertRecipients(
      tenantId: string,
      campaignId: string,
      recipients: Array<{ externalClientId: string; email: string }>,
    ): Promise<void> {
      if (recipients.length === 0) return;
      const values: unknown[] = [];
      const placeholders = recipients.map((r, i) => {
        const base = i * 4;
        values.push(campaignId, r.externalClientId, r.email, tenantId);
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`;
      });
      await db.query(
        `INSERT INTO campaign_recipients (campaign_id, external_client_id, email, tenant_id) VALUES ${placeholders.join(', ')}`,
        values,
      );
    },

    async markSent(tenantId: string, id: string, recipientCount: number): Promise<void> {
      await db.query(
        `UPDATE campaigns SET status = 'sent', sent_at = NOW(), recipient_count = $3, updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, id, recipientCount],
      );
    },

    async markFailed(tenantId: string, id: string): Promise<void> {
      await db.query(
        `UPDATE campaigns SET status = 'failed', updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2`,
        [tenantId, id],
      );
    },

    async duplicate(tenantId: string, id: string, actorId: string): Promise<Campaign | null> {
      const found = await db.query<Record<string, unknown>>(
        'SELECT * FROM campaigns WHERE tenant_id = $1 AND id = $2',
        [tenantId, id],
      );
      const original = found.rows[0] ? mapRow(found.rows[0]) : null;
      if (!original) return null;

      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO campaigns (tenant_id, name, subject, body, template_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          tenantId,
          `Copia de ${original.name}`,
          original.subject,
          original.body,
          original.templateId,
          actorId,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Insert did not return a row');
      return mapRow(row);
    },

    async delete(tenantId: string, id: string): Promise<'deleted' | 'not_draft' | null> {
      const found = await db.query<Record<string, unknown>>(
        'SELECT status FROM campaigns WHERE tenant_id = $1 AND id = $2',
        [tenantId, id],
      );
      const row = found.rows[0];
      if (!row) return null;
      if (row['status'] !== 'draft') return 'not_draft';
      await db.query(
        'DELETE FROM campaigns WHERE tenant_id = $1 AND id = $2',
        [tenantId, id],
      );
      return 'deleted';
    },

    async findRecipientsForCampaign(
      campaignId: string,
    ): Promise<Array<{ id: string; externalClientId: string; email: string }>> {
      const result = await db.query<Record<string, unknown>>(
        `SELECT id, external_client_id, email FROM campaign_recipients WHERE campaign_id = $1`,
        [campaignId],
      );
      return result.rows.map((row) => ({
        id: row['id'] as string,
        externalClientId: row['external_client_id'] as string,
        email: row['email'] as string,
      }));
    },
  };
}
