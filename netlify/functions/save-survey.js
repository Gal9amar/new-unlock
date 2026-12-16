const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const { json, preflight, str } = require('./_lib/http');
const { notifyManagersWhatsapp, toWhatsappPhone } = require('./_lib/whatsapp');
const { getSettings } = require('./_lib/settings');

const VALID_STARS = ['1', '2', '3', '4', '5'];
const VALID_QUALITY = ['מצוינת', 'טובה', 'סבירה', 'גרועה'];
const VALID_ARRIVAL = ['מהיר מאוד', 'בזמן', 'איחר'];
const VALID_PRICE = ['שקוף ומשתלם', 'סביר', 'יקר'];
const VALID_ATTITUDE = ['מעולה', 'טוב', 'בינוני', 'לא טוב'];
const VALID_RECOMMEND = ['בהחלט', 'כנראה', 'לא'];

const VALID_ALL = [...VALID_QUALITY, ...VALID_ARRIVAL, ...VALID_PRICE, ...VALID_ATTITUDE, ...VALID_RECOMMEND];

// Public: mirrors functions/index.js's `saveSurvey` export.
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return preflight();
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  let b;
  try { b = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid body' }); }

  if (!b.customer_name || !b.phone || !b.stars) return json(400, { error: 'Missing required fields' });
  if (!VALID_STARS.includes(String(b.stars))) return json(400, { error: 'Invalid stars value' });

  try {
    const db = getDb();
    const clean = {
      name: str(b.customer_name, 100),
      phone: str(b.phone, 20).replace(/[^\d+\-() ]/g, ''),
      comment: str(b.comment, 500),
    };
    await db.execute({
      sql: `INSERT INTO surveys (id, customer_name, phone, stars, quality, arrival, price, attitude, recommend, comment, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      args: [
        crypto.randomUUID(),
        str(b.customer_name, 100),
        str(b.phone, 20).replace(/[^\d+\-() ]/g, ''),
        String(b.stars),
        VALID_QUALITY.includes(b.quality) ? b.quality : '',
        VALID_ARRIVAL.includes(b.arrival) ? b.arrival : '',
        VALID_PRICE.includes(b.price) ? b.price : '',
        VALID_ATTITUDE.includes(b.attitude) ? b.attitude : '',
        VALID_RECOMMEND.includes(b.recommend) ? b.recommend : '',
        str(b.comment, 500),
        new Date().toISOString(),
      ],
    });
    // Stars at or below the admin threshold alert the managers so the customer can be called back.
    try {
      const cfg = await getSettings();
      if (cfg.low_survey_alert && Number(b.stars) <= cfg.low_survey_max_stars) {
        const local = toWhatsappPhone(clean.phone);
        const answers = [['איכות', b.quality], ['זמן הגעה', b.arrival], ['מחיר', b.price], ['יחס', b.attitude], ['המלצה', b.recommend]]
          .filter(([, v]) => VALID_ALL.includes(v)).map(([k, v]) => `${k}: ${v}`);
        await notifyManagersWhatsapp([
          `⚠️ סקר שביעות רצון נמוך: ${b.stars}/5`,
          `${clean.name} · ${local ? '0' + local.slice(3) : clean.phone}`,
          ...(answers.length ? ['', answers.join(' · ')] : []),
          ...(clean.comment ? ['', `"${clean.comment}"`] : []),
          '', 'מומלץ ליצור קשר עם הלקוח.',
        ].join('\n'));
      }
    } catch (e) { console.error('low survey alert failed:', e.message); }
    return json(200, { ok: true });
  } catch (e) {
    return json(500, { error: e.message });
  }
};
