const crypto = require('crypto');
const { getDb } = require('./db');

// Documents (invoice copies) that could not be sent automatically because no
// matching phone was found. The owner is told over WhatsApp and can reply to
// that message with a phone number; the reply is matched back to the row here
// through the id of the owner message (Green API idMessage = the reply's stanzaId).
const MAX_AGE_HOURS = 72;

let tableReady;
function ensureTable(db) {
  if (!tableReady) {
    tableReady = db.execute(`CREATE TABLE IF NOT EXISTS pending_doc_sends (
      id          TEXT PRIMARY KEY,
      owner_msg_id TEXT,
      name        TEXT NOT NULL,
      doc_label   TEXT NOT NULL,
      url         TEXT NOT NULL,
      created_at  TEXT NOT NULL,
      sent_at     TEXT
    )`).catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

async function addPending({ name, docLabel, url }) {
  const db = getDb();
  await ensureTable(db);
  const id = crypto.randomUUID();
  await db.execute({
    sql: 'INSERT INTO pending_doc_sends (id, name, doc_label, url, created_at) VALUES (?, ?, ?, ?, ?)',
    args: [id, name, docLabel, url, new Date().toISOString()],
  });
  return id;
}

async function setOwnerMessageId(id, ownerMsgId) {
  const db = getDb();
  await db.execute({ sql: 'UPDATE pending_doc_sends SET owner_msg_id = ? WHERE id = ?', args: [ownerMsgId, id] });
}

function cutoff() {
  return new Date(Date.now() - MAX_AGE_HOURS * 3600000).toISOString();
}

async function findByOwnerMessage(ownerMsgId) {
  const db = getDb();
  await ensureTable(db);
  const res = await db.execute({
    sql: 'SELECT * FROM pending_doc_sends WHERE owner_msg_id = ? AND created_at >= ?',
    args: [ownerMsgId, cutoff()],
  });
  return res.rows[0] || null;
}

// The single unsent pending document, for a bare phone number sent without
// quoting. Returns null when there is none or more than one (ambiguous).
async function findOnlyOpen() {
  const db = getDb();
  await ensureTable(db);
  const res = await db.execute({
    sql: 'SELECT * FROM pending_doc_sends WHERE sent_at IS NULL AND owner_msg_id IS NOT NULL AND created_at >= ?',
    args: [cutoff()],
  });
  return res.rows.length === 1 ? res.rows[0] : null;
}

// Claims the row so a duplicate webhook delivery can't send the document twice.
// Returns false if it was already claimed.
async function claim(id) {
  const db = getDb();
  const res = await db.execute({
    sql: 'UPDATE pending_doc_sends SET sent_at = ? WHERE id = ? AND sent_at IS NULL',
    args: [new Date().toISOString(), id],
  });
  return res.rowsAffected > 0;
}

async function release(id) {
  const db = getDb();
  await db.execute({ sql: 'UPDATE pending_doc_sends SET sent_at = NULL WHERE id = ?', args: [id] });
}

module.exports = { addPending, setOwnerMessageId, findByOwnerMessage, findOnlyOpen, claim, release };
