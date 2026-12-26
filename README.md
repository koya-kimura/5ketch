# 5ketch

自分専用の p5.js 制作環境兼ポートフォリオサイト（マイ・OpenProcessing）。
サーバー・DB・認証なしで、**1つのリポジトリ**から次の2モードを実現します。

| モード | 起動 / 入口 | できること |
|---|---|---|
| ローカル制作モード | `npm run dev` → <http://localhost:5173> | ブラウザでコード編集・保存、複数タブ、共有アセットのフォルダ管理（アップロード・移動/リネームで参照自動更新・削除時の利用スケッチ警告）、JS アップロード、ライブラリ登録・ON/OFF（コードタブ右クリックまたは `.js` ドロップで登録可）、メタデータ編集、作品の作成・削除、VS Code 風ショートカット、サムネイル撮影（`npm run thumbnails` / `Cmd/Ctrl+Alt+T`） |
| Web公開モード（静的） | `npm run build` → `dist/` を GitHub Pages へ | `public: true` の作品だけを静的サムネイルのギャラリーに掲載。作品を開くと再生、`showCode: true` の作品のみ読み取り専用コード閲覧 |

`public: false` の下書きやエディタ・ローカル API は、公開ビルドに一切含まれません（`verify-dist` が検査）。

## デザイン / 配色

- フォントは **Jost**（Variable、`@fontsource-variable/jost` を devDependency に追加し、Vite が woff2 を同梱）。和文はシステムのゴシック体へフォールバックします。
- 配色は **白地（`#ffffff`）＋黒文字＋固定シグナル緑（`--signal: #0f0` / `--signal-text: #000`）** で固定です。カラーピッカーやテーマ保存（`localStorage`）はありません。
- **選択中**のタブ・パネルボタン・クイックピック選択行・パラメータ選択行・トグルON は `#0f0` 背景＋黒文字の塗りで示します（パラメータ選択行と同じ見せ方）。ホバー・フォーカス・入力欄フォーカス・コードのアクティブ行は **グレー系** の背景に戻しています。
- UI 全体は `body { zoom: 1.1 }` で 1.1 倍のサイズ感にしています。コード文字はそれに加えて 1.1 倍（`14.52px`、エディタ・読み取り専用コード共通）にしてバランスを取っています。
- 確認・入力・選択ダイアログ（削除確認、未保存の破棄確認、バージョン・フォルダ名入力、ライブラリ更新の PATCH / MINOR / MAJOR 選択など）はすべて共通のモーダル（白地・黒文字・`CANCEL` と `#0f0` の既定ボタン、`Esc` でキャンセル）です。ブラウザ標準の `confirm` / `prompt` は使いません。
- ネイティブのツールチップ（`title` 属性）は使わず、操作説明が必要なものは `aria-label` とショートカット一覧で補います。画面遷移ボタンは `button` で実装し、ホバー時にブラウザ左下へリンク先 URL を表示しません。
- **ギャラリーの初期画面＝Boids で動き続ける円のシーン**です。静的グリッドや落下モーションは廃止しました。アクセスすると全作品（ローカルでは `NEW` も）が自動で動き出します。
- 各サムネイルは **中央の円形マスク（箱の 80% 直径 = `clip-path: circle(40% at 50% 50%)`）** でくり抜きます。円は硬い衝突で弾かれず、分離・整列・結合の Boids ステアリングで群れながら漂います。
- 円のサイズは単一の **`SIZE` パラメータ**（px、20〜400、既定 **65**）。既定値は以前の最小サイズ 50px の約 1.3 倍です。変更は実行中の円にも即時反映されます。
- ギャラリーは **静止サムネイル（WebP）だけを表示**します。ライブ iframe は使わず、画像だけなので p5 が大量に起動しません。サムネイルがない作品は **文字なしの `#0f0` 塗り円** で表示します。
- **背景の `5ketch`**: 白地の画面中央に Jost・黒の大きな `5ketch` を下のレイヤー（z-index 0）に配置。円はその上のレイヤーに載り、動きで空いた部分から見えます。文字はホバーしても色は変わりません。
- **ギャラリーとビューアに設定アイコンは置きません**（設定はローカル制作モードの SETTINGS パネル＝ショートカット一覧のみ）。
- **ドラフト**: `public: false` の作品には **`#0f0` の太い円枠（5px）** を付けます。
- **NEW ボール**: ローカルでは **白地に `#0f0` の円枠と `#0f0` の `+` アイコン** を書いたボールを **5個** 用意し、作品と同じように Boids で漂わせます（`NEW` の文字はなし）。どれを押しても新規作品を作成してエディタへ移動します。
- **Space**: 現在の `SIZE` のまま、円を新しいランダムな位置・速度でリセットして動き直します。初期表示時も自動で開始します。
- 動いている円もクリック / タップですぐ作品（NEW ボールは新規作成）へ移動できます。動く的を逃さないよう pointerdown で反応します。
- **P キーで右上に Boids パラメータを表示**（下のレイヤーに表示、もう一度 P で非表示）。開いた直後は **1番上（MAX_SPEED）が選択状態** になり、`↑` / `↓` で選択を移動（上端と下端はループ）、`←` / `→` で値を増減します。行のクリックでもその行を選択します。選択行は **`#0f0` の緑背景・黒文字** でハイライトされます。パラメータ文字は 18px（元の1.5倍）。**S キーで現在のパラメータを保存**し（`localStorage` の `5ketch.galleryParams`）、次回ギャラリーを開いたときも復元されます。
  - パラメータ：`MAX_SPEED`（160） / `MAX_FORCE`（300） / `SEP_WEIGHT`（1.5） / `ALIGN_WEIGHT`（0.9） / `COHESION_WEIGHT`（0.6） / `SEP_RADIUS`（80） / `ALIGN_RADIUS`（130） / `COHESION_RADIUS`（170） / `BOUNDARY_RADIUS`（1.12） / `BOUNDARY_WEIGHT`（2.0） / `SIZE`（65）
  - Boids の速度・力・重み・半径・境界・サイズはすべて実行中の円に即時反映。
  - ギャラリー内で「緑」としている箇所（ドラフト枠・NEW ボール・パラメータ選択）はすべて **`#0f0`** です（`--accent` とは別の固定色）。
