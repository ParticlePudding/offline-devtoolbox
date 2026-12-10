'use strict';
// 再利用 UI 部品
const { h, replace, copyText, readFileBytes, download } = require('./dom.js');
const { toast } = require('./toast.js');
const E = require('../core/encode.js');

let uid = 0;
const nextId = (p = 'f') => `${p}-${++uid}`;

function button(text, onClick, opt = {}) {
  return h('button', { type: 'button', class: ['btn', opt.primary && 'btn-primary', opt.small && 'btn-sm', opt.ghost && 'btn-ghost', opt.class], title: opt.title, 'aria-label': opt.ariaLabel, on: { click: onClick } }, text);
}

async function doCopy(text, label) {
  if (text === '' || text === null || text === undefined) { toast('コピーする内容がありません', 'info'); return; }
  const ok = await copyText(text);
  toast(ok ? `${label ? label + ' を' : ''}コピーしました` : 'コピーに失敗しました', ok ? 'ok' : 'error');
}

function copyButton(getText, label, opt = {}) {
  return button(opt.text || 'コピー', () => doCopy(typeof getText === 'function' ? getText() : getText, label), { small: true, class: 'btn-copy', title: (label || '') + ' をコピー', ariaLabel: (label || '値') + 'をコピー' });
}

function textarea(opt = {}) {
  const id = opt.id || nextId('ta');
  const ta = h('textarea', {
    id, class: ['ta', opt.mono !== false && 'mono'], rows: opt.rows || 8, placeholder: opt.placeholder || '', spellcheck: 'false',
    autocomplete: 'off', autocapitalize: 'off', 'aria-label': opt.label || opt.placeholder || '入力', value: opt.value || '', readOnly: !!opt.readOnly,
    on: { input: () => opt.onInput && opt.onInput(ta.value) },
  });
  if (opt.wrap === false) ta.setAttribute('wrap', 'off');
  // Tab キーでインデント入力（Esc → Tab で抜けられるようにする）
  if (!opt.readOnly) {
    let escaped = false;
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { escaped = true; return; }
      if (e.key === 'Tab' && !e.shiftKey && !escaped && opt.tabIndent !== false && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const s = ta.selectionStart, en = ta.selectionEnd;
        ta.setRangeText('  ', s, en, 'end');
        ta.dispatchEvent(new Event('input'));
      }
      escaped = false;
    });
  }
  return ta;
}

/** ラベル付き入力欄（右上にコピー／クリア） */
function inputPane(opt = {}) {
  const ta = textarea(opt);
  const actions = h('div', { class: 'pane-actions' });
  if (opt.sample) actions.appendChild(button('サンプル', () => { ta.value = opt.sample; ta.dispatchEvent(new Event('input')); }, { small: true, ghost: true }));
  if (opt.file) actions.appendChild(fileButton((bytes, file) => opt.file(bytes, file, ta), opt.fileAccept, opt.fileRaw));
  actions.appendChild(button('クリア', () => { ta.value = ''; ta.dispatchEvent(new Event('input')); ta.focus(); }, { small: true, ghost: true }));
  const el = h('div', { class: ['pane', opt.class] },
    h('div', { class: 'pane-head' }, h('label', { class: 'pane-title', for: ta.id }, opt.label || '入力'), actions),
    ta);
  if (opt.dropFile) enableDrop(el, opt.dropFile, opt.fileRaw);
  return { el, ta, get: () => ta.value, set: (v) => { ta.value = v; } };
}

