'use strict';
// Myers O(ND) 差分アルゴリズム（行単位・文字単位）

const MAX_D = 3000; // 編集距離の上限（超えたら粗い差分にフォールバック）

/**
 * 汎用 Myers diff。a, b は比較用キーの配列。
 * @returns {{op:'eq'|'del'|'ins', ai:number, bi:number}[]} 1要素ずつの編集スクリプト
 */
function myers(a, b, eq = (x, y) => x === y) {
  // 共通の先頭・末尾を除去
  let start = 0;
  while (start < a.length && start < b.length && eq(a[start], b[start])) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && eq(a[endA - 1], b[endB - 1])) { endA--; endB--; }
  const A = a.slice(start, endA), B = b.slice(start, endB);
  const N = A.length, M = B.length, MAX = N + M;
  const script = [];
  for (let i = 0; i < start; i++) script.push({ op: 'eq', ai: i, bi: i });
  let middle;
  if (N === 0) middle = B.map((_, j) => ({ op: 'ins', ai: start, bi: start + j }));
  else if (M === 0) middle = A.map((_, i) => ({ op: 'del', ai: start + i, bi: start }));
  else {
    const off = MAX;
    let v = new Int32Array(2 * MAX + 2);
    const trace = [];
    let found = false, D = 0, fallback = false;
    for (D = 0; D <= MAX; D++) {
      if (D > MAX_D) { fallback = true; break; }
      trace.push(v.slice(off - D - 1 < 0 ? 0 : off - D - 1, off + D + 2));
      for (let k = -D; k <= D; k += 2) {
        let x;
        if (k === -D || (k !== D && v[off + k - 1] < v[off + k + 1])) x = v[off + k + 1];
        else x = v[off + k - 1] + 1;
        let y = x - k;
        while (x < N && y < M && eq(A[x], B[y])) { x++; y++; }
        v[off + k] = x;
        if (x >= N && y >= M) { found = true; break; }
      }
      if (found) break;
    }
    if (fallback || !found) {
      middle = [...A.map((_, i) => ({ op: 'del', ai: start + i, bi: start })), ...B.map((_, j) => ({ op: 'ins', ai: start + N, bi: start + j }))];
      middle.fallback = true;
    } else {
      // バックトラック
      const rev = [];
      let x = N, y = M;
      for (let d = D; d > 0; d--) {
        const vs = trace[d]; const base = off - d - 1 < 0 ? 0 : off - d - 1;
        const get = (k) => vs[off + k - base];
        const k = x - y;
        let prevK;
        if (k === -d || (k !== d && get(k - 1) < get(k + 1))) prevK = k + 1; else prevK = k - 1;
        const prevX = get(prevK), prevY = prevX - prevK;
        while (x > prevX && y > prevY) { x--; y--; rev.push({ op: 'eq', ai: start + x, bi: start + y }); }
        if (x === prevX) { y--; rev.push({ op: 'ins', ai: start + x, bi: start + y }); }
        else { x--; rev.push({ op: 'del', ai: start + x, bi: start + y }); }
      }
      while (x > 0 && y > 0) { x--; y--; rev.push({ op: 'eq', ai: start + x, bi: start + y }); }
      middle = rev.reverse();
    }
  }
  for (const s of middle) script.push(s);
  for (let i = 0; i < a.length - endA; i++) script.push({ op: 'eq', ai: endA + i, bi: endB + i });
  if (middle.fallback) script.fallback = true;
  return script;
}

/**
 * 大きな入力向け: patience 方式で両側に 1 回ずつしか現れない行をアンカーにして区間分割し、
 * 区間ごとに Myers を適用する。Myers 単体が上限 MAX_D を超えても「全行変更」にならない。
 */
