const { getDb } = require('./_lib/db');
const { notifyManagersWhatsapp } = require('./_lib/whatsapp');
const { israelNow } = require('./_lib/israel-time');
const { claimRun } = require('./_lib/job-state');
const { getSettings } = require('./_lib/settings');
const { SITE_URL } = require('./_lib/constants');

// Scheduled hourly; sends once a day at the admin-configured hour (default 09:00
// Israel): lists invoice requests still not marked issued after the configured hours. Silent when none are open.
// Requests older than invoice_reminder_max_days are assumed abandoned and left out.
const MAX_LISTED = 10;

async function findOpen(staleHours, maxDays, now = new Date()) {
  const db = getDb();
  const args = [new Date(now.getTime() - staleHours * 3600000).toISOString(), new Date(now.getTime() - maxDays * 86400000).toISOString()];
  const rows = [];
  for (const [table, amount] of [['invoices', 'amount'], ['hilan_invoices', 'total']]) {
    const res = await db.execute({
      sql: `SELECT name, ${amount} AS amount, created_at FROM ${table}
            WHERE is_test = 0 AND invoice_issued = 0 AND created_at < ? AND created_at >= ?`,
      args,
    });
    rows.push(...res.rows);
  }
  return rows.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
}

function buildReminder(rows, staleHours, now = new Date()) {
  const lines = [`⏰ תזכורת: ${rows.length === 1 ? 'בקשת חשבונית אחת ממתינה' : rows.length + ' בקשות חשבונית ממתינות'} להפקה מעל ${staleHours} שעות`, ''];
  for (const r of rows.slice(0, MAX_LISTED)) {
    const days = Math.floor((now - new Date(r.created_at)) / 86400000);
    lines.push(`• ${r.name || 'ללא שם'}${r.amount ? ` – ₪${r.amount}` : ''} – לפני ${days} ימים`);
  }
  if (rows.length > MAX_LISTED) lines.push(`ועוד ${rows.length - MAX_LISTED}…`);
  lines.push('', `${SITE_URL}/pages/admin.html`);
  return lines.join('\n');
}

exports.findOpen = findOpen;
exports.buildReminder = buildReminder;

exports.handler = async () => {
  const t = israelNow();
  try {
    const s = await getSettings();
    if (!s.invoice_reminder) return { statusCode: 200, body: 'switched off' };
    if (t.hour !== s.invoice_reminder_hour) return { statusCode: 200, body: 'not reminder time' };
    const rows = await findOpen(s.invoice_reminder_stale_hours, s.invoice_reminder_max_days);
    if (!rows.length) return { statusCode: 200, body: 'none open' };
    if (!(await claimRun('open_invoice_reminder', t.ymd))) return { statusCode: 200, body: 'already sent' };
    await notifyManagersWhatsapp(buildReminder(rows, s.invoice_reminder_stale_hours));
    return { statusCode: 200, body: `reminded ${rows.length}` };
  } catch (e) {
    console.error('open-invoice-reminders failed:', e.message);
    return { statusCode: 500, body: e.message };
  }
};
