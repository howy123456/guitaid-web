#!/bin/zsh
cd -- "${0:A:h}"
if /usr/bin/curl --silent --fail http://localhost:8787/app-config.js 2>/dev/null | /usr/bin/grep -q GuitAIdConfig; then
  open http://localhost:8787
  exit 0
fi
open http://localhost:8787
if command -v node >/dev/null 2>&1; then
  node server.cjs
elif [[ -x "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node" ]]; then
  "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node" server.cjs
elif command -v python3 >/dev/null 2>&1; then
  python3 -m http.server 8787 --bind 127.0.0.1 --directory public
else
  print '請先安裝 Node.js 20 以上版本，再重新開啟。https://nodejs.org/'
  read -r '?按 Enter 關閉'
fi
