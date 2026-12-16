const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const { isEnabled } = require('./_lib/settings');
const { json, str } = require('./_lib/http');
const { notifyOwnerWhatsapp, toWhatsappPhone } = require('./_lib/whatsapp');
const { sendDocToCustomer } = require('./_lib/send-doc');
const { addPending, setOwnerMessageId } = require('./_lib/pending-docs');

// Called by a Google Apps Script running in the owner's Gmail (not by a browser),
// each time EZcount/Hyp's "download your document" copy email arrives. The email
// only carries the customer's name and a download link, so the phone number is
// looked up here by name in the invoices + hilan_invoices tables.
//
// Protected by a shared secret (INVOICE_COPY_SECRET). A name with no matching
// request is sent to the owner instead of a customer.

const LOOKBACK_DAYS = 90;

function safeEqual(a, b) {
  const ab = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function normalizeName(s) {
  return String(s || '').replace(/["'׳״.,\-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

// The copy email belongs to the most recent request under that name, so older
// requests by the same name (returning customers, name collisions) are ignored:
// the newest matching request with a valid phone wins. Returns [] when none.
async function findCustomerPhones(name) {
  const db = getDb();
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString();
  const rows = [];
  for (const table of ['invoices', 'hilan_invoices']) {
    const res = await db.execute({
      sql: `SELECT name, phone, created_at FROM ${table} WHERE is_test = 0 AND created_at >= ?`,
      args: [since],
    });
    rows.push(...res.rows);
  }
  const target = normalizeName(name);
  const matches = rows
    .filter((r) => normalizeName(r.name) === target && toWhatsappPhone(r.phone))
    .sort((x, y) => (x.created_at < y.created_at ? 1 : -1));
  return matches.length ? [toWhatsappPhone(matches[0].phone)] : [];
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  const secret = process.env.INVOICE_COPY_SECRET;
  if (!secret) return json(503, { error: 'Not configured' });

  let b;
  try { b = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid body' }); }
  if (!safeEqual(b.secret, secret)) return json(401, { error: 'Unauthorized' });

  const name = str(b.name, 100);
  const docType = str(b.doc_type, 60) || 'מסמך';
  const docNumber = str(b.doc_number, 20).replace(/[^\d]/g, '');
  const docLabel = docNumber ? `${docType} מספר ${docNumber}` : docType;
  const url = str(b.url, 2000);
  if (!name || !/^https:\/\/[^\s]+$/.test(url)) return json(400, { error: 'Missing name or https url' });

  try {
    // Customer WhatsApp switched off in the admin page: don't message the customer,
    // but still hand the owner the link so the document isn't lost.
    if (!(await isEnabled('whatsapp_customers'))) {
      await notifyOwnerWhatsapp([
        `${docLabel} עבור ${name}`,
        'שליחת וואטסאפ ללקוחות כבויה (הגדרות באדמין). העבר ידנית:',
        url,
      ].join('\n'));
      return json(200, { ok: true, sent: 'disabled' });
    }

    const phones = await findCustomerPhones(name);

    if (phones.length) {
      const as = await sendDocToCustomer({ phone: phones[0], name, docLabel, url });
      return json(200, { ok: true, sent: 'customer', as });
    }

    // No matching phone: tell the owner, and remember the document so a reply to
    // this message with a phone number sends it (see whatsapp-webhook).
    const pendingId = await addPending({ name, docLabel, url });
    const r = await notifyOwnerWhatsapp([
      `⚠️ ${docLabel} עבור ${name} לא נשלחה ללקוח אוטומטית`,
      'לא נמצא טלפון תואם לפי שם.',
      '',
      '↩️ להשיב להודעה זו עם מספר טלפון (למשל 050-1234567) והמסמך יישלח ללקוח.',
      '',
      'או להעביר ידנית:',
      url,
    ].join('\n'));
    if (r.ok && r.id) await setOwnerMessageId(pendingId, r.id);
    return json(200, { ok: true, sent: 'owner' });
  } catch (e) {
    return json(500, { error: e.message });
  }
};
