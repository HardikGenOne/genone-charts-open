"""Makes the round-ready logos the website shows, from the originals in logos-source/.

To add or replace a logo, put a picture named like the stock's file (M_M.png for M&M) in logos-source/ and run:
    python3 scripts/make_logos.py && bun run build
A stock without a picture there shows its first letter. Most originals come from Financial Modeling Prep's public
company images, a few from the @extra-isin/logos package. Every one was checked by eye against the company's name.
"""
import json
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
SIZE = 128


def tile(im: Image.Image) -> Image.Image:
    im = im.convert("RGBA")
    w, h = im.size
    corners = [im.getpixel(p) for p in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
    if w == h and all(c[3] > 250 for c in corners):         # already a full square tile
        return im.convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
    middle = im.getpixel((w // 2, 1))
    if w == h and middle[3] > 250:                           # a round tile: carry its colour into the corners
        out = Image.new("RGB", im.size, middle[:3])
        out.paste(im, (0, 0), im)
        return out.resize((SIZE, SIZE), Image.LANCZOS)
    im = im.crop(im.getchannel("A").getbbox() or (0, 0, w, h))  # a loose logo: centre it on white, inside the circle
    w, h = im.size
    k = SIZE * 0.80 / (w * w + h * h) ** 0.5
    im = im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    out = Image.new("RGB", (SIZE, SIZE), "white")
    out.paste(im, ((SIZE - im.width) // 2, (SIZE - im.height) // 2), im)
    return out


stocks = json.loads((HERE / "data/v1/list.json").read_text())["stocks"]
target = HERE / "public/logos"
target.mkdir(parents=True, exist_ok=True)
have = {}
for s in stocks:
    source = HERE / "logos-source" / f"{s['file']}.png"
    if source.exists():
        tile(Image.open(source)).save(target / f"{s['file']}.webp", quality=88, method=6)
        have[s["symbol"]] = s["file"]
(HERE / "src/lib/logos.json").write_text(json.dumps(have, separators=(",", ":")))
print(f"{len(have)} logos, {len(stocks) - len(have)} stocks show a letter")
