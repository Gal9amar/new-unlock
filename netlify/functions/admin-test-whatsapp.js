const { verifyAdmin } = require('./_lib/verify-admin');
const { json, preflight } = require('./_lib/http');
const { sendWhatsappWithButton, notifyOwnerWhatsapp, toWhatsappPhone } = require('./_lib/whatsapp');
const { notifyManagersWhatsapp } = require('./_lib/whatsapp');
const { buildReport } = require('./weekly-report');
const { findOpen, buildReminder } = require('./open-invoice-reminders');
const { getSettings } = require('./_lib/settings');
const { alertNoPhoneMatch, TEST_NAME } = require('./_lib/send-doc');
const { SITE_URL } = require('./_lib/constants');
const { buildInvoiceConfirmationText, CALL_BUTTON } = require('./_lib/invoice-wa-text');

// Admin: simulates a sendinfo form submission by sending the customer
// confirmation WhatsApp, with sample details, to the given number. Writes
// nothing to the database and sends no emails. Body: {phone}, or {target:'owner'}
// to send a sample new-request alert to OWNER_WHATSAPP_PHONE (honours the admin switch).
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return preflight();
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!verifyAdmin(event)) return json(401, { error: 'Unauthorized' });

  let b;
  try { b = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid body' }); }
  if (b.target === 'owner') {
    const r = await notifyOwnerWhatsapp('📄 [TEST] בקשת חשבונית חדשה\n\nזו הודעת בדיקה מהאדמין. אם הגיעה אליך, התראות המנהל עובדות.\nהאם הגיע דרך מדרג: לא');
    return r.ok ? json(200, { ok: true, to: '0' + r.to.slice(3), id: r.id || '' }) : json(502, { error: r.error });
  }
  if (b.target === 'report' || b.target === 'reminder') {
    // Sends the real weekly report / open-invoice reminder now, to all managers.
    let text;
    if (b.target === 'report') text = await buildReport();
    else {
      const s = await getSettings();
      const rows = await findOpen(s.invoice_reminder_stale_hours, s.invoice_reminder_max_days);
      text = rows.length ? buildReminder(rows, s.invoice_reminder_stale_hours) : `⏰ אין כרגע בקשות חשבונית שממתינות להפקה מעל ${s.invoice_reminder_stale_hours} שעות 👌`;
    }
    const r = await notifyManagersWhatsapp('[TEST]\n' + text);
    return r.ok ? json(200, { ok: true, to: '0' + r.to.slice(3) }) : json(502, { error: r.error });
  }
  if (b.target === 'nomatch') {
    // Simulates an invoice copy with no matching phone: reply to the alert with a number to test the flow.
    const r = await alertNoPhoneMatch({ name: TEST_NAME, docLabel: 'חשבונית בדיקה', url: SITE_URL }, '[TEST] ');
    return r.ok ? json(200, { ok: true, to: '0' + r.to.slice(3), id: r.id || '' }) : json(502, { error: r.error });
  }
  const phone = toWhatsappPhone(b.phone);
  if (!phone) return json(400, { error: 'מספר טלפון לא תקין' });

  const text = buildInvoiceConfirmationText({
    name: 'לקוח לדוגמה',
    email: '',
    service_address: 'רחוב הדוגמה 1, יבנה',
    message: 'החלפת צילינדר (הודעת בדיקה מהאדמין)',
    amount: '350',
    vat_type: 'כולל מע"מ',
    payment_method: 'ביט',
  }, '[TEST] ');

  const result = await sendWhatsappWithButton(phone, text, CALL_BUTTON);
  if (!result.ok) return json(502, { error: result.error });
  return json(200, { ok: true });
};
