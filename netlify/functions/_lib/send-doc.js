const { notifyCustomerWhatsapp, notifyCustomerWhatsappFile, notifyOwnerWhatsapp, toWhatsappPhone } = require('./whatsapp');
const { scheduleSurvey } = require('./survey-requests');
const { logDocSend } = require('./customer-history');
const { addPending, setOwnerMessageId } = require('./pending-docs');

// EZcount's "copy" link 302-redirects to the PDF itself. Returns the final PDF
// URL, or '' if the link isn't an EZcount link or doesn't lead to a PDF (the
// caller then just sends the link as text).
async function resolvePdfUrl(url) {
  try {
    if (!/^https:\/\/([a-z0-9-]+\.)*ezcount\.co\.il\//i.test(url)) return '';
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(8000) });
    const isPdf = res.ok && /application\/pdf/i.test(res.headers.get('content-type') || '');
    if (res.body) res.body.cancel().catch(() => {});
    return isPdf ? res.url : '';
  } catch {
    return '';
  }
}

// Sends an invoice/receipt to a customer's WhatsApp (PDF attached when possible,
// otherwise the link). `phone` is any Israeli format. Returns 'file' | 'link' | 'failed'.
// A survey request is queued for the next day unless opts.survey is false.
async function sendDocToCustomer({ phone, name, docLabel, url }, opts = {}) {
  const text = [
    `שלום ${name} 😊`,
    '',
    `${docLabel} מצורפת.`,
    '',
    'תודה שבחרת בגבי המנעולן! 🔐',
    'לכל שאלה אנחנו זמינים 24/7: 053-388-8381',
    'https://hamanulan.com/',
  ].join('\n');

  const pdfUrl = await resolvePdfUrl(url);
  const fileSent = pdfUrl && await notifyCustomerWhatsappFile(phone, pdfUrl, `${docLabel}.pdf`, text, { label: name });
  // Couldn't attach the PDF: send the link instead so the customer still gets the document.
  const sent = fileSent || await notifyCustomerWhatsapp(phone, text.replace('מצורפת.', 'להורדה:\n' + url), { label: name });
  if (!sent) return 'failed';
  await logDocSend({ phone, name, docLabel, url, as: fileSent ? 'file' : 'link' });
  if (opts.survey !== false) {
    try { await scheduleSurvey({ name, phone: toWhatsappPhone(phone) }); } catch (e) { console.error('survey schedule failed:', e.message); }
  }
  return fileSent ? 'file' : 'link';
}

// No matching phone: tells the owner, and remembers the document so a reply to
// that message with a phone number sends it (see whatsapp-webhook).
// Returns the notifyOwnerWhatsapp result.
async function alertNoPhoneMatch({ name, docLabel, url }, prefix = '', reason = 'לא נמצא טלפון תואם לפי שם.') {
  const pendingId = await addPending({ name, docLabel, url });
  const r = await notifyOwnerWhatsapp([
    `${prefix}⚠️ ${docLabel} עבור ${name} לא נשלחה ללקוח אוטומטית`,
    reason,
    '',
    '↩️ להשיב להודעה זו עם מספר טלפון (למשל 050-1234567) והמסמך יישלח ללקוח.',
    '',
    'או להעביר ידנית:',
    url,
  ].join('\n'));
  if (r.ok && r.id) await setOwnerMessageId(pendingId, r.id);
  return r;
}

const TEST_NAME = 'לקוח בדיקה'; // admin test customer: never gets a survey

module.exports = { sendDocToCustomer, alertNoPhoneMatch, TEST_NAME };
