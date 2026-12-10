'use strict';
// 実ブラウザ (Chrome/Chromium + Playwright) による E2E テスト。
// Playwright が無い環境ではスキップする（成果物は Playwright に依存しない）。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

function loadPlaywright() {
  const cands = ['playwright', '/opt/npm-tools/node_modules/playwright', path.join(process.env.HOME || '', '.npm-global/lib/node_modules/playwright')];
  for (const c of cands) { try { return require(c); } catch (_) { /* next */ } }
  return null;
}
const pw = loadPlaywright();
const FILE = 'file://' + path.resolve(__dirname, '../../dist/dev-toolbox.html');
const SHOTS = path.join(__dirname, 'screenshots');
const TOOL_IDS = ['json', 'convert', 'encode', 'textcase', 'lines', 'hexdump', 'numbase', 'hash', 'cidr', 'regex', 'diff', 'jwt', 'time', 'cron', 'uuid', 'password'];

const skip = !pw ? 'playwright が見つからないためスキップ' : false;

test.describe('E2E', { skip }, () => {
  let browser, ctx, page;
  const problems = [];
  const requests = [];

  test.before(async () => {
    const opts = { headless: true };
    for (const exe of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) if (fs.existsSync(exe)) { opts.executablePath = exe; break; }
    browser = await pw.chromium.launch(opts);
    ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    page = await ctx.newPage();
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => { console.error('CSP-VIOLATION ' + e.violatedDirective + ' ' + e.blockedURI); });
    });
    page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
    page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    page.on('request', (r) => requests.push(r.url()));
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.goto(FILE);
    await page.waitForSelector('.sidebar .nav-item');
  });
  test.after(async () => { if (browser) await browser.close(); });

  test('起動時にエラー・CSP違反・外部リクエストがない', async () => {
    assert.deepEqual(problems, []);
    const external = requests.filter((u) => !u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:'));
    assert.deepEqual(external, []);
    const csp = await page.$eval('meta[http-equiv="Content-Security-Policy"]', (m) => m.content);
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /connect-src 'none'/);
  });

  test('全ツールが初期化エラーなく描画される', async () => {
    for (const id of TOOL_IDS) {
      await page.evaluate((i) => { location.hash = '#/' + i; }, id);
      await page.waitForSelector(`.nav-item.active[href="#/${id}"]`);
      await page.waitForTimeout(250);
      const n = await page.$$eval('.tool-body > *', (els) => els.length);
      assert.ok(n > 0, `${id}: 本体が空`);
      const fatal = await page.$$eval('.tool-body .msg-error:not([hidden])', (els) => els.map((e) => e.textContent));
      assert.deepEqual(fatal, [], `${id}: エラー表示 ${fatal.join(',')}`);
      await page.screenshot({ path: path.join(SHOTS, `${id}.png`) });
    }
    assert.deepEqual(problems, []);
  });

  test('JSON 整形と不正 JSON のエラー位置表示', async () => {
    await page.evaluate(() => { location.hash = '#/json'; });
    const ta = page.locator('.pane:not(.pane-out) textarea').first();
    await ta.fill('{"b":1,"a":[1,2]}');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.pane-out textarea').inputValue(), '{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}');
    await ta.fill('{"a":1,}');
    await page.waitForTimeout(300);
    const err = await page.locator('.msg-error').first().textContent();
    assert.match(err, /1 行 \d+ 列/);
  });

  test('YAML → JSON 変換', async () => {
    await page.evaluate(() => { location.hash = '#/convert'; });
    await page.locator('.pane:not(.pane-out) textarea').first().fill('a: 1\nlist:\n  - x\n  - y: true\n');
    await page.waitForTimeout(350);
    const out = JSON.parse(await page.locator('.pane-out textarea').inputValue());
    assert.deepEqual(out, { a: 1, list: ['x', { y: true }] });
  });

  test('コマンドパレット（Ctrl+K → 検索 → Enter）', async () => {
    await page.evaluate(() => { location.hash = '#/json'; });
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.pal-overlay:not([hidden])');
    await page.keyboard.type('サブネット');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.nav-item.active[href="#/cidr"]');
    assert.equal(await page.isHidden('.pal-overlay'), true);
    // Esc で閉じる
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.pal-overlay:not([hidden])');
    await page.keyboard.press('Escape');
    assert.equal(await page.isHidden('.pal-overlay'), true);
  });

  test('テーマ切替とピン留めが永続化される', async () => {
    const before = await page.getAttribute('html', 'data-theme');
    await page.click('.topbar .icon-btn:not(.menu-btn)');
    await page.click('.topbar .icon-btn:not(.menu-btn)');
    const after = await page.getAttribute('html', 'data-theme');
    assert.ok(['dark', 'light'].includes(after));
    void before;
    await page.evaluate(() => { location.hash = '#/regex'; });
    await page.click('.tool-head .btn');
    await page.reload();
    await page.waitForSelector('.sidebar .nav-item');
    const pinned = await page.$$eval('.nav-group:first-child .nav-item', (els) => els.map((e) => e.getAttribute('href')));
    assert.ok(pinned.includes('#/regex'), 'ピン留めがリロード後も残る');
    assert.equal(await page.getAttribute('html', 'data-theme'), after);
  });

  test('コピーボタンでトーストが出る', async () => {
    await page.evaluate(() => { location.hash = '#/uuid'; });
    await page.waitForTimeout(200);
    await page.locator('.pane-out .btn-copy').first().click();
    await page.waitForSelector('.toast');
  });

  test('モバイル幅ではドロワーメニューになる', async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(100);
    assert.equal(await page.isVisible('.menu-btn'), true);
    await page.click('.menu-btn');
    await page.waitForTimeout(300);
    const box = await page.locator('.sidebar').boundingBox();
    assert.ok(box.x >= -1, 'サイドバーが表示される');
    await page.screenshot({ path: path.join(SHOTS, 'mobile-nav.png') });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1360, height: 900 });
  });

  test('正規表現の ReDoS はタイムアウトで止まり、UI は固まらない', async () => {
    await page.evaluate(() => { location.hash = '#/regex'; });
    await page.waitForSelector('.nav-item.active[href="#/regex"]');
    await page.locator('.tool-body input.input').first().fill('(a+)+$');
    await page.locator('.tool-body textarea').first().fill('a'.repeat(40) + '!');
    const t0 = Date.now();
    // メインスレッドが生きていること（evaluate が即応する）
    await page.waitForTimeout(300);
    const alive = await page.evaluate(() => 1 + 1);
    assert.equal(alive, 2);
    await page.waitForSelector('.tool-body .msg-error:not([hidden])', { timeout: 6000 });
    assert.match(await page.locator('.tool-body .msg-error').first().textContent(), /中断/);
    assert.ok(Date.now() - t0 < 6000);
  });

  test('正規表現: 空の置換文字列でマッチを削除できる', async () => {
    await page.locator('.tool-body input.input').first().fill('\\d');
    await page.locator('.tool-body textarea').first().fill('a1b2');
    await page.locator('.tool-body input.input').nth(1).fill('');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.pane-out textarea').inputValue(), 'ab');
  });

  test('ツールを切り替えても入力が保持される', async () => {
    await page.evaluate(() => { location.hash = '#/lines'; });
    await page.waitForSelector('.nav-item.active[href="#/lines"]');
    await page.locator('.tool-body textarea').first().fill('keep-me');
    await page.evaluate(() => { location.hash = '#/json'; });
    await page.waitForSelector('.nav-item.active[href="#/json"]');
    await page.evaluate(() => { location.hash = '#/lines'; });
    await page.waitForSelector('.nav-item.active[href="#/lines"]');
    assert.equal(await page.locator('.tool-body textarea').first().inputValue(), 'keep-me');
  });

  test('壊れた localStorage でも起動できる', async () => {
    await page.evaluate(() => { localStorage.setItem('devtoolbox:pins', '1'); localStorage.setItem('devtoolbox:theme', '"weird"'); localStorage.setItem('devtoolbox:last', '{bad json'); });
    await page.reload();
    await page.waitForSelector('.sidebar .nav-item');
    assert.equal(await page.$('.fatal'), null);
  });

  test('Ctrl+Shift+C で主な出力をコピー（内容まで検証）', async () => {
    await page.evaluate(() => { window.__copied = null; navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }; });
    await page.evaluate(() => { location.hash = '#/uuid'; });
    await page.waitForSelector('.nav-item.active[href="#/uuid"]');
    await page.locator('.tool-body .btn-primary').click(); // 入力欄以外にフォーカスを移す
    await page.keyboard.press('Control+Shift+C');
    await page.waitForSelector('.toast:has-text("出力")');
    const uuidOut = await page.locator('.pane-out textarea').inputValue();
    assert.equal(await page.evaluate(() => window.__copied), uuidOut);
    // 日時ツールでは「現在時刻」ではなく変換結果（JST）をコピーする
    await page.evaluate(() => { location.hash = '#/time'; });
    await page.waitForSelector('.nav-item.active[href="#/time"]');
    await page.locator('.tool-body input.input').first().fill('0');
    await page.waitForTimeout(300);
    await page.keyboard.press('Control+Shift+C');
    await page.waitForFunction(() => window.__copied && window.__copied.startsWith('1970'));
    assert.equal(await page.evaluate(() => window.__copied), '1970-01-01T09:00:00.000+09:00');
  });

  test('入力欄では Alt+数字でツールが切り替わらない', async () => {
    await page.evaluate(() => { location.hash = '#/lines'; });
    await page.waitForSelector('.nav-item.active[href="#/lines"]');
    await page.locator('.tool-body textarea').first().focus();
    await page.keyboard.press('Alt+1');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => location.hash), '#/lines');
  });

  test('壊れた URL ハッシュでも起動する', async () => {
    await page.goto(FILE + '#/%E0%A4%A');
    await page.waitForSelector('.sidebar .nav-item');
    assert.equal(await page.$('.fatal'), null);
  });

  test('キーボードでピン留めしてもフォーカスが維持される', async () => {
    await page.evaluate(() => { location.hash = '#/uuid'; });
    await page.waitForSelector('.nav-item.active[href="#/uuid"]');
    const pin = page.locator('.nav-group:not(:first-child) .nav-li:has(a[href="#/cidr"]) .pin');
    await pin.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    const fk = await page.evaluate(() => document.activeElement.dataset.focusKey || document.activeElement.tagName);
    assert.match(fk, /^pin:.*:cidr$/);
    assert.equal(await page.$$eval('a.nav-item button', (x) => x.length), 0, '<a> の中に <button> が無い');
    await page.keyboard.press('Enter'); // 元に戻す
  });

  test('モバイル幅で結果表の値が読める幅で表示される', async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.evaluate(() => { location.hash = '#/time'; });
    await page.waitForSelector('.nav-item.active[href="#/time"]');
    await page.waitForTimeout(300);
    const w = await page.$eval('.kv:not(.compact) .kv-val', (el) => el.getBoundingClientRect().width);
    assert.ok(w > 200, `値の列幅 ${w}px`);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-time.png') });
    await page.setViewportSize({ width: 1360, height: 900 });
  });


  test('JSON: エラー位置へ移動ボタン', async () => {
    await page.evaluate(() => { location.hash = '#/json'; });
    await page.waitForSelector('.nav-item.active[href="#/json"]');
    const ta = page.locator('.pane:not(.pane-out) textarea').first();
    const lines = Array.from({ length: 200 }, (_, i) => `  "k${i}": ${i},`);
    lines[150] = '  "bad": ,';
    await ta.fill('{\n' + lines.join('\n') + '\n  "end": 1\n}');
    await page.waitForSelector('.msg-error .msg-action');
    await page.click('.msg-error .msg-action');
    const st = await ta.evaluate((t) => ({ top: t.scrollTop, sel: t.selectionStart, v: t.value }));
    assert.ok(st.top > 0, 'スクロールされる');
    assert.equal(st.v[st.sel], ',');
  });

  test('ハッシュ: 30MB ファイルでも UI が応答し続ける', async () => {
    await page.evaluate(() => { location.hash = '#/hash'; });
    await page.waitForSelector('.nav-item.active[href="#/hash"]');
    const buf = Buffer.alloc(30 * 1024 * 1024, 7);
    await page.setInputFiles('.tool-body input[type=file]', { name: 'big.bin', mimeType: 'application/octet-stream', buffer: buf });
    // 計算中にメインスレッドが応答すること
    let maxGap = 0;
    for (let i = 0; i < 10; i++) {
      const t = Date.now(); await page.evaluate(() => 0); maxGap = Math.max(maxGap, Date.now() - t);
      await page.waitForTimeout(100);
    }
    assert.ok(maxGap < 1000, `最大応答遅延 ${maxGap}ms`);
    await page.waitForFunction(() => /big\.bin \/ 30\.0 MB/.test(document.querySelector('.tool-body .hash-status').textContent), null, { timeout: 120000 });
    const sha = await page.locator('.kv tr:first-child .kv-text').textContent();
    assert.equal(sha, require('crypto').createHash('sha256').update(buf).digest('hex'));
  });

  test('日時: 現在時刻の表は毎秒更新されても選択が消えない', async () => {
    await page.evaluate(() => { location.hash = '#/time'; });
    await page.waitForSelector('.nav-item.active[href="#/time"]');
    await page.evaluate(() => { const el = document.querySelector('.kv.compact tr:nth-child(3) .kv-text'); const r = document.createRange(); r.selectNodeContents(el); getSelection().removeAllRanges(); getSelection().addRange(r); });
    await page.waitForTimeout(1500);
    const sel = await page.evaluate(() => getSelection().toString());
    assert.ok(sel.length > 0, '選択が残る');
  });

  test('出力欄の「保存」でファイルがダウンロードされる', async () => {
    await page.evaluate(() => { location.hash = '#/convert'; });
    await page.waitForSelector('.nav-item.active[href="#/convert"]');
    await page.locator('.pane:not(.pane-out) textarea').first().fill('a: 1');
    await page.waitForTimeout(400);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.pane-out .btn-save').click()]);
    assert.equal(dl.suggestedFilename(), 'converted.json');
    const p = await dl.path();
    assert.equal(fs.readFileSync(p, 'utf8'), '{\n  "a": 1\n}');
  });

  test('? キーでショートカット一覧、Esc で閉じてフォーカスが戻る', async () => {
    await page.locator('.tool-head .btn').first().focus();
    await page.keyboard.press('Shift+Slash');
    await page.waitForSelector('.help-dialog');
    assert.equal(await page.isVisible('.help-dialog'), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.isHidden('.help-dialog'), true);
    assert.equal(await page.evaluate(() => document.activeElement.closest('.tool-head') !== null), true);
  });

  test('Shift_JIS の CSV を読み込むと文字化けせず、保存した CSV に BOM が付く', async () => {
    await page.evaluate(() => { location.hash = '#/convert'; });
    await page.waitForSelector('.nav-item.active[href="#/convert"]');
    const sjis = Buffer.from([0x96, 0xbc, 0x91, 0x4f, 0x2c, 0x94, 0x4e, 0x97, 0xee, 0x0d, 0x0a, 0x91, 0xbe, 0x98, 0x59, 0x2c, 0x33, 0x30]); // 名前,年齢 / 太郎,30
    await page.setInputFiles('.tool-body input[type=file]', { name: 'excel.csv', mimeType: 'text/csv', buffer: sjis });
    await page.waitForSelector('.toast:has-text("Shift_JIS")');
    await page.waitForTimeout(400);
    assert.deepEqual(JSON.parse(await page.locator('.pane-out textarea').inputValue()), [{ 名前: '太郎', 年齢: 30 }]);
    // CSV に変換して保存 → BOM 付き
    await page.locator('.tool-body .seg-btn[data-v="csv"]').click();
    await page.waitForTimeout(300);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.pane-out .btn-save').click()]);
    const buf = fs.readFileSync(await dl.path());
    assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  });

  test('Diff: 大きな入力の貼り付けでは自動比較しない（手動モードをすり抜けない）', async () => {
    await page.evaluate(() => { location.hash = '#/diff'; });
    await page.waitForSelector('.nav-item.active[href="#/diff"]');
    const ta = page.locator('.tool-body textarea').first();
    await ta.type('x'); // 自動比較を予約させる
    const big = Array.from({ length: 30000 }, (_, i) => 'line ' + i + ' ' + 'x'.repeat(20)).join('\n');
    await ta.evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input')); }, big);
    await page.waitForTimeout(600);
    assert.equal(await page.isVisible('.tool-body .msg-info .btn-primary'), true, '比較ボタンが表示される');
    let maxGap = 0;
    for (let i = 0; i < 5; i++) { const t = Date.now(); await page.evaluate(() => 0); maxGap = Math.max(maxGap, Date.now() - t); await page.waitForTimeout(50); }
    assert.ok(maxGap < 300, `応答遅延 ${maxGap}ms`);
    await page.locator('.tool-body .msg-info .btn-primary').click();
    await page.waitForFunction(() => /\+0 −1 ~0|−\d+/.test(document.querySelector('.diff-stats').textContent));
    await page.locator('.tool-head .btn').nth(1).click(); // リセット
  });

  test('Ctrl+Shift+C / Alt+Shift+C: Diff は unified diff、Cron は実行予定、JWT はペイロード', async () => {
    await page.evaluate(() => { window.__copied = null; navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }; });
    await page.evaluate(() => { location.hash = '#/diff'; });
    await page.waitForSelector('.nav-item.active[href="#/diff"]');
    await page.locator('.tool-head .btn').first().focus();
    await page.keyboard.press('Control+Shift+C');
    await page.waitForFunction(() => window.__copied && window.__copied.startsWith('--- A'));
    await page.evaluate(() => { location.hash = '#/cron'; });
    await page.waitForSelector('.nav-item.active[href="#/cron"]');
    await page.locator('.tool-head .btn').first().focus();
    await page.keyboard.press('Alt+Shift+C');
    await page.waitForFunction(() => window.__copied && /年.*月.*日/.test(window.__copied) && window.__copied.split('\n').length >= 5);
    await page.evaluate(() => { location.hash = '#/jwt'; });
    await page.waitForSelector('.nav-item.active[href="#/jwt"]');
    await page.locator('.tool-body button:has-text("サンプル")').click();
    await page.waitForTimeout(300);
    await page.locator('.tool-head .btn').first().focus();
    await page.keyboard.press('Control+Shift+C');
    await page.waitForFunction(() => window.__copied && window.__copied.includes('"sub"'));
  });

  test('ヘルプ表示中の Ctrl+K はヘルプを閉じてパレットを前面に出す。コマンド実行後のフォーカスが失われない', async () => {
    await page.locator('.tool-head .btn').first().focus();
    await page.keyboard.press('Shift+Slash');
    await page.waitForSelector('.help-dialog');
    await page.keyboard.press('Control+k');
    assert.equal(await page.isHidden('.help-dialog'), true);
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('pal-input')), true);
    await page.keyboard.type('ショートカット');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.help-dialog');
    await page.keyboard.press('Escape');
    assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY');
  });

  test('最終的にエラーが記録されていない', async () => {
    assert.deepEqual(problems, []);
  });
});
