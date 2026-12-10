'use strict';
// エンコード／デコード: Base64, URL, HTML 実体参照, Unicode エスケープ

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_REV = (() => { const t = new Int16Array(128).fill(-1); for (let i = 0; i < 64; i++) t[B64.charCodeAt(i)] = i; t[45] = 62; t[95] = 63; return t; })();

function utf8Encode(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  return Uint8Array.from(Buffer.from(str, 'utf8'));
}
function utf8Decode(bytes, fatal = false) {
  return new TextDecoder('utf-8', { fatal }).decode(bytes);
}

/**
 * テキストファイルのバイト列を文字列にする。UTF-8（厳格）→ Shift_JIS → EUC-JP の順に試し、
 * どれでも読めなければ UTF-8（置換文字あり）で読んで警告を返す。
 * @returns {{text:string, encoding:string, warning:string|null}}
 */
function decodeText(bytes) {
  const names = { 'utf-8': 'UTF-8', shift_jis: 'Shift_JIS', 'euc-jp': 'EUC-JP' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8', warning: null }; } catch (_) { /* 日本語の旧エンコーディングを試す */ }
  // Shift_JIS と EUC-JP はどちらでも「読めてしまう」ことがあるため、半角カナ（化けの典型）が少ない方を選ぶ
  const cands = [];
  for (const enc of ['shift_jis', 'euc-jp']) {
    try {
      const text = new TextDecoder(enc, { fatal: true }).decode(bytes);
      const kana = (text.match(/[\uff61-\uff9f]/g) || []).length;
      cands.push({ enc, text, kana });
    } catch (_) { /* 次の候補 */ }
  }
  if (cands.length) {
    cands.sort((a, b) => a.kana - b.kana);
    const c = cands[0];
    return { text: c.text, encoding: names[c.enc], warning: `${names[c.enc]} として読み込みました（UTF-8 ではありません）` };
  }
  return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'UTF-8?', warning: '文字コードを判定できなかったため、UTF-8 として読み込みました（文字化けしている可能性があります）' };
}

function bytesToBase64(bytes, urlSafe = false, pad = true) {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rem = bytes.length - i;
  if (rem === 1) { const n = bytes[i] << 16; out += B64[n >> 18] + B64[(n >> 12) & 63] + (pad ? '==' : ''); }
  else if (rem === 2) { const n = (bytes[i] << 16) | (bytes[i + 1] << 8); out += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + (pad ? '=' : ''); }
  if (urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_');
  return out;
}

/** 標準・URL-safe 両対応、空白無視、パディング省略可。不正なら例外 */
function base64ToBytes(b64) {
  // data:...;base64, 形式の接頭辞は取り除く
  const s = String(b64).replace(/^\s*data:[^,]*;base64,/i, '').replace(/[\s]/g, '');
  const body = s.replace(/=+$/, '');
  if (s.length - body.length > 2) throw new Error('パディング "=" が多すぎます');
  if (body.length % 4 === 1) throw new Error('Base64 の長さが不正です');
  const out = new Uint8Array(Math.floor(body.length * 3 / 4));
  let buf = 0, bits = 0, o = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body.charCodeAt(i);
    const v = c < 128 ? B64_REV[c] : -1;
    if (v < 0) throw new Error(`Base64 に使えない文字 "${body[i]}"（位置 ${i}）`);
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 0xff; }
  }
  return out.subarray(0, o);
}

function base64Encode(text, opt = {}) { return bytesToBase64(utf8Encode(text), !!opt.urlSafe, opt.pad !== false); }
/** デコード結果が UTF-8 として不正な場合は isText:false と Hex を返す */
function base64Decode(b64) {
  const bytes = base64ToBytes(b64);
  try { return { text: utf8Decode(bytes, true), isText: true, bytes }; }
  catch (_) { return { text: utf8Decode(bytes, false), isText: false, bytes }; }
}

function assertWellFormed(text) {
  const m = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/.exec(text);
  if (m) throw new Error(`対になっていないサロゲート（不正な UTF-16）が含まれています（${m.index + (m[0].length - 1)} 文字目付近）`);
}

