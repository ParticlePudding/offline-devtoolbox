'use strict';
// アプリシェル: ヘッダ・サイドバー・ルーティング・テーマ・ピン留め・ショートカット
const { h, replace, icon } = require('./dom.js');
const store = require('./store.js');
const { toast } = require('./toast.js');
const { createPalette } = require('./palette.js');
const { doCopy } = require('./components.js');
const { CATEGORIES, TOOLS } = require('../tools/index.js');
const info = require('../build-info.js');

const byId = new Map(TOOLS.map((t) => [t.id, t]));

function start() {
  const isStrArray = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  let pins = [...new Set(store.get('pins', ['json', 'time'], isStrArray))].filter((id) => byId.has(id));
  let current = null;

  // ---- テーマ ----
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function applyTheme() {
    const pref = store.get('theme', 'system', (v) => ['system', 'dark', 'light'].includes(v));
    const dark = pref === 'dark' || (pref === 'system' && mq && mq.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    replace(themeBtn, icon(pref === 'system' ? 'auto' : dark ? 'moon' : 'sun'));
    themeBtn.title = `テーマ: ${{ system: 'システムに合わせる', dark: 'ダーク', light: 'ライト' }[pref]}（クリックで切替）`;
    themeBtn.setAttribute('aria-label', themeBtn.title);
  }
  function cycleTheme() {
    const order = ['system', 'dark', 'light'];
    const next = order[(order.indexOf(store.get('theme', 'system', (v) => order.includes(v))) + 1) % 3];
    store.set('theme', next); applyTheme();
    toast(`テーマ: ${{ system: 'システム', dark: 'ダーク', light: 'ライト' }[next]}`, 'info', 1200);
  }
  if (mq && mq.addEventListener) mq.addEventListener('change', applyTheme);

  // ---- レイアウト ----
  const themeBtn = h('button', { type: 'button', class: 'icon-btn', on: { click: cycleTheme } });
  const menuBtn = h('button', { type: 'button', class: 'icon-btn menu-btn', 'aria-label': 'メニュー', 'aria-expanded': 'false', 'aria-controls': 'sidebar', on: { click: () => toggleNav() } }, icon('menu'));
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const searchBtn = h('button', { type: 'button', class: 'search-btn', 'aria-label': 'ツールを検索 (Ctrl+K)', on: { click: () => palette.show() } },
    icon('search', 16), h('span', { class: 'search-label' }, 'ツールを検索…'), h('kbd', null, isMac ? '⌘K' : 'Ctrl+K'));
  const header = h('header', { class: 'topbar' }, menuBtn,
    h('a', { class: 'brand', href: '#/', 'aria-label': 'ホーム' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, '⚙'), h('span', null, 'Offline DevToolbox')),
    searchBtn, h('div', { class: 'spacer' }),
    h('span', { class: 'offline-badge', title: '外部通信は CSP で完全に遮断されています' }, '● オフライン'), themeBtn);
  const nav = h('nav', { class: 'sidebar', id: 'sidebar', 'aria-label': 'ツール一覧' });
  const main = h('main', { class: 'main', id: 'main', tabindex: '-1' });
  const scrim = h('div', { class: 'scrim', hidden: true, on: { click: () => toggleNav(false) } });
  const skip = h('a', { class: 'skip', href: '#main', on: { click: (e) => { e.preventDefault(); main.focus(); } } }, '本文へスキップ');
  const palette = createPalette({
    tools: TOOLS, onPick: (id) => go(id), isPinned: (id) => pins.includes(id),
    commands: [
      { title: 'テーマを切り替え', desc: 'システム → ダーク → ライト', keywords: 'theme dark light テーマ ダーク ライト', run: cycleTheme },
      { title: '現在のツールをピン留め / 解除', desc: '', keywords: 'pin favorite ピン お気に入り', run: () => current && togglePin(current.id) },
      { title: 'すべてのツールの入力をクリア', desc: '各ツールを初期状態に戻し、保持していた入力を解放します', keywords: 'reset clear memory リセット クリア 解放', run: () => { for (const v of views.values()) if (v.dispose) try { v.dispose(); } catch (_) { /* noop */ } views.clear(); route(); toast('すべてのツールを初期状態に戻しました', 'info'); } },
      { title: 'キーボードショートカット一覧', desc: '? キーでも開けます', keywords: 'shortcut help keyboard ショートカット ヘルプ キー', run: () => openHelp() },
      { title: 'ホームに戻る', desc: 'ツール一覧', keywords: 'home ホーム 一覧', run: () => go('') },
    ],
  });
  document.body.append(skip, header, h('div', { class: 'layout' }, nav, main), scrim, palette.el);
  applyTheme();

  function toggleNav(force) {
    const open = force === undefined ? !document.body.classList.contains('nav-open') : force;
    document.body.classList.toggle('nav-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    scrim.hidden = !open;
  }

  function navItem(t, group) {
    const pinned = pins.includes(t.id);
    const active = current && current.id === t.id;
    // ピンボタンはリンクの外（兄弟要素）に置く: <a> の中に <button> を入れない
    return h('li', { class: 'nav-li' },
      h('a', { href: '#/' + t.id, class: ['nav-item', active && 'active'], 'aria-current': active ? 'page' : null, title: t.desc, dataset: { id: t.id, focusKey: `link:${group}:${t.id}` } },
        h('span', { class: 'nav-icon', 'aria-hidden': 'true' }, t.icon), h('span', { class: 'nav-title' }, t.title)),
      h('button', { type: 'button', class: ['pin', pinned && 'pinned'], 'aria-pressed': String(pinned), 'aria-label': pinned ? `${t.title} のピン留めを解除` : `${t.title} をピン留め`, title: pinned ? 'ピン留めを解除' : 'ピン留め',
        dataset: { focusKey: `pin:${group}:${t.id}` }, on: { click: () => togglePin(t.id) } }, pinned ? '★' : '☆'));
  }
  function renderNav() {
    // 作り直してもフォーカス位置を維持する
    const fk = document.activeElement && nav.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    const groups = [];
    if (pins.length) groups.push(h('div', { class: 'nav-group' }, h('div', { class: 'nav-cat' }, '★ ピン留め'), h('ul', null, pins.map((id) => navItem(byId.get(id), 'pin')))));
    for (const c of CATEGORIES) groups.push(h('div', { class: 'nav-group' }, h('div', { class: 'nav-cat' }, c.label), h('ul', null, TOOLS.filter((t) => t.category === c.id).map((t) => navItem(t, c.id)))));
    replace(nav, ...groups, h('div', { class: 'nav-foot' }, `v${info.version}${info.builtAt ? ' · ' + info.builtAt : ''}`));
    if (fk) {
      let el = nav.querySelector(`[data-focus-key="${fk}"]`);
      if (!el) { const id = fk.split(':')[2]; el = nav.querySelector(`[data-focus-key$=":${id}"][data-focus-key^="${fk.split(':')[0]}:"]`); }
      if (el) el.focus();
    }
  }
  /** 現在のツールの強調表示だけを更新（作り直さない） */
  function markActive() {
    for (const a of nav.querySelectorAll('a.nav-item')) {
      const on = !!current && a.dataset.id === current.id;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }
  function togglePin(id) {
    pins = pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id];
    store.set('pins', pins);
    renderNav();
    if (current && current.id === id) updatePinBtn();
    toast(pins.includes(id) ? 'ピン留めしました' : 'ピン留めを解除しました', 'info', 1200);
  }
  let pinBtn = null;
  function updatePinBtn() {
    if (!pinBtn || !current) return;
    const on = pins.includes(current.id);
    pinBtn.textContent = on ? '★ ピン留め中' : '☆ ピン留め';
    pinBtn.setAttribute('aria-pressed', String(on));
  }

  function renderHome() {
    current = null;
    document.title = 'Offline DevToolbox';
    replace(main,
      h('div', { class: 'home' },
        h('h1', null, 'Offline DevToolbox'),
        h('p', { class: 'lead' }, '完全オフラインで動くエンジニア向けツール集。入力データはこのブラウザの外へ一切送信されません。'),
        h('p', { class: 'hint' }, h('kbd', null, isMac ? '⌘K' : 'Ctrl+K'), ' でツールを検索、', h('kbd', null, 'Alt+1〜9'), ' でピン留めしたツールを開く、', h('kbd', null, isMac ? '⌘⇧C' : 'Ctrl+Shift+C'), ' で主な出力をコピー。'),
        ...CATEGORIES.map((c) => h('section', { class: 'home-cat' }, h('h2', null, c.label),
          h('div', { class: 'cards' }, TOOLS.filter((t) => t.category === c.id).map((t) => h('a', { class: 'tool-card', href: '#/' + t.id },
            h('span', { class: 'tc-icon', 'aria-hidden': 'true' }, t.icon), h('span', { class: 'tc-title' }, t.title), h('span', { class: 'tc-desc' }, t.desc))))))));
  }

  function go(id) {
    const target = id ? '#/' + id : '#/';
    if (location.hash !== target) location.hash = target; else route();
  }

  // 各ツールの DOM をセッション中キャッシュし、ツールを切り替えても入力内容を保持する（永続化はしない: D7）
  const views = new Map();
  function route() {
    let id = '';
    try { id = decodeURIComponent((location.hash || '').replace(/^#\/?/, '')); } catch (_) { id = ''; } // 壊れた %xx でも起動する
    toggleNav(false);
    const t = byId.get(id);
    if (current && views.has(current.id)) { const v = views.get(current.id); if (v.onHide) try { v.onHide(); } catch (_) { /* noop */ } }
    if (!t) { renderHome(); markActive(); return; }
    current = t;
    store.set('last', t.id);
    document.title = `${t.title} — Offline DevToolbox`;
    let v = views.get(t.id);
    if (!v) {
      const body = h('div', { class: 'tool-body' });
      const pin = h('button', { type: 'button', class: 'btn btn-sm btn-ghost', on: { click: () => togglePin(t.id) } });
      const reset = h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: 'このツールを初期状態に戻す', on: { click: () => { const old = views.get(t.id); if (old && old.dispose) old.dispose(); views.delete(t.id); route(); } } }, '↺ リセット');
      const el = h('div', { class: 'tool' },
        h('div', { class: 'tool-head' }, h('h1', null, h('span', { class: 'th-icon', 'aria-hidden': 'true' }, t.icon), t.title), pin, reset),
        h('p', { class: 'tool-desc' }, t.desc), body);
      v = { el, pin };
      try {
        const ret = t.render(body);
        if (typeof ret === 'function') v.dispose = ret;
        else if (ret && typeof ret === 'object') Object.assign(v, ret);
      } catch (e) {
        replace(body, h('div', { class: 'msg msg-error' }, `ツールの初期化に失敗しました: ${e.message}`));
      }
      views.set(t.id, v);
    } else if (v.onShow) { try { v.onShow(); } catch (_) { /* noop */ } }
    pinBtn = v.pin;
    replace(main, v.el);
    updatePinBtn();
    markActive();
    main.scrollTop = 0;
    const first = v.el.querySelector('.tool-body textarea:not([readonly]), .tool-body input.input');
    if (first && window.innerWidth > 820) first.focus({ preventScroll: true });
  }

  // ---- ショートカット一覧ダイアログ ----
  const SHORTCUTS = [
    [isMac ? '⌘K' : 'Ctrl+K', 'コマンドパレット（ツール検索）'], ['/', 'コマンドパレット（入力欄の外で）'],
    ['Alt+1〜9', 'ピン留めした 1〜9 番目のツールを開く（入力欄の外で）'], [isMac ? '⌘⇧C / ⌥⇧C' : 'Ctrl+Shift+C / Alt+Shift+C', '表示中のツールの主な出力をコピー'],
    ['?', 'このショートカット一覧'], ['Tab（入力欄）', '空白 2 個を挿入（Esc → Tab でフォーカス移動）'], ['← →', 'セグメントボタンの切り替え'], ['Esc', 'ダイアログ・メニューを閉じる'],
  ];
  let helpPrev = null;
  const helpClose = h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => closeHelp() } }, '閉じる');
  const help = h('div', { class: 'pal-overlay', hidden: true, on: { mousedown: (e) => { if (e.target === help) closeHelp(); }, keydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); closeHelp(); } else if (e.key === 'Tab') { e.preventDefault(); helpClose.focus(); } } } },
    h('div', { class: 'pal help-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'help-title' },
      h('div', { class: 'help-head' }, h('h2', { id: 'help-title' }, 'キーボードショートカット'), helpClose),
      h('table', { class: 'kv compact' }, h('tbody', null, SHORTCUTS.map(([k, d]) => h('tr', null, h('th', { scope: 'row' }, h('kbd', null, k)), h('td', null, d)))))));
  document.body.appendChild(help);
  function openHelp() { if (palette.isOpen()) palette.close(); helpPrev = document.activeElement; help.hidden = false; helpClose.focus(); }
  function closeHelp() { help.hidden = true; if (helpPrev && helpPrev.focus) helpPrev.focus(); }

  // ---- ショートカット ----
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    // macOS ではテキスト入力中の Ctrl+K（行末まで削除）を奪わないよう ⌘K のみ
    const palKey = isMac ? (e.metaKey && !e.ctrlKey) : (e.ctrlKey && !e.metaKey);
    if (palKey && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if (!help.hidden) closeHelp(); palette.toggle(); return; }
    // Ctrl+Shift+C は Chrome の DevTools と競合し得るため Alt+Shift+C も同じ動作にする
    if (((mod && e.shiftKey && !e.altKey) || (e.altKey && e.shiftKey && !mod)) && e.code === 'KeyC' && current) {
      // 主な出力（最初の出力欄、なければ結果表の先頭）をコピー
      const v = views.get(current.id);
      // 優先順位: data-primary を付けた結果 → 出力欄 → 結果表の先頭（「現在時刻」などの補助表は除く）
      const custom = v && typeof v.primary === 'function' ? String(v.primary() || '') : '';
      const prim = v && v.el.querySelector('[data-primary]');
      const primText = prim ? (prim.tagName === 'TEXTAREA' ? prim.value : (prim.querySelector('.kv-text') || prim).textContent) : '';
      const ta = v && [...v.el.querySelectorAll('.pane-out textarea')].find((t) => t.value !== '');
      const kv = v && v.el.querySelector('.kv:not(.compact) .kv-text');
      const text = custom || primText || (ta ? ta.value : kv ? kv.textContent : '');
      e.preventDefault();
      doCopy(text, custom || primText ? '結果' : ta ? '出力' : kv ? '先頭の値' : '');
      return;
    }
    if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { toggleNav(false); return; }
    const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
    if (e.altKey && !mod && !e.shiftKey && !inField && /^Digit[1-9]$/.test(e.code)) {
      const id = pins[Number(e.code.slice(5)) - 1];
      if (id) { e.preventDefault(); go(id); }
      return;
    }
    if (e.key === '?' && !mod && !palette.isOpen() && !inField && help.hidden) { e.preventDefault(); openHelp(); return; }
    if (e.key === '/' && !palette.isOpen() && !inField && help.hidden) {
      e.preventDefault(); palette.show();
    }
  });

  window.addEventListener('hashchange', route);
  renderNav();
  if (!location.hash || location.hash === '#') {
    const last = store.get('last', null, (v) => v === null || typeof v === 'string');
    if (last && byId.has(last)) location.replace('#/' + last);
  }
  route();
}

module.exports = { start };
