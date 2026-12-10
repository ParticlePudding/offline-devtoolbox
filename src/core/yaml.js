'use strict';
// 依存ゼロの YAML 1.2 (Core Schema) パーサ／シリアライザ
// 対応: ブロック map/seq、フロー []{}, 引用符(' ")、複数行プレーン、ブロックスカラー(| > と チョンプ/インデント指示子)、
//       コメント、複数ドキュメント(--- ...)、アンカー/エイリアス/マージキー(<<)、基本タグ(!!str 等)
// 非対応(明示エラー): 明示キー "? "、タブインデント

const { LosslessNumber, numberValue } = require('./json.js');

class YAMLError extends Error {
  constructor(msg, line) {
    super(line ? `${line}行目: ${msg}` : msg);
    this.name = 'YAMLError';
    this.line = line || null;
  }
}

const MAX_EXPANDED_COST = 20000000; // 展開後の「ノード数＋文字数」の上限（Billion Laughs 対策）

function setProp(obj, key, val) {
  Object.defineProperty(obj, key, { value: val, enumerable: true, writable: true, configurable: true });
}

// ---------- スカラー解決 (Core Schema) ----------
const RE_NULL = /^(?:~|null|Null|NULL|)$/;
const RE_TRUE = /^(?:true|True|TRUE)$/;
const RE_FALSE = /^(?:false|False|FALSE)$/;
const RE_INT = /^[-+]?[0-9]+$/;
const RE_OCT = /^0o[0-7]+$/;
const RE_HEX = /^0x[0-9a-fA-F]+$/;
const RE_FLOAT = /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/;
const RE_INF = /^[-+]?\.(?:inf|Inf|INF)$/;
const RE_NAN = /^\.(?:nan|NaN|NAN)$/;

function resolveScalar(s) {
  if (RE_NULL.test(s)) return null;
  if (RE_TRUE.test(s)) return true;
  if (RE_FALSE.test(s)) return false;
  if (RE_INT.test(s)) { const n = Number(s); return Number.isSafeInteger(n) ? n : BigInt(s); }
  if (RE_OCT.test(s)) { const n = parseInt(s.slice(2), 8); return Number.isSafeInteger(n) ? n : BigInt('0o' + s.slice(2)); }
  if (RE_HEX.test(s)) { const n = parseInt(s.slice(2), 16); return Number.isSafeInteger(n) ? n : BigInt(s); }
  if (RE_FLOAT.test(s)) {
    // JSON 互換の表記で有効桁が多い場合は精度を保持
    const j = s.replace(/^\+/, '');
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(j)) return numberValue(j);
    return Number(s);
  }
  if (RE_INF.test(s)) return s[0] === '-' ? -Infinity : Infinity;
  if (RE_NAN.test(s)) return NaN;
  return s;
}

function applyTag(tag, value, raw, line) {
  if (!tag) return value;
  const src = raw === undefined ? value : raw;
  switch (tag) {
    case '!!str': case '!': return src === null || src === undefined ? '' : String(src);
    case '!!int': {
      const n = resolveScalar(String(src));
      if (typeof n !== 'bigint' && (typeof n !== 'number' || !Number.isInteger(n))) throw new YAMLError(`!!int に変換できません: ${src}`, line);
      return n;
    }
    case '!!float': {
      const n = resolveScalar(String(src));
      if (typeof n !== 'number' && !(n instanceof LosslessNumber) && typeof n !== 'bigint') throw new YAMLError(`!!float に変換できません: ${src}`, line);
      return n;
    }
    case '!!bool': {
      const b = resolveScalar(String(src));
      if (typeof b !== 'boolean') throw new YAMLError(`!!bool に変換できません: ${src}`, line);
      return b;
    }
    case '!!null': return null;
    default: return value; // !!map, !!seq, 独自タグは値をそのまま
  }
}

// ---------- 引用符スカラー ----------
const ESC = { '0': '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\u0085', _: '\u00a0', L: '\u2028', P: '\u2029' };

