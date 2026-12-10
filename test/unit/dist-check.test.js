'use strict';
// dist-check.js 自身のテスト: わざと違反を仕込んだ HTML を確実に検出できること
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const CHECK = path.join(__dirname, '..', 'dist-check.js');
const sha = (s) => "'sha256-" + crypto.createHash('sha256').update(s, 'utf8').digest('base64') + "'";

function page({ js = 'console.log(1);', css = 'body{color:red}', csp, extraHead = '', extraBody = '' } = {}) {
  const c = csp || `default-src 'none'; script-src ${sha(js)}; style-src ${sha(css)}; img-src data: blob:; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; worker-src blob:; require-trusted-types-for 'script'; trusted-types dtb-worker`;
  return `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="${c}">${extraHead}<style>${css}</style></head><body>${extraBody}<script>${js}</script></body></html>`;
}
function run(html) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dc-')), 'x.html');
  fs.writeFileSync(f, html);
  const r = spawnSync(process.execPath, [CHECK, f], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('正しいページは合格', () => { const r = run(page()); assert.equal(r.code, 0, r.out); });

const BAD = [
  ['外部 URL', { js: 'const u = "https://evil.example.com/x";' }, /外部 URL/],
  ['fetch', { js: 'fetch("/x");' }, /fetch/],
  ['innerHTML', { js: 'document.body.innerHTML = "x";' }, /innerHTML/],
  ['eval', { js: 'eval("1");' }, /eval/],
  ['new Function', { js: 'new Function("return 1");' }, /Function/],
  ['構文エラー', { js: 'function (' }, /構文エラー/],
  ['ハッシュ不一致', { csp: "default-src 'none'; script-src 'sha256-AAAA'; style-src 'sha256-BBBB'; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; worker-src blob:; require-trusted-types-for 'script'; trusted-types dtb-worker" }, /ハッシュ/],
  ['unsafe-inline', { csp: "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; worker-src blob:; require-trusted-types-for 'script'; trusted-types dtb-worker" }, /unsafe/],
  ['外部スクリプトタグ', { extraBody: '<script src="x.js"></script>' }, /script/],
  ['インラインハンドラ', { extraBody: '<div onclick="x()"></div>' }, /イベントハンドラ/],
  ['CSS @import', { css: '@import url(x.css);' }, /CSS/],
  ['外部 link', { extraHead: '<link rel="stylesheet" href="a.css">' }, /link/],
];
for (const [name, opt, re] of BAD) {
  test(`違反を検出: ${name}`, () => {
    const r = run(page(opt));
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, re);
  });
}
for (const [name, js] of [['window.open', 'window.open("x")'], ['location 代入', 'location = "x"'], ['location.href 代入', 'location.href = "x"'], ['location.assign', 'location.assign("x")']]) {
  test(`違反を検出: ${name}`, () => { const r = run(page({ js })); assert.notEqual(r.code, 0); assert.match(r.out, /location|window\.open/); });
}
test('location.hash の変更・同一文書内の replace は許可', () => {
  const r = run(page({ js: 'location.hash = "#/a"; location.replace("#/b"); if (location.hash === "#") {}' }));
  assert.equal(r.code, 0, r.out);
});
