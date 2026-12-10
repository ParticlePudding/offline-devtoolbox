'use strict';
// JWT デコード・HMAC 署名検証（RS/ES は公開鍵が必要なため署名検証は対象外）
const enc = require('./encode.js');
const hash = require('./hash.js');
const json = require('./json.js');

const TIME_CLAIMS = ['exp', 'nbf', 'iat', 'auth_time'];
const HS = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' };

function b64urlJSON(part, label) {
  let bytes;
  try { bytes = enc.base64ToBytes(part); } catch (e) { throw new Error(`${label} の Base64URL が不正です: ${e.message}`); }
  let text;
  try { text = enc.utf8Decode(bytes, true); } catch (_) { throw new Error(`${label} が UTF-8 ではありません`); }
  const r = json.parse(text); // 64bit ID などの数値を丸めない
  if (!r.ok) throw new Error(`${label} が JSON ではありません: ${r.error.message}`);
  return { value: r.value, text };
}

/**
 * @param {string} token
 * @param {number} [nowSec] テスト用の現在時刻(秒)
 */
function decode(token, nowSec) {
  const t = String(token).trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
  if (t === '') throw new Error('トークンが空です');
  const parts = t.split('.');
  if (parts.length === 5) throw new Error('JWE（暗号化トークン）は復号できません（5 パート）');
  if (parts.length !== 3) throw new Error(`JWT は 3 パート（header.payload.signature）である必要があります（現在 ${parts.length} パート）`);
  const header = b64urlJSON(parts[0], 'ヘッダ');
  const payload = b64urlJSON(parts[1], 'ペイロード');
  const now = nowSec === undefined ? Math.floor(Date.now() / 1000) : nowSec;
  const claims = [];
  const p = payload.value;
  const warnings = [];
  if (p && typeof p === 'object') {
    for (const k of TIME_CLAIMS) {
      if (p[k] === undefined) continue;
      if (typeof p[k] !== 'number' || !Number.isFinite(p[k])) { warnings.push(`${k} が通常の数値ではありません`); continue; }
      const d = new Date(p[k] * 1000);
      claims.push({ name: k, value: p[k], iso: isNaN(d) ? '不正な日時' : d.toISOString(), delta: p[k] - now });
    }
    if (typeof p.exp === 'number' && p.exp < now) warnings.push(`有効期限切れ（${fmtDelta(now - p.exp)}前に失効）`);
    if (typeof p.nbf === 'number' && p.nbf > now) warnings.push(`まだ有効ではありません（${fmtDelta(p.nbf - now)}後に有効）`);
    if (typeof p.iat === 'number' && p.iat > now + 60) warnings.push('iat が未来の時刻です');
  }
  const h = header.value || {};
  if (h.alg === 'none') warnings.push('alg: none — 署名なしトークンです。受け入れてはいけません');
  if (parts[2] === '' && h.alg !== 'none') warnings.push('署名部が空です');
  return { header: h, payload: p, headerText: header.text, payloadText: payload.text, signature: parts[2], parts, claims, warnings, alg: h.alg };
}

function fmtDelta(sec) {
  const s = Math.abs(sec);
  if (s < 60) return `${s}秒`;
  if (s < 3600) return `${Math.floor(s / 60)}分`;
  if (s < 86400) return `${Math.floor(s / 3600)}時間${Math.floor((s % 3600) / 60)}分`;
  return `${Math.floor(s / 86400)}日${Math.floor((s % 86400) / 3600)}時間`;
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
}

/**
 * HMAC 署名検証
 * @param {string} token
 * @param {string|Uint8Array} secret
 * @param {{secretIsBase64?:boolean}} opt
 */
function verifyHMAC(token, secret, opt = {}) {
  const d = decode(token, 0);
  const algo = HS[d.alg];
  if (!algo) return { ok: false, supported: false, message: `${d.alg} の署名検証は未対応です（HS256/384/512 のみ）` };
  const key = opt.secretIsBase64 ? enc.base64ToBytes(secret) : enc.utf8Encode(String(secret));
  const mac = hash.hmac(algo, key, d.parts[0] + '.' + d.parts[1]);
  let sig;
  try { sig = enc.base64ToBytes(d.parts[2]); } catch (_) { return { ok: false, supported: true, message: '署名部の Base64URL が不正です' }; }
  const ok = constantTimeEqual(mac, sig);
  return { ok, supported: true, message: ok ? '署名は有効です' : '署名が一致しません' };
}

/** HS* で署名した JWT を生成（テスト用） */
function sign(payload, secret, alg = 'HS256', header = {}) {
  const algo = HS[alg];
  if (!algo) throw new Error(`未対応のアルゴリズム: ${alg}`);
  const h = enc.bytesToBase64(enc.utf8Encode(JSON.stringify(Object.assign({ alg, typ: 'JWT' }, header))), true, false);
  const p = enc.bytesToBase64(enc.utf8Encode(JSON.stringify(payload)), true, false);
  const mac = hash.hmac(algo, typeof secret === 'string' ? enc.utf8Encode(secret) : secret, h + '.' + p);
  return `${h}.${p}.${enc.bytesToBase64(mac, true, false)}`;
}

module.exports = { decode, verifyHMAC, sign, fmtDelta };
