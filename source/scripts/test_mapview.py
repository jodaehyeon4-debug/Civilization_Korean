"""mapview 기능 시험(헤드리스 크롬): 모든 API를 한 번씩 불러 보고 콘솔 오류·성능 기록.
사용: python3 scripts/test_mapview.py  → shots/func_*.png, shots/func_report.json"""
import json, os
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SH = os.path.join(ROOT, "02_build", "shared")
URL = "file://" + os.path.join(SH, "demo_map.html")
OUT = os.path.join(SH, "shots")

STEPS = r"""
async (name) => {
  const MV = demo.MV, id = demo.id, map = demo.map, sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const log = [];
  const ok = (k, v) => log.push([k, v]);
  if (name === 'api') {
    demo.SCN.app1(); await sleep(200);
    // 채색 연출
    const u = id('37-안동시');
    MV.setUnitStyle(u, {fog: 'clear', paint: 0});
    await MV.focus(u, {zoom: 0.65, ms: 300});
    const t0 = performance.now();
    const pr = MV.paintSweep(u);
    await sleep(250);
    const mid = MV._state().paint[map.unitCells[u][map.unitCells[u].length - 1]];
    await pr;
    ok('paintSweep ms', Math.round(performance.now() - t0));
    ok('paint mid(last cell)', +mid.toFixed(2));
    ok('paint end', MV._state().paint[map.units[u].seatCell]);
    MV.setMarkers([{id: 'n1', kind: 'seal', unitId: u}, {id: 'p', kind: 'piece', unitId: u, faction: 'jujak', glyph: 'cavalry', hp: 7}]);
    await sleep(100);
    // 장기알 이동
    MV.setMarkers([{id: 'n1', kind: 'seal', unitId: u}, {id: 'p', kind: 'piece', unitId: map.neighbors(u)[0], faction: 'jujak', glyph: 'cavalry', hp: 7}]);
    await sleep(400);
    // 강조·레이어
    MV.highlight([u], 'select'); MV.highlight(map.neighbors(u), 'move'); MV.highlight([map.neighbors(u)[1]], 'attack');
    for (const L of ['terrain', 'rivers', 'climate', 'population', 'transport']) { MV.setLayer(L, demo.LAYERS[L]()); await sleep(80); }
    MV.setLayer(null);
    // 픽킹: 화면 가운데 고을
    const sc = MV.screenOfUnit(u);
    const cell = MV.renderer().pickCell(sc.x, sc.y + 6);
    ok('pick center unit', [map.units[u].name, cell >= 0 ? (map.cells.unit[cell] >= 0 ? map.units[map.cells.unit[cell]].name : 'sea') : 'none']);
    // 프리셋·시점
    await MV.setCameraPreset('jeju', 0); ok('view jeju', MV.getView());
    await MV.setView({tilt: 70, yaw: 50}, 0); ok('clamped tilt/yaw', [MV.getView().tilt, MV.getView().yaw]);
    await MV.setCameraPreset('all', 0);
    // 테마·품질·모드 전환
    MV.setTheme('app2'); await sleep(100); MV.setQuality('lite'); await sleep(150); MV.setQuality('full'); await sleep(150);
    ok('mode→2d', MV.setMode('2d')); await sleep(150);
    const c2 = MV.renderer().pickCell(200, 300); ok('2d pick', c2);
    ok('mode→3d', MV.setMode('3d')); await sleep(150);
    MV.setTheme('app1');
    MV.labels([{id: 'a', unitId: id('11-서울'), text: '서울', priority: 9}]);
    ok('stats', MV.stats());
    return log;
  }
  if (name === 'bench') {
    const out = {};
    for (const [th, q] of [['app1','full'],['app1','lite'],['app2','full'],['app2','lite']]) {
      MV.setTheme(th); MV.setQuality(q); th === 'app2' ? demo.SCN.app2() : demo.SCN.app1();
      await MV.setCameraPreset('metro', 0); await sleep(300);
      const b = await MV.renderer().bench(2500);
      out[th + '_' + q + '_metro'] = b;
      await MV.setCameraPreset('all', 0); await sleep(300);
      out[th + '_' + q + '_all'] = await MV.renderer().bench(2500);
    }
    MV.setMode('2d'); await sleep(200);
    out['2d'] = await MV.renderer().bench(2000);
    return out;
  }
}
"""

def main():
    import sys
    which = sys.argv[1:] or ["api", "bench"]
    rep = {}
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for name, vp in [x for x in (("api", (390, 844)), ("bench", (1366, 768))) if x[0] in which]:
            pg = b.new_page(viewport={"width": vp[0], "height": vp[1]})
            errs = []
            pg.on("console", lambda m: errs.append(m.type + ": " + m.text) if m.type in ("error", "warning") and "GPU stall" not in m.text else None)
            pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
            pg.goto(URL + "?mode=3d&noui")
            pg.wait_for_function("window.demo && demo.ready")
            res = pg.evaluate(STEPS, name)
            pg.screenshot(path=os.path.join(OUT, "func_" + name + ".png"))
            rep[name] = {"result": res, "console": errs}
            print(name, json.dumps(res, ensure_ascii=False, indent=0)[:3000])
            print("console:", errs)
            pg.close()
        b.close()
    rp = os.path.join(OUT, "func_report.json")
    old = json.load(open(rp)) if os.path.exists(rp) else {}
    old.update(rep)
    json.dump(old, open(rp, "w"), ensure_ascii=False, indent=1)

main()
