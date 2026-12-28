import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { allowsHeroVideo, initHeroVideo } from '../site/scripts/components/hero-video.js';

const read = file => readFile(new URL('../' + file, import.meta.url));

test('Hero video does not load on data saver, reduced motion, offline or slow network', () => {
  assert.equal(allowsHeroVideo(), true); // Safari: bounded best-effort attempt.
  assert.equal(allowsHeroVideo({connection:{effectiveType:'4g',downlink:5,rtt:100}}), true);
  assert.equal(allowsHeroVideo({connection:{effectiveType:'4g',downlink:3.5}}), true);
  for (const opts of [
    {online:false}, {reducedMotion:true}, {reducedData:true},
    {connection:{saveData:true}}, {connection:{effectiveType:'3g'}},
    {connection:{effectiveType:'4g',downlink:1.9}}, {connection:{effectiveType:'4g',downlink:3.4}}, {connection:{rtt:451}}
  ]) assert.equal(allowsHeroVideo(opts), false);
});

function fixture({ mobile = true, connection = {effectiveType:'4g',downlink:8}, supports = true, hostname = 'baran-biser.shumdev.ru' } = {}) {
  const events = {}, videoEvents = {}, controlEvents = {}, docEvents = {}, timers = new Map(), frames = [];
  let id=0, rect={top:0,bottom:750}, visibleChange, menuOpen=false;
  const control = {hidden:true,dataset:{labelPause:'Pause',labelPlay:'Play'},attrs:{},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,f){controlEvents[k]=f;}};
  const video = {
    dataset:{srcMobile:'/mobile.webm',srcDesktop:'/desktop.webm'},
    paused:true, readyState:4, calls:0, releases:0,
    canPlayType:()=>supports?'probably':'',
    addEventListener(k,f){videoEvents[k]=f;},
    play(){this.paused=false;this.calls++;return Promise.resolve();},
    pause(){this.paused=true;},
    removeAttribute(k){delete this[k];},
    load(){this.releases++;},
    requestVideoFrameCallback(f){frames.push(f);}
  };
  const hero = {dataset:{},querySelector(s){return s==='[data-hero-video]'?video:control;},getBoundingClientRect:()=>rect};
  const doc = {hidden:false,readyState:'loading',documentElement:{classList:{contains:()=>menuOpen}},addEventListener(k,f){docEvents[k]=f;}};
  const nav = {onLine:true,connection};
  const win = {
    location:{hostname}, innerHeight:800, matchMedia(q){return {matches:q.includes('max-width')&&mobile,addEventListener(){}};},
    addEventListener(k,f){events[k]=f;},
    setTimeout(f,ms){timers.set(++id,{f,ms});return id;},clearTimeout(i){timers.delete(i);},
    requestAnimationFrame(f){frames.push(f);},
    IntersectionObserver:class {constructor(f){visibleChange=f;} observe(){}}
  };
  initHeroVideo(hero,{win,doc,nav});
  function runTimer(ms) {
    const found=[...timers].find(([,v])=>v.ms===ms);
    assert.ok(found,'expected scheduled timer '+ms);
    timers.delete(found[0]);found[1].f();
  }
  function load(){events.load();runTimer(180);}
  function frame(){videoEvents.playing();frames.shift()();}
  return {hero,video,control,doc,nav,events,videoEvents,controlEvents,docEvents,load,frame,runTimer,
    leave(){rect={top:-900,bottom:-150};visibleChange();},
    enter(){rect={top:0,bottom:750};visibleChange();},
    setMenu(v){menuOpen=v;visibleChange();}};
}

