import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const file = (path) => readFile(new URL('../' + path, import.meta.url));

test('локальный шрифт заголовков и прежние шрифты интерфейса', async () => {
  const fonts = await file('site/styles/base/_fonts.scss');
  const variables = await file('site/styles/base/_variables.scss');
  const styles = await file('site/styles/main.scss');
  const font = await file('site/fonts/oswald-bold.woff2');
  assert.equal(font.subarray(0, 4).toString(), 'wOF2');
  assert.match(fonts.toString(), /font-family: "Oswald"/);
  assert.match(variables.toString(), /--font-heading: ["']Oswald["']/);
  assert.match(variables.toString(), /--font-ui: ["']Manrope["']/);
  for (const selector of [
    'hero__title',
    'about__title',
    'menu__title',
    'events__title',
    'booking__title',
    'event-card__title',
    'menu__card-title',
  ]) {
    assert.match(
      styles.toString(),
      new RegExp(
        '\\.' + selector + '\\s*\\{[^}]*font: 700[^;]*var\\(--font-heading\\)',
      ),
    );
  }
});

test('универсальные списки сохраняют нативное поле и событие change', async () => {
  const js = (await file('site/scripts/modules/select-field.js')).toString();
  const entry = (await file('site/scripts/main.js')).toString();
  assert.match(entry, /initSelectFields\(\)/);
  assert.match(js, /select\.selectedIndex = index/);
  assert.match(js, /select\.dispatchEvent\(new Event\('change'/);
  assert.match(js, /MutationObserver/);
  assert.match(js, /role', 'listbox'/);
  assert.match(js, /aria-activedescendant/);
  assert.match(js, /key === 'Escape'/);
});