function foldBreak(s, i) {
  // s[i] === '\n'。連続改行を数え、行頭空白を読み飛ばす
  let count = 0;
  while (i < s.length) {
    if (s[i] === '\n') { count++; i++; }
    else if (s[i] === ' ' || s[i] === '\t') {
      let j = i; while (j < s.length && (s[j] === ' ' || s[j] === '\t')) j++;
      if (s[j] === '\n') { i = j; continue; }
      i = j; break;
    } else break;
  }
  return { text: count === 1 ? ' ' : '\n'.repeat(count - 1), next: i };
}

function parseDoubleQuoted(s, pos, line) {
  let i = pos + 1, out = '';
  while (i < s.length) {
    const c = s[i];
    if (c === '"') return { value: out, end: i + 1 };
    if (c === '\\') {
      const e = s[i + 1];
      if (e === undefined) break;
      if (e === '\n') { // 行継続
        i += 2; while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
        continue;
      }
      if (e === 'x' || e === 'u' || e === 'U') {
        const len = e === 'x' ? 2 : e === 'u' ? 4 : 8;
        const hex = s.substr(i + 2, len);
        if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== len) throw new YAMLError(`不正なエスケープ \\${e}${hex}`, line);
        const cp = parseInt(hex, 16);
        if (cp > 0x10ffff) throw new YAMLError(`不正なコードポイント \\${e}${hex}`, line);
        out += String.fromCodePoint(cp);
        i += 2 + len; continue;
      }
      if (!(e in ESC)) throw new YAMLError(`不正なエスケープ \\${e}`, line);
      out += ESC[e]; i += 2; continue;
    }
    if (c === '\n') {
      out = out.replace(/[ \t]+$/, '');
      const f = foldBreak(s, i); out += f.text; i = f.next; continue;
    }
    out += c; i++;
  }
  throw new YAMLError('ダブルクォートが閉じられていません', line);
}

function parseSingleQuoted(s, pos, line) {
  let i = pos + 1, out = '';
  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      if (s[i + 1] === "'") { out += "'"; i += 2; continue; }
      return { value: out, end: i + 1 };
    }
    if (c === '\n') {
      out = out.replace(/[ \t]+$/, '');
      const f = foldBreak(s, i); out += f.text; i = f.next; continue;
    }
    out += c; i++;
  }
  throw new YAMLError('シングルクォートが閉じられていません', line);
}

/**
 * 引用符・フロー括弧の終端を探すインクリメンタル走査器（O(n)）。
 * feed() で行を追加していき、閉じた時点で終端位置（累積バッファ内の index）を返す。
 */
class ClosingScanner {
  constructor() { this.prevInd = false; this.pos = 0; this.depth = 0; this.q = null; this.esc = false; this.comment = false; this.prevWS = true; this.started = false; this.single = null; }
  /** @returns {number} 終端の次の位置。未終了なら -1 */
  feed(chunk) {
    for (let k = 0; k < chunk.length; k++, this.pos++) {
      const c = chunk[k];
      if (!this.started) {
        this.started = true;
        if (c === '"' || c === "'") { this.single = c; this.q = c; this.prevWS = false; continue; }
      }
      if (this.comment) { if (c === '\n') { this.comment = false; this.prevWS = true; } continue; }
      if (this.q) {
        if (this.esc) { this.esc = false; continue; }
        if (this.q === '"' && c === '\\') { this.esc = true; continue; }
        if (c === this.q) {
          if (this.q === "'" && chunk[k + 1] === "'") { k++; this.pos++; continue; }
          this.q = null; this.prevWS = false;
          if (this.single) return this.pos + 1;
        }
        continue;
      }
      // 引用符はスカラーの先頭（行頭・空白・[ { , : の直後）にあるときだけ特別な意味を持つ
      if ((c === '"' || c === "'") && (this.prevWS || this.prevInd)) { this.q = c; this.prevWS = false; this.prevInd = false; continue; }
      if (c === '#' && this.prevWS) { this.comment = true; continue; }
      if (c === '[' || c === '{') this.depth++;
      else if (c === ']' || c === '}') { this.depth--; if (this.depth <= 0) return this.pos + 1; }
      this.prevWS = c === ' ' || c === '\t' || c === '\n';
      this.prevInd = c === '[' || c === '{' || c === ',' || c === ':';
    }
    return -1;
  }
}

function scanClosed(s) { return new ClosingScanner().feed(s); }

