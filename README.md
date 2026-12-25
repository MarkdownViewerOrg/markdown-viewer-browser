# Markdown Viewer for browsers

[MIT license](LICENSE) · [Report a bug](https://github.com/MarkdownViewerOrg/markdown-viewer-browser/issues/new/choose) · [Contribute](CONTRIBUTING.md)

Read a project folder, edit notes beside a live preview, or turn a web page into Markdown. The same source builds a Chromium extension and a Firefox extension.

[Downloads and store availability](https://markdownviewer.org/extension#browsers) · [Privacy policy](https://markdownviewer.org/extension-privacy.html) · [Support](https://markdownviewer.org/contact)

## What you can do

- Open a README or a folder of notes and follow headings, relative links and images.
- Edit Markdown alongside a preview. Save directly where the browser grants write access, or download a copy.
- Read syntax-highlighted code, Mermaid diagrams, math, tables and task lists.
- Convert an article or selection to Markdown. Copy for AI puts the text and source link on your clipboard.
- Preview formatted Markdown on Google Translate.

## Build from source

Use Node.js 24, npm, a POSIX shell, zip and unzip on macOS or Linux. Run these commands from the repository root.

```sh
npm ci
npm test
```

The first command installs pinned build dependencies. The second compiles the clipping module, validates the manifest, assets and translations, builds both targets and compares their extracted files. No website checkout, API keys or store accounts are required.

| Target | Load locally | Unsigned ZIP under extension/dist |
| --- | --- | --- |
| Chrome, Edge, Opera | Enable developer mode in the extensions manager and load the unpacked extension/dist/chromium folder. | markdown-viewer-VERSION.zip |
| Firefox 140+ | In about:debugging, choose This Firefox, then Load Temporary Add-on and select extension/dist/firefox/manifest.json. | markdown-viewer-firefox-VERSION.zip |

After editing the source, run `npm run build` and reload the extension. Changes made inside extension/dist are overwritten. Use a separate development profile and disposable documents when testing.

## Permissions and privacy

Markdown rendering and page conversion run locally. The active tab, scripting and context menu permissions support actions you choose on a page. Optional site access enables imports and site-specific previews. Local file access depends on browser settings. Storage keeps preferences and temporary reader state.

Opening a URL or displaying external images can contact the original host. Google Translate handles translation on its own site. Copying text for AI does not submit it to an AI service.

## Development

- `extension/` contains the reader, popup, rendering code, translations and packaging scripts.
- `lib/extension-clip.ts` is the entry point for the web clipping bundle.
- `extension/vendor/` contains prebuilt libraries and license notices.
- `build.mjs` and `test.mjs` build and compare both packages.

GitHub Actions runs the build checks on pull requests and pushes to main. Manual runs also retain the two unsigned packages for seven days. Store publication is separate.

For bug reports and feature requests, use [GitHub Issues](https://github.com/MarkdownViewerOrg/markdown-viewer-browser/issues). For security concerns, follow the [private reporting instructions](SECURITY.md).

## License

Markdown Viewer for browsers is released under the [MIT License](LICENSE). See [third-party notices](NOTICE.md) for bundled dependencies. This repository covers the browser extension only.
