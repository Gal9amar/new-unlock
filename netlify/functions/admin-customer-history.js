const { verifyAdmin } = require('./_lib/verify-admin');
const { json, preflight, str } = require('./_lib/http');
const { getCustomerHistory } = require('./_lib/customer-history');

// Admin: GET ?phone=&name= → customer timeline (newest first).
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return preflight();
  if (!verifyAdmin(event)) return json(401, { error: 'Unauthorized' });
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });
  const q = event.queryStringParameters || {};
  try {
    return json(200, { events: await getCustomerHistory({ phone: str(q.phone, 40), name: str(q.name, 100) }) });
  } catch (e) {
    return json(500, { error: e.message });
  }
};
