# Offline DevToolbox

**完全オフライン・依存ゼロ・単一 HTML** のエンジニア向けツールボックスです。
`dist/dev-toolbox.html` をブラウザで開くだけで使えます。インストールもサーバーも不要です。

- 外部 CDN・外部フォント・外部スクリプトは一切読み込みません。
- 厳格な Content Security Policy で外部通信（`fetch` / XHR / WebSocket など）を**ブラウザのレベルで遮断**しています。
- 入力した JSON・JWT・パスワードなどは端末の外へ送信されず、ディスクにも保存されません。

## 機能一覧（16 ツール）

### データ変換
| ツール | できること |
|---|---|
| JSON 整形・検証 | 整形・圧縮・キーソート。数値の表記を保持（`1.10` や 20 桁の整数も丸めない）。日本語のエラー表示とエラー位置へのジャンプ。寛容モードではコメントや末尾カンマ付きの JSONC を読める。重複キーを警告 |
| JSON / YAML / CSV 変換 | 入力形式を自動判定して相互変換。YAML 1.2（アンカー、マージキー、ブロックスカラー、複数ドキュメント）、RFC 4180 の CSV（区切り文字の自動判定、引用符内の改行）。ネストのドット区切り平坦化と復元、CSV インジェクション対策 |
| エンコード / デコード | Base64 / Base64URL（UTF-8・ファイル）、URL（3 モード、クエリの分解）、HTML 実体参照、Unicode エスケープ（JS / ES2015 / Python / HTML / U+XXXX）、文字情報（書記素数、UTF-8/16 のバイト列） |
| ケース変換 | camelCase / PascalCase / snake_case / CONSTANT_CASE / kebab-case / dot.case / Title / Sentence / UPPER / lower を複数行まとめて変換（`HTTPServer` のような略語にも対応） |
| 行ソート・重複削除 | 辞書順 / 自然順（file2 < file10）/ 長さ順 / 逆順 / シャッフル、重複削除、空行削除、trim |

### バイナリ・ネットワーク
| ツール | できること |
|---|---|
| Hex ダンプ & ASCII | テキスト、16 進（`xxd` / `hexdump -C` / BSD `hexdump` の出力をそのまま貼れる。`*` 省略行にも対応）、Base64、ファイルを `hexdump -C` 形式で表示。大きなファイルは表示位置を指定して移動 |
| 進数・ビット変換 | 2〜36 進数の相互変換（BigInt）、8〜128bit の幅指定、2 の補数、エンディアン反転、クリックで切り替えられるビットフラグ、IEEE 754（float32/64） |
| ハッシュ / CRC | SHA-256/512/384/1、MD5、HMAC-SHA256/512、CRC-32/32C、CRC-16（7 種）。巨大ファイルも 1MB ずつ読んで計算し、期待値と照合できる |
| IPv4 / CIDR 計算 | ネットワーク、ブロードキャスト、ホスト範囲、マスク、ワイルドカード、/31・/32、種別（RFC1918 など）、包含判定、サブネット分割 |

### 検証・デバッグ
| ツール | できること |
|---|---|
| 正規表現テスター | マッチのハイライト、名前付きを含むキャプチャグループの一覧、置換のプレビュー。Web Worker で実行し、ReDoS は 2 秒で打ち切る |
| テキスト Diff | 行単位＋行内（文字 / 単語）差分、左右・上下表示、空白と大文字小文字の無視、変更箇所のみ表示、改行コード・末尾改行の違いの通知、unified diff のコピーと .patch 保存 |
| JWT デコーダー | ヘッダとペイロードの復号、exp/iat/nbf の日時表示と期限切れの警告、`alg: none` の警告、HS256/384/512 の署名検証 |

### 日時・生成
| ツール | できること |
|---|---|
| Unix 時刻 / 日時変換 | 秒 / ミリ秒 / マイクロ秒 / ナノ秒を自動判定（ナノ秒まで精度を保持）。ISO 8601、JST、UTC、ローカル、RFC 2822、ISO 週、相対時間。YYYYMMDD の別解釈も示す |
| Cron 式パーサー | 日本語での説明と、次回からの実行予定（JST / UTC / ローカル。DST に対応）。6 フィールド（秒）、`L` `W` `#` `?`、`@daily` などのマクロ |
| UUID 生成・解析 | v4、v7（同じミリ秒内でも単調増加）を一括生成。バージョン、バリアント、埋め込み時刻（v1/v6/v7）を解析 |
| パスワード生成 | 暗号論的乱数と棄却サンプリングで偏りなく生成。各文字種を最低 1 文字含める。紛らわしい文字の除外、エントロピー表示 |

## ショートカット

| キー | 動作 |
|---|---|
| `Ctrl+K`（macOS: `⌘K`）または `/` | コマンドパレット（あいまい検索。ひらがな・カタカナ・全角・半角を区別しない） |
| `↑` `↓` `Enter` `Esc` | パレット内の移動、決定、閉じる |
| `Alt+1`〜`Alt+9` | ピン留めした 1〜9 番目のツールを開く |
| `Ctrl+Shift+C` / `Alt+Shift+C`（macOS: `⌘⇧C` / `⌥⇧C`） | 表示中のツールの主な出力をコピー（Diff は unified diff、Cron は実行予定、JWT はペイロード） |
| `?` | ショートカット一覧 |
| `Tab`（入力欄で） | 空白 2 個を挿入（`Esc` → `Tab` でフォーカスを移動） |
| `←` `→`（セグメントボタン上で） | 選択肢を切り替え |

