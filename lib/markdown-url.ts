export const MAX_MARKDOWN_URL_BYTES = 5 * 1024 * 1024;

const MARKDOWN_EXTENSION = /\.(?:md|markdown|mdown|mkd)$/i;

export const markdownImportErrorKeys: Partial<Record<number, string>> = {
  400: 'imports.invalid',
  413: 'imports.tooLarge',
  415: 'imports.wrongType',
  429: 'imports.busy',
};

/**
 * Turn common repository page links into their raw-file equivalent.
 * Other public http(s) URLs pass through unchanged.
 */
export function normalizeMarkdownUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('Enter a valid public URL.');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http(s) URLs are supported.');
  }
  if (url.username || url.password) {
    throw new Error('URLs containing credentials are not supported.');
  }

  if (url.hostname.toLowerCase() === 'github.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 5 && (parts[2] === 'blob' || parts[2] === 'raw')) {
      const [owner, repository, , revision, ...fileParts] = parts;
      return new URL(
        `https://raw.githubusercontent.com/${owner}/${repository}/${revision}/${fileParts.join('/')}`,
      );
    }
  }

  url.hash = '';
  return url;
}

export function markdownTitleFromUrl(raw: string, fallbackTitle = 'Imported Markdown'): string {
  let url: URL;
  try {
    url = normalizeMarkdownUrl(raw);
  } catch {
    return fallbackTitle;
  }

  const encodedName = url.pathname.split('/').filter(Boolean).pop() ?? '';
  let name = encodedName;
  try {
    name = decodeURIComponent(encodedName);
  } catch {
    // Keep the encoded path segment when it contains malformed escapes.
  }
  const title = name.replace(MARKDOWN_EXTENSION, '').trim();
  return title || fallbackTitle;
}

export function isBlockedRemoteHostname(hostname: string): boolean {
  let host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const mappedIpv4 = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedIpv4) host = mappedIpv4[1];
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  return (
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^0\./.test(host) ||
    (host.includes(':') && /^(?:fc|fd|fe[89ab])/i.test(host))
  );
}

export function looksLikeMarkdownResponse(
  contentType: string,
  pathname: string,
): boolean {
  if (/text\/html|application\/(?:xhtml\+xml|xml)/i.test(contentType)) {
    return false;
  }
  return (
    MARKDOWN_EXTENSION.test(pathname) ||
    /text\/(?:plain|markdown|x-markdown)/i.test(contentType) ||
    /application\/(?:markdown|x-markdown|octet-stream)/i.test(contentType)
  );
}
