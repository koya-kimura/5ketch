# AGENTS.md — 5ketch

このリポジトリを触るエージェント / 将来の自分向けの運用ガイド。変更前に必ず一読すること。

## 目的

- 個人用の p5.js 制作環境（**ローカル制作モード**）と、その作品を載せる静的ポートフォリオ（**Web公開モード**）を 1 リポジトリで提供する。
- サーバー常駐・DB・認証は持たない。公開先は **GitHub Pages**（静的 `dist/`）。
- 参考: [koya-kimura/p5-editor](https://github.com/koya-kimura/p5-editor)（作品=1ディレクトリ、共通 lib、相対パスで動く静的スケッチ）。UI は白地・黒文字・固定シグナル `#0f0` のミニマルデザイン（余白/角丸/影なし・囲い/罫線は最小限・文字極少・操作アイコンは SVG）。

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
   - パスは必ず `resolveInside()` を通す。ID / ファイル名 / アセットのフォルダ名は `shared/validate.mjs` の正規表現・サニタイザで検証し、`..`・スラッシュ・NUL・symlink を拒否。`path.join` を直接使わない。
   - 書き込みは `writeFileAtomic`、サイズ上限は `LIMITS`。新しいエンドポイントにも同じ制約を適用する。
   - `vite --host 0.0.0.0` 等で LAN 公開しない（README にも明記）。

3. **非公開作品・内部ファイルを公開ビルドへ入れない**
   - 公開対象は `sketch.json` の `public === true` のみ。`scripts/build-static.mjs` は `sketch.json` をコピーせず、生成マニフェスト `dist/data/sketches.json` に非公開情報を入れない。
   - dev の `/data/sketches.json` と `sketches/<id>/__preview.html` は仮想ルート（`server/local-plugin.mjs`）。実ファイルとして `sketches/` に置かない。
   - `showCode` は閲覧 UI の表示フラグ。実行 JS は配信されるので「ソース秘匿」と説明しない。
   - リポジトリが公開だと下書きソースも GitHub 上では見える。秘密情報・公開不可アセットをコミットしない。

4. **プレビューは sandbox iframe で隔離**
   - iframe は `src/app/util.ts` の `createSketchFrame()` を使い、`sandbox="allow-scripts allow-downloads allow-pointer-lock"` を維持。`allow-same-origin` を足さない。
   - 静的 GET（`/assets/*`、`/sketches/*`、`/libs/*`）だけ `Access-Control-Allow-Origin: *`（sandbox iframe のフォント/JSON/画像読み込みに必要）。`/api` には付けない。

5. **p5 は 1.11.x 固定・同梱**
   - `libs/p5.js` / `libs/p5.min.js` / `libs/p5.sound.min.js` は p5 1.11.13 パッケージ由来（devDependency `p5` を `npm run vendor:p5` でコピー）。p5 2.x は互換性がないため上げない。CDN 読み込みにしない（オフライン開発のため）。**dev プレビュー（`buildRuntimePreviewHtml`）は引数チェック FES が有効な非圧縮 `libs/p5.js` を読み、公開ビルド（`build-static.mjs`）は `libs/p5.min.js` をコピーする**（`p5.min.js` は FES が無効で `circle()` の引数不足なども警告しない）。`p5.js` は `addLocalLibrary` で上書き禁止（`RESERVED_NAME`）。

## ディレクトリと責務

| パス | 責務 | 公開ビルドに含まれるか |
|---|---|---|
| `sketches/<id>/` | 作品データ。`sketch.json` + ルート直下 `.js`（`files` 順 = タブ順 = 実行順）+ `thumb.webp`（旧 per-sketch `assets/` は廃止） | `public:true` のみ（`sketch.json` は除く） |
| `sketches/_template/sketch.js` | 新規作品の雛形（`background(0)` の最小コード。`DEFAULT_SKETCH` も同内容） | 含まれない |
| `assets/` | **全スケッチ共有アセット**。フォルダ（例 `images/`, `fonts/`、ネスト可）とファイル。素材は公開前提 | 全ファイルを `dist/assets/` へコピー（アプリは `dist/_app/`） |
| `libs/` | `registry.json` とライブラリ実体。p5 コアは `builtin` | 公開作品が使うローカル lib + builtin のみ `dist/libs/` |
| `shared/` | ブラウザ/Node 共用の純粋ロジック（`licenses` / `validate` / `runtime` / `ui`）。Node API・DOM 依存を持ち込まない。`renderRuntimeHtml({ thumbnailBridge })` は dev プレビュー用の撮影ブリッジを任意で注入 | バンドルされる |
| `server/store.mjs` | fs 操作、検証、パス封じ込め、マニフェスト、実行 HTML 生成 | 含まれない |
| `server/local-plugin.mjs` | dev 専用 HTTP ミドルウェア（`/api`、`/data/sketches.json`、`/sketches`、`/libs`） | 含まれない |
| `src/app/` | 公開共通 UI（`gallery.ts` / `gallery-boids.ts` / `gallery-params.ts` の Boids 円形シーン・サイズパラメータ・パラメータパネルと保存、`icons.ts`、ビューア、読み取り専用コード表示、ルーター） | 含まれる |
| `src/local/` | エディタ（`studio.ts`）、CodeMirror テーマ/ハイライト/検索トグル（`editor-config.ts`）、コンソールパネル（`console-bridge.ts` / `console-panel.ts`）、境界リサイズ（`layout-resize.ts`）、確認・入力モーダル（`modal.ts`）、UI スケール定数（`shared/ui.mjs`）、API クライアント（`api.ts`）、ローカルルーター（`boot.ts`）、クイックピック（`quick-pick.ts`）、ショートカット定義（`shortcuts.ts`）、フレーム撮影（`thumbnail.ts`） | **含まれない** |
| `src/styles/base.css` | 共通カラー変数・公開共通レイアウト | 含まれる |
| `src/styles/studio.css` | エディタ・ドロワー内ローカル UI | 含まれない |
| `scripts/` | `build-static` / `verify-dist` / `new-sketch` / `vendor-p5` / `capture-thumbnails` | — |
| `tests/` | `node:test`（`gallery-boids` / `gallery-params` / `console-panel` / `layout-resize` / `validate` / `store` / `plugin` のテスト）。fixture は `tests/helpers.mjs` で一時ディレクトリに作成 | — |

## データ規約

- **作品 ID**: `^[a-z0-9][a-z0-9-]{1,62}$`。新規は `YYYY-MM-DD-<slug>`（衝突時 `-2`）。ディレクトリ名 = ID。UI から変更不可。
- **コードファイル名**: `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.js$`。作品ルート直下のみ（サブディレクトリ不可）。最低 1 ファイル。並び順は `sketch.json` の `files`。
- **共有アセット（`assets/**`）**: ルートはリポジトリ直下の `assets/` で全スケッチ共有。フォルダ名 `^[A-Za-z0-9][A-Za-z0-9_-]{0,40}$`（`sanitizeAssetDirName`、最大 8 階層）、ファイル名 `^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$`（`sanitizeAssetName`、拡張子は `ASSET_EXTS` のみ、`.js` はタブ追加へ）。API は `/api/assets` 系: `GET /api/assets`（`{folders, assets}`、`path` は `assets/` からの相対）、`POST /api/assets`（`x-folder` + `x-filename`、`uploadAsset(root, folder, name, buffer)`）、`POST /api/assets/folders`（`createAssetFolder`）、`POST /api/assets/rename`（`{from,to}` → `renameAssetPath` がファイル/フォルダを判定、移動先の親フォルダは自動作成、同名は `ASSET_EXISTS`）、`GET /api/assets/usage?path=`（`assetUsage`）、`DELETE /api/assets?path=`（`deleteAssetPath`、フォルダは再帰削除）。旧 per-sketch の `uploadAsset/renameAsset/deleteAsset/listAssets(root,id)` と `/api/sketches/:id/assets` は削除済み。
- **参照書き換え / 利用スケッチ検出**: `renameAssetPath` は全スケッチのコードファイルを走査し、境界付き正規表現で `assets/<from>`（ファイルは前後境界、フォルダは `assets/<from>/` プレフィックス）を `assets/<to>` に置換してアトミック保存。`referencesUpdated: [{sketchId,file,content}]` を返すので、現在開いているスケッチは `studio.ts` の `applyAssetReferenceUpdates` でバッファ・CodeMirror・プレビューを同期する。**静的リテラルのみ**が対象（文字列連結・テンプレート補間・`libs/`・アセット内の参照は追従しない）。`assetUsage` は同じ正規表現で利用スケッチ（id/title/files/count）を返し、FILES の削除確認ダイアログに表示する。削除前に現在のスケッチは `saveAll()` で保存してから usage を取得する。`createSketch` は per-sketch `assets/` を作らない。FILES のファイル名（`.asset-name[draggable]`）とフォルダ名（`.asset-folder-open[draggable]`）は HTML5 DnD で、`startAssetDrag` / `attachAssetDropTarget` / `moveAssetInto` がフォルダ行・パンくずへのドロップを `renameAssetPath` に接続する（`draggingAssetPath` / `draggingAssetKind` をモジュール状態で保持、ドロップ先は `.is-drop-target` = signal 背景、自分自身・配下・同階層は no-op）。FILES パネル（`.assets-panel`）は常設の dropzone / `NEW FOLDER` 行を持たず、**空きスペースの contextmenu** で `openAssetMenu`（NEW FOLDER / UPLOAD、黒地＋白文字で hover は signal）を開く。UPLOAD は drawer 内の常設 hidden input（`assetFileInput`）を `triggerAssetUpload()` でクリック。**OS ファイルのドロップ**は `attachAssetDropTarget` が `draggingAssetPath` の有無で分岐し、フォルダ行/パンくずならそのフォルダへ、`.assets-panel` の空きスペースなら `asset-drop-veil`（signal 背景 + `DROP TO UPLOAD` + 現在パス）を出して現在のフォルダへ `handleUploadedFiles(files, folder)` でアップロードする（`dragHasFiles` は `dataTransfer.types` の `Files` を判定）。行の鉛筆・コピー・×アイコンは置かず、ファイル行の `contextmenu` は `RENAME` / `COPY PATH` / `DELETE`、フォルダ行は `RENAME` / `DELETE` を `openAssetMenu(x, y, items)` で表示する。空きスペースは `NEW FOLDER` / `UPLOAD`。`.asset-name` / `.asset-folder-open` はドラッグ可能でも `cursor: default`（grab ハンドにしない）。`openAssetMenu(x, y, items, highlight)` に渡した行はメニュー表示中 `.is-context-target`（signal 背景＋黒文字）になり、close 時に除去する。
- **ライブラリ ID / バージョン**: ID は `^[a-z0-9][a-z0-9-]{0,40}$`。ローカルは `src: "libs/<file>.js"`、リモートは `url: "https://..."`。p5 のみ `builtin: true` で先頭固定・削除不可。`sketch.json.libraries` に p5 は保存しない。バージョンは `MAJOR.MINOR.PATCH`（`isLibVersion` / `normalizeLibVersion` / `bumpLibVersion`、初期値 `INITIAL_LIB_VERSION = '0.1.0'`）。`normalizeRegistry` は有効な semver のみ保持し、不正/欠落は表示上 `0.1.0` 扱い。`findLibraryByFileName` / `localLibraryMatchesFile` がローカルファイル名／表示名を大文字小文字無視で照合して既存ライブラリを見つけ（例: `easing.js` → `libs/easing.js`）、`addLocalLibrary` は既存なら元の `src` ファイルへ書き込む。`addLocalLibrary(root, originalName, buffer, bump = 'patch')` は新規登録で `version: '0.1.0'`、既存と同一バイトなら `{ updated: true, changed: false }` で書き換え・バージョン据え置き、内容が変わっていれば `bump`（`patch` / `minor` / `major`、`bumpLibVersion`、不正は `BAD_BUMP`）に従ってバージョンを上げ `{ updated: true, changed: true }` を返す。`POST /api/libs` は `x-bump` ヘッダ、`POST /api/libs/from-sketch` は JSON の `bump`（省略時 `patch`）を受け取る。`setLibraryVersion(root, id, version)`（`PUT /api/libs/:id/version`、`BAD_VERSION`、builtin は `BUILTIN_LIBRARY`）で手動上書き可。`DELETE /api/libs/:id` は `removeLibrary` の結果をそのまま返す。ローカルライブラリのファイル名・表示名は `sanitizeLibFileName` で小文字に揃える（`Cycle.js` → `cycle.js`）。LIB パネルは見出しなしの登録済みライブラリ一覧のみで **builtin p5 は表示しない**。`retired` はそのライブラリを `meta.libraries` に含むスケッチでのみ表示し、それ以外のスケッチでは隠す（全作品共通。p5.sound などは作品ごとの **チェックボックス** で ON/OFF、行の右端に固定幅・右揃えで `v0.1.0` を表示し × ボタンは置かない。行の右クリックは `SET VERSION` と `REMOVE` の2項目で `UPDATE FROM SOURCE` は置かない）。`removeLibrary(root, id)` は `{ registry, retired, usedBy }` を返し、使用中スケッチがあるときはエントリを `retired: true` にしてファイルと既存スケッチの `libraries` を保持（使っていないスケッチの LIB 一覧からは消え、使っているスケッチの LIB 一覧には残る。`normalizeMeta` の known 判定と `runtimeLibs` には残るため既存スケッチは動作継続。retired 行の右クリックは `SET VERSION` のみ）、未使用のときだけエントリと `libs/` ファイルを削除する。`normalizeRegistry` は `retired: true` を保持し、`addLocalLibrary` で同じファイルを再登録すると `retired` を解除する。現在のスケッチから登録する UI は `FROM THIS SKETCH` 一覧を廃止し、**(1) コードタブの右クリック**（`openTabContextMenu` → `ADD TO LIBRARY` / 登録済みなら `UPDATE LIBRARY` → `POST /api/libs/from-sketch` → `registerLibraryFromSketch`、登録済み非 builtin には `REMOVE LIBRARY`）と **(2) LIB パネルへの `.js` ドロップ**（`POST /api/libs` → `uploadLibraryFile`、ドラッグ中は `libDropVeil` の `DROP TO ADD LIBRARY` オーバーレイ、`.js` 以外は無視）で行う。トーストは `LIB_ADD` / `LIB_UPDATED` / `LIB_UNCHANGED` / `LIB_VERSION` にバージョン付き。スナップショット方式で元スケッチへの自動追従はしない。登録後に作品で使うには一覧のチェックボックスを ON にする。スケッチ選択ドロップダウン、`GET /api/sketch-files`、LIB の ADD セクション（URL / `.js` アップロード UI）は廃止した（サーバー側の登録 API は残るが UI からは使わない）。登録済みライブラリは他の作品の LIB 一覧にも同じチェックボックス付きで現れる。
- **ライブラリのローカル作業コピー（エディタ）**: `localLibraryFileName(entry)` / `localLibraryMatchesFile(entry, file)`（`shared/validate.mjs`）が対応するコードファイル名を決め、LIB のチェック ON で `studio.ts` の `ensureLibraryLocalCopy` が `libs/<file>.js` の内容を取得して通常のコードファイルとして `POST /api/sketches/:id/files` で追加する（`sketches/<id>/<LibraryName>.js`、`meta.files` に通常のタブとして入り、保存は `sketch.js` と同じ `saveSketchFile`）。編集はそのスケッチ専用で、共有 `libs/` とバージョンは変わらない。チェック OFF では `localLibraryHasEdits`（未保存バッファまたは共有ファイルとの差分）が真なら `showConfirmModal`（`src/local/modal.ts`、`.modal-backdrop` / `.modal-panel` / `.modal-btn`、`CANCEL` / `DISCARD`）で確認し、`CANCEL` は保持、`DISCARD` または未編集なら `removeFileTab` でローカルコピーを削除して `meta.libraries` から除外する。コードタブの × からローカルコピーを削除した場合も `deleteFile` が対応ライブラリ（`localLibraryMatchesFile`）を検出し、`meta.libraries` から外して保存・`refreshLibsUi`・`reloadPreview` を行う。`localLibraryHasEdits` が偽ならダイアログなしで削除し、真なら `DISCARD LOCAL CHANGES` モーダル（`CANCEL` / `DISCARD`、ローカル変更の破棄とライブラリ OFF を明記）を表示する。通常ファイルは従来どおり `DELETE FILE` モーダル。ローカル作業コピーのタブをリネームした場合も `commitRename` が `linkedLibrariesForFile` で対応ライブラリを検出し、`meta.libraries` から外して保存・`refreshLibsUi`・`reloadPreview` を行う（変更後のファイルは通常タブとして残る）。`linkedLibrariesForFile` / `findLocalLibraryFile` は `src` が `libs/` で始まるローカルライブラリだけを対象にする。
- **スケッチ内コピーの優先読み込み**: `runtimeScriptPlan(registry, meta)`（`shared/runtime.mjs`）が、有効な非 builtin ローカルライブラリに対応するスケッチ内ファイルがあれば、そのライブラリのスロットを `sketches/<id>/<localFile>` に差し替え、元のファイルを末尾のタブ一覧から除く。`buildRuntimePreviewHtml` / `build-static` / `verify-dist` はこの plan を使う。`manifest` の `localLibraries` にはスケッチ内コピーで上書きされたライブラリを含めない（ビューアでは通常のコードタブとして見える）。
- **バージョン履歴**: `addLocalLibrary` の新規・更新と `setLibraryVersion` は `libs/history/<id>/<normalized-version>.js` にコードを `writeFileAtomic` で保存する（`archiveLibraryVersion`。失敗しても更新は止めない）。履歴は配信せず、公開ビルドにもコピーしない。
- **ビューアのライブラリコード表示**: `manifestEntry` / `buildManifest` / `build-static` は各作品に `localLibraries: [{ name, src, version }]` を含める（`localLibrarySources(runtimeLibs(...))` で有効な非 builtin ローカルライブラリのみ。p5・リモート URL・スケッチ内コピーは除外）。ビューアの読み取り専用コードパネルはスケッチの `files` に続けて `localLibraries` のタブを表示し、`libs/<file>.js` を `fetchLibraryCode` で取得して `buildReadOnlyCode` で表示する。
- **メタデータ**: `normalizeMeta()` が唯一の正規化経路。`id` と `files` はファイル API 側が所有し、`saveSketchMeta` は `files` を無視する。boolean（`public` / `showCode`）は厳密に boolean のみ採用。tags は最大 12（各 24 文字、重複除去）。ピン留めの概念は廃止し、`pinned` などの未知フィールドは無視する。
- **サムネイル**: ギャラリーは `sketches/<id>/thumb.webp`（600×600 WebP）だけを表示する。`saveSketchThumbnail`（WebP の RIFF/WEBP マジックを検証）/ `hasSketchThumbnail` 経由で扱い、manifest の `thumbUrl` は dev では存在する全作品、public では public 作品のみ。ビルドは public の `thumb.webp` だけを `dist/sketches/<id>/` にコピーする。
  - **現在フレーム撮影**: ローカルのビューア / エディタで `Mod+Alt+T`（エディタは `META` の `THUMBNAIL` 行右側のカメラアイコンボタン、コマンドパレットも可。ビューアはショートカットのみ。ヘッダーに撮影ボタンは置かない）。`buildRuntimePreviewHtml` が `thumbnailBridge: true` で注入する iframe 内スクリプトが、最新の canvas を中央正方形 600×600 WebP に変換し `postMessage`（`5ketch:thumbnail`）で返す。親の `captureAndSaveThumbnail` → `POST /api/sketches/:id/thumbnail` → `saveSketchThumbnail`。親の keydown が届かない iframe フォーカス時は iframe 側が `5ketch:capture-shortcut` を親へ送る。WebGL は p5 の `registerMethod('post')` で描画直後に読む。公開 `index.html` は bridge なしで、`verify-dist` が `5ketch:capture-thumbnail` を禁止マーカーとして検査する。
  - `scripts/capture-thumbnails.mjs`（`npm run thumbnails`）は Playwright で 600×600 ビューポートを再描画して一括撮影する別経路。
- **ライセンス**: `shared/licenses.mjs` の ID のみ（`CC0-1.0`, `CC-BY-4.0`, `CC-BY-SA-4.0`, `CC-BY-NC-4.0`, `MIT`, `ARR`）。追加時は同ファイルに `id / short / name / url` を追加。
- **実行順 / パス解決**: `p5（builtin） → ON のライブラリ（registry 順） → コードタブ（files 順）`。`shared/runtime.mjs` の `runtimeLibs` / `renderRuntimeHtml` が唯一の生成元。dev は `sketches/<id>/__preview.html`、本番は `sketches/<id>/index.html`。どちらも `<base href="../../">` を持ち、スクリプトは `libs/<file>`・`sketches/<id>/<tab>.js`（サイトルート相対）を読み込む。これにより作品コード内の `assets/images/foo.png` が dev では `/assets/...`、GitHub Pages では `/<repo>/assets/...` に解決される。
- **コンソール（ローカル専用）**: `buildRuntimePreviewHtml` は `renderRuntimeHtml({ ..., thumbnailBridge: true, consoleBridge: true })` を渡し、dev プレビュー HTML の `<head>`（p5 より前）に `CONSOLE_BRIDGE` を注入する。`console.log/info/warn/error/debug` をラップして `{ type: '5ketch:console', level, text }` を `postMessage`（`console.clear` は `level: 'clear'`）、`error`（capture）と `unhandledrejection` も送る。`consoleBridge: true` のときだけローカルスクリプトに `crossorigin="anonymous"` を付け、サンドボックス iframe でも未捕捉エラーの実メッセージを取れるようにする。`console-bridge.ts` の `parseConsoleMessage` が payload の `type` / `text` / `level`（allowlist 外は `log`）を検証し、`console-panel.ts` の `createConsolePanel()` が `.editor-console`（`.editor-pane` 最下部に `height: 20vh; min-height: 88px`、`.console-list` に最大 300 行、textContent のみ、出力がないときは空のまま、`CLEAR` 相当の × アイコンボタン（`.console-clear`、タブの × と同じ `icon('close', 15)`、`aria-label: Clear console`）、`clear()` / `receive(data)`）を構築する。`studio.ts` の `onFrameMessage` は `event.source === previewFrame.contentWindow` を確認し、capture shortcut 以外は `consolePanel.receive(data)` に渡す。クリアボタン・`reloadPreview()` で `consolePanel.clear()`。公開 runtime は bridge なし（`verify-dist` が `5ketch:console` / `5ketch:capture-thumbnail` を app と public runtime の両方で禁止マーカー検査）。
- **レイアウト比率（ローカル専用）**: `src/local/layout-resize.ts` の `mountLayoutResizers` / `loadStoredRatio` / `storeRatio` が担当。`.studio-view` は `--editor-ratio`（既定 0.5、範囲 0.2〜0.8）、`.editor-pane` は `--console-ratio`（既定 0.2、範囲 0.08〜0.6）を持ち、`.editor-pane { width: calc(var(--editor-ratio, .5) * 100%) }`、`.editor-console { height: calc(var(--console-ratio, .2) * 100vh); min-height: 88px; max-height: calc(100% - 120px) }`。境界は `.pane-resizer`（エディタ／プレビュー間）と `.console-resizer`（コード／コンソール間）の 1px 要素で、ホバー／フォーカス／ドラッグ中は `::before` の 3px 幅の `--signal` 帯を重ねて表示する（レイアウトは動かさない）。`::after` で前後 5px のヒット領域を拡張。`beginResizeDrag` が window の pointermove/up/cancel を扱い、ドラッグ中は body に `is-resizing-pane` / `is-resizing-column` / `is-resizing-console` を付けて iframe の pointer-events を無効化する。幅 860px 以下の縦積みでは `.pane-resizer` が横向き（上下ドラッグ）に切り替わり、ドラッグ開始時に `flexDirection === 'column'` で判定。比率は `5ketch.editorRatio` / `5ketch.consoleRatio` に保存し、ダブルクリックで既定値、矢印キーで ±0.02（`aria-orientation` / `aria-valuenow` 更新）。`CODE` / `FULL` では `.pane-resizer` を `display: none`。
- **未保存タイトル表示**: エディタヘッダーの作品タイトルは `.title-field`（`input.title-input` + `span.title-dirty` の `*` + 計測用 `span.title-measure`）で構成し、未保存のコード／メタデータがある間（または保存中）は `.is-dirty` で `*` を表示する。入力値に合わせて `.title-input` の幅を計測・調整（80〜320px）。保存が完了すると `*` は消える。`onBeforeUnload` は未保存時にブラウザ標準の離脱警告を出し、`canLeave()` はアプリ内遷移時に自動保存して失敗時のみ確認する。
- **公開ビルド**: Vite の `build.assetsDir: '_app'` によりアプリのバンドルは `dist/_app/`。`dist/assets/` は共有アセット専用で、`build-static.mjs` が `assets/**` を全コピーする（素材は公開前提）。`verify-dist` は公開 runtime の `<base>`・スクリプト順（`libs/p5.min.js` 先頭）・`dist/assets` の過不足・`dist/_app` の禁止マーカーを検査する。
- **classic script 前提**: 作品コードは import/export なしのグローバル共有。ES module にはしない。
- **ライブラリのリモート URL**: http(s) のみ、credentials 含む URL は拒否。ビルド時はコピーせず URL のまま。

### スキーマや API を変えるとき

同時に更新する: `shared/validate.mjs` / `shared/runtime.mjs`（必要なら）→ `server/store.mjs` → `server/local-plugin.mjs` → `src/app/types.ts` → `src/local/api.ts` / `studio.ts` → `tests/*.test.mjs` → `scripts/build-static.mjs` / `verify-dist.mjs` → `README.md` / `AGENTS.md`。新 API には必ずガード・検証・テストを付ける。

## UI / デザイン規約

- **UI スケール**: `body { zoom: 1.1 }` で全体を 1.1 倍表示する。`base.css` の `--ui-vh` / `--ui-vw`（`100vh * 0.90909` / `100vw * 0.90909`）を `100vh` / `100vw` の代わりに使い、ビューポート単位が二重に拡大されないようにする。メディアクエリの幅も 1.1 倍（`845px` / `946px`）。JS 側で物理座標と CSS px を変換する箇所（タイトル幅・コンテキストメニュー位置・リサイザー最小高さ）は `shared/ui.mjs` の `UI_ZOOM = 1.1` を使う。コード文字は `editor-config.ts` の `fontSize: 14.52px` と `base.css` の `.ro-gutter` / `.ro-pre` 14.52px（1.1 倍スケール込みで以前の約 1.1 倍）。
- **ダイアログ**: 確認・入力・選択はすべて `src/local/modal.ts` の `showConfirmModal` / `showPromptModal` / `showChoiceModal`（`.modal-backdrop` / `.modal-panel` / `.modal-title` / `.modal-message` / `.modal-input` / `.modal-actions` / `.modal-btn`）を使う。ブラウザ標準の `window.confirm` / `window.prompt` / `window.alert` は使わない。確認は初期フォーカスを `CANCEL`、入力は input、選択は primary の選択肢に置き、`Esc` キャンセル・`Tab` トラップ・背景クリックキャンセル・`Enter` 確定。メッセージは `white-space: pre-line` で複数行対応。
- **ライブラリ更新のバージョン選択**: 既存ライブラリを `UPDATE LIBRARY`（タブ右クリック / コマンドパレット）または LIB パネルへの `.js` ドロップで更新するとき、内容が現行 `libs/` と異なれば `askLibraryBump` が `showChoiceModal` を開き、`PATCH`（既定・primary）/ `MINOR` / `MAJOR` を選ばせる（`bumpLibVersion` で候補 `vX.Y.Z` を表示、`CANCEL` / `Esc` で更新中止）。同一内容ならモーダルを出さず `LIB_UNCHANGED`。
- 余白（レイアウトの gap）・角丸・影は使わない。罫線・枠は最小限（残すのは右ドロワー / コードパネルの左 1px 線、チェックボックスの枠、ギャラリーの円枠のみ）。ラベルは短い英字中心。操作アイコン（パネル切替・戻る・閉じる・追加・再生・検索・編集・削除など）はすべて SVG。Jost Variable（`@fontsource-variable/jost`）をアプリ全体のフォントにし、和文はシステムフォントへフォールバックする。
- 色は必ず CSS 変数（`--bg --surface --border --text --muted --accent --accent-text --signal --signal-text --syn-kw --syn-fn --syn-str --syn-num --syn-com`）。新しい色をハードコードしない。iframe 内のスケッチ背景 `#000` は例外。配色は **白地・黒文字・固定シグナル `--signal: #0f0` / `--signal-text: #000`** で固定し、カラーピッカーやテーマ保存（`localStorage`）は持たない（`theme.ts` は削除済み）。
- ネイティブのツールチップは使わない（UI 要素・iframe に `title` 属性を付けない。アクセシブル名は `aria-label` を使う。`<title>` とデータの `title` フィールドは可）。
- アプリ内の画面遷移（戻る・編集を開くなど）は `<a href="#...">` を使わず、`button` の `click` で `location.hash` を更新する（ホバー時にブラウザ左下へリンク先 URL を出さないため）。
- UI テキストは日本語にしない（プロトタイプ同様の短い英字）。ドキュメントは日本語。`src/app/icons.ts` は SVG アイコン集（close / settings / library / files / meta / code / plus / back / copy / trash / edit / upload / search / camera）で、`icon(name, size)` は `<svg class="ico">` を返す。漢字フォントアイコンは廃止。`.ico` は `--ico-size` でサイズ指定。ギャラリーの NEW ボールは `+` SVG を `#0f0` で表示する。
- **ギャラリーの初期画面は Boids 円形シーン**（静的グリッド画面なし・落下モーションなし）。`gallery.ts` はマウント時に自動で `startBoids()` し、全作品 + ローカルの NEW ボール5個を Boids ボディとして動かし続ける。`Space` のたびに現在の `SIZE` のまま新しいランダムな位置・速度で再シードする。重力・床・左右の壁・硬い円衝突・線分コリジョンはない。
- **円形マスク**: `.grid-card` は `clip-path: circle(40% at 50% 50%)`（箱の 80% 直径）。`gallery-boids.ts` の `CIRCLE_MASK_RATIO = 0.8` と対応し、`gallery.ts` は transform の translate のみを毎フレーム反映する（回転なし）。
- **サイズ**: 単一の `SIZE` パラメータ（px、20〜400、既定 **65** = 以前の最小 50px の約 1.3 倍、`DEFAULT_BOID_SIZE`）。`stepScene` が毎フレーム現在の `SIZE` を全ボディとカードの幅・高さへ同期するため、実行中でも即時反映される。円半径は `size * 0.4`（`CIRCLE_MASK_RATIO`）。
- **Boids パラメータ**: `DEFAULT_BOIDS_PARAMS`（MAX_SPEED/MAX_FORCE/SEP_WEIGHT/ALIGN_WEIGHT/COHESION_WEIGHT/SEP_RADIUS/ALIGN_RADIUS/COHESION_RADIUS/BOUNDARY_RADIUS/BOUNDARY_WEIGHT/SIZE）。`P` で右上の `.physics-params`（タイトル無し・18px = 1.5倍）をトグル表示（下レイヤー、`pointer-events` はカード以外透過）。`S` は現在のパラメータを `localStorage`（`5ketch.galleryParams`）へ保存し、ギャラリー再マウント時は `gallery-params.ts` の `loadGalleryParams` が検証・クランプして復元する（`GALLERY_PARAM_DEFS` の範囲外・非数値は既定値）。開くと先頭 MAX_SPEED を自動選択し、`↑`/`↓` で選択移動（先頭↔末尾ループ）、`←`/`→` で step 増減、行クリックでも選択。選択行は `.is-selected`（背景 `#0f0`・黒文字）。速度/力/重み/半径/境界/サイズはすべて実行中のシミュレーションへ即時反映される。`Space` は `SIZE` を維持したまま位置・速度を再シードする。
- **Boids 計算**: `gallery-boids.ts` は提供 HLSL の `CalculateSteeringForce` / `CheckNeighborParticle` / `CalculateFlockAcceleration` / `ApplyBoundaryForce` を 2D 移植。各ステアリングは `normalize(dir) * maxSpeed - velocity` を `maxForce` でクランプし、分離・整列・結合を各重みで合成。`stepBoids` は半陰的 Euler で位置更新し、速度を `maxSpeed` 以下に制限する。
- **境界の内向き引力**: 境界は `BOUNDARY_RADIUS` を画面端 1.0 の拡大率とした矩形範囲（既定 1.12 = 画面外に少し余白を含む）。範囲内は境界加速度 0、範囲外は中心方向を向く目標速度 `maxSpeed` と現在速度の差を `maxForce` でクランプし、`BOUNDARY_WEIGHT` 倍して加える。ハードな壁はなく、円は画面外へ出てから戻る。
- **ドラフト / NEW ボール**: ドラフトカードは `.is-draft` と `.grid-draft-ring`（`#0f0` 5px 円枠、DRAFT の文字バッジは出さない）、NEW は `.grid-new` を5個生成して `.grid-new-ring`（`#0f0` 4px円枠）+ `#0f0` の `+` SVG アイコンのみ（`NEW` 文字なし、背景は `var(--bg)` の白）。
- **5ketch 背景**: `.gallery-watermark` の文字は `.gallery-watermark-char` として1文字ずつ span で配置（字間・カーニング維持のため `display: inline-block` のみ）。親が `pointer-events: none` のためホバーでも色は変わらない（`:hover` ルールは持たない）。ギャラリー内の「緑」（ドラフト枠 / NEW ボール / パラメータ選択）はすべて `#0f0`。`--accent`（既定 `#15803d`）とは別の固定色。
- **背景 `5ketch`**: `.gallery-watermark` が白地中央に Jost・黒の大きな `5ketch` を z-index 0 で表示。パラメータパネルも同じ下レイヤー。カードは円形マスクで z-index 1（`.grid-view` は `pointer-events: none`、`.grid-card` のみ auto）。
- **ギャラリー / ビューアに設定アイコンを置かない**: `gallery.ts` はヘッダーも歯車ボタンも Drawer も持たず、`viewer.ts` も Drawer を持たない。設定パネルはローカル `studio.ts` の `SETTINGS`（ショートカット一覧のみ）だけ。
- **静的サムネイルのみ**: ギャラリーは `<img class="grid-thumb" loading="lazy">` だけを表示し、ライブ iframe / IntersectionObserver を置かない。サムネイル未撮影の作品は `.grid-fallback` の **文字なし `#0f0` 塗り円**（タイトルや kicker を表示しない）。Boids で動いていても pointerdown で即座に作品 / NEW ボールを開く（キーボードは Enter / Space）。rAF は Boids の間は動き続け、破棄で停止する。
- ショートカット（コマンドパレット `Mod+Shift+P`/F1、クイックオープン `Mod+P`、保存 `Mod+S`、保存＆実行 `Mod+Enter`、表示モード `Alt+1/2/3`、サムネイル撮影 `Mod+Alt+T`、VS Code 風エディタ操作: `Mod+F` 検索パネルの開閉トグル（`scope: 'editor search-panel'` + 検索パネル表示中のグローバルフォールバックで、検索欄フォーカス中も閉じられる）、`F3`/`Shift+F3` 次/前一致、`Mod+G` 行ジャンプ、`Mod+D` 次選択、`Mod+Shift+L` 全一致選択、`Shift+Alt+F` Prettier フォーマット、`Mod+/`、`Alt+上下`、`Shift+Alt+上下`、`Mod+Shift+K` など）は `src/local/quick-pick.ts` / `shortcuts.ts` / `studio.ts` と、ビューアのローカルコールバック。エディタのヘッダーには再生・表示モードボタンを置かず、すべてショートカットとローカル SETTINGS の一覧に載せる。
- スタジオ・ビューアのヘッダーは高さ 40px 固定、ドロワーは右 280px 固定（ギャラリーではヘッダーがないので `drawer-full` で top 0）、トーストは右下。公開ヘッダーに編集系ボタン（META/LIB/FILES/EDIT 等）を出さない。
- **エディタのデザインはギャラリー調に統一（ミニマル）**: 白地・黒文字・固定シグナル `#0f0`。残す境界は `.drawer` と `.code-panel` の左 1px 線のみで、ヘッダー・タブ・入力・ドロワー内の区切り線/枠はない。**選択中**（`.h-btn.active` / `.file-tab.active` / `.quick-pick-item.active` / `.toggle-btn.on`）は `background: var(--signal); color: var(--signal-text)` の塗り。ホバー・フォーカス・入力フォーカスは `var(--surface)` などのグレー系に戻す。ステータスバー・プレビューHUD・再生/表示モードボタンは置かない（実行・表示切替はショートカットとローカル SETTINGS 一覧）。ヘッダーは戻る矢印＋タイトル、右にパネル切替アイコン（META / LIBRARY / FILES / SETTINGS）のみ（ライセンス表示なし）。ライセンス変更は `META` の `LICENSE` 選択肢リスト（ネイティブ select ではなく2列グリッド、選択中は `#0f0` 背景＋黒文字、未選択は `--surface` 塗り）。META は **SKETCH**（TITLE / CREATED / TAGS、入力欄は `--surface` 塗り・フォーカス/ホバーでグレーを濃く）→ **LICENSE**（2列グリッド）→ 見出しなしの操作行（THUMBNAIL・右側カメラボタン / PUBLIC / CODE VIEW。`SHARE` 見出しと説明文は置かない）→ DELETE SKETCH（文字のみ・中央揃え・最下部に `margin-top: auto` で固定）の構成で、ID 表示はなし。セクション見出しは黒の太字マイクロラベル、フィールドラベルは `--muted` で階層を分ける。サムネイル撮影は `META` のカメラボタンとショートカット/コマンドパレット。ビューアは HUD・ライセンスバッジなし。読み取り専用コードパネル（`.code-panel`）に閉じるボタンは置かず、ヘッダーのコードアイコンで開閉する。コード背景・コマンドパレット背景に `5ketch` は置かない（`.studio-watermark` / `.quick-pick-backdrop::before` は廃止）。クイックピックの背景はグレーの半透明、パネルは枠なし。プレビュー (`preview-pane` / `viewer-view`) は作品表示のため黒背景を維持する。
- CodeMirror のテーマとハイライトは `src/local/editor-config.ts`（`dark: false`）。背景は透明（ホストは白地）、`.cm-gutters` は罫線なし、カーソルは `--text`、アクティブ行・アクティブ行番号・選択範囲・括弧マッチは **グレー系**（`color-mix` with `--text`）。検索パネルは `search({ top: true })` + `highlightSelectionMatches()`、`Mod+F` は検索パネルの表示状態をトグル（`toggleSearchPanel`、`scope: 'editor search-panel'`、検索欄フォーカス中は `onGlobalKeyDown` で閉じる）。インデントは 2 スペース固定（`indentUnit.of('  ')` / `EditorState.tabSize.of(2)`、`indentOnInput()` と `closeBrackets()`）。`editor-config.ts` の `smartBraceInputHandler` は空白のみの行で `}` を入力したとき、次行の `}` を複製せずに消費する。フォーマットは Prettier standalone（babel + estree plugin）を動的 import（`loadPrettierModules` / `formatSourceText`、printWidth 100・tabWidth 2・singleQuote・trailingComma all）。`Shift+Alt+F` はアクティブタブを整形して `FORMATTED`（失敗時 `FORMAT_ERR`）、`Mod+S` の `manualSave` は `formatDirtyFilesForSave` で未保存の全コードタブを整形してから `saveAll`（整形できないファイルがあっても保存し `SAVED · FORMAT_ERR`）。`@codemirror/search` と `prettier` は devDependencies。
- **読み取り専用コード表示** (`code-view.ts` / `.ro-code`): `\r\n` を `\n` に正規化し、末尾改行を1つ除いた文字列から行番号と本文を同じ行数・同じフォント（`.ro-pre code { font: inherit; }`）で生成して行番号と文字のズレを防ぐ。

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
npm run check   # tsc --noEmit + node --test（validate / store / plugin / gallery-boids / gallery-params / console-panel / layout-resize のテスト）
npm run thumbnails             # 全作品の thumb.webp を撮影（要 npx playwright install chromium）
npm run thumbnails -- --missing
npm run build   # build-static（共有 assets コピー含む）+ verify-dist まで通ること
```

- パス検証・新 API・ビルドフィルタを触ったら `tests/` にテストを追加（fixture は `makeFixture()` の一時ディレクトリを使い、実リポジトリの `sketches/` を汚さない）。
- ローカル UI を触ったら `npm run dev` で確認: ギャラリーは最初から円形サムネイルが Boids で漂い画面外へも出る（iframe なし・設定アイコンなし・背景 5ketch）→ 円クリックでビューア（設定なし・編集アイコンあり）→ 編集アイコンでエディタ（保存 `Cmd/Ctrl+S`、`Cmd/Ctrl+Enter` で再実行）→ LIB のチェックで `sketch.js` の隣にローカル作業コピーのタブが追加され通常コードとして保存・プレビュー優先読み込みされること、編集してチェックを外すと `DISCARD LOCAL CHANGES` モーダル（`CANCEL` 保持 / `DISCARD` 破棄、未編集なら確認なし）、タブ右クリック `UPDATE LIBRARY` で共有更新＋PATCH bump、`libs/history/<id>/<version>.js` に履歴が残ること、LIB のチェックボックス ON/OFF、行のバージョン表示（新規 `v0.1.0`・更新で PATCH +1・同一内容据え置き・右揃え固定幅・`SET VERSION` 手動上書き・行に × が無いこと）、行の右クリック `SET VERSION` / `REMOVE`、使用中ライブラリを `REMOVE` しても既存スケッチが動き続けること、未使用ライブラリはファイルごと消えること、コードタブ右クリックの登録/更新/解除、`.js` ドロップ登録、LIB に見出し・`FROM THIS SKETCH`・p5.js 行が出ないこと、ビューアのコードパネルで有効なローカルライブラリのタブと中身が見えること → META 保存・`THUMBNAIL` カメラボタン → SETTINGS のショートカット一覧のみ → 削除。ヘッダーに再生・表示モードボタン、ステータスバー、HUD、ライセンス表示、設定のカラーピッカーが無いこと、LIB に ADD が無いこと、META の SKETCH / LICENSE の2セクション＋見出し・説明文なしの操作行（THUMBNAIL / PUBLIC / CODE VIEW）、ライセンス2列グリッド、入力欄の `--surface` 塗り、`DELETE SKETCH` が文字のみで最下部にあること、`Mod+F` で検索パネルが開閉（検索欄フォーカス中の再押下でも閉じる）すること、`Mod+D` 複数選択・`Shift+Alt+F` フォーマットが動くこと、どの要素にも `title` 属性（ネイティブツールチップ）が無いこと、`P` パラメータ（+ `S` 保存・復元）、`Alt+1/2/3` 表示切替、`Space` 再シードも確認。`Cmd/Ctrl+Alt+T` で `sketches/<id>/thumb.webp`（600×600 WebP）に保存され、iframe フォーカス中でも効くことも確認。Playwright 等で自動化する場合は一時作品を作り、終了時に削除する。
- 公開 UI / ビルドを触ったら `npm run build && npm run preview` で「NEW/META/LIB/FILES/EDIT/設定アイコンが無い」「`public:false` が無い」「非公開サムネイルが無い」「`/api` が無い」「ギャラリーは最初から円形静止画が Boids で動き iframe が無い」「P パラメータ・S 保存と Space 再シード・背景 5ketch」「作品を開くと iframe 内で p5 が動く」を確認。
- サムネイル撮影スクリプトは Playwright（devDependency）を使う。ブラウザは初回のみ `npx playwright install chromium`。CI の build は撮影を行わず、既存の `thumb.webp` をコピーする。
- 既知の無害なログ: sandbox iframe 内で p5 がセンサー機能を検出しようとして "Permissions policy violation: accelerometer…" を出すことがある（機能に影響なし）。

## 触るな / 注意

- `verify-dist` の禁止マーカー検査を回避するために文字列を難読化・分割しない。
- dev サーバーを LAN 公開する設定（`host: true`、`--host`）に変えない。
- 作品ディレクトリ内の実ファイルを直接 API 経由以外で書き換えるスクリプトを足さない（必ず `server/store.mjs` を通す）。
- `libs/` の p5 同梱ファイルを手で編集しない（`npm run vendor:p5` で再生成）。
- 参考リポジトリの 133MB  assets や `.command` スクリプトは取り込まない（このリポジトリの構成は上記が正）。
