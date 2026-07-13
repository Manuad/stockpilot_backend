import { db } from '../config/index.js';
import { tierRepository } from '../repositories/tier.repository.js';
import type { CreateTierDto, UpdateTierDto } from '../models/tier.model.js';

export async function listTiers(tenantId: string) {
  return tierRepository(db).findByTenant(tenantId);
}

export async function getTierById(tenantId: string, id: string) {
  const tier = await tierRepository(db).findById(tenantId, id);
  if (!tier) {
    throw Object.assign(new Error('Nivel no encontrado.'), { code: 'NOT_FOUND', status: 404 });
  }
  return tier;
}

export async function createTier(tenantId: string, dto: CreateTierDto) {
  if (dto.fixedDiscountPercentage < 0 || dto.fixedDiscountPercentage > 100) {
    throw Object.assign(
      new Error('El porcentaje de descuento debe estar entre 0 y 100.'),
      { code: 'VALIDATION_ERROR', status: 400 },
    );
  }
  if (dto.minBimonthlyConsumption < 0) {
    throw Object.assign(
      new Error('El consumo mínimo bimestral no puede ser negativo.'),
      { code: 'VALIDATION_ERROR', status: 400 },
    );
  }
  const markup = dto.markupPercentage ?? 0;
  if (markup < 0 || markup > 1000) {
    throw Object.assign(
      new Error('El margen comercial debe estar entre 0 y 1000.'),
      { code: 'VALIDATION_ERROR', status: 400 },
    );
  }

  const repo = tierRepository(db);

  const count = await repo.countByTenant(tenantId);
  if (count >= 4) {
    throw Object.assign(
      new Error('Límite de niveles de cliente alcanzado (máximo 4 por tenant).'),
      { code: 'TIER_LIMIT_REACHED', status: 400 },
    );
  }

  const existing = await repo.findByName(tenantId, dto.name);
  if (existing) {
    throw Object.assign(
      new Error('Ya existe un nivel con ese nombre en este tenant.'),
      { code: 'DUPLICATE_NAME', status: 409 },
    );
  }

  return repo.create(tenantId, { ...dto, markupPercentage: markup });
}

export async function updateTier(tenantId: string, id: string, dto: UpdateTierDto) {
  if (dto.fixedDiscountPercentage !== undefined && (dto.fixedDiscountPercentage < 0 || dto.fixedDiscountPercentage > 100)) {
    throw Object.assign(
      new Error('El porcentaje de descuento debe estar entre 0 y 100.'),
      { code: 'VALIDATION_ERROR', status: 400 },
    );
  }
  if (dto.minBimonthlyConsumption !== undefined && dto.minBimonthlyConsumption < 0) {
    throw Object.assign(
      new Error('El consumo mínimo bimestral no puede ser negativo.'),
      { code: 'VALIDATION_ERROR', status: 400 },
    );
  }
  if (dto.markupPercentage !== undefined && (dto.markupPercentage < 0 || dto.markupPercentage > 1000)) {
    throw Object.assign(
      new Error('El margen comercial debe estar entre 0 y 1000.'),
      { code: 'VALIDATION_ERROR', status: 400 },
    );
  }

  const repo = tierRepository(db);

  if (dto.name !== undefined) {
    const existing = await repo.findByName(tenantId, dto.name, id);
    if (existing) {
      throw Object.assign(
        new Error('Ya existe un nivel con ese nombre en este tenant.'),
        { code: 'DUPLICATE_NAME', status: 409 },
      );
    }
  }

  const existing = await repo.findById(tenantId, id);
  if (!existing) {
    throw Object.assign(new Error('Nivel no encontrado.'), { code: 'NOT_FOUND', status: 404 });
  }

  const updated = await repo.update(tenantId, id, dto);
  if (!updated) {
    throw Object.assign(new Error('Nivel no encontrado.'), { code: 'NOT_FOUND', status: 404 });
  }
  return updated;
}

export async function deleteTier(tenantId: string, id: string) {
  const deleted = await tierRepository(db).delete(tenantId, id);
  if (!deleted) {
    throw Object.assign(new Error('Nivel no encontrado.'), { code: 'NOT_FOUND', status: 404 });
  }
}
