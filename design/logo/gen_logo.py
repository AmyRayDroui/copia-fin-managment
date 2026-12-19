# Generates copia-logo.svg (64x64): a flat caramel cornucopia spilling coins on a green tile.
# Usage: python3 gen_logo.py <out-dir>; shape knobs are read from env vars (K, TH0, SPAN, WF, ROT, S, L, MX, MY, ...).
import sys, math, os
out = sys.argv[1]
E = lambda k, d: float(os.environ.get(k, d))
K, TH0, SPAN, WF = E("K", .3), math.radians(E("TH0", 73)), E("SPAN", 2.1), E("WF", .3)
f = lambda q: f"{q[0]:.2f} {q[1]:.2f}"

# One logarithmic spiral for the whole horn: body and curl are the same curve.
N = 160
th = [TH0 + SPAN*math.pi*i/N for i in range(N+1)]
r = [math.exp(-K*(t-TH0)) for t in th]                      # R0 = 1, scaled later
pts = [(ri*math.cos(t), ri*math.sin(t)) for ri, t in zip(r, th)]
ROT = math.radians(E("ROT", -30))
pts = [(x*math.cos(ROT)-y*math.sin(ROT), x*math.sin(ROT)+y*math.cos(ROT)) for x, y in pts]
SX = E("SX", 1)                                           # stretch sideways so the horn lies long and low
pts = [(x*SX, y) for x, y in pts]
W = [WF*ri + 0.012 for ri in r]                              # width shrinks with the radius (self-similar, like a shell)
def tang(i):
    a, b = pts[max(i-1, 0)], pts[min(i+1, N)]
    dx, dy = b[0]-a[0], b[1]-a[1]; m = math.hypot(dx, dy); return dx/m, dy/m
top, bot = [], []
for i, (x, y) in enumerate(pts):
    tx, ty = tang(i); nx, ny = -ty, tx
    top.append((x+nx*W[i], y+ny*W[i])); bot.append((x-nx*W[i], y-ny*W[i]))

# fit the horn into the tile: horn on the upper-left, room for coins at the lower right
xs = [p[0] for p in top+bot]; ys = [p[1] for p in top+bot]
x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
S = E("S", 40) / max(x1-x0, y1-y0)
OX, OY = E("OX", 4), E("OY", 6)
tr = lambda q: (OX + (q[0]-x0)*S, OY + (q[1]-y0)*S)
P = [tr(q) for q in pts]; W = [w*S for w in W]
# the user's drawn mouth (their editor showed the logo at ~8.1x): rim rx 4.15 ry 17.4, inside rx 2.65 ry 14.2
MX, MY, MRY = E("MX", 44), E("MY", 34), E("MRY", 17.4)
dx, dy = MX-P[0][0], MY-P[0][1]; P = [(x+dx, y+dy) for x, y in P]
L = E("L", .35)   # share of the horn over which it flares out to the mouth (cosine, so the edge leaves the rim parallel)
F = MRY - W[0]
W = [w + (F*.5*(1+math.cos(math.pi*(i/N)/L)) if i/N < L else 0) for i, w in enumerate(W)]
top, bot = [], []
for i, (x, y) in enumerate(P):
    tx, ty = tang(i); nx, ny = -ty, tx
    top.append((x+nx*W[i], y+ny*W[i])); bot.append((x-nx*W[i], y-ny*W[i]))

STEP = int(E("STEP", 16))
def smooth(q, first=True):
    idx = list(range(0, len(q), STEP)); idx[-1] = len(q)-1 if idx[-1] != len(q)-1 else idx[-1]
    if idx[-1] != len(q)-1: idx.append(len(q)-1)
    k = [q[i] for i in idx]; o = (f"M{f(k[0])}" if first else f" L{f(k[0])}")
    for a in range(len(k)-1):
        p0, p1, p2, p3 = k[max(a-1, 0)], k[a], k[a+1], k[min(a+2, len(k)-1)]
        c1 = (p1[0]+(p2[0]-p0[0])/6, p1[1]+(p2[1]-p0[1])/6); c2 = (p2[0]-(p3[0]-p1[0])/6, p2[1]-(p3[1]-p1[1])/6)
        o += f" C{f(c1)} {f(c2)} {f(p2)}"
    return o
tip = P[-1]; tx, ty = tang(N)
HORN = (smooth(top) + f" Q{f((tip[0]+tx*W[-1]*2, tip[1]+ty*W[-1]*2))} {f(bot[-1])}"
        + smooth(bot[::-1], False)[len(f" L{f(bot[-1])}"):] + " Z")

