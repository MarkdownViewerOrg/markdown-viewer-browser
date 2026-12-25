import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

export type HtmlHeadingStyle = "atx" | "setext";
export type HtmlBulletMarker = "-" | "*" | "+";
export type HtmlCodeBlockStyle = "fenced" | "indented";

export interface HtmlToMarkdownOptions {
  headingStyle: HtmlHeadingStyle;
  bulletListMarker: HtmlBulletMarker;
  codeBlockStyle: HtmlCodeBlockStyle;
  keepLinks: boolean;
  keepImages: boolean;
  cleanForLlm: boolean;
  preserveComplexTables: boolean;
}

export const DEFAULT_HTML_TO_MARKDOWN_OPTIONS: HtmlToMarkdownOptions = {
  headingStyle: "atx",
  bulletListMarker: "-",
  codeBlockStyle: "fenced",
  keepLinks: true,
  keepImages: true,
  cleanForLlm: true,
  preserveComplexTables: true,
};

export const DEFAULT_HTML_SAMPLE = `<article>
  <header>
    <h1>HTML to Markdown Conversion Sample</h1>
    <p>Use this structured document to test the
      <a href="/html-to-markdown">HTML to Markdown converter</a>.
      Edit the HTML, compare the Markdown, and switch to Preview.</p>
  </header>

  <hr>

  <section>
    <h2>Text Formatting</h2>
    <p>
      <strong>Bold text</strong>, <em>italic text</em>,
      <strong><em>bold and italic</em></strong>, <del>strikethrough</del>,
      and <code>inline code</code> should remain readable.
    </p>
    <p>Keyboard hint: press <kbd>Ctrl</kbd> + <kbd>C</kbd> to copy the result.</p>
  </section>

  <section>
    <h2>Lists and Tasks</h2>
    <h3>Nested list</h3>
    <ul>
      <li>Preserve headings and paragraphs</li>
      <li>Keep useful document structure
        <ul>
          <li>Nested list item</li>
          <li>Links, images, and code</li>
        </ul>
      </li>
    </ul>

    <h3>Ordered workflow</h3>
    <ol>
      <li>Paste, open, or fetch HTML</li>
      <li>Choose cleaning and formatting options</li>
      <li>Preview, copy, or download Markdown</li>
    </ol>

    <h3>Task list</h3>
    <ul>
      <li><input type="checkbox" checked disabled> Convert semantic HTML</li>
      <li><input type="checkbox" checked disabled> Review the live preview</li>
      <li><input type="checkbox" disabled> Download the final .md file</li>
    </ul>
  </section>

  <section>
    <h2>Links, Images, and Quotes</h2>
    <p>Explore the <a href="/markdown-table">Markdown table guide</a>
      or open the <a href="/markdown-reader">Markdown reader</a>.</p>
    <figure>
      <img src="/images/html-to-markdown-workflow.webp"
        alt="HTML source converted into clean Markdown">
      <figcaption>A local HTML-to-Markdown workflow.</figcaption>
    </figure>
    <blockquote>
      <p>Good conversion preserves meaning and structure instead of copying page chrome.</p>
    </blockquote>
  </section>

  <section>
    <h2>GitHub Flavored Markdown Table</h2>
    <table>
      <thead>
        <tr><th>HTML element</th><th>Markdown result</th><th>Supported</th></tr>
      </thead>
      <tbody>
        <tr><td><code>&lt;strong&gt;</code></td><td>Bold text</td><td>Yes</td></tr>
        <tr><td><code>&lt;code&gt;</code></td><td>Inline code</td><td>Yes</td></tr>
        <tr><td><code>&lt;table&gt;</code></td><td>GFM pipe table</td><td>Yes</td></tr>
        <tr><td><code>rowspan</code></td><td>Preserved HTML</td><td>Safe fallback</td></tr>
      </tbody>
    </table>
  </section>

  <section>
    <h2>Code Blocks</h2>
    <h3>JavaScript</h3>
    <pre><code class="language-javascript">function greet(name) {
  const message = "Hello, " + name + "!";
  console.log(message);
  return message;
}</code></pre>

    <h3>Python</h3>
    <pre><code class="language-python">def fibonacci(count):
    a, b = 0, 1
    for _ in range(count):
        yield a
        a, b = b, a + b

print(list(fibonacci(10)))</code></pre>
  </section>

  <aside>
    This sidebar is removed when LLM clean mode is enabled.
  </aside>
  <script>console.log("Scripts are always removed.");</script>
  <style>.tracking-pixel { display: none; }</style>
</article>`;

