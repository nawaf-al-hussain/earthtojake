#!/usr/bin/env python3
# Assemble phase-sorted animation contact sheets from the capture runs.
# Reads each run's meta.json + the sampler data saved alongside (frames.jsonl)
# and tiles the PNG frames into labeled strips per state.
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

BASE = 'out/shots/animreview'
OUT = 'out/shots/animreview/sheets'

def load_run(run):
    d = os.path.join(BASE, run)
    meta = json.load(open(os.path.join(d, 'meta.json')))
    # sampler frames were persisted by the driver as frames.jsonl (one JSON per tick)
    samples = []
    fp = os.path.join(d, 'frames.jsonl')
    if os.path.exists(fp):
        with open(fp) as f:
            for line in f:
                samples.append(json.loads(line))
    return meta, samples

def sheet(run, picks, cols=None, cell=(320, 180), title=None, outname=None):
    """picks: list of (frameName, caption). Tiles into a grid with captions."""
    d = os.path.join(BASE, run)
    rows = (len(picks) + (cols or 6) - 1) // (cols or 6)
    cols = cols or 6
    W, H = cell
    img = Image.new('RGB', (cols * W, rows * (H + 18)), (16, 16, 20))
    dr = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 11)
    except Exception:
        font = ImageFont.load_default()
    for i, (name, cap) in enumerate(picks):
        r, c = divmod(i, cols)
        fp = os.path.join(d, name + '.png')
        if not os.path.exists(fp):
            continue
        im = Image.open(fp).resize((W, H))
        img.paste(im, (c * W, r * (H + 18)))
        dr.text((c * W + 4, r * (H + 18) + H + 2), cap, fill=(230, 230, 230), font=font)
    out = os.path.join(OUT, (outname or run) + '.png')
    os.makedirs(OUT, exist_ok=True)
    img.save(out)
    print('wrote', out, img.size)

if __name__ == '__main__':
    pass
