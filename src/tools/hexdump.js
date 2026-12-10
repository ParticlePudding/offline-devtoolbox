'use strict';
const { h, debounce } = require('../ui/dom.js');
const C = require('../ui/components.js');
const HX = require('../core/hex.js');
const E = require('../core/encode.js');

module.exports = {
  id: 'hexdump', title: 'Hex ダンプ & ASCII', category: 'binary', icon: '0x',
  desc: 'テキスト・16進・Base64・ファイルを Hex ダンプ（オフセット＋ASCII）表示',
  keywords: 'hex dump xxd hexdump binary ascii バイナリ 16進',
  render(root) {
    let src = 'text', width = 16, upper = false;
    let fileBytes = null, fileName = '', fileSize = 0, fileObj = null, offset = 0;
    const MAX_SHOW = 256 * 1024;
    const err = C.errorBox();
    const out = C.outputPane({ filename: 'hexdump.txt', label: 'ダンプ', rows: 20, wrap: false, class: 'dump' });
    const inp = C.inputPane({ label: '入力', rows: 8, onInput: () => { fileBytes = null; run(); },
      fileRaw: true, dropFile: (_, f) => loadFile(f), file: (_, f) => loadFile(f) });
    async function loadFile(f, off = 0) {
      // 表示する範囲だけを読む（巨大ファイルでもメモリを消費しない）
      fileObj = f; offset = Math.max(0, Math.min(off, Math.max(0, f.size - 1)));
      fileBytes = new Uint8Array(await f.slice(offset, offset + MAX_SHOW).arrayBuffer());
      fileName = f.name; fileSize = f.size; offIn.value = '0x' + offset.toString(16).toUpperCase();
      inp.set(''); inp.ta.placeholder = `ファイル: ${f.name}（${C.fmtBytes(f.size)}）`; run.flush();
    }
    const run = debounce(() => {
      err.hide();
      let bytes;
      try {
        if (fileBytes) bytes = fileBytes;
        else if (src === 'text') bytes = E.utf8Encode(inp.get());
        else if (src === 'hex') bytes = HX.parseHex(inp.get());
        else bytes = E.base64ToBytes(inp.get());
      } catch (e) { err.show(e.message); out.set(''); out.meta(''); return; }
      const r = HX.dump(bytes, { width, upper, maxBytes: MAX_SHOW, base: fileBytes ? offset : 0 });
      out.set(r.text);
      const total = fileBytes ? fileSize : r.total;
      out.meta(`${fileBytes ? fileName + ' / ' : ''}${C.fmtBytes(total)}${total > r.shown ? `（${fileBytes ? `0x${offset.toString(16).toUpperCase()} から` : '先頭'} ${C.fmtBytes(r.shown)} を表示）` : ''}`);
    }, 150);
    const offIn = C.textInput({ placeholder: '0x0', label: '表示開始オフセット', onEnter: (v) => { if (!fileObj) return; const n = Number(v.trim()); if (Number.isFinite(n) && n >= 0) loadFile(fileObj, Math.floor(n)); } });
    const offRow = C.row(C.field('ファイルの表示開始位置（Enter で移動、0x 可）', offIn, { class: 'inline' }),
      C.button('◀ 前', () => fileObj && loadFile(fileObj, offset - MAX_SHOW), { small: true }), C.button('次 ▶', () => fileObj && offset + MAX_SHOW < fileSize && loadFile(fileObj, offset + MAX_SHOW), { small: true }));
    root.append(
      C.row(
        C.field('入力の種類', C.segmented([['text', 'テキスト(UTF-8)'], ['hex', '16進'], ['b64', 'Base64']], src, (v) => { src = v; fileBytes = null; inp.ta.placeholder = ''; run.flush(); }, { label: '入力の種類' }), { class: 'inline' }),
        C.field('幅', C.select([['8', '8'], ['16', '16'], ['32', '32']], String(width), (v) => { width = Number(v); run.flush(); }, { label: '1行のバイト数' }), { class: 'inline' }),
        C.checkbox('大文字', upper, (v) => { upper = v; run.flush(); })),
      h('div', { class: 'hint' }, 'ファイルは入力欄へドラッグ＆ドロップでも読み込めます（データは外部に送信されません）'),
      err.el, inp.el, offRow, out.el,
    );
    run.flush();
  },
};