def band(i0, i1):  # a ring of the horn between two cross-sections, edges bowed toward the mouth
    def ctrl(i):
        tx, ty = tang(i); return (P[i][0]-tx*W[i]*.55, P[i][1]-ty*W[i]*.55)
    def out(q, i, s):  # push a band corner outward past the horn edge so the clip draws the edge
        x, y = q[i]; tx, ty = tang(i); return (x - ty*s*2, y + tx*s*2)
    a, b, c, d = out(top, i0, 1), out(top, i1, 1), out(bot, i1, -1), out(bot, i0, -1)
    return (f"M{f(a)} L{f(b)} Q{f(ctrl(i1))} {f(c)} L{f(d)} Q{f(ctrl(i0))} {f(a)} Z")
BANDS = [band(a, b) for a, b in [(10, 22), (34, 46), (58, 70), (82, 94), (106, 118)]]

# the opening sits exactly on the horn's first cross-section
cx, cy = P[0]; tx0, ty0 = tang(0)
ang = math.degrees(math.atan2(ty0, tx0))                     # ellipse x-axis along the spine
RY, RX = W[0], E("MRX", 4.15)
MOUTH = (cx, cy, RX, RY, ang)
open(os.environ.get("META", "/dev/null"), "w").write(repr(MOUTH))

def ell(cx, cy, rx, ry, a, fill, extra=""):
    return f'<ellipse cx="{cx:.2f}" cy="{cy:.2f}" rx="{rx:.2f}" ry="{ry:.2f}" transform="rotate({a:.1f} {cx:.2f} {cy:.2f})" fill="{fill}"{extra}/>'

GOLD, EDGE, RING = "#f6c85a", "#d0952a", "#e3a93c"
def flat(x, y, rx=4.6, ry=2.3):
    return (f'<ellipse cx="{x}" cy="{y+1.3}" rx="{rx}" ry="{ry}" fill="{EDGE}"/>'
            f'<rect x="{x-rx}" y="{y}" width="{2*rx}" height="1.3" fill="{EDGE}"/>'
            f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{GOLD}"/>'
            f'<ellipse cx="{x}" cy="{y}" rx="{rx*.55:.2f}" ry="{ry*.55:.2f}" fill="none" stroke="{RING}" stroke-width=".9"/>')
def upright(x, y, rr=3.9, a=0):
    return (f'<g transform="rotate({a} {x} {y})"><ellipse cx="{x+1.2}" cy="{y}" rx="{rr*.82:.2f}" ry="{rr}" fill="{EDGE}"/>'
            f'<rect x="{x}" y="{y-rr}" width="1.2" height="{2*rr}" fill="{EDGE}"/>'
            f'<ellipse cx="{x}" cy="{y}" rx="{rr*.82:.2f}" ry="{rr}" fill="{GOLD}"/>'
            f'<ellipse cx="{x}" cy="{y}" rx="{rr*.46:.2f}" ry="{rr*.56:.2f}" fill="none" stroke="{RING}" stroke-width=".9"/></g>')

lip = (cx + 0, cy + RY*.55)   # lower part of the opening
CX, CY = E("CX", -1.5), E("CY", .5)
coins = [
    upright(cx+8.5+CX, cy+1+CY, 3.4, 18),                       # leaving the opening
    upright(cx+11.5+CX, cy+8.5+CY, 3.4, 32),                    # falling
    # tidy pyramid on the ground, right of the lip
    flat(cx-1.5+CX, 56+CY), flat(cx+7.7+CX, 56+CY), flat(cx+16.9+CX, 56+CY) if cx+16.9+CX+4.6 < 61.5 else "",
    flat(cx+3.1+CX, 52.4+CY), flat(cx+12.3+CX, 52.4+CY),
    flat(cx+7.7+CX, 48.8+CY),
]
s = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Copia">',
     f'<defs><clipPath id="hc7"><path d="{HORN}"/></clipPath></defs>',
     '<rect x="2" y="2" width="60" height="60" rx="14" fill="#3f8f5c"/>',
     '<ellipse cx="34" cy="58.5" rx="26" ry="3.2" fill="#2f7349"/>',
     f'<path d="{HORN}" fill="#c98542"/>',
     '<g clip-path="url(#hc7)">' + "".join(f'<path d="{b}" fill="#b06f33"/>' for b in BANDS) + '</g>',
     ell(cx, cy, RX, RY, ang, "#e2a864"),                                      # rim
     ell(cx-.58, cy+.33, 2.65, 14.2, ang, "#4a2a14"),  # inside
     *coins,
     '</svg>']
open(f"{out}/copia-logo.svg", "w").write("".join(s) + "\n")
print("nodes", HORN.count("C")+HORN.count("Q"), "bbox", [round(min(q[0] for q in top+bot),1), round(max(q[0] for q in top+bot),1), round(min(q[1] for q in top+bot),1), round(max(q[1] for q in top+bot),1)], "mouth", [round(v, 1) for v in MOUTH], "scale", round(S, 1))
