"""Build a 2D pointy-top hex map of South Korea (167 시·군 units) from KOSTAT 2013 boundaries.
Output: korea_hex.json  (compact) + preview.png
Terrain: heuristic elevation model (peaks + ridges), since no DEM is reachable offline.
"""
import json, math, sys
import numpy as np
from matplotlib.path import Path

SRC = sys.argv[1]
OUT = sys.argv[2]

D = 6.0           # hex center spacing in km
LAT0 = 36.0
KX = 111.32 * math.cos(math.radians(LAT0))
KY = 110.57
LON0, LAT_TOP = 124.5, 38.75

def ll2km(lon, lat):
    return ((lon - LON0) * KX, (LAT_TOP - lat) * KY)   # y grows southward

# 2026-07-01 광주광역시(24)·전라남도(36) → 전남광주통합특별시. key 코드(24·36)는 그대로, 시·도 이름만 같음(시·도 16개)
SIDO = {'11':'서울특별시','21':'부산광역시','22':'대구광역시','23':'인천광역시','24':'전남광주통합특별시','25':'대전광역시',
        '26':'울산광역시','29':'세종특별자치시','31':'경기도','32':'강원특별자치도','33':'충청북도','34':'충청남도',
        '35':'전북특별자치도','36':'전남광주통합특별시','37':'경상북도','38':'경상남도','39':'제주특별자치도'}
METRO_NAME = {'11':'서울','21':'부산','22':'대구','23':'인천','24':'광주','25':'대전','26':'울산','29':'세종'}
KEEP_GUN = {'21310','22310','23310','23320','26310'}

def unit_of(code, name):
    p = code[:2]
    if code == '37310':                      # 군위군 → 대구 (2023)
        return ('22-군위군', '군위군', '대구광역시')
    if p in METRO_NAME:
        if code in KEEP_GUN:
            return (p + '-' + name, name, SIDO[p])
        return (p + '-' + METRO_NAME[p], METRO_NAME[p], SIDO[p])
    if code == '33310':                      # 청원군 → 청주시 (2014)
        return ('33-청주시', '청주시', SIDO[p])
    if '시' in name and not name.endswith('시'):
        base = name[:name.index('시') + 1]
        return (p + '-' + base, base, SIDO[p])
    return (p + '-' + name, name, SIDO[p])

geo = json.load(open(SRC))
units = {}      # key -> dict(name, sido, polys=[Path], area)
for f in geo['features']:
    pr = f['properties']
    key, nm, sd = unit_of(pr['code'], pr['name'])
    u = units.setdefault(key, {'name': nm, 'sido': sd, 'polys': [], 'rings': []})
    g = f['geometry']
    polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
    for poly in polys:
        ring = np.array([ll2km(x, y) for x, y in poly[0]])
        u['polys'].append(Path(ring))
        u['rings'].append(ring)
print('units', len(units))
assert len(units) == 167, len(units)

# ---- hex grid (pointy-top, odd-r offset → axial) ----
W_KM = (132.0 - LON0) * KX
H_KM = (LAT_TOP - 33.0) * KY
rowh = D * math.sqrt(3) / 2
ncol = int(W_KM / D) + 2
nrow = int(H_KM / rowh) + 2

def center(col, row):
    return (col * D + (D / 2 if row % 2 else 0), row * rowh)

owner = -np.ones((nrow, ncol), dtype=int)
keys = sorted(units.keys())
idx = {k: i for i, k in enumerate(keys)}
pts = np.array([center(c, r) for r in range(nrow) for c in range(ncol)])
for k in keys:
    i = idx[k]
    for pth in units[k]['polys']:
        bb = pth.get_extents()
        m = (pts[:, 0] >= bb.x0) & (pts[:, 0] <= bb.x1) & (pts[:, 1] >= bb.y0) & (pts[:, 1] <= bb.y1)
        cand = np.where(m)[0]
        if len(cand) == 0:
            continue
        inside = pth.contains_points(pts[cand])
        for j in cand[inside]:
            owner[j // ncol, j % ncol] = i

def ring_area(r):
    x, y = r[:, 0], r[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1)))

def ring_centroid(r):
    return r[:, 0].mean(), r[:, 1].mean()

def nearest_cell(x, y):
    row = int(round(y / rowh)); col = int(round((x - (D / 2 if row % 2 else 0)) / D))
    return max(0, min(nrow - 1, row)), max(0, min(ncol - 1, col))

