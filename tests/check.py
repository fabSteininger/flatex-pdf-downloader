#!/usr/bin/env python3
"""Static checks: manifest least-privilege, locale completeness, no unsafe
patterns. Exits non-zero on the first failing group (all failures printed).
Run from repository root: python3 tests/check.py
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
failures = []


def check(cond, message):
    if not cond:
        failures.append(message)


manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))

check(manifest["manifest_version"] == 3, "manifest_version must be 3")
check(
    set(manifest["permissions"])
    == {"activeTab", "scripting", "downloads", "storage", "webNavigation"},
    f"unexpected API permissions: {manifest['permissions']}",
)
check("tabs" not in manifest["permissions"], "'tabs' permission must be removed")
check("notifications" not in manifest["permissions"], "'notifications' permission must be removed")
check(
    manifest["host_permissions"]
    == ["https://konto.flatex.at/*", "https://konto.flatex.de/*"],
    f"host_permissions must be exactly the two konto hosts: {manifest['host_permissions']}",
)
check(manifest["action"]["default_popup"] == "popup.html", "action popup missing")
check("browser_action" not in manifest, "MV2 browser_action still present")
check("persistent" not in json.dumps(manifest.get("background", {})), "persistent background in MV3")

for rel in ["popup.html", "popup.css", "popup.js", "shared.js", "content.js", "background.js"]:
    check((ROOT / rel).is_file(), f"missing file {rel}")
for size, rel in manifest["icons"].items():
    p = ROOT / rel
    check(p.is_file(), f"missing icon {rel}")
    if p.is_file():
        from PIL import Image

        w, h = Image.open(p).size
        check((w, h) == (int(size), int(size)), f"icon {rel} is {w}x{h}, expected {size}x{size}")

# Locales: identical key sets, manifest description within AMO's 132 chars.
locales = {}
html_keys = set()
for lang in ("en", "de"):
    data = json.loads((ROOT / "_locales" / lang / "messages.json").read_text(encoding="utf-8"))
    locales[lang] = data
    for key, entry in data.items():
        check(bool(entry.get("message")), f"[{lang}] message {key} has no text")
check(set(locales["en"]) == set(locales["de"]), "en/de locale key sets differ")
desc = locales["en"]["extensionDescription"]["message"]
check(len(desc) <= 132, f"en extensionDescription too long for AMO ({len(desc)} > 132)")

# Every __MSG_key__ in the manifest and data-i18n/getMessage key in code exists.
manifest_text = (ROOT / "manifest.json").read_text(encoding="utf-8")
for key in re.findall(r"__MSG_(\w+)__", manifest_text):
    check(key in locales["en"], f"manifest __MSG_{key}__ missing from en locale")
popup_html = (ROOT / "popup.html").read_text(encoding="utf-8")
for key in re.findall(r'data-i18n="(\w+)"', popup_html):
    check(key in locales["en"], f"popup.html data-i18n={key} missing from en locale")
for name in ("popup.js", "content.js"):
    for key in re.findall(r"(?:getMessage|i18n)\('(\w+)'", (ROOT / name).read_text(encoding="utf-8")):
        check(key in locales["en"], f"{name} uses i18n key {key} missing from en locale")

# Popup HTML must not use inline scripts/handlers (MV3 CSP).
check("<script>" not in popup_html and "onclick=" not in popup_html, "inline script/handler in popup.html")

# Forbidden patterns in shipped JS.
for name in ("shared.js", "background.js", "content.js", "popup.js"):
    raw = (ROOT / name).read_text(encoding="utf-8")
    # Strip block comments first: they contain (intentional) attack examples.
    text = re.sub(r"/\*.*?\*/", "", raw, flags=re.S)
    for pat, label in [
        (r"\.innerHTML\s*=", "innerHTML assignment"),
        (r"\bouterHTML\b", "outerHTML"),
        (r"\beval\s*\(", "eval()"),
        (r"document\.write", "document.write"),
        (r"tabs\.executeScript", "MV2 tabs.executeScript"),
        (r"includes\(['\"][^'\"]*flatex", "substring host matching (spoofable)"),
        (r"console\.\w+\([^)]*url", "logging a URL"),
        (r"https?://(?!konto\.flatex)", "remote URL reference"),
    ]:
        check(not re.search(pat, text), f"{name}: forbidden pattern: {label}")

# README must not claim the old prerequisites are required.
readme = (ROOT / "README.md").read_text(encoding="utf-8")
check("No other settings are needed" in readme, "README must state that no other settings are needed")

if failures:
    print("FAIL:")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print("OK: static checks passed")
