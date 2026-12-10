'use strict';
const { h, debounce, replace } = require('../ui/dom.js');
const C = require('../ui/components.js');
const CR = require('../core/cron.js');
const T = require('../core/time.js');

const PRESETS = [
  ['*/5 * * * *', '5分ごと'], ['0 * * * *', '毎時0分'], ['0 9 * * 1-5', '平日 9:00'], ['30 2 * * *', '毎日 2:30'],
  ['0 0 1 * *', '毎月1日'], ['0 0 L * *', '毎月末日'], ['0 10 * * MON#1', '第1月曜'], ['@weekly', '@weekly'],
];

module.exports = {
  id: 'cron', title: 'Cron 式パーサー', category: 'time', icon: '⏰',
  desc: 'Cron 式を日本語で説明し、次回以降の実行予定を JST/UTC で一覧表示（秒付き 6 フィールド・L/W/# 対応）',
  keywords: 'cron crontab schedule quartz 定期 スケジュール 実行',
  render(root) {
    let tz = 'JST', count = 10;
    const err = C.errorBox();
    const desc = h('div', { class: 'cron-desc', 'aria-live': 'polite' });
    const list = h('ol', { class: 'cron-list mono' });
    const input = C.textInput({ placeholder: '分 時 日 月 曜日（例: 0 9 * * 1-5）', label: 'Cron 式', value: '0 9 * * 1-5', onInput: () => run() });
    const fields = h('div', { class: 'cron-fields mono' });
    const run = debounce(() => {
      err.hide(); replace(list); desc.textContent = ''; replace(fields);
      const s = input.value.trim();
      if (!s) return;
      try {
        const p = CR.parse(s);
        desc.textContent = CR.describe(s);
        const names = p.hasSeconds ? ['秒', '分', '時', '日', '月', '曜日'] : ['分', '時', '日', '月', '曜日'];
        const toks = p.expr.split(' ');
        replace(fields, ...toks.map((t, i) => h('div', { class: 'cf' }, h('div', { class: 'cf-v' }, t), h('div', { class: 'cf-n' }, names[i]))));
        const runs = CR.nextRuns(s, { tz, count });
        if (!runs.length) { err.show('今後 400 年以内に実行される日時がありません（例: 2月30日など存在しない日付）'); return; }
        const now = Date.now();
        replace(list, ...runs.map((ms) => h('li', null, T.formatJa(ms, tz), h('span', { class: 'kv-note' }, `${T.relative(ms, now)}`))));
      } catch (e) { err.show(e.message); }
    }, 120);
    root.append(
      C.row(C.field('Cron 式', input, { class: 'grow' }),
        C.field('タイムゾーン', C.segmented([['JST', 'JST'], ['UTC', 'UTC'], ['local', 'ローカル']], tz, (v) => { tz = v; run.flush(); }, { label: 'タイムゾーン' }), { class: 'inline' }),
        C.field('件数', C.select([['5', '5'], ['10', '10'], ['20', '20'], ['50', '50']], String(count), (v) => { count = Number(v); run.flush(); }, { label: '件数' }), { class: 'inline' })),
      h('div', { class: 'row presets' }, PRESETS.map(([e, l]) => C.button(l, () => { input.value = e; run.flush(); }, { small: true, ghost: true, title: e }))),
      fields, desc, err.el,
      C.section('次回の実行予定', list),
      h('details', { class: 'card' }, h('summary', null, '書式ヘルプ'),
        h('pre', { class: 'mono help' }, '┌ 分 (0-59)\n│ ┌ 時 (0-23)\n│ │ ┌ 日 (1-31, L=末日, 15W=15日に最も近い平日)\n│ │ │ ┌ 月 (1-12 / JAN-DEC)\n│ │ │ │ ┌ 曜日 (0-7 / SUN-SAT, 0と7は日曜, 5L=最終金曜, MON#2=第2月曜)\n* * * * *\n\n記法: *  ,  -  /  ?   マクロ: @yearly @monthly @weekly @daily @hourly\n6 フィールドの場合は先頭が秒です。\n日と曜日を両方指定すると「いずれか」に一致した日に実行されます。ただし片方が * で始まる場合（*/2 など）は「両方」に一致した日だけです（Vixie cron / cronie 準拠）。\n6 フィールドで ? を含む式は Quartz 形式とみなし、曜日を 1=日〜7=土 として解釈します。')),
    );
    run.flush();
    input.focus();
    return { primary: () => [...list.querySelectorAll('li')].map((li) => li.firstChild.textContent).join('\n') };
  },
};
