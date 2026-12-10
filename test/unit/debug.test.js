'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const R = require('../../src/core/regex.js');
const D = require('../../src/core/diff.js');
const JWT = require('../../src/core/jwt.js');

test.describe('regex', () => {
  test('コンパイル（/.../flags 形式・重複フラグ・エラー）', () => {
    const c = R.compile('/a+/gi');
    assert.equal(c.ok, true); assert.equal(c.flags, 'gi');
    assert.equal(R.compile('a', 'gg').flags, 'g');
    assert.equal(R.compile('(').ok, false);
    assert.equal(R.compile('a', 'z').ok, false);
  });
  test('マッチ・名前付きグループ・位置', () => {
    const c = R.compile('(?<y>\\d{4})-(\\d\\d)(x)?', 'g');
    const m = R.matchAll(c.re, '2024-01 / 2025-12x').matches;
    assert.equal(m.length, 2);
    assert.deepEqual(m[0].groups.map((g) => [g.name, g.text]), [['y', '2024'], [null, '01'], [null, undefined]]);
    assert.equal(m[1].groups[2].text, 'x');
    assert.equal(m[1].groups[0].start, 10);
  });
  test('グループ名の抽出（文字クラス・エスケープ・後読みを除外）', () => {
    assert.deepEqual(R.groupNames('(?<a>x)(?:y)(?<=z)(?<!w)[(](\\()(?<b>q)'), ['a', null, 'b']);
  });
  test('ゼロ幅マッチで無限ループしない（サロゲート安全）', () => {
    assert.equal(R.matchAll(R.compile('', 'gu').re, 'a😀b').matches.length, 4);
    assert.equal(R.matchAll(R.compile('^', 'gm').re, 'a\nb\nc').matches.length, 3);
  });
  test('g なしは 1 件のみ・上限', () => {
    assert.equal(R.matchAll(R.compile('a').re, 'aaa').matches.length, 1);
    const r = R.matchAll(R.compile('a', 'g').re, 'a'.repeat(100), 10);
    assert.equal(r.matches.length, 10); assert.equal(r.truncated, true);
  });
  test('置換・セグメント', () => {
    const c = R.compile('(?<w>\\w+)@', 'g');
    assert.equal(R.replace(c.re, 'a@ b@', '[$<w>]'), '[a] [b]');
    const segs = R.segments('xaay', R.matchAll(R.compile('a', 'g').re, 'xaay').matches);
    assert.deepEqual(segs.map((s) => [s.text, s.match]), [['x', false], ['a', true], ['a', true], ['y', false]]);
  });
  test('危険パターン検出', () => {
    assert.equal(R.riskyPattern('(a+)+$'), true);
    assert.equal(R.riskyPattern('\\d+-\\d+'), false);
  });
});

