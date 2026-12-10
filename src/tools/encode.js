'use strict';
const { h, debounce, replace } = require('../ui/dom.js');
const C = require('../ui/components.js');
const E = require('../core/encode.js');
const HX = require('../core/hex.js');

const MODES = [
  ['base64', 'Base64'], ['base64url', 'Base64URL'], ['url', 'URL'], ['html', 'HTML実体参照'], ['unicode', 'Unicode'],
];

module.exports = {
  id: 'encode', title: 'エンコード / デコード', category: 'data', icon: '%',
  desc: 'Base64・URL・HTML 実体参照・Unicode エスケープの相互変換と文字情報',
  keywords: 'base64 url percent encode decode html entity unicode escape エンコード デコード 文字コード',
  render(root) {
    let mode = 'base64', dir = 'enc', uniStyle = 'js', urlMode = 'component', htmlNonAscii = false, uniAll = false;
    const err = C.errorBox();
    const info = C.infoBox('info');
    const out = C.outputPane({ filename: 'encoded.txt', label: '結果', rows: 12 });
    const inp = C.inputPane({ label: '入力', rows: 12, onInput: () => run(),
      file: (bytes) => { if (mode.startsWith('base64') && dir === 'enc') { out.set(E.bytesToBase64(bytes, mode === 'base64url', mode === 'base64')); out.meta(`${C.fmtBytes(bytes.length)} のファイルをエンコード`); } else { inp.set(C.bytesToText(bytes)); run.flush(); } } });
    const charTable = h('div', { class: 'char-table' });
    const counts = C.kvTable(null, { class: 'compact' });

    const opts = h('div', { class: 'row' });
    function renderOpts() {
      const list = [];
      if (mode === 'url') list.push(C.select([['component', 'encodeURIComponent 相当（RFC3986）'], ['uri', 'encodeURI 相当（URL全体）'], ['form', 'フォーム（空白→+）']], urlMode, (v) => { urlMode = v; run.flush(); }, { label: 'URL モード' }));
      if (mode === 'html') list.push(C.checkbox('非ASCII文字も数値参照にする', htmlNonAscii, (v) => { htmlNonAscii = v; run.flush(); }));
      if (mode === 'unicode') {
        list.push(C.select([['auto', '自動（全形式・デコード用）'], ['js', 'JavaScript (\\uXXXX)'], ['es6', 'ES2015 (\\u{X})'], ['python', 'Python (\\U0001XXXX)'], ['html', 'HTML (&#xX;)'], ['codepoint', 'U+XXXX']], uniStyle, (v) => { uniStyle = v; run.flush(); }, { label: '形式' }));
        list.push(C.checkbox('ASCII も含めて全てエスケープ', uniAll, (v) => { uniAll = v; run.flush(); }));
      }
      replace(opts, ...list);
    }

    const run = debounce(() => {
      const text = inp.get();
      err.hide(); info.hide();
      const cc = E.countChars(text);
      counts.set([['文字数（書記素）', cc.graphemes === null ? '—' : cc.graphemes], ['コードポイント', cc.codepoints], ['UTF-16 単位', cc.utf16], ['UTF-8 バイト', cc.utf8Bytes], ['行数', cc.lines]]);
      renderChars(text);
      if (text === '') { out.set(''); out.meta(''); return; }
      try {
        let r;
        if (mode === 'base64' || mode === 'base64url') {
          if (dir === 'enc') r = E.base64Encode(text, { urlSafe: mode === 'base64url', pad: mode === 'base64' });
          else {
            const d = E.base64Decode(text);
            if (d.isText) r = d.text;
            else { r = HX.toHexString(d.bytes, ' '); info.show('デコード結果が UTF-8 テキストではないため 16 進で表示しています（Hex ダンプツールで詳しく見られます）'); }
            out.meta(`${C.fmtBytes(d.bytes.length)}`);
          }
        } else if (mode === 'url') {
          if (dir === 'enc') r = E.urlEncode(text, { mode: urlMode });
          else {
            r = E.urlDecode(text, { plusAsSpace: urlMode === 'form' });
            try { const u = E.parseURL(text.trim()); if (u.params.length) info.show(['クエリパラメータ:', ...u.params.map(([k, v]) => `  ${k} = ${v}`)]); } catch (_) { /* URL でなければ無視 */ }
          }
        } else if (mode === 'html') r = dir === 'enc' ? E.htmlEncode(text, { nonAscii: htmlNonAscii }) : E.htmlDecode(text);
        else r = dir === 'enc' ? E.unicodeEscape(text, { style: uniStyle, all: uniAll }) : E.unicodeUnescape(text, { style: uniStyle });
        out.set(r);
        if (!(mode.startsWith('base64') && dir === 'dec')) out.meta(`${r.length.toLocaleString()} 文字`);
      } catch (e) { out.set(''); out.meta(''); err.show(e.message); }
    }, 120);

    function renderChars(text) {
      const list = E.inspectChars(text, 200);
      if (!list.length) { replace(charTable); return; }
      replace(charTable, h('table', { class: 'grid-table' },
        h('thead', null, h('tr', null, h('th', null, '文字'), h('th', null, 'コードポイント'), h('th', null, 'UTF-8'), h('th', null, 'UTF-16'))),
        h('tbody', null, list.map((c) => h('tr', null, h('td', { class: 'mono char-cell' }, visible(c.char)), h('td', { class: 'mono' }, c.codepoint), h('td', { class: 'mono' }, c.utf8), h('td', { class: 'mono' }, c.utf16))))),
      [...text].length > 200 ? h('div', { class: 'hint' }, '先頭 200 文字のみ表示') : null);
    }

    const modeSeg = C.segmented(MODES, mode, (v) => { mode = v; renderOpts(); run.flush(); }, { label: '方式' });
    const dirSeg = C.segmented([['enc', 'エンコード →'], ['dec', '← デコード']], dir, (v) => { dir = v; run.flush(); }, { label: '方向' });
    const swap = C.button('⇅ 入れ替え', () => { inp.set(out.get()); dir = dir === 'enc' ? 'dec' : 'enc'; dirSeg.set(dir); run.flush(); }, { small: true, title: '出力を入力に移し、方向を反転' });
    renderOpts();
    root.append(
      C.row(modeSeg), C.row(dirSeg, swap), opts, err.el, info.el,
      C.grid2(inp.el, out.el),
      h('details', { class: 'card' }, h('summary', null, '文字情報（コードポイント・UTF-8/16）'), counts, charTable),
    );
    inp.ta.focus();
  },
};

function visible(ch) {
  const cp = ch.codePointAt(0);
  if (cp === 0x20) return '␠';
  if (cp === 0x0a) return '↵';
  if (cp === 0x09) return '⇥';
  if (cp < 0x20 || cp === 0x7f) return '␀';
  return ch;
}
