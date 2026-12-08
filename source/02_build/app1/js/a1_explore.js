/* a1_explore.js — 지도 위 답사(01_plan 앱1 4.3): 안개·채색, 이름표, 고을 시트, 쪽지(퀴즈), 이야기, 하루 마치기,
 * 오늘의 국토 문제, 영역 표식(독도·마라도·백령도·이어도), 키보드로 이웃 고르기.
 * 시그니처(DESIGN 5장): 안 가 본 땅 = 한지 밑그림, 답사 = MV.paintSweep 채색 + 낙관 찍힘(audio "stamp").
 */
K.define("a1explore", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var el = K.el;
  var Q = K.require("quiz");
  var CS = K.require("citysheet");
  var sheet = null, sheetMode = null; // "unit" | "quiz" | "story" | "concept" | "mark" | "card"
  var fogCache = [];
  var pins = null, pinEls = {};

  /* ---------------- 안개·칠하기 ---------------- */
  function resetFogCache() { fogCache = []; }
  function styleFor(u, reach) {
    var S = C.S;
    if (C.teacher || !S) return { fog: "clear", paint: 1 };   // 답사 기록 없이(S 없음) 수업 화면에서 나올 때도 여기를 지난다 — 전에는 오류로 타이틀에 못 돌아갔음
    if (S.stamped[u]) return { fog: "clear", paint: 1 };
    if (C.layer) return { fog: "clear", paint: 1 };           // 레이어를 켜면 나라 전체를 제 색으로 읽을 수 있게(범례 색과 같게)
    if (reach.has(u)) return { fog: "seen", paint: 1 };
    return { fog: "hidden", paint: 0 };
  }
  function applyFog(skip) {
    var MV = C.MV, D = C.D;
    var reach = C.S && !C.teacher ? C.A.reachable(C.S) : new Map();
    var changes = {};
    for (var u = 0; u < D.U; u++) {
      if (skip && skip === u) continue;
      var s = styleFor(u, reach);
      var c = fogCache[u];
      if (c && c.fog === s.fog && c.paint === s.paint) continue;
      fogCache[u] = s;
      changes[u] = s;
    }
    MV.setUnitStyles(changes);
    return reach;
  }

  /* ---------------- 이름표 ---------------- */
  function refreshLabels(reach) {
    var D = C.D, S = C.S, list = [];
    reach = reach || (S && !C.teacher ? C.A.reachable(S) : new Map());
    for (var u = 0; u < D.U; u++) {
      var c = D.cities[u];
      var st = !C.teacher && S && S.stamped[u], rc = reach.has(u);
      if (C.teacher || st || rc || (C.layer && c.popClass >= 5)) {
        list.push({ id: "u" + u, unitId: u, text: c.name, priority: (st ? 3000 : rc ? 2000 : 0) + c.popClass * 100 + (u === C.sel ? 9000 : 0),
          minZoom: C.teacher ? (c.popClass >= 4 ? 0 : 0.25) : st || rc ? 0.12 : 0, kind: "unit", cls: u === C.sel ? "kmap-lb--big" : null,
          above: rc && !C.teacher ? "c" + u : null });
      }
      if (rc && !C.teacher) {
        // 발걸음 표: "1걸음"처럼 글자로(작은 짚신 그림이 숫자 8로 읽히던 문제). 이름표가 이 표 위에 붙어 한 덩어리로 놓인다
        // (따로 놓을 때 과천시처럼 이웃 이름에 밀려 표만 빠지던 문제). 이름은 위 "u"+u가 above로 붙음.
        var cost = C.A.tryCost(S, u);
        list.push({ id: "c" + u, unitId: u, text: cost + "걸음", kind: "cost", cls: "a1-cost", priority: (2000 + c.popClass * 100 + (u === C.sel ? 9000 : 0)) - 1, minZoom: 0.4, dy: 14, nudge: true });
      }
    }
    C.MV.labels(list.concat(K.require("a1layers").layerLabels()));
  }

  /* ---------------- 낙관·성곽 ---------------- */
  function refreshMarkers(stampNew) {
    var S = C.S, list = [];
    if (S && !C.teacher) {
      S.order.forEach(function (u) { list.push({ id: "seal" + u, kind: "seal", unitId: u, stamp: stampNew === u }); });
      list.push({ id: "home", kind: "castle", unitId: S.home });
    }
    // 평면(2D) 지도: 공통 그림의 집이 아주 작아 이름표 밑 "--"처럼 보여서, 보이는 고을 중심에 또렷한 집 모형(a1house)을 덧그림
    if (C.MV.mode === "2d" && (S || C.teacher)) {
      var POPH = [0, 1, 1, 2, 2, 3, 3];
      for (var u = 0; u < C.D.U; u++) {
        var f = fogCache[u];
        if (!f || f.fog === "hidden") continue;
        list.unshift({ id: "h" + u, kind: "a1house", unitId: u, offset: [0, 0.02], n: POPH[K.clamp(C.D.cities[u].popClass | 0, 1, 6)], seen: f.fog === "seen" });
      }
    }
    C.MV.setMarkers(list);
  }
  var houseReg = false;
  function registerHouse() {
    if (houseReg) return;
    houseReg = true;
    // 3D에서는 쓰지 않음(집 모형이 따로 있음) — 혹시 3D로 넘어가도 아무것도 그리지 않게 빈 정의
    C.MV.registerMarker("a1house", {
      d3: { create: function () { return {}; }, update: function () {}, dispose: function () {} },
      d2: function (ctx, e, s, h) {
        var it = e.item, n = it.n || 1, th = h.theme;
        var wall = h.tok("paper") || "#f2ece0", ink = h.tok("ink") || "#251e18";
        var roofs = [th.roof ? rgb(th.roof) : "#4b5563", th.roofAlt ? rgb(th.roofAlt) : "#c9a45a"];   // 기와 · 초가(3D 집 모형과 같은 색)
        var off = [[0, 0], [0.2, 0.1], [-0.2, 0.1]];
        var hw = Math.max(4, s * 0.13);
        ctx.globalAlpha = it.seen ? 0.7 : 1;
        ctx.lineWidth = Math.max(1, hw * 0.28);
        ctx.strokeStyle = ink;
        for (var j = 0; j < Math.min(3, n); j++) {
          var x = e.sx + off[j][0] * s, y = e.sy + off[j][1] * s;
          // 벽(한지색 네모 + 먹선) 위에 지붕(기와/초가 세모 + 먹선)
          ctx.fillStyle = wall;
          ctx.beginPath(); ctx.rect(x - hw * 0.8, y - hw * 0.2, hw * 1.6, hw * 1.1); ctx.fill(); ctx.stroke();
          ctx.fillStyle = roofs[(it.unitId + j) % 2];
          ctx.beginPath(); ctx.moveTo(x - hw * 1.15, y - hw * 0.15); ctx.lineTo(x, y - hw * 1.05); ctx.lineTo(x + hw * 1.15, y - hw * 0.15); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      },
    });
  }
  function rgb(c) {   // 테마 색(선형 [r,g,b]) → sRGB 글
    return "rgb(" + [0, 1, 2].map(function (i) { var v = K.clamp(c[i], 0, 1); v = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return Math.round(v * 255); }).join(",") + ")";
  }

  function refreshAll(o) {
    o = o || {};
    var reach = applyFog(o.skip);
    refreshLabels(reach);
    if (!o.keepMarkers) refreshMarkers(o.stampNew);
    refreshPins();
    if (C.refreshHud) C.refreshHud();
    if (sheet && sheet.isOpen() && sheetMode === "unit" && C.sel != null) renderUnitSheet(C.sel, true);
  }

  /* ---------------- 고르기 ---------------- */
  function select(u, o) {
    o = o || {};
    C.sel = u;
    if (u == null) { C.MV.highlight([], "select"); closeSheet(); refreshLabels(); return; }
    C.MV.highlight([u], "select");
    if (o.fly) C.MV.focus(u, { zoom: Math.max(0.6, C.MV.getView().zoom) });
    renderUnitSheet(u);
    sheet.open(o.snap || "peek");
    refreshLabels();
    C.audio.play("select");
    K.bus.emit("a1:select", { unit: u, reachable: C.S && C.A.reachable(C.S).has(u) });
  }

  function ensureSheet() {
    if (sheet) return sheet;
    sheet = C.ui.sheet({ label: "고을", parent: document.body, onClose: function () {
      if (sheetMode === "quiz" || sheetMode === "concept") abortQuiz();
      if (sheetMode === "card" && !K.require("a1layers").isOpen() && C.layer && !C.teacher) K.require("a1layers").setLayer(null);
      sheetMode = null;
      document.documentElement.classList.remove("a1-has-sheet");
      if (C.sel != null && C.screen !== "pick") { C.sel = null; C.MV.highlight([], "select"); refreshLabels(); }
      K.bus.emit("a1:sheet", false);
      fitSheet();
      syncLayerLock();
    }, onOpen: function () { document.documentElement.classList.add("a1-has-sheet"); K.bus.emit("a1:sheet", true); fitSheetSoon(); syncLayerLock(); },
    onSnap: function () { fitSheetSoon(); } });
    sheet.el.classList.add("a1-sheet");
    // 공통 시트는 높이 92vh를 아래로 밀어 단계를 나타내므로, 절반 단계에서는 몸 아래쪽이 화면 밖에 남는다.
    // 보이는 높이에 맞춰 몸 높이를 줄여 [다음]·[답 확인] 같은 버튼이 늘 닿게 한다(앱 쪽 보정).
    var snapFn = sheet.snap;
    sheet.snap = function (n, silent) { snapFn(n, silent); fitSheetSoon(); };
    // 시트 내용이 바뀔 때마다 "쪽지(퀴즈)가 열려 있나"를 다시 보고 레이어 버튼을 숨기거나 보임
    var setBodyFn = sheet.setBody;
    sheet.setBody = function (n) { var r = setBodyFn.apply(sheet, arguments); syncLayerLock(); return r; };
    window.addEventListener("resize", K.debounce(function () { fitSheet(); syncToast(); }, 120));
    return sheet;
  }
  var fitT = null;
  function fitSheetSoon() { clearTimeout(fitT); fitSheet(); fitT = setTimeout(fitSheet, 280); }
  function fitSheet() {
    if (!sheet) return;
    var b = sheet.bodyEl, root = document.documentElement;
    var open = sheet.isOpen();
    if (!open || sheet.el.classList.contains("is-side")) { b.style.maxHeight = ""; syncToast(); return; }
    var snapName = sheet.current();
    // 목표 위치에서의 위쪽 = 화면 높이 - (보이는 높이). 보이는 높이는 시트 높이 - 지금 밀린 양(--k-y)
    var H = sheet.el.offsetHeight;
    var y = parseFloat(sheet.el.style.getPropertyValue("--k-y")) || 0;
    var visible = Math.max(0, H - y);
    var top = window.innerHeight - visible;
    var bodyTop = top + b.offsetTop;
    var foot = sheet.footEl && !sheet.footEl.hidden ? sheet.footEl.offsetHeight : 0;
    b.style.maxHeight = snapName === "full" ? "" : Math.max(80, window.innerHeight - bodyTop - foot) + "px";
    syncToast();
  }
  /** 띠 알림 자리: 좁은 화면에서 아래를 차지한 것(고을 시트 > 읽는 법 띠 > 차시 설명 띠) 바로 위. 없으면 CSS 기본(아래 막대 위). */
  function syncToast() {
    var root = document.documentElement, px = null;
    if (window.innerWidth < 900) {
      if (sheet && sheet.isOpen()) {
        var y = parseFloat(sheet.el.style.getPropertyValue("--k-y")) || 0;
        px = Math.max(0, sheet.el.offsetHeight - y);
      } else {
        var bd = document.getElementById("a1-band"), tb = document.getElementById("a1-tband");
        if (bd && !bd.hidden) px = bd.offsetHeight;
        else if (tb && !tb.hidden && C.screen === "teacher") px = tb.offsetHeight;
      }
    }
    if (px == null) root.style.removeProperty("--k-toast-bottom");
    else root.style.setProperty("--k-toast-bottom", Math.round(px) + "px");
  }
  function closeSheet() { if (sheet && sheet.isOpen()) sheet.close(); }
  /* 쪽지(답사 쪽지·오늘의 문제·영역 문제)가 열려 있는 동안에는 레이어 버튼을 잠시 숨긴다.
   * 레이어를 켜면 시트가 닫혀 아이에게 "문제가 사라졌다"로 보였다(04 검토 3-6). 메뉴의 [지도 레이어]는 a1_layers.openBand가 막고 까닭을 띄움. */
  function quizOpen() { return !!(sheet && sheet.isOpen() && sheet.bodyEl && sheet.bodyEl.querySelector(".k-quiz")); }
  function syncLayerLock() {
    var b = C.hud && C.hud.rLayer;
    if (!b) return;
    var lock = C.screen === "map" && quizOpen();
    if (b.hidden !== lock) b.hidden = lock;
  }

  /* 고을 시트: 제목줄(이름·시도·낙관) → 엿보기(별명 + 발걸음 + 답사하기) → 몸(특산물·지형 막대·이야기·정의 목록·이웃) */
  function renderUnitSheet(u, keep) {
    ensureSheet();
    sheetMode = "unit";
    var S = C.S, A = C.A, D = C.D, ui = C.ui, city = D.cities[u];
    var stamped = !C.teacher && S && !!S.stamped[u];
    var reach = S && !C.teacher ? A.reachable(S) : new Map();
    var act = el("div", { class: "a1-peek" });
    if (C.teacher) {
      // 시·도는 제목줄에 이미 있다(전에는 여기에 한 번 더 나왔음) → 비교할 때 바로 쓰는 인구 규모를 보인다
      act.appendChild(el("span", { class: "a1-peek__meta k-ui", text: city.popClass ? "인구 " + CS.POP[city.popClass - 1] : "" }));
    } else if (stamped) {
      act.appendChild(el("span", { class: "a1-peek__meta k-ui" }, S.stamped[u].d + "일째 도장" + (u === S.home ? " · 출발 고을" : "")));
      if (S.cardsOpen[city.key]) act.appendChild(ui.btn({ kind: S.cards[city.key] ? "secondary" : "primary", label: "탐구 카드", icon: "help", onClick: function () { K.require("a1inquiry").open(city.key); } }));
    } else if (reach.has(u)) {
      var cost = A.tryCost(S, u);
      var left = A.stepsLeft(S);
      act.appendChild(el("span", { class: "a1-peek__meta k-ui" }, K.require("icons").node("step", 20), el("span", { class: "k-num", text: " " + (cost === 0 ? "이미 냄" : cost + "걸음") })));
      if (A.needStory(S, u)) {
        act.appendChild(ui.btn({ kind: "primary", label: "이야기 먼저 읽기", icon: "notebook", onClick: function () { openStory(u); } }));
      } else {
        // 스스로 이야기를 먼저 읽으면 맞혔을 때 지식 +1(읽기를 벌주지 않고 보상 — 후속 결정 B-4)
        var tt = S.tries[u];
        if (A.storyBonus(S, u)) act.appendChild(el("span", { class: "a1-peek__meta a1-peek__read k-ui", title: "이야기를 읽었어요. 맞히면 지식 +1을 더 받아요." }, K.require("icons").node("check", 20), el("span", { text: "이야기 +1" })));
        else if (!(tt && tt.story)) act.appendChild(ui.btn({ kind: "quiet", icon: "notebook", label: "이야기", ariaLabel: "이야기 읽기 — 읽고 맞히면 지식 +1", class: "a1-peek__story", onClick: function () { openStory(u); } }));
        var viaNote = reach.get(u).via;
        if (cost > left) {
          // 발걸음이 모자라면 이 자리의 기본 행동은 [하루 마치기](이유 글과 함께)
          var w = el("div", { class: "k-action a1-peek__go a1-peek__short" },
            ui.btn({ kind: "primary", label: "하루 마치기", icon: "day", onClick: function () { closeSheet(); endDay(); } }),
            el("div", { class: "k-reason" }, K.require("icons").node("lock", 20), el("span", { class: "k-reason__t" }, "발걸음이 모자라요(필요 " + cost + ", 남은 " + left + ")", el("span", { class: "a1-peek__hint", text: " 아래 [하루 마치기]를 누르면 다시 채워져요." }))));
          act.appendChild(w);
        } else {
          var b = ui.action({ kind: "primary", label: "답사하기", icon: "step", onClick: function () { explore(u); } });
          b.classList.add("a1-peek__go");
          act.appendChild(b);
        }
        if (viaNote !== "land") act.title = { strait: "나룻배로 건너요(발걸음 2)", far: "여객선 뱃길(발걸음 3)", ktx: "KTX로 바로(발걸음 1)", air: "하늘길(발걸음 2)" }[viaNote] || "";
      }
    } else {
      act.appendChild(el("span", { class: "a1-peek__meta a1-peek__block k-ui", text: A.blockReason(S, u) || "" }));
    }
    var parts = CS.parts(city, {
      app: "app1", goods: D.goods, terr: D.graph.terr[u], status: { stamped: stamped || C.teacher, isNew: false },
      action: act,
      slots: { afterTitle: viaLine(u, reach), afterFacts: quizRecord(u), actions: neighborList(u, reach) },
    });
    if (C.teacher) { var stEl = parts.head.querySelector(".k-cs__status"); if (stEl) stEl.remove(); }
    terrNote(parts.body, city, D.graph.terr[u]);
    sheet.setHead(parts.head);
    sheet.setPeek(parts.peek);
    sheet.setBody(parts.body);
    sheet.setFoot(null);
    if (!keep && sheet.bodyEl) sheet.bodyEl.scrollTop = 0;
  }
  /* 땅의 생김새 막대 아래 한 줄: 지도 칸 높이로 어림한 값이라 이야기("산이 많은")와 어긋나 보일 수 있음을 밝힘(검수 10) */
  function terrNote(root, city, terr) {
    var lg = root && root.querySelector(".k-terr__legend");
    if (!lg || root.querySelector(".a1-terr__note")) return root;
    if (city && terr) {   // 막대와 "주요 지형"이 어긋나 보이는 고을에만(예: 남양주 — 산지인데 막대엔 산지 0%)
      var lf = (city.landform || []).join(" "), mm = (terr.m || 0) + (terr.M || 0);
      if (!((/산지|높은 산/.test(lf) && mm < 0.05) || (/평야/.test(lf) && (terr.p || 0) < 0.05))) return root;
    }
    lg.parentNode.insertBefore(el("p", { class: "a1-hint a1-terr__note", text: "지도 칸의 높낮이로 어림한 비율이에요. 낮은 산이나 골짜기는 평야·언덕으로 셀 때도 있어요." }), lg.nextSibling);
    return root;
  }
  function viaLine(u, reach) {
    if (C.teacher || !C.S || C.S.stamped[u] || !reach.has(u)) return null;
    var r = reach.get(u);
    var how = { land: "육지로 이어진 이웃", strait: "나룻배로 건너는 이웃", far: "여객선 뱃길", ktx: "KTX로 이어진 고을", air: "하늘길로 이어진 고을" }[r.via];
    var p = el("p", { class: "a1-via k-ui" }, how + " · " + C.name(r.from) + "에서 가요");
    if (r.seal) p.appendChild(el("span", { text: " · " + C.A.sidoName(C.D.unitSido[r.from]) + " 인장 덕분에 발걸음 −1" }));
    else if (r.via === "land" && C.D.mountain[u]) p.appendChild(el("span", { text: C.S.stage >= 3 ? " · 산이 많지만 터널로 쉽게 가요" : " · 산이 많아 길이 험해요(발걸음 2)" }));
    return p;
  }
  function quizRecord(u) {
    var S = C.S;
    if (!S || C.teacher) return null;
    var city = C.D.cities[u];
    var h = S.hist && S.hist.q ? S.hist.q : {};
    var rows = city.quiz.map(function (q, i) { var r = h[city.key + "#" + i]; return { q: q, r: r }; }).filter(function (x) { return x.r; });
    if (!rows.length) return null;
    var dl = el("dl", { class: "k-dl a1-qrec" });
    rows.forEach(function (x) { dl.append(el("dt", { text: Q.TYPE_LABEL[x.q.type] || "문제" }), el("dd", { text: x.r[1] + "번 맞힘 / " + x.r[0] + "번 풂" })); });
    return el("section", { class: "k-cs__sec" }, el("h4", { class: "k-cs__h", text: "내 쪽지 기록" }), dl);
  }
  function neighborList(u, reach) {
    var D = C.D, S = C.S, ui = C.ui;
    var opts = C.teacher || !S ? { land: true, strait: true } : C.A.nbOpts(S);
    var nb = C.map.neighbors(u, { land: opts.land, strait: opts.strait, far: opts.far, ktx: opts.ktx, air: opts.air });
    if (!nb.length) return null;
    var items = nb.slice(0, 14).map(function (i) {
      var meta = "";
      if (S && !C.teacher) meta = S.stamped[i] ? "도장 찍음" : reach.has(i) ? C.A.tryCost(S, i) + "걸음" : "";
      return { id: i, label: D.cities[i].name, sub: D.cities[i].sido, meta: meta, icon: S && !C.teacher && S.stamped[i] ? "seal" : null };
    });
    var l = ui.list({ label: "이웃 고을", items: items, onSelect: function (i) { select(i, { fly: true, snap: "peek" }); } });
    return el("section", { class: "k-cs__sec" }, el("h4", { class: "k-cs__h", text: "이웃 고을" }), l.el);
  }

  /* ---------------- 답사: 발걸음 → 쪽지 ---------------- */
  var curQuiz = null;
  function explore(u) {
    var r = C.A.beginAttempt(C.S, u);
    if (!r.ok) {
      if (r.story) { openStory(u); return; }
      C.note(r.reason || "지금은 답사할 수 없어요.", { kind: "warn" });
      return;
    }
    C.save();
    C.refreshHud();
    openQuiz(u);
  }
  function openQuiz(u) {
    var S = C.S, city = C.D.cities[u];
    var pool = Q.forCity(city);
    var t = S.tries[u] || { asked: [] };
    var ex = t.asked && t.asked.length < pool.length ? t.asked : [];
    var sq = Q.pick(pool, { history: S.hist, exclude: ex });
    if (!sq) sq = pool[0];
    sq = Q.shuffle(sq);
    if (C.A.twoChoice(S, u)) {
      // 세 번 다 틀린 뒤: 이야기를 읽고 2지선다
      var wrongs = [0, 1, 2].filter(function (i) { return i !== sq.answer; });
      var drop = wrongs[Math.floor(Math.random() * 2)];
      var keep = [0, 1, 2].filter(function (i) { return i !== drop; });
      sq = Object.assign({}, sq, { choices: keep.map(function (i) { return sq.choices[i]; }), answer: keep.indexOf(sq.answer) });
    }
    ensureSheet();
    sheetMode = "quiz";
    curQuiz = { u: u, done: false };
    sheet.setHead(el("div", { class: "a1-sheet__title" }, el("h3", { text: "답사 쪽지" }), el("span", { class: "k-cs__sido", text: city.name })));
    sheet.setPeek(null);
    var host = el("div", { class: "a1-note" });
    sheet.setBody(host);
    // 제목 위 작은 라벨(eyebrow)을 두지 않고, 문제 종류는 시트 제목줄 옆에 둔다
    sheet.setHead(el("div", { class: "a1-sheet__title" }, el("h3", { text: "답사 쪽지" }), el("span", { class: "k-cs__sido", text: city.name + " · " + (Q.TYPE_LABEL[sq.type] || "") + (C.A.twoChoice(S, u) ? " · 보기 둘" : "") })));
    curQuiz.view = Q.view(host, sq, {
      meta: "",
      onAnswer: function (res) { onAnswer(u, sq, res); },
      onNext: function (res) { afterQuiz(u, res); },
      nextLabel: "도장 찍기",
    });
    sheet.open("half");
    sheet.snap("half", true);
    setTimeout(function () { var f = host.querySelector(".k-opt"); if (f) f.focus({ preventScroll: true }); }, 60);
    // 5단계: 낮은 화면·큰 글자에서 보기를 고르면 [답 확인]이 시트 아래로 숨어 있던 문제 — 고른 뒤 버튼이 보이게 시트 안에서 내려 줌
    watchAction(host);
  }
  function watchAction(host) {
    host.addEventListener("click", function () { setTimeout(function () { revealAction(host); }, 40); });
    host.addEventListener("keydown", function (e) { if (/^[1-3]$/.test(e.key) || e.key === "Enter" || e.key === " ") setTimeout(function () { revealAction(host); }, 40); });
  }
  function revealAction(host) {
    var b = host.querySelector(".k-quiz .k-action");
    if (!b || !b.scrollIntoView) return;
    var r = b.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 4) b.scrollIntoView({ block: "end", behavior: K.reducedMotion() ? "auto" : "smooth" });
  }
  var lastEv = null;
  function onAnswer(u, sq, res) {
    var S = C.S;
    curQuiz.done = true;
    S.hist = Q.record(S.hist, sq.id, res.correct);
    lastEv = C.A.answer(S, u, res.correct, sq.id);
    C.audio.play(res.correct ? "correct" : "wrong");
    // 다음 버튼 글: 맞으면 도장 찍기, 틀리면 닫기
    var nb = sheet.bodyEl.querySelector(".k-quiz .k-action .k-btn");
    if (nb && !res.correct) C.ui.setLabel(nb, lastEv.needStory ? "이야기 먼저 읽기" : "닫기");
    if (!res.correct) {
      var t = S.tries[u];
      var line = lastEv.needStory ? "세 번 다 틀렸어요. 이야기를 읽으면 보기 두 개로 다시 풀 수 있어요."
        : "오늘 다시 풀 수 있어요. 다른 문제가 나오고 발걸음 1이 들어요.";
      sheet.bodyEl.querySelector(".k-quiz__exp").appendChild(el("p", { class: "a1-retry k-ui", text: line + (t ? " (틀린 횟수 " + t.w + ")" : "") }));
    } else {
      var extra = [];
      if (lastEv && lastEv.read) extra.push("이야기를 먼저 읽고 맞혔어요. 지식 +1을 더 받아요.");
      if (lastEv && lastEv.bonus) extra.push("세 번 이어서 맞혔어요. 지식 +2를 더 받아요.");
      if (extra.length) sheet.bodyEl.querySelector(".k-quiz__exp").appendChild(el("p", { class: "a1-retry k-ui", text: extra.join(" ") }));
    }
    C.save();
    C.refreshHud();
  }
  function afterQuiz(u, res) {
    var ev = lastEv;
    curQuiz = null;
    K.bus.emit("a1:quizdone", { unit: u, correct: res.correct });
    if (res.correct && ev && ev.stamped) {
      // 시트를 닫아 채색 연출이 가리지 않게(지도 전체가 보상 화면)
      sheetMode = "unit";
      closeSheet();
      stampFx(u, ev);
    } else if (ev && ev.needStory) {
      openStory(u);
    } else {
      sheetMode = "unit";
      renderUnitSheet(u);
      sheet.snap("peek");
      refreshAll({});
    }
  }
  function abortQuiz() {
    // 문제를 풀지 않고 닫으면: 발걸음은 이미 냈고 시도는 열린 채로(오늘 다시 열면 발걸음 없이 이어 풂)
    curQuiz = null;
  }

  /* 시그니처: 붓질 채색 + 낙관 */
  function stampFx(u, ev) {
    ev = ev || {};
    var MV = C.MV;
    fogCache[u] = { fog: "clear", paint: 1 };
    MV.setUnitStyle(u, { fog: "clear", paint: 0 });
    var w = MV.screenOfUnit(u);
    if (!w || !w.visible) MV.focus(u, { zoom: Math.max(0.6, MV.getView().zoom), ms: 400 });
    refreshAll({ skip: u, keepMarkers: true });
    MV.paintSweep(u, { ms: 600, delay: 30 }).then(function () {
      refreshMarkers(u);
      C.audio.play("stamp");
      C.ui.live(C.name(u) + "에 도장을 찍었어요.");
      announce(u, ev);
    });
    C.save();
  }
  function announce(u, ev) {
    var parts = [], action = null;
    var why = [];
    if (ev.read) why.push("이야기 +1");
    if (ev.bonus) why.push("세 번 이어 맞힘 +2");
    if (ev.gain) parts.push(C.name(u) + " 도장 · 지식 +" + (ev.gain + (ev.bonus || 0)) + (why.length ? "(" + why.join(", ") + ")" : ""));
    (ev.newSeals || []).forEach(function (code) {
      var dn = C.S.sealDays && C.S.sealDays[code];
      parts.push(C.A.sidoName(code) + " 인장" + (dn ? " — " + dn + "일 만에" : "") + "(지식 +5) · 여기서 나가는 길 발걸음 −1");
      action = action || { label: "답사 수첩", onClick: function () { K.require("a1notebook").open("seals"); } };
    });
    (ev.newMissions || []).forEach(function (id) {
      var w = C.t("W5." + id, null);
      parts.push("임무 「" + (w ? w.title : id) + "」 끝(지식 +" + K.require("a1missions").byId[id].reward + ")");
      action = { label: "장부", onClick: function () { K.require("a1notebook").open("missions"); } };
    });
    (ev.newCards || []).forEach(function (key) {
      parts.push("탐구 카드가 열렸어요");
      action = { label: "카드 열기", onClick: function () { K.require("a1inquiry").open(key); } };
    });
    if (ev.stepsUp) parts.push("하루 발걸음이 하나 늘었어요");
    if (C.S.ended) { parts.push((C.S.endedDay || C.S.day) + "일 만에 " + C.D.U + "곳을 모두 다녀왔어요"); action = { label: "읽기", onClick: showEnding }; }
    if (parts.length) {
      // 첫 줄 = 가장 중요한 소식 하나, 나머지는 작은 둘째 줄(한 줄에 다 이어 붙이면 좁은 화면에서 네 줄이 됨)
      C.note(parts[0], { kind: "ok", action: action || undefined, ms: action ? 7000 : 3400, sub: parts.length > 1 ? parts.slice(1).join(" · ") : null });
    }
    C.save();
    C.refreshHud();
  }
  function showEnding() {
    var S = C.S, best = C.book && C.book.best && C.book.best.finish;
    var days = S && S.endedDay ? S.endedDay : S ? S.day : 0;
    var body = el("div", { class: "a1-ending" },
      el("p", { text: C.t("W10.text", "") }),
      el("p", { class: "a1-ending__rec" }, el("b", { class: "k-num", text: days + "일" }), " 만에 " + C.D.U + "곳 · 시·도 인장 " + Object.keys((S && S.seals) || {}).length + "개 · 지식 " + (S ? S.kEarned : 0)),
      best && best < days ? el("p", { class: "a1-hint k-ui", text: "가장 빠른 기록은 " + best + "일이에요." }) : el("p", { class: "a1-hint k-ui", text: "새로 답사하면 더 적은 날에 다녀 볼 수 있어요." }));
    C.ui.dialog({ title: C.t("W10.title", "답사첩을 덮으며"), body: body, actions: [{ label: "답사 수첩 보기", kind: "primary", value: 1, onClick: function () { setTimeout(function () { K.require("a1notebook").open(); }, 180); } }] });
  }

  /* ---------------- 이야기 ---------------- */
  function openStory(u) {
    ensureSheet();
    sheetMode = "story";
    var city = C.D.cities[u];
    sheet.setHead(el("div", { class: "a1-sheet__title" }, el("h3", { text: city.name + " 이야기" }), el("span", { class: "k-cs__sido", text: city.sido })));
    sheet.setPeek(null);
    var done = C.ui.btn({ kind: "primary", label: "다 읽었어요", icon: "check", onClick: function () {
      if (C.S && !C.teacher) { C.A.readStory(C.S, u); C.save(); }
      sheetMode = "unit"; renderUnitSheet(u); sheet.snap("peek"); refreshLabels();
    } });
    var t0 = C.S && !C.teacher ? C.S.tries[u] : null;
    var willBonus = C.S && !C.teacher && !C.S.stamped[u] && !(t0 && t0.story) && !C.A.needStory(C.S, u);
    sheet.setBody(el("div", { class: "a1-story" },
      willBonus ? el("p", { class: "a1-hint k-ui", text: "다 읽고 답사해서 맞히면 지식 +1을 더 받아요." }) : null,
      el("p", { class: "a1-story__nick", text: city.nickname ? "「" + city.nickname + "」" : "" }),
      el("p", { class: "a1-story__p", text: city.story }),
      city.whyHere ? el("p", { class: "a1-story__why" }, el("b", { text: "이 자리에 있는 까닭 " }), city.whyHere) : null,
      CS.facts(city, { app: "app1" }),
      el("div", { class: "a1-story__act" }, done)));
    sheet.open("half");
    sheet.snap("half", true);
  }

  /* ---------------- 하루 마치기 ----------------
   * 날 수는 "○일 만에 ○곳" 기록·인장에 새기는 날 수·엔딩에 쓰인다(후속 결정 B-2). 그래서
   *  ① 아직 갈 수 있는 발걸음이 남았으면 한 번 묻고(ui.confirm, 첫 안내 5단계에서는 묻지 않음)
   *  ② 하루 결산 띠가 떠 있는 동안(또는 묻는 중)에는 다시 눌러도 무시해 연타로 날짜가 넘어가지 않게 한다. */
  var dayBusy = false;
  function canStillGo(S) {
    var left = C.A.stepsLeft(S), ok = false;
    if (!left) return false;
    C.A.reachable(S).forEach(function (v, u) { var c = C.A.tryCost(S, u); if (c !== null && c <= left) ok = true; });
    return ok;
  }
  function endDay() {
    var S = C.S;
    if (!S || dayBusy) return;
    var tut = K.has("a1tutorial") && K.require("a1tutorial").step() === 5;
    if (!tut && canStillGo(S)) {
      dayBusy = true;
      C.ui.confirm({ title: "하루를 마칠까요?", message: "발걸음이 " + C.A.stepsLeft(S) + "걸음 남았어요. 그래도 마칠까요? 날수는 답사 기록에 남아요.", ok: "하루 마치기", cancel: "더 다니기" })
        .then(function (yes) { dayBusy = false; if (yes) doEndDay(); });
      return;
    }
    doEndDay();
  }
  function doEndDay() {
    var S = C.S;
    if (!S || dayBusy) return;
    dayBusy = true;
    var sum = C.A.endDay(S);
    C.save();
    var band = document.getElementById("a1-dayend");
    band.textContent = "";
    // 띠가 뜰 때 위 띠는 이미 다음 날이라 "오늘·내일" 대신 날짜를 적는다(검수 46). 모은 도장은 출발 고을까지 센다고 밝힘
    band.append(el("p", { class: "a1-dayend__h", text: sum.day + "일째 답사를 마쳤어요" }),
      el("p", { class: "a1-dayend__p k-ui", text: sum.day + "일째에 새로 찍은 도장 " + sum.stamps + "곳 · 얻은 지식 +" + sum.k + " · " + S.day + "일째 발걸음 " + C.A.stepsMax(S) }),
      el("p", { class: "a1-dayend__p k-ui", text: "지금까지 모은 도장: 모두 " + C.A.count(S) + "곳(출발 고을 포함)" }));
    band.hidden = false;
    C.audio.play("turn");
    C.ui.live(sum.day + "일째를 마쳤어요. 발걸음이 다시 채워졌어요.");
    var t = setTimeout(hide, 1200);
    function hide() { clearTimeout(t); band.hidden = true; band.removeEventListener("click", hide); dayBusy = false; }
    band.addEventListener("click", hide);
    refreshAll({});
    K.bus.emit("a1:dayend", sum);
  }

  /* ---------------- 오늘의 국토 문제(하루 1회, 6영역 돌아가며) ---------------- */
  function openConcept() {
    var S = C.S;
    if (!S || !C.A.conceptAvailable(S)) { C.note("오늘의 문제는 이미 풀었어요. 내일 새 문제가 나와요.", { kind: "info" }); return; }
    var pool = Q.fromConcept(C.D.quiz);
    var dom = C.A.conceptDomain(S);
    var sq = Q.pickConcept(pool, { domain: dom, history: S.concept.hist });
    if (!sq) return;
    sq = Q.shuffle(sq);
    ensureSheet();
    sheetMode = "concept";
    sheet.setHead(el("div", { class: "a1-sheet__title" }, el("h3", { text: "오늘의 문제" }), el("span", { class: "k-cs__sido", text: Q.DOMAIN_LABEL[dom] })));
    sheet.setPeek(null);
    var host = el("div", { class: "a1-note" });
    sheet.setBody(host);
    Q.view(host, sq, {
      meta: "",
      onAnswer: function (res) {
        S.concept.hist = Q.record(S.concept.hist, sq.id, res.correct);
        C.A.conceptDone(S, res.correct);
        C.audio.play(res.correct ? "correct" : "wrong");
        if (res.correct) host.querySelector(".k-quiz__exp").appendChild(el("p", { class: "a1-retry k-ui", text: "지식 +1" }));
        C.save(); C.refreshHud();
      },
      onNext: function () { closeSheet(); },
      nextLabel: "닫기",
    });
    watchAction(host);
    sheet.open("half");
    sheet.snap("half", true);
  }

  /* ---------------- 영역 표식(독도·마라도·백령도·이어도) ---------------- */
  var MARKS = { dokdo: "37-울릉군", marado: "39-서귀포시", baengnyeong: "23-옹진군", ieodo: null };
  function markInfo(mk) { return (C.D.routes.markers || []).filter(function (m) { return m.id === mk; })[0]; }
  function pinVisible(mk) {
    if (C.screen === "teacher") return true;
    if (C.screen !== "map" || !C.S) return false;
    if (C.layer === "area") return true;
    if (mk === "ieodo") return !!C.S.missions.m_marado;
    return !!C.S.stamped[C.D.id(MARKS[mk])];
  }
  function refreshPins() {
    if (!pins) return;
    Object.keys(MARKS).forEach(function (mk) {
      var b = pinEls[mk];
      var v = pinVisible(mk);
      b.hidden = !v;
      b.classList.toggle("is-done", !!(C.S && C.S.marks[mk]));
    });
    placePins();
  }
  function placePins() {
    if (!pins) return;
    var R = C.MV.renderer && C.MV.renderer();
    if (!R) return;
    Object.keys(MARKS).forEach(function (mk) {
      var b = pinEls[mk];
      if (b.hidden) return;
      var m = markInfo(mk);
      if (!m) { b.hidden = true; return; }
      var w = C.MV.resolvePos({ lonlat: m.lonlat, y: 0.2 });
      var p = w ? R.project(w) : null;
      // 수업 화면: 좁은 화면에서 가장 멀리 봐도 화면 밖에 남는 섬(백령도·독도)은 가장자리에 붙여 화살표로 방향을 알림(검수 2)
      var edge = "";
      if (p && !p.visible && C.screen === "teacher" && C.pinEdge && mk !== "ieodo" && isFinite(p.x) && isFinite(p.y) && Math.abs(p.x) < 4000 && Math.abs(p.y) < 4000) {
        var Wp = pins.clientWidth, Hp = pins.clientHeight, bw = b.offsetWidth || 90;
        if (p.x < 0) edge = "l"; else if (p.x > Wp) edge = "r"; else if (p.y < 0) edge = "t"; else edge = "b";
        p = { x: K.clamp(p.x, 6, Wp - bw - 6), y: K.clamp(p.y, 44, Hp - 8), visible: true };
      }
      b.classList.toggle("is-edge-l", edge === "l");
      b.classList.toggle("is-edge-r", edge === "r" || edge === "t" || edge === "b");
      if (!p || !p.visible) { b.style.visibility = "hidden"; return; }
      b.style.visibility = "";
      b.style.transform = "translate3d(" + Math.round(p.x) + "px," + Math.round(p.y) + "px,0)";
    });
  }
  function buildPins() {
    pins = document.getElementById("a1-pins");
    var names = { dokdo: "독도", marado: "마라도", baengnyeong: "백령도", ieodo: "이어도" };
    Object.keys(MARKS).forEach(function (mk) {
      var b = el("button", { type: "button", class: "a1-pin a1-pin--" + mk, "aria-label": names[mk] + " 표식 살펴보기" },
        el("span", { class: "a1-pin__ar a1-pin__ar--l", "aria-hidden": "true", text: "←" }),
        el("span", { class: "a1-pin__dot", "aria-hidden": "true" }), el("span", { class: "a1-pin__t", text: names[mk] }),
        el("span", { class: "a1-pin__ar a1-pin__ar--r", "aria-hidden": "true", text: "→" }));
      b.hidden = true;
      b.addEventListener("click", function () { openMark(mk); });
      pins.appendChild(b);
      pinEls[mk] = b;
    });
    K.bus.on("map:view", function () { K.raf(placePins); });
    K.bus.on("a1:resize", placePins);
  }

  /* 영역 임무 카드(W7) + 영역 퀴즈 */
  function openMark(mk) {
    var S = C.S, D = C.D, ui = C.ui;
    var w = C.t("W7." + mk, null);
    if (!w) return;
    var m = markInfo(mk);
    if (m) C.MV.setView((function () { var p = K.require("hexmath").lonlatToWorld(m.lonlat[0], m.lonlat[1], C.map.meta, 1); return { x: p.x, z: p.z - 3, zoom: Math.max(0.55, C.MV.getView().zoom) }; })());
    ensureSheet();
    sheetMode = "mark";
    sheet.setHead(el("div", { class: "a1-sheet__title" }, el("h3", { text: w.title }), el("span", { class: "k-cs__sido", text: "영역 임무" })));
    sheet.setPeek(null);
    var body = el("div", { class: "a1-card" });
    // 그림(바위섬 둘 + 먼 관측 기지)은 독도·이어도 카드에만. 마라도·백령도에 붙이면 다른 섬을 그 섬으로 오해함
    if (C.img.a1_inq_sea && (mk === "dokdo" || mk === "ieodo")) body.appendChild(el("figure", { class: "a1-fig" }, el("img", { src: C.img.a1_inq_sea, alt: "넓은 바다 위 바위섬과 멀리 관측 기지 구조물", loading: "lazy" })));
    w.body.forEach(function (s) { body.appendChild(el("p", { class: "a1-card__p", text: s })); });
    var act = el("div", { class: "a1-card__act" });
    body.appendChild(act);
    sheet.setBody(body);
    sheet.open("half");
    sheet.snap("half", true);
    if (C.teacher || !S) return;
    var unitOk = mk === "ieodo" ? !!S.missions.m_marado : !!S.stamped[D.id(MARKS[mk])];
    if (S.marks[mk]) { act.appendChild(el("p", { class: "a1-note__done k-ui" }, K.require("icons").node("check", 20), " 답사 수첩 임무에 기록했어요.")); return; }
    if (!unitOk) {
      act.appendChild(el("p", { class: "a1-hint k-ui", text: mk === "ieodo" ? "마라도 임무를 마치면 임무로 기록할 수 있어요." : C.name(D.id(MARKS[mk])) + "에 도장을 찍으면 임무로 기록할 수 있어요." }));
      return;
    }
    var qids = mk === "dokdo" ? pickLoc(2) : mk === "ieodo" ? ["CQ-loc-12"] : [];
    if (!qids.length) {
      act.appendChild(ui.btn({ kind: "primary", label: "답사 수첩에 기록하기", icon: "check", onClick: function () { finishMark(mk); } }));
      return;
    }
    act.appendChild(ui.btn({ kind: "primary", label: "영역 문제 " + qids.length + "개 풀기", icon: "next", onClick: function () { markQuiz(mk, qids, 0, 0); } }));
  }
  function pickLoc(n) {
    var pool = Q.fromConcept(C.D.quiz).filter(function (q) { return q.domain === "loc" && q.id !== "CQ-loc-12"; });
    return Q.pick(pool, { history: C.S.concept.hist, count: n }).map(function (q) { return q.id; });
  }
  function markQuiz(mk, qids, i, right) {
    var src = C.D.quiz.filter(function (q) { return q.id === qids[i]; });
    var sq = Q.shuffle(Q.fromConcept(src)[0]);
    var host = el("div", { class: "a1-note" });
    sheet.setBody(host);
    sheetMode = "mark";
    sheet.setHead(el("div", { class: "a1-sheet__title" }, el("h3", { text: "영역 문제" }), el("span", { class: "k-cs__sido k-num", text: (i + 1) + " / " + qids.length })));
    Q.view(host, sq, {
      meta: "",
      onAnswer: function (res) { C.S.concept.hist = Q.record(C.S.concept.hist, sq.id, res.correct); C.audio.play(res.correct ? "correct" : "wrong"); if (res.correct) right++; },
      onNext: function () { if (i + 1 < qids.length) markQuiz(mk, qids, i + 1, right); else finishMark(mk); },
      nextLabel: i + 1 < qids.length ? "다음 문제" : "기록하기",
    });
    watchAction(host);
  }
  function finishMark(mk) {
    var S = C.S;
    S.marks[mk] = S.day;
    var got = K.require("a1missions").evaluate(S, C.D);
    C.save();
    closeSheet();
    refreshAll({});
    announce(null, { newMissions: got });
  }

  /* 영역 레이어에서 영해 띠 누르기, 인구 레이어에서 고을 누르기(임무) */
  function onMapPick(u, cell) {
    if (C.screen !== "map" && C.screen !== "teacher") return;
    if (C.screen === "map" && C.S) {
      if (C.layer === "area" && u == null && cell >= 0) {
        var L = K.require("a1layers");
        var near = L.seaBand(cell);
        if (near >= 0) {
          var S = C.S;
          if (S.seaTaps.indexOf(near) < 0 && S.seaTaps.length < 3) {
            S.seaTaps.push(near);
            C.note("영해 띠를 찾았어요: " + C.name(near) + " 앞바다 (" + S.seaTaps.length + " / 3)", { kind: "info", ms: 2200 });
            var got = K.require("a1missions").evaluate(S, C.D);
            if (got.length) announce(null, { newMissions: got });
            C.save();
          }
          return;
        }
      }
      if (C.layer === "pop" && u != null) {
        var p = C.S.popTaps, pc = C.D.cities[u].popClass;
        var key = pc >= 5 ? "hi" : pc <= 1 ? "lo" : null;
        if (key && p[key].indexOf(u) < 0 && p[key].length < 5) {
          p[key].push(u);
          C.note((key === "hi" ? "사람이 많은 곳 " : "사람이 적은 곳 ") + p[key].length + " / 5 · " + C.name(u), { kind: "info", ms: 2000 });
          var got2 = K.require("a1missions").evaluate(C.S, C.D);
          if (got2.length) announce(null, { newMissions: got2 });
          C.save();
        }
      }
    }
    if (u == null) { if (sheet && sheet.isOpen() && sheetMode === "unit") closeSheet(); return; }
    select(u, { snap: "peek" });
  }

  /* 키보드: 지도에 초점 → 화살표로 이웃을 차례로, Enter = 시트 열기 */
  function onKey(e) {
    if (C.screen !== "map" && C.screen !== "teacher") return;
    var keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (e.key in keys) {
      e.preventDefault();
      var cur = C.sel != null ? C.sel : C.S && !C.teacher ? C.S.order[C.S.order.length - 1] : C.D.id("25-대전");
      var cand = C.S && !C.teacher ? Array.from(C.A.reachable(C.S).keys()).concat(C.S.order) : C.map.neighbors(cur);
      if (C.sel == null) { select(cand[0] !== undefined ? cand[0] : cur, { fly: true }); return; }
      // 지금 고른 고을의 이웃 + 갈 수 있는 곳을 동서남북 순서로
      var ring = C.map.neighbors(cur, { land: true, strait: true }).concat(Array.from(C.S && !C.teacher ? C.A.reachable(C.S).keys() : []));
      ring = ring.filter(function (x, i) { return ring.indexOf(x) === i && x !== cur; });
      if (!ring.length) return;
      kbIdx = (kbIdx + keys[e.key] + ring.length) % ring.length;
      select(ring[kbIdx], { fly: true, snap: "peek" });
    } else if (e.key === "Enter" && C.sel != null) {
      e.preventDefault();
      if (sheet && sheet.isOpen()) sheet.snap(sheet.current() === "peek" ? "half" : "peek");
      else select(C.sel, { snap: "half" });
    } else if (e.key === "Escape") {
      select(null);
    }
  }
  var kbIdx = -1;

  function attach() {
    ensureSheet();
    registerHouse();
    C.MV.onPick(onMapPick);
    C.MV.root.addEventListener("keydown", onKey);
    buildPins();
    K.bus.on("a1:screen", function () { refreshPins(); });
  }

  return {
    attach: attach, applyFog: applyFog, refreshAll: refreshAll, refreshLabels: refreshLabels, refreshMarkers: refreshMarkers,
    resetFogCache: resetFogCache, select: select, closeSheet: closeSheet, explore: explore, stampFx: stampFx, endDay: endDay,
    openConcept: openConcept, openStory: openStory, openMark: openMark, sheet: function () { return ensureSheet(); },
    setSheetMode: function (m) { sheetMode = m; }, refreshPins: refreshPins, announce: announce, showEnding: showEnding, syncToast: syncToast,
    quizOpen: quizOpen, syncLayerLock: syncLayerLock, dayBusy: function () { return dayBusy; }, terrNote: terrNote,
  };
});
