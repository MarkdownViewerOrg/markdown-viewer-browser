/* global chrome */
(() => {
  const markdown = globalThis.md2wxTranslateMarkdown;
  const SOURCE = 'textarea[jsname="BJE2fc"], textarea.er8xn';
  const WORKSPACE = ".OPPzxe";
  const RESULT = '[jsname="r5xl4"] [jsname="jqKxS"], .lRu31 .HwtZe';
  const SEGMENT = '[jsname="W297wb"], .ryNqvb';
  const SOURCE_CARD = '[jsname="qIkIQe"], .n4sEPd';
  const RESULT_CARD = '[jsname="r5xl4"], [jsname="e79Xi"]';
  const SOURCE_TOOLBAR = ".xMmqsf";
  const RESULT_TOOLBAR = ".VO9ucd";
  const LISTEN = '[jsname="Xk9Utf"]';
  const SOURCE_OVERLAY = '[jsname="KmTD0b"]';
  const SOURCE_MATCH = '[jsname="neThFe"].FwR7Pc';
  const OWN = "data-md2wx-tx";
  const RAW = "data-md2wx-tx-raw";
  const uiLanguage = chrome.i18n.getUILanguage();
  const uiDirection = chrome.i18n.getMessage("@@bidi_dir");

  function makePane(kind, enabled, label) {
    const preview = document.createElement("div");
    preview.className = `md2wx-tx-preview md2wx-tx-${kind}`;
    preview.setAttribute(OWN, "");
    preview.dir = "auto";

    const button = document.createElement("button");
    button.type = "button";
    button.className = `md2wx-tx-toggle md2wx-tx-toggle-${kind}`;
    button.setAttribute(OWN, "");
    button.lang = uiLanguage;
    button.dir = uiDirection;
    button.title = label;
    button.setAttribute("aria-label", label);
    const textLabel = document.createElement("span");
    textLabel.textContent = label;
    button.append(textLabel);
    return { enabled, button, preview, native: null, text: null, tokens: null, positions: null };
  }

  const source = makePane("source", false, chrome.i18n.getMessage("translatePreviewSource"));
  const result = makePane("result", true, chrome.i18n.getMessage("translatePreviewResult"));
  let resultSegments = [];
  let hovered = null;
  let pendingTranslateText = null;

  void chrome.storage?.local?.get("md2wxPendingTranslate").then((data) => {
    const pending = data?.md2wxPendingTranslate;
    if (pending?.text && Date.now() - Number(pending.createdAt || 0) < 30_000) {
      pendingTranslateText = pending.text;
      void chrome.storage.local.remove("md2wxPendingTranslate");
      scheduleRefresh();
    }
  }).catch(() => {});

  for (const pane of [source, result]) {
    // The host delegates mouse and keyboard events from these toolbars.
    // Keep preview clicks from triggering the native card or editor handlers.
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      pane.button.addEventListener(type, event => event.stopPropagation());
    }
    for (const type of ["keydown", "keyup"]) {
      pane.button.addEventListener(type, event => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      });
    }
    pane.button.addEventListener("click", (event) => {
      event.stopPropagation();
      pane.enabled = !pane.enabled;
      refresh();
    });
  }

  function previewSelection() {
    const selection = window.getSelection();
    const focused = document.activeElement;
    if (!result.preview.isConnected || !selection || selection.isCollapsed
      || focused?.isContentEditable || focused?.matches('input, textarea, button, [role="button"]')) return null;
    if (!result.preview.contains(selection.anchorNode) || !result.preview.contains(selection.focusNode)) return null;
    return selection.toString();
  }

  // Google has its own copy handling in the result card. Intercept only a
  // selection in our preview; the original Copy button and text fields keep
  // their own behavior.
  window.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
      && event.key.toLowerCase() === "c" && previewSelection()) {
      event.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener("copy", (event) => {
    const text = previewSelection();
    if (!text || !event.clipboardData) return;
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  function paint(name, ranges) {
    if (!CSS.highlights || typeof Highlight !== "function") return;
    if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
    else CSS.highlights.delete(name);
  }

  function syncSourceHighlight() {
    const overlay = source.native?.parentElement?.querySelector(SOURCE_OVERLAY);
    const ranges = [];
    // Let Google determine which source text corresponds to the result
    // segment. In source preview, paint the same range on the Markdown DOM.
    if (hovered && overlay && source.preview.isConnected && source.positions
      && source.text.startsWith(overlay.textContent)) {
      let offset = 0;
      for (const node of overlay.childNodes) {
        const end = offset + node.textContent.length;
        if (node instanceof Element && node.matches(SOURCE_MATCH)) {
          ranges.push(...source.positions.ranges(offset, end));
        }
        offset = end;
      }
    }
    paint("md2wx-tx-source-match", ranges);
  }

  function hoverSegment(next, event) {
    if (hovered?.node === next?.node) return;
    const previous = hovered;
    hovered = next;
    const mouse = (type, relatedTarget) => new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      relatedTarget,
      view: window,
      clientX: event?.clientX ?? 0,
      clientY: event?.clientY ?? 0,
    });
    previous?.node.dispatchEvent(mouse("mouseout", next?.node ?? null));
    next?.node.dispatchEvent(mouse("mouseover", previous?.node ?? null));
    paint("md2wx-tx-result-match", next ? result.positions.ranges(next.start, next.end) : []);
    syncSourceHighlight();
  }

  result.preview.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || event.buttons || !result.positions) return;
    const caret = document.caretRangeFromPoint(event.clientX, event.clientY);
    const offset = caret && result.preview.contains(caret.startContainer)
      ? result.positions.offsetAt(caret.startContainer, caret.startOffset) : null;
    hoverSegment(offset === null ? null : resultSegments.find(({ start, end }) => offset >= start && offset < end), event);
  });
  result.preview.addEventListener("pointerleave", () => hoverSegment(null));
  result.preview.addEventListener("pointerdown", () => hoverSegment(null));

  function getResult(workspace) {
    // The main translation is split into sentence spans. The surrounding area
    // also contains romanization, alternative translations and other controls.
    for (const container of workspace.querySelectorAll(RESULT)) {
      if (!isAvailable(container)) continue;
      let text = "";
      const segments = Array.from(container.querySelectorAll(SEGMENT), (node) => {
        const start = text.length;
        text += readSegment(node);
        return { node, start, end: text.length };
      });
      if (!segments.length) text = readSegment(container);
      if (text.trim()) return { container, text, segments };
    }
    return null;
  }

  function readSegment(element) {
    if (!element.firstElementChild) return element.textContent;
    return Array.from(element.childNodes, (node) => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent;
      if (node.nodeType !== Node.ELEMENT_NODE || node.hidden || node.getAttribute("aria-hidden") === "true") return "";
      return node.tagName === "BR" ? "\n" : readSegment(node);
    }).join("");
  }

  function isAvailable(element) {
    if (element.hidden || element.getAttribute("aria-hidden") === "true") return false;
    const shown = element.hasAttribute(RAW) ? element.parentElement : element;
    return shown?.checkVisibility({ checkVisibilityCSS: true });
  }

  function mountToggle(pane) {
    const toolbar = pane === source
      ? pane.native?.closest(SOURCE_CARD)?.querySelector(SOURCE_TOOLBAR)
      : pane.native?.closest(RESULT_CARD)?.querySelector(RESULT_TOOLBAR);
    if (!pane.tokens || !toolbar?.checkVisibility({ checkVisibilityCSS: true })) {
      pane.button.remove();
      return false;
    }

    // The source's listening group is nested one level deeper than the result's.
    let anchor = toolbar.querySelector(LISTEN);
    while (anchor && anchor.parentElement !== toolbar) anchor = anchor.parentElement;
    if (anchor ? anchor.nextElementSibling !== pane.button : toolbar.firstElementChild !== pane.button) {
      if (anchor) anchor.after(pane.button);
      else toolbar.prepend(pane.button);
    }
    return true;
  }

  let diagramCount = 0;
  async function enhanceDiagrams(preview) {
    if (!globalThis.mermaid) return;
    const sources = [...preview.querySelectorAll("pre.md2wx-tx-mermaid-source")];
    if (!sources.length) return;
    globalThis.mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "default",
      fontFamily: "system-ui, sans-serif",
    });
    for (const pre of sources) {
      if (!preview.isConnected) return;
      const box = pre.closest(".md2wx-tx-diagram");
      if (!box) continue;
      const id = `md2wx-tx-mmd-${++diagramCount}`;
      try {
        const { svg } = await globalThis.mermaid.render(id, pre.textContent);
        if (!preview.isConnected) return;
        box.innerHTML = svg;
      } catch {
        document.getElementById(`d${id}`)?.remove();
        document.getElementById(id)?.remove();
      }
    }
  }

  function updatePane(pane, native, text) {
    if (pane.native !== native) {
      pane.native?.removeAttribute(RAW);
      pane.native = native;
    }
    if (pane.text !== text) {
      pane.text = text;
      pane.tokens = text?.trim() ? markdown.parse(text, pane === result) : null;
      pane.preview.replaceChildren();
      pane.positions = null;
    }

    const showPreview = mountToggle(pane) && pane.enabled;
    pane.button.setAttribute("aria-pressed", String(showPreview));
    if (showPreview) {
      if (!pane.preview.firstChild) {
        const { fragment, positions } = markdown.render(pane.tokens, text);
        pane.preview.append(fragment);
        pane.positions = positions;
      }
      const lang = native.closest("[lang]")?.lang;
      if (lang) pane.preview.lang = lang;
      else pane.preview.removeAttribute("lang");
      if (pane.preview.nextSibling !== native) native.before(pane.preview);
      native.setAttribute(RAW, "");
      void enhanceDiagrams(pane.preview);
    } else {
      native?.removeAttribute(RAW);
      pane.preview.remove();
    }
  }

  function refresh() {
    const input = Array.from(document.querySelectorAll(SOURCE)).find(isAvailable);
    if (input && pendingTranslateText) {
      const text = pendingTranslateText;
      pendingTranslateText = null;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      if (setter) setter.call(input, text);
      else input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const workspace = input?.closest(WORKSPACE);
    if (!workspace?.checkVisibility({ checkVisibilityCSS: true })) {
      hoverSegment(null);
      resultSegments = [];
      updatePane(source, null, null);
      updatePane(result, null, null);
      return;
    }

    const output = input.value.trim() ? getResult(workspace) : null;
    if (hovered && (!result.enabled || result.text !== output?.text
      || !output?.segments.some(({ node, start, end }) => node === hovered.node && start === hovered.start && end === hovered.end))) {
      hoverSegment(null);
    }
    resultSegments = output?.segments ?? [];
    updatePane(source, input, input.value);
    updatePane(result, output?.container ?? null, output?.text ?? null);
    syncSourceHighlight();
  }

  let frame = 0;
  function scheduleRefresh() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      refresh();
    });
  }

  document.addEventListener("input", (event) => {
    if (event.target instanceof Element && event.target.matches(SOURCE)) scheduleRefresh();
  }, true);
  window.addEventListener("resize", scheduleRefresh);

  new MutationObserver((records) => {
    if (records.some(({ target }) => {
      const element = target instanceof Element ? target : target.parentElement;
      return element && !element.closest(`[${OWN}]`);
    })) scheduleRefresh();
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["class", "lang", "dir", "hidden", "aria-hidden"],
  });

  refresh();
})();
