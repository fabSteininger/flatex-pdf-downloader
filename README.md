# Flatex PDF Clicker — Firefox Add-on

[Flatex PDF Clicker on Firefox Browser Add-ons](https://addons.mozilla.org/de/firefox/addon/flatex-pdf-downloader/)

**Download all open entries in your Flatex Mailbox (Postfach) in one batch.**

## Just three steps

1. **Install** the add-on.
2. **Log in** at [flatex.at](https://konto.flatex.at) or [flatex.de](https://konto.flatex.de) and open your **Mailbox (Postfach)**.
3. Click the extension button and press **“Download all documents”**.

That’s all. **No other settings are needed** — you do not have to change any
pop-up or PDF settings in Firefox or in Flatex. PDFs that Flatex would
normally open in the browser viewer are saved straight to your
`Downloads/Flatex/` folder instead, and the temporary viewer tabs are closed
automatically.

## How it works

- The extension clicks each document entry in your Postfach one after another
  and shows a progress overlay on the page (with a Cancel button).
- Flatex generates each PDF in a temporary tab. The extension recognises
  those tabs — only tabs opened directly from your Postfach tab — saves the
  PDF to `Downloads/Flatex/` (overwriting existing files with the same name)
  and closes the temporary tab.
- When everything is done, the overlay confirms it and the toolbar icon
  shows how many documents were downloaded.

## Privacy & security

- **No data collection.** The add-on declares
  `data_collection_permissions: ["none"]`, contains no remote code, no
  analytics and no network requests of its own. It never stores credentials,
  document names or URLs (URLs can contain session parameters and are never
  logged either).
- The only thing stored locally (`storage.local`) is run bookkeeping needed
  across Manifest V3 background-page sleeps: the overview tab id, the ids of
  temporary tabs opened from it, timestamps and counters. It is cleared at
  the latest 15 minutes after a run starts.
- Page and navigation checks are strict: hosts are matched on the *parsed*
  hostname (`konto.flatex.at` / `konto.flatex.de`, or another genuine
  `*.flatex.at` / `*.flatex.de` host for the PDF itself) over HTTPS without
  embedded credentials — an address such as
  `https://konto.flatex.at@evil.example/…` or
  `https://evil.example/?https://konto.flatex.at/…pdf` can never pass.
- Messages between the popup, content script and background page are
  validated (type allow-list, bounded counters, enumerated error codes) and
  bound to the exact tab the run was started from, so a stray page or tab
  cannot trigger downloads.

### Permissions (and why each is needed)

| Permission | Needed for |
| --- | --- |
| `activeTab` + `scripting` | Run the clicker on the Postfach tab you just clicked. No access to other tabs. |
| `host_permissions: konto.flatex.at / konto.flatex.de` | Work on exactly those two sites and nowhere else. |
| `downloads` | Save the generated PDFs to `Downloads/Flatex/`. |
| `webNavigation` | Notice the temporary tabs opened from your Postfach tab and when they navigate to a PDF. |
| `storage` | Keep the short-lived run state described above. Tab ids + counters only. |

The previous version also requested `tabs` and `notifications`; both were
removed. The popup/overlay replace notifications, and no code needs the
URLs or titles of unrelated tabs.

## Troubleshooting

- **“No documents found here”** — you are not on the Postfach / document
  archive page. Open it and start the extension again.
- **A document does not download** — keep the Postfach tab in the foreground
  and stay logged in during the run. If Firefox blocks a pop-up for
  `konto.flatex.at` / `konto.flatex.de`, allow pop-ups for that site once
  (Firefox address bar → site permissions) and re-run; files with the same
  name in `Downloads/Flatex/` are overwritten cleanly instead of creating
  duplicates.
- **Flatex changed its page layout** — the archive rows are found via the
  `DocumentArchiveListEntryWidgetEntryRow` CSS class. If Flatex renames it,
  the overlay reports “no documents found” instead of clicking anything
  else.

## Development

- Target: Firefox, Manifest V3 (`background.scripts` event page, as
  supported by Firefox), minimum Firefox 115.
- Load temporarily: open `about:debugging#/runtime/this-firefox`, click
  “Load Temporary Add-on…” and select `manifest.json`.
- Regenerate icons: `python3 scripts/make_icons.py` (requires Pillow).
- Static checks: `python3 tests/check.py`
- Behaviour tests (shared helpers + background logic, headless Firefox):
  `firefox --headless --dump-dom tests/test-background.html` and
  `firefox --headless --dump-dom tests/test-content.html`
- Build an upload zip: `python3 scripts/package.py`

Layout: `shared.js` (pure validation helpers, used everywhere),
`background.js` (run state, tab tracking, downloads), `popup.*` (toolbar
popup), `content.js` (click loop + shadow-DOM progress overlay),
`_locales/en|de` (UI strings).
