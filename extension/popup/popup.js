/* global chrome, viewer */
(() => {
  const { get, localize } = viewer;
  const find = (id) => document.getElementById(id);
  const preview = find("preview");
  const restore = find("restore");
  const status = find("status");
  const site = find("site");
  let tab;
  let pattern;

  document.documentElement.lang = chrome.i18n.getUILanguage();
  document.documentElement.dir = get("@@bidi_dir");
  chrome.storage.local.get(viewer.appearanceKey).then(prefs => {
    document.documentElement.dataset.theme = viewer.colorMode(prefs[viewer.appearanceKey]?.theme);
  }).catch(() => {});
  localize(document);
  document.title = get("readerName");

  const translate = find("translate");
  const demoUrl = new URL(translate.href);
  const sourceLanguage = get("translateExampleLanguage");
  demoUrl.search = new URLSearchParams({
    sl: sourceLanguage,
    tl: sourceLanguage === "en" ? "es" : "en",
    text: get("translateExample"),
    op: "translate",
  });
  translate.href = demoUrl.href;

  function show(state) {
    const canClip = state === "notText" && /^https?:/.test(tab?.url);
    find("clip-actions").hidden = !canClip;
    find("page-title").hidden = !canClip;
    find("url").classList.toggle("primary", !canClip && state !== "ready" && state !== "viewing");
    if (canClip) find("page-title").textContent = tab.title || new URL(tab.url).hostname;
    status.textContent = get(canClip ? "clipHint" : state) || get("previewFailed");
    status.dataset.tone = state === "ready" || state === "viewing" ? "ready" : "";
    preview.hidden = state !== "ready";
    restore.hidden = state !== "viewing";
    find("file-settings").hidden = !["fileAccessOff", "restricted"].includes(state);
    find("site-row").hidden = !pattern || !["ready", "viewing"].includes(state);
  }

  const openReader = (query = "") =>
    chrome.tabs.create({ url: chrome.runtime.getURL(`index.html${query}`) }).then(() => window.close());
  find("url").addEventListener("click", () => { void openReader("?url"); });
  find("open").addEventListener("click", () => { void openReader(); });
  find("paste").addEventListener("click", () => { void openReader("?paste"); });
  find("file-settings").addEventListener("click", () => {
    void chrome.tabs.create({ url: viewer.detailsUrl() }).then(() => window.close());
  });

  find("clip-actions").addEventListener("click", async event => {
    const button = event.target.closest("button");
    if (!button) return;
    const action = button.dataset.message;
    const buttons = find("clip-actions").querySelectorAll("button");
    buttons.forEach(node => node.disabled = true);
    status.textContent = get("loading");
    try {
      await globalThis.clipTab(tab.id, action);
      if (action === "readPage" || action === "selectionRead") return window.close();
      status.textContent = get(action === "saveMarkdown" ? "downloadStarted" : "copied");
    } catch {
      status.textContent = get("clipFailed");
    } finally {
      buttons.forEach(node => node.disabled = false);
    }
  });

  async function initialize() {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url;
    if (url?.startsWith(chrome.runtime.getURL("index.html"))) return show("readerOpen");
    if (url?.startsWith("https://translate.google.com/")) {
      return show("translateTab");
    }
    const fileAllowed = await chrome.extension.isAllowedFileSchemeAccess();
    if (url?.startsWith("file:") && !fileAllowed) return show("fileAccessOff");
    if (!url) return show(fileAllowed ? "unavailable" : "restricted");
    if (!/^(?:https?|file):/.test(url)) return show("unavailable");
    const target = { tabId: tab.id };
    await chrome.scripting.executeScript({ target, files: ["common.js", "tab-source.js"] });
    const [probe] = await chrome.scripting.executeScript({ target, func: () => ({
      state: globalThis.viewerTabSource.status(),
      selection: Boolean(window.getSelection()?.toString().trim()),
    }) });
    if (url.startsWith("http")) {
      const { origin, host } = new URL(url);
      pattern = `${origin}/*`;
      find("site-label").textContent = get("autoSite", host);
      const { viewerSites: sites = [] } = await chrome.storage.local.get("viewerSites");
      site.checked = sites.includes(pattern);
    }
    const selected = probe.result.selection;
    find("clip-actions").querySelector('[data-message="selectionRead"]').hidden = !selected;
    find("clip-actions").querySelector('[data-message="readPage"]').classList.toggle("primary", !selected);
    show(probe.result.state);
  }

  async function act(type) {
    show("loading");
    const response = await chrome.runtime.sendMessage({ type, tabId: tab.id }).catch(() => null);
    show(response?.state || "previewFailed");
    if (response?.state === "viewing" || type === "exit") window.close();
  }
  preview.addEventListener("click", () => { void act("preview"); });
  restore.addEventListener("click", () => { void act("exit"); });

  site.addEventListener("change", async () => {
    const { checked } = site;
    try {
      if (checked) {
        // The prompt may close this popup. The background confirms the grant either way.
        void chrome.storage.local.set({ viewerPendingSites: [pattern] });
        if (!await chrome.permissions.request({ origins: [pattern] })) throw new Error("declined");
      } else {
        const { viewerSites: sites = [] } = await chrome.storage.local.get("viewerSites");
        await chrome.storage.local.set({ viewerSites: sites.filter(item => item !== pattern) });
        await chrome.permissions.remove({ origins: [pattern] });
      }
      await chrome.runtime.sendMessage({ type: "sites" });
    } catch {
      site.checked = !checked;
    }
  });

  void initialize().catch(() => show("blocked"));
})();
