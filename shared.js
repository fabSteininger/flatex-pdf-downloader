/* Shared constants and pure helpers.
 *
 * Loaded by the background page, the popup and (via scripting.executeScript)
 * the content script. It must stay free of DOM / extension-API calls so it can
 * be unit-tested in a plain web page. Everything here is defensive: inputs
 * come from tabs, navigations and messages, i.e. from potentially hostile
 * sources, and are therefore never trusted.
 */
globalThis.FlatexPdfShared = (() => {
  'use strict';

  const OVERVIEW_HOSTS = new Set(['konto.flatex.at', 'konto.flatex.de']);
  const DOWNLOAD_SUBFOLDER = 'Flatex';

  const STORAGE_KEY = 'flatexPdfClickerRun.v1';
  const RUN_TTL_MS = 15 * 60 * 1000;
  const MANAGED_TAB_TTL_MS = 5 * 60 * 1000;
  const MAX_MANAGED_TABS = 100;
  const MAX_HANDLED_DOWNLOADS = 1000;
  const CLICK_DELAY_MS = 1500;
  const LAST_RUN_DISPLAY_MS = 24 * 60 * 60 * 1000;

  const MESSAGE_TYPES = new Set([
    'prepare_run',
    'run_started',
    'run_progress',
    'run_finished',
    'run_failed',
    'run_cancelled',
    'run_aborted'
  ]);

  const FAILURE_CODES = new Set(['no_documents', 'execution_failed', 'error']);

  /* Parse a URL strictly. Only credential-free https: URLs are accepted, so
   * tricks like https://konto.flatex.at@evil.example/ can never pass. */
  function parseHttpsUrl(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > 8192) {
      return null;
    }
    let url;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || url.username || url.password) {
      return null;
    }
    return url;
  }

  function isFlatexHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    return (
      host === 'flatex.at' ||
      host === 'flatex.de' ||
      host.endsWith('.flatex.at') ||
      host.endsWith('.flatex.de')
    );
  }

  function isKontoHost(hostname) {
    return OVERVIEW_HOSTS.has(String(hostname || '').toLowerCase());
  }

  /* The popup may offer "Start" on any konto.flatex.* page; the content
   * script then verifies that a document archive is actually present. */
  function isStartableUrl(value) {
    const url = parseHttpsUrl(value);
    return Boolean(url && isKontoHost(url.hostname));
  }

  function decodedPathname(url) {
    try {
      return decodeURIComponent(url.pathname);
    } catch {
      return url.pathname;
    }
  }

  function isOverviewUrl(value) {
    const url = parseHttpsUrl(value);
    if (!url || !isKontoHost(url.hostname)) {
      return false;
    }
    const path = decodedPathname(url).toLowerCase();
    return path.includes('overviewformaction.do') || path.includes('documentarchive');
  }

  /* A URL is treated as a downloadable PDF only on a genuine flatex host
   * (parsed hostname, never a substring of the whole URL such as
   * "https://evil.example/?https://konto.flatex.at/...pdf") and only when the
   * *path* really looks like a PDF. */
  function isPdfUrl(value) {
    const url = parseHttpsUrl(value);
    if (!url || !isFlatexHost(url.hostname)) {
      return false;
    }
    const path = decodedPathname(url).toLowerCase();
    if (path.endsWith('.pdf')) {
      return true;
    }
    const type = url.searchParams.get('type');
    if (type && type.toLowerCase() === 'pdf') {
      return true;
    }
    return path.split('/').includes('pdf');
  }

  /* Return a safe download filename derived from the URL path, or null when
   * the path does not carry a usable .pdf basename (the browser then falls
   * back to the server-provided filename). Path separators, traversal
   * sequences and control characters are stripped. */
  function pdfBasename(value) {
    const url = parseHttpsUrl(value);
    if (!url) {
      return null;
    }
    const last = decodedPathname(url).split('/').filter(Boolean).pop() || '';
    if (!last.toLowerCase().endsWith('.pdf')) {
      return null;
    }
    let base = last
      .replace(/[\u0000-\u001f\u007f\\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, '_')
      .replace(/^\.+/, '');
    if (!base.toLowerCase().endsWith('.pdf') || base.length <= 4) {
      return null;
    }
    const stem = base.slice(0, -4).replace(/[-_.]+$/, '');
    if (!stem) {
      return null;
    }
    return `${stem.slice(0, 116)}.pdf`;
  }

  function fallbackFilename(index) {
    const n = Number.isInteger(index) && index > 0 && index <= 9999 ? index : 1;
    return `flatex-document-${n}.pdf`;
  }

  function sanitizeFilename(value, index) {
    return pdfBasename(value) || fallbackFilename(index);
  }

  /* Relative path inside the browser's Downloads folder. Firefox forbids
   * absolute paths and ".." segments here; the basename is already stripped
   * of separators and control characters. */
  function buildDownloadFilename(value, index) {
    return `${DOWNLOAD_SUBFOLDER}/${sanitizeFilename(value, index)}`;
  }

  /* Non-cryptographic FNV-1a digest used only to build dedupe keys, so raw
   * (potentially session-bearing) URLs never need to be persisted. Two
   * independent passes make collisions among a run's downloads negligible. */
  function hashString(value) {
    const text = String(value);
    const fnv = (seed) => {
      let hash = seed;
      for (let i = 0; i < text.length; i++) {
        hash ^= BigInt(text.charCodeAt(i) & 0xff);
        hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
        hash ^= BigInt((text.charCodeAt(i) >> 8) & 0xff);
        hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
      }
      return hash.toString(16).padStart(16, '0');
    };
    return fnv(0xcbf29ce484222325n) + fnv(0x84222325cbf29ce4n);
  }

  function validCount(value) {
    return Number.isInteger(value) && value >= 0 && value <= 100000;
  }

  /* Validate and normalise a runtime message. Returns null for anything
   * malformed. Free-form text is deliberately not accepted: messages carry
   * only a type, bounded counters and an enumerated failure code. */
  function validateMessage(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    if (typeof value.type !== 'string' || !MESSAGE_TYPES.has(value.type)) {
      return null;
    }
    const message = { type: value.type };
    for (const field of ['processed', 'total', 'failed']) {
      if (value[field] !== undefined) {
        if (!validCount(value[field])) {
          return null;
        }
        message[field] = value[field];
      }
    }
    if (value.type === 'prepare_run') {
      if (!Number.isInteger(value.tabId) || value.tabId <= 0) {
        return null;
      }
      message.tabId = value.tabId;
    }
    if (value.type === 'run_failed') {
      message.code = FAILURE_CODES.has(value.code) ? value.code : 'error';
    }
    return message;
  }

  return {
    OVERVIEW_HOSTS,
    DOWNLOAD_SUBFOLDER,
    STORAGE_KEY,
    RUN_TTL_MS,
    MANAGED_TAB_TTL_MS,
    MAX_MANAGED_TABS,
    MAX_HANDLED_DOWNLOADS,
    CLICK_DELAY_MS,
    LAST_RUN_DISPLAY_MS,
    parseHttpsUrl,
    isFlatexHost,
    isKontoHost,
    isStartableUrl,
    isOverviewUrl,
    isPdfUrl,
    pdfBasename,
    fallbackFilename,
    sanitizeFilename,
    buildDownloadFilename,
    hashString,
    validateMessage
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = globalThis.FlatexPdfShared;
}
