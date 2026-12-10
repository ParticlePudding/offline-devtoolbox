'use strict';
// IPv4 / CIDR サブネット計算

function parseIP(s) {
  const t = String(s).trim();
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(t);
  if (!m) throw new Error(`IPv4 アドレスの形式が不正です: "${t}"`);
  let v = 0;
  for (let i = 1; i <= 4; i++) {
    if (m[i].length > 1 && m[i][0] === '0') throw new Error(`先頭ゼロのオクテットは曖昧なため使用できません: "${m[i]}"`);
    const n = Number(m[i]);
    if (n > 255) throw new Error(`オクテットが 255 を超えています: ${n}`);
    v = v * 256 + n;
  }
  return v >>> 0;
}

function fmtIP(v) { return [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join('.'); }
function binIP(v) { return [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].map((o) => o.toString(2).padStart(8, '0')).join('.'); }
function maskFromPrefix(p) { return p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0; }

function prefixFromMask(maskStr) {
  const m = parseIP(maskStr);
  const inv = (~m) >>> 0;
  if ((inv & (inv + 1)) !== 0) throw new Error(`連続していないサブネットマスクです: ${maskStr}`);
  let p = 0; for (let i = 31; i >= 0; i--) { if ((m >>> i) & 1) p++; else break; }
  return p;
}

/**
 * "192.168.1.10/24" / "192.168.1.10 255.255.255.0" / "192.168.1.10"（/32扱い）を受け付ける
 */
function parseCIDR(input) {
  const s = String(input).trim();
  let ip, prefix;
  let m = /^([\d.]+)\s*\/\s*(\d{1,2})$/.exec(s);
  if (m) {
    ip = parseIP(m[1]); prefix = Number(m[2]);
    if (prefix > 32) throw new Error('プレフィックス長は 0〜32 です');
  } else if ((m = /^([\d.]+)\s*\/\s*([\d.]+)$/.exec(s)) || (m = /^([\d.]+)\s+([\d.]+)$/.exec(s))) {
    ip = parseIP(m[1]); prefix = prefixFromMask(m[2]);
  } else {
    ip = parseIP(s); prefix = 32;
  }
  return { ip, prefix };
}

function classify(ip) {
  const a = ip >>> 24, b = (ip >>> 16) & 255;
  const inR = (net, p) => ((ip & maskFromPrefix(p)) >>> 0) === parseIP(net);
  let cls = a < 128 ? 'A' : a < 192 ? 'B' : a < 224 ? 'C' : a < 240 ? 'D (マルチキャスト)' : 'E (予約)';
  let scope = 'グローバル';
  if (inR('10.0.0.0', 8) || inR('172.16.0.0', 12) || inR('192.168.0.0', 16)) scope = 'プライベート (RFC1918)';
  else if (inR('127.0.0.0', 8)) scope = 'ループバック';
  else if (inR('169.254.0.0', 16)) scope = 'リンクローカル';
  else if (inR('100.64.0.0', 10)) scope = 'CGNAT 共有 (RFC6598)';
  else if (inR('224.0.0.0', 4)) scope = 'マルチキャスト';
  else if (inR('0.0.0.0', 8)) scope = '"このネットワーク"';
  else if (inR('192.0.2.0', 24) || inR('198.51.100.0', 24) || inR('203.0.113.0', 24)) scope = 'ドキュメント用 (TEST-NET)';
  else if (inR('198.18.0.0', 15)) scope = 'ベンチマーク用';
  else if (inR('240.0.0.0', 4)) scope = '予約';
  void b;
  return { cls, scope };
}

function calc(input) {
  const { ip, prefix } = parseCIDR(input);
  const mask = maskFromPrefix(prefix);
  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const total = 2 ** (32 - prefix);
  let first, last, usable;
  if (prefix === 32) { first = last = network; usable = 1; }
  else if (prefix === 31) { first = network; last = broadcast; usable = 2; } // RFC 3021
  else { first = network + 1; last = broadcast - 1; usable = total - 2; }
  const c = classify(ip);
  return {
    input: String(input).trim(), ip: fmtIP(ip), prefix, cidr: `${fmtIP(network)}/${prefix}`,
    mask: fmtIP(mask), wildcard: fmtIP((~mask) >>> 0), network: fmtIP(network), broadcast: prefix >= 31 ? '—' : fmtIP(broadcast),
    first: fmtIP(first), last: fmtIP(last), total, usable,
    ipBin: binIP(ip), maskBin: binIP(mask), ipHex: '0x' + ip.toString(16).toUpperCase().padStart(8, '0'), ipInt: ip,
    cls: c.cls, scope: c.scope,
    ptr: fmtIP(ip).split('.').reverse().join('.') + '.in-addr.arpa',
  };
}

function contains(cidr, ipStr) {
  const { ip, prefix } = parseCIDR(cidr);
  const m = maskFromPrefix(prefix);
  return ((parseIP(ipStr) & m) >>> 0) === ((ip & m) >>> 0);
}

/** サブネット分割（最大 limit 件） */
function split(cidr, newPrefix, limit = 256) {
  const { ip, prefix } = parseCIDR(cidr);
  if (newPrefix < prefix || newPrefix > 32) throw new Error(`分割後のプレフィックスは /${prefix}〜/32 で指定してください`);
  const net = (ip & maskFromPrefix(prefix)) >>> 0;
  const count = 2 ** (newPrefix - prefix);
  const step = 2 ** (32 - newPrefix);
  const out = [];
  for (let i = 0; i < Math.min(count, limit); i++) out.push(`${fmtIP(net + i * step)}/${newPrefix}`);
  return { count, list: out, truncated: count > limit };
}

module.exports = { parseIP, fmtIP, parseCIDR, prefixFromMask, maskFromPrefix, calc, contains, split };
