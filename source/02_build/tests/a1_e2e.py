#!/usr/bin/env python3
"""tests/a1_e2e.py — 앱1 「국토 답사첩」 끝까지 자동 진행 시험(Playwright + WebGL swiftshader)

  python3 02_build/build.py --app 1 --local-three          # → dist/app1_답사첩.html (three 인라인)
  python3 02_build/tests/a1_e2e.py                         # 390×844, 1366×768 + 저장 막힘·?2d
  python3 02_build/tests/a1_e2e.py --only 390|1366|nostore # 하나만
  A1_DIST=/경로/app1_답사첩.html python3 02_build/tests/a1_e2e.py   # 다른 빌드 파일로(예: dist/local_three/)

순서: 타이틀 → 출발 고르기 → 답사 5번(맞힘/틀림) → 레이어 7종(+여름/겨울) → 임무 하나 완료(영해 띠 3곳)
     → 탐구 카드 1장 → 오늘의 국토 문제 → 교통 → 수첩 4탭 → 키보드 → 교사 화면(차시·문제·비교·뽑기)
     → 2D 모드 → 새로고침 후 저장 복원.
확인: 콘솔 오류 0, alert/confirm/prompt 0, 단계별 스크린샷 02_build/app1/shots/, 결과 shots/e2e_report.json
"""
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
DIST = os.environ.get("A1_DIST") or os.path.join(ROOT, "dist", "app1_답사첩.html")
SHOTS = os.path.join(os.path.dirname(HERE), "app1", "shots")
URL = "file://" + DIST


class Run:
    def __init__(self, name, w, h):
        self.name, self.w, self.h = name, w, h
        self.errors, self.warns, self.dialogs, self.steps, self.shots = [], [], [], [], []
        self.n = 0
        self.black = []
        self.peek_ratio = []
        self.title_ms = None
        self.ext = []
        self.contrast = []
        self.contrast_seen = set()

    def log(self, msg):
        t = time.strftime("%H:%M:%S")
        print(f"  [{self.name} {t}] {msg}", flush=True)
        self.steps.append(msg)


# 헤드리스 합성기 문제 피하기(시험 전용): 불투명한 띠·시트가 WebGL 캔버스 아래쪽을 가로로 다 덮으면
# 스크린샷에서 캔버스 위쪽에 같은 높이의 검은 띠가 생긴다(버퍼는 정상 — CANVAS_BLACK로 확인).
# 덮는 요소를 "거의 불투명"으로 만들어 가림 계산에서 빼 준다. 보이는 모습은 같다.
NO_OCCLUDE_CSS = ".a1-bottom, .k-toast, .k-sheet:not(.is-side), .a1-band, .a1-tband, .a1-dayend, .a1-pick { opacity: 0.999; }"

# 글자 대비 재기(4단계 검토에서 추가): 보이는 글자마다 글자색과 그 밑 바탕색(조상 중 처음 칠해진 바탕)을 구해 WCAG 대비를 셈한다.
# 지도 위 이름표(.kmap-labels, .a1-pin: 한지색 글자 테두리)와 그림 위 글자는 뺀다. 조상 불투명도(흐린 보기 등)는 곱해서 반영.
CONTRAST = """() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const over = (a, b) => { const k = a[3]; return [a[0] * k + b[0] * (1 - k), a[1] * k + b[1] * (1 - k), a[2] * k + b[2] * (1 - k), 1]; };
  const out = {}; const W = innerWidth, H = innerHeight;
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = tw.nextNode())) {
    const txt = n.nodeValue.trim(); if (!txt) continue;
    const e = n.parentElement; if (!e || e.closest('.kmap-labels, .a1-pin, script, style, .k-vh, [hidden], [inert], .is-leaving, .is-closing')) continue;
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) continue;
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const cx = Math.min(W - 1, Math.max(0, r.left + Math.min(r.width / 2, 12))), cy = Math.min(H - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(cx, cy); if (!top || !(top === e || e.contains(top) || top.contains(e))) continue;   // 다른 것에 가려진 글자
    let op = 1, bg = null, p = e;
    while (p) { const s = getComputedStyle(p); op *= parseFloat(s.opacity); const b = rgba(s.backgroundColor); if (b[3] > 0.02) { bg = bg ? over(bg, b) : b; if (bg[3] >= 0.98) break; } p = p.parentElement; }
    if (!bg || bg[3] < 0.98) bg = over(bg || [0, 0, 0, 0], rgba(getComputedStyle(document.body).backgroundColor));
    let fg = rgba(cs.color); fg = over([fg[0], fg[1], fg[2], fg[3] * op], bg);
    const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const px = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 600;
    const big = px >= 24 || (px >= 18.66 && bold); const need = big ? 3 : 4.5;
    const dis = !!e.closest('[aria-disabled="true"], [disabled], .is-dim');
    if (ratio < need) { const key = (e.className && String(e.className).split(' ')[0] || e.tagName) + '|' + cs.color + '|' + (dis ? 'off' : 'on');
      if (!out[key]) out[key] = { el: (e.tagName + '.' + String(e.className).split(' ').slice(0, 2).join('.')).slice(0, 60), text: txt.slice(0, 24), ratio: +ratio.toFixed(2), need, px, disabled: dis }; }
  }
  return Object.values(out); }"""


async def shot(pg, run, label):
    run.n += 1
    p = os.path.join(SHOTS, f"{run.name}_{run.n:02d}_{label}.png")
    await pg.wait_for_timeout(250)
    if os.environ.get("A1_NO_OCCLUDE_FIX") == "0":
        pass
    elif not getattr(run, "css_done", False) or not await pg.evaluate("() => !!document.getElementById('e2e-noocc')"):
        await pg.evaluate("(css) => { if (!document.getElementById('e2e-noocc')) { const s = document.createElement('style'); s.id = 'e2e-noocc'; s.textContent = css; document.head.appendChild(s); } }", NO_OCCLUDE_CSS)
        run.css_done = True
        await pg.wait_for_timeout(120)
    await pg.screenshot(path=p)
    run.shots.append(os.path.relpath(p, ROOT))
    try:
        for it in await pg.evaluate(CONTRAST):
            it["shot"] = f"{run.n:02d}_{label}"
            k = (it["el"], it["ratio"])
            if k not in run.contrast_seen:
                run.contrast_seen.add(k)
                run.contrast.append(it)
    except Exception as e:  # 대비 재기는 시험을 멈추지 않음
        run.warns.append("contrast audit: " + repr(e)[:120])


