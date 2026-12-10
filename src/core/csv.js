'use strict';
// RFC 4180 準拠 CSV パーサ／シリアライザ（区切り文字自動判定・引用符内改行対応）
const { LosslessNumber, numberValue, stringify: jsonStringify } = require('./json.js');

function detectDelimiter(text) {
  const cands = [',', '\t', ';', '|'];
  const sample = text.split(/\r\n|\n|\r/).slice(0, 20).filter((l) => l.length);
  if (!sample.length) return ',';
  let best = ',', bestScore = -1;
  for (const d of cands) {
    const counts = sample.map((l) => countOutsideQuotes(l, d));
    const first = counts[0];
    if (first === 0) continue;
    const consistent = counts.filter((c) => c === first).length;
    const score = consistent * 1000 + first;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

function countOutsideQuotes(line, d) {
  let n = 0, q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') q = !q;
    else if (c === d && !q) n++;
  }
  return n;
}

/**
 * CSV → 2次元配列
 * @returns {{rows:string[][], delimiter:string, warnings:string[]}}
 */
function parse(text, opt = {}) {
  let s = String(text);
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const d = opt.delimiter || detectDelimiter(s);
  const rows = []; const warnings = [];
  let row = [], field = '', i = 0, inQ = false, line = 1, quotedField = false;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    if (inQ) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQ = false; i++;
        // 閉じ引用符の後は区切り/改行のみ許容
        if (i < n && s[i] !== d && s[i] !== '\n' && s[i] !== '\r') {
          warnings.push(`${line}行目: 閉じ引用符の後に文字があります`);
        }
        continue;
      }
      if (c === '\n') line++;
      field += c; i++; continue;
    }
    if (c === '"' && field === '' && !quotedField) { inQ = true; quotedField = true; i++; continue; }
    if (c === d) { row.push(field); field = ''; quotedField = false; i++; continue; }
    if (c === '\r' || c === '\n') {
      row.push(field); rows.push(row); row = []; field = ''; quotedField = false;
      if (c === '\r' && s[i + 1] === '\n') i++;
      i++; line++; continue;
    }
    field += c; i++;
  }
  if (inQ) warnings.push('引用符が閉じられていません（末尾まで1フィールドとして扱いました）');
  if (field !== '' || row.length || quotedField) { row.push(field); rows.push(row); }
  // 列数不一致の警告
  if (rows.length > 1) {
    const w = rows[0].length;
    const bad = rows.findIndex((r) => r.length !== w);
    if (bad > 0) warnings.push(`${bad + 1}レコード目の列数(${rows[bad].length})がヘッダ(${w})と異なります`);
  }
  return { rows, delimiter: d, warnings };
}

function needsQuote(v, d) {
  return v.includes(d) || v.includes('"') || v.includes('\n') || v.includes('\r') || /^\s|\s$/.test(v);
}

function cell(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof LosslessNumber) return v.raw;
  if (typeof v === 'object') return jsonStringify(v);
  return String(v);
}

