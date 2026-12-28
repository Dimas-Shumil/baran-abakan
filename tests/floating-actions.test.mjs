import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { shouldShowFloatingActions, initFloatingActions } from '../site/scripts/modules/floating-actions.js';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');

test('Появление при начале прокрутки Hero и скрытие с бронирования до конца страницы', () => {
  const show = (heroTop, bookingTop, bookingBottom, menu = false) =>
    shouldShowFloatingActions({top:heroTop}, {top:bookingTop,bottom:bookingBottom}, 800, menu);
  assert.equal(show(0, 3000, 4100), false);
  assert.equal(show(-15, 2985, 4085), false);
  assert.equal(show(-16, 2984, 4084), true);
  assert.equal(show(-40, 2960, 4060), true);
  assert.equal(show(-900, 2100, 3200), true);
  assert.equal(show(-1600, 1400, 2500), true);
  assert.equal(show(-2200, 800, 1900), true);
  assert.equal(show(-2201, 799, 1899), false);
  assert.equal(show(-3100, -100, 1000), false);
  assert.equal(show(-4099, -1099, 1), false);
  assert.equal(show(-4100, -1100, 0), false);
  assert.equal(show(-5000, -2000, -900), false);
  assert.equal(show(-100, 2900, 4000, true), false);
});

test('Scroll, resize, открытие меню и возврат обновляют доступность кнопок', t => {
  const prev = {window:globalThis.window, requestAnimationFrame:globalThis.requestAnimationFrame, MutationObserver:globalThis.MutationObserver};
  t.after(() => {for (const [k,v] of Object.entries(prev)) {if (v === undefined) delete globalThis[k]; else globalThis[k]=v;}});
  let heroTop=0, bookingTop=1800, bookingBottom=2700, callback, menuChange;
  const listeners={};
  globalThis.window={innerHeight:800,addEventListener(k,f){listeners[k]=f;}};
  globalThis.requestAnimationFrame=f=>{callback=f;return 1;};
  globalThis.MutationObserver=class {constructor(f){menuChange=f;} observe(){}};
  const group={dataset:{visible:'false'},inert:true,attrs:{'aria-hidden':'true'},setAttribute(k,v){this.attrs[k]=v;}};
  const hero={getBoundingClientRect:()=>({top:heroTop})};
  const booking={getBoundingClientRect:()=>({top:bookingTop,bottom:bookingBottom})};
  const header={dataset:{menuOpen:'false'}};
  initFloatingActions(group,hero,booking,header);
  assert.equal(group.inert,true);
  heroTop=-16; listeners.scroll(); callback();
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
  assert.equal(group.inert,true);
  bookingTop=800; bookingBottom=1900; listeners.scroll(); callback();
  assert.equal(group.inert,false);
  heroTop=0; listeners.scroll(); callback();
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
  assert.match(css, /\.floating-actions\s*\{[^}]*position:\s*fixed;[^}]*flex-direction:\s*column;[^}]*gap:\s*12px/);
  assert.match(css, /\.floating-actions__button\s*\{[^}]*width:\s*52px;[^}]*height:\s*52px/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*floating-actions__button--booking::after\s*\{\s*animation:\s*none/);
});
