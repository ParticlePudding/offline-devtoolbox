'use strict';
// 安全な DOM 生成ヘルパ。innerHTML は一切使わず、テキストは常に textContent で挿入する。

const BLOCKED_ATTR = /^on|^srcdoc$|^formaction$/i;

/**
 * h('div', {class:'x', on:{click:fn}, dataset:{id:1}, style:{width:'10px'}, text:'..'}, child, ...)
 * 子要素: Node / string / number / 配列 / null・false（無視）
 */
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
      else if (k === 'text') el.textContent = String(v);
      else if (k === 'on') for (const ev of Object.keys(v)) el.addEventListener(ev, v[ev]);
      else if (k === 'dataset') for (const d of Object.keys(v)) el.dataset[d] = v[d];
      else if (k === 'style') for (const s of Object.keys(v)) el.style.setProperty(s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), v[s]);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'readOnly' || k === 'multiple') el[k] = !!v;
      else if (k === 'ref') v(el);
      else {
        if (BLOCKED_ATTR.test(k)) throw new Error(`危険な属性は設定できません: ${k}`);
        if ((k === 'href' || k === 'src') && !/^(#|data:|blob:)/.test(String(v))) throw new Error(`外部URLは設定できません: ${v}`);
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
  return el;
}

function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
function replace(el, ...children) { clear(el); return append(el, children); }

function debounce(fn, ms = 120) {
  let t = null;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

async function copyText(text) {
  const s = String(text);
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(s); return true; }
  } catch (_) { /* フォールバックへ */ }
  const ta = h('textarea', { class: 'sr-only-copy', readOnly: true, value: s, 'aria-hidden': 'true' });
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
  ta.remove();
  return ok;
}

/** テキスト／バイト列をファイルとして保存（blob: URL のみ使用） */
function download(name, data, mime = 'text/plain;charset=utf-8') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function readFileBytes(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(file);
  });
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  sun: ['M12 4V2M12 22v-2M4.93 4.93 3.51 3.51M20.49 20.49l-1.42-1.42M4 12H2M22 12h-2M4.93 19.07l-1.42 1.42M20.49 3.51l-1.42 1.42', 'C12 12 4'],
  moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
  auto: ['M12 3a9 9 0 1 0 0 18z', 'C12 12 9'],
  menu: ['M3 6h18M3 12h18M3 18h18'],
  search: ['M21 21l-4.3-4.3', 'C11 11 7'],
};
/** 線画アイコン（createElementNS のみで生成） */
function icon(name, size = 18) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of [['viewBox', '0 0 24 24'], ['width', size], ['height', size], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true'], ['focusable', 'false']]) svg.setAttribute(k, String(v));
  for (const d of ICONS[name] || []) {
    let el;
    if (d[0] === 'C') { const [cx, cy, r] = d.slice(1).trim().split(/\s+/); el = document.createElementNS(SVG_NS, 'circle'); el.setAttribute('cx', cx); el.setAttribute('cy', cy); el.setAttribute('r', r); }
    else { el = document.createElementNS(SVG_NS, 'path'); el.setAttribute('d', d); }
    if (name === 'auto' && d[0] === 'M') el.setAttribute('fill', 'currentColor');
    svg.appendChild(el);
  }
  return svg;
}

module.exports = { icon, h, append, clear, replace, debounce, copyText, download, readFileBytes };
