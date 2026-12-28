import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initHeader } from '../site/scripts/components/header.js';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');

for (const [file, label] of [['public/index.html','Забронировать стол'], ['public/en/index.html','Book a table']]) {
  test(file + ': семь ссылок и локализованная кнопка в мобильном меню', async () => {
    const html = await read(file);
    const nav = html.match(/<nav class="site-header__navigation"[\s\S]*?<\/nav>/)?.[0];
    assert.ok(nav);
    assert.match(nav, /data-header-nav data-native-scroll/);
    assert.equal((nav.match(/<li>/g) || []).length, 7);
    assert.ok(nav.includes('class="button button--primary site-header__menu-booking" href="#booking">' + label + '</a>'));
    assert.match(html, /aria-controls="header-navigation"/);
    assert.equal((html.match(/class="button button--primary site-header__booking"/g) || []).length, 1);
  });
}

test('Меню не меняет систему координат при открытии; орнамент и CTA входят в сборку', async () => {
  const css = await read('site/css/main.css');
  assert.match(css, /\.site-header__bar\s*\{[^}]*backdrop-filter:\s*none;[^}]*\}/);
  assert.match(css, /\.site-header__bar::before\s*\{[^}]*backdrop-filter:\s*blur\(18px\)/);
  assert.match(css, /\.site-header__navigation\s*\{\s*position:\s*fixed;[^}]*inset:\s*0;[^}]*height:\s*100dvh;/);
  assert.doesNotMatch(css, /\.site-header\[data-menu-open=true\]\s+\.site-header__bar\s*\{/);
  assert.match(css, /\.site-header__navigation\s+\.site-header__menu-booking\s*\{\s*display:\s*none;/);
  assert.match(css, /scrollbar-gutter:\s*stable/);
  const image = await readFile(new URL('../site/img/mobile-menu-ornament.webp', import.meta.url));
  assert.equal(image.toString('ascii', 8, 12), 'WEBP');
  assert.match(await read('site/css/main.min.css'), /mobile-menu-ornament\.webp/);
});

test('Открытие, Escape, переход по ссылке и смена размера восстанавливают состояние', t => {
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  t.after(() => {
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
  });
  const listeners = {}, toggleListeners = {}, headerListeners = {}, mediaListeners = {};
  const toggles = new Map(), main = {}, footer = {}, nav = {scrollTop: 91};
  const toggle = {dataset:{labelOpen:'Open',labelClose:'Close'}, attrs:{},
    setAttribute(key,value){this.attrs[key]=value;}, addEventListener(key,fn){toggleListeners[key]=fn;}, focus(){this.focused=true;}};
  const media = {matches:true,addEventListener(key,fn){mediaListeners[key]=fn;}};
  const classList = {toggle(key,value){toggles.set(key,value);}};
  globalThis.window = {matchMedia:()=>media};
  globalThis.document = {documentElement:{classList},body:{classList},querySelectorAll:()=>[main,footer],
    addEventListener(key,fn){listeners[key]=fn;},getElementById:()=>null};
  const header = {dataset:{},querySelector(selector){return selector==='[data-header-toggle]'?toggle:nav;},
    addEventListener(key,fn){headerListeners[key]=fn;}};
  initHeader(header);
  assert.equal(nav.inert,true);
  toggleListeners.click();
  assert.equal(header.dataset.menuOpen,'true');
  assert.equal(toggle.attrs['aria-expanded'],'true');
  assert.equal(nav.inert,false);
  assert.equal(nav.scrollTop,0);
  assert.equal(main.inert,true);
  assert.equal(footer.inert,true);
  assert.equal(toggles.get('menu-open'),true);
  listeners.keydown({key:'Escape',preventDefault(){}});
  assert.equal(toggle.focused,true);
  assert.equal(main.inert,false);
  assert.equal(nav.inert,true);
  toggleListeners.click();
  headerListeners.click({target:{closest:()=>({getAttribute:()=> '#booking'})}});
  assert.equal(header.dataset.menuOpen,'false');
  toggleListeners.click();
  media.matches=false;
  mediaListeners.change();
  assert.equal(header.dataset.menuOpen,'false');
  assert.equal(nav.inert,false);
  assert.equal(toggles.get('menu-open'),false);
});
