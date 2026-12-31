import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initPasswordVisibility } from '../site/scripts/admin/auth-login.js';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');

test('Password toggle keeps the same input value, changes icons, and masks on navigation', () => {
  const handlers = {}, attrs = {};
  const eye = { hidden: false, toggleAttribute(name, state) { this[name] = state; } };
  const eyeOff = { hidden: true, toggleAttribute(name, state) { this[name] = state; } };
  const input = { type: 'password', value: 'sample-password' };
  const toggle = {
    hidden: true,
    querySelector: selector => selector === '[data-password-eye]' ? eye : eyeOff,
    setAttribute: (name, value) => { attrs[name] = value; },
    addEventListener: (name, fn) => { handlers[name] = fn; }
  };
  initPasswordVisibility({ querySelector: selector => selector === '#login-password' ? input : toggle },
    { addEventListener: (name, fn) => { handlers[name] = fn; } });
  assert.equal(toggle.hidden, false);
  assert.equal(input.type, 'password');
  handlers.click();
  assert.equal(input.type, 'text');
  assert.equal(input.value, 'sample-password');
  assert.equal(eye.hidden, true);
  assert.equal(eyeOff.hidden, false);
  assert.equal(attrs['aria-label'], 'Скрыть пароль');
  handlers.click();
  assert.equal(input.type, 'password');
  assert.equal(eyeOff.hidden, true);
  handlers.click();
  handlers.pagehide();
  assert.equal(input.type, 'password');
  assert.equal(attrs['aria-label'], 'Показать пароль');
});

test('Mobile hero event packs title, countdown and a stretched link in one row', async () => {
  const css = await read('site/styles/main.scss');
  const compiled = await read('site/css/main.css');
  assert.match(css, /@media \(max-width: 800px\)[\s\S]*?\.hero-event\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) auto 16px;[^}]*min-height: 64px/);
  assert.match(css, /\.hero-event__details::after\s*\{[^}]*position: absolute;[^}]*inset: 0/);
  assert.match(compiled, /\.hero-event__title\s*\{[^}]*-webkit-line-clamp: 2/);
  for (const page of ['public/index.html', 'public/en/index.html']) {
    const html = await read(page);
    assert.match(html, /class="hero-event__eyebrow-compact"/);
    assert.match(html, /class="hero-event__details" href="#events"/);
    for (const unit of ['days', 'hours', 'minutes']) assert.match(html, new RegExp('data-' + unit));
  }
});