function patience(a, b) {
  const out = [];
  const stack = [[0, a.length, 0, b.length, 0]];
  let fallback = false;
  // 後で順序どおり出力するため、区間を左から処理する再帰を明示スタックで行う
  function solve(aLo, aHi, bLo, bHi, depth) {
    // 共通先頭・末尾
    while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) { out.push({ op: 'eq', ai: aLo, bi: bLo }); aLo++; bLo++; }
    const tail = [];
    while (aHi > aLo && bHi > bLo && a[aHi - 1] === b[bHi - 1]) { aHi--; bHi--; tail.push({ op: 'eq', ai: aHi, bi: bHi }); }
    if (aLo < aHi || bLo < bHi) {
      const anchors = depth < 64 ? uniqueAnchors(a, b, aLo, aHi, bLo, bHi) : [];
      if (!anchors.length) {
        const sc = myers(a.slice(aLo, aHi), b.slice(bLo, bHi));
        if (sc.fallback) fallback = true;
        for (const x of sc) out.push({ op: x.op, ai: x.ai + aLo, bi: x.bi + bLo });
      } else {
        let pa = aLo, pb = bLo;
        for (const [i, j] of anchors) {
          solve(pa, i, pb, j, depth + 1);
          out.push({ op: 'eq', ai: i, bi: j });
          pa = i + 1; pb = j + 1;
        }
        solve(pa, aHi, pb, bHi, depth + 1);
      }
    }
    for (let k = tail.length - 1; k >= 0; k--) out.push(tail[k]);
  }
  void stack;
  solve(0, a.length, 0, b.length, 0);
  if (fallback) out.fallback = true;
  return out;
}

/** 区間内で両側に 1 回だけ現れる行の対応から、最長増加部分列（順序が保たれるアンカー）を求める */
function uniqueAnchors(a, b, aLo, aHi, bLo, bHi) {
  const ca = new Map(), cb = new Map();
  for (let i = aLo; i < aHi; i++) { const v = ca.get(a[i]); ca.set(a[i], v === undefined ? i : -1); }
  for (let j = bLo; j < bHi; j++) { const v = cb.get(b[j]); cb.set(b[j], v === undefined ? j : -1); }
  const pairs = [];
  for (const [k, i] of ca) { if (i < 0) continue; const j = cb.get(k); if (j !== undefined && j >= 0) pairs.push([i, j]); }
  pairs.sort((x, y) => x[0] - y[0]);
  // LIS（j について）O(n log n)
  const tails = [], prev = new Array(pairs.length).fill(-1), idx = [];
  for (let p = 0; p < pairs.length; p++) {
    const j = pairs[p][1];
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[tails[mid]][1] < j) lo = mid + 1; else hi = mid; }
    if (lo > 0) prev[p] = tails[lo - 1];
    tails[lo] = p; idx[lo] = p;
  }
  const res = [];
  for (let p = tails.length ? tails[tails.length - 1] : -1; p >= 0; p = prev[p]) res.push(pairs[p]);
  return res.reverse();
}

/** 通常は最小編集の Myers、上限を超えたら patience 分割に切り替える */
function diffSeq(a, b) {
  const sc = myers(a, b);
  if (!sc.fallback) return sc;
  return patience(a, b);
}

/** 改行コードと末尾改行の情報 */
function eolInfo(s) {
  const crlf = (s.match(/\r\n/g) || []).length;
  const lf = (s.match(/\n/g) || []).length - crlf;
  const cr = (s.match(/\r(?!\n)/g) || []).length;
  const kinds = [crlf && 'CRLF', lf && 'LF', cr && 'CR'].filter(Boolean);
  return { style: kinds.length === 0 ? 'なし' : kinds.length === 1 ? kinds[0] : `混在(${kinds.join('+')})`, finalNewline: /[\r\n]$/.test(s) };
}

function splitLines(s) {
  if (s === '') return [];
  const lines = String(s).split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === '') lines.pop(); // 末尾改行
  return lines;
}

function normalizer(opt) {
  return (l) => {
    let s = l;
    if (opt.ignoreWhitespace) s = s.replace(/\s+/g, ' ').trim();
    if (opt.ignoreCase) s = s.toLowerCase();
    return s;
  };
}

/**
 * 行差分
 * @returns {{rows:{type:'eq'|'del'|'ins'|'mod', aNo:number|null, bNo:number|null, a:string|null, b:string|null}[], stats:{add:number,del:number,mod:number,eq:number}, fallback:boolean}}
 */
