#!/usr/bin/env python3
"""tests/a2_e2e.py — 앱2 「문명: 한국」 자동 진행 시험(Playwright + WebGL swiftshader)

  python3 02_build/build.py --app 2 --local-three
  python3 02_build/tests/a2_e2e.py              # 390×844, 1366×768 둘 다
  python3 02_build/tests/a2_e2e.py --only 390   # 하나만
  python3 02_build/tests/a2_e2e.py --turns 12    # 일반 판 턴 수(기본 11)

순서: 타이틀 → 튜토리얼 판(고을 보기·개척 퀴즈·공사·연구+부스트) → 일반 판(빠른 판, 사람1+AI3):
      공격 미리 보기·공격 / 개척(퀴즈) / 공사·사기 / 연구·부스트 / 상인·무역로 / 외교 제안 / 사건 선택 / 오늘의 탐구 / 턴 종료 ×N
      → 덮개 화면들(기술·문화·무역·외교·공사·승리·일지·수입) → 저장 후 새로고침 복원 → 2D 모드(몇 턴 + 메뉴 [마무리] → 결과 화면
      [점수]·[국토 보고서] → 타이틀로) → 핫시트 2인 → 핫시트 4인 3라운드 → 30분 수업 판(lesson 18턴) 끝까지(--no-lesson으로 뺌).
      07 UX 개편(E2): 탭 판 #a2-tabs, 인장 판 #a2-next(턴 끝 = hud.endNow()/Shift+E), 할 일 서랍 #a2-todo-drawer, 쪽지 .a2-note,
      제안은 턴 시작에 대화상자 대신 쪽지 [답하기]/인장 "제안 답하기", 선택 카드 .a2-card, 수업 시간 30·45분·길게.
      튜토리얼은 5~8단계까지(오래 걸리는 조건은 시험용 상태 주입), 끝에 움직임 줄이기(reduced-motion) 한 번(--only rm).
      스크린샷마다 글자 대비(WCAG)를 재서 보고서 contrast_fail에 적는다.
확인: 콘솔 오류 0, alert/confirm/prompt 0, AI 차례 멈춤 없음(차례마다 걸린 시간), 단계별 스크린샷 02_build/app2/shots/.
"""
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
_LT = os.path.join(ROOT, "dist", "local_three", "app2_문명한국.html")
DIST = os.environ.get("A2_DIST") or (_LT if os.path.exists(_LT) else os.path.join(ROOT, "dist", "app2_문명한국.html"))
SHOTS = os.environ.get("A2_SHOTS") or os.path.join(os.path.dirname(HERE), "app2", "shots")
URL = "file://" + DIST
ARGS = sys.argv[1:]
TURNS = int(ARGS[ARGS.index("--turns") + 1]) if "--turns" in ARGS else 11


class Run:
    def __init__(self, name, w, h):
        self.name, self.w, self.h = name, w, h
        self.errors, self.dialogs, self.steps, self.shots, self.ai_ms, self.notes = [], [], [], [], [], []
        self.n = 0
        self.did = {}
        self.contrast, self.contrast_seen = [], set()

    def log(self, msg):
        print(f"  [{self.name} {time.strftime('%H:%M:%S')}] {msg}", flush=True)
        self.steps.append(msg)


# 헤드리스 합성기 문제 피하기(시험 전용, a1_e2e와 같음): 불투명한 띠·시트가 WebGL 캔버스 아래쪽을 가로로 다 덮으면
# 스크린샷에서 캔버스가 그 높이만큼 밀려 찍힌다(고치기 전 스크린샷의 흰 띠). 덮는 요소를 "거의 불투명"으로 만들어 가림 계산에서 뺀다.
NO_OCCLUDE_CSS = ".a2-hud, .a2-tut, .a2-card, .a2-tabs, .a2-next, .a2-drawer, .a2-note, .a2-newsbox, .a2-ldr { opacity: 0.999; }"

