import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('одиночные выпадающие списки имеют общую стрелку с отступом справа', async () => {
  const base = await readFile(new URL('../site/styles/base/_base.scss', import.meta.url), 'utf8');
  assert.match(base, /select:not\(\[multiple\]\):not\(\[size\]\)/);
  assert.match(base, /appearance:\s*none/);
  assert.match(base, /padding-right:\s*36px/);
  assert.match(base, /background-position:\s*right 12px center/);
  const main = await readFile(new URL('../site/styles/main.scss', import.meta.url), 'utf8');
  const booking = main.match(/\.booking__quick select\s*\{[^}]*\}/)?.[0];
  assert.ok(booking);
  assert.doesNotMatch(booking, /\bbackground:/);
  assert.match(booking, /padding:\s*7px 36px 7px 7px/);
});