# ensure every unit & every sizable island part has a tile
counts = np.bincount(owner[owner >= 0].ravel(), minlength=len(keys))
for k in keys:
    i = idx[k]
    rings = sorted(units[k]['rings'], key=ring_area, reverse=True)
    for n, r in enumerate(rings):
        a = ring_area(r)
        if n > 0 and a < 12:      # small islets skipped (except first ring)
            continue
        cx, cy = ring_centroid(r)
        rr, cc = nearest_cell(cx, cy)
        has = False
        for dr in range(-1, 2):
            for dc in range(-1, 2):
                r2, c2 = rr + dr, cc + dc
                if 0 <= r2 < nrow and 0 <= c2 < ncol and owner[r2, c2] == i:
                    cx2, cy2 = center(c2, r2)
                    if math.hypot(cx2 - cx, cy2 - cy) < D * 1.2:
                        has = True
        if not has and (n == 0 and counts[i] == 0 or owner[rr, cc] < 0 or n == 0):
            if owner[rr, cc] < 0 or counts[owner[rr, cc]] > 3 or n == 0 and counts[i] == 0:
                if owner[rr, cc] >= 0:
                    counts[owner[rr, cc]] -= 1
                owner[rr, cc] = i
                counts[i] += 1

# 독도 (울릉군)
ul = idx['37-울릉군']
rr, cc = nearest_cell(*ll2km(131.8686, 37.2411))
owner[rr, cc] = ul
dokdo_cell = (rr, cc)

counts = np.bincount(owner[owner >= 0].ravel(), minlength=len(keys))
print('min tiles', counts.min(), [keys[i] for i in np.where(counts == 0)[0]])

# ---- axial neighbours ----
def nbrs(col, row):
    if row % 2:
        dl = [(1, 0), (-1, 0), (0, -1), (1, -1), (0, 1), (1, 1)]
    else:
        dl = [(1, 0), (-1, 0), (-1, -1), (0, -1), (-1, 1), (0, 1)]
    for dc, dr in dl:
        c2, r2 = col + dc, row + dr
        if 0 <= r2 < nrow and 0 <= c2 < ncol:
            yield c2, r2

land = owner >= 0
# distance to land for sea cells (BFS)
from collections import deque
dist = np.full((nrow, ncol), 99, dtype=int)
q = deque()
for r in range(nrow):
    for c in range(ncol):
        if land[r, c]:
            dist[r, c] = 0; q.append((c, r))
while q:
    c, r = q.popleft()
    for c2, r2 in nbrs(c, r):
        if dist[r2, c2] > dist[r, c] + 1:
            dist[r2, c2] = dist[r, c] + 1; q.append((c2, r2))

# ---- elevation model (heuristic) ----
# (lat, lon, height_m, radius_km)
PEAKS = [
 (38.12,128.47,1708,22),(38.05,128.40,1200,30),(37.80,128.55,1560,22),(37.68,128.72,1563,20),(37.55,128.60,1300,30),
 (37.36,128.80,1500,25),(37.10,128.92,1567,22),(37.00,128.70,1300,25),(36.95,128.48,1439,22),(36.80,128.20,1100,25),
 (36.54,127.87,1058,22),(36.30,127.95,900,25),(36.10,127.80,1000,22),(35.86,127.75,1614,25),(35.60,127.62,1200,22),
 (35.34,127.73,1915,28),(35.25,127.60,1100,25),(36.40,129.15,720,25),(36.20,129.05,900,25),(35.70,129.00,1240,22),
 (35.55,128.95,1188,22),(35.80,128.60,1193,20),(35.95,128.70,1000,22),(36.60,128.35,800,30),(36.75,128.70,900,30),
 (37.40,128.40,1100,30),(37.65,128.35,1000,28),(37.85,127.80,1000,25),(38.10,127.60,1000,25),(37.95,127.25,800,22),
 (38.20,127.90,1100,25),(37.45,128.20,900,25),(36.95,127.40,600,25),(36.45,127.20,650,20),(35.75,127.10,800,20),
 (35.45,126.85,700,25),(35.15,127.00,1187,20),(34.90,127.30,700,20),(34.75,126.65,500,18),(35.55,127.30,1000,22),
 (35.85,127.95,1200,24),(35.43,127.95,1000,20),(35.15,128.05,800,20),(36.05,128.30,900,25),(36.90,128.00,800,22),
 (33.36,126.53,1947,18),(37.50,130.87,984,4),(37.93,124.71,180,3),(37.38,127.02,600,10),(37.70,127.05,700,12),
]
PLAINS = [(37.62,126.65,30),(35.85,126.85,40),(35.95,126.95,35),(35.75,126.75,35),(35.05,126.70,30),(35.20,126.85,30),
          (35.22,128.85,20),(36.20,127.10,30),(37.00,127.25,25),(36.75,126.85,30),(36.60,126.55,30),(37.10,127.00,25),
          (35.95,128.45,25),(36.05,128.30,20),(36.40,128.15,30),(35.00,126.95,25),(37.25,126.90,25)]

