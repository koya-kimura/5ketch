#!/bin/bash
# 5ketch — ローカル制作モードを起動する macOS 用 .command ファイル
# Finder からダブルクリックすると Terminal が開き、エディタが立ち上がります。

cd "$(dirname "$0")" || exit 1

pause_on_error() {
  echo
  read -n 1 -s -r -p "Enter キーで閉じます..." _
  echo
}

fail() {
  echo "エラー: $1"
  pause_on_error
  exit 1
}

# --- Node.js / npm チェック ------------------------------------------------
if ! command -v node >/dev/null 2>&1; then
  fail "Node.js が見つかりません。Node.js 22.12 以上（推奨: 24）をインストールしてください。"
fi
if ! command -v npm >/dev/null 2>&1; then
  fail "npm が見つかりません。"
fi
if ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) ? 0 : 1)'; then
  fail "Node.js 22.12 以上が必要です（現在: $(node -v)）。.nvmrc は 24 です。"
fi

# --- 既に起動中の 5ketch を探す / 空きポートを選ぶ -------------------------
is_5ketch() {
  curl --max-time 1 -fsS "http://localhost:$1/data/sketches.json" 2>/dev/null | grep -q '"sketches"'
}

port_in_use() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

PORT=""
for candidate in 5173 5174 5175 5176 5177 5178 5179 5180; do
  if is_5ketch "$candidate"; then
    URL="http://localhost:$candidate/"
    echo "5ketch は既に起動しています: $URL"
    if [ "${KETCH_NO_OPEN:-}" != "1" ]; then
      open "$URL"
    fi
    sleep 1
    exit 0
  fi
  if ! port_in_use "$candidate"; then
    PORT="$candidate"
    break
  fi
done

if [ -z "$PORT" ]; then
  fail "空きポートが見つかりませんでした（5173〜5180）。"
fi

URL="http://localhost:$PORT/"

# --- 依存関係（初回のみ） ---------------------------------------------------
if [ ! -d node_modules ] || [ ! -x node_modules/.bin/vite ]; then
  echo "依存パッケージをインストールしています (npm ci)..."
  if ! npm ci; then
    fail "npm ci に失敗しました。ネットワーク接続と Node.js のバージョンを確認してください。"
  fi
fi

# --- サーバー起動後にブラウザを開く（バックグラウンド） ---------------------
if [ "${KETCH_NO_OPEN:-}" != "1" ]; then
  (
    for _ in $(seq 1 120); do
      if is_5ketch "$PORT"; then
        open "$URL"
        exit 0
      fi
      sleep 0.5
    done
  ) &
fi

echo "5ketch を起動しています: $URL"
echo "終了するには Ctrl+C を押してください。"
echo

npm run dev -- --port "$PORT" --strictPort
status=$?

if [ "$status" -ne 0 ] && [ "$status" -ne 130 ] && [ "$status" -ne 143 ]; then
  echo
  echo "開発サーバーが異常終了しました (exit $status)。"
  pause_on_error
fi
exit "$status"
