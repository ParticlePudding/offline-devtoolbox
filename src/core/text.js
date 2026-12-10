'use strict';
// ケース変換・行操作

/** 単語分割: camelCase / PascalCase / snake / kebab / 空白 / 略語(HTTPServer) / 数字 に対応 */
function splitWords(s) {
  return String(s)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

const CASES = {
  camel: (ws) => ws.map((w, i) => (i ? cap(w) : w.toLowerCase())).join(''),
  pascal: (ws) => ws.map(cap).join(''),
  snake: (ws) => ws.map((w) => w.toLowerCase()).join('_'),
  constant: (ws) => ws.map((w) => w.toUpperCase()).join('_'),
  kebab: (ws) => ws.map((w) => w.toLowerCase()).join('-'),
  dot: (ws) => ws.map((w) => w.toLowerCase()).join('.'),
  title: (ws) => ws.map(cap).join(' '),
  sentence: (ws) => ws.map((w, i) => (i ? w.toLowerCase() : cap(w))).join(' '),
};

/** 1行ずつ変換（複数行の一括変換に対応） */
function convertCase(text, kind) {
  if (kind === 'upper') return String(text).toUpperCase();
  if (kind === 'lower') return String(text).toLowerCase();
  const f = CASES[kind];
  if (!f) throw new Error(`未知のケース: ${kind}`);
  return String(text).split(/\r?\n/).map((line) => {
    const lead = /^\s*/.exec(line)[0];
    const ws = splitWords(line);
    return ws.length ? lead + f(ws) : line;
  }).join('\n');
}

function allCases(text) {
  const out = {};
  for (const k of [...Object.keys(CASES), 'upper', 'lower']) out[k] = convertCase(text, k);
  return out;
}

const collator = typeof Intl !== 'undefined' ? new Intl.Collator('ja', { numeric: true, sensitivity: 'base' }) : null;

/**
 * 行操作
 * @param {string} text
 * @param {{sort?:'none'|'asc'|'desc'|'natural'|'length'|'reverse'|'shuffle', ignoreCase?:boolean, dedupe?:boolean,
 *          trim?:boolean, removeEmpty?:boolean, random?:()=>number}} opt
 */
function processLines(text, opt = {}) {
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  let lines = String(text).split(/\r\n|\n|\r/);
  const before = lines.length;
  if (opt.trim) lines = lines.map((l) => l.trim());
  if (opt.removeEmpty) lines = lines.filter((l) => l.trim() !== '');
  let removedDup = 0;
  if (opt.dedupe) {
    const seen = new Set();
    const out = [];
    for (const l of lines) {
      const k = opt.ignoreCase ? l.toLowerCase() : l;
      if (seen.has(k)) { removedDup++; continue; }
      seen.add(k); out.push(l);
    }
    lines = out;
  }
  const cmpBasic = (a, b) => {
    const x = opt.ignoreCase ? a.toLowerCase() : a; const y = opt.ignoreCase ? b.toLowerCase() : b;
    return x < y ? -1 : x > y ? 1 : 0;
  };
  switch (opt.sort) {
    case 'asc': lines.sort(cmpBasic); break;
    case 'desc': lines.sort((a, b) => cmpBasic(b, a)); break;
    case 'natural': lines.sort((a, b) => (collator ? collator.compare(a, b) : cmpBasic(a, b)) || cmpBasic(a, b)); break;
    case 'natural-desc': lines.sort((a, b) => (collator ? collator.compare(b, a) : cmpBasic(b, a)) || cmpBasic(b, a)); break;
    case 'length': lines.sort((a, b) => a.length - b.length || cmpBasic(a, b)); break;
    case 'reverse': lines.reverse(); break;
    case 'shuffle': {
      const rnd = opt.random || Math.random;
      for (let i = lines.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [lines[i], lines[j]] = [lines[j], lines[i]]; }
      break;
    }
    default: break;
  }
  return { text: lines.join(eol), before, after: lines.length, removedDup };
}

module.exports = { splitWords, convertCase, allCases, processLines };
