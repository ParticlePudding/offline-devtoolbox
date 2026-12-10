'use strict';
// 純 JS ハッシュ: SHA-256 / SHA-512 / SHA-1 / MD5 / HMAC / CRC32 / CRC16(各種)
// すべて update()/digest() のインクリメンタル API を持ち、大きなファイルを分割処理できる。

function toBytes(x) {
  if (x instanceof Uint8Array) return x;
  if (typeof x === 'string') return new TextEncoder().encode(x);
  if (x instanceof ArrayBuffer) return new Uint8Array(x);
  if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  throw new TypeError('bytes/string が必要です');
}
function toHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return s;
}

/** ブロック型ハッシュの共通バッファ処理 */
class BlockHash {
  constructor(blockSize, lenBytes, bigEndian) {
    this.bs = blockSize; this.lenBytes = lenBytes; this.be = bigEndian;
    this.buf = new Uint8Array(blockSize); this.bufLen = 0; this.total = 0; this.done = false;
  }
  update(data) {
    if (this.done) throw new Error('digest 後に update はできません');
    const d = toBytes(data);
    let i = 0;
    this.total += d.length;
    if (this.bufLen) {
      const n = Math.min(this.bs - this.bufLen, d.length);
      this.buf.set(d.subarray(0, n), this.bufLen); this.bufLen += n; i = n;
      if (this.bufLen === this.bs) { this.block(this.buf, 0); this.bufLen = 0; }
    }
    for (; i + this.bs <= d.length; i += this.bs) this.block(d, i);
    if (i < d.length) { this.buf.set(d.subarray(i), 0); this.bufLen = d.length - i; }
    return this;
  }
  finishPad() {
    const bitsHi = Math.floor(this.total / 0x20000000); // total*8 の上位32bit
    const bitsLo = (this.total * 8) >>> 0;
    const padLen = ((this.bs - this.lenBytes - 1 - this.bufLen) % this.bs + this.bs) % this.bs;
    const pad = new Uint8Array(1 + padLen + this.lenBytes);
    pad[0] = 0x80;
    const L = pad.length;
    if (this.be) {
      pad[L - 1] = bitsLo & 0xff; pad[L - 2] = (bitsLo >>> 8) & 0xff; pad[L - 3] = (bitsLo >>> 16) & 0xff; pad[L - 4] = bitsLo >>> 24;
      pad[L - 5] = bitsHi & 0xff; pad[L - 6] = (bitsHi >>> 8) & 0xff; pad[L - 7] = (bitsHi >>> 16) & 0xff; pad[L - 8] = bitsHi >>> 24;
    } else {
      pad[L - 8] = bitsLo & 0xff; pad[L - 7] = (bitsLo >>> 8) & 0xff; pad[L - 6] = (bitsLo >>> 16) & 0xff; pad[L - 5] = bitsLo >>> 24;
      pad[L - 4] = bitsHi & 0xff; pad[L - 3] = (bitsHi >>> 8) & 0xff; pad[L - 2] = (bitsHi >>> 16) & 0xff; pad[L - 1] = bitsHi >>> 24;
    }
    const t = this.total;
    this.update(pad);
    this.total = t; this.done = true;
  }
}

// ---------- SHA-256 ----------
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);

class Sha256 extends BlockHash {
  constructor() {
    super(64, 8, true);
    this.h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    this.w = new Uint32Array(64);
  }
  block(d, o) {
    const w = this.w, h = this.h;
    for (let i = 0; i < 16; i++) w[i] = (d[o + i * 4] << 24) | (d[o + i * 4 + 1] << 16) | (d[o + i * 4 + 2] << 8) | d[o + i * 4 + 3];
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let A = h[0], B = h[1], C = h[2], D = h[3], E = h[4], F = h[5], G = h[6], H = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7));
      const ch = (E & F) ^ (~E & G);
      const t1 = (H + S1 + ch + K256[i] + w[i]) | 0;
      const S0 = ((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10));
      const maj = (A & B) ^ (A & C) ^ (B & C);
      const t2 = (S0 + maj) | 0;
      H = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0;
    }
    h[0] += A; h[1] += B; h[2] += C; h[3] += D; h[4] += E; h[5] += F; h[6] += G; h[7] += H;
  }
  digest() {
    this.finishPad();
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) { out[i * 4] = this.h[i] >>> 24; out[i * 4 + 1] = this.h[i] >>> 16; out[i * 4 + 2] = this.h[i] >>> 8; out[i * 4 + 3] = this.h[i]; }
    return out;
  }
}

