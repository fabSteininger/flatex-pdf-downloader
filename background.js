/* Background logic (MV3 event page).
 *
 * Security model:
 * - Least-privilege permissions only (see manifest.json). In particular there
 *   is no "tabs" permission: the URL/full tab objects of unrelated pages are
 *   never visible, and directories of tabs OpenedFrom anywhere are not chased.
 * - A "run" is bound to the exact overview tab the user started it from.
 *   Only tabs created *from that tab* (webNavigation
 *   onCreatedNavigationTarget, sourceTabId) are managed, and even then only
 *   genuine flatex https PDF navigations are downloaded.
 * - Runtime messages are accepted only from this extension (sender.id) and
 *   must pass shared.validateMessage(). The content script's tab is checked
 *   against the tab recorded by prepare_run.
 * - State lives in storage.local (only tab ids, timestamps and counters —
 *   never URLs, titles, credentials or document names) because MV3 event
 *   pages are unloaded after idle periods. It expires automatically.
 * - URLs are never logged (they may carry session parameters).
 */
(() => {
  'use strict';

  const S = globalThis.FlatexPdfShared;
  if (!S || typeof chrome === 'undefined') {
    return;
  }

  const api = globalThis.browser || globalThis.chrome;
  const actionApi = api.action || api.browserAction;
  const PROMISE_API = typeof globalThis.browser !== 'undefined';
  const BADGE_COLOR = '#f47323';

  /* Call an extension API that either returns a promise (browser.*) or
   * takes a callback (chrome.*). Callers pass `cb => api.foo(args, cb)`. */
  function callApi(invoke) {
    if (PROMISE_API) {
      return Promise.resolve().then(() => invoke());
    }
    return new Promise((resolve, reject) => {
      invoke((result) => {
        const err = api.runtime && api.runtime.lastError;
        if (err) {
          reject(new Error(err.message || 'extension API error'));
        } else {
          resolve(result);
        }
      });
    });
  }

  function defaultState() {
    return {
      version: 1,
      active: false,
      overviewTabId: null,
      startedAt: 0,
      expiresAt: 0,
      processed: 0,
      total: 0,
      downloaded: 0,
      downloadSeq: 0,
      failed: 0,
      managedTabs: {},
      handled: {},
      lastCode: null,
      lastFinishedAt: 0
    };
  }

  async function loadState() {
    let stored = null;
    try {
      const result = await callApi((cb) => api.storage.local.get(S.STORAGE_KEY, cb));
      stored = result ? result[S.STORAGE_KEY] : null;
    } catch {
      stored = null;
    }
    const state = { ...defaultState(), ...(stored && typeof stored === 'object' ? stored : {}) };
    if (!state.managedTabs || typeof state.managedTabs !== 'object') state.managedTabs = {};
    if (!state.handled || typeof state.handled !== 'object') state.handled = {};
    pruneState(state, Date.now());
    return state;
  }

  function pruneState(state, now) {
    for (const [tabId, addedAt] of Object.entries(state.managedTabs)) {
      if (!Number.isFinite(addedAt) || now - addedAt > S.MANAGED_TAB_TTL_MS) {
        delete state.managedTabs[tabId];
      }
    }
    const handledKeys = Object.keys(state.handled);
    if (handledKeys.length > S.MAX_HANDLED_DOWNLOADS) {
      for (const key of handledKeys.slice(0, handledKeys.length - S.MAX_HANDLED_DOWNLOADS)) {
        delete state.handled[key];
      }
    }
    if (state.expiresAt && now > state.expiresAt) {
      state.active = false;
      state.overviewTabId = null;
      state.managedTabs = {};
      state.handled = {};
    }
  }

  async function saveState(state) {
    await callApi((cb) => api.storage.local.set({ [S.STORAGE_KEY]: state }, cb));
  }

  /* Serialise read-modify-write cycles so concurrent navigations cannot
   * double-download the same PDF or clobber each other's counters. */
  let stateQueue = Promise.resolve();
  function withState(mutator) {
    const run = async () => {
      const state = await loadState();
      const result = await mutator(state);
      if (!result || result.save !== false) {
        await saveState(state);
      }
      return result || {};
    };
    const pending = stateQueue.then(run, run);
    stateQueue = pending.catch(() => {});
    return pending;
  }

  async function setBadge(text) {
    if (!actionApi || !actionApi.setBadgeText) {
      return;
    }
    try {
      await callApi((cb) => actionApi.setBadgeText({ text: String(text).slice(0, 4) }, cb));
      if (text && actionApi.setBadgeBackgroundColor) {
        await callApi((cb) => actionApi.setBadgeBackgroundColor({ color: BADGE_COLOR }, cb));
      }
    } catch {
      /* Badge is cosmetic; never let it break a download run. */
    }
  }

  function isTrustedSender(sender) {
    return Boolean(sender && sender.id && sender.id === api.runtime.id);
  }

  function senderTabId(sender) {
    return sender && sender.tab && Number.isInteger(sender.tab.id) ? sender.tab.id : null;
  }

  async function handlePrepare(message) {
    /* Opportunistic re-check: with activeTab granted by opening the popup,
     * tabs.get() may expose the URL. If it is visible and is not a flatex
     * page we refuse; if it is masked we rely on the popup's own check. */
    try {
      const tab = await callApi((cb) => api.tabs.get(message.tabId, cb));
      if (tab && typeof tab.url === 'string' && tab.url && !S.isStartableUrl(tab.url)) {
        return { ok: false, code: 'not_flatex' };
      }
    } catch {
      /* Tab may already be gone; the run_started check below will catch it. */
    }

    const now = Date.now();
    await withState((state) => {
      Object.assign(state, defaultState(), {
        active: true,
        overviewTabId: message.tabId,
        startedAt: now,
        expiresAt: now + S.RUN_TTL_MS
      });
      return { save: true };
    });
    await setBadge('');
    return { ok: true };
  }

  async function handleContentMessage(message, tabId) {
    const now = Date.now();
    if (message.type === 'run_aborted') {
      await withState((state) => {
        state.active = false;
        state.overviewTabId = null;
        state.managedTabs = {};
        state.handled = {};
        state.expiresAt = 0;
        return { save: true };
      });
      await setBadge('');
      return;
    }

    const result = await withState((state) => {
      const belongsToRun =
        state.overviewTabId === null || state.overviewTabId === tabId;
      if (!belongsToRun) {
        return { save: false, accepted: false };
      }
      if (state.overviewTabId === null) {
        state.overviewTabId = tabId;
        state.startedAt = now;
        state.expiresAt = now + S.RUN_TTL_MS;
      }
      if (message.type === 'run_started') {
        state.active = true;
        state.expiresAt = Math.max(state.expiresAt, now + S.RUN_TTL_MS);
      } else if (message.type === 'run_progress') {
        state.active = true;
        if (message.processed !== undefined) state.processed = message.processed;
        if (message.total !== undefined) state.total = message.total;
        if (message.failed !== undefined) state.failed = message.failed;
      } else if (message.type === 'run_finished') {
        state.active = false;
        state.lastCode = null;
        state.lastFinishedAt = now;
        if (message.processed !== undefined) state.processed = message.processed;
        if (message.total !== undefined) state.total = message.total;
        if (message.failed !== undefined) state.failed = message.failed;
        /* Managed tabs stay tracked until their expiry so PDFs generated
         * by the final clicks are still intercepted and closed. */
      } else if (message.type === 'run_failed') {
        state.active = false;
        state.lastCode = message.code || 'error';
        state.lastFinishedAt = now;
        if (message.total !== undefined) state.total = message.total;
      } else if (message.type === 'run_cancelled') {
        state.active = false;
        state.lastCode = 'cancelled';
        state.lastFinishedAt = now;
        if (message.processed !== undefined) state.processed = message.processed;
        if (message.total !== undefined) state.total = message.total;
        if (message.failed !== undefined) state.failed = message.failed;
        /* Stop tracking: tabs the user may still want to inspect are left
         * alone and no further tabs are managed. */
        state.managedTabs = {};
        state.expiresAt = now;
      }
      return { save: true, accepted: true, state: { ...state } };
    });

    if (!result.accepted) {
      return;
    }
    if (message.type === 'run_finished') {
      const count = result.state.downloaded || result.state.processed || 0;
      await setBadge(count > 0 ? String(count) : '');
    } else if (message.type === 'run_failed') {
      await setBadge('!');
    } else if (message.type === 'run_cancelled') {
      await setBadge('');
    }
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const valid = S.validateMessage(message);
    if (!valid || !isTrustedSender(sender)) {
      return false;
    }

    if (valid.type === 'prepare_run') {
      /* Only this extension's own popup (no tab) may prepare a run. */
      if (sender.tab) {
        sendResponse({ ok: false, code: 'error' });
        return false;
      }
      handlePrepare(valid).then(
        (response) => sendResponse(response),
        () => sendResponse({ ok: false, code: 'error' })
      );
      return true; // keep the message channel open for the async reply
    }

    if (valid.type === 'run_aborted') {
      /* Only this extension's own popup (no tab) may abort a prepared run. */
      if (sender.tab) {
        return false;
      }
      handleContentMessage(valid, null).catch(() => {});
      return false;
    }

    const tabId = senderTabId(sender);
    if (tabId === null) {
      return false;
    }
    handleContentMessage(valid, tabId).catch(() => {});
    return false;
  });

  /* Track only tabs opened directly from the recorded overview tab. This
   * replaces the former heuristic ("opener URL contains flatex.at"), which
   * any look-alike page could satisfy. */
  if (api.webNavigation && api.webNavigation.onCreatedNavigationTarget) {
    api.webNavigation.onCreatedNavigationTarget.addListener(async (details) => {
      if (!details || !Number.isInteger(details.tabId) || !Number.isInteger(details.sourceTabId)) {
        return;
      }
      const now = Date.now();
      await withState((state) => {
        if (
          !state.expiresAt ||
          now > state.expiresAt ||
          state.overviewTabId !== details.sourceTabId ||
          !state.managedTabs
        ) {
          return { save: false };
        }
        if (!(String(details.tabId) in state.managedTabs)) {
          if (Object.keys(state.managedTabs).length >= S.MAX_MANAGED_TABS) {
            return { save: false };
          }
          state.managedTabs[String(details.tabId)] = now;
        }
        return { save: true };
      }).catch(() => {});
    });
  }

  async function handlePdfNavigation(tabId, targetUrl) {
    /* Dedupe key contains only a digest of the URL — never the URL itself,
     * which may carry session parameters and must not be persisted. */
    const key = `${tabId}|${S.hashString(targetUrl)}`;
    const claim = await withState((state) => {
      if (!state.managedTabs || !(String(tabId) in state.managedTabs)) {
        return { save: false, claimed: false };
      }
      if (state.handled[key]) {
        return { save: false, claimed: false };
      }
      if (Object.keys(state.handled).length >= S.MAX_HANDLED_DOWNLOADS) {
        return { save: false, claimed: false };
      }
      /* Claim before downloading: onBeforeNavigate and onCommitted-style
       * follow-up events for the same navigation must not download twice. */
      state.handled[key] = Date.now();
      state.downloadSeq = (Number.isInteger(state.downloadSeq) ? state.downloadSeq : 0) + 1;
      return { save: true, claimed: true, seq: state.downloadSeq };
    }).catch(() => ({ claimed: false }));

    if (!claim || !claim.claimed) {
      return;
    }

    const options = {
      url: targetUrl,
      filename: S.buildDownloadFilename(targetUrl, claim.seq),
      conflictAction: 'overwrite',
      saveAs: false
    };

    try {
      await callApi((cb) => api.downloads.download(options, cb));
    } catch {
      await withState((state) => {
        state.failed += 1;
        /* Release the claim and keep the tab open so the user can still
         * open/save the document manually or retry by reloading. */
        delete state.handled[key];
        return { save: true };
      }).catch(() => {});
      console.error('Flatex PDF Clicker: a PDF download failed.');
      return;
    }

    await withState((state) => {
      state.downloaded += 1;
      delete state.managedTabs[String(tabId)];
      return { save: true };
    }).catch(() => {});

    try {
      await callApi((cb) => api.tabs.remove(tabId, cb));
    } catch {
      /* Tab already closed by the browser; onRemoved listener tidies up. */
    }
  }

  if (api.webNavigation && api.webNavigation.onBeforeNavigate) {
    api.webNavigation.onBeforeNavigate.addListener((details) => {
      if (!details || details.frameId !== 0 || !Number.isInteger(details.tabId)) {
        return;
      }
      if (!S.isPdfUrl(details.url)) {
        return;
      }
      handlePdfNavigation(details.tabId, details.url).catch(() => {});
    });
  }

  if (api.tabs && api.tabs.onRemoved) {
    api.tabs.onRemoved.addListener((tabId) => {
      withState((state) => {
        let changed = false;
        if (state.managedTabs && String(tabId) in state.managedTabs) {
          delete state.managedTabs[String(tabId)];
          changed = true;
        }
        const prefix = `${tabId}|`;
        for (const key of Object.keys(state.handled || {})) {
          if (key.startsWith(prefix)) {
            delete state.handled[key];
            changed = true;
          }
        }
        if (state.overviewTabId === tabId && state.active) {
          state.active = false;
          changed = true;
        }
        return { save: changed };
      }).catch(() => {});
    });
  }
})();
