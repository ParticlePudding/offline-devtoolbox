'use strict';
const { h, debounce } = require('../ui/dom.js');
const C = require('../ui/components.js');
const H = require('../core/hash.js');
const E = require('../core/encode.js');

const CHUNK = 1 << 20; // 1MB ずつ処理して UI を止めない

module.exports = {
  id: 'hash', title: 'ハッシュ / CRC', category: 'binary', icon: '#',
  desc: 'SHA-256/512/384/1・MD5・HMAC・CRC32/CRC32C・CRC16（各種）をテキスト・ファイルから計算',
  keywords: 'hash sha256 sha512 sha1 md5 crc crc32 crc16 hmac checksum digest ハッシュ チェックサム',
  render(root) {
    let upper = false, hmacKey = '', file = null, job = 0;
    const ALL = ['SHA-256', 'SHA-512', 'SHA-384', 'SHA-1', 'MD5', 'CRC-32', 'CRC-32C', 'CRC-16'];
    const enabled = new Set(ALL);
    const table = C.kvTable();
    const status = h('div', { class: 'hint hash-status', 'aria-live': 'polite' });
    const verifyIn = C.textInput({ placeholder: '期待するハッシュ値を貼り付けると照合します', label: '照合', onInput: () => verify() });
    const verifyMsg = h('div', { class: 'msg', hidden: true });
    let lastValues = [];
    const inp = C.inputPane({ label: 'テキスト（UTF-8）', rows: 8, onInput: () => { file = null; inp.ta.placeholder = ''; run(); },
      fileRaw: true, dropFile: (_, f) => loadFile(f), file: (_, f) => loadFile(f) });
    function loadFile(f) { file = f; inp.set(''); inp.ta.placeholder = `ファイル: ${f.name}（${C.fmtBytes(f.size)}）— ファイルは分割して読み込むため巨大でも可`; run.flush(); }
    /** ファイルは 1MB ずつスライスして読み、メモリに全体を載せない */
    async function* chunks() {
      if (file) {
        for (let off = 0; off < file.size; off += CHUNK) yield new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer());
      } else {
        const data = E.utf8Encode(inp.get());
        for (let off = 0; off < data.length; off += CHUNK) yield data.subarray(off, off + CHUNK);
      }
    }

    const run = debounce(async () => {
      const my = ++job;
      lastValues = []; // 計算中は古い結果と照合しない
      verify();
      const total = file ? file.size : E.utf8Encode(inp.get()).length;
      const hs = ['SHA-256', 'SHA-512', 'SHA-384', 'SHA-1', 'MD5'].filter((n) => enabled.has(n)).map((n) => [n, H.createHash(n)]);
      const crc32 = enabled.has('CRC-32') ? new H.Crc(H.CRC32) : null, crc32c = enabled.has('CRC-32C') ? new H.Crc(H.CRC32C) : null;
      const crc16 = enabled.has('CRC-16') ? Object.keys(H.CRC16_PRESETS).map((n) => [n, new H.Crc(Object.assign({ width: 16 }, H.CRC16_PRESETS[n]))]) : [];
      const hm = hmacKey ? ['SHA-256', 'SHA-512'].map((n) => [n, H.createHmac(n, E.utf8Encode(hmacKey))]) : [];
      let done = 0;
      const t0 = performance.now();
      try {
        for await (const part of chunks()) {
          if (my !== job) return; // 新しい入力で中断
          for (const [, x] of hs) x.update(part);
          if (crc32) crc32.update(part);
          if (crc32c) crc32c.update(part);
          for (const [, x] of crc16) x.update(part);
          for (const [, x] of hm) x.update(part);
          done += part.length;
          if (total > CHUNK) {
            status.textContent = `計算中… ${Math.min(100, Math.round((done / total) * 100))}%（${C.fmtBytes(done)} / ${C.fmtBytes(total)}）`;
            await new Promise((r) => setTimeout(r, 0));
          }
        }
      } catch (e) { status.textContent = 'ファイルを読めませんでした: ' + e.message; return; }
      if (my !== job) return;
      const f = (s) => (upper ? s.toUpperCase() : s.toLowerCase());
      const rows = hs.map(([n, x]) => [n, f(H.toHex(x.digest())), n === 'SHA-1' || n === 'MD5' ? '衝突耐性なし（改ざん検知には不適）' : null]);
      if (crc32) rows.push(['CRC-32', f(crc32.hex())]);
      if (crc32c) rows.push(['CRC-32C', f(crc32c.hex())]);
      for (const [n, x] of crc16) rows.push([n, f(x.hex())]);
      for (const [n, x] of hm) rows.push([`HMAC-${n}`, f(H.toHex(x.digest()))]);
      table.set(rows);
      lastValues = rows;
      status.textContent = `${file ? file.name + ' / ' : ''}${C.fmtBytes(total)}${total > CHUNK ? `（${((performance.now() - t0) / 1000).toFixed(1)} 秒）` : ''}`;
      verify();
    }, 150);

    function verify() {
      const exp = verifyIn.value.trim().toLowerCase().replace(/^0x/, '').replace(/[\s:-]/g, '');
      if (!exp) { verifyMsg.hidden = true; return; }
      if (!lastValues.length) { verifyMsg.hidden = false; verifyMsg.className = 'msg msg-info'; verifyMsg.textContent = '計算が終わったら照合します…'; return; }
      const hit = lastValues.find(([, v]) => v.toLowerCase() === exp);
      verifyMsg.hidden = false;
      verifyMsg.className = 'msg ' + (hit ? 'msg-ok' : 'msg-error');
      verifyMsg.textContent = hit ? `✔ ${hit[0]} と一致しました` : '✘ どのハッシュ値とも一致しません';
    }

    const keyIn = C.textInput({ placeholder: 'HMAC 鍵（空なら HMAC は計算しない）', label: 'HMAC 鍵', type: 'password', onInput: (v) => { hmacKey = v; run(); } });
    const algoRow = h('div', { class: 'row', role: 'group', 'aria-label': '計算するアルゴリズム' },
      h('span', { class: 'field-label' }, 'アルゴリズム'),
      ALL.map((n) => C.checkbox(n === 'CRC-16' ? 'CRC-16（7 種）' : n, true, (v) => { if (v) enabled.add(n); else enabled.delete(n); run.flush(); })),
      h('span', { class: 'hint' }, '巨大ファイルは必要なものだけ選ぶと速くなります'));
    root.append(
      inp.el, algoRow,
      C.row(C.field('HMAC 鍵', keyIn, { class: 'grow' }), C.checkbox('大文字で表示', upper, (v) => { upper = v; run.flush(); })),
      status, table,
      C.row(C.field('照合', verifyIn, { class: 'grow' })), verifyMsg,
    );
    run.flush();
    inp.ta.focus();
  },
};
