'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../../src/core/time.js');
const CR = require('../../src/core/cron.js');
const G = require('../../src/core/gen.js');

const iso = (ms) => T.formatISO(ms, 'JST', false);

test.describe('time', () => {
  test('Unix 時刻の単位自動判定', () => {
    assert.equal(T.parse('1700000000').ms, 1700000000000);
    assert.equal(T.parse('1700000000123').ms, 1700000000123);
    assert.equal(T.parse('1700000000123456').ms, 1700000000123);
    assert.equal(T.parse('1700000000123456789').ms, 1700000000123);
    assert.equal(T.parse('1700000000123456789').subMs, '456789');
    assert.equal(T.parse('0').ms, 0);
    assert.equal(T.parse('-1').ms, -1000);
    assert.equal(T.parse('1.5').ms, 1500);
  });
  test('単位指定', () => {
    assert.equal(T.parse('1700000000', { unit: 'ms' }).ms, 1700000000);
    assert.equal(T.parse('1500', { unit: 'us' }).ms, 1);
  });
  test('ISO 8601 / タイムゾーン', () => {
    assert.equal(T.parse('2024-01-01T00:00:00Z').ms, Date.UTC(2024, 0, 1));
    assert.equal(T.parse('2024-01-01T09:00:00+09:00').ms, Date.UTC(2024, 0, 1));
    assert.equal(T.parse('2024-01-01T09:00:00+0900').ms, Date.UTC(2024, 0, 1));
    assert.equal(T.parse('2024-01-01 09:00').ms, Date.UTC(2024, 0, 1)); // 既定 JST
    assert.equal(T.parse('2024-01-01 09:00', { assumeTz: 'UTC' }).ms, Date.UTC(2024, 0, 1, 9));
    assert.equal(T.parse('2024/1/2').ms, Date.UTC(2024, 0, 1, 15));
    assert.equal(T.parse('2024-01-01T00:00:00.123456789Z').subMs, '456789');
    assert.equal(T.parse('Mon, 01 Jan 2024 00:00:00 GMT').ms, Date.UTC(2024, 0, 1));
  });
  test('存在しない日付・不正入力', () => {
    assert.throws(() => T.parse('2023-02-29'), /存在しない/);
    assert.throws(() => T.parse('2024-13-01'), /範囲外/);
    assert.throws(() => T.parse(''), /空/);
    assert.throws(() => T.parse('hello'), /解釈できません/);
    assert.throws(() => T.parse('99999999999999999999999999'), /範囲外/);
    assert.equal(T.parse('2024-02-29').kind.includes('JST'), true);
  });
  test('フォーマット（JST/UTC/負の年/年境界）', () => {
    assert.equal(T.formatISO(0, 'JST'), '1970-01-01T09:00:00.000+09:00');
    assert.equal(T.formatISO(0, 'UTC', false), '1970-01-01T00:00:00Z');
    assert.equal(T.formatJa(Date.UTC(2023, 11, 31, 15), 'JST'), '2024年1月1日(月) 00:00:00');
    assert.equal(T.formatISO(Date.UTC(-1, 0, 1), 'UTC', false), '-000001-01-01T00:00:00Z');
  });
  test('describe（ナノ秒精度・ISO週）', () => {
    const d = T.describe(1700000000123, { subMs: '456789', now: 1700000000123 });
    assert.equal(d.unixNs, '1700000000123456789');
    assert.equal(d.unixUs, '1700000000123456');
    assert.equal(d.relative, 'たった今');
    assert.equal(T.describe(Date.UTC(2020, 11, 31, 3)).isoWeek, '2020-W53');
    assert.equal(T.describe(Date.UTC(2024, 11, 30, 3)).isoWeek, '2025-W01');
  });
  test('相対時間', () => {
    assert.equal(T.relative(0, 90000), '1分前');
    assert.equal(T.relative(7200000, 0), '2時間後');
  });
});

