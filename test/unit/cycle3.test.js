'use strict';
// サイクル 3 で修正した不具合の回帰テスト
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const path = require('path');
const T = require('../../src/core/time.js');
const H = require('../../src/core/hash.js');
const E = require('../../src/core/encode.js');
const Y = require('../../src/core/yaml.js');
const R = require('../../src/core/regex.js');
const S = require('../../src/ui/search.js');

test('Cron: ローカル TZ の DST 切替日に重複・存在しない時刻を出さない', () => {
  const script = `
    const C = require(${JSON.stringify(path.resolve(__dirname, '../../src/core/cron.js'))});
    const T = require(${JSON.stringify(path.resolve(__dirname, '../../src/core/time.js'))});
    const a = C.nextRuns('0 * * * *', { tz: 'local', from: Date.UTC(2026, 2, 8, 4), count: 4 }).map((x) => T.formatISO(x, 'local', false));
    const b = C.nextRuns('30 2 * * *', { tz: 'local', from: Date.UTC(2026, 2, 7, 12), count: 1 }).map((x) => T.formatISO(x, 'local', false));
    process.stdout.write(JSON.stringify([a, b]));`;
  const [a, b] = JSON.parse(execFileSync(process.execPath, ['-e', script], { env: Object.assign({}, process.env, { TZ: 'America/New_York' }) }).toString());
  assert.deepEqual(a, ['2026-03-08T00:00:00-05:00', '2026-03-08T01:00:00-05:00', '2026-03-08T03:00:00-04:00', '2026-03-08T04:00:00-04:00']);
  assert.deepEqual(b, ['2026-03-09T02:30:00-04:00']);
});

test('HMAC のインクリメンタル計算が一括計算と一致', () => {
  const data = crypto.randomBytes(3000);
  for (const [a, na] of [['SHA-256', 'sha256'], ['SHA-512', 'sha512']]) {
    const m = H.createHmac(a, 'key');
    for (let i = 0; i < data.length; i += 777) m.update(data.subarray(i, i + 777));
    assert.equal(H.toHex(m.digest()), crypto.createHmac(na, 'key').update(data).digest('hex'));
  }
});

test('日時: YYYYMMDD の別解釈・範囲の厳密な検証', () => {
  const r = T.parse('20240101');
  assert.equal(r.kind, 'Unix時刻');
  assert.equal(T.formatISO(r.alt.ms, 'JST', false), '2024-01-01T00:00:00+09:00');
  assert.equal(T.formatISO(T.parse('20240131235959').alt.ms, 'JST', false), '2024-01-31T23:59:59+09:00');
  assert.equal(T.parse('20241399').alt, undefined); // 日付として不正
  assert.throws(() => T.parse('25:00'), /範囲外/);
  assert.throws(() => T.parse('2024-01-01T24:30'), /範囲外/);
  assert.throws(() => T.parse('2024-01-01T00:00:00+99:99'), /範囲外/);
  assert.equal(T.parse('2024-01-01T24:00:00Z').ms, Date.UTC(2024, 0, 2));
  assert.equal(T.parse('2024-01-01T00:00:00-12:00').ms, Date.UTC(2024, 0, 1, 12));
});

test('Unicode: トークナイザ方式のアンエスケープ・往復', () => {
  assert.equal(E.unicodeUnescape('\\\\u0041'), '\\u0041');
  assert.equal(E.unicodeUnescape('C:\\Users\\x41dmin'), 'C:\\Users\\x41dmin');
  assert.equal(E.unicodeUnescape('a\\nb\\t\\"q\\"'), 'a\nb\t"q"');
  for (const s of ['a\\u0041', 'C:\\x\\', '😀\\\\n', 'tab\there', '"quoted"']) {
    for (const style of ['js', 'es6', 'python']) assert.equal(E.unicodeUnescape(E.unicodeEscape(s, { style })), s, `${style}: ${s}`);
  }
});

test('孤立サロゲートは日本語のエラー', () => {
  assert.throws(() => E.urlEncode('a\ud800b'), /サロゲート/);
  assert.throws(() => E.urlEncode('\udc00'), /サロゲート/);
  assert.equal(E.urlEncode('😀'), '%F0%9F%98%80');
});

test('YAML: マッピング値の ": " はエラー、時刻や URL は可', () => {
  assert.throws(() => Y.parse('a: b: c'), /引用符で囲んで/);
  assert.deepEqual(Y.parse('t: 12:30\nu: http://x:80/'), { t: '12:30', u: 'http://x:80/' });
  assert.deepEqual(Y.parse('a: "b: c"'), { a: 'b: c' });
});

test('ReDoS 危険パターン検出（構造ベース）', () => {
  for (const p of ['(a+)+$', '^([a-zA-Z0-9])(([\\-.]|[_]+)?([a-zA-Z0-9]+))*(@){1}[a-z0-9]+$', '(\\w+\\s?)*$', '(?:x*)*', '(a{1,}){2,}']) assert.equal(R.riskyPattern(p), true, p);
  for (const p of ['\\d+-\\d+', '(ab)*', '[(a+)]+', '\\(a+\\)+', '(a)+']) assert.equal(R.riskyPattern(p), false, p);
});

test('検索: ひらがな/カタカナ・全角/半角を区別しない', () => {
  const tool = { id: 'hash', title: 'ハッシュ / CRC', keywords: 'sha256', desc: '' };
  assert.ok(S.score('はっしゅ', tool) > 0);
  assert.ok(S.score('ＳＨＡ２５６', tool) > 0);
  assert.equal(S.score('zzz', tool), 0);
});
