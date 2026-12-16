const crypto = require('crypto');
const { getDb } = require('./db');
const { getSettings } = require('./settings');

// Customers who got their invoice by WhatsApp are sent the survey link about a
// day later (see send-survey-requests). One survey per phone per SURVEY_GAP_DAYS.
const SURVEY_GAP_DAYS = 60;

let tableReady;
function ensureTable(db) {
  if (!tableReady) {
    tableReady = db.execute(`CREATE TABLE IF NOT EXISTS survey_requests (
      id        TEXT PRIMARY KEY,
      name      TEXT NOT NULL,
      phone     TEXT NOT NULL,
      send_at   TEXT NOT NULL,
      sent_at   TEXT,
      skipped   INTEGER DEFAULT 0
    )`).catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

async function scheduleSurvey({ name, phone }) {
  const delayHours = (await getSettings()).survey_delay_hours;
  const db = getDb();
  await ensureTable(db);
  await db.execute({
    sql: 'INSERT INTO survey_requests (id, name, phone, send_at) VALUES (?, ?, ?, ?)',
    args: [crypto.randomUUID(), name, phone, new Date(Date.now() + delayHours * 3600000).toISOString()],
  });
}

async function dueSurveys() {
  const db = getDb();
  await ensureTable(db);
  const res = await db.execute({
    sql: 'SELECT * FROM survey_requests WHERE sent_at IS NULL AND skipped = 0 AND send_at <= ? ORDER BY send_at LIMIT 50',
    args: [new Date().toISOString()],
  });
  return res.rows;
}

// True if this phone already got (or is being sent) a survey recently.
async function recentlySurveyed(phone, exceptId) {
  const db = getDb();
  const since = new Date(Date.now() - SURVEY_GAP_DAYS * 86400000).toISOString();
  const res = await db.execute({
    sql: 'SELECT 1 FROM survey_requests WHERE phone = ? AND sent_at >= ? AND id != ? LIMIT 1',
    args: [phone, since, exceptId],
  });
  return res.rows.length > 0;
}

async function markSent(id) {
  await getDb().execute({ sql: 'UPDATE survey_requests SET sent_at = ? WHERE id = ?', args: [new Date().toISOString(), id] });
}
async function markSkipped(id) {
  await getDb().execute({ sql: 'UPDATE survey_requests SET skipped = 1 WHERE id = ?', args: [id] });
}

module.exports = { scheduleSurvey, dueSurveys, recentlySurveyed, markSent, markSkipped };