function restIsEmpty(s) { return /^\s*(?:#.*)?$/.test(s); }

// ---------- フロー構文 ----------
class FlowParser {
  constructor(src, line, ctx) { this.s = src; this.i = 0; this.line = line; this.ctx = ctx; }
  err(msg) { throw new YAMLError(msg, this.line); }
  ws() {
    const s = this.s;
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') this.i++;
      else if (c === '#' && (this.i === 0 || /\s/.test(s[this.i - 1]))) { while (this.i < s.length && s[this.i] !== '\n') this.i++; }
      else break;
    }
  }
  node() {
    this.ws();
    let anchor = null, tag = null;
    for (;;) {
      const c = this.s[this.i];
      if (c === '&') { const m = /^&([^\s,\[\]{}]+)/.exec(this.s.slice(this.i)); if (!m) this.err('不正なアンカー'); anchor = m[1]; this.i += m[0].length; this.ws(); }
      else if (c === '!') { const m = /^!\S*?(?=[\s,\[\]{}]|$)/.exec(this.s.slice(this.i)); tag = m[0]; this.i += m[0].length; this.ws(); }
      else break;
    }
    const c = this.s[this.i];
    let v, raw;
    if (c === '[') v = this.seq();
    else if (c === '{') v = this.map();
    else if (c === '"') { const r = parseDoubleQuoted(this.s, this.i, this.line); v = r.value; raw = v; this.i = r.end; }
    else if (c === "'") { const r = parseSingleQuoted(this.s, this.i, this.line); v = r.value; raw = v; this.i = r.end; }
    else if (c === '*') {
      const m = /^\*([^\s,\[\]{}]+)/.exec(this.s.slice(this.i));
      if (!m) this.err('不正なエイリアス');
      this.i += m[0].length; v = this.ctx.alias(m[1], this.line);
    } else {
      raw = this.plain(); v = resolveScalar(raw);
    }
    if (tag) v = applyTag(tag, v, raw, this.line);
    if (anchor) this.ctx.anchors.set(anchor, v);
    return v;
  }
  plain() {
    const s = this.s; const start = this.i;
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === ',' || c === ']' || c === '}' || c === '[' || c === '{') break;
      if (c === ':' && /[\s,\[\]{}]/.test(s[this.i + 1] || ' ')) break;
      if (c === '#' && /\s/.test(s[this.i - 1] || '')) break;
      this.i++;
    }
    return s.slice(start, this.i).trim().replace(/[ \t]*\n[ \t]*/g, ' ');
  }
  seq() {
    this.i++; const arr = [];
    for (;;) {
      this.ws();
      if (this.i >= this.s.length) this.err('フローシーケンスが閉じられていません');
      if (this.s[this.i] === ']') { this.i++; return arr; }
      const k = this.node();
      this.ws();
      if (this.s[this.i] === ':') { // [a: b] → 単一ペアのマップ
        this.i++; this.ws();
        const peek = this.s[this.i];
        const val = (peek === ',' || peek === ']') ? null : this.node();
        const o = {}; setProp(o, keyString(k), val); arr.push(o); this.ws();
      } else arr.push(k);
      if (this.s[this.i] === ',') { this.i++; continue; }
      if (this.s[this.i] === ']') { this.i++; return arr; }
      this.err(`フローシーケンスに予期しない文字 "${this.s[this.i] || 'EOF'}"`);
    }
  }
  map() {
    this.i++; const obj = {};
    for (;;) {
      this.ws();
      if (this.i >= this.s.length) this.err('フローマッピングが閉じられていません');
      if (this.s[this.i] === '}') { this.i++; return obj; }
      const k = this.node(); this.ws();
      let val = null;
      if (this.s[this.i] === ':') {
        this.i++; this.ws();
        const peek = this.s[this.i];
        if (peek !== ',' && peek !== '}') val = this.node();
      }
      const ks = keyString(k);
      if (Object.prototype.hasOwnProperty.call(obj, ks)) this.err(`重複キー "${ks}"`);
      setProp(obj, ks, val); this.ws();
      if (this.s[this.i] === ',') { this.i++; continue; }
      if (this.s[this.i] === '}') { this.i++; return obj; }
      this.err(`フローマッピングに予期しない文字 "${this.s[this.i] || 'EOF'}"`);
    }
  }
}