// ---------- SHA-512 (32bit ペア演算) ----------
const K512 = new Uint32Array([
  0x428a2f98, 0xd728ae22, 0x71374491, 0x23ef65cd, 0xb5c0fbcf, 0xec4d3b2f, 0xe9b5dba5, 0x8189dbbc, 0x3956c25b, 0xf348b538, 0x59f111f1, 0xb605d019,
  0x923f82a4, 0xaf194f9b, 0xab1c5ed5, 0xda6d8118, 0xd807aa98, 0xa3030242, 0x12835b01, 0x45706fbe, 0x243185be, 0x4ee4b28c, 0x550c7dc3, 0xd5ffb4e2,
  0x72be5d74, 0xf27b896f, 0x80deb1fe, 0x3b1696b1, 0x9bdc06a7, 0x25c71235, 0xc19bf174, 0xcf692694, 0xe49b69c1, 0x9ef14ad2, 0xefbe4786, 0x384f25e3,
  0x0fc19dc6, 0x8b8cd5b5, 0x240ca1cc, 0x77ac9c65, 0x2de92c6f, 0x592b0275, 0x4a7484aa, 0x6ea6e483, 0x5cb0a9dc, 0xbd41fbd4, 0x76f988da, 0x831153b5,
  0x983e5152, 0xee66dfab, 0xa831c66d, 0x2db43210, 0xb00327c8, 0x98fb213f, 0xbf597fc7, 0xbeef0ee4, 0xc6e00bf3, 0x3da88fc2, 0xd5a79147, 0x930aa725,
  0x06ca6351, 0xe003826f, 0x14292967, 0x0a0e6e70, 0x27b70a85, 0x46d22ffc, 0x2e1b2138, 0x5c26c926, 0x4d2c6dfc, 0x5ac42aed, 0x53380d13, 0x9d95b3df,
  0x650a7354, 0x8baf63de, 0x766a0abb, 0x3c77b2a8, 0x81c2c92e, 0x47edaee6, 0x92722c85, 0x1482353b, 0xa2bfe8a1, 0x4cf10364, 0xa81a664b, 0xbc423001,
  0xc24b8b70, 0xd0f89791, 0xc76c51a3, 0x0654be30, 0xd192e819, 0xd6ef5218, 0xd6990624, 0x5565a910, 0xf40e3585, 0x5771202a, 0x106aa070, 0x32bbd1b8,
  0x19a4c116, 0xb8d2d0c8, 0x1e376c08, 0x5141ab53, 0x2748774c, 0xdf8eeb99, 0x34b0bcb5, 0xe19b48a8, 0x391c0cb3, 0xc5c95a63, 0x4ed8aa4a, 0xe3418acb,
  0x5b9cca4f, 0x7763e373, 0x682e6ff3, 0xd6b2b8a3, 0x748f82ee, 0x5defb2fc, 0x78a5636f, 0x43172f60, 0x84c87814, 0xa1f0ab72, 0x8cc70208, 0x1a6439ec,
  0x90befffa, 0x23631e28, 0xa4506ceb, 0xde82bde9, 0xbef9a3f7, 0xb2c67915, 0xc67178f2, 0xe372532b, 0xca273ece, 0xea26619c, 0xd186b8c7, 0x21c0c207,
  0xeada7dd6, 0xcde0eb1e, 0xf57d4f7f, 0xee6ed178, 0x06f067aa, 0x72176fba, 0x0a637dc5, 0xa2c898a6, 0x113f9804, 0xbef90dae, 0x1b710b35, 0x131c471b,
  0x28db77f5, 0x23047d84, 0x32caab7b, 0x40c72493, 0x3c9ebe0a, 0x15c9bebc, 0x431d67c4, 0x9c100d4c, 0x4cc5d4be, 0xcb3e42b6, 0x597f299c, 0xfc657e2a,
  0x5fcb6fab, 0x3ad6faec, 0x6c44198c, 0x4a475817]);

