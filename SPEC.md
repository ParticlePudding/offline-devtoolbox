# Offline DevToolbox — SPEC

## 1. 目的
ネットワークに一切依存せず、`dist/dev-toolbox.html` をダブルクリックするだけで動く、エンジニアの日常作業用ツール集。

## 2. ディレクトリ構成

```
devtoolbox/
├─ build.js              # 自作バンドラ（Node標準ライブラリのみ）
├─ package.json          # npm scripts のみ（dependencies なし）
├─ src/
│  ├─ index.html         # HTMLテンプレート（%%CSP%% %%STYLE%% %%SCRIPT%%）
│  ├─ styles/*.css       # 結合順はファイル名順
│  ├─ core/*.js          # 純粋ロジック（DOM非依存・Nodeで単体テスト可能）
│  ├─ ui/*.js            # DOMヘルパ・アプリシェル・パレット・トースト・ストレージ
│  └─ tools/*.js         # 各ツールのUI定義（core を require して使う）
├─ test/
│  ├─ unit/*.test.js     # node:test による単体テスト
│  ├─ dist-check.js      # 成果物の静的検査（外部URL・CSP・禁止API・構文）
│  └─ e2e/e2e.test.js    # Playwright + Chrome による実ブラウザ検査（任意）
└─ dist/dev-toolbox.html
```

## 3. ビルド
- `src/**/*.js` を CommonJS 形式（`module.exports` / `require('./x')`）で記述。
- `build.js` が各ファイルを `function(module, exports, require){...}` でラップし、
  パス解決付きの極小 `require` と共に 1 本の `<script>` へ結合する（遅延評価）。
- CSS は 1 本の `<style>` へ結合。
- インライン script / style の **SHA-256 ハッシュ**を計算し、CSP に埋め込む（`'unsafe-inline'` 不使用）。

## 4. セキュリティ
- CSP: `default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; img-src data:; connect-src 'none'; …; require-trusted-types-for 'script'`
- `eval` / `new Function` / `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write` をソース全体で禁止（dist-check で機械検査）。
- DOM 生成は `h()` ヘルパ（createElement + textContent）のみ。
- localStorage は try/catch でラップ（file:// やプライベートモードで失敗しても動作継続）。

## 5. ツール仕様（初版）

| カテゴリ | ツールID | 内容 |
|---|---|---|
| データ変換 | json | 整形/圧縮/キーソート/検証（行・列付きエラー） |
| | convert | JSON ⇄ YAML ⇄ CSV 相互変換（入力形式自動判定） |
| | encode | Base64(標準/URL-safe, UTF-8)・URL・HTML実体参照・Unicodeエスケープ |
| | textcase | camel/Pascal/snake/kebab/CONSTANT/Title/upper/lower |
| | lines | ソート(辞書/自然順/逆順/大文字小文字無視)・重複削除・空行削除・trim・統計 |
| バイナリ・ネットワーク | hexdump | テキスト(UTF-8)/Hex/ファイル → Hexダンプ＋ASCII |
| | numbase | 2/8/10/16進・ビット幅・2の補数・エンディアン・ビットフラグ（BigInt） |
| | hash | SHA-256/512・CRC32・CRC16(各種)・HMAC-SHA256、テキスト/ファイル |
| | cidr | IPv4/CIDR サブネット計算・包含判定 |
| 検証・デバッグ | regex | ハイライト・グループ・置換プレビュー |
| | diff | 行単位 Myers diff ＋ 変更行内の文字単位差分 |
| | jwt | ヘッダ/ペイロード復号・時刻クレーム解釈・HS256 検証 |
| 日時・生成 | time | Unix(s/ms/µs/ns 自動判定)/ISO8601/JST/UTC 変換 |
| | cron | 5フィールド＋マクロ、日本語説明、次回実行 N 件 (JST/UTC) |
| | uuid | UUID v4/v7 生成・解析 |
| | password | 暗号論的乱数＋棄却サンプリング、文字種保証、エントロピー表示 |

## 6. UI/UX
- 左サイドバー（カテゴリ別・ピン留めが最上段）、右に作業領域。
- `Ctrl/Cmd+K` コマンドパレット（あいまい検索・↑↓・Enter・Esc）。
- テーマ: システム追従 → 手動切替（ライト/ダーク）を記憶。
- 出力欄ごとにコピーボタン＋トースト。
- URL ハッシュ `#/tool-id` でツールを直接開ける。
- 幅 < 820px でサイドバーをドロワー化。

---
（以降、各サイクルの改善計画を追記）

