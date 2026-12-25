#!/bin/sh
set -eu
cd "$(dirname "$0")"
VERSION=$(node -p "require('./manifest.json').version")
STAGE=$(mktemp -d "${TMPDIR:-/tmp}/markdown-viewer-release.XXXXXX")
trap 'rm -rf "$STAGE"' EXIT
trap 'exit 1' HUP INT TERM
RUNTIME="$STAGE/runtime"
mkdir -p "$RUNTIME/icons" "$RUNTIME/vendor" dist

cp ../LICENSE "$RUNTIME/LICENSE.txt"
cp ../NOTICE.md "$RUNTIME/NOTICE.txt"
cp manifest.json ./*.js index.html content.css reader.css theme.css file-access.png "$RUNTIME/"
cp -R _locales popup "$RUNTIME/"
cp icons/icon16.png icons/icon20.png icons/icon24.png icons/icon32.png icons/icon48.png icons/icon128.png "$RUNTIME/icons/"
cp vendor/*.js "$RUNTIME/vendor/"
for f in vendor/*.LICENSE; do cp "$f" "$RUNTIME/vendor/$(basename "$f").txt"; done


node verify.mjs "$RUNTIME"
PACKAGE="markdown-viewer-$VERSION.zip"
(cd "$RUNTIME" && zip -q -r "$STAGE/$PACKAGE" manifest.json LICENSE.txt NOTICE.txt ./*.js index.html content.css reader.css theme.css file-access.png _locales popup icons vendor)
unzip -tq "$STAGE/$PACKAGE"

mv "$STAGE/$PACKAGE" dist/