/** 2次元配列 → CSV */
function stringify(rows, opt = {}) {
  const d = opt.delimiter || ',';
  const eol = opt.eol || '\r\n';
  return rows.map((r) => r.map((v) => {
    let s = cell(v);
    if (opt.formulaGuard && /^[=+\-@\t\r]/.test(s) && !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(s)) s = "'" + s; // CSVインジェクション対策（数値は除外）
    return needsQuote(s, d) || (opt.quoteAll) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(d)).join(eol);
}

function setProp(obj, key, val) {
  Object.defineProperty(obj, key, { value: val, enumerable: true, writable: true, configurable: true });
}

/** ネストしたオブジェクトをドット区切りキーに平坦化（キー衝突時は "key (2)" に退避して warnings に記録） */
function flatten(obj, prefix = '', out = {}, warnings = null) {
  const put = (k, v) => {
    let key = k;
    if (Object.prototype.hasOwnProperty.call(out, key)) {
      let n = 2; while (Object.prototype.hasOwnProperty.call(out, `${k} (${n})`)) n++;
      key = `${k} (${n})`;
      if (warnings && !warnings.includes(`列名 "${k}" が衝突したため "${key}" に退避しました`)) warnings.push(`列名 "${k}" が衝突したため "${key}" に退避しました`);
    }
    setProp(out, key, v);
  };
  if (obj === null || typeof obj !== 'object' || obj instanceof LosslessNumber) { put(prefix || 'value', obj); return out; }
  const keys = Array.isArray(obj) ? obj.map((_, i) => String(i)) : Object.keys(obj);
  if (keys.length === 0 && prefix) { put(prefix, Array.isArray(obj) ? '[]' : '{}'); return out; }
  for (const k of keys) {
    const key = prefix ? prefix + '.' + k : k;
    const v = obj[k];
    if (v && typeof v === 'object' && !(v instanceof LosslessNumber)) flatten(v, key, out, warnings);
    else put(key, v);
  }
  return out;
}

/** JSON 値（オブジェクト配列想定）→ CSV */
function fromJSON(value, opt = {}) {
  let arr = Array.isArray(value) ? value : [value];
  const flat = arr.map((x) => (x !== null && typeof x === 'object' && !(x instanceof LosslessNumber) ? (opt.flatten === false ? x : flatten(x, '', {}, opt.warnings || null)) : { value: x }));
  const header = [];
  const seen = new Set();
  for (const o of flat) for (const k of Object.keys(o)) if (!seen.has(k)) { seen.add(k); header.push(k); }
  const rows = [header, ...flat.map((o) => header.map((h) => (Object.prototype.hasOwnProperty.call(o, h) ? o[h] : '')))];
  return stringify(rows, opt);
}

function inferType(s) {
  if (s === '') return '';
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(s)) return numberValue(s); // 表記は保持される
  return s;
}

/** CSV → オブジェクト配列（ヘッダ行あり） */
function toJSON(text, opt = {}) {
  const { rows, delimiter, warnings } = parse(text, opt);
  if (rows.length === 0) return { value: [], delimiter, warnings };
  const header = rows[0].map((h, i) => (h === '' ? `col${i + 1}` : h));
  const dup = header.filter((h, i) => header.indexOf(h) !== i);
  if (dup.length) warnings.push(`重複したヘッダ: ${[...new Set(dup)].join(', ')}（後勝ち）`);
  const value = rows.slice(1).filter((r) => !(r.length === 1 && r[0] === '')).map((r) => {
    const o = {};
    header.forEach((h, i) => {
      const raw = r[i] === undefined ? '' : r[i];
      const v = opt.inferTypes === false ? raw : inferType(raw);
      if (opt.unflatten) {
        if (!setDeep(o, h, v)) {
          let k = h, n = 2;
          while (Object.prototype.hasOwnProperty.call(o, k)) k = `${h} (${n++})`;
          const msg = `列 "${h}" が他の列とネストで衝突するため "${k}" として保持しました`;
          if (!warnings.includes(msg)) warnings.push(msg);
          setProp(o, k, v);
        }
      } else setProp(o, h, v);
    });
    return o;
  });
  return { value: opt.unflatten ? value.map(restoreContainers) : value, delimiter, warnings };
}

/** unflatten 後: 0..n-1 の連番キーだけのオブジェクトを配列に、"[]" / "{}" を空コンテナに戻す */
function restoreContainers(v) {
  if (v === '[]') return [];
  if (v === '{}') return {};
  if (!v || typeof v !== 'object' || v instanceof LosslessNumber) return v;
  const keys = Object.keys(v);
  for (const k of keys) setProp(v, k, restoreContainers(v[k]));
  if (keys.length && keys.every((k, i) => k === String(i))) return keys.map((k) => v[k]);
  return v;
}

/** "a.b.c" を辿ってネストした値を設定。既存の値と衝突する場合は false を返す */
function setDeep(o, path, v) {
  const parts = path.split('.');
  let cur = o;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!Object.prototype.hasOwnProperty.call(cur, p)) setProp(cur, p, {});
    else if (cur[p] === null || typeof cur[p] !== 'object' || cur[p] instanceof LosslessNumber) return false;
    cur = cur[p];
  }
  const last = parts[parts.length - 1];
  if (Object.prototype.hasOwnProperty.call(cur, last)) return false;
  setProp(cur, last, v);
  return true;
}

module.exports = { parse, stringify, detectDelimiter, flatten, fromJSON, toJSON, inferType };
