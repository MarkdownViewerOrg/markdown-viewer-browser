/* global viewer, viewerClip, chrome */
globalThis.mountWebImport = ({ openText, params, start, isCurrent }) => {
  const { get, readResponse, decode } = viewer;
  const find = id => document.getElementById(id);
  const url = find("web-url");
  const result = find("url-result");
  const submit = find("convert-url");
  const modes = ["url", "paste"];
  let chosen = false;
  let pending;

  function select(mode, focus, remember = true) {
    if (remember) {
      chosen = true;
      void chrome.storage.local.set({ importMode: mode });
    }
    if (mode === "paste") pending?.abort();
    for (const key of modes) {
      const active = key === mode;
      const tab = find(key + "-tab");
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      find(key + "-form").hidden = !active;
    }
    if (focus) (mode === "url" ? url : find("paste")).focus();
  }
  for (const mode of modes) {
    const tab = find(mode + "-tab");
    tab.addEventListener("click", () => select(mode, true));
    tab.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? "url" : event.key === "End" ? "paste" : mode === "url" ? "paste" : "url";
      select(next, false);
      find(next + "-tab").focus();
    });
  }
  if (!params.has("url") && !params.has("paste")) {
    chrome.storage.local.get("importMode").then(({ importMode }) => {
      if (!chosen && importMode === "paste" && !url.value && document.activeElement !== url) select("paste", false, false);
    });
  }

  // Only retain the last five public paths in this tab. Never save the page body.
  const history = JSON.parse(sessionStorage.getItem("urlHistory") || "[]");
  function refreshHistory() {
    find("url-history").hidden = !history.length;
    const list = find("url-list");
    list.replaceChildren();
    for (const entry of history) {
      const row = document.createElement("div");
      const load = document.createElement("button");
      const remove = document.createElement("button");
      load.type = remove.type = "button";
      load.className = remove.className = "link-button";
      load.textContent = load.title = entry;
      load.dir = "ltr";
      remove.textContent = "×";
      remove.setAttribute("aria-label", get("removeDocument", entry));
      load.onclick = () => {
        url.value = entry;
        result.hidden = true;
        url.focus();
      };
      remove.onclick = () => {
        history.splice(history.indexOf(entry), 1);
        refreshHistory();
      };
      row.append(load, remove);
      list.append(row);
    }
    sessionStorage.setItem("urlHistory", JSON.stringify(history));
  }
  refreshHistory();
  function fail(key) {
    find("url-error").textContent = get(key);
    result.hidden = false;
  }
  function convert(html, href, demo = false) {
    const markdown = viewerClip.extractPage(html, href, {
      main: find("main-only").checked,
      keepLinks: find("keep-links").checked,
      keepImages: find("keep-images").checked,
    });
    if (!markdown) return fail("clipFailed");
    const link = viewerClip.sourceLink(href);
    if (openText(markdown, new URL(link).hostname + ".md", link) && !demo) {
      const index = history.indexOf(link);
      if (index >= 0) history.splice(index, 1);
      history.unshift(link);
      history.length = Math.min(5, history.length);
      refreshHistory();
    }
  }
  url.addEventListener("input", () => { result.hidden = true; });
  find("url-sample").onclick = () => {
    result.hidden = true;
    convert('<nav>Home</nav><main><h1>API quickstart</h1><p>See the <a href="/files">files endpoint</a>.</p><pre><code class="language-bash">curl https://example.org/files</code></pre></main>', "https://example.org/docs", true);
  };
  find("url-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (pending) return;
    result.hidden = true;
    let target;
    try {
      const raw = url.value.trim();
      target = viewerClip.normalizeHtmlUrl(/^[^/:\s]+\.[^/:\s]+(?:[/:]|$)/.test(raw) ? "https://" + raw : raw);
    } catch {
      url.focus();
      return fail("invalidUrl");
    }
    const token = start();
    const controller = new AbortController();
    pending = controller;
    const controls = [...event.currentTarget.querySelectorAll("input, button")];
    controls.forEach(control => control.disabled = true);
    submit.textContent = get("loading");
    try {
      // Keep the permission request synchronous with the user's submit gesture.
      const allowed = await chrome.permissions.request({ origins: [target.protocol + "//" + target.hostname + "/*"] });
      if (controller.signal.aborted || !isCurrent(token)) return;
      if (!allowed) return fail("urlDenied");
      const response = await fetch(target.href, {
        credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      });
      const type = response.headers.get("content-type") || "";
      if (!response.ok || !/^(text\/html|application\/xhtml\+xml)\b/i.test(type)) throw new Error("nonHTML");
      const html = decode(await readResponse(response), /charset=["']?([^\s;"']+)/i.exec(type)?.[1]);
      if (isCurrent(token) && !controller.signal.aborted) convert(html, target.href);
    } catch (error) {
      if (isCurrent(token) && !controller.signal.aborted) fail(error.message === "tooLarge" ? "tooLarge" : "urlFailed");
    } finally {
      controls.forEach(control => control.disabled = false);
      submit.textContent = get("convertUrl");
      pending = null;
    }
  });
  return { select };
};
