# Firefox Add-ons store listing (copy-paste)

> Usage: paste the English block into the listing for locale `en-US` and the
> German block for locale `de`. The first line is the short summary field.
> The “Notes for the reviewer” section goes into AMO’s reviewer-notes field,
> not the public description.

---

## English (en-US)

**Summary:**
Download all PDFs from your Flatex Postfach in one go. Log in, open your Postfach, click Start — done.

**Full description:**

Just three steps — nothing else to set up:

1. Install the extension.
2. Log in to flatex.at or flatex.de and open your Mailbox (Postfach).
3. Click the extension button and press “Download all documents”.

That’s it. No pop-up settings to change, no PDF settings in Firefox or Flatex to adjust. The extension clicks through all open documents in your Postfach, saves each PDF into your Downloads/Flatex folder (overwriting existing files with the same name) and closes the temporary tabs Flatex opens along the way. A small overlay on the page shows the progress, and you can cancel at any time.

Key features

• Downloads all open Postfach documents in one batch — no manual clicking through each one.
• Works even if Firefox is set to open PDFs in the viewer: they are saved directly and the viewer tab is closed.
• Supports Flatex Austria (konto.flatex.at) and Flatex Germany (konto.flatex.de).
• Progress overlay with counter and Cancel button; a badge on the toolbar icon shows the result afterwards.

Privacy

The extension does not collect, store or send any data. It contains no analytics and makes no network requests of its own, and it only ever runs on konto.flatex.at and konto.flatex.de — on the tab you start it from. Logins stay in your browser; the extension never sees your credentials or document contents.

Permissions explained

• Run on the active tab / access to konto.flatex.at and konto.flatex.de — so the extension can click through your Postfach on the page you started it from, and nowhere else.
• Downloads — to save the generated PDFs into your Downloads/Flatex folder.
• Browser activity during page navigation — to notice the temporary tabs Flatex opens from your Postfach tab and save their PDFs.
• Store data — short-lived, local bookkeeping only (which temporary tabs belong to a run, plus counters). It is deleted automatically after at most 15 minutes and never leaves your browser.

Troubleshooting

Keep the Postfach tab open and stay logged in while a run is in progress. If Firefox blocks a pop-up for konto.flatex.at / konto.flatex.de, allow pop-ups for that site once and start the run again.

---

## Deutsch (de)

**Zusammenfassung:**
Alle PDFs aus Ihrem flatex-Postfach auf einmal herunterladen. Einloggen, Postfach öffnen, Start klicken — fertig.

**Beschreibung:**

Nur drei Schritte — sonst ist nichts einzustellen:

1. Erweiterung installieren.
2. Bei flatex.at oder flatex.de einloggen und Ihr Postfach öffnen.
3. Auf die Schaltfläche der Erweiterung klicken und „Alle Dokumente herunterladen“ drücken.

Das ist alles. Keine Pop-up-Einstellungen ändern, keine PDF-Einstellungen in Firefox oder bei flatex anpassen. Die Erweiterung klickt alle offenen Dokumente in Ihrem Postfach der Reihe nach durch, speichert jedes PDF im Ordner Downloads/Flatex (vorhandene Dateien mit gleichem Namen werden überschrieben) und schließt die dabei von flatex geöffneten temporären Registerkarten. Ein kleines Overlay auf der Seite zeigt den Fortschritt an — und Sie können jederzeit abbrechen.

Hauptmerkmale

• Lädt alle offenen Postfach-Dokumente in einem Durchgang herunter — kein manuelles Öffnen jedes einzelnen Dokuments.
• Funktioniert auch, wenn Firefox PDFs im Betrachter öffnen soll: Sie werden direkt gespeichert und die Betrachter-Registerkarte geschlossen.
• Unterstützt flatex Österreich (konto.flatex.at) und flatex Deutschland (konto.flatex.de).
• Fortschritts-Overlay mit Zähler und Abbrechen-Schaltfläche; ein Badge am Symbol zeigt danach das Ergebnis.

Datenschutz

Die Erweiterung erhebt, speichert und sendet keine Daten. Sie enthält kein Tracking und stellt keine eigenen Netzwerkverbindungen her. Sie läuft ausschließlich auf konto.flatex.at und konto.flatex.de — und zwar nur auf der Registerkarte, von der Sie sie gestartet haben. Ihre Zugangsdaten bleiben in Ihrem Browser; die Erweiterung sieht weder Ihre Zugangsdaten noch den Inhalt Ihrer Dokumente.

Erklärung der Berechtigungen

• Auf der aktiven Registerkarte ausführen / Zugriff auf konto.flatex.at und konto.flatex.de — damit die Erweiterung Ihr Postfach auf der von Ihnen gestarteten Seite durchklicken kann, und sonst nirgendwo.
• Dateien herunterladen — um die erzeugten PDFs im Ordner Downloads/Flatex zu speichern.
• Auf Browseraktivität während Seitenwechseln zugreifen — um die von flatex aus Ihrem Postfach geöffneten temporären Registerkarten zu erkennen und deren PDFs zu speichern.
• Daten speichern — ausschließlich kurzlebige, lokale Verwaltung (welche temporären Registerkarten zu einem Lauf gehören, plus Zähler). Sie wird nach spätestens 15 Minuten automatisch gelöscht und verlässt niemals Ihren Browser.

Fehlerbehebung

Lassen Sie die Postfach-Registerkarte während eines Laufs geöffnet und bleiben Sie eingeloggt. Falls Firefox ein Pop-up für konto.flatex.at / konto.flatex.de blockiert, erlauben Sie Pop-ups für diese Seite einmalig und starten Sie den Lauf erneut.

---

## Notes for the reviewer (AMO field “Notes for Mozilla reviewers”, not public)

- Manifest V3 for Firefox; background is a `background.scripts` event page
  (Firefox’s supported MV3 background form). No remote code, no remote
  scripts. CSP for extension pages is explicitly `script-src 'self'`.
- Test account: none provided / not required. The extension does nothing
  unless the user clicks its toolbar button on a `konto.flatex.at` or
  `konto.flatex.de` tab (activeTab + scripting), then presses “Download all
  documents” in the popup.
- All page/URL validation is centralised in `shared.js`: parsed-hostname
  allow-listing (no substring matching), HTTPS-only, credential-free URLs,
  PDF detection on the parsed path/query, sanitised download filenames, and
  a validated, counter-only message schema between popup/content/background.
- `storage.local` holds only tab ids, timestamps and counters under the key
  `flatexPdfClickerRun.v1`; entries expire after at most 15 minutes. No
  URLs, titles, credentials or personal data are stored or logged.
- `data_collection_permissions.required: ["none"]` is declared because no
  data of any kind is collected or transmitted.