class Sha512 extends BlockHash {
  constructor(init) {
    super(128, 16, true);
    this.h = new Uint32Array(init || [0x6a09e667, 0xf3bcc908, 0xbb67ae85, 0x84caa73b, 0x3c6ef372, 0xfe94f82b, 0xa54ff53a, 0x5f1d36f1,
      0x510e527f, 0xade682d1, 0x9b05688c, 0x2b3e6c1f, 0x1f83d9ab, 0xfb41bd6b, 0x5be0cd19, 0x137e2179]);
    this.w = new Uint32Array(160);
    this.outLen = 64;
  }
  block(d, o) {
    const W = this.w, H = this.h;
    for (let i = 0; i < 32; i++) W[i] = (d[o + i * 4] << 24) | (d[o + i * 4 + 1] << 16) | (d[o + i * 4 + 2] << 8) | d[o + i * 4 + 3];
    for (let i = 16; i < 80; i++) {
      // s0 = rotr1 ^ rotr8 ^ shr7  of W[i-15]
      let xh = W[(i - 15) * 2], xl = W[(i - 15) * 2 + 1];
      const s0h = ((xh >>> 1) | (xl << 31)) ^ ((xh >>> 8) | (xl << 24)) ^ (xh >>> 7);
      const s0l = ((xl >>> 1) | (xh << 31)) ^ ((xl >>> 8) | (xh << 24)) ^ ((xl >>> 7) | (xh << 25));
      // s1 = rotr19 ^ rotr61 ^ shr6 of W[i-2]
      xh = W[(i - 2) * 2]; xl = W[(i - 2) * 2 + 1];
      const s1h = ((xh >>> 19) | (xl << 13)) ^ ((xl >>> 29) | (xh << 3)) ^ (xh >>> 6);
      const s1l = ((xl >>> 19) | (xh << 13)) ^ ((xh >>> 29) | (xl << 3)) ^ ((xl >>> 6) | (xh << 26));
      let lo = (s0l >>> 0) + (s1l >>> 0) + W[(i - 7) * 2 + 1] + W[(i - 16) * 2 + 1];
      let hi = s0h + s1h + W[(i - 7) * 2] + W[(i - 16) * 2] + Math.floor(lo / 0x100000000);
      W[i * 2] = hi; W[i * 2 + 1] = lo;
    }
    let ah = H[0], al = H[1], bh = H[2], bl = H[3], ch = H[4], cl = H[5], dh = H[6], dl = H[7];
    let eh = H[8], el = H[9], fh = H[10], fl = H[11], gh = H[12], gl = H[13], hh = H[14], hl = H[15];
    for (let i = 0; i < 80; i++) {
      // S1 = rotr14 ^ rotr18 ^ rotr41 (e)
      const S1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
      const S1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
      const chh = (eh & fh) ^ (~eh & gh), chl = (el & fl) ^ (~el & gl);
      let t1l = (hl >>> 0) + (S1l >>> 0) + (chl >>> 0) + K512[i * 2 + 1] + W[i * 2 + 1];
      let t1h = hh + S1h + chh + K512[i * 2] + W[i * 2] + Math.floor(t1l / 0x100000000);
      t1l >>>= 0; t1h >>>= 0;
      // S0 = rotr28 ^ rotr34 ^ rotr39 (a)
      const S0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
      const S0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
      const mjh = (ah & bh) ^ (ah & ch) ^ (bh & ch), mjl = (al & bl) ^ (al & cl) ^ (bl & cl);
      let t2l = (S0l >>> 0) + (mjl >>> 0);
      let t2h = S0h + mjh + Math.floor(t2l / 0x100000000);
      hh = gh; hl = gl; gh = fh; gl = fl; fh = eh; fl = el;
      let nl = (dl >>> 0) + t1l; eh = (dh + t1h + Math.floor(nl / 0x100000000)) >>> 0; el = nl >>> 0;
      dh = ch; dl = cl; ch = bh; cl = bl; bh = ah; bl = al;
      nl = t1l + (t2l >>> 0); ah = (t1h + t2h + Math.floor(nl / 0x100000000)) >>> 0; al = nl >>> 0;
    }
    const add = (k, h, l) => { const s = H[k + 1] + (l >>> 0); H[k] = H[k] + h + Math.floor(s / 0x100000000); H[k + 1] = s; };
    add(0, ah, al); add(2, bh, bl); add(4, ch, cl); add(6, dh, dl); add(8, eh, el); add(10, fh, fl); add(12, gh, gl); add(14, hh, hl);
  }
  digest() {
    this.finishPad();
    const out = new Uint8Array(64);
    for (let i = 0; i < 16; i++) { out[i * 4] = this.h[i] >>> 24; out[i * 4 + 1] = this.h[i] >>> 16; out[i * 4 + 2] = this.h[i] >>> 8; out[i * 4 + 3] = this.h[i]; }
    return out.subarray(0, this.outLen);
  }
}
class Sha384 extends Sha512 {
  constructor() {
    super([0xcbbb9d5d, 0xc1059ed8, 0x629a292a, 0x367cd507, 0x9159015a, 0x3070dd17, 0x152fecd8, 0xf70e5939,
      0x67332667, 0xffc00b31, 0x8eb44a87, 0x68581511, 0xdb0c2e0d, 0x64f98fa7, 0x47b5481d, 0xbefa4fa4]);
    this.outLen = 48;
  }
}