test.describe('cron', () => {
  const from = Date.UTC(2026, 0, 1, 0, 0, 0); // 2026-01-01 09:00 JST (木)
  test('基本の次回実行（JST）', () => {
    assert.deepEqual(CR.nextRuns('*/15 * * * *', { from, count: 3 }).map(iso), ['2026-01-01T09:15:00+09:00', '2026-01-01T09:30:00+09:00', '2026-01-01T09:45:00+09:00']);
    assert.deepEqual(CR.nextRuns('0 9 * * 1-5', { from, count: 2 }).map(iso), ['2026-01-02T09:00:00+09:00', '2026-01-05T09:00:00+09:00']);
  });
  test('UTC 指定', () => {
    assert.equal(T.formatISO(CR.nextRuns('0 0 * * *', { from, count: 1, tz: 'UTC' })[0], 'UTC', false), '2026-01-02T00:00:00Z');
  });
  test('日と曜日の OR（Vixie）', () => {
    const r = CR.nextRuns('0 0 13 * 5', { from, count: 3 }).map(iso);
    assert.deepEqual(r, ['2026-01-02T00:00:00+09:00', '2026-01-09T00:00:00+09:00', '2026-01-13T00:00:00+09:00']);
  });
  test('L / W / # / nL / 名前 / 7=日曜', () => {
    assert.equal(iso(CR.nextRuns('0 0 L 2 *', { from, count: 1 })[0]), '2026-02-28T00:00:00+09:00');
    assert.equal(iso(CR.nextRuns('0 0 L 2 *', { from: Date.UTC(2027, 5, 1), count: 1 })[0]), '2028-02-29T00:00:00+09:00');
    assert.equal(iso(CR.nextRuns('0 12 1W * *', { from: Date.UTC(2026, 1, 1), count: 1 })[0]), '2026-02-02T12:00:00+09:00'); // 2/1 は日曜 → 2/2(月)
    assert.equal(iso(CR.nextRuns('0 12 31W * *', { from: Date.UTC(2026, 4, 1), count: 1 })[0]), '2026-05-29T12:00:00+09:00'); // 5/31 日曜 → 月を跨がず 5/29(金)
    assert.equal(iso(CR.nextRuns('0 10 * * MON#2', { from, count: 1 })[0]), '2026-01-12T10:00:00+09:00');
    assert.equal(iso(CR.nextRuns('0 10 * * 5L', { from, count: 1 })[0]), '2026-01-30T10:00:00+09:00');
    assert.deepEqual(CR.nextRuns('0 0 * * 7', { from, count: 1 }), CR.nextRuns('0 0 * * SUN', { from, count: 1 }));
    assert.deepEqual(CR.nextRuns('0 0 1 JAN-MAR *', { from, count: 3 }).map(iso), ['2026-02-01T00:00:00+09:00', '2026-03-01T00:00:00+09:00', '2027-01-01T00:00:00+09:00']);
  });
  test('6 フィールド（秒）とマクロ', () => {
    assert.deepEqual(CR.nextRuns('*/20 * * * * *', { from, count: 3 }).map((x) => x - from), [20000, 40000, 60000]);
    assert.equal(iso(CR.nextRuns('@monthly', { from, count: 1 })[0]), '2026-02-01T00:00:00+09:00');
  });
  test('存在しない日付は空配列', () => {
    assert.deepEqual(CR.nextRuns('0 0 30 2 *', { from, count: 1 }), []);
  });
  test('閏年 2/29', () => {
    assert.equal(iso(CR.nextRuns('0 0 29 2 *', { from, count: 1 })[0]), '2028-02-29T00:00:00+09:00');
  });
  test('日本語説明', () => {
    const cases = {
      '*/5 * * * *': '5分ごと', '0 9 * * 1-5': '毎週月曜日〜金曜日 9:00', '30 2 1 * *': '毎月1日 2:30', '0 0 1 1 *': '1月1日 0:00',
      '15,45 9-17 * * *': '毎日 9時〜17時の15分と45分', '0 0 L * *': '毎月末日 0:00', '0 10 * * MON#2': '毎月第2月曜日 10:00',
      '* * * * *': '毎分', '@hourly': '毎時 0分', '*/10 * * * * *': '10秒ごと', '0 9 * 1-3 MON': '1月〜3月の毎週月曜日 9:00',
    };
    for (const [e, d] of Object.entries(cases)) assert.equal(CR.describe(e), d, e);
  });
  test('エラー', () => {
    for (const [e, re] of [['', /空/], ['* * * *', /フィールド数/], ['60 * * * *', /範囲外/], ['*/0 * * * *', /0 は使えません/], ['5-1 * * * *', /逆順/],
      ['x * * * *', /不正な値/], ['0 0 * * * * 2025', /7 フィールド/], ['@reboot', /起動時/], ['@nope', /未知のマクロ/], ['? * * * *', /日・曜日/], ['1,,2 * * * *', /空の要素/]]) {
      assert.throws(() => CR.parse(e), re, e);
    }
  });
});

