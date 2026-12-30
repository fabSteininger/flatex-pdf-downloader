#!/usr/bin/env python3
"""Build the AMO upload zip (version taken from manifest.json).

Excludes VCS metadata, tests, store-listing copy and build scripts.
Run from the repository root:  python3 scripts/package.py
"""
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXCLUDE_DIRS = {".git", "tests", "scripts", "__pycache__"}
EXCLUDE_FILES = {"STORE_LISTING.md", ".gitignore"}


def main() -> None:
    version = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
    target = ROOT / f"flatex-pdf-clicker-{version}.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(ROOT.rglob("*")):
            rel = path.relative_to(ROOT)
            if any(part in EXCLUDE_DIRS for part in rel.parts):
                continue
            if path.name in EXCLUDE_FILES or path.suffix == ".zip":
                continue
            if path.is_file():
                zf.write(path, rel.as_posix())
    print(target)


if __name__ == "__main__":
    main()
