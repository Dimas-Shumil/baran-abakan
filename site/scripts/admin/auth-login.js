export function initPasswordVisibility(root, lifecycle = globalThis) {
  const input = root.querySelector('#login-password');
  const toggle = root.querySelector('[data-password-toggle]');
  if (!input || !toggle) return;
  const eye = toggle.querySelector('[data-password-eye]');
  const eyeOff = toggle.querySelector('[data-password-eye-off]');
  if (!eye || !eyeOff) return;
  const setVisible = visible => {
    input.type = visible ? 'text' : 'password';
    toggle.setAttribute('aria-label', visible ? 'Скрыть пароль' : 'Показать пароль');
    eye.toggleAttribute('hidden', visible);
    eyeOff.toggleAttribute('hidden', !visible);
  };
  setVisible(false);
  toggle.hidden = false;
  toggle.addEventListener('click', () => setVisible(input.type === 'password'));
  lifecycle.addEventListener('pagehide', () => setVisible(false));
}

if (typeof document !== 'undefined') initPasswordVisibility(document);
