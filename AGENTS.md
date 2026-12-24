# AGENTS.md — 5ketch

このリポジトリを触るエージェント / 将来の自分向けの運用ガイド。変更前に必ず一読すること。

## 目的

- 個人用の p5.js 制作環境（**ローカル制作モード**）と、その作品を載せる静的ポートフォリオ（**Web公開モード**）を 1 リポジトリで提供する。
- サーバー常駐・DB・認証は持たない。公開先は **GitHub Pages**（静的 `dist/`）。
- 参考: [koya-kimura/p5-editor](https://github.com/koya-kimura/p5-editor)（作品=1ディレクトリ、共通 lib、相対パスで動く静的スケッチ）。UI は提供されたデザインプロトタイプ準拠（1px 罫線・余白/角丸/影なし・文字極少）。

## コマンド

```bash
npm run dev        # ローカル制作モード（Vite dev + ローカル API, localhost:5173 のみ）
./start.command    # macOS: 依存確認 → 空きポートで dev 起動 → ブラウザを開く（Finder でダブルクリック可）
npm run build      # vite build → build-static（public のみ）→ verify-dist
npm run preview    # ビルド済み dist の静的プレビュー（localhost:4173、編集 UI なし）
npm run check      # tsc --noEmit + node --test
npm run test       # ユニットテストのみ
npm run new -- "Title"   # 下書き作品を CLI 作成
npm run vendor:p5  # node_modules/p5 から libs/ へ p5 を再コピー
```

Node は 24（`.nvmrc`、`>=22.12`）。依存追加は lockfile 更新のため `npm install -D <pkg>`。**エディタ系依存は必ず devDependencies**（本番バンドルに入れない）。

## 絶対に守る境界（不変条件）

1. **公開モードに編集系を残さない**
   - 編集 UI・API クライアント・CodeMirror は `src/local/` のみ。`src/app/` や `shared/` から `src/local/*` を import しない。
   - `src/main.ts` は `if (__LOCAL__)` の動的 import でのみ `src/local/boot` を読む。`__LOCAL__` は `vite.config.ts` が `command === 'serve'` のときだけ true にする。
   - ローカル専用 CSS は `src/styles/studio.css`（`src/local/` からのみ import）。`base.css` に編集 UI のスタイルを置かない。
   - `npm run build` の `verify-dist` が `dist/` のエディタ/API マーカー・CodeMirror・非公開 ID を検査して失敗する。検査を緩めたりマーカーを削除したりしない。

2. **ローカル API は dev サーバー限定・localhost 限定**
   - `server/local-plugin.mjs` は `apply: 'serve'` の Vite プラグイン。`vite build` からは一切呼ばれない。
   - ガードを弱めない: `Host` / `Origin` / `Sec-Fetch-Site` / `remoteAddress` がループバックであること、`x-5ketch-local: 1` 必須、`/api` に CORS ヘッダを付けない。
   - パスは必ず `resolveInside()` を通す。ID / ファイル名は `shared/validate.mjs` の正規表現で検証し、`..`・スラッシュ・NUL・symlink を拒否。`path.join` を直接使わない。
   - 書き込みは `writeFileAtomic`、サイズ上限は `LIMITS`。新しいエンドポイントにも同じ制約を適用する。
   - `vite --host 0.0.0.0` 等で LAN 公開しない（README にも明記）。

3. **非公開作品・内部ファイルを公開ビルドへ入れない**
   - 公開対象は `sketch.json` の `public === true` のみ。`scripts/build-static.mjs` は `sketch.json` をコピーせず、生成マニフェスト `dist/data/sketches.json` に非公開情報を入れない。
   - dev の `/data/sketches.json` と `sketches/<id>/__preview.html` は仮想ルート（`server/local-plugin.mjs`）。実ファイルとして `sketches/` に置かない。
   - `showCode` は閲覧 UI の表示フラグ。実行 JS は配信されるので「ソース秘匿」と説明しない。
   - リポジトリが公開だと下書きソースも GitHub 上では見える。秘密情報・公開不可アセットをコミットしない。

4. **プレビューは sandbox iframe で隔離**
   - iframe は `src/app/util.ts` の `createSketchFrame()` を使い、`sandbox="allow-scripts allow-downloads allow-pointer-lock"` を維持。`allow-same-origin` を足さない。
   - 静的 GET（`/sketches/*`、`/libs/*`）だけ `Access-Control-Allow-Origin: *`（sandbox iframe のフォント/JSON 読み込みに必要）。`/api` には付けない。

5. **p5 は 1.11.x 固定・同梱**
   - `libs/p5.min.js` / `libs/p5.sound.min.js` は p5 1.11.13 パッケージ由来（devDependency `p5` を `npm run vendor:p5` でコピー）。p5 2.x は互換性がないため上げない。CDN 読み込みにしない（オフライン開発のため）。

## ディレクトリと責務

| パス | 責務 | 公開ビルドに含まれるか |
|---|---|---|
| `sketches/<id>/` | 作品データ。`sketch.json` + ルート直下 `.js`（`files` 順 = タブ順 = 実行順）+ `assets/` | `public:true` のみ（`sketch.json` は除く） |
| `sketches/_template/sketch.js` | 新規作品の雛形 | 含まれない |
| `libs/` | `registry.json` とライブラリ実体。p5 コアは `builtin` | 公開作品が使うローカル lib + builtin のみ `dist/libs/` |
| `shared/` | ブラウザ/Node 共用の純粋ロジック（`licenses` / `validate` / `runtime`）。Node API・DOM 依存を持ち込まない | バンドルされる |
| `server/store.mjs` | fs 操作、検証、パス封じ込め、マニフェスト、実行 HTML 生成 | 含まれない |
| `server/local-plugin.mjs` | dev 専用 HTTP ミドルウェア（`/api`、`/data/sketches.json`、`/sketches`、`/libs`） | 含まれない |
| `src/app/` | 公開共通 UI（ギャラリー、ビューア、テーマ、RO コード表示、ルーター） | 含まれる |
| `src/local/` | エディタ（`studio.ts`）、API クライアント（`api.ts`）、ローカルルーター（`boot.ts`） | **含まれない** |
| `src/styles/base.css` | テーマ変数・公開共通レイアウト | 含まれる |
| `src/styles/studio.css` | エディタ・ドロワー内ローカル UI | 含まれない |
| `scripts/` | `build-static` / `verify-dist` / `new-sketch` / `vendor-p5` | — |
| `tests/` | `node:test`。fixture は `tests/helpers.mjs` で一時ディレクトリに作成 | — |

## データ規約

- **作品 ID**: `^[a-z0-9][a-z0-9-]{1,62}$`。新規は `YYYY-MM-DD-<slug>`（衝突時 `-2`）。ディレクトリ名 = ID。UI から変更不可。
- **コードファイル名**: `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.js$`。作品ルート直下のみ（サブディレクトリ不可）。最低 1 ファイル。並び順は `sketch.json` の `files`。
- **アセット名**: `^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$`。アップロード時 `sanitizeAssetName` で変換し、`assets/` 直下に保存。許可拡張子は `ASSET_EXTS`（`shared/validate.mjs`）。`.js` はタブ追加へ回す。
- **ライブラリ ID**: `^[a-z0-9][a-z0-9-]{0,40}$`。ローカルは `src: "libs/<file>.js"`、リモートは `url: "https://..."`。p5 のみ `builtin: true` で先頭固定・削除不可。`sketch.json.libraries` に p5 は保存しない。
- **メタデータ**: `normalizeMeta()` が唯一の正規化経路。`id` と `files` はファイル API 側が所有し、`saveSketchMeta` は `files` を無視する。boolean は厳密に boolean のみ採用。tags は最大 12（各 24 文字、重複除去）。
- **ライセンス**: `shared/licenses.mjs` の ID のみ（`CC0-1.0`, `CC-BY-4.0`, `CC-BY-SA-4.0`, `CC-BY-NC-4.0`, `MIT`, `ARR`）。追加時は同ファイルに `id / short / name / url` を追加。
- **実行順**: `p5（builtin） → ON のライブラリ（registry 順） → コードタブ（files 順）`。`shared/runtime.mjs` の `runtimeLibs` / `renderRuntimeHtml` が唯一の生成元。dev は `sketches/<id>/__preview.html`、本番は `sketches/<id>/index.html`（どちらも `../../libs/<file>` と `./<tab>.js` を参照）。
- **classic script 前提**: 作品コードは import/export なしのグローバル共有。ES module にはしない。
- **ライブラリのリモート URL**: http(s) のみ、credentials 含む URL は拒否。ビルド時はコピーせず URL のまま。

### スキーマや API を変えるとき

同時に更新する: `shared/validate.mjs` / `shared/runtime.mjs`（必要なら）→ `server/store.mjs` → `server/local-plugin.mjs` → `src/app/types.ts` → `src/local/api.ts` / `studio.ts` → `tests/*.test.mjs` → `scripts/build-static.mjs` / `verify-dist.mjs` → `README.md` / `AGENTS.md`。新 API には必ずガード・検証・テストを付ける。

## UI / デザイン規約

- 余白（レイアウトの gap）・角丸・影は使わない。区切りは 1px の罫線。ラベルは短い英字 / 記号中心。プロトタイプのトーンを維持する。
- 色は必ず CSS 変数（`--bg --surface --border --text --muted --accent --accent-text --syn-kw --syn-fn --syn-str --syn-num --syn-com`）。新しい色をハードコードしない。iframe 内のスケッチ背景 `#000` は例外。
- テーマ既定値は `src/app/theme.ts` の `THEME_TOKENS` と `base.css` の `:root` の両方を同期。保存キーは `5ketch.theme.v1`（`localStorage`、ブラウザごと）。
- UI テキストは日本語にしない（プロトタイプ同様の短い英字）。ドキュメントは日本語。
- ヘッダーは高さ 40px 固定、ドロワーは右 280px 固定、トーストは右下。公開ヘッダーに編集系ボタン（META/LIB/FILES/EDIT 等）を出さない。
- CodeMirror のテーマは `src/local/studio.ts`。色は CSS 変数参照で定義する。

## ブランチ / 複数 PC

- `main` = 常に公開可能。push で `.github/workflows/deploy.yml`（check → build → Pages）が走る。
- 作業は `work/<topic>` ブランチ + PR（`.github/workflows/ci.yml` が check + build）。小さな修正は main 直でも可。大きな変更・依存更新・構成変更は必ずブランチ。
- 作業開始: `git fetch --prune && git switch main && git pull --ff-only` → `git switch -c work/<topic>`（既存なら switch）。
- 作業終了: `npm run check && npm run build` → commit → push → PR → merge → main を pull。
- `node_modules/`、`dist/`、`.env*` はコミットしない。`public:false` の下書きは main に置いてもサイトには出ないが、公開リポジトリではソースが閲覧可能。
- GitHub Pages 初期設定はリポジトリ Settings → Pages → Source: **GitHub Actions**。`base: './'` とハッシュルーティングを崩さない（サブパス `/repo/` で動く）。

## テストと確認

変更後に必須:

```bash
npm run check   # tsc --noEmit + node --test（validate / store / plugin の 14+ テスト）
npm run build   # build-static + verify-dist まで通ること
```

- パス検証・新 API・ビルドフィルタを触ったら `tests/` にテストを追加（fixture は `makeFixture()` の一時ディレクトリを使い、実リポジトリの `sketches/` を汚さない）。
- ローカル UI を触ったら `npm run dev` で確認: ギャラリー → エディタ（保存 `Cmd/Ctrl+S`、`Cmd/Ctrl+Enter` で再実行）→ LIB トグル → META 保存 → 削除。Playwright 等で自動化する場合は一時作品を作り、終了時に削除する。
- 公開 UI / ビルドを触ったら `npm run build && npm run preview` で「NEW/META/LIB/FILES/EDIT が無い」「`public:false` が無い」「`/api` が無い」「iframe 内で p5 作品が動く」を確認。
- 既知の無害なログ: sandbox iframe 内で p5 がセンサー機能を検出しようとして "Permissions policy violation: accelerometer…" を出すことがある（機能に影響なし）。

## 触るな / 注意

- `verify-dist` の禁止マーカー検査を回避するために文字列を難読化・分割しない。
- dev サーバーを LAN 公開する設定（`host: true`、`--host`）に変えない。
- 作品ディレクトリ内の実ファイルを直接 API 経由以外で書き換えるスクリプトを足さない（必ず `server/store.mjs` を通す）。
- `libs/` の p5 同梱ファイルを手で編集しない（`npm run vendor:p5` で再生成）。
- 参考リポジトリの 133MB  assets や `.command` スクリプトは取り込まない（このリポジトリの構成は上記が正）。
