'use strict';
// エントリポイント
const app = require('./ui/app.js');
const store = require('./ui/store.js');

function boot() {
  try { app.start(); } catch (e) {
    const p = document.createElement('pre');
    p.className = 'fatal';
    p.textContent = '起動に失敗しました: ' + (e && e.stack || e);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-primary';
    b.textContent = '保存された設定をリセットして再読み込み';
    b.addEventListener('click', () => { store.clearAll(); location.reload(); });
    document.body.append(p, b);
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