/** 出力欄（読み取り専用 + コピー） */
function outputPane(opt = {}) {
  const ta = textarea(Object.assign({ readOnly: true, placeholder: opt.placeholder || '（ここに結果が表示されます）' }, opt));
  const meta = h('span', { class: 'pane-meta' });
  const save = button('保存', () => {
    if (ta.value === '') { toast('保存する内容がありません', 'info'); return; }
    const name = typeof opt.filename === 'function' ? opt.filename() : (opt.filename || 'output.txt');
    download(name, (opt.bom && opt.bom() ? '\ufeff' : '') + ta.value);
    toast(`${name} を保存しました`, 'ok');
  }, { small: true, ghost: true, title: 'ファイルとして保存', class: 'btn-save' });
  const actions = h('div', { class: 'pane-actions' }, meta, save, copyButton(() => ta.value, opt.label || '結果'));
  if (opt.extraActions) for (const a of opt.extraActions) actions.insertBefore(a, actions.lastChild);
  const el = h('div', { class: ['pane', 'pane-out', opt.class] },
    h('div', { class: 'pane-head' }, h('label', { class: 'pane-title', for: ta.id }, opt.label || '出力'), actions), ta);
  return { el, ta, set: (v) => { ta.value = v; }, get: () => ta.value, meta: (t) => { meta.textContent = t || ''; } };
}

function select(options, value, onChange, opt = {}) {
  const sel = h('select', { class: 'select', 'aria-label': opt.label, id: opt.id, on: { change: () => onChange && onChange(sel.value) } },
    options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
  return sel;
}

function checkbox(label, checked, onChange, opt = {}) {
  const id = nextId('cb');
  const input = h('input', { type: 'checkbox', id, checked, on: { change: () => onChange && onChange(input.checked) } });
  const el = h('label', { class: 'check', for: id, title: opt.title }, input, h('span', null, label));
  el.input = input;
  return el;
}

/** セグメントボタン（radiogroup、←→キー対応） */
function segmented(options, value, onChange, opt = {}) {
  let cur = value;
  const btns = options.map(([v, l]) => h('button', {
    type: 'button', role: 'radio', class: 'seg-btn', 'aria-checked': String(v === cur), tabindex: v === cur ? '0' : '-1', dataset: { v },
    on: { click: () => setVal(v, true) },
  }, l));
  const el = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': opt.label || '' }, btns);
  function setVal(v, fire) {
    cur = v;
    for (const b of btns) { const on = b.dataset.v === String(v); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }
    if (fire && onChange) onChange(v);
  }
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = options.findIndex(([v]) => String(v) === String(cur));
    const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length;
    setVal(options[n][0], true); btns[n].focus();
  });
  el.get = () => cur; el.set = (v) => setVal(v, false);
  return el;
}

function field(label, control, opt = {}) {
  if (control && control.id === '' && control.tagName && /INPUT|SELECT|TEXTAREA/.test(control.tagName)) control.id = nextId('in');
  return h('div', { class: ['field', opt.class] }, h('label', { class: 'field-label', for: control && control.id }, label), control, opt.hint ? h('div', { class: 'hint' }, opt.hint) : null);
}

function textInput(opt = {}) {
  const el = h('input', {
    type: opt.type || 'text', class: ['input', opt.mono !== false && 'mono'], placeholder: opt.placeholder || '', value: opt.value || '', id: opt.id || nextId('in'),
    spellcheck: 'false', autocomplete: 'off', 'aria-label': opt.label, min: opt.min, max: opt.max, step: opt.step,
    on: { input: () => opt.onInput && opt.onInput(el.value), keydown: (e) => { if (e.key === 'Enter' && opt.onEnter) opt.onEnter(el.value); } },
  });
  return el;
}

function errorBox() {
  const el = h('div', { class: 'msg msg-error', role: 'alert', hidden: true });
  return {
    el,
    show(msg) { el.textContent = msg; el.hidden = false; },
    hide() { el.hidden = true; el.textContent = ''; },
  };
}
function infoBox(kind = 'info') {
  const el = h('div', { class: ['msg', 'msg-' + kind], hidden: true });
  return { el, show(msg) { replace(el, ...(Array.isArray(msg) ? msg.map((m) => h('div', null, m)) : [msg])); el.hidden = false; }, hide() { el.hidden = true; } };
}