- **Boids の計算**（`src/app/gallery-boids.ts`）: 提供された HLSL の式を 2D に移植しています。`SEP_RADIUS` 内の近傍から反発方向を平均して `SEP_WEIGHT`、`ALIGN_RADIUS` 内の平均速度へ `ALIGN_WEIGHT`、`COHESION_RADIUS` 内の平均位置へ `COHESION_WEIGHT` を掛けて合成します。各ステアリングは `目標速度 (MAX_SPEED) - 現在速度` を `MAX_FORCE` でクランプし、速度は `MAX_SPEED` 以下に制限します。
- **境界（内向きの力）**: 円は画面外へも出られます。境界の範囲は画面端を 1.0 とした拡大率で、既定の `BOUNDARY_RADIUS = 1.12` は画面外に少し（12%）の余白を含む範囲です。その範囲の内側では境界力は 0、外側へ出た円だけ中心方向へ `MAX_SPEED` で戻るよう `MAX_FORCE` でクランプした加速度を `BOUNDARY_WEIGHT` 倍して加えます。`BOUNDARY_RADIUS` を小さくすると早めに、大きくするとより遠くまで画面外へ出られます。
- 操作アイコンはすべて SVG アイコンです（戻る・閉じる・追加・再生・検索・編集・削除・パネル切替など）。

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

p5.js（1.11.13）と p5.sound（1.0.1）は `libs/` に同梱済みです。`libs/p5.min.js` / `libs/p5.js` を入れ直したい場合のみ `npm run vendor:p5` を実行します。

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
| `npm run vendor:p5` | `node_modules/p5` から `libs/p5.js`（dev用）・`libs/p5.min.js`（公開用）等を再コピー |
| `npm run thumbnails` | 全作品のサムネイルを撮影して `sketches/<id>/thumb.webp` に保存（初回のみ `npx playwright install chromium`） |
| `npm run thumbnails -- --missing` | サムネイルがない作品だけ撮影 |
| `npm run thumbnails -- <id> ...` | 指定した作品だけ撮影し直す |

## ローカル制作モードの使い方

### ギャラリーと作品の操作

- ギャラリーを開くと、撮影済みの静止サムネイルが円形マスク（80%）で円になり、Boids の力で群れながら画面内外を漂います。静的な一覧画面はありません。
- 円はクリックするとビューアへ移動します（ローカルではビューア右上の編集（鉛筆）アイコンからエディタへ）。白地に緑枠の `+` ボール（5個）をクリックすると新規作品を作成してエディタへ移動します。CLI の `npm run new -- "Title"` も使えます。
- `Space` を押すと円が新しいランダムな位置・速度（`SIZE` は現在値のまま）でリセットされて動き直します。`Space` は連打でリセットし続けます。
- `P` を押すと右上に Boids パラメータが表示され、1番上（MAX_SPEED）が選択されます。`↑` / `↓` で選択（端はループ）、`←` / `→` で値変更、行クリックでも選択できます。選択行は `#0f0` でハイライトされます。もう一度 `P` を押すと閉じます。`S` を押すと現在のパラメータを保存し、リロード後も復元されます。ドラフトの緑枠・5個の `+` ボール・背景の `5ketch`（ホバーしても黒のまま）も確認できます。
- **サムネイル**: ローカルで作品を表示中に **`Cmd/Ctrl + Alt + T`**（エディタの `META` パネル内 `THUMBNAIL` 右のカメラアイコンボタン、またはコマンドパレットの `Thumbnail: Capture current preview frame`）を押すと、**その瞬間のプレビューフレームの描画**を中央正方形クロップの 600×600 WebP にして `sketches/<id>/thumb.webp` に保存します。プレビュー iframe にフォーカスがある状態でも効きます。
- 一括撮影は従来どおり `npm run thumbnails -- <id>`（または `-- --missing`）も使えます。撮影されていない作品は文字を出さず、`#0f0` の塗り円で表示されます。
- `CODE VIEW` が有効な作品は、ビューア右上のコードアイコンで読み取り専用コードパネルを開閉します（パネル内に閉じるボタンは置きません）。
- 削除はエディタの `META` → `DELETE SKETCH`（文字のみ・中央揃え・確認あり・元に戻せません）。ライセンスは `META` の `LICENSE` 一覧（選択中は `#0f0` 背景＋黒文字）から変更します。ビューア・ヘッダーにはライセンス表示を出しません。

