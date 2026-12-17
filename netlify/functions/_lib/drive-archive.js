const { isEnabled } = require('./settings');

// Files every invoice/receipt PDF into the owner's Google Drive through a small
// Google Apps Script web app that runs as the Drive owner (no Google Cloud project,
// OAuth or service account needed). The script fetches the PDF from `url` itself,
// so only the link travels here. Configure in Netlify:
//   DRIVE_ARCHIVE_URL    – the web app's /exec URL
//   DRIVE_ARCHIVE_SECRET – shared secret, also stored as Script Property SECRET
// Returns {ok, url?} on success, {skipped:true} when switched off / not configured,
// or {ok:false, error}. Never throws.
async function archiveToDrive({ name, docType, docNumber, url }) {
  const endpoint = process.env.DRIVE_ARCHIVE_URL;
  const secret = process.env.DRIVE_ARCHIVE_SECRET;
  if (!endpoint || !secret) return { skipped: true };
  if (!(await isEnabled('drive_archive'))) return { skipped: true };
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ secret, name, doc_type: docType, doc_number: docNumber, url }),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { return { ok: false, error: `תשובה לא תקינה מ-Apps Script (${res.status})` }; }
    return data.ok ? { ok: true, url: data.url || '' } : { ok: false, error: data.error || 'שגיאה לא ידועה' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

module.exports = { archiveToDrive };
