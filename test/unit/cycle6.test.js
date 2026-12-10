'use strict';
// サイクル 6（最終レビュー 1 回目の指摘）の回帰テスト
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const HX = require('../../src/core/hex.js');
const E = require('../../src/core/encode.js');
const CR = require('../../src/core/cron.js');
const Y = require('../../src/core/yaml.js');
const J = require('../../src/core/json.js');
const T = require('../../src/core/time.js');
const FX = path.join(__dirname, '..', 'fixtures');

test('実ツールの出力（hexdump -C の * 省略行・終端行 / hexdump の 16bit LE / xxd）を元のバイト列に戻せる', () => {
  const orig = fs.readFileSync(path.join(FX, 'sample.bin'));
  for (const f of ['sample.hexdump-C.txt', 'sample.hexdump.txt', 'sample.xxd.txt']) {
    assert.ok(Buffer.from(HX.parseHex(fs.readFileSync(path.join(FX, f), 'utf8'))).equals(orig), f);
  }
});

test('オフセット 0 から始まる 32bit ワード列をダンプと誤判定しない', () => {
  assert.deepEqual(Array.from(HX.parseHex('00000000 00000001\n00000002 00000003')), [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 3]);
});

test('文字コード自動判定（UTF-8 / Shift_JIS / EUC-JP）', () => {
  const sjis = Buffer.from([0x96, 0xbc, 0x91, 0x4f, 0x2c, 0x82, 0xa0]); // "名前,あ"
  assert.deepEqual([E.decodeText(sjis).text, E.decodeText(sjis).encoding], ['名前,あ', 'Shift_JIS']);
  assert.equal(E.decodeText(Buffer.from('\ufeff名前', 'utf8')).text, '名前'); // BOM は除去
  assert.equal(E.decodeText(Buffer.from([0xcc, 0xbe, 0xc1, 0xb0])).encoding, 'EUC-JP'); // "名前"
  assert.equal(E.decodeText(Buffer.from('abc')).warning, null);
});

test('Base64: data URL の接頭辞を受け付ける', () => {
  assert.equal(E.base64Decode('data:text/plain;base64,aGVsbG8=').text, 'hello');
});

test('Quartz: 名前と数字の混在範囲・L・#・nL・ステップ', () => {
  const dow = (e) => CR.parse(e).fields.dow.src;
  assert.equal(dow('0 0 12 ? * MON-6'), 'MON-5');
  assert.equal(dow('0 0 12 ? * L'), '6');
  assert.equal(dow('0 0 12 ? * 2#1'), '1#1');
  assert.equal(dow('0 0 12 ? * 6L'), '5L');
  assert.equal(dow('0 0 12 ? * 1/2'), '0/2');
  assert.equal(dow('0 0 12 ? * 1,7'), '0,6');
});

test('YAML 出力: C1 制御文字・U+2028 をエスケープ（YAML 1.1 パーサでも読める）', () => {
  const v = { a: 'x\u0085y', b: '\u2028', c: '\x9f', d: 'm\nl\u0085' };
  const out = Y.stringify(v);
  assert.doesNotMatch(out, /[\x7f-\x9f\u2028\u2029]/);
  assert.deepEqual(Y.parse(out), v);
});

test('JSON: 入れ子に重複キーがあっても行番号の計算は線形', () => {
  const inner = '{"x":1,"x":2}';
  const big = '[' + Array.from({ length: 20000 }, () => `{"a":${inner},\n"a":${inner}}`).join(',\n') + ']';
  const t = Date.now();
  const r = J.parse(big);
  assert.ok(Date.now() - t < 1500, `${Date.now() - t}ms`);
  assert.ok(r.warnings.some((w) => /"a"（2 行目/.test(w)));
});

test('日時: ISO 8601 基本形式、RFC 2822 の存在しない日付・曜日不一致', () => {
  assert.equal(T.parse('20240101T000000Z').ms, Date.UTC(2024, 0, 1));
  assert.equal(T.parse('20240101T0900+0900').ms, Date.UTC(2024, 0, 1));
  assert.throws(() => T.parse('Mon, 31 Feb 2024 00:00:00 GMT'), /存在しない/);
  assert.match(T.parse('Tue, 01 Jan 2024 00:00:00 GMT').kind, /曜日が日付と一致しません/);
});

test('hexdump -C -s（途中から始まるダンプ）の * 展開で余分なバイトが入らない', () => {
  const t = '00000010  41 41 41 41 41 41 41 41  41 41 41 41 41 41 41 41  |AAAAAAAAAAAAAAAA|\n*\n00000040  74 61 69 6c 0a                                    |tail.|\n00000045\n';
  assert.equal(Buffer.from(HX.parseHex(t)).toString(), 'A'.repeat(48) + 'tail\n');
  assert.throws(() => HX.parseHex('00000000  41 41 41 41 41 41 41 41  41 41 41 41 41 41 41 41  |AAAAAAAAAAAAAAAA|\n*\n40000000\n'), /16MB/);
});
