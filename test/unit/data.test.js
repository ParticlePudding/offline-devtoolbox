'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const J = require('../../src/core/json.js');
const Y = require('../../src/core/yaml.js');
const CSV = require('../../src/core/csv.js');
const CV = require('../../src/core/convert.js');
const E = require('../../src/core/encode.js');
const T = require('../../src/core/text.js');

test.describe('json', () => {
  test('整形・圧縮・キーソート', () => {
    assert.equal(J.format('{"b":1,"a":[1,2]}').output, '{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}');
    assert.equal(J.format('{"b":1,"a":2}', { minify: true, sortKeys: true }).output, '{"a":2,"b":1}');
    assert.equal(J.format('{"x":{"b":1,"a":2}}', { indent: 4, sortKeys: true }).output, '{\n    "x": {\n        "a": 2,\n        "b": 1\n    }\n}');
  });
  test('空・空白のみ・BOM', () => {
    assert.equal(J.parse('').ok, false);
    assert.equal(J.parse('   \n').ok, false);
    assert.deepEqual(J.parse('\uFEFF{"a":1}').value, { a: 1 });
  });
  test('不正 JSON は行・列付きエラー', () => {
    const r = J.parse('{\n  "a": 1,\n}');
    assert.equal(r.ok, false);
    assert.equal(r.error.line, 3);
    for (const bad of ['{', '[1,]', "{'a':1}", '{"a":undefined}', 'NaN', '01', '"\\x"']) assert.equal(J.parse(bad).ok, false, bad);
  });
  test('サロゲートペア・絵文字', () => {
    assert.equal(J.format('"😀\\ud83d\\ude00"').value, '😀😀');
  });
  test('数値をロスレスに保持（巨大整数・桁の多い小数・1.0・指数表記）', () => {
    const src = '{"id":12345678901234567890,"f":1.0,"e":1e2,"pi":3.14159265358979323846,"neg":-9007199254740993,"z":-0,"tiny":1e-400}';
    assert.equal(J.format(src, { minify: true }).output, src);
    assert.equal(J.format('[1.10, 100.50, -0.0, 1E+2, 0.5, 10]', { minify: true }).output, '[1.10,100.50,-0.0,1E+2,0.5,10]');
    assert.deepEqual(J.parse('[0.5, 10, -3]').value, [0.5, 10, -3]); // 表記が変わらない数値は Number
    const v = J.parse('[12345678901234567890]').value;
    assert.equal(typeof v[0], 'bigint');
  });
  test('ブラウザ非依存の日本語エラーメッセージと位置', () => {
    const cases = [
      ['{"a":1,}', /末尾のカンマ/, 1, 8], ['[1,]', /値が必要な位置|末尾のカンマ/, 1, 4], ["{'a':1}", /ダブルクォート/, 1, 2], ['{"a":undefined}', /undefined は JSON の値ではありません/, 1, 6],
      ['{"a" 1}', /":" が必要/, 1, 6], ['[1 2]', /"," または "]"/, 1, 4], ['{"a":"x\\ny"}', null, 0, 0], ['"abc', /閉じられていません/, 1, 1], ['01', /先頭に 0/, 1, 1],
      ['{"a":1} x', /余分な文字/, 1, 9], ['tru', /不正なリテラル/, 1, 1], ['"\\q"', /不正なエスケープ/, 1, 2], ['"a\nb"', /改行/, 1, 3], ['{"a":1 // c\n}', /コメント/, 1, 8], ['[', /途中で終わって/, 1, 2],
      ['{\n  "a": 1\n  "b": 2\n}', /"," または "}"/, 3, 3],
    ];
    for (const [src, re, line, col] of cases) {
      const r = J.parse(src);
      if (re === null) { assert.equal(r.ok, true, src); continue; }
      assert.equal(r.ok, false, src);
      assert.match(r.error.message, re, src);
      assert.deepEqual([r.error.line, r.error.column], [line, col], src);
    }
  });
  test('寛容モード（コメント・末尾カンマ）', () => {
    const src = '{\n  // comment\n  "a": [1, 2,], /* b */\n  "b": 2,\n}';
    assert.equal(J.parse(src).ok, false);
    assert.deepEqual(J.parse(src, { lenient: true }).value, { a: [1, 2], b: 2 });
  });
  test('重複キーは警告', () => {
    const r = J.parse('{"a":1,\n"a":2}');
    assert.deepEqual(r.value, { a: 2 });
    assert.match(r.warnings[0], /重複キー "a"（2 行目/);
  });
  test('ネスト上限・__proto__ キー', () => {
    assert.match(J.parse('['.repeat(J.MAX_DEPTH + 1)).error.message, /ネストが深すぎます/);
    const v = J.parse('{"__proto__":{"x":1}}').value;
    assert.equal(({}).x, undefined);
    assert.deepEqual(Object.keys(v), ['__proto__']);
    assert.equal(J.stringify(v), '{"__proto__":{"x":1}}');
  });
  test('stringify は JSON.stringify と互換（通常値）', () => {
    const v = { a: [1, 'x', null, true, { b: [] }, {}], s: 'é😀"\\\n', n: -1.5e-7 };
    for (const ind of [undefined, 2, 4, '\t']) assert.equal(J.stringify(v, ind), JSON.stringify(v, null, ind));
    assert.equal(J.stringify({ a: undefined, b: NaN }), '{"b":null}');
  });
  test('深いネストと巨大データ', () => {
    const deep = '['.repeat(1000) + ']'.repeat(1000);
    assert.equal(J.parse(deep).ok, true);
    assert.equal(J.stats(J.parse(deep).value).depth, 1000);
    const big = JSON.stringify(Array.from({ length: 50000 }, (_, i) => ({ i, s: 'x'.repeat(10) })));
    assert.equal(J.format(big, { minify: true }).output, big);
  });
});

