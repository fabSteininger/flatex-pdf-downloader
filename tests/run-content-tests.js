/* Behaviour tests for content.js + popup.js in a fixture page. */
(() => {
  'use strict';
  const results = [];
  const assert = (name, cond) => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  (async () => {
    const messages = window.__sentMessages || [];

    // Wait for the content script loop (fast delay installed by the harness).
    let status = '';
    for (let i = 0; i < 100; i++) {
      const host = document.getElementById('flatex-clicker-host');
      if (host && host.shadowRoot) {
        status = host.shadowRoot.querySelector('[role="status"]')?.textContent || '';
        if (/Done/.test(status)) break;
      }
      await sleep(50);
    }

    assert('overlay host created', Boolean(document.getElementById('flatex-clicker-host')));
    const host = document.getElementById('flatex-clicker-host');
    assert('overlay uses shadow DOM', Boolean(host && host.shadowRoot));
    assert('all fixture rows clicked', window.__clicked === 3);
    assert('run_started sent', messages.some((m) => m.type === 'run_started'));
    assert('progress sent per row', messages.filter((m) => m.type === 'run_progress').length === 3);
    assert(
      'run_finished sent with counters only',
      messages.some((m) => m.type === 'run_finished' && m.total === 3 && m.processed === 3)
    );
    assert('no URLs sent to background', messages.every((m) => !('url' in m) && !('text' in m)));
    assert('overlay reports completion', /Done/.test(status));

    // Popup helpers.
    const popup = window.FlatexPopup;
    assert('popup helper exposed', Boolean(popup));
    if (popup) {
      assert('popup ready on konto', popup.describeTab({ url: 'https://konto.flatex.de/x' }).ready === true);
      assert('popup rejects spoof', popup.describeTab({ url: 'https://konto.flatex.de.evil.example/x' }).ready === false);
      assert('popup rejects missing url', popup.describeTab({}).ready === false);
    }

    const failed = results.filter((r) => r.startsWith('FAIL'));
    document.getElementById('results').textContent =
      (failed.length === 0 ? `RESULT PASS ${results.length}/${results.length}` : `RESULT FAIL ${results.length - failed.length}/${results.length}`) +
      '\n' +
      results.join('\n');
  })().catch((e) => {
    document.getElementById('results').textContent = `RESULT ERROR ${e && e.message}`;
  });
})();
