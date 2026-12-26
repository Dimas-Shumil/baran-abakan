import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const load = file => readFile(new URL('../' + file, import.meta.url));
const slugs = ['kitchen', 'bar', 'wine', 'cocktails'];

for (const file of ['public/index.html', 'public/en/index.html']) {
  test(file + ': меню доступно из хедера и Hero, четыре карточки-ссылки', async () => {
    const html = (await load(file)).toString();
    const menu = html.match(/<section class="menu" id="menu"[\s\S]*?<\/section>/)?.[0];
    assert.ok(menu);
    assert.match(html, /<nav\b[\s\S]*?href="#menu"[\s\S]*?<\/nav>/);
    assert.match(html, /<a href="#menu" class="button button--outline">/);
    assert.doesNotMatch(html, /data-menu-preview|data-menu-notice/);
    assert.equal((menu.match(/class="menu__card"/g) || []).length, 4);
    assert.match(menu, /data-lenis-prevent-horizontal/);
    assert.doesNotMatch(menu, /<button\b|Открыть PDF|Open PDF/);
    for (const slug of slugs) {
      assert.ok(menu.includes('href="/site/menu/' + slug + '.pdf" target="_blank" rel="noopener"'));
      assert.ok(menu.includes('/site/img/menu-' + slug + '.webp'));
    }
  });
}

test('четыре изображения WebP и четыре демонстрационных PDF существуют', async () => {
  for (const slug of slugs) {
    const image = await load('site/img/menu-' + slug + '.webp');
    const pdf = await load('site/menu/' + slug + '.pdf');
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
    assert.equal(pdf.toString('ascii', 0, 4), '%PDF');
  }
});

test('закреплённый хедер и нативный горизонтальный свайп меню присутствуют в исходных стилях', async () => {
  const header = (await load('site/styles/components/_header.scss')).toString();
  const main = (await load('site/styles/main.scss')).toString();
  assert.match(header, /\.site-header\s*\{\s*position:\s*fixed/);
  assert.match(main, /\.menu__track\s*\{[^}]*scroll-snap-type:\s*x mandatory/);
  assert.match(main, /grid-auto-columns:\s*85%/);
});
