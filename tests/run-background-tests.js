/* Behaviour tests for shared.js + background.js, run in a plain page with a
 * stubbed chrome.* API. Results are written into #results. */
(() => {
  'use strict';
  const results = [];
  const assert = (name, cond) => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}`);
  const tick = () => new Promise((r) => setTimeout(r, 0));
  async function waitFor(cond, ms = 2000) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (cond()) return true;
      await tick();
    }
    return cond();
  }

  const S = window.FlatexPdfShared;
  const stub = window.__stub; // installed by the harness page before background.js

  (async () => {
    /* ---- shared.js unit tests ---- */
    assert('typeof shared', typeof S === 'object' && S !== null);
    if (S) {
      assert('pdf on konto host', S.isPdfUrl('https://konto.flatex.at/a/doc.pdf?x=1'));
      assert('pdf on flatex subdomain', S.isPdfUrl('https://www.flatex.de/download/doc.PDF'));
      assert('pdf via type=pdf', S.isPdfUrl('https://konto.flatex.de/next/action.do?type=pdf&id=3'));
      assert('pdf via /pdf/ path', S.isPdfUrl('https://konto.flatex.at/pdf/123'));
      assert('reject suffix spoof', !S.isPdfUrl('https://konto.flatex.at.evil.example/doc.pdf'));
      assert('reject query spoof', !S.isPdfUrl('https://evil.example/?https://konto.flatex.at/doc.pdf'));
      assert('reject credential trick', !S.isPdfUrl('https://konto.flatex.at@evil.example/doc.pdf'));
      assert('reject http', !S.isPdfUrl('http://konto.flatex.at/doc.pdf'));
      assert('reject non-pdf', !S.isPdfUrl('https://konto.flatex.at/overviewFormAction.do'));
      assert('reject lookalike host', !S.isPdfUrl('https://evilflatex.at/doc.pdf'));

      assert('startable konto', S.isStartableUrl('https://konto.flatex.de/next-desktop.de/overviewFormAction.do'));
      assert('not startable evil', !S.isStartableUrl('https://konto.flatex.de.evil.example/overviewFormAction.do'));
      assert('overview detected', S.isOverviewUrl('https://konto.flatex.at/next-desktop.at/overviewFormAction.do'));

      const traversal = S.sanitizeFilename('https://konto.flatex.at/a/%2e%2e%2f%2e%2e%2fetc/passwd.pdf?token=secret');
      assert('filename has no separators', !/[\\/]/.test(traversal) && traversal.endsWith('.pdf'));
      assert('filename token stripped', !traversal.includes('secret'));
      assert(
        'normal filename kept',
        S.sanitizeFilename('https://konto.flatex.at/docs/My%20Statement%202024.pdf') === 'My_Statement_2024.pdf'
      );
      assert(
        'fallback filename',
        S.sanitizeFilename('https://konto.flatex.at/action.do?type=pdf', 7) === 'flatex-document-7.pdf'
      );
      assert(
        'download path uses Flatex subfolder',
        S.buildDownloadFilename('https://konto.flatex.at/docs/My%20Statement%202024.pdf', 1) ===
          'Flatex/My_Statement_2024.pdf'
      );
      assert(
        'download fallback path uses Flatex subfolder',
        S.buildDownloadFilename('https://konto.flatex.at/action.do?type=pdf', 7) ===
          'Flatex/flatex-document-7.pdf'
      );
      assert(
        'download path blocks traversal',
        S.buildDownloadFilename('https://konto.flatex.at/%2e%2e%2f%2e%2e%2fevil.pdf', 1).startsWith('Flatex/') &&
          !S.buildDownloadFilename('https://konto.flatex.at/%2e%2e%2f%2e%2e%2fevil.pdf', 1).includes('..')
      );

      assert('hash is deterministic', S.hashString('https://konto.flatex.at/a.pdf?x=1') === S.hashString('https://konto.flatex.at/a.pdf?x=1'));
      assert('hash differs per URL', S.hashString('https://konto.flatex.at/a.pdf') !== S.hashString('https://konto.flatex.at/b.pdf'));
      assert('hash contains no URL text', !S.hashString('https://konto.flatex.at/secret-name.pdf').includes('secret'));
      assert('valid progress message', S.validateMessage({ type: 'run_progress', processed: 1, total: 2 })?.type === 'run_progress');
      assert('reject unknown type', S.validateMessage({ type: 'eval', text: 'x' }) === null);
      assert('reject string counter', S.validateMessage({ type: 'run_progress', processed: '1' }) === null);
      assert('reject free-text field', S.validateMessage({ type: 'notify', text: 'hi' }) === null);
      assert('prepare needs tabId', S.validateMessage({ type: 'prepare_run' }) === null);
      assert(
        'failure code allow-listed',
        S.validateMessage({ type: 'run_failed', code: 'no_documents' }).code === 'no_documents' &&
          S.validateMessage({ type: 'run_failed', code: '<script>' }).code === 'error'
      );
    }

    /* ---- background.js integration tests ---- */
    const listeners = stub.listeners;
    assert('onMessage registered', typeof listeners.onMessage === 'function');
    assert('onBeforeNavigate registered', typeof listeners.onBeforeNavigate === 'function');
    assert('onCreatedNavigationTarget registered', typeof listeners.onCreatedNavigationTarget === 'function');

    const popupSender = { id: stub.id, url: 'moz-extension://test/popup.html' };
    const contentSender = (tabId) => ({ id: stub.id, tab: { id: tabId } });

    let prepareResponse = null;
    listeners.onMessage({ type: 'prepare_run', tabId: 7 }, popupSender, (r) => { prepareResponse = r; });
    assert('prepare_run accepted', await waitFor(() => prepareResponse && prepareResponse.ok === true));
    assert('run bound to tab 7', stub.store[S.STORAGE_KEY]?.overviewTabId === 7);

    // Spoofed sender (different extension id) must be ignored.
    listeners.onMessage({ type: 'prepare_run', tabId: 8 }, { id: 'evil-extension', url: 'moz-extension://evil/popup.html' }, () => {});
    await tick(); await tick();
    assert('spoofed sender ignored', stub.store[S.STORAGE_KEY].overviewTabId === 7);

    // Content message from the wrong tab must be ignored.
    listeners.onMessage({ type: 'run_finished', processed: 5, total: 5 }, contentSender(999), () => {});
    await tick(); await tick();
    assert('wrong-tab finish ignored', stub.store[S.STORAGE_KEY].active === true);

    listeners.onMessage({ type: 'run_started' }, contentSender(7), () => {});
    assert('run_started accepted', await waitFor(() => stub.store[S.STORAGE_KEY].active === true));

    // Only tabs opened from tab 7 become managed.
    listeners.onCreatedNavigationTarget({ tabId: 99, sourceTabId: 7 });
    listeners.onCreatedNavigationTarget({ tabId: 100, sourceTabId: 8 });
    await tick(); await tick();
    assert('tab from overview tracked', String(99) in (stub.store[S.STORAGE_KEY].managedTabs || {}));
    assert('foreign tab not tracked', !(String(100) in (stub.store[S.STORAGE_KEY].managedTabs || {})));

    // PDF navigation in a managed tab -> exactly one download, tab closed.
    const pdfUrl = 'https://konto.flatex.at/documents/statement.pdf?session=SECRET';
    listeners.onBeforeNavigate({ tabId: 99, frameId: 0, url: pdfUrl });
    assert('pdf downloaded once', await waitFor(() => stub.downloads.length === 1));
    listeners.onBeforeNavigate({ tabId: 99, frameId: 0, url: pdfUrl }); // duplicate event
    listeners.onBeforeNavigate({ tabId: 100, frameId: 0, url: pdfUrl }); // unmanaged tab
    listeners.onBeforeNavigate({ tabId: 99, frameId: 1, url: pdfUrl }); // subframe
    await tick(); await tick(); await tick();
    assert('no duplicate/foreign downloads', stub.downloads.length === 1);
    assert('download filename sanitised', stub.downloads[0].filename === 'Flatex/statement.pdf');
    assert('download overwrites existing file', stub.downloads[0].conflictAction === 'overwrite');
    assert('tab closed after download', stub.removedTabs.includes(99));
    assert('downloaded counter', stub.store[S.STORAGE_KEY].downloaded === 1);
    assert(
      'no raw URL persisted in storage',
      !JSON.stringify(stub.store).includes('SECRET') && !JSON.stringify(stub.store).includes('statement.pdf')
    );

    // PDF without a .pdf path gets sequential fallback inside Flatex/.
    listeners.onCreatedNavigationTarget({ tabId: 102, sourceTabId: 7 });
    await tick();
    listeners.onBeforeNavigate({ tabId: 102, frameId: 0, url: 'https://konto.flatex.at/next/action.do?type=pdf&id=2' });
    assert('fallback pdf downloaded', await waitFor(() => stub.downloads.length === 2));
    assert('fallback pdf in Flatex subfolder', stub.downloads[1].filename === 'Flatex/flatex-document-2.pdf');

    // Evil PDF URL in a managed tab must never be downloaded.
    listeners.onCreatedNavigationTarget({ tabId: 101, sourceTabId: 7 });
    await tick();
    listeners.onBeforeNavigate({ tabId: 101, frameId: 0, url: 'https://konto.flatex.at.evil.example/x.pdf' });
    await tick(); await tick();
    assert('evil pdf host blocked', stub.downloads.length === 2);

    // Proper finish from tab 7 updates badge/state.
    listeners.onMessage({ type: 'run_finished', processed: 1, total: 1 }, contentSender(7), () => {});
    assert('finish recorded', await waitFor(() => stub.store[S.STORAGE_KEY].active === false && stub.store[S.STORAGE_KEY].lastCode === null));

    // run_aborted from a content tab must be ignored; from popup it clears state.
    listeners.onMessage({ type: 'prepare_run', tabId: 7 }, popupSender, () => {});
    await waitFor(() => stub.store[S.STORAGE_KEY].active === true);
    listeners.onMessage({ type: 'run_aborted' }, contentSender(7), () => {});
    await tick(); await tick();
    assert('content run_aborted ignored', stub.store[S.STORAGE_KEY].active === true);
    listeners.onMessage({ type: 'run_aborted' }, popupSender, () => {});
    assert('popup run_aborted clears run', await waitFor(() => stub.store[S.STORAGE_KEY].active === false && stub.store[S.STORAGE_KEY].overviewTabId === null));

    const failed = results.filter((r) => r.startsWith('FAIL'));
    document.getElementById('results').textContent =
      (failed.length === 0 ? `RESULT PASS ${results.length}/${results.length}` : `RESULT FAIL ${results.length - failed.length}/${results.length}`) +
      '\n' + results.join('\n');
  })().catch((e) => {
    document.getElementById('results').textContent = `RESULT ERROR ${e && e.message}`;
  });
})();
