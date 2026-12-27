export function pickNearestEvent(events, now = Date.now()) {
  return events
    .filter(event => event.published === true && Number.isFinite(Date.parse(event.startAt)) && Date.parse(event.startAt) > now && (!event.visibleUntil || Date.parse(event.visibleUntil) > now))
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))[0] ?? null;
}

export function remainingTime(startAt, now = Date.now()) {
  const milliseconds = Date.parse(startAt) - now;
  const minutes = Number.isFinite(milliseconds) ? Math.max(0, Math.ceil(milliseconds / 60000)) : 0;
  return { days: Math.floor(minutes / 1440), hours: Math.floor(minutes % 1440 / 60), minutes: minutes % 60 };
}
