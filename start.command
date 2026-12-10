#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:$PATH"
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  print -u2 'Install Node.js 24 or newer on this Mac (brew install node), then run this launcher again.'
  exit 1
fi
if ! node -e "require('node:sqlite')" >/dev/null 2>&1; then
  print -u2 'GameHub requires Node.js with node:sqlite. Install Node.js 24 or newer.'
  exit 1
fi
if [[ ! -d node_modules/express || ! -d node_modules/playwright-core || package-lock.json -nt node_modules/.package-lock.json ]]; then
  npm ci --no-audit --no-fund
fi
exec node server/main.mjs "$@"
