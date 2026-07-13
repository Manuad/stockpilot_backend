import type { DbClient } from './base.repository.js';
import type { DeliveryAddress, CreateDeliveryAddressDto, UpdateDeliveryAddressDto } from '../models/delivery-address.model.js';

function mapRow(row: Record<string, unknown>): DeliveryAddress {
  return {
    id: row['id'] as string,
    externalClientId: row['external_client_id'] as string,
    tenantId: row['tenant_id'] as string,
    label: row['label'] as string,
    addressLine1: row['address_line_1'] as string,
    addressLine2: (row['address_line_2'] as string | null) ?? null,
    city: row['city'] as string,
    state: row['state'] as string,
    postalCode: row['postal_code'] as string,
    country: row['country'] as string,
    createdAt: row['created_at'] as Date,
  };
}

export const deliveryAddressRepository = (db: DbClient) => ({
  async findByClient(tenantId: string, clientId: string): Promise<DeliveryAddress[]> {
    const result = await db.query<Record<string, unknown>>(
      `SELECT * FROM delivery_addresses
       WHERE tenant_id = $1 AND external_client_id = $2
       ORDER BY created_at ASC`,
      [tenantId, clientId],
    );
    return result.rows.map(mapRow);
  },

  async findById(tenantId: string, id: string): Promise<DeliveryAddress | null> {
    const result = await db.query<Record<string, unknown>>(
      `SELECT * FROM delivery_addresses WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async create(tenantId: string, clientId: string, dto: CreateDeliveryAddressDto): Promise<DeliveryAddress> {
    const result = await db.query<Record<string, unknown>>(
      `INSERT INTO delivery_addresses
         (tenant_id, external_client_id, label, address_line_1, address_line_2, city, state, postal_code, country)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        tenantId,
        clientId,
        dto.label,
        dto.addressLine1,
        dto.addressLine2 ?? null,
        dto.city,
        dto.state,
        dto.postalCode,
        dto.country ?? 'México',
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Insert did not return a row');
    return mapRow(row);
  },

  async update(tenantId: string, id: string, dto: UpdateDeliveryAddressDto): Promise<DeliveryAddress | null> {
    const setClauses: string[] = [];
    const values: unknown[] = [tenantId, id];

    const fieldMap: Array<[keyof UpdateDeliveryAddressDto, string]> = [
      ['label', 'label'],
      ['addressLine1', 'address_line_1'],
      ['addressLine2', 'address_line_2'],
      ['city', 'city'],
      ['state', 'state'],
      ['postalCode', 'postal_code'],
      ['country', 'country'],
    ];

    for (const [dtoKey, col] of fieldMap) {
      if (dto[dtoKey] !== undefined) {
        values.push(dto[dtoKey]);
        setClauses.push(`${col} = $${values.length}`);
      }
    }

    if (setClauses.length === 0) return this.findById(tenantId, id);

    const result = await db.query<Record<string, unknown>>(
      `UPDATE delivery_addresses SET ${setClauses.join(', ')}
       WHERE tenant_id = $1 AND id = $2
       RETURNING *`,
      values,
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async delete(tenantId: string, id: string): Promise<boolean> {
    const result = await db.query(
      `DELETE FROM delivery_addresses WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    return (result.rowCount ?? 0) > 0;
  },
});
