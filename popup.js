/* Toolbar popup: checks the active tab, explains the (tiny) workflow and
 * starts the run on the exact tab the user is looking at. All validation of
 * the page URL is delegated to shared.js.
 */
(() => {
  'use strict';

  const S = globalThis.FlatexPdfShared;
  if (!S) {
    return;
  }

  const api = globalThis.browser || globalThis.chrome;
  const PROMISE_API = typeof globalThis.browser !== 'undefined';

  const els = {};
  let currentTabId = null;
  let starting = false;

  function t(key, fallback, replacements) {
    try {
      return api.i18n.getMessage(key, replacements) || fallback;
    } catch {
      return fallback;
    }
  }

  function callApi(invoke) {
    if (PROMISE_API) {
      return Promise.resolve().then(() => invoke());
    }
    return new Promise((resolve, reject) => {
      invoke((result) => {
        const err = api.runtime && api.runtime.lastError;
        if (err) reject(new Error(err.message || 'extension API error'));
        else resolve(result);
      });
    });
  }

  function sendMessage(message) {
    return callApi((cb) => api.runtime.sendMessage(message, cb));
  }

  function setStatus(kind, text) {
    els.statusText.textContent = text;
    els.statusDot.className = `dot dot-${kind}`;
  }

  function showError(text) {
    els.error.textContent = text;
    els.error.hidden = false;
  }

  function hideError() {
    els.error.hidden = true;
    els.error.textContent = '';
  }

  /* Pure decision about a tab, kept separate for testability. */
  function describeTab(tab) {
    if (!tab || typeof tab.url !== 'string' || !tab.url) {
      return { ready: false, host: null };
    }
    const url = S.parseHttpsUrl(tab.url);
    if (!url) {
      return { ready: false, host: null };
    }
    return { ready: S.isKontoHost(url.hostname), host: url.hostname };
  }

  async function loadLastRun() {
    try {
      const result = await callApi((cb) => api.storage.local.get(S.STORAGE_KEY, cb));
      const state = result ? result[S.STORAGE_KEY] : null;
      if (!state || !state.lastFinishedAt) return;
      if (Date.now() - state.lastFinishedAt > S.LAST_RUN_DISPLAY_MS) return;
      if (!Number.isInteger(state.total) || state.total <= 0) return;

      let text;
      if (state.lastCode === 'no_documents') {
        text = t('popupLastNoDocuments', 'Last run: no documents were found on that page.');
      } else if (state.lastCode === 'cancelled') {
        text = t(
          'popupLastCancelled',
          'Last run was cancelled.',
          [String(state.processed || 0), String(state.total)]
        );
      } else {
        text = t(
          'popupLastRun',
          'Last run: $1 documents downloaded.',
          [String(state.downloaded || state.processed || 0)]
        );
        /* getMessage already substituted $1$ placeholders; the literal
         * fallback above is only used when i18n is unavailable. */
        if (text.includes('$1')) {
          text = `Last run: ${state.downloaded || state.processed || 0} documents downloaded.`;
        }
      }
      els.lastRun.textContent = text;
      els.lastRun.hidden = false;
    } catch {
      /* Last-run info is optional decoration. */
    }
  }

  async function init() {
    els.statusText = document.getElementById('status-text');
    els.statusDot = document.getElementById('status-dot');
    els.startBtn = document.getElementById('start');
    els.error = document.getElementById('error');
    els.lastRun = document.getElementById('last-run');

    document.querySelectorAll('[data-i18n]').forEach((node) => {
      const key = node.getAttribute('data-i18n');
      const declared = node.textContent;
      const text = t(key, declared);
      if (text) node.textContent = text;
    });

    els.startBtn.addEventListener('click', onStart);

    loadLastRun();

    let tab = null;
    try {
      const tabs = await callApi((cb) => api.tabs.query({ active: true, currentWindow: true }, cb));
      tab = Array.isArray(tabs) ? tabs[0] : null;
    } catch {
      tab = null;
    }

    if (tab && Number.isInteger(tab.id)) {
      currentTabId = tab.id;
    }
    const page = describeTab(tab);

    if (page.ready) {
      setStatus(
        'ready',
        t('popupReady', 'Flatex Mailbox page detected — ready to start.', [page.host || ''])
      );
      if (!els.statusText.textContent.includes(page.host || '\0') && page.host) {
        setStatus('ready', `Flatex Mailbox page detected (${page.host}) — ready to start.`);
      }
      els.startBtn.disabled = false;
    } else {
      setStatus(
        'wrong',
        t(
          'popupWrongPage',
          'Open your Flatex Mailbox (Postfach) first, then click the extension again.'
        )
      );
      els.startBtn.disabled = true;
    }
  }

  async function onStart() {
    if (starting || currentTabId === null) {
      return;
    }
    starting = true;
    hideError();
    els.startBtn.disabled = true;
    els.startBtn.textContent = t('popupStarting', 'Starting…');

    try {
      const prepared = await sendMessage({ type: 'prepare_run', tabId: currentTabId });
      if (!prepared || !prepared.ok) {
        throw new Error('prepare failed');
      }
      await callApi((cb) =>
        api.scripting.executeScript(
          { target: { tabId: currentTabId }, files: ['shared.js', 'content.js'] },
          cb
        )
      );
    } catch {
      sendMessage({ type: 'run_aborted' }).catch(() => {});
      els.startBtn.disabled = false;
      els.startBtn.textContent = t('popupStart', 'Download all documents');
      showError(
        t(
          'popupExecuteFailed',
          'The extension could not run on this page. Please open your Flatex Mailbox (Postfach) tab and try again.'
        )
      );
      starting = false;
      return;
    }

    window.close();
  }

  globalThis.FlatexPopup = { describeTab };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