## サイクル 2 改善計画（REVIEW_LOG R1 より）
1. **数値の完全保持**: JSON/YAML/CSV で `String(Number(raw)) !== raw` となる数値は表記ごと保持（LosslessNumber / BigInt）。`1.10` `1e2` `-0.0` も原文どおり出力。
2. **YAML の堅牢化**: 展開後サイズ（ノード数＋文字数）上限、`|+` の末尾改行、引用符付きキーの特別扱い廃止、フロー構文のインクリメンタル走査（O(n)）。往復性質テストを追加。
3. **Diff**: 大きな入力は patience 方式（両側で一意な行をアンカー）で分割してから Myers を適用し、全行「変更」表示を防ぐ。改行コード・末尾改行の違いを通知し、unified に `\ No newline at end of file`。警告は複数同時に表示。
4. **正規表現**: Worker 実行＋2 秒タイムアウトで強制終了（ReDoS 対策）。空の置換文字列を正しく扱う。
5. **UX**: ツール切替時に入力を保持（DOM キャッシュ、永続化はしない）＋リセットボタン。ビットフラグをバイト単位表示。SVG アイコン。文字差分の意味的クリーンアップ。
6. **その他**: 0〜99 年の日付、Hex の xxd 誤判定、CSV キー衝突の警告、壊れた localStorage でも起動できるようにする。

## サイクル 3 改善計画（R1 残り＋R2）
1. Cron: ローカル TZ の DST で存在しない時刻・重複をスキップ。
2. ハッシュ: File を 1MB ずつスライスして読み、HMAC もインクリメンタルに計算（メモリ・UI 停止を解消）。Hex ダンプは表示範囲だけを読む。
3. 日時: `YYYYMMDD` / `YYYYMMDDhhmmss` の別解釈を併記。時刻・オフセットの範囲を厳密に検証。
4. Unicode: トークナイザ方式のアンエスケープ（`\\` を正しく扱う）、エスケープ側も `\` をエスケープ。孤立サロゲートは日本語のエラーにする。
5. YAML: `a: b: c` をエラーにする。
6. UI: 現在時刻表の差分更新（選択が消えない）、Base64URL のファイル入力のパディング統一、正規表現 Worker の再利用、JSON のエラー位置ジャンプ、かな正規化検索、Ctrl+Shift+C で主出力コピー、Diff の .patch 保存。

## サイクル 4 改善計画（R3 全件＋R2-06）
- 計算量の穴を塞ぐ: Hex 判定をトークン化して線形に、YAML 出力の引数展開を廃止、JSON の行番号をインクリメンタルに計算、数値の長さ制限を撤廃。
- 往復保証の強化: YAML 出力で `<<` `=` 60 進数 `0b` を引用、フロー内の `'` を正しく扱う。Unicode アンエスケープに形式指定（既定: エスケープ側と同じ形式）。CSV unflatten で配列・空コンテナを復元。
- 互換性: Cron の `*` 始まりフィールドの判定を Vixie と同じにし、`7/n` を正規化。Quartz 式（`?` を含む 6 フィールド）は曜日番号を 1=日として解釈。
- 日時: `Date.parse` のフォールバックは RFC 2822 の形だけにする。`+09` オフセット・和暦風の `2024年1月1日 9:00` に対応。
- UI/アクセシビリティ: ナビの差分更新とフォーカスの維持、ピンボタンを `<a>` の外へ。Alt+数字は入力欄では無効。壊れたハッシュでも起動。kvTable は選択中も更新を遅延して必ず反映。主出力の明示（`data-primary`）。モバイルの表レイアウト。`.hint` のコントラスト。
- 性能: Diff は入力が大きいと自動実行を止めてボタン実行にする。ハッシュのアルゴリズム選択。Hex ダンプのオフセット指定。
- テスト: 性能の上限を assert、往復の性質テストの生成器を拡充、E2E でコピー内容を検証。

## サイクル 5 改善計画（R4）
1. 複数ドキュメント YAML の YAML 出力で `---` 区切りを維持（JSON/CSV 出力では配列化し、その旨を警告）。
2. 出力欄に「保存」ボタン（ツールと形式に応じた拡張子）。
3. `?` キー／パレットからショートカット一覧ダイアログ。
4. forced-colors（ハイコントラスト）対応。
5. dist-check 自身のテスト（わざと違反を仕込んだ HTML を検出できるか）。
6. 最終の独立レビュー（3 人目）で、重大・中が 0 件になるまで繰り返す。

## サイクル 6 改善計画（R5 全 15 件）
- 実ツールの出力との互換: `hexdump -C`（`*` 省略行・終端オフセット行）、`hexdump`（16bit LE ワード）、`xxd` を実物のサンプルでテスト。オフセットの増分がバイト数と一致することを判定条件に加え、誤判定を防ぐ。
- 文字コード: テキストファイルは UTF-8（厳格）で読み、失敗したら Shift_JIS で読み直して通知する（全ツール共通の `decodeText`）。CSV 保存は「Excel 向け（BOM 付き）」を選べるようにする。
- 主出力の定義をツール側に持たせる（`primary()`）。Diff は unified diff、Cron は実行予定、JWT はペイロード。`Alt+Shift+C` を併設する。
- ダイアログ・パレットの排他とフォーカスの復帰。macOS では `⌘K` のみ。
- dist-check に `window.open` / `location` への代入の禁止を追加。
