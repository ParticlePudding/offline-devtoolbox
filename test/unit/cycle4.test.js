'use strict';
// サイクル 4（2 人目のレビュー指摘）の回帰テスト。性能は上限時間で検証する。
const test = require('node:test');
const assert = require('node:assert/strict');
const HX = require('../../src/core/hex.js');
const Y = require('../../src/core/yaml.js');
const J = require('../../src/core/json.js');
const CR = require('../../src/core/cron.js');
const T = require('../../src/core/time.js');
const E = require('../../src/core/encode.js');
const CSV = require('../../src/core/csv.js');
const JWT = require('../../src/core/jwt.js');

const timed = (fn) => { const t = Date.now(); fn(); return Date.now() - t; };

test('Hex: オフセット付き長大トークンでも線形時間（ReDoS なし）', () => {
  const ms = timed(() => assert.throws(() => HX.parseHex('0000 ' + 'a'.repeat(100000) + 'g')));
  assert.ok(ms < 200, `${ms}ms`);
  assert.equal(HX.dump(Uint8Array.from([1, 2]), { base: 0x100 }).text.slice(0, 8), '00000100');
});

test('YAML: 巨大配列・巨大ブロック文字列の出力でスタックが溢れない', () => {
  const big = { a: Array.from({ length: 200000 }, (_, i) => i) };
  assert.equal(Y.stringify(big).split('\n').length, 200002);
  assert.ok(Y.stringify({ s: 'a\n'.repeat(300000) }).length > 600000);
});

test('YAML: フロー内のアポストロフィ・YAML 1.1 で別の型になる語の引用', () => {
  assert.deepEqual(Y.parse("a: [don't, x]\nb: {k: it's}\nc: ['q', \"r\"]"), { a: ["don't", 'x'], b: { k: "it's" }, c: ['q', 'r'] });
  const v = { '<<': { a: 1 }, t: '12:30:00', b: '0b101', e: '=', o: '0755', h: '0x1F', s: '1:20' };
  const out = Y.stringify(v);
  for (const k of ['"<<"', '"12:30:00"', '"0b101"', '"="', '"0755"', '"0x1F"', '"1:20"']) assert.ok(out.includes(k), k);
  assert.deepEqual(Y.parse(out), v);
});

test('JSON: 重複キー大量でも線形、400 桁超の数値も受理', () => {
  const big = '{' + Array.from({ length: 30000 }, () => '"a":1').join(',\n') + '}';
  let r;
  const ms = timed(() => { r = J.parse(big); });
  assert.ok(ms < 1000, `${ms}ms`);
  assert.equal(r.warnings.length, 1000); // 警告は 1000 件で打ち切り
  assert.match(r.warnings[999], /1001 行目/); // 最初の重複は 2 行目
  const n = '1' + '0'.repeat(1000);
  assert.equal(J.format(n).output, n);
});

test('Cron: Vixie 互換の日/曜日判定（* 始まりは AND）・7/n・Quartz 曜日', () => {
  const from = Date.UTC(2026, 0, 1);
  const iso = (x) => T.formatISO(x, 'JST', false).slice(0, 10);
  assert.deepEqual(CR.nextRuns('0 0 */2 * 1', { from, count: 3 }).map(iso), ['2026-01-05', '2026-01-19', '2026-02-09']);
  assert.match(CR.describe('0 0 */2 * 1'), /かつ/);
  assert.match(CR.describe('0 0 13 * 5'), /または/);
  assert.equal(CR.nextRuns('0 0 0 * * 7/2', { from, count: 4 }).length, 4);
  assert.equal(CR.parse('0 0 12 ? * 2').quartz, true);
  assert.equal(iso(CR.nextRuns('0 0 12 ? * 2', { from, count: 1 })[0]), '2026-01-05'); // Quartz の 2 = 月曜
  assert.throws(() => CR.parse('0 0 12 ? * 8'), /1〜7/);
});

test('日時: ゴミ入力を拒否し、+09 オフセット・和文日時を受理', () => {
  for (const x of ['hello 1', 'x 2024', '1/2', 'Jan 1']) assert.throws(() => T.parse(x), /解釈できません/, x);
  assert.equal(T.parse('2024-01-01T09:00:00+09').ms, Date.UTC(2024, 0, 1));
  assert.equal(T.parse('2024年1月1日 9時30分').ms, Date.UTC(2024, 0, 1, 0, 30));
  assert.equal(T.parse('Mon, 01 Jan 2024 00:00:00 +0900').ms, Date.UTC(2023, 11, 31, 15));
  assert.match(T.parse('2024-06-30T23:59:60Z').kind, /うるう秒/);
});

test('Unicode: 形式を指定したアンエスケープは往復する（U+ や &# を含む文字列も）', () => {
  const samples = ['U+0041 is A', '&#65; &amp;', 'x\\u0041', '\\n', 'a😀\\b&c', 'C:\\Users\\x41'];
  for (const style of ['js', 'es6', 'python', 'html', 'codepoint']) {
    for (const t of samples) assert.equal(E.unicodeUnescape(E.unicodeEscape(t, { style }), { style }), t, `${style}: ${t}`);
  }
});

test('CSV: unflatten で配列と空コンテナを復元', () => {
  const src = [{ a: [1, 2], b: { c: [], d: {} } }];
  assert.deepEqual(CSV.toJSON(CSV.fromJSON(src), { unflatten: true }).value, src);
});

test('JWT: 64bit 整数を丸めない', () => {
  const h = Buffer.from('{"alg":"HS256"}').toString('base64url');
  const p = Buffer.from('{"id":12345678901234567890}').toString('base64url');
  assert.equal(JWT.decode(`${h}.${p}.x`).payload.id, 12345678901234567890n);
});

test('C5: 複数ドキュメント YAML は YAML 出力で --- を維持、JSON では配列化して警告', () => {
  const CV = require('../../src/core/convert.js');
  assert.equal(CV.convert('a: 1\n---\nb: 2\n', 'yaml', 'yaml').output, '---\na: 1\n---\nb: 2\n');
  const r = CV.convert('a: 1\n---\nb: 2\n', 'yaml', 'json', { indent: 0 });
  assert.equal(r.output, '[{"a":1},{"b":2}]');
  assert.match(r.warnings.join(), /2 個の YAML ドキュメント/);
});
