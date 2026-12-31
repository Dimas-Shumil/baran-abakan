import { pickNearestEvent, remainingTime } from '../modules/countdown.js';

export async function initHeroEvent(root, { fetchEvents, locale }) {
  if (!root) return;
  const heading = root.querySelector('[data-event-title]');
  const fields = ['days', 'hours', 'minutes'].map(unit => root.querySelector(`[data-${unit}]`));
  let events = [];
  let loading = false;
  let disposed = false;
  const update = () => {
    const event = pickNearestEvent(events);
    root.hidden = !event;
    if (!event) return;
    heading.textContent = event.title?.[locale] ?? event.title?.ru ?? '';
    const link = root.querySelector('.hero-event__details');
    if (link) {
      link.href = event.slug ? (locale === 'en' ? '/en/events/' : '/events/') + encodeURIComponent(event.slug) : '#events';
      link.setAttribute('aria-label', (locale === 'en' ? 'Learn more: ' : 'Подробнее: ') + heading.textContent);
    }
    const values = remainingTime(event.startAt);
    const unitLabels = locale === 'en' ? ['days', 'hours', 'minutes'] : ['дней', 'часов', 'минут'];
    root.querySelector('[role=timer]').setAttribute('aria-label', [values.days, values.hours, values.minutes].map((value, i) => value + ' ' + unitLabels[i]).join(', '));
    [values.days, values.hours, values.minutes].forEach((value, i) => {
      fields[i].textContent = String(value).padStart(2, '0');
    });
  };
  const refresh = async () => {
    if (loading || disposed) return;
    loading = true;
    try {
      const result = await fetchEvents();
      events = Array.isArray(result) ? result : [];
    } catch { events = []; }
    finally { loading = false; if (!disposed) update(); }
  };
  await refresh();
  const interval = window.setInterval(update, 1000);
  const poll = window.setInterval(refresh, 60000);
  window.addEventListener('pagehide', event => {
    if (!event.persisted) {
      disposed = true;
      window.clearInterval(interval);
      window.clearInterval(poll);
    }
  });
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
}
