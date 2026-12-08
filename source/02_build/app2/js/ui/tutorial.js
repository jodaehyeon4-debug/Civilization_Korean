/* ui/tutorial.js — 튜토리얼 판 8단계(01_plan 4.21, 글 W11) · 07 UX 개편 B3
 *   1 내 고을 찾기 → 이웃 한 곳 살펴보기 → 2 개척(+퀴즈) → 3 공사 넣기(장터) → 4 연구 고르기(+퀴즈 앞당기기)
 *   → 5 상인 보내기와 무역로 → 6 외교(통상 조약) → 7 부대로 약한 고을 차지(전투 미리 보기) → 8 승리 현황
 *   2~7은 엔진 E.tutorialStatus로, 1·8은 화면 조작(고른 고을·열린 판)으로 판단. 조건을 채우면 다음 단계로. 언제든 건너뛰기.
 *
 * 안내 대상(강조 테두리 `.is-tut-hint`, 탭은 옛 `.is-hint`도 함께): 다음 행동 인장 판 #a2-next · 탭 판 #a2-tabs .a2-tab[data-tab]
 *   · 선택 카드 .a2-card__acts 기본 버튼 · 공사 판 .a2-qp__now .a2-opt__add · 기술 판 .a2-tt-rec 버튼 · 외교 판 .a2-dp-row__go
 *   · 지도 도구 #a2-lens-btn(있을 때만) · [승리 현황]. 지도 위 목표는 MV.highlight(…, "target").
 *
 * 왜 3단계에서 안 넘어갔나(2026-12-07): 3단계 판정(E.tutorialStatus[3] = 공사 대기열에 뭔가 있거나 시설이 있음)은 맞게 돌았다.
 *   막힌 것은 ① 옛 안내가 가리키던 `.a2-bar__btn[data-over]`가 없어져 아무 데도 강조가 안 됐고 ② 시험 스크립트가 `.a2-opt`(줄 li)를 눌러
 *   실제로는 아무것도 넣지 못했기 때문이다([넣기] 버튼은 `.a2-qp__now .a2-opt__add`). 이 파일은 이제 이벤트에만 기대지 않고 0.35초마다 상태를 다시 보고,
 *   단계를 넘긴 뒤 다음 단계 조건이 이미 채워져 있으면 이어서 넘긴다.
 *
 * 글: C.t("W11.<키>", 기본값). 키 목록은 DEFT(아래)에 있고, 글 JSON에 같은 키가 생기면 그것을 쓴다.
 *   첫 턴(턴 1)은 한 줄 안내만(ASTRA: 처음엔 내 고을 → 이웃 한 곳). 둘째 줄(배울 점)은 턴 2부터.
 */
