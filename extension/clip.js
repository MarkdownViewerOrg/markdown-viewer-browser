/* global chrome, viewer */
globalThis.clipTab = async (tabId, action, frameId = 0) => {
  const target = { tabId, frameIds: [frameId] };
  await chrome.scripting.executeScript({ target, files: ["vendor/web-clip.min.js"] });
  const [result] = await chrome.scripting.executeScript({
    target,
    args: [action.startsWith("selection"), action.endsWith("AI")],
    func: (selection, ai) => ({
      source: globalThis.viewerClip.capture(selection, ai),
      sourceUrl: globalThis.viewerClip.sourceLink(location.href),
    }),
  });
  const source = result?.result?.source;
  if (!source) throw new Error(viewer.get("clipFailed"));
  if (new Blob([source]).size > viewer.maxBytes) throw new Error(viewer.get("tooLarge"));
  if (action === "readPage" || action === "selectionRead") {
    const key = "clip-" + crypto.randomUUID();
    await chrome.storage.session.set({ [key]: result.result });
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL("index.html?clip=" + key) });
    } catch (error) {
      await chrome.storage.session.remove(key);
      throw error;
    }
    return;
  }
  if (action === "saveMarkdown") {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([source], { type: "text/markdown;charset=utf-8" }));
    link.download = "webpage.md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return;
  }
  if (typeof document !== "undefined") return navigator.clipboard.writeText(source);
  const [copy] = await chrome.scripting.executeScript({
    target, args: [source],
    func: async text => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        const onCopy = event => {
          event.stopImmediatePropagation();
          event.preventDefault();
          event.clipboardData.setData("text/plain", text);
        };
        window.addEventListener("copy", onCopy, true);
        try { return document.execCommand("copy"); }
        finally { window.removeEventListener("copy", onCopy, true); }
      }
    },
  });
  if (!copy?.result) throw new Error(viewer.get("clipFailed"));
};