### エディタ

- ヘッダーは戻る矢印＋タイトルと、右側のパネル切替アイコン（META / LIBRARY / FILES / SETTINGS）のみです。再生ボタンと表示モードボタンは置かず、**ショートカットとコマンドパレットに任せます**。ステータスバー・プレビューHUD・ヘッダーのライセンス表示はありません。
- **見た目はギャラリーと同じトーン**（白地・Jost・固定シグナル `#0f0`）。囲いや罫線は最小限にし、残す境界は右ドロワー / 読み取り専用コードパネルの左 1px 線だけです。選択中のタブ（アクティブタブ）は `#0f0` 背景＋黒文字、それ以外のホバー・フォーカス・入力フォーカス・コードのアクティブ行は **グレー系** です。コード背景にもコマンドパレット背景にも `5ketch` は置きません。ライブラリの ON/OFF は `ON` / `OFF` の文字表示です。プレビュー領域は作品表示のため黒のままです。
- **レイアウト調整**: エディタとキャンバスの境目（1px の罫線）をドラッグすると左右の幅を、コードとコンソールの境目をドラッグするとコンソールの高さを変更できます。比率は `localStorage`（`5ketch.editorRatio` / `5ketch.consoleRatio`）に保存され、各境界を**ダブルクリック**すると初期値（50% / 20vh）に戻ります。境界をフォーカスして矢印キーでも調整可能（左右は `←`/`→`、コンソールは `↑`/`↓`）。狭い画面（幅 860px 以下）の縦積みレイアウトでは、エディタ／プレビューの境界は上下ドラッグになります。`CODE` / `FULL` 表示では境界は出ません。
- **初期スケッチ**: 新規作品の `sketch.js` は `sketches/_template/sketch.js` から生成され、`createCanvas(windowWidth, windowHeight)` / `draw() { background(0); }` / `windowResized()` だけの最小構成です（`server/store.mjs` の `DEFAULT_SKETCH` も同じ内容）。
- **タブ**: 複数の `.js` ファイルを上部タブで切替。`+` アイコンで追加、タブをダブルクリック（または `F2`）でインラインリネーム、`×` アイコンで削除（最後の 1 ファイルは削除不可）。
- **保存**: `Cmd/Ctrl + S`（またはコマンドパレットの Save）。保存時に未保存のコードタブを Prettier で自動フォーマットしてから保存します（複数タブが未保存ならすべて）。構文エラーなどで整形できなかったファイルはそのまま保存し、`SAVED · FORMAT_ERR` を表示します。未保存の変更がある間はヘッダーの作品タイトルに `*` が付き、保存が完了すると消えます。未保存のままプレビュー実行やアプリ内の画面移動をしようとすると自動保存され、タブを閉じる／リロードしようとするとブラウザ標準の離脱警告が出ます。
- **プレビュー**: `Cmd/Ctrl + Enter` またはコマンドパレットの `Run: Save & run preview` で全ファイルを保存してプレビュー再実行。コードは**保存済みの内容**が実行されます。プレビューは sandbox iframe で隔離実行されます。
- **表示モード**: `CODE`（エディタのみ）/ `SPLIT`（左右）/ `FULL`（プレビューのみ）。ショートカット `Alt+1` / `Alt+2` / `Alt+3`、最後のモードはブラウザに記憶されます。
- **コマンドパレット / クイックオープン**: `Cmd/Ctrl + Shift + P`（または `F1`）でコマンド検索、`Cmd/Ctrl + P` でコードタブ検索。`↑↓` で選択、`Enter` で実行、`Esc` で閉じます。
- CodeMirror 6 により行番号、JS シンタックスハイライト、コード折りたたみ（行番号横の矢印）、Undo/Redo、括弧補完が使えます。
- **改行・インデント**: `Enter` でブロックや括弧の深さを意識したインデント改行（2スペース）になり、`{` の直後で改行すると閉じ括弧が次の行に自動配置されます。空行で次の行に `}` がある状態で `}` を入力すると、重複させずにその閉じ括弧へ合わせます。
- **コンソール**: エディタ左下（コードの下）に高さ **20vh**（最低 88px・ドラッグで変更可）で常時表示されます。プレビュー iframe の `console.log` / `info` / `warn` / `error` / `debug`、未捕捉エラー、未処理 Promise 拒否を表示し、warn は琥珀色・error はピンク色になります。出力がないときは空白です。ヘッダー右の × ボタン（タブの × と同じアイコン）でクリア、コード内の `console.clear()` でもクリアでき、プレビュー再実行時は自動でクリアされます。開発用ブリッジ経由で取得し、公開ビルドには含みません。
  - ローカルのプレビューだけ **引数チェック（Friendly Error System）が有効な非圧縮 `libs/p5.js`** を読み込みます（公開ビルドは軽量な `libs/p5.min.js`）。そのため `circle()` の引数不足など p5 の警告もコンソールに表示されます。編集内容は保存済みコードが実行されるので、変更後は `Cmd/Ctrl + Enter`（またはコマンドパレットの Run）で再実行してください。
