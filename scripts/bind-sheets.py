#!/usr/bin/env python3
"""Stick-figure sheets: the bind normalization's effect on the imported rigs.

Front view (x right, y up) of the offline-posed skeleton, before (shipped
bind) vs after (normalized bind), idle and swing, for the reference figure
and the three worst complainers. Bones drawn from /tmp/joints-*.json dumps
(scripts/analyze-pose.mjs --dump).
"""
import json
import matplotlib
matplotlib.use('Agg')
import matplotlib.font_manager as fm
fm.fontManager.addfont('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
import matplotlib.pyplot as plt
plt.rcParams['font.sans-serif'] = ['DejaVu Sans']
plt.rcParams['axes.unicode_minus'] = False

BONES = [
    ('hip', 'spine_03', 'torso'), ('spine_03', 'head', 'torso'),
    ('spine_03', 'shoulder_l', 'torso'), ('spine_03', 'shoulder_r', 'torso'),
    ('shoulder_l', 'upperarm_l', 'arm'), ('upperarm_l', 'lowerarm_l', 'arm'),
    ('lowerarm_l', 'hand_l', 'arm'),
    ('shoulder_r', 'upperarm_r', 'arm'), ('upperarm_r', 'lowerarm_r', 'arm'),
    ('lowerarm_r', 'hand_r', 'arm'),
    ('hip', 'upperleg_l', 'leg'), ('upperleg_l', 'lowerleg_l', 'leg'),
    ('lowerleg_l', 'foot_l', 'leg'),
    ('hip', 'upperleg_r', 'leg'), ('upperleg_r', 'lowerleg_r', 'leg'),
    ('lowerleg_r', 'foot_r', 'leg'),
]
COLOR = {'torso': '#3a3a3a', 'arm': '#c62828', 'leg': '#1565c0'}
PACKS = [('tam', 'tam (reference)'), ('spider', 'TASM2 Spider-Man'),
         ('1602-spider-man', '1602 Spider-Man (SU)'), ('spidervenom', 'Spider-Venom (SU)')]

def draw(ax, joints, title):
    for a, b, kind in BONES:
        if a in joints and b in joints:
            pa, pb = joints[a], joints[b]
            ax.plot([pa[0], pb[0]], [pa[1], pb[1]], color=COLOR[kind],
                    lw=2.4, solid_capstyle='round', zorder=2)
    for name, pt in joints.items():
        ax.plot(pt[0], pt[1], 'o', ms=2.6, color='#111', zorder=3)
    ax.set_title(title, fontsize=9.5)
    ax.set_aspect('equal')
    ax.axis('off')

for state, fname, note in [
    ('idle', 'bind-fix-idle.png', 'idle — the "pins in armpits" state'),
    ('swing', 'bind-fix-swing.png', 'swing — the splayed-legs state')]:
    before = json.load(open('/tmp/joints-before.json'))
    after = json.load(open('/tmp/joints-after.json'))
    fig, axes = plt.subplots(2, len(PACKS), figsize=(2.3 * len(PACKS), 5.6),
                             constrained_layout=True)
    for col, (pid, label) in enumerate(PACKS):
        draw(axes[0][col], before[pid][state], f'{label}\nbefore — shipped rip bind')
        draw(axes[1][col], after[pid][state], 'after — bind normalized')
    for row, tag in [(0, 'BEFORE'), (1, 'AFTER  ')]:
        axes[row][0].text(-0.42, 0.5, tag, rotation=90, fontsize=11,
                          fontweight='bold', va='center', ha='center',
                          transform=axes[row][0].transAxes)
    fig.suptitle(f'Bind normalization — {note}  (offline poser, front view)', fontsize=11)
    out = f'/home/z/my-project/download/anim-review/sheets/{fname}'
    fig.savefig(out, dpi=110, facecolor='white')
    plt.close(fig)
    print('wrote', out)