const NOISE_TAGS = [
  "script",
  "style",
  "noscript",
  "template",
  "iframe",
  "canvas",
  "svg",
  "form",
  "button",
  "input",
  "select",
  "textarea",
];

const LLM_NOISE_TAGS = ["nav", "aside", "footer"];

const COMMON_CODE_LANGUAGES = new Set([
  "bash",
  "c",
  "c#",
  "c++",
  "cpp",
  "csharp",
  "css",
  "diff",
  "go",
  "graphql",
  "html",
  "java",
  "javascript",
  "js",
  "json",
  "jsx",
  "kotlin",
  "markdown",
  "md",
  "php",
  "plaintext",
  "python",
  "py",
  "ruby",
  "rust",
  "scss",
  "shell",
  "sql",
  "swift",
  "text",
  "toml",
  "tsx",
  "typescript",
  "ts",
  "xml",
  "yaml",
  "yml",
  "zsh",
]);

const CODE_LANGUAGE_ALIASES: Record<string, string> = {
  csharp: "csharp",
  "c#": "csharp",
  cpp: "cpp",
  "c++": "cpp",
  js: "javascript",
  jsx: "jsx",
  md: "markdown",
  py: "python",
  shell: "bash",
  sh: "bash",
  text: "plaintext",
  ts: "typescript",
  yml: "yaml",
};

