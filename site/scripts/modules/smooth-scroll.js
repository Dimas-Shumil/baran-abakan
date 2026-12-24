// Local Lenis, only for fine-pointer desktop input. Touch, zoom and keyboard
// navigation remain native; motion preferences are respected at runtime.
export function initSmoothScroll() {
  const media = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  let instance = null;
  let pending = null;

  function sync() {
    if (!media.matches) {
      instance?.destroy();
      instance = null;
      return;
    }
    if (instance || pending) return;
    pending = import('../vendor/lenis-1.3.32.js').then(({default: Lenis}) => {
      if (!media.matches) return;
      instance = new Lenis({
        autoRaf: true,
        lerp: 0.085,
        smoothWheel: true,
        syncTouch: false,
        respectReducedMotion: true,
        anchors: false,
        stopInertiaOnNavigate: true,
        virtualScroll: ({event, deltaX, deltaY}) =>
          !document.documentElement.classList.contains('menu-open') &&
          !event.ctrlKey && !event.shiftKey && Math.abs(deltaY) >= Math.abs(deltaX),
        prevent: node => node instanceof Element && node.matches('textarea,select,[contenteditable="true"],[data-native-scroll]')
      });
    }).catch(() => {
      // Native browser scrolling remains available if enhancement cannot load.
    }).finally(() => { pending = null; });
  }

  // Native anchors retain hash/history and activate draft :target sections.
  // Stop residual wheel motion before native interactions.
  const reset = () => instance?.reset();
  document.addEventListener('pointerdown', reset, {passive:true});
  document.addEventListener('keydown', event => {
    if (['Tab','ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)) reset();
  });
  document.addEventListener('click', event => {
    if (event.target.closest('a[href^="#"]')) reset();
  });
  window.addEventListener('hashchange', reset);
  if (media.addEventListener) media.addEventListener('change', sync);
  else if (media.addListener) media.addListener(sync);
  sync();
}