function diffLines(aText, bText, opt = {}) {
  const a = splitLines(aText), b = splitLines(bText);
  const norm = normalizer(opt);
  const ka = a.map(norm), kb = b.map(norm);
  const script = diffSeq(ka, kb);
  const rows = [];
  // del/ins の連続ブロックを mod としてペアリング
  let i = 0;
  while (i < script.length) {
    const s = script[i];
    if (s.op === 'eq') { rows.push({ type: 'eq', aNo: s.ai + 1, bNo: s.bi + 1, a: a[s.ai], b: b[s.bi] }); i++; continue; }
    const dels = [], ins = [];
    while (i < script.length && script[i].op !== 'eq') { (script[i].op === 'del' ? dels : ins).push(script[i]); i++; }
    const n = Math.max(dels.length, ins.length);
    for (let k = 0; k < n; k++) {
      const d = dels[k], s2 = ins[k];
      if (d && s2) rows.push({ type: 'mod', aNo: d.ai + 1, bNo: s2.bi + 1, a: a[d.ai], b: b[s2.bi] });
      else if (d) rows.push({ type: 'del', aNo: d.ai + 1, bNo: null, a: a[d.ai], b: null });
      else rows.push({ type: 'ins', aNo: null, bNo: s2.bi + 1, a: null, b: b[s2.bi] });
    }
  }
  const stats = { add: 0, del: 0, mod: 0, eq: 0 };
  for (const r of rows) stats[r.type === 'ins' ? 'add' : r.type]++;
  // 行内容以外の違い（改行コード・末尾改行）を通知
  const notices = [];
  const ea = eolInfo(String(aText)), eb = eolInfo(String(bText));
  if (ea.style !== eb.style && ea.style !== 'なし' && eb.style !== 'なし') notices.push(`改行コードが異なります（A: ${ea.style} / B: ${eb.style}）`);
  else if (ea.style.startsWith('混在') || eb.style.startsWith('混在')) notices.push(`改行コードが混在しています（A: ${ea.style} / B: ${eb.style}）`);
  if ((aText !== '' && bText !== '') && ea.finalNewline !== eb.finalNewline) notices.push(`ファイル末尾の改行の有無が異なります（A: ${ea.finalNewline ? 'あり' : 'なし'} / B: ${eb.finalNewline ? 'あり' : 'なし'}）`);
  return { rows, stats, fallback: !!script.fallback, notices, eol: { a: ea, b: eb } };
}

const cpLen = (t) => { let n = 0; for (const _ of t) n++; return n; };

/** 連続する同種 op を結合し、変更ブロック内は del → ins の順に正規化 */
function normalizeParts(parts) {
  const out = [];
  let del = '', ins = '';
  const flush = () => { if (del) out.push({ op: 'del', text: del }); if (ins) out.push({ op: 'ins', text: ins }); del = ''; ins = ''; };
  for (const p of parts) {
    if (p.text === '') continue;
    if (p.op === 'del') del += p.text; else if (p.op === 'ins') ins += p.text;
    else { flush(); const last = out[out.length - 1]; if (last && last.op === 'eq') last.text += p.text; else out.push({ op: 'eq', text: p.text }); }
  }
  flush();
  return out;
}

/**
 * 意味的クリーンアップ（diff-match-patch の cleanupSemantic 相当の簡易版）
 * 変更に挟まれた短い一致（前後の変更より短い）を変更に吸収し、ノイズの多い細切れ差分を読みやすくする
 */
function cleanupSemantic(parts) {
  let cur = normalizeParts(parts);
  for (let guard = 0; guard < 1000; guard++) {
    let changed = false;
    for (let i = 0; i < cur.length; i++) {
      if (cur[i].op !== 'eq') continue;
      let d1 = 0, i1 = 0, d2 = 0, i2 = 0;
      for (let k = i - 1; k >= 0 && cur[k].op !== 'eq'; k--) (cur[k].op === 'del' ? (d1 += cpLen(cur[k].text)) : (i1 += cpLen(cur[k].text)));
      for (let k = i + 1; k < cur.length && cur[k].op !== 'eq'; k++) (cur[k].op === 'del' ? (d2 += cpLen(cur[k].text)) : (i2 += cpLen(cur[k].text)));
      if (!(d1 + i1) || !(d2 + i2)) continue;
      const len = cpLen(cur[i].text);
      if (len <= Math.max(d1, i1) && len <= Math.max(d2, i2)) {
        cur.splice(i, 1, { op: 'del', text: cur[i].text }, { op: 'ins', text: cur[i].text });
        changed = true;
        break;
      }
    }
    if (!changed) break;
    cur = normalizeParts(cur);
  }
  return cur;
}

