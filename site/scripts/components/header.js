// Компактный переключатель языка на мобильных экранах.
export function initLanguageSwitch(header, mobile) {
  const switcher = header?.querySelector('[data-language-switch]');
  const trigger = switcher?.querySelector('[data-language-toggle]');
  const panel = switcher?.querySelector('[data-language-options]');
  if (!trigger || !panel) return () => {};
  let isOpen = false;

  const setOpen = (open, restoreFocus = false) => {
    isOpen = Boolean(open && mobile.matches);
    switcher.dataset.languageOpen = String(isOpen);
    trigger.setAttribute('aria-expanded', String(isOpen));
    const hidden = mobile.matches && !isOpen;
    if (hidden && (restoreFocus || panel.contains(document.activeElement))) trigger.focus({preventScroll:true});
    panel.inert = hidden;
    if (hidden) panel.setAttribute('aria-hidden', 'true');
    else panel.removeAttribute('aria-hidden');
  };
  switcher.dataset.languageReady = 'true';
  setOpen(false);
  trigger.addEventListener('click', () => setOpen(!isOpen));
  panel.addEventListener('click', event => {
    if (!isOpen) return;
    const link = event.target.closest('a');
    if (!link || !panel.contains(link)) return;
    if (link.hasAttribute('aria-current')) {
      event.preventDefault();
      setOpen(false, true);
    } else setOpen(false);
  });
  document.addEventListener('click', event => {
    if (isOpen && !switcher.contains(event.target)) setOpen(false);
  });
  document.addEventListener('focusin', event => {
    if (isOpen && !switcher.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', event => {
    if (isOpen && event.key === 'Escape') {
      event.preventDefault();
      setOpen(false, true);
    }
  });
  return () => setOpen(false);
}

// Мобильное меню
export function initHeader(header) {
  const toggle = header?.querySelector('[data-header-toggle]');
  const nav = header?.querySelector('[data-header-nav]');
  if (!toggle || !nav) return;

  const mobile = window.matchMedia('(max-width: 1023px)');
  const closeLanguage = initLanguageSwitch(header, mobile);
  const content = [...document.querySelectorAll('main, footer')];
  let isOpen = false;

  const setOpen = (open, restoreFocus = false) => {
    closeLanguage();
    isOpen = Boolean(open && mobile.matches);
    header.dataset.menuOpen = String(isOpen);
    toggle.setAttribute('aria-expanded', String(isOpen));
    toggle.setAttribute('aria-label', isOpen ? toggle.dataset.labelClose : toggle.dataset.labelOpen);
    nav.inert = mobile.matches && !isOpen;
    if (isOpen) nav.scrollTop = 0;
    document.documentElement.classList.toggle('menu-open', isOpen);
    document.body.classList.toggle('menu-open', isOpen);
    content.forEach(block => { block.inert = isOpen; });
    if (restoreFocus && mobile.matches) toggle.focus();
  };

  setOpen(false);
  toggle.addEventListener('click', () => setOpen(!isOpen));
  const onResize = () => setOpen(false);
  if (mobile.addEventListener) mobile.addEventListener('change', onResize);
  else mobile.addListener(onResize);

  header.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || !isOpen || event.defaultPrevented) return;
    setOpen(false);
    const href = link.getAttribute('href');
    if (href?.startsWith('#')) {
      const target = document.getElementById(href.slice(1));
      if (target?.hasAttribute('tabindex')) requestAnimationFrame(() => target.focus({preventScroll:true}));
    }
  });

  document.addEventListener('keydown', event => {
    if (!isOpen || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false, true);
    }
    if (event.key === 'Tab') {
      const focusable = [...header.querySelectorAll('a,button')].filter(el => el.getClientRects().length && !el.disabled && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden');
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
}
