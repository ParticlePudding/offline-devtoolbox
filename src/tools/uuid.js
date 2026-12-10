'use strict';
const { h, debounce } = require('../ui/dom.js');
const C = require('../ui/components.js');
const G = require('../core/gen.js');

module.exports = {
  id: 'uuid', title: 'UUID 生成・解析', category: 'time', icon: 'ID',
  desc: 'UUID v4（ランダム）/ v7（時刻順・単調増加）の一括生成と、UUID のバージョン・タイムスタンプ解析',
  keywords: 'uuid guid v4 v7 generate ulid 生成 識別子',
  render(root) {
    let ver = 'v7', n = 5, upper = false, hyphen = true, braces = false;
    const out = C.outputPane({ filename: 'uuids.txt', label: '生成結果', rows: 10 });
    function gen() {
      const list = [];
      for (let i = 0; i < n; i++) {
        let u = ver === 'v4' ? G.uuidv4() : G.uuidv7();
        if (!hyphen) u = u.replace(/-/g, '');
        if (upper) u = u.toUpperCase();
        if (braces) u = `{${u}}`;
        list.push(u);
      }
      out.set(list.join('\n'));
      out.meta(`${n} 件`);
    }
    const cnt = C.textInput({ type: 'number', value: String(n), min: 1, max: 10000, label: '件数', onInput: (v) => { n = Math.max(1, Math.min(10000, Number(v) || 1)); } });
    const parseIn = C.textInput({ placeholder: 'UUID を貼り付けると解析します', label: 'UUID 解析', onInput: () => parse() });
    const parseTable = C.kvTable();
    const parse = debounce(() => {
      const s = parseIn.value.trim();
      if (!s) { parseTable.set([]); return; }
      try {
        const r = G.parseUUID(s);
        parseTable.set([['正規化', r.uuid], ['バージョン', `v${r.version}`, r.note], ['バリアント', r.variant], r.time ? ['埋め込み時刻 (UTC)', r.time, `${r.timestampMs} ms`] : null]);
      } catch (e) { parseTable.set([['エラー', e.message]]); }
    }, 100);
    root.append(
      C.row(C.segmented([['v7', 'v7（時刻順・推奨）'], ['v4', 'v4（ランダム）']], ver, (v) => { ver = v; gen(); }, { label: 'バージョン' }),
        C.field('件数', cnt, { class: 'inline narrow' }),
        C.button('生成', gen, { primary: true })),
      C.row(C.checkbox('大文字', upper, (v) => { upper = v; gen(); }), C.checkbox('ハイフン', hyphen, (v) => { hyphen = v; gen(); }), C.checkbox('{ } で囲む', braces, (v) => { braces = v; gen(); })),
      out.el,
      C.section('UUID 解析', C.row(C.field('UUID', parseIn, { class: 'grow' })), parseTable),
      h('div', { class: 'hint' }, 'crypto.getRandomValues による暗号論的乱数を使用。v7 は同一ミリ秒内でもソート順が保証されます。'),
    );
    cnt.addEventListener('keydown', (e) => { if (e.key === 'Enter') gen(); });
    gen();
  },
};
