export function upcomingEvents(events, now = Date.now()) {
  return events.filter(event => event.published === true && Number.isFinite(Date.parse(event.startAt)) && Date.parse(event.startAt) > now)
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
}

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

function eventCard(event, locale, archive) {
  const article = el('article','event-card');
  if (archive) article.id = event.slug;
  const body = el(archive ? 'div' : 'a','event-card__link');
  if (!archive) body.href = (locale === 'en' ? '/en/events' : '/events') + '#' + encodeURIComponent(event.slug);
  const visual = el('div','event-card__visual');
  const img = el('img');
  // Do not accept arbitrary external image sources from event data.
  if (/^\/site\/img\/[a-z0-9-]+\.webp$/.test(event.image || '')) img.src = event.image;
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  visual.append(img);
  const copy = el('div','event-card__copy');
  const h = el('h3','event-card__title',event.title?.[locale] || event.title?.ru || '');
  const date = el('time','event-card__date',new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-GB',{day:'numeric', month:'long', timeZone:'Asia/Krasnoyarsk'}).format(new Date(event.startAt)));
  date.dateTime = event.startAt;
  const desc = el('p','event-card__description',event.description?.[locale] || '');
  copy.append(date,h,desc);
  body.append(visual,copy);
  article.append(body);
  return article;
}

export async function initEvents(root, {fetchEvents, locale, archive = false}) {
  if (!root) return;
  const grid = root.querySelector('[data-events-grid]');
  const empty = root.querySelector('[data-events-empty]');
  try {
    const data = await fetchEvents();
    if (!Array.isArray(data)) throw new TypeError('Expected event array');
    const events = upcomingEvents(data);
    grid.replaceChildren(...(archive ? events : events.slice(0,3)).map(event => eventCard(event,locale,archive)));
    empty.hidden = events.length !== 0;
    grid.hidden = !events.length;
    if (archive && location.hash) {
      const id = decodeURIComponent(location.hash.slice(1));
      document.getElementById(id)?.scrollIntoView();
    }
  } catch {
    empty.textContent = locale === 'en' ? 'Events are temporarily unavailable.' : 'Афиша временно недоступна.';
    empty.hidden = false;
    grid.hidden = true;
  }
}
