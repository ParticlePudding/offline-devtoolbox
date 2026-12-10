'use strict';
// 正規表現などの「止まるかもしれない処理」を Web Worker で実行し、タイムアウトで強制終了する。
// Worker のソースは core モジュールの関数を Function.prototype.toString で連結して生成（eval 不使用）。
// CSP: worker-src blob: / Trusted Types ポリシー 'dtb-worker' は自分が作った blob URL のみ許可。
const R = require('../core/regex.js');

let policy = null;
let workerURL = null;
let unavailable = false;

function workerSource() {
  const fns = [R.groupNames, R.compile, R.matchAll].map((f) => f.toString()).join('\n');
  const main = function () {
    self.onmessage = function (e) {
      const d = e.data;
      try {
        const c = compile(d.pattern, d.flags);
        if (!c.ok) { self.postMessage({ id: d.id, error: c.error }); return; }
        const t0 = performance.now();
        const m = matchAll(c.re, d.text, d.limit);
        let replaced = null;
        if (d.replacement !== null) replaced = d.text.replace(c.re, d.replacement);
        self.postMessage({ id: d.id, matches: m.matches, truncated: m.truncated, replaced, source: c.source, flags: c.flags, ms: performance.now() - t0 });
      } catch (err) { self.postMessage({ id: d.id, error: String(err && err.message || err) }); }
    };
  };
  return `'use strict';\nconst MAX_MATCHES = ${R.MAX_MATCHES};\n${fns}\n(${main.toString()})();`;
}

function getURL() {
  if (workerURL) return workerURL;
  const url = URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' }));
  if (typeof trustedTypes !== 'undefined' && trustedTypes.createPolicy) {
    policy = policy || trustedTypes.createPolicy('dtb-worker', { createScriptURL: (u) => { if (u !== url) throw new Error('許可されていない Worker URL'); return u; } });
    workerURL = policy.createScriptURL(url);
  } else workerURL = url;
  return workerURL;
}

let seq = 0;
let idle = null;     // 使い回す Worker
let current = null;  // 実行中ジョブ { worker, timer, reject, id }

function spawn() {
  const w = new Worker(getURL());
  let ready = false;
  w.addEventListener('message', () => { ready = true; });
  w.addEventListener('error', (e) => {
    // 一度もメッセージを返せずに失敗した = Worker 自体が使えない環境
    if (!ready) { unavailable = true; e.preventDefault(); }
  });
  return w;
}

/**
 * 正規表現をワーカーで実行（実行中の古いジョブは破棄）。タイムアウト時だけ Worker を作り直す。
 * @returns {Promise<{matches, truncated, replaced, ms}>}
 */
function runRegex(req, timeoutMs = 2000) {
  if (current) {
    // 前のジョブがまだ走っている = 重い処理中なので Worker ごと破棄
    current.worker.terminate(); clearTimeout(current.timer);
    current.reject(Object.assign(new Error('cancelled'), { cancelled: true }));
    current = null; idle = null;
  }
  if (unavailable || typeof Worker === 'undefined') return Promise.resolve().then(() => runInline(req));
  let worker = idle;
  try { if (!worker) worker = spawn(); } catch (e) { unavailable = true; return Promise.resolve().then(() => runInline(req)); }
  idle = null;
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const job = { worker, reject, id, timer: setTimeout(() => {
      worker.terminate(); current = null;
      reject(Object.assign(new Error(`${timeoutMs / 1000} 秒以内に終わらなかったため中断しました（壊滅的バックトラック / ReDoS の可能性があります）`), { timeout: true }));
    }, timeoutMs) };
    current = job;
    worker.onmessage = (e) => {
      if (e.data.id !== id) return;
      clearTimeout(job.timer); current = null; idle = worker;
      if (e.data.error) reject(new Error(e.data.error)); else resolve(e.data);
    };
    worker.onerror = () => {
      clearTimeout(job.timer); worker.terminate(); current = null;
      Promise.resolve().then(() => runInline(req)).then(resolve, reject);
    };
    worker.postMessage(Object.assign({ id }, req));
  });
}

/** Worker が使えない環境向けのフォールバック（危険パターンは実行しない） */
function runInline(req) {
  const c = R.compile(req.pattern, req.flags);
  if (!c.ok) throw new Error(c.error);
  if (R.riskyPattern(c.source) && req.text.length > 30) throw new Error('この環境では Web Worker が使えないため、ReDoS の危険があるパターンは実行しません');
  if (req.text.length > 20000) throw new Error('この環境では Web Worker が使えないため、2 万文字を超えるテキストは安全のため処理しません');
  const t0 = Date.now();
  const m = R.matchAll(c.re, req.text, req.limit);
  return { matches: m.matches, truncated: m.truncated, replaced: req.replacement === null ? null : req.text.replace(c.re, req.replacement), ms: Date.now() - t0, inline: true };
}

module.exports = { runRegex, workerSource };
