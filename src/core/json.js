'use strict';
// 自前の厳格 JSON パーサ／シリアライザ
//  - 数値をロスレスに保持（12345678901234567890 や 1.0 を勝手に丸めない）
//  - ブラウザに依存しない正確なエラー位置（行・列）と日本語メッセージ
//  - 寛容モード: // /* */ コメント・末尾カンマ（tsconfig.json 等）
//  - 重複キーを警告

/** 精度を失う数値をそのまま保持するラッパ */
class LosslessNumber {
  constructor(raw) { this.raw = raw; }
  valueOf() { return Number(this.raw); }
  toString() { return this.raw; }
  toJSON() { return this.raw; }
}

const MAX_DEPTH = 1000; // 再帰処理がどのブラウザでもスタック溢れしない深さ

class JSONSyntaxError extends Error {
  constructor(msg, pos, src) {
    super(msg);
    let line = 1, col = 1;
    for (let i = 0; i < pos && i < src.length; i++) { if (src.charCodeAt(i) === 10) { line++; col = 1; } else col++; }
    this.position = pos; this.line = line; this.column = col;
  }
}

function setProp(obj, key, val) {
  Object.defineProperty(obj, key, { value: val, enumerable: true, writable: true, configurable: true });
}

/**
 * 数値リテラル → 値。
 * 表記を変えずに Number で表せる場合のみ Number。巨大整数は BigInt、
 * それ以外（1.10 / 1e2 / -0.0 / 高精度小数）は LosslessNumber で原文を保持する。
 */
function numberValue(raw) {
  const n = Number(raw);
  if (String(n) === raw) return n;
  if (/^-?\d+$/.test(raw) && raw !== '-0' && !/^-?0\d/.test(raw)) return BigInt(raw);
  return new LosslessNumber(raw);
}

const RE_NUM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?/y; // sticky: 長さ制限なしで位置から照合

