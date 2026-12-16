// Owner self-notification over WhatsApp via Green API (console.green-api.com) —
// a QR-paired "WhatsApp Web" style instance, so it needs no business
// verification and has no send waitlist. Silently no-ops until the three
// env vars are configured, so it's safe to deploy before setup is finished.
const { isEnabled, getSettings } = require('./settings');

function apiUrl(method) {
  const { GREEN_API_ID_INSTANCE: idInstance, GREEN_API_TOKEN_INSTANCE: apiToken } = process.env;
  // Newer Green API instances have their own host (shown in the console as "apiUrl",
  // e.g. https://7103.api.greenapi.com); GREEN_API_URL overrides the default one.
  const base = (process.env.GREEN_API_URL || 'https://api.green-api.com').replace(/\/+$/, '');
  return idInstance && apiToken ? `${base}/waInstance${idInstance}/${method}/${apiToken}` : '';
}

// Returns {ok, error}; `error` says why a send failed (shown by the admin test).
async function sendWhatsappDetailed(chatPhone, text) {
  const url = apiUrl('sendMessage');
  if (!url || !chatPhone) {
    const error = !url ? 'חסרים משתני GREEN_API ב-Netlify' : 'מספר לא תקין';
    console.error('WhatsApp send skipped:', error);
    return { ok: false, error };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ chatId: `${chatPhone}@c.us`, message: text }),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => '')).slice(0, 300);
      console.error('WhatsApp send rejected:', res.status, body);
      return { ok: false, error: `Green API דחה את ההודעה (${res.status}) ${body}`.trim() };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, id: data.idMessage || '' };
  } catch (e) {
    const cause = e.cause && (e.cause.code || e.cause.message);
    console.error('WhatsApp send failed:', e.message, cause);
    return { ok: false, error: `אין חיבור ל-Green API: ${e.message}${cause ? ' (' + cause + ')' : ''}` };
  }
}

// Whether a number has WhatsApp (Green API checkWhatsapp). true / false, or null when
// the check itself couldn't run (no config, API down) so callers can still try sending.
async function isOnWhatsapp(chatPhone) {
  if (!(await isEnabled('whatsapp_number_check'))) return null;
  const url = apiUrl('checkWhatsapp');
  if (!url || !chatPhone) return null;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ phoneNumber: Number(chatPhone) }),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return typeof data.existsWhatsapp === 'boolean' ? data.existsWhatsapp : null;
  } catch (e) {
    console.error('WhatsApp check failed:', e.message);
    return null;
  }
}

// Green API puts the text of different message kinds in different fields; buttons,
// contact cards and similar carry none of the usual ones, so look in the likely spots.
function messageText(m) {
  const nested = m.extendedTextMessage || m.interactiveButtons || m.interactiveButtonsReply || m.buttonsMessage || {};
  const contact = m.contact || m.contactMessageData || {};
  return m.textMessage || m.caption || m.text || m.body || nested.text || nested.body || nested.message
    || (contact.displayName ? `כרטיס איש קשר: ${contact.displayName}` : '');
}

// Last `count` messages of the chat with a number (Green API getChatHistory), oldest
// first. Returns {ok, messages} or {ok:false, error}. Only what the linked WhatsApp
// instance has seen/stored is available, so older conversations may be missing.
async function getChatHistory(chatPhone, count = 30) {
  const url = apiUrl('getChatHistory');
  if (!url || !chatPhone) return { ok: false, error: 'חסרים משתני GREEN_API ב-Netlify' };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ chatId: `${chatPhone}@c.us`, count }),
    });
    if (!res.ok) return { ok: false, error: `Green API דחה את הבקשה (${res.status})` };
    const data = await res.json().catch(() => []);
    const messages = (Array.isArray(data) ? data : []).map((m) => ({
      direction: m.type === 'outgoing' ? 'out' : 'in',
      at: m.timestamp ? new Date(m.timestamp * 1000).toISOString() : '',
      kind: m.typeMessage || 'textMessage',
      text: messageText(m),
      file: m.fileName || '',
    })).sort((a, b) => (a.at < b.at ? -1 : 1));
    return { ok: true, messages };
  } catch (e) {
    return { ok: false, error: `אין חיבור ל-Green API: ${e.message}` };
  }
}

