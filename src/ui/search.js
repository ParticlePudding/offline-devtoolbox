'use strict';
// あいまい検索（部分一致 > 単語先頭一致 > サブシーケンス一致）

/** 全角/半角・大文字/小文字・ひらがな/カタカナの違いを吸収 */
function norm(s) {
  return String(s).normalize('NFKC').toLowerCase()
    .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s_\-/・]+/g, ' ');
}

/** 0 = 不一致。大きいほど良い */
function score(query, tool) {
  const q = norm(query).trim();
  if (!q) return 1;
  const title = norm(tool.title), kw = norm(tool.keywords || ''), desc = norm(tool.desc || ''), id = norm(tool.id);
  let total = 0;
  for (const term of q.split(' ')) {
    let s = 0;
    if (id === term) s = 120;
    else if (title.startsWith(term)) s = 100;
    else if (title.includes(term)) s = 80;
    else if (kw.split(' ').some((k) => k.startsWith(term))) s = 60;
    else if (kw.includes(term)) s = 45;
    else if (desc.includes(term)) s = 30;
    else if (subseq(term, title + ' ' + kw)) s = 10;
    if (s === 0) return 0;
    total += s;
  }
  return total;
}

function subseq(q, s) {
  let i = 0;
  for (const c of s) if (c === q[i]) { i++; if (i === q.length) return true; }
  return q.length === 0;
}

function search(query, tools) {
  return tools.map((t, i) => ({ t, s: score(query, t), i })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.t);
}

module.exports = { score, search, norm };