- **検索・置換**: `Cmd/Ctrl + F` で検索パネルを開閉します（開いているときにもう一度押すと閉じる。検索欄にフォーカスがある状態でもトグル）。置換も可能。`F3` / `Shift + F3` で次/前の一致へ移動。`Cmd/Ctrl + G` で行番号へジャンプ。
- **複数選択**: `Cmd/Ctrl + D` で次の同じ語を追加選択、`Cmd/Ctrl + Shift + L` で同じ語をすべて選択。
- **コードフォーマット**: `Shift + Alt + F` で Prettier（babel parser）によりアクティブファイルを整形します（未保存の変更はそのまま、保存は別途）。
- ショートカット一覧は `SETTINGS` パネル（`Cmd/Ctrl + ,`）からいつでも参照できます（ローカル制作モードのみ）。
- `Esc` でクイックピッカー / 開いているドロワー / コードパネルを閉じます。

| ショートカット | 動作 |
| --- | --- |
| `Cmd/Ctrl + S` | 未保存コードを整形して全ファイル + メタデータを保存 |
| `Cmd/Ctrl + Enter` | 保存してプレビュー再実行 |
| `Cmd/Ctrl + Alt + T` | 現在のプレビューフレームを 600×600 WebP サムネイルとして保存（ビューア / エディタ、iframe フォーカス中も可） |
| `Cmd/Ctrl + Shift + P` / `F1` | コマンドパレット |
| `Cmd/Ctrl + P` | コードタブをクイックオープン |
| `F2` / タブをダブルクリック | アクティブファイル名を変更 |
| `Alt + ]` / `Alt + [` | 次のタブ / 前のタブ |
| `Cmd/Ctrl + B` | 最後に開いていたパネルを開閉 |
| `Cmd/Ctrl + Shift + M` / `L` / `E` | META / LIBRARY / FILES パネルを開く |
| `Cmd/Ctrl + ,` | SETTINGS パネル（ショートカット一覧）を開く |
| `Alt + 1` / `2` / `3` | CODE / SPLIT / FULL 表示 |
| `Cmd/Ctrl + F` | 検索 / 置換パネルを開閉（エディタ内） |
| `F3` / `Shift + F3` | 次の一致 / 前の一致へ移動 |
| `Cmd/Ctrl + G` | 指定行へ移動 |
| `Cmd/Ctrl + D` | 次の同じ語を追加選択（複数選択） |
| `Cmd/Ctrl + Shift + L` | 同じ語をすべて選択 |
| `Shift + Alt + F` | アクティブファイルをフォーマット（Prettier） |
| `Cmd/Ctrl + /` | 行コメントを切り替え（エディタ内） |
| `Alt + ↑` / `Alt + ↓` | 行を上 / 下へ移動（エディタ内） |
| `Shift + Alt + ↓` / `↑` | 行を下 / 上へ複製（エディタ内） |
| `Cmd/Ctrl + Shift + K` | 行を削除（エディタ内） |
| `Esc` | クイックピッカー / ドロワー / コードパネルを閉じる |

### 右ドロワー

- **META**: **SKETCH** / **LICENSE** の2セクションと、見出しなしの操作行で構成されています。
  - **SKETCH**: `TITLE`（大きめの入力欄） / `CREATED`（日付） / `TAGS`（カンマ区切り、例 `grid, generative`）。
  - **LICENSE**: 6種類のライセンスを **2列グリッド** で表示。選択中は `#0f0` 背景＋黒文字、未選択は薄いグレー塗り。
  - **操作行（見出しなし・説明文なし）**: `THUMBNAIL`（右側のカメラアイコンで現在のプレビューフレームを保存）、`PUBLIC`（公開ギャラリーに表示）、`CODE VIEW`（読み取り専用のソース閲覧を許可）。
  - 最下部（ドロワー下端）に `DELETE SKETCH`（文字のみ・確認あり、`margin-top: auto` で下端に固定）。ID 表示はありません。入力欄は薄いグレーの塗り（`--surface`）で、フォーカス・ホバーで少し濃くなります。テキスト系はフォーカスが外れたタイミングで即保存されます。