/** 文字単位差分（コードポイント単位・サロゲートペア安全） → [{op, text}] */
function diffChars(a, b, opt = {}) {
  const A = Array.from(a), B = Array.from(b);
  const sc = myers(A, B);
  const out = [];
  for (const s of sc) {
    const t = s.op === 'ins' ? B[s.bi] : A[s.ai];
    const last = out[out.length - 1];
    if (last && last.op === s.op) last.text += t; else out.push({ op: s.op, text: t });
  }
  return opt.semantic === false ? out : cleanupSemantic(out);
}

/** 単語単位差分 */
function diffWords(a, b, opt = {}) {
  const tok = (s) => s.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [];
  const A = tok(a), B = tok(b);
  const sc = myers(A, B);
  const out = [];
  for (const s of sc) {
    const t = s.op === 'ins' ? B[s.bi] : A[s.ai];
    const last = out[out.length - 1];
    if (last && last.op === s.op) last.text += t; else out.push({ op: s.op, text: t });
  }
  return opt.semantic === false ? out : cleanupSemantic(out);
}

/** unified diff 形式 */
function unified(aText, bText, opt = {}) {
  const ctx = opt.context === undefined ? 3 : opt.context;
  const a = splitLines(aText), b = splitLines(bText);
  const norm = normalizer(opt);
  const sc = diffSeq(a.map(norm), b.map(norm));
  const out = [`--- ${opt.aName || 'a'}`, `+++ ${opt.bName || 'b'}`];
  const aNoNL = aText !== '' && !/[\r\n]$/.test(aText), bNoNL = bText !== '' && !/[\r\n]$/.test(bText);
  // 最終行の末尾改行だけが違う場合も変更として扱う
  if (aNoNL !== bNoNL && sc.length) {
    const last = sc[sc.length - 1];
    if (last.op === 'eq' && last.ai === a.length - 1 && last.bi === b.length - 1) sc.splice(sc.length - 1, 1, { op: 'del', ai: last.ai, bi: last.bi }, { op: 'ins', ai: last.ai + 1, bi: last.bi });
  }
  const changeIdx = sc.map((s, i) => (s.op !== 'eq' ? i : -1)).filter((i) => i >= 0);
  if (!changeIdx.length) return '';
  let h = 0;
  while (h < changeIdx.length) {
    let from = Math.max(0, changeIdx[h] - ctx);
    let to = changeIdx[h];
    while (h + 1 < changeIdx.length && changeIdx[h + 1] - to <= ctx * 2 + 1) { h++; to = changeIdx[h]; }
    to = Math.min(sc.length - 1, to + ctx);
    const slice = sc.slice(from, to + 1);
    const aStart = slice[0].ai, bStart = slice[0].bi;
    const aLen = slice.filter((s) => s.op !== 'ins').length, bLen = slice.filter((s) => s.op !== 'del').length;
    out.push(`@@ -${aLen ? aStart + 1 : aStart},${aLen} +${bLen ? bStart + 1 : bStart},${bLen} @@`);
    for (const s of slice) {
      out.push((s.op === 'eq' ? ' ' : s.op === 'del' ? '-' : '+') + (s.op === 'ins' ? b[s.bi] : a[s.ai]));
      const isLastA = s.op !== 'ins' && s.ai === a.length - 1, isLastB = s.op !== 'del' && s.bi === b.length - 1;
      if ((isLastA && aNoNL && s.op !== 'eq') || (isLastB && bNoNL && s.op !== 'eq') || (s.op === 'eq' && isLastA && aNoNL && bNoNL)) out.push('\\ No newline at end of file');
    }
    h++;
  }
  return out.join('\n') + '\n';
}

module.exports = { patience, diffSeq, eolInfo, myers, diffLines, diffChars, diffWords, cleanupSemantic, normalizeParts, unified, splitLines, MAX_D };
