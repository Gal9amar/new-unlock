const crypto = require('crypto');
const { json } = require('./_lib/http');
const { notifyOwnerWhatsapp, toWhatsappPhone, isOnWhatsapp } = require('./_lib/whatsapp');
const { sendDocToCustomer, TEST_NAME } = require('./_lib/send-doc');
const { getSettings, isEnabled } = require('./_lib/settings');
const { findByOwnerMessage, findOnlyOpen, claim, release } = require('./_lib/pending-docs');

// Green API incoming-message webhook. When the owner replies (quoting) to the
// "no matching phone" alert with a phone number, the pending document is sent to
// that number. Configure in Green API: webhookUrl =
//   https://hamanulan.com/.netlify/functions/whatsapp-webhook?secret=<WHATSAPP_WEBHOOK_SECRET>
// with incomingWebhook + outgoingWebhook (outgoing covers replying from the
// owner's own phone when it is the paired number) enabled.

function safeEqual(a, b) {
  const ab = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

async function ownerPhone() {
  let configured = '';
  try { configured = (await getSettings()).owner_whatsapp_phone; } catch { /* fall back to env */ }
  return toWhatsappPhone(configured) || toWhatsappPhone(process.env.OWNER_WHATSAPP_PHONE);
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  const secret = process.env.WHATSAPP_WEBHOOK_SECRET;
  if (!secret) return json(503, { error: 'Not configured' });
  const given = (event.queryStringParameters && event.queryStringParameters.secret)
    || String((event.headers && (event.headers.authorization || event.headers.Authorization)) || '').replace(/^Bearer\s+/i, '');
  if (!safeEqual(given, secret)) return json(401, { error: 'Unauthorized' });

  let b;
  try { b = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid body' }); }

  // Always 200 for events we ignore, so Green API doesn't retry them.
  const ignore = (why) => json(200, { ok: true, ignored: why });
  if (b.typeWebhook !== 'incomingMessageReceived' && b.typeWebhook !== 'outgoingMessageReceived') return ignore('type');

  try {
    const owner = await ownerPhone();
    const chatPhone = String((b.senderData && b.senderData.chatId) || '').replace(/@.*$/, '');
    const senderPhone = String((b.senderData && b.senderData.sender) || '').replace(/@.*$/, '');
    // Only the owner's own chat, and only messages written by the owner.
    if (!owner || chatPhone !== owner) return ignore('not-owner-chat');
    if (b.typeWebhook === 'incomingMessageReceived' && senderPhone !== owner) return ignore('not-owner');

    const md = b.messageData || {};
    const text = (md.extendedTextMessageData && md.extendedTextMessageData.text)
      || (md.textMessageData && md.textMessageData.textMessage) || '';
    const stanzaId = (md.quotedMessage && md.quotedMessage.stanzaId)
      || (md.extendedTextMessageData && md.extendedTextMessageData.stanzaId) || '';

    const phone = toWhatsappPhone(text.trim());
    if (!phone) return ignore('no-phone');

    // Quoted reply → that document; a bare number with no quote → the only open one.
    const pending = stanzaId ? await findByOwnerMessage(stanzaId) : await findOnlyOpen();
    if (!pending) return ignore('no-pending');
    if (pending.sent_at) {
      await notifyOwnerWhatsapp(`${pending.doc_label} עבור ${pending.name} כבר נשלחה.`);
      return ignore('already-sent');
    }

    if (!(await isEnabled('whatsapp_customers'))) {
      await notifyOwnerWhatsapp('שליחת וואטסאפ ללקוחות כבויה (הגדרות באדמין), לכן המסמך לא נשלח.');
      return ignore('customers-disabled');
    }

    const local = '0' + phone.slice(3);
    if ((await isOnWhatsapp(phone)) === false) {
      await notifyOwnerWhatsapp(`❌ המספר ${local} לא רשום בוואטסאפ. השב שוב להודעה המקורית עם מספר אחר.`);
      return ignore('not-on-whatsapp');
    }

    if (!(await claim(pending.id))) return ignore('already-claimed');
    let as;
    try {
      as = await sendDocToCustomer({ phone, name: pending.name, docLabel: pending.doc_label, url: pending.url }, { survey: pending.name !== TEST_NAME });
    } catch (e) {
      await release(pending.id);
      throw e;
    }
    if (as === 'failed') {
      await release(pending.id);
      await notifyOwnerWhatsapp(`❌ השליחה ל-${local} נכשלה. אפשר להשיב שוב עם אותו מספר או מספר אחר.`);
      return ignore('send-failed');
    }
    await notifyOwnerWhatsapp(`✅ ${pending.doc_label} עבור ${pending.name} נשלחה ל-${local}`);
    return json(200, { ok: true, sent: true });
  } catch (e) {
    console.error('whatsapp-webhook failed:', e.message);
    return json(500, { error: e.message });
  }
};
