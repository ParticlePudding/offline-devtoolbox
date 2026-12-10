'use strict';
const { h, debounce, replace } = require('../ui/dom.js');
const C = require('../ui/components.js');
const J = require('../core/jwt.js');
const JS = require('../core/json.js');

const SAMPLE = J.sign({ sub: '1234567890', name: '山田太郎', admin: true, iat: 1700000000, exp: 4102444800 }, 'your-256-bit-secret');

module.exports = {
  id: 'jwt', title: 'JWT デコーダー', category: 'debug', icon: 'JWT',
  desc: 'JWT のヘッダ・ペイロードを復号し、exp/iat/nbf を日時表示。HS256/384/512 の署名検証',
  keywords: 'jwt json web token decode verify hs256 bearer トークン 署名',
  render(root) {
    let secret = '', secretB64 = false;
    const err = C.errorBox();
    const warn = C.infoBox('warn');
    const inp = C.inputPane({ label: 'JWT（"Bearer " 付きでも可）', rows: 5, sample: SAMPLE, onInput: () => run(), mono: true });
    const head = C.outputPane({ label: 'ヘッダ', rows: 6 });
    const pay = C.outputPane({ label: 'ペイロード', rows: 12 });
    const claims = C.kvTable();
    const verifyMsg = h('div', { class: 'msg', hidden: true });
    const tokenView = h('div', { class: 'jwt-color mono', 'aria-hidden': 'true' });
    const run = debounce(() => {
      err.hide(); warn.hide(); verifyMsg.hidden = true;
      const t = inp.get().trim();
      if (!t) { head.set(''); pay.set(''); claims.set([]); replace(tokenView); return; }
      let d;
      try { d = J.decode(t); } catch (e) { err.show(e.message); head.set(''); pay.set(''); claims.set([]); replace(tokenView); return; }
      replace(tokenView, h('span', { class: 'j-h' }, d.parts[0]), '.', h('span', { class: 'j-p' }, d.parts[1]), '.', h('span', { class: 'j-s' }, d.parts[2]));
      head.set(JS.stringify(d.header, 2));
      pay.set(JS.stringify(d.payload, 2));
      claims.set(d.claims.map((c) => [c.name, c.iso, `${c.value}（${c.delta >= 0 ? J.fmtDelta(c.delta) + '後' : J.fmtDelta(-c.delta) + '前'}）`]));
      if (d.warnings.length) warn.show(d.warnings);
      if (secret) {
        try {
          const v = J.verifyHMAC(t, secret, { secretIsBase64: secretB64 });
          verifyMsg.hidden = false;
          verifyMsg.className = 'msg ' + (!v.supported ? 'msg-info' : v.ok ? 'msg-ok' : 'msg-error');
          verifyMsg.textContent = (v.ok ? '✔ ' : v.supported ? '✘ ' : '') + v.message;
        } catch (e) { verifyMsg.hidden = false; verifyMsg.className = 'msg msg-error'; verifyMsg.textContent = e.message; }
      }
    }, 120);
    const sec = C.textInput({ type: 'password', placeholder: 'HS256/384/512 の共有シークレット（ブラウザ内でのみ使用）', label: 'シークレット', onInput: (v) => { secret = v; run(); } });
    root.append(
      inp.el, tokenView, err.el, warn.el,
      C.grid2(head.el, pay.el),
      C.section('時刻クレーム', claims),
      C.section('署名検証', C.row(C.field('シークレット', sec, { class: 'grow' }), C.checkbox('Base64 エンコード済み', secretB64, (v) => { secretB64 = v; run.flush(); })), verifyMsg,
        h('div', { class: 'hint' }, 'RS256 / ES256 など公開鍵方式の検証は対象外です。トークンは外部に送信されません。')),
    );
    run.flush();
    inp.ta.focus();
    return { primary: () => pay.get() };
  },
};
