# 5ketch

自分専用の p5.js 制作環境兼ポートフォリオサイト（マイ・OpenProcessing）。
サーバー・DB・認証なしで、**1つのリポジトリ**から次の2モードを実現します。

| モード | 起動 / 入口 | できること |
|---|---|---|
| ローカル制作モード | `npm run dev` → <http://localhost:5173> | ブラウザでコード編集・保存、複数タブ、アセット/JS アップロード、ライブラリ登録・ON/OFF、メタデータ編集、作品の作成・削除、テーマ変更 |
| Web公開モード（静的） | `npm run build` → `dist/` を GitHub Pages へ | `public: true` の作品だけを掲載。再生、ライセンス表示、`showCode: true` の作品のみ読み取り専用コード閲覧、テーマ変更 |

`public: false` の下書きやエディタ・ローカル API は、公開ビルドに一切含まれません（`verify-dist` が検査）。

## 必要環境

- Node.js 24（`.nvmrc`。`>= 22.12` で動作）
- npm

## クイックスタート（新しい PC）

```bash
git clone <YOUR_REPO_URL> 5ketch
cd 5ketch
npm ci
npm run dev
# → http://localhost:5173 を開く（localhost 専用）
```

p5.js（1.11.13）と p5.sound（1.0.1）は `libs/` に同梱済みです。`libs/p5.min.js` を入れ直したい場合のみ `npm run vendor:p5` を実行します。

### macOS でダブルクリック起動

Finder から `start.command` をダブルクリックすると、Node.js の確認 → 未導入なら `npm ci` → 空きポート（5173〜5180）で `npm run dev` 起動 → ブラウザを自動で開く、までを実行します。終了は Terminal 上で `Ctrl + C`。

- すでに 5ketch が起動していれば、その URL をブラウザで開くだけです。
- 初回のみ「開発元を確認できない」と表示された場合は、`start.command` を右クリック →「開く」を選んでください（以降はダブルクリックで起動できます）。
- 5173 が別アプリに使われていても、自動で 5174 以降の空きポートを選びます。

## コマンド

| コマンド | 内容 |
|---|---|
| `npm run dev` | ローカル制作モード（Vite dev server + ローカル API）。`localhost` のみ |
| `npm run build` | `vite build` → 公開作品だけを `dist/` に生成 → `verify-dist` で漏えい検査 |
| `npm run preview` | ビルド済み `dist/` を静的プレビュー（localhost でも編集 UI なし） |
| `npm run check` | TypeScript 型チェック + ユニットテスト（`node --test`） |
| `npm run test` | ユニットテストのみ |
| `npm run new -- "作品名"` | CLI から下書き作品を作成（`sketches/<日付-slug>/`、非公開） |
| `npm run vendor:p5` | `node_modules/p5` から `libs/p5.min.js` 等を再コピー |

## ローカル制作モードの使い方

### 作品の作成・削除

- ギャラリー左上の `+ NEW`、または `npm run new -- "Title"` で作成。ID は `YYYY-MM-DD-slug`、タイトルは後から変更できます。
- ギャラリーのカードをクリック → エディタへ。ホバー（タッチ端末は常時表示）の `▶` → ビューアへ。
- 削除はエディタの `META` → `DELETE SKETCH`（確認あり・元に戻せません）。

### エディタ

- **タブ**: 複数の `.js` ファイルを上部タブで切替。`+` で追加、タブをダブルクリック（または `F2`）でインラインリネーム、`×` で削除（最後の 1 ファイルは削除不可）。
- **保存**: `Cmd/Ctrl + S`、またはステータスバーの `DIRTY`/`SAVED` をクリック。未保存のままプレビュー実行や画面移動をしようとすると自動保存されます。
- **プレビュー**: `▶ PLAY` または `Cmd/Ctrl + Enter` で全ファイルを保存してプレビュー再実行。コードは**保存済みの内容**が実行されます。プレビューは sandbox iframe で隔離実行されます。
- **表示モード**: `CODE`（エディタのみ）/ `SPLIT`（左右）/ `FULL`（プレビューのみ）。最後のモードはブラウザに記憶されます。
- CodeMirror 6 により行番号、JS シンタックスハイライト、コード折りたたみ（行番号横の矢印）、Undo/Redo、括弧補完が使えます。
- `Esc` で開いているドロワーを閉じます。

| ショートカット | 動作 |
|---|---|
| `Cmd/Ctrl + S` | 全ファイル + メタデータを保存 |
| `Cmd/Ctrl + Enter` | 保存してプレビュー再実行 |
| `F2` / タブをダブルクリック | アクティブファイル名を変更 |
| `Esc` | ドロワー / コードパネルを閉じる |

### 右ドロワー