// ---------- SHA-1 ----------
class Sha1 extends BlockHash {
  constructor() { super(64, 8, true); this.h = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]); this.w = new Uint32Array(80); }
  block(d, o) {
    const w = this.w, h = this.h;
    for (let i = 0; i < 16; i++) w[i] = (d[o + i * 4] << 24) | (d[o + i * 4 + 1] << 16) | (d[o + i * 4 + 2] << 8) | d[o + i * 4 + 3];
    for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (x << 1) | (x >>> 31); }
    let a = h[0], b = h[1], c = h[2], dd = h[3], e = h[4];
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & dd); k = 0x5a827999; } else if (i < 40) { f = b ^ c ^ dd; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & dd) | (c & dd); k = 0x8f1bbcdc; } else { f = b ^ c ^ dd; k = 0xca62c1d6; }
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) | 0;
      e = dd; dd = c; c = (b << 30) | (b >>> 2); b = a; a = t;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += dd; h[4] += e;
  }
  digest() {
    this.finishPad();
    const out = new Uint8Array(20);
    for (let i = 0; i < 5; i++) { out[i * 4] = this.h[i] >>> 24; out[i * 4 + 1] = this.h[i] >>> 16; out[i * 4 + 2] = this.h[i] >>> 8; out[i * 4 + 3] = this.h[i]; }
    return out;
  }
}

// ---------- MD5 ----------
const MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const MD5_K = new Int32Array(64).map((_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) | 0);
class Md5 extends BlockHash {
  constructor() { super(64, 8, false); this.h = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]); this.m = new Int32Array(16); }
  block(d, o) {
    const m = this.m, h = this.h;
    for (let i = 0; i < 16; i++) m[i] = d[o + i * 4] | (d[o + i * 4 + 1] << 8) | (d[o + i * 4 + 2] << 16) | (d[o + i * 4 + 3] << 24);
    let a = h[0], b = h[1], c = h[2], dd = h[3];
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & dd); g = i; } else if (i < 32) { f = (dd & b) | (~dd & c); g = (5 * i + 1) & 15; }
      else if (i < 48) { f = b ^ c ^ dd; g = (3 * i + 5) & 15; } else { f = c ^ (b | ~dd); g = (7 * i) & 15; }
      const t = dd; dd = c; c = b;
      const x = (a + f + MD5_K[i] + m[g]) | 0;
      b = (b + ((x << MD5_S[i]) | (x >>> (32 - MD5_S[i])))) | 0; a = t;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + dd) | 0;
  }
  digest() {
    this.finishPad();
    const out = new Uint8Array(16);
    for (let i = 0; i < 4; i++) { out[i * 4] = this.h[i]; out[i * 4 + 1] = this.h[i] >>> 8; out[i * 4 + 2] = this.h[i] >>> 16; out[i * 4 + 3] = this.h[i] >>> 24; }
    return out;
  }
}

const ALGOS = { 'SHA-256': Sha256, 'SHA-512': Sha512, 'SHA-384': Sha384, 'SHA-1': Sha1, 'MD5': Md5 };

function createHash(name) {
  const C = ALGOS[name];
  if (!C) throw new Error(`未対応のアルゴリズム: ${name}`);
  return new C();
}
function digest(name, data) { return createHash(name).update(data).digest(); }
function digestHex(name, data) { return toHex(digest(name, data)); }

/** インクリメンタル HMAC: createHmac(name, key).update(...).digest() */
function createHmac(name, key) {
  const C = ALGOS[name];
  if (!C) throw new Error(`未対応のアルゴリズム: ${name}`);
  const bs = new C().bs;
  let k = toBytes(key);
  if (k.length > bs) k = digest(name, k);
  const kp = new Uint8Array(bs); kp.set(k);
  const inner = new C().update(kp.map((b) => b ^ 0x36));
  return {
    update(d) { inner.update(d); return this; },
    digest() { return new C().update(kp.map((b) => b ^ 0x5c)).update(inner.digest()).digest(); },
  };
}

