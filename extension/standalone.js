/* global chrome, viewer, mountMarkdownReader */
(() => {
  const { get, localize, maxBytes, decode, detailsUrl, markdownPath } = viewer;
  document.documentElement.lang = chrome.i18n.getUILanguage();
  document.documentElement.dir = get("@@bidi_dir");
  document.title = get("readerName");
  localize(document);
  const find = (id) => document.getElementById(id);
  const fileInput = find("file");
  const notice = find("notice");
  const welcome = find("welcome");
  const paste = find("paste");
  paste.placeholder = get("pasteHint");
  const githubRaw = ["https://raw.githubusercontent.com/*", "https://gist.githubusercontent.com/*"];
  const params = new URLSearchParams(location.search);
  let request = 0;
  let folder = null;
  let nextDocumentId = 0;
  const documents = new Map();

  const reader = mountMarkdownReader(find("workspace"), {
    onHome: returnHome,
    onOpenFile: chooseFile,
    openActions: [
      { label: get("openFolder"), run: chooseFolder },
      { label: get("urlToMarkdown"), run: () => openImport("url") },
      { label: get("paste"), run: openPaste },
      { label: get("openSample"), run: openSample },
    ],
  });

  function showNotice(key) {
    const known = ["tooLarge", "notText", "readFailed", "noMarkdownInFolder", "permissionNeeded"];
    notice.hidden = !key;
    notice.textContent = key ? get(known.includes(key) ? key : "readFailed") : "";
    if (key && reader.current()) reader.toast(notice.textContent);
  }

  function showHome() {
    request++;
    showNotice();
    reader.setWelcome(welcome);
    document.title = get("readerName");
    void refreshSetup();
  }

  function returnHome() {
    showHome();
    find("choose").focus();
  }

  function show(record) {
    showNotice();
    reader.setDocument(record);
    document.title = `${record.name} · ${get("readerName")}`;
    reader.focus();
  }

  function check(source) {
    if (new TextEncoder().encode(source).length > maxBytes) throw new Error("tooLarge");
    if (source.includes("\x00")) throw new Error("notText");
    return source;
  }

  async function readFile(file) {
    if (file.size > maxBytes) throw new Error("tooLarge");
    return check(decode(new Uint8Array(await file.arrayBuffer())));
  }

  // Re-reads the file only after its modification time moves.
  function createFileSync(handle, modified) {
    return {
      reload: async () => {
        const file = await handle.getFile();
        if (file.lastModified === modified) return null;
        const source = await readFile(file);
        modified = file.lastModified;
        return source;
      },
      save: async content => {
        if (await handle.queryPermission({ mode: "readwrite" }) !== "granted"
          && await handle.requestPermission({ mode: "readwrite" }) !== "granted") {
          throw new DOMException("Permission denied", "NotAllowedError");
        }
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        modified = (await handle.getFile()).lastModified;
      },
    };
  }

  /* Open documents */

  function selectDocument(id) {
    request++;
    show(documents.get(id));
  }

  function removeDocument(id, nextId) {
    documents.delete(id);
    if (reader.current()?.id !== id) return;
    if (nextId) return selectDocument(nextId);
    if (folder?.lastDocument) {
      request++;
      show(folder.lastDocument);
    } else {
      returnHome();
    }
  }

  function addDocuments(records) {
    for (const record of records) {
      record.id = String(++nextDocumentId);
      documents.set(record.id, record);
    }
    reader.addDocuments(records, selectDocument, removeDocument);
    show(records[0]);
  }

  async function openFiles(entries, current = ++request) {
    const records = [];
    let firstHandle;
    let failure;
    for (const { file: fallback, handle } of entries) {
      try {
        const file = handle ? await handle.getFile() : fallback;
        if (!file) continue;
        const source = await readFile(file);
        if (!records.length) firstHandle = handle;
        const sync = handle && createFileSync(handle, file.lastModified);
        records.push({ name: file.name, source, reload: sync?.reload, save: sync?.save });
      } catch (error) {
        failure ??= error.message;
      }
      if (request !== current) return;
    }
    if (records.length) {
      addDocuments(records);
      if (firstHandle) void remember(firstHandle);
    }
    if (failure) showNotice(failure);
  }

  async function chooseFile() {
    if (!window.showOpenFilePicker) return fileInput.click();
    try {
      const handles = await window.showOpenFilePicker({
        multiple: true,
        types: [{ description: "Markdown", accept: {
          "text/markdown": [".md", ".markdown", ".mdown", ".mkd", ".mkdn", ".mdwn", ".mdtxt", ".mdtext", ".rmd", ".qmd", ".txt"],
        } }],
      });
      await openFiles(handles.map(handle => ({ handle })));
    } catch (error) {
      if (error.name !== "AbortError") fileInput.click();
    }
  }
  fileInput.addEventListener("change", () => {
    void openFiles([...fileInput.files].map(file => ({ file })));
    fileInput.value = "";
  });

  /* Folders */

  const skipped = new Set(["node_modules", "bower_components", "__pycache__"]);
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  async function scan(directory, prefix, depth, budget) {
    const folders = [];
    const documents = [];
    for await (const [name, handle] of directory.entries()) {
      if (++budget.seen > 20_000 || budget.files >= 2000) break;
      if (name.startsWith(".") || skipped.has(name)) continue;
      if (handle.kind === "directory") {
        if (depth >= 8) continue;
        const children = await scan(handle, `${prefix}${name}/`, depth + 1, budget);
        if (children.length) folders.push({ name, children });
      } else if (markdownPath.test(name)) {
        budget.files++;
        documents.push({ name, path: prefix + name });
      }
    }
    const byName = (a, b) => collator.compare(a.name, b.name);
    return [...folders.sort(byName), ...documents.sort(byName)];
  }

  function resolvePath(base, relative) {
    let target = relative.split(/[?#]/)[0];
    try { target = decodeURIComponent(target); } catch { /* Keep the literal path. */ }
    const parts = target.startsWith("/") ? [] : base.split("/").slice(0, -1);
    for (const part of target.replaceAll("\\", "/").split("/")) {
      if (part === "..") parts.pop();
      else if (part && part !== ".") parts.push(part);
    }
    return parts.join("/");
  }

  async function fileAt(directory, path) {
    const parts = path.split("/");
    for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part);
    return directory.getFileHandle(parts.at(-1));
  }

  function selectFolder(project, active) {
    folder = project;
    reader.setFiles({ name: project.handle.name, entries: project.entries }, path => { void openPath(path); }, active);
    void remember(project.handle);
  }

  async function openPath(path, hash = "", project = folder, current = ++request) {
    try {
      const handle = await fileAt(project.handle, path);
      const file = await handle.getFile();
      const source = await readFile(file);
      if (request !== current) return;
      if (folder !== project) selectFolder(project, path);
      const sync = createFileSync(handle, file.lastModified);
      project.lastDocument = {
        name: file.name, path, source, hash,
        reload: sync.reload,
        save: sync.save,
        resolve: async relative => {
          try { return await (await fileAt(project.handle, resolvePath(path, relative))).getFile(); } catch { return null; }
        },
        navigate: async relative => {
          const target = resolvePath(path, relative);
          const fragment = relative.includes("#") ? relative.slice(relative.indexOf("#")) : "";
          if (!target || target === path) return void reader.jumpToAnchor(fragment);
          if (!markdownPath.test(target)) return reader.toast(get("linkNotMarkdown"));
          const navigation = ++request;
          try {
            await fileAt(project.handle, target);
            if (request === navigation) await openPath(target, fragment, project, navigation);
          } catch {
            if (request === navigation) reader.toast(get("linkMissing"));
          }
        },
      };
      show(project.lastDocument);
    } catch (error) {
      if (request === current) showNotice(error.message);
    }
  }

  async function openFolder(handle, current = ++request) {
    try {
      const entries = await scan(handle, "", 0, { seen: 0, files: 0 });
      if (request !== current) return;
      const first = entries.find(entry => !entry.children && /^readme\./i.test(entry.name)) ||
        entries.find(entry => !entry.children) || (function firstFile(list) {
        for (const entry of list) {
          const found = entry.children ? firstFile(entry.children) : entry;
          if (found) return found;
        }
      })(entries);
      if (!first) return showNotice("noMarkdownInFolder");
      const project = { handle, entries };
      selectFolder(project, first.path);
      await openPath(first.path, "", project, current);
    } catch (error) {
      if (request === current) showNotice(error.message);
    }
  }

  async function chooseFolder() {
    if (!window.showDirectoryPicker) return showNotice("readFailed");
    try {
      await openFolder(await window.showDirectoryPicker({ mode: "read" }));
    } catch (error) {
      if (error.name !== "AbortError") showNotice("readFailed");
    }
  }

  /* The last file or folder, kept as a browser handle so it can be reopened with one click. */

  const database = () => new Promise((resolve, reject) => {
    const open = indexedDB.open("viewer", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("handles");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  async function store(mode, action) {
    const db = await database();
    try {
      return await new Promise((resolve, reject) => {
        const result = action(db.transaction("handles", mode).objectStore("handles"));
        result.onsuccess = () => resolve(result.result);
        result.onerror = () => reject(result.error);
      });
    } finally {
      db.close();
    }
  }
  const remember = (handle) => store("readwrite", handles => handles.put(handle, "last")).catch(() => {});

  async function showRecent() {
    const handle = await store("readonly", handles => handles.get("last")).catch(() => null);
    find("recent").hidden = !handle;
    if (!handle) return;
    find("recent-name").textContent = handle.name;
    find("recent-open").onclick = async () => {
      try {
        if (await handle.requestPermission({ mode: "read" }) !== "granted") return showNotice("permissionNeeded");
        if (handle.kind === "directory") await openFolder(handle);
        else await openFiles([{ handle }]);
      } catch {
        showNotice("readFailed");
      }
    };
  }

  /* Paste, sample and drag and drop */

  function openText(source, name, sourceUrl) {
    request++;
    try {
      addDocuments([{ name, source: check(source), sourceUrl }]);
      return true;
    } catch (error) {
      showNotice(error.message);
      return false;
    }
  }
  function openSample() {
    openText(get("sampleDocument"), get("sampleName"));
  }
  function openImport(mode) {
    if (reader.current()) showHome();
    importer.select(mode, true);
  }
  function openPaste() { openImport("paste"); }
  const importer = globalThis.mountWebImport({
    openText, params, start: () => ++request, isCurrent: token => request === token,
  });
  find("paste-form").addEventListener("submit", event => {
    event.preventDefault();
    if (paste.value.trim() && openText(paste.value, get("pastedDocument"))) paste.value = "";
  });
  document.addEventListener("paste", event => {
    const field = event.target.closest?.("textarea, input");
    if (field && (field !== paste || paste.value)) return;
    if (!field && !reader.current() && !find("url-form").hidden) {
      const link = event.clipboardData?.getData("text/plain")?.trim();
      if (/^https?:\/\/\S+$/i.test(link)) {
        event.preventDefault();
        find("web-url").value = link;
        find("web-url").focus();
        return;
      }
    }
    const text = event.clipboardData?.getData("text/plain");
    if (!text?.trim()) return;
    event.preventDefault();
    openText(text, get("pastedDocument"));
  });

  document.addEventListener("dragover", event => {
    if (event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
      document.body.classList.add("dragging");
    }
  });
  document.addEventListener("dragleave", event => {
    if (!event.relatedTarget) document.body.classList.remove("dragging");
  });
  document.addEventListener("drop", async event => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    document.body.classList.remove("dragging");
    const current = ++request;
    const files = [...event.dataTransfer.files];
    const items = [...(event.dataTransfer.items ?? [])].filter(item => item.kind !== "string");
    if (!items.length) return void openFiles(files.map(file => ({ file })), current);
    const entries = await Promise.all(items.map(async (item, index) => {
      const file = typeof item.getAsFile === "function" ? item.getAsFile() : files[index];
      const handle = await item.getAsFileSystemHandle?.().catch(() => null);
      return { file, handle };
    }));
    if (request !== current) return;
    const directory = entries.find(({ handle }) => handle?.kind === "directory");
    if (directory) {
      await openFiles(entries.filter(({ handle }) => handle?.kind !== "directory"), current);
      if (request === current) await openFolder(directory.handle, current);
    } else {
      await openFiles(entries, current);
    }
  });

  /* Setup: file URL access, automatic preview and GitHub raw pages */

  async function refreshSetup() {
    const allowed = await chrome.extension.isAllowedFileSchemeAccess();
    find("file-dot").dataset.on = String(allowed);
    find("file-access").textContent = get(allowed ? "fileAccessOn" : "fileAccessOff");
    find("file-help").hidden = allowed;
    find("settings").hidden = allowed;
    find("auto-file").checked = (await viewer.getSettings()).autoFile;
    const { viewerSites: sites = [] } = await chrome.storage.local.get("viewerSites");
    find("github-raw").checked = githubRaw.every(pattern => sites.includes(pattern));
    await showRecent();
  }
  find("settings").addEventListener("click", () => { void chrome.tabs.create({ url: detailsUrl() }); });
  find("auto-file").addEventListener("change", event => {
    void chrome.storage.local.set({ [viewer.settingsKey]: { autoFile: event.target.checked } });
  });
  find("github-raw").addEventListener("change", async event => {
    const { checked } = event.target;
    try {
      if (checked) {
        // Recorded before the prompt. The background confirms it once the browser grants access.
        void chrome.storage.local.set({ viewerPendingSites: githubRaw });
        if (!await chrome.permissions.request({ origins: githubRaw })) throw new Error("declined");
      } else {
        const { viewerSites: sites = [] } = await chrome.storage.local.get("viewerSites");
        await chrome.storage.local.set({ viewerSites: sites.filter(pattern => !githubRaw.includes(pattern)) });
        await chrome.permissions.remove({ origins: githubRaw });
      }
      await chrome.runtime.sendMessage({ type: "sites" });
    } catch {
      event.target.checked = !checked;
    }
  });
  window.addEventListener("focus", () => { if (!reader.current()) void refreshSetup(); });

  find("choose").addEventListener("click", chooseFile);
  find("choose-folder").addEventListener("click", chooseFolder);
  find("choose-folder").hidden = !window.showDirectoryPicker;
  find("sample").addEventListener("click", openSample);

  showHome();
  const clip = params.get("clip");
  if (clip?.startsWith("clip-")) {
    chrome.storage.session.get(clip).then(async data => {
      await chrome.storage.session.remove(clip);
      history.replaceState(null, "", location.pathname);
      const value = data[clip];
      if (value?.source) openText(value.source, "webpage.md", value.sourceUrl);
      else reader.toast(get("clipFailed"));
    });
  }
  if (params.has("url")) openImport("url");
  if (params.has("paste")) openPaste();
  if (params.has("sample")) openSample();
})();