// Returns true only if Green API accepted the message.
async function sendWhatsapp(chatPhone, text) {
  return (await sendWhatsappDetailed(chatPhone, text)).ok;
}

// Sends `text` with one button (link or call) (Green API sendInteractiveButtons, beta). If that
// is rejected, falls back to a plain message with the link inline, so it never gets lost.
async function sendWhatsappWithButton(chatPhone, text, button) {
  const url = apiUrl('sendInteractiveButtons');
  if (url && chatPhone && button) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          chatId: `${chatPhone}@c.us`,
          body: text,
          buttons: [button.type === 'call'
            ? { type: 'call', buttonId: '1', buttonText: button.text, phoneNumber: button.phoneNumber }
            : { type: 'url', buttonId: '1', buttonText: button.text, url: button.url }],
        }),
      });
      if (res.ok) return { ok: true, buttons: true };
      console.error('WhatsApp buttons rejected:', res.status, (await res.text().catch(() => '')).slice(0, 300));
    } catch (e) {
      console.error('WhatsApp buttons failed:', e.message, e.cause && (e.cause.code || e.cause.message));
    }
  }
  return sendWhatsappDetailed(chatPhone, button ? `${text}

${button.text}: ${button.display || button.url}` : text);
}

// Sends a contact card (tap to save to the phone). Returns true only if accepted.
async function sendWhatsappContact(chatPhone, contact) {
  const url = apiUrl('sendContact');
  if (!url || !chatPhone) return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ chatId: `${chatPhone}@c.us`, contact }),
    });
    if (!res.ok) console.error('WhatsApp contact rejected:', res.status, (await res.text().catch(() => '')).slice(0, 300));
    return res.ok;
  } catch (e) {
    console.error('WhatsApp contact failed:', e.message, e.cause && (e.cause.code || e.cause.message));
    return false;
  }
}

// Sends a file Green API downloads from `fileUrl` (must be publicly reachable),
// with `caption` as its text. Returns true only if Green API accepted it.
async function sendWhatsappFile(chatPhone, fileUrl, fileName, caption) {
  const url = apiUrl('sendFileByUrl');
  if (!url || !chatPhone) return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ chatId: `${chatPhone}@c.us`, urlFile: fileUrl, fileName, caption }),
    });
    if (!res.ok) {
      console.error('WhatsApp file send rejected:', res.status, (await res.text().catch(() => '')).slice(0, 300));
      return false;
    }
    const data = await res.json().catch(() => ({}));
    return !!data.idMessage;
  } catch (e) {
    console.error('WhatsApp file send failed:', e.message, e.cause && (e.cause.code || e.cause.message));
    return false;
  }
}

// Returns {ok, error} and logs why when nothing was sent (setting off, number missing).
async function notifyOwnerWhatsapp(text) {
  if (!(await isEnabled('whatsapp_owner'))) {
    console.error('Owner WhatsApp skipped: switched off in admin settings');
    return { ok: false, error: 'התראות וואטסאפ אליי כבויות בהגדרות האדמין' };
  }
  let configured = '';
  try { configured = (await getSettings()).owner_whatsapp_phone; } catch (e) { console.error('settings read failed:', e.message); }
  const phone = toWhatsappPhone(configured) || toWhatsappPhone(process.env.OWNER_WHATSAPP_PHONE);
  if (!phone) {
    console.error('Owner WhatsApp skipped: no owner number in admin settings or OWNER_WHATSAPP_PHONE');
    return { ok: false, error: 'לא הוגדר מספר להתראות מנהל (באדמין או ב-OWNER_WHATSAPP_PHONE)' };
  }
  return { ...(await sendWhatsappDetailed(phone, text)), to: phone };
}

