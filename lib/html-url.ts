import { isBlockedRemoteHostname } from "@/lib/markdown-url";

export const MAX_HTML_URL_BYTES = 3 * 1024 * 1024;

export function normalizeHtmlUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("Enter a valid public webpage URL.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http(s) webpage URLs are supported.");
  }
  if (url.username || url.password) {
    throw new Error("URLs containing credentials are not supported.");
  }
  if (isBlockedRemoteHostname(url.hostname)) {
    throw new Error("This host cannot be fetched.");
  }

  url.hash = "";
  return url;
}

export function looksLikeHtmlResponse(
  contentType: string,
  pathname: string,
): boolean {
  return (
    /(?:text\/html|application\/xhtml\+xml)/i.test(contentType) ||
    (/\.(?:html?|xhtml)$/i.test(pathname) &&
      /(?:text\/plain|application\/octet-stream)/i.test(contentType))
  );
}

function resolveAttribute(
  element: Element,
  attribute: "href" | "src" | "poster" | "action",
  baseUrl: string,
) {
  const value = element.getAttribute(attribute)?.trim();
  if (
    !value ||
    value.startsWith("data:") ||
    value.startsWith("javascript:") ||
    value.startsWith("mailto:") ||
    value.startsWith("tel:")
  ) {
    return;
  }

  try {
    element.setAttribute(attribute, new URL(value, baseUrl).href);
  } catch {
    // Leave malformed values unchanged so the conversion remains inspectable.
  }
}

/**
 * Make links and media paths portable before converting a fetched page.
 * This runs only in the browser after the protected fetch endpoint returns.
 */
export function absolutizeFetchedHtml(html: string, baseUrl: string): string {
  if (typeof DOMParser === "undefined") return html;

  const document = new DOMParser().parseFromString(html, "text/html");
  const selectors = [
    ["[href]", "href"],
    ["[src]", "src"],
    ["[poster]", "poster"],
    ["form[action]", "action"],
  ] as const;

  for (const [selector, attribute] of selectors) {
    document
      .querySelectorAll(selector)
      .forEach((element) => resolveAttribute(element, attribute, baseUrl));
  }

  return document.body.innerHTML;
}