- **META**: タイトル、作成日、タグ（カンマ区切り）、ライセンス、`PUBLIC`、`CODE VIEW`、ID コピー、作品削除。変更はフォーカスが外れたタイミングで即保存されます。
- **LIB**: ライブラリの ON/OFF スイッチ。`+ .JS` でローカルの `.js` を `libs/` に登録、URL 入力 + `+` でリモート登録。`×` で登録解除（`libs/` のファイルと全作品の ON 設定からも除去）。
- **FILES**: アセットのドラッグ＆ドロップ / 選択アップロード。`.js` をアップロードすると新しいコードタブになります。`COPY` で `assets/<name>` をクリップボードへコピー、`×` で削除。
- **SET**: 全 UI カラー（12 個の CSS 変数）をカラーピッカーで変更。`localStorage`（キー `5ketch.theme.v1`）に保存され、`RESET` で既定値に戻ります。テーマはブラウザごとで、リポジトリには保存されません。

### コード規約（p5 グローバルモード）

- `import` / `export` は不要（というより使えません）。各ファイルは **classic script** として次の順に読み込まれます。

  ```
  p5.js（必須・常に先頭） → ON のライブラリ（libs/registry.json の順） → コードタブ（files 配列 = タブ順）
  ```

- トップレベルの `const` / `class` / `function` は後続ファイルからそのまま参照できます（例: `sketch.js` から `Easing.outCubic(t)` や別タブの関数を呼ぶ）。
- アセットは実行ページからの相対パスで参照します（例: `loadImage('assets/My_Dot_1.png')`、`loadJSON('assets/data.json')`）。
- アセットのファイル名はアップロード時に URL 安全な ASCII 名へ変換されます（`My Photo (1).PNG` → `My_Photo_1.png`）。同名は `-2` が付きます。
- 対応アセット拡張子: `png jpg jpeg gif webp svg ttf otf woff woff2 json csv txt frag vert glsl mp3 wav ogg m4a mp4 webm`（1 ファイル最大 20MB）。`.js` はコードタブへ。
- ライブラリ: 同梱の `Easing.js` と `p5.sound.js` が最初から登録済みです。自作クラスは `libs/` に `.js` として置き、LIB で登録 → スイッチ ON するだけでグローバルに使えます（例: `libs/easing.js`）。リモート URL のライブラリは CDN 等から直接読み込まれます（オフラインでは使えません）。

## データ構造

```
5ketch/
├─ sketches/                    # 作品（Git 管理）
│  ├─ _template/sketch.js       # 新規作成時の雛形（_ 始まりは作品として扱わない）
│  └─ 2026-12-24-lattice/       # 1 作品 = 1 ディレクトリ（ID = ディレクトリ名）
│     ├─ sketch.json            # メタデータ
│     ├─ sketch.js              # コードタブ（ルート直下の .js、順序 = タブ順）
│     ├─ lattice.js
│     └─ assets/                # 画像・フォント・JSON 等
├─ libs/                        # ライブラリ登録庫（Git 管理）
│  ├─ registry.json
│  ├─ p5.min.js                 # p5 1.11.13（LGPL-2.1, libs/p5.LICENSE.txt）
│  ├─ p5.sound.min.js           # p5.sound 1.0.1
│  └─ easing.js                 # 自作グローバルライブラリの例
├─ shared/                      # ブラウザ / Node 共用の純粋ロジック（検証・実行HTML・ライセンス）
├─ server/
│  ├─ store.mjs                 # ファイル I/O・検証・パス封じ込め・マニフェスト
│  └─ local-plugin.mjs          # dev 専用 Vite プラグイン（/api, 実行HTML, 静的配信）
├─ src/
│  ├─ app/                      # 公開にも含まれる UI（ギャラリー / ビューア / テーマ / RO コード表示）
│  ├─ local/                    # ★ローカル専用（エディタ / API クライアント）→ 本番で除去
│  ├─ styles/base.css           # 公開共通 CSS（テーマ変数・レイアウト）
│  └─ styles/studio.css         # ★ローカル専用 CSS
├─ scripts/                     # build-static / verify-dist / new-sketch / vendor-p5
├─ tests/                       # node:test（検証・ストア・API ガード・パストラバーサル）
├─ .github/workflows/           # ci.yml（PR）/ deploy.yml（main → Pages）
├─ start.command                # macOS 用ローカル起動スクリプト（ダブルクリック）
├─ AGENTS.md                    # エージェント・将来の自分向けの境界/規約
├─ index.html / vite.config.ts / tsconfig.json / package.json
```

### `sketch.json`

```json
{
  "id": "2026-12-24-lattice",
  "title": "LATTICE_01",
  "createdAt": "2026-12-24",
  "tags": ["grid", "generative"],
  "license": "MIT",
  "public": true,
  "showCode": true,
  "libraries": ["easing"],
  "files": ["sketch.js", "lattice.js"]
}
```

