'use strict';
// 日時変換: Unix 秒/ミリ秒/マイクロ秒/ナノ秒 ⇔ ISO8601 ⇔ JST/UTC/ローカル

const WEEK_JA = ['日', '月', '火', '水', '木', '金', '土'];
const pad = (n, w = 2) => String(n).padStart(w, '0');

/** Date.UTC と同じだが 0〜99 年を 1900 年代に読み替えない */
function utcFull(y, mo, d = 1, h = 0, mi = 0, s = 0, ms = 0) {
  const dt = new Date(0);
  dt.setUTCFullYear(y, mo, d);
  dt.setUTCHours(h, mi, s, ms);
  return dt.getTime();
}

/** タイムゾーン名 → 指定時刻でのオフセット(分) */
function tzOffset(tz, ms) {
  if (tz === 'UTC') return 0;
  if (tz === 'JST') return 540;
  if (tz === 'local') return -new Date(ms).getTimezoneOffset();
  if (typeof tz === 'number') return tz;
  throw new Error(`未知のタイムゾーン: ${tz}`);
}

function offsetStr(min) {
  if (min === 0) return 'Z';
  const s = min < 0 ? '-' : '+'; const a = Math.abs(min);
  return `${s}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** ms を指定タイムゾーンの壁時計フィールドに分解 */
function fields(ms, tz) {
  const off = tzOffset(tz, ms);
  const d = new Date(ms + off * 60000);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), ms: d.getUTCMilliseconds(), dow: d.getUTCDay(), off };
}

function yearStr(y) { return y >= 0 && y <= 9999 ? pad(y, 4) : (y < 0 ? '-' : '+') + pad(Math.abs(y), 6); }

function formatISO(ms, tz = 'UTC', withMs = true) {
  const f = fields(ms, tz);
  return `${yearStr(f.y)}-${pad(f.mo)}-${pad(f.d)}T${pad(f.h)}:${pad(f.mi)}:${pad(f.s)}${withMs ? '.' + pad(f.ms, 3) : ''}${offsetStr(f.off)}`;
}

function formatJa(ms, tz = 'JST') {
  const f = fields(ms, tz);
  return `${f.y}年${f.mo}月${f.d}日(${WEEK_JA[f.dow]}) ${pad(f.h)}:${pad(f.mi)}:${pad(f.s)}`;
}

/** ISO 8601 週番号 */
function isoWeek(ms, tz) {
  const f = fields(ms, tz);
  const d = new Date(Date.UTC(f.y, f.mo - 1, f.d));
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return { year: d.getUTCFullYear(), week: 1 + Math.round(((d - firstThu) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7) };
}

function dayOfYear(ms, tz) {
  const f = fields(ms, tz);
  return Math.round((Date.UTC(f.y, f.mo - 1, f.d) - Date.UTC(f.y, 0, 1)) / 86400000) + 1;
}

function relative(ms, now) {
  const diff = Math.round((ms - now) / 1000);
  const a = Math.abs(diff);
  const units = [[31536000, '年'], [2592000, 'か月'], [86400, '日'], [3600, '時間'], [60, '分'], [1, '秒']];
  if (a < 1) return 'たった今';
  for (const [s, u] of units) if (a >= s) { const n = Math.floor(a / s); return diff < 0 ? `${n}${u}前` : `${n}${u}後`; }
  return '';
}

const UNIT_MS = { s: 1000, ms: 1, us: 0.001, ns: 0.000001 };

/** 数値の桁数からUnit推定 */
function guessUnit(absVal) {
  if (absVal < 1e11) return 's';
  if (absVal < 1e14) return 'ms';
  if (absVal < 1e17) return 'us';
  return 'ns';
}

/**
 * 入力を解析して ms を返す
 * @param {string} input
 * @param {{unit?:'auto'|'s'|'ms'|'us'|'ns', assumeTz?:'JST'|'UTC'|'local', now?:number}} opt
 * @returns {{ms:number, kind:string, unit?:string, subMs?:string}}
 */
function parse(input, opt = {}) {
  const s = String(input).trim();
  const assumeTz = opt.assumeTz || 'JST';
  if (s === '') throw new Error('入力が空です');
  if (/^(now|今|現在)$/i.test(s)) return { ms: opt.now === undefined ? Date.now() : opt.now, kind: '現在時刻' };
  // 数値（Unix 時刻）
  if (/^[-+]?\d+(\.\d+)?$/.test(s)) {
    const neg = s[0] === '-';
    const digits = s.replace(/^[-+]/, '');
    const [ip, fp = ''] = digits.split('.');
    const absApprox = Number(ip);
    const unit = !opt.unit || opt.unit === 'auto' ? guessUnit(absApprox) : opt.unit;
    // BigInt でナノ秒精度を保持
    const scaleNs = { s: 9, ms: 6, us: 3, ns: 0 }[unit];
    const frac = (fp + '0'.repeat(scaleNs)).slice(0, scaleNs);
    let ns = BigInt(ip) * (10n ** BigInt(scaleNs)) + BigInt(frac || '0');
    if (neg) ns = -ns;
    const msBig = ns / 1000000n; const rem = ns % 1000000n;
    const ms = Number(msBig) + (rem < 0n ? -1 : 0);
    const subNs = ((rem % 1000000n) + 1000000n) % 1000000n;
    if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) throw new Error('表現可能な日時の範囲外です（±1億日）');
    const res = { ms, kind: 'Unix時刻', unit, subMs: subNs.toString().padStart(6, '0') };
    // 8 桁 / 14 桁の数字はコンパクト日付表記（YYYYMMDD / YYYYMMDDhhmmss）の可能性もある
    const cm = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2}))?$/.exec(s);
    if (cm && (s.length === 8 || s.length === 14)) {
      try {
        const alt = parse(`${cm[1]}-${cm[2]}-${cm[3]}${cm[4] ? `T${cm[4]}:${cm[5]}:${cm[6]}` : ''}`, { assumeTz });
        const yy = Number(cm[1]);
        if (yy >= 1900 && yy <= 2200) res.alt = { ms: alt.ms, kind: `${s.length === 8 ? 'YYYYMMDD' : 'YYYYMMDDhhmmss'}（${assumeTz === 'local' ? 'ローカル' : assumeTz}）` };
      } catch (_) { /* 日付として不正なら別解釈なし */ }
    }
    return res;
  }
  // ISO 8601 基本形式 20240101T000000Z / 20240101T0000+0900（AWS 署名・iCalendar など）
  const bm = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(?:[.,](\d{1,9}))?(Z|[+-]\d{2}(?:\d{2})?)?$/i.exec(s);
  if (bm) {
    const iso = `${bm[1]}-${bm[2]}-${bm[3]}T${bm[4]}:${bm[5]}:${bm[6] || '00'}${bm[7] ? '.' + bm[7] : ''}${bm[8] ? (/^z$/i.test(bm[8]) ? 'Z' : bm[8].slice(0, 3) + ':' + (bm[8].slice(3) || '00')) : ''}`;
    return Object.assign(parse(iso, opt), { kind: 'ISO 8601 基本形式' });
  }
  // 和文表記 2024年1月1日 9時30分 / 2024年1月1日 9:30 → ISO 風に正規化
  const jm = /^(\d{1,4})年(\d{1,2})月(\d{1,2})日(?:\s*[(（][日月火水木金土][)）])?(?:\s*(\d{1,2})(?:時|:)(\d{1,2})?(?:分|:)?(?:(\d{1,2})秒?)?)?$/.exec(s);
  if (jm) {
    const iso = `${jm[1].padStart(4, '0')}-${jm[2]}-${jm[3]}${jm[4] !== undefined ? ` ${jm[4]}:${(jm[5] || '0').padStart(2, '0')}:${(jm[6] || '0').padStart(2, '0')}` : ''}`;
    return Object.assign(parse(iso, opt), { kind: `和文の日時（${assumeTz === 'local' ? 'ローカル' : assumeTz}として解釈）` });
  }
  // 日付のみ / 日付+時刻（タイムゾーン指定なし）→ assumeTz で解釈
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?|UTC|GMT|JST)?$/i.exec(s);
  if (m) {
    const [, Y, Mo, D, h = '0', mi = '0', sec = '0', frac = '0', tzs] = m;
    const yy = Number(Y), mo = Number(Mo), dd = Number(D), hh = Number(h), mm = Number(mi), ss = Number(sec);
    if (mo < 1 || mo > 12 || dd < 1 || dd > 31 || hh > 24 || mm > 59 || ss > 60 || (hh === 24 && (mm > 0 || ss > 0 || Number(frac) > 0))) throw new Error('日付・時刻の値が範囲外です（時 0〜23 / 分 0〜59 / 秒 0〜60。24 時は 24:00:00 のみ）');
    const fracMs = Number((frac + '000').slice(0, 3));
    const utc = utcFull(yy, mo - 1, dd, hh, mm, Math.min(ss, 59), fracMs);
    if (new Date(utcFull(yy, mo - 1, dd)).getUTCDate() !== dd) throw new Error(`存在しない日付です: ${Y}-${Mo}-${D}`);
    let off;
    if (!tzs) off = tzOffset(assumeTz, utc - tzOffset(assumeTz === 'local' ? 'local' : assumeTz, utc) * 60000);
    else if (/^(Z|UTC|GMT)$/i.test(tzs)) off = 0;
    else if (/^JST$/i.test(tzs)) off = 540;
    else {
      const t = tzs.replace(':', '');
      const oh = Number(t.slice(1, 3)), om = Number(t.slice(3, 5) || 0);
      if (oh > 18 || om > 59 || (oh === 18 && om > 0)) throw new Error(`UTC オフセット ${tzs} は範囲外です（±18:00 まで）`);
      off = (t[0] === '-' ? -1 : 1) * (oh * 60 + om);
    }
    const subMs = (frac + '000000000').slice(3, 9);
    if (!tzs && assumeTz === 'local') {
      const back = fields(utc - off * 60000, 'local');
      if (back.h !== hh % 24 || back.mi !== mm) return { ms: utc - off * 60000, subMs, kind: `日時（ローカル）※ ${pad(hh)}:${pad(mm)} は夏時間の切替で存在しない時刻のため ${pad(back.h)}:${pad(back.mi)} になります` };
    }
    if (ss === 60) return { ms: utc - off * 60000, subMs, kind: `${tzs ? 'ISO 8601' : '日時'}（うるう秒 :60 は :59 として扱いました）` };
    return { ms: utc - off * 60000, kind: tzs ? 'ISO 8601' : `日時（${assumeTz === 'local' ? 'ローカル' : assumeTz}として解釈）`, subMs };
  }
  // 時刻のみ "HH:mm(:ss)" → 今日
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (m) {
    if (Number(m[1]) > 23 || Number(m[2]) > 59 || Number(m[3] || 0) > 59) throw new Error('時刻の値が範囲外です（00:00〜23:59:59）');
    const now = opt.now === undefined ? Date.now() : opt.now;
    const f = fields(now, assumeTz);
    const utc = utcFull(f.y, f.mo - 1, f.d, Number(m[1]), Number(m[2]), Number(m[3] || 0));
    return { ms: utc - f.off * 60000, kind: `今日の時刻（${assumeTz}）` };
  }
  // RFC 2822 / HTTP-date（タイムゾーン必須の厳密な形のみ。曖昧な入力を黙って受理しない）
  if (/^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),\s*)?\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\s+\d{2}:\d{2}(?::\d{2})?\s+(?:GMT|UTC|UT|Z|[+-]\d{4}|[ECMP][SD]T)$/i.test(s)) {
    const rm = /^(?:(\w{3}),\s*)?(\d{1,2})\s+(\w{3})\s+(\d{4})/i.exec(s);
    const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const mi = MON.indexOf(rm[3].toLowerCase());
    if (new Date(utcFull(Number(rm[4]), mi, Number(rm[2]))).getUTCDate() !== Number(rm[2])) throw new Error(`存在しない日付です: ${rm[2]} ${rm[3]} ${rm[4]}`);
    const p = Date.parse(s);
    if (!Number.isNaN(p)) {
      const res = { ms: p, kind: 'RFC 2822' };
      if (rm[1]) {
        const want = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(rm[1].toLowerCase());
        if (want >= 0 && new Date(utcFull(Number(rm[4]), mi, Number(rm[2]))).getUTCDay() !== want) res.kind = 'RFC 2822（※ 曜日が日付と一致しません）';
      }
      return res;
    }
  }
  throw new Error('日時として解釈できません（Unix 時刻・ISO 8601・YYYY-MM-DD HH:mm:ss などを入力してください）');
}

/** 主要な表現を一覧化 */
function describe(ms, opt = {}) {
  const now = opt.now === undefined ? Date.now() : opt.now;
  const subMs = opt.subMs || '000000';
  const sec = Math.floor(ms / 1000);
  const msBig = BigInt(ms);
  const usStr = (msBig * 1000n + BigInt(subMs.slice(0, 3))).toString();
  const nsStr = (msBig * 1000000n + BigInt(subMs)).toString();
  const w = isoWeek(ms, 'JST');
  return {
    unixSec: String(sec), unixMs: String(ms), unixUs: usStr, unixNs: nsStr,
    isoUTC: formatISO(ms, 'UTC'), isoJST: formatISO(ms, 'JST'), isoLocal: formatISO(ms, 'local'),
    jaJST: formatJa(ms, 'JST'), jaUTC: formatJa(ms, 'UTC'),
    rfc2822: new Date(ms).toUTCString(),
    relative: relative(ms, now),
    isoWeek: `${w.year}-W${pad(w.week)}`, dayOfYear: dayOfYear(ms, 'JST'),
    localOffset: offsetStr(tzOffset('local', ms)),
  };
}

module.exports = { utcFull, parse, describe, formatISO, formatJa, fields, tzOffset, offsetStr, relative, isoWeek, guessUnit, UNIT_MS };
