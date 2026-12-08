"""데모 페이지(02_build/shared/demo_map.html)가 file:// 로도 열리게 지도 데이터를 JS 한 파일로 묶음.
실행: python3 scripts/make_demo_data.py → 02_build/shared/demo_data.js"""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "02_build", "data")
pack = json.load(open(os.path.join(D, "map.pack.json"), encoding="utf-8"))
graph = json.load(open(os.path.join(D, "graph.json"), encoding="utf-8"))
rivers = json.load(open(os.path.join(D, "rivers.json"), encoding="utf-8"))
js = "window.DEMO_DATA = " + json.dumps({"pack": pack, "graph": graph, "rivers": rivers}, ensure_ascii=False, separators=(",", ":")) + ";\n"
out = os.path.join(ROOT, "02_build", "shared", "demo_data.js")
open(out, "w", encoding="utf-8").write(js)
print("wrote", out, len(js.encode()), "bytes")
