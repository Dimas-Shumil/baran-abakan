// Фотография имеет приоритет. Видео — улучшение, а не обязательный ресурс.
const START_TIMEOUT_MS = 4500;
// Более высокий запас пропускной способности для качественного WebM.
const MIN_DOWNLINK_MBPS = 3.5;

export function allowsHeroVideo({ connection, reducedMotion, reducedData, online = true, local = false } = {}) {
  if (!online || reducedMotion || reducedData || connection?.saveData) return false;
  // На loopback скорость внешней сети не влияет на загрузку локального файла.
  if (local) return true;
  if (connection?.effectiveType && connection.effectiveType !== '4g') return false;
  if (typeof connection?.downlink === 'number' && connection.downlink < MIN_DOWNLINK_MBPS) return false;
  if (typeof connection?.rtt === 'number' && connection.rtt > 450) return false;
  return true;
}

export function initHeroVideo(hero, { win = window, doc = document, nav = navigator } = {}) {
  const video = hero?.querySelector('[data-hero-video]');
  const control = hero?.querySelector('[data-hero-video-toggle]');
  if (!video || !control || !video.canPlayType?.('video/webm; codecs="vp9"')) return;

  const motion = win.matchMedia('(prefers-reduced-motion: reduce)');
  const data = win.matchMedia('(prefers-reduced-data: reduce)');
  const mobile = win.matchMedia('(max-width: 767px), (max-width: 1023px) and (orientation: portrait)');
  const connection = nav.connection || nav.mozConnection || nav.webkitConnection;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(win.location?.hostname);
  let pageReady = false, failed = false, source = '', active = false;
  let userPaused = false, timer = null, generation = 0, presented = false;

  function photo() { hero.dataset.heroVideoState = 'photo'; }
  function clearDeadline() {
    if (timer !== null) win.clearTimeout(timer);
    timer = null;
  }
  function updateControl() {
    control.dataset.paused = String(userPaused);
    control.setAttribute('aria-label', userPaused ? control.dataset.labelPlay : control.dataset.labelPause);
    control.hidden = !presented;
  }
  function stop({ freeze = false, release = false } = {}) {
    active = false;
    generation++;
    clearDeadline();
    video.pause();
    if (!freeze) photo();
    if (release && source) {
      source = '';
      video.removeAttribute('src');
      video.preload = 'none';
      video.load();
      presented = false;
      updateControl();
    }
  }
  function fail() {
    failed = true;
    stop({ release: true });
  }
  function deadline() {
    if (timer === null) timer = win.setTimeout(() => {
      timer = null;
      if (active) fail();
    }, START_TIMEOUT_MS);
  }
  function inView() {
    const rect = hero.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < win.innerHeight;
  }
  function sync() {
    if (!pageReady || failed) return;
    if (!allowsHeroVideo({
      connection, reducedMotion: motion.matches, reducedData: data.matches, online: nav.onLine !== false, local
    })) {
      stop({ release: true });
      return;
    }
    if (doc.hidden || !inView() || doc.documentElement.classList.contains('menu-open')) {
      if (active) stop();
      return;
    }
    if (userPaused || active) return;
    if (!source) {
      source = mobile.matches ? video.dataset.srcMobile : video.dataset.srcDesktop;
      if (!source) return;
      video.muted = true;
      video.defaultMuted = true;
      video.preload = 'auto';
      video.src = source;
    }
    active = true;
    const token = ++generation;
    deadline();
    try {
      Promise.resolve(video.play()).catch(() => {
        if (active && generation === token) fail();
      });
    } catch { fail(); }
  }
  function showFrame() {
    const token = generation;
    const reveal = () => {
      if (!active || generation !== token || video.paused || video.readyState < 2) return;
      clearDeadline();
      hero.dataset.heroVideoState = 'playing';
      presented = true;
      updateControl();
    };
    // Не перекрываем фотографию до первого реально отрисованного кадра.
    if (typeof video.requestVideoFrameCallback === 'function') video.requestVideoFrameCallback(reveal);
    else win.requestAnimationFrame(reveal);
  }

  video.addEventListener('playing', showFrame);
  video.addEventListener('waiting', () => { if (active) { photo(); deadline(); } });
  video.addEventListener('error', () => { if (source) fail(); });
  video.addEventListener('pause', () => {
    // Если браузер остановил autoplay сам, оставляем безопасный статичный Hero.
    if (active && video.paused) {
      if (doc.hidden || !inView() || doc.documentElement.classList.contains('menu-open')) stop();
      else fail();
    }
  });
  control.addEventListener('click', () => {
    userPaused = !userPaused;
    if (userPaused) stop({ freeze: true });
    else sync();
    updateControl();
  });
  doc.addEventListener('visibilitychange', sync);
  win.addEventListener('online', sync);
  win.addEventListener('offline', sync);
  win.addEventListener('pageshow', sync);
  for (const media of [motion, data]) {
    if (media.addEventListener) media.addEventListener('change', sync);
    else media.addListener?.(sync);
  }
  connection?.addEventListener?.('change', sync);
  if (win.IntersectionObserver) new win.IntersectionObserver(sync).observe(hero);
  else {
    win.addEventListener('scroll', sync, { passive: true });
    win.addEventListener('resize', sync, { passive: true });
  }
  if (win.MutationObserver) new win.MutationObserver(sync).observe(doc.documentElement, {
    attributes: true, attributeFilter: ['class']
  });
  function afterLoad() {
    // Даем первому экрану отрисоваться прежде, чем запросить видео.
    win.setTimeout(() => { pageReady = true; sync(); }, 180);
  }
  if (doc.readyState === 'complete') afterLoad();
  else win.addEventListener('load', afterLoad, { once: true });
}
