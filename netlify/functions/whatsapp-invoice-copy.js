const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const { isEnabled } = require('./_lib/settings');
const { json, str } = require('./_lib/http');
const { notifyOwnerWhatsapp, toWhatsappPhone, isOnWhatsapp } = require('./_lib/whatsapp');
const { sendDocToCustomer, alertNoPhoneMatch } = require('./_lib/send-doc');
const { archiveToDrive } = require('./_lib/drive-archive');
const { markRequestIssued } = require('./_lib/invoice-status');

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

  // Every document that passes through here is also filed in Drive, whatever happens to
  // the WhatsApp send. Runs alongside it; a failure is reported to the owner, never blocks.
  const archiving = archiveToDrive({ name, docType, docNumber, url });
  await markRequestIssued(name, docType); // issued in EZcount → close the open request here
  let result;
  try {
    result = await route({ name, docLabel, url });
  } catch (e) {
    result = json(500, { error: e.message });
  }
  const archived = await archiving;
  if (archived.ok === false) {
    await notifyOwnerWhatsapp(`⚠️ ${docLabel} עבור ${name} לא תויק בדרייב: ${archived.error}`);
  }
  return result;
};

async function route({ name, docLabel, url }) {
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
      const local = '0' + phones[0].slice(3);
      if ((await isOnWhatsapp(phones[0])) === false) {
        await alertNoPhoneMatch({ name, docLabel, url }, '', `המספר שנמצא ללקוח (${local}) לא רשום בוואטסאפ.`);
        return json(200, { ok: true, sent: 'owner' });
      }
      const as = await sendDocToCustomer({ phone: phones[0], name, docLabel, url });
      if (as === 'failed') {
        await alertNoPhoneMatch({ name, docLabel, url }, '', `השליחה למספר ${local} נכשלה.`);
        return json(200, { ok: true, sent: 'owner' });
      }
      return json(200, { ok: true, sent: 'customer', as });
    }

    await alertNoPhoneMatch({ name, docLabel, url });
    return json(200, { ok: true, sent: 'owner' });
}
