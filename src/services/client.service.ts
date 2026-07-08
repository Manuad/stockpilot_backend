import { db } from '../config/index.js';
import { clientRepository } from '../repositories/client.repository.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import type { CreateExternalClientDto, UpdateExternalClientDto, ClientListParams } from '../models/client.model.js';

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

    await pgClient.query('COMMIT');
    return updated;
  } catch (e) {
    await pgClient.query('ROLLBACK');
    throw e;
  } finally {
    pgClient.release();
  }
}