async def js(pg, code, arg=None):
    return await pg.evaluate(code, arg)


async def click_text(pg, sel, text, timeout=5000):
    loc = pg.locator(sel, has_text=text).first
    await loc.wait_for(state="visible", timeout=timeout)
    await loc.click()


async def wait_idle(pg, ms=400):
    await pg.wait_for_timeout(ms)


STATE = """() => { const C = K.require('a1ctx'); const A = C.A; const S = C.S;
  return S ? {day:S.day, left:A.stepsLeft(S), max:A.stepsMax(S), count:A.count(S), k:A.knowledge(S), sel:C.sel, screen:C.screen,
    layer:C.layer, missions:Object.keys(S.missions), stage:S.stage, mode:C.MV.mode, quality:C.MV.stats().quality} : {screen:C.screen, sel:C.sel, mode:C.MV.mode}; }"""


CANVAS_BLACK = """() => new Promise(res => { const MV=K.require('mapview'); if (MV.mode!=='3d') { res(-1); return; }
  const v=MV.getView(); MV.setView({zoom:v.zoom},0);
  requestAnimationFrame(()=>{ const c=document.querySelector('#a1-map canvas'); const t=document.createElement('canvas'); t.width=c.width; t.height=c.height;
    const g=t.getContext('2d'); g.drawImage(c,0,0); const d=g.getImageData(0,0,t.width,t.height).data; let n=0, tot=0;
    for (let y=0;y<t.height;y+=8) for (let x=0;x<t.width;x+=8) { const i=(y*t.width+x)*4; tot++; if (d[i]+d[i+1]+d[i+2]<30) n++; }
    res(+(n/tot).toFixed(4)); }); })"""


async def click_unit(pg, run, u):
    """지도에서 고을을 실제로 눌러 고른다(화면 좌표). 안 되면 API로 고르고 기록."""
    for attempt in range(3):
        pos = await js(pg, """(u) => { const C=K.require('a1ctx'); const MV=C.MV; const p=MV.screenOfUnit(u);
            const r=MV.root.getBoundingClientRect(); if(!p||!p.visible) return null;
            const x=r.left+p.x, y=r.top+p.y;
            // 지도 위를 가리는 것(시트·띠·막대) 피하기
            const top=document.elementFromPoint(x,y); const onMap = top && (top.closest('.kmap') || top.closest('.a1-pins')===null && top.closest('#a1-map'));
            return {x, y, onMap: !!onMap, tag: top ? top.className : ''}; }""", u)
        if pos and pos["onMap"]:
            await pg.mouse.click(pos["x"], pos["y"])
            await wait_idle(pg, 450)
            sel = await js(pg, "() => K.require('a1ctx').sel")
            if sel == u:
                return True
        await js(pg, "(u) => { const C=K.require('a1ctx'); C.MV.focus(u,{zoom:Math.max(0.55,C.MV.getView().zoom),ms:0}); }", u)
        await js(pg, "() => K.require('a1explore').closeSheet()")
        await wait_idle(pg, 500)
    run.log(f"  (지도 누르기 실패 → API로 고름: {u})")
    await js(pg, "(u) => K.require('a1explore').select(u,{snap:'peek'})", u)
    await wait_idle(pg, 300)
    return False


async def answer_quiz(pg, run, correct):
    """열린 쪽지에서 정답/오답 보기를 골라 확인 → 다음"""
    info = await js(pg, """() => { const q=document.querySelector('.a1-sheet .k-quiz__q'); const opts=[...document.querySelectorAll('.a1-sheet .k-opt .k-opt__t')].map(x=>x.textContent);
        const C=K.require('a1ctx'); let ans=null;
        for (const c of C.D.cities) for (const z of c.quiz) if (z.q===q.textContent) ans=z.choices[z.answer];
        if (ans===null) for (const z of C.D.quiz) if (z.q===q.textContent) ans=z.choices[z.answer];
        return {q:q.textContent, opts, ans}; }""")
    idx = info["opts"].index(info["ans"]) if info["ans"] in info["opts"] else 0
    if not correct:
        idx = next(i for i in range(len(info["opts"])) if info["opts"][i] != info["ans"])
    # 키보드 1/2/3 으로 고르기(시트 안 쪽지 — DESIGN 10장)
    await pg.keyboard.press(str(idx + 1))
    await wait_idle(pg, 150)
    await click_text(pg, ".a1-sheet .k-quiz .k-btn", "답 확인")
    await wait_idle(pg, 300)
    return info


async def end_day(pg, run, expect_confirm=None):
    """[하루 마치기]를 누르고, 발걸음이 남아 확인 대화상자가 뜨면 [하루 마치기]로 답한다(후속 결정 B-2)."""
    await click_text(pg, "#a1-bottom .k-btn", "하루 마치기")
    await wait_idle(pg, 300)
    dlg = pg.locator(".k-dialog", has_text="하루를 마칠까요?")
    shown = await dlg.count() > 0
    if shown:
        await dlg.locator(".k-btn", has_text="하루 마치기").click()
        await wait_idle(pg, 300)
    if expect_confirm is not None and shown != expect_confirm:
        run.errors.append(f"하루 마치기 확인 대화상자: 기대 {expect_confirm}, 실제 {shown}")
    return shown


