#!/bin/sh
set -eu
cd "$(dirname "$0")"
EXTENSION_DIR=$(pwd)
VERSION=$(node -p "require('./manifest.json').version")
STAGE=$(mktemp -d "${TMPDIR:-/tmp}/markdown-viewer-firefox.XXXXXX")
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

# Patch manifest.json and background.js for Firefox MV3 event page compatibility
# and AMO's mandatory data_collection_permissions declaration (Firefox 140+).
node -e '
const fs = require("node:fs");
const path = require("node:path");
const dir = process.argv[1];

const manifestPath = path.join(dir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
manifest.background = {
  scripts: ["common.js", "clip.js", "background.js"]
};
manifest.browser_specific_settings = {
  gecko: {
    id: "contact@markdownviewer.org",
    strict_min_version: "140.0",
    data_collection_permissions: {
      required: ["none"]
    }
  }
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

const bgPath = path.join(dir, "background.js");
const bg = fs.readFileSync(bgPath, "utf8");
const patched = bg.replace(/^importScripts\("common\.js",\s*"clip\.js"\);\s*\n/m, "");
if (patched === bg) {
  throw new Error("Expected importScripts line not found in background.js");
}
fs.writeFileSync(bgPath, patched);
' "$RUNTIME"

PACKAGE="markdown-viewer-firefox-$VERSION.zip"
(cd "$RUNTIME" && zip -q -r "$STAGE/$PACKAGE" manifest.json LICENSE.txt NOTICE.txt ./*.js index.html content.css reader.css theme.css file-access.png _locales popup icons vendor)
unzip -tq "$STAGE/$PACKAGE"
mv "$STAGE/$PACKAGE" dist/
printf 'Firefox ZIP: %s/dist/%s\n' "$EXTENSION_DIR" "$PACKAGE"