function keyString(k) {
  if (k === null) return 'null';
  if (typeof k === 'object') return JSON.stringify(k);
  return String(k);
}

// ---------- ブロック構文 ----------
function indentOf(text, line) {
  let n = 0;
  while (n < text.length && text[n] === ' ') n++;
  if (text[n] === '\t' && !restIsEmpty(text)) throw new YAMLError('インデントにタブは使用できません', line);
  return n;
}
function isBlank(text) { return /^[ \t]*(?:#.*)?$/.test(text); }
function isSeqLine(t) { return t === '-' || /^-[ \t]/.test(t); }

/** "key: rest" を検出。キー行でなければ null */
function splitKey(t, line) {
  if (t.startsWith('? ') || t === '?') throw new YAMLError('明示キー "? " には対応していません', line);
  if (t[0] === '"' || t[0] === "'") {
    let r;
    try { r = t[0] === '"' ? parseDoubleQuoted(t, 0, line) : parseSingleQuoted(t, 0, line); } catch (_) { return null; }
    let j = r.end; while (t[j] === ' ' || t[j] === '\t') j++;
    if (t[j] === ':' && (j + 1 === t.length || t[j + 1] === ' ' || t[j + 1] === '\t')) return { key: r.value, rest: t.slice(j + 1), quoted: true };
    return null;
  }
  if (t[0] === '[' || t[0] === '{' || t[0] === '|' || t[0] === '>' || t[0] === '*' && !/^\*[^\s]+\s*:/.test(t)) return null;
  for (let j = 0; j < t.length; j++) {
    const c = t[j];
    if (c === '#' && (j === 0 || t[j - 1] === ' ' || t[j - 1] === '\t')) return null;
    if (c === ':' && (j + 1 === t.length || t[j + 1] === ' ' || t[j + 1] === '\t')) {
      let key = t.slice(0, j).trimEnd();
      if (key === '') return null;
      return { key, rest: t.slice(j + 1) };
    }
  }
  return null;
}

class BlockParser {
  constructor(lines) {
    this.lines = lines; this.i = 0; this.anchors = new Map();
  }
  alias(name, line) {
    if (!this.anchors.has(name)) throw new YAMLError(`未定義のエイリアス *${name}`, line);
    return this.anchors.get(name);
  }
  peek() {
    while (this.i < this.lines.length && isBlank(this.lines[this.i].text)) this.i++;
    return this.i < this.lines.length ? this.lines[this.i] : null;
  }
  document() {
    const v = this.node(-1);
    const ln = this.peek();
    if (ln) throw new YAMLError('インデントまたは構造が不正です', ln.no);
    return v;
  }
  node(parentIndent) {
    const ln = this.peek();
    if (!ln) return null;
    const ind = indentOf(ln.text, ln.no);
    if (ind <= parentIndent) return null;
    const t = ln.text.slice(ind);
    if (isSeqLine(t)) return this.seq(ind);
    if (splitKey(t, ln.no)) return this.map(ind);
    return this.inline(t, parentIndent, false);
  }
  seq(indent) {
    const arr = [];
    for (;;) {
      const ln = this.peek();
      if (!ln) break;
      const ind = indentOf(ln.text, ln.no);
      if (ind !== indent) {
        if (ind > indent) throw new YAMLError('インデントが不正です（シーケンス）', ln.no);
        break;
      }
      const t = ln.text.slice(ind);
      if (!isSeqLine(t)) break;
      const rest = t.slice(1);
      if (restIsEmpty(rest)) { this.i++; arr.push(this.node(indent)); continue; }
      const sp = /^[ \t]+/.exec(rest)[0].length;
      this.lines[this.i] = { no: ln.no, text: ' '.repeat(indent + 1 + sp) + rest.slice(sp) };
      arr.push(this.node(indent));
    }
    return arr;
  }
  map(indent) {
    const obj = {}; const merges = [];
    for (;;) {
      const ln = this.peek();
      if (!ln) break;
      const ind = indentOf(ln.text, ln.no);
      if (ind !== indent) {
        if (ind > indent) throw new YAMLError('インデントが不正です（マッピング）', ln.no);
        break;
      }
      const t = ln.text.slice(ind);
      if (isSeqLine(t)) break;
      const kv = splitKey(t, ln.no);
      if (!kv) throw new YAMLError(`"key: value" 形式ではありません: ${t.slice(0, 40)}`, ln.no);
      let key = kv.key;
      if (!kv.quoted && key[0] === '*') key = keyString(this.alias(key.slice(1).trim(), ln.no));
      else if (!kv.quoted && RE_NULL.test(key)) key = 'null';
      const val = this.inline(kv.rest, indent, true);
      if (key === '<<' && !kv.quoted) { merges.push(val); continue; }
      if (Object.prototype.hasOwnProperty.call(obj, key)) throw new YAMLError(`重複キー "${key}"`, ln.no);
      setProp(obj, key, val);
    }
    for (const m of merges) {
      const srcs = Array.isArray(m) ? m : [m];
      for (const src of srcs) {
        if (!src || typeof src !== 'object' || Array.isArray(src)) throw new YAMLError('マージキー << の値はマッピングである必要があります');
        for (const k of Object.keys(src)) if (!Object.prototype.hasOwnProperty.call(obj, k)) setProp(obj, k, src[k]);
      }
    }
    return obj;
  }
  /** 現在行 this.i の残りテキスト t を値として解析（複数行に渡る場合は行を消費） */
  inline(t, parentIndent, isMapValue) {
    const ln = this.lines[this.i];
    const lineNo = ln.no;
    let s = t.replace(/^[ \t]+/, '');
    let anchor = null, tag = null;
    for (;;) {
      if (s[0] === '&') {
        const m = /^&([^\s,\[\]{}]+)/.exec(s); if (!m) throw new YAMLError('不正なアンカー', lineNo);
        anchor = m[1]; s = s.slice(m[0].length).replace(/^[ \t]+/, '');
      } else if (s[0] === '!') {
        const m = /^!\S*/.exec(s); tag = m[0]; s = s.slice(m[0].length).replace(/^[ \t]+/, '');
      } else break;
    }
    let v, raw;
    if (restIsEmpty(s)) {
      // 値は次行以降のブロック
      this.i++;
      const nx = this.peek();
      if (isMapValue && nx && indentOf(nx.text, nx.no) === parentIndent && isSeqLine(nx.text.slice(parentIndent))) v = this.seq(parentIndent);
      else if (anchor && !isMapValue && nx && indentOf(nx.text, nx.no) > parentIndent && splitKey(nx.text.trimStart(), nx.no) === null && !isSeqLine(nx.text.trimStart())) {
        v = this.node(parentIndent);
      } else v = this.node(parentIndent);
      if (v === null && tag) raw = '';
    } else if (s[0] === '*') {
      const m = /^\*([^\s,\[\]{}]+)/.exec(s);
      if (!m || !restIsEmpty(s.slice(m[0].length))) throw new YAMLError('エイリアスの後に余分な内容があります', lineNo);
      this.i++; v = this.alias(m[1], lineNo);
    } else if (s[0] === '|' || s[0] === '>') {
      v = this.blockScalar(s, parentIndent, lineNo); raw = v;
    } else if (s[0] === '"' || s[0] === "'" || s[0] === '[' || s[0] === '{') {
      const sc = new ClosingScanner();
      const parts = [s]; let end = sc.feed(s); let j = this.i;
      while (end < 0) {
        j++;
        if (j >= this.lines.length) throw new YAMLError(s[0] === '"' || s[0] === "'" ? '引用符が閉じられていません' : 'フロー構文が閉じられていません', lineNo);
        const piece = '\n' + this.lines[j].text;
        parts.push(piece);
        end = sc.feed(piece);
      }
      const buf = parts.join('');
      const after = buf.slice(end);
      if (!restIsEmpty(after.split('\n')[0]) || after.includes('\n') && !restIsEmpty(after)) throw new YAMLError(`値の後に余分な内容があります: ${after.trim().slice(0, 30)}`, this.lines[j].no);
      if (s[0] === '"') { v = parseDoubleQuoted(buf, 0, lineNo).value; raw = v; }
      else if (s[0] === "'") { v = parseSingleQuoted(buf, 0, lineNo).value; raw = v; }
      else { const fp = new FlowParser(buf.slice(0, end), lineNo, this); v = fp.node(); }
      this.i = j + 1;
    } else {
      // プレーンスカラー（複数行可）
      let first = s.replace(/[ \t]+#.*$/, '').trimEnd();
      if (isMapValue && /:[ \t]/.test(first)) throw new YAMLError(`マッピングの値に ": " を含む文字列は引用符で囲んでください: ${first.slice(0, 40)}`, lineNo);
      if (/^[@`]/.test(first)) throw new YAMLError(`プレーンスカラーは ${first[0]} で始められません（引用符で囲んでください）`, lineNo);
      const parts = [first];
      this.i++;
      let pendingBlank = 0;
      while (this.i < this.lines.length) {
        const text = this.lines[this.i].text;
        if (/^[ \t]*$/.test(text)) { pendingBlank++; this.i++; continue; }
        const ind = indentOf(text, this.lines[this.i].no);
        const body = text.slice(ind);
        if (ind <= parentIndent || body[0] === '#' || /^(?:---|\.\.\.)(?:\s|$)/.test(text)) break;
        if (splitKey(body, this.lines[this.i].no) && ind > parentIndent && isMapValue) {
          throw new YAMLError('ここにマッピングは置けません（インデントを確認してください）', this.lines[this.i].no);
        }
        if (/[ \t]#/.test(body)) { parts.push((pendingBlank ? '\n'.repeat(pendingBlank) : ' ') + body.replace(/[ \t]+#.*$/, '').trim()); pendingBlank = 0; this.i++; break; }
        parts.push((pendingBlank ? '\n'.repeat(pendingBlank) : ' ') + body.trim());
        pendingBlank = 0; this.i++;
      }
      if (pendingBlank) { // 末尾の空行は消費せず戻す
        this.i -= pendingBlank;
      }
      raw = parts.join('');
      v = tag ? raw : resolveScalar(raw);
    }
    if (tag) v = applyTag(tag, v, raw, lineNo);
    if (anchor) this.anchors.set(anchor, v);
    return v;
  }
  blockScalar(header, parentIndent, lineNo) {
    const m = /^([|>])(?:([1-9])([+-]?)|([+-])([1-9])?|)[ \t]*(?:#.*)?$/.exec(header);
    if (!m) throw new YAMLError(`ブロックスカラーのヘッダが不正です: ${header}`, lineNo);
    const style = m[1];
    const indic = Number(m[2] || m[5] || 0);
    const chomp = m[3] || m[4] || '';
    this.i++;
    const base = parentIndent < 0 ? 0 : parentIndent;
    let contentIndent;
    if (indic) contentIndent = (parentIndent < 0 ? 0 : base) + indic;
    else {
      contentIndent = -1;
      for (let j = this.i; j < this.lines.length; j++) {
        const tx = this.lines[j].text;
        if (/^ *$/.test(tx)) continue;
        const ind = /^ */.exec(tx)[0].length;
        contentIndent = ind;
        break;
      }
      if (contentIndent <= parentIndent) contentIndent = -1;
    }
    const lines = [];
    if (contentIndent > 0 || (contentIndent === 0 && parentIndent < 0)) {
      while (this.i < this.lines.length) {
        const tx = this.lines[this.i].text;
        if (/^ *$/.test(tx)) { lines.push(tx.length > contentIndent ? tx.slice(contentIndent) : ''); this.i++; continue; }
        const ind = /^ */.exec(tx)[0].length;
        if (ind < contentIndent) break;
        if (parentIndent < 0 && contentIndent === 0 && /^(?:---|\.\.\.)(?:\s|$)/.test(tx)) break;
        lines.push(tx.slice(contentIndent)); this.i++;
      }
    } else {
      while (this.i < this.lines.length && /^ *$/.test(this.lines[this.i].text)) { lines.push(''); this.i++; }
    }
    // 末尾の空行を分離
    let last = lines.length;
    while (last > 0 && lines[last - 1] === '') last--;
    const body = lines.slice(0, last);
    const trailing = lines.length - last;
    let text;
    if (style === '|') text = body.join('\n');
    else {
      text = ''; let empties = 0; let prevMore = false; let started = false;
      for (const l of body) {
        if (l === '') { empties++; continue; }
        const more = /^[ \t]/.test(l);
        if (!started) { text += '\n'.repeat(empties) + l; started = true; }
        else if (empties > 0) text += (more || prevMore ? '\n'.repeat(empties + 1) : '\n'.repeat(empties)) + l;
        else text += (more || prevMore ? '\n' : ' ') + l;
        empties = 0; prevMore = more;
      }
    }
    if (body.length === 0) return chomp === '+' ? '\n'.repeat(trailing) : '';
    if (chomp === '-') return text;
    if (chomp === '+') return text + '\n' + '\n'.repeat(trailing);
    return text + '\n';
  }
}

/** エイリアス展開後の総ノード数・総文字数を見積もり、上限超過ならエラー（Billion Laughs 対策） */
function checkExpansion(v) {
  const memo = new Map();
  function size(x, depth) {
    if (depth > 10000) throw new YAMLError('ネストが深すぎます');
    if (typeof x === 'string') return x.length + 1;
    if (!x || typeof x !== 'object' || x instanceof LosslessNumber) return 1;
    if (memo.has(x)) return memo.get(x);
    let n = 1;
    for (const k of Object.keys(x)) { n += k.length + size(x[k], depth + 1); if (n > MAX_EXPANDED_COST) break; }
    memo.set(x, n);
    return n;
  }
  if (size(v, 0) > MAX_EXPANDED_COST) throw new YAMLError(`エイリアス展開後のサイズが大きすぎます（上限 ${MAX_EXPANDED_COST / 1e6}M 文字相当。Billion Laughs 対策で中断）`);
}

/** 全ドキュメントを配列で返す */
function parseAll(text) {
  const src = String(text).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const raw = src.split('\n');
  if (raw.length > 1 && raw[raw.length - 1] === '') raw.pop(); // ファイル末尾の改行は行を作らない
  const docs = [];
  let cur = []; let explicit = false; let seenDirectiveArea = true;
  const flush = (force) => {
    const hasContent = cur.some((l) => !isBlank(l.text));
    if (hasContent || force) {
      const p = new BlockParser(cur);
      const v = hasContent ? p.document() : null;
      checkExpansion(v);
      docs.push(v);
    }
    cur = [];
  };
  for (let k = 0; k < raw.length; k++) {
    const text = raw[k];
    if (seenDirectiveArea && /^%/.test(text)) continue;
    const dm = /^---(?:[ \t]+(.*))?$/.exec(text);
    if (dm) {
      flush(explicit);
      explicit = true; seenDirectiveArea = false;
      if (dm[1] !== undefined && !restIsEmpty(dm[1])) cur.push({ no: k + 1, text: dm[1] });
      continue;
    }
    if (/^\.\.\.(?:[ \t].*)?$/.test(text)) { flush(explicit); explicit = false; seenDirectiveArea = true; continue; }
    if (!isBlank(text)) seenDirectiveArea = false;
    cur.push({ no: k + 1, text });
  }
  flush(explicit);
  return docs;
}

/** 単一ドキュメントなら値、複数なら配列、空なら null */
function parse(text) {
  const docs = parseAll(text);
  if (docs.length === 0) return null;
  if (docs.length === 1) return docs[0];
  return docs;
}

// ---------- シリアライズ ----------
function looksNonString(s) {
  return RE_NULL.test(s) || RE_TRUE.test(s) || RE_FALSE.test(s) || RE_INT.test(s) || RE_OCT.test(s) || RE_HEX.test(s) ||
    RE_FLOAT.test(s) || RE_INF.test(s) || RE_NAN.test(s) || /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|on|On|ON|off|Off|OFF)$/.test(s) ||
    /^[-+]?[0-9][0-9_]*(?:\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?$/.test(s) || /^\d{4}-\d\d-\d\d/.test(s) ||
    /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+(?:\.[0-9_]*)?$/.test(s) || // YAML 1.1 の 60 進数 (12:30:00)
    /^[-+]?0b[01_]+$/.test(s) || /^[-+]?0x[0-9a-fA-F_]+$/.test(s) || /^[-+]?0[0-7_]+$/.test(s) || /^(?:<<|=)$/.test(s);
}

function isPlainSafe(s) {
  if (s === '' || looksNonString(s)) return false;
  if (/^[\s]|[\s]$/.test(s)) return false;
  if (/[\x00-\x1f\x7f-\x9f\u2028\u2029\ufeff]/.test(s)) return false;
  if (/^[-?:,\[\]{}#&*!|>'"%@`]/.test(s)) return false;
  if (/: |:$| #|[\[\]{},]/.test(s)) return false;
  if (/^(?:---|\.\.\.)/.test(s)) return false;
  return true;
}

/** YAML のダブルクォート文字列。JSON の規則に加え、YAML 1.1 パーサが許さない C1 制御文字・行区切りもエスケープ */
function quote(s) {
  return JSON.stringify(s).replace(/[\x7f-\x9f\u2028\u2029\ufeff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));
}

function scalarRepr(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'bigint') return String(v);
  if (v instanceof LosslessNumber) return v.raw;
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return '.nan';
    if (v === Infinity) return '.inf';
    if (v === -Infinity) return '-.inf';
    if (Object.is(v, -0)) return '-0.0';
    return String(v);
  }
  const s = String(v);
  return isPlainSafe(s) ? s : quote(s);
}

function canBlock(s) {
  return s.includes('\n') && /[^\s]/.test(s) && !/[\r\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029\ufeff]/.test(s) && !/[ \t]\n|[ \t]$/.test(s.replace(/\n+$/, ''));
}

function blockLines(s, ind) {
  let chomp = '';
  if (!s.endsWith('\n')) chomp = '-';
  else if (s.endsWith('\n\n')) chomp = '+';
  const indicator = /^[ \n]/.test(s) ? '2' : '';
  let body = s;
  if (chomp === '') body = s.slice(0, -1);
  else if (chomp === '+') body = s.slice(0, -1);
  const pad = ' '.repeat(ind);
  const lines = body.split('\n').map((l) => (l === '' ? '' : pad + l));
  return { header: '|' + indicator + chomp, lines };
}

function isContainer(v) {
  return v && typeof v === 'object' && !(v instanceof LosslessNumber) && (Array.isArray(v) ? v.length > 0 : Object.keys(v).length > 0);
}
function emptyContainer(v) {
  if (Array.isArray(v)) return '[]';
  return '{}';
}

function renderLines(v, ind) {
  const pad = ' '.repeat(ind);
  if (Array.isArray(v)) {
    if (v.length === 0) return [pad + '[]'];
    const out = [];
    for (const item of v) {
      if (isContainer(item)) {
        const child = renderLines(item, ind + 2);
        out.push(pad + '- ' + child[0].slice(ind + 2));
        for (let k = 1; k < child.length; k++) out.push(child[k]);
      } else if (item && typeof item === 'object' && !(item instanceof LosslessNumber)) out.push(pad + '- ' + emptyContainer(item));
      else if (typeof item === 'string' && canBlock(item)) {
        const b = blockLines(item, ind + 2);
        out.push(pad + '- ' + b.header); for (const l of b.lines) out.push(l);
      } else out.push(pad + '- ' + scalarRepr(item));
    }
    return out;
  }
  if (v && typeof v === 'object' && !(v instanceof LosslessNumber)) {
    const keys = Object.keys(v);
    if (keys.length === 0) return [pad + '{}'];
    const out = [];
    for (const k of keys) {
      const kr = (isPlainSafe(k) ? k : quote(k));
      const val = v[k];
      if (val === undefined || typeof val === 'function') continue;
      if (isContainer(val)) {
        out.push(pad + kr + ':');
        for (const l of renderLines(val, ind + 2)) out.push(l);
      } else if (val && typeof val === 'object' && !(val instanceof LosslessNumber)) out.push(pad + kr + ': ' + emptyContainer(val));
      else if (typeof val === 'string' && canBlock(val)) {
        const b = blockLines(val, ind + 2);
        out.push(pad + kr + ': ' + b.header); for (const l of b.lines) out.push(l);
      } else out.push(pad + kr + ': ' + scalarRepr(val));
    }
    return out;
  }
  if (typeof v === 'string' && canBlock(v)) {
    const b = blockLines(v, ind + 2);
    const r = [pad + b.header]; for (const l of b.lines) r.push(l); return r;
  }
  return [pad + scalarRepr(v)];
}

function stringify(v) {
  return renderLines(v, 0).join('\n') + '\n';
}

module.exports = { parse, parseAll, stringify, resolveScalar, YAMLError };
