import { relative, join } from "node:path";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (target, file) =>
  readFileSync("extension/dist/" + target + "/" + file);
const manifest = (target) => JSON.parse(read(target, "manifest.json"));
const chromium = manifest("chromium");
const firefox = manifest("firefox");
assert.deepEqual(chromium.background, { service_worker: "background.js" });
assert.deepEqual(firefox.background.scripts, [
  "common.js",
  "clip.js",
  "background.js",
]);
assert.equal(
  firefox.browser_specific_settings.gecko.strict_min_version,
  "140.0",
);
assert.equal(firefox.version, chromium.version);
assert(!read("firefox", "background.js").toString().includes("importScripts("));
const files = (target) =>
  readdirSync("extension/dist/" + target, {
    recursive: true,
    withFileTypes: true,
  })
    .filter((f) => f.isFile())
    .map((f) =>
      relative("extension/dist/" + target, join(f.parentPath, f.name)),
    )
    .sort();
const paths = files("chromium");
assert.deepEqual(paths, files("firefox"));
for (const file of paths) {
  assert(
    !/(^|\/)(store|tools|dist|node_modules|\.git|\.env)(\/|$)|\.(sh|zip|mjs)$/.test(
      file,
    ),
    file,
  );
  if (!["manifest.json", "background.js"].includes(file))
    assert(read("chromium", file).equals(read("firefox", file)), file);
}
console.log("Verified both builds:", paths.length, "files each");
