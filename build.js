#!/usr/bin/env node
'use strict';
// 自作バンドラ: Node.js 標準ライブラリのみ使用
//  - src/**/*.js を CommonJS モジュールとしてラップし、極小 require ランタイムと共に 1 本の <script> に結合
//  - src/styles/*.css を 1 本の <style> に結合
//  - インライン script/style の SHA-256 を計算して CSP に埋め込む（'unsafe-inline' 不使用）
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist', 'dev-toolbox.html');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function rel(p) { return path.relative(ROOT, p).split(path.sep).join('/'); }

function buildDate() {
  const epoch = process.env.SOURCE_DATE_EPOCH ? Number(process.env.SOURCE_DATE_EPOCH) * 1000 : Date.now();
  return new Date(epoch).toISOString().slice(0, 10);
}

function bundleJS() {
  const files = walk(SRC).filter((f) => f.endsWith('.js'));
  const known = new Set(files.map(rel));
  const parts = [];
  for (const f of files) {
    const id = rel(f);
    let code = fs.readFileSync(f, 'utf8');
    if (id === 'src/build-info.js') code = `'use strict';\nmodule.exports = ${JSON.stringify({ version: pkg.version, builtAt: buildDate() })};\n`;
    // 静的に require 先の存在を検証
    for (const m of code.matchAll(/require\(\s*'([^']+)'\s*\)/g)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(id), m[1]));
      if (!known.has(target)) throw new Error(`${id}: require('${m[1]}') が見つかりません (${target})`);
    }
    parts.push(`${JSON.stringify(id)}: function (module, exports, require) {\n${code}\n}`);
  }
  const runtime = `(function () {
'use strict';
var defs = {
${parts.join(',\n')}
};
var cache = {};
function resolve(from, req) {
  var segs = from.split('/'); segs.pop();
  req.split('/').forEach(function (p) { if (p === '..') segs.pop(); else if (p !== '.' && p !== '') segs.push(p); });
  var full = segs.join('/');
  return /\\.js$/.test(full) ? full : full + '.js';
}
function load(id) {
  if (cache[id]) return cache[id].exports;
  var def = defs[id];
  if (!def) throw new Error('module not found: ' + id);
  var module = { exports: {} };
  cache[id] = module;
  def(module, module.exports, function (r) { return load(resolve(id, r)); });
  return module.exports;
}
load('src/main.js');
})();`;
  return { code: runtime, count: files.length };
}

function bundleCSS() {
  const files = walk(path.join(SRC, 'styles')).filter((f) => f.endsWith('.css'));
  return files.map((f) => `/* ${rel(f)} */\n` + fs.readFileSync(f, 'utf8')).join('\n');
}

const sha = (s) => "'sha256-" + crypto.createHash('sha256').update(s, 'utf8').digest('base64') + "'";

function build() {
  const t0 = Date.now();
  const js = bundleJS();
  const css = bundleCSS();
  // インライン要素の終端を壊す文字列を禁止
  if (/<\/script/i.test(js.code) || /<!--/.test(js.code)) throw new Error('JS に "</script" または "<!--" が含まれています');
  if (/<\/style/i.test(css)) throw new Error('CSS に "</style" が含まれています');
  const csp = [
    "default-src 'none'",
    `script-src ${sha(js.code)}`,
    `style-src ${sha(css)}`,
    'img-src data: blob:',
    "font-src 'none'", "connect-src 'none'", "media-src 'none'", "object-src 'none'", "frame-src 'none'",
    "worker-src blob:", "manifest-src 'none'", "base-uri 'none'", "form-action 'none'",
    "require-trusted-types-for 'script'", 'trusted-types dtb-worker',
  ].join('; ');
  const favicon = 'data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='#2563eb'/><text x='16' y='22' font-size='17' text-anchor='middle' fill='white' font-family='monospace'>{}</text></svg>");
  const tpl = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
  const html = tpl
    .replace('%%CSP%%', () => csp)
    .replace('%%FAVICON%%', () => favicon)
    .replace('%%STYLE%%', () => css)
    .replace('%%SCRIPT%%', () => js.code);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, html);
  const kb = (Buffer.byteLength(html) / 1024).toFixed(1);
  console.log(`✔ ${rel(OUT)} を生成しました（${js.count} モジュール, ${kb} KB, ${Date.now() - t0} ms）`);
  return { html, csp };
}

if (require.main === module) {
  try { build(); } catch (e) { console.error('✘ ビルド失敗: ' + e.message); process.exit(1); }
}
module.exports = { build };
