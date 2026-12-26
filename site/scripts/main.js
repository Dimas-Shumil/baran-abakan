import { initSelectFields } from './modules/select-field.js';
import { initBooking } from './modules/booking.js';
import { initHeader } from './components/header.js';
import { initHeroEvent } from './components/hero-event.js';
import { fetchDemoEvents } from './modules/demo-api.js';
import { initEvents } from './components/events.js';
import { initScrollPalette } from './modules/scroll-palette.js';
import { initAboutDisclosure } from './components/about.js';
import { initAboutMosaic } from './components/about-mosaic.js';
import { initSmoothScroll } from './modules/smooth-scroll.js';

initHeader(document.querySelector('[data-header]'));
initSmoothScroll();
const about = document.querySelector('[data-scroll-palette]');
if (about) {
  initScrollPalette(about);
  initAboutDisclosure(about);
  initAboutMosaic(about);
}

const hero = document.querySelector('#hero');
initHeroEvent(hero?.querySelector('[data-hero-event]'), {
  fetchEvents: fetchDemoEvents,
  locale: document.documentElement.lang === 'en' ? 'en' : 'ru'
});

initEvents(document.querySelector('[data-events-preview]'), {
  fetchEvents: fetchDemoEvents,
  locale: document.documentElement.lang === 'en' ? 'en' : 'ru'
});

initBooking(document.querySelector('[data-booking]'), document.documentElement.lang);

initSelectFields();
