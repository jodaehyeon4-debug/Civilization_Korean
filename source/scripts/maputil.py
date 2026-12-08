"""gen_graph.py · compact_map.py 공통 도우미."""
import math

# 지도 위쪽의 북한 땅(데이터 밖). gen_map.py는 이 자리를 바다 칸으로 채웠으므로
# 이 다각형 안의 바다 칸은 '지도 밖 땅'(terrain 6)으로 바꾸고 바닷길 BFS에서 뺀다. [lon, lat], 근사.
NK_POLY = [
    (124.40, 38.80), (124.40, 38.30), (124.72, 38.12), (125.05, 37.98), (125.35, 37.90),
    (125.62, 37.84), (125.78, 37.98), (126.05, 37.86), (126.30, 37.86), (126.56, 37.84),
    (126.70, 37.80), (127.00, 37.98), (127.40, 38.10), (128.20, 38.10), (128.32, 38.45),
    (128.40, 38.62), (128.36, 38.80),
]


def nbrs(col, row):
    if row % 2 == 0:
        dd = [(1, 0), (-1, 0), (0, -1), (-1, -1), (0, 1), (-1, 1)]
    else:
        dd = [(1, 0), (-1, 0), (1, -1), (0, -1), (1, 1), (0, 1)]
    return [(col + a, row + b) for a, b in dd]


def cell_xy(meta, col, row):
    D = meta["hexKm"]
    return (col * D + (D / 2 if row % 2 else 0), row * D * math.sqrt(3) / 2)


def xy2ll(meta, x, y):
    return (x / meta["kx"] + meta["lon0"], meta["latTop"] - y / meta["ky"])


def ll2xy(meta, lon, lat):
    return ((lon - meta["lon0"]) * meta["kx"], (meta["latTop"] - lat) * meta["ky"])


def in_poly(pt, poly):
    x, y = pt
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xi = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < xi:
                inside = not inside
    return inside


def classify(d):
    """cells를 보고 (terrain 목록, coast 목록) 반환. terrain 6 = 지도 밖 땅(북한)."""
    meta = d["meta"]
    cells = d["cells"]
    at = {(c[0], c[1]): i for i, c in enumerate(cells)}
    terr = [c[2] for c in cells]
    for i, c in enumerate(cells):
        if c[3] < 0:
            lon, lat = xy2ll(meta, *cell_xy(meta, c[0], c[1]))
            if in_poly((lon, lat), NK_POLY):
                terr[i] = 6
    coast = []
    for i, c in enumerate(cells):
        v = 0
        if c[3] >= 0:
            for nb in nbrs(c[0], c[1]):
                k = at.get(nb)
                if k is not None and cells[k][3] < 0 and terr[k] in (0, 1):
                    v = 1
                    break
        coast.append(v)
    return terr, coast, at
