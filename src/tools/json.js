'use strict';
const { debounce } = require('../ui/dom.js');
const C = require('../ui/components.js');
const J = require('../core/json.js');

const SAMPLE = '{"name":"DevToolbox","version":1,"tags":["offline","単一HTML"],"nested":{"ok":true,"n":null}}';

module.exports = {
  id: 'json', title: 'JSON 整形・検証', category: 'data', icon: '{}',
  desc: 'JSON の整形・圧縮・キーソート。数値を丸めず保持し、エラー位置を日本語で表示（コメント付き JSONC も可）',
  keywords: 'json format pretty minify validate lint 整形 圧縮 検証',
  render(root) {
    let indent = '2', sortKeys = false, lenient = false;
    const err = C.errorBox();
    const warn = C.infoBox('warn');
    const out = C.outputPane({ filename: 'formatted.json', label: '結果', rows: 18, wrap: false });
    const inp = C.inputPane({ label: 'JSON', rows: 18, sample: SAMPLE, onInput: () => run(), wrap: false,
      file: (bytes, f, ta) => { ta.value = C.bytesToText(bytes); run.flush(); } });
    const run = debounce(() => {
      const text = inp.get();
      if (text.trim() === '') { err.hide(); warn.hide(); out.set(''); out.meta(''); return; }
      const r = J.format(text, { indent: indent === 'tab' ? '\t' : indent === 'min' ? undefined : Number(indent), minify: indent === 'min', sortKeys, lenient });
      if (!r.ok) {
        out.set(''); out.meta(''); warn.hide();
        err.show(r.error.line ? `${r.error.line} 行 ${r.error.column} 列: ${r.error.message}` : r.error.message);
        if (r.error.position !== undefined) {
          const pos = r.error.position, line = r.error.line;
          err.el.appendChild(C.button('エラー位置へ移動', () => jumpTo(inp.ta, pos, line), { small: true, class: 'msg-action' }));
        }
        return;
      }
      err.hide();
      if (r.warnings.length) warn.show(r.warnings.slice(0, 20)); else warn.hide();
      out.set(r.output);
      const st = J.stats(r.value);
      out.meta(`ノード ${st.nodes} / 深さ ${st.depth} / ${r.output.length.toLocaleString()} 文字`);
    }, 150);
    const indentSel = C.segmented([['2', '2スペース'], ['4', '4スペース'], ['tab', 'タブ'], ['min', '圧縮']], indent, (v) => { indent = v; run.flush(); }, { label: 'インデント' });
    root.append(
      C.row(indentSel, C.checkbox('キーをソート', sortKeys, (v) => { sortKeys = v; run.flush(); }),
        C.checkbox('寛容モード（コメント・末尾カンマを許可）', lenient, (v) => { lenient = v; run.flush(); }, { title: 'tsconfig.json や VSCode の settings.json など JSONC を読む場合に' })),
      err.el, warn.el,
      C.grid2(inp.el, out.el),
    );
    inp.ta.focus();
  },
};

/** テキストエリアの指定位置へカーソルを移動し、その行が見えるようにスクロール */
function jumpTo(ta, pos, line) {
  ta.focus();
  try { ta.setSelectionRange(Math.max(0, pos), Math.min(ta.value.length, pos + 1)); } catch (_) { /* noop */ }
  const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
  ta.scrollTop = Math.max(0, (line - 1) * lh - ta.clientHeight / 3);
}
