'use strict';
const { h } = require('../ui/dom.js');
const C = require('../ui/components.js');
const G = require('../core/gen.js');

module.exports = {
  id: 'password', title: 'パスワード生成', category: 'time', icon: '🔑',
  desc: '暗号論的乱数＋棄却サンプリングで偏りのない安全なパスワードを生成（エントロピー表示）',
  keywords: 'password generator random secure secret token パスワード 生成 乱数',
  render(root) {
    const o = { length: 20, upper: true, lower: true, digits: true, symbols: true, excludeAmbiguous: false, exclude: '', count: 5 };
    const err = C.errorBox();
    const out = C.outputPane({ filename: 'passwords.txt', label: '生成結果', rows: 8 });
    const meter = h('div', { class: 'meter' }, h('div', { class: 'meter-bar' }));
    const meterText = h('div', { class: 'hint' });
    function gen() {
      err.hide();
      try {
        const list = [];
        let info;
        for (let i = 0; i < o.count; i++) { info = G.password(o); list.push(info.password); }
        out.set(list.join('\n'));
        const pct = Math.min(100, info.entropy / 1.28);
        meter.firstChild.style.setProperty('width', pct + '%');
        meter.dataset.level = info.entropy < 60 ? 'weak' : info.entropy < 100 ? 'mid' : 'strong';
        meterText.textContent = `エントロピー約 ${info.entropy} bit（文字集合 ${info.poolSize} 種）— ${info.strength}`;
      } catch (e) { err.show(e.message); out.set(''); }
    }
    const len = h('input', { type: 'range', min: '4', max: '128', value: String(o.length), class: 'range', 'aria-label': '長さ', on: { input: () => { o.length = Number(len.value); lenNum.value = len.value; gen(); } } });
    const lenNum = C.textInput({ type: 'number', min: 1, max: 4096, value: String(o.length), label: '長さ', onInput: (v) => { const n = Number(v); if (Number.isInteger(n) && n >= 1 && n <= 4096) { o.length = n; len.value = String(Math.min(128, n)); gen(); } } });
    const ex = C.textInput({ placeholder: '除外する文字（例: \\"\'`）', label: '除外文字', onInput: (v) => { o.exclude = v; gen(); } });
    const cnt = C.select([['1', '1'], ['5', '5'], ['10', '10'], ['50', '50']], String(o.count), (v) => { o.count = Number(v); gen(); }, { label: '件数' });
    const cb = (k, label) => C.checkbox(label, o[k], (v) => { o[k] = v; gen(); });
    root.append(
      C.row(C.field('長さ', len, { class: 'grow' }), C.field('', lenNum, { class: 'inline narrow' }), C.field('件数', cnt, { class: 'inline' }), C.button('再生成', gen, { primary: true })),
      C.row(cb('upper', '大文字 A-Z'), cb('lower', '小文字 a-z'), cb('digits', '数字 0-9'), cb('symbols', '記号 !@#…'), cb('excludeAmbiguous', '紛らわしい文字を除外 (Il1O0o)')),
      C.row(C.field('除外文字', ex, { class: 'grow' })),
      err.el, meter, meterText, out.el,
      h('div', { class: 'hint' }, '生成したパスワードは保存・送信されません。選択した各文字種が最低 1 文字含まれます。'),
    );
    gen();
  },
};
