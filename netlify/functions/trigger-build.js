const { verifyAdmin } = require('./_lib/verify-admin');
const { json, preflight } = require('./_lib/http');

// Admin publish button. Product pages now render live from Turso
// (product-page function), so publishing needs no build or deploy.
// Kept as a no-op success so the existing admin panel keeps working.
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return preflight();
  if (!verifyAdmin(event)) return json(401, { error: 'Unauthorized' });
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  return json(200, { ok: true, message: 'המוצרים מתעדכנים באתר מיד, בלי פריסה' });
};
