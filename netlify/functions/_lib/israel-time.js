// Netlify cron runs in UTC, but reports must go out at Israel clock times (DST
// shifts the UTC hour), so jobs are scheduled at both candidate UTC hours and check here.
function israelNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
  }).formatToParts(date).map((p) => [p.type, p.value]));
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { weekday: parts.weekday, day, hour: Number(parts.hour) % 24, ymd: `${parts.year}-${parts.month}-${parts.day}` };
}

function dmy(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit' })
    .formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}`;
}

module.exports = { israelNow, dmy };
