const { getDb } = require('./db');

// Atomic "run once per token" guard for scheduled jobs that are triggered at
// several candidate hours (see israel-time.js). Returns true for the first caller
// with a given token (e.g. a date), false for repeats.
let tableReady;
async function claimRun(key, token) {
  const db = getDb();
  if (!tableReady) {
    tableReady = db.execute('CREATE TABLE IF NOT EXISTS job_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
      .catch((e) => { tableReady = null; throw e; });
  }
  await tableReady;
  const res = await db.execute({
    sql: `INSERT INTO job_state (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE job_state.value != excluded.value`,
    args: [key, token],
  });
  return res.rowsAffected > 0;
}

module.exports = { claimRun };