function urlEncode(text, opt = {}) {
  assertWellFormed(String(text));
  if (opt.mode === 'uri') return encodeURI(text);
  if (opt.mode === 'form') return encodeURIComponent(text).replace(/%20/g, '+');
  // RFC3986 の非予約文字以外をすべてエンコード
  return encodeURIComponent(text).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}
function urlDecode(text, opt = {}) {
  let s = String(text);
  if (opt.plusAsSpace !== false) s = s.replace(/\+/g, ' ');
  try { return decodeURIComponent(s); }
  catch (_) {
    // 不正な % 列はそのまま残し、デコード可能な部分だけ変換
    return s.replace(/(?:%[0-9a-fA-F]{2})+/g, (m) => { try { return decodeURIComponent(m); } catch (e) { return m; } });
  }
}

/** URL を構成要素に分解（クエリは配列で保持） */
function parseURL(text) {
  const u = new URL(text);
  const params = [];
  u.searchParams.forEach((v, k) => params.push([k, v]));
  return { protocol: u.protocol, username: u.username, password: u.password, host: u.hostname, port: u.port, pathname: u.pathname, hash: u.hash, params };
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', yen: '¥', euro: '€', times: '×', divide: '÷', laquo: '«', raquo: '»', deg: '°', plusmn: '±', middot: '·', sect: '§', para: '¶', bull: '•', larr: '←', rarr: '→', uarr: '↑', darr: '↓', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwj: '\u200d', zwnj: '\u200c' };

function htmlEncode(text, opt = {}) {
  let s = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  if (opt.nonAscii) s = s.replace(/[^\x00-\x7f]/gu, (c) => `&#x${c.codePointAt(0).toString(16).toUpperCase()};`);
  return s;
}
function htmlDecode(text) {
  return String(text).replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(cp) || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) || cp === 0) return '�';
      return String.fromCodePoint(cp);
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
  });
}

/**
 * Unicode エスケープ
 * style: 'js' (\uXXXX, サロゲートペア分割) | 'es6' (\u{...}) | 'python' (\uXXXX / \UXXXXXXXX) | 'html' | 'codepoint' (U+XXXX)
 */
function unicodeEscape(text, opt = {}) {
  const style = opt.style || 'js';
  const all = !!opt.all; // ASCII も含めて全文字をエスケープ
  let out = '';
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if (ch === '\\' && style !== 'html' && style !== 'codepoint' && !all) { out += '\\\\'; continue; }
    if (ch === '&' && style === 'html' && !all) { out += '&amp;'; continue; }
    if (!all && cp >= 0x20 && cp < 0x7f && style !== 'codepoint') { out += ch; continue; }
    const hex4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');
    switch (style) {
      case 'es6': out += `\\u{${cp.toString(16).toUpperCase()}}`; break;
      case 'python': out += cp > 0xffff ? `\\U${cp.toString(16).toUpperCase().padStart(8, '0')}` : `\\u${hex4(cp)}`; break;
      case 'html': out += `&#x${cp.toString(16).toUpperCase()};`; break;
      case 'codepoint': out += (out ? ' ' : '') + `U+${hex4(cp)}`; break;
      default:
        if (cp > 0xffff) { const h = Math.floor((cp - 0x10000) / 0x400) + 0xd800; const l = ((cp - 0x10000) % 0x400) + 0xdc00; out += `\\u${hex4(h)}\\u${hex4(l)}`; }
        else out += `\\u${hex4(cp)}`;
    }
  }
  return out;
}

/**
 * Unicode アンエスケープ（トークナイザ方式）
 * 対応: \\uXXXX（サロゲートペア含む） \\u{X…} \\UXXXXXXXX \\n \\t \\r \\0 \\b \\f \\v \\\\ \\" \\' \\/ 、&#xX; &#D;、U+XXXX
 * 未知のエスケープ（例: Windows パスの \\Users）はそのまま残す。\\xHH は Windows パスを壊すため解釈しない。
 */