// Alert for all managers: the owner (admin "owner alerts" switch applies) plus the
// numbers in the admin copy list (its own switch applies). Never throws.
async function notifyManagersWhatsapp(text) {
  const r = await notifyOwnerWhatsapp(text);
  try {
    for (const copyTo of await getCopyPhones(r.to || '')) await sendWhatsapp(copyTo, text);
  } catch (e) {
    console.error('managers copy failed:', e.message);
  }
  return r;
}

// Converts a customer-typed Israeli number (050-1234567, +972 50 123 4567,
// 501234567) to Green API's international format (972501234567). Returns ''
// for anything that doesn't look like a valid Israeli number, so callers skip
// the send instead of messaging a wrong chat.
function toWhatsappPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  let intl = '';
  if (digits.startsWith('972')) intl = digits;
  else if (digits.startsWith('0')) intl = '972' + digits.slice(1);
  else if (digits.length === 9) intl = '972' + digits;
  return /^972\d{8,9}$/.test(intl) ? intl : '';
}

// Where copies of customer messages go (admin settings: switch + numbers, stored
// comma-separated), or [] when copies are off, no number is set. The customer's
// own number is skipped.
async function getCopyPhones(customerPhone) {
  try {
    const s = await getSettings();
    if (!s.whatsapp_copy) return [];
    return String(s.whatsapp_copy_phone || '').split(',')
      .map((x) => toWhatsappPhone(x))
      .filter((ph, i, arr) => ph && ph !== customerPhone && arr.indexOf(ph) === i);
  } catch (e) {
    console.error('copy settings read failed:', e.message);
    return [];
  }
}

function copyHeader(customerPhone, label) {
  const local = '0' + customerPhone.slice(3);
  return `📤 העתק של הודעה שנשלחה ללקוח${label ? ' ' + label : ''} (${local})`;
}

// Customer-facing message; never throws and no-ops when the number is invalid.
// A copy goes to the admin-configured copy number unless opts.copy is false.
// opts.label names the customer in the copy's header.
async function notifyCustomerWhatsapp(rawPhone, text, opts = {}) {
  const phone = toWhatsappPhone(rawPhone);
  if (!phone || !(await isEnabled('whatsapp_customers'))) return false;
  const sent = opts.button
    ? (await sendWhatsappWithButton(phone, text, opts.button)).ok
    : await sendWhatsapp(phone, text);
  if (!sent) return false;
  if (opts.contactCard) await sendWhatsappContact(phone, opts.contactCard);
  if (opts.copy === false) return true;
  for (const copyTo of await getCopyPhones(phone)) {
    await sendWhatsapp(copyTo, `${copyHeader(phone, opts.label)}\n\n${text}`);
  }
  return true;
}

// Sends a file to a customer. Returns true only if Green API accepted it, so the
// caller can fall back to a plain link message. Same copy behaviour as above.
async function notifyCustomerWhatsappFile(rawPhone, fileUrl, fileName, caption, opts = {}) {
  const phone = toWhatsappPhone(rawPhone);
  if (!phone || !(await isEnabled('whatsapp_customers'))) return false;
  const sent = await sendWhatsappFile(phone, fileUrl, fileName, caption);
  if (!sent) return false;
  if (opts.copy !== false) {
    for (const copyTo of await getCopyPhones(phone)) {
      await sendWhatsappFile(copyTo, fileUrl, fileName, `${copyHeader(phone, opts.label)}\n\n${caption}`);
    }
  }
  return true;
}

module.exports = { getChatHistory, notifyManagersWhatsapp, isOnWhatsapp, sendWhatsappDetailed, sendWhatsappWithButton, sendWhatsappContact, notifyOwnerWhatsapp, notifyCustomerWhatsapp, notifyCustomerWhatsappFile, toWhatsappPhone };
