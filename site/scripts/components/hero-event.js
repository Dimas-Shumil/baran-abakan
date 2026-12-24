import { pickNearestEvent, remainingTime } from '../modules/countdown.js';

export async function initHeroEvent(root, { fetchEvents, locale }) {
  if (!root) return;
  const heading = root.querySelector('[data-event-title]');
  const fields = ['days', 'hours', 'minutes'].map(unit => root.querySelector(`[data-${unit}]`));
  let events;
  try {
    events = await fetchEvents();
    if (!Array.isArray(events)) throw new TypeError('Expected event array');
  } catch {
    root.hidden = true;
    return;
  }
  const update = () => {
    const event = pickNearestEvent(events);
    root.hidden = !event;
    if (!event) return;
    heading.textContent = event.title?.[locale] ?? event.title?.ru ?? '';
    const values = remainingTime(event.startAt);
    const unitLabels = locale === 'en' ? ['days', 'hours', 'minutes'] : ['дней', 'часов', 'минут'];
    root.querySelector('[role=timer]').setAttribute('aria-label', [values.days, values.hours, values.minutes].map((value, i) => value + ' ' + unitLabels[i]).join(', '));
    [values.days, values.hours, values.minutes].forEach((value, i) => {
      fields[i].textContent = String(value).padStart(2, '0');
    });
  };
  update();
  const interval = window.setInterval(update, 1000);
  window.addEventListener('pagehide', event => {
    if (!event.persisted) window.clearInterval(interval);
  }, { once: true });
}
