'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const HX = require('../../src/core/hex.js');
const N = require('../../src/core/numbase.js');
const H = require('../../src/core/hash.js');
const IP = require('../../src/core/ipv4.js');

test.describe('hex', () => {
  test('ダンプ形式', () => {
    const r = HX.dump(Buffer.from('Hello, World!\n\x00\xff'));
    assert.equal(r.text, '00000000  48 65 6c 6c 6f 2c 20 57  6f 72 6c 64 21 0a 00 c3  |Hello, World!...|\n00000010  bf                                                |.|');
    assert.equal(HX.dump(new Uint8Array(0)).text, '');
    assert.equal(HX.dump(new Uint8Array(100), { maxBytes: 32 }).truncated, true);
  });
  test('Hex パース（各種区切り・xxd 出力）', () => {
    assert.deepEqual(Array.from(HX.parseHex('DE AD be:ef,0x01 \\x02')), [0xde, 0xad, 0xbe, 0xef, 1, 2]);
    assert.deepEqual(Array.from(HX.parseHex('deadbeef')), [0xde, 0xad, 0xbe, 0xef]);
    const dump = HX.dump(Buffer.from('abcdefghijklmnopqrstu')).text;
    assert.equal(Buffer.from(HX.parseHex(dump)).toString(), 'abcdefghijklmnopqrstu');
    assert.throws(() => HX.parseHex('abc'), /奇数/);
    assert.throws(() => HX.parseHex('zz'), /16進数ではない/);
    assert.equal(HX.parseHex('  ').length, 0);
  });
});

test.describe('numbase', () => {
  test('パース（プレフィックス・区切り・負数・BigInt）', () => {
    assert.equal(N.parseBig('0xFF'), 255n);
    assert.equal(N.parseBig('0b1010_1010'), 170n);
    assert.equal(N.parseBig('0o17'), 15n);
    assert.equal(N.parseBig('-1,000,000'), -1000000n);
    assert.equal(N.parseBig('ff', 16), 255n);
    assert.equal(N.parseBig('zz', 36), 1295n);
    assert.equal(N.parseBig('FFh'), 255n);
    assert.equal(N.parseBig('18446744073709551616'), 18446744073709551616n);
    assert.throws(() => N.parseBig('12', 2), /使えない文字/);
    assert.throws(() => N.parseBig(''), /空/);
    assert.throws(() => N.parseBig('0x'), /数字がありません/);
  });
  test('2の補数・符号付き解釈・オーバーフロー', () => {
    const r = N.analyze(-1n, 8);
    assert.equal(r.hex, 'FF'); assert.equal(r.unsigned, '255'); assert.equal(r.signed, '-1'); assert.equal(r.overflow, false);
    assert.equal(N.analyze(128n, 8).signed, '-128');
    assert.equal(N.analyze(-128n, 8).overflow, false);
    assert.equal(N.analyze(-129n, 8).overflow, true);
    assert.equal(N.analyze(256n, 8).overflow, true);
    assert.equal(N.analyze(256n, 8).unsigned, '0');
    assert.equal(N.analyze(-(2n ** 63n), 64).hex, '8000000000000000');
    assert.equal(N.analyze(2n ** 128n - 1n, 128).signed, '-1');
  });
  test('エンディアン・ビット・float 解釈', () => {
    const r = N.analyze(0x12345678n, 32);
    assert.equal(r.bytesBE, '12 34 56 78'); assert.equal(r.bytesLE, '78 56 34 12'); assert.equal(r.swappedHex, '78563412');
    assert.equal(N.analyze(0x3f800000n, 32).float, 1);
    assert.deepEqual(N.analyze(0b1011n, 8).bitsSet, [0, 1, 3]);
    assert.equal(N.analyze(0n, 16).popcount, 0);
    assert.equal(N.analyze(0x0fn, 8).onesComplement, 'F0');
    assert.equal(N.fromBits([0, 1, 3]), 11n);
    assert.equal(N.floatBits(-2.5, 32).hex, 'C0200000');
    assert.equal(N.floatBits(0.1, 64).hex, '3FB999999999999A');
  });
});

