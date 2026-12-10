'use strict';
// Hex ダンプ & パース

function hex2(b) { return (b < 16 ? '0' : '') + b.toString(16); }

/**
 * Hex ダンプ（xxd / hexdump -C 風）
 * @param {Uint8Array} bytes
 * @param {{width?:number, offset?:number, upper?:boolean, maxBytes?:number}} opt
 */
function dump(bytes, opt = {}) {
  const width = opt.width || 16;
  const start = opt.offset || 0;
  const base = opt.base || 0; // 表示上のオフセットに加算（ファイルの途中を表示する場合）
  const max = opt.maxBytes || 1024 * 1024;
  const end = Math.min(bytes.length, start + max);
  const lines = [];
  const offW = Math.max(8, (base + end).toString(16).length);
  for (let i = start; i < end; i += width) {
    const chunk = bytes.subarray(i, Math.min(i + width, end));
    let hex = '';
    for (let j = 0; j < width; j++) {
      if (j < chunk.length) hex += hex2(chunk[j]); else hex += '  ';
      hex += (j === width / 2 - 1) ? '  ' : ' ';
    }
    let asc = '';
    for (const b of chunk) asc += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.';
    let line = (base + i).toString(16).padStart(offW, '0') + '  ' + hex + ' |' + asc + '|';
    if (opt.upper) line = line.replace(/^[0-9a-f]+  ([0-9a-f ]+)/, (m) => m.toUpperCase());
    lines.push(line);
  }
  return { text: lines.join('\n'), truncated: bytes.length > end, shown: end - start, total: bytes.length };
}

/**
 * Hex 文字列 → バイト列。
 * 許容: 空白/改行/コロン/カンマ区切り、0x プレフィックス、\x 形式、xxd 出力（オフセット・ASCII 部は除去）
 */
/**
 * オフセット付きダンプ（xxd / hexdump -C / hexdump・od -x）を解釈してバイト列にする。ダンプでなければ null。
 * - `*` 行（重複行の省略）は直前の行を次のオフセットまで繰り返して展開
 * - 末尾のオフセットだけの行は全体の長さとして扱う
 * - 明示的な目印（xxd のコロン、hexdump -C の |ASCII|）が無い場合は、オフセットの増分がバイト数と一致するときだけダンプとみなす
 */
function parseDump(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
  if (!lines.length) return null;
  const rows = [];
  let endOff = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l === '*') { rows.push({ star: true }); continue; }
    if (/^[0-9a-fA-F]{4,16}:?$/.test(l)) { if (i !== lines.length - 1) return null; endOff = parseInt(l, 16); break; }
    const m = /^([0-9a-fA-F]{4,16})(:?)\s+(.*)$/.exec(l);
    if (!m) return null;
    let body = m[3], ascii = false;
    if (m[2] === ':') { const k = body.search(/\s{2,}/); if (k >= 0) { body = body.slice(0, k); ascii = true; } }
    else { const k = body.indexOf('|'); if (k >= 0) { body = body.slice(0, k); ascii = true; } }
    // トークン化してから判定（入れ子の量指定子を使わない＝線形時間）
    const toks = body.trim().split(/\s+/);
    if (!toks.every((t) => /^[0-9a-fA-F]{2,8}$/.test(t) && t.length % 2 === 0)) return null;
    rows.push({ off: parseInt(m[1], 16), offLen: m[1].length, colon: m[2] === ':', ascii, toks });
  }
  const data = rows.filter((r) => !r.star);
  if (!data.length) return null;
  const explicit = data.every((r) => r.colon || r.ascii);
  // hexdump / od -x 既定形式: 7 桁オフセット + 4 桁の 16bit ワード（リトルエンディアン表示）
  const words16 = !explicit && data.every((r) => !r.colon && !r.ascii && r.offLen === 7 && r.toks.every((t) => t.length === 4));
  const toBytes = (r) => {
    const out = [];
    for (const t of r.toks) {
      const b = []; for (let i = 0; i < t.length; i += 2) b.push(parseInt(t.substr(i, 2), 16));
      if (words16) b.reverse();
      out.push(...b);
    }
    return out;
  };
  // オフセットの整合性（* 行を除き、次の行のオフセット - 現在のオフセット = バイト数）
  let consistent = data[0].off === 0 || explicit;
  for (let i = 0, prev = null; i < rows.length; i++) {
    const r = rows[i];
    if (r.star) { prev = null; continue; }
    if (prev && r.off !== prev.off + toBytes(prev).length) consistent = false;
    prev = r;
  }
  if (!explicit && !(consistent && (data.length >= 2 || endOff !== null || words16))) return null;
  // 展開（オフセットは絶対値。-s で途中から始まるダンプは先頭オフセットを基準にする）
  const out = [];
  const base = data[0].off;
  let last = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.star) {
      if (!last) continue;
      const nextOff = (rows.slice(i + 1).find((x) => !x.star) || {}).off;
      const abs = nextOff !== undefined ? nextOff : endOff;
      if (abs === null || abs === undefined) continue;
      const target = abs - base;
      if (target - out.length > 16 * 1024 * 1024) throw new Error('省略行 * の展開結果が 16MB を超えるため中断しました');
      while (out.length + last.length <= target) for (const b of last) out.push(b);
      continue;
    }
    if (explicit && r.off !== out.length && last && r.off > out.length) {
      // オフセットが飛んでいる（部分ダンプ）: そのまま連結する
    }
    last = toBytes(r);
    for (const b of last) out.push(b);
  }
  if (endOff !== null && endOff - base < out.length && endOff >= base) out.length = endOff - base; // 終端オフセット
  return Uint8Array.from(out);
}

function parseHex(text) {
  let s = String(text);
  const dumped = parseDump(s);
  if (dumped) return dumped;
  s = s.replace(/0x/gi, ' ').replace(/\\x/gi, ' ').replace(/[\s:,;\-]+/g, ' ').trim();
  if (s === '') return new Uint8Array(0);
  const tokens = s.split(' ');
  const out = [];
  for (const t of tokens) {
    if (!/^[0-9a-fA-F]+$/.test(t)) throw new Error(`16進数ではない値: "${t.slice(0, 20)}"`);
    if (t.length % 2 === 1) {
      if (tokens.length === 1) throw new Error('16進数の桁数が奇数です');
      out.push(parseInt(t, 16)); // 区切られた単独の1桁 (例: "a b") は 1 バイト
      if (t.length > 1) throw new Error(`桁数が奇数のトークン: "${t}"`);
      continue;
    }
    for (let i = 0; i < t.length; i += 2) out.push(parseInt(t.substr(i, 2), 16));
  }
  return Uint8Array.from(out);
}

function toHexString(bytes, sep = '') {
  return Array.from(bytes, hex2).join(sep);
}

module.exports = { parseDump, dump, parseHex, toHexString };
