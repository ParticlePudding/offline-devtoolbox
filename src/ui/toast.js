'use strict';
const { h } = require('./dom.js');

let host = null;
function ensureHost() {
  if (!host) {
    host = h('div', { class: 'toast-host', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(host);
  }
  return host;
}

/** @param {string} msg @param {'ok'|'error'|'info'} kind */
function toast(msg, kind = 'ok', ms = 1800) {
  const el = h('div', { class: ['toast', 'toast-' + kind] }, msg);
  const hst = ensureHost();
  hst.appendChild(el);
  while (hst.children.length > 4) hst.firstChild.remove();
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); }, ms);
}

module.exports = { toast };
