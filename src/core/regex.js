'use strict';
// 正規表現テスター（マッチ列挙・グループ・置換）

const MAX_MATCHES = 5000;

/** "/pattern/flags" 形式の入力も受け付ける */
function compile(pattern, flags = '') {
  let p = String(pattern), f = String(flags);
  const m = /^\/([\s\S]+)\/([dgimsuyv]*)$/.exec(p);
  if (m && !f) { p = m[1]; f = m[2]; }
  const uniq = [...new Set(f.split(''))].join('');
  try {
    return { ok: true, re: new RegExp(p, uniq), source: p, flags: uniq };
  } catch (e) {
    return { ok: false, error: e.message.replace(/^Invalid regular expression: /, '') };
  }
}

/**
 * すべてのマッチを列挙
 * @returns {{matches:{index:number,end:number,text:string,groups:{name:string|null,index:number,text:string|undefined,start?:number,end?:number}[]}[], truncated:boolean}}
 */
function matchAll(re, text, limit = MAX_MATCHES) {
  const flags = re.flags.includes('g') ? re.flags : re.flags + 'g';
  const withD = flags.includes('d') ? flags : flags + 'd';
  let r;
  try { r = new RegExp(re.source, withD); } catch (_) { r = new RegExp(re.source, flags); }
  const global = re.flags.includes('g') || re.flags.includes('y');
  const names = groupNames(re.source);
  const out = [];
  let m; let truncated = false;
  r.lastIndex = 0;
  while ((m = r.exec(text)) !== null) {
    if (out.length >= limit) { truncated = true; break; }
    const groups = [];
    for (let gi = 1; gi < m.length; gi++) {
      const g = { index: gi, name: names[gi - 1] || null, text: m[gi] };
      if (m.indices && m.indices[gi]) { g.start = m.indices[gi][0]; g.end = m.indices[gi][1]; }
      groups.push(g);
    }
    out.push({ index: m.index, end: m.index + m[0].length, text: m[0], groups });
    if (m[0] === '') { // ゼロ幅マッチの無限ループ防止（サロゲートペアを跨がない）
      const c = text.codePointAt(r.lastIndex);
      r.lastIndex += (r.unicode || r.unicodeSets) && c > 0xffff ? 2 : 1;
    }
    if (!global) break;
  }
  return { matches: out, truncated };
}

/** パターン中のキャプチャグループ名（無名は null）を出現順に返す */
function groupNames(src) {
  const names = []; let inClass = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; continue; }
    if (c !== '(') continue;
    if (src[i + 1] !== '?') { names.push(null); continue; }
    const m = /^\(\?<([A-Za-z_$][\w$]*)>/.exec(src.slice(i));
    if (m) names.push(m[1]);
  }
  return names;
}

/** 置換プレビュー（$1, $<name>, $& 等は標準どおり） */
function replace(re, text, replacement) {
  return String(text).replace(re, replacement);
}

/** ハイライト用にテキストをセグメント化 [{text, match:boolean, n}] */
function segments(text, matches) {
  const segs = []; let pos = 0;
  matches.forEach((m, n) => {
    if (m.index > pos) segs.push({ text: text.slice(pos, m.index), match: false });
    if (m.end > m.index) segs.push({ text: text.slice(m.index, m.end), match: true, n });
    else segs.push({ text: '', match: true, n, empty: true });
    pos = Math.max(pos, m.end);
  });
  if (pos < text.length) segs.push({ text: text.slice(pos), match: false });
  return segs;
}

/**
 * 危険（指数的バックトラック）になりやすいパターンの簡易検出:
 * 量指定子（+ * {n,}）を内部に含むグループ自体に量指定子が付いているか、を括弧の構造で判定する
 */
function riskyPattern(src) {
  const stack = [{ inner: false }];
  let inClass = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; continue; }
    if (c === '(') { stack.push({ inner: false }); continue; }
    const isQ = (ch, k) => ch === '+' || ch === '*' || (ch === '{' && /^\{\d+,\d*\}/.test(src.slice(k)));
    if (c === ')') {
      const g = stack.length > 1 ? stack.pop() : { inner: false };
      const nx = src[i + 1];
      if (g.inner && isQ(nx, i + 1)) return true;
      if (g.inner) stack[stack.length - 1].inner = true;
      if (isQ(nx, i + 1)) stack[stack.length - 1].inner = true;
      continue;
    }
    if (isQ(c, i)) stack[stack.length - 1].inner = true;
  }
  return false;
}

module.exports = { groupNames, compile, matchAll, replace, segments, riskyPattern, MAX_MATCHES };