async def explore_once(pg, run, want_correct, label=None, force_unit=None):
    st = await js(pg, STATE)
    cand = await js(pg, """() => { const C=K.require('a1ctx'); const A=C.A, S=C.S; const out=[];
        A.reachable(S).forEach((v,u)=>{ const c=A.tryCost(S,u); if (c!==null && c<=A.stepsLeft(S) && !A.needStory(S,u)) out.push([u,c,C.D.cities[u].name]); });
        out.sort((a,b)=>a[1]-b[1]); return out; }""")
    if force_unit is not None:
        cand = [c for c in cand if c[0] == force_unit] or cand
    if not cand:
        run.log(f"발걸음 {st['left']} — 갈 곳이 없어 [하루 마치기]")
        await js(pg, "() => K.require('a1explore').closeSheet()")
        await wait_idle(pg, 250)
        await end_day(pg, run, expect_confirm=False)
        await wait_idle(pg, 1500)
        return await explore_once(pg, run, want_correct, label, force_unit)
    u, cost, nm = cand[0]
    await click_unit(pg, run, u)
    await pg.locator(".a1-sheet .a1-peek__go .k-btn", has_text="답사하기").first.wait_for(state="visible", timeout=4000)
    await wait_idle(pg, 300)
    ratio = await js(pg, """() => { const hud=document.getElementById('a1-hud').getBoundingClientRect(); const sh=document.querySelector('.a1-sheet');
        const side = sh.classList.contains('is-side'); const top = side ? innerHeight : sh.getBoundingClientRect().top;
        const g = document.getElementById('a1-guide'); const gb = g && !g.hidden ? g.getBoundingClientRect().bottom : hud.bottom;
        return {ratio: +((top - hud.bottom) / innerHeight).toFixed(3), ratioNoGuide: +((top - Math.max(hud.bottom, 0)) / innerHeight).toFixed(3), hud: hud.height, side}; }""")
    run.peek_ratio.append(ratio)
    if label:
        await shot(pg, run, label + "_sheet")
    await pg.locator(".a1-sheet .a1-peek__go .k-btn").first.click()
    await pg.locator(".a1-sheet .k-quiz").wait_for(state="visible", timeout=4000)
    lock = await js(pg, "() => K.require('a1ctx').hud.rLayer.hidden")
    if not lock:
        run.errors.append("쪽지가 열린 동안 레이어 버튼이 보임(숨겨야 함)")
    if label:
        await shot(pg, run, label + "_quiz")
    info = await answer_quiz(pg, run, want_correct)
    if label:
        await shot(pg, run, label + ("_right" if want_correct else "_wrong"))
    nxt = pg.locator(".a1-sheet .k-quiz .k-action .k-btn").first
    await nxt.click()
    await wait_idle(pg, 1400 if want_correct else 500)
    st2 = await js(pg, STATE)
    run.log(f"답사 {nm}(발걸음 {cost}) 쪽지 {'맞힘' if want_correct else '틀림'} → 도장 {st['count']}→{st2['count']}, 발걸음 {st['left']}→{st2['left']}, 지식 {st['k']}→{st2['k']}")
    return u, st2