class Parser {
  constructor(src, opt) { this.s = src; this.i = 0; this.lenient = !!opt.lenient; this.warnings = []; this.depth = 0; this.lnPos = 0; this.lnNo = 1; }
  /** pos の行番号（前回位置から差分で数えるので全体で O(n)） */
  lineAt(pos) {
    if (pos < this.lnPos) { this.lnPos = 0; this.lnNo = 1; }
    for (let i = this.lnPos; i < pos; i++) if (this.s.charCodeAt(i) === 10) this.lnNo++;
    this.lnPos = pos;
    return this.lnNo;
  }
  err(msg, pos = this.i) { throw new JSONSyntaxError(msg, pos, this.s); }
  ws() {
    const s = this.s;
    for (;;) {
      const c = s.charCodeAt(this.i);
      if (c === 32 || c === 10 || c === 13 || c === 9) { this.i++; continue; }
      if (c === 47 /* / */) {
        const n = s[this.i + 1];
        if (n === '/' || n === '*') {
          if (!this.lenient) this.err('コメントは JSON では使えません（「寛容モード」を有効にすると読めます）');
          if (n === '/') { while (this.i < s.length && s[this.i] !== '\n') this.i++; }
          else { const e = s.indexOf('*/', this.i + 2); if (e < 0) this.err('ブロックコメントが閉じられていません'); this.i = e + 2; }
          continue;
        }
      }
      if (c === 0xfeff && this.i === 0) { this.i++; continue; }
      return;
    }
  }
  value() {
    this.ws();
    const c = this.s[this.i];
    switch (c) {
      case '{': return this.object();
      case '[': return this.array();
      case '"': return this.string();
      case 't': return this.word('true', true);
      case 'f': return this.word('false', false);
      case 'n': return this.word('null', null);
      case undefined: return this.err('入力が途中で終わっています（値が必要です）');
      default:
        if (c === '-' || (c >= '0' && c <= '9')) return this.number();
        if (c === "'") return this.err('文字列はダブルクォート (") で囲む必要があります');
        if (c === '}' || c === ']') return this.err(`値が必要な位置に "${c}" があります（末尾カンマの可能性）`);
        if (/[A-Za-z_]/.test(c)) {
          const m = /^[A-Za-z_][\w$]*/.exec(this.s.slice(this.i, this.i + 40));
          if (m && /^(NaN|Infinity|undefined)$/.test(m[0])) return this.err(`${m[0]} は JSON の値ではありません`);
          return this.err(`予期しない識別子 "${m ? m[0] : c}"（文字列なら "..." で囲んでください）`);
        }
        return this.err(`予期しない文字 "${c}"`);
    }
  }
  word(w, v) {
    if (this.s.startsWith(w, this.i)) { this.i += w.length; return v; }
    const m = /^[A-Za-z]+/.exec(this.s.slice(this.i, this.i + 20));
    return this.err(`不正なリテラル "${m ? m[0] : this.s[this.i]}"（true / false / null のいずれか）`);
  }
  number() {
    const start = this.i;
    RE_NUM.lastIndex = this.i;
    const m = RE_NUM.exec(this.s);
    if (!m) {
      if (/^-?0\d/.test(this.s.slice(this.i, this.i + 3))) this.err('先頭に 0 が付いた数値は使えません');
      this.err('数値の形式が不正です');
    }
    this.i += m[0].length;
    const nx = this.s[this.i];
    if (nx !== undefined && /[0-9A-Za-z.]/.test(nx)) {
      if (m[0] === '0' || m[0] === '-0') this.err('先頭に 0 が付いた数値は使えません', start);
      this.err('数値の形式が不正です', start);
    }
    return numberValue(m[0]);
  }
  string() {
    const s = this.s; const start = this.i;
    let i = this.i + 1, out = '', seg = i;
    for (;;) {
      if (i >= s.length) this.err('文字列が閉じられていません', start);
      const c = s.charCodeAt(i);
      if (c === 34) { out += s.slice(seg, i); this.i = i + 1; return out; }
      if (c < 0x20) this.err(c === 10 ? '文字列の途中で改行しています（\\n でエスケープしてください）' : '文字列に制御文字が含まれています（エスケープが必要です）', i);
      if (c === 92) {
        out += s.slice(seg, i);
        const e = s[i + 1];
        const map = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
        if (e === 'u') {
          const hex = s.substr(i + 2, 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) this.err('\\u の後には 16 進数 4 桁が必要です', i);
          out += String.fromCharCode(parseInt(hex, 16)); i += 6;
        } else if (e in map) { out += map[e]; i += 2; }
        else this.err(`不正なエスケープ "\\${e === undefined ? '' : e}"`, i);
        seg = i; continue;
      }
      i++;
    }
  }
  enter() { if (++this.depth > MAX_DEPTH) this.err(`ネストが深すぎます（上限 ${MAX_DEPTH}）`); }
  object() {
    this.enter();
    this.i++;
    const obj = {};
    this.ws();
    if (this.s[this.i] === '}') { this.i++; this.depth--; return obj; }
    for (;;) {
      this.ws();
      const kpos = this.i;
      const c = this.s[this.i];
      if (c !== '"') {
        if (c === '}' && this.lenient) { this.i++; this.depth--; return obj; }
        if (c === '}') this.err('末尾のカンマは JSON では使えません');
        if (c === "'") this.err('キーはダブルクォート (") で囲む必要があります');
        if (c === undefined) this.err('オブジェクトが閉じられていません（"}" が必要）');
        this.err('キー（"..."）が必要です');
      }
      const key = this.string();
      const kline = this.lineAt(kpos); // キーの位置は単調増加なので、ここで数えれば全体で O(n)
      this.ws();
      if (this.s[this.i] !== ':') this.err(`キー "${key}" の後に ":" が必要です`);
      this.i++;
      const v = this.value();
      if (Object.prototype.hasOwnProperty.call(obj, key)) { if (this.warnings.length < 1000) this.warnings.push(`重複キー "${key}"（${kline} 行目、後の値が有効）`); }
      setProp(obj, key, v);
      this.ws();
      const d = this.s[this.i];
      if (d === ',') { this.i++; continue; }
      if (d === '}') { this.i++; this.depth--; return obj; }
      if (d === undefined) this.err('オブジェクトが閉じられていません（"}" が必要）');
      this.err(`"," または "}" が必要です（"${d}" があります）`);
    }
  }
  array() {
    this.enter();
    this.i++;
    const arr = [];
    this.ws();
    if (this.s[this.i] === ']') { this.i++; this.depth--; return arr; }
    for (;;) {
      this.ws();
      if (this.s[this.i] === ']') {
        if (this.lenient) { this.i++; this.depth--; return arr; }
        this.err('末尾のカンマは JSON では使えません');
      }
      arr.push(this.value());
      this.ws();
      const d = this.s[this.i];
      if (d === ',') { this.i++; continue; }
      if (d === ']') { this.i++; this.depth--; return arr; }
      if (d === undefined) this.err('配列が閉じられていません（"]" が必要）');
      this.err(`"," または "]" が必要です（"${d}" があります）`);
    }
  }
}

