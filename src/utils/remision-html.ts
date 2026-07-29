export interface RemisionData {
  orderNumber:   string;
  generatedAt:   string;
  tenantName:    string;
  client: {
    name:          string | null;
    rfc:           string | null;
    fiscalAddress: string | null;
    phone1:        string | null;
  } | null;
  items: Array<{
    sku:                    string;
    name:                   string;
    unit:                   string;
    quantity:               number;
    unitPriceAfterDiscount: number;
  }>;
}

function formatMXN(amount: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(amount);
}

export function buildRemisionHtml(data: RemisionData): string {
  const total = data.items.reduce((sum, item) => sum + item.unitPriceAfterDiscount * item.quantity, 0);

  const clientSection = data.client
    ? [
        data.client.name ? `<p><strong>Cliente:</strong> ${escHtml(data.client.name)}</p>` : '',
        data.client.rfc ? `<p><strong>RFC:</strong> ${escHtml(data.client.rfc)}</p>` : '',
        data.client.fiscalAddress ? `<p><strong>Dirección fiscal:</strong> ${escHtml(data.client.fiscalAddress)}</p>` : '',
        data.client.phone1 ? `<p><strong>Teléfono:</strong> ${escHtml(data.client.phone1)}</p>` : '',
      ].filter(Boolean).join('\n')
    : '<p>Público general</p>';

  const rows = data.items.map(item => {
    const importe = item.unitPriceAfterDiscount * item.quantity;
    return `
      <tr>
        <td>${escHtml(item.sku)}</td>
        <td>${escHtml(item.name)}</td>
        <td>${escHtml(item.unit)}</td>
        <td class="num">${item.quantity}</td>
        <td class="num">${formatMXN(item.unitPriceAfterDiscount)}</td>
        <td class="num">${formatMXN(importe)}</td>
      </tr>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Nota de Remisión ${escHtml(data.orderNumber)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #111; padding: 24px; }
  h1 { font-size: 18px; margin-bottom: 4px; }
  .subtitle { font-size: 11px; color: #555; margin-bottom: 20px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; }
  .tenant-name { font-size: 14px; font-weight: bold; }
  .meta p { margin: 2px 0; }
  .section { margin-bottom: 16px; }
  .section-title { font-size: 11px; font-weight: bold; text-transform: uppercase; color: #555;
                   border-bottom: 1px solid #ccc; padding-bottom: 2px; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th { background: #f0f0f0; font-weight: bold; text-align: left; padding: 6px 8px; border: 1px solid #ccc; }
  td { padding: 5px 8px; border: 1px solid #ddd; vertical-align: top; }
  .num { text-align: right; font-family: monospace; }
  .total-row td { font-weight: bold; border-top: 2px solid #999; background: #fafafa; }
  .print-btn { display: block; margin: 24px auto 0; padding: 10px 24px; font-size: 14px;
               background: #333; color: #fff; border: none; border-radius: 4px; cursor: pointer; }
  @media print {
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 0; }
    .print-btn { display: none !important; }
    @page { margin: 1.5cm; }
  }
  @media screen {
    body { max-width: 800px; margin: 0 auto; }
  }
</style>
</head>
<body>
<div class="header">
  <div>
    <div class="tenant-name">${escHtml(data.tenantName)}</div>
    <h1>NOTA DE REMISIÓN</h1>
    <div class="subtitle">No es comprobante fiscal</div>
  </div>
  <div class="meta">
    <p><strong>Pedido:</strong> ${escHtml(data.orderNumber)}</p>
    <p><strong>Fecha:</strong> ${escHtml(data.generatedAt)}</p>
  </div>
</div>

<div class="section">
  <div class="section-title">Datos del receptor</div>
  ${clientSection}
</div>

<div class="section">
  <div class="section-title">Artículos</div>
  <table>
    <thead>
      <tr>
        <th>Clave</th>
        <th>Descripción</th>
        <th>Unidad</th>
        <th class="num">Cantidad</th>
        <th class="num">Precio unitario</th>
        <th class="num">Importe</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
      <tr class="total-row">
        <td colspan="5" class="num">Total</td>
        <td class="num">${formatMXN(total)}</td>
      </tr>
    </tbody>
  </table>
</div>

<button class="print-btn" onclick="window.print()">Imprimir</button>
</body>
</html>`;
}

function escHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
