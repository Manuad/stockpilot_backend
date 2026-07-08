import { db } from '../config/index.js';
import { leadRepository } from '../repositories/lead.repository.js';
import type { CreateLeadDto } from '../models/lead.model.js';

export async function createLead(tenantId: string, dto: CreateLeadDto) {
  try {
    return await leadRepository(db).create(tenantId, dto);
  } catch (e: unknown) {
    const err = e as { code?: string };
    if (err.code === '23505') {
      throw Object.assign(
        new Error('Este lead ya se encuentra registrado.'),
        { code: 'DUPLICATE_LEAD_PHONE', status: 409 },
      );
    }
    throw e;
  }
}
