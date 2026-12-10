#!/usr/bin/env node
'use strict';
// 成果物 dist/dev-toolbox.html の静的検査
//  - 外部 URL 参照が無い / 外部リソース読込タグが無い
//  - CSP が存在し、必要なディレクティブを含み、インライン script/style のハッシュと一致
//  - 禁止 API（eval / new Function / innerHTML など）が無い
//  - スクリプトに構文エラーが無い
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const FILE = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'dist', 'dev-toolbox.html');
const SCAN_SRC = !process.argv[2];
const SRC = path.join(__dirname, '..', 'src');
const errors = [];
const ok = [];
const fail = (m) => errors.push(m);
const pass = (m) => ok.push(m);

if (!fs.existsSync(FILE)) { console.error('✘ dist/dev-toolbox.html がありません。先に npm run build を実行してください'); process.exit(1); }
const html = fs.readFileSync(FILE, 'utf8');

// ---- 構造 ----
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const styles = [...html.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi)];
if (scripts.length !== 1) fail(`<script> は 1 個であるべき（${scripts.length} 個）`); else pass('インライン <script> が 1 個');
if (styles.length !== 1) fail(`<style> は 1 個であるべき（${styles.length} 個）`); else pass('インライン <style> が 1 個');
if (scripts.some((m) => /\bsrc\s*=/.test(m[1]))) fail('<script src> が存在する');
if (/<link\b(?![^>]*rel=["']?icon)[^>]*>/i.test(html)) fail('icon 以外の <link> が存在する');
if (/<(iframe|object|embed|base|form|img|video|audio|source)\b/i.test(html)) fail('外部読込の可能性があるタグが HTML に存在する');
if (/\son[a-z]+\s*=/i.test(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ''))) fail('HTML にインラインイベントハンドラ属性がある');
else pass('インラインイベントハンドラ属性なし');

// ---- 外部 URL ----
const ALLOWED_URLS = [/^http:\/\/www\.w3\.org\/2000\/svg$/];
const decoded = html + '\n' + safeDecode(html);
const urls = [...decoded.matchAll(/\b(?:https?|wss?|ftp):\/\/[^\s"'<>)`\\]+/gi)].map((m) => m[0]).filter((u) => !ALLOWED_URLS.some((re) => re.test(u)));
if (urls.length) fail('外部 URL 参照: ' + [...new Set(urls)].slice(0, 10).join(', ')); else pass('外部 URL 参照なし');
if (/(?:src|href)\s*=\s*["']?\/\//i.test(html)) fail('プロトコル相対 URL がある');
const css = styles[0] ? styles[0][2] : '';
if (/@import|url\(\s*["']?(?!data:)/i.test(css)) fail('CSS に @import / 外部 url() がある'); else pass('CSS に外部参照なし');

// ---- CSP ----
const cspM = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i.exec(html);
if (!cspM) fail('CSP meta がない');
else {
  const csp = cspM[1];
  const headIdx = html.indexOf(cspM[0]);
  if (headIdx > html.indexOf('<style') || headIdx > html.indexOf('<script')) fail('CSP meta は style/script より前に置く必要がある');
  const dirs = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  const need = { 'default-src': ["'none'"], 'connect-src': ["'none'"], 'object-src': ["'none'"], 'base-uri': ["'none'"], 'form-action': ["'none'"], 'frame-src': ["'none'"] };
  for (const [k, v] of Object.entries(need)) if (!dirs[k] || dirs[k].join(' ') !== v.join(' ')) fail(`CSP ${k} が ${v.join(' ')} ではない`);
  if (/unsafe-inline|unsafe-eval|\*/.test(csp)) fail('CSP に unsafe-inline / unsafe-eval / ワイルドカードが含まれる');
  if (!/require-trusted-types-for 'script'/.test(csp)) fail('Trusted Types が強制されていない');
  if ((dirs['trusted-types'] || []).join(' ') !== 'dtb-worker') fail('trusted-types は dtb-worker ポリシーのみであるべき');
  if ((dirs['worker-src'] || []).join(' ') !== 'blob:') fail('worker-src は blob: のみであるべき');
  const sha = (s) => "'sha256-" + crypto.createHash('sha256').update(s, 'utf8').digest('base64') + "'";
  if (scripts[0] && !(dirs['script-src'] || []).includes(sha(scripts[0][2]))) fail('script-src のハッシュがインラインスクリプトと一致しない');
  if (styles[0] && !(dirs['style-src'] || []).includes(sha(styles[0][2]))) fail('style-src のハッシュがインラインスタイルと一致しない');
  if ((dirs['script-src'] || []).length !== 1) fail('script-src にハッシュ以外のソースがある');
  if (!errors.some((e) => e.startsWith('CSP'))) pass('CSP: default-src none / ハッシュ一致 / unsafe-* なし / Trusted Types');
}

// ---- 禁止 API ----
const BANNED = [
  [/\beval\s*\(/, 'eval('], [/\bnew\s+Function\s*\(/, 'new Function('], [/(?<![\w.])Function\s*\(\s*['"`]/, 'Function("...")'],
  [/\.innerHTML\b/, '.innerHTML'], [/\.outerHTML\b/, '.outerHTML'], [/insertAdjacentHTML/, 'insertAdjacentHTML'],
  [/document\.write/, 'document.write'], [/\bsetTimeout\s*\(\s*['"`]/, 'setTimeout(string)'], [/\bsetInterval\s*\(\s*['"`]/, 'setInterval(string)'],
  [/\bfetch\s*\(/, 'fetch('], [/XMLHttpRequest/, 'XMLHttpRequest'], [/\bWebSocket\b/, 'WebSocket'], [/\bEventSource\b/, 'EventSource'],
  [/sendBeacon/, 'navigator.sendBeacon'], [/\bimport\s*\(/, 'dynamic import('], [/createContextualFragment/, 'createContextualFragment'],
  [/\bwindow\.open\s*\(/, 'window.open('], [/\blocation\s*=(?!=)|location\.href\s*=(?!=)|location\.assign\s*\(/, 'location への代入（外部ナビゲーション）'],
  [/location\.replace\s*\(\s*(?!['"`]#)/, 'location.replace(#以外)'],
  [/\.srcdoc\b|setAttribute\(\s*['"]srcdoc/, 'srcdoc'], [/javascript:/i, 'javascript: URL'],
];
function scanBanned(code, where) {
  const noComments = stripComments(code);
  for (const [re, name] of BANNED) if (re.test(noComments)) fail(`${where}: 禁止 API ${name} を使用`);
}
if (scripts[0]) scanBanned(scripts[0][2], 'dist');
if (SCAN_SRC) for (const f of walk(SRC).filter((x) => x.endsWith('.js'))) scanBanned(fs.readFileSync(f, 'utf8'), path.relative(path.join(SRC, '..'), f));
if (!errors.some((e) => /禁止 API/.test(e))) pass('禁止 API（eval / Function / innerHTML / 通信系）なし');

// ---- 構文 ----
try { new vm.Script(scripts[0][2], { filename: 'dev-toolbox.html#script' }); pass('スクリプトの構文 OK'); } catch (e) { fail('スクリプト構文エラー: ' + e.message); }

// ---- サイズ ----
const kb = Buffer.byteLength(html) / 1024;
if (kb > 1024) fail(`ファイルサイズが大きすぎる (${kb.toFixed(0)} KB)`); else pass(`サイズ ${kb.toFixed(1)} KB`);

for (const m of ok) console.log('✔ ' + m);
for (const m of errors) console.log('✘ ' + m);
console.log(errors.length ? `\n${errors.length} 件の問題があります` : '\ndist チェック: すべて合格');
process.exit(errors.length ? 1 : 0);

function safeDecode(s) { try { return decodeURIComponent(s.replace(/%(?![0-9a-fA-F]{2})/g, '%25')); } catch (_) { return ''; } }
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
/** 文字列・正規表現リテラルを壊さない程度にコメントを除去 */
function stripComments(code) {
  let out = '', i = 0, q = null;
  while (i < code.length) {
    const c = code[i], n = code[i + 1];
    if (q) { out += c; if (c === '\\') { out += n || ''; i += 2; continue; } if (c === q) q = null; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < code.length && code[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { const e = code.indexOf('*/', i + 2); i = e < 0 ? code.length : e + 2; continue; }
    out += c; i++;
  }
  return out;
}
