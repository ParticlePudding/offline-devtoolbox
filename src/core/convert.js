'use strict';
// JSON ⇄ YAML ⇄ CSV 相互変換
const json = require('./json.js');
const yaml = require('./yaml.js');
const csv = require('./csv.js');

/** 入力形式の推定 */
function detect(text) {
  const s = String(text).replace(/^\ufeff/, '').trim();
  if (s === '') return null;
  if (/^[[{]/.test(s) && json.parse(s, { lenient: true }).ok) return 'json';
  const lines = s.split(/\r?\n/);
  const first = lines[0];
  if (lines.length > 1 && /[,\t;]/.test(first) && !/:\s/.test(first) && !/^\s*-\s/.test(first)) {
    const d = csv.detectDelimiter(s);
    const r = csv.parse(s, { delimiter: d });
    if (r.rows.length > 1 && r.rows[0].length > 1 && r.rows.every((row) => row.length === r.rows[0].length || (row.length === 1 && row[0] === ''))) return 'csv';
  }
  return 'yaml';
}

function parseAs(text, fmt, opt = {}) {
  if (fmt === 'json') {
    const r = json.parse(text, { lenient: opt.lenient !== false });
    if (!r.ok) {
      const e = new Error(r.error.line ? `${r.error.line}行${r.error.column}列: ${r.error.message}` : r.error.message);
      e.line = r.error.line; throw e;
    }
    return { value: r.value, warnings: r.warnings || [] };
  }
  if (fmt === 'yaml') {
    const docs = yaml.parseAll(text);
    if (docs.length > 1) return { value: docs, warnings: [], multiDoc: true };
    return { value: docs.length ? docs[0] : null, warnings: [] };
  }
  if (fmt === 'csv') {
    const r = csv.toJSON(text, { inferTypes: opt.inferTypes !== false, unflatten: !!opt.unflatten });
    return { value: r.value, warnings: r.warnings };
  }
  throw new Error(`未知の形式: ${fmt}`);
}

function serialize(value, fmt, opt = {}) {
  if (fmt === 'json') return json.stringify(value, opt.indent === undefined ? 2 : opt.indent);
  if (fmt === 'yaml') return yaml.stringify(value);
  if (fmt === 'csv') return csv.fromJSON(value, { delimiter: opt.delimiter, formulaGuard: !!opt.formulaGuard, warnings: opt.warnings });
  throw new Error(`未知の形式: ${fmt}`);
}

/**
 * @returns {{output:string, from:string, to:string, warnings:string[]}}
 */
function convert(text, from, to, opt = {}) {
  const src = from === 'auto' || !from ? detect(text) : from;
  if (!src) return { output: '', from: null, to, warnings: [] };
  const { value, warnings, multiDoc } = parseAs(text, src, opt);
  if (multiDoc && to === 'yaml') {
    const output = value.map((d) => '---\n' + yaml.stringify(d)).join('');
    return { output, from: src, to, warnings };
  }
  if (multiDoc) warnings.push(`${value.length} 個の YAML ドキュメントを 1 つの配列にまとめました`);
  if (to === 'json' && hasNonFinite(value)) warnings.push('NaN / Infinity は JSON で表現できないため null になります');
  const output = serialize(value, to, Object.assign({}, opt, { warnings }));
  return { output, from: src, to, warnings };
}

function hasNonFinite(v, depth = 0) {
  if (typeof v === 'number') return !Number.isFinite(v);
  if (v && typeof v === 'object' && depth < 200) return Object.keys(v).some((k) => hasNonFinite(v[k], depth + 1));
  return false;
}

module.exports = { detect, parseAs, serialize, convert };
