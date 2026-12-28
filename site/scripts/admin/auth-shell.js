import { initAnalytics } from './analytics.js';
import { initBookingManagement } from './booking-management.js';
import { initBookingFoundation } from './booking-foundation.js';
import { initPublications } from './publications.js';
// Навигация защищённых страниц остаётся бесшовной; каждый переход проверяет сервер.
const mobile = matchMedia('(max-width: 1024px)');
const sidebar = document.querySelector('.sidebar');
const toggle = document.querySelector('.menu-toggle');
const scrim = document.querySelector('.scrim');
function menu(open=false) {
  document.body.classList.toggle('menu-open',open);
  toggle.setAttribute('aria-expanded',String(open));
  scrim.hidden=!open;
  sidebar.inert=mobile.matches&&!open;
}
menu();
toggle.addEventListener('click',()=>menu(!document.body.classList.contains('menu-open')));
scrim.addEventListener('click',()=>menu());
mobile.addEventListener('change',()=>menu());
document.addEventListener('keydown',e=>{if(e.key==='Escape'){menu();toggle.focus();}});
let controller;
let contentController=new AbortController();
initPublications(document.querySelector('#main'),contentController.signal);
initBookingFoundation(document.querySelector('#main'),contentController.signal);
initBookingManagement(document.querySelector('#main'),contentController.signal);
initAnalytics(document.querySelector('#main'),contentController.signal);
async function navigate(url, push=true) {
  controller?.abort();
  const current=new AbortController(); controller=current;
  try {
    const response=await fetch(url,{headers:{Accept:'text/html'},signal:current.signal,cache:'no-store'});
    if (response.redirected || !response.ok) return location.assign(response.redirected?response.url:url);
    const next=new DOMParser().parseFromString(await response.text(),'text/html');
    if(current.signal.aborted)return;
    const main=next.querySelector('#main');
    if(!main||!next.body.classList.contains('auth-view'))return location.assign(url);
    contentController.abort();
    contentController=new AbortController();
    document.querySelector('#main').replaceChildren(...main.childNodes);
    initPublications(document.querySelector('#main'),contentController.signal);
initBookingFoundation(document.querySelector('#main'),contentController.signal);
initBookingManagement(document.querySelector('#main'),contentController.signal);
initAnalytics(document.querySelector('#main'),contentController.signal);
    document.title=next.title;
    document.querySelectorAll('[data-nav]').forEach(a=>{if(a.href===response.url)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    if(push)history.pushState(null,'',url);
    menu(); document.querySelector('#main').focus(); window.scrollTo(0,0);
  } catch(error) { if(error.name!=='AbortError')location.assign(url); }
}
document.addEventListener('click',e=>{
  const a=e.target.closest('a[data-nav],a.brand');
  if(!a||e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();navigate(a.href);
});
window.addEventListener('popstate',()=>navigate(location.href,false));
