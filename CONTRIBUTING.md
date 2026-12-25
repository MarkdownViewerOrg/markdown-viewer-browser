# Contributing to Markdown Viewer

Search [existing issues](https://github.com/MarkdownViewerOrg/markdown-viewer-browser/issues) before opening a report. Use a small, synthetic Markdown example. Send suspected vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Make a change

1. Fork the repository and create a branch from main.
2. Follow the [build instructions](README.md#build-from-source). Run npm ci, then npm test.
3. Edit the shared implementation where possible. Use the Firefox adapter for browser-specific behavior. Edit lib/extension-clip.ts or its imports for web clipping. The minified clip bundle is generated.
4. Rebuild and reload the unpacked extension in a development profile. Describe what you tested in the pull request.

## Review checklist

- Check local Markdown, relative links and images, diagrams, task lists, split editing and export.
- Verify that refusing optional permissions preserves document content. Explain changes to permissions, storage or network access.
- For translations, preserve message placeholders and check the affected UI. Keep the Norwegian nb and no catalogs in sync.
- Include upstream license notices for new dependencies. Exclude signing keys, generated packages and private screenshots.

By submitting original contributions you agree to license them under this project's [MIT License](LICENSE).
