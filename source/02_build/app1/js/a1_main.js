/* a1_main.js — 앱1 「국토 답사첩」 시작점: 데이터 읽기 → 지도 → 타이틀 → 출발 고르기 → 지도 화면
 * 01_plan 앱1 4.1(화면 흐름)·4.2(상태 기계)·4.11(저장), DESIGN.md 7.1·7.2(HUD)
 *
 * K.require("a1ctx") = 앱 전체가 함께 쓰는 상태 묶음(C). 다른 a1_* 파일은 함수 안에서만 꺼내 쓴다.
 */
K.define("a1ctx", function (K) {
  "use strict";
  var C = {
    S: null, D: null, map: null, MV: null, A: null, ui: null, audio: null, text: {}, img: {}, rivers: null,
    settings: { text: 1, lite: false, mode2d: false, buttons: false, tutDone: false, benchAsked: false, music: false },
    // sealBest: 시·도별 가장 빠른 인장 기록(날 수), best.finish: 167곳을 다 다닌 가장 빠른 날 수 — 새 답사에도 남아 다시 도전할 거리
    book: { towns: {}, seals: {}, goods: {}, cards: {}, missions: {}, sealBest: {}, best: {} },
    screen: "boot", sel: null, layer: null, season: null, teacher: false, saveWarned: false,
  };
  /** 글 꺼내기: C.t("W1.tagline", "대체 글") */
  C.t = function (path, def) {
    var o = C.text;
    var p = path.split(".");
    for (var i = 0; i < p.length; i++) { if (o == null) break; o = o[p[i]]; }
    return o == null ? def || "" : o;
  };
  C.name = function (u) { return C.D.cities[u].name; };
  /** 띠 알림은 한 번에 하나만(새 알림이 오면 앞의 것을 닫음) — 지도를 덮지 않게 */
  var lastToast = null;
  C.note = function (msg, o) {
    if (lastToast) lastToast.close();
    lastToast = C.ui.toast(msg, o);
    // o.sub: 작은 둘째 줄(덧붙는 말). 첫 줄은 한 가지 소식만 짧게
    if (o && o.sub && lastToast.el) {
      var m = lastToast.el.querySelector(".k-toast__msg");
      if (m) m.appendChild(K.el("span", { class: "a1-toast__sub", text: o.sub }));
    }
    return lastToast;
  };
  C.full = function (u) { var c = C.D.cities[u]; return c.full || c.name; };
  return C;
});

