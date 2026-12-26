// Оформление одиночных select с сохранением значения и событий нативного поля.
let sequence = 0;
let opened = null;

export function initSelectFields(root = document) {
  for (const select of root.querySelectorAll('select:not([multiple])')) {
    if (select.dataset.selectEnhanced || select.size > 1 || select.querySelector('optgroup')) continue;
    const id = 'select-field-' + (++sequence);
    const label = select.labels?.[0];
    const labelText = select.getAttribute('aria-label') || [...(label?.childNodes || [])]
      .filter(node => node !== select && node.nodeType === 3).map(node => node.textContent).join(' ').trim();
    const wrapper = document.createElement('span');
    wrapper.className = 'select-field';
    const button = document.createElement('button');
    button.type = 'button';
    button.id = id;
    button.className = 'select-field__button';
    button.setAttribute('role', 'combobox');
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', id + '-list');
    if (select.hasAttribute('aria-labelledby')) button.setAttribute('aria-labelledby', select.getAttribute('aria-labelledby'));
    else if (labelText) button.setAttribute('aria-label', labelText);
    const list = document.createElement('span');
    list.className = 'select-field__list';
    list.id = id + '-list';
    list.setAttribute('role', 'listbox');
    if (labelText) list.setAttribute('aria-label', labelText);
    list.setAttribute('data-lenis-prevent', '');
    list.hidden = true;
    select.before(wrapper);
    wrapper.append(select, button, list);
    let active = -1;
    let signature = '';
    let items = [];
    let typed = '', lastTyped = 0;

    function close() {
      list.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      button.removeAttribute('aria-activedescendant');
      if (opened === close) opened = null;
    }
    function setActive(index, scroll = false) {
      active = index;
      items.forEach((item, i) => item.classList.toggle('is-active', i === active));
      if (items[active]) {
        button.setAttribute('aria-activedescendant', items[active].id);
        if (scroll) {
          const item = items[active];
          if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
          else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight)
            list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
        }
      } else button.removeAttribute('aria-activedescendant');
    }
    function enabled() {
      return Array.from(select.options, (option, i) => option.disabled || option.hidden ? -1 : i).filter(i => i >= 0);
    }
    function sync() {
      const options = Array.from(select.options);
      const next = JSON.stringify(options.map(option => [option.value, option.text, option.disabled, option.hidden]));
      button.textContent = options[select.selectedIndex]?.text || '—';
      button.disabled = select.disabled;
      button.setAttribute('aria-required', String(select.required));
      if (button.disabled) close();
      if (signature !== next) {
        signature = next;
        items = options.map((option, i) => {
          const item = document.createElement('span');
          item.className = 'select-field__option';
          item.id = id + '-option-' + i;
          item.setAttribute('role', 'option');
          item.setAttribute('aria-disabled', String(option.disabled));
          item.dataset.index = i;
          item.textContent = option.text;
          item.hidden = option.hidden;
          return item;
        });
        list.replaceChildren(...items);
      }
      items.forEach((item, i) => item.setAttribute('aria-selected', String(i === select.selectedIndex)));
      if (!list.hidden) setActive(enabled().includes(active) ? active : enabled().includes(select.selectedIndex) ? select.selectedIndex : enabled()[0] ?? -1);
    }
    function open() {
      sync();
      if (button.disabled || !enabled().length) return;
      if (opened && opened !== close) opened();
      opened = close;
      const rect = button.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const up = below < 220 && above > below;
      wrapper.classList.toggle('select-field--up', up);
      list.style.maxHeight = Math.max(72, Math.min(256, up ? above : below)) + 'px';
      list.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      setActive(enabled().includes(select.selectedIndex) ? select.selectedIndex : enabled()[0], true);
    }
    function choose(index) {
      if (!enabled().includes(index)) return;
      const changed = select.selectedIndex !== index;
      select.selectedIndex = index;
      close();
      if (changed) {
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      sync();
      button.focus({ preventScroll: true });
    }
    button.addEventListener('click', event => {
      event.preventDefault();
      if (list.hidden) open(); else close();
    });
    list.addEventListener('mousedown', event => event.preventDefault());
    list.addEventListener('click', event => {
      event.preventDefault();
      const item = event.target.closest('[data-index]');
      if (item) choose(Number(item.dataset.index));
    });
    button.addEventListener('keydown', event => {
      const key = event.key;
      if (key === 'Tab') { close(); return; }
      if (key === 'Escape' && !list.hidden) { event.preventDefault(); close(); return; }
      if (key === 'Enter' || key === ' ') {
        event.preventDefault();
        if (list.hidden) open(); else choose(active);
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
        event.preventDefault();
        if (list.hidden) open();
        const available = enabled();
        if (!available.length) return;
        const pos = available.indexOf(active);
        const next = key === 'Home' ? 0 : key === 'End' ? available.length - 1
          : Math.max(0, Math.min(available.length - 1, pos + (key === 'ArrowDown' ? 1 : -1)));
        setActive(available[next], true);
      } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (list.hidden) open();
        const now = Date.now();
        typed = (now - lastTyped < 600 ? typed : '') + key.toLocaleLowerCase();
        lastTyped = now;
        const found = enabled().find(i => select.options[i].text.toLocaleLowerCase().startsWith(typed));
        if (found !== undefined) setActive(found, true);
      }
    });
    document.addEventListener('pointerdown', event => { if (!wrapper.contains(event.target)) close(); });
    document.addEventListener('focusin', event => { if (!wrapper.contains(event.target)) close(); });
    window.addEventListener('resize', close);
    select.addEventListener('change', sync);
    select.addEventListener('invalid', event => { event.preventDefault(); button.focus(); });
    select.form?.addEventListener('reset', () => setTimeout(sync, 0));
    new MutationObserver(sync).observe(select, { subtree: true, childList: true, attributes: true, characterData: true });
    select.dataset.selectEnhanced = 'true';
    select.hidden = true;
    sync();
  }
}