# 글자 대비 재기(4단계 검토에서 추가, a1_e2e와 같은 방법): 보이는 글자마다 글자색과 그 밑 바탕색으로 WCAG 대비를 셈한다.
# 지도 위 이름표(.kmap-labels)·피해 숫자(.a2-dmg: 글자 테두리)·그림 위 글자는 뺀다. 조상 불투명도는 곱해서 반영.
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
    const e = n.parentElement; if (!e || e.closest('.kmap-labels, .a2-dmg, script, style, .k-vh, [hidden], [inert], .is-leaving, .is-closing')) continue;
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) continue;
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const cx = Math.min(W - 1, Math.max(0, r.left + Math.min(r.width / 2, 12))), cy = Math.min(H - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(cx, cy); if (!top || !(top === e || e.contains(top) || top.contains(e))) continue;
    let op = 1, bg = null, p = e;
    while (p) { const s = getComputedStyle(p); op *= parseFloat(s.opacity); const b = rgba(s.backgroundColor); if (b[3] > 0.02) { bg = bg ? over(bg, b) : b; if (bg[3] >= 0.98) break; } p = p.parentElement; }
    if (!bg || bg[3] < 0.98) bg = over(bg || [0, 0, 0, 0], rgba(getComputedStyle(document.body).backgroundColor));
    let fg = rgba(cs.color); fg = over([fg[0], fg[1], fg[2], fg[3] * op], bg);
    const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const px = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 600;
    const big = px >= 24 || (px >= 18.66 && bold); const need = big ? 3 : 4.5;
    const dis = !!e.closest('[aria-disabled="true"], [disabled], .is-dim, .is-gone');
    if (ratio < need) { const key = (e.className && String(e.className).split(' ')[0] || e.tagName) + '|' + cs.color + '|' + (dis ? 'off' : 'on');
      if (!out[key]) out[key] = { el: (e.tagName + '.' + String(e.className).split(' ').slice(0, 2).join('.')).slice(0, 60), text: txt.slice(0, 24), ratio: +ratio.toFixed(2), need, px, disabled: dis }; }
  }
  return Object.values(out); }"""


async def shot(pg, run, label):
    """스크린샷. 헤드리스 swiftshader가 가끔 일부 타일을 비운(투명) 채 찍으므로, 투명 칸이 보이면 잠깐 뒤 다시 찍는다."""
    run.n += 1
    p = os.path.join(SHOTS, f"{run.name}_{run.n:02d}_{label}.png")
    await pg.wait_for_timeout(300)
    if not await pg.evaluate("() => !!document.getElementById('e2e-noocc')"):
        await pg.evaluate("(css) => { const s = document.createElement('style'); s.id = 'e2e-noocc'; s.textContent = css; document.head.appendChild(s); }", NO_OCCLUDE_CSS)
        await pg.wait_for_timeout(150)
    try:
        # 나타나는 중(불투명도 전환·덮개 화면 a2-in)인 글자를 재면 대비 1로 나오므로 끝날 때까지 잠깐 기다림
        await pg.evaluate("() => Promise.race([Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 700))])")
        for it in await pg.evaluate(CONTRAST):
            it["shot"] = f"{run.n:02d}_{label}"
            k = (it["el"], it["ratio"])
            if k not in run.contrast_seen:
                run.contrast_seen.add(k)
                run.contrast.append(it)
    except Exception as e:  # 대비 재기는 시험을 멈추지 않음
        run.notes.append("contrast audit: " + repr(e)[:120])
    for k in range(4):
        await pg.screenshot(path=p)
        try:
            from PIL import Image
            im = Image.open(p)
            if im.mode != "RGBA":
                break
            w, h = im.size
            holes = sum(1 for x in range(5, w, 40) for y in range(5, h, 40) if im.getpixel((x, y))[3] < 250)
            if not holes:
                break
        except Exception:
            break
        await js(pg, "() => { try { const R=K.require('mapview').renderer(); R.bench && R.bench(200); } catch(e){} }")
        await pg.wait_for_timeout(600)
    run.shots.append(os.path.relpath(p, ROOT))


async def js(pg, code, arg=None):
    return await pg.evaluate(code, arg)


CTX = "const C=K.require('a2ctx'); const E=C.E; const st=C.st;"


async def scrim_open(pg):
    return await js(pg, "() => !!document.querySelector('.k-scrim')")


async def answer_quiz(pg, run, right=True):
    """대화상자의 퀴즈: 문항 글로 데이터에서 정답을 찾아 그 보기를 누름(right=False면 틀린 보기)."""
    await pg.wait_for_selector(".k-scrim .k-quiz__q", timeout=5000)
    q = await js(pg, "() => document.querySelector('.k-scrim .k-quiz__q').textContent")
    ans = await js(pg, """(q) => { const C=K.require('a2ctx');
      for (const c of C.D.cities) for (const x of (c.quiz||[])) if (x.q===q) return x.choices[x.answer];
      for (const x of C.D.concept) if (x.q===q) return x.choices[x.answer];
      return null; }""", q)
    opts = pg.locator(".k-scrim .k-opt")
    n = await opts.count()
    idx = 0
    for i in range(n):
        t = (await opts.nth(i).locator(".k-opt__t").text_content()).strip()
        if (t == ans) == right:
            idx = i
            break
    await opts.nth(idx).click()
    await pg.locator(".k-scrim .k-quiz .k-btn--primary", has_text="답 확인").click()
    await pg.wait_for_timeout(250)
    run.did["quiz"] = run.did.get("quiz", 0) + 1
    return ans


async def finish_quiz(pg):
    b = pg.locator(".k-scrim .k-quiz .k-action .k-btn--primary").last
    await b.click()
    await pg.wait_for_timeout(300)


async def handle_dialogs(pg, run, tag=""):
    """떠 있는 대화상자 처리: 사건 카드(선택지면 둘째), 제안 도착(받아들이기), 그 밖은 확인/닫기."""
    for _ in range(10):
        if await js(pg, "() => !!document.querySelector('.a2-era')"):
            if not run.did.get("era"):
                await shot(pg, run, "era")
            run.did["era"] = run.did.get("era", 0) + 1
            try:   # 움직임이 있으면 2.6초 뒤 저절로 닫히므로, 누르기 전에 사라질 수 있음
                await pg.locator(".a2-era").click(timeout=3000)
            except Exception:
                pass
            await pg.wait_for_timeout(400)
            continue
        if not await scrim_open(pg):
            if await js(pg, "() => { const C=K.require('a2ctx'); return C.screen==='game' && C.turnReady===false && C.myTurn(); }"):
                await pg.wait_for_timeout(300)
                continue
            return
        title = await js(pg, "() => { const t=document.querySelector('.k-scrim .k-dialog__title'); return t?t.textContent:''; }")
        if await js(pg, "() => !!document.querySelector('.k-scrim .k-quiz')"):
            await answer_quiz(pg, run)
            await finish_quiz(pg)
            continue
        if title == "제안이 왔어요":
            await shot(pg, run, "proposal")
            await pg.locator(".k-scrim .k-btn", has_text="받아들이기").click()
            run.did["proposal_in"] = run.did.get("proposal_in", 0) + 1
            await pg.wait_for_timeout(300)
            continue
        if await js(pg, "() => !!document.querySelector('.k-scrim .a2-event')"):
            ch = await js(pg, "() => document.querySelectorAll('.k-scrim .a2-event__opt').length")
            if not ch and not run.did.get("expect_event_card"):
                # 손맛 수정: 선택지 없는 사건은 띠 알림으로만 나와야 한다(대화상자는 내가 고를 선택지가 있을 때만)
                run.errors.append("선택지 없는 사건이 대화상자로 뜸: " + str(title))
            run.did["expect_event_card"] = 0
            await shot(pg, run, "event_choice" if ch else "event")
            run.did["event"] = run.did.get("event", 0) + 1
            if ch:
                run.did["event_choice"] = run.did.get("event_choice", 0) + 1
                # 둘째 선택지(엽전 안 드는 쪽)
                await pg.locator(".k-scrim .k-dialog__actions .k-btn").last.click()
            else:
                await pg.locator(".k-scrim .k-dialog__actions .k-btn").last.click()
            await pg.wait_for_timeout(300)
            continue
        if await js(pg, "() => !!document.querySelector('.k-scrim .a2-combat')"):
            run.notes.append("예상 못 한 전투 미리 보기 → 그만두기")
            await pg.keyboard.press("Escape")
            await pg.wait_for_timeout(250)
            continue
        # 기타: 마지막 버튼
        btns = pg.locator(".k-scrim .k-dialog__actions .k-btn")
        if await btns.count():
            await btns.last.click()
        else:
            await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(250)


async def click_unit(pg, run, u):
    """지도에서 고을을 실제로 누른다(화면 좌표). 가려져 있으면 그쪽으로 카메라를 옮겨 다시. 안 되면 C.pick."""
    for attempt in range(3):
        pos = await js(pg, """(u) => { const C=K.require('a2ctx'); const MV=C.MV; const p=MV.screenOfUnit(u);
          const r=MV.root.getBoundingClientRect(); if(!p||!p.visible) return null;
          const x=r.left+p.x, y=r.top+p.y; const hit=document.elementFromPoint(x,y);
          if(!hit||!MV.root.contains(hit)) return null; return [x,y]; }""", u)
        if pos:
            await pg.mouse.click(pos[0], pos[1])
            await pg.wait_for_timeout(350)
            got = await js(pg, "() => { const C=K.require('a2ctx'); return C.sel.city; }")
            if got == u:
                return True
        await js(pg, "(u) => { const C=K.require('a2ctx'); C.sheets.close(); C.MV.focus(u,{zoom:0.75,ms:0}); }", u)
        await pg.wait_for_timeout(500)
    run.notes.append(f"지도 누르기 실패 → C.pick({u})")
    await js(pg, "(u) => K.require('a2ctx').pick(u)", u)
    await pg.wait_for_timeout(300)
    return False


BAND_HOOK = "() => { if (window.__bandHook) return; window.__bandHook = 1; window.__bands = []; K.bus.on('a2:event-band', id => window.__bands.push(id)); }"


async def check_band(pg, run):
    """사건 띠 알림: 떠 있으면 한 번 스크린샷 + [왜 이런 일이?]를 눌러 사건 카드가 열리는지(확인만) 본다."""
    n = await js(pg, "() => document.querySelectorAll('.a2-note.a2-note--ev').length")
    if not n:
        return
    run.did["event_band_seen"] = run.did.get("event_band_seen", 0) + 1
    if run.did.get("event_band_why"):
        return
    await shot(pg, run, "event_band")
    run.did["expect_event_card"] = 1
    await pg.locator(".a2-note.a2-note--ev .a2-note__act", has_text="왜 이런 일이?").first.click()
    await pg.wait_for_timeout(400)
    card = await js(pg, "() => { const e=document.querySelector('.k-scrim .a2-event'); return e ? {why: !!e.querySelector('.a2-event__why'), opts: e.querySelectorAll('.a2-event__opt').length} : null; }")
    run.did["event_band_why"] = card
    if not card or not card["why"] or card["opts"]:
        run.errors.append(f"띠 알림 [왜 이런 일이?] → 사건 카드가 안 열림 {card}")
    await shot(pg, run, "event_band_why")
    await pg.locator(".k-scrim .k-dialog__actions .k-btn").last.click()
    run.did["expect_event_card"] = 0
    await pg.wait_for_timeout(300)


CLIPS_JS = """() => { const out = []; const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden' && !e.closest('[hidden]'); };
  const test = (what, sel) => document.querySelectorAll(sel).forEach((e) => { if (!vis(e)) return; const cs = getComputedStyle(e); if (e.clientWidth === 0 || cs.display === 'inline') return; const w = e.scrollWidth - e.clientWidth, h = e.scrollHeight - e.clientHeight;
    if (w > 1.5 || (h > 1.5 && cs.overflowY !== 'visible') || (cs.textOverflow === 'ellipsis' && w > 0.5)) out.push(what + ' "' + e.textContent.replace(/\\s+/g, ' ').trim().slice(0, 20) + '"'); });
  test('인장 라벨', '#a2-next .a2-next__label'); test('인장 둘째 줄', '#a2-next .a2-next__sub'); test('탭 둘째 줄', '#a2-tabs .a2-tab__sub');
  return out; }"""


async def check_clip(pg, run):
    """M1·M7: 사람 눈에 글이 잘리는지(scrollWidth > clientWidth · 생략 부호). 같은 글은 한 번만 기록."""
    try:
        c = await js(pg, CLIPS_JS)
    except Exception as e:
        run.notes.append("잘림 검사 오류 " + repr(e)[:80]); return
    seen = run.did.setdefault("_clip_seen", [])
    for x in c:
        if x not in seen:
            seen.append(x); run.errors.append(f"[{run.name}] 글이 잘림: {x} (M1·M7)")


async def wait_my_turn(pg, run, timeout=120):
    t0 = time.time()
    last_turn = None
    while time.time() - t0 < timeout:
        await handle_dialogs(pg, run)
        s = await js(pg, "() => { const C=K.require('a2ctx'); if(!C.st) return null; return {my:C.myTurn(), busy:C.busy, turn:C.st.turn, cur:C.st.cur, over:C.st.phase==='over'||!!C.st.winner, cover:!document.getElementById('a2-cover').hidden, screen:C.screen}; }")
        if s is None:
            return None
        if s["over"] or s["screen"] == "result":
            return s
        if s["cover"]:
            return s
        if s["my"] and not await scrim_open(pg) and await js(pg, "() => K.require('a2ctx').turnReady !== false && !document.querySelector('.a2-era')"):
            run.ai_ms.append(round((time.time() - t0) * 1000))
            await answer_proposals(pg, run)
            return s
        await pg.wait_for_timeout(250)
    run.errors.append("AI 차례가 끝나지 않음(멈춤 의심)")
    return None


async def answer_proposals(pg, run):
    """내게 온 제안: 턴 시작에 대화상자가 안 뜬다(B2) → 쪽지 [답하기] 또는 인장 "제안 답하기"로 열어 받아들인다."""
    for _ in range(4):
        n = await js(pg, "() => { const C=K.require('a2ctx'); return C.st && C.myTurn() ? C.st.proposals.filter(p=>p.to===C.viewer).length : 0; }")
        if not n:
            return
        if await scrim_open(pg):
            await handle_dialogs(pg, run)
            continue
        if run.did.get("proposal_seen_dialog") is None:
            run.did["proposal_seen_dialog"] = False   # 턴 시작에 대화상자가 안 떴음(기대대로)
        note = pg.locator("#a2-notes .a2-note--decide .a2-note__act")
        seal = await js(pg, "() => { const e=document.getElementById('a2-next'); return e && !e.hidden && e.dataset.kind === 'proposal'; }")
        via = None
        if await note.count() and await note.first.is_visible() and not run.did.get("proposal_via_note"):
            await note.first.click()
            via = "note"
        elif seal:
            await pg.locator("#a2-next .a2-next__main").click()
            via = "seal"
        else:
            await js(pg, "() => K.require('a2ctx').sheets.proposals()")
            via = "js"
        run.did["proposal_via_" + via] = run.did.get("proposal_via_" + via, 0) + 1
        await pg.wait_for_timeout(350)
        if not await scrim_open(pg):
            run.errors.append(f"제안 답하기({via}) → 대화상자가 안 열림")
            return
        await handle_dialogs(pg, run)


async def end_turn(pg, run):
    await js(pg, "() => { const C=K.require('a2ctx'); C.closeOver(); C.sheets.close(); }")
    await js(pg, "() => K.require('a2ctx').hud.endNow()")   # 인장 판: 할 일 남겨도 바로 턴 끝(인장 0.6초 길게·Shift+E와 같음)
    await pg.wait_for_timeout(200)
    return await wait_my_turn(pg, run)


async def open_over(pg, name):
    await pg.locator(f'#a2-tabs .a2-tab[data-tab="{name}"]').click()
    await pg.wait_for_timeout(350)


async def close_over(pg):
    if await js(pg, "() => !document.getElementById('a2-over').hidden"):
        await pg.locator(".a2-over__close").click()
        await pg.wait_for_timeout(200)


STATE = """() => { const C=K.require('a2ctx'); const E=C.E, st=C.st; if(!st) return null; const f=C.viewer, F=st.factions[f];
  const L=E.legal(st,f);
  return {turn:st.turn, f:f, gold:F.gold, food:F.food, cities:C.myCities(f).length, research:F.research, techs:Object.keys(F.techs).map(Number),
    queue:F.queue.length, settle:L.settle.map(x=>({city:x.city,gold:x.gold,food:x.food})), settleLeft:L.settleLeft,
    units:L.units.map(u=>({id:u.id,t:u.t,at:u.at,mv:u.mv,att:u.attacks.length,moves:Object.keys(u.moves).length})),
    merch:st.units.filter(u=>u.f===f&&u.t==='merchant').map(u=>({id:u.id,at:u.at,home:u.home,mv:u.mv})),
    routes:st.routes.filter(r=>r.f===f&&!r.off).length, daily:!F.dailyQuiz, boost:L.boost.ok,
    contacts:L.diplomacy.filter(d=>d.status.contact).map(d=>({f:d.f, st:d.status.st, trade:d.status.trade})),
    proposals:L.proposals.length, phase:st.phase, cap:F.capital, mode:C.MV.mode, kind:C.kind}; }"""


async def st(pg):
    return await js(pg, STATE)


# ------------------------------------------------------------------ 행동 묶음
async def do_settle(pg, run, label=None, right=True):
    await handle_dialogs(pg, run)
    s = await st(pg)
    cand = [x for x in s["settle"] if x["gold"] <= s["gold"] and x["food"] <= s["food"]]
    if not cand or s["settleLeft"] <= 0:
        return False
    c = cand[0]["city"]
    await click_unit(pg, run, c)
    btn = pg.locator(".a2-peek__acts .k-btn--primary", has_text="개척")
    if not await btn.count():
        return False
    await btn.first.click()
    await answer_quiz(pg, run, right)
    if label:
        await shot(pg, run, label)
    await finish_quiz(pg)
    s2 = await st(pg)
    ok = s2["cities"] > s["cities"]
    if ok:
        run.did["settle"] = run.did.get("settle", 0) + 1
    return ok


async def do_settle_all(pg, run, label=None, right=True):
    """이번 턴 개척 한도(빠른 판 2번, 기술로 늘어남)까지 개척하고, 문화 개척이 되면 그것도 한다."""
    n = 0
    for k in range(4):
        if not await do_settle(pg, run, label=label if k == 0 else None, right=right):
            break
        n += 1
    cs = await js(pg, "() => { const C=K.require('a2ctx'); if(!C.myTurn()) return null; const t=C.E.todo(C.st,C.viewer); if(!t.cultureSettleReady) return null; const L=C.legal(); return L.cultureSettle ? L.cultureSettle.targets[0] : null; }")
    if cs is not None:
        await click_unit(pg, run, cs)
        b = pg.locator(".a2-sheet .k-btn", has_text="문화 개척")
        if await b.count() and await b.first.get_attribute("aria-disabled") != "true":
            if not run.did.get("culture_settle"):
                await shot(pg, run, "culture_settle")
            await b.first.click()
            await pg.wait_for_timeout(350)
            run.did["culture_settle"] = run.did.get("culture_settle", 0) + 1
    return n


async def check_todo(pg, run, label=None):
    """[할 일] 띠: 개척 남은 횟수가 보이는지, 누르면 목록이 뜨는지"""
    t = await js(pg, "() => { const e=document.querySelector('#a2-next .a2-next__more'); return e && !e.hidden ? e.getAttribute('aria-label') : null; }")
    if t and not run.did.get("todo"):
        run.did["todo"] = t
        await js(pg, "() => { const C=K.require('a2ctx'); C.closeOver(); C.sheets.close(); }")
        await pg.wait_for_timeout(200)
        await pg.locator("#a2-next .a2-next__more").click()
        await pg.wait_for_selector("#a2-todo-drawer .a2-tdr__row", timeout=3000)
        if label:
            await shot(pg, run, label)
        run.did["todo_items"] = await js(pg, "() => [...document.querySelectorAll('#a2-todo-drawer .a2-tdr__t')].map(e=>e.textContent)")
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(250)


async def do_attack(pg, run, label=None):
    await handle_dialogs(pg, run)
    s = await st(pg)
    us = [u for u in s["units"] if u["att"] > 0 and u["t"] != "merchant" and u["mv"] > 0]
    if not us:
        return False
    u = us[0]
    target = await js(pg, "(uid) => { const C=K.require('a2ctx'); const t=C.E.attackTargets(C.st, uid); const p=t.map(x=>({c:x.city, p:C.E.previewCombat(C.st,uid,x.city)})).filter(x=>x.p.ok); p.sort((a,b)=>(b.p.def.max-b.p.atk.max)-(a.p.def.max-a.p.atk.max)); return p.length?p[0].c:null; }", u["id"])
    if target is None:
        return False
    await click_unit(pg, run, u["at"])
    sel = await js(pg, "() => K.require('a2ctx').sel.unit")
    if sel != u["id"]:
        await js(pg, "(id) => K.require('a2ctx').selectUnit(id)", u["id"])
    if label:
        await shot(pg, run, label + "_select")
    # 공격 목표 누르기 → 전투 미리 보기
    run.log(f"  공격 목표 {target}")
    ok = await click_target_for_preview(pg, run, target)
    if not ok and await js(pg, "(t) => K.require('a2ctx').sel.city === t", target):
        if await card_attack(pg, run):   # 부대를 고른 채 목표 고을을 누르면 그 고을 카드에 [공격](C1)
            ok = "card" if await js(pg, "() => !!document.querySelector('.k-scrim .a2-combat')") else False
    run.log(f"  지도 누름 → 미리 보기 {ok}")
    run.did.setdefault("attack_via", []).append(str(ok))
    if not ok:
        await js(pg, "(a) => { K.require('a2ctx').sheets.combatPreview(a[0], a[1]); }", [u["id"], target])
    await pg.wait_for_selector(".k-scrim .a2-combat", timeout=4000)
    if label:
        await shot(pg, run, label + "_preview")
    await pg.locator(".k-scrim .k-dialog__actions .k-btn--primary").click()   # [공격] 또는 수비대 0일 때 [들어가기]
    await pg.wait_for_timeout(500)
    if label:
        await shot(pg, run, label + "_after")
    run.did["attack"] = run.did.get("attack", 0) + 1
    return True


TAP_POS = """(u) => { const C=K.require('a2ctx'); const MV=C.MV; let p=MV.screenOfUnit(u);
      const r=MV.root.getBoundingClientRect(); if(!p||!p.visible) return null;
      const x=r.left+p.x, y=r.top+p.y; const hit=document.elementFromPoint(x,y);
      if(!hit||!MV.root.contains(hit)) return null;
      const bn=hit.closest && hit.closest('.kmap-bn'); return [x, y, bn ? bn.getAttribute('data-city') : null]; }"""


async def click_target_for_preview(pg, run, c):
    """부대를 고른 채 목표 고을을 지도에서 누름. 전투 창이 바로 뜨면 True, 그 고을 카드가 열리면 False(카드 [공격]으로).
    누른 자리를 다른 고을 배너가 가로채 다른 고을이 골라지면 앱 문제로 적고, 카메라를 그 고을에 맞춰 한 번 더 → 그래도 안 되면 C.pick."""
    for attempt in range(2):
        pos = await js(pg, TAP_POS, c)
        if pos:
            await pg.mouse.click(pos[0], pos[1])
            await pg.wait_for_timeout(400)
            if await js(pg, "() => !!document.querySelector('.k-scrim .a2-combat')"):
                return True
            got = await js(pg, "() => K.require('a2ctx').sel.city")
            if got == c:
                return False
            run.did.setdefault("app_issues", []).append(f"[{run.name}] 고을 {c} 점을 눌렀는데 고을 {got}이 골라짐(배너 {pos[2]}가 가로챔)")
        await js(pg, "(u) => K.require('a2ctx').MV.focus(u, {zoom: 0.75, ms: 0})", c)
        await pg.wait_for_timeout(500)
    await js(pg, "(u) => K.require('a2ctx').pick(u)", c)
    await pg.wait_for_timeout(400)
    return await js(pg, "() => !!document.querySelector('.k-scrim .a2-combat')")


async def card_attack(pg, run):
    """카드 [공격]. 행동 줄이 인장·탭 판 밑에 깔려 누를 수 없으면 앱 문제로 적고 카드를 펼쳐(full) 다시."""
    atk = pg.locator(".a2-peek__acts .k-btn", has_text="공격")
    if not await atk.count():
        return False
    try:
        await atk.first.click(timeout=3000)
    except Exception:
        hit = await js(pg, """() => { const b=[...document.querySelectorAll('.a2-peek__acts .k-btn')].find(x=>x.textContent.includes('공격')); if(!b) return null;
          const r=b.getBoundingClientRect(); const h=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2);
          const n=document.getElementById('a2-next').getBoundingClientRect(); return {btn:[Math.round(r.top),Math.round(r.bottom)], next:[Math.round(n.top),Math.round(n.bottom)], hit: h ? (h.id || h.className).toString().slice(0,40) : null}; }""")
        run.did.setdefault("app_issues", []).append(f"[{run.name}] 카드 [공격]이 다른 요소 밑에 깔림 {hit}")
        await js(pg, "() => K.require('a2ctx').sheets.sheet().snap('full')")
        await pg.wait_for_timeout(400)
        await atk.first.click(timeout=5000)
    await pg.wait_for_timeout(400)
    return True


async def do_research(pg, run, prefer=(4, 1, 2, 6, 3, 5), label=None):
    await handle_dialogs(pg, run)
    s = await st(pg)
    if not s["research"]:
        await open_over(pg, "tech")
        if label:
            await shot(pg, run, label)
        for t in list(prefer) + list(range(1, 25)):
            loc = pg.locator(f'.a2-tcard.is-open[data-tech="{t}"]')
            if await loc.count():
                await loc.first.click()   # 카드 고르기 → 위 띠 상세의 [연구 시작]
                await pg.wait_for_timeout(200)
                go = pg.locator(".a2-tt-det__a .k-btn--primary", has_text="연구")
                if await go.count():
                    await go.first.click()
                    run.did["research"] = run.did.get("research", 0) + 1
                break
        await pg.wait_for_timeout(250)
        await close_over(pg)
    s = await st(pg)
    if s["boost"]:
        await open_over(pg, "tech")
        b = pg.locator("#a2-over .k-btn", has_text="앞당기기")
        if await b.count() and await b.first.get_attribute("aria-disabled") != "true":
            await b.first.click()
            await answer_quiz(pg, run)
            if label and not run.did.get("boost"):
                await shot(pg, run, "boost_quiz")
            await finish_quiz(pg)
            run.did["boost"] = run.did.get("boost", 0) + 1
        await close_over(pg)


async def do_queue(pg, run, label=None, prefer=("시설", "부대")):
    await handle_dialogs(pg, run)
    s = await st(pg)
    if s["queue"] >= 2:
        return
    await open_over(pg, "queue")
    opts = pg.locator('.a2-qp__now .a2-opt__add:not([aria-disabled="true"])')
    if await opts.count():
        sug = await js(pg, "() => { const C=K.require('a2ctx'); try { const na=C.E.nextActions(C.st,C.viewer); const m=na.must.find(x=>x.kind==='queue'); return m && m.items[0] ? {id:m.items[0].id, city:m.items[0].city} : null; } catch(e) { return null; } }")
        await opts.first.click()
        run.did["queue"] = run.did.get("queue", 0) + 1
        if sug:   # M2·M7: 공사 판 맨 위 [넣기]가 인장의 추천과 같은 항목이어야 한다
            q = await js(pg, "() => { const C=K.require('a2ctx'); const Q=C.st.factions[C.viewer].queue; const x=Q[Q.length-1]; return x ? {id:x.id, city:x.city} : null; }")
            run.did["queue_rec_checked"] = run.did.get("queue_rec_checked", 0) + 1
            if not q or q["id"] != sug["id"] or q["city"] != sug["city"]:
                run.errors.append(f"[{run.name}] 공사 판 첫 [넣기] {q} ≠ 인장 추천 {sug} (M2·M7)")
        await pg.wait_for_timeout(250)
    if label:
        await shot(pg, run, label)
    await close_over(pg)


async def send_merchant(pg, run, mid, label=None):
    """상인 자동 걷기(화면 조작): 상인 시트 → [가 볼 만한 곳] 첫 줄 누름(길·남은 턴 표시) → [이리로 보내기]."""
    await js(pg, "(id) => { const C=K.require('a2ctx'); C.closeOver(); C.selectUnit(id); C.sheets.sheet().snap('full'); }", mid)
    await pg.wait_for_timeout(350)
    dest = pg.locator(".a2-sheet .a2-dest__b:not([disabled])")
    if not await dest.count():
        return False
    await dest.first.click()
    await pg.wait_for_timeout(450)
    pv = await js(pg, """(id) => { const C=K.require('a2ctx'); const m=C.mdest; if(!m||m.unit!==id) return null;
      const lines=C.merchantPaths().filter(x=>x.id===id); const lb=[...document.querySelectorAll('.kmap-lb.a2-eta')].filter(e=>!e.hidden).map(e=>e.textContent);
      return {to:m.to, eta: lines.length?lines[0].eta:null, path: lines.length?lines[0].path.length:0, labels: lb}; }""", mid)
    if label and not run.did.get("merchant_preview"):
        await js(pg, "() => K.require('a2ctx').sheets.sheet().snap('peek')")
        await pg.wait_for_timeout(300)
        await shot(pg, run, "merchant_preview")
        run.did["merchant_preview"] = pv
    if not pv or pv["path"] < 2:
        run.errors.append(f"상인 목적지 고르기: 길이 안 그려짐 {pv}")
        return False
    btn = pg.locator(".a2-peek__acts .k-btn--primary", has_text="이리로 보내기")
    if not await btn.count():
        await js(pg, "() => K.require('a2ctx').sheets.sheet().snap('peek')")
        await pg.wait_for_timeout(250)
    await btn.first.click()
    await pg.wait_for_timeout(450)
    after = await js(pg, "(id) => { const C=K.require('a2ctx'); const u=C.unitById(id); return u ? {at:u.at, goal:u.goal} : {gone:true, routes: C.st.routes.filter(r=>r.f===C.viewer).length}; }", mid)
    run.did.setdefault("merchant_sent", []).append({"to": pv["to"], "eta": pv["eta"], "after": after})
    if label and not run.did.get("merchant_going"):
        await shot(pg, run, "merchant_going")
        run.did["merchant_going"] = 1
    return True


async def do_trade(pg, run, label=None):
    await handle_dialogs(pg, run)
    """「장터와 보부상」 뒤: 상인이 없으면 만들기(사기) → 목적지를 정해 보내기(턴마다 저절로 걷다가 닿으면 무역로) → 걷는지 기록"""
    s = await st(pg)
    if 4 not in s["techs"]:
        return
    idle = await js(pg, "() => { const C=K.require('a2ctx'); return C.st.units.filter(u=>u.f===C.viewer&&u.t==='merchant'&&u.goal==null).map(u=>u.id); }")
    going = await js(pg, "() => { const C=K.require('a2ctx'); return C.st.units.filter(u=>u.f===C.viewer&&u.t==='merchant'&&u.goal!=null).map(u=>({id:u.id,at:u.at,goal:u.goal})); }")
    for g in going:   # 자동 걷기 기록(손으로 옮기지 않음)
        run.did.setdefault("merchant_walk", {}).setdefault(str(g["id"]), []).append([s["turn"], g["at"], g["goal"]])
    room = await js(pg, "() => { const C=K.require('a2ctx'); const st=C.st, f=C.viewer, F=st.factions[f]; return C.E.routeCapacity(st,f) - st.routes.filter(r=>r.f===f).length - st.units.filter(u=>u.f===f&&u.t==='merchant').length - F.queue.filter(q=>q.id==='merchant').length; }")
    if not idle and not going and room > 0:
        best = await js(pg, "() => { const C=K.require('a2ctx'); const b=C.E.bestRoutes(C.st,C.viewer,1)[0]; return b?{home:b.home,mk:b.merchant,to:b.to}:null; }")
        if not best:
            return
        await js(pg, "(b) => { const C=K.require('a2ctx'); const F=C.st.factions[C.viewer]; if (F.queue.length>=4) C.act({type:'queueRemove', idx:F.queue.length-1}); C.act({type:'queueAdd', item:{kind:'unit', id:'merchant', mk:b.mk, city:b.home}, at:0}); }", best)
        await open_over(pg, "queue")
        if label and not run.did.get("queue_merchant"):
            await shot(pg, run, "queue_merchant")
            run.did["queue_merchant"] = 1
        buy = pg.locator(".a2-qrow .k-btn--secondary", has_text="바로 짓기")
        n = await buy.count()
        for i in range(n):
            t = await buy.nth(i).get_attribute("aria-disabled")
            row = await buy.nth(i).locator("xpath=ancestor::li[1]").text_content()
            if t != "true" and ("보부상" in row or "객주" in row or "상단" in row):
                await buy.nth(i).click()
                run.did["buy"] = run.did.get("buy", 0) + 1
                break
        await close_over(pg)
        idle = await js(pg, "() => { const C=K.require('a2ctx'); return C.st.units.filter(u=>u.f===C.viewer&&u.t==='merchant'&&u.goal==null).map(u=>u.id); }")
    for mid in idle[:1]:
        await send_merchant(pg, run, mid, label=label)
    r = (await st(pg))["routes"]
    if r > run.did.get("route", 0):
        if label and not run.did.get("route_opened_shot"):
            await shot(pg, run, "route_opened")
            run.did["route_opened_shot"] = 1
        run.did["route"] = r
        run.did.setdefault("route_turns", []).append(s["turn"])


async def do_diplo(pg, run, label=None):
    await handle_dialogs(pg, run)
    s = await st(pg)
    peace = [c for c in s["contacts"] if c["st"] == "peace" and not c["trade"]]
    if run.did.get("propose") or not s["contacts"]:
        return
    if not peace:
        # 통상이 이미 있으면 거래 제안(엽전 5 주고 특산물 사용권 받기 등)을 실제로 보냄
        await open_over(pg, "diplo")
        d = pg.locator('.a2-leader__acts .k-btn:not([aria-disabled="true"])', has_text="거래")
        if await d.count():
            await d.first.click()
            await pg.wait_for_timeout(300)
            await pg.locator(".k-scrim .a2-num").first.fill("10")
            await pg.wait_for_timeout(200)
            await shot(pg, run, "deal_dialog")
            await pg.locator(".k-scrim .k-dialog__actions .k-btn--primary").click()
            await pg.wait_for_timeout(500)
            run.did["propose"] = "deal"
            run.did["deal"] = 1
            await shot(pg, run, "propose_result")
        await close_over(pg)
        return
    await open_over(pg, "diplo")
    if label:
        await shot(pg, run, label)
    b = pg.locator('.a2-leader__acts .k-btn:not([aria-disabled="true"])', has_text="통상 조약 제안")
    if await b.count():
        await b.first.click()
        await pg.wait_for_timeout(500)
        run.did["propose"] = 1
        await shot(pg, run, "propose_result")
    # 거래 만들기 대화상자
    d = pg.locator(".a2-leader__acts .k-btn", has_text="거래")
    if await d.count() and not run.did.get("deal"):
        await d.first.click()
        await pg.wait_for_timeout(300)
        inp = pg.locator(".k-scrim .a2-num").first
        await inp.fill("5")
        await pg.wait_for_timeout(200)
        await shot(pg, run, "deal_dialog")
        await pg.locator(".k-scrim .k-dialog__actions .k-btn").first.click()
        run.did["deal"] = 1
        await pg.wait_for_timeout(250)
    await close_over(pg)


async def do_daily(pg, run, label=None):
    await handle_dialogs(pg, run)
    s = await st(pg)
    if not s["daily"]:
        return
    await js(pg, "() => { const C=K.require('a2ctx'); C.closeOver(); C.sheets.close(); }")
    await pg.wait_for_timeout(250)
    await pg.locator(".a2-rail__daily").click()
    await pg.wait_for_selector(".k-scrim .k-quiz__q", timeout=4000)
    await answer_quiz(pg, run, right=(s["turn"] % 3 != 0))
    if label:
        await shot(pg, run, label)
    await finish_quiz(pg)
    run.did["daily"] = run.did.get("daily", 0) + 1


async def tut_step(pg):
    return await js(pg, "() => { const C=K.require('a2ctx'); return C.st && C.st.tutorial ? C.st.tutorial.step : null; }")


async def tutorial_rest(pg, run):
    """튜토리얼 5~8단계 — 손맛 수정 뒤에는 상태 주입 없이 실제 조작으로(시작 상태: 보부상·청룡과 만남·수비대 약한 고을)."""
    seen = {}
    t_start = run.did.get("tut_t0") or time.time()

    async def wait_step(n, tries=12):
        for _ in range(tries):
            if (await tut_step(pg) or 0) >= n:
                return True
            await pg.wait_for_timeout(250)
        return False

    async def band_text():
        return await js(pg, "() => document.querySelector('.a2-tut__t') ? document.querySelector('.a2-tut__t').textContent + ' / ' + ((document.querySelector('.a2-tut__s')||{}).textContent||'') : ''")

    for _ in range(3):
        if (await tut_step(pg) or 0) >= 5:
            break
        await do_queue(pg, run)
        await do_research(pg, run)
        await pg.wait_for_timeout(700)
    run.log(f"튜토리얼 5단계 시작 전: 단계 {await tut_step(pg)}")
    # ---- 5단계: 상인 고르기 → 목적지 → 보내기 → 턴을 넘기며 저절로 걸어가 무역로
    await handle_dialogs(pg, run)
    await shot(pg, run, "tut5")
    seen[5] = await band_text()
    mid = await js(pg, "() => { const C=K.require('a2ctx'); const u=C.st.units.find(x=>x.f===C.viewer&&x.t==='merchant'); return u?u.id:null; }")
    if mid is None:
        run.errors.append("튜토리얼 5단계: 시작 상인이 없음")
    else:
        # [할 일] → "상인 보내기" 줄로 상인을 고른다(화면 조작)
        await js(pg, "() => { const C=K.require('a2ctx'); C.closeOver(); C.sheets.close(); }")
        await pg.wait_for_timeout(250)
        if await js(pg, "() => { const e=document.querySelector('#a2-next .a2-next__more'); return !!e && !e.hidden; }"):
            await pg.locator("#a2-next .a2-next__more").click()
            await pg.wait_for_selector("#a2-todo-drawer .a2-tdr__row", timeout=3000)
            row = pg.locator("#a2-todo-drawer .a2-tdr__row", has_text="상인")
            run.did["todo_merchant_row"] = await row.count()
            if await row.count():
                await row.first.click()
                await pg.wait_for_timeout(500)
            else:
                await pg.keyboard.press("Escape")
        await send_merchant(pg, run, mid, label="tut5")
        seen["5b"] = await band_text()
    walk = []
    for i in range(6):
        if await wait_step(6, 4):
            break
        u = await js(pg, "(id) => { const C=K.require('a2ctx'); const u=C.unitById(id); return u?[C.st.turn,u.at,u.goal]:[C.st.turn,'gone']; }", mid)
        walk.append(u)
        await end_turn(pg, run)
        await check_band(pg, run)
    ok5 = await wait_step(6)
    run.did["tut_merchant_walk"] = walk
    run.log(f"튜토리얼 5단계(무역로, 상인 저절로 걷기 {walk}) → {await tut_step(pg)}")
    if not ok5:
        run.errors.append("튜토리얼 5단계: 상인이 무역로를 열지 못함(주입 없이)")
    await shot(pg, run, "tut6")
    seen[6] = await band_text()
    # ---- 6단계: 외교 탁자에서 이미 만난 세력에게 통상 조약 제안(또는 온 제안을 받아들임)
    await handle_dialogs(pg, run)
    if not await wait_step(7, 2):
        await open_over(pg, "diplo")
        await shot(pg, run, "tut6_diplo")
        b = pg.locator('.a2-leader__acts .k-btn:not([aria-disabled="true"])', has_text="통상 조약 제안")
        run.did["tut_propose_btns"] = await b.count()
        if await b.count():
            await b.first.click()
            await pg.wait_for_timeout(700)
            run.did["tut_propose"] = 1
        await close_over(pg)
    if not await wait_step(7, 8):
        run.errors.append("튜토리얼 6단계: 통상 조약을 맺지 못함(주입 없이)")
    run.log(f"튜토리얼 6단계(통상) → {await tut_step(pg)}")
    await shot(pg, run, "tut7")
    seen[7] = await band_text()
    # ---- 7단계: 도읍 보병을 골라 테두리가 선 "수비대 약한 고을"을 지도에서 눌러 공격 → 차지
    for i in range(3):
        await handle_dialogs(pg, run)
        info = await js(pg, """() => { const C=K.require('a2ctx'); const st=C.st; const wk=C.E.tutorialWeak(st);
          const u=st.units.find(x=>x.f===C.viewer&&x.t==='inf'&&x.mv>0&&!x.acted&&C.E.attackTargets(st,x.id).some(t=>t.city===wk));
          return {wk, owner: wk!=null?st.owner[wk]:null, u: u?u.id:null, at: u?u.at:null}; }""")
        run.did.setdefault("tut7_info", []).append(info)
        if info["u"] is not None:
            await click_unit(pg, run, info["at"])
            # 도읍을 누르면 상인이 먼저 골라진다(C1) → 카드 머리 순환 [다음 ›]으로 보병까지(B3 안내와 같음)
            for _k in range(4):
                if not await js(pg, "() => { const C=K.require('a2ctx'); const u=C.unitById(C.sel.unit); return !(u && u.t==='inf'); }"):
                    break
                nx = pg.locator(".a2-card .a2-cycle__next")
                if not await nx.count():
                    break
                await nx.first.click()
                await pg.wait_for_timeout(350)
                run.did["tut7_cycle"] = run.did.get("tut7_cycle", 0) + 1
            if await js(pg, "() => { const C=K.require('a2ctx'); const u=C.unitById(C.sel.unit); return !(u && u.t==='inf'); }"):
                # 고을 시트의 [여기 있는 부대]에서 보병 고르기
                await js(pg, "(c) => { const C=K.require('a2ctx'); C.selectCity(c); C.sheets.sheet().snap('full'); }", info["at"])
                await pg.wait_for_timeout(300)
                await pg.locator(".a2-sheet .a2-urow", has_text="보병").first.click()
                await pg.wait_for_timeout(300)
            if i == 0:
                await shot(pg, run, "tut7_select")
            ok = await click_target_for_preview(pg, run, info["wk"])
            if not ok:   # 보병을 고른 채 약한 고을을 누르면 그 고을 카드에 [공격](C1) → 전투 창
                if await js(pg, "(w) => K.require('a2ctx').sel.city !== w", info["wk"]):
                    run.errors.append(f"튜토리얼 7단계: 약한 고을을 눌렀는데 카드가 그 고을이 아님 {await js(pg, '() => K.require(\'a2ctx\').sel')}")
                await card_attack(pg, run)
            if await js(pg, "() => !!document.querySelector('.k-scrim .a2-combat')"):
                await shot(pg, run, "tut7_preview")
                run.did["tut7_preview"] = await js(pg, "() => document.querySelector('.k-scrim .a2-combat__est').textContent")
                await pg.locator(".k-scrim .k-dialog__actions .k-btn--primary").click()
                await pg.wait_for_timeout(600)
                run.did["attack"] = run.did.get("attack", 0) + 1
            if await wait_step(8, 6):
                break
        await end_turn(pg, run)
    if (await tut_step(pg) or 0) < 8:
        run.errors.append("튜토리얼 7단계: 고을을 차지하지 못함(주입 없이)")
    run.log(f"튜토리얼 7단계(차지) → {await tut_step(pg)}")
    await js(pg, "() => { const C=K.require('a2ctx'); C.closeOver(); C.sheets.close(); C.clearSel(); }")
    await pg.wait_for_timeout(300)
    await shot(pg, run, "tut8")
    seen[8] = await band_text()
    # ---- 8단계: 상단 [승리 현황] 버튼(강조됨)을 눌러 열기
    run.did["tut8_hint"] = await js(pg, "() => { const h=document.querySelector('.is-hint'); return h ? h.className : null; }")
    if await pg.locator(".a2-hud__vic").is_visible():
        await pg.locator(".a2-hud__vic").click()
    else:   # 좁은 화면: [메뉴] → [승리 현황]
        await pg.locator(".a2-hud__menu").click()
        await pg.wait_for_timeout(300)
        await pg.locator(".k-scrim .k-btn", has_text="승리 현황").first.click()
    await pg.wait_for_timeout(900)
    await shot(pg, run, "tut8_victory")
    await close_over(pg)
    await pg.wait_for_timeout(700)
    final = await tut_step(pg)
    run.did["tutorial_final_step"] = final
    run.did["tutorial_texts"] = {str(k): (v or "")[:60] for k, v in seen.items()}
    run.did["tutorial_turn_end"] = await js(pg, "() => K.require('a2ctx').st.turn")
    run.did["tutorial_seconds_headless"] = round(time.time() - t_start)
    await shot(pg, run, "tut_done")
    if (final or 0) <= 8:
        run.errors.append(f"튜토리얼이 8단계를 넘지 못함(단계 {final})")


async def finish_via_menu(pg, run):
    """교사 [마무리](C3 finishAsk → endAt): 메뉴 → [마무리] → 확인 [이번 계절 뒤 마무리]. 없으면 오류로 적고 승리 현황 판 버튼으로."""
    await js(pg, "() => { const C=K.require('a2ctx'); C.closeOver(); C.sheets.close(); }")
    await pg.locator(".a2-hud__menu").click()
    await pg.wait_for_timeout(300)
    b = pg.locator(".k-scrim .a2-menu__b", has_text="마무리")
    if await b.count():
        await b.first.click()
    else:
        run.errors.append("메뉴에 [마무리]가 없음")
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(200)
        await js(pg, "() => K.require('a2ctx').openOver('victory')")
        await pg.wait_for_timeout(300)
        await pg.locator("#a2-over .a2-vfin .k-btn").first.click()
    await pg.wait_for_selector(".k-scrim .k-dialog__actions .k-btn--primary", timeout=4000)
    await shot(pg, run, "finish_ask")
    await pg.locator(".k-scrim .k-dialog__actions .k-btn--primary").click()
    await pg.wait_for_timeout(400)
    ea = await js(pg, "() => { const st=K.require('a2ctx').st; return st.endAt ? {turn: st.endAt.turn, limit: st.limits.turns, now: st.turn} : null; }")
    run.did.setdefault("endAt", []).append(ea)
    if not ea or ea["turn"] != ea["now"] or ea["limit"] != ea["now"]:
        run.errors.append(f"[마무리] 뒤 endAt이 안 걸림 {ea}")


async def to_result(pg, run, tag, tries=240):
    for i in range(tries):
        await pg.wait_for_timeout(500)
        await handle_dialogs(pg, run)
        if await js(pg, "() => K.require('a2ctx').screen === 'result'"):
            return True
    run.errors.append(f"{tag}: 결과 화면이 안 뜸")
    return False


async def result_screen(pg, run, tag):
    """C3 결과 화면: [점수] 탭(점수표·알게 된 것) → [국토 보고서] 탭(.a2-report, 4컷 지도) → [타이틀로]."""
    await pg.wait_for_timeout(900)
    info = await js(pg, """() => { const C=K.require('a2ctx'); const s=document.querySelector('#a2-screen.a2-result');
      return {winner: C.st && C.st.winner ? C.st.winner : null, turn: C.st ? C.st.turn : null, mode: C.st ? C.st.mode : null,
        screen: !!s && !s.hidden, rows: s ? s.querySelectorAll('.a2-score tbody tr').length : 0,
        tabs: s ? [...s.querySelectorAll('.a2-result__tabs .k-tab')].map(e=>e.textContent.trim()) : [], hist: C.st && C.st.hist ? C.st.hist.t : null}; }""")
    run.did[tag] = info
    if not info["screen"] or info["rows"] < 2:
        run.errors.append(f"{tag}: 결과 화면 점수표 이상 {info}")
    await shot(pg, run, tag)
    await js(pg, "() => { const e=document.querySelector('.a2-result__panel') || document.querySelector('.a2-result'); if (e) e.scrollTop = 99999; }")
    await shot(pg, run, tag + "_learn")
    rep = pg.locator(".a2-result__tabs .k-tab", has_text="국토 보고서")
    if await rep.count():
        await rep.first.click()
        await pg.wait_for_timeout(900)
        r = await js(pg, "() => { const r=document.querySelector('#a2-screen .a2-report'); return r ? {canvas: r.querySelectorAll('canvas, svg').length, text: r.textContent.length} : null; }")
        run.did[tag + "_report"] = r
        if not r:
            run.errors.append(f"{tag}: [국토 보고서] 탭에 .a2-report 없음")
        await shot(pg, run, tag + "_report")
    else:
        run.errors.append(f"{tag}: 결과 화면에 [국토 보고서] 탭 없음 {info['tabs']}")
    await pg.locator(".a2-result__acts .k-btn", has_text="타이틀로").click()
    await pg.wait_for_selector(".a2-title__h", timeout=8000)
    await pg.wait_for_timeout(500)


async def hotseat4(pg, run, rounds=3):
    """핫시트 사람 4명(4단계 검토에서 추가): 넘김 화면에서 지도 가림, 좌석별 안개가 다름, 3라운드."""
    await pg.locator(".a2-title__b", has_text="함께 하기: 한 기기").click()
    await pg.wait_for_timeout(400)
    # 네 자리 모두 사람
    cards = pg.locator(".a2-fcard")
    for i in range(4):
        await cards.nth(i).locator(".k-choice__opt", has_text="사람").click()
        await pg.wait_for_timeout(120)
    await pg.locator(".k-choice__opt", has_text="45분 수업").click()
    await shot(pg, run, "hot4_setup")
    await pg.locator(".a2-setup__go").click()
    await pg.wait_for_timeout(1500)
    hand, fogs, viewers, covered = 0, {}, [], []
    for i in range(rounds * 4):
        cover = await js(pg, "() => !document.getElementById('a2-cover').hidden")
        if cover:
            hand += 1
            # 넘김 화면: 지도·상황줄이 가려져 있어야 함(화면 가운데와 네 귀퉁이가 덮개 안)
            ok = await js(pg, """() => { const c=document.getElementById('a2-cover'); const pts=[[innerWidth/2,innerHeight/2],[8,8],[innerWidth-8,8],[8,innerHeight-8],[innerWidth-8,innerHeight-8]];
              return pts.every(p => { const e=document.elementFromPoint(p[0],p[1]); return e && c.contains(e); }); }""")
            covered.append(bool(ok))
            if hand <= 4:
                await shot(pg, run, f"hot4_handoff{hand}")
            await pg.locator(".a2-handoff__in .k-btn--primary").click()
            await pg.wait_for_timeout(900)
            await handle_dialogs(pg, run)
        s = await st(pg)
        if s is None:
            break
        viewers.append(s["f"])
        fogs[s["f"]] = await js(pg, "() => { const C=K.require('a2ctx'); return C.E.fog(C.st, C.viewer).join(''); }")
        if i < 4:
            await shot(pg, run, f"hot4_seat{s['f']}")
        await do_settle(pg, run)
        if i % 4 == 1:
            await do_research(pg, run)
        r = await end_turn(pg, run)
        if r is None:
            break
    info = await js(pg, "() => { const C=K.require('a2ctx'); return {turn:C.st.turn, kind:C.kind, humans:C.st.factions.filter(F=>F.kind!=='ai').length}; }")
    run.did["hot4"] = {"handoffs": hand, "viewers": viewers, "covered_all": all(covered) and len(covered) > 0,
                       "fog_differs": len(set(fogs.values())) == len(fogs) and len(fogs) == 4, "turn": info["turn"], "humans": info["humans"]}
    if not (all(covered) and covered):
        run.errors.append("핫시트: 넘김 화면이 지도를 다 가리지 못함")
    if len(set(fogs.values())) != 4:
        run.errors.append("핫시트: 좌석별 안개가 같음")
    if viewers[:4] != [0, 1, 2, 3]:
        run.errors.append(f"핫시트: 차례 순서 이상 {viewers[:8]}")
    await shot(pg, run, "hot4_end")
    await js(pg, "() => { const C=K.require('a2ctx'); C.save(); C.quitToTitle(); }")
    await pg.wait_for_timeout(600)


async def lesson_game(pg, run):
    """30분 수업 판(lesson, 18턴) 한 판을 끝까지: 설정 기본값이 30분 수업인지, 수업 초점 목표 1종, 턴마다 개척 + 가끔 연구·공사,
    턴 끝은 인장(빈 턴이면 1번) 또는 Shift+E. 18턴 안에 결과 화면 → [국토 보고서] → 타이틀."""
    t_start = time.time()
    await pg.locator(".a2-title__b", has_text="혼자 하기").click()
    await pg.wait_for_timeout(400)
    await pg.locator(".a2-fcard__pick").nth(1).click()
    default = await js(pg, "() => { const i=document.querySelector('.a2-pick--time input:checked'); return i ? i.value : null; }")
    run.did["lesson_default"] = default
    if default != "lesson":
        run.errors.append(f"설정 기본 수업 시간이 30분 수업(lesson)이 아님: {default}")
        await pg.locator(".k-choice__opt", has_text="30분 수업").click()
    goal = pg.locator(".a2-pick--goal .k-choice__opt")
    if await goal.count() >= 2:
        await goal.nth(1).click()
        await pg.wait_for_timeout(200)
    await shot(pg, run, "lesson_setup")
    await pg.locator(".a2-setup__go").click()
    await pg.wait_for_timeout(1500)
    await handle_dialogs(pg, run)
    info = await js(pg, "() => { const st=K.require('a2ctx').st; return {mode: st.mode, turns: st.limits.turns, goal: st.lessonGoal || null}; }")
    run.did["lesson_start"] = info
    if info["mode"] != "lesson" or info["turns"] != 18:
        run.errors.append(f"수업 판 모드 이상 {info}")
    await shot(pg, run, "lesson_start")
    seals, turns = 0, []
    for t in range(24):
        s = await st(pg)
        if s is None or s["phase"] == "over" or await js(pg, "() => K.require('a2ctx').screen === 'result'"):
            break
        turns.append(s["turn"])
        await do_settle(pg, run)
        if t % 3 == 0:
            await do_research(pg, run)
            await do_queue(pg, run)
        await handle_dialogs(pg, run)
        if t == 6:
            await shot(pg, run, "lesson_mid")
        await js(pg, "() => { const C=K.require('a2ctx'); C.closeOver(); C.sheets.close(); }")
        if await js(pg, "() => { const e=document.getElementById('a2-next'); return e && !e.hidden && e.dataset.kind === 'end'; }"):
            await pg.locator("#a2-next .a2-next__main").click()   # 빈 턴: 인장 1번 = 턴 끝(C-5)
            seals += 1
        else:
            await pg.keyboard.press("Shift+E")
        await pg.wait_for_timeout(200)
        r = await wait_my_turn(pg, run, timeout=180)
        if r is None or r.get("over") or r.get("screen") == "result":
            break
    run.did["lesson_turns"] = turns
    run.did["lesson_seal_end"] = seals
    ok = await to_result(pg, run, "lesson")
    if ok:
        fin = await js(pg, "() => { const st=K.require('a2ctx').st; return {turn: st.turn, winner: st.winner, hist: st.hist ? st.hist.t : null, goal: st.lessonGoal || null}; }")
        run.did["lesson_end"] = fin
        if fin["turn"] > 18:
            run.errors.append(f"수업 판이 18턴 안에 안 끝남 {fin}")
        await result_screen(pg, run, "lesson_result")
    run.did["lesson_seconds_headless"] = round(time.time() - t_start)


# ------------------------------------------------------------------ 움직임 줄이기(prefers-reduced-motion)
async def run_reduced(name, w, h):
    """reduced-motion: 시대 전환이 정지 그림 + [계속], 시트·덮개는 불투명도만(120ms), 무한 반복 애니메이션 없음, 몇 턴 진행."""
    run = Run(name, w, h)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce")
        pg = await ctx.new_page()
        pg.on("console", lambda m: run.errors.append(m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: run.errors.append("pageerror: " + str(e)))
        await pg.goto(URL)
        await js(pg, "() => { localStorage.clear(); localStorage.setItem('ngf1.settings', JSON.stringify({speed:'fast', lite:false})); }")
        await pg.reload()
        await pg.wait_for_selector(".a2-title__h", timeout=20000)
        run.did["reducedMotion"] = await js(pg, "() => K.reducedMotion()")
        await pg.locator(".a2-title__b", has_text="혼자 하기").click()
        await pg.wait_for_timeout(300)
        await pg.locator(".k-choice__opt", has_text="45분 수업").click()
        await pg.locator(".a2-setup__go").click()
        await pg.wait_for_timeout(1200)
        await handle_dialogs(pg, run)
        s = await st(pg)
        await js(pg, "() => { const C=K.require('a2ctx'); C.selectCity(C.st.factions[C.viewer].capital); }")
        await pg.wait_for_timeout(200)
        run.did["sheet_transition"] = await js(pg, "() => { const s=document.querySelector('.a2-card'); const cs=getComputedStyle(s); return cs.transitionProperty + ' ' + cs.transitionDuration; }")
        await shot(pg, run, "rm_sheet")
        await js(pg, "() => K.require('a2ctx').sheets.close()")
        await open_over(pg, "tech")
        run.did["over_anim"] = await js(pg, "() => { const cs=getComputedStyle(document.getElementById('a2-over')); return cs.animationName + ' ' + cs.animationDuration; }")
        await close_over(pg)
        # 시대 전환: 정지 그림 + [계속](저절로 닫히지 않음)
        await js(pg, "() => { K.require('a2ctx').hud.eraTransition(2); }")
        await pg.wait_for_timeout(3200)   # 움직임이 있을 때는 2.6초 뒤 저절로 닫힘 → 여기서는 남아 있어야 함
        era = await js(pg, "() => { const e=document.querySelector('.a2-era'); if(!e) return null; const img=e.querySelector('.a2-era__img'); return {btn: !!e.querySelector('.k-btn--primary'), transition: img ? img.style.transition : null}; }")
        run.did["era"] = era
        await shot(pg, run, "rm_era")
        if not era or not era["btn"]:
            run.errors.append("reduced-motion: 시대 전환에 [계속] 버튼이 없거나 저절로 닫힘")
        else:
            await pg.locator(".a2-era .k-btn--primary").click()
            await pg.wait_for_timeout(400)
        # 무한 반복 애니메이션이 도는 요소가 없어야 함
        run.did["infinite_anims"] = await js(pg, "() => document.getAnimations().filter(a => a.effect && a.effect.getTiming().iterations === Infinity).length")
        for t in range(3):
            await do_attack(pg, run, label="rm_attack" if t == 0 else None)
            await do_settle(pg, run)
            await do_research(pg, run)
            await do_queue(pg, run)
            r = await end_turn(pg, run)
            if r is None:
                break
        run.did["turn"] = (await st(pg))["turn"]
        await shot(pg, run, "rm_turn4")
        await b.close()
    return run


# ------------------------------------------------------------------ 한 판
async def run_one(name, w, h):
    run = Run(name, w, h)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": w, "height": h})
        pg = await ctx.new_page()
        pg.on("console", lambda m: run.errors.append(m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: run.errors.append("pageerror: " + str(e)))

        async def on_dialog(d):
            run.dialogs.append(d.type + ": " + d.message)
            await d.dismiss()
        pg.on("dialog", lambda d: asyncio.ensure_future(on_dialog(d)))

        await pg.goto(URL)
        await js(pg, "() => { localStorage.clear(); localStorage.setItem('ngf1.settings', JSON.stringify({speed:'fast', lite:%s})); }" % ("true" if w >= 1000 else "false"))
        await pg.reload()
        await pg.wait_for_selector(".a2-title__h", timeout=20000)
        await pg.wait_for_timeout(800)
        await shot(pg, run, "title")

        # ---------- 튜토리얼 ----------
        run.log("튜토리얼 판")
        await js(pg, BAND_HOOK)
        run.did["tut_t0"] = time.time()
        await pg.locator(".a2-title__b", has_text="처음 배우기").click()
        await pg.wait_for_timeout(1500)
        await handle_dialogs(pg, run)
        await shot(pg, run, "tut1")
        s = await st(pg)
        await click_unit(pg, run, s["cap"])
        await pg.wait_for_timeout(300)
        sel = await js(pg, "() => K.require('a2ctx').sel")
        if sel.get("unit") is not None:
            await click_unit(pg, run, s["cap"])   # 두 번째 누르면 고을
        await js(pg, "() => { const C=K.require('a2ctx'); C.sheets.openCity(C.st.factions[C.viewer].capital); C.sheets.sheet().snap('half'); }")
        await pg.wait_for_timeout(800)
        await shot(pg, run, "tut1_citysheet")
        await js(pg, "() => K.require('a2ctx').sheets.sheet().snap('full')")
        await pg.wait_for_timeout(300)
        await shot(pg, run, "tut1_citysheet_full")
        await js(pg, "() => K.require('a2ctx').sheets.close()")
        await pg.wait_for_timeout(700)
        await shot(pg, run, "tut2")
        await do_settle(pg, run, label="tut2_settle_quiz")
        await pg.wait_for_timeout(700)
        await shot(pg, run, "tut3")
        await do_queue(pg, run, label="tut3_queue")
        await pg.wait_for_timeout(700)
        await do_research(pg, run, label="tut4_tech")
        await pg.wait_for_timeout(700)
        tstep = await js(pg, "() => K.require('a2ctx').st.tutorial.step")
        run.log(f"튜토리얼 단계 {tstep}")
        run.did["tutorial_step"] = tstep
        await shot(pg, run, "tut_after")
        await end_turn(pg, run)
        await shot(pg, run, "tut_turn2")
        await tutorial_rest(pg, run)
        # 메뉴 → 타이틀
        await pg.locator(".a2-hud__menu").click()
        await pg.locator(".k-scrim .k-btn", has_text="타이틀로").click()
        await pg.wait_for_timeout(600)

        # ---------- 일반 판(빠른 판) ----------
        run.log("일반 판 시작")
        await pg.locator(".a2-title__b", has_text="혼자 하기").click()
        await pg.wait_for_timeout(400)
        await pg.locator(".a2-fcard__pick").nth(0).click()
        await pg.locator(".k-choice__opt", has_text="45분 수업").click()
        await shot(pg, run, "setup")
        await pg.locator(".a2-setup__go").click()
        await pg.wait_for_timeout(1500)
        await handle_dialogs(pg, run)
        dbg = await js(pg, "() => { const e=document.elementFromPoint(700, 90); return e ? e.tagName + '.' + e.className : null; }")
        run.notes.append("지도 위 (700,90) 요소: " + str(dbg))
        await shot(pg, run, "game_start")
        for t in range(TURNS):
            s = await st(pg)
            if s is None or s["phase"] == "over":
                break
            first = t == 0
            run.log(f"턴 {s['turn']} 고을 {s['cities']} 엽전 {s['gold']} 기술 {len(s['techs'])} 무역로 {s['routes']}")
            if t in (0, 3) or not run.did.get("attack"):
                await do_attack(pg, run, label="attack" if not run.did.get("attack") else None)
            if t == 0:
                await check_todo(pg, run, label="todo")
            await do_settle_all(pg, run, label="settle_quiz" if not run.did.get("settle") else None, right=(t % 2 == 0))
            await do_research(pg, run, label="tech" if first else None)
            await do_queue(pg, run, label="queue" if first else None)
            await do_trade(pg, run, label="trade")
            await do_diplo(pg, run, label="diplo")
            await do_daily(pg, run, label="daily_quiz" if first else None)
            await handle_dialogs(pg, run)
            await check_band(pg, run)
            await check_clip(pg, run)
            if t == 2:
                await shot(pg, run, "midgame")
                for nm in ("tech", "trade", "diplo", "queue"):
                    await open_over(pg, nm)
                    await shot(pg, run, "over_" + nm)
                    await close_over(pg)
                await js(pg, "() => K.require('a2ctx').openOver('culture')")
                await shot(pg, run, "over_culture")
                await close_over(pg)
                await js(pg, "() => K.require('a2ctx').openOver('victory')")
                # GRAND 2026-12-08: 쪽지가 승리 현황 판의 닫기(X)를 덮지 않는지 — 쪽지를 하나 띄운 채 닫기 단추 한가운데를 누를 수 있나
                await js(pg, "() => K.require('a2news').push('시험 쪽지: 승리 현황 닫기 확인', {cat:'info', ms: 8000})")
                await pg.wait_for_timeout(250)
                cov = await js(pg, """() => { const b = document.querySelector('#a2-over .a2-over__close'); if (!b) return 'no-close';
                    const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                    return e && (e === b || b.contains(e)) ? 'free' : (e ? (e.closest('#a2-notes') ? 'note' : (e.className || e.tagName) + '') : 'none'); }""")
                run.did["victory_close"] = cov
                if cov != "free":
                    run.errors.append("승리 현황 닫기(X)가 가려짐: " + str(cov))
                await shot(pg, run, "over_victory")
                await close_over(pg)
                await js(pg, "() => K.require('a2ctx').openOver('log')")   # 전황 일지 = 왼쪽 서랍(B2), openOver('log')는 열고 닫기
                await shot(pg, run, "over_log")
                run.did["log_drawer"] = await js(pg, "() => K.require('a2ctx').log.isOpen()")
                await js(pg, "() => K.require('a2ctx').openOver('log')")
                await pg.wait_for_timeout(300)
                if await js(pg, "() => K.require('a2ctx').log.isOpen()"):
                    run.errors.append("전황 일지 서랍이 openOver('log') 두 번째에 안 닫힘")
                await close_over(pg)
                await pg.locator(".a2-res--food").click()      # 자원 +N 누르면 툴팁 3줄(고정) → [내역 전체]
                await pg.wait_for_timeout(300)
                run.did["income_tip"] = await js(pg, "() => { const t=document.getElementById('a2-restip'); return t && !t.hidden ? t.querySelectorAll('.a2-tip__l').length : 0; }")
                await shot(pg, run, "income_tip")
                await pg.locator("#a2-restip .a2-tip__all").click()
                await pg.wait_for_timeout(300)
                await shot(pg, run, "income")
                await pg.keyboard.press("Escape")
                await pg.wait_for_timeout(250)
            # 턴 종료(인장)
            t0 = time.time()
            if t == 1:
                await js(pg, "() => { const C=K.require('a2ctx'); C.closeOver(); C.sheets.close(); }")
                await pg.keyboard.press("Shift+E")      # Shift+E = 할 일 남겨도 바로 턴 끝
                await pg.wait_for_timeout(450)
                await shot(pg, run, "ai_turn")
                r = await wait_my_turn(pg, run)
            else:
                r = await end_turn(pg, run)
            run.log(f"  AI 차례 {round((time.time()-t0)*1000)}ms")
            if r is None:
                break
            if t == 0:
                await shot(pg, run, "turn2_start")
            if r.get("over") or r.get("screen") == "result":
                await shot(pg, run, "result")
                break
        await shot(pg, run, "game_late")
        run.did["event_bands"] = await js(pg, "() => (window.__bands||[]).length")
        end_state = await st(pg)
        run.did["final"] = {k: end_state[k] for k in ("turn", "cities", "gold", "routes", "techs")} if end_state else None

        # ---------- 저장 후 새로고침 복원 ----------
        run.log("새로고침 복원")
        before = await js(pg, "() => { const C=K.require('a2ctx'); return {turn:C.st.turn, hash:C.E.hash(C.st)}; }")
        await pg.reload()
        await pg.wait_for_selector(".a2-title__h", timeout=20000)
        await pg.wait_for_timeout(600)
        await shot(pg, run, "reload_title")
        await pg.locator(".a2-title__b", has_text="이어 하기").first.click()
        await pg.wait_for_timeout(1500)
        await handle_dialogs(pg, run)
        after = await js(pg, "() => { const C=K.require('a2ctx'); return {turn:C.st.turn, hash:C.E.hash(C.st)}; }")
        run.did["restore"] = {"before": before, "after": after, "same": before == after}
        if before != after:
            run.errors.append(f"복원 불일치 {before} {after}")
        await shot(pg, run, "reload_restored")

        # ---------- 2D 모드 ----------
        run.log("2D 모드")
        await pg.locator(".a2-hud__menu").click()
        await pg.locator(".k-scrim .k-btn", has_text="설정").click()
        await pg.wait_for_timeout(400)
        await shot(pg, run, "settings")
        await pg.locator(".k-scrim .k-switch", has_text="평면").click()
        await pg.wait_for_timeout(400)
        await pg.locator(".k-scrim .k-dialog__actions .k-btn").last.click()
        await pg.wait_for_timeout(1200)
        mode = await js(pg, "() => K.require('a2ctx').MV.mode")
        run.did["mode2d"] = mode
        await shot(pg, run, "mode_2d")
        s = await st(pg)
        await click_unit(pg, run, s["cap"])
        await js(pg, "() => { const C=K.require('a2ctx'); C.selectCity(C.st.factions[C.viewer].capital); }")
        await pg.wait_for_timeout(400)
        await shot(pg, run, "mode_2d_sheet")
        await do_attack(pg, run)
        await end_turn(pg, run)
        await shot(pg, run, "mode_2d_turn")
        for t2 in range(2):   # 2D에서 몇 턴 더(개척·연구·공사·오늘의 탐구)
            await do_settle(pg, run)
            await do_research(pg, run)
            await do_queue(pg, run)
            await do_daily(pg, run)
            await end_turn(pg, run)
        run.did["mode2d_turn"] = (await st(pg))["turn"]
        # ---------- 결과 화면(메뉴 [마무리] = endAt → 이번 계절 뒤 점수로 끝냄) ----------
        run.log("결과 화면")
        await handle_dialogs(pg, run)
        await finish_via_menu(pg, run)
        await pg.keyboard.press("Shift+E")      # Shift+E = 바로 턴 끝(E는 이제 '다음 행동')
        await to_result(pg, run, "result")
        await result_screen(pg, run, "result")
        run.did["online_button_visible"] = await js(pg, "() => { const o=document.querySelector('.a2-title__online'); return !!o && !o.hidden; }")
        # 다시 3D로(설정 저장 확인 겸)
        await js(pg, "() => { const C=K.require('a2ctx'); C.settings.mode2d=false; C.applySettings(); }")
        await pg.wait_for_timeout(600)

        # ---------- 핫시트 2인 ----------
        run.log("핫시트")
        await pg.locator(".a2-title__b", has_text="함께 하기: 한 기기").click()
        await pg.wait_for_timeout(400)
        await shot(pg, run, "hotseat_setup")
        await pg.locator(".a2-setup__go").click()
        await pg.wait_for_timeout(1500)
        hand = 0
        for i in range(6):
            cover = await js(pg, "() => !document.getElementById('a2-cover').hidden")
            if cover:
                hand += 1
                if hand <= 2:
                    await shot(pg, run, f"handoff{hand}")
                await pg.locator(".a2-handoff__in .k-btn--primary").click()
                await pg.wait_for_timeout(1000)
                await handle_dialogs(pg, run)
            s = await st(pg)
            if hand == 1 and i < 2:
                await shot(pg, run, f"hotseat_seat{s['f']}")
            await do_settle(pg, run)
            r = await end_turn(pg, run)
            if r is None:
                break
        run.did["handoffs"] = hand
        hs = await js(pg, "() => { const C=K.require('a2ctx'); return {turn:C.st.turn, kind:C.kind}; }")
        run.did["hotseat"] = hs
        await shot(pg, run, "hotseat_end")
        await js(pg, "() => { const C=K.require('a2ctx'); C.save(); C.quitToTitle(); }")   # 넘김 화면이 떠 있을 수 있어 메뉴 대신 바로
        await pg.wait_for_timeout(600)
        # ---------- 핫시트 4인 ----------
        run.log("핫시트 4인")
        await hotseat4(pg, run)
        # ---------- 30분 수업 판(lesson 18턴) 끝까지 ----------
        if "--no-lesson" not in ARGS:
            run.log("30분 수업 판")
            await lesson_game(pg, run)
        await b.close()
    return run


async def main():
    os.makedirs(SHOTS, exist_ok=True)
    only = ARGS[ARGS.index("--only") + 1] if "--only" in ARGS else None
    sizes = [("390", 390, 844), ("1366", 1366, 768)]
    out = {}
    for name, w, h in sizes:
        if only and only != name:
            continue
        for f in os.listdir(SHOTS):
            if f.startswith(name + "_"):
                os.remove(os.path.join(SHOTS, f))
        t0 = time.time()
        try:
            run = await run_one(name, w, h)
        except Exception as e:
            print("실패:", e)
            raise
        rep = {"size": name, "seconds": round(time.time() - t0), "errors": run.errors, "dialogs": run.dialogs,
               "ai_wait_ms": run.ai_ms, "did": run.did, "notes": run.notes, "shots": run.shots, "steps": run.steps,
               "contrast_fail": [c for c in run.contrast if not c.get("disabled")], "contrast_disabled": [c for c in run.contrast if c.get("disabled")]}
        out[name] = rep
        with open(os.path.join(SHOTS, f"e2e_report_{name}.json"), "w") as fp:
            json.dump(rep, fp, ensure_ascii=False, indent=1)
        print(f"== {name}: 오류 {len(run.errors)}개, 대화상자 {len(run.dialogs)}개, 한 일 {json.dumps(run.did, ensure_ascii=False)}")
        for e in sorted(set(run.did.get("app_issues", [])))[:12]:
            print("   (앱 문제, 시험은 우회) ", e)
        for e in run.errors[:20]:
            print("   !", e)
    for name, r in out.items():
        cf = r.get("contrast_fail", [])
        print(f"   [{name}] 글자 대비 미달(비활성 제외) {len(cf)}건: {[(c['el'], c['text'], c['ratio'], c['shot']) for c in cf][:16]}")
    if not only or only == "rm":
        for f in os.listdir(SHOTS):
            if f.startswith("rm_"):
                os.remove(os.path.join(SHOTS, f))
        run = await run_reduced("rm", 390, 844)
        rep = {"size": "rm", "errors": run.errors, "did": run.did, "notes": run.notes, "shots": run.shots, "steps": run.steps,
               "contrast_fail": [c for c in run.contrast if not c.get("disabled")]}
        out["rm"] = rep
        with open(os.path.join(SHOTS, "e2e_report_rm.json"), "w") as fp:
            json.dump(rep, fp, ensure_ascii=False, indent=1)
        print(f"== rm(움직임 줄이기 390): 오류 {len(run.errors)}개, 한 일 {json.dumps(run.did, ensure_ascii=False)}")
        for e in run.errors[:20]:
            print("   !", e)
    bad = sum(len(r["errors"]) + len(r.get("dialogs", [])) for r in out.values())
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    asyncio.run(main())