test.describe('yaml', () => {
  test('ブロック構造・スカラー型', () => {
    const v = Y.parse('a: 1\nb: 2.5\nc: true\nd: ~\ne: "str"\nf: 0x1F\ng: 0o17\nh: .inf\ni: -.Inf\nj: hello world\nl: 012\n');
    assert.deepEqual(v, { a: 1, b: 2.5, c: true, d: null, e: 'str', f: 31, g: 15, h: Infinity, i: -Infinity, j: 'hello world', l: 12 });
    assert.equal(Y.parse('k: 1e3').k.raw, '1e3'); // 表記を保持
    assert.equal(Y.stringify(Y.parse('v: 1.10\n')), 'v: 1.10\n');
    assert.ok(Number.isNaN(Y.parse('x: .nan').x));
  });
  test('YAML 1.1 の yes/no/on/off は文字列（1.2 Core Schema）', () => {
    assert.deepEqual(Y.parse('a: yes\nb: no\nc: on\nd: off'), { a: 'yes', b: 'no', c: 'on', d: 'off' });
  });
  test('ネストしたシーケンスとマッピング', () => {
    const v = Y.parse('list:\n- a\n- b: 1\n  c: [1, 2]\n- - x\n  - y\nobj:\n  deep:\n    deeper: {k: v, n: [a, {b: c}]}\n');
    assert.deepEqual(v, { list: ['a', { b: 1, c: [1, 2] }, ['x', 'y']], obj: { deep: { deeper: { k: 'v', n: ['a', { b: 'c' }] } } } });
  });
  test('ブロックスカラー（チョンプ・折り返し・インデント指示子）', () => {
    assert.equal(Y.parse('s: |\n  a\n  b\n').s, 'a\nb\n');
    assert.equal(Y.parse('s: |-\n  a\n  b\n').s, 'a\nb');
    assert.equal(Y.parse('s: |+\n  a\n\n\nt: 1').s, 'a\n\n\n');
    assert.equal(Y.parse('s: >\n  a\n  b\n\n  c\n').s, 'a b\nc\n');
    assert.equal(Y.parse('s: >\n  a\n    more\n  b\n').s, 'a\n  more\nb\n');
    assert.equal(Y.parse('s: |2\n    indented\n  base\n').s, '  indented\nbase\n');
    assert.equal(Y.parse('- |\n  x\n- y').length, 2);
    assert.equal(Y.parse('s: |\nt: 1').s, '');
  });
  test('引用符とエスケープ', () => {
    assert.equal(Y.parse('a: "tab\\there \\u3042 \\U0001F600"').a, 'tab\there あ 😀');
    assert.equal(Y.parse("a: 'it''s # not comment'").a, "it's # not comment");
    assert.equal(Y.parse('a: "multi\n  line"').a, 'multi line');
    assert.equal(Y.parse('"key: x": 1')['key: x'], 1);
  });
  test('コメントの扱い', () => {
    assert.deepEqual(Y.parse('# head\na: 1 # c\nb: x#y\nc: "q # no"\n'), { a: 1, b: 'x#y', c: 'q # no' });
    assert.equal(Y.parse('url: http://a.b/c#frag').url, 'http://a.b/c#frag');
  });
  test('アンカー・エイリアス・マージキー', () => {
    const v = Y.parse('base: &b {x: 1, y: 2}\nref: *b\nm:\n  <<: *b\n  y: 9\nlist: &l [1, 2]\nl2: *l\n');
    assert.deepEqual(v.ref, { x: 1, y: 2 });
    assert.deepEqual(v.m, { y: 9, x: 1 });
    assert.deepEqual(v.l2, [1, 2]);
    assert.throws(() => Y.parse('a: *nope'), /未定義のエイリアス/);
  });
  test('複数ドキュメント', () => {
    assert.deepEqual(Y.parse('---\na: 1\n---\nb: 2\n'), [{ a: 1 }, { b: 2 }]);
    assert.deepEqual(Y.parseAll('%YAML 1.2\n---\nx\n...\n'), ['x']);
    assert.equal(Y.parse(''), null);
    assert.equal(Y.parse('# only comment'), null);
  });
  test('タグ', () => {
    assert.deepEqual(Y.parse('a: !!str 123\nb: !!int "42"\nc: !!float 1\nd: !custom v'), { a: '123', b: 42, c: 1, d: 'v' });
  });
  test('エラー（行番号付き）', () => {
    assert.throws(() => Y.parse('a: 1\na: 2'), /2行目: 重複キー/);
    assert.throws(() => Y.parse('a:\n\tb: 1'), /タブ/);
    assert.throws(() => Y.parse('a: "open'), /閉じられていません/);
    assert.throws(() => Y.parse('a: [1, 2'), /閉じられていません/);
    assert.throws(() => Y.parse('a: b\n  c: d'), /マッピングは置けません/);
    assert.throws(() => Y.parse('? complex\n: v'), /明示キー/);
    assert.throws(() => Y.parse('a:\n  - b\n c: 1'), /3行目: インデント/);
    assert.equal(Y.parse('a: 1\n - b').a, '1 - b'); // 複数行プレーンスカラー
  });
  test('Billion Laughs を拒否', () => {
    let doc = 'a0: &a0 [x, x, x, x, x, x, x, x, x, x]\n';
    for (let i = 1; i < 9; i++) doc += `a${i}: &a${i} [${Array(10).fill('*a' + (i - 1)).join(', ')}]\n`;
    assert.throws(() => Y.parse(doc), /大きすぎます/);
    // 巨大文字列 × エイリアス増幅（ノード数は少ないが総文字数が巨大）
    const x = 'x'.repeat(10000);
    let d2 = `a: &a ["${x}"]\n`; let prev = 'a';
    for (const n of ['b', 'c', 'd', 'e', 'f']) { d2 += `${n}: &${n} [${Array(10).fill('*' + prev).join(',')}]\n`; prev = n; }
    assert.throws(() => Y.parse(d2), /大きすぎます/);
  });
  test('プロトタイプ汚染されない', () => {
    const v = Y.parse('__proto__: {polluted: 1}\nconstructor: x');
    assert.equal(({}).polluted, undefined);
    assert.deepEqual(Object.keys(v), ['__proto__', 'constructor']);
  });
  test('|+ とファイル末尾の改行', () => {
    assert.equal(Y.parse('k: |+\n  a\n').k, 'a\n');
    assert.equal(Y.parse('k: |+\n  a\n\n').k, 'a\n\n');
    assert.equal(Y.parse('k: |+\n  a').k, 'a\n');
  });
  test('引用符付きキーは alias / merge / null として扱わない', () => {
    assert.deepEqual(Y.parse('"*x": 1'), { '*x': 1 });
    assert.deepEqual(Y.parse('"<<": {a: 1}'), { '<<': { a: 1 } });
    assert.deepEqual(Y.parse('"~": 1\n~: 2'), { '~': 1, null: 2 });
  });
  test('ランダム文字列の往復（性質テスト）', () => {
    const alphabet = ['a', 'b', ' ', '\n', '\t', '#', ':', '-', '"', "'", '\\', '😀', '|', '>', '&', '*', ',', '[', '{', '%', '@', '?', '0', '1', '.', 'e'];
    let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let t = 0; t < 3000; t++) {
      const len = Math.floor(rnd() * 12);
      let str = ''; for (let i = 0; i < len; i++) str += alphabet[Math.floor(rnd() * alphabet.length)];
      for (const v of [str, { k: str }, [str], { [str]: str }, [[str], { x: [str] }]]) {
        assert.deepEqual(Y.parse(Y.stringify(v)), v, JSON.stringify(v) + ' => ' + JSON.stringify(Y.stringify(v)));
      }
    }
  });
  test('複数行フロー構文は線形時間（2 万行）', () => {
    const doc = 'a: [\n' + Array.from({ length: 20000 }, (_, i) => `  ${i},`).join('\n') + '\n]\n';
    const t = Date.now();
    assert.equal(Y.parse(doc).a.length, 20000);
    assert.ok(Date.now() - t < 1500, `${Date.now() - t}ms`);
  });
  test('stringify → parse のラウンドトリップ', () => {
    const samples = [
      { a: 1, b: 'text', c: [1, 'two', { three: 3 }], d: { e: null, f: true, g: [] , h: {} } },
      { tricky: ['', ' lead', 'trail ', 'true', '123', '1e3', 'null', 'a: b', '- x', '#c', 'x #y', '@at', 'multi\nline', 'end\n', 'two\n\n', '\nlead nl', '  indented\nx', 'tab\there', 'emoji😀', 'yes', 'No', '0x1F', '2024-01-01', '"q"', "'s'", '[a]', '{b}', '*al', '&an', '!t', '%p', '|', '>'] },
      [[1, [2, [3]]], { 'key with space': 1, 'key:colon': 2, '': 3, 'üñí': 4 }],
      'top level string', 42, null, true, [], {},
      { n: -0.5, big: 1.5e300, neg: -7 },
    ];
    for (const s of samples) assert.deepEqual(Y.parse(Y.stringify(s)), s, JSON.stringify(s));
  });
  test('JSON は YAML のサブセットとして読める', () => {
    const j = { a: [1, 2, { b: 'c\nd' }], e: null, f: 'ü' };
    assert.deepEqual(Y.parse(JSON.stringify(j)), j);
    assert.deepEqual(Y.parse(JSON.stringify(j, null, 2)), j);
  });
  test('巨大入力', () => {
    const obj = { items: Array.from({ length: 5000 }, (_, i) => ({ id: i, name: `item-${i}`, tags: ['a', 'b'] })) };
    assert.deepEqual(Y.parse(Y.stringify(obj)), obj);
  });
});

