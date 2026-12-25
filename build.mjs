import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { resolve } from "node:path";

const { version } = JSON.parse(readFileSync("extension/manifest.json"));
const dist = resolve("extension/dist");
mkdirSync(dist, { recursive: true });
for (const [name, script] of [
  ["chromium", "package-chromium.sh"],
  ["firefox", "package-firefox.sh"],
]) {
  execFileSync("sh", ["extension/" + script], { stdio: "inherit" });
  const file =
    name === "firefox" ? "markdown-viewer-firefox-" : "markdown-viewer-";
  const zip = resolve(dist, file + version + ".zip");
  const out = resolve(dist, name);
  // Extract into a new directory so stale files never enter the unpacked build.
  const stage = resolve(dist, name + "-" + process.pid);
  execFileSync("unzip", ["-q", zip, "-d", stage]);
  if (existsSync(out)) rmSync(out, { recursive: true });
  renameSync(stage, out);
}
