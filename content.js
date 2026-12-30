/* Content script: inserted into the active Flatex tab on user request.
 *
 * - Builds the progress UI inside a Shadow DOM with DOM APIs only
 *   (createElement/textContent; no innerHTML with interpolated strings), so
 *   page CSS cannot break the overlay and the page cannot inject markup
 *   into it.
 * - Sends only typed, counter-only messages to the background page and
 *   never includes document names, URLs (which may carry session data) or
 *   page content.
 */
(() => {
  'use strict';

  const S = globalThis.FlatexPdfShared;
  if (!S || document.getElementById('flatex-clicker-host')) {
    return;
  }

  const api = globalThis.browser || globalThis.chrome;
  const PROMISE_API = typeof globalThis.browser !== 'undefined';
  const delayOverride = globalThis.__FLATEX_CLICK_DELAY_MS__;
  const CLICK_DELAY_MS =
    Number.isInteger(delayOverride) && delayOverride >= 0 ? delayOverride : S.CLICK_DELAY_MS;

  function i18n(key, fallback, replacements) {
    try {
      const text = api.i18n && api.i18n.getMessage(key, replacements);
      return text || fallback;
    } catch {
      return fallback;
    }
  }

  function send(message) {
    try {
      if (PROMISE_API) {
        const result = api.runtime.sendMessage(message);
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } else {
        api.runtime.sendMessage(message, () => void api.runtime.lastError);
      }
    } catch {
      /* Background unavailable (e.g. extension reloaded): UI still works. */
    }
  }

  function el(tag, styles, text) {
    const node = document.createElement(tag);
    if (styles) Object.assign(node.style, styles);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const rows = Array.from(document.querySelectorAll('.DocumentArchiveListEntryWidgetEntryRow'));

  /* ---------- Overlay ---------- */
  const host = document.createElement('div');
  host.id = 'flatex-clicker-host';
  Object.assign(host.style, {
    position: 'fixed',
    top: '16px',
    right: '16px',
    width: 'min(340px, calc(100vw - 32px))',
    zIndex: '2147483647'
  });
  const shadow = host.attachShadow({ mode: 'open' });

  /* Only static CSS lives here (spinner keyframes); all layout is set via
   * CSSOM below. No interpolated data ever enters this stylesheet. */
  const keyframes = document.createElement('style');
  keyframes.textContent =
    '@keyframes flatex-clicker-spin{to{transform:rotate(360deg)}}' +
    '@media (prefers-reduced-motion: reduce){*{animation:none!important;transition:none!important}}';
  shadow.appendChild(keyframes);

  const card = el('div', {
    background: '#232326',
    color: '#f5f5f4',
    borderRadius: '14px',
    padding: '18px',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    boxShadow: '0 12px 32px rgba(0,0,0,.45)',
    border: '1px solid rgba(255,255,255,.12)'
  });
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');
  card.tabIndex = -1;

  const header = el('div', { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' });
  const spinner = el('div', {
    width: '18px',
    height: '18px',
    flex: '0 0 auto',
    borderRadius: '50%',
    border: '3px solid rgba(255,255,255,.25)',
    borderTopColor: '#f47323',
    animation: 'flatex-clicker-spin .9s linear infinite'
  });
  const title = el('h2', {
    margin: '0',
    fontSize: '16px',
    fontWeight: '650',
    lineHeight: '1.25',
    color: '#ffffff'
  }, i18n('overlayTitle', 'Flatex PDF Clicker'));
  header.append(spinner, title);

  const statusText = el('div', {
    fontSize: '14px',
    lineHeight: '1.45',
    marginBottom: '12px',
    color: '#e7e5e4',
    minHeight: '20px'
  }, i18n('overlayInitialising', 'Starting…'));

  const track = el('div', {
    width: '100%',
    height: '10px',
    borderRadius: '999px',
    background: 'rgba(255,255,255,.14)',
    overflow: 'hidden',
    marginBottom: '14px'
  });
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', '0');
  const bar = el('div', {
    width: '0%',
    height: '100%',
    borderRadius: '999px',
    background: '#f47323',
    transition: 'width .3s ease'
  });
  track.appendChild(bar);

  const hint = el('div', {
    fontSize: '12.5px',
    lineHeight: '1.45',
    color: '#a8a29e',
    display: 'none',
    marginBottom: '14px'
  }, i18n('overlayHint', 'Keep this tab open. Your PDFs are saved to your Downloads/Flatex folder.'));

  const buttons = el('div', { display: 'flex', gap: '10px' });
  const buttonBase = {
    flex: '1',
    padding: '10px 14px',
    borderRadius: '9px',
    border: '1px solid transparent',
    fontSize: '14px',
    fontWeight: '600',
    cursor: 'pointer',
    fontFamily: 'inherit'
  };
  const cancelBtn = el('button', {
    ...buttonBase,
    background: 'transparent',
    color: '#fca5a5',
    borderColor: 'rgba(252,165,165,.45)'
  }, i18n('overlayCancel', 'Cancel'));
  cancelBtn.type = 'button';
  const closeBtn = el('button', {
    ...buttonBase,
    background: '#f47323',
    color: '#ffffff',
    display: 'none'
  }, i18n('overlayClose', 'Close'));
  closeBtn.type = 'button';
  buttons.append(cancelBtn, closeBtn);

  card.append(header, statusText, track, hint, buttons);
  shadow.appendChild(card);
  document.body.appendChild(host);

  let cancelled = false;
  let finished = false;

  function setProgress(processed, total, label) {
    const pct = total > 0 ? Math.round((processed / total) * 100) : 0;
    bar.style.width = `${pct}%`;
    track.setAttribute('aria-valuenow', String(pct));
    if (label) statusText.textContent = label;
  }

  function showDone(ok, label, barColor) {
    finished = true;
    spinner.style.display = 'none';
    cancelBtn.style.display = 'none';
    closeBtn.style.display = '';
    bar.style.background = barColor;
    statusText.textContent = label;
    hint.style.display = 'none';
    closeBtn.focus({ preventScroll: true });
  }

  function removeOverlay() {
    document.removeEventListener('keydown', onKeyDown, true);
    host.remove();
  }
  closeBtn.addEventListener('click', removeOverlay);
  cancelBtn.addEventListener('click', () => {
    cancelled = true;
  });
  function onKeyDown(event) {
    if (event.key === 'Escape') {
      if (finished) removeOverlay();
      else cancelled = true;
    }
  }
  document.addEventListener('keydown', onKeyDown, true);

  function sleepCancellable(ms) {
    return new Promise((resolve) => {
      const step = 100;
      let elapsed = 0;
      const tick = () => {
        if (cancelled || elapsed >= ms) {
          resolve();
          return;
        }
        const wait = Math.min(step, ms - elapsed);
        elapsed += wait;
        setTimeout(tick, wait);
      };
      tick();
    });
  }

  /* ---------- Run ---------- */
  (async () => {
    if (rows.length === 0) {
      showDone(
        false,
        i18n(
          'overlayNoDocuments',
          'No documents found here. Please open your Mailbox (Postfach) / document archive, then start the extension again.'
        ),
        '#dc2626'
      );
      send({ type: 'run_failed', code: 'no_documents', total: 0, processed: 0, failed: 0 });
      return;
    }

    hint.style.display = '';
    send({ type: 'run_started' });
    card.focus({ preventScroll: true });

    const total = rows.length;
    let processed = 0;
    let failed = 0;

    for (const row of rows) {
      if (cancelled) break;
      try {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await sleepCancellable(Math.min(300, CLICK_DELAY_MS));
        if (cancelled) break;
        if (typeof row.click !== 'function') throw new TypeError('not clickable');
        row.click();
      } catch {
        failed += 1;
      }
      processed += 1;
      setProgress(
        processed,
        total,
        i18n('overlayProcessing', `Processing ${processed} of ${total} documents…`, [
          String(processed),
          String(total)
        ])
      );
      send({ type: 'run_progress', processed, total, failed });
      await sleepCancellable(CLICK_DELAY_MS);
    }

    if (cancelled) {
      send({ type: 'run_cancelled', processed, total, failed });
      showDone(
        false,
        i18n(
          'overlayCancelledCount',
          `Cancelled — ${processed} of ${total} documents were started.`,
          [String(processed), String(total)]
        ),
        '#d97706'
      );
      return;
    }

    send({ type: 'run_finished', processed, total, failed });
    setProgress(processed, total);
    showDone(
      true,
      failed > 0
        ? i18n('overlayFinishedWithErrors', `Done. ${processed} documents started, ${failed} could not be opened.`, [String(processed), String(failed)])
        : i18n('overlayFinished', `Done! All ${total} documents have been downloaded.`, [String(total)]),
      failed > 0 ? '#d97706' : '#16a34a'
    );
  })();
})();
