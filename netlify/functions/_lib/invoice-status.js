const { getDb } = require('./db');
const { isEnabled } = require('./settings');

// An EZcount/Hyp copy email means the document was issued there, so the matching
// open request is marked issued here too. Otherwise requests handled directly in
// EZcount stay "open" forever and keep showing up in the reminders and the report.
// Matches the newest still-open request under that name (last LOOKBACK_DAYS), one only.
// Quotes, offers and delivery notes are not invoices, so they don't close a request.
const LOOKBACK_DAYS = 90;
const NOT_AN_INVOICE = /הצעת|הזמנה|תעודת משלוח|דרישת תשלום/;

const normalizeName = (s) => String(s || '').replace(/["'׳״.,\-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

// Returns {table, id} of the request marked issued, or null. Never throws.
async function markRequestIssued(name, docType) {
  try {
    if (NOT_AN_INVOICE.test(docType || '')) return null;
    if (!(await isEnabled('auto_mark_issued'))) return null;
    const db = getDb();
    const since = new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString();
    const target = normalizeName(name);
    const open = [];
    for (const table of ['invoices', 'hilan_invoices']) {
      const res = await db.execute({
        sql: `SELECT id, name, created_at FROM ${table} WHERE is_test = 0 AND invoice_issued = 0 AND created_at >= ?`,
        args: [since],
      });
      for (const r of res.rows) if (normalizeName(r.name) === target) open.push({ table, id: r.id, created_at: r.created_at });
    }
    if (!open.length) return null;
    open.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const pick = open[0];
    await db.execute({ sql: `UPDATE ${pick.table} SET invoice_issued = 1 WHERE id = ?`, args: [pick.id] });
    return { table: pick.table, id: pick.id };
  } catch (e) {
    console.error('auto mark issued failed:', e.message);
    return null;
  }
}

module.exports = { markRequestIssued };
