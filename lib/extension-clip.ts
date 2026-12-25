import { aiContext, clipDefaults, extractPage } from "./web-clip";

export { aiContext, extractPage };
export { normalizeHtmlUrl } from "./html-url";

export function sourceLink(raw: string) {
  const url = new URL(raw);
  url.search = url.hash = url.username = url.password = "";
  return url.href;
}

// Injected into Chrome's isolated world only after a user action.
export function capture(selection: boolean, ai: boolean) {
  let html: string;
  if (selection) {
    const selected = window.getSelection();
    if (!selected?.rangeCount || selected.isCollapsed) return "";
    const range = selected.getRangeAt(0);
    const fragment = document.createElement("div");
    fragment.append(range.cloneContents());
    // A selection wholly inside a link or code block loses its common ancestor.
    let node = range.commonAncestorContainer;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentNode!;
    while (
      node instanceof Element &&
      node.matches("a,strong,b,em,i,code,pre,h1,h2,h3,h4,h5,h6,span")
    ) {
      const wrapper = node.cloneNode(false);
      while (fragment.firstChild) wrapper.appendChild(fragment.firstChild);
      fragment.append(wrapper);
      node = node.parentNode!;
    }
    html = fragment.innerHTML;
  } else {
    html = document.documentElement.outerHTML;
  }
  const md = extractPage(html, document.baseURI, {
    ...clipDefaults,
    main: !selection,
  });
  if (!md || !ai) return md;
  return aiContext(md, sourceLink(location.href));
}
