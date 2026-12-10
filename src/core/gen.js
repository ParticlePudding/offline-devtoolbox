'use strict';
// UUID v4 / v7 生成・解析、安全なパスワード生成（暗号論的乱数＋棄却サンプリング）

function getCrypto() {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) return globalThis.crypto;
  throw new Error('暗号論的乱数 (crypto.getRandomValues) が利用できません');
}
function randomBytes(n) {
  const b = new Uint8Array(n);
  const c = getCrypto();
  for (let i = 0; i < n; i += 65536) c.getRandomValues(b.subarray(i, Math.min(n, i + 65536)));
  return b;
}

function fmtUUID(b) {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function uuidv4(rnd = randomBytes) {
  const b = rnd(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return fmtUUID(b);
}

// v7: 48bit Unix ms + 12bit rand_a（同一 ms 内は単調増加カウンタとして使用） + 62bit rand_b
let lastMs = -1, lastSeq = 0;
function uuidv7(nowMs, rnd = randomBytes) {
  let ms = nowMs === undefined ? Date.now() : nowMs;
  const b = rnd(16);
  let seq;
  if (ms <= lastMs) { // 同一/巻き戻り時刻: カウンタをインクリメントし単調性を保証
    ms = lastMs; seq = lastSeq + 1;
    if (seq > 0xfff) { ms = lastMs + 1; seq = ((b[6] & 0x0f) << 8 | b[7]) & 0x7ff; }
  } else seq = ((b[6] & 0x0f) << 8 | b[7]) & 0x7ff; // 上位1bitを0にして桁あふれ余地を確保
  lastMs = ms; lastSeq = seq;
  const msHi = Math.floor(ms / 0x100000000), msLo = ms >>> 0;
  b[0] = (msHi >>> 8) & 0xff; b[1] = msHi & 0xff;
  b[2] = msLo >>> 24; b[3] = (msLo >>> 16) & 0xff; b[4] = (msLo >>> 8) & 0xff; b[5] = msLo & 0xff;
  b[6] = 0x70 | (seq >>> 8); b[7] = seq & 0xff;
  b[8] = (b[8] & 0x3f) | 0x80;
  return fmtUUID(b);
}
function _resetV7() { lastMs = -1; lastSeq = 0; }

const NIL = '00000000-0000-0000-0000-000000000000';
const MAX = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

/** UUID 解析（{} や urn:uuid: 付き、ハイフンなし 32 桁も許容） */
function parseUUID(input) {
  let s = String(input).trim().toLowerCase().replace(/^urn:uuid:/, '').replace(/^\{|\}$/g, '');
  if (/^[0-9a-f]{32}$/.test(s)) s = `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)) throw new Error('UUID の形式ではありません');
  if (s === NIL) return { uuid: s, version: 0, variant: 'NIL', note: 'Nil UUID' };
  if (s === MAX) return { uuid: s, version: 15, variant: 'MAX', note: 'Max UUID' };
  const version = parseInt(s[14], 16);
  const vbits = parseInt(s[19], 16);
  const variant = vbits < 8 ? 'NCS (予約)' : vbits < 12 ? 'RFC 9562' : vbits < 14 ? 'Microsoft (予約)' : '将来用 (予約)';
  const res = { uuid: s, version, variant };
  const hex = s.replace(/-/g, '');
  if (version === 7) {
    res.timestampMs = parseInt(hex.slice(0, 12), 16);
    res.time = new Date(res.timestampMs).toISOString();
  } else if (version === 1 || version === 6) {
    // 100ns 単位、1582-10-15 起点
    const t = version === 1 ? hex.slice(13, 16) + hex.slice(8, 12) + hex.slice(0, 8) : hex.slice(0, 12) + hex.slice(13, 16);
    const ticks = BigInt('0x' + t);
    const ms = Number((ticks - 122192928000000000n) / 10000n);
    res.timestampMs = ms; res.time = new Date(ms).toISOString();
  }
  return res;
}

// ---------- パスワード ----------
const SETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~',
};
const AMBIGUOUS = 'Il1O0o|`\'"';

/** [0, n) の一様乱数（棄却サンプリングでバイアスなし） */
function randInt(n, rnd = randomBytes) {
  if (n <= 0 || n > 0x100000000) throw new RangeError('n の範囲外');
  if (n === 1) return 0;
  const limit = 0x100000000 - (0x100000000 % n);
  for (;;) {
    const b = rnd(4);
    const v = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
    if (v < limit) return v % n;
  }
}

/**
 * @param {{length?:number, upper?:boolean, lower?:boolean, digits?:boolean, symbols?:boolean, excludeAmbiguous?:boolean, custom?:string, exclude?:string, requireEach?:boolean}} opt
 */
function password(opt = {}, rnd = randomBytes) {
  const length = opt.length === undefined ? 20 : opt.length;
  if (!Number.isInteger(length) || length < 1 || length > 4096) throw new Error('長さは 1〜4096 で指定してください');
  const excl = new Set([...(opt.excludeAmbiguous ? AMBIGUOUS : ''), ...(opt.exclude || '')]);
  const groups = [];
  for (const k of ['upper', 'lower', 'digits', 'symbols']) {
    if (opt[k] === false) continue;
    if (opt[k] === undefined && k === 'symbols' && opt.symbols === undefined) { /* 既定 true */ }
    const chars = [...SETS[k]].filter((c) => !excl.has(c));
    if (chars.length) groups.push(chars);
  }
  if (opt.custom) {
    const chars = [...new Set([...opt.custom])].filter((c) => !excl.has(c));
    if (chars.length) groups.push(chars);
  }
  if (!groups.length) throw new Error('使用する文字種を1つ以上選んでください');
  const pool = [...new Set(groups.flat())];
  const requireEach = opt.requireEach !== false && length >= groups.length;
  const out = [];
  if (requireEach) for (const g of groups) out.push(g[randInt(g.length, rnd)]);
  while (out.length < length) out.push(pool[randInt(pool.length, rnd)]);
  for (let i = out.length - 1; i > 0; i--) { const j = randInt(i + 1, rnd); [out[i], out[j]] = [out[j], out[i]]; }
  const entropy = length * Math.log2(pool.length);
  return { password: out.join(''), poolSize: pool.length, entropy: Math.round(entropy * 10) / 10, strength: strengthLabel(entropy) };
}

function strengthLabel(bits) {
  if (bits < 40) return '非常に弱い';
  if (bits < 60) return '弱い';
  if (bits < 80) return '普通';
  if (bits < 100) return '強い';
  return '非常に強い';
}

module.exports = { randomBytes, uuidv4, uuidv7, _resetV7, parseUUID, password, randInt, strengthLabel, SETS, AMBIGUOUS };
