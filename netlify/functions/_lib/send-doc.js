const { notifyCustomerWhatsapp, notifyCustomerWhatsappFile } = require('./whatsapp');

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
// otherwise the link). `phone` is any Israeli format. Returns 'file' | 'link'.
async function sendDocToCustomer({ phone, name, docLabel, url }) {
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
  if (fileSent) return 'file';
  // Couldn't attach the PDF: send the link instead so the customer still gets the document.
  await notifyCustomerWhatsapp(phone, text.replace('מצורפת.', 'להורדה:\n' + url), { label: name });
  return 'link';
}

module.exports = { sendDocToCustomer };