test.describe('diff', () => {
  function lcs(a, b) {
    const dp = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    return dp[a.length][b.length];
  }
  test('Myers は最小編集（LCS と一致）かつ復元可能（ランダム 2000 ケース）', () => {
    for (let t = 0; t < 2000; t++) {
      const r = () => Array.from({ length: Math.floor(Math.random() * 15) }, () => 'abcd'[Math.floor(Math.random() * 4)]);
      const a = r(), b = r();
      const s = D.myers(a, b);
      assert.deepEqual(s.filter((x) => x.op !== 'ins').map((x) => a[x.ai]), a);
      assert.deepEqual(s.filter((x) => x.op !== 'del').map((x) => (x.op === 'ins' ? b[x.bi] : a[x.ai])), b);
      assert.equal(s.filter((x) => x.op === 'eq').length, lcs(a, b));
    }
  });
  test('行差分（追加・削除・変更・統計）', () => {
    const r = D.diffLines('a\nb\nc\n', 'a\nB\nc\nd\n');
    assert.deepEqual(r.rows.map((x) => x.type), ['eq', 'mod', 'eq', 'ins']);
    assert.deepEqual(r.stats, { add: 1, del: 0, mod: 1, eq: 2 });
  });
  test('空・同一・CRLF/LF 混在', () => {
    assert.deepEqual(D.diffLines('', '').rows, []);
    assert.equal(D.diffLines('', 'x').stats.add, 1);
    assert.equal(D.diffLines('a\r\nb', 'a\nb').stats.eq, 2);
  });
  test('空白・大文字無視', () => {
    assert.equal(D.diffLines('a  b\nC', 'a b \nc', { ignoreWhitespace: true, ignoreCase: true }).stats.eq, 2);
  });
  test('文字差分はサロゲートペアを分割しない', () => {
    const p = D.diffChars('a😀b', 'a😃b');
    assert.deepEqual(p, [{ op: 'eq', text: 'a' }, { op: 'del', text: '😀' }, { op: 'ins', text: '😃' }, { op: 'eq', text: 'b' }]);
  });
  test('意味的クリーンアップで細切れ差分を抑制', () => {
    const p = D.diffChars('console.log("Hello, " + name);', 'console.log(`${greeting}, ${name}`);');
    assert.deepEqual(p.map((x) => x.op), ['eq', 'del', 'ins', 'eq', 'ins', 'eq']);
    assert.equal(p[1].text, '"Hello, " + ');
    // クリーンアップ後も両辺を正しく復元できる
    for (let t = 0; t < 500; t++) {
      const r = () => Array.from({ length: Math.floor(Math.random() * 20) }, () => 'ab c😀'[Math.floor(Math.random() * 5)]).join('');
      const a = r(), b = r();
      const q = D.diffChars(a, b);
      assert.equal(q.filter((x) => x.op !== 'ins').map((x) => x.text).join(''), a);
      assert.equal(q.filter((x) => x.op !== 'del').map((x) => x.text).join(''), b);
    }
  });
  test('単語差分', () => {
    const p = D.diffWords('the quick fox', 'the slow fox');
    assert.deepEqual(p.filter((x) => x.op !== 'eq').map((x) => x.text), ['quick', 'slow']);
  });
  test('unified diff', () => {
    assert.equal(D.unified('a\nb\nc\n', 'a\nB\nc\n'), '--- a\n+++ b\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n');
    assert.equal(D.unified('x', 'x'), '');
    assert.match(D.unified('', 'new\n'), /@@ -0,0 \+1,1 @@\n\+new/);
  });
  test('大きな入力（2万行・少数の差分）は高速', () => {
    const a = Array.from({ length: 20000 }, (_, i) => 'line ' + i);
    const b = a.slice(); b[100] = 'changed'; b.splice(15000, 0, 'inserted');
    const t = Date.now();
    const r = D.diffLines(a.join('\n'), b.join('\n'));
    assert.ok(Date.now() - t < 2000);
    assert.deepEqual([r.stats.add, r.stats.mod], [1, 1]);
  });
  test('差分が巨大ならフォールバック', () => {
    const a = Array.from({ length: 4000 }, () => Math.random().toString(36)).join('\n');
    const b = Array.from({ length: 4000 }, () => Math.random().toString(36)).join('\n');
    assert.equal(D.diffLines(a, b).fallback, true);
  });
});

