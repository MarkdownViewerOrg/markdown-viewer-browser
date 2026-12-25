/* global chrome, importScripts, viewer */
importScripts("common.js", "clip.js");

const detectFiles = ["common.js", "tab-source.js", "detect.js"];
const readerFiles = [
  "vendor/markdown-it.min.js", "vendor/footnote.min.js", "vendor/highlight.min.js",
  "vendor/dompurify.min.js", "render.js", "reader.js", "overlay.js",
];
const libraries = ["katex", "mermaid"];
const sitesKey = "viewerSites";
const pendingKey = "viewerPendingSites";

// Sites the user enabled are stored as match patterns and registered with the browser,
// so automatic preview does not depend on this worker being awake.
let syncing = Promise.resolve();
function syncSites() {
  syncing = syncing.then(async () => {
    // A permission prompt can close the popup that asked, so the request is recorded first
    // and confirmed here once the browser reports the grant.
    const { [sitesKey]: stored = [], [pendingKey]: pending = [] } = await chrome.storage.local.get([sitesKey, pendingKey]);
    const granted = [];
    for (const pattern of new Set([...stored, ...pending])) {
      if (await chrome.permissions.contains({ origins: [pattern] })) granted.push(pattern);
    }
    await chrome.storage.local.set({ [sitesKey]: granted, [pendingKey]: [] });
    await chrome.scripting.unregisterContentScripts({ ids: ["sites"] }).catch(() => {});
    if (granted.length) {
      await chrome.scripting.registerContentScripts([{
        id: "sites", js: detectFiles, matches: granted, runAt: "document_end", persistAcrossSessions: true,
      }]);
    }
  }).catch(() => {});
  return syncing;
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  void syncSites();
  if (reason === "install") {
    void chrome.tabs.create({ url: chrome.runtime.getURL("index.html?welcome") });
  }
});
chrome.runtime.onStartup.addListener(() => { void syncSites(); });
chrome.permissions.onAdded.addListener(() => { void syncSites(); });
chrome.permissions.onRemoved.addListener(() => { void syncSites(); });

async function readLocal(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!response.ok) return null;
    const source = viewer.decode(await viewer.readResponse(response));
    if (source.includes("\x00")) throw new Error("notText");
    return source;
  } catch (error) {
    if (["tooLarge", "notText"].includes(error.message)) throw error;
    return null;
  }
}

async function preview(tabId) {
  const target = { tabId };
  await chrome.scripting.executeScript({ target, files: ["common.js", "tab-source.js"] });
  const [{ result: page }] = await chrome.scripting.executeScript({
    target,
    func: () => ({
      url: location.href,
      status: globalThis.viewerTabSource.status(),
      loaded: Boolean(globalThis.mountMarkdownReader && globalThis.viewerOverlay && globalThis.renderViewerMarkdown),
    }),
  });
  if (page.status === "viewing") return { state: "viewing" };
  if (page.status !== "ready") return { state: page.status };

  let record;
  if (page.url.startsWith("file:")) {
    const source = await readLocal(page.url);
    if (source !== null) record = { name: viewer.filename(page.url), source, url: page.url };
  }
  if (!record) {
    const [{ result }] = await chrome.scripting.executeScript({
      target,
      func: async expected => {
        if (location.href !== expected) return { error: "pageChanged" };
        try { return { record: await globalThis.viewerTabSource.read() }; }
        catch (error) { return { error: error.message }; }
      },
      args: [page.url],
    });
    if (result.error) return { state: result.error };
    record = result.record;
  }

  const css = await viewer.readerCss();
  if (!page.loaded) await chrome.scripting.executeScript({ target, files: readerFiles });
  const [{ result: opened }] = await chrome.scripting.executeScript({
    target,
    func: (document, style) => {
      if (location.href !== document.url) return false;
      globalThis.viewerOverlay.open(document, style);
      return globalThis.viewerOverlay.active();
    },
    args: [record, css],
  });
  return { state: opened ? "viewing" : "pageChanged" };
}

const known = ["tooLarge", "notText", "downloaded", "fileReadFailed", "readFailed", "pageChanged"];
const handlers = {
  // From detect.js on a local file or an enabled site.
  async auto(message, sender) {
    if (!sender.tab || sender.frameId !== 0) return;
    if (sender.url?.startsWith("file:") && !(await viewer.getSettings()).autoFile) return;
    await preview(sender.tab.id);
  },
  // From the reader inside a tab.
  async library({ name }, sender) {
    if (!sender.tab || !libraries.includes(name)) return { ok: false };
    await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, frameIds: [sender.frameId] }, files: [`vendor/${name}.min.js`],
    });
    return { ok: true };
  },
  async read(message, sender) {
    if (!sender.tab || !sender.url?.startsWith("file:")) return {};
    return { source: await readLocal(sender.url.split("#")[0]) };
  },
  // From the toolbar popup.
  async preview({ tabId }, sender) {
    if (sender.tab) return {};
    try {
      return await preview(tabId);
    } catch (error) {
      return { state: known.includes(error.message) ? error.message : "previewFailed" };
    }
  },
  async exit({ tabId }, sender) {
    if (sender.tab) return {};
    await chrome.scripting.executeScript({ target: { tabId }, func: () => globalThis.viewerOverlay?.close(true) });
    return { state: "ready" };
  },
  async sites(message, sender) {
    if (sender.tab) return {};
    await syncSites();
    return { ok: true };
  },
};

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const handler = handlers[message?.type];
  if (!handler || sender.id !== chrome.runtime.id) return false;
  handler(message, sender).then(respond, () => respond({ state: "previewFailed" }));
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const id of ["selectionMarkdown", "selectionAI", "copyPage", "copyAI", "readPage"]) {
      chrome.contextMenus.create({
        id, title: viewer.get(id), contexts: [id.startsWith("selection") ? "selection" : "page"],
        documentUrlPatterns: ["https://*/*", "http://*/*"],
      });
    }
  });
});
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  const tabId = tab.id;
  try {
    await globalThis.clipTab(tabId, info.menuItemId, info.frameId);
    await chrome.action.setBadgeText({ tabId, text: "✓" });
  } catch {
    await chrome.action.setBadgeText({ tabId, text: "!" });
  }
  setTimeout(() => chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {}), 2200);
});