- **LIB**:
  - 登録済みライブラリの一覧（見出しなし）。`p5.js` は常に先頭で読み込まれる組み込みライブラリなので一覧には表示しません。`p5.sound.js` / `easing.js` / 追加したライブラリは **チェックボックス** でこの作品での ON/OFF を切り替えます。同じ一覧がどの作品の LIB からでも表示されます。
  - **チェックを入れると**、そのローカルライブラリのコードが `sketch.js` の隣に通常のコードタブ（例: `easing.js`）として追加され、`sketches/<id>/easing.js` に `sketch.js` と同じ仕様で保存されます。編集はそのスケッチ専用のローカル作業コピーにだけ反映され、プレビューでは共有 `libs/` より優先して読み込まれます（ライブラリのバージョンは上がりません）。
  - **ローカル作業コピーのファイルタブを削除したとき**も、このスケッチでのライブラリ使用を OFF にしてチェックボックスを外します。未編集ならダイアログなしで削除し、編集済みなら `DISCARD LOCAL CHANGES` モーダルで確認します。**タブ名を変更したとき**もローカル作業コピーではなくなるため、このスケッチでのライブラリ使用を OFF にします（ファイルは変更後の名前の通常タブとして残ります）。
  - **チェックを外すと**ローカル作業コピーのタブとファイルを削除して無効化します。共有スナップショットから編集されている場合は `DISCARD LOCAL CHANGES` のモーダルダイアログで確認し、`CANCEL` で保持、`DISCARD` で破棄します（未編集なら確認なしで外れます）。
  - 編集した内容を共有ライブラリへ反映するには、そのタブを右クリック → `UPDATE LIBRARY`。`v0.1.0` などのバージョンは共有スナップショット更新時だけ上がります。
  - 各行は `チェックボックス / 名前 / v0.1.0` の並びで、バージョンは右端に固定幅・右揃えで表示します（× ボタンは置きません）。登録解除は行の右クリック → `REMOVE`（確認あり）。
  - **バージョン管理**: バージョンは `MAJOR.MINOR.PATCH`。新規登録は **`v0.1.0`** から開始します。更新時は内容を比較し、変わっていれば **PATCH / MINOR / MAJOR を選ぶモーダル**（PATCH `v0.1.0 → v0.1.1`、MINOR `→ v0.2.0`、MAJOR `→ v1.0.0` の候補を表示。既定フォーカスは PATCH、`Enter` で確定、`CANCEL` / `Esc` で更新中止）を表示します。同一内容ならモーダルを出さず書き換えずバージョンも上げません（`LIB_UNCHANGED`）。バージョンはライブラリ（`libs/`）単位で全作品共通です。更新のたびに旧版と新版のコードを **`libs/history/<library-id>/<version>.js`** に保存するので、アプリ上で表示しなくてもバージョン履歴がシステムに残ります（Git でも追えます）。
  - **ライブラリ行の右クリック**: `SET VERSION`（`MAJOR.MINOR.PATCH` を入力して上書き。先頭の `v` は省略可、不備は `VERSION_ERR`）と `REMOVE`。`UPDATE FROM SOURCE` は置きません。
  - **REMOVE の挙動**: 使っていないスケッチの LIB 一覧からは消えます。すでにそのライブラリを ON にしているスケッチがある場合は、`libs/` のファイルと `registry.json` のエントリを「退避（`retired`）」として残し、既存スケッチはそのまま動き続けます（スナップショットは消えません。既存スケッチの `libraries` 設定も変更しません）。退避されたライブラリは、それを使っているスケッチの LIB 一覧には残ってチェックも外せますが、使っていないスケッチの LIB 一覧には表示されません。どのスケッチも使っていない場合は `registry.json` から削除し、ローカルの `libs/<file>.js` も削除します。退避されたライブラリを同じ名前で再登録すると復帰します。
  - **タブの右クリック**: コードタブを右クリックすると `ADD TO LIBRARY`（登録済みなら `UPDATE LIBRARY`）が選べ、そのファイルを `libs/` と `libs/registry.json` にスナップショット登録/更新します（未保存変更は先に保存。`p5.min.js` など組み込み名は登録不可。既存ライブラリとはファイル名／表示名の大文字小文字を無視して照合するので、`easing.js` から `libs/easing.js` も更新できます）。既存ライブラリの内容が変わっていればバージョン選択モーダル、同じならモーダルなしで `LIB_UNCHANGED` になります。登録済みのライブラリには `REMOVE LIBRARY` も表示されます。登録後は他の作品の LIB 一覧にも同じように表示され、チェックボックスで ON/OFF できます。元スケッチを編集しても自動追従はしません。
  - **ドロップで追加**: `.js` ファイルを **LIB パネルへドラッグ＆ドロップ**するとライブラリとして登録/更新されます（ドラッグ中は `DROP TO ADD LIBRARY` の緑オーバーレイを表示）。同名の既存ローカルライブラリは内容が変わっていればバージョン選択モーダルを表示して更新します。
  - コマンドパレットの `Library: Add active tab from sketch` でも現在のアクティブタブを登録/更新できます。
  - **ビューアのコード表示**: `CODE VIEW` が有効な作品では、読み取り専用コードパネルでライブラリのコードも閲覧できます。スケッチ内にローカル作業コピーがあるライブラリはそのタブ（`easing.js` など）に、共有スナップショットを直接使っている場合は `libs/<file>.js` のタブに表示されます（組み込み p5 とリモート URL は除外）。
