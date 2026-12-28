// Показываем быстрые действия от начала прокрутки Hero до появления бронирования.
const HERO_REVEAL_OFFSET = 16;
export function shouldShowFloatingActions(hero, booking, viewportHeight, menuOpen) {
  return !menuOpen && hero.top <= -HERO_REVEAL_OFFSET &&
    booking.top >= viewportHeight;
}

export function initFloatingActions(group, hero, booking, header) {
  if (!group || !hero || !booking) return;
  let frame = null;
  let visible = false;

  function update() {
    frame = null;
    const next = shouldShowFloatingActions(
      hero.getBoundingClientRect(),
      booking.getBoundingClientRect(),
      window.innerHeight,
      header?.dataset.menuOpen === 'true'
    );
    if (visible === next) return;
    visible = next;
    group.dataset.visible = String(visible);
    group.inert = !visible;
    group.setAttribute('aria-hidden', String(!visible));
  }

  function schedule() {
    if (frame === null) frame = requestAnimationFrame(update);
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('pageshow', schedule);
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(schedule);
    observer.observe(hero);
    observer.observe(booking);
    if (group.parentElement) observer.observe(group.parentElement);
  }
  if (header && typeof MutationObserver !== 'undefined') {
    new MutationObserver(schedule).observe(header, {
      attributes: true, attributeFilter: ['data-menu-open']
    });
  }
  update();
}
