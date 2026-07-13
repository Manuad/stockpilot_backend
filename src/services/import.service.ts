import * as XLSX from 'xlsx';
import { db } from '../config/index.js';
import { importRepository } from '../repositories/import.repository.js';
import { inventoryItemRepository } from '../repositories/inventory-item.repository.js';
import { auditLogRepository } from '../repositories/audit-log.repository.js';
import type { ImportItemDto } from '../repositories/import.repository.js';

export interface ImportError {
  row: number;
  sku: string;
  error: string;
}

export interface ImportPreviewResult {
  newCount: number;
  existingCount: number;
  errors: ImportError[];
}

export interface ImportResult {
  created: number;
  updated: number;
  errors: number;
  errorReport: ImportError[];
}

const ACCEPTED_MIMETYPES = new Set([
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream', // some browsers send this for csv
]);

function parseBuffer(buffer: Buffer, mimetype: string): Record<string, unknown>[] {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]!];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
}

function parseOptionalNumeric(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  const n = parseFloat(String(val));
  return isNaN(n) ? undefined : n;
}

function validateRow(
  row: Record<string, unknown>,
  rowIndex: number,
): { dto: ImportItemDto } | { error: string; sku: string } {
  const sku = String(row['sku'] ?? '').trim();
  const name = String(row['name'] ?? '').trim();
  const rawQty = row['quantity'];
  const quantity = rawQty === null || rawQty === '' ? 0 : parseInt(String(rawQty), 10);
  const warningThreshold = parseInt(String(row['warning_threshold'] ?? ''), 10);
  const criticalThreshold = parseInt(String(row['critical_threshold'] ?? ''), 10);
  const safeThreshold = parseInt(String(row['safe_threshold'] ?? ''), 10);
  const description = String(row['description'] ?? '').trim() || undefined;
  const price = parseOptionalNumeric(row['price']);
  const cost = parseOptionalNumeric(row['cost']);

  if (!sku) return { error: 'SKU es obligatorio', sku: '' };
  if (!name) return { error: 'Nombre es obligatorio', sku };
  if (isNaN(warningThreshold) || warningThreshold < 0) return { error: 'warning_threshold debe ser entero ≥ 0', sku };
  if (isNaN(criticalThreshold) || criticalThreshold < 0) return { error: 'critical_threshold debe ser entero ≥ 0', sku };
  if (isNaN(safeThreshold) || safeThreshold < 0) return { error: 'safe_threshold debe ser entero ≥ 0', sku };
  if (!isNaN(quantity) && quantity < 0) return { error: 'quantity debe ser entero ≥ 0', sku };
  if (price !== undefined && price < 0) return { error: 'price debe ser número ≥ 0', sku };
  if (cost !== undefined && cost < 0) return { error: 'cost debe ser número ≥ 0', sku };

  return {
    dto: {
      sku,
      name,
      description,
      quantity: isNaN(quantity) ? 0 : quantity,
      warningThreshold,
      criticalThreshold,
      safeThreshold,
      ...(price !== undefined ? { price } : {}),
      ...(cost !== undefined ? { cost } : {}),
    },
  };
}

export async function previewImport(
  tenantId: string,
  buffer: Buffer,
  mimetype: string,
): Promise<ImportPreviewResult> {
  if (!ACCEPTED_MIMETYPES.has(mimetype)) {
    throw Object.assign(new Error('Tipo de archivo no permitido. Usa CSV o Excel (.xlsx).'), {
      code: 'INVALID_FILE_TYPE',
      status: 400,
    });
  }

  const rows = parseBuffer(buffer, mimetype);
  const errors: ImportError[] = [];
  const validSkus: string[] = [];

  rows.forEach((row, idx) => {
    const result = validateRow(row, idx + 2); // +2 because row 1 is header
    if ('error' in result) {
      errors.push({ row: idx + 2, sku: result.sku, error: result.error });
    } else {
      validSkus.push(result.dto.sku);
    }
  });

  // Query which SKUs already exist in this tenant (read-only, no transaction needed)
  const repo = inventoryItemRepository(db);
  let existingCount = 0;
  for (const sku of validSkus) {
    const existing = await repo.findBySku(tenantId, sku);
    if (existing) existingCount++;
  }
  const newCount = validSkus.length - existingCount;

  return { newCount, existingCount, errors };
}

export async function bulkImportInventory(
  tenantId: string,
  actorId: string,
  buffer: Buffer,
  mimetype: string,
): Promise<ImportResult> {
  if (!ACCEPTED_MIMETYPES.has(mimetype)) {
    throw Object.assign(new Error('Tipo de archivo no permitido. Usa CSV o Excel (.xlsx).'), {
      code: 'INVALID_FILE_TYPE',
      status: 400,
    });
  }

  const rows = parseBuffer(buffer, mimetype);
  const errorReport: ImportError[] = [];
  const validDtos: ImportItemDto[] = [];
  const validDtoRows: number[] = [];

  rows.forEach((row, idx) => {
    const result = validateRow(row, idx + 2);
    if ('error' in result) {
      errorReport.push({ row: idx + 2, sku: result.sku, error: result.error });
    } else {
      validDtos.push(result.dto);
      validDtoRows.push(idx + 2);
    }
  });

  let created = 0;
  let updated = 0;

  const client = await db.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    const repo = importRepository(client);
    const auditRepo = auditLogRepository(client);

    for (const dto of validDtos) {
      const { created: wasCreated } = await repo.upsertBySku(tenantId, dto);
      if (wasCreated) {
        created++;
      } else {
        updated++;
      }
    }

    await auditRepo.insert(tenantId, {
      actorId,
      action: 'bulk_import',
      payload: { created, updated, errors: errorReport.length },
    });

    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  return { created, updated, errors: errorReport.length, errorReport };
}