- **FILES（共有アセット）**: `assets/` は**全スケッチ共有**のライブラリです。上部のパンくず（`ASSETS / images / ...`）でフォルダを移動します。ツリーの**空きスペースを右クリック**すると `NEW FOLDER` / `UPLOAD` のメニューが出て、現在のフォルダにサブフォルダ作成（`images/`, `fonts/` などのネスト可）やアップロードができます。`.js` は従来どおりコードタブになります。常設のアップロード枠や `NEW FOLDER` 行はありません。
  - **OS からのドロップ**: ファイルを**空きスペースにドロップ**すると現在のフォルダへアップロードされます（ドラッグ中は `DROP TO UPLOAD` と保存先パスの緑オーバーレイを表示）。**フォルダ行やパンくずにドロップ**すると、そのフォルダへ直接アップロードされます。
  - **ドラッグで移動**: ファイル名（`.asset-name`）またはフォルダ名（`.asset-folder-open`）をドラッグし、移動先のフォルダ行もしくはパンくず（`ASSETS` や上位フォルダ）へドロップすると移動できます。ドロップ先は `#0f0` でハイライトされ、同じ移動で参照も自動更新されます（自分自身・配下フォルダ・現在の親フォルダへのドロップは何もしません）。
  - **右クリックメニュー**: 空きスペースでは `NEW FOLDER` / `UPLOAD`。ファイル行では `RENAME` / `COPY PATH` / `DELETE`、フォルダ行では `RENAME` / `DELETE`。メニューを開いている間、右クリックした行は `#0f0` 背景＋黒文字でハイライトされます。行には鉛筆・コピー・× などの操作アイコンを置かず、ドラッグ可能な項目でもカーソルは通常の矢印のままです。
  - **リネーム / 移動**: 右クリックの `RENAME`（ファイルは名前のダブルクリックでも可）で入力欄を開き、`Enter` 確定 / `Esc` キャンセル。入力欄は `assets/` からの相対パス（例: `images/photo.png`）なので、パスを書き換えるだけで別フォルダへ移動できます（必要な親フォルダは自動作成）。名前は URL 安全な ASCII に正規化され、同名がある場合は `RENAME_ERR: ASSET_EXISTS`、`.js` や未対応拡張子は拒否されます。
  - **コード参照の自動更新**: フォルダ/ファイルのリネーム・移動時、全スケッチの `.js` にある静的参照（`assets/images/photo.png` や `'./assets/...'`、フォルダ改名なら配下の `assets/<folder>/...` すべて）を新しいパスへ書き換えます（トーストに更新数）。現在開いているスケッチはエディタ内容とプレビューにも反映。ただしテンプレート補間や文字列連結で組み立てた動的パス、`libs/` 内、素材ファイル内の参照は対象外です。
  - **削除**: 右クリックの `DELETE` を選ぶと、そのアセット（フォルダなら配下すべて）を利用しているスケッチ名とファイル名を確認ダイアログに表示します（「Used in N sketches: ...」）。キャンセルすれば何も消えず、確認すると削除されます（コード内の参照は残るため壊れる点に注意。削除前に未保存の編集は保存されます）。
  - **COPY PATH**: 右クリックの `COPY PATH` で `assets/<path>` をクリップボードへコピーします。
- **SETTINGS**: `SHORTCUTS` 一覧のみ。テーマカラーの変更 UI はありません（配色は白地・黒・`#0f0` 固定）。公開側に SETTINGS はありません。

### コード規約（p5 グローバルモード）

- `import` / `export` は不要（というより使えません）。各ファイルは **classic script** として次の順に読み込まれます。

  ```
  p5.js（必須・常に先頭） → ON のライブラリ（libs/registry.json の順。スケッチ内ローカルコピーがあればそのファイル） → コードタブ（files 配列 = タブ順）
  ```

- トップレベルの `const` / `class` / `function` は後続ファイルからそのまま参照できます（例: `sketch.js` から `Easing.easeOutCubic(t)` や別タブの関数を呼ぶ）。
- アセットは**全スケッチ共有**です。実行ページは `<base href="../../">` を持つため、作品コード内では `assets/images/foo.png` のような **`assets/` からの相対パス**で参照します（例: `loadImage('assets/images/foo.png')`、`loadJSON('assets/data/items.json')`）。dev では `/assets/...`、GitHub Pages では `/<repo>/assets/...` に解決されます。
- フォルダ名は `[A-Za-z0-9][A-Za-z0-9_-]*`（40文字まで、最大 8 階層）。アセットのファイル名はアップロード時に URL 安全な ASCII 名へ変換されます（`My Photo (1).PNG` → `My_Photo_1.png`）。同じフォルダ内の同名ファイルは `-2` が付きます。
- 対応アセット拡張子: `png jpg jpeg gif webp svg ttf otf woff woff2 json csv txt frag vert glsl mp3 wav ogg m4a mp4 webm`（1 ファイル最大 20MB）。`.js` はコードタブへ。
- 自動書き換えはコード内の `assets/...` 文字列（コメント含む）が対象です。`'assets/images/' + name` やテンプレート補間 `${...}` で組み立てたパス、`libs/` のコード、JSON などのアセット内に書かれたパスは追従しません。フォルダ改名は `assets/<folder>/` プレフィックス一致で配下の静的パスをまとめて更新します。
- ライブラリ: 同梱の `easing.js` / `cycle.js` / `palette.js` / `clock.js` と `p5.sound.js` が最初から登録済みです（`palette.js` の `getPalette()` は `cycle.js` の `Rand` を使います）。自作クラスは `libs/` に `.js` として置くか、コードタブの右クリック（`ADD TO LIBRARY` / `UPDATE LIBRARY`）または `.js` ファイルを LIB パネルへドロップして登録し、各作品の LIB 一覧でチェックボックスを ON にするとグローバルに使えます（例: `libs/easing.js`）。登録はスナップショットで、新規は `v0.1.0` から始まり、内容を更新すると PATCH / MINOR / MAJOR を選ぶモーダルが表示されます（同一内容なら据え置き、`SET VERSION` で手動上書きも可能）。スケッチでチェックを入れるとローカル作業コピーのタブが追加され、編集後はタブの右クリック `UPDATE LIBRARY` で共有ライブラリへ反映できます。LIB から `REMOVE` しても、使用中のスケッチがある場合はそのスナップショットが残り、既存スケッチは動き続けます。リモート URL のライブラリは CDN 等から直接読み込まれます（オフラインでは使えません）。

