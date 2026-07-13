export const STATUS_LABELS_ES: Record<string, string> = {
  new: 'Recibido',
  todo: 'En preparación',
  done: 'Entregado',
  canceled: 'Cancelado',
};

const STATUS_MESSAGES_ES: Record<string, string> = {
  done: 'Su pedido ha sido entregado exitosamente.',
  canceled: 'Su pedido ha sido cancelado.',
  new: 'Su pedido ha sido recibido y está en proceso.',
  todo: 'Su pedido está en preparación.',
};

const STATUS_BADGE_STYLES: Record<string, { bg: string; color: string; border: string }> = {
  new:      { bg: '#E6F9F6', color: '#00B59C', border: '#00B59C' },
  todo:     { bg: '#FFFBEB', color: '#D97706', border: '#D97706' },
  done:     { bg: '#F0FDF4', color: '#16A34A', border: '#16A34A' },
  canceled: { bg: '#FEF2F2', color: '#DC2626', border: '#DC2626' },
};

type ItemWithPrice = {
  name: string;
  quantity: number;
  unitPriceAfterDiscount?: number;
  unitPrice?: number;
  requestedQuantity?: number;
  [key: string]: unknown;
};

function getEffectivePrice(item: ItemWithPrice): number {
  const afterDiscount = typeof item.unitPriceAfterDiscount === 'number' ? item.unitPriceAfterDiscount : 0;
  if (afterDiscount > 0) return afterDiscount;
  return typeof item.unitPrice === 'number' ? item.unitPrice : 0;
}

function formatCurrency(value: number): string {
  return '$' + value.toFixed(2);
}

// ─── Shared layout shell ───────────────────────────────────────────────────────

