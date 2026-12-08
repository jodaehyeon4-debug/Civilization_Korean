"""고을 그래프 생성 (01_plan.md 0.1).
입력: 02_build/data/korea_hex.json, rivers.json
출력: 02_build/data/graph.json
실행: python3 scripts/gen_graph.py   (프로젝트 루트에서)
"""
import json, math, os, sys
from collections import deque, Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "02_build", "data")
d = json.load(open(os.path.join(DATA, "korea_hex.json"), encoding="utf-8"))
rv = json.load(open(os.path.join(DATA, "rivers.json"), encoding="utf-8"))
meta = d["meta"]
D = meta["hexKm"]
KX, KY, LON0, LATT = meta["kx"], meta["ky"], meta["lon0"], meta["latTop"]
units = d["units"]
N = len(units)
key2id = {u["key"]: u["id"] for u in units}
assert all(u["id"] == i for i, u in enumerate(units))

cells = d["cells"]
at = {(c[0], c[1]): i for i, c in enumerate(cells)}


def nbrs(col, row):
    if row % 2 == 0:
        dd = [(1, 0), (-1, 0), (0, -1), (-1, -1), (0, 1), (-1, 1)]
    else:
        dd = [(1, 0), (-1, 0), (1, -1), (0, -1), (1, 1), (0, 1)]
    return [(col + a, row + b) for a, b in dd]


def cell_xy(col, row):
    return (col * D + (D / 2 if row % 2 else 0), row * D * math.sqrt(3) / 2)


def xy2ll(x, y):
    return (x / KX + LON0, LATT - y / KY)


def ll2xy(lon, lat):
    return ((lon - LON0) * KX, (LATT - lat) * KY)


# ---- 해안 칸 다시 계산 + 북한 자리 바다 칸 제외 ----
# korea_hex의 coast는 "이웃 칸이 육지가 아님"이라 데이터 밖(휴전선 북쪽)도 해안으로 잡히고,
# gen_map.py는 북한 땅 자리를 바다 칸으로 채웠다. maputil.classify가 둘 다 고친다(terrain 6 = 지도 밖 땅).
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import maputil
TERR, COAST, _ = maputil.classify(d)

# ---- land / strait ----
land = [sorted(u["adj"]) for u in units]
for i in range(N):
    for j in land[i]:
        assert i in land[j], ("adj not symmetric", i, j)
strait = [sorted(p) for p in d["straits"]]

# ---- sea BFS (6칸 이내) ----
SEA_MAX = 6
sea = [set() for _ in range(N)]
seaD = [dict() for _ in range(N)]
for i in range(N):
    start = []
    for ci, c in enumerate(cells):
        if c[3] == i and COAST[ci]:
            for nb in nbrs(c[0], c[1]):
                k = at.get(nb)
                if k is not None and cells[k][3] < 0 and TERR[k] != 6:
                    start.append(k)
    dist = {}
    q = deque()
    for k in start:
        if k not in dist:
            dist[k] = 1
            q.append(k)
    while q:
        k = q.popleft()
        dk = dist[k]
        c = cells[k]
        for nb in nbrs(c[0], c[1]):
            m = at.get(nb)
            if m is None or TERR[m] == 6:
                continue
            u2 = cells[m][3]
            if u2 >= 0:
                if u2 != i:
                    if u2 not in seaD[i] or seaD[i][u2] > dk:
                        seaD[i][u2] = dk
                continue
            if m not in dist and dk < SEA_MAX:
                dist[m] = dk + 1
                q.append(m)
for i in range(N):
    for j, s in seaD[i].items():
        # 대칭화(작은 쪽 거리)
        s2 = min(s, seaD[j].get(i, 99))
        seaD[i][j] = s2
        seaD[j][i] = s2
sea_list = [sorted(seaD[i].keys()) for i in range(N)]
sea_steps = [[seaD[i][j] for j in sea_list[i]] for i in range(N)]

# ---- far (명시 목록, 여객선 항로 근사) ----
FAR = [("39-제주시", "36-목포시"), ("39-제주시", "36-완도군"), ("39-제주시", "36-여수시"),
       ("39-제주시", "21-부산"), ("39-제주시", "36-고흥군"), ("37-울릉군", "37-포항시"),
       ("37-울릉군", "32-강릉시"), ("37-울릉군", "32-동해시"), ("37-울릉군", "37-울진군"),
       ("23-옹진군", "23-인천")]
far = []
for a, b in FAR:
    far.append({"a": key2id[a], "b": key2id[b], "ka": a, "kb": b, "check": True})

# ---- seat 좌표 ----
seatXY = []
latlon = []
for u in units:
    x, y = cell_xy(*u["seat"])
    seatXY.append([round(x, 2), round(y, 2)])
    lon, lat = xy2ll(x, y)
    latlon.append([round(lat, 4), round(lon, 4)])