test.describe('gen', () => {
  test('UUID v4 形式と一意性', () => {
    const set = new Set();
    for (let i = 0; i < 2000; i++) {
      const u = G.uuidv4();
      assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      set.add(u);
    }
    assert.equal(set.size, 2000);
  });
  test('UUID v7: タイムスタンプ埋め込み・同一 ms 内でも単調増加', () => {
    G._resetV7();
    const ms = 1700000000000;
    const list = Array.from({ length: 5000 }, () => G.uuidv7(ms));
    for (const u of list) assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const sorted = list.slice().sort();
    assert.deepEqual(sorted, list);
    assert.equal(new Set(list).size, list.length);
    assert.equal(G.parseUUID(list[0]).timestampMs, ms);
    // 時計の巻き戻りでも単調
    const after = G.uuidv7(ms - 5000);
    assert.ok(after > list[list.length - 1]);
  });
  test('UUID 解析（v1/v4/nil/max/ハイフンなし/urn）', () => {
    assert.equal(G.parseUUID('{6ba7b810-9dad-11d1-80b4-00c04fd430c8}').time, '1998-02-04T22:13:53.151Z');
    assert.equal(G.parseUUID('urn:uuid:00000000-0000-0000-0000-000000000000').variant, 'NIL');
    assert.equal(G.parseUUID('FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF').variant, 'MAX');
    assert.equal(G.parseUUID(G.uuidv4()).version, 4);
    assert.throws(() => G.parseUUID('not-a-uuid'), /形式/);
  });
  test('パスワード: 長さ・文字種保証・除外', () => {
    for (let i = 0; i < 300; i++) {
      const p = G.password({ length: 8, excludeAmbiguous: true }).password;
      assert.equal(p.length, 8);
      assert.match(p, /[A-Z]/); assert.match(p, /[a-z]/); assert.match(p, /[0-9]/); assert.match(p, /[^A-Za-z0-9]/);
      assert.doesNotMatch(p, /[Il1O0o|`'"]/);
    }
    assert.match(G.password({ length: 30, upper: false, lower: false, symbols: false }).password, /^\d{30}$/);
    assert.equal(G.password({ length: 10, upper: false, lower: false, digits: false, symbols: false, custom: 'ab' }).password.replace(/[ab]/g, ''), '');
    assert.throws(() => G.password({ upper: false, lower: false, digits: false, symbols: false }), /文字種/);
    assert.throws(() => G.password({ length: 0 }), /長さ/);
    assert.equal(G.password({ length: 2 }).password.length, 2); // 文字種数より短い場合
  });
  test('エントロピー計算', () => {
    const r = G.password({ length: 20 });
    assert.equal(r.poolSize, 94);
    assert.ok(Math.abs(r.entropy - 20 * Math.log2(94)) < 0.1);
  });
  test('randInt の一様性（カイ二乗の粗い検定）', () => {
    const n = 7, N = 70000; const c = new Array(n).fill(0);
    for (let i = 0; i < N; i++) c[G.randInt(n)]++;
    const exp = N / n; const chi = c.reduce((s, x) => s + (x - exp) ** 2 / exp, 0);
    assert.ok(chi < 30, `chi=${chi}`);
  });
});

test.describe('time (cycle 2)', () => {
  test('0〜99 年を 1900 年代に読み替えない', () => {
    assert.equal(T.formatISO(T.parse('0099-01-01', { assumeTz: 'UTC' }).ms, 'UTC', false), '0099-01-01T00:00:00Z');
    assert.equal(T.formatISO(T.parse('0001-12-31T23:59:59Z').ms, 'UTC', false), '0001-12-31T23:59:59Z');
    assert.throws(() => T.parse('0100-02-29'), /存在しない/); // 100 年はグレゴリオ暦で閏年ではない
  });
});
