/* global chrome, viewerTabSource */
// Runs on local files and on sites the user enabled. Asks the background to open the preview.
(() => {
  if (window !== top || globalThis.viewerDetected) return;
  globalThis.viewerDetected = true;
  if (!globalThis.viewerTabSource?.auto()) return;
  try {
    // The user left the preview for this address in this tab, so the source stays.
    if (sessionStorage.getItem("mdv-raw") === location.href.split("#")[0]) return;
  } catch {
    // Sandboxed documents have no storage.
  }
  chrome.runtime.sendMessage({ type: "auto" }).catch(() => {});
})();
