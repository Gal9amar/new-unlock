const { verifyAdmin } = require('./_lib/verify-admin');
const { json, preflight, str } = require('./_lib/http');
const { getCustomerHistory } = require('./_lib/customer-history');
const { getChatHistory, toWhatsappPhone } = require('./_lib/whatsapp');
const { isEnabled } = require('./_lib/settings');

// Admin: GET ?phone=&name= → customer timeline (newest first). With &chat=1 → the live
// WhatsApp conversation with that phone instead (switch: customer_chat_view).
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return preflight();
  if (!verifyAdmin(event)) return json(401, { error: 'Unauthorized' });
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });
  const q = event.queryStringParameters || {};
  try {
    if (q.chat === '1') {
      if (!(await isEnabled('customer_chat_view'))) return json(200, { disabled: true, messages: [] });
      const phone = toWhatsappPhone(str(q.phone, 40));
      if (!phone) return json(200, { ok: false, error: 'אין מספר טלפון תקין ללקוח', messages: [] });
      const r = await getChatHistory(phone, 40);
      return json(200, { ok: r.ok, error: r.error || '', messages: r.messages || [] });
    }
    return json(200, { events: await getCustomerHistory({ phone: str(q.phone, 40), name: str(q.name, 100) }) });
  } catch (e) {
    return json(500, { error: e.message });
  }
};
