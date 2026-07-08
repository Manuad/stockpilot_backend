export const STATUS_LABELS_ES: Record<string, string> = {
  new: 'Recibido',
  todo: 'En preparación',
  done: 'Entregado',
  canceled: 'Cancelado',
};

export function composeOrderCreatedEmail(
  orderNumber: string,
  tenantName: string,
  items: Array<{ name: string; quantity: number; requestedQuantity?: number }>,
): { subject: string; body: string } {
  const subject = `Pedido #${orderNumber} recibido — ${tenantName}`;
  const itemLines = items
    .map(i => `  - ${i.name}: ${i.quantity}`)
    .join('\n');
  const hasAdjustments = items.some(i => i.requestedQuantity !== undefined && i.quantity !== i.requestedQuantity);
  const adjustmentNote = hasAdjustments
    ? '\nNota: algunos artículos fueron ajustados por disponibilidad de stock.'
    : '';
  const body = `Pedido #${orderNumber} recibido.\n\nArtículos:\n${itemLines}${adjustmentNote}`;
  return { subject, body };
}

export function composeCriticalAlertEmail(
  itemName: string,
  itemSku: string,
  currentStock: number,
  criticalThreshold: number,
): { subject: string; body: string } {
  const subject = `⚠️ Stock crítico: ${itemName} (SKU: ${itemSku})`;
  const body = `Alerta de stock crítico\n\nArtículo: ${itemName}\nSKU: ${itemSku}\nStock actual: ${currentStock}\nUmbral crítico: ${criticalThreshold}\n\nSe requiere reabastecimiento urgente.`;
  return { subject, body };
}

export function composeStatusChangedEmail(
  orderNumber: string,
  newStatus: string,
  items: Array<{ name: string; quantity: number }>,
): { subject: string; body: string } {
  const statusLabel = STATUS_LABELS_ES[newStatus] ?? newStatus;
  const subject = `${statusLabel} — Pedido #${orderNumber}`;
  const itemLines = items
    .map(i => `  - ${i.name}: ${i.quantity}`)
    .join('\n');
  const body = `Pedido #${orderNumber}\nEstado: ${statusLabel}\n\nArtículos:\n${itemLines}`;
  return { subject, body };
}
