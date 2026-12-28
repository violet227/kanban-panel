// Small UI toolkit: element builder, popup menus, dialogs and a toast. Electron has no
// window.prompt, and native confirm() would steal focus (and collapse the panel), so dialogs
// are drawn inside the page. Every open overlay registers a closer; Esc closes the topmost.
(function () {
  const closers = []; // topmost last

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'on') for (const [ev, fn] of Object.entries(value)) node.addEventListener(ev, fn);
      else if (key === 'props') Object.assign(node, value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  const layer = () => document.getElementById('overlay-layer');

  function pushCloser(fn) {
    closers.push(fn);
    return () => {
      const i = closers.indexOf(fn);
      if (i >= 0) closers.splice(i, 1);
    };
  }

  /** Closes the topmost overlay; returns false when nothing was open. */
  function closeTop() {
    const fn = closers[closers.length - 1];
    if (!fn) return false;
    fn();
    return true;
  }

  const hasOverlay = () => closers.length > 0;

  /** items: [{ label, onClick, danger, active, disabled } | { sep: true }] */
  function openMenu(anchor, items) {
    const host = layer();
    const menu = el('div', { class: 'menu', role: 'menu' });
    let remove;
    const close = () => {
      menu.remove();
      document.removeEventListener('pointerdown', outside, true);
      remove();
    };
    const outside = (e) => {
      if (!menu.contains(e.target) && !anchor.contains(e.target)) close();
    };
    for (const item of items) {
      if (item.sep) {
        menu.append(el('div', { class: 'menu-sep' }));
        continue;
      }
      menu.append(el('button', {
        class: `menu-item${item.danger ? ' danger' : ''}${item.active ? ' active' : ''}`,
        type: 'button', role: 'menuitem', disabled: item.disabled,
        on: { click: () => { close(); item.onClick && item.onClick(); } },
      }, item.label));
    }
    host.append(menu);
    const a = anchor.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    const left = Math.min(a.left - h.left, h.width - m.width - 8);
    const top = a.bottom - h.top + 4 + m.height > h.height ? a.top - h.top - m.height - 4 : a.bottom - h.top + 4;
    menu.style.setProperty('left', `${Math.max(8, left)}px`);
    menu.style.setProperty('top', `${Math.max(8, top)}px`);
    remove = pushCloser(close);
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    const first = menu.querySelector('.menu-item:not([disabled])');
    if (first) first.focus();
    return close;
  }

  /** Generic modal: build(close) returns the dialog's content nodes; resolves with close(value). */
  function dialog(build, opts = {}) {
    return new Promise((resolve) => {
      const scrim = el('div', { class: 'scrim' });
      const box = el('div', { class: `dialog${opts.class ? ` ${opts.class}` : ''}`, role: 'dialog', 'aria-modal': 'true' });
      let remove = () => {};
      const close = (value) => {
        scrim.remove();
        remove();
        resolve(value);
      };
      box.append(...[].concat(build(close)));
      scrim.append(box);
      scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) close(null); });
      layer().append(scrim);
      remove = pushCloser(() => close(null));
      const focus = box.querySelector('input, textarea, select, .btn-primary');
      if (focus) setTimeout(() => { focus.focus(); if (focus.select) focus.select(); }, 0);
    });
  }

  function prompt({ title, label, value = '', placeholder = '', okText = window.KanbanI18n.t('ui.ok'), type = 'text' }) {
    return dialog((close) => {
      const input = el('input', { class: 'input', type, placeholder, props: { value } });
      const submit = () => close(input.value);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) submit();
      });
      return [
        el('div', { class: 'dialog-title' }, title),
        label ? el('div', { class: 'dialog-text' }, label) : null,
        input,
        el('div', { class: 'dialog-actions' },
          el('button', { class: 'btn btn-ghost', type: 'button', on: { click: () => close(null) } }, window.KanbanI18n.t('ui.cancel')),
          el('button', { class: 'btn btn-primary', type: 'button', on: { click: submit } }, okText)),
      ].filter(Boolean);
    });
  }

  function confirm({ title, text, okText = window.KanbanI18n.t('ui.ok'), danger = false }) {
    return dialog((close) => [
      el('div', { class: 'dialog-title' }, title),
      text ? el('div', { class: 'dialog-text' }, text) : null,
      el('div', { class: 'dialog-actions' },
        el('button', { class: 'btn btn-ghost', type: 'button', on: { click: () => close(false) } }, window.KanbanI18n.t('ui.cancel')),
        el('button', { class: danger ? 'btn btn-danger' : 'btn btn-primary', type: 'button', on: { click: () => close(true) } }, okText)),
    ].filter(Boolean)).then(Boolean);
  }

  let toastTimer = null;
  /** action: { label, onClick } adds a button after the text (e.g. 撤销); it hides the toast. */
  function toast(text, ms = 2600, action = null) {
    const node = document.getElementById('toast');
    node.replaceChildren(el('span', { class: 'toast-text' }, text));
    if (action) {
      node.append(el('span', { class: 'toast-sep', 'aria-hidden': 'true' }, '·'), el('button', {
        class: 'toast-action', type: 'button',
        on: { click: () => { hideToast(); action.onClick(); } },
      }, action.label));
    }
    node.hidden = false;
    node.style.setProperty('animation', 'none');
    void node.offsetWidth;
    node.style.removeProperty('animation');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, ms);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    const node = document.getElementById('toast');
    node.hidden = true;
    node.replaceChildren();
  }

  window.KanbanUI = { el, openMenu, dialog, prompt, confirm, toast, hideToast, closeTop, hasOverlay, pushCloser };
})();