function wrapLayout(title: string, content: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
  <style>
    /* Reset */
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; border-collapse: collapse; }
    img { border: 0; outline: none; text-decoration: none; }

    /* Base */
    body {
      font-family: 'DM Sans', 'Segoe UI', system-ui, -apple-system, sans-serif;
      background-color: #F7F4EF;
      color: #111827;
      line-height: 1.5;
    }

    /* Outer wrapper */
    .email-outer {
      background-color: #F7F4EF;
      padding: 40px 16px;
    }
    .email-card {
      background-color: #FFFFFF;
      border: 1px solid #E2DDD6;
      border-radius: 8px;
      max-width: 560px;
      margin: 0 auto;
      overflow: hidden;
    }

    /* Header */
    .email-header {
      background-color: #0D1B2E;
      padding: 28px 32px;
      text-align: left;
    }
    .email-header-logo {
      font-family: 'Outfit', 'Segoe UI', system-ui, sans-serif;
      font-size: 22px;
      font-weight: 700;
      color: #FFFFFF;
      letter-spacing: -0.3px;
    }
    .email-header-logo span {
      color: #E07328;
    }

    /* Body */
    .email-body {
      padding: 32px 32px 24px;
    }
    .email-title {
      font-family: 'Outfit', 'Segoe UI', system-ui, sans-serif;
      font-size: 20px;
      font-weight: 700;
      color: #111827;
      margin-bottom: 8px;
    }
    .email-subtitle {
      font-size: 15px;
      color: #6B7280;
      margin-bottom: 24px;
    }

    /* Status badge */
    .badge {
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      padding: 4px 12px;
      border-radius: 9999px;
      border: 1px solid;
      margin-bottom: 24px;
      letter-spacing: 0.3px;
      text-transform: uppercase;
    }

    /* Info block */
    .info-row {
      background-color: #F7F4EF;
      border: 1px solid #EDE9E3;
      border-radius: 6px;
      padding: 14px 16px;
      margin-bottom: 24px;
    }
    .info-row-label {
      font-size: 11px;
      font-weight: 600;
      color: #6B7280;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      margin-bottom: 2px;
    }
    .info-row-value {
      font-size: 15px;
      font-weight: 600;
      color: #111827;
    }

    /* Message block */
    .message-block {
      font-size: 15px;
      color: #374151;
      margin-bottom: 24px;
      line-height: 1.6;
    }

    /* Items table */
    .section-label {
      font-size: 11px;
      font-weight: 700;
      color: #6B7280;
      letter-spacing: 0.6px;
      text-transform: uppercase;
      margin-bottom: 10px;
    }
    .items-table {
      width: 100%;
      font-size: 14px;
      border-collapse: collapse;
    }
    .items-table thead tr {
      border-bottom: 1px solid #E2DDD6;
    }
    .items-table th {
      font-size: 11px;
      font-weight: 600;
      color: #6B7280;
      letter-spacing: 0.4px;
      text-transform: uppercase;
      padding: 0 0 8px;
      text-align: left;
    }
    .items-table th.right,
    .items-table td.right { text-align: right; }
    .items-table tbody tr {
      border-bottom: 1px solid #EDE9E3;
    }
    .items-table tbody tr:last-child {
      border-bottom: none;
    }
    .items-table td {
      padding: 10px 0;
      color: #374151;
      vertical-align: top;
    }
    .items-table td.name {
      font-weight: 500;
      color: #111827;
      padding-right: 12px;
    }

    /* Total row */
    .total-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-top: 2px solid #0D1B2E;
      margin-top: 12px;
      padding-top: 12px;
    }
    .total-label {
      font-size: 13px;
      font-weight: 700;
      color: #111827;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .total-value {
      font-size: 18px;
      font-weight: 700;
      color: #0D1B2E;
    }

    /* Alert note */
    .alert-note {
      background-color: #FFFBEB;
      border: 1px solid #D97706;
      border-left: 4px solid #D97706;
      border-radius: 6px;
      padding: 12px 14px;
      font-size: 13px;
      color: #374151;
      margin-top: 20px;
    }
    .alert-note strong {
      color: #D97706;
      display: block;
      margin-bottom: 2px;
    }

    /* Critical alert */
    .critical-block {
      background-color: #FEF2F2;
      border: 1px solid #DC2626;
      border-left: 4px solid #DC2626;
      border-radius: 6px;
      padding: 16px 18px;
      margin-bottom: 24px;
    }
    .critical-block .critical-title {
      font-size: 15px;
      font-weight: 700;
      color: #DC2626;
      margin-bottom: 10px;
    }
    .critical-block .critical-row {
      display: flex;
      justify-content: space-between;
      font-size: 14px;
      color: #374151;
      padding: 4px 0;
      border-bottom: 1px solid #FECACA;
    }
    .critical-block .critical-row:last-child { border-bottom: none; }
    .critical-block .critical-row span:last-child {
      font-weight: 600;
      color: #111827;
    }

    /* Divider */
    .divider {
      border: none;
      border-top: 1px solid #EDE9E3;
      margin: 24px 0;
    }

    /* Footer */
    .email-footer {
      background-color: #F7F4EF;
      border-top: 1px solid #E2DDD6;
      padding: 18px 32px;
      text-align: center;
    }
    .email-footer p {
      font-size: 12px;
      color: #9CA3AF;
      line-height: 1.6;
    }

    /* Dark-mode awareness (optional, most clients ignore) */
    @media (prefers-color-scheme: dark) {
      .email-outer { background-color: #F7F4EF !important; }
    }
  </style>
</head>
<body>
  <div class="email-outer">
    <div class="email-card">

      <!-- Header -->
      <div class="email-header">
        <div class="email-header-logo">Stock<span>Pilot</span></div>
      </div>

      <!-- Body -->
      <div class="email-body">
        ${content}
      </div>

      <!-- Footer -->
      <div class="email-footer">
        <p>Este correo fue generado automáticamente por StockPilot.<br>Por favor no responda directamente a este mensaje.</p>
      </div>

    </div>
  </div>
</body>
</html>`;
}

// ─── Items table HTML helper ───────────────────────────────────────────────────

function renderItemsTable(items: ItemWithPrice[]): string {
  const hasAnyPrice = items.some(i => getEffectivePrice(i) > 0);

  const rows = items.map(item => {
    const price = getEffectivePrice(item);
    const subtotal = item.quantity * price;
    return `
      <tr>
        <td class="name">${escapeHtml(item.name)}</td>
        <td class="right">${item.quantity}</td>
        ${hasAnyPrice ? `<td class="right">${price > 0 ? formatCurrency(price) : '—'}</td>` : ''}
        ${hasAnyPrice ? `<td class="right">${price > 0 ? formatCurrency(subtotal) : '—'}</td>` : ''}
      </tr>`;
  }).join('');

  const headerCols = hasAnyPrice
    ? `<th>Artículo</th><th class="right">Cant.</th><th class="right">P/Unit.</th><th class="right">Subtotal</th>`
    : `<th>Artículo</th><th class="right">Cantidad</th>`;

  return `
    <table class="items-table">
      <thead><tr>${headerCols}</tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderTotal(items: ItemWithPrice[]): string {
  const total = items.reduce((sum, i) => sum + i.quantity * getEffectivePrice(i), 0);
  if (total <= 0) return '';
  return `
    <div class="total-row">
      <span class="total-label">Total</span>
      <span class="total-value">${formatCurrency(total)}</span>
    </div>`;
}

function renderBadge(status: string): string {
  const label = STATUS_LABELS_ES[status] ?? status;
  const s = STATUS_BADGE_STYLES[status] ?? { bg: '#F7F4EF', color: '#374151', border: '#C8C2B8' };
  return `<span class="badge" style="background-color:${s.bg};color:${s.color};border-color:${s.border};">${label}</span>`;
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Public composers ──────────────────────────────────────────────────────────

export function composeOrderCreatedEmail(
  orderNumber: string,
  _tenantName: string,
  items: Array<{ name: string; quantity: number; requestedQuantity?: number; unitPriceAfterDiscount?: number }>,
): { subject: string; body: string } {
  const subject = `Pedido #${orderNumber} recibido`;
  const typedItems = items as ItemWithPrice[];
  const hasAdjustments = items.some(i => i.requestedQuantity !== undefined && i.quantity !== i.requestedQuantity);

  const adjustmentNote = hasAdjustments ? `
    <div class="alert-note">
      <strong>Aviso de disponibilidad</strong>
      Algunos artículos fueron ajustados por disponibilidad de stock al momento de procesar su pedido.
    </div>` : '';

  const content = `
    <div class="email-title">Confirmación de pedido</div>
    <div class="email-subtitle">Gracias por su pedido. Lo estamos procesando.</div>

    <div class="info-row">
      <div class="info-row-label">Número de pedido</div>
      <div class="info-row-value">#${escapeHtml(orderNumber)}</div>
    </div>

    <div class="section-label">Artículos</div>
    ${renderItemsTable(typedItems)}
    ${renderTotal(typedItems)}
    ${adjustmentNote}
  `;

  return { subject, body: wrapLayout(subject, content) };
}

export function composeCriticalAlertEmail(
  itemName: string,
  itemSku: string,
  currentStock: number,
  criticalThreshold: number,
): { subject: string; body: string } {
  const subject = `Alerta de stock crítico: ${itemName}`;

  const content = `
    <div class="email-title">Alerta de stock crítico</div>
    <div class="email-subtitle">Un artículo ha caído por debajo del umbral crítico definido.</div>

    <div class="critical-block">
      <div class="critical-title">&#9888; Requiere reabastecimiento urgente</div>
      <div class="critical-row"><span>Artículo</span><span>${escapeHtml(itemName)}</span></div>
      <div class="critical-row"><span>SKU</span><span>${escapeHtml(itemSku)}</span></div>
      <div class="critical-row"><span>Stock actual</span><span style="color:#DC2626;">${currentStock}</span></div>
      <div class="critical-row"><span>Umbral crítico</span><span>${criticalThreshold}</span></div>
    </div>

    <div class="message-block">
      Por favor, revise el inventario y realice una orden de reposición a la brevedad posible.
    </div>
  `;

  return { subject, body: wrapLayout(subject, content) };
}

export function composeQuoteEmail(
  orderNumber: string,
  tenantName: string,
  items: Array<{ name: string; quantity: number; [key: string]: unknown }>,
): { subject: string; body: string } {
  const subject = `Cotización #${orderNumber}`;
  const typedItems = items as ItemWithPrice[];

  const content = `
    <div class="email-title">Cotización #${escapeHtml(orderNumber)}</div>
    <div class="email-subtitle">Emitida por <strong>${escapeHtml(tenantName)}</strong></div>

    <div class="section-label">Productos cotizados</div>
    ${renderItemsTable(typedItems)}
    ${renderTotal(typedItems)}
  `;

  return { subject, body: wrapLayout(subject, content) };
}

export function composeStatusChangedEmail(
  orderNumber: string,
  newStatus: string,
  items: Array<{ name: string; quantity: number; unitPriceAfterDiscount?: number; [key: string]: unknown }>,
): { subject: string; body: string } {
  const statusLabel = STATUS_LABELS_ES[newStatus] ?? newStatus;
  const subject = `${statusLabel} — Pedido #${orderNumber}`;
  const message = STATUS_MESSAGES_ES[newStatus] ?? 'El estado de su pedido ha sido actualizado.';
  const typedItems = items as ItemWithPrice[];

  const content = `
    <div class="email-title">Actualización de pedido</div>
    <div class="email-subtitle">Pedido <strong>#${escapeHtml(orderNumber)}</strong></div>

    ${renderBadge(newStatus)}

    <div class="message-block">${escapeHtml(message)}</div>

    <hr class="divider" />

    <div class="section-label">Resumen del pedido</div>
    ${renderItemsTable(typedItems)}
    ${renderTotal(typedItems)}
  `;

  return { subject, body: wrapLayout(subject, content) };
}