/** 結果のキー/値表。キー構成が同じなら行を作り直さずテキストだけ更新する（選択状態が消えない） */
function kvTable(rows, opt = {}) {
  const tbody = h('tbody');
  const table = h('table', { class: ['kv', opt.class], 'data-primary': opt.primary ? '' : null }, tbody);
  let keys = [], cells = [], vals = [];
  function set(list) {
    list = list.filter(Boolean);
    const newKeys = list.map((r) => r[0]);
    if (newKeys.length === keys.length && newKeys.every((k, i) => k === keys[i])) {
      list.forEach(([, v, note], i) => {
        const val = v === null || v === undefined ? '' : String(v);
        vals[i] = val;
        if (cells[i].text.textContent !== val) {
          // live 表（毎秒更新など）では選択中の値を書き換えない。結果表は常に最新を表示する（表示とコピー値の食い違い防止）
          const sel = typeof getSelection === 'function' ? getSelection() : null;
          const selecting = opt.live && sel && !sel.isCollapsed && sel.containsNode(cells[i].text, true);
          if (!selecting) {
            const tn = cells[i].text.firstChild;
            if (tn && tn.nodeType === 3) tn.data = val; else cells[i].text.textContent = val;
          }
        }
        const n = note || '';
        if (cells[i].note.textContent !== n) cells[i].note.textContent = n;
        cells[i].note.hidden = !n;
        cells[i].btn.hidden = val === '';
      });
      return;
    }
    keys = newKeys; cells = []; vals = [];
    replace(tbody, ...list.map(([k, v, note], i) => {
      const val = v === null || v === undefined ? '' : String(v);
      vals[i] = val;
      const text = h('span', { class: 'kv-text' }, val);
      const noteEl = h('span', { class: 'kv-note', hidden: !note }, note || '');
      const btn = copyButton(() => vals[i], k);
      btn.hidden = val === '';
      cells.push({ text, note: noteEl, btn });
      return h('tr', null, h('th', { scope: 'row' }, k), h('td', { class: 'mono kv-val' }, text, noteEl), h('td', { class: 'kv-act' }, btn));
    }));
  }
  if (rows) set(rows);
  table.set = set;
  return table;
}

function fileButton(onBytes, accept, raw) {
  const input = h('input', { type: 'file', class: 'visually-hidden', accept, tabindex: '-1', 'aria-hidden': 'true', on: { change: async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    try { if (raw) onBytes(null, f); else onBytes(await readFileBytes(f), f); } catch (e) { toast('ファイルを読めませんでした: ' + e.message, 'error'); }
    input.value = '';
  } } });
  const b = button('ファイル…', () => input.click(), { small: true, ghost: true, title: 'ファイルを開く（ドラッグ＆ドロップも可）' });
  return h('span', { class: 'file-btn' }, b, input);
}

function enableDrop(el, onFile, raw) {
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', async (e) => {
    e.preventDefault(); el.classList.remove('drop');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    try { if (raw) onFile(null, f); else onFile(await readFileBytes(f), f); } catch (err) { toast('ファイルを読めませんでした: ' + err.message, 'error'); }
  });
}

function row(...children) { return h('div', { class: 'row' }, children); }
function grid2(a, b) { return h('div', { class: 'grid2' }, a, b); }
function section(title, ...children) { return h('section', { class: 'card' }, title ? h('h3', { class: 'card-title' }, title) : null, children); }

/** バイト列 → テキスト（文字コード自動判定。UTF-8 以外ならトーストで通知） */
function bytesToText(bytes) {
  const r = E.decodeText(bytes);
  if (r.warning) toast(r.warning, 'info', 3500);
  return r.text;
}

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

module.exports = { bytesToText, button, copyButton, doCopy, textarea, inputPane, outputPane, select, checkbox, segmented, field, textInput, errorBox, infoBox, kvTable, fileButton, enableDrop, row, grid2, section, fmtBytes, nextId };