K.define("a1main", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var el = K.el;
  var store = K.require("store");
  var KEY = { save: "gtc1.save", book: "gtc1.book", settings: "gtc1.settings" };

  /* ---------------- 저장 ---------------- */
  function save() {
    if (C.teacher || !C.S) return;
    store.set(KEY.save, C.S);
    var b = C.book;
    C.S.order.forEach(function (u) { b.towns[u] = Math.max(b.towns[u] || 0, 1); });
    for (var s in C.S.seals) {
      b.seals[s] = 1;
      var dn = C.S.sealDays && C.S.sealDays[s];
      if (dn && (!b.sealBest[s] || dn < b.sealBest[s])) b.sealBest[s] = dn;
    }
    if (C.S.ended && C.S.endedDay && (!b.best.finish || C.S.endedDay < b.best.finish)) b.best.finish = C.S.endedDay;
    C.S.goods.forEach(function (g) { b.goods[g] = 1; });
    for (var k in C.S.cards) b.cards[k] = Math.max(b.cards[k] || 0, C.S.cards[k].score + 1);
    for (var m in C.S.missions) b.missions[m] = 1;
    store.set(KEY.book, b);
  }
  function saveSettings() { store.set(KEY.settings, C.settings); }
  function loadAll() {
    var st = store.get(KEY.settings, null);
    if (st && typeof st === "object") for (var k in st) C.settings[k] = st[k];
    var b = store.get(KEY.book, null);
    if (b && typeof b === "object") for (var j in C.book) C.book[j] = b[j] || {};
    var raw = store.get(KEY.save, null);
    if (raw) {
      var S = C.A.normalize(raw);
      if (S && typeof S.home === "number" && C.D.cities[S.home]) return S;
      if (raw) setTimeout(function () { C.note(C.t("W21.load_fail", "저장된 기록을 읽지 못했어요."), { kind: "warn" }); }, 600);
    }
    return null;
  }
  C.save = save;
  C.saveSettings = saveSettings;

  /* ---------------- 부팅 ---------------- */
  function readJSON(id, def) {
    var n = document.getElementById(id);
    if (!n) return def;
    try { return JSON.parse(n.textContent); } catch (e) { console.warn("[a1] 데이터 읽기 실패 #" + id); return def; }
  }

  function boot() {
    var ui = (C.ui = K.require("ui"));
    ui.init();
    ui.setApp("app1");
    C.audio = K.require("audio");
    C.audio.setTheme("app1");
    C.music = K.require("a1music");
    var root = document.getElementById("a1");
    var bootEl = document.getElementById("a1-boot");
    var lv = ui.loadView({ text: "지도 그리는 중" });
    bootEl.appendChild(lv);
    lv.setProgress(0.15);
    // 데이터
    var cities = readJSON("d-cities", []);
    C.text = readJSON("d-text", {});
    C.img = readJSON("d-img", {});
    C.rivers = readJSON("d-rivers", null);
    var routes = readJSON("d-routes", { lines: [], airports: [], ports: [], markers: [] });
    var goods = readJSON("d-goods", []);
    var quiz = readJSON("d-quiz", []);
    var map;
    try {
      map = K.require("mapdata").loadFromDom("d-map", "d-graph");
    } catch (e) {
      bootEl.textContent = "";
      bootEl.appendChild(ui.errorState({ title: "지도 자료를 읽지 못했어요", text: "파일이 잘렸을 수 있어요. 처음 받은 파일로 다시 열어 주세요." }));
      return;
    }
    C.map = map;
    C.A = K.require("a1state");
    C.D = C.A.init({ cities: cities, map: map, goods: goods, quiz: quiz, routes: routes, text: C.text });
    lv.setProgress(0.4, "지도 그리는 중");

    var saved = loadAll();
    applyTextScale();
    C.music.init();
    K.bus.on("store:fail", function () {
      if (C.saveWarned) return;
      C.saveWarned = true;
      C.note(C.t("W21.save_fail", "이 기기에서는 저장이 안 돼요."), { kind: "warn", ms: 6000 });
    });

    // 지도
    var MV = (C.MV = K.require("mapview"));
    var noThree = window.__noThree || typeof THREE === "undefined";
    var info = MV.init(document.getElementById("a1-map"), {
      quality: C.settings.lite || K.query.has("lite") ? "lite" : "full",
      mode: C.settings.mode2d || noThree ? "2d" : "auto",
      theme: "app1",
      pop: cities.map(function (c) { return c.popClass || 1; }),
      label: "대한민국 시·군 지도. 끌어서 움직이고, 두 손가락이나 휠로 확대해요. 화살표 키로 이웃 고을을 고르고 Enter로 열어요.",
    });
    C.mapInfo = info;
    if (info.mode === "2d" && !C.settings.mode2d && !K.query.has("2d")) {
      setTimeout(function () { C.note(C.t("W21.webgl_fail", "3D 지도를 켜지 못해 평면 지도로 보여 드려요."), { kind: "warn", ms: 6000 }); }, 800);
    }
    K.require("a1layers").registerGlyphs();
    lv.setProgress(0.8);

    buildChrome(root);
    K.require("a1explore").attach();
    lv.setProgress(1);
    setTimeout(function () { bootEl.hidden = true; }, 60);

    C.S = saved;
    if (K.query.has("teacher")) { K.require("a1teacher").enter(); return; }
    showTitle();
  }

  // 수업 화면은 글자 ×1.25(프로젝터용). 큰 화면 자동 배율(×1.2 이상)과 겹치면 너무 커지므로 그 배율은 ×1.1까지만 받는다(1920에서 22px).
  function applyTextScale() { if (C.teacher) C.ui.setTextScale(Math.max(1.25, C.settings.text || 1), 1.1); else C.ui.setTextScale(C.settings.text || 1); }
  C.applyTextScale = applyTextScale;

  /* ---------------- 화면 바꾸기 ---------------- */
  function setScreen(name) {
    C.screen = name;
    var r = document.documentElement;
    ["boot", "title", "pick", "map", "teacher"].forEach(function (n) { r.classList.toggle("a1--" + n, n === name); });
    K.bus.emit("a1:screen", name);
  }
  C.setScreen = setScreen;

  /* ---------------- 상단 띠 · 오른쪽 막대 · 아래 막대 ---------------- */
  var hud = {};
  function buildChrome(root) {
    var ui = C.ui, I = K.require("icons");
    // 상단 띠(48px): 메뉴 · 날 · 발걸음 · 지식 · 도장
    var h = document.getElementById("a1-hud");
    hud.menu = ui.btn({ kind: "icon", icon: "menu", label: "메뉴", onClick: openMenu });
    hud.brand = el("span", { class: "a1-hud__brand", text: "국토 답사첩" });
    // 수치마다 누르면 한 줄 설명(처음 보는 아이도 읽게). 발걸음·지식·도장은 늘 글자 이름을 같이 보임(.a1-hud__lab) —
    // 좁은 화면은 이름을 숫자 위 작은 줄로 쌓는다(검수 4·5). 날은 값("2일째")이 이름을 겸함
    function stat(cls, icon, lab, showLab, extra, info) {
      var b = el("button", { type: "button", class: "a1-hud__item" + (cls ? " " + cls : "") }, I.node(icon, 20),
        el("span", { class: "a1-hud__t" }, el("span", { class: "a1-hud__lab" + (showLab ? "" : " k-vh"), text: lab }), extra));
      b.addEventListener("click", function () { C.note(info.msg(), { icon: icon, ms: 5000, sub: info.sub }); });
      return b;
    }
    hud.day = stat("a1-hud__day", "calendar", "날", false, el("span", { class: "k-num a1-hud__v" }), {
      msg: function () { return "답사 " + C.S.day + "일째예요. 지금까지 " + C.A.count(C.S) + "곳에 도장을 찍었어요."; }, sub: "[하루 마치기]를 누르면 다음 날이 되고 발걸음이 다시 채워져요. 적은 날에 많이 다닐수록 답사 수첩 기록이 좋아져요." });
    hud.steps = stat("a1-hud__steps", "step", "발걸음", true, el("span", { class: "k-num a1-hud__v" }), {
      msg: function () { return "오늘 남은 발걸음은 " + C.A.stepsLeft(C.S) + "걸음이에요(하루 " + C.A.stepsMax(C.S) + "걸음)."; }, sub: "이웃 고을로 답사를 갈 때 써요. 지도에서 고을 이름 아래 [1걸음]처럼 적힌 만큼 들어요." });
    hud.know = stat("", "knowledge", "지식", true, el("span", { class: "k-num a1-hud__v" }), {
      msg: function () { return "지식 " + C.A.knowledge(C.S) + " — 문제를 맞히고 임무를 끝내면 모여요."; }, sub: "모은 지식으로 교통을 다음 단계로 바꿀 수 있어요." });
    hud.stamp = stat("", "seal", "도장", true, el("span", { class: "k-num a1-hud__v" }), {
      msg: function () { return "도장을 찍은 고을은 " + C.D.U + "곳 가운데 " + C.A.count(C.S) + "곳이에요."; }, sub: "답사에 성공한 고을마다 도장이 찍히고 지도에 색이 칠해져요." });
    var stats = el("div", { class: "a1-hud__stats", role: "group", "aria-label": "오늘의 상태" }, hud.day, hud.steps, hud.know, hud.stamp);
    h.append(hud.menu, hud.brand, stats);

    // 오른쪽 막대: 지도 보기 · 답사 수첩 · 내 위치 · 전국 보기 (+ 설정의 "버튼으로 조작"일 때 확대·축소·기울기)
    // 아이콘 아래에 짧은 이름을 늘 보인다(검수 6 — 안내의 [지도 보기]가 어느 버튼인지 글로 찾게)
    var rail = document.getElementById("a1-rail");
    function rb(icon, label, o) { o = o || {}; var b = ui.btn({ kind: "quiet", icon: icon, label: label, ariaLabel: label, pressed: o.pressed, class: "a1-rbtn" + (o.cls ? " " + o.cls : ""), onClick: o.onClick }); return b; }
    hud.rLayer = rb("layer-terrain", "지도 보기", { pressed: false, onClick: function () { K.require("a1layers").toggleBand(); } });
    hud.rBook = rb("notebook", "답사 수첩", { onClick: function () { K.require("a1notebook").open(); } });
    hud.rHome = rb("locate", "내 위치", { onClick: function () { goHome(); } });
    hud.rAll = rb("fit", "전국 보기", { pressed: false, onClick: toggleAll });
    hud.zIn = rb("zoom-in", "확대", { cls: "a1-rail__zoom", onClick: function () { zoomBy(0.12); } });
    hud.zOut = rb("zoom-out", "축소", { cls: "a1-rail__zoom", onClick: function () { zoomBy(-0.12); } });
    hud.tilt = rb("tilt", "기울기", { cls: "a1-rail__zoom", onClick: function () { var v = C.MV.getView(); C.MV.setView({ tilt: v.tilt > 45 ? 32 : 55 }, 300); } });
    rail.append(hud.rLayer, hud.rBook, hud.rHome, hud.rAll, hud.zIn, hud.zOut, hud.tilt);
    syncRailZoom();

    // 아래 막대(64px): 오늘의 국토 문제 · 교통 · 하루 마치기
    var bot = document.getElementById("a1-bottom");
    // 왼쪽 둘도 테두리 있는 버튼으로(검수 39: 좁은 화면에서 두 글자가 한 문구처럼 붙어 보였음)
    hud.concept = ui.btn({ kind: "secondary", icon: "help", label: "오늘의 문제", class: "a1-bbtn", onClick: function () { K.require("a1explore").openConcept(); } });
    hud.trans = ui.btn({ kind: "secondary", icon: "layer-transport", label: "교통 1단계", class: "a1-bbtn", onClick: function () { K.require("a1transport").open(); } });
    hud.endDay = ui.btn({ kind: "secondary", icon: "sunset", label: "하루 마치기", onClick: function () { K.require("a1explore").endDay(); } });
    bot.append(el("div", { class: "a1-bottom__l" }, hud.concept, hud.trans), hud.endDay);

    K.bus.on("map:view", K.debounce(syncAllBtn, 120));
    window.addEventListener("resize", K.debounce(function () { K.bus.emit("a1:resize"); }, 100));
  }

  function zoomBy(dz) { var v = C.MV.getView(); C.MV.setView({ zoom: K.clamp(v.zoom + dz, 0, 1) }, 220); }
  function syncRailZoom() { [hud.zIn, hud.zOut, hud.tilt].forEach(function (b) { b.hidden = !C.settings.buttons; }); }
  C.syncRailZoom = syncRailZoom;
  function syncAllBtn() {
    if (!hud.rAll) return;
    var far = C.MV.getView().zoom < 0.18;
    C.ui.setPressed(hud.rAll, far);
    C.ui.setLabel(hud.rAll, far ? "가까이 보기" : "전국 보기");
    hud.rAll.setAttribute("aria-label", far ? "가까이 보기" : "전국 보기");
  }
  function toggleAll() {
    if (C.MV.getView().zoom < 0.18) goHome();
    else C.MV.setCameraPreset("all");
  }
  function goHome() {
    var u = C.sel != null ? C.sel : C.S ? C.S.order[C.S.order.length - 1] : null;
    if (u == null) { C.MV.setCameraPreset("home"); return; }
    C.MV.focus(u, { zoom: 0.6 });
  }
  C.goHome = goHome;

  /** 상단 띠 숫자·버튼 상태를 상태 S에 맞춤 */
  function refreshHud() {
    var S = C.S, A = C.A;
    if (!S || !hud.day) return;
    hud.day.querySelector(".a1-hud__v").textContent = S.day + "일째";
    var max = A.stepsMax(S), left = A.stepsLeft(S);
    hud.steps.querySelector(".a1-hud__v").textContent = left + "/" + max;
    hud.steps.setAttribute("aria-label", "발걸음 " + left + " / " + max + " — 눌러서 설명 보기");
    hud.steps.title = "발걸음 " + left + " / " + max + " — 눌러서 설명 보기";
    hud.day.title = "날 — 눌러서 설명 보기";
    hud.know.querySelector(".a1-hud__v").textContent = String(A.knowledge(S));
    hud.know.title = "지식 " + A.knowledge(S) + " — 눌러서 설명 보기";
    hud.stamp.querySelector(".a1-hud__v").textContent = A.count(S) + "/" + C.D.U;
    hud.stamp.title = "도장 찍은 고을 " + A.count(S) + " / " + C.D.U + " — 눌러서 설명 보기";
    C.ui.setLabel(hud.trans, "교통 " + S.stage + "단계");
    var avail = A.conceptAvailable(S);
    hud.concept.hidden = !avail;
    // 발걸음을 다 쓰면 [하루 마치기]가 이 화면의 기본 버튼
    var out = left === 0 || !anyAffordable();
    hud.endDay.classList.toggle("k-btn--primary", out);
    hud.endDay.classList.toggle("k-btn--secondary", !out);
  }
  function anyAffordable() {
    var left = C.A.stepsLeft(C.S), ok = false;
    C.A.reachable(C.S).forEach(function (v, u) { var c = C.A.tryCost(C.S, u); if (c !== null && c <= left) ok = true; });
    return ok;
  }
  C.refreshHud = refreshHud;
  C.hud = hud;

  /* ---------------- 타이틀 ---------------- */
  function showTitle() {
    var ui = C.ui;
    setScreen("title");
    K.require("a1explore").closeSheet();
    var t = document.getElementById("a1-title");
    t.textContent = "";
    var pic = el("div", { class: "a1-title__pic" });
    if (C.img.a1_title) pic.appendChild(el("img", { src: C.img.a1_title, alt: "남쪽 국토를 내려다본 목판 지도 풍경. 동쪽 산줄기와 서쪽 평야, 남해의 섬들, 길을 걷는 답사단." }));
    var has = !!C.S;
    var actions = el("div", { class: "a1-title__acts" });
    var bNew = ui.btn({ kind: has ? "secondary" : "primary", label: has ? "새로 답사 시작" : "답사 시작", icon: "step", onClick: startNew });
    if (has) {
      var c = C.D.cities[C.S.home];
      var bCont = ui.btn({ kind: "primary", label: "이어 하기", icon: "next", onClick: function () { enterMap(false); } });
      actions.append(bCont, el("p", { class: "a1-title__meta k-ui" }, C.S.day + "일째 · 도장 " + C.A.count(C.S) + "곳 · " + c.name + "에서 출발"));
    }
    actions.append(bNew,
      ui.btn({ kind: "secondary", label: "수업 화면", icon: "layer-region", onClick: function () { K.require("a1teacher").enter(); } }),
      ui.btn({ kind: "quiet", label: "설정", icon: "settings", onClick: openSettings }));
    // 표제 옆 낙관(앱의 "내 것" 표시와 같은 주홍 인장) — 장식 그림이 아니라 답사첩의 도장 언어
    var seal = el("span", { class: "a1-title__seal" });
    seal.innerHTML = ui.stamp({ size: 36 });
    var body = el("div", { class: "a1-title__body" },
      el("div", { class: "a1-title__head" },
        el("h1", { class: "a1-title__h" }, "국토 답사첩", seal),
        el("p", { class: "a1-title__tag", text: C.t("W1.tagline", "") }),
        el("p", { class: "a1-title__sub k-ui", text: "167개 시·군 · 5학년 사회 국토 단원" })),
      actions);
    t.append(pic, body);
    t.hidden = false;
    setTimeout(function () { var f = t.querySelector(".k-btn--primary"); if (f) f.focus({ preventScroll: true }); }, 30);
  }
  C.showTitle = showTitle;

  function startNew() {
    if (C.S) {
      C.ui.confirm({ title: "새로 답사를 시작할까요?", message: "지금 하던 답사(날짜·발걸음·지도에 찍은 도장)가 처음으로 돌아가요. 답사 수첩에 모은 기록은 그대로 남아요.", ok: "새로 시작", cancel: "그만두기", danger: true })
        .then(function (yes) { if (yes) pickHome(); });
    } else pickHome();
  }

  /* ---------------- 출발 고을 고르기 ---------------- */
  var RECO = ["11-서울", "21-부산", "25-대전", "24-광주", "22-대구", "35-남원시", "32-강릉시", "37-경주시"];
  var RECO_NAME = { "24-광주": "호남 광주" };
  var SIDO_SHORT = { "서울특별시": "서울", "부산광역시": "부산", "대구광역시": "대구", "인천광역시": "인천", "대전광역시": "대전", "울산광역시": "울산", "세종특별자치시": "세종",
    "경기도": "경기", "강원특별자치도": "강원", "충청북도": "충북", "충청남도": "충남", "전북특별자치도": "전북", "전남광주통합특별시": "전남광주", "경상북도": "경북", "경상남도": "경남", "제주특별자치도": "제주" };
  function pickHome() {
    var ui = C.ui, D = C.D, MV = C.MV;
    document.getElementById("a1-title").hidden = true;
    setScreen("pick");
    var styles = {};
    for (var u = 0; u < D.U; u++) styles[u] = { fog: "clear", paint: 1, fill: null };
    K.require("a1explore").resetFogCache();
    MV.setUnitStyles(styles);
    MV.setMarkers([]);
    MV.setLayer(null);
    MV.highlight(null);
    MV.labels(D.cities.map(function (c, i) { return { id: "p" + i, unitId: i, text: c.name, priority: c.popClass * 100 + (RECO.indexOf(c.key) >= 0 ? 1000 : 0), minZoom: c.popClass >= 4 || RECO.indexOf(c.key) >= 0 ? 0 : 0.4 }; }));
    MV.setCameraPreset("center", 0);
    var p = document.getElementById("a1-pick");
    p.textContent = "";
    var chosen = null;
    var info = el("p", { class: "a1-pick__chosen k-ui", "aria-live": "polite", text: "아직 고르지 않았어요" });
    var go = ui.action({ kind: "primary", label: "여기서 출발", icon: "step", disabled: true, reason: "출발할 고을을 먼저 골라 주세요", onClick: function () { if (chosen != null) startAt(chosen); } });
    function choose(u) {
      if (D.island[u]) {
        chosen = null;
        info.textContent = K.josa(D.cities[u].name, "은") + " 배로만 가는 섬이에요. 육지 고을에서 출발해 주세요.";
        ui.setDisabled(go.btn, true, "섬 고을은 출발 고을로 고를 수 없어요");
        MV.highlight([u], "select");
        return;
      }
      chosen = u;
      var c = D.cities[u];
      info.textContent = "";
      info.append(el("b", { text: c.name }), " · " + c.sido + (c.nickname ? " — 「" + c.nickname + "」" : ""));
      ui.setDisabled(go.btn, false);
      MV.highlight([u], "select");
      MV.focus(u, { zoom: 0.45 });
      C.audio.play("select");
    }
    var listBox = el("div", { class: "a1-pick__list" });
    var listCap = el("p", { class: "a1-pick__cap k-ui k-muted", text: "추천 고을 · 지도에서 눌러도 돼요" });
    function renderList(q) {
      q = (q || "").trim();
      listCap.textContent = q ? "찾은 고을 · 지도에서 눌러도 돼요" : "추천 고을 · 지도에서 눌러도 돼요";
      var items;
      if (!q) {
        listBox.textContent = "";
        var grid = el("div", { class: "a1-reco", role: "group", "aria-label": "추천 고을 8곳" });
        RECO.map(D.id).filter(function (x) { return x !== undefined; }).forEach(function (i) {
          var nm = RECO_NAME[D.cities[i].key] || D.cities[i].name;   // "광주" → "호남 광주"(경기 광주시와 구분, 앱2와 같은 이름 — 총괄)
          var b = ui.btn({ kind: "secondary", label: nm, ariaLabel: nm + " · " + D.cities[i].sido, onClick: function () { grid.querySelectorAll(".k-btn").forEach(function (x) { ui.setPressed(x, x === b); }); choose(i); } });
          b.appendChild(el("span", { class: "a1-reco__sido", "aria-hidden": "true", text: SIDO_SHORT[D.cities[i].sido] || D.cities[i].sido }));
          b.setAttribute("aria-pressed", "false");
          grid.appendChild(b);
        });
        listBox.appendChild(grid);
        return;
      }
      items = D.cities.map(function (c, i) { return i; }).filter(function (i) { var c = D.cities[i]; return c.name.indexOf(q) >= 0 || c.sido.indexOf(q) >= 0 || (c.full || "").indexOf(q) >= 0; }).slice(0, 12);
      listBox.textContent = "";
      if (!items.length) { listBox.appendChild(ui.empty({ text: "「" + q + "」 고을을 찾지 못했어요. 이름을 다시 확인해 주세요." })); return; }
      var l = ui.list({ label: q ? "찾은 고을" : "추천 고을 8곳", items: items.map(function (i) { var c = D.cities[i]; return { id: i, label: c.name, sub: c.sido, disabled: !!D.island[i], reason: "섬 고을 — 육지에서 출발해 주세요", icon: "seal" }; }), onSelect: function (i) { choose(i); } });
      listBox.appendChild(l.el);
    }
    var f = ui.field({ label: "고을 이름으로 찾기", placeholder: "예: 남원, 수원, 강릉", onInput: renderList });
    p.append(
      el("div", { class: "a1-pick__head" },
        ui.btn({ kind: "icon", icon: "back", label: "타이틀로", onClick: function () { p.hidden = true; MV.highlight(null); showTitle(); } }),
        el("h2", { class: "a1-pick__h", text: "출발 고을 고르기" })),
      el("p", { class: "a1-pick__p", text: C.t("W1.pick_home", "처음 출발할 고을을 골라 주세요.") }),
      f.el, listCap, listBox,
      el("div", { class: "a1-pick__foot" }, info, go));
    renderList("");
    p.hidden = false;
    pickOff = MV.onPick(function (u) { if (C.screen === "pick" && u != null) choose(u); });
    // 들어오면 초점을 검색 칸으로(키보드 사용자가 Tab을 여러 번 누르지 않게). 터치 기기는 자판이 떠서 목록을 가리므로 제목으로.
    var ph = p.querySelector(".a1-pick__h"); if (ph) ph.setAttribute("tabindex", "-1");
    setTimeout(function () {
      if (C.screen !== "pick") return;
      var fine = !window.matchMedia || window.matchMedia("(pointer: fine)").matches;
      var inp = p.querySelector("input");
      if (fine && inp) inp.focus({ preventScroll: true }); else if (ph) ph.focus({ preventScroll: true });
    }, 40);
  }
  var pickOff = null;

  function startAt(home) {
    if (pickOff) { pickOff(); pickOff = null; }
    document.getElementById("a1-pick").hidden = true;
    C.MV.highlight(null);
    C.S = C.A.newGame(home);
    save();
    enterMap(true);
  }

  /* ---------------- 지도 화면 ---------------- */
  function enterMap(fresh) {
    document.getElementById("a1-title").hidden = true;
    document.getElementById("a1-pick").hidden = true;
    C.teacher = false;
    applyTextScale();
    setScreen("map");
    var X = K.require("a1explore");
    X.resetFogCache();
    C.MV.setHome(C.S.home);
    C.layer = null;
    C.MV.setLayer(null);
    K.require("a1layers").closeBand(true);
    X.refreshAll({ initial: true });
    var last = C.S.order[C.S.order.length - 1];
    // 시작·평소 화면: 내 고을 근처로 가깝게 기울어진 입체 화면(원본 스크린샷 느낌)
    C.MV.setView({ tilt: 48, yaw: 0 }, 0);
    C.MV.focus(fresh ? C.S.home : last, { zoom: 0.6, ms: 0 });
    if (fresh) {
      // 첫 안내를 보는 동안에는 띠 알림을 겹쳐 띄우지 않는다(탐구 카드 알림은 안내가 끝난 뒤 a1_tutorial이 띄움)
      X.stampFx(C.S.home, { newSeals: [], newMissions: [], newCards: C.settings.tutDone ? Object.keys(C.S.cardsOpen) : [], newGoods: [], quiet: true });
    } else {
      C.note(C.t("W21.save_loaded", "저장해 둔 기록을 불러왔어요."), { kind: "ok", ms: 2400 });
    }
    refreshHud();
    if (!C.settings.tutDone) setTimeout(function () { K.require("a1tutorial").start(); }, fresh ? 900 : 300);
    maybeBench();
  }
  C.enterMap = enterMap;

  /* 첫 실행 때 몇 프레임 재서 느리면 가벼운 그래픽을 권함(띠 알림) */
  function maybeBench() {
    if (C.settings.benchAsked || C.MV.mode !== "3d" || C.settings.lite) return;
    // 첫 안내 중에는 재지 않는다(안내 띠 + 알림이 겹쳐 지도를 가림). 안내가 끝나면 그때 잰다.
    if (!C.settings.tutDone) { K.bus.once("a1:tutdone", function () { setTimeout(maybeBench, 2600); }); return; }
    setTimeout(function () {
      if (C.screen !== "map" || C.settings.benchAsked) return;
      var R = C.MV.renderer();
      if (!R || !R.bench) return;
      R.bench(1500).then(function (s) {
        C.settings.benchAsked = true;
        C.settings.benchFps = s.fps;
        saveSettings();
        if (s.fps < 24) {
          C.note("지도가 느리게 움직여요.", {
            sub: "가벼운 그래픽으로 바꾸면 더 부드러워져요.",
            kind: "warn", ms: 15000, icon: "settings",
            action: { label: "가볍게 바꾸기", onClick: function () { setLite(true); } },
          });
        }
      });
    }, 1600);
  }
  function setLite(on) {
    C.settings.lite = !!on;
    saveSettings();
    C.MV.setQuality(on ? "lite" : "full");
    if (on) C.note(C.t("W21.lite_on", "가벼운 모드를 켰어요."), { kind: "ok", ms: 3000 });
  }
  function set2d(on) {
    C.settings.mode2d = !!on;
    saveSettings();
    var m = C.MV.setMode(on ? "2d" : "3d");
    if (on || m === "2d") C.note(C.t("W21.fallback_2d", "평면 지도로 보고 있어요."), { kind: "info", ms: 3000 });
    K.require("a1explore").refreshAll({});
  }

  /* ---------------- 메뉴 ---------------- */
  function openMenu() {
    var ui = C.ui;
    var items = [
      { id: "book", label: "답사 수첩", icon: "notebook", sub: "고을 도감 · 시·도 인장 · 임무 · 기록" },
      { id: "mission", label: "임무", icon: "mission", sub: "국토 지킴이 임무 20개" },
      { id: "trans", label: "교통 발달", icon: "layer-transport", sub: "지금 " + C.S.stage + "단계" },
      { id: "layer", label: "지도 보기", icon: "layer-terrain", sub: "위치와 영역 · 지형 · 하천 · 기후 · 인구 · 산업 · 교통" },
      { id: "search", label: "고을 찾기", icon: "search", sub: "이름으로 찾아 지도에서 열기" },
      { id: "settings", label: "설정", icon: "settings", sub: "글자 크기 · 가벼운 그래픽 · 소리" },
      { id: "tut", label: "안내 다시 보기", icon: "help" },
      { id: "title", label: "타이틀로", icon: "back" },
    ];
    var dlg;
    var l = ui.list({ label: "메뉴", items: items, onSelect: function (id) {
      dlg.close();
      setTimeout(function () {
        if (id === "book") K.require("a1notebook").open();
        else if (id === "mission") K.require("a1notebook").open("missions");
        else if (id === "trans") K.require("a1transport").open();
        else if (id === "layer") K.require("a1layers").openBand();
        else if (id === "search") openSearch();
        else if (id === "settings") openSettings();
        else if (id === "tut") K.require("a1tutorial").start(true);
        else if (id === "title") { save(); K.require("a1layers").closeBand(true); showTitle(); }
      }, 170);
    } });
    dlg = ui.dialog({ title: "메뉴", body: l.el, width: 420 });
  }
  C.openMenu = openMenu;

  /* 고을 찾기: 이름 → 지도에서 열기(지도 칸이 작을 때의 대체 수단) */
  function openSearch(onPick, title) {
    var ui = C.ui, D = C.D;
    var box = el("div", { class: "a1-search__list" });
    var dlg;
    function render(q) {
      q = (q || "").trim();
      box.textContent = "";
      var ids = D.cities.map(function (c, i) { return i; });
      if (q) ids = ids.filter(function (i) { var c = D.cities[i]; return c.name.indexOf(q) >= 0 || c.sido.indexOf(q) >= 0; });
      else if (C.S) ids = C.S.order.slice(-6).reverse().concat(Array.from(C.A.reachable(C.S).keys()).slice(0, 6));
      ids = ids.slice(0, 12);
      if (!ids.length) { box.appendChild(ui.empty({ text: "찾는 고을이 없어요. 이름을 다시 확인해 주세요." })); return; }
      var l = ui.list({ label: "고을", items: ids.map(function (i) {
        var c = D.cities[i];
        var meta = C.S && !C.teacher ? (C.S.stamped[i] ? "도장 찍음" : C.A.reachable(C.S).has(i) ? C.A.reachable(C.S).get(i).cost + "걸음" : "") : "";
        return { id: i, label: c.name, sub: c.sido, meta: meta, icon: "seal" };
      }), onSelect: function (i) { dlg.close(); setTimeout(function () { if (onPick) onPick(i); else K.require("a1explore").select(i, { fly: true, snap: "peek" }); }, 170); } });
      box.appendChild(l.el);
    }
    var f = ui.field({ label: "고을 이름", placeholder: "예: 남원", onInput: render });
    dlg = ui.dialog({ title: title || "고을 찾기", body: [f.el, box], width: 460 });
    render("");
  }
  C.openSearch = openSearch;

  /* ---------------- 설정 ---------------- */
  function openSettings() {
    var ui = C.ui;
    var size = ui.choice({ legend: C.t("W1.setting_bigtext", "글자 크게"), value: String(C.settings.text || 1), options: [{ value: "1", label: "보통" }, { value: "1.15", label: "크게" }, { value: "1.3", label: "아주 크게" }],
      onChange: function (v) { C.settings.text = +v; saveSettings(); applyTextScale(); } });
    var lite = ui.toggle({ label: C.t("W1.setting_light", "가벼운 그래픽"), checked: !!C.settings.lite, onChange: setLite });
    var two = ui.toggle({ label: "평면(2D) 지도", checked: C.MV.mode === "2d", onChange: set2d });
    var quiet = C.audio.quietToggle();
    var ql = quiet.el.querySelector(".k-switch__label"); if (ql) ql.textContent = "교실 조용히(효과음 끄기)";   // 괄호 앞 띄어쓰기 통일(검수 48) — 공통 audio.js는 그대로
    var music = K.require("a1music").toggle();
    var btns = ui.toggle({ label: "버튼으로 지도 조작(확대·축소·기울기)", checked: !!C.settings.buttons, onChange: function (v) { C.settings.buttons = v; saveSettings(); syncRailZoom(); } });
    // 되돌릴 수 없는 버튼: 휴지통 + 간주(오류)색 테두리·글자로 일반 버튼과 구분(검수 42)
    var clear = ui.btn({ kind: "secondary", label: C.t("W1.setting_clear", "저장 기록 지우기"), icon: "trash", class: "a1-danger", onClick: function () {
      ui.confirm({ title: "저장 기록을 지울까요?", message: C.t("W1.setting_clear_hint", "답사 기록이 모두 사라져요."), ok: "지우기", cancel: "그만두기", danger: true }).then(function (yes) {
        if (!yes) return;
        store.del(KEY.save);
        C.S = null;
        C.note("하던 답사를 지웠어요. 답사 수첩은 그대로 남아 있어요.", { kind: "ok" });
        if (dlg) dlg.close();
        if (C.screen !== "title") showTitle(); else showTitle();
      });
    } });
    var saveNote = store.ok() ? null : el("p", { class: "a1-note is-warn k-ui", role: "status" }, K.require("icons").node("warn", 20), " " + C.t("W21.save_fail", "이 기기에서는 저장이 안 돼요."));
    var body = el("div", { class: "a1-settings" },
      el("section", {}, lite.el, el("p", { class: "a1-hint", text: C.t("W1.setting_light_hint", "") }), two.el, quiet.el, music.el, el("p", { class: "a1-hint", text: C.t("W1.setting_music_hint", "") }), size.el, btns.el),
      el("section", { class: "a1-settings__danger" }, clear, el("p", { class: "a1-hint", text: C.t("W1.setting_clear_hint", "") })),
      saveNote);   // 개발용 진단 줄(지도 3D · 잰 속도)은 학생 화면에서 뺌(검수 48)
    var dlg = ui.dialog({ title: "설정", body: body, width: 480 });
  }
  C.openSettings = openSettings;

  /* ---------------- 시작 ---------------- */
  function start() {
    try { boot(); } catch (e) {
      console.error(e);
      var b = document.getElementById("a1-boot");
      if (b) { b.hidden = false; b.textContent = ""; b.appendChild(K.require("ui").errorState({ title: "앱을 여는 중 문제가 생겼어요", text: "창을 새로 고쳐 주세요. 계속되면 가벼운 그래픽(주소 끝에 ?lite)이나 평면 지도(?2d)로 열어 보세요." })); }
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
  return { save: save, showTitle: showTitle, enterMap: enterMap, setLite: setLite, set2d: set2d };
});
K.require("a1main");
