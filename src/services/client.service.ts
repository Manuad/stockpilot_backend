import { db } from '../config/index.js';
import { clientRepository } from '../repositories/client.repository.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import { tierRepository } from '../repositories/tier.repository.js';
import type { CreateExternalClientDto, UpdateExternalClientDto, ClientListParams, TierSuggestion } from '../models/client.model.js';

const RFC_REGEX = /^[A-Z&Ñ]{3,4}\d{6}[A-Z\d]{3}$/i;

export function validateRfc(rfc: string): boolean {
  return RFC_REGEX.test(rfc);
}

export async function listClients(tenantId: string, params: ClientListParams) {
  return clientRepository(db).findAll(tenantId, params);
}

export async function getClientById(tenantId: string, id: string) {
  const client = await clientRepository(db).findById(tenantId, id);
  if (!client) {
    throw Object.assign(new Error('No se encontró el cliente solicitado.'), { code: 'NOT_FOUND', status: 404 });
  }
  return client;
}

export async function createClient(tenantId: string, actorId: string, dto: CreateExternalClientDto) {
  if (!validateRfc(dto.rfc)) {
    throw Object.assign(
      new Error('El RFC no tiene el formato esperado para México.'),
      { code: 'RFC_INVALID', status: 400 },
    );
  }

  const pgClient = await db.connect();
  try {
    await pgClient.query('BEGIN');
    const repo = clientRepository(pgClient);
    const auditRepo = auditLogRepository(pgClient);

    const client = await repo.create(tenantId, dto);
    await auditRepo.insert(tenantId, {
      actorId,
      action: 'client_created',
      payload: { clientId: client.id, name: client.name, rfc: client.rfc },
    });
    await pgClient.query('COMMIT');
    return client;
  } catch (e) {
    await pgClient.query('ROLLBACK');
    throw e;
  } finally {
    pgClient.release();
  }
}

const FISCAL_FIELDS = new Set(['name', 'rfc', 'cfdiUse', 'fiscalRegime', 'fiscalAddress']);
const TIER_FIELD = 'customerTierId';

export async function updateClient(tenantId: string, actorId: string, id: string, dto: UpdateExternalClientDto) {
  if (dto.rfc !== undefined && !validateRfc(dto.rfc)) {
    throw Object.assign(
      new Error('El RFC no tiene el formato esperado para México.'),
      { code: 'RFC_INVALID', status: 400 },
    );
  }

  const pgClient = await db.connect();
  try {
    await pgClient.query('BEGIN');
    const repo = clientRepository(pgClient);
    const auditRepo = auditLogRepository(pgClient);

    const existing = await repo.findById(tenantId, id);
    if (!existing) {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('No se encontró el cliente solicitado.'), { code: 'NOT_FOUND', status: 404 });
    }

    const updated = await repo.update(tenantId, id, dto);
    if (!updated) {
      await pgClient.query('ROLLBACK');
      throw Object.assign(new Error('No se encontró el cliente solicitado.'), { code: 'NOT_FOUND', status: 404 });
    }

    if (dto.email !== undefined) {
      await auditRepo.insert(tenantId, {
        actorId,
        action: 'client_email_updated',
        payload: { clientId: id, email: dto.email },
      });
    }

    const changedFiscalFields = (Object.keys(dto) as Array<keyof UpdateExternalClientDto>).filter(k => FISCAL_FIELDS.has(k));
    if (changedFiscalFields.length > 0) {
      const changedPayload: Record<string, unknown> = { clientId: id };
      for (const field of changedFiscalFields) {
        changedPayload[field] = dto[field];
      }
      await auditRepo.insert(tenantId, {
        actorId,
        action: 'client_fiscal_updated',
        payload: changedPayload,
      });
    }

    if (TIER_FIELD in dto) {
      await auditRepo.insert(tenantId, {
        actorId,
        action: 'client_tier_assigned',
        payload: { clientId: id, customerTierId: dto.customerTierId ?? null },
      });
    }

    await pgClient.query('COMMIT');
    return updated;
  } catch (e) {
    await pgClient.query('ROLLBACK');
    throw e;
  } finally {
    pgClient.release();
  }
}

export async function getPendingTierSuggestion(tenantId: string, clientId: string): Promise<TierSuggestion | null> {
  const client = await clientRepository(db).findById(tenantId, clientId);
  if (!client) {
    throw Object.assign(new Error('No se encontró el cliente solicitado.'), { code: 'NOT_FOUND', status: 404 });
  }
  return clientRepository(db).findPendingSuggestionForClient(tenantId, clientId);
}

export async function approveTierSuggestion(tenantId: string, actorId: string, clientId: string) {
  const pgClient = await db.connect();
  try {
    await pgClient.query('BEGIN');
    const clientRepo = clientRepository(pgClient);
    const tierRepo = tierRepository(pgClient);
    const auditRepo = auditLogRepository(pgClient);

    const existing = await clientRepo.findById(tenantId, clientId);
    if (!existing) {
      throw Object.assign(new Error('No se encontró el cliente solicitado.'), { code: 'NOT_FOUND', status: 404 });
    }

    const suggestion = await clientRepo.findPendingSuggestionForClient(tenantId, clientId);
    if (!suggestion) {
      throw Object.assign(new Error('No hay sugerencia de ascenso pendiente para este cliente.'), { code: 'NOT_FOUND', status: 404 });
    }

    const suggestedTier = await tierRepo.findById(tenantId, suggestion.suggestedTierId);
    if (!suggestedTier) {
      throw Object.assign(new Error('El nivel sugerido ya no existe.'), { code: 'NOT_FOUND', status: 404 });
    }

    await clientRepo.update(tenantId, clientId, { customerTierId: suggestion.suggestedTierId });
    const resolved = await clientRepo.resolveSuggestion(tenantId, clientId, 'approved');

    await auditRepo.insert(tenantId, {
      actorId,
      action: 'client_tier_updated',
      payload: {
        clientId,
        previousTierId: existing.customerTierId,
        newTierId: suggestion.suggestedTierId,
        suggestionId: suggestion.id,
      },
    });

    await pgClient.query('COMMIT');
    return { client: await clientRepository(db).findById(tenantId, clientId), suggestion: resolved };
  } catch (e) {
    await pgClient.query('ROLLBACK');
    throw e;
  } finally {
    pgClient.release();
  }
}

export async function rejectTierSuggestion(tenantId: string, actorId: string, clientId: string) {
  const pgClient = await db.connect();
  try {
    await pgClient.query('BEGIN');
    const clientRepo = clientRepository(pgClient);
    const auditRepo = auditLogRepository(pgClient);

    const existing = await clientRepo.findById(tenantId, clientId);
    if (!existing) {
      throw Object.assign(new Error('No se encontró el cliente solicitado.'), { code: 'NOT_FOUND', status: 404 });
    }

    const suggestion = await clientRepo.findPendingSuggestionForClient(tenantId, clientId);
    if (!suggestion) {
      throw Object.assign(new Error('No hay sugerencia de ascenso pendiente para este cliente.'), { code: 'NOT_FOUND', status: 404 });
    }

    const resolved = await clientRepo.resolveSuggestion(tenantId, clientId, 'rejected');

    await auditRepo.insert(tenantId, {
      actorId,
      action: 'client_tier_suggestion_rejected',
      payload: { clientId, suggestionId: suggestion.id, suggestedTierId: suggestion.suggestedTierId },
    });

    await pgClient.query('COMMIT');
    return resolved;
  } catch (e) {
    await pgClient.query('ROLLBACK');
    throw e;
  } finally {
    pgClient.release();
  }
}
