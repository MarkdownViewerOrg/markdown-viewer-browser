/* global chrome */
globalThis.viewer = (() => {
  const maxBytes = 2 * 1024 * 1024;
  const markdownPath = /\.(?:md|markdown|mdown|mkd|mkdn|mdwn|mdtxt|mdtext|rmd|qmd)$/i;
  const get = (key, values) => chrome.i18n.getMessage(key, values);
  const appearanceKey = "readerAppearance";
  const settingsKey = "viewerSettings";
  const colorMode = (value) => ["light", "dark"].includes(value) ? value : "system";
  const readerCss = () => Promise.all(["theme.css", "reader.css"].map(async path => {
    const response = await fetch(chrome.runtime.getURL(path));
    if (!response.ok) throw new Error("Styles unavailable");
    return response.text();
  })).then(parts => parts.join("\n"));
  const fragmentId = (fragment) => {
    const id = fragment.slice(1);
    try { return decodeURIComponent(id); } catch { return id; }
  };
  const detailsUrl = () => {
    const browser = navigator.userAgent.includes("Edg/") ? "edge" : "chrome";
    return `${browser}://extensions/?id=${chrome.runtime.id}`;
  };

  function localize(root) {
    for (const element of root.querySelectorAll("[data-message], [data-label], [data-title]")) {
      if (element.dataset.message) element.textContent = get(element.dataset.message);
      if (element.dataset.label) element.setAttribute("aria-label", get(element.dataset.label));
      if (element.dataset.title) element.title = get(element.dataset.title);
    }
  }

  function filename(url) {
    const name = new URL(url).pathname.split("/").pop();
    try {
      return decodeURIComponent(name) || get("untitled");
    } catch {
      return name;
    }
  }

  function decode(bytes, charset) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      // UTF-16 BOMs are authoritative. Legacy web text can provide its charset.
      if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder("utf-16le").decode(bytes);
      if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder("utf-16be").decode(bytes);
      if (charset && !/^utf-?8$/i.test(charset)) {
        try {
          return new TextDecoder(charset, { fatal: true }).decode(bytes);
        } catch {
          // Keep the document readable even if the declared encoding is invalid.
        }
      }
      return new TextDecoder().decode(bytes);
    }
  }

  async function readResponse(response) {
    if (Number(response.headers.get("content-length")) > maxBytes) throw new Error("tooLarge");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("readFailed");
    const buffer = new Uint8Array(maxBytes);
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > maxBytes) {
        void reader.cancel();
        throw new Error("tooLarge");
      }
      buffer.set(value, length);
      length += value.length;
    }
    return buffer.subarray(0, length);
  }

  // Mermaid and KaTeX are large, so they load only for documents that use them.
  const libraries = {};
  function loadLibrary(name) {
    if (globalThis[name]) return Promise.resolve();
    return libraries[name] ??= (async () => {
      if (location.protocol === "chrome-extension:") {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = chrome.runtime.getURL(`vendor/${name}.min.js`);
          script.onload = resolve;
          script.onerror = () => reject(new Error("library"));
          document.head.append(script);
        });
      } else {
        const response = await chrome.runtime.sendMessage({ type: "library", name });
        if (!response?.ok) throw new Error("library");
      }
      if (!globalThis[name]) throw new Error("library");
    })().catch(error => {
      delete libraries[name];
      throw error;
    });
  }

  async function getSettings() {
    const { [settingsKey]: stored } = await chrome.storage.local.get(settingsKey);
    return { autoFile: stored?.autoFile !== false };
  }

  return { maxBytes, markdownPath, get, localize, filename, detailsUrl, decode, readResponse,
    appearanceKey, settingsKey, colorMode, readerCss, fragmentId, loadLibrary, getSettings };
})();