そのほかの操作:
- テーマは「システムに合わせる → ダーク → ライト」の順に切り替わり、選択は記憶されます。
- ★ でツールをピン留めすると、サイドバーの最上段に表示されます。
- ツールを切り替えても、入力内容はそのセッションの間は保持されます。「↺ リセット」で初期状態に戻ります。
- URL の `#/json` のようなハッシュで、特定のツールを直接開けます。
- 出力欄の「保存」でファイルとして保存できます。CSV は既定で BOM 付き（日本語版 Excel 向け）です。
- 読み込んだテキストファイルの文字コード（UTF-8 / Shift_JIS / EUC-JP）は自動判定します。
- パレットの「すべてのツールの入力をクリア」で、保持している入力を解放できます。

## ビルド方法

必要なもの: Node.js 18 以上（外部パッケージは不要）

```bash
npm run build      # = node build.js → dist/dev-toolbox.html を生成
npm test           # 単体テスト（node:test）
npm run check      # 成果物の静的検査（外部 URL・CSP・禁止 API・構文）
npm run e2e        # 実ブラウザ E2E（Playwright と Chrome がある場合のみ。無ければスキップ）
npm run all        # 上の 4 つを順番に実行
```

## ディレクトリ構成

```
build.js              自作バンドラ（CommonJS → 単一 <script>、CSP ハッシュの自動計算）
src/index.html        HTML テンプレート
src/main.js           エントリポイント
src/core/             純粋ロジック（DOM 非依存。Node でそのままテストできる）
  json yaml csv convert encode text hex numbase hash ipv4 regex diff jwt time cron gen
src/ui/               DOM ヘルパ h()、部品、アプリシェル、パレット、検索、トースト、ストレージ、Worker サンドボックス
src/tools/            各ツールの画面（core を呼び出す）
src/styles/           CSS（ファイル名順に結合）
test/unit/            単体テスト
test/dist-check.js    成果物の静的検査
test/e2e/             Playwright による E2E
test/fixtures/        実ツールの出力形式のサンプル（hexdump -C / hexdump / xxd）
review/               各サイクルの独立レビューの全文
```

## セキュリティ設計

- **CSP**: `default-src 'none'`。スクリプトとスタイルは**インライン内容の SHA-256 ハッシュ**だけを許可しています（`'unsafe-inline'` と `'unsafe-eval'` は使いません）。`connect-src` / `form-action` / `base-uri` / `object-src` / `frame-src` は `'none'` です。
- **Trusted Types**: `require-trusted-types-for 'script'` を有効にしているため、`innerHTML` などの文字列を DOM に流し込む API はブラウザが拒否します。唯一のポリシー `dtb-worker` は、正規表現用 Worker の blob URL だけを許可します。
- **DOM の生成**: `h()` ヘルパ（`createElement` と `textContent`）だけを使います。`on*` 属性と外部 `href` は `h()` 自体が拒否します。
- **機械的な検査**: `test/dist-check.js` が、`eval` / `new Function` / `innerHTML` / `fetch` / `XMLHttpRequest` / `WebSocket` などが含まれていないか、外部 URL が無いか、CSP のハッシュが一致しているかを毎回検査します。
- **データの保存**: 保存するのはテーマ、ピン留め、最後に開いたツールだけです。入力内容は保存しません。保存値が壊れていても起動でき、起動に失敗した場合は「設定をリセット」ボタンを表示します。
- **DoS 対策**: YAML の Billion Laughs（展開後サイズの上限）、JSON のネスト上限、正規表現の Worker 隔離とタイムアウト、Diff の計算量上限、巨大ファイルの分割読み込み。
- **プロトタイプ汚染対策**: `__proto__` などのキーは `Object.defineProperty` で通常のプロパティとして設定します。

設計判断の一覧は [DECISIONS.md](DECISIONS.md) を参照してください。

## ドキュメント

- [SPEC.md](SPEC.md) … 設計と、各サイクルの改善計画
- [DECISIONS.md](DECISIONS.md) … 仕様上の判断の記録
- [REVIEW_LOG.md](REVIEW_LOG.md) / [BUG_REPORT.md](BUG_REPORT.md) … レビューの指摘と不具合の記録
- [IMPROVEMENT_SUMMARY.md](IMPROVEMENT_SUMMARY.md) … サイクルごとの改善のまとめ

## 既知の制限
- JWT の署名検証は HS256/384/512 のみです（RS/ES は復号のみ）。
- YAML の明示キー（`? `）と、1024 文字を超える暗黙キーの YAML 1.1 互換には対応していません。
- GNU `od` の出力形式は Hex ダンプの入力として解釈しません（`xxd` か `hexdump -C` を使ってください）。
- 1MB を超える Diff の「比較する」は数秒かかることがあります（自動比較は 200K 文字で止まります）。

## ライセンス

[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/deed.ja)（パブリックドメイン）。自由に使用・改変・再配布できます。
外部ライブラリは一切含まず、実行時の依存もありません（E2E テストでのみ、手元に Playwright があれば使用します）。
