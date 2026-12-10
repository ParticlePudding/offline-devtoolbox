'use strict';
const { h, debounce, replace } = require('../ui/dom.js');
const C = require('../ui/components.js');
const T = require('../core/text.js');

const LABELS = [
  ['camel', 'camelCase'], ['pascal', 'PascalCase'], ['snake', 'snake_case'], ['constant', 'CONSTANT_CASE'], ['kebab', 'kebab-case'],
  ['dot', 'dot.case'], ['title', 'Title Case'], ['sentence', 'Sentence case'], ['upper', 'UPPER'], ['lower', 'lower'],
];

module.exports = {
  id: 'textcase', title: 'ケース変換', category: 'data', icon: 'Aa',
  desc: 'camelCase / snake_case / kebab-case など識別子の命名規則を一括変換（複数行対応）',
  keywords: 'case camel pascal snake kebab constant upper lower title 命名 変換 ケース',
  render(root) {
    const inp = C.inputPane({ label: '入力（1行1識別子）', rows: 6, sample: 'getHTTPResponseCode\nuser_id\nmy-component-name', onInput: () => run() });
    const list = h('div', { class: 'case-list' });
    const run = debounce(() => {
      const text = inp.get();
      const all = text ? T.allCases(text) : {};
      replace(list, ...LABELS.map(([k, label]) => h('div', { class: 'case-item' },
        h('div', { class: 'case-label' }, label),
        h('pre', { class: 'mono case-val' }, all[k] || ''),
        C.copyButton(() => all[k] || '', label))));
    }, 80);
    root.append(inp.el, list);
    run.flush();
    inp.ta.focus();
  },
};
