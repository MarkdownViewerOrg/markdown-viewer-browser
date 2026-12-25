import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("./", import.meta.url));
const directory = process.argv[2] ? resolve(process.argv[2]) : source;
const read = (file) => readFileSync(join(directory, file), "utf8");
const manifest = JSON.parse(read("manifest.json"));
// https://developer.chrome.com/docs/extensions/reference/api/i18n#locales
const locales = [
  "am", "ar", "bg", "bn", "ca", "cs", "da", "de", "el", "en", "en_AU", "en_GB", "en_US", "es", "es_419", "et",
  "fa", "fi", "fil", "fr", "gu", "he", "hi", "hr", "hu", "id", "it", "ja", "kn", "ko", "lt", "lv", "ml", "mr", "ms",
  "nl", "no", "pl", "pt_BR", "pt_PT", "ro", "ru", "sk", "sl", "sr", "sv", "sw", "ta", "te", "th", "tr", "uk", "vi",
  "zh_CN", "zh_TW",
];
const allowedSites = ["https://translate.google.com/*"];

assert.equal(manifest.manifest_version, 3);
assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
assert.equal(manifest.default_locale, "en");
assert.equal(manifest.content_scripts.length, 2);
assert.deepEqual(manifest.content_scripts[0].matches, allowedSites);
assert.deepEqual(manifest.content_scripts[1].matches, ["file:///*"]);
assert.deepEqual(manifest.content_scripts[1].js, ["common.js", "tab-source.js", "detect.js"]);
for (const script of manifest.content_scripts) assert.equal(script.all_frames, undefined);
assert.deepEqual(manifest.permissions, ["activeTab", "contextMenus", "scripting", "storage"]);
assert.deepEqual(manifest.host_permissions, ["file:///*"]);
assert.deepEqual(manifest.optional_host_permissions, ["*://*/*"]);
assert.deepEqual(manifest.background, { service_worker: "background.js" });
for (const field of ["optional_permissions",
  "externally_connectable", "web_accessible_resources", "key", "update_url"]) {
  assert.equal(manifest[field], undefined, `Unexpected manifest field: ${field}`);
}

const pages = [manifest.action.default_popup, "index.html"];
const pageAssets = pages.flatMap(file =>
  [...read(file).matchAll(/(?:src|href)="([^":#]+)"/g)].map(([, path]) => join(dirname(file), path)),
);
for (const file of [...manifest.content_scripts[0].js, ...manifest.content_scripts[0].css,
  ...Object.values(manifest.action.default_icon), ...pageAssets,
  ...manifest.content_scripts[1].js, manifest.background.service_worker, "overlay.js",
  "vendor/web-clip.min.js", "vendor/katex.min.js", "vendor/mermaid.min.js", "file-access.png"]) {
  assert.ok(statSync(join(directory, file)).size > 0, `Empty or missing runtime asset: ${file}`);
}

const manifestMessages = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map(([, key]) => key);
const scripts = ["web-import.js", "reader.js", "render.js", "standalone.js", "popup/popup.js", "content.js"].map(read);
const pageMessages = [...pages.map(read), ...scripts].flatMap(page => [
  ...[...page.matchAll(/data-(?:message|label|title)="(\w+)"/g)].map(([, key]) => key),
  ...[...page.matchAll(/(?<![.\w])get\("(\w+)"/g)].map(([, key]) => key),
  ...[...page.matchAll(/chrome\.i18n\.getMessage\("(\w+)"/g)].map(([, key]) => key),
]);
const stateMessages = ["selectionMarkdown", "selectionAI", "clipHint", "checking", "loading", "ready", "viewing", "readerOpen", "unavailable", "restricted", "blocked", "notText",
  "downloaded", "tooLarge", "readFailed", "fileReadFailed", "previewFailed", "pageChanged", "fileAccessOn",
  "fileAccessOff", "translateTab", "noMarkdownInFolder", "permissionNeeded", "imageHidden", "imageUnavailable",
  "imageNeedsFolder", "copied", "codeSelected", "downloadStarted", "expandSection", "sampleDocument",
  ...["note", "tip", "important", "warning", "caution"].map(kind => `alert_${kind}`)];
// Chromium's desktop UI resolves Norwegian Bokmål as nb, while the store documents no.
assert.deepEqual(readdirSync(join(directory, "_locales")).sort(), [...locales, "nb"].sort());
assert.equal(read("_locales/nb/messages.json"), read("_locales/no/messages.json"), "Norwegian catalogs must match");
const reference = JSON.parse(read("_locales/en/messages.json"));
const tokens = message => [...message.matchAll(/\$([a-z_]+)\$/gi)].map(([, name]) => name.toLowerCase()).sort();
for (const locale of locales) {
  const messages = JSON.parse(read(`_locales/${locale}/messages.json`));
  assert.deepEqual(Object.keys(messages).sort(), Object.keys(reference).sort(), `${locale}: locale keys differ from English`);
  for (const key of [...manifestMessages, ...pageMessages, ...stateMessages]) {
    assert.ok(messages[key]?.message?.trim(), `${locale}: missing ${key}`);
  }
  // A lone "$" breaks loading the whole locale. Chrome prints a run of n dollar signs as n - 1.
  for (const [key, { message, placeholders = {} }] of Object.entries(messages)) {
    assert.ok(message.trim(), `${locale}: empty ${key}`);
    assert.deepEqual(placeholders, reference[key].placeholders ?? {}, `${locale}: placeholders differ in ${key}`);
    assert.deepEqual(tokens(message), tokens(reference[key].message), `${locale}: placeholder usage differs in ${key}`);
    const rest = message.replace(/\${2,}/g, "").replace(/\$(\w+)\$/g, (match, name) =>
      name.toLowerCase() in placeholders ? "" : match);
    assert.ok(!rest.includes("$"), `${locale}: unescaped $ in ${key}`);
  }
  assert.ok(Array.from(messages.name.message).length <= 75, `${locale}: extension name too long`);
  assert.ok(Array.from(messages.description.message).length <= 132, `${locale}: short description too long`);
  assert.ok(messages.sampleName.message.endsWith(".md"), `${locale}: sample must retain the .md file extension`);
}

function checkPng(file, width, height, { opaque = false } = {}) {
  const data = readFileSync(join(directory, file));
  assert.equal(data.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `Not a PNG: ${file}`);
  assert.equal(data.subarray(12, 16).toString(), "IHDR", `Invalid PNG: ${file}`);
  assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [width, height], `Incorrect size: ${file}`);
  if (opaque) assert.deepEqual([data[24], data[25]], [8, 2], `Expected an RGB PNG without alpha: ${file}`);
}

for (const size of [16, 32, 48, 128]) checkPng(manifest.icons[size], size, size);
for (const [size, path] of Object.entries(manifest.action.default_icon)) {
  checkPng(path, Number(size), Number(size));
}
console.log(`Verified ${manifest.version}: ${locales.length} locales, runtime files, site access and image dimensions.`);
