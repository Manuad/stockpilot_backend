import { describe, it, expect } from 'vitest';

// ─── Unidad: applyDiscount (precio descontado) ────────────────────────────────

function applyDiscount(price: number, discountPct: number): number {
  return Math.round(price * (1 - discountPct / 100) * 100) / 100;
}

function validateTierDiscount(pct: number): string | null {
  if (pct < 0 || pct > 100) return 'El porcentaje de descuento debe estar entre 0 y 100.';
  return null;
}

function validateTierConsumption(minConsumption: number): string | null {
  if (minConsumption < 0) return 'El consumo mínimo bimestral no puede ser negativo.';
  return null;
}

describe('applyDiscount — cálculo correcto del precio descontado', () => {
  it('aplica 10% de descuento a $100 = $90', () => {
    expect(applyDiscount(100, 10)).toBe(90);
  });

  it('0% de descuento no modifica el precio', () => {
    expect(applyDiscount(250.5, 0)).toBe(250.5);
  });

  it('100% de descuento resulta en $0', () => {
    expect(applyDiscount(500, 100)).toBe(0);
  });

  it('redondea correctamente a 2 decimales', () => {
    expect(applyDiscount(100, 33.333)).toBe(66.67);
  });

  it('aplica 20% a $100 = $80', () => {
    expect(applyDiscount(100, 20)).toBe(80);
  });

  it('aplica 15% a $1000 = $850', () => {
    expect(applyDiscount(1000, 15)).toBe(850);
  });
});

describe('TierService — validación de porcentaje fuera de rango (unitario)', () => {
  it('rechaza descuento negativo', () => {
    expect(validateTierDiscount(-5)).not.toBeNull();
  });

  it('rechaza descuento mayor a 100', () => {
    expect(validateTierDiscount(101)).not.toBeNull();
  });

  it('acepta descuento en límites válidos — 0', () => {
    expect(validateTierDiscount(0)).toBeNull();
  });

  it('acepta descuento en límites válidos — 100', () => {
    expect(validateTierDiscount(100)).toBeNull();
  });

  it('acepta descuento válido intermedio', () => {
    expect(validateTierDiscount(15.5)).toBeNull();
  });
});

describe('TierService — validación de consumo mínimo bimestral (unitario)', () => {
  it('rechaza consumo negativo', () => {
    expect(validateTierConsumption(-1)).not.toBeNull();
  });

  it('acepta consumo = 0', () => {
    expect(validateTierConsumption(0)).toBeNull();
  });

  it('acepta consumo positivo', () => {
    expect(validateTierConsumption(5000)).toBeNull();
  });
});

describe('TierService — validación de nombre duplicado (unitario)', () => {
  it('detecta duplicado (lógica simulada)', () => {
    const existingNames = new Set(['Plata', 'Oro']);
    const isDuplicate = (name: string) => existingNames.has(name);
    expect(isDuplicate('Plata')).toBe(true);
    expect(isDuplicate('Diamante')).toBe(false);
  });
});