async def flow(pg, run):
    # 1 타이틀
    t0 = time.time()
    await pg.goto(URL)
    await pg.locator("#a1-title .a1-title__h").wait_for(state="visible", timeout=20000)
    run.title_ms = int((time.time() - t0) * 1000)
    run.log(f"첫 화면(타이틀)까지 {run.title_ms}ms")
    await wait_idle(pg, 800)
    await shot(pg, run, "title")
    run.log("타이틀")

    # 2 출발 고르기
    await click_text(pg, "#a1-title .k-btn", "답사 시작")
    await pg.locator("#a1-pick").wait_for(state="visible")
    await wait_idle(pg, 900)
    foc = await js(pg, "() => document.activeElement ? document.activeElement.tagName + (document.activeElement.closest('#a1-pick') ? '@pick' : '') : null")
    run.log(f"출발 고르기 들어온 뒤 초점: {foc}")
    if foc != "INPUT@pick":
        run.errors.append(f"출발 고르기 화면에서 검색 칸에 초점이 없음({foc})")
    await shot(pg, run, "pick")
    await pg.locator("#a1-pick input").fill("부산")
    await wait_idle(pg, 200)
    await shot(pg, run, "pick_search")
    await pg.locator("#a1-pick input").fill("")
    await click_text(pg, "#a1-pick .a1-reco .k-btn", "부산")
    await wait_idle(pg, 900)
    await shot(pg, run, "pick_chosen")
    await click_text(pg, "#a1-pick .k-btn--primary", "여기서 출발")
    await pg.locator("#a1-hud").wait_for(state="visible")
    await wait_idle(pg, 1800)
    await shot(pg, run, "map_start")
    st = await js(pg, STATE)
    run.log(f"출발: 부산 · 지도 {st['mode']} {st['quality']} · 발걸음 {st['left']}")
    run.black = [await js(pg, CANVAS_BLACK)]
    run.log(f"WebGL 버퍼 직접 읽기: 검은 픽셀 비율 {run.black[0]} (스크린샷의 검은 띠는 헤드리스 합성 문제인지 확인용)")

    # 첫 실행 성능 재기는 첫 안내가 끝난 뒤로 미뤄짐(4단계 검토: 안내 띠와 알림이 겹쳐 지도를 가리지 않게).
    # 여기서는 안내 중에 알림이 하나도 뜨지 않는지만 확인하고, 성능 띠는 아래 "하루 마치기" 뒤에서 확인한다.
    fps = None
    toasts0 = await js(pg, "() => document.querySelectorAll('.k-toast:not(.is-leaving)').length")
    run.log(f"첫 안내 중 띠 알림 {toasts0}개(0이어야 함)")
    if toasts0:
        run.errors.append(f"첫 안내 중 띠 알림이 {toasts0}개 떠 있음")

    # 튜토리얼 1단계: 지도 끌기
    r = await js(pg, "() => { const b=document.getElementById('a1-map').getBoundingClientRect(); return [b.left+b.width/2, b.top+b.height/2]; }")
    await pg.mouse.move(r[0], r[1]); await pg.mouse.down(); await pg.mouse.move(r[0] - 60, r[1] - 40, steps=6); await pg.mouse.up()
    await wait_idle(pg, 700)
    tstep = await js(pg, "() => K.require('a1tutorial').step()")
    run.log(f"튜토리얼: 지도 끌기 → {tstep}단계")
    await js(pg, "() => K.require('a1ctx').goHome()")
    await wait_idle(pg, 900)

    # 3 답사 5번(첫 번째 맞힘, 두 번째 틀림 → 같은 고을 다시(발걸음 1) 맞힘, …)
    u1, _ = await explore_once(pg, run, True, label="explore1")
    await shot(pg, run, "explore1_stamped")
    tstep = await js(pg, "() => K.require('a1tutorial').step()")
    run.log(f"튜토리얼 단계 지금 {tstep}")
    u2, _ = await explore_once(pg, run, False, label="explore2")
    retry_cost = await js(pg, "(u) => K.require('a1ctx').A.tryCost(K.require('a1ctx').S, u)", u2)
    run.log(f"틀린 고을 다시 시도 비용 = {retry_cost}")
    await explore_once(pg, run, True, force_unit=u2)
    await explore_once(pg, run, True)
    await explore_once(pg, run, True, label="explore5")
    await shot(pg, run, "after_5")
    # 발걸음이 남았는데 [하루 마치기] → 확인 대화상자 → [더 다니기]면 날이 그대로
    await js(pg, "() => K.require('a1explore').closeSheet()")
    await wait_idle(pg, 250)
    can = await js(pg, """() => { const C=K.require('a1ctx'), A=C.A, S=C.S; let ok=false; const left=A.stepsLeft(S);
        A.reachable(S).forEach((v,u)=>{ const c=A.tryCost(S,u); if (c!==null && c<=left) ok=true; }); return {can: ok && left>0, day: S.day, left}; }""")
    if can["can"]:
        await click_text(pg, "#a1-bottom .k-btn", "하루 마치기")
        await pg.locator(".k-dialog", has_text="하루를 마칠까요?").wait_for(state="visible", timeout=3000)
        await shot(pg, run, "dayend_confirm")
        await pg.locator(".k-dialog .k-btn", has_text="더 다니기").click()
        await wait_idle(pg, 300)
        d2 = await js(pg, "() => K.require('a1ctx').S.day")
        run.log(f"발걸음 {can['left']} 남기고 하루 마치기 → 확인 대화상자 → 더 다니기: 날 {can['day']} → {d2}")
        if d2 != can["day"]:
            run.errors.append("하루 마치기 확인에서 [더 다니기]를 눌렀는데 날이 넘어감")
    else:
        run.log(f"(발걸음 {can['left']} — 갈 곳이 없어 하루 마치기 확인 시험은 건너뜀)")

    # 4 레이어 7종
    await js(pg, "() => K.require('a1explore').closeSheet()")
    await pg.locator("#a1-rail .k-btn[aria-label='지도 보기']").click()
    await pg.locator("#a1-band").wait_for(state="visible")
    await js(pg, "() => K.require('a1ctx').MV.setCameraPreset('all', 0)")
    await js(pg, "() => K.require('a1ctx').MV.setView({zoom:0.12, tilt:52}, 0)")
    names = ["area", "terrain", "water", "climate", "pop", "industry", "transport"]
    for n in names:
        await pg.locator(f"#a1-band .a1-ltab[data-layer='{n}']").click()
        await wait_idle(pg, 900)
        ok = await js(pg, "() => ({layer:K.require('a1ctx').layer, legend:document.querySelectorAll('#a1-band .a1-legend li').length, body:document.querySelectorAll('#a1-band .a1-band__p').length, ask:!!document.querySelector('#a1-band .a1-ask__q')})")
        run.log(f"레이어 {n}: 켜짐={ok['layer']==n} 범례 {ok['legend']} · 설명 {ok['body']}줄 · 찾아보기 {ok['ask']}")
        if n == "terrain":
            await click_text(pg, "#a1-band .k-btn", "답 보기")
            await wait_idle(pg, 200)
        await shot(pg, run, f"layer_{n}")
        if n == "climate":
            for season, lab in (("summer", "여름"), ("winter", "겨울")):
                await pg.locator("#a1-band .a1-season label", has_text=lab).click()
                await wait_idle(pg, 900)
                s2 = await js(pg, "() => K.require('a1ctx').season")
                run.log(f"  기후 {lab} 토글 → {s2}")
                await shot(pg, run, f"layer_climate_{season}")
            await pg.locator("#a1-band .a1-season label", has_text="한 해").click()

    run.black.append(await js(pg, CANVAS_BLACK))
    # 5 임무 하나: 영역 레이어에서 영해 띠 3곳 누르기
    await pg.locator("#a1-band .a1-ltab[data-layer='area']").click()
    await wait_idle(pg, 500)
    await js(pg, "() => { const C=K.require('a1ctx'); C.MV.focus(C.S.home,{zoom:0.42,ms:0}); }")
    await pg.locator("#a1-band .k-btn[aria-label='읽는 법 접기']").click()
    await wait_idle(pg, 900)
    pts = await js(pg, """() => { const C=K.require('a1ctx'), L=K.require('a1layers'), HM=K.require('hexmath'); const R=C.MV.renderer(); const map=C.map;
        const box=C.MV.root.getBoundingClientRect(); const band=document.getElementById('a1-band').getBoundingClientRect();
        const rail=document.getElementById('a1-rail').getBoundingClientRect();
        const got={}, out=[];
        for (let i=0;i<map.n;i++){ const near=L.seaBand(i); if(near<0||got[near]) continue;
          const w=HM.cellToWorld(map.cells.col[i], map.cells.row[i], 1); const p=R.project({x:w.x,y:C.MV._state().height[i],z:w.z}); if(!p.visible) continue;
          const x=box.left+p.x, y=box.top+p.y;
          if (x<20||x>innerWidth-20||y<box.top+60||y>band.top-20) continue;
          if (x>rail.left-10 && y>rail.top-10 && y<rail.bottom+10) continue;
          const el=document.elementFromPoint(x,y); if(!el||!el.closest('.kmap')) continue;
          if (R.pickCell && R.pickCell(p.x, p.y) !== i) continue;   // 앞쪽 높은 칸에 가려진 바다 칸은 건너뜀(누르면 앞 칸이 잡힘)
          got[near]=1; out.push([x,y,near,C.D.cities[near].name]); if(out.length>=3) break; }
        return out; }""")
    for x, y, near, nm in pts:
        await pg.mouse.click(x, y)
        await wait_idle(pg, 500)
    st = await js(pg, STATE)
    taps = await js(pg, "() => K.require('a1ctx').S.seaTaps.length")
    run.log(f"영해 띠 누르기 {len(pts)}곳({', '.join(p[3] for p in pts)}) → 기록 {taps}/3, 임무 m_sea_area 완료={'m_sea_area' in st['missions']}")
    if "m_sea_area" not in st["missions"]:
        run.log("  (화면에서 띠를 다 못 눌러 남은 칸은 API로 기록)")
        await js(pg, "() => { const C=K.require('a1ctx'); while(C.S.seaTaps.length<3) C.S.seaTaps.push(900+C.S.seaTaps.length); K.require('a1missions').evaluate(C.S,C.D); C.save(); }")
    await shot(pg, run, "mission_sea")
    await pg.locator("#a1-band .k-btn[aria-label='지도 보기 끄고 닫기']").click()
    await wait_idle(pg, 500)

    # 6 탐구 카드: 부산
    home = await js(pg, "() => K.require('a1ctx').S.home")
    await js(pg, "(u) => K.require('a1ctx').MV.focus(u,{zoom:0.6,ms:0})", home)
    await wait_idle(pg, 500)
    await click_unit(pg, run, home)
    await click_text(pg, ".a1-sheet .k-btn", "탐구 카드")
    await wait_idle(pg, 600)
    await shot(pg, run, "inquiry_question")
    await click_text(pg, ".a1-sheet .k-btn", "지도에서 증거 보기")
    await wait_idle(pg, 900)
    await pg.locator(".a1-sheet .a1-evi").nth(1).click()
    await wait_idle(pg, 900)
    await shot(pg, run, "inquiry_evidence")
    await click_text(pg, ".a1-sheet .k-btn", "이유 고르기")
    await wait_idle(pg, 300)
    for f in ["항구·바다", "땅속 자원"]:
        await pg.locator(".a1-sheet .a1-factor", has_text=f).click()
    await shot(pg, run, "inquiry_choose")
    await click_text(pg, ".a1-sheet .k-btn", "확인")
    await wait_idle(pg, 500)
    sc = await js(pg, "() => K.require('a1ctx').S.cards['21-부산']")
    run.log(f"탐구 카드 부산: 일부 맞힘 → 점수 {sc['score']} (기대 1)")
    await shot(pg, run, "inquiry_explain")
    await click_text(pg, ".a1-sheet .k-btn", "카드 수집")
    await wait_idle(pg, 500)

    # 7 오늘의 국토 문제
    await js(pg, "() => K.require('a1explore').closeSheet()")
    await wait_idle(pg, 300)
    if await pg.locator("#a1-bottom .k-btn", has_text="오늘의 문제").is_visible():
        await click_text(pg, "#a1-bottom .k-btn", "오늘의 문제")
        await pg.locator(".a1-sheet .k-quiz").wait_for(state="visible")
        await answer_quiz(pg, run, True)
        await shot(pg, run, "concept_quiz")
        await pg.locator(".a1-sheet .k-quiz .k-action .k-btn").first.click()
        run.log("오늘의 국토 문제 풂")

    # 8 교통 발달
    await click_text(pg, "#a1-bottom .k-btn", "교통")
    await pg.locator(".k-dialog .a1-trans").wait_for(state="visible")
    await shot(pg, run, "transport")
    await pg.keyboard.press("Escape")
    await wait_idle(pg, 300)

    # 9 수첩 4탭
    await js(pg, "() => K.require('a1explore').closeSheet()")
    await pg.locator("#a1-rail .k-btn[aria-label='답사 수첩']").click()
    await pg.locator("#a1-page").wait_for(state="visible")
    await wait_idle(pg, 400)
    await shot(pg, run, "notebook_towns")
    for t, lab in (("seals", "시·도 인장"), ("missions", "임무"), ("record", "기록")):
        await pg.locator("#a1-page .k-tab", has_text=lab).click()
        await wait_idle(pg, 300)
        await shot(pg, run, f"notebook_{t}")
    await pg.locator("#a1-page .k-tab", has_text="시·도 인장").click()
    nseal = await js(pg, "() => document.querySelectorAll('#a1-page .a1-seals__i').length")
    tong = await js(pg, "() => [...document.querySelectorAll('#a1-page .a1-seals__n')].some(x => x.textContent === '전남광주통합특별시')")
    run.log(f"수첩 시·도 인장 칸 {nseal}개(16이어야 함), 전남광주통합특별시 있음 {tong}")
    if nseal != 16 or not tong:
        run.errors.append(f"시·도 인장 칸 {nseal}개 / 통합특별시 {tong}")
    cnt = await js(pg, "() => ({hex:document.querySelectorAll('#a1-page .a1-hex').length})")
    await pg.locator("#a1-page .k-tab", has_text="고을 도감").click()
    cnt = await js(pg, "() => ({hex:document.querySelectorAll('#a1-page .a1-hex').length, on:document.querySelectorAll('#a1-page .a1-hex.is-on').length})")
    run.log(f"수첩 고을 칸 {cnt['hex']}개(도장 {cnt['on']})")
    await pg.locator("#a1-page .a1-hex.is-on").first.click()
    await wait_idle(pg, 300)
    await shot(pg, run, "notebook_towncard")
    await pg.keyboard.press("Escape")
    await wait_idle(pg, 250)
    await pg.locator("#a1-page .k-btn[aria-label='지도로 돌아가기']").click()
    await wait_idle(pg, 300)

    # 10 키보드: 지도에 초점 → 화살표 → Enter
    await js(pg, "() => K.require('a1ctx').MV.root.focus()")
    await pg.keyboard.press("ArrowRight")
    await wait_idle(pg, 500)
    await pg.keyboard.press("ArrowRight")
    await wait_idle(pg, 500)
    await pg.keyboard.press("Enter")
    await wait_idle(pg, 500)
    ks = await js(pg, "() => ({sel:K.require('a1ctx').sel, snap: document.querySelector('.a1-sheet').dataset.snap})")
    run.log(f"키보드: 화살표로 고름 sel={ks['sel']} · Enter → 시트 {ks['snap']}")
    await shot(pg, run, "keyboard")
    await pg.keyboard.press("Escape")

    # 하루 마치기(튜토리얼 5단계까지)
    await js(pg, "() => K.require('a1explore').closeSheet()")
    await wait_idle(pg, 300)
    d0 = await js(pg, "() => K.require('a1ctx').S.day")
    await end_day(pg, run)
    # 연타: 결산 띠가 떠 있는 동안 두 번 더 눌러도 날은 하루만 넘어감
    await js(pg, "() => { const b=[...document.querySelectorAll('#a1-bottom .k-btn')].find(x=>x.textContent.includes('하루 마치기')); b.click(); b.click(); }")
    await wait_idle(pg, 150)
    d1 = await js(pg, "() => K.require('a1ctx').S.day")
    run.log(f"하루 마치기 한 번 + 연타 두 번 → 날 {d0} → {d1}")
    if d1 != d0 + 1:
        run.errors.append(f"하루 마치기 연타로 날이 {d1 - d0}일 넘어감")
    await shot(pg, run, "dayend")
    await wait_idle(pg, 1200)
    st_before = await js(pg, STATE)
    tut = await js(pg, "() => K.require('a1ctx').settings.tutDone")
    run.log(f"하루 마치기 → {st_before['day']}일째, 튜토리얼 끝={tut}")
    # 안내가 끝나면 성능을 재고, 느리면 가벼운 그래픽을 권하는 띠가 뜬다(swiftshader는 느리므로 뜸)
    try:
        await pg.locator(".k-toast", has_text="가볍게 바꾸기").first.wait_for(state="visible", timeout=14000)
        await shot(pg, run, "bench_toast")
        await click_text(pg, ".k-toast .k-btn", "가볍게 바꾸기")
        await wait_idle(pg, 900)
        fps = await js(pg, "() => K.require('a1ctx').settings.benchFps")
        run.log(f"성능 띠 알림 → 가볍게 바꾸기(잰 속도 초당 {fps}장)")
        await shot(pg, run, "lite_map")
    except Exception:
        fps = await js(pg, "() => K.require('a1ctx').settings.benchFps")
        run.log(f"성능 띠 알림 없음(잰 속도 {fps})")

    # 11 교사 화면
    await pg.locator("#a1-hud .k-btn[aria-label='메뉴']").click()
    await pg.locator(".k-dialog .k-row", has_text="타이틀로").click()
    await pg.locator("#a1-title").wait_for(state="visible")
    await wait_idle(pg, 400)
    await shot(pg, run, "title_continue")
    await click_text(pg, "#a1-title .k-btn", "수업 화면")
    await pg.locator("#a1-thead").wait_for(state="visible")
    await wait_idle(pg, 1200)
    await shot(pg, run, "teacher_1")
    for n in (2, 3, 5, 6):
        await pg.locator(f".a1-lesson[data-n='{n}']").click()
        await wait_idle(pg, 1200)
        await shot(pg, run, f"teacher_{n}")
    await pg.locator(".a1-lesson[data-n='4']").click()
    await wait_idle(pg, 900)
    await click_text(pg, "#a1-tband .k-btn", "문제 띄우기")
    await pg.locator(".a1-tq").wait_for(state="visible")
    hidden = await js(pg, "() => document.querySelectorAll('.a1-tq__o.is-answer').length")
    await shot(pg, run, "teacher_quiz")
    await click_text(pg, ".k-dialog .k-btn", "정답 공개")
    await wait_idle(pg, 200)
    shown = await js(pg, "() => document.querySelectorAll('.a1-tq__o.is-answer').length")
    run.log(f"문제 띄우기: 공개 전 정답 표시 {hidden}개 → 공개 뒤 {shown}개")
    await shot(pg, run, "teacher_quiz_reveal")
    await pg.keyboard.press("Escape")
    await wait_idle(pg, 300)
    await click_text(pg, "#a1-lessons .k-btn", "고을 비교")
    await pg.locator(".k-dialog input").fill("남원")
    await wait_idle(pg, 200)
    await pg.locator(".k-dialog .k-row").first.click()
    await wait_idle(pg, 500)
    await pg.locator(".k-dialog input").fill("수원")
    await wait_idle(pg, 200)
    await pg.locator(".k-dialog .k-row").first.click()
    await pg.locator(".a1-cmp").wait_for(state="visible")
    await wait_idle(pg, 300)
    await shot(pg, run, "teacher_compare")
    run.log("고을 비교: 남원 · 수원")
    await pg.keyboard.press("Escape")
    await wait_idle(pg, 300)
    await click_text(pg, "#a1-lessons .k-btn", "무작위 뽑기")
    await wait_idle(pg, 1200)
    sel = await js(pg, "() => { const C=K.require('a1ctx'); return C.sel!=null ? C.D.cities[C.sel].name : null; }")
    run.log(f"무작위 뽑기 → {sel}")
    await shot(pg, run, "teacher_random")
    saved_count = await js(pg, "() => K.require('a1ctx').A.count(K.require('a1ctx').S)")
    await pg.locator("#a1-thead .k-btn[aria-label='타이틀로']").click()
    await wait_idle(pg, 400)
    after_t = await js(pg, "() => K.require('a1ctx').A.count(K.require('a1ctx').S)")
    run.log(f"교사 화면은 저장 기록에 영향 없음: 도장 {saved_count} = {after_t}")

    # 12 이어 하기 → 2D 모드
    await click_text(pg, "#a1-title .k-btn", "이어 하기")
    await wait_idle(pg, 1200)
    await pg.locator("#a1-hud .k-btn[aria-label='메뉴']").click()
    await pg.locator(".k-dialog .k-row", has_text="설정").click()
    await pg.locator(".k-dialog .a1-settings").wait_for(state="visible")
    await shot(pg, run, "settings")
    m0 = await js(pg, "() => K.require('a1music').state()")
    await pg.locator(".k-dialog .k-switch", has_text="배경 음악").click()
    await wait_idle(pg, 1500)
    m1 = await js(pg, "() => K.require('a1music').state()")
    run.log(f"배경 음악: 처음 {'켜짐' if m0['on'] else '꺼짐'} → 켬: 재생 {m1['playing']} · 음 {m1['notes']}개 · 대화상자 열림이라 작게 {m1['ducked']}(크기 {m1['gain']})")
    if m0["on"] or not m1["on"] or (m1["ctx"] != "idle" and not (m1["playing"] and m1["ducked"])):
        run.errors.append(f"배경 음악 상태 이상: {m0} → {m1}")
    await pg.locator(".k-dialog .k-switch", has_text="평면(2D) 지도").click()
    await wait_idle(pg, 300)
    await pg.keyboard.press("Escape")
    await wait_idle(pg, 1000)
    m = await js(pg, "() => K.require('a1ctx').MV.mode")
    run.log(f"2D 모드 켬 → 지도 {m}")
    m2 = await js(pg, "() => K.require('a1music').state()")
    await js(pg, "() => K.require('audio').setQuiet(true)")
    await wait_idle(pg, 300)
    m3 = await js(pg, "() => K.require('a1music').state()")
    await js(pg, "() => K.require('audio').setQuiet(false)")
    run.log(f"배경 음악: 대화상자 닫음 → 작게 {m2['ducked']}(크기 {m2['gain']}) · 교실 조용히 → 재생 {m3['playing']}")
    if m2["ctx"] != "idle" and (m2["ducked"] or m3["playing"]):
        run.errors.append(f"배경 음악 크기/조용히 이상: {m2} / {m3}")
    await shot(pg, run, "mode_2d")
    # 2D에서도 답사 한 번
    await explore_once(pg, run, True, label="explore2d")
    await pg.locator("#a1-rail .k-btn[aria-label='지도 보기']").click()
    await pg.locator("#a1-band .a1-ltab[data-layer='climate']").click()
    await wait_idle(pg, 600)
    await shot(pg, run, "mode_2d_layer")
    await pg.locator("#a1-band .k-btn[aria-label='지도 보기 끄고 닫기']").click()

    # 13 새로고침 → 저장 복원
    before = await js(pg, STATE)
    await pg.reload()
    await pg.locator("#a1-title .a1-title__h").wait_for(state="visible", timeout=20000)
    await wait_idle(pg, 600)
    await shot(pg, run, "reload_title")
    await click_text(pg, "#a1-title .k-btn", "이어 하기")
    await wait_idle(pg, 1500)
    after = await js(pg, STATE)
    same = all(before[k] == after[k] for k in ("day", "count", "k", "stage", "left"))
    run.log(f"새로고침 복원: 날 {before['day']}→{after['day']}, 도장 {before['count']}→{after['count']}, 지식 {before['k']}→{after['k']}, 발걸음 {before['left']}→{after['left']}, 지도 {after['mode']} → {'같음' if same else '다름'}")
    await shot(pg, run, "reload_restored")
    return {"restored": same, "mode2d": m == "2d", "missions": after["missions"], "bench_fps": fps, "canvas_black_ratio": run.black,
            "title_ms": run.title_ms, "map_ratio_with_peek": run.peek_ratio,
            "contrast_fail": [c for c in run.contrast if not c.get("disabled")], "contrast_disabled": [c for c in run.contrast if c.get("disabled")]}


