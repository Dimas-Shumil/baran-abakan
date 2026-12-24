// The repeated groups are decorative and hidden from assistive technology.
// Preserve a complete static gallery without JavaScript or with reduced motion.
export function initAboutMosaic(root) {
  const mosaic = root.querySelector('[data-photo-mosaic]');
  const button = mosaic?.querySelector('[data-photo-pause]');
  const tracks = [...(mosaic?.querySelectorAll('[data-photo-track]') || [])];
  if (!mosaic || !button || tracks.length !== 2) return;

  const media = window.matchMedia('(prefers-reduced-motion: no-preference)');
  let prepared = false;
  let preparing = false;
  let inView = false;
  let paused = false;

  function sync() {
    const ready = prepared && media.matches;
    mosaic.classList.toggle('is-motion-ready', ready);
    mosaic.classList.toggle('is-in-view', inView && !document.hidden);
    mosaic.classList.toggle('is-paused', paused);
    button.hidden = !ready;
    button.textContent = paused ? button.dataset.labelResume : button.dataset.labelPause;
  }
  async function prepare() {
    if (prepared || preparing || !media.matches || !inView) return;
    preparing = true;
    const originals = tracks.flatMap(track => [...track.querySelectorAll('img')]);
    // Load the five existing photographs before motion begins, so no blank cards
    // can enter the viewport at the seam.
    await Promise.all(originals.map(img => {
      img.loading = 'eager';
      return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
    }));
    tracks.forEach(track => {
      const copy = track.querySelector('[data-photo-group]').cloneNode(true);
      copy.removeAttribute('data-photo-group');
      copy.setAttribute('data-photo-copy', '');
      copy.setAttribute('aria-hidden', 'true');
      copy.querySelectorAll('img').forEach(img => { img.alt = ''; img.loading = 'eager'; });
      track.append(copy);
    });
    prepared = true;
    preparing = false;
    sync();
  }
  button.addEventListener('click', () => { paused = !paused; sync(); });
  const updatePreference = () => { sync(); prepare(); };
  if (media.addEventListener) media.addEventListener('change', updatePreference);
  else if (media.addListener) media.addListener(updatePreference);
  document.addEventListener('visibilitychange', sync);
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      inView = entries[0].isIntersecting;
      sync();
      prepare();
    }, {rootMargin:'100px 0px'});
    observer.observe(mosaic);
  } else {
    inView = true;
    sync();
    prepare();
  }
}
