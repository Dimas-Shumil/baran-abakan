import { initSelectFields } from './modules/select-field.js';
import { initBooking } from './modules/booking.js';
import { initHeader } from './components/header.js';
import { initHeroEvent } from './components/hero-event.js';
import { initHeroVideo } from './components/hero-video.js';
import { fetchNearestEvent } from './modules/public-content.js';
import { initScrollPalette } from './modules/scroll-palette.js';
import { initAboutDisclosure } from './components/about.js';
import { initAboutMosaic } from './components/about-mosaic.js';
import { initSmoothScroll } from './modules/smooth-scroll.js';
import { initFloatingActions } from './modules/floating-actions.js';

initHeader(document.querySelector('[data-header]'));
initSmoothScroll();
const about = document.querySelector('[data-scroll-palette]');
if (about) {
  initScrollPalette(about);
  initAboutDisclosure(about);
  initAboutMosaic(about);
}

const hero = document.querySelector('#hero');
initHeroVideo(hero);
initHeroEvent(hero?.querySelector('[data-hero-event]'), {
  fetchEvents: () => fetchNearestEvent(document.documentElement.lang),
  locale: document.documentElement.lang === 'en' ? 'en' : 'ru'
});

const booking = document.querySelector('[data-booking]');
initBooking(booking, document.documentElement.lang);
initFloatingActions(document.querySelector('[data-floating-actions]'), hero, booking, document.querySelector('[data-header]'));

initSelectFields();