K.define("a2tutorial", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var band, offs = [], active = false, finished = false, timer = null;
  var seen = { cap: false, nb: false }, manual = {};
  var lastStep = 0, lastH = -1, lastSig = "", lastMapKey = "", lastMapAt = 0, hinted = [], lastHintKey = "", checking = false;

  /* ------------------------------------------------ 글(기본값) */
  var DEFT = {
    t1cap: "지도에서 내 도읍 {capEul} 찾아 눌러요.",
    t1nb: "이번엔 이웃 고을 한 곳을 눌러 봐요.",
    t2pick: "테두리로 표시된 이웃 고을 하나를 눌러요.",
    t2go: "[개척하기]를 눌러요.",
    t3tab: "아래 [공사]를 눌러요.",
    t3add: "장터 줄의 [넣기]를 눌러요.",
    t4tab: "아래 [기술]을 눌러요.",
    t4add: "추천 기술의 [연구 시작]을 눌러요.",
    t5pick: "오른쪽 아래 [상인 보내기]를 눌러요.",
    t5map: "{atEul} 눌러 상인을 골라요.",
    t5send: "[이리로 보내기]를 눌러요.",
    t5dest: "갈 곳을 하나 고른 뒤 [이리로 보내기]를 눌러요.",
    t5wait: "오른쪽 아래 다음 행동 버튼을 눌러 다음 계절로 넘겨요.",
    t5force: "남은 일이 있으면 다음 행동 버튼을 길게 눌러 바로 넘겨요.",
    t5tech: "아래 [기술]에서 「장터와 보부상」을 연구해요.",
    t5make: "아래 [무역]에서 상인을 만들어요.",
    t6tab: "아래 [외교]를 눌러요.",
    t6go: "{who}의 [통상 조약 제안]을 눌러요.",
    t6in: "{who}의 제안이 왔어요. 오른쪽 아래 다음 행동 버튼을 눌러 답해요.",
    t6wait: "답을 기다려요. 다음 행동 버튼을 눌러 다음 계절로 넘겨요.",
    t6none: "아직 만난 세력이 없어요. 지도를 넓혀 이웃을 만나 봐요.",
    t7unit: "도읍을 눌러 보병을 골라요.",
    t7cycle: "카드의 화살표로 보병을 골라요.",
    t7go: "테두리로 표시된 {weakEul} 눌러 공격해요.",
    t7atk: "[공격]을 눌러요.",
    t7ok: "예상 피해를 보고 [공격]을 눌러요.",
    t8wide: "위쪽 [승리 현황]을 눌러요.",
    t8menu: "왼쪽 위 [메뉴]를 누르고 [승리 현황]을 골라요.",
    s2: "개척 퀴즈를 맞히면 엽전이 반으로 줄어요.",
    s2lens: "오른쪽 지도 도구 [지도 보기]에서 [개척]을 고르면 후보가 밝아져요.",
    s3: "장터는 엽전을 늘리고 무역로를 하나 더 낼 수 있게 해요.",
    s4: "연결된 국토 퀴즈를 맞히면 연구가 40% 앞당겨져요.",
    s5: "내게 없는 특산물이 있는 곳일수록 값이 커요.",
    s5wait: "{toEul} 가는 중이에요. 닿으면 무역로가 열려요{eta}.",
    s6: "통상 조약을 맺고 「개항장」 기술을 연구하면 그 세력 고을과도 무역로를 낼 수 있어요.",
    s7: "싸우기 전에 예상 피해를 먼저 볼 수 있어요. 수비대 체력이 0이 되면 차지해요.",
    s8: "승리의 길은 다섯 가지예요. 어느 길이 가까운지 정해 두면 판을 짜기 쉬워요."
  };
  function tx(key, vars) { return C.t("W11." + key, DEFT[key] || "", vars); }

  /* ------------------------------------------------ 강조 테두리 CSS(이 파일이 가진 것만: 안내 대상 + 둘째 줄) */
  (function css() {
    if (document.getElementById("a2-tut-css")) return;
    var s = document.createElement("style");
    s.id = "a2-tut-css";
    s.textContent =
      ".is-tut-hint { outline: 2px solid var(--accent); outline-offset: -2px; }\n" +
      ".k-btn--primary.is-tut-hint { outline-offset: 3px; }\n" +
      ".a2-next.is-end.is-tut-hint { outline-color: var(--bg); outline-width: 3px; }\n" +    // 석황 면 인장 판은 어두운 테두리
      ".a2.has-tut .a2-notes { top: calc(var(--hud-top) + var(--a2-tut-h, 0px)); }\n" +      // 쪽지가 안내 띠를 덮지 않게(B2 CSS와 같은 뜻)      // 석황 면 버튼은 안쪽 테두리가 안 보이니 바깥으로
      ".a2-tut__s { color: var(--fg); }\n" +
      ".a2-tut__t { font-weight: 600; }\n";
    document.head.appendChild(s);
  })();

  function step() { return C.st && C.st.tutorial ? C.st.tutorial.step : 1; }
  function mod(name) { try { return K.has(name) ? K.require(name) : null; } catch (e) { return null; } }
  function vis(e) {
    if (!e || e.hidden || e.closest("[hidden]")) return false;
    var r = e.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== "hidden";
  }
  function q(sel) {
    var all = document.querySelectorAll(sel);
    for (var i = 0; i < all.length; i++) if (vis(all[i])) return all[i];
    return null;
  }
  function btnIn(e) { return !e ? null : e.matches("button, .k-btn") ? e : e.querySelector("button, .k-btn"); }
  function enabled(b) { return b && b.getAttribute("aria-disabled") !== "true" && !b.disabled; }

  /* ------------------------------------------------ 시작·끝 */
  function start(resumed) {
    stop();
    active = true;
    finished = step() > 8;
    band = document.getElementById("a2-tut");
    band.hidden = false;
    document.getElementById("a2").classList.add("has-tut");
    seen = { cap: false, nb: false };
    var cap = function () { return C.st ? C.st.factions[C.viewer].capital : -1; };
    var see = function (c) { if (c == null) return; if (c === cap()) seen.cap = true; else seen.nb = true; check(); };
    offs.push(K.bus.on("a2:city-open", see));
    offs.push(K.bus.on("a2:unit-open", function (id) { var u = C.unitById && C.unitById(id); if (u) see(u.at); }));
    offs.push(K.bus.on("a2:victory-open", function () { manual[8] = true; check(); }));
    ["a2:state", "a2:turn", "a2:route", "a2:queued", "a2:research", "a2:next-focus", "a2:settled", "a2:proposed", "a2:moved"].forEach(function (ev) {
      offs.push(K.bus.on(ev, function () { setTimeout(check, 0); }));
    });
    // 좁은 화면: 지도를 만지면 띠가 한 줄로 접히고(지도를 덜 가림), 띠를 누르면 다시 펴진다
    var mapEl = document.getElementById("a2-map");
    var onDown = function () { setMin(true); };
    mapEl.addEventListener("pointerdown", onDown);
    offs.push(function () { mapEl.removeEventListener("pointerdown", onDown); });
    var onBand = function (e) { if (band.classList.contains("is-min") && !e.target.closest(".k-btn:not(.a2-tut__tog)")) { e.preventDefault(); setMin(false); } };
    band.addEventListener("click", onBand);
    offs.push(function () { band.removeEventListener("click", onBand); });
    if (window.ResizeObserver) { var ro = new ResizeObserver(measure); ro.observe(band); offs.push(function () { ro.disconnect(); }); }
    timer = setInterval(check, 350);      // 이벤트를 놓쳐도(판이 다시 그려져 강조가 지워짐 등) 0.35초 안에 바로잡는다
    lastSig = ""; lastHintKey = ""; lastMapKey = "";
    render();
  }
  function stop() {
    active = false;
    if (timer) { clearInterval(timer); timer = null; }
    offs.forEach(function (f) { f(); });
    offs = [];
    manual = {};
    var b = document.getElementById("a2-tut");
    if (b) { b.hidden = true; b.textContent = ""; }
    var root = document.getElementById("a2");
    if (root) { root.classList.remove("has-tut"); root.style.removeProperty("--a2-tut-h"); }
    lastH = -1; lastStep = 0; lastSig = "";
    if (b) b.classList.remove("is-min");
    clearHints();
    if (C.redraw && C.st) C.redraw();
  }
  function setMin(on) {
    if (!band || band.classList.contains("is-min") === on) return;
    band.classList.toggle("is-min", on);
    measure();
  }
  /** 띠 높이를 CSS 변수로(시트·덮개·지도 도구가 띠 아래에서 시작) */
  function measure() {
    var root = document.getElementById("a2");
    var h = active && band && !band.hidden ? Math.round(band.getBoundingClientRect().height) : 0;
    if (h === lastH) return;
    lastH = h;
    root.style.setProperty("--a2-tut-h", h + "px");
    var sh = C.sheets && C.sheets.sheet && C.sheets.sheet();
    if (sh && sh.isOpen && sh.isOpen()) { if (sh.snap && sh.current) sh.snap(sh.current(), true); }
    if (sh && sh._mark) sh._mark();
  }

  /* ------------------------------------------------ 단계 판정 */
  function trackSeen() {
    if (!C.st || !C.sel || C.sel.city == null) return;
    if (C.sel.city === C.st.factions[C.viewer].capital) seen.cap = true; else seen.nb = true;
  }
  function done(n) {
    if (n === 1) return seen.cap && seen.nb;
    if (n === 8) return !!manual[8] || C.over === "victory";
    var s = C.E.tutorialStatus(C.st, C.viewer);
    return !!s[n];
  }
  function go(n) {
    if (!C.st) return;
    if (C.myTurn()) C.act({ type: "tutorialStep", step: n }, { quiet: true });
    else C.st.tutorial.step = n;  // AI 차례 중이면 화면 쪽만(다음 행동 때 기록)
    if (n > 8) finished = true;
    lastSig = "";
    check();
  }
  /** 상태를 한 번 보고: 조건이 채워졌으면 0.45초 뒤 다음 단계로(그 단계 조건도 이미 채워졌으면 이어서), 아니면 띠·강조를 맞춘다 */
  function check() {
    if (!active || !C.st || !C.st.tutorial || C.screen !== "game") return;
    trackSeen();
    var n = step();
    if (n <= 8 && !finished && done(n)) {
      if (!checking) {
        checking = true;
        setTimeout(function () { checking = false; if (active && C.st && step() === n && done(n)) go(n + 1); }, 450);
      }
    }
    render(true);
  }

  /* ------------------------------------------------ 강조 */
  function clearHints() {
    hinted.forEach(function (e) { e.classList.remove("is-tut-hint", "is-hint"); });
    hinted = [];
    if (C.MV && C.st) { try { C.MV.highlight([], "target"); } catch (e) { /* 지도 없음 */ } }
    lastMapKey = "";
  }
  function setHints(els) {
    var keep = [];
    els.forEach(function (e) { if (e && keep.indexOf(e) < 0) keep.push(e); });
    hinted.forEach(function (e) { if (keep.indexOf(e) < 0) e.classList.remove("is-tut-hint", "is-hint"); });
    keep.forEach(function (e) {
      e.classList.add("is-tut-hint");
      if (e.classList.contains("a2-tab") || e.classList.contains("a2-hud__vic") || e.classList.contains("a2-hud__menu")) e.classList.add("is-hint");
    });
    var fresh = keep.filter(function (e) { return hinted.indexOf(e) < 0; });
    hinted = keep;
    // 판 안(스크롤되는 곳)에 있는 대상은 보이게 한 번 스크롤
    fresh.forEach(function (e) { if (e.closest(".a2-over__body, .a2-card__more, .a2-card")) { try { e.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (x) { /* 옛 브라우저 */ } } });
  }
  function setMap(ids) {
    var key = (ids || []).join(",");
    var now = Date.now();
    // 지도 고르기가 바뀔 때마다 applyHighlights()가 모든 강조를 지우므로, 같은 목록도 2초마다 다시 건다
    if (key === lastMapKey && now - lastMapAt < 2000) return;
    lastMapKey = key; lastMapAt = now;
    C.MV.highlight(ids || [], "target");
  }

  /* ------------------------------------------------ 단계별 계획: 한 줄 안내 · 둘째 줄 · 강조 대상 · 지도 목표 */
  function plan(n) {
    var st = C.st, f = C.viewer, F = st.factions[f], my = C.myTurn();
    var P = { t: "", s: null, els: [], map: [] };
    var later = st.turn > 1;            // 첫 턴은 한 줄만
    var over = C.over, cardEl = q(".a2-card:not([hidden])");
    var su = C.sel && C.sel.unit != null ? C.unitById(C.sel.unit) : null;
    var seal = q("#a2-next");
    var NA = null;
    if (my) { try { NA = C.E.nextActions(st, f, {}); } catch (e) { NA = null; } }
    var must0 = NA && NA.must && NA.must[0] ? NA.must[0].kind : null;
    var tab = function (name) { return q('#a2-tabs .a2-tab[data-tab="' + name + '"]'); };
    var cap = F.capital;

    if (n === 1) {
      if (!seen.cap) { P.t = tx("t1cap", { capEul: K.josa(C.cname(cap), "을") }); P.map = [cap]; }
      else { P.t = tx("t1nb"); P.map = my ? (C.legal().settle || []).map(function (x) { return x.city; }) : []; }
    } else if (n === 2) {
      var weak = C.E.tutorialWeak(st);
      var cand = my ? (C.legal().settle || []).map(function (x) { return x.city; }) : [];
      var isCand = C.sel.city != null && cand.indexOf(C.sel.city) >= 0 && C.sel.unit == null;
      if (isCand && cardEl) {
        P.t = tx("t2go");
        var b2 = btnIn(q(".a2-card__acts .k-btn--primary"));
        if (b2 && /개척/.test(b2.textContent)) P.els.push(b2);
      } else {
        P.t = tx("t2pick");
        P.map = cand.filter(function (c) { return c !== weak; });      // 7단계에서 쓸 "수비대 약한 고을"은 빼고 보여 준다
        var lens = q("#a2-lens-btn");            // A2 렌즈 버튼이 있고 첫 턴이 아닐 때만(없으면 건너뜀)
        if (lens && my && later && window.innerWidth >= 600) { P.s = tx("s2lens"); P.els.push(lens); }
      }
      if (later && !P.s) P.s = tx("s2");
    } else if (n === 3) {
      if (over !== "queue") { P.t = tx("t3tab"); P.els.push(tab("queue")); }
      else {
        P.t = tx("t3add");
        var ok = ":not([aria-disabled=\"true\"])";
        var row = q('.a2-qp__recs .a2-opt[data-id="market"] .a2-opt__add' + ok) || q('.a2-qp__now .a2-opt[data-id="market"] .a2-opt__add' + ok) ||
          q(".a2-qp__recs .a2-opt__add" + ok) || q(".a2-qp__now .a2-opt__add" + ok);
        if (row) P.els.push(row);
      }
      if (later) P.s = tx("s3");
    } else if (n === 4) {
      if (over !== "tech") { P.t = tx("t4tab"); P.els.push(tab("tech")); }
      else {
        P.t = tx("t4add");
        var rb = btnIn(q(".a2-tt-rec:not(.is-doing) .k-btn--primary")) || btnIn(q(".a2-tt-rec:not(.is-doing) .k-btn"));
        if (rb) P.els.push(rb);
      }
      if (later) P.s = tx("s4");
    } else if (n === 5) {
      var ms = st.units.filter(function (u) { return u.f === f && u.t === "merchant"; });
      var walking = ms.filter(function (u) { return u.goal != null; })[0];
      var idle = ms.filter(function (u) { return u.goal == null; })[0];
      if (walking && !idle) {
        var pl = C.E.merchantPlan(st, walking.id);
        var eta = pl && pl.ok && pl.eta > 0 ? "(" + pl.eta + "턴 뒤)" : "";
        P.t = must0 ? tx("t5force") : tx("t5wait");
        P.s = tx("s5wait", { toEul: K.josa(C.cname(walking.goal), "으로"), eta: eta });
        if (my) P.els.push(seal);
      } else if (idle) {
        if (su && su.id === idle.id && cardEl) {
          var pb = btnIn(q(".a2-card__acts .k-btn--primary"));
          if (pb && enabled(pb)) { P.t = tx("t5send"); P.els.push(pb); }
          else { P.t = tx("t5dest"); var d1 = q(".a2-card .a2-dest__b:not([disabled])"); if (d1) P.els.push(d1); }
        } else if (must0 === "merchant" && my) { P.t = tx("t5pick"); P.els.push(seal); }
        else { P.t = tx("t5map", { atEul: K.josa(C.cname(idle.at), "을") }); P.map = [idle.at]; }
        if (later) P.s = tx("s5");
      } else if (!F.techs[4]) { P.t = tx("t5tech"); P.els.push(tab("tech")); }
      else { P.t = tx("t5make"); P.els.push(tab("trade")); }
    } else if (n === 6) {
      var others = st.factions.map(function (X, o) { return o; }).filter(function (o) { return o !== f; });
      var met = others.filter(function (o) { return C.E.diploStatus(st, f, o).contact; });
      var inc = st.proposals ? st.proposals.filter(function (p) { return p.to === f; }) : [];
      var who0 = inc.length ? inc[0].from : met[0];
      if (!met.length) P.t = tx("t6none");
      else if (inc.length && my) { P.t = tx("t6in", { who: C.fname(who0) }); P.els.push(seal); }
      else if (over !== "diplo") { P.t = tx("t6tab"); P.els.push(tab("diplo")); }
      else {
        var target = null, pendingRow = false;
        met.forEach(function (o) {
          var ds = C.E.diploStatus(st, f, o);
          var b = btnIn(q('.a2-dp-row[data-f="' + o + '"] .a2-dp-row__go'));
          if (!target && b && !ds.trade) { if (enabled(b)) target = { o: o, b: b }; else pendingRow = true; }
        });
        if (target) { P.t = tx("t6go", { who: C.fname(target.o) }); P.els.push(target.b); }
        else if (pendingRow && my) { P.t = tx("t6wait"); P.els.push(seal); }
        else P.t = tx("t6go", { who: C.fname(met[0]) });
      }
      if (later) P.s = tx("s6");
    } else if (n === 7) {
      var wk = C.E.tutorialWeak(st);
      var open = !!q(".k-scrim .a2-combat");
      var inf = su && su.f === f && su.t !== "merchant";
      var atkB = null;
      if (cardEl && C.sel.city === wk) {              // 부대를 고른 채 누른 고을 카드: [공격]
        var bs = cardEl.querySelectorAll(".a2-card__acts .k-btn");
        for (var bi = 0; bi < bs.length; bi++) if (/^\s*공격/.test(bs[bi].textContent) && vis(bs[bi])) atkB = bs[bi];
      }
      if (open) {
        P.t = tx("t7ok");
        var ab = btnIn(q(".k-scrim .k-dialog__actions .k-btn--primary"));
        if (ab) P.els.push(ab);
      } else if (atkB) {
        P.t = tx("t7atk");
        P.els.push(atkB);
        P.map = [wk];
      } else if (wk != null && st.owner[wk] < 0) {
        P.map = [wk];
        if (inf) P.t = tx("t7go", { weakEul: K.josa(C.cname(wk), "을") });
        else if (su && su.t === "merchant" && cardEl) { P.t = tx("t7cycle"); var cy = q(".a2-card .a2-cycle__next"); if (cy && enabled(cy)) P.els.push(cy); }
        else { P.t = tx("t7unit"); P.map = [cap]; }
      } else P.t = tx("t7unit");
      if (later) P.s = tx("s7");
    } else if (n === 8) {
      var vb = q(".a2-hud__vic");
      if (vb) { P.t = tx("t8wide"); P.els.push(vb); }
      else { P.t = tx("t8menu"); var mb = q(".a2-hud__menu"); if (mb) P.els.push(mb); }
      if (later) P.s = tx("s8");
    }
    if (!my) { P.els = []; }                    // AI 차례 동안은 강조를 끄고 글만 둔다
    if (C.busy) P.els = [];
    return P;
  }

  /* ------------------------------------------------ 그리기 */
  function render(soft) {
    if (!active || !band || !C.st) return;
    var n = step();
    if (n !== lastStep) { lastStep = n; band.classList.remove("is-min"); lastSig = ""; }   // 새 단계는 펴서 보여 줌
    if (n > 8 || finished) {
      clearHints();
      if (lastSig === "end") return;
      lastSig = "end";
      band.textContent = "";
      band.append(el("p", { class: "a2-tut__n k-num", text: "8/8" }),
        el("p", { class: "a2-tut__t", text: "배우기를 마쳤어요. 이 판을 끝까지 하거나, 타이틀에서 새 판을 시작해요." }),
        C.ui.btn({ kind: "secondary", label: "이 판 계속", onClick: function () { stop(); } }),
        C.ui.btn({ kind: "icon", icon: "close", label: "안내 닫기", onClick: stop }));
      setTimeout(measure, 0);
      return;
    }
    var P = plan(n), ok = done(n);
    var sig = [n, ok ? 1 : 0, P.t, P.s || ""].join("|");
    if (sig !== lastSig) {                  // 글이 바뀔 때만 다시 만든다(버튼 초점·깜박임 보호)
      lastSig = sig;
      band.textContent = "";
      var nextB = C.ui.btn({ kind: ok ? "primary" : "secondary", label: ok ? "다음" : "건너뛰기", icon: "next", onClick: function () { manual[n] = true; go(n + 1); } });
      band.append(
        el("p", { class: "a2-tut__n k-num", text: n + "/8" }),
        el("div", { class: "a2-tut__body" }, el("p", { class: "a2-tut__t", text: P.t }), P.s ? el("p", { class: "a2-tut__s", text: P.s }) : null),
        nextB,
        C.ui.btn({ kind: "icon", icon: "close", label: "배우기 안내 닫기", onClick: stop }),
        C.ui.btn({ kind: "icon", icon: "chevron-down", label: "안내 펴기", class: "a2-tut__tog", onClick: function () { setMin(false); } }));
      setTimeout(measure, 0);
    }
    if (ok) { setHints([]); setMap([]); return; }
    setHints(P.els);
    setMap(P.map);
    void soft;
  }

  return { start: start, stop: stop, render: render };
});
