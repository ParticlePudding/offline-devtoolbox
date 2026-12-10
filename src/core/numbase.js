'use strict';
// 進数変換・ビット幅・2の補数・エンディアン・ビットフラグ（BigInt で任意精度）

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * 文字列 → BigInt
 * 0x / 0b / 0o プレフィックス、負号、区切り(_ , 空白 ')を許容。base 指定時はプレフィックス不要。
 */
function parseBig(input, base) {
  let s = String(input).trim().replace(/[_\s,']/g, '');
  if (s === '') throw new Error('値が空です');
  let neg = false;
  if (s[0] === '-' || s[0] === '+') { neg = s[0] === '-'; s = s.slice(1); }
  let b = base || 10;
  const pm = /^0([xbo])/i.exec(s);
  if (pm) {
    const pb = { x: 16, b: 2, o: 8 }[pm[1].toLowerCase()];
    if (!base || base === pb) { b = pb; s = s.slice(2); }
  } else if (!base && /^[01]+b$/i.test(s)) { b = 2; s = s.slice(0, -1); }
  else if (!base && /^[0-9a-f]+h$/i.test(s)) { b = 16; s = s.slice(0, -1); }
  if (s === '') throw new Error('数字がありません');
  if (b < 2 || b > 36) throw new Error('基数は 2〜36 です');
  let v = 0n; const B = BigInt(b);
  for (const ch of s.toLowerCase()) {
    const d = DIGITS.indexOf(ch);
    if (d < 0 || d >= b) throw new Error(`${b}進数に使えない文字 "${ch}"`);
    v = v * B + BigInt(d);
  }
  return neg ? -v : v;
}

function toBase(v, base) {
  if (base === 10) return v.toString();
  if (v < 0n) return '-' + (-v).toString(base);
  return v.toString(base);
}

function group(s, n, sep = '_') {
  const out = [];
  for (let i = s.length; i > 0; i -= n) out.unshift(s.slice(Math.max(0, i - n), i));
  return out.join(sep);
}

/**
 * 解析
 * @param {bigint} v
 * @param {number} width ビット幅 (8/16/32/64/128)
 */
function analyze(v, width) {
  const W = BigInt(width);
  const mod = 1n << W;
  const min = -(1n << (W - 1n));
  const maxU = mod - 1n;
  const overflow = v < min || v > maxU;
  let u = ((v % mod) + mod) % mod; // 2の補数表現（符号なし解釈）
  const s = u >= (1n << (W - 1n)) ? u - mod : u; // 符号付き解釈
  const hexDigits = width / 4;
  const hex = u.toString(16).padStart(hexDigits, '0');
  const bin = u.toString(2).padStart(width, '0');
  const bytes = [];
  for (let i = 0; i < width / 8; i++) bytes.push(Number((u >> BigInt(i * 8)) & 0xffn)); // LE 順
  const bytesBE = bytes.slice().reverse();
  let swapped = 0n;
  for (const b of bytes) swapped = (swapped << 8n) | BigInt(b);
  const bitsSet = [];
  for (let i = 0; i < width; i++) if ((u >> BigInt(i)) & 1n) bitsSet.push(i);
  const res = {
    width, overflow, input: v,
    unsigned: u.toString(), signed: s.toString(),
    hex: hex.toUpperCase(), hexGrouped: group(hex.toUpperCase(), 4, ' '),
    bin, binGrouped: group(bin, 4, ' '),
    oct: u.toString(8),
    bytesBE: bytesBE.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' '),
    bytesLE: bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' '),
    swappedHex: swapped.toString(16).toUpperCase().padStart(hexDigits, '0'),
    swappedUnsigned: swapped.toString(),
    swappedSigned: (swapped >= (1n << (W - 1n)) ? swapped - mod : swapped).toString(),
    bitsSet, popcount: bitsSet.length,
    onesComplement: ((~u) & maxU).toString(16).toUpperCase().padStart(hexDigits, '0'),
  };
  if (width === 32 || width === 64) {
    const dv = new DataView(new ArrayBuffer(8));
    if (width === 32) { dv.setUint32(0, Number(u)); res.float = dv.getFloat32(0); }
    else { dv.setBigUint64(0, u); res.float = dv.getFloat64(0); }
  }
  return res;
}

/** 浮動小数点数 → IEEE 754 ビット列 */
function floatBits(x, width = 64) {
  const dv = new DataView(new ArrayBuffer(8));
  let u;
  if (width === 32) { dv.setFloat32(0, x); u = BigInt(dv.getUint32(0)); }
  else { dv.setFloat64(0, x); u = dv.getBigUint64(0); }
  const bin = u.toString(2).padStart(width, '0');
  const eBits = width === 32 ? 8 : 11;
  return { hex: u.toString(16).toUpperCase().padStart(width / 4, '0'), sign: bin[0], exponent: bin.slice(1, 1 + eBits), mantissa: bin.slice(1 + eBits) };
}

/** ビットフラグ一覧から値を作る */
function fromBits(bits) {
  let v = 0n;
  for (const b of bits) v |= 1n << BigInt(b);
  return v;
}

module.exports = { parseBig, toBase, analyze, floatBits, fromBits, group };
