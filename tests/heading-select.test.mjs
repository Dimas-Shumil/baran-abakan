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

test('заголовки всех секций главной используют размер афиши на любом экране', async () => {
  const scss = (await file('site/styles/main.scss')).toString();
  const base = (await file('site/styles/base/_base.scss')).toString();
  const css = (await file('site/css/main.css')).toString();
  const min = (await file('site/css/main.min.css')).toString();
  assert.match(scss, /--section-title-size:\s*clamp\(3rem, 5\.7vw, 6\.7rem\)/);
  assert.match(scss, /@media \(max-width: 600px\)\s*\{\s*:root\s*\{\s*--section-title-size:\s*clamp\(2\.15rem, 8\.8vw, 4rem\)/);
  for (const selector of ['about__title', 'menu__title', 'events__title', 'booking__title', 'contacts__title']) {
    assert.match(scss, new RegExp('\\.' + selector + '\\s*\\{[^}]*font: 700 var\\(--section-title-size\\)/1\\.12 var\\(--font-heading\\)'));
    assert.doesNotMatch(scss, new RegExp('\\.' + selector + '\\s*\\{[^}]*font-size:'));
    for (const output of [css, min]) {
      assert.match(output, new RegExp('\\.' + selector + '\\s*\\{[^}]*font:\\s*700 var\\(--section-title-size\\)\\s*/\\s*1\\.12 var\\(--font-heading\\)'));
    }
  }
  assert.match(base, /\.draft-section h2\s*\{[^}]*font: 700 var\(--section-title-size, 2\.2rem\)/);
  assert.doesNotMatch(scss, /\.hero__title\s*\{[^}]*--section-title-size/);
});
