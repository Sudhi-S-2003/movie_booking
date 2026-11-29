import type { Invoice } from '../../types/platform.js';
import { formatMoney } from '../../utils/money.js';

/**
 * Open a clean, printable tax invoice in a new window and start printing
 * (the browser's "Save as PDF" turns it into a PDF). Built from the invoice's
 * own stored data, so a reprint always matches what was issued.
 */
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const SERVICE_NAMES: Record<string, string> = {
  chat: 'Chat', chatbot: 'Chatbot', auth: 'Authentication', 'code-share': 'Code Share', 'code-share-v2': 'Code Workspaces',
  'link-share': 'Link Share', 'url-preview': 'Link previews', image: 'Images', movies: 'Movies', support: 'Support', social: 'Social',
};
const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const party = (p?: { name: string; gstin: string | null; address?: string | null }) =>
  p ? `<strong>${esc(p.name)}</strong>${p.address ? `<br>${esc(p.address).replace(/\n/g, '<br>')}` : ''}${p.gstin ? `<br>GSTIN: ${esc(p.gstin)}` : ''}` : '';

export const printInvoice = (inv: Invoice) => {
  const subtotal = inv.subtotal ?? inv.total;
  const tax = inv.tax;
  const taxed = !!tax && tax.kind !== 'none';
  const title = taxed ? 'Tax Invoice' : 'Invoice';
  const rows = inv.lines.map((l) => `
      <tr>
        <td>${esc(SERVICE_NAMES[l.serviceKey] ?? l.serviceKey)}</td>
        <td class="n">${esc(l.units.toLocaleString('en-IN', { maximumFractionDigits: 3 }))}</td>
        <td class="n">${esc(l.records.toLocaleString('en-IN'))}</td>
        <td class="n">${esc(formatMoney(l.amount))}</td>
      </tr>`).join('');
  const taxRows = !taxed ? '' : tax!.kind === 'intra'
    ? `<tr><td colspan="3" class="n">CGST @ ${tax!.rate / 2}%</td><td class="n">${esc(formatMoney(tax!.cgst))}</td></tr>
       <tr><td colspan="3" class="n">SGST @ ${tax!.rate / 2}%</td><td class="n">${esc(formatMoney(tax!.sgst))}</td></tr>`
    : `<tr><td colspan="3" class="n">IGST @ ${tax!.rate}%</td><td class="n">${esc(formatMoney(tax!.igst))}</td></tr>`;

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} ${esc(inv.number)}</title>
<style>
  body{font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111;margin:32px}
  h1{font-size:22px;margin:0 0 4px} .muted{color:#555} .row{display:flex;justify-content:space-between;gap:24px;margin:24px 0}
  table{width:100%;border-collapse:collapse;margin-top:16px} th,td{padding:8px;border-bottom:1px solid #ddd;text-align:left}
  th{background:#f5f5f5} .n{text-align:right;font-variant-numeric:tabular-nums} .total td{font-weight:700;border-top:2px solid #111}
  .badge{display:inline-block;padding:2px 8px;border:1px solid #999;border-radius:999px;font-size:12px;text-transform:uppercase}
  @media print{body{margin:12mm}}
</style></head><body>
  <div class="row">
    <div><h1>${esc(title)}</h1><div class="muted">No. ${esc(inv.number)}</div></div>
    <div style="text-align:right"><span class="badge">${esc(inv.status)}</span>
      <div class="muted">Issued ${esc(date(inv.createdAt ?? inv.periodEnd))}</div>
      <div class="muted">Due ${esc(date(inv.dueAt))}</div></div>
  </div>
  <div class="row">
    <div><div class="muted">From</div>${party(inv.seller)}</div>
    <div style="text-align:right"><div class="muted">Bill to</div>${party(inv.buyer)}</div>
  </div>
  <div class="muted">Period: ${esc(date(inv.periodStart))} – ${esc(date(inv.periodEnd))}${tax?.placeOfSupply ? ` · Place of supply: state ${esc(tax.placeOfSupply)}` : ''}</div>
  <table>
    <thead><tr><th>Service</th><th class="n">Units</th><th class="n">Charges</th><th class="n">Amount</th></tr></thead>
    <tbody>${rows}
      <tr><td colspan="3" class="n">Subtotal</td><td class="n">${esc(formatMoney(subtotal))}</td></tr>
      ${taxRows}
      <tr class="total"><td colspan="3" class="n">Total</td><td class="n">${esc(formatMoney(inv.total))}</td></tr>
    </tbody>
  </table>
  ${inv.paidAt ? `<p class="muted">Paid on ${esc(date(inv.paidAt))}${inv.paymentMethod ? ` (${esc(inv.paymentMethod)})` : ''}.</p>` : ''}
  <script>window.addEventListener('load',()=>setTimeout(()=>window.print(),150));</script>
</body></html>`;

  const w = window.open('', '_blank', 'noopener=no');
  if (!w) return false; // pop-up blocked
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
};