function hmac(name, key, data) {
  const C = ALGOS[name];
  const bs = new C().bs;
  let k = toBytes(key);
  if (k.length > bs) k = digest(name, k);
  const kp = new Uint8Array(bs); kp.set(k);
  const ip = kp.map((b) => b ^ 0x36), op = kp.map((b) => b ^ 0x5c);
  const inner = new C().update(ip).update(toBytes(data)).digest();
  return new C().update(op).update(inner).digest();
}

// ---------- CRC ----------
function reflect(v, bits) { let r = 0; for (let i = 0; i < bits; i++) { r = (r << 1) | (v & 1); v >>>= 1; } return r >>> 0; }

const CRC16_PRESETS = {
  'CRC-16/ARC': { poly: 0x8005, init: 0x0000, refin: true, refout: true, xorout: 0x0000 },
  'CRC-16/MODBUS': { poly: 0x8005, init: 0xffff, refin: true, refout: true, xorout: 0x0000 },
  'CRC-16/CCITT-FALSE': { poly: 0x1021, init: 0xffff, refin: false, refout: false, xorout: 0x0000 },
  'CRC-16/XMODEM': { poly: 0x1021, init: 0x0000, refin: false, refout: false, xorout: 0x0000 },
  'CRC-16/KERMIT': { poly: 0x1021, init: 0x0000, refin: true, refout: true, xorout: 0x0000 },
  'CRC-16/X-25': { poly: 0x1021, init: 0xffff, refin: true, refout: true, xorout: 0xffff },
  'CRC-16/USB': { poly: 0x8005, init: 0xffff, refin: true, refout: true, xorout: 0xffff },
};

const crcTables = new Map();
function crcTable(width, poly, refin) {
  const key = `${width}:${poly}:${refin}`;
  if (crcTables.has(key)) return crcTables.get(key);
  const t = new Uint32Array(256);
  const top = 2 ** (width - 1);
  const mask = width === 32 ? 0xffffffff : (1 << width) - 1;
  for (let n = 0; n < 256; n++) {
    if (refin) {
      let c = n; const rp = reflect(poly, width);
      for (let k = 0; k < 8; k++) c = (c & 1) ? (c >>> 1) ^ rp : c >>> 1;
      t[n] = c >>> 0;
    } else {
      let c = (n << (width - 8)) >>> 0;
      for (let k = 0; k < 8; k++) c = (c & top) ? (((c * 2) ^ poly) & mask) >>> 0 : ((c * 2) & mask) >>> 0;
      t[n] = c >>> 0;
    }
  }
  crcTables.set(key, t);
  return t;
}

/** 汎用 CRC（width 8〜32、パラメータは Rocksoft モデル） */
class Crc {
  constructor(p) {
    this.p = p; this.w = p.width;
    this.mask = this.w === 32 ? 0xffffffff : (1 << this.w) - 1;
    this.t = crcTable(this.w, p.poly, p.refin);
    this.c = p.refin ? reflect(p.init, this.w) : p.init;
  }
  update(data) {
    const d = toBytes(data), t = this.t, w = this.w, mask = this.mask;
    let c = this.c;
    if (this.p.refin) for (let i = 0; i < d.length; i++) c = (t[(c ^ d[i]) & 0xff] ^ (c >>> 8)) >>> 0;
    else for (let i = 0; i < d.length; i++) c = (t[((c >>> (w - 8)) ^ d[i]) & 0xff] ^ ((c * 256) & mask)) >>> 0;
    this.c = c;
    return this;
  }
  value() {
    let c = this.c;
    if (this.p.refin !== this.p.refout) c = reflect(c, this.w);
    return ((c ^ this.p.xorout) & this.mask) >>> 0;
  }
  hex() { return this.value().toString(16).toUpperCase().padStart(this.w / 4, '0'); }
}

const CRC32 = { width: 32, poly: 0x04c11db7, init: 0xffffffff, refin: true, refout: true, xorout: 0xffffffff };
const CRC32C = { width: 32, poly: 0x1edc6f41, init: 0xffffffff, refin: true, refout: true, xorout: 0xffffffff };
function crc32(data) { return new Crc(CRC32).update(data).value(); }
function crc16(data, preset = 'CRC-16/ARC') {
  const p = CRC16_PRESETS[preset];
  if (!p) throw new Error(`未知のCRC16プリセット: ${preset}`);
  return new Crc(Object.assign({ width: 16 }, p)).update(data).value();
}

module.exports = { createHmac, toHex, toBytes, createHash, digest, digestHex, hmac, Crc, CRC32, CRC32C, CRC16_PRESETS, crc32, crc16, ALGOS };
