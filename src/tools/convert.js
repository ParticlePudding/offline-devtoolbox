'use strict';
const { debounce } = require('../ui/dom.js');
const C = require('../ui/components.js');
const CV = require('../core/convert.js');

const SAMPLE = `# サーバー設定
servers:
  - name: web-01
    ip: 10.0.0.1
    roles: [web, api]
  - name: db-01
    ip: 10.0.0.2
    roles: [db]
enabled: true
`;

module.exports = {
  id: 'convert', title: 'JSON / YAML / CSV 変換', category: 'data', icon: '⇄',
  desc: 'JSON・YAML・CSV を相互変換（入力形式は自動判定）',
  keywords: 'json yaml yml csv tsv convert 変換 相互',
  render(root) {
    let from = 'auto', to = 'json', unflatten = false, formulaGuard = false, bom = true;
    const err = C.errorBox();
    const warn = C.infoBox('warn');
    const out = C.outputPane({ bom: () => to === 'csv' && bom, filename: () => `converted.${to === 'yaml' ? 'yaml' : to}`, label: '出力', rows: 18, wrap: false });
    const inp = C.inputPane({ label: '入力', rows: 18, sample: SAMPLE, wrap: false, onInput: () => run(),
      file: (bytes, f, ta) => { ta.value = C.bytesToText(bytes); const ext = (f.name.split('.').pop() || '').toLowerCase(); if (['json', 'yaml', 'yml', 'csv', 'tsv'].includes(ext)) { from = ext === 'yml' ? 'yaml' : ext === 'tsv' ? 'csv' : ext; fromSel.value = from; } run.flush(); } });
    const run = debounce(() => {
      const text = inp.get();
      if (text.trim() === '') { err.hide(); warn.hide(); out.set(''); out.meta(''); return; }
      try {
        const r = CV.convert(text, from, to, { unflatten, formulaGuard });
        err.hide();
        out.set(r.output);
        out.meta(`${(r.from || '').toUpperCase()} → ${to.toUpperCase()}`);
        if (r.warnings.length) warn.show(r.warnings); else warn.hide();
      } catch (e) {
        out.set(''); out.meta(''); warn.hide();
        err.show(e.message);
      }
    }, 200);
    const fromSel = C.select([['auto', '自動判定'], ['json', 'JSON'], ['yaml', 'YAML'], ['csv', 'CSV/TSV']], from, (v) => { from = v; run.flush(); }, { label: '入力形式' });
    const toSeg = C.segmented([['json', 'JSON'], ['yaml', 'YAML'], ['csv', 'CSV']], to, (v) => { to = v; run.flush(); }, { label: '出力形式' });
    const swap = C.button('⇅ 出力を入力へ', () => { if (!out.get()) return; inp.set(out.get()); from = to; fromSel.value = to; to = to === 'json' ? 'yaml' : 'json'; toSeg.set(to); run.flush(); }, { small: true, title: '出力を入力欄に移して逆変換' });
    root.append(
      C.row(C.field('入力形式', fromSel, { class: 'inline' }), C.field('出力形式', toSeg, { class: 'inline' }), swap),
      C.row(C.checkbox('CSV→: ドット区切りキーをネストに戻す', unflatten, (v) => { unflatten = v; run.flush(); }),
        C.checkbox('→CSV: 保存時に BOM を付ける（日本語版 Excel 向け）', bom, (v) => { bom = v; }),
        C.checkbox('→CSV: 数式インジェクション対策（= + - @ 始まりに \' を付与）', formulaGuard, (v) => { formulaGuard = v; run.flush(); })),
      err.el, warn.el,
      C.grid2(inp.el, out.el),
    );
  },
};
