// Таймер получает только ближайшее опубликованное мероприятие из публичного API.
export async function fetchNearestEvent(language, fetcher = fetch) {
  const locale = language === 'en' ? 'en' : 'ru';
  const response = await fetcher('/api/v1/events/nearest?locale=' + locale, { cache: 'no-store' });
  if (!response.ok) throw new Error('Public content unavailable');
  const { data } = await response.json();
  if (!data) return [];
  if (data.type !== 'EVENT' || typeof data.slug !== 'string' ||
      !Number.isFinite(Date.parse(data.eventStartsAt))) throw new Error('Invalid event');
  return [{ published: true, startAt: data.eventStartsAt, visibleUntil: data.visibleUntil,
    slug: data.slug, title: { [locale]: data.title } }];
}