# ---- river: seat-seat 선분이 하천 꺾은선과 교차 ----
def seg_x(p1, p2, p3, p4):
    def cr(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    d1, d2 = cr(p3, p4, p1), cr(p3, p4, p2)
    d3, d4 = cr(p1, p2, p3), cr(p1, p2, p4)
    return (d1 * d2 < 0) and (d3 * d4 < 0)

rivers_xy = [(r["name"], [ll2xy(*p) for p in r["pts"]]) for r in rv["rivers"]]
river = [[] for _ in range(N)]
riverPairs = []
for i in range(N):
    for j in land[i]:
        if j <= i:
            continue
        hit = None
        for nm, pts in rivers_xy:
            for k in range(len(pts) - 1):
                if seg_x(seatXY[i], seatXY[j], pts[k], pts[k + 1]):
                    hit = nm
                    break
            if hit:
                break
        if hit:
            river[i].append(j)
            river[j].append(i)
            riverPairs.append([i, j, hit])
river = [sorted(r) for r in river]

# ---- terr / dom / elevMean / coast ----
terr, dom, elevMean, coast, seas = [], [], [], [], []
for i in range(N):
    cs = [c for c in cells if c[3] == i]
    csi = [k for k, c in enumerate(cells) if c[3] == i]
    cnt = Counter(c[2] for c in cs)
    n = len(cs)
    t = {"p": cnt[2] / n, "h": cnt[3] / n, "m": cnt[4] / n, "M": cnt[5] / n}
    t = {k: round(v, 3) for k, v in t.items()}
    terr.append(t)
    groups = {"p": t["p"], "h": t["h"], "m": t["m"] + t["M"]}
    dom.append(max(groups, key=lambda k: (groups[k], k == "m")))
    elevMean.append(round(sum(c[5] for c in cs) * 10 / n))
    cc = [cells[k] for k in csi if COAST[k]]
    coast.append(1 if cc else 0)
    ss = set()
    if units[i]["key"].startswith("39-"):
        ss.add("남")
    else:
        for c in cc:
            lon, lat = xy2ll(*cell_xy(c[0], c[1]))
            if (lat >= 36.0 and lon >= 128.0) or (lat >= 35.2 and lon >= 128.95):
                ss.add("동")
            elif lon < 127.0 and lat >= 34.7:
                ss.add("서")
            else:
                ss.add("남")
    order = {"서": 0, "남": 1, "동": 2}
    seas.append(sorted(ss, key=order.get))

out = {
    "note": "고을 그래프(01_plan.md 0.1). 인덱스 = korea_hex units[].id. sea는 해안에서 바다 칸만 따라 6칸 이내(육지 이웃 포함), seaSteps는 같은 순서의 바다 칸 수. far는 여객선 항로 근사(check). river는 seat 선분이 하천과 만나는 육지 이웃.",
    "n": N,
    "keys": [u["key"] for u in units],
    "land": land,
    "strait": strait,
    "sea": sea_list,
    "seaSteps": sea_steps,
    "far": far,
    "river": river,
    "riverPairs": riverPairs,
    "terr": terr,
    "dom": dom,
    "coast": coast,
    "seas": seas,
    "seatXY": seatXY,
    "elevMean": elevMean,
    "latlon": latlon,
}

# ---- 검증 ----
ul, jj, sg = key2id["37-울릉군"], key2id["39-제주시"], key2id["39-서귀포시"]
assert land[ul] == [], land[ul]
assert any(f["a"] == ul or f["b"] == ul for f in far)
assert sg in land[jj] and jj in land[sg]
assert set(land[jj]) <= {sg} and set(land[sg]) <= {jj}
for i in range(N):
    s = sum(terr[i].values())
    assert abs(s - 1) < 0.01, (i, s)
print("units", N, "land pairs", sum(len(x) for x in land) // 2, "strait", len(strait),
      "sea pairs", sum(len(x) for x in sea_list) // 2, "far", len(far), "river pairs", len(riverPairs),
      "coastal", sum(coast))
print("울릉 sea:", [units[j]["key"] for j in sea_list[ul]])
print("제주시 sea:", [units[j]["key"] for j in sea_list[jj]])
print("river pairs sample:", [(units[a]["name"], units[b]["name"], n) for a, b, n in riverPairs[:12]])
print("seas sample:", {units[i]["name"]: seas[i] for i in range(N) if coast[i]} if "-v" in sys.argv else "")

json.dump(out, open(os.path.join(DATA, "graph.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("wrote graph.json", os.path.getsize(os.path.join(DATA, "graph.json")), "bytes")
