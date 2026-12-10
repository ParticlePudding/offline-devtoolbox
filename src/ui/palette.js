'use strict';
// Ctrl/Cmd+K コマンドパレット
const { h, replace } = require('./dom.js');
const { search } = require('./search.js');

function createPalette({ tools, commands, onPick, isPinned }) {
  let open = false, items = [], active = 0, prevFocus = null;
  const input = h('input', { class: 'pal-input', type: 'text', placeholder: 'ツールを検索…（例: json, 時刻, hash, サブネット）', 'aria-label': 'ツールを検索', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pal-list', 'aria-autocomplete': 'list', spellcheck: 'false', autocomplete: 'off' });
  const list = h('ul', { class: 'pal-list', id: 'pal-list', role: 'listbox', 'aria-label': '候補' });
  const box = h('div', { class: 'pal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'コマンドパレット' },
    input, list, h('div', { class: 'pal-foot' }, h('span', null, h('kbd', null, '↑'), h('kbd', null, '↓'), ' 移動'), h('span', null, h('kbd', null, 'Enter'), ' 開く'), h('span', null, h('kbd', null, 'Esc'), ' 閉じる')));
  const overlay = h('div', { class: 'pal-overlay', hidden: true, on: { mousedown: (e) => { if (e.target === overlay) close(); } } }, box);

  function render() {
    const q = input.value;
    const found = search(q, tools).map((t) => ({ kind: 'tool', t }));
    const cmds = commands.filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase()) || (c.keywords || '').includes(q.toLowerCase())).map((c) => ({ kind: 'cmd', c }));
    items = [...found, ...cmds];
    if (active >= items.length) active = Math.max(0, items.length - 1);
    replace(list, ...items.map((it, i) => h('li', {
      id: `pal-opt-${i}`, role: 'option', class: ['pal-item', i === active && 'active'], 'aria-selected': String(i === active),
      on: { mousemove: () => { if (active !== i) { active = i; updateActive(); } }, click: () => pick(i) },
    },
    it.kind === 'tool'
      ? [h('span', { class: 'pal-icon', 'aria-hidden': 'true' }, it.t.icon), h('span', { class: 'pal-title' }, it.t.title, isPinned(it.t.id) ? h('span', { class: 'pin-mark', title: 'ピン留め済み' }, ' ★') : null), h('span', { class: 'pal-desc' }, it.t.desc)]
      : [h('span', { class: 'pal-icon', 'aria-hidden': 'true' }, '⌘'), h('span', { class: 'pal-title' }, it.c.title), h('span', { class: 'pal-desc' }, it.c.desc || '')])));
    if (!items.length) list.appendChild(h('li', { class: 'pal-empty' }, '該当するツールがありません'));
    updateActive();
  }
  function updateActive() {
    [...list.children].forEach((li, i) => { li.classList.toggle('active', i === active); li.setAttribute('aria-selected', String(i === active)); });
    input.setAttribute('aria-activedescendant', items.length ? `pal-opt-${active}` : '');
    const el = list.children[active];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }
  function pick(i) {
    const it = items[i];
    if (!it) return;
    // コマンドは元のフォーカスに戻してから実行（ダイアログを開くコマンドが戻り先を正しく覚えられるように）
    close(it.kind !== 'tool');
    if (it.kind === 'tool') onPick(it.t.id); else it.c.run();
  }
  input.addEventListener('input', () => { active = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % Math.max(1, items.length); updateActive(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % Math.max(1, items.length); updateActive(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') e.preventDefault(); // フォーカスをパレット内に閉じ込める
  });
  function show() {
    if (open) { input.select(); return; }
    prevFocus = document.activeElement;
    open = true; overlay.hidden = false; input.value = ''; active = 0; render();
    input.focus();
  }
  function close(restore = true) {
    if (!open) return;
    open = false; overlay.hidden = true;
    if (restore && prevFocus && prevFocus.focus) prevFocus.focus();
  }
  return { el: overlay, show, close, isOpen: () => open, toggle: () => (open ? close() : show()) };
}

module.exports = { createPalette };
