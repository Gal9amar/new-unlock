const { getDb } = require('./_lib/db');
const { notifyManagersWhatsapp } = require('./_lib/whatsapp');
const { israelNow, dmy } = require('./_lib/israel-time');
const { claimRun } = require('./_lib/job-state');
const { getSettings } = require('./_lib/settings');

// Scheduled hourly (netlify.toml); sends only on the admin-configured weekday and
// hour (default Thursday 20:00 Israel time), once per day.
// Covers the last 7 days. Revenue = invoices marked issued (same as admin stats).
const shekel = (n) => '₪' + Math.round(n).toLocaleString('he-IL');

async function buildReport(now = new Date()) {
  const db = getDb();
  const since = new Date(now.getTime() - 7 * 86400000).toISOString();
  const q = async (sql) => (await db.execute({ sql, args: [since] })).rows[0];

  const inv = await q(`SELECT COUNT(*) AS n,
      COALESCE(SUM(CASE WHEN invoice_issued = 1 THEN 1 ELSE 0 END), 0) AS issued,
      COALESCE(SUM(CASE WHEN invoice_issued = 1 AND amount GLOB '[0-9]*' THEN CAST(amount AS REAL) ELSE 0 END), 0) AS revenue
    FROM invoices WHERE is_test = 0 AND created_at >= ?`);
  const hil = await q(`SELECT COUNT(*) AS n,
      COALESCE(SUM(CASE WHEN invoice_issued = 1 THEN 1 ELSE 0 END), 0) AS issued,
      COALESCE(SUM(CASE WHEN invoice_issued = 1 THEN total ELSE 0 END), 0) AS revenue
    FROM hilan_invoices WHERE is_test = 0 AND created_at >= ?`);
  const sv = await q(`SELECT COUNT(*) AS n, AVG(CAST(stars AS REAL)) AS avg
    FROM surveys WHERE stars GLOB '[0-9]*' AND created_at >= ?`);

  const total = Number(inv.n) + Number(hil.n);
  const issued = Number(inv.issued) + Number(hil.issued);
  const revenue = Number(inv.revenue) + Number(hil.revenue);

  const lines = [
    `📊 דוח שבועי – UNLOCK (${dmy(new Date(since))}–${dmy(now)})`,
    '',
    `🧾 בקשות חשבונית: ${total} (הופקו ${issued}, ממתינות ${total - issued})`,
    `💰 הכנסה (חשבוניות שהופקו): ${shekel(revenue)}`,
  ];
  if (Number(sv.n) > 0) lines.push(`⭐ דירוג ממוצע: ${Number(sv.avg).toFixed(1)} מתוך 5 (${Number(sv.n) === 1 ? 'סקר אחד' : sv.n + ' סקרים'})`);
  return lines.join('\n');
}

exports.buildReport = buildReport;

exports.handler = async (event) => {
  const t = israelNow();
  try {
    const s = await getSettings();
    if (!s.weekly_report) return { statusCode: 200, body: 'switched off' };
    if (t.day !== s.weekly_report_day || t.hour !== s.weekly_report_hour) return { statusCode: 200, body: 'not report time' };
    if (!(await claimRun('weekly_report', t.ymd))) return { statusCode: 200, body: 'already sent' };
    const r = await notifyManagersWhatsapp(await buildReport());
    return { statusCode: 200, body: r.ok ? 'sent' : 'owner send failed: ' + r.error };
  } catch (e) {
    console.error('weekly-report failed:', e.message);
    return { statusCode: 500, body: e.message };
  }
};
