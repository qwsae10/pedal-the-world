#!/bin/sh
# Publish what is committed on main to the bike.
#
#   tools/release.sh
#
# Stamps version.json with the time, commits that, and pushes main to GitHub.
# GitHub Pages serves main, and the game checks version.json from its main
# menu, so the bike reloads itself onto the new version within about twenty
# minutes of being on the menu (at once when the app is opened).
set -e
cd "$(dirname "$0")/.."
[ "$(git rev-parse --abbrev-ref HEAD)" = "main" ] || { echo "Switch to main first."; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Commit or stash your changes first."; exit 1; }
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/all.js | tail -1 | grep -q " 0 failed" || { echo "Tests are failing: not releasing."; exit 1; }
V=$(date -u +%Y.%m.%d.%H%M)
printf '{ "version": "%s" }\n' "$V" > version.json
git add version.json
git commit -q -m "Release $V"
git push origin main
echo "Released $V"