/**
 * 解析。成功: {ok:true, value, warnings} / 失敗: {ok:false, error:{line,column,position,message}}
 * @param {string} text
 * @param {{lenient?:boolean}} opt
 */
function parse(text, opt = {}) {
  const src = String(text);
  if (src.replace(/^\ufeff/, '').trim() === '') return { ok: false, error: { line: 1, column: 1, position: 0, message: '入力が空です' } };
  const p = new Parser(src, opt);
  try {
    const value = p.value();
    p.ws();
    if (p.i < src.length) p.err(`値の後に余分な文字 "${src[p.i]}" があります（複数の値は配列で囲んでください）`);
    return { ok: true, value, warnings: p.warnings };
  } catch (e) {
    if (!(e instanceof JSONSyntaxError)) throw e;
    return { ok: false, error: { line: e.line, column: e.column, position: e.position, message: e.message } };
  }
}

function sortKeysDeep(v) {
  if (Array.isArray(v)) return v.map(sortKeysDeep);
  if (v && typeof v === 'object' && !(v instanceof LosslessNumber)) {
    const out = {};
    for (const k of Object.keys(v).sort()) setProp(out, k, sortKeysDeep(v[k]));
    return out;
  }
  return v;
}

/** JSON 文字列化（BigInt / LosslessNumber をそのまま数値として出力） */
function stringify(value, indent) {
  const ind = typeof indent === 'number' ? ' '.repeat(Math.min(10, indent)) : (indent || '');
  const out = [];
  const stack = new Set();
  function w(v, cur) {
    if (v === null || v === undefined) { out.push('null'); return; }
    switch (typeof v) {
      case 'string': out.push(JSON.stringify(v)); return;
      case 'number': out.push(Number.isFinite(v) ? (Object.is(v, -0) ? '-0' : String(v)) : 'null'); return;
      case 'bigint': out.push(v.toString()); return;
      case 'boolean': out.push(v ? 'true' : 'false'); return;
      case 'object': break;
      default: out.push('null'); return;
    }
    if (v instanceof LosslessNumber) { out.push(v.raw); return; }
    if (stack.has(v)) throw new TypeError('循環参照があります');
    stack.add(v);
    const inner = cur + ind;
    const nl = ind ? '\n' : '';
    if (Array.isArray(v)) {
      if (!v.length) out.push('[]');
      else {
        out.push('[' + nl);
        v.forEach((x, i) => { out.push(inner); w(x, inner); if (i < v.length - 1) out.push(','); out.push(nl); });
        out.push(cur + ']');
      }
    } else {
      const keys = Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== 'function');
      if (!keys.length) out.push('{}');
      else {
        out.push('{' + nl);
        keys.forEach((k, i) => { out.push(inner + JSON.stringify(k) + (ind ? ': ' : ':')); w(v[k], inner); if (i < keys.length - 1) out.push(','); out.push(nl); });
        out.push(cur + '}');
      }
    }
    stack.delete(v);
  }
  w(value, '');
  return out.join('');
}

/**
 * 整形
 * @param {string} text
 * @param {{indent?:number|string, sortKeys?:boolean, minify?:boolean, lenient?:boolean}} opt
 */
function format(text, opt = {}) {
  const r = parse(text, opt);
  if (!r.ok) return r;
  let v = r.value;
  if (opt.sortKeys) v = sortKeysDeep(v);
  const indent = opt.minify ? '' : (opt.indent === undefined ? 2 : opt.indent);
  return { ok: true, value: v, warnings: r.warnings, output: stringify(v, indent) };
}

/** 値の統計（ノード数・最大深さ） */
function stats(value) {
  let nodes = 0, depth = 0;
  const stack = [[value, 1]];
  while (stack.length) {
    const [v, d] = stack.pop();
    nodes++;
    if (d > depth) depth = d;
    if (v && typeof v === 'object' && !(v instanceof LosslessNumber)) for (const k of Object.keys(v)) stack.push([v[k], d + 1]);
  }
  return { nodes, depth };
}

module.exports = { parse, format, stringify, sortKeysDeep, stats, LosslessNumber, numberValue, MAX_DEPTH };
