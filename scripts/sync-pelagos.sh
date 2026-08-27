#!/usr/bin/env bash
# Re-vendors the Pelagos game into public/games/pelagos from a local checkout
# of https://github.com/andrewheldy/pelagos. Run after updating the game.
#
# Usage: scripts/sync-pelagos.sh [path-to-pelagos-checkout]
set -euo pipefail

SRC="${1:-../pelagos}"
DEST="$(dirname "$0")/../public/games/pelagos"

if [ ! -f "$SRC/index.html" ]; then
  echo "error: $SRC doesn't look like a Pelagos checkout (no index.html)" >&2
  exit 1
fi

mkdir -p "$DEST/src/vendor"
cp "$SRC/index.html" "$DEST/index.html"
cp "$SRC/src/world.js" "$SRC/src/game.js" "$SRC/src/style.css" "$DEST/src/"
cp "$SRC/src/vendor/supabase-js.js" "$DEST/src/vendor/supabase-js.js"

echo "Synced Pelagos from $SRC into $DEST"