## データ構造

```
5ketch/
├─ sketches/                    # 作品（Git 管理）
│  ├─ _template/sketch.js       # 新規作成時の雛形（_ 始まりは作品として扱わない）
│  └─ 2026-01-01-example/       # 1 作品 = 1 ディレクトリ（ID = ディレクトリ名、現在は未作成）
│     ├─ sketch.json            # メタデータ
│     ├─ sketch.js              # コードタブ（ルート直下の .js、順序 = タブ順）
│     ├─ utils.js
│     └─ thumb.webp             # ギャラリー用サムネイル（600×600 WebP、npm run thumbnails で生成）
├─ assets/                      # 全スケッチ共有アセット（Git 管理、フォルダ自由。素材は公開可のみ）
│  ├─ images/
│  │  └─ foo.png
│  └─ fonts/
│     └─ bar.ttf
├─ libs/                        # ライブラリ登録庫（Git 管理・ファイル名/表示名は小文字）
│  ├─ registry.json
│  ├─ history/                  # バージョンごとの履歴（<id>/<version>.js、配信されない）
│  ├─ p5.js                     # p5 1.11.13 非圧縮（devプレビュー専用・引数チェック有効）
│  ├─ p5.min.js                 # p5 1.11.13（公開ビルド用, LGPL-2.1, libs/p5.LICENSE.txt）
│  ├─ p5.sound.min.js           # p5.sound 1.0.1
│  ├─ easing.js                 # イージング関数
│  ├─ cycle.js                  # Cycle / Rand
│  ├─ palette.js                # CUD パレット + getPalette
│  └─ clock.js                  # Clock
├─ shared/                      # ブラウザ / Node 共用の純粋ロジック（検証・実行HTML・ライセンス・UIスケール）
├─ server/
│  ├─ store.mjs                 # ファイル I/O・検証・パス封じ込め・マニフェスト
│  └─ local-plugin.mjs          # dev 専用 Vite プラグイン（/api, 実行HTML, 静的配信）
├─ src/
│  ├─ app/                      # 公開にも含まれる UI（ギャラリー / Boids 円形シーン・パラメータパネル / アイコン / ビューア / 読み取り専用コード表示）
│  ├─ local/                    # ★ローカル専用（エディタ / API クライアント / クイックピック / ショートカット定義 / サムネイル撮影）→ 本番で除去
│  ├─ styles/base.css           # 公開共通 CSS（共通カラー変数・レイアウト）
│  └─ styles/studio.css         # ★ローカル専用 CSS
├─ scripts/                     # build-static / verify-dist / new-sketch / vendor-p5 / capture-thumbnails
├─ tests/                       # node:test（検証・ストア・API ガード・Boids / パラメータ / コンソール / リサイズ）
├─ .github/workflows/           # ci.yml（PR）/ deploy.yml（main → Pages）
├─ start.command                # macOS 用ローカル起動スクリプト（ダブルクリック）
├─ AGENTS.md                    # エージェント・将来の自分向けの境界/規約
├─ index.html / vite.config.ts / tsconfig.json / package.json
```

### `sketch.json`

```json
{
  "id": "2026-01-01-example",
  "title": "EXAMPLE_01",
  "createdAt": "2026-01-01",
  "tags": ["generative"],
  "license": "MIT",
  "public": true,
  "showCode": true,
  "libraries": ["easing"],
  "files": ["sketch.js", "utils.js"]
}
```