elev = np.zeros((nrow, ncol))
pk = [(ll2km(lo, la), h, rad) for la, lo, h, rad in PEAKS]
pl = [(ll2km(lo, la), rad) for la, lo, rad in PLAINS]
for r in range(nrow):
    for c in range(ncol):
        if not land[r, c]:
            continue
        x, y = center(c, r)
        lon = x / KX + LON0
        e = 40 + max(0, (lon - 126.4)) * 110     # 동고서저 tilt
        for (px, py), h, rad in pk:
            dd = math.hypot(x - px, y - py)
            e = max(e, h * math.exp(-(dd / rad) ** 2))
        for (px, py), rad in pl:
            dd = math.hypot(x - px, y - py)
            if dd < rad:
                e *= 0.35 + 0.65 * (dd / rad)
        # near coast lower
        e *= min(1.0, 0.55 + 0.15 * min(3, sum(1 for c2, r2 in nbrs(c, r) if land[r2, c2]) / 2))
        elev[r, c] = e

# terrain codes: 0 deep sea, 1 shallow sea, 2 plain, 3 hill, 4 mountain, 5 high mountain
def terr(r, c):
    if not land[r, c]:
        return 1 if dist[r, c] <= 2 else 0
    e = elev[r, c]
    if e >= 1050: return 5
    if e >= 600: return 4
    if e >= 250: return 3
    return 2

# coastal flag
cells = []
for r in range(nrow):
    for c in range(ncol):
        if land[r, c] or dist[r, c] <= 5:
            t = terr(r, c)
            coast = 1 if land[r, c] and any(not land[r2, c2] for c2, r2 in nbrs(c, r)) else 0
            cells.append([c, r, t, int(owner[r, c]), coast, int(round(elev[r, c] / 10))])

# adjacency between units
adj = {i: set() for i in range(len(keys))}
for r in range(nrow):
    for c in range(ncol):
        a = owner[r, c]
        if a < 0: continue
        for c2, r2 in nbrs(c, r):
            b = owner[r2, c2]
            if b >= 0 and b != a:
                adj[a].add(int(b)); adj[int(b)].add(int(a))
# short-strait links: land cells of two units within 2 hex steps across sea (bridges / short ferries)
strait = set()
for r in range(nrow):
    for c in range(ncol):
        a = owner[r, c]
        if a < 0: continue
        for c2, r2 in nbrs(c, r):
            if land[r2, c2]: continue
            for c3, r3 in nbrs(c2, r2):
                b = owner[r3, c3]
                if b >= 0 and b != a and b not in adj[a]:
                    strait.add(tuple(sorted((int(a), int(b)))))

# seat = tile of unit closest to centroid of its largest ring
seats = []
for k in keys:
    i = idx[k]
    rbig = max(units[k]['rings'], key=ring_area)
    cx, cy = ring_centroid(rbig)
    best, bd = None, 1e9
    rs, cs = np.where(owner == i)
    for r, c in zip(rs, cs):
        x, y = center(c, r)
        dd = math.hypot(x - cx, y - cy)
        if dd < bd: best, bd = (int(c), int(r)), dd
    seats.append(best)

# override metro seats with known city-hall positions
SEAT_LL = {'11-서울':(126.978,37.566),'21-부산':(129.075,35.180),'22-대구':(128.601,35.871),'23-인천':(126.705,37.456),
           '24-광주':(126.851,35.160),'25-대전':(127.385,36.350),'26-울산':(129.311,35.539),'31-수원시':(127.029,37.263),
           '38-창원시':(128.682,35.228),'37-포항시':(129.343,36.019),'39-제주시':(126.531,33.500),'39-서귀포시':(126.560,33.254),
           '37-울릉군':(130.906,37.484),'23-옹진군':(124.68,37.97)}
for k, (lo, la) in SEAT_LL.items():
    i = idx[k]
    x, y = ll2km(lo, la)
    rs, cs = np.where(owner == i)
    best = min(zip(rs, cs), key=lambda rc: math.hypot(center(rc[1], rc[0])[0] - x, center(rc[1], rc[0])[1] - y))
    seats[i] = (int(best[1]), int(best[0]))

out = {
  'meta': {'hexKm': D, 'ncol': ncol, 'nrow': nrow, 'lon0': LON0, 'latTop': LAT_TOP, 'kx': KX, 'ky': KY,
           'source': 'KOSTAT 2013 시군구 경계(southkorea-maps) 가공, 2014 청주·청원 통합 및 2023 군위군 대구 편입 반영. 지형 고도는 주요 산·평야 위치로 만든 근사 모형.',
           'terrain': ['큰바다', '얕은바다', '평야', '언덕', '산지', '높은산'],
           'cellFields': ['col', 'row', 'terrain', 'unit', 'coast', 'elev10m']},
  'units': [{'id': i, 'key': k, 'name': units[k]['name'], 'sido': units[k]['sido'], 'seat': seats[i],
             'tiles': int(counts[i]), 'adj': sorted(adj[i])} for i, k in enumerate(keys)],
  'straits': sorted([list(s) for s in strait]),
  'cells': cells,
}
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print('cells', len(cells), 'land', int(land.sum()), 'straits', len(strait))
iso = [units[keys[i]]['name'] for i in range(len(keys)) if not adj[i]]
print('isolated (no land adj):', iso)
