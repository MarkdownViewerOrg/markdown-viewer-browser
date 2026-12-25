/* global chrome, mountMarkdownReader */
globalThis.viewerOverlay ??= (() => {
  let host;
  let dialog;
  let reader;
  let printStyle;
  let previousFocus;
  let previousOverflow;
  let previousTitle;
  const address = () => location.href.split("#")[0];
  const remember = (raw) => {
    try {
      if (raw) sessionStorage.setItem("mdv-raw", address());
      else sessionStorage.removeItem("mdv-raw");
    } catch {
      // Sandboxed documents have no storage.
    }
  };

  // A modal dialog prints only one screen, so the reader becomes a normal block while printing.
  const beforePrint = () => {
    if (!dialog?.open) return;
    dialog.close();
    dialog.show();
  };
  const afterPrint = () => {
    if (!dialog?.isConnected) return;
    dialog.close();
    dialog.showModal();
  };

  function close(byUser = false) {
    if (byUser) remember(true);
    window.removeEventListener("beforeprint", beforePrint);
    window.removeEventListener("afterprint", afterPrint);
    reader?.dispose();
    const closing = host;
    host = dialog = reader = null;
    closing?.remove();
    printStyle?.remove();
    printStyle = null;
    if (closing) {
      document.documentElement.style.overflow = previousOverflow;
      document.title = previousTitle;
    }
    previousFocus?.focus?.({ preventScroll: true });
    previousFocus = null;
  }

  function open(record, css) {
    if (host?.isConnected) return;
    previousFocus = document.activeElement;
    host = document.createElement("div");
    host.style.setProperty("all", "initial", "important");
    host.lang = chrome.i18n.getUILanguage();
    host.dir = chrome.i18n.getMessage("@@bidi_dir");
    const shadow = host.attachShadow({ mode: "closed" });
    const style = new CSSStyleSheet();
    style.replaceSync(css);
    shadow.adoptedStyleSheets = [style];
    dialog = document.createElement("dialog");
    dialog.className = "viewer-dialog";
    dialog.setAttribute("aria-label", chrome.i18n.getMessage("readerName"));
    // Escape closes menus inside the reader. It never drops the reader itself.
    dialog.addEventListener("cancel", event => event.preventDefault());
    const current = dialog;
    dialog.addEventListener("close", () => {
      if (current === dialog && current.isConnected && !current.open) current.showModal();
    });
    shadow.append(dialog);
    document.documentElement.append(host);
    // The page behind keeps its own scrollbar unless scrolling is switched off there.
    previousOverflow = document.documentElement.style.overflow;
    previousTitle = document.title;
    document.documentElement.style.overflow = "hidden";
    if (record.name) document.title = record.name;
    printStyle = document.createElement("style");
    printStyle.textContent = "@media print { body { display: none !important; } }";
    (document.head || document.documentElement).append(printStyle);
    try {
      record.hash = location.hash;
      if (location.protocol === "file:") {
        record.reload = async () => (await chrome.runtime.sendMessage({ type: "read" }))?.source ?? null;
      }
      reader = mountMarkdownReader(dialog, {
        mode: "tab", onExit: () => close(true), getCss: () => css, positionKey: `mdv-position:${address()}`,
      });
      dialog.showModal();
      reader.setDocument(record, { keepPosition: true });
      reader.focus();
      remember(false);
      window.addEventListener("beforeprint", beforePrint);
      window.addEventListener("afterprint", afterPrint);
    } catch (error) {
      close();
      throw error;
    }
  }

  return { active: () => Boolean(host?.isConnected), open, close };
})();