- `public`: `true` の作品だけが `dist/` に含まれます。dev のギャラリーでは `public: false` は緑（`#0f0`）の太枠で表示。
- `showCode`: `false` にすると公開側のコード閲覧ボタンが出ません。**実行用 JS 自体は配信される**ため、ソース秘匿の仕組みではありません。
- ギャラリーの円サイズ・初期位置・速度は実行時の乱数とパラメータから決めます（`sketch.json` には保存しません）。
- manifest には `thumbUrl`（`sketches/<id>/thumb.webp` または `null`）が入り、公開ビルドでは public 作品のサムネイルだけをコピーします。
- 実行ページ（dev の `sketches/<id>/__preview.html` / 公開 `sketches/<id>/index.html`）は `<base href="../../">` とサイトルート相対のスクリプト（`libs/...`, `sketches/<id>/...`）を使います。
- 公開ビルドでは、アプリのバンドルは `dist/_app/`（Vite の `build.assetsDir: '_app'`）、共有アセットは `dist/assets/` にフォルダ構造ごとコピーされます。**`assets/` に置いた素材は公開前提**として扱ってください（`public: false` の作品からしか使っていなくても `dist/assets/` に含まれます）。
- `libraries`: ON にしたライブラリ ID（`p5` は暗黙で常に先頭）。
- ライセンス: `CC0-1.0` / `CC-BY-4.0` / `CC-BY-SA-4.0` / `CC-BY-NC-4.0` / `MIT` / `ARR`（All Rights Reserved）。
- **注意**: リポジトリを公開設定にすると、`public: false` の下書きも GitHub 上では誰でも閲覧できます。`public: false` は「サイトに載せない」という意味です。認証情報や公開不可の素材はコミットしないでください。

### `libs/registry.json`

```json
{
  "libraries": [
    { "id": "p5", "name": "p5.js", "src": "libs/p5.min.js", "version": "1.11.13", "builtin": true },
    { "id": "p5-sound", "name": "p5.sound.js", "src": "libs/p5.sound.min.js", "version": "1.0.1", "builtin": false },
    { "id": "easing", "name": "easing.js", "src": "libs/easing.js", "version": "0.1.0", "builtin": false },
    { "id": "cycle", "name": "cycle.js", "src": "libs/cycle.js", "version": "0.1.0", "builtin": false },
    { "id": "palette", "name": "palette.js", "src": "libs/palette.js", "version": "0.1.0", "builtin": false },
    { "id": "clock", "name": "clock.js", "src": "libs/clock.js", "version": "0.1.0", "builtin": false }
  ]
}
```

リモートライブラリは `src` の代わりに `"url": "https://..."` を持ちます。ビルド時は公開作品が実際に使うローカルライブラリだけを `dist/libs/` にコピーします（スケッチ内ローカルコピーが使うファイルは通常のコードタブとして `dist/sketches/<id>/` にコピー）。`libs/history/` はビルドにも配信にも含めません。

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
- パスは ID / ファイル名 / フォルダ名のホワイトリスト検証に加え、`path.resolve` 後のルート内チェックと symlink 拒否を実施。ファイル書き込みは一時ファイル + rename のアトミック書き込み、サイズ上限あり（コード 1MB / ライブラリ 8MB / アセット 20MB）。共有アセットの API は `/api/assets` 以下（`listAssetLibrary` / `uploadAsset` / `createAssetFolder` / `renameAssetPath` / `assetUsage` / `deleteAssetPath`）に集約し、旧 per-sketch の `sketches/<id>/assets` は廃止しました。
- プレビュー iframe は `sandbox="allow-scripts allow-downloads allow-pointer-lock"`（`allow-same-origin` なし）で親ページ・API から隔離。実行に必要な静的 GET（`/sketches/*`、`/libs/*`）のみ `Access-Control-Allow-Origin: *` を返します。ローカル撮影用のブリッジは dev の `__preview.html` にだけ注入し、`postMessage` で canvas の 600×600 WebP を親へ返します（公開 `index.html` には含めず `verify-dist` が検査）。
- `verify-dist` は、`dist/` に非公開作品・`sketch.json`・非公開サムネイル・API 文字列・CodeMirror / エディタコード・クイックピック / ライブラリ登録系のローカル実装が含まれていないことを検査し、1 件でもあればビルドを失敗させます。
- ローカル専用 API には `POST /api/libs`（`.js` アップロード、`x-bump: patch|minor|major` 省略時 patch）、`PUT /api/libs/:id/version`（ライブラリのバージョン手動設定）、`DELETE /api/libs/:id`（未使用なら削除、使用中なら `retired` 化して既存スケッチ用に保持）、`POST /api/libs/from-sketch`（作品の保存済み `.js` をライブラリ登録/更新、`bump` 省略時 patch）、`POST /api/sketches/:id/thumbnail`（`image/webp` の現在フレーム保存）があり、どれも /api のループバック + `x-5ketch-local` ガードと検証を通ります。
- カラーは固定（変更 UI・`localStorage` 保存なし）。作品コードは sandbox iframe 内のため親の `localStorage` や dev API にアクセスできません。

## 参考

- 作品ディレクトリ・共通ライブラリ・テンプレート運用の考え方は [koya-kimura/p5-editor](https://github.com/koya-kimura/p5-editor) を参考にしています。
- UI のレイアウト・トークン・操作感は提供されたデザインプロトタイプを正としています。