async def flow_nostore(pg, run):
    """localStorage가 막힌 기기 + ?2d(WebGL 없이) 처음부터: 오류 없이 답사·레이어·수첩까지"""
    await pg.goto(URL + "?2d")
    await pg.locator("#a1-title .a1-title__h").wait_for(state="visible", timeout=20000)
    await wait_idle(pg, 500)
    await click_text(pg, "#a1-title .k-btn", "답사 시작")
    await click_text(pg, "#a1-pick .a1-reco .k-btn", "남원시")
    await click_text(pg, "#a1-pick .k-btn--primary", "여기서 출발")
    await pg.locator("#a1-hud").wait_for(state="visible")
    await wait_idle(pg, 1500)
    warn = await pg.locator(".k-toast", has_text="저장이 안 돼요").count()
    st = await js(pg, STATE)
    run.log(f"저장 막힘 + ?2d: 지도 {st['mode']} · 저장 안내 띠 {warn}개")
    await shot(pg, run, "nostore_2d_start")
    await js(pg, "() => K.require('a1tutorial').finish(true)")
    # 이야기를 먼저 읽고 답사해서 맞히면 지식 +1 더(후속 결정 B-4)
    cu = await js(pg, """() => { const C=K.require('a1ctx'); const A=C.A, S=C.S; const out=[];
        A.reachable(S).forEach((v,u)=>{ const c=A.tryCost(S,u); if (c!==null && c<=A.stepsLeft(S)) out.push([u,c]); }); out.sort((a,b)=>a[1]-b[1]); return out[0][0]; }""")
    await js(pg, "(u) => K.require('a1explore').select(u,{snap:'peek'})", cu)
    await wait_idle(pg, 400)
    await pg.locator(".a1-sheet .a1-peek__story").click()
    await pg.locator(".a1-sheet .k-btn", has_text="다 읽었어요").click()
    await wait_idle(pg, 300)
    k0 = await js(pg, "() => K.require('a1ctx').S.kEarned")
    await js(pg, "() => K.require('a1explore').closeSheet()")
    await explore_once(pg, run, True, force_unit=cu)
    k1 = await js(pg, "() => K.require('a1ctx').S.kEarned")
    run.log(f"이야기 먼저 읽고 처음에 맞힘 → 지식 +{k1 - k0}(3 이상이어야 함)")
    if k1 - k0 < 3:
        run.errors.append(f"이야기 읽기 보너스가 없음(지식 +{k1 - k0})")
    await explore_once(pg, run, True)
    await explore_once(pg, run, False)
    await pg.locator("#a1-rail .k-btn[aria-label='지도 보기']").click()
    await pg.locator("#a1-band .a1-ltab[data-layer='transport']").click()
    await wait_idle(pg, 500)
    await shot(pg, run, "nostore_2d_layer")
    await pg.locator("#a1-band .k-btn[aria-label='지도 보기 끄고 닫기']").click()
    await pg.locator("#a1-rail .k-btn[aria-label='답사 수첩']").click()
    await wait_idle(pg, 400)
    await shot(pg, run, "nostore_2d_notebook")
    st2 = await js(pg, STATE)
    return {"restored": True, "mode2d": st2["mode"] == "2d", "nostore_warned": warn > 0, "count": st2["count"]}


