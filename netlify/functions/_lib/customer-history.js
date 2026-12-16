const crypto = require('crypto');
const { getDb } = require('./db');
const { isEnabled } = require('./settings');
const { toWhatsappPhone } = require('./whatsapp');

// Per-customer timeline for the admin page. Invoice requests, Hilan invoices and
// surveys already live in their own tables; documents WhatsApped to the customer
// are logged here (doc_sends) when the "customer_history" setting is on, and survey
// links come from survey_requests. A customer is matched by phone (any format),
// or by exact name when the phone isn't a valid Israeli number.

let tableReady;
function ensureTable(db) {
  if (!tableReady) {
    tableReady = db.execute(`CREATE TABLE IF NOT EXISTS doc_sends (
      id         TEXT PRIMARY KEY,
      phone      TEXT NOT NULL,
      name       TEXT,
      doc_label  TEXT,
      url        TEXT,
      sent_as    TEXT,
      created_at TEXT NOT NULL
    )`).catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

// Never throws: history is a nicety and must not break a send.
async function logDocSend({ phone, name, docLabel, url, as }) {
  try {
    if (!(await isEnabled('customer_history'))) return;
    const db = getDb();
    await ensureTable(db);
    await db.execute({
      sql: 'INSERT INTO doc_sends (id, phone, name, doc_label, url, sent_as, created_at) VALUES (?,?,?,?,?,?,?)',
      args: [crypto.randomUUID(), toWhatsappPhone(phone), name || '', docLabel || '', url || '', as || '', new Date().toISOString()],
    });
  } catch (e) {
    console.error('doc send log failed:', e.message);
  }
}

const normName = (s) => String(s || '').replace(/["'׳״.,\-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

async function getCustomerHistory({ phone, name }) {
  const db = getDb();
  await ensureTable(db);
  const want = toWhatsappPhone(phone);
  const wantName = normName(name);
  if (!want && !wantName) return [];
  const same = (p, n) => (want ? toWhatsappPhone(p) === want : normName(n) === wantName);
  const all = async (sql) => (await db.execute(sql)).rows;
  const events = [];

  for (const r of await all('SELECT * FROM invoices WHERE is_test = 0')) {
    if (!same(r.phone, r.name)) continue;
    events.push({ type: 'invoice_request', at: r.created_at, title: `בקשת חשבונית${r.amount ? ` ₪${r.amount}` : ''}`,
      details: [r.message, r.service_address, r.invoice_issued ? 'הופקה' : 'טרם הופקה'].filter(Boolean).join(' · ') });
  }
  for (const r of await all('SELECT * FROM hilan_invoices WHERE is_test = 0')) {
    if (!same(r.phone, r.name)) continue;
    events.push({ type: 'invoice_request', at: r.created_at, title: `חשבונית חילן${r.total ? ` ₪${r.total}` : ''}`,
      details: [r.service_address, r.invoice_issued ? 'הופקה' : 'טרם הופקה'].filter(Boolean).join(' · ') });
  }
  for (const r of await all('SELECT * FROM surveys')) {
    if (!same(r.phone, r.customer_name)) continue;
    events.push({ type: 'survey', at: r.created_at, title: `סקר: ${r.stars}/5`,
      details: [r.quality && `איכות: ${r.quality}`, r.arrival && `הגעה: ${r.arrival}`, r.price && `מחיר: ${r.price}`,
        r.attitude && `יחס: ${r.attitude}`, r.recommend && `המלצה: ${r.recommend}`, r.comment && `"${r.comment}"`].filter(Boolean).join(' · ') });
  }
  for (const r of await all('SELECT * FROM doc_sends')) {
    if (!same(r.phone, r.name)) continue;
    events.push({ type: 'doc_sent', at: r.created_at, title: `${r.doc_label || 'מסמך'} נשלח בוואטסאפ`,
      details: r.sent_as === 'file' ? 'כקובץ PDF' : 'כקישור', url: r.url });
  }
  try {
    for (const r of await all('SELECT * FROM survey_requests WHERE sent_at IS NOT NULL')) {
      if (!same(r.phone, r.name)) continue;
      events.push({ type: 'survey_sent', at: r.sent_at, title: 'נשלח קישור לסקר', details: '' });
    }
  } catch { /* table not created yet */ }

  return events.sort((a, b) => (a.at < b.at ? 1 : -1));
}

module.exports = { logDocSend, getCustomerHistory };
