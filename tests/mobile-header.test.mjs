import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initHeader, initLanguageSwitch } from '../site/scripts/components/header.js';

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
    assert.match(html, /class="button button--primary site-header__booking" href="#booking"/);
    assert.match(nav, /href="tel:\+73902222555"/);
    assert.match(nav, /href="tel:\+73902288000"/);
  });
}

test('Меню не меняет систему координат при открытии; орнамент и CTA входят в сборку', async () => {
  const css = await read('site/css/main.css');
  assert.match(css, /\.site-header__bar\s*\{[^}]*backdrop-filter:\s*none;[^}]*\}/);
  assert.match(css, /\.site-header__bar::before\s*\{[^}]*backdrop-filter:\s*blur\(18px\)/);
  assert.match(css, /\.site-header__navigation\s*\{\s*position:\s*fixed;[^}]*inset:\s*0;[^}]*justify-self:\s*stretch;[^}]*width:\s*100%;[^}]*height:\s*100dvh;/);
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
  const header = {dataset:{},querySelector(selector){return selector==='[data-header-toggle]'?toggle:selector==='[data-header-nav]'?nav:null;},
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

for (const [file, language] of [['public/index.html','RU'], ['public/en/index.html','EN']]) {
  test(file + ': кнопка показывает текущий язык и сохраняет обе ссылки', async () => {
    const html = await read(file);
    assert.match(html, new RegExp('aria-controls="header-language-options" data-language-toggle>' + language + '</button>'));
    const panel = html.match(/<div class="site-header__language-options"[^>]*>[\s\S]*?<\/div>/)?.[0];
    assert.ok(panel);
    assert.match(panel, /href="\/" lang="ru" hreflang="ru"(?: aria-current="page")?>RU<\/a>/);
    assert.match(panel, /href="\/en\/" lang="en" hreflang="en"(?: aria-current="page")?>EN<\/a>/);
    assert.equal((panel.match(/aria-current="page"/g) || []).length, 1);
    assert.match(panel, new RegExp('aria-current="page">' + language + '</a>'));
  });
}

test('Среднее начертание и выпадающий язык включены в мобильную сборку', async () => {
  const css = await read('site/css/main.css');
  assert.match(css, /cormorant-garamond-medium\.woff2[^}]*font-weight:\s*500/);
  assert.match(css, /\.site-header__language-toggle\s*\{\s*display:\s*none;/);
  assert.match(css, /\.site-header__language-options\s*\{[^}]*position:\s*absolute;[^}]*top:\s*calc\(100% \+ 6px\)/);
  assert.match(css, /\.site-header__navigation a\s*\{[^}]*font-weight:\s*500;[^}]*font-size:\s*28px;/);
  const font = await readFile(new URL('../site/fonts/cormorant-garamond-medium.woff2', import.meta.url));
  assert.equal(font.toString('ascii', 0, 4), 'wOF2');
});

test('Dropdown: повторный клик, Escape, выбор активного языка, внешняя область и desktop', t => {
  const oldDocument = globalThis.document;
  t.after(() => { if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument; });
  const listeners = {}, triggerListeners = {}, panelListeners = {};
  const trigger = {attrs:{}, focused:false, setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,f){triggerListeners[k]=f;},focus(){this.focused=true;}};
  const current = {hasAttribute:k=>k==='aria-current'};
  const other = {hasAttribute:()=>false};
  const panel = {attrs:{}, contains(el){return el===current||el===other;},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];},addEventListener(k,f){panelListeners[k]=f;}};
  const switcher = {dataset:{},contains(el){return el===trigger||el===panel||panel.contains(el);},querySelector(sel){return sel==='[data-language-toggle]'?trigger:panel;}};
  globalThis.document = {addEventListener(k,f){listeners[k]=f;},activeElement:null};
  const media = {matches:true};
  const close = initLanguageSwitch({querySelector:()=>switcher},media);
  assert.equal(switcher.dataset.languageReady,'true');
  assert.equal(trigger.attrs['aria-expanded'],'false');
  assert.equal(panel.inert,true);
  triggerListeners.click();
  assert.equal(trigger.attrs['aria-expanded'],'true');
  assert.equal(panel.inert,false);
  assert.equal(panel.attrs['aria-hidden'],undefined);
  triggerListeners.click();
  assert.equal(panel.inert,true);
  triggerListeners.click();
  let prevented=false;
  listeners.keydown({key:'Escape',preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(trigger.focused,true);
  assert.equal(panel.inert,true);
  triggerListeners.click();
  prevented=false;
  panelListeners.click({target:{closest:()=>current},preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(panel.inert,true);
  triggerListeners.click();
  prevented=false;
  panelListeners.click({target:{closest:()=>other},preventDefault(){prevented=true;}});
  assert.equal(prevented,false);
  assert.equal(panel.inert,true);
  triggerListeners.click();
  listeners.click({target:{}});
  assert.equal(panel.inert,true);
  triggerListeners.click();
  media.matches=false;
  close();
  assert.equal(panel.inert,false);
  assert.equal(panel.attrs['aria-hidden'],undefined);
  assert.equal(trigger.attrs['aria-expanded'],'false');
});


test('Кнопка в основном хедере скрыта только на мобильных экранах', async () => {
  const css = await read('site/css/main.css');
  assert.match(css, /\.site-header__booking\.button\s*\{[^}]*min-height:\s*43px/);
  assert.match(css, /@media \(max-width: 1023px\)\s*\{\s*\.site-header__booking\.button\s*\{\s*display:\s*none;/);
  assert.match(css, /\.site-header__navigation \.site-header__menu-booking\s*\{\s*display:\s*none;/);
  assert.match(css, /\.site-header__navigation \.site-header__menu-booking\s*\{\s*display:\s*flex;/);
});