async def run_vp(p, name, w, h, nostore=False):
    run = Run(name, w, h)
    b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    ctx = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=1)
    await ctx.add_init_script("""(() => { window.__nativeDlg = 0;
        ['alert','confirm','prompt'].forEach(n => { window[n] = function(){ window.__nativeDlg++; console.error('native '+n+' called'); return n==='confirm'?false:null; }; }); })();""")
    # 폰트(외부)는 이 환경에서 받을 수 없으므로 빈 CSS로(앱은 대체 서체로 동작)
    await ctx.route("**/fonts.googleapis.com/**", lambda r: r.fulfill(status=200, content_type="text/css", body="/* offline */"))
    await ctx.route("**/fonts.gstatic.com/**", lambda r: r.fulfill(status=404, body=""))
    if nostore:
        await ctx.add_init_script("""(() => { const thrower = { get(){ throw new DOMException('막힘','SecurityError'); } };
            try { Object.defineProperty(window, 'localStorage', thrower); } catch (e) {} })();""")
    pg = await ctx.new_page()
    pg.on("console", lambda m: (run.errors if m.type == "error" else run.warns).append(m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: run.errors.append("pageerror: " + str(e)))
    pg.on("crash", lambda *_: run.errors.append("페이지 프로세스가 죽음(crash) — 마지막 단계: " + (run.steps[-1] if run.steps else "?")))
    b.on("disconnected", lambda *_: None if getattr(run, "closing", False) else run.errors.append("브라우저가 시험 도중 꺼짐(밖에서 죽였거나 GPU 프로세스 죽음) — 마지막 단계: " + (run.steps[-1] if run.steps else "?")))
    pg.on("request", lambda r: run.ext.append(r.url[:120]) if not r.url.startswith(("file:", "data:", "blob:")) else None)
    pg.on("dialog", lambda d: (run.dialogs.append(d.type), asyncio.ensure_future(d.dismiss())))
    t0 = time.time()
    res = {}
    try:
        res = await (flow_nostore(pg, run) if nostore else flow(pg, run))
    except Exception as e:
        run.errors.append("시험 중단: " + repr(e)[:400])
        try:
            await shot(pg, run, "FAIL")
        except Exception:
            pass
    native = await js(pg, "() => window.__nativeDlg || 0") if not pg.is_closed() else -1
    run.closing = True
    await b.close()
    warns = [x for x in run.warns if "GL Driver" not in x and "GPU stall" not in x]
    return {"viewport": f"{w}x{h}", "seconds": round(time.time() - t0, 1), "errors": run.errors, "warnings": warns,
            "native_dialogs": len(run.dialogs) + max(0, native), "external_requests": sorted(set(run.ext)), "steps": run.steps, "shots": run.shots, **res}


async def main():
    os.makedirs(SHOTS, exist_ok=True)
    only = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
    vps = [("390", 390, 844), ("1366", 1366, 768)] if only != "nostore" else []
    out = []
    async with async_playwright() as p:
        for name, w, h in vps:
            if only and name != only:
                continue
            for f in os.listdir(SHOTS):
                if f.startswith(name + "_"):
                    os.remove(os.path.join(SHOTS, f))
            print(f"[e2e] {w}×{h}")
            out.append(await run_vp(p, name, w, h))
        if not only or only == "nostore":
            for f in os.listdir(SHOTS):
                if f.startswith("nostore_"):
                    os.remove(os.path.join(SHOTS, f))
            print("[e2e] 390×844 저장 막힘 + ?2d")
            out.append(await run_vp(p, "nostore", 390, 844, nostore=True))
    rep = os.path.join(SHOTS, "e2e_report.json" if not only else f"e2e_report_{only}.json")
    with open(rep, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    bad = 0
    for r in out:
        print(f"\n== {r['viewport']} ({r['seconds']}s) 콘솔 오류 {len(r['errors'])} · 기본 대화상자 {r['native_dialogs']} · 복원 {r.get('restored')} · 2D {r.get('mode2d')}")
        print(f"   글자 대비 미달(비활성 제외) {len(r.get('contrast_fail', []))}건: {[(c['el'], c['ratio'], c['shot']) for c in r.get('contrast_fail', [])][:12]}")
        print(f"   첫 화면 {r.get('title_ms')}ms · 시트 엿보기 때 지도 비율 {[x['ratio'] for x in r.get('map_ratio_with_peek', [])]} · 캔버스 버퍼 검은 비율 {r.get('canvas_black_ratio')} · 외부 요청 {r.get('external_requests')}")
        for e in r["errors"]:
            print("   오류:", e[:300])
        for wv in r["warnings"][:8]:
            print("   경고:", wv[:200])
        if r["errors"] or r["native_dialogs"] or not r.get("restored"):
            bad += 1
    print("\n결과:", "통과" if not bad else f"실패 {bad}", "→", os.path.relpath(rep, ROOT))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    asyncio.run(main())
