import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { shouldShowFloatingActions, initFloatingActions } from '../site/scripts/modules/floating-actions.js';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');

test('Плавающие действия скрываются на Hero, в бронировании и открытом меню', () => {
  const show = (heroBottom, bookingTop, bookingBottom, menu = false) =>
    shouldShowFloatingActions({bottom:heroBottom}, {top:bookingTop,bottom:bookingBottom}, 800, menu);
  assert.equal(show(1, 2000, 3000), false);
  assert.equal(show(0, 2000, 3000), true);
  assert.equal(show(-500, 800, 2000), true);
  assert.equal(show(-500, 799, 2000), false);
  assert.equal(show(-1500, -50, 900), false);
  assert.equal(show(-2500, -900, 1), false);
  assert.equal(show(-2500, -900, 0), true);
  assert.equal(show(-500, 900, 1800, true), false);
});

test('Scroll, resize, открытие меню и возврат обновляют доступность кнопок', t => {
  const prev = {window:globalThis.window, requestAnimationFrame:globalThis.requestAnimationFrame, MutationObserver:globalThis.MutationObserver};
  t.after(() => {for (const [k,v] of Object.entries(prev)) {if (v === undefined) delete globalThis[k]; else globalThis[k]=v;}});
  let heroBottom=800, bookingTop=1800, bookingBottom=2700, callback, menuChange;
  const listeners={};
  globalThis.window={innerHeight:800,addEventListener(k,f){listeners[k]=f;}};
  globalThis.requestAnimationFrame=f=>{callback=f;return 1;};
  globalThis.MutationObserver=class {constructor(f){menuChange=f;} observe(){}};
  const group={dataset:{visible:'false'},inert:true,attrs:{'aria-hidden':'true'},setAttribute(k,v){this.attrs[k]=v;}};
  const hero={getBoundingClientRect:()=>({bottom:heroBottom})};
  const booking={getBoundingClientRect:()=>({top:bookingTop,bottom:bookingBottom})};
  const header={dataset:{menuOpen:'false'}};
  initFloatingActions(group,hero,booking,header);
  assert.equal(group.inert,true);
  heroBottom=0; listeners.scroll(); callback();
  assert.equal(group.dataset.visible,'true');
  assert.equal(group.inert,false);
  assert.equal(group.attrs['aria-hidden'],'false');
  header.dataset.menuOpen='true'; menuChange(); callback();
  assert.equal(group.inert,true);
  header.dataset.menuOpen='false'; menuChange(); callback();
  assert.equal(group.inert,false);
  bookingTop=700; listeners.resize(); callback();
  assert.equal(group.inert,true);
  bookingTop=-900; bookingBottom=0; listeners.scroll(); callback();
  assert.equal(group.inert,false);
  heroBottom=10; listeners.scroll(); callback();
  assert.equal(group.inert,true);
});

for (const file of ['public/index.html','public/en/index.html']) {
  test(file + ': две плавающие иконки без видимого текста', async () => {
    const html = await read(file);
    const group = html.match(/<div class="floating-actions"[\s\S]*?<\/div>/)?.[0];
    assert.ok(group);
    assert.match(group, /data-visible="false"[^>]*aria-hidden="true" inert/);
    const links=[...group.matchAll(/<a ([^>]+)>\s*(<svg[\s\S]*?<\/svg>)\s*<\/a>/g)];
    assert.equal(links.length,2);
    assert.match(links[0][1], /href="tel:\+73902222555"/);
    assert.match(links[1][1], /href="#booking"/);
    for(const link of links) assert.match(link[1], /aria-label="[^"]+"/);
  });
}

test('Сборка: 12px между кнопками, одно колоночное меню, одинаковые линии бургера', async () => {
  const css = await read('site/css/main.css');
  assert.match(css, /\.hero__actions\s*\{[^}]*gap:\s*12px/);
  assert.match(css, /\.hero__actions\s*\{[^}]*flex-direction:\s*column;[^}]*gap:\s*12px/);
  assert.match(css, /\.site-header__navigation ul\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.doesNotMatch(css, /\.site-header__navigation li:nth-child\([45]\)/);
  assert.match(css, /\.site-header__toggle span\s*\{[^}]*width:\s*24px;[^}]*height:\s*2px/);
  assert.match(css, /\.floating-actions\s*\{[^}]*position:\s*fixed;[^}]*gap:\s*12px/);
  assert.match(css, /\.floating-actions__button\s*\{[^}]*width:\s*52px;[^}]*height:\s*52px/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*floating-actions__button--booking::after\s*\{\s*animation:\s*none/);
});
