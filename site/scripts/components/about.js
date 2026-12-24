// Progressive disclosure on all screens. Without JS the complete text stays visible.
export function initAboutDisclosure(root) {
  const button = root.querySelector('[data-about-toggle]');
  const panel = root.querySelector('[data-about-details]');
  if (!button || !panel) return;
  let expanded = false;

  function sync() {
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded ? button.dataset.labelClose : button.dataset.labelOpen;
    panel.setAttribute('aria-hidden', String(!expanded));
    panel.classList.toggle('is-collapsed', !expanded);
  }

  button.addEventListener('click', () => {
    expanded = !expanded;
    sync();
  });

  // Sync before enabling CSS transitions to avoid an initial collapse animation.
  sync();
  button.hidden = false;
  root.classList.add('about--disclosure-ready');
}
