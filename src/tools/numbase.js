'use strict';
const { h, debounce, replace } = require('../ui/dom.js');
const C = require('../ui/components.js');
const N = require('../core/numbase.js');

module.exports = {
  id: 'numbase', title: '進数・ビット変換', category: 'binary', icon: '01',
  desc: '2/8/10/16進変換、ビット幅、2の補数、エンディアン反転、ビットフラグ、IEEE754',
  keywords: 'radix base hex binary octal decimal twos complement endian bit flag 進数 補数 ビット エンディアン float',
  render(root) {
    let base = 'auto', width = 32;
    let current = null;
    const err = C.errorBox();
    const warn = C.infoBox('warn');
    const table = C.kvTable();
    const bits = h('div', { class: 'bitgrid', role: 'group', 'aria-label': 'ビットフラグ（クリックで反転）' });
    const input = C.textInput({ placeholder: '例: 255, 0xFF, 0b1010, -1, 1_000_000', label: '値', onInput: () => run() });
    const run = debounce(() => {
      const s = input.value;
      err.hide(); warn.hide();
      if (s.trim() === '') { table.set([]); replace(bits); current = null; return; }
      let v;
      try { v = N.parseBig(s, base === 'auto' ? undefined : Number(base)); } catch (e) { err.show(e.message); return; }
      current = v;
      show(v);
    }, 100);
    function show(v) {
      const r = N.analyze(v, width);
      if (r.overflow) warn.show(`値が ${width} ビットの範囲を超えているため、下位 ${width} ビットに切り詰めて表示しています`);
      table.set([
        ['10進（符号なし）', r.unsigned], ['10進（符号付き）', r.signed], ['16進', '0x' + r.hex], ['8進', '0o' + r.oct],
        ['2進', r.binGrouped],
        ['バイト列 (BE)', r.bytesBE], ['バイト列 (LE)', r.bytesLE],
        ['エンディアン反転', '0x' + r.swappedHex, `= ${r.swappedUnsigned}（符号付き ${r.swappedSigned}）`],
        ['1の補数 (NOT)', '0x' + r.onesComplement],
        ['立っているビット', r.bitsSet.length ? r.bitsSet.join(', ') : 'なし', `popcount = ${r.popcount}`],
        r.float !== undefined ? [`float${width} として解釈`, String(r.float)] : null,
      ]);
      const u = BigInt(r.unsigned);
      const flip = (bit) => { const nv = u ^ (1n << BigInt(bit)); current = nv; input.value = '0x' + nv.toString(16).toUpperCase(); base = 'auto'; baseSel.value = 'auto'; show(nv); };
      const groups = [];
      for (let byte = width / 8 - 1; byte >= 0; byte--) {
        const btns = [];
        for (let k = 7; k >= 0; k--) {
          const bit = byte * 8 + k;
          const on = (u >> BigInt(bit)) & 1n;
          btns.push(h('button', { type: 'button', class: ['bit', on && 'on'], title: `bit ${bit}（クリックで反転）`, 'aria-pressed': String(!!on), 'aria-label': `bit ${bit}`, on: { click: () => flip(bit) } }, on ? '1' : '0'));
        }
        groups.push(h('div', { class: 'byte' }, h('div', { class: 'byte-label mono' }, `${byte * 8 + 7}–${byte * 8}`), h('div', { class: 'byte-bits' }, btns)));
      }
      replace(bits, ...groups);
    }
    const baseSel = C.select([['auto', '自動 (0x/0b/0o)'], ['2', '2進'], ['8', '8進'], ['10', '10進'], ['16', '16進'], ['36', '36進']], base, (v) => { base = v; run.flush(); }, { label: '入力の基数' });
    const widthSeg = C.segmented([['8', '8bit'], ['16', '16bit'], ['32', '32bit'], ['64', '64bit'], ['128', '128bit']], String(width), (v) => { width = Number(v); if (current !== null) show(current); }, { label: 'ビット幅' });
    // 浮動小数点
    const fIn = C.textInput({ placeholder: '例: 3.14, -0.1, NaN, Infinity', label: '浮動小数点数', onInput: () => runF() });
    const fTable = C.kvTable();
    const runF = debounce(() => {
      const s = fIn.value.trim();
      if (!s) { fTable.set([]); return; }
      const x = Number(s);
      if (Number.isNaN(x) && !/^nan$/i.test(s)) { fTable.set([['エラー', '数値として解釈できません']]); return; }
      const f32 = N.floatBits(x, 32), f64 = N.floatBits(x, 64);
      fTable.set([['float32 (hex)', '0x' + f32.hex], ['float32 符号/指数/仮数', `${f32.sign} ${f32.exponent} ${f32.mantissa}`], ['float32 で丸めた値', String(Math.fround(x))],
        ['float64 (hex)', '0x' + f64.hex], ['float64 符号/指数/仮数', `${f64.sign} ${f64.exponent} ${f64.mantissa}`]]);
    }, 100);
    root.append(
      C.row(C.field('値', input, { class: 'grow' }), C.field('基数', baseSel, { class: 'inline' })),
      C.row(widthSeg), err.el, warn.el, table,
      C.section('ビットフラグ（クリックで反転）', bits),
      C.section('IEEE 754 浮動小数点', C.row(C.field('値', fIn, { class: 'grow' })), fTable),
    );
    input.value = '0xDEADBEEF'; run.flush();
    input.focus(); input.select();
  },
};
