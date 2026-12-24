import { initEvents } from './components/events.js';
import { fetchDemoEvents } from './modules/demo-api.js';
import { initSmoothScroll } from './modules/smooth-scroll.js';
initSmoothScroll();
initEvents(document.querySelector('[data-events-archive]'), { fetchEvents: fetchDemoEvents, locale: document.documentElement.lang === 'en' ? 'en' : 'ru', archive: true });