test('Photograph first; mobile only; first decoded frame; pause/resume and scroll', () => {
  const f=fixture();
  assert.equal(f.video.src, undefined);
  f.events.load();
  assert.equal(f.video.src, undefined);
  f.runTimer(180);
  assert.equal(f.video.src, '/mobile.webm');
  assert.equal(f.video.muted,true);
  assert.equal(f.hero.dataset.heroVideoState,undefined);
  f.frame();
  assert.equal(f.hero.dataset.heroVideoState,'playing');
  assert.equal(f.control.hidden,false);
  f.controlEvents.click();
  assert.equal(f.video.paused,true);
  assert.equal(f.control.attrs['aria-label'],'Play');
  assert.equal(f.hero.dataset.heroVideoState,'playing');
  f.controlEvents.click();
  f.frame();
  assert.equal(f.video.paused,false);
  f.leave();
  assert.equal(f.video.paused,true);
  assert.equal(f.hero.dataset.heroVideoState,'photo');
  f.enter();
  assert.equal(f.video.src,'/mobile.webm');
  f.frame();
  f.doc.hidden=true;
  f.docEvents.visibilitychange();
  assert.equal(f.video.paused,true);
});

test('Slow connection skips source; unknown network times out; desktop uses own file', () => {
  const slow=fixture({connection:{effectiveType:'3g'}});
  slow.load();
  assert.equal(slow.video.src,undefined);
  const desktop=fixture({mobile:false,connection:{}});
  desktop.load();
  assert.equal(desktop.video.src,'/desktop.webm');
  desktop.runTimer(4500);
  assert.equal(desktop.video.src,undefined);
  assert.equal(desktop.hero.dataset.heroVideoState,'photo');
  assert.equal(desktop.control.hidden,true);
  desktop.leave();desktop.enter();
  assert.equal(desktop.video.src,undefined);
});

test('Buffering falls back to photograph; network degradation releases video', () => {
  const f=fixture();
  f.load();f.frame();
  f.videoEvents.waiting();
  assert.equal(f.hero.dataset.heroVideoState,'photo');
  f.frame();
  assert.equal(f.hero.dataset.heroVideoState,'playing');
  f.nav.onLine=false;f.events.offline();
  assert.equal(f.video.src,undefined);
  assert.equal(f.control.hidden,true);
});

test('Both languages include one priority photograph and deferred, hashed WebM sources', async () => {
  for (const file of ['public/index.html','public/en/index.html']) {
    const html=(await read(file)).toString();
    const tag=html.match(/<video class="hero__video"[^>]+>/)?.[0];
    assert.ok(tag);
    assert.doesNotMatch(tag,/\s(?:src|autoplay)=|\sautoplay(?:\s|>)/);
    assert.match(tag,/preload="none" muted loop playsinline/);
    assert.match(html,/hero__image[^>]+fetchpriority="high"/);
    assert.match(html,/data-hero-video-toggle[^>]+aria-label="[^"]+" hidden/);
    for(const variant of ['mobile','desktop']){
      const url=tag.match(new RegExp('data-src-'+variant+'="(/site/video/hero-'+variant+'-([a-f0-9]{12})\\.webm)"'));
      assert.ok(url);
      const bytes=await read(url[1].slice(1));
      assert.ok(bytes.length<4_000_000);
      assert.equal(bytes.subarray(0,4).toString('hex'),'1a45dfa3');
      assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0,12),url[2]);
    }
  }
  const css=(await read('site/css/main.css')).toString();
  assert.match(css,/\.hero__video\s*\{[^}]*object-fit:\s*cover;[^}]*opacity:\s*0;/);
});

test('Loopback skips only external network speed thresholds', () => {
  const slow = {effectiveType:'3g',downlink:1.4,rtt:300};
  for (const hostname of ['localhost','127.0.0.1','[::1]']) {
    const f=fixture({hostname,connection:slow});
    f.load();
    assert.equal(f.video.src,'/mobile.webm');
  }
  const prod=fixture({connection:slow});
  prod.load();
  assert.equal(prod.video.src,undefined);
  assert.equal(allowsHeroVideo({local:true,connection:slow,reducedMotion:true}), false);
  assert.equal(allowsHeroVideo({local:true,connection:{...slow,saveData:true}}), false);
  assert.equal(allowsHeroVideo({local:true,online:false}), false);
});
