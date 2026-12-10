'use strict';
// Cron 式パーサ（5 フィールド / 6 フィールド秒付き / マクロ / L・#・? 拡張）＋日本語説明＋次回実行計算
const time = require('./time.js');

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DOWS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DOW_JA = ['日', '月', '火', '水', '木', '金', '土'];
const MACROS = {
  '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *',
};

const SPECS = {
  sec: { min: 0, max: 59, label: '秒' },
  min: { min: 0, max: 59, label: '分' },
  hour: { min: 0, max: 23, label: '時' },
  dom: { min: 1, max: 31, label: '日' },
  mon: { min: 1, max: 12, label: '月', names: MONTHS },
  dow: { min: 0, max: 7, label: '曜日', names: DOWS },
};

function toNum(tok, spec, fname) {
  if (/^\d+$/.test(tok)) return Number(tok);
  if (spec.names) {
    const i = spec.names.indexOf(tok.toUpperCase());
    if (i >= 0) return spec.names === MONTHS ? i + 1 : i;
  }
  throw new Error(`${fname}フィールドに不正な値 "${tok}"`);
}

/** 1 フィールドを解析 → { any, values:Set, parts:[{type,...}], last, nth, lastDow } */
function parseField(src, key) {
  const spec = SPECS[key];
  const fname = spec.label;
  const out = { src, starStart: src[0] === '*', any: false, values: new Set(), parts: [], lastDay: false, nth: [], lastDow: [], weekday: null };
  if (src === '*' || (src === '?' && (key === 'dom' || key === 'dow'))) {
    out.any = true;
    for (let v = spec.min; v <= spec.max; v++) out.values.add(key === 'dow' && v === 7 ? 0 : v);
    out.parts.push({ type: 'any' });
    return out;
  }
  if (src === '?') throw new Error(`"?" は日・曜日フィールドでのみ使えます`);
  for (const item of src.split(',')) {
    if (item === '') throw new Error(`${fname}フィールドに空の要素があります`);
    if (key === 'dom' && item === 'L') { out.lastDay = true; out.parts.push({ type: 'last' }); continue; }
    if (key === 'dom' && /^\d+W$/.test(item)) { out.weekday = Number(item.slice(0, -1)); if (out.weekday < 1 || out.weekday > 31) throw new Error('W の日付が範囲外です'); out.parts.push({ type: 'weekday', v: out.weekday }); continue; }
    if (key === 'dow' && /^[0-7A-Za-z]+L$/.test(item)) { const d = toNum(item.slice(0, -1), spec, fname) % 7; out.lastDow.push(d); out.parts.push({ type: 'lastDow', v: d }); continue; }
    if (key === 'dow' && /^[0-7A-Za-z]+#[1-5]$/.test(item)) {
      const [d, n] = item.split('#'); const dv = toNum(d, spec, fname) % 7;
      out.nth.push([dv, Number(n)]); out.parts.push({ type: 'nth', v: dv, n: Number(n) }); continue;
    }
    const m = /^([^/]+?)(?:\/(\d+))?$/.exec(item);
    if (!m) throw new Error(`${fname}フィールドの書式が不正です: "${item}"`);
    let [, range, step] = m;
    let lo, hi;
    if (range === '*') { lo = spec.min; hi = spec.max; if (key === 'dow') hi = 6; }
    else if (range.includes('-')) {
      const [a, b] = range.split('-');
      if (a === undefined || b === undefined || a === '' || b === '') throw new Error(`${fname}フィールドの範囲が不正です: "${range}"`);
      lo = toNum(a, spec, fname); hi = toNum(b, spec, fname);
      if (lo > hi) throw new Error(`${fname}フィールドの範囲が逆順です: "${range}"`);
    } else { lo = toNum(range, spec, fname); hi = step ? spec.max : lo; if (key === 'dow' && step) { hi = 6; if (lo === 7) lo = 0; } }
    if (lo < spec.min || hi > spec.max) throw new Error(`${fname}フィールドの値 ${lo < spec.min ? lo : hi} は範囲外です（${spec.min}〜${spec.max}）`);
    const st = step === undefined ? 1 : Number(step);
    if (st === 0) throw new Error(`${fname}フィールドのステップに 0 は使えません`);
    if (st > spec.max - spec.min + 1 && !(st <= spec.max)) throw new Error(`${fname}フィールドのステップが大きすぎます`);
    for (let v = lo; v <= hi; v += st) out.values.add(key === 'dow' && v === 7 ? 0 : v);
    out.parts.push({ type: step ? 'step' : (lo === hi ? 'single' : 'range'), lo, hi, step: st, star: range === '*', hiExplicit: range.includes('-') });
  }
  return out;
}

