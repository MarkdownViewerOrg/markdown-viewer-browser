/* global viewer */
globalThis.viewerTabSource = (() => {
  const { markdownPath, maxBytes, decode, readResponse } = viewer;
  const markdownMime = /^text\/(?:x-)?markdown$/i;
  const markdownSyntax = /^(?: {0,3}(?:#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\x60{3,}|~{3,})|\|.+\|\s*$)|(?:\*\*|__)[^\n]+(?:\*\*|__)|!?\[[^\n\]]+\]\([^)]+\)/m;
  const wholeHtmlPage = /^\s*(?:<!--[^]*?-->\s*)*(?:<!doctype\s+html\b|<html\b|<head\b|<body\b)/i;
  const readmeHtml = /^\s*(?:<!--|<(?:div|p|details|img|h[1-6]|table|center|a)(?:\s|>))/i;

  function status() {
    if (globalThis.viewerOverlay?.active()) return "viewing";
    const url = new URL(location.href);
    const mime = document.contentType;
    if (!["http:", "https:", "file:"].includes(url.protocol)) return "restricted";
    const pathMatches = markdownPath.test(viewer.filename(url.href));
    if (markdownMime.test(mime) || pathMatches && /^(?:text\/|application\/octet-stream$)/.test(mime)) return "ready";
    if (mime === "text/plain" && markdownSyntax.test(document.body?.textContent.slice(0, maxBytes))) return "ready";
    return "notText";
  }

  // Automatic preview is stricter than the manual button: the address or the server must say Markdown.
  function auto() {
    if (window !== top || globalThis.viewerOverlay?.active()) return false;
    const mime = document.contentType;
    if (markdownMime.test(mime)) return true;
    if (!markdownPath.test(viewer.filename(location.href))) return false;
    return location.protocol === "file:" ? /^text\//.test(mime) : mime === "text/plain";
  }

  async function read() {
    if (status() !== "ready") throw new Error("notText");
    const url = location.href;
    const local = location.protocol === "file:";
    let source;
    try {
      const response = await fetch(url, {
        credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error("readFailed");
      if (/\battachment\b/i.test(response.headers.get("content-disposition") || "")) {
        throw new Error("downloaded");
      }
      const contentType = response.headers.get("content-type") || "";
      if (contentType && !/^(?:text\/|application\/octet-stream\b)/i.test(contentType)) {
        throw new Error("notText");
      }
      const charset = contentType.match(/charset\s*=\s*["']?([^;"'\s]+)/i)?.[1];
      source = decode(await readResponse(response), charset || document.characterSet);
    } catch (error) {
      if (["tooLarge", "downloaded", "notText"].includes(error.message)) throw error;
      // A plain-text document is a safe fallback if the original bytes are unavailable.
      if (document.contentType !== "text/plain" && !markdownMime.test(document.contentType)) {
        throw new Error(local ? "fileReadFailed" : "readFailed");
      }
      source = document.body?.textContent || "";
    }
    if (new TextEncoder().encode(source).length > maxBytes) throw new Error("tooLarge");
    if (/\x00/.test(source) || !local && (wholeHtmlPage.test(source) ||
        document.contentType === "text/html" && !markdownSyntax.test(source) && !readmeHtml.test(source))) {
      throw new Error("notText");
    }
    return { name: viewer.filename(url), source, url };
  }

  return { status, auto, read };
})();