function normalizeCodeLanguage(value?: string | null): string {
  const language = value
    ?.trim()
    .toLowerCase()
    .replace(/^language-/, "")
    .replace(/^lang-/, "")
    .replace(/[^\w#+.-]/g, "");
  if (!language) return "";
  return CODE_LANGUAGE_ALIASES[language] ?? language;
}

function codeLanguageFromElement(node: HTMLElement): string {
  const code = node.querySelector("code");
  const candidates = [
    code?.getAttribute("data-language"),
    code?.getAttribute("data-lang"),
    node.getAttribute("data-language"),
    node.getAttribute("data-lang"),
  ];

  const container = node.parentElement;
  if (container) {
    const label = container.querySelector(
      ".mv-code-lang, .code-language, .code-lang, [data-code-language]",
    );
    candidates.push(
      label?.getAttribute("data-code-language"),
      label?.textContent,
    );
  }

  for (const candidate of candidates) {
    const language = normalizeCodeLanguage(candidate);
    if (language) return language;
  }

  const classNames = [
    ...(code?.className.split(/\s+/) ?? []),
    ...node.className.split(/\s+/),
    ...(container?.className.split(/\s+/) ?? []),
  ];
  for (const className of classNames) {
    const prefixed = className.match(/^(?:language|lang)-(.+)$/i)?.[1];
    if (prefixed) return normalizeCodeLanguage(prefixed);

    const source = className.match(/(?:^|-)source-([a-z0-9#+.-]+)$/i)?.[1];
    if (source) return normalizeCodeLanguage(source);

    const normalized = normalizeCodeLanguage(className);
    if (COMMON_CODE_LANGUAGES.has(normalized)) {
      return CODE_LANGUAGE_ALIASES[normalized] ?? normalized;
    }
  }

  return "";
}

function fencedCodeBlock(code: string, language: string): string {
  const longestFence = Math.max(
    2,
    ...(code.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = "`".repeat(longestFence + 1);
  return `\n\n${fence}${language}\n${code}\n${fence}\n\n`;
}

function codeTextFromElement(node: HTMLElement): string {
  const code = node.querySelector("code") ?? node;
  const renderedLines = code.querySelectorAll(".hljs-line");
  const text =
    renderedLines.length > 0
      ? Array.from(renderedLines, (line) => line.textContent ?? "").join("\n")
      : (code.textContent ?? "");

  return text
    .replace(/\u00a0/g, " ")
    .replace(/^\n/, "")
    .replace(/\n$/, "");
}

/** Nearest enclosing `<table>`, ignoring the section wrappers in between. */
function ownerTable(node: Node): Element | null {
  let current: Node | null = node.parentNode;
  while (current && current.nodeName !== "TABLE") current = current.parentNode;
  return (current as Element) || null;
}

/**
 * Rows of one table in document order. Only the section wrappers are descended
 * into, so the rows of a nested table stay with the table that owns them.
 */
function tableRows(table: Element): Element[] {
  const rows: Element[] = [];
  const walk = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      if (child.nodeName === "TR") rows.push(child);
      else if (["THEAD", "TBODY", "TFOOT"].includes(child.nodeName)) {
        walk(child);
      }
    }
  };
  walk(table);
  return rows;
}

/** Position of a cell among its row's cells, skipping whitespace siblings. */
function cellIndex(cell: Node): number {
  let index = 0;
  for (
    let sibling = cell.previousSibling;
    sibling;
    sibling = sibling.previousSibling
  ) {
    if (sibling.nodeName === "TD" || sibling.nodeName === "TH") index += 1;
  }
  return index;
}

/**
 * A Markdown cell is one line and `|` ends it, so a Word cell — which always
 * holds at least one `<p>`, and may hold several — is folded onto a single line
 * with `<br>` where the blocks were.
 */
function tableCellContent(content: string): string {
  return content
    .trim()
    .replace(/\|/g, "\\|")
    .replace(/[ \t]*\r?\n/g, "\n")
    .replace(/\n{2,}/g, "<br><br>")
    .replace(/\n/g, "<br>");
}

const CELL_ALIGNMENTS: Record<string, string> = {
  left: ":--",
  right: "--:",
  center: ":-:",
};

function escapeLinkDestination(value: string): string {
  return value.replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function normalizeMarkdown(markdown: string): string {
  return markdown
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sanitizePreservedTable(node: HTMLElement): string {
  const clone = node.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll(
      "script, style, noscript, iframe, object, embed, svg, canvas, form",
    )
    .forEach((element) => element.remove());

  clone.querySelectorAll("*").forEach((element) => {
    Array.from(element.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      if (
        name.startsWith("on") ||
        name === "style" ||
        ((name === "href" || name === "src") && value.startsWith("javascript:"))
      ) {
        element.removeAttribute(attribute.name);
      }
    });
  });

  return clone.outerHTML;
}

export function convertHtmlToMarkdown(
  html: string,
  options: HtmlToMarkdownOptions = DEFAULT_HTML_TO_MARKDOWN_OPTIONS,
): string {
  if (!html.trim()) return "";

  const service = new TurndownService({
    headingStyle: options.headingStyle,
    bulletListMarker: options.bulletListMarker,
    codeBlockStyle: options.codeBlockStyle,
    fence: "```",
    emDelimiter: "*",
    strongDelimiter: "**",
    linkStyle: "inlined",
  });

  service.use(gfm);
  service.remove((node) => NOISE_TAGS.includes(node.nodeName.toLowerCase()));
  service.addRule("gfm-strikethrough", {
    filter: (node) =>
      ["del", "s", "strike"].includes(node.nodeName.toLowerCase()),
    replacement: (content) => (content.trim() ? `~~${content.trim()}~~` : ""),
  });
  service.addRule("remove-code-block-toolbar", {
    filter: (node) =>
      node.nodeType === 1 &&
      (node as HTMLElement).matches(
        ".mv-code-header, .code-block-header, .code-language, .code-lang",
      ),
    replacement: () => "",
  });
  service.addRule("semantic-code-block", {
    filter: (node) => node.nodeName === "PRE",
    replacement: (_, node) => {
      const element = node as HTMLElement;
      const code = codeTextFromElement(element);

      if (options.codeBlockStyle === "indented") {
        return `\n\n${code
          .split("\n")
          .map((line) => `    ${line}`)
          .join("\n")}\n\n`;
      }

      return fencedCodeBlock(code, codeLanguageFromElement(element));
    },
  });

  if (options.cleanForLlm) {
    service.remove((node) =>
      LLM_NOISE_TAGS.includes(node.nodeName.toLowerCase()),
    );
    service.addRule("remove-page-chrome", {
      filter: (node) => {
        const role = node.getAttribute("role");
        return (
          role === "navigation" ||
          role === "banner" ||
          role === "complementary" ||
          role === "contentinfo" ||
          node.matches(
            ".advertisement, .ads, .ad, .cookie-banner, .newsletter, .social-share",
          )
        );
      },
      replacement: () => "",
    });
  }

  service.addRule("links", {
    filter: "a",
    replacement: (content, node) => {
      if (!options.keepLinks) return content;
      const href = node.getAttribute("href")?.trim();
      if (!href) return content;
      const title = node.getAttribute("title")?.trim();
      return `[${content || href}](${escapeLinkDestination(href)}${
        title ? ` "${title.replace(/"/g, '\\"')}"` : ""
      })`;
    },
  });

  service.addRule("images", {
    filter: "img",
    replacement: (_, node) => {
      if (!options.keepImages) return "";
      const src = node.getAttribute("src")?.trim();
      if (!src) return "";
      const alt = node.getAttribute("alt")?.replace(/\]/g, "\\]") ?? "";
      const title = node.getAttribute("title")?.trim();
      return `![${alt}](${escapeLinkDestination(src)}${
        title ? ` "${title.replace(/"/g, '\\"')}"` : ""
      })`;
    },
  });

  // These replace the GFM plugin's table rules, which only handle a table that
  // already looks like Markdown: a cell holding block content is emitted
  // verbatim and tears the row apart, and a table whose first row is not a
  // `<th>` heading row is dropped back to raw HTML. Word produces both — every
  // cell wraps its text in `<p>`, and a table only has a header row when the
  // author asked Word to repeat one — so a converted .docx needs cells folded
  // onto one line and the first row treated as the header GFM requires.
  service.addRule("table-cell", {
    filter: ["th", "td"],
    replacement: (content, node) =>
      `${cellIndex(node) === 0 ? "| " : " "}${tableCellContent(content)} |`,
  });
  service.addRule("table-row", {
    filter: "tr",
    replacement: (content, node) => {
      const table = ownerTable(node);
      if (!table || tableRows(table)[0] !== node) return `\n${content}`;
      const divider = Array.from(node.children)
        .filter((cell) => cell.nodeName === "TH" || cell.nodeName === "TD")
        .map((cell, index) => {
          const align = (cell.getAttribute("align") || "").toLowerCase();
          return `${index === 0 ? "| " : " "}${CELL_ALIGNMENTS[align] || "---"} |`;
        })
        .join("");
      return `\n${content}\n${divider}`;
    },
  });
  service.addRule("table", {
    filter: "table",
    replacement: (content, node) => {
      if (!tableRows(node as Element).length) return "";
      return `\n\n${content.replace(/\n{2,}/g, "\n").trim()}\n\n`;
    },
  });

  if (options.preserveComplexTables) {
    service.addRule("preserve-complex-tables", {
      filter: (node) =>
        node.nodeName === "TABLE" &&
        Boolean(node.querySelector("[rowspan], [colspan], table")),
      replacement: (_, node) => `\n\n${sanitizePreservedTable(node)}\n\n`,
    });
  }

  return normalizeMarkdown(service.turndown(html));
}

export function countHtmlTags(html: string): number {
  return (html.match(/<([a-z][\w:-]*)(?:\s[^<>]*?)?>/gi) ?? []).length;
}
