// Rewrites server-rendered UTC times in the viewer's time zone. Without this
// script the page still shows correct UTC times.
(() => {
  const formats = {
    full: { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' },
    short: { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  };
  try {
    for (const el of document.querySelectorAll('time[data-local]')) {
      const date = new Date(el.dateTime);
      if (Number.isNaN(date.getTime())) continue;
      el.title = el.textContent;
      el.textContent = new Intl.DateTimeFormat(undefined, formats[el.dataset.local] || formats.full).format(date);
    }
    const zone = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName');
    for (const el of document.querySelectorAll('[data-tz-note]')) el.textContent = `Times in your local time${zone ? ' (' + zone.value + ')' : ''}.`;
    for (const box of document.querySelectorAll('[data-scroll-now]')) {
      const now = box.querySelector('.pw-now');
      if (now && box.scrollWidth > box.clientWidth) box.scrollLeft = Math.max(0, now.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft - box.clientWidth / 2);
    }
  } catch (_) { /* Keep the UTC text. */ }
})();