test.describe('hash', () => {
  const algos = [['SHA-256', 'sha256'], ['SHA-512', 'sha512'], ['SHA-384', 'sha384'], ['SHA-1', 'sha1'], ['MD5', 'md5']];
  test('既知ベクトル', () => {
    assert.equal(H.digestHex('SHA-256', ''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    assert.equal(H.digestHex('SHA-256', 'abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.equal(H.digestHex('SHA-512', 'abc'), 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f');
  });
  test('境界長（55/56/64/111/112/128 バイト）と絵文字で Node crypto と一致', () => {
    for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 111, 112, 113, 127, 128, 129, 1000]) {
      const b = crypto.randomBytes(n);
      for (const [a, na] of algos) assert.equal(H.digestHex(a, b), crypto.createHash(na).update(b).digest('hex'), `${a} n=${n}`);
    }
    for (const [a, na] of algos) assert.equal(H.digestHex(a, '日本語😀'), crypto.createHash(na).update('日本語😀').digest('hex'));
  });
  test('インクリメンタル更新（任意分割）', () => {
    const b = crypto.randomBytes(10007);
    for (const [a, na] of algos) {
      const h = H.createHash(a);
      for (let i = 0; i < b.length;) { const k = 1 + Math.floor(Math.random() * 300); h.update(b.subarray(i, i + k)); i += k; }
      assert.equal(H.toHex(h.digest()), crypto.createHash(na).update(b).digest('hex'), a);
    }
  });
  test('巨大データ (8MB)', () => {
    const b = crypto.randomBytes(8 * 1024 * 1024);
    assert.equal(H.digestHex('SHA-256', b), crypto.createHash('sha256').update(b).digest('hex'));
    const zlib = require('zlib');
    if (zlib.crc32) assert.equal(H.crc32(b), zlib.crc32(b));
  });
  test('HMAC（長い鍵・空鍵）', () => {
    for (const key of ['', 'k', 'x'.repeat(200)]) for (const [a, na] of [['SHA-256', 'sha256'], ['SHA-512', 'sha512']]) {
      assert.equal(H.toHex(H.hmac(a, key, 'message')), crypto.createHmac(na, key).update('message').digest('hex'));
    }
  });
  test('digest 後の update は例外', () => {
    const h = H.createHash('SHA-256'); h.digest();
    assert.throws(() => h.update('x'));
    assert.throws(() => H.createHash('SHA-3'), /未対応/);
  });
  test('CRC チェック値 ("123456789")', () => {
    assert.equal(H.crc32('123456789'), 0xcbf43926);
    assert.equal(new H.Crc(H.CRC32C).update('123456789').value(), 0xe3069283);
    const expect = { 'CRC-16/ARC': 0xbb3d, 'CRC-16/MODBUS': 0x4b37, 'CRC-16/CCITT-FALSE': 0x29b1, 'CRC-16/XMODEM': 0x31c3, 'CRC-16/KERMIT': 0x2189, 'CRC-16/X-25': 0x906e, 'CRC-16/USB': 0xb4c8 };
    for (const [k, v] of Object.entries(expect)) assert.equal(H.crc16('123456789', k), v, k);
    assert.equal(H.crc32(''), 0);
    assert.throws(() => H.crc16('x', 'NOPE'));
  });
  test('CRC の分割更新', () => {
    const b = crypto.randomBytes(5000);
    const c = new H.Crc(H.CRC32);
    for (let i = 0; i < b.length; i += 333) c.update(b.subarray(i, i + 333));
    assert.equal(c.value(), H.crc32(b));
  });
});

test.describe('ipv4', () => {
  test('/24 と /22', () => {
    const r = IP.calc('192.168.10.25/22');
    assert.equal(r.network, '192.168.8.0'); assert.equal(r.broadcast, '192.168.11.255');
    assert.equal(r.first, '192.168.8.1'); assert.equal(r.last, '192.168.11.254');
    assert.equal(r.usable, 1022); assert.equal(r.mask, '255.255.252.0'); assert.equal(r.wildcard, '0.0.3.255');
    assert.equal(r.scope, 'プライベート (RFC1918)');
  });
  test('境界: /0 /31 /32', () => {
    const a = IP.calc('0.0.0.0/0');
    assert.equal(a.total, 4294967296); assert.equal(a.usable, 4294967294); assert.equal(a.broadcast, '255.255.255.255');
    const b = IP.calc('10.0.0.1/31');
    assert.equal(b.usable, 2); assert.equal(b.first, '10.0.0.0'); assert.equal(b.last, '10.0.0.1');
    const c = IP.calc('8.8.8.8');
    assert.equal(c.prefix, 32); assert.equal(c.usable, 1); assert.equal(c.scope, 'グローバル');
    assert.equal(IP.calc('255.255.255.255/32').ipInt, 4294967295);
  });
  test('マスク表記入力', () => {
    assert.equal(IP.calc('10.1.2.3 255.255.0.0').cidr, '10.1.0.0/16');
    assert.equal(IP.calc('10.1.2.3/255.255.255.128').prefix, 25);
    assert.throws(() => IP.calc('10.0.0.1 255.0.255.0'), /連続していない/);
  });
  test('不正入力', () => {
    for (const bad of ['256.1.1.1', '1.2.3', '1.2.3.4/33', 'a.b.c.d', '01.2.3.4', '', '1.2.3.4/']) assert.throws(() => IP.calc(bad), bad);
  });
  test('包含判定・分割', () => {
    assert.equal(IP.contains('10.0.0.0/8', '10.255.1.1'), true);
    assert.equal(IP.contains('10.0.0.0/8', '11.0.0.1'), false);
    const s = IP.split('192.168.0.0/22', 24);
    assert.deepEqual(s.list, ['192.168.0.0/24', '192.168.1.0/24', '192.168.2.0/24', '192.168.3.0/24']);
    assert.equal(IP.split('10.0.0.0/8', 30).truncated, true);
    assert.throws(() => IP.split('10.0.0.0/24', 16));
  });
});

test.describe('hex (cycle 2)', () => {
  test('通常の Hex 列を xxd 形式と誤判定しない', () => {
    assert.deepEqual(Array.from(HX.parseHex('deadbeef 00 11 22')), [0xde, 0xad, 0xbe, 0xef, 0, 0x11, 0x22]);
    assert.deepEqual(Array.from(HX.parseHex('0000 1111')), [0, 0, 0x11, 0x11]);
  });
  test('xxd 形式（コロン・4 桁グループ）と hexdump -C 形式を読む', () => {
    const xxd = '00000000: 4865 6c6c 6f2c 2057 6f72 6c64 210a      Hello, World!.';
    assert.equal(Buffer.from(HX.parseHex(xxd)).toString(), 'Hello, World!\n');
    const hd = HX.dump(Buffer.from('0123456789abcdefXYZ')).text;
    assert.equal(Buffer.from(HX.parseHex(hd)).toString(), '0123456789abcdefXYZ');
  });
});
