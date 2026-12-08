"""korea_hex.json → map.pack.json (셀 5배열을 base64 Uint8로).
실행: python3 scripts/compact_map.py   (프로젝트 루트에서)

map.pack.json 형식
  meta   : korea_hex meta + n(셀 수), fields 설명
  units  : [{id,key,name,sido,seat:[col,row],tiles}]   (adj는 graph.json의 land에 있음)
  straits: [[a,b], ...]
  cells  : {col, row, tc, unit, elev} 각각 base64 Uint8Array(길이 n)
     col, row : offset 좌표(odd-r)
     tc       : terrain(하위 4비트, 0큰바다 1얕은바다 2평야 3언덕 4산지 5높은산 6지도 밖 땅) | coast<<4
     unit     : 고을 id + 1 (0 = 바다/지도 밖)
     elev     : 고도(10m 단위, 0..255)
  셀 순서는 korea_hex.json cells와 같다(셀 번호 = 배열 인덱스).
"""
import base64, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "02_build", "data")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import maputil

d = json.load(open(os.path.join(DATA, "korea_hex.json"), encoding="utf-8"))
cells = d["cells"]
terr, coast, _ = maputil.classify(d)
n = len(cells)
cols = bytes(c[0] for c in cells)
rows = bytes(c[1] for c in cells)
tc = bytes(terr[i] | (coast[i] << 4) for i in range(n))
unit = bytes(c[3] + 1 for c in cells)
elev = bytes(min(255, max(0, c[5])) for c in cells)
b64 = lambda b: base64.b64encode(b).decode("ascii")
meta = dict(d["meta"])
meta["n"] = n
meta["terrain"] = meta["terrain"] + ["지도 밖 땅"]
meta["pack"] = "cells.* = base64 Uint8Array. tc = terrain | coast<<4, unit = id+1"
out = {
    "meta": meta,
    "units": [{k: u[k] for k in ("id", "key", "name", "sido", "seat", "tiles")} for u in d["units"]],
    "straits": d["straits"],
    "cells": {"col": b64(cols), "row": b64(rows), "tc": b64(tc), "unit": b64(unit), "elev": b64(elev)},
}
# 왕복 검사
for name, src in (("col", cols), ("row", rows), ("unit", unit)):
    assert base64.b64decode(out["cells"][name]) == src
assert all(cells[i][3] + 1 == unit[i] for i in range(n))
p = os.path.join(DATA, "map.pack.json")
json.dump(out, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("cells", n, "nk", sum(1 for t in terr if t == 6), "coast", sum(coast), "wrote", p, os.path.getsize(p), "bytes")
