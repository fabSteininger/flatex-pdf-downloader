#!/usr/bin/env python3
"""Generate the extension icons (icons/icon-{16,32,48,96,128}.png + icon.png).

Design: dark rounded tile (matching the previous icon's charcoal/orange
palette), a white document with a folded corner, and an orange download
badge with a white arrow. Drawn at 1024px and downscaled for clean edges.
Requires Pillow. Run from the repository root:  python3 scripts/make_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SIZE = 1024
ORANGE = (244, 115, 35, 255)
DARK = (43, 41, 42, 255)
WHITE = (255, 255, 255, 255)
GREY = (190, 187, 183, 255)
FOLD = (225, 222, 218, 255)


def draw_master() -> Image.Image:
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Tile
    d.rounded_rectangle([16, 16, SIZE - 16, SIZE - 16], radius=200, fill=DARK)

    # Document
    doc = [300, 176, 724, 852]
    d.rounded_rectangle(doc, radius=44, fill=WHITE)
    # Folded corner (top-right)
    fold = [(620, 176), (724, 280), (620, 280)]
    d.polygon(fold, fill=FOLD)
    d.line([(620, 176), (620, 280), (724, 280)], fill=(200, 196, 192, 255), width=10)

    # Text lines
    for y in (380, 470, 560):
        d.rounded_rectangle([372, y, 652, y + 44], radius=22, fill=GREY)

    # Download badge: orange circle, white down arrow
    cx, cy, r = 512, 712, 150
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=ORANGE)
    shaft_w = 44
    d.rectangle([cx - shaft_w, cy - 84, cx + shaft_w, cy + 30], fill=WHITE)
    arrow = [(cx - 96, cy + 6), (cx + 96, cy + 6), (cx, cy + 110)]
    d.polygon(arrow, fill=WHITE)
    return img


def main() -> None:
    master = draw_master()
    out_dir = ROOT / "icons"
    out_dir.mkdir(exist_ok=True)
    for size in (16, 32, 48, 96, 128):
        icon = master.resize((size, size), Image.LANCZOS)
        icon.save(out_dir / f"icon-{size}.png")
        if size == 48:
            icon.save(ROOT / "icon.png")  # legacy path referenced by older installs/docs
    print(f"icons written to {out_dir}")


if __name__ == "__main__":
    main()
