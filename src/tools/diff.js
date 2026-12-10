'use strict';
const { h, debounce, replace, download } = require('../ui/dom.js');
const C = require('../ui/components.js');
const D = require('../core/diff.js');

const MAX_ROWS_RENDER = 5000;

module.exports = {
  id: 'diff', title: 'テキスト Diff', category: 'debug', icon: '±',
  desc: '行単位の差分＋変更行内の文字単位ハイライト、unified diff 出力',
  keywords: 'diff compare 比較 差分 unified patch',
  render(root) {
    const o = { ignoreWhitespace: false, ignoreCase: false, view: 'split', intra: 'char', onlyChanges: false };
    const a = C.inputPane({ label: '変更前 (A)', rows: 10, value: 'function hello(name) {\n  console.log("Hello, " + name);\n  return true;\n}\n', onInput: () => schedule(), wrap: false,
      file: (b, f, ta) => { ta.value = C.bytesToText(b); schedule(true); } });
    const b = C.inputPane({ label: '変更後 (B)', rows: 10, value: 'function hello(name, greeting = "Hello") {\n  console.log(`${greeting}, ${name}`);\n  return true;\n}\n// end\n', onInput: () => schedule(), wrap: false,
      file: (bb, f, ta) => { ta.value = C.bytesToText(bb); schedule(true); } });
    const stats = h('div', { class: 'diff-stats', 'aria-live': 'polite' });
    const view = h('div', { class: 'diff-view mono' });
    const warn = C.infoBox('warn');
    let lastUnified = '';
    const AUTO_LIMIT = 200000; // これを超える入力は自動比較せず「比較」ボタンで実行（打鍵ごとの停止を防ぐ）
    const runBtn = C.button('比較する', () => run.flush(), { primary: true, small: true });
    const bigNote = h('div', { class: 'msg msg-info', hidden: true }, `入力が大きいため自動比較を停止しています（${(AUTO_LIMIT / 1000).toFixed(0)}K 文字超）。`, runBtn);
    /** 自動比較の入口。大きな入力では予約済みの比較も取り消し、ボタンでの実行を待つ */
    function schedule(now) {
      lastUnified = '';
      const big = a.get().length + b.get().length > AUTO_LIMIT;
      bigNote.hidden = !big;
      if (big) { run.cancel(); return; }
      if (now) run.flush(); else run();
    }

    const run = debounce(() => {
      warn.hide(); bigNote.hidden = true;
      const r = D.diffLines(a.get(), b.get(), o);
      lastUnified = '';
      const s = r.stats;
      replace(stats, h('span', { class: 'st-add' }, `+${s.add}`), ' ', h('span', { class: 'st-del' }, `−${s.del}`), ' ', h('span', { class: 'st-mod' }, `~${s.mod}`), ` / 同一 ${s.eq} 行`,
        s.add + s.del + s.mod === 0 ? h('strong', null, r.notices.length ? '　行の内容は同一です' : '　差分はありません') : null);
      const msgs = [...r.notices];
      if (r.fallback) msgs.push('一部の区間は差分が大きすぎるため、ブロック単位の置換として表示しています（最小差分ではありません）');
      let rows = r.rows;
      if (o.onlyChanges) rows = collapse(rows);
      if (rows.length > MAX_ROWS_RENDER) { msgs.push(`表示行が多いため先頭 ${MAX_ROWS_RENDER.toLocaleString()} 行のみ表示しています（unified diff のコピーは全体が対象）`); rows = rows.slice(0, MAX_ROWS_RENDER); }
      if (msgs.length) warn.show(msgs);
      replace(view, o.view === 'split' ? renderSplit(rows) : renderUnifiedView(rows));
    }, 200);

    function unifiedText() { return lastUnified || (lastUnified = D.unified(a.get(), b.get(), Object.assign({ aName: 'A', bName: 'B' }, o))); }
    function collapse(rows) {
      const keep = new Set();
      rows.forEach((r, i) => { if (r.type !== 'eq') for (let k = i - 3; k <= i + 3; k++) keep.add(k); });
      const out = []; let skipped = 0;
      rows.forEach((r, i) => {
        if (keep.has(i)) { if (skipped) { out.push({ type: 'skip', n: skipped }); skipped = 0; } out.push(r); } else skipped++;
      });
      if (skipped) out.push({ type: 'skip', n: skipped });
      return out;
    }

    function intraline(x, y) {
      if (x.length + y.length > 20000) return [[x], [y]]; // 極端に長い行は行内差分を省略（計算量対策）
      const parts = o.intra === 'word' ? D.diffWords(x, y) : D.diffChars(x, y);
      const left = [], right = [];
      for (const p of parts) {
        if (p.op === 'eq') { left.push(p.text); right.push(p.text); }
        else if (p.op === 'del') left.push(h('del', null, p.text));
        else right.push(h('ins', null, p.text));
      }
      return [left, right];
    }
    function renderSplit(rows) {
      return h('table', { class: 'diff split' }, h('tbody', null, rows.map((r) => {
        if (r.type === 'skip') return h('tr', { class: 'skip' }, h('td', { colspan: '4' }, `⋯ ${r.n} 行省略 ⋯`));
        let la = r.a, rb = r.b;
        if (r.type === 'mod' && o.intra !== 'none') [la, rb] = intraline(r.a, r.b);
        return h('tr', { class: 'r-' + r.type },
          h('td', { class: 'ln' }, r.aNo || ''), h('td', { class: ['code', (r.type === 'del' || r.type === 'mod') && 'del'] }, la === null ? '' : la),
          h('td', { class: 'ln' }, r.bNo || ''), h('td', { class: ['code', (r.type === 'ins' || r.type === 'mod') && 'ins'] }, rb === null ? '' : rb));
      })));
    }
    function renderUnifiedView(rows) {
      const trs = [];
      for (const r of rows) {
        if (r.type === 'skip') { trs.push(h('tr', { class: 'skip' }, h('td', { colspan: '4' }, `⋯ ${r.n} 行省略 ⋯`))); continue; }
        if (r.type === 'eq') { trs.push(h('tr', null, h('td', { class: 'ln' }, r.aNo), h('td', { class: 'ln' }, r.bNo), h('td', { class: 'sig' }, ' '), h('td', { class: 'code' }, r.a))); continue; }
        let la = r.a, rb = r.b;
        if (r.type === 'mod' && o.intra !== 'none') [la, rb] = intraline(r.a, r.b);
        if (r.a !== null) trs.push(h('tr', { class: 'r-del' }, h('td', { class: 'ln' }, r.aNo), h('td', { class: 'ln' }), h('td', { class: 'sig' }, '−'), h('td', { class: 'code del' }, la)));
        if (r.b !== null) trs.push(h('tr', { class: 'r-ins' }, h('td', { class: 'ln' }), h('td', { class: 'ln' }, r.bNo), h('td', { class: 'sig' }, '+'), h('td', { class: 'code ins' }, rb)));
      }
      return h('table', { class: 'diff unified' }, h('tbody', null, trs));
    }

    root.append(
      C.grid2(a.el, b.el),
      C.row(
        C.segmented([['split', '左右'], ['unified', '上下']], o.view, (v) => { o.view = v; schedule(true); }, { label: '表示' }),
        C.select([['char', '文字単位'], ['word', '単語単位'], ['none', '行内差分なし']], o.intra, (v) => { o.intra = v; schedule(true); }, { label: '行内差分' }),
        C.checkbox('空白の差を無視', o.ignoreWhitespace, (v) => { o.ignoreWhitespace = v; schedule(true); }),
        C.checkbox('大文字小文字を無視', o.ignoreCase, (v) => { o.ignoreCase = v; schedule(true); }),
        C.checkbox('変更箇所のみ', o.onlyChanges, (v) => { o.onlyChanges = v; schedule(true); }),
        C.button('⇄ 入れ替え', () => { const t = a.get(); a.set(b.get()); b.set(t); schedule(true); }, { small: true }),
        C.copyButton(() => unifiedText(), 'unified diff', { text: 'unified diff をコピー' }),
        C.button('.patch を保存', () => { const t = unifiedText(); if (t) download('diff.patch', t, 'text/x-diff;charset=utf-8'); }, { small: true, title: 'unified diff をファイルとして保存' })),
      bigNote, stats, warn.el, view,
    );
    schedule(true);
    return { primary: () => unifiedText() };
  },
};
