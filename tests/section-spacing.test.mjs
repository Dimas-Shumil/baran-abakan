import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('единый вертикальный ритм главной страницы без полноэкранной афиши', async () => {
  const scss = await readFile(new URL('../site/styles/main.scss', import.meta.url), 'utf8');
  assert.match(scss, /--section-spacing:\s*100px/);
  assert.match(scss, /@media \(max-width: 1024px\)\s*\{\s*:root\s*\{\s*--section-spacing:\s*72px/);
  assert.match(scss, /@media \(max-width: 760px\)\s*\{\s*:root\s*\{\s*--section-spacing:\s*48px/);
  assert.match(scss, /\.about\s*\{[^}]*padding-top:\s*var\(--section-spacing\)/);
  assert.match(scss, /\.menu\s*\{[^}]*padding:\s*var\(--section-spacing\) var\(--menu-inset\) 0/);
  assert.match(scss, /\.events\[data-events-preview\]\s*\{[^}]*padding-top:\s*var\(--section-spacing\);\s*padding-bottom:\s*0/);
  assert.doesNotMatch(scss.match(/\.events\s*\{[^}]*\}/)?.[0] ?? '', /min-height/);
  assert.match(scss, /\.booking\s*\{[^}]*padding:\s*var\(--section-spacing\)/);
  assert.match(scss, /\.events__archive\s*\{[^}]*min-height:\s*100vh/);
});