/**
 * @returns {{fields:object, hasSeconds:boolean, expr:string}}
 */
function parse(expr) {
  let e = String(expr).trim().replace(/\s+/g, ' ');
  if (e === '') throw new Error('Cron 式が空です');
  if (e.toLowerCase() === '@reboot') throw new Error('@reboot は起動時実行のため次回実行日時を計算できません');
  if (e.startsWith('@')) {
    const mac = MACROS[e.toLowerCase()];
    if (!mac) throw new Error(`未知のマクロ: ${e}`);
    e = mac;
  }
  const parts = e.split(' ');
  if (parts.length === 7) throw new Error('7 フィールド（年付き Quartz 形式）には対応していません。年フィールドを除いてください');
  if (parts.length !== 5 && parts.length !== 6) throw new Error(`フィールド数が不正です（${parts.length} 個）。「分 時 日 月 曜日」の 5 個、または先頭に秒を加えた 6 個を指定してください`);
  const hasSeconds = parts.length === 6;
  let [s, mi, h, dom, mon, dow] = hasSeconds ? parts : ['0', ...parts];
  // Quartz 形式（6 フィールドで ? を含む）は曜日が 1=日〜7=土 なので 0=日 に読み替える
  const quartz = hasSeconds && (dom === '?' || dow === '?');
  if (quartz && dow !== '?' && dow !== '*') {
    const conv = (x) => { const n = Number(x); if (n < 1 || n > 7) throw new Error(`Quartz 形式の曜日は 1〜7 です（1=日）: ${x}`); return String(n - 1); };
    dow = dow.split(',').map((item) => {
      if (item === 'L') return '6'; // Quartz の曜日 L 単独 = 土曜日
      // "/" の後（ステップ）と "#" の後（第 n 週）は数値を変換しない。範囲の両端は数字・名前の混在可
      const [head, ...rest] = item.split(/(?=[/#])/);
      return head.replace(/^(\w+?)(L?)$|^(\w+)-(\w+)$/, (m0, a, l, b, c) => {
        if (a !== undefined) return (/^\d+$/.test(a) ? conv(a) : a) + l;
        return (/^\d+$/.test(b) ? conv(b) : b) + '-' + (/^\d+$/.test(c) ? conv(c) : c);
      }) + rest.join('');
    }).join(',');
  }
  const fields = {
    sec: parseField(s, 'sec'), min: parseField(mi, 'min'), hour: parseField(h, 'hour'),
    dom: parseField(dom, 'dom'), mon: parseField(mon, 'mon'), dow: parseField(dow, 'dow'),
  };
  return { fields, hasSeconds, quartz, expr: e, vixieOr: !fields.dom.any && !fields.dow.any && !fields.dom.starStart && !fields.dow.starStart };
}

function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

function domMatches(f, y, m, d) {
  if (f.dom.values.has(d)) return true;
  if (f.dom.lastDay && d === daysInMonth(y, m)) return true;
  if (f.dom.weekday !== null) {
    // 指定日に最も近い平日（月を跨がない）
    const dim = daysInMonth(y, m);
    let t = Math.min(f.dom.weekday, dim);
    const dw = new Date(Date.UTC(y, m - 1, t)).getUTCDay();
    if (dw === 6) t = t === 1 ? 3 : t - 1; else if (dw === 0) t = t === dim ? t - 2 : t + 1;
    if (t === d) return true;
  }
  return false;
}
function dowMatches(f, y, m, d) {
  const dw = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (f.dow.values.has(dw)) return true;
  for (const [x, n] of f.dow.nth) if (x === dw && Math.ceil(d / 7) === n) return true;
  for (const x of f.dow.lastDow) if (x === dw && d + 7 > daysInMonth(y, m)) return true;
  return false;
}
function dayMatches(f, y, m, d) {
  if (!f.mon.values.has(m)) return false;
  const domR = !f.dom.any, dowR = !f.dow.any;
  // Vixie cron: 両方が制限付き かつ どちらも * で始まらない場合のみ OR、それ以外は AND
  if (domR && dowR) return (!f.dom.starStart && !f.dow.starStart) ? (domMatches(f, y, m, d) || dowMatches(f, y, m, d)) : (domMatches(f, y, m, d) && dowMatches(f, y, m, d));
  if (domR) return domMatches(f, y, m, d);
  if (dowR) return dowMatches(f, y, m, d);
  return true;
}

/**
 * 次回実行日時（ms の配列）
 * @param {string} expr
 * @param {{from?:number, count?:number, tz?:'JST'|'UTC'|'local', maxYears?:number}} opt
 */
function nextRuns(expr, opt = {}) {
  const { fields: f } = parse(expr);
  const tz = opt.tz || 'JST';
  const count = opt.count || 10;
  const from = opt.from === undefined ? Date.now() : opt.from;
  const maxDays = (opt.maxYears || 400) * 366;
  const secs = [...f.sec.values].sort((a, b) => a - b);
  const mins = [...f.min.values].sort((a, b) => a - b);
  const hours = [...f.hour.values].sort((a, b) => a - b);
  const out = [];
  const start = time.fields(from, tz);
  let day = time.utcFull(start.y, start.mo - 1, start.d);
  for (let i = 0; i < maxDays && out.length < count; i++, day += 86400000) {
    const dd = new Date(day);
    const y = dd.getUTCFullYear(), m = dd.getUTCMonth() + 1, d = dd.getUTCDate();
    if (!dayMatches(f, y, m, d)) continue;
    for (const h of hours) {
      for (const mi of mins) {
        for (const s of secs) {
          const wall = time.utcFull(y, m - 1, d, h, mi, s);
          const off = time.tzOffset(tz, wall - time.tzOffset(tz, wall) * 60000);
          const ms = wall - off * 60000;
          if (ms <= from) continue;
          // DST で存在しない壁時計時刻（例: 2:30 が飛ぶ日）は実行されない
          const back = time.fields(ms, tz);
          if (back.h !== h || back.mi !== mi || back.d !== d) continue;
          if (out.length && out[out.length - 1] >= ms) continue;
          out.push(ms);
          if (out.length >= count) return out;
        }
      }
    }
  }
  return out;
}

// ---------- 日本語説明 ----------
function listJa(vals, fmt) {
  if (vals.length <= 1) return vals.map(fmt).join('');
  return vals.slice(0, -1).map(fmt).join('、') + 'と' + fmt(vals[vals.length - 1]);
}

function describeParts(field, unit, fmtV = (v) => `${v}${unit}`) {
  const texts = [];
  for (const p of field.parts) {
    if (p.type === 'any') return null;
    if (p.type === 'single') texts.push(fmtV(p.lo));
    else if (p.type === 'range') texts.push(`${fmtV(p.lo)}〜${fmtV(p.hi)}`);
    else if (p.type === 'step') {
      const u = unit === '時' ? '時間' : unit === '月' ? 'か月' : unit === '' ? '日' : unit;
      if (p.star) texts.push(`${p.step}${u}ごと`);
      else if (p.hiExplicit) texts.push(`${fmtV(p.lo)}〜${fmtV(p.hi)}の${p.step}${u}ごと`);
      else texts.push(`${fmtV(p.lo)}から${p.step}${u}ごと`);
    }
    else if (p.type === 'last') texts.push('末日');
    else if (p.type === 'weekday') texts.push(`${p.v}日に最も近い平日`);
    else if (p.type === 'nth') texts.push(`第${p.n}${DOW_JA[p.v]}曜日`);
    else if (p.type === 'lastDow') texts.push(`最終${DOW_JA[p.v]}曜日`);
  }
  return texts.length > 1 ? texts.slice(0, -1).join('、') + 'と' + texts[texts.length - 1] : texts[0];
}

function describe(expr) {
  const { fields: f, hasSeconds, vixieOr } = parse(expr);
  const pad = (n) => String(n).padStart(2, '0');
  const single = (fl) => fl.parts.length === 1 && fl.parts[0].type === 'single';
  // 時刻部
  let timeText;
  const secZero = single(f.sec) && f.sec.parts[0].lo === 0;
  if (single(f.hour) && single(f.min) && (secZero || single(f.sec))) {
    timeText = `${f.hour.parts[0].lo}:${pad(f.min.parts[0].lo)}${secZero ? '' : ':' + pad(f.sec.parts[0].lo)}`;
  } else {
    const secT = hasSeconds && !secZero ? describeParts(f.sec, '秒') : null;
    const minT = describeParts(f.min, '分');
    const hourT = describeParts(f.hour, '時');
    let t;
    if (hourT === null) {
      if (minT === null) t = '毎分';
      else if (/ごと$/.test(minT)) t = minT;
      else t = `毎時 ${minT}`;
    } else {
      const hourIsList = f.hour.parts.every((p) => p.type === 'single') && f.hour.parts.length > 1;
      if (minT !== null && single(f.min) && hourIsList) t = listJa([...f.hour.values].sort((a, b) => a - b), (h) => `${h}:${pad(f.min.parts[0].lo)}`);
      else t = `${hourT}の${minT === null ? '毎分' : minT}`;
    }
    if (hasSeconds && !secZero) {
      const sT = f.sec.any ? '毎秒' : secT;
      t = (minT === null && hourT === null) ? sT : `${t} ${sT}`;
    }
    timeText = t;
  }
  // 日付部
  const monT = describeParts(f.mon, '月');
  const domT = f.dom.any ? null : describeParts(f.dom, '日');
  const dowT = f.dow.any ? null : describeParts(f.dow, '', (v) => `${DOW_JA[v % 7]}曜日`).replace(/曜日〜/g, '曜日〜');
  let dayText;
  const monSingle = single(f.mon);
  if (domT && dowT) dayText = `${monT ? '' : '毎月'}${domT} ${vixieOr ? 'または' : 'かつ'} ${dowT}`;
  else if (domT) dayText = `${monT ? '' : '毎月'}${domT}`;
  else if (dowT) dayText = /第|最終/.test(dowT) ? `${monT ? '' : '毎月'}${dowT}` : `毎週${dowT}`;
  else dayText = monT ? '' : '毎日';
  let dayPart;
  if (monT && domT && !dowT && monSingle) dayPart = `${monT}${domT}`;
  else if (monT) dayPart = /ごと$/.test(monT) ? `${monT}、${dayText || '毎日'}` : `${monT}の${dayText || '毎日'}`;
  else dayPart = dayText;
  // 時・分が繰り返し指定なら「毎日」は冗長なので省く
  const hourRepeats = f.hour.any || f.hour.parts.some((p) => p.type === 'step');
  if (dayPart === '毎日' && hourRepeats) dayPart = '';
  return `${dayPart} ${timeText}`.replace(/\s+/g, ' ').trim();
}

module.exports = { parse, nextRuns, describe, MACROS };
