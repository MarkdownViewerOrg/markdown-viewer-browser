/* global markdownit */
globalThis.md2wxTranslateMarkdown = (() => {
  const parser = markdownit({ breaks: true, html: false });
  // Relative URLs in the original document do not belong to translate.google.com.
  parser.validateLink = (url) => /^(?:https?:\/\/|mailto:)/i.test(url);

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
    const text = (line) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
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
  });

  const alertKinds = new Set(["note", "tip", "important", "warning", "caution"]);
  parser.core.ruler.after("inline", "tx-formatting", ({ tokens }) => {
    for (const [index, token] of tokens.entries()) {
      if (token.type === "inline" && tokens[index - 2]?.type === "list_item_open") {
        const marker = token.children?.[0];
        const task = marker?.type === "text" && marker.content.match(/^\[([ xX])\](?:\s+|$)/);
        if (task) {
          tokens[index - 2].meta = { ...tokens[index - 2].meta, task: true };
          marker.content = marker.content.slice(task[0].length);
          const checkbox = new token.constructor("tx_task", "", 0);
          checkbox.meta = { checked: task[1].toLowerCase() === "x" };
          token.children.unshift(checkbox);
        }
      }
      if (token.type !== "blockquote_open" || tokens[index + 1]?.type !== "paragraph_open") continue;
      const children = tokens[index + 2]?.children;
      const alert = children?.[0]?.content.match(/^\[!([A-Z]+)\]$/i)?.[1].toLowerCase();
      if (!alertKinds.has(alert) || (children[1] && children[1].type !== "softbreak")) continue;
      token.meta = { alert };
      children.splice(0, 2);
    }
  });

  // Google sometimes adds a space just inside a bold delimiter. Only repair
  // inline tokens in translated text; fenced and indented code are untouched.
  const repairPattern = /(?<![`\\])(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|(?<![\\*])\*\*(?!\*)([^*\r\n]+?)\*\*(?!\*)/g;
  parser.core.ruler.before("inline", "translation-spacing", (state) => {
    if (!state.env.translation) return;
    for (const token of state.tokens) {
      if (token.type !== "inline") continue;
      token.content = token.content.replace(repairPattern, (match, ticks, bold) => {
        if (ticks || !bold.trim()) return match;
        return `**${bold.trim()}**`;
      });
    }
  });

  const formatting = new Set([
    "blockquote_open", "bullet_list_open", "ordered_list_open", "heading_open",
    "table_open", "em_open", "strong_open", "s_open", "link_open",
    "image", "fence", "code_block", "code_inline", "hr", "math_inline", "math_block", "tx_task",
  ]);
  const allowedTags = new Set([
    "a", "blockquote", "del", "em", "h1", "h2", "h3", "h4", "h5", "h6",
    "li", "ol", "p", "s", "strong", "table", "tbody", "td", "th", "thead",
    "tr", "ul",
  ]);

  function parse(text, translation) {
    const tokens = parser.parse(text, { translation });
    const hasFormatting = tokens.some((token) =>
      formatting.has(token.type) || token.children?.some((child) => formatting.has(child.type)),
    );
    return hasFormatting ? tokens : null;
  }

  // Markdown-it tracks source lines for blocks but not character offsets for
  // inline text. Match the rendered text within those lines in reading order.
  // Keep offsets on text nodes so hover never has to rewrite the selection DOM.
  function textPositions(text) {
    const lines = [0];
    for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) {
      lines.push(index + 1);
    }
    const entries = [];
    const byNode = new WeakMap();
    let cursor = 0;

    function record(node, [start, end]) {
      cursor = Math.max(start, cursor);
      const value = node.data;
      if (!value || cursor >= end) return;
      const parts = [];
      byNode.set(node, parts);
      function add(from, to, first, last) {
        const previous = parts.at(-1);
        if (previous && previous.to === from && previous.last === first
          && previous.to - previous.from === previous.last - previous.first
          && to - from === last - first) {
          previous.to = to;
          previous.last = last;
        } else {
          const part = { node, from, to, first, last };
          parts.push(part);
          entries.push(part);
        }
        cursor = last;
      }

      const exact = text.indexOf(value, cursor);
      const entity = text.indexOf("&", cursor);
      if (exact !== -1 && exact + value.length <= end && (entity === -1 || entity >= exact)) {
        add(0, value.length, exact, exact + value.length);
        return;
      }
      // Entities can collapse into one visible character, and code blocks can
      // remove indentation. Match those cases without leaving the token's block.
      const entities = /&(?:#[xX][\da-fA-F]+|#\d+|[a-zA-Z][a-zA-Z\d]*);/g;
      for (let offset = 0; offset < value.length && cursor < end;) {
        const point = String.fromCodePoint(value.codePointAt(offset));
        const literal = text.indexOf(point, cursor);
        const stop = literal !== -1 ? Math.min(literal, end) : end;
        entities.lastIndex = cursor;
        let matched = false;
        for (let match = entities.exec(text); match && match.index <= stop; match = entities.exec(text)) {
          const decoded = parser.utils.unescapeAll(match[0]);
          if (decoded !== match[0] && match.index + match[0].length <= end && value.startsWith(decoded, offset)) {
            add(offset, offset + decoded.length, match.index, match.index + match[0].length);
            offset += decoded.length;
            matched = true;
            break;
          }
        }
        if (matched) continue;
        if (literal !== -1 && literal + point.length <= end) {
          add(offset, offset + point.length, literal, literal + point.length);
        }
        offset += point.length;
      }
    }

    function offsetAt(node, offset) {
      const parts = byNode.get(node);
      if (!parts?.length) return null;
      const point = Math.min(offset, node.length - 1);
      const part = parts.find(({ from, to }) => point >= from && point < to);
      if (!part) return null;
      return part.first + (part.last - part.first === part.to - part.from ? point - part.from : 0);
    }

    function ranges(start, end) {
      return entries.flatMap(({ node, from, to, first, last }) => {
        if (last <= start || first >= end) return [];
        const range = document.createRange();
        const literal = last - first === to - from;
        range.setStart(node, literal ? from + Math.max(0, start - first) : from);
        range.setEnd(node, literal ? to - Math.max(0, last - end) : to);
        return [range];
      });
    }

    function bounds(map, fallback, skipFirst = false) {
      return map ? [lines[map[0] + Number(skipFirst)] ?? text.length, lines[map[1]] ?? text.length] : fallback;
    }
    return { record, offsetAt, ranges, bounds };
  }

  function render(tokens, text) {
    const fragment = document.createDocumentFragment();
    const positions = textPositions(text);
    const parents = [{ element: fragment, bounds: [0, text.length] }];
    function appendText(element, value, bounds) {
      const node = document.createTextNode(value);
      element.append(node);
      positions.record(node, bounds);
    }
    function append(items, inlineBounds) {
      for (const token of items) {
        if (token.hidden) continue;
        const { element: parent, bounds: parentBounds } = parents.at(-1);
        const bounds = positions.bounds(token.map, inlineBounds ?? parentBounds, token.type === "fence");
        if (token.type === "inline") {
          append(token.children, bounds);
        } else if (token.type === "text") {
          appendText(parent, token.content, bounds);
        } else if (token.type === "softbreak" || token.type === "hardbreak") {
          parent.append(document.createElement("br"));
        } else if (token.type === "hr") {
          parent.append(document.createElement("hr"));
        } else if (token.type === "tx_task") {
          const box = document.createElement("input");
          box.type = "checkbox";
          box.className = "md2wx-tx-checkbox";
          box.disabled = true;
          box.checked = Boolean(token.meta?.checked);
          parent.append(box);
        } else if (token.type === "math_inline" || token.type === "math_block") {
          const block = token.type === "math_block";
          const holder = document.createElement(block ? "div" : "span");
          holder.className = block ? "md2wx-tx-math md2wx-tx-math-display" : "md2wx-tx-math";
          const tex = token.content.trim();
          if (globalThis.katex?.renderToString) {
            holder.innerHTML = globalThis.katex.renderToString(tex, {
              output: "mathml", displayMode: block, throwOnError: false, strict: "ignore",
            });
            holder.title = tex;
          } else {
            const code = document.createElement("code");
            appendText(code, tex, bounds);
            holder.append(code);
          }
          parent.append(holder);
        } else if (token.type === "fence" || token.type === "code_block" || token.type === "code_inline") {
          const code = document.createElement("code");
          appendText(code, token.content, bounds);
          if (token.type === "code_inline") {
            parent.append(code);
          } else {
            const lang = token.type === "fence" ? token.info.trim().split(/\s+/)[0].toLowerCase() : "";
            const pre = document.createElement("pre");
            pre.tabIndex = 0;
            pre.append(code);
            if (lang === "mermaid" || lang === "mmd") {
              pre.className = "md2wx-tx-mermaid-source";
              const figure = document.createElement("div");
              figure.className = "md2wx-tx-diagram";
              figure.append(pre);
              parent.append(figure);
            } else {
              if (lang) pre.dataset.lang = lang;
              parent.append(pre);
            }
          }
        } else if (token.type === "image") {
          // Show the alternative text without fetching the image on this page.
          const label = document.createElement("span");
          label.className = "md2wx-tx-image-label";
          appendText(label, token.content || "image", bounds);
          parent.append(label);
        } else if (allowedTags.has(token.tag) && token.nesting === 1) {
          const element = document.createElement(token.tag);
          if (token.tag === "li" && token.meta?.task) {
            element.className = "md2wx-tx-task-item";
          } else if (token.tag === "blockquote" && token.meta?.alert) {
            const kind = token.meta.alert;
            element.className = `md2wx-tx-alert md2wx-tx-alert-${kind}`;
            const title = document.createElement("strong");
            title.className = "md2wx-tx-alert-title";
            title.textContent = globalThis.chrome?.i18n?.getMessage?.(`alert_${kind}`) || kind.toUpperCase();
            element.append(title);
          } else if (token.tag === "a") {
            element.href = token.attrGet("href");
            element.target = "_blank";
            element.rel = "noopener noreferrer";
            const title = token.attrGet("title");
            if (title) element.title = title;
          } else if (token.tag === "ol" && token.attrGet("start")) {
            element.start = Number(token.attrGet("start"));
          } else if (token.tag === "th" || token.tag === "td") {
            const alignment = token.attrGet("style")?.match(/^text-align:(left|center|right)$/);
            if (alignment) element.style.textAlign = alignment[1];
          }
          if (token.tag === "table") {
            const scroll = document.createElement("div");
            scroll.className = "md2wx-tx-table";
            scroll.tabIndex = 0;
            scroll.append(element);
            parent.append(scroll);
          } else {
            parent.append(element);
          }
          parents.push({ element, bounds });
        } else if (allowedTags.has(token.tag) && token.nesting === -1) {
          parents.pop();
        }
      }
    }
    append(tokens);
    return { fragment, positions };
  }

  return { parse, render };
})();
