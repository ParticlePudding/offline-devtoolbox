'use strict';
const { debounce } = require('../ui/dom.js');
const C = require('../ui/components.js');
const T = require('../core/text.js');

module.exports = {
  id: 'lines', title: '行ソート・重複削除', category: 'data', icon: '≡',
  desc: '行のソート（自然順・長さ順・逆順・シャッフル）、重複削除、空行削除、前後空白除去',
  keywords: 'sort uniq dedupe lines shuffle trim 行 ソート 重複 削除 並び替え',
  render(root) {
    const o = { sort: 'none', dedupe: true, ignoreCase: false, trim: false, removeEmpty: false };
    const out = C.outputPane({ filename: 'lines.txt', label: '結果', rows: 18 });
    const inp = C.inputPane({ label: '入力', rows: 18, sample: 'banana\nApple\nfile10.txt\nfile2.txt\nbanana\n\napple\n', onInput: () => run() });
    const run = debounce(() => {
      const r = T.processLines(inp.get(), o);
      out.set(r.text);
      out.meta(`${r.before} 行 → ${r.after} 行${r.removedDup ? `（重複 ${r.removedDup} 件削除）` : ''}`);
    }, 120);
    const sortSel = C.select([['none', 'ソートしない'], ['asc', '昇順（辞書順）'], ['desc', '降順（辞書順）'], ['natural', '自然順（file2 < file10）'], ['natural-desc', '自然順・降順'], ['length', '長さ順'], ['reverse', '行を逆順に'], ['shuffle', 'シャッフル']], o.sort, (v) => { o.sort = v; run.flush(); }, { label: 'ソート' });
    root.append(
      C.row(C.field('並び替え', sortSel, { class: 'inline' }),
        C.checkbox('重複を削除', o.dedupe, (v) => { o.dedupe = v; run.flush(); }),
        C.checkbox('大文字小文字を区別しない', o.ignoreCase, (v) => { o.ignoreCase = v; run.flush(); }),
        C.checkbox('前後の空白を除去', o.trim, (v) => { o.trim = v; run.flush(); }),
        C.checkbox('空行を削除', o.removeEmpty, (v) => { o.removeEmpty = v; run.flush(); }),
        C.button('↻ 再実行', () => run.flush(), { small: true, ghost: true, title: 'シャッフルをやり直す' })),
      C.grid2(inp.el, out.el),
    );
    inp.ta.focus();
  },
};
