'use strict';
const { h, debounce, replace } = require('../ui/dom.js');
const C = require('../ui/components.js');
const R = require('../core/regex.js');
const { runRegex } = require('../ui/sandbox.js');

const MAX_TEXT = 500000;

module.exports = {
  id: 'regex', title: '正規表現テスター', category: 'debug', icon: '.*',
  desc: 'マッチのハイライト・キャプチャグループ（名前付き）一覧・置換プレビュー',
  keywords: 'regex regexp regular expression match replace group 正規表現 置換 マッチ',
  render(root) {
    const flags = { g: true, i: false, m: true, s: false, u: true, y: false };
    const err = C.errorBox();
    const warn = C.infoBox('warn');
    const pat = C.textInput({ placeholder: '例: (?<year>\\d{4})-(\\d{2})', label: 'パターン', value: '(?<user>[\\w.+-]+)@(?<domain>[\\w-]+\\.[\\w.]+)', onInput: () => run() });
    const rep = C.textInput({ placeholder: '置換文字列（$1, $<name>, $& が使えます）', label: '置換', value: '$<user> at $<domain>', onInput: () => run() });
    const inp = C.inputPane({ label: 'テスト文字列', rows: 10, value: 'お問い合わせ: support@example.com\n営業: sales.team+jp@corp.example.co.jp\n無効: foo@bar', onInput: () => run() });
    const hl = h('div', { class: 'hl mono', 'aria-label': 'ハイライト結果' });
    const groups = h('div', { class: 'groups' });
    const out = C.outputPane({ filename: 'replaced.txt', label: '置換結果', rows: 6 });
    const summary = h('span', { class: 'pane-meta' });
    const flagBox = h('div', { class: 'row flags' }, Object.keys(flags).map((f) => C.checkbox(f, flags[f], (v) => { flags[f] = v; run.flush(); }, { title: { g: 'global: 全件', i: '大文字小文字を無視', m: 'multiline: ^$ が各行に一致', s: 'dotAll: . が改行に一致', u: 'unicode', y: 'sticky' }[f] })));

    let gen = 0;
    const run = debounce(async () => {
      err.hide(); warn.hide();
      const text = inp.get();
      const fl = Object.keys(flags).filter((f) => flags[f]).join('');
      const my = ++gen;
      if (!pat.value) { replace(hl, text); replace(groups); out.set(''); summary.textContent = ''; return; }
      const c = R.compile(pat.value, fl);
      if (!c.ok) { err.show('パターンエラー: ' + c.error); summary.textContent = ''; replace(hl, text); replace(groups); out.set(''); return; }
      if (text.length > MAX_TEXT) { warn.show(`テキストが大きすぎます（${MAX_TEXT.toLocaleString()} 文字まで）`); return; }
      summary.textContent = '実行中…';
      let m;
      try {
        m = await runRegex({ pattern: pat.value, flags: fl, text, replacement: rep.value, limit: R.MAX_MATCHES });
      } catch (e) {
        if (e.cancelled || my !== gen) return;
        err.show(e.message); summary.textContent = e.timeout ? 'タイムアウト' : ''; replace(hl, text); replace(groups); out.set('');
        return;
      }
      if (my !== gen) return;
      if (R.riskyPattern(c.source)) warn.show('入れ子の量指定子があり、入力によっては非常に遅くなる（ReDoS）可能性があります');
      summary.textContent = `${m.matches.length}${m.truncated ? '+' : ''} 件 / ${m.ms.toFixed(1)} ms`;
      // ハイライト
      const segs = R.segments(text, m.matches);
      replace(hl, ...segs.map((s) => (s.match ? h('mark', { class: ['m' + (s.n % 2), s.empty && 'empty'], title: `#${s.n + 1}` }, s.text) : s.text)));
      // グループ
      replace(groups, m.matches.length === 0 ? h('div', { class: 'hint' }, 'マッチなし') :
        h('table', { class: 'grid-table' },
          h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, '位置'), h('th', null, 'マッチ'), h('th', null, 'グループ'))),
          h('tbody', null, m.matches.slice(0, 500).map((x, i) => h('tr', null,
            h('td', null, String(i + 1)), h('td', { class: 'mono' }, `${x.index}–${x.end}`), h('td', { class: 'mono' }, show(x.text)),
            h('td', { class: 'mono' }, x.groups.map((g) => h('div', null, h('span', { class: 'gname' }, g.name ? `${g.name}` : `$${g.index}`), ' = ', g.text === undefined ? h('em', null, '(未一致)') : show(g.text)))))))),
        m.matches.length > 500 ? h('div', { class: 'hint' }, '先頭 500 件のみ表示') : null);
      out.set(m.replaced === null ? '' : m.replaced);
    }, 150);
    root.append(
      C.row(C.field('パターン', pat, { class: 'grow' })), flagBox, err.el, warn.el,
      inp.el,
      h('div', { class: 'pane' }, h('div', { class: 'pane-head' }, h('span', { class: 'pane-title' }, 'ハイライト'), summary), hl),
      C.section('マッチとグループ', groups),
      C.row(C.field('置換', rep, { class: 'grow' })), out.el,
    );
    run.flush();
    pat.focus();
  },
};

function show(s) { return s === '' ? '(空文字)' : s; }