function unicodeUnescape(text, opt = {}) {
  const s = String(text);
  const style = opt.style || 'auto';
  const any = style === 'auto';
  const bs = any || style === 'js' || style === 'es6' || style === 'python';
  const ent = any || style === 'html';
  const cpt = any || style === 'codepoint';
  const SIMPLE = { n: '\n', t: '\t', r: '\r', '0': '\0', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', "'": "'", '/': '/' };
  let out = '';
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (bs && c === '\\' && i + 1 < s.length) {
      const e = s[i + 1];
      let m;
      if (e === 'u' && (m = /^\{([0-9a-fA-F]{1,6})\}/.exec(s.slice(i + 2, i + 12))) && parseInt(m[1], 16) <= 0x10ffff) { out += String.fromCodePoint(parseInt(m[1], 16)); i += 2 + m[0].length; continue; }
      if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(s.substr(i + 2, 4))) { out += String.fromCharCode(parseInt(s.substr(i + 2, 4), 16)); i += 6; continue; }
      if (e === 'U' && /^[0-9a-fA-F]{8}$/.test(s.substr(i + 2, 8)) && parseInt(s.substr(i + 2, 8), 16) <= 0x10ffff) { out += String.fromCodePoint(parseInt(s.substr(i + 2, 8), 16)); i += 10; continue; }
      if (e === '0' && /[0-9]/.test(s[i + 2] || '')) { out += c; i++; continue; } // 8 進エスケープは解釈しない
      if (Object.prototype.hasOwnProperty.call(SIMPLE, e)) { out += SIMPLE[e]; i += 2; continue; }
      out += c; i++; continue;
    }
    if (ent && c === '&') {
      if (style === 'html' && s.startsWith('&amp;', i)) { out += '&'; i += 5; continue; }
      const m = /^&#(?:x([0-9a-fA-F]{1,6})|([0-9]{1,7}));/.exec(s.slice(i, i + 12));
      if (m) { const cp = m[1] ? parseInt(m[1], 16) : parseInt(m[2], 10); if (cp <= 0x10ffff) { out += String.fromCodePoint(cp); i += m[0].length; continue; } }
    }
    if (cpt && c === 'U' && s[i + 1] === '+') {
      const m = /^U\+([0-9a-fA-F]{4,6})(?:[ ,]+(?=U\+))?/.exec(s.slice(i, i + 16));
      if (m && parseInt(m[1], 16) <= 0x10ffff) { out += String.fromCodePoint(parseInt(m[1], 16)); i += m[0].length; continue; }
    }
    out += c; i++;
  }
  return out;
}

/** 文字ごとの詳細（コードポイント・UTF-8/UTF-16 バイト列） */
function inspectChars(text, limit = 500) {
  const list = [];
  for (const ch of String(text)) {
    if (list.length >= limit) break;
    const cp = ch.codePointAt(0);
    const u8 = Array.from(utf8Encode(ch)).map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    const u16 = Array.from({ length: ch.length }, (_, i) => ch.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join(' ');
    list.push({ char: ch, codepoint: 'U+' + cp.toString(16).toUpperCase().padStart(4, '0'), utf8: u8, utf16: u16 });
  }
  return list;
}

/** 文字数カウント（UTF-16単位・コードポイント・書記素・UTF-8バイト） */
function countChars(text) {
  const s = String(text);
  let graphemes = null;
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    graphemes = 0; for (const _ of new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(s)) graphemes++;
  }
  return { utf16: s.length, codepoints: Array.from(s).length, graphemes, utf8Bytes: utf8Encode(s).length, lines: s === '' ? 0 : s.split(/\r\n|\r|\n/).length };
}

module.exports = {
  decodeText, utf8Encode, utf8Decode, bytesToBase64, base64ToBytes, base64Encode, base64Decode,
  urlEncode, urlDecode, parseURL, htmlEncode, htmlDecode, unicodeEscape, unicodeUnescape, inspectChars, countChars,
};
