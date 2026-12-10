'use strict';
const { h, debounce, replace } = require('../ui/dom.js');
const C = require('../ui/components.js');
const T = require('../core/time.js');

module.exports = {
  id: 'time', title: 'Unix 時刻 / 日時変換', category: 'time', icon: '⏱',
  desc: 'Unix 時刻（秒/ミリ秒/マイクロ秒/ナノ秒を自動判定）と ISO 8601・JST・UTC を相互変換',
  keywords: 'unix timestamp epoch iso8601 date time jst utc 時刻 日時 タイムスタンプ エポック',
  render(root) {
    let unit = 'auto', assumeTz = 'JST', timer = null;
    const startTimer = () => { if (!timer) { tick(); timer = setInterval(tick, 1000); } };
    const stopTimer = () => { clearInterval(timer); timer = null; };
    const err = C.errorBox();
    const table = C.kvTable(null, { primary: true });
    const kind = h('div', { class: 'hint' });
    const altBox = h('div', { class: 'msg msg-info', hidden: true });
    const nowTable = C.kvTable(null, { class: 'compact', live: true });
    const input = C.textInput({ placeholder: '例: 1700000000 / 1700000000123 / 2025-01-01T09:00:00+09:00 / 2025-01-01 12:00 / now', label: '日時', onInput: () => run() });
    const run = debounce(() => {
      err.hide();
      const s = input.value.trim();
      if (!s) { table.set([]); kind.textContent = ''; return; }
      try {
        const r = T.parse(s, { unit, assumeTz });
        const d = T.describe(r.ms, { subMs: r.subMs });
        kind.textContent = `解釈: ${r.kind}${r.unit ? `（単位: ${{ s: '秒', ms: 'ミリ秒', us: 'マイクロ秒', ns: 'ナノ秒' }[r.unit]}）` : ''}`;
        if (r.alt) {
          replace(altBox, `別の解釈: ${r.alt.kind} → ${T.formatJa(r.alt.ms, 'JST')}（JST）  `,
            C.button('この解釈で変換', () => { input.value = T.formatISO(r.alt.ms, 'JST', false); run.flush(); }, { small: true }));
          altBox.hidden = false;
        } else altBox.hidden = true;
        table.set([
          ['JST', d.isoJST, d.jaJST], ['UTC', d.isoUTC, d.jaUTC], ['ローカル', d.isoLocal, `UTC${d.localOffset}`],
          ['Unix 秒', d.unixSec], ['Unix ミリ秒', d.unixMs], ['Unix マイクロ秒', d.unixUs], ['Unix ナノ秒', d.unixNs],
          ['RFC 2822', d.rfc2822], ['相対', d.relative], ['ISO 週 / 年内通算日', `${d.isoWeek} / ${d.dayOfYear} 日目`],
        ]);
      } catch (e) { err.show(e.message); table.set([]); kind.textContent = ''; altBox.hidden = true; }
    }, 100);
    function tick() {
      const now = Date.now();
      nowTable.set([['現在 (Unix 秒)', String(Math.floor(now / 1000))], ['現在 (ミリ秒)', String(now)], ['現在 (JST)', T.formatISO(now, 'JST', false)]]);
    }
    startTimer();
    root.append(
      C.section('現在時刻', nowTable),
      C.row(C.field('変換する日時', input, { class: 'grow' }), C.button('現在', () => { input.value = String(Math.floor(Date.now() / 1000)); run.flush(); }, { small: true })),
      C.row(
        C.field('数値の単位', C.select([['auto', '自動判定'], ['s', '秒'], ['ms', 'ミリ秒'], ['us', 'マイクロ秒'], ['ns', 'ナノ秒']], unit, (v) => { unit = v; run.flush(); }, { label: '単位' }), { class: 'inline' }),
        C.field('TZ 指定なしの日時', C.segmented([['JST', 'JST'], ['UTC', 'UTC'], ['local', 'ローカル']], assumeTz, (v) => { assumeTz = v; run.flush(); }, { label: 'タイムゾーン' }), { class: 'inline' })),
      kind, altBox, err.el, table,
    );
    input.value = String(Math.floor(Date.now() / 1000));
    run.flush();
    input.focus(); input.select();
    return { onShow: startTimer, onHide: stopTimer, dispose: stopTimer };
  },
};
