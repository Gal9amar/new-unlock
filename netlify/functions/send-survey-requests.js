const { isEnabled } = require('./_lib/settings');
const { notifyCustomerWhatsapp, isOnWhatsapp } = require('./_lib/whatsapp');
const { SITE_URL } = require('./_lib/constants');
const { dueSurveys, recentlySurveyed, markSent, markSkipped } = require('./_lib/survey-requests');

// Scheduled hourly (netlify.toml). Sends the satisfaction-survey link to customers
// whose invoice went out ~24h ago, only between 09:00 and 20:00 Israel time.
function israelHour() {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jerusalem' }).format(new Date()));
}

exports.handler = async () => {
  const hour = israelHour();
  if (hour < 9 || hour >= 20) return { statusCode: 200, body: 'outside sending hours' };
  if (!(await isEnabled('whatsapp_customers')) || !(await isEnabled('whatsapp_survey'))) {
    return { statusCode: 200, body: 'switched off' };
  }

  let sent = 0;
  for (const r of await dueSurveys()) {
    if (await recentlySurveyed(r.phone, r.id) || (await isOnWhatsapp(r.phone)) === false) {
      await markSkipped(r.id);
      continue;
    }
    const ok = await notifyCustomerWhatsapp(r.phone, [
      `שלום ${r.name} 😊`,
      '',
      'תודה שבחרת בגבי המנעולן! נשמח לשמוע איך היה השירות, מילוי הסקר לוקח פחות מדקה:',
      `${SITE_URL}/pages/survey.html`,
      '',
      'תודה, UNLOCK מנעולנות 🔐',
    ].join('\n'), { label: r.name });
    if (ok) { await markSent(r.id); sent++; }
    // On failure the row stays unsent and is retried next hour.
  }
  return { statusCode: 200, body: `sent ${sent}` };
};
