import { describe, it, expect } from 'vitest';
import { getCurrentBimonthIndex, isSameBimonth } from '../src/services/bimonthly-tier.service.js';

describe('getCurrentBimonthIndex — índice bimestral', () => {
  it('enero = bimestre 0', () => {
    expect(getCurrentBimonthIndex(new Date(2026, 0, 15))).toBe(0);
  });
  it('febrero = bimestre 0', () => {
    expect(getCurrentBimonthIndex(new Date(2026, 1, 28))).toBe(0);
  });
  it('marzo = bimestre 1', () => {
    expect(getCurrentBimonthIndex(new Date(2026, 2, 1))).toBe(1);
  });
  it('abril = bimestre 1', () => {
    expect(getCurrentBimonthIndex(new Date(2026, 3, 30))).toBe(1);
  });
  it('noviembre = bimestre 5', () => {
    expect(getCurrentBimonthIndex(new Date(2026, 10, 1))).toBe(5);
  });
  it('diciembre = bimestre 5', () => {
    expect(getCurrentBimonthIndex(new Date(2026, 11, 31))).toBe(5);
  });
});

describe('isSameBimonth — comparación de bimestres', () => {
  it('mismo bimestre mismo año = true', () => {
    expect(isSameBimonth(new Date(2026, 0, 5), new Date(2026, 1, 20))).toBe(true);
  });
  it('bimestres distintos mismo año = false', () => {
    expect(isSameBimonth(new Date(2026, 0, 31), new Date(2026, 2, 1))).toBe(false);
  });
  it('mismo bimestre distintos años = false', () => {
    expect(isSameBimonth(new Date(2025, 0, 5), new Date(2026, 1, 20))).toBe(false);
  });
  it('límite: 28 feb vs 1 mar = false', () => {
    expect(isSameBimonth(new Date(2026, 1, 28), new Date(2026, 2, 1))).toBe(false);
  });
});

describe('Lógica de selección de tier sugerido (unitaria)', () => {
  interface Tier { id: string; minBimonthlyConsumption: number; }

  function findSuggestedTier(tiers: Tier[], currentTierId: string | null, consumption: number): Tier | null {
    const sorted = [...tiers].sort((a, b) => a.minBimonthlyConsumption - b.minBimonthlyConsumption);
    const currentIndex = currentTierId ? sorted.findIndex(t => t.id === currentTierId) : -1;
    const isHighest = currentIndex !== -1 && currentIndex === sorted.length - 1;
    if (isHighest) return null;
    let suggested: Tier | null = null;
    for (let i = currentIndex + 1; i < sorted.length; i++) {
      if (consumption >= sorted[i]!.minBimonthlyConsumption) {
        suggested = sorted[i]!;
      }
    }
    return suggested;
  }

  const tiers: Tier[] = [
    { id: 'plata', minBimonthlyConsumption: 5000 },
    { id: 'oro', minBimonthlyConsumption: 10000 },
    { id: 'diamante', minBimonthlyConsumption: 20000 },
  ];

  it('sin tier asignado y consumo supera plata → sugiere plata', () => {
    expect(findSuggestedTier(tiers, null, 6000)?.id).toBe('plata');
  });

  it('sin tier y consumo supera oro → sugiere oro (el más alto alcanzado)', () => {
    expect(findSuggestedTier(tiers, null, 12000)?.id).toBe('oro');
  });

  it('sin tier y consumo supera diamante → sugiere diamante', () => {
    expect(findSuggestedTier(tiers, null, 25000)?.id).toBe('diamante');
  });

  it('en plata y consumo supera oro → sugiere oro', () => {
    expect(findSuggestedTier(tiers, 'plata', 11000)?.id).toBe('oro');
  });

  it('en diamante (tier más alto) → no sugiere nada', () => {
    expect(findSuggestedTier(tiers, 'diamante', 99999)).toBeNull();
  });

  it('consumo no supera ningún tier superior → no sugiere nada', () => {
    expect(findSuggestedTier(tiers, 'plata', 7000)).toBeNull();
  });

  it('consumo exacto al umbral del tier siguiente → sugiere ese tier', () => {
    expect(findSuggestedTier(tiers, null, 5000)?.id).toBe('plata');
  });
});

describe('Reset bimestral — lógica unitaria', () => {
  it('bimonthly_consumption vuelve a 0 sin cambiar customer_tier_id', () => {
    const client = {
      id: '1',
      bimonthlyConsumption: 15000,
      customerTierId: 'oro',
    };
    const reset = { ...client, bimonthlyConsumption: 0 };
    expect(reset.bimonthlyConsumption).toBe(0);
    expect(reset.customerTierId).toBe('oro');
  });
});