test.describe('jwt', () => {
  const secret = 'secret-key';
  test('署名生成と検証（HS256/384/512）', () => {
    for (const alg of ['HS256', 'HS384', 'HS512']) {
      const t = JWT.sign({ sub: 'x', name: '日本語😀' }, secret, alg);
      assert.equal(JWT.verifyHMAC(t, secret).ok, true, alg);
      assert.equal(JWT.verifyHMAC(t, 'wrong').ok, false, alg);
    }
  });
  test('Node crypto で作った署名を検証できる', () => {
    const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const p = Buffer.from(JSON.stringify({ a: 1 })).toString('base64url');
    const s = crypto.createHmac('sha256', secret).update(h + '.' + p).digest('base64url');
    assert.equal(JWT.verifyHMAC(`${h}.${p}.${s}`, secret).ok, true);
    const keyB64 = Buffer.from(secret).toString('base64');
    assert.equal(JWT.verifyHMAC(`${h}.${p}.${s}`, keyB64, { secretIsBase64: true }).ok, true);
  });
  test('デコード・時刻クレーム・警告', () => {
    const t = JWT.sign({ exp: 1000, iat: 500, nbf: 3000 }, secret);
    const d = JWT.decode('Bearer ' + t, 2000);
    assert.equal(d.header.alg, 'HS256');
    assert.equal(d.claims.find((c) => c.name === 'exp').iso, '1970-01-01T00:16:40.000Z');
    assert.ok(d.warnings.some((w) => /期限切れ/.test(w)));
    assert.ok(d.warnings.some((w) => /まだ有効ではありません/.test(w)));
  });
  test('alg:none と RS256', () => {
    const h = Buffer.from('{"alg":"none"}').toString('base64url');
    const p = Buffer.from('{}').toString('base64url');
    assert.ok(JWT.decode(`${h}.${p}.`).warnings.some((w) => /none/.test(w)));
    const rs = Buffer.from('{"alg":"RS256"}').toString('base64url');
    assert.equal(JWT.verifyHMAC(`${rs}.${p}.abc`, 'x').supported, false);
  });
  test('不正トークン', () => {
    assert.throws(() => JWT.decode(''), /空/);
    assert.throws(() => JWT.decode('a.b'), /3 パート/);
    assert.throws(() => JWT.decode('a.b.c.d.e'), /JWE/);
    assert.throws(() => JWT.decode('!!.e30.x'), /Base64URL/);
    assert.throws(() => JWT.decode(Buffer.from('notjson').toString('base64url') + '.e30.x'), /JSON/);
  });
});

test.describe('sandbox (regex worker source)', () => {
  test('Worker ソースが構文的に正しく、単体で動く', () => {
    const vm = require('vm');
    // UI モジュールだが Worker ソース生成部は DOM 非依存
    const S = require('../../src/ui/sandbox.js');
    const src = S.workerSource();
    new vm.Script(src);
    // 疑似 self で実行してメッセージ処理を検証
    let posted = null;
    const self = { postMessage: (m) => { posted = m; } };
    vm.runInNewContext(src, { self, performance: { now: () => 0 }, RegExp, Object, String, Set, Array });
    self.onmessage({ data: { id: 1, pattern: '(?<n>\\d+)', flags: 'g', text: 'a1b22', replacement: '[$<n>]', limit: 100 } });
    assert.equal(posted.matches.length, 2);
    assert.equal(posted.matches[1].groups[0].name, 'n');
    assert.equal(posted.replaced, 'a[1]b[22]');
    self.onmessage({ data: { id: 2, pattern: '(', flags: '', text: '', replacement: null } });
    assert.ok(posted.error);
  });
});

test.describe('diff (cycle 2)', () => {
  test('改行コード・末尾改行の違いを通知し、unified に反映', () => {
    assert.deepEqual(D.diffLines('a\r\nb', 'a\nb').notices, ['改行コードが異なります（A: CRLF / B: LF）']);
    assert.match(D.diffLines('a\nb', 'a\nb\n').notices[0], /末尾の改行/);
    assert.equal(D.unified('a\nb', 'a\nb\n'), '--- a\n+++ b\n@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+b\n');
    assert.equal(D.unified('a\nb\n', 'a\nc'), '--- a\n+++ b\n@@ -1,2 +1,2 @@\n a\n-b\n+c\n\\ No newline at end of file\n');
  });
  test('大規模差分でも全行「変更」にならない（patience 分割）', () => {
    const a = Array.from({ length: 6000 }, (_, i) => 'line ' + i);
    const b = a.map((l, i) => (i % 3 === 0 ? 'chg ' + i : l));
    const t = Date.now();
    const r = D.diffLines(a.join('\n'), b.join('\n'));
    assert.deepEqual(r.stats, { add: 0, del: 0, mod: 2000, eq: 4000 });
    assert.ok(Date.now() - t < 3000);
  });
  test('patience の結果も復元可能', () => {
    for (let t = 0; t < 300; t++) {
      const r = () => Array.from({ length: Math.floor(Math.random() * 40) }, () => 'l' + Math.floor(Math.random() * 30));
      const a = r(), b = r();
      const s = D.patience(a, b);
      assert.deepEqual(s.filter((x) => x.op !== 'ins').map((x) => a[x.ai]), a);
      assert.deepEqual(s.filter((x) => x.op !== 'del').map((x) => (x.op === 'ins' ? b[x.bi] : a[x.ai])), b);
    }
  });
});
