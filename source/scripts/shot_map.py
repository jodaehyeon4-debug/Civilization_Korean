"""mapview 데모를 헤드리스 크롬(WebGL swiftshader)으로 열어 스크린샷 + 콘솔 오류 + renderer.info 기록.
사용: python3 scripts/shot_map.py [이름=쿼리 ...]   (없으면 기본 세트)
결과: 02_build/shared/shots/*.png, shots/report.json"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHARED = os.path.join(ROOT, "02_build", "shared")
SHOTS = os.path.join(SHARED, "shots")
URL = "file://" + os.path.join(SHARED, "demo_map.html")

DEFAULT = [
    ("m_app1_full", (390, 844), "theme=app1&q=full&mode=3d&scn=app1&cam=metro&noui"),
    ("m_app2_full", (390, 844), "theme=app2&q=full&mode=3d&scn=app2&cam=metro&noui"),
    ("m_app1_lite", (390, 844), "theme=app1&q=lite&mode=3d&scn=app1&cam=metro&noui"),
    ("m_app1_2d", (390, 844), "theme=app1&q=full&mode=2d&scn=app1&cam=metro&noui"),
    ("d_app1_full", (1366, 768), "theme=app1&q=full&mode=3d&scn=app1&noui"),
    ("d_app2_full", (1366, 768), "theme=app2&q=full&mode=3d&scn=app2&noui"),
    ("d_app2_lite", (1366, 768), "theme=app2&q=lite&mode=3d&scn=app2&noui"),
    ("d_app2_2d", (1366, 768), "theme=app2&q=full&mode=2d&scn=app2&noui"),
]

def run(cases, bench=False):
    os.makedirs(SHOTS, exist_ok=True)
    rep = {}
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--allow-file-access-from-files"])
        for name, (w, h), qs in cases:
            ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=1)
            pg = ctx.new_page()
            errs = []
            pg.on("console", lambda m: errs.append(m.type + ": " + m.text) if m.type in ("error", "warning") else None)
            pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
            pg.goto(URL + "?" + qs)
            pg.wait_for_function("window.demo && window.demo.ready", timeout=60000)
            pg.wait_for_timeout(1500)
            stats = pg.evaluate("demo.MV.stats()")
            if bench:
                stats["bench"] = pg.evaluate("demo.MV.renderer().bench(3000)")
            out = os.path.join(SHOTS, name + ".png")
            pg.screenshot(path=out)
            rep[name] = {"viewport": [w, h], "query": qs, "stats": stats, "console": errs}
            print(name, json.dumps(stats, ensure_ascii=False), "errors:", len([e for e in errs if e.startswith(("error", "pageerror"))]))
            for e in errs:
                print("   ", e[:300])
            ctx.close()
        b.close()
    return rep

if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--bench"]
    bench = "--bench" in sys.argv
    if args:
        cases = []
        for a in args:
            nm, qs = a.split("=", 1)
            vp = (1366, 768) if nm.startswith("d_") else (390, 844)
            cases.append((nm, vp, qs))
    else:
        cases = DEFAULT
    rep = run(cases, bench)
    rp = os.path.join(SHOTS, "report.json")
    old = json.load(open(rp)) if os.path.exists(rp) else {}
    old.update(rep)
    json.dump(old, open(rp, "w"), ensure_ascii=False, indent=1)
