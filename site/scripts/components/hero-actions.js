export function initHeroActions(root) {
  const button = root?.querySelector('[data-menu-preview]');
  const notice = root?.querySelector('[data-menu-notice]');
  if (!button || !notice) return;
  button.addEventListener('click', () => {
    notice.hidden = false;
  });
}
