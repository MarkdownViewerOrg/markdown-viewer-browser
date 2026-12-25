/* global markdownit, markdownitFootnote, md2wxHighlight, DOMPurify, viewer, katex, mermaid */
globalThis.renderViewerMarkdown = (() => {
  const { get } = viewer;
  const highlight = md2wxHighlight.default;
  const parser = markdownit({
    html: true, linkify: true,
    highlight(source, language) {
      if (source.length <= 65_536 && highlight.getLanguage(language)) {
        return highlight.highlight(source, { language }).value;
      }
      return "";
    },
  }).use(markdownitFootnote);
  const alertKinds = ["note", "tip", "important", "warning", "caution"];
  const escapeHtml = parser.utils.escapeHtml;
  const taskMarker = /^((?:[ \t]*>[ \t]*)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+)\[([ xX])\](?=\s|$)/;

  // Inline math needs tight delimiters, so prices such as "$5 and $10" stay as text.
  parser.inline.ruler.before("escape", "math_inline", (state, silent) => {
    const { src, pos: start } = state;
    if (src[start] !== "$" || /[\w$\\]/.test(src[start - 1] || "")) return false;
    if (src[start + 1] === "$") {
      const end = src.indexOf("$$", start + 2);
      const content = end === -1 ? "" : src.slice(start + 2, end);
      if (!content.trim()) return false;
      if (!silent) state.push("math_block", "", 0).content = content;
      state.pos = end + 2;
      return true;
    }
    if (!src[start + 1] || /\s/.test(src[start + 1])) return false;
    let end = start + 1;
    while ((end = src.indexOf("$", end)) !== -1 && src[end - 1] === "\\") end++;
    if (end === -1 || /\s/.test(src[end - 1]) || /\d/.test(src[end + 1] || "")) return false;
    const content = src.slice(start + 1, end);
    if (content.includes("\n")) return false;
    if (!silent) state.push("math_inline", "", 0).content = content;
    state.pos = end + 1;
    return true;
  });
  parser.block.ruler.before("fence", "math_block", (state, startLine, endLine, silent) => {
    if (state.sCount[startLine] - state.blkIndent >= 4) return false;
    const text = line => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
    const first = text(startLine);
    if (!first.startsWith("$$")) return false;
    const lines = [first.slice(2)];
    let line = startLine;
    if (lines[0].trim().endsWith("$$")) {
      lines[0] = lines[0].trim().slice(0, -2);
    } else {
      let closed = false;
      while (++line < endLine) {
        const current = text(line);
        if (current.trim().endsWith("$$")) {
          lines.push(current.trim().slice(0, -2));
          closed = true;
          break;
        }
        lines.push(current);
      }
      if (!closed) return false;
    }
    if (silent) return true;
    const token = state.push("math_block", "", 0);
    token.block = true;
    token.content = lines.join("\n");
    token.map = [startLine, line + 1];
    state.line = line + 1;
    return true;
  }, { alt: ["paragraph", "reference", "blockquote", "list"] });
  parser.renderer.rules.math_inline = (tokens, index) =>
    `<code class="math-inline">${escapeHtml(tokens[index].content)}</code>`;
  parser.renderer.rules.math_block = (tokens, index) =>
    `<pre class="math-block"><code>${escapeHtml(tokens[index].content.trim())}</code></pre>\n`;

  parser.core.ruler.after("inline", "viewerFormatting", ({ tokens, env }) => {
    for (const [index, token] of tokens.entries()) {
      if (env?.lineOffset != null && token.map && !token.hidden &&
          (token.nesting === 1 || ["fence", "code_block", "hr"].includes(token.type))) {
        token.attrSet("data-source-line", String(env.lineOffset + token.map[0]));
      }
      if (token.type === "inline" && tokens[index - 2]?.type === "list_item_open") {
        const marker = token.children[0];
        const task = marker?.type === "text" && marker.content.match(/^\[([ xX])\](?:\s+|$)/);
        if (task) {
          tokens[index - 2].attrJoin("class", "task-item");
          marker.content = marker.content.slice(task[0].length);
          const checkbox = new token.constructor("viewer_task", "", 0);
          checkbox.meta = { checked: task[1].toLowerCase() === "x", line: tokens[index - 2].map?.[0] };
          token.children.unshift(checkbox);
        }
      }
      if (token.type !== "blockquote_open" || tokens[index + 1]?.type !== "paragraph_open") continue;
      const children = tokens[index + 2]?.children;
      const alert = children?.[0]?.content.match(/^\[!([A-Z]+)\]$/i)?.[1].toLowerCase();
      if (!alertKinds.includes(alert) || children[1] && children[1].type !== "softbreak") continue;
      token.meta = { alert };
      children.splice(0, 2);
    }
  });
  for (const tag of ["th_open", "td_open"]) {
    parser.renderer.rules[tag] = (tokens, index, options, env, self) => {
      const token = tokens[index];
      const alignment = token.attrGet("style")?.match(/^text-align:(left|center|right)$/);
      if (alignment) token.attrSet("align", alignment[1]);
      return self.renderToken(tokens, index, options);
    };
  }
  parser.renderer.rules.viewer_task = (tokens, index, _options, env) => {
    const { checked, line } = tokens[index].meta;
    const id = `${env.taskPrefix}-${env.tasks.size}`;
    env.tasks.set(id, line);
    return `<input type="checkbox" data-viewer-task="${id}" disabled${checked ? " checked" : ""}>`;
  };
  parser.renderer.rules.blockquote_open = (tokens, index, options, env, self) => {
    const alert = tokens[index].meta?.alert;
    if (!alert) return self.renderToken(tokens, index, options);
    return `<blockquote class="alert alert-${alert}"><strong class="alert-title">${escapeHtml(get(`alert_${alert}`))}</strong>\n`;
  };

  const relativePath = (value) => value && !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(value);

  function safeUrl(value, base, isImage) {
    if (!value) return null;
    if (isImage && /^data:image\/(?:png|jpeg|gif|webp|avif|svg\+xml)[;,]/i.test(value)) return value;
    try {
      const url = new URL(value, base || undefined);
      if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
      if (!isImage && url.protocol === "mailto:") return url.href;
      if (base && new URL(base).protocol === "file:" && url.protocol === "file:") return url.href;
    } catch {
      return null;
    }
    return null;
  }

  function uniqueSlug(text, used) {
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\s-]/gu, "").replace(/\s/g, "-") || "section";
    let slug = base;
    for (let suffix = 1; used.has(slug); suffix++) slug = `${base}-${suffix}`;
    used.add(slug);
    return slug;
  }

  // YAML or TOML front matter is metadata, so it is folded away above the document.
  function splitFrontMatter(source) {
    const match = source.match(/^﻿?(---|\+\+\+)[ \t]*\r?\n([^]*?)\r?\n\1[ \t]*(?:\r?\n|$)/);
    if (!match || !/^[\w"'-]+\s*[:=]/m.test(match[2])) return { body: source };
    const title = match[2].match(/^title\s*[:=]\s*["'`]?(.+?)["'`]?\s*$/m)?.[1];
    return { body: source.slice(match[0].length), lineOffset: match[0].split("\n").length - 1, meta: match[2], title };
  }

  const copyIcon = `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5a1 1 0 0 0-1-1H3.5a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h.5"/></svg>`;
  const checkIcon = `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-7"/></svg>`;

  function addCopyButton(pre, code) {
    const wrapper = document.createElement("div");
    const button = document.createElement("button");
    wrapper.className = "code-block";
    button.type = "button";
    button.className = "copy-code";
    button.innerHTML = copyIcon;
    button.title = get("copyCode");
    button.setAttribute("aria-label", get("copyCode"));
    const caption = document.createElement("div");
    caption.className = "code-caption";
    caption.textContent = [...code.classList].find(name => name.startsWith("language-"))?.slice(9) || "</>";
    let reset;
    const done = (key) => {
      button.innerHTML = checkIcon;
      button.title = get(key);
      button.setAttribute("aria-label", get(key));
      button.classList.add("done");
      clearTimeout(reset);
      reset = setTimeout(() => {
        button.innerHTML = copyIcon;
        button.title = get("copyCode");
        button.setAttribute("aria-label", get("copyCode"));
        button.classList.remove("done");
      }, 1800);
    };
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(code.textContent);
        done("copied");
      } catch {
        // Selecting the block leaves the normal keyboard copy shortcut available.
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = wrapper.getRootNode().getSelection?.() || window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        if (document.execCommand("copy")) {
          selection.removeAllRanges();
          done("copied");
        } else {
          done("codeSelected");
        }
      }
    });
    pre.replaceWith(wrapper);
    wrapper.append(caption, pre, button);
  }

  function render({ source, url }, { remoteImages = true, sourceLines = false } = {}) {
    const { body, meta, title, lineOffset = 0 } = splitFrontMatter(source);
    const env = { tasks: new Map(), taskPrefix: crypto.getRandomValues(new Uint32Array(4)).join("-") };
    if (sourceLines) env.lineOffset = lineOffset;
    const fragment = DOMPurify.sanitize(parser.render(body, env), {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: [
        "a", "abbr", "b", "blockquote", "br", "caption", "center", "cite", "code", "dd", "del", "details",
        "div", "dl", "dt", "em", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i",
        "img", "input", "ins", "kbd", "li", "mark", "ol", "p", "pre", "q", "s", "samp", "section", "small",
        "span", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr",
        "u", "ul", "var",
      ],
      ALLOWED_ATTR: [
        "align", "alt", "checked", "class", "colspan", "disabled", "height", "href", "id", "open",
        "rowspan", "src", "start", "title", "type", "width", "data-viewer-task", ...(sourceLines ? ["data-source-line"] : []),
      ],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
      // Resolve all URLs ourselves. DOMPurify still filters attributes and markup.
      ADD_URI_SAFE_ATTR: ["src", "href"],
    });

    for (const node of fragment.querySelectorAll("[class]")) {
      const knownClass = /^(?:task-item|alert(?:-[a-z]+)?|hljs[-\w]*|language-[\w+#.-]+|footnote[-\w]*|math-(?:inline|block))$/;
      const classes = [...node.classList].filter(name => knownClass.test(name));
      if (classes.length) node.className = classes.join(" ");
      else node.removeAttribute("class");
    }
    const taskLines = new WeakMap();
    const lines = env.tasks.size ? source.split("\n") : [];
    for (const input of fragment.querySelectorAll("input")) {
      const line = env.tasks.get(input.dataset.viewerTask) + lineOffset;
      input.removeAttribute("data-viewer-task");
      if (input.type !== "checkbox") {
        input.remove();
      } else if (taskMarker.test(lines[line] ?? "")) {
        taskLines.set(input, line);
        input.disabled = false;
        input.className = "task-checkbox";
        input.setAttribute("aria-label", get("toggleTask"));
      } else {
        input.disabled = true;
      }
    }

    const anchors = new Map();
    const used = new Set();
    for (const node of fragment.querySelectorAll("[id]")) {
      if (!anchors.has(node.id)) anchors.set(node.id, node);
      used.add(node.id);
      node.removeAttribute("id");
    }

    const origin = url ? new URL(url).origin : null;
    for (const link of fragment.querySelectorAll("a[href]")) {
      const href = link.getAttribute("href");
      if (href.startsWith("#")) continue;
      const resolved = safeUrl(href, url, false);
      if (resolved) {
        link.href = resolved;
        // Sibling documents open in the same tab, where they are previewed in turn.
        const sibling = url && (url.startsWith("file:") ? resolved.startsWith("file:") : new URL(resolved).origin === origin);
        if (!sibling) {
          link.target = "_blank";
          link.rel = "noopener noreferrer";
        }
      } else if (!url && relativePath(href)) {
        link.dataset.viewerPath = href;
        link.setAttribute("href", "#");
      } else {
        link.removeAttribute("href");
      }
    }

    const relativeImages = [];
    let blockedImages = 0;
    const placeholder = (image, key) => {
      const node = document.createElement("span");
      node.className = "image-placeholder";
      node.textContent = image.alt ? `${get(key)}: ${image.alt}` : get(key);
      image.replaceWith(node);
    };
    for (const image of fragment.querySelectorAll("img")) {
      const raw = image.getAttribute("src");
      const src = safeUrl(raw, url, true);
      image.removeAttribute("src");
      if (src) {
        const remote = /^https?:/.test(src) && new URL(src).origin !== origin;
        if (remote && !remoteImages) {
          blockedImages++;
          placeholder(image, "imageHidden");
          continue;
        }
        image.loading = "lazy";
        image.referrerPolicy = "no-referrer";
        image.addEventListener("error", () => placeholder(image, "imageUnavailable"), { once: true });
        image.src = src;
      } else if (!url && relativePath(raw)) {
        relativeImages.push({ image, path: raw });
      } else {
        placeholder(image, "imageUnavailable");
      }
    }

    const headings = [...fragment.querySelectorAll("h1, h2, h3, h4, h5, h6")].map(node => {
      const text = node.textContent.trim();
      const slug = uniqueSlug(text, used);
      anchors.set(slug, node);
      const link = document.createElement("a");
      link.href = `#${slug}`;
      link.className = "permalink";
      link.textContent = "#";
      link.setAttribute("aria-label", get("headingLink", text));
      node.append(link);
      return { node, title: text, slug, level: Number(node.tagName[1]) };
    });
    [...new Set(anchors.values())].forEach((node, index) => {
      node.dataset.viewerAnchor = `mdv-${index + 1}`;
    });

    for (const table of fragment.querySelectorAll("table")) {
      const wrapper = document.createElement("div");
      wrapper.className = "table-scroll";
      wrapper.tabIndex = 0;
      wrapper.setAttribute("aria-label", get("tableLabel"));
      table.replaceWith(wrapper);
      wrapper.append(table);
    }

    for (const code of fragment.querySelectorAll("pre > code")) {
      const pre = code.parentElement;
      if (code.classList.contains("language-math")) {
        pre.className = "math-block";
        code.removeAttribute("class");
      } else if (code.classList.contains("language-mermaid") || code.classList.contains("language-mmd")) {
        pre.className = "mermaid-source";
        addCopyButton(pre, code);
      } else if (!pre.classList.contains("math-block")) {
        addCopyButton(pre, code);
      }
    }

    if (meta) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      const pre = document.createElement("pre");
      details.className = "front-matter";
      summary.textContent = get("frontMatter");
      pre.textContent = meta;
      details.append(summary, pre);
      fragment.prepend(details);
    }

    return { fragment, headings, anchors, relativeImages, blockedImages, title, taskLines };
  }

  render.toggleTask = (source, rendered, input) => {
    const line = rendered?.taskLines.get(input);
    if (line === undefined) return null;
    const lines = source.split("\n");
    if (!taskMarker.test(lines[line] ?? "")) return null;
    lines[line] = lines[line].replace(taskMarker, `$1[${input.checked ? "x" : " "}]`);
    return lines.join("\n");
  };

  let diagramCount = 0;

  // Fills in formulas and diagrams after the text is on screen. Each block fails on its own.
  render.enhance = async (article, { dark, diagramTheme, isCurrent = () => true } = {}) => {
    const formulas = [...article.querySelectorAll("code.math-inline, pre.math-block")];
    const diagrams = [...article.querySelectorAll("pre.mermaid-source")];
    if (formulas.length) {
      try {
        await viewer.loadLibrary("katex");
        if (!isCurrent()) return;
        for (const node of formulas) {
          const block = node.tagName === "PRE";
          const holder = document.createElement(block ? "div" : "span");
          holder.className = block ? "math math-display" : "math";
          holder.innerHTML = katex.renderToString(node.textContent, {
            output: "mathml", displayMode: block, throwOnError: false, strict: "ignore",
          });
          holder.title = node.textContent;
          node.replaceWith(holder);
        }
      } catch {
        // The TeX source stays readable when the math library is unavailable.
      }
    }
    if (diagrams.length) {
      try {
        await viewer.loadLibrary("mermaid");
      } catch {
        return;
      }
      if (!isCurrent()) return;
      mermaid.initialize({
        startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default",
        fontFamily: "system-ui, sans-serif", ...diagramTheme,
      });
      for (const pre of diagrams) {
        const block = pre.closest(".code-block") || pre;
        const id = `mdv-diagram-${++diagramCount}`;
        try {
          const { svg } = await mermaid.render(id, pre.textContent);
          if (!isCurrent()) return;
          const figure = document.createElement("div");
          figure.className = "diagram";
          figure.innerHTML = svg;
          if (pre.dataset.sourceLine) figure.dataset.sourceLine = pre.dataset.sourceLine;
          figure.dataset.source = pre.textContent;
          block.replaceWith(figure);
        } catch (error) {
          // Mermaid leaves its measuring element in the page when parsing fails.
          document.getElementById(`d${id}`)?.remove();
          const stray = document.getElementById(id);
          if (stray && !article.contains(stray)) stray.remove();
          if (!isCurrent()) return;
          const note = document.createElement("p");
          note.className = "diagram-error";
          note.textContent = `${get("diagramFailed")} ${String(error?.message || "").split("\n")[0].slice(0, 160)}`;
          block.before(note);
        }
      }
    }
  };

  return render;
})();
