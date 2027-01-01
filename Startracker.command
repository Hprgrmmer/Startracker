#!/bin/bash
# Double-click on a Mac to start Startracker and open it in the browser.
cd "$(dirname "$0")" || exit 1
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null; then
  echo "Startracker needs Node.js. Install the LTS version from https://nodejs.org, then double-click this file again."
  read -r -p "Press Enter to close. "
  exit 1
fi
node tools/serve.mjs --open || read -r -p "Press Enter to close. "
