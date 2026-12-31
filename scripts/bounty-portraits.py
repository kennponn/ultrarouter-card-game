"""Refresh the bounty roster's 4 × 4 WebP sheets from the game card portraits."""
from pathlib import Path

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "bounty-day"
CELL = (160, 180)


def main():
    OUT.mkdir(exist_ok=True)
    # Stable numbered slots let new cards fall back to their original portrait
    # until both the sheets and the catalog range in bountyPortrait are updated.
    for first in range(1, 272, 16):
        sheet = Image.new("RGB", (4 * CELL[0], 4 * CELL[1]), "#e2f6ff")
        for number in range(first, min(first + 16, 272)):
            card = f"c{number:02}" if number <= 28 else f"xs{number:03}"
            with Image.open(ROOT / "content" / "cards" / card / "assets" / "portrait.webp") as image:
                face = ImageOps.fit(image.convert("RGB"), CELL, Image.Resampling.LANCZOS, centering=(0.5, 0.12))
            row, col = divmod(number - first, 4)
            sheet.paste(face, (col * CELL[0], row * CELL[1]))
        sheet.save(OUT / f"crew-{first // 16}.webp", quality=78, method=4)


if __name__ == "__main__":
    main()
