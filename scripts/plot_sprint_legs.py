# Draw the vertical sprint wall run as stick figures from the probe's
# skeleton dump: a side view per frame (the brick a vertical line, the
# left leg red, the right blue, the body grey) and a front view strip.
# Run: python3 scripts/plot_sprint_legs.py /tmp/probe_v5.json out/shots/sticks.png [first last]
import json, sys
from PIL import Image, ImageDraw

d = json.load(open(sys.argv[1]))
out = sys.argv[2]
rows = d['skeleton']
first = int(sys.argv[3]) if len(sys.argv) > 3 else rows[12]['i']
last = int(sys.argv[4]) if len(sys.argv) > 4 else rows[28]['i']
sel = [r for r in rows if first <= r['i'] <= last]
# one figure every other frame
sel = sel[::2][:9]
S = 260  # px per metre
W, H = 300, 300
cols = 3
lines = (len(sel) + cols - 1) // cols
sheet = Image.new('RGB', (W * cols, (H + 18) * lines + 220), (18, 18, 22))
dr = ImageDraw.Draw(sheet)

def side(r, ox, oy):
    # z (into the wall) -> x, y (up the wall) -> up. The brick at z=.35.
    P = lambda n: (ox + (r[n][2] + .6) * S, oy + (1.7 - r[n][1]) * S)
    wx = ox + (.35 + .6) * S
    dr.line([wx, oy, wx, oy + H], fill=(190, 110, 90), width=5)
    dr.line([wx, oy, wx, oy + H], fill=(120, 60, 50), width=1)
    for a, b, col, w in [
        ('hip', 'head', (200, 200, 200), 3),
        ('hip', 'upperleg_l', (255, 120, 120), 3), ('upperleg_l', 'lowerleg_l', (255, 70, 70), 4),
        ('lowerleg_l', 'foot_l', (255, 70, 70), 4), ('foot_l', 'ball_l', (255, 160, 160), 3),
        ('hip', 'upperleg_r', (110, 150, 255), 3), ('upperleg_r', 'lowerleg_r', (70, 110, 255), 4),
        ('lowerleg_r', 'foot_r', (70, 110, 255), 4), ('foot_r', 'ball_r', (160, 190, 255), 3),
        ('head', 'upperarm_l', (230, 200, 120), 2), ('upperarm_l', 'hand_l', (230, 200, 120), 3),
        ('head', 'upperarm_r', (200, 170, 90), 2), ('upperarm_r', 'hand_r', (200, 170, 90), 3)]:
        if a in r and b in r:
            dr.line([P(a), P(b)], fill=col, width=w)
    for n, col in [('hip', (255, 255, 255)), ('lowerleg_l', (255, 90, 90)), ('lowerleg_r', (90, 130, 255)), ('ball_l', (255, 200, 200)), ('ball_r', (200, 215, 255)), ('head', (255, 255, 255))]:
        if n in r:
            x, y = P(n)
            dr.ellipse([x - 4, y - 4, x + 4, y + 4], fill=col)
    dr.text((ox + 4, oy + 2), f"i={r['i']} side (brick right)", fill=(255, 255, 0))

for k, r in enumerate(sel):
    side(r, (k % cols) * W + 10, (k // cols) * (H + 18) + 14)

# front view strip: x (her left -> right) horizontal, y up
oy = lines * (H + 18) + 10
dr.text((10, oy - 2), 'front view (looking at the brick): knees must stay in their leg sagittal planes', fill=(255, 255, 0))
for k, r in enumerate(sel[:cols]):
    ox = k * W + 150
    P = lambda n: (ox - r[n][0] * S, oy + 20 + (1.7 - r[n][1]) * S)
    for a, b, col, w in [
        ('hip', 'head', (200, 200, 200), 3),
        ('hip', 'upperleg_l', (255, 120, 120), 3), ('upperleg_l', 'lowerleg_l', (255, 70, 70), 4),
        ('lowerleg_l', 'foot_l', (255, 70, 70), 4), ('foot_l', 'ball_l', (255, 160, 160), 3),
        ('hip', 'upperleg_r', (110, 150, 255), 3), ('upperleg_r', 'lowerleg_r', (70, 110, 255), 4),
        ('lowerleg_r', 'foot_r', (70, 110, 255), 4), ('foot_r', 'ball_r', (160, 190, 255), 3)]:
        if a in r and b in r:
            dr.line([P(a), P(b)], fill=col, width=w)
    for n in ['lowerleg_l', 'lowerleg_r']:
        x, y = P(n)
        dr.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(255, 255, 255) if n.endswith('_l') else (200, 215, 255))
    dr.text((ox - 60, oy + 2), f"i={r['i']} front", fill=(255, 255, 0))
sheet.save(out)
print(out, sheet.size)