test.describe('csv', () => {
  test('RFC4180: 引用符・改行・エスケープ', () => {
    const r = CSV.parse('a,b,c\r\n"x, y","he said ""hi""","multi\nline"\r\n1,,3');
    assert.deepEqual(r.rows, [['a', 'b', 'c'], ['x, y', 'he said "hi"', 'multi\nline'], ['1', '', '3']]);
  });
  test('区切り文字の自動判定', () => {
    assert.equal(CSV.detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
    assert.equal(CSV.detectDelimiter('a;b;c\n1;2;3'), ';');
    assert.equal(CSV.detectDelimiter('"a,b";c;d\n1;2;3'), ';');
  });
  test('末尾改行・空フィールド・BOM', () => {
    assert.deepEqual(CSV.parse('\uFEFFa,b\n1,2\n').rows, [['a', 'b'], ['1', '2']]);
    assert.deepEqual(CSV.parse('a,b\n,\n').rows, [['a', 'b'], ['', '']]);
    assert.deepEqual(CSV.parse('').rows, []);
    assert.deepEqual(CSV.parse('""').rows, [['']]);
  });
  test('閉じていない引用符・列数不一致は警告', () => {
    assert.ok(CSV.parse('a,"b\n1,2').warnings.length > 0);
    assert.ok(CSV.parse('a,b\n1,2,3').warnings.some((w) => /列数/.test(w)));
  });
  test('JSON → CSV（ネスト平坦化・ヘッダ統合・引用）', () => {
    const csv = CSV.fromJSON([{ a: 1, b: { c: 'x,y' } }, { a: 2, d: [1, 2] }]);
    assert.equal(csv, 'a,b.c,d.0,d.1\r\n1,"x,y",,\r\n2,,1,2');
  });
  test('CSV インジェクション対策', () => {
    assert.equal(CSV.stringify([['=1+1', '+x', 'ok']], { formulaGuard: true }), "'=1+1,'+x,ok");
  });
  test('CSV → JSON（型推論・unflatten）', () => {
    const r = CSV.toJSON('id,name,ok,score,big,zip\n1,太郎,true,1.5,12345678901234567890,007');
    assert.deepEqual(r.value, [{ id: 1, name: '太郎', ok: true, score: 1.5, big: 12345678901234567890n, zip: '007' }]);
    assert.deepEqual(CSV.toJSON('a.b,a.c\n1,2', { unflatten: true }).value, [{ a: { b: 1, c: 2 } }]);
    const col = CSV.toJSON('a.b,a\n1,2', { unflatten: true });
    assert.deepEqual(col.value, [{ a: { b: 1 }, 'a (2)': 2 }]);
    assert.match(col.warnings.join(), /衝突/);
    const w = []; assert.equal(CSV.fromJSON([{ 'a.b': 1, a: { b: 2 } }], { warnings: w }), 'a.b,a.b (2)\r\n1,2');
    assert.equal(w.length, 1);
    assert.deepEqual(CSV.toJSON('v\n1.10\n1.0\n2').value.map((r) => String(r.v)), ['1.10', '1.0', '2']);
    assert.equal(CSV.stringify([['-2', '+3', '=1', '-x']], { formulaGuard: true }), "-2,+3,'=1,'-x");
  });
});

test.describe('convert', () => {
  test('自動判定', () => {
    assert.equal(CV.detect('{"a":1}'), 'json');
    assert.equal(CV.detect('a: 1'), 'yaml');
    assert.equal(CV.detect('a,b\n1,2'), 'csv');
    assert.equal(CV.detect('- a\n- b'), 'yaml');
    assert.equal(CV.detect(''), null);
  });
  test('YAML → JSON → YAML', () => {
    const y = 'name: x\nlist:\n  - 1\n  - two\n';
    const j = CV.convert(y, 'auto', 'json').output;
    assert.deepEqual(JSON.parse(j), { name: 'x', list: [1, 'two'] });
    assert.equal(CV.convert(j, 'json', 'yaml').output, y);
  });
  test('CSV → YAML', () => {
    assert.equal(CV.convert('a,b\n1,x', 'csv', 'yaml').output, '- a: 1\n  b: x\n');
  });
  test('不正入力は例外（行番号付き）', () => {
    assert.throws(() => CV.convert('{"a":', 'json', 'yaml'), /行/);
  });
  test('巨大整数・高精度小数が変換で失われない', () => {
    assert.equal(CV.convert('{"id": 12345678901234567890, "x": 0.1000000000000000055511}', 'json', 'yaml').output, 'id: 12345678901234567890\nx: 0.1000000000000000055511\n');
    assert.equal(CV.convert('id: 12345678901234567890\n', 'yaml', 'json', { indent: 0 }).output, '{"id":12345678901234567890}');
    assert.equal(CV.convert('id\n12345678901234567890', 'csv', 'json', { indent: 0 }).output, '[{"id":12345678901234567890}]');
    assert.equal(CV.convert('[{"id": 12345678901234567890}]', 'json', 'csv').output, 'id\r\n12345678901234567890');
  });
  test('コメント付き JSON（tsconfig 等）も変換できる', () => {
    assert.equal(CV.convert('{ // c\n "a": 1, }', 'auto', 'yaml').output, 'a: 1\n');
  });
  test('NaN/Infinity を含む YAML → JSON は警告', () => {
    const r = CV.convert('a: .nan\nb: [.inf]', 'yaml', 'json');
    assert.ok(r.warnings.length > 0);
    assert.deepEqual(JSON.parse(r.output), { a: null, b: [null] });
  });
});

test.describe('encode', () => {
  test('Base64 (UTF-8, 絵文字, URL-safe, パディング省略)', () => {
    assert.equal(E.base64Encode('日本語😀'), Buffer.from('日本語😀').toString('base64'));
    assert.equal(E.base64Decode('5pel5pys6Kqe8J+YgA==').text, '日本語😀');
    assert.equal(E.base64Encode('\xff\xfe?>', { urlSafe: true, pad: false }), Buffer.from('\xff\xfe?>').toString('base64url'));
    assert.equal(E.base64Decode('YQ').text, 'a');
    assert.equal(E.base64Decode(' Y W\nJ j ').text, 'abc');
    assert.equal(E.base64Encode(''), '');
  });
  test('Base64 ランダム往復', () => {
    for (let n = 0; n < 200; n++) {
      const b = Uint8Array.from({ length: n }, () => Math.floor(Math.random() * 256));
      assert.deepEqual(Array.from(E.base64ToBytes(E.bytesToBase64(b))), Array.from(b));
      assert.equal(E.bytesToBase64(b), Buffer.from(b).toString('base64'));
    }
  });
  test('Base64 異常系', () => {
    assert.throws(() => E.base64ToBytes('a'), /長さ/);
    assert.throws(() => E.base64ToBytes('ab$c'), /使えない文字/);
    assert.throws(() => E.base64ToBytes('ab==='), /パディング/);
    assert.equal(E.base64Decode('/w==').isText, false);
  });
  test('URL', () => {
    assert.equal(E.urlEncode("a b&c=d/é!'()*"), 'a%20b%26c%3Dd%2F%C3%A9%21%27%28%29%2A');
    assert.equal(E.urlEncode('a b', { mode: 'form' }), 'a+b');
    assert.equal(E.urlDecode('a+b%20c'), 'a b c');
    assert.equal(E.urlDecode('100%+%E3%81%82'), '100% あ');
    assert.equal(E.urlDecode('%E3%81'), '%E3%81');
  });
  test('HTML 実体参照', () => {
    assert.equal(E.htmlEncode('<a href="x">\'&</a>'), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&lt;/a&gt;');
    assert.equal(E.htmlDecode('&lt;&#x1F600;&#12354;&amp;amp;&copy;&unknown;&#0;'), '<😀あ&amp;©&unknown;\ufffd');
    assert.equal(E.htmlEncode('é😀', { nonAscii: true }), '&#xE9;&#x1F600;');
  });
  test('Unicode エスケープ（サロゲートペア）', () => {
    assert.equal(E.unicodeEscape('aあ😀'), 'a\\u3042\\uD83D\\uDE00');
    assert.equal(E.unicodeEscape('😀', { style: 'es6' }), '\\u{1F600}');
    assert.equal(E.unicodeEscape('😀', { style: 'python' }), '\\U0001F600');
    assert.equal(E.unicodeEscape('A😀', { style: 'codepoint' }), 'U+0041 U+1F600');
    for (const s of ['js', 'es6', 'python', 'html']) assert.equal(E.unicodeUnescape(E.unicodeEscape('aあ😀\n', { style: s, all: true })), 'aあ😀\n', s);
    assert.equal(E.unicodeUnescape('U+0041 U+1F600'), 'A😀');
  });
  test('文字数カウント（書記素・結合文字・ZWJ）', () => {
    const c = E.countChars('👨\u200d👩\u200d👧が\u3099');
    assert.equal(c.graphemes, 2);
    assert.equal(c.codepoints, 7);
    assert.equal(E.countChars('').lines, 0);
    assert.equal(E.countChars('a\r\nb\nc').lines, 3);
  });
});

test.describe('text', () => {
  test('単語分割（略語・数字）', () => {
    assert.deepEqual(T.splitWords('getHTTPResponseCode2'), ['get', 'HTTP', 'Response', 'Code2']);
    assert.deepEqual(T.splitWords('XMLHttpRequest'), ['XML', 'Http', 'Request']);
    assert.deepEqual(T.splitWords('snake_case-and kebab'), ['snake', 'case', 'and', 'kebab']);
  });
  test('ケース変換', () => {
    const a = T.allCases('user_id');
    assert.equal(a.camel, 'userId'); assert.equal(a.pascal, 'UserId'); assert.equal(a.kebab, 'user-id');
    assert.equal(a.constant, 'USER_ID'); assert.equal(a.title, 'User Id'); assert.equal(a.dot, 'user.id');
    assert.equal(T.convertCase('fooBar\nbaz_qux', 'snake'), 'foo_bar\nbaz_qux');
    assert.equal(T.convertCase('', 'camel'), '');
    assert.throws(() => T.convertCase('x', 'nope'));
  });
  test('行操作', () => {
    const r = T.processLines('b\na\nB\na\n\nfile10\nfile2', { sort: 'natural', dedupe: true, ignoreCase: true, removeEmpty: true });
    assert.equal(r.text, 'a\nb\nfile2\nfile10');
    assert.equal(r.removedDup, 2);
    assert.equal(T.processLines('a\r\nb', { sort: 'desc' }).text, 'b\r\na');
    assert.equal(T.processLines(' x \n', { trim: true }).text, 'x\n');
    let i = 0; const seq = [0.9, 0.1, 0.5];
    assert.equal(T.processLines('1\n2\n3', { sort: 'shuffle', random: () => seq[i++ % 3] }).text.split('\n').sort().join(), '1,2,3');
  });
});
