// Демонстрационные данные до подключения API.
export async function fetchDemoEvents() {
  const response = await fetch('/demo-data/events.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('Demo events unavailable');
  return response.json();
}
