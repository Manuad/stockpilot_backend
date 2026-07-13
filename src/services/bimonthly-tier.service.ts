import type { DbClient } from '../repositories/base.repository.js';
import { clientRepository } from '../repositories/client.repository.js';
import { tierRepository } from '../repositories/tier.repository.js';

export function getCurrentBimonthIndex(date: Date): number {
  return Math.floor((date.getMonth()) / 2);
}

export function isSameBimonth(date1: Date, date2: Date): boolean {
  if (date1.getFullYear() !== date2.getFullYear()) return false;
  return getCurrentBimonthIndex(date1) === getCurrentBimonthIndex(date2);
}

export async function recalculateBimonthlyConsumption(
  dbClient: DbClient,
  tenantId: string,
  clientId: string,
): Promise<number> {
  const now = new Date();
  const bimonthIndex = getCurrentBimonthIndex(now);
  const year = now.getFullYear();

  const result = await dbClient.query<{ total: string }>(
    `SELECT COALESCE(SUM(
       (SELECT COALESCE(SUM((item->>'unitPriceAfterDiscount')::numeric * (item->>'quantity')::numeric), 0)
        FROM jsonb_array_elements(kc.items) AS item)
     ), 0) AS total
     FROM kanban_cards kc
     WHERE kc.tenant_id = $1
       AND kc.external_client_id = $2
       AND kc.status = 'done'
       AND FLOOR((EXTRACT(MONTH FROM kc.updated_at) - 1) / 2) = $3
       AND EXTRACT(YEAR FROM kc.updated_at) = $4`,
    [tenantId, clientId, bimonthIndex, year],
  );

  const consumption = parseFloat(result.rows[0]?.total ?? '0');
  await clientRepository(dbClient).updateBimonthlyConsumption(tenantId, clientId, consumption);
  return consumption;
}

export async function checkAndCreateSuggestion(
  dbClient: DbClient,
  tenantId: string,
  clientId: string,
  consumption: number,
): Promise<void> {
  const clientRepo = clientRepository(dbClient);
  const tierRepo = tierRepository(dbClient);

  const client = await clientRepo.findById(tenantId, clientId);
  if (!client) return;

  const allTiers = await tierRepo.findByTenant(tenantId);
  if (allTiers.length === 0) return;

  const sortedTiers = [...allTiers].sort((a, b) => a.minBimonthlyConsumption - b.minBimonthlyConsumption);

  const currentTierIndex = client.customerTierId
    ? sortedTiers.findIndex(t => t.id === client.customerTierId)
    : -1;

  const isHighestTier = currentTierIndex !== -1 && currentTierIndex === sortedTiers.length - 1;
  if (isHighestTier) return;

  let suggestedTier = null;
  for (let i = currentTierIndex + 1; i < sortedTiers.length; i++) {
    const tier = sortedTiers[i]!;
    if (consumption >= tier.minBimonthlyConsumption) {
      suggestedTier = tier;
    }
  }

  if (!suggestedTier) return;

  const existing = await clientRepo.findPendingSuggestion(tenantId, clientId, suggestedTier.id);
  if (existing) return;

  await clientRepo.createTierSuggestion(
    tenantId,
    clientId,
    client.customerTierId,
    suggestedTier.id,
    consumption,
  );
}
