'use strict';
const { h, debounce, replace } = require('../ui/dom.js');
const C = require('../ui/components.js');
const IP = require('../core/ipv4.js');

module.exports = {
  id: 'cidr', title: 'IPv4 / CIDR 計算', category: 'binary', icon: '🌐',
  desc: 'サブネット計算（ネットワーク・ブロードキャスト・ホスト範囲・マスク）、包含判定、サブネット分割',
  keywords: 'ip ipv4 cidr subnet mask netmask network サブネット ネットワーク アドレス',
  render(root) {
    const err = C.errorBox();
    const table = C.kvTable();
    const input = C.textInput({ placeholder: '例: 192.168.10.25/22 または 10.0.0.1 255.255.255.0', label: 'IPv4/CIDR', value: '192.168.10.25/22', onInput: () => run() });
    const chkIn = C.textInput({ placeholder: '判定したい IP（例: 192.168.11.7）', label: '包含判定', onInput: () => run() });
    const chkMsg = h('div', { class: 'msg', hidden: true });
    const splitIn = C.textInput({ type: 'number', placeholder: '/24', label: '分割後のプレフィックス', min: 0, max: 32, onInput: () => run() });
    const splitOut = h('div', { class: 'split-list mono' });
    const run = debounce(() => {
      err.hide(); chkMsg.hidden = true; replace(splitOut);
      const s = input.value.trim();
      if (!s) { table.set([]); return; }
      let r;
      try { r = IP.calc(s); } catch (e) { err.show(e.message); table.set([]); return; }
      table.set([
        ['CIDR', r.cidr], ['ネットワーク', r.network], ['ブロードキャスト', r.broadcast],
        ['ホスト範囲', `${r.first} 〜 ${r.last}`], ['利用可能ホスト数', r.usable.toLocaleString(), r.prefix === 31 ? 'RFC 3021 (ポイントツーポイント)' : null],
        ['アドレス総数', r.total.toLocaleString()], ['サブネットマスク', r.mask, `/${r.prefix}`], ['ワイルドカード', r.wildcard],
        ['IP (2進)', r.ipBin], ['マスク (2進)', r.maskBin], ['IP (16進 / 整数)', `${r.ipHex} / ${r.ipInt}`],
        ['クラス / 種別', `${r.cls} / ${r.scope}`], ['逆引き (PTR)', r.ptr],
      ]);
      const c = chkIn.value.trim();
      if (c) {
        chkMsg.hidden = false;
        try {
          const ok = IP.contains(s, c);
          chkMsg.className = 'msg ' + (ok ? 'msg-ok' : 'msg-warn');
          chkMsg.textContent = ok ? `✔ ${c} は ${r.cidr} に含まれます` : `✘ ${c} は ${r.cidr} に含まれません`;
        } catch (e) { chkMsg.className = 'msg msg-error'; chkMsg.textContent = e.message; }
      }
      const sp = splitIn.value.trim().replace(/^\//, '');
      if (sp) {
        try {
          const res = IP.split(s, Number(sp));
          replace(splitOut, h('div', { class: 'hint' }, `${res.count.toLocaleString()} 個のサブネット${res.truncated ? '（先頭 256 件を表示）' : ''}`),
            h('pre', null, res.list.join('\n')), C.copyButton(() => res.list.join('\n'), 'サブネット一覧'));
        } catch (e) { replace(splitOut, h('div', { class: 'msg msg-error' }, e.message)); }
      }
    }, 100);
    root.append(
      C.row(C.field('IPv4 / CIDR', input, { class: 'grow' })), err.el, table,
      C.section('包含判定', C.row(C.field('IP アドレス', chkIn, { class: 'grow' })), chkMsg),
      C.section('サブネット分割', C.row(C.field('新しいプレフィックス長', splitIn, { class: 'inline' })), splitOut),
    );
    run.flush();
    input.focus();
  },
};