- `public`: `true` の作品だけが `dist/` に含まれます。dev のギャラリーでは `public: false` は `DRAFT` 表示。
- `showCode`: `false` にすると公開側の `CODE` ボタン（閲覧 UI）が出ません。**実行用 JS 自体は配信される**ため、ソース秘匿の仕組みではありません。
- `libraries`: ON にしたライブラリ ID（`p5` は暗黙で常に先頭）。
- ライセンス: `CC0-1.0` / `CC-BY-4.0` / `CC-BY-SA-4.0` / `CC-BY-NC-4.0` / `MIT` / `ARR`（All Rights Reserved）。
- **注意**: リポジトリを公開設定にすると、`public: false` の下書きも GitHub 上では誰でも閲覧できます。`public: false` は「サイトに載せない」という意味です。認証情報や公開不可の素材はコミットしないでください。

### `libs/registry.json`

```json
{
  "libraries": [
    { "id": "p5", "name": "p5.js", "src": "libs/p5.min.js", "version": "1.11.13", "builtin": true },
    { "id": "p5-sound", "name": "p5.sound.js", "src": "libs/p5.sound.min.js", "version": "1.0.1", "builtin": false },
    { "id": "easing", "name": "Easing.js", "src": "libs/easing.js", "version": "1.0.0", "builtin": false }
  ]
}
```

リモートライブラリは `src` の代わりに `"url": "https://..."` を持ちます。ビルド時は公開作品が実際に使うローカルライブラリだけを `dist/libs/` にコピーします。

## GitHub Pages への公開手順

1. GitHub にリポジトリを作成（例: `5ketch`）し、`main` ブランチを push します。
2. リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選択します。
3. 以後 `main` に push すると `.github/workflows/deploy.yml` が `check`（型 + テスト）→ `build` → `verify-dist` → Pages デプロイを実行します。初回や手動実行は Actions タブの **Deploy GitHub Pages → Run workflow**。
4. 公開 URL は `https://<user>.github.io/<repo>/`。`base: './'` とハッシュルーティングにより、リポジトリ名（サブパス）に依存せず動作します。作品個別 URL は `https://<user>.github.io/<repo>/#/sketch/<id>`。
5. ローカルで公開物を確認する場合は `npm run build && npm run preview`（<http://localhost:4173>）。このモードには編集 UI / API はありません。

## ブランチ運用（複数 PC）

- **`main`**: 常に公開可能な状態。push で自動デプロイ。小さな修正は直接でも可。
- **`work/<topic>`**: 機能追加・構成変更・実験用。GitHub で PR を作成し、CI（`npm run check` + `npm run build`）が通ってから `main` へマージします。
- 推奨設定: `main` を Protect し、`Require status checks` に CI の `check` を指定（自分の PR はマージ可）。
- 下書き作品は `public: false` のまま `main` に置いてもサイトには出ません。作業中のアプリ本体を壊さないよう、大きめの変更はブランチへ。

```bash
# 作業開始（別 PC でも同じ）
git fetch --prune
git switch main && git pull --ff-only
git switch -c work/your-topic       # または既存の work/xxx を switch

# 作業終了
npm run check && npm run build
git add -A && git commit -m "feat: ..."
git push -u origin work/your-topic  # PR 作成 → CI → merge
git switch main && git pull --ff-only
```

## セキュリティ / 設計メモ

- 書き込み API は `npm run dev` の Vite プラグイン内にのみ存在し、本番ビルドには含まれません（`src/local/` と `server/` は dev 専用）。
- dev サーバーは `localhost` にバインド。API はループバック接続・`Host`・`Origin`・`Sec-Fetch-Site`・カスタムヘッダ `x-5ketch-local: 1` を検証します。**`--host 0.0.0.0` 等で LAN に公開しないでください。**
- パスは ID / ファイル名のホワイトリスト検証に加え、`path.resolve` 後のルート内チェックと symlink 拒否を実施。ファイル書き込みは一時ファイル + rename のアトミック書き込み、サイズ上限あり（コード 1MB / ライブラリ 8MB / アセット 20MB）。
- プレビュー iframe は `sandbox="allow-scripts allow-downloads allow-pointer-lock"`（`allow-same-origin` なし）で親ページ・API から隔離。実行に必要な静的 GET（`/sketches/*`、`/libs/*`）のみ `Access-Control-Allow-Origin: *` を返します。
- `verify-dist` は、`dist/` に非公開作品・`sketch.json`・API 文字列・CodeMirror / エディタコードが含まれていないことを検査し、1 件でもあればビルドを失敗させます。
- テーマカラーは `localStorage` のみ。作品コードは sandbox iframe 内のため親の `localStorage` や dev API にアクセスできません。

## 参考

- 作品ディレクトリ・共通ライブラリ・テンプレート運用の考え方は [koya-kimura/p5-editor](https://github.com/koya-kimura/p5-editor) を参考にしています。
- UI のレイアウト・トークン・操作感は提供されたデザインプロトタイプを正としています。
