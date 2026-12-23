const { getDb } = require('./db');

// Admin-controlled settings, stored in the `settings` table so a change in the
// admin page takes effect immediately, with no redeploy. A setting with no
// stored row uses its default, so nothing changes until someone edits it.
const DEFAULTS = {
  whatsapp_customers: true, // WhatsApp messages sent to customers
  whatsapp_owner: true,     // WhatsApp alerts sent to the owner
  whatsapp_copy: true,      // copy of each customer message to whatsapp_copy_phone
  whatsapp_number_check: true, // verify a number has WhatsApp before sending
  weekly_report: true,      // weekly summary to managers
  low_survey_alert: true,   // alert managers on a low survey rating
  invoice_reminder: true,   // daily reminder of invoice requests still open
  auto_mark_issued: true,   // an EZcount copy email marks the matching request as issued
  drive_archive: true,      // file each invoice PDF in Google Drive (needs DRIVE_ARCHIVE_URL/SECRET)
  customer_chat_view: true, // show the WhatsApp conversation in customer history
  customer_history: true,   // log documents/surveys sent per customer
  whatsapp_survey: true,    // survey link sent to customers the day after their invoice
  email_manager: true,      // new-invoice-request email to the manager
};
const TEXT_DEFAULTS = {
  whatsapp_copy_phone: '',  // international format, e.g. 972529070000; '' = no copies
  owner_whatsapp_phone: '', // owner alerts go here; '' = fall back to OWNER_WHATSAPP_PHONE env var
  manager_email: '',        // new-request emails go here; '' = fall back to ADMIN_EMAIL env var
};

// Whole-number settings: [default, min, max]. Hours are 0-23 Israel time; day is 0 (Sun) - 6 (Sat).
const NUMBER_SETTINGS = {
  weekly_report_day: [4, 0, 6],
  weekly_report_hour: [20, 0, 23],
  low_survey_max_stars: [3, 1, 5],
  invoice_reminder_hour: [9, 0, 23],
  invoice_reminder_stale_hours: [48, 1, 720],
  invoice_reminder_max_days: [30, 1, 365], // older open requests are assumed abandoned and not reminded
  survey_delay_hours: [24, 1, 720],
};

let tableReady;
function ensureTable(db) {
  if (!tableReady) {
    tableReady = db.execute('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
      .catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

async function getSettings() {
  const db = getDb();
  await ensureTable(db);
  const res = await db.execute('SELECT key, value FROM settings');
  const out = { ...DEFAULTS, ...TEXT_DEFAULTS };
  for (const [k, [def]] of Object.entries(NUMBER_SETTINGS)) out[k] = def;
  for (const r of res.rows) {
    if (r.key in DEFAULTS) out[r.key] = r.value === '1';
    else if (r.key in TEXT_DEFAULTS) out[r.key] = String(r.value);
    else if (r.key in NUMBER_SETTINGS) {
      const [, min, max] = NUMBER_SETTINGS[r.key];
      const n = Number(r.value);
      if (Number.isInteger(n) && n >= min && n <= max) out[r.key] = n;
    }
  }
  return out;
}

// Never throws: if the settings can't be read, fall back to the default so a
// database hiccup doesn't silently stop (or start) messaging.
async function isEnabled(key) {
  try {
    return (await getSettings())[key];
  } catch (e) {
    console.error('settings read failed:', e.message);
    return DEFAULTS[key];
  }
}

// Where new-invoice-request emails go, or '' when the manager email is switched
// off or no address is known. Only for notifications: admin login still uses the
// ADMIN_EMAIL env var. Never throws; on a settings error it falls back to the env var.
async function getManagerEmail() {
  const fallback = (process.env.ADMIN_EMAIL || '').trim();
  try {
    const s = await getSettings();
    if (!s.email_manager) return '';
    return (s.manager_email || '').trim() || fallback;
  } catch (e) {
    console.error('settings read failed:', e.message);
    return fallback;
  }
}

// `value` is a boolean for on/off settings and a string for text settings.
async function setSetting(key, value) {
  let stored;
  if (key in DEFAULTS) stored = value ? '1' : '0';
  else if (key in TEXT_DEFAULTS) stored = String(value);
  else if (key in NUMBER_SETTINGS) stored = String(value);
  else throw new Error('Unknown setting');
  const db = getDb();
  await ensureTable(db);
  await db.execute({
    sql: 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    args: [key, stored],
  });
}

module.exports = { NUMBER_SETTINGS, DEFAULTS, TEXT_DEFAULTS, getSettings, isEnabled, setSetting, getManagerEmail };
