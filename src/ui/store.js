'use strict';
// localStorage の安全なラッパ（file:// やプライベートモードで例外が出ても動作継続）
const PREFIX = 'devtoolbox:';
const mem = new Map();

/**
 * 値の取得。validate を渡すと、壊れた値・想定外の型は既定値に戻す（起動不能を防ぐ）
 * @param {(v:any)=>boolean} [validate]
 */
function get(key, def, validate) {
  let v;
  try {
    const raw = localStorage.getItem(PREFIX + key);
    v = raw === null ? (mem.has(key) ? mem.get(key) : def) : JSON.parse(raw);
  } catch (_) { v = mem.has(key) ? mem.get(key) : def; }
  if (validate && !validate(v)) { remove(key); return def; }
  return v;
}

/** このアプリの保存データをすべて消す */
function clearAll() {
  mem.clear();
  try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(PREFIX)) localStorage.removeItem(k); } } catch (_) { /* noop */ }
}
function set(key, value) {
  mem.set(key, value);
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; } catch (_) { return false; }
}
function remove(key) {
  mem.delete(key);
  try { localStorage.removeItem(PREFIX + key); } catch (_) { /* noop */ }
}

module.exports = { get, set, remove, clearAll };
