/* a2_main.js — 앱2 「문명: 한국」 시작점과 게임 흐름
 *   데이터 읽기 → 엔진 init → 지도 → 타이틀 → 판 설정 → 게임(사람 차례 / AI 연출 / 핫시트 넘김) → 결과
 * 01_plan 앱2 4.17(화면 흐름)·4.18(상태 기계)·4.20(핫시트)·4.22(저장), DESIGN.md 5·7·9장
 *
 * K.require("a2ctx") = 화면 모듈이 함께 쓰는 상태 묶음(C). ui/*.js 는 함수 안에서만 꺼내 쓴다.
 * 모든 상태 변경은 C.act(action) 한 곳 → E.apply (온라인 손님이면 C.net.request).
 */
K.define("a2ctx", function (K) {
  "use strict";
  var C = {
    E: null, st: null, D: {}, MV: null, ui: null, audio: null, quiz: null, text: {}, img: {}, map: null,
    settings: { text: 1, lite: false, mode2d: false, quiet: false, speed: "normal", tutSeen: false, chalk: false },
    skip: {},              // 이번 계절 대기(부대 id → 턴). 저장 안 함(4.7.2)
    kind: "solo",          // solo | hotseat | online | tutorial
    viewer: 0,             // 지금 화면을 보는 좌석(안개·인장 기준)
    sel: { city: null, unit: null },
    busy: false,           // AI 연출 중
    over: null,            // 열린 덮개 화면 이름
    screen: "boot",        // boot title setup lobby game result
    qhist: null,           // 개척 퀴즈 기록(같은 문항 연속 피하기)
    seenEvents: {},
  };
  var FAC = ["hyeonmu", "cheongryong", "baekho", "jujak"];
  C.FNAME = { hyeonmu: "현무", cheongryong: "청룡", baekho: "백호", jujak: "주작" };
  C.SHAPE = { hyeonmu: "hex", cheongryong: "circle", baekho: "square", jujak: "diamond" };
  C.FHEX = { hyeonmu: "#272e38", cheongryong: "#1294cc", baekho: "#ebe8df", jujak: "#e85339" };
  C.SEASON = { spring: "봄", summer: "여름", autumn: "가을", winter: "겨울" };
  C.SEASONS = ["spring", "summer", "autumn", "winter"];
  C.RES = [["food", "식량", "food"], ["prod", "생산", "prod"], ["gold", "엽전", "gold"], ["cult", "문화", "culture"], ["sci", "과학", "science"]];
  C.UT = { inf: "보병", cav: "기병", art: "포병", navy: "수군", merchant: "상인" };
  C.UICON = { inf: "u-infantry", cav: "u-cavalry", art: "u-artillery", navy: "u-navy", merchant: "u-merchant" };
  C.UGLYPH = { inf: "infantry", cav: "cavalry", art: "siege", navy: "ship", merchant: "merchant" };
  C.FICON = { market: "f-market", paddy: "f-paddy", orchard: "goods-fruit", port: "f-port", mine: "f-mine", factory: "f-complex",
    academy: "f-school", festival_hall: "f-festival", barracks: "u-infantry", wall: "f-castle" };
  C.DOMAIN = { loc: "위치와 영역", land: "지형", climate: "기후", pop: "인구", ind: "산업", trans: "교통" };
  C.VICT = { conquest: "conquest", science: "win-science", culture: "win-culture", economy: "win-economy", score: "score" };
  C.STNAME = { none: "미접촉", peace: "평화", war: "전쟁", truce: "휴전", trade: "통상", ally: "동맹" };
  /** 무역로 도착 고을 종류(E.checkRoute preview.endpoint) */
  C.endName = function (e) { return e === "own" ? "우리 고을" : e === "foreign" ? "다른 세력 고을(번 엽전을 나눔)" : e === "neutral" ? "주인 없는 고을" : ""; };
  C.STICON = { none: "help", peace: "peace", war: "war", truce: "truce", trade: "gold", ally: "alliance" };

  /** 글 꺼내기: C.t("W21.save_fail", "대체 글", {name:"…"}) */
  C.t = function (path, def, vars) {
    var o = C.text, p = path.split(".");
    for (var i = 0; i < p.length; i++) { if (o == null) break; o = o[p[i]]; }
    var s = o == null ? def || "" : o;
    if (vars && typeof s === "string") s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
    return s;
  };
  C.fid = function (f) { return C.st ? C.st.factions[f].id : FAC[f]; };
  C.fname = function (f) { return C.FNAME[C.fid(f)] || "중립"; };
  C.leader = function (f) { var id = C.fid(f); return C.t("W12." + id + ".leader", ""); };
  C.who = function (f) {   // 좌석 이름(사람) 또는 세력 이름
    var F = C.st && C.st.factions[f];
    if (F && F.kind !== "ai" && F.name && C.kind !== "solo" && C.kind !== "tutorial") return C.fname(f) + "(" + F.name + ")";
    return C.fname(f);
  };
  C.cname = function (i) { var c = C.D.cities[i]; return c ? c.name : "?"; };
  C.seal = function (f, size, label) { return C.ui.sealNode(C.fid(f), size || 20, label === true ? C.fname(f) : label); };
  C.season = function (turn) { return C.SEASONS[(turn - 1) % 4]; };
  C.when = function (turn) { turn = turn || C.st.turn; return (Math.floor((turn - 1) / 4) + 1) + "년 " + C.SEASON[C.season(turn)]; };
  C.unitName = function (u) {
    if (u.t === "merchant") return C.t("W17.merchant." + u.mk + ".name", "상인");
    var era = C.st ? C.st.factions[u.f].era : 1;
    return era + "시대 " + C.UT[u.t];
  };
  C.techName = function (id) { return C.t("W13." + id + ".name", "기술 " + id); };
  C.facName = function (id, level) {
    var R = C.E.rules.FAC[id];
    if (R && R.levelName && level) return R.levelName[level - 1];
    return C.t("W17.facility." + id + ".name", id);
  };
  C.goodName = function (g) { var x = C.D.goodsById[g]; return x ? x.name : g; };
  C.wonderName = function (id) { return C.t("W16." + id + ".name", id); };
  C.policyName = function (id) { return C.t("W15." + id + ".name", id); };
  C.itemName = function (q) {
    if (q.kind === "bld") return C.facName(q.id, q.level || ((C.st.bld[q.city] || {})[q.id] || 0) + 1);
    if (q.kind === "unit") return q.id === "merchant" ? C.t("W17.merchant." + q.mk + ".name", "상인") : C.UT[q.id];
    if (q.kind === "wonder") return C.wonderName(q.id);
    if (q.kind === "project") return q.id === "festival" ? "축제" : q.id === "satellite" ? "인공위성 발사" : q.id === "expo" ? "국토 박람회" : q.id;
    return q.id;
  };
  C.itemIcon = function (q) {
    if (q.kind === "bld") return C.FICON[q.id] || "prod";
    if (q.kind === "unit") return C.UICON[q.id] || "u-infantry";
    if (q.kind === "wonder") return "win-culture";
    if (q.id === "festival") return "f-festival";
    if (q.id === "satellite") return "win-science";
    return "win-economy";
  };

  /* why 코드 → 한 줄 (W21.action_rejected 기본) */
  var WHY = {
    settleLimit: "이번 턴 개척 한도를 다 썼어요.", needGold: "엽전이 모자라요.", needFood: "식량이 모자라요(10 필요).",
    notAdjacent: "내 고을과 맞닿은 곳만 할 수 있어요.", notNeutral: "주인이 없는 고을만 개척할 수 있어요.",
    queueFull: "공사 대기열이 가득 찼어요(4개).", noSlot: "이 고을에는 시설 자리가 없어요.", needTech: "먼저 기술을 연구해야 해요.",
    capacity: "무역로 한도가 꽉 찼어요. 장터나 포구를 지으면 더 낼 수 있어요.", tooFar: "이 상인이 가기에는 너무 멀어요.",
    needTreaty: "다른 세력 고을과 무역하려면 통상 조약을 맺고 「개항장」 기술을 연구해야 해요.", notAtWar: "전쟁 중인 상대만 공격할 수 있어요.",
    noMoves: "이 부대는 이번 턴에 더 움직일 수 없어요.", notYourTurn: "지금은 내 차례가 아니에요.", choiceFirst: "사건 카드부터 골라 주세요.",
    cultureSettleUsed: "문화 개척은 턴마다 한 번이에요.", needCulture: "문화가 모자라요.", needPop: "고을이 더 커야 해요.",
    needPlain: "평야가 40% 이상인 고을이어야 해요.", needCoast: "바닷가 고을이어야 해요.", needGoods: "알맞은 특산물이 있어야 해요.",
    needMountain: "산이 40% 이상이거나 광물 특산물이 있어야 해요.", needIndustry: "공업 고을이거나 인구가 많아야 해요.",
    needFestival: "고을 축제가 있는 고을이어야 해요.", maxLevel: "더 키울 수 없어요.", unitCap: "부대 수 상한에 닿았어요.",
    needBarracks: "병영이 있는 고을이나 도읍에서만 만들 수 있어요.", needPort: "포구가 있어야 해요.", needTradePort: "무역항이 있어야 해요.",
    wonderTaken: "다른 세력이 이미 지었어요.", wrongCity: "이 고을에서는 지을 수 없어요.", cityHasWonder: "이 고을에는 이미 유산이 있어요.",
    cooldown: "아직 다시 열 수 없어요.", festivalActive: "축제가 이미 진행 중이에요.", needLab: "연구소가 있는 고을이어야 해요.",
    needSemi: "반도체 특산물이 있어야 해요.", econNotReady: "경제 승리 조건을 먼저 채워야 해요.", done: "이미 끝났어요.",
    queued: "이미 대기열에 있어요.", notYourCity: "내 고을이 아니에요.", cannotBuy: "유산과 인공위성은 바로 지을 수 없어요.",
    noRoom: "부대가 설 자리가 없어요.", era: "아직 그 시대가 아니에요.", prereq: "먼저 연구할 기술이 있어요.",
    policies: "정책을 더 골라야 해요.", adopted: "이미 고른 정책이에요.", badPolicy: "그 정책은 없어요.",
    notMerchant: "상인만 무역로를 열 수 있어요.", notThere: "상인이 그곳에 있어야 해요.", homeLost: "상인을 만든 고을을 잃었어요.",
    sameCity: "같은 고을이에요.", duplicate: "이미 같은 무역로가 있어요.", atWar: "전쟁 중인 상대예요.",
    noContact: "아직 만난 적 없는 세력이에요.", alreadyTrade: "이미 통상 조약이 있어요.", alreadyAlly: "이미 동맹이에요.",
    needTradeTurns: "통상 조약을 5턴 이상 이어 와야 해요.", pending: "이미 보낸 제안이 있어요.", theyNeedGold: "상대에게 엽전이 모자라요.",
    theyNoGood: "상대에게 그 특산물이 없어요.", noGood: "그 특산물이 없어요.", alreadyWar: "이미 전쟁 중이에요.",
    truce: "휴전 중에는 선전포고할 수 없어요.", tutorialPeace: "배우기 판에서는 8턴까지 전쟁이 없어요.",
    notPeace: "평화 상태에서만 할 수 있어요.", dailyUsed: "오늘의 탐구는 턴마다 한 번이에요.", boostUsed: "이 기술은 이미 퀴즈를 풀었어요.",
    boostWait: "조금 뒤에 다시 풀 수 있어요.", notResearching: "연구 중인 기술이 없어요.", unreachable: "그곳까지 갈 수 없어요.",
    cannotEnter: "그 고을에는 들어갈 수 없어요.", civilian: "상인은 싸울 수 없어요.", cannotCapture: "이 부대는 고을을 차지할 수 없어요.",
    cannotAttack: "그곳은 공격할 수 없어요.", gameOver: "판이 끝났어요.", eliminated: "깃발이 내려진 세력이에요.",
    noProposal: "제안이 사라졌어요.", empty: "주고받을 것을 골라 주세요.", badAmount: "엽전 수를 확인해 주세요.",
    alreadyWarned: "이미 경고를 보냈어요.", needGoodsTrade: "특산물을 골라 주세요.",
    blocked: "가는 길이 막혔어요(전쟁 중인 땅이나 다른 상인).", noGoal: "가고 있는 곳이 없어요.", badCity: "그 고을로는 갈 수 없어요."
  };
  C.why = function (code) { return WHY[code] || C.t("W21.action_rejected", "지금은 할 수 없는 행동이에요."); };

  C.me = function () { return C.st ? C.st.factions[C.viewer] : null; };
  C.isHuman = function (f) { var F = C.st.factions[f]; return F && F.kind !== "ai"; };
  C.myTurn = function () {
    var st = C.st;
    if (!st || st.phase === "over" || C.busy) return false;
    if (st.cur !== C.viewer) return false;
    if (C.ses) return C.ses.canAct();
    return C.isHuman(st.cur);
  };
  /* 알림은 모두 ui/news.js(a2news)로(07 4.5.5): 공통 ui.toast는 쓰지 않는다(앱1 영향 없음) */
  function NW() { return K.require("a2news"); }
  C.lastToast = function () { return NW().last(); };
  /** 짧은 확인·거절 쪽지(소식함에 남기지 않음). o.cat을 주면 그 종류로 */
  C.note = function (msg, o) { return NW().push(msg, Object.assign({ cat: "info" }, o || {})); };
  /** 소식(소식함에 남음). 다른 좌석 차례에 생기면 그 좌석 턴 시작 묶음으로 */
  C.news = function (msg, o) { return NW().push(msg, Object.assign({ cat: "news" }, o || {})); };
  C.queueNews = function (f, msg, o) { return NW().push(msg, Object.assign({ cat: "news" }, o || {}, { seat: f, defer: true })); };
  C.fmt = function (n) { return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(Math.round(n)); };
  C.cityOwner = function (i) { return C.st.owner[i]; };
  C.unitsAt = function (i) { return C.st.units.filter(function (u) { return u.at === i; }); };
  C.unitById = function (id) { for (var i = 0; i < C.st.units.length; i++) if (C.st.units[i].id === id) return C.st.units[i]; return null; };
  C.myCities = function (f) { f = f == null ? C.viewer : f; var o = []; for (var i = 0; i < C.st.owner.length; i++) if (C.st.owner[i] === f) o.push(i); return o; };
  C.legal = function () { return C.E.legal(C.st, C.viewer); };
  /** 아이콘 + 글자 한 줄(칩 없이) */
  C.iconText = function (icon, text, cls) {
    var s = K.el("span", { class: "a2-it" + (cls ? " " + cls : "") });
    s.appendChild(K.require("icons").node(icon, 20));
    s.appendChild(K.el("span", { text: text }));
    return s;
  };
  return C;
});

K.define("a2main", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var store = K.require("store");
  var MS = K.require("a2mapsync");
  function NW() { return K.require("a2news"); }   // 지도 동기화(syncMap·pushMarkers·applyHighlights·merchantPaths) — C.*에도 걸림
  var KEY = { solo: "ngf1.save.solo", hotseat: "ngf1.save.hotseat", host: "ngf1.save.host", settings: "ngf1.settings" };

  function readJSON(id, def) {
    var n = document.getElementById(id);
    if (!n) return def;
    try { return JSON.parse(n.textContent); } catch (e) { console.warn("[a2] 데이터 읽기 실패 #" + id); return def; }
  }
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  /* ================================================================ 부팅 */
  function boot() {
    var ui = (C.ui = K.require("ui"));
    ui.init();
    ui.setApp("app2");
    C.audio = K.require("audio");
    if (C.audio.setTheme) C.audio.setTheme("app2");
    C.quiz = K.require("quiz");
    var bootEl = document.getElementById("a2-boot");
    var lv = ui.loadView({ text: "지도 그리는 중" });
    bootEl.appendChild(lv);
    lv.setProgress(0.15);

    var cities = readJSON("d-cities", []);
    C.text = readJSON("d-text", {});
    C.img = readJSON("d-img", {});
    var goods = readJSON("d-goods", []);
    var routes = readJSON("d-routes", {});
    var cq = readJSON("d-quiz", []);
    var graph = readJSON("d-graph", null);
    C.D = { cities: cities, goods: goods, routes: routes, concept: cq, graph: graph, goodsById: {}, conceptById: {} };
    goods.forEach(function (g) { C.D.goodsById[g.id] = g; });
    cq.forEach(function (q) { C.D.conceptById[q.id] = q; });
    C.D.conceptPool = C.quiz.fromConcept(cq);
    var map;
    try {
      map = K.require("mapdata").loadFromDom("d-map", "d-graph");
    } catch (e) {
      bootEl.textContent = "";
      bootEl.appendChild(ui.errorState({ title: "지도 자료를 읽지 못했어요", text: "파일이 잘렸을 수 있어요. 처음 받은 파일로 다시 열어 주세요." }));
      return;
    }
    C.map = map;
    var E = (C.E = K.require("engine"));
    try {
      E.init({ cities: cities, graph: graph, goods: goods, routes: routes, quiz: cq });
    } catch (e) {
      console.error(e);
      bootEl.textContent = "";
      bootEl.appendChild(ui.errorState({ title: "게임 규칙을 불러오지 못했어요", text: "파일을 다시 열어 주세요." }));
      return;
    }
    lv.setProgress(0.4);
    loadSettings();
    applySettings(true);
    K.bus.on("store:fail", function () {
      if (C.saveWarned) return;
      C.saveWarned = true;
      C.note(C.t("W21.save_fail", "이 기기에서는 저장이 안 돼요."), { kind: "warn", ms: 6000 });
    });

    var MV = (C.MV = K.require("mapview"));
    var noThree = window.__noThree || typeof THREE === "undefined";
    var info = MV.init(document.getElementById("a2-map"), {
      quality: C.settings.lite || K.query.has("lite") ? "lite" : "full",
      mode: C.settings.mode2d || noThree || K.query.has("2d") ? "2d" : "auto",
      theme: "app2",
      pop: cities.map(function (c) { return c.popClass || 1; }),
      label: "대한민국 시·군 지도. 끌어서 움직이고, 두 손가락이나 휠로 확대해요. 화살표 키로 이웃 고을을 고르고 Enter로 열어요.",
    });
    C.mapInfo = info;
    if (info.mode === "2d" && !C.settings.mode2d && !K.query.has("2d")) {
      setTimeout(function () { C.note(C.t("W21.webgl_fail", "3D 지도를 켜지 못해 평면 지도로 보여 드려요."), { kind: "warn", ms: 6000 }); }, 800);
    }
    MV.onPick(onPick);
    attachKeys();
    lv.setProgress(0.8);

    // 화면 모듈
    C.hud = K.require("a2hud");
    C.sheets = K.require("a2sheets");
    C.log = K.require("a2log");
    C.undo = K.require("a2undo");
    C.hud.build();
    C.log.build();
    C.sheets.build();
    NW().build();
    wrapFocus();
    // 네트워크(있으면)
    C.netAvail = false;
    if (K.has("net.room")) {
      try { C.netMod = K.require("net.room"); } catch (e) { C.netMod = null; }
    }
    lv.setProgress(1);
    setTimeout(function () { bootEl.hidden = true; document.documentElement.classList.remove("a2--boot"); }, 60);
    var setup = K.require("a2setup");
    if (K.query.has("auto")) { startGame({ kind: "solo", seats: null }); return; }
    setup.showTitle();
  }

  /* ================================================================ 설정·저장 */
  function loadSettings() {
    var s = store.get(KEY.settings, null);
    if (s && typeof s === "object") for (var k in s) if (k in C.settings) C.settings[k] = s[k];
  }
  function saveSettings() { store.set(KEY.settings, C.settings); }
  function applySettings(first) {
    // 칠판 모드(4.4.3): <html>에 a2--chalk + 큰 화면 자동 배율을 1로 묶음(칠판 열 값이 최종 크기)
    var chalk = !!C.settings.chalk;
    document.documentElement.classList.toggle("a2--chalk", chalk);
    C.ui.setTextScale(C.settings.text || 1, chalk ? 1 : 0);
    if (C.audio.setQuiet) C.audio.setQuiet(!!C.settings.quiet);
    if (!first && C.MV) {
      C.MV.setQuality(C.settings.lite ? "lite" : "full");
      var want = C.settings.mode2d ? "2d" : "auto";
      if ((C.MV.mode === "2d") !== !!C.settings.mode2d) {
        C.MV.setMode(want);
        syncMap(true);
      }
    }
  }
  C.saveSettings = saveSettings;
  C.applySettings = function () { applySettings(false); saveSettings(); };
  /** 그 판에서 쓸 AI 연출: 30분 수업 판은 설정이 "보통"이면 "결과만"(설정 값은 바꾸지 않음 — 다음 판에 남지 않게) */
  C.aiSpeed = function () {
    var sp = C.settings.speed || "normal";
    // 판 모드 기본 연출(rules MODES[모드].aiShow): 30분 수업 "result", 큰 판 "normal"
    var M = C.st && C.E && C.E.rules && C.E.rules.MODES[C.st.mode];
    return sp === "normal" && M && M.aiShow ? M.aiShow : sp;
  };
  /** 턴 표시 "12/90" — 턴 제한 없는 큰 판(st.noLimit)은 "12"만(안전장치 200턴은 보이지 않음) */
  C.turnText = function (st) {
    st = st || C.st;
    if (!st) return "";
    return st.noLimit && !st.endAt ? String(st.turn) : st.turn + "/" + st.limits.turns;
  };

  function saveKey() { return C.kind === "hotseat" ? KEY.hotseat : C.kind === "online" ? KEY.host : KEY.solo; }
  function save() {
    if (!C.st || C.ses) return;
    var obj = C.E.save(C.st);
    obj.ui = { kind: C.kind, viewer: C.viewer };
    store.set(saveKey(), obj);
  }
  C.save = save;
  C.savedGames = function () {
    var out = [];
    [["solo", KEY.solo], ["hotseat", KEY.hotseat]].forEach(function (p) {
      var o = store.get(p[1], null);
      if (o && o.fmt === "ngf-save") out.push({ kind: p[0], key: p[1], turn: o.savedTurn, obj: o });
    });
    return out;
  };
  C.continueGame = function (kind) {
    var key = kind === "hotseat" ? KEY.hotseat : KEY.solo;
    var raw = store.get(key, null);
    if (!raw) { C.note(C.t("W21.no_save", "이어 할 기록이 아직 없어요.")); return false; }
    var r = C.E.load(raw);
    if (!r.ok) {
      C.note(r.why === "version" ? C.t("W21.version_old", "예전 버전 기록이라 이어 할 수 없어요.") : C.t("W21.load_fail", "저장된 기록을 읽지 못했어요."), { kind: "warn" });
      return false;
    }
    C.ses = null;
    C.kind = (raw.ui && raw.ui.kind) || (r.state.mode === "tutorial" ? "tutorial" : kind);
    C.st = r.state;
    C.viewer = raw.ui && typeof raw.ui.viewer === "number" ? raw.ui.viewer : firstHuman(C.st);
    enterGame(true);
    C.note(C.t("W21.save_loaded", "저장해 둔 기록을 불러왔어요.") + (r.warn === "dataChanged" ? " 고을 자료가 바뀐 판이라 수치가 조금 다를 수 있어요." : ""));
    return true;
  };
  function firstHuman(st) {
    for (var i = 0; i < st.factions.length; i++) if (st.factions[i].kind !== "ai") return i;
    return 0;
  }

  /* ================================================================ 새 판 */
  /** opts = {kind:"solo"|"hotseat"|"tutorial"|"online", seats:[{faction,kind,name,diff}], mode, preset, difficulty, seed, name} */
  function startGame(opts) {
    var E = C.E;
    C.ses = null;
    C.kind = opts.kind || "solo";
    var seed = opts.seed != null ? opts.seed : (Date.now() % 1000000) + 7;
    var g;
    if (C.kind === "tutorial") {
      g = { mode: "tutorial", name: opts.name || "나" };
    } else {
      g = { seed: seed, mode: opts.mode || "standard", preset: opts.preset || "sabang", difficulty: opts.difficulty || "normal" };
      if (opts.lessonGoal) g.lessonGoal = opts.lessonGoal;   // 수업 초점 목표(G3) — 엔진이 st.lessonGoal로
      if (opts.noLimit) g.noLimit = true;                     // 큰 판 "끝까지"(턴 제한 없음, 엔진이 st.noLimit · 안전장치 200턴)
      g.seats = opts.seats || [
        { faction: "hyeonmu", kind: "human", name: "나" }, { faction: "cheongryong", kind: "ai" },
        { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }];
    }
    C.st = E.newGame(g);
    C.viewer = firstHuman(C.st);
    C.seenEvents = {};
    C.raceWarned = {};
    C.lastHuman = null;
    C.qhist = C.quiz.makeHistory();
    enterGame(false);
  }
  C.startGame = startGame;

  function enterGame(resumed) {
    C.screen = "game";
    C.propGone = {};
    var scr = document.getElementById("a2-screen");
    scr.hidden = true;
    scr.textContent = "";
    document.getElementById("a2").classList.add("is-game");
    document.getElementById("a2").classList.toggle("is-hotseat", C.kind === "hotseat");
    C.sel = { city: null, unit: null };
    C.skip = {};
    C.sheets.close();
    C.closeOver();
    C.log.close();
    NW().reset();
    C.undo.clear();
    overView = null;
    C.lastIncome = {};
    if (!resumed || C.kind === "online") C.log.reset();
    C.hud.render();
    C.log.render();
    syncMap(true);
    var F = C.st.factions[C.viewer];
    C.MV.setHome(F.capital);
    C.MV.focus(F.capital, { zoom: 0.68, ms: 0 });
    if (C.kind === "tutorial") K.require("a2tutorial").start(resumed);
    else K.require("a2tutorial").stop();
    C.lastHuman = resumed ? C.viewer : null;
    if (!resumed) C.pendingIncome = true;
    setTimeout(loop, 30);
    setTimeout(C.redraw, 400);
  }
  C.enterGame = enterGame;
  /** 지도 위를 덮던 띠·시트가 사라진 뒤 한 번 다시 그리기(일부 기기에서 빈 자리가 남는 것 방지) */
  C.redraw = function () {
    if (!C.MV || !C.MV.renderer()) return;
    requestAnimationFrame(function () { try { var R = C.MV.renderer(); if (R.bench) { var p = R.bench(150); if (p && p.catch) p.catch(function () {}); } } catch (e) {} });
  };

  C.quitToTitle = function () {
    C.abortAI = (C.abortAI || 0) + 1;
    NW().reset();
    C.undo.clear();
    C.busy = false;
    C.st = null;
    C.sheets.close();
    C.closeOver();
    document.getElementById("a2").classList.remove("is-game");
    document.getElementById("a2-cover").hidden = true;
    K.require("a2tutorial").stop();
    if (C.net && C.net.leave) { try { C.net.leave(); } catch (e) {} }
    (C.netOffs || []).forEach(function (f) { f(); });
    C.netOffs = null;
    C.net = null;
    C.ses = null;
    K.require("a2setup").showTitle();
  };

  /* ================================================================ 행동 */
  /** 모든 상태 변경은 여기로. opts.quiet = 거절 띠 안 띄움 */
  C.act = function (a, opts) {
    opts = opts || {};
    if (!C.st) return { ok: false };
    if (a.f == null) a.f = C.st.cur;
    if (C.ses) return actOnline(a, opts);
    var before = C.st;
    var tok = C.undo ? C.undo.before(a) : null;
    var r = C.E.apply(C.st, a);
    if (!r.ok) {
      if (!opts.quiet) C.note(C.why(r.why), { kind: "warn" });
      return r;
    }
    C.st = r.state;
    if (C.undo) C.undo.after(a, tok, r);
    handleEvents(r.events, { human: true, action: a, before: before });
    refresh();
    if (a.type === "endTurn") {
      save();
      setTimeout(loop, 10);
    }
    return r;
  };

  /* ================================================================ 온라인 방(NET_API) */
  function actOnline(a, opts) {
    var ses = C.ses, got = null;
    var off = ses.on("state", function (d) { got = d; });
    var p = ses.send(a);
    off();
    if (got) {
      if (a.type === "endTurn") setTimeout(loop, 10);
      return { ok: true, state: got.state, events: got.events || [] };
    }
    if (ses.role === "host") return { ok: false, why: "rejected" };      // 거절 띠는 "reject" 이벤트가 띄움
    C.sending = true;
    C.hud.render();
    p.then(function (r) { C.sending = false; if (!r.ok && !opts.quiet && r.why !== "rejected") C.note(C.why(r.why), { kind: "warn" }); C.hud.render(); });
    return { ok: true, pending: true, events: [] };
  }
  var netChain = Promise.resolve();
  function onNetState(d) {
    netChain = netChain.then(function () { return netState(d); }).catch(function (e) { console.error("[a2 net]", e); });
  }
  async function netState(d) {
    if (!C.ses || !d || !d.state) return;
    var prev = C.st;
    if (d.cause === "ai" && d.actions && d.actions.length && prev && !d.gap && C.aiSpeed() !== "result") {
      if (C.ses.pauseAI) C.ses.pauseAI(true);
      C.busy = true;
      var s = prev, n = d.actions.length;
      for (var i = 0; i < n; i++) {
        var r = C.E.apply(s, d.actions[i]);
        if (!r.ok) break;
        s = r.state; C.st = s;
        var vis = visibleAction(d.actions[i], r.events);
        handleEvents(r.events, { ai: true });
        if (vis) { refresh(); C.hud.aiProgress(prev.cur, (i + 1) / n); await wait(C.aiSpeed() === "fast" ? 60 : 250); }
      }
      C.busy = false;
      if (C.ses.pauseAI) C.ses.pauseAI(false);
    } else {
      handleEvents(d.events || [], { human: d.cause === "local", ai: d.cause !== "local", quick: !!d.gap });
    }
    C.st = d.state;
    var v = C.ses.mySeat >= 0 ? C.ses.mySeat : Math.max(0, C.ses.viewSeat);
    if (v !== C.viewer) { C.viewer = v; syncMap(true); }
    refresh();
    if (C.st.phase === "over" || C.st.winner) { showResult(); return; }
    loop();
  }
  C.attachSession = function (ses, d) {
    C.ses = ses;
    C.kind = "online";
    C.net = { isHost: function () { return ses.role === "host"; }, leave: function () { return ses.leave(); } };
    C.st = d.state;
    C.viewer = ses.mySeat >= 0 ? ses.mySeat : Math.max(0, ses.viewSeat);
    C.qhist = C.quiz.makeHistory();
    C.turnKey = null;
    C.netOffs = [
      ses.on("state", onNetState),
      ses.on("reject", function (r) { C.note(C.why(r.why), { kind: "warn" }); }),
      ses.on("status", function (st) {
        if (st.phase === "hostLost") C.note(C.t("W21.host_lost", "방을 연 기기와 연결이 끊겼어요."), { kind: "warn", ms: 0, action: { label: C.t("W21.host_takeover", "이 기기에서 이어 하기"), onClick: function () { ses.takeOver(); } } });
      }),
      ses.on("seats", function () { C.hud.render(); }),
      ses.on("error", function (e) { C.note(e.msg || C.t("W21.action_rejected", ""), { kind: "warn" }); })
    ];
    enterGame(true);
  };

  /** 화면 전체 새로 그림(상태 바뀐 뒤) */
  function refresh() {
    if (!C.st) return;
    syncMap(false);
    C.hud.render();
    C.log.render();
    C.sheets.refresh();
    NW().prune();
    if (C.over) K.bus.emit("a2:over-refresh", C.over);
    K.bus.emit("a2:state");
  }
  C.refresh = refresh;

  /* ================================================================ 흐름: 다음 좌석 */
  var looping = false;
  function loop() {
    var st = C.st;
    if (!st || looping) return;
    if (st.phase === "over" || st.winner) { showResult(); return; }
    var F = st.factions[st.cur];
    if (C.ses) { if (C.myTurn() && C.turnKey !== st.turn + ":" + st.cur) { C.turnKey = st.turn + ":" + st.cur; beginHumanTurn(); } else C.hud.render(); return; }
    if (F.kind === "ai") { runAI(); return; }
    // 사람 차례
    if (C.kind === "hotseat" && C.lastHuman !== st.cur && countHumans(st) > 1) { handoff(st.cur); return; }
    beginHumanTurn();
  }
  C.loop = loop;
  function countHumans(st) { return st.factions.filter(function (F) { return F.kind !== "ai" && F.alive; }).length; }

  function beginHumanTurn() {
    var st = C.st;
    var changed = C.viewer !== st.cur;
    C.viewer = st.cur;
    C.lastHuman = st.cur;
    C.busy = false;
    if (changed) { syncMap(true); C.MV.setHome(st.factions[C.viewer].capital); C.MV.focus(st.factions[C.viewer].capital, { zoom: 0.68, ms: 500 }); }
    refresh();
    // 턴 시작 띠
    var inc = st.factions[C.viewer].lastIncome;
    if (inc) C.hud.flashIncome(inc);
    if (C.audio) C.audio.play("turn");
    C.ui.live(C.who(C.viewer) + " 차례예요. " + C.when() + ".");
    var queue = [];
    C.undo.clear();
    // 사건: 내가 고를 선택지가 있으면 대화상자(선택 없이는 아무것도 못 해서 지금처럼 턴 시작에 연다),
    // 선택지 없는 사건은 소식(턴 시작 묶음 + [왜 이런 일이?]) — E.eventNotice
    var nt = C.E.eventNotice(st, C.viewer), ekey = C.viewer + ":" + st.turn, bandId = null;
    if (nt && nt.mode === "dialog") {
      C.seenEvents[ekey] = 1;
      queue.push(function () { return C.sheets.eventCard(nt.id, true); });
    } else if (nt && !C.seenEvents[ekey]) {
      C.seenEvents[ekey] = 1;
      bandId = nt.id;
    }
    // 시대 전환(내 세력)
    if (C.pendingEra && C.pendingEra[C.viewer]) {
      var era = C.pendingEra[C.viewer];
      delete C.pendingEra[C.viewer];
      queue.unshift(function () { return C.hud.eraTransition(era); });
    }
    // 제안은 대화상자를 억지로 띄우지 않는다(4.5.5): 쪽지 1장 + 인장 "제안 답하기"
    C.turnReady = false;
    var me = C.viewer;
    (async function () {
      for (var i = 0; i < queue.length; i++) { try { await queue[i](); } catch (e) { console.error(e); } }
      C.turnReady = true;
      if (!C.st || C.viewer !== me) return;
      C.hud.render();
      // 소식 묶음: 위험 → 결정(제안) → 사건 → 다른 좌석 차례에 생긴 내 소식(공사·연구 완료, 상인 …) + 계절 예보
      var N = NW();
      raceWarning(me);
      N.proposals(me, true);
      N.flushLines(me, true);
      if (bandId) N.event(bandId, me, true);
      N.beginTurn(me);
      K.bus.emit("a2:turn", C.viewer);
    })();
  }

  /* ---------------- 승리 경쟁 알림 ----------------
   * 다른 세력이 어느 승리 길에 바짝 다가서면 내 차례가 시작될 때 한 번씩 알린다(세력·길·단계마다 한 번).
   * 알리지 않으면 "주작 · 문화 승리"로 판이 갑자기 끝난 것처럼 보인다(최종 검토에서 실제로 그랬다).
   * 아직 만나지 못한 세력은 이름을 숨긴다(승리 현황 화면과 같은 규칙). 배우기 판은 점수로만 끝나므로 알리지 않는다. */
  var RACE_AT = { conquest: [0.75, 0.9], science: [0.68, 0.8], culture: [0.75, 0.9], economy: [0.6, 0.75] };
  function raceWarning(me) {
    var st = C.st;
    if (!st || st.phase === "over" || st.tutorial || C.kind === "tutorial") return;
    C.raceWarned = C.raceWarned || {};
    var best = null;
    st.factions.forEach(function (F, o) {
      if (o === me || !F.alive) return;
      var vp;
      try { vp = C.E.victoryProgress(st, o); } catch (e) { return; }
      Object.keys(RACE_AT).forEach(function (k) {
        var r = (vp[k] && vp[k].ratio) || 0, at = RACE_AT[k];
        var lv = r >= at[1] ? 2 : r >= at[0] ? 1 : 0;
        var key = me + ":" + o + ":" + k;
        if (!lv || (C.raceWarned[key] || 0) >= lv) return;
        if (!best || lv > best.lv || (lv === best.lv && r > best.r)) best = { o: o, k: k, r: r, lv: lv, key: key };
      });
    });
    if (!best) return;
    C.raceWarned[best.key] = best.lv;
    var met = false;
    try { met = !!C.E.diploStatus(st, me, best.o).contact; } catch (e) {}
    var who = met ? C.fname(best.o) : "아직 만나지 못한 세력";
    var vname = C.t("W19." + best.k + ".name", "승리");
    var msg = K.josa(who, "이") + " " + vname + "에 " + (best.lv === 2 ? "거의 다 왔어요." : "가까워지고 있어요.");
    NW().push(msg, { cat: "danger", seat: me, defer: true, icon: (C.VICT && C.VICT[best.k]) || "warn", action: { label: "승리 현황", onClick: function () { C.openOver("victory"); } } });
  }

  /* ---------------- 핫시트 넘김 화면 ---------------- */
  function handoff(f) {
    var cover = document.getElementById("a2-cover");
    C.sheets.close();
    C.closeOver();
    C.clearSel();
    NW().clearNotes(); NW().close();   // 앞사람에게 뜬 쪽지는 넘기지 않음
    C.undo.cut("pass");
    cover.textContent = "";
    cover.hidden = false;
    cover.className = "a2-cover a2-handoff";
    var fid = C.fid(f);
    var name = C.st.factions[f].name;
    var start = C.ui.btn({ kind: "primary", label: "시작", icon: "next", onClick: function () {
      cover.hidden = true;
      C.undo.clear();     // 새 차례: "되돌릴 행동이 아직 없어요"(앞사람 넘김 이유를 보이지 않게, 08 검토 사소 9)
      C.lastHuman = f;
      C.viewer = f;
      syncMap(true);
      // 넘겨받은 사람의 도읍으로 지도를 옮긴다(전에는 앞사람이 보던 자리 그대로라 온통 먹칠만 보였음)
      var cap = C.st.factions[f].capital;
      C.MV.setHome(cap);
      C.MV.focus(cap, { zoom: 0.68, ms: 0 });
      beginHumanTurn();
    } });
    cover.appendChild(el("div", { class: "a2-handoff__in" },
      el("div", { class: "a2-handoff__seal" }, C.ui.sealNode(fid, 96, C.fname(f))),
      el("h2", { class: "a2-handoff__t", text: C.fname(f) + " 차례예요" }),
      el("p", { class: "a2-handoff__p", text: (name ? name + " 님에게 " : "") + "기기를 넘겨 주세요. 지도는 [시작]을 누르면 보여요." }),
      el("p", { class: "a2-handoff__when k-muted", text: C.when() + " · 턴 " + C.turnText() }),
      start));
    setTimeout(function () { start.focus(); }, 30);
  }

  /* ---------------- AI 차례 연출 ---------------- */
  C.abortAI = 0;
  C.skipAI = false;
  async function runAI() {
    var token = C.abortAI;
    C.busy = true;
    C.sheets.close();
    C.hud.render();
    looping = true;
    try {
      while (C.st && C.abortAI === token && C.st.phase !== "over") {
        var st = C.st;
        var F = st.factions[st.cur];
        if (F.kind !== "ai") break;
        var t0 = K.now();
        var out = C.E.ai.runTurn(st);
        var speed = C.skipAI ? "result" : C.aiSpeed();
        C.hud.aiProgress(st.cur, 0);
        if (speed === "result") {
          C.st = out.state;
          handleEvents(out.events, { ai: true, quick: true });
          refresh();
          await wait(16);
        } else {
          var s = st, n = out.actions.length;
          for (var i = 0; i < n; i++) {
            if (C.abortAI !== token) return;
            var a = out.actions[i];
            var r = C.E.apply(s, a);
            if (!r.ok) { console.warn("[a2] AI 행동 재생 실패", a, r.why); s = out.state; break; }
            s = r.state;
            C.st = s;
            var vis = visibleAction(a, r.events);
            handleEvents(r.events, { ai: true });
            if (vis || i === n - 1) refresh();
            C.hud.aiProgress(st.cur, (i + 1) / n);
            if (vis) await wait(C.skipAI ? 16 : speed === "fast" ? 60 : 250);
          }
          if (C.abortAI !== token) return;
          C.st = s;
          if (K.now() - t0 < 120) await wait(120 - (K.now() - t0));
        }
        if (C.kind !== "online") save();
        await wait(10);
      }
    } catch (e) {
      console.error("[a2] AI 차례 오류", e);
    } finally {
      looping = false;
    }
    if (C.abortAI !== token) return;
    C.skipAI = false;
    C.busy = false;
    refresh();
    loop();
  }
  function visibleAction(a, evs) {
    if (a.type !== "move" && a.type !== "attack") return false;
    var fog = C.fogArr || C.E.fog(C.st, C.viewer);
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      if (e.type === "move" && (fog[e.from] === 2 || fog[e.to] === 2)) return true;
      if (e.type === "combat" && fog[e.city] === 2) return true;
    }
    return false;
  }
  C.fastForward = function () { C.skipAI = true; };

  /* ================================================================ 사건 처리(알림·연출·기록) */
  C.lines = [];   // 사람에게 보여 줄 지도자 대사 대기열
  /* 소식 분류(4.5.5): 위험(danger)·소식(news)·확인(silent = 내 행동 결과가 화면에 보이면 쪽지 없이 읽기 글만).
   * seat = 그 소식을 받을 사람 좌석. 지금 화면 주인이 아니거나 내 차례가 아니면 news.js가 모아 두었다가 그 좌석 턴 시작에 묶어 보여 준다. */
  function handleEvents(evs, ctx) {
    ctx = ctx || {};
    var me = C.viewer, N = NW();
    function H(f) { return f != null && f >= 0 && C.st.factions[f] && C.isHuman(f) && (C.kind !== "online" || f === me); }
    function P(f, text, o) { o = o || {}; o.seat = f; if (!o.cat) o.cat = "news"; return N.push(text, o); }
    function mineNow(f) { return ctx.human && f === me; }
    function focusUnitAct(uid) { return { label: "상인 보기", onClick: function () { var u = C.unitById(uid); if (u) { C.MV.focus(u.at, { zoom: Math.max(0.6, C.MV.getView().zoom), ms: 300 }); C.selectUnit(uid); } } }; }
    evs.forEach(function (e) {
      switch (e.type) {
        case "combat":
          if (!ctx.quick) fxCombat(e);
          if (C.audio && !ctx.quick && (e.f === me || e.defF === me || C.fogArr && C.fogArr[e.city] === 2)) C.audio.play("battle");
          if (e.defKilled && e.defF != null && H(e.defF) && e.f !== e.defF)
            P(e.defF, T23("danger.unit_lost", { city: C.cname(e.city), unit: C.UT[e.defT] || "" }, C.cname(e.city) + "에서 우리 부대를 잃었어요"), { cat: "danger", city: e.city });
          break;
        case "capture":
          if (H(e.from)) P(e.from, T23("danger.city_lost", { city: C.cname(e.city), name: C.fname(e.f) }, C.fname(e.f) + "에게 " + K.josa(C.cname(e.city), "을") + " 빼앗겼어요"), { cat: "danger", city: e.city });
          if (H(e.f)) P(e.f, K.josa(C.cname(e.city), "을") + " 차지했어요." + (e.gold ? " 엽전 +" + e.gold : ""), { kind: "ok", city: e.city, icon: "conquest", silent: mineNow(e.f) });
          break;
        case "cityGained":
          if (e.f === me && ctx.human) { if (C.audio) C.audio.play("stamp"); }
          if (ctx.ai) N.aiTally(e);
          break;
        case "eraUp":
          if (C.isHuman(e.f)) {
            C.pendingEra = C.pendingEra || {};
            if (ctx.human && e.f === me) { C.hud.eraTransition(e.era); }
            else C.pendingEra[e.f] = e.era;
          }
          break;
        case "techDone":
          if (H(e.f)) P(e.f, T23("news.research_done", { tech: C.techName(e.tech) }, C.techName(e.tech) + " 연구를 마쳤어요"), { icon: "science", silent: mineNow(e.f) });
          break;
        case "built":
          if (ctx.ai) N.aiTally(e);
          if (H(e.f)) P(e.f, T23("news.build_done", { city: C.cname(e.city), item: C.facName(e.id, e.level) }, C.cname(e.city) + "에 " + C.facName(e.id, e.level) + " 공사를 마쳤어요"),
            { icon: C.FICON[e.id] || "prod", city: e.city, silent: mineNow(e.f) });
          break;
        case "unitBuilt":
          if (ctx.ai && !e.gift) N.aiTally(e);
          if (!H(e.f)) break;
          if (e.gift) {
            var gmsg = "「" + C.techName(4) + "」 덕분에 " + C.cname(e.city) + "에 보부상이 찾아왔어요. 골라서 무역로를 낼 곳으로 보내 봐요.";
            P(e.f, gmsg, { kind: "ok", icon: "u-merchant", action: focusUnitAct(e.unit), ms: 7000 });
          } else {
            var uname = e.ut === "merchant" ? C.t("W17.merchant." + e.mk + ".name", "상인") : C.UT[e.ut] || "부대";
            P(e.f, T23("news.build_done", { city: C.cname(e.city), item: uname }, C.cname(e.city) + "에 " + uname + " 공사를 마쳤어요"), { icon: C.UICON[e.ut] || "prod", city: e.city, silent: mineNow(e.f) });
          }
          break;
        case "wonderBuilt":
          if (H(e.f)) P(e.f, K.josa(C.wonderName(e.id), "을") + " 완성했어요.", { kind: "ok", icon: "win-culture", city: e.city, silent: mineNow(e.f) });
          break;
        case "contact":
          if (C.isHuman(e.a) || C.isHuman(e.b)) {
            var h = C.isHuman(e.a) ? e.a : e.b, o = h === e.a ? e.b : e.a;
            if (C.st.factions[o].kind === "ai") C.lines.push({ to: h, f: o, line: "first_meet" });
            else if (H(h)) P(h, T23("news.first_meet", { name: C.fname(o) }, C.fname(o) + " 세력을 처음 만났어요"), { icon: "peace" });
          }
          break;
        case "war":
          if (C.isHuman(e.to) && C.st.factions[e.f].kind === "ai") C.lines.push({ to: e.to, f: e.f, line: "declare_war" });
          if (H(e.to)) P(e.to, T23("danger.war", { name: C.fname(e.f) }, C.fname(e.f) + " 세력이 선전포고를 했어요"), { cat: "danger", icon: "war", warF: e.f });
          if (H(e.f)) P(e.f, K.josa(C.fname(e.f), "이") + " " + C.fname(e.to) + "에 선전포고했어요.", { icon: "war", silent: mineNow(e.f) });
          break;
        case "warWarning":
          if (H(e.to)) P(e.to, T23("danger.war_warn", { name: C.fname(e.f) }, C.fname(e.f) + " 세력이 전쟁을 경고했어요") + " " + C.fname(e.f) + "의 " + K.josa(C.leader(e.f), "이") + " 군사를 모으고 있어요.", { cat: "danger", icon: "war" });
          break;
        case "proposalResult":
          if (ctx.human && e.from === me) N.leader(e.to, e.line || (e.accept ? "trade_accept" : "refuse"), e.accept);
          break;
        case "proposalSent":
          if (H(e.to) && e.to !== C.st.cur) N.proposals(e.to, true);
          break;
        case "proposalExpired":
          // 답하지 않고 지나간 제안 — 외교 판 그 세력 줄에 "지난 턴 제안은 지나갔어요"(09 검수 #26)
          if (H(e.to)) { C.propGone = C.propGone || {}; C.propGone[e.to + ":" + e.from] = C.st.turn; }
          break;
        case "routeOpened":
          if (H(e.f)) {
            var rmsg = T23("news.route_open", { from: C.cname(e.from), to: C.cname(e.to), gold: e.gold }, C.cname(e.from) + " → " + C.cname(e.to) + " 무역로가 열렸어요 · 매 턴 엽전 +" + e.gold) +
              (e.newGoods && e.newGoods.length ? " · 새 특산물 " + e.newGoods.map(C.goodName).join(", ") : "");
            P(e.f, rmsg, { kind: "ok", icon: "gold", city: e.to, silent: mineNow(e.f) });
          }
          break;
        case "merchantStopped":
          if (H(e.f)) P(e.f, "상인이 " + (e.to != null ? K.josa(C.cname(e.to), "으로") + " 가다가 " : "") + "멈췄어요. " + C.why(e.why) + " 다른 곳을 골라 주세요.",
            { kind: "warn", icon: "u-merchant", action: focusUnitAct(e.unit) });
          break;
        case "routeClosed":
          if (H(e.f)) P(e.f, C.cname(e.from) + " → " + C.cname(e.to) + " 무역로가 끊겼어요." + (e.why === "war" ? " 도착 고을 주인과 전쟁 중이에요." : e.why === "homeLost" ? " 출발 고을을 잃었어요." : ""), { kind: "warn", icon: "gold", city: e.to });
          break;
        case "alarm":
          if (H(e.f)) P(e.f, "봉수 경보: " + e.cities.map(C.cname).join(", ") + " 곁에 적 부대가 있어요.", { cat: "danger", icon: "war", city: e.cities[0] });
          break;
        case "unitWoke":
          if (H(e.f)) P(e.f, T23(e.why === "war" ? "news.unit_woke_war" : "news.unit_woke_enemy", { unit: K.josa(C.UT[e.ut] || "부대", "이") }, K.josa(C.UT[e.ut] || "부대", "이") + " " + (e.why === "war" ? "전쟁 소식에" : "적을 보고") + " 깨어났어요."), { kind: "warn", icon: C.UICON[e.ut] || "war", city: e.city });
          break;
        case "goodFirst":
          if (H(e.f)) {
            var how = T23("how." + e.how, null, e.how === "route" ? "무역로로" : e.how === "deal" ? "거래로" : "개척으로");
            var src = e.from != null && e.to != null && e.from !== e.to ? (e.how === "route" ? C.cname(e.to) : C.cname(e.from)) : C.cname(e.to != null ? e.to : e.from);
            P(e.f, T23("news.good_first", { good: C.goodName(e.g), from: src, how: how }, "새 특산물: " + C.goodName(e.g)), { kind: "ok", icon: "goods-craft", city: e.to != null ? e.to : e.from });
          }
          break;
        case "goodsSet":
          // 권역 도장은 그 권역 고을에서 얻은 것만(사용자 결정 (다)) → 쪽지에 "쌀(여주시)"처럼 권역 안 출처를 붙임(e.src, 옛 기록이면 이름만)
          if (H(e.f)) {
            var gsL = (e.goods || []).map(function (g, i) { var c = e.src && e.src[i]; return C.goodName(g) + (typeof c === "number" ? "(" + C.cname(c) + ")" : ""); }).join("·");
            var rgN = C.t("W26.regions." + e.region + ".name", e.region);
            P(e.f, C.t("WD.codex.news_set", "", { region: rgN, need: (e.goods || []).length, goods: gsL }) || T23("news.goods_set", { region: rgN, need: (e.goods || []).length, cult: e.cult || 0 }, "특산물을 모았어요"), { kind: "ok", icon: "culture", city: e.src && typeof e.src[0] === "number" ? e.src[0] : undefined });
          }
          break;
        case "endSet":
          C.st.factions.forEach(function (F, f) { if (H(f)) P(f, e.cancel ? T23("news.end_cancel", null, "마무리를 취소했어요. 원래 턴 수대로 해요.") : T23("news.end_set", null, "이번 계절이 끝나면 점수로 마무리해요"), { icon: "score", silent: f === me && ctx.human }); });
          break;
        case "eliminated":
          if (C.st.factions[e.f].kind === "ai") C.lines.push({ to: me, f: e.f, line: "defeat" });
          break;
        case "turnEnd":
          if (C.isHuman(e.f) || ctx.ai) C.log.stamp(e.f);
          break;
        case "unitDisbanded":
          if (e.why === "debt" && H(e.f)) P(e.f, "엽전이 모자라 부대 하나를 해산했어요.", { cat: "danger", kind: "warn", icon: "gold" });
          break;
      }
    });
    if (ctx.human) N.flushLines(me);
  }
  function T23(k, vars, def) { var v = C.t("W23." + k, "", vars || {}); return v || def || ""; }
  C.handleEvents = handleEvents;

  /* 전투 연출: 공격 장기알이 0.3칸 나갔다 돌아옴 + 피해 숫자 1초 */
  function fxCombat(e) {
    var fog = C.fogArr || [];
    if (fog[e.city] !== 2 && e.f !== C.viewer && e.defF !== C.viewer) return;
    var fx = document.getElementById("a2-fx");
    var p = C.MV.screenOfUnit(e.city);
    if (p && p.visible) {
      var n = el("div", { class: "a2-dmg" },
        el("span", { class: "a2-dmg__d", text: "−" + e.defDmg }),
        e.atkDmg ? el("span", { class: "a2-dmg__a", text: "우리 쪽 −" + e.atkDmg }) : null);
      n.style.transform = "translate(" + Math.round(p.x) + "px," + Math.round(p.y) + "px)";
      if (e.f !== C.viewer && e.atkDmg) n.lastChild.textContent = "공격 쪽 −" + e.atkDmg;
      fx.appendChild(n);
      setTimeout(function () { n.remove(); }, 1000);
    }
    // 장기알 들이받기
    if (K.reducedMotion()) return;
    var u = C.unitById(e.unit);
    var at = u ? u.at : null;
    if (at == null || !C.MV.worldOfUnit(at)) return;
    var a = C.MV.worldOfUnit(at), b = C.MV.worldOfUnit(e.city);
    MS.setLunge({ id: e.unit, xy: [a.x + (b.x - a.x) * 0.3, a.z + (b.z - a.z) * 0.3] });
    pushMarkers();
    setTimeout(function () { MS.setLunge(null); pushMarkers(); }, 110);
  }

  /* ================================================================ 지도 동기화 → ui/mapsync.js(a2mapsync) */
  function syncMap(force) { MS.syncMap(force); }
  /** 상인 목적지 고르기(지도·목록에서 누름) → 길과 남은 턴을 보여 주고 시트에 [이리로 보내기] */
  C.previewMerchant = function (uid, to) {
    var u = C.unitById(uid);
    if (!u) return;
    C.mdest = { unit: uid, to: to };
    C.sel.unit = uid; C.sel.city = u.at;
    syncMap(false);
    var pl = C.E.merchantPlan(C.st, uid, to);
    // 좁은 화면(N)은 보이는 지도가 작아 길 가운데를 잡으면 도착 고을·"N턴" 표가 화면 밖 → 도착 고을을 잡음
    var narrow = (C.MV.root && C.MV.root.getBoundingClientRect().width || window.innerWidth) < 600;
    if (pl.ok && pl.path.length > 2 && !narrow) C.MV.focus(pl.path[Math.floor(pl.path.length / 2)], { zoom: C.MV.getView().zoom, ms: 300 });
    else C.MV.focus(to, { zoom: C.MV.getView().zoom, ms: 300 });
    C.sheets.openUnit(uid, { keep: C.sheets.current() && C.sheets.current().kind === "unit" && C.sheets.current().id === uid });
    K.bus.emit("a2:merchant-preview", { unit: uid, to: to });
  };
  /** 상인 보내기(확정) → merchantGoto. 이번 턴에 닿으면 바로 무역로가 열린다 */
  C.sendMerchant = function (uid, to) {
    var pl = C.E.merchantPlan(C.st, uid, to);
    var r = C.act({ type: "merchantGoto", unit: uid, to: to });
    C.mdest = null;
    if (!r.ok) { syncMap(false); return r; }
    if (C.unitById(uid)) {
      // 확인 쪽지 없음(4.5.5): 길과 남은 턴이 지도·카드에 보임 → 읽기 글만
      if (pl.ok) C.ui.live("상인이 " + K.josa(C.cname(to), "으로") + " 떠났어요. " + (pl.eta === 0 ? "이번 턴에 닿아요." : pl.eta + "턴 뒤에 닿아요. 턴마다 저절로 이동해요."));
      C.selectUnit(uid);
    } else { C.clearSel(); C.sheets.close(); }
    syncMap(false);
    K.bus.emit("a2:route");
    return r;
  };
  C.stopMerchant = function (uid) {
    var r = C.act({ type: "merchantGoto", unit: uid, to: null });
    if (r.ok) { C.ui.live("상인이 그 자리에 멈췄어요."); C.selectUnit(uid); }
    return r;
  };

  function pushMarkers() { MS.pushMarkers(); }

  /* ================================================================ 고르기·이동·공격 */
  function applyHighlights() { MS.applyHighlights(); }

  C.selectUnit = function (id) {
    if (C.mdest && C.mdest.unit !== id) { C.mdest = null; syncMap(false); }
    C.sel.unit = id;
    var u = C.unitById(id);
    C.sel.city = u ? u.at : null;
    pushMarkers();
    applyHighlights();
    if (u) C.sheets.openUnit(u.id);
    if (C.audio) C.audio.play("select");
  };
  C.selectCity = function (i, o) {
    if (C.mdest) { C.mdest = null; syncMap(false); }
    C.sel.unit = null;
    C.sel.city = i;
    pushMarkers();
    applyHighlights();
    if (i != null) C.sheets.openCity(i, o);
    else C.sheets.close();
  };
  C.clearSel = function () {
    if (C.mdest) { C.mdest = null; if (C.st) syncMap(false); }
    C.sel = { city: null, unit: null };
    pushMarkers();
    applyHighlights();
  };

  // 고을 현판(배너)을 눌렀는지: 현판 = 늘 고을 카드, 지도의 장기알·칸 = 부대 먼저(08 검토 Fable 보통1, 문명 관례)
  var bnPress = null;
  document.addEventListener("pointerdown", function (e) {
    var b = e.target && e.target.closest ? e.target.closest(".kmap-bn") : null;
    bnPress = b && b.dataset.city != null && b.dataset.city !== "" ? { city: +b.dataset.city, t: Date.now() } : null;
  }, true);
  function fromBanner(u) {
    var p = bnPress;
    return !!(p && p.city === u && Date.now() - p.t < 1500);
  }
  function onPick(u) {
    if (!C.st || C.screen !== "game") return;
    if (!document.getElementById("a2-cover").hidden) return;
    if (u == null || u < 0) { C.clearSel(); C.sheets.close(); return; }
    if (C.over) C.closeOver();
    var st = C.st;
    // 부대를 고른 상태: 이동/공격
    if (C.sel.unit != null && C.myTurn()) {
      var su = C.unitById(C.sel.unit);
      // 이미 보낸 상인(목적지 있음)은 명령이 끝난 부대 — 다른 고을을 누르면 그 고을을 고름(목적지 바꾸기는 카드 목록에서)
      if (su && su.t === "merchant" && su.goal != null && !(C.mdest && C.mdest.unit === su.id)) su = null;
      if (su && su.f === C.viewer && su.t === "merchant" && su.at !== u) {
        // 상인: 무역로를 열 수 있는 고을이면 목적지로 고르기(길·남은 턴 표시 → [이리로 보내기]), 아니면 손으로 한 걸음
        var rc = C.E.checkRoute(st, su.id, u);
        if (rc.ok || rc.why === "notThere") { C.previewMerchant(su.id, u); return; }
      }
      if (su && su.f === C.viewer && su.at !== u) {
        var targets = su.t === "merchant" ? [] : C.E.attackTargets(st, su.id);
        var tg = targets.find(function (x) { return x.city === u; });
        if (tg) {
          // 개척할 수 있는 중립 고을이면 고을 시트(개척 + 공격 둘 다 고를 수 있게), 아니면 바로 전투 미리 보기
          var canSettle = st.owner[u] < 0 && C.legal().settle.some(function (x) { return x.city === u; });
          if (canSettle) { C.sel.city = u; applyHighlights(); C.sheets.openCity(u, { attackWith: su.id }); return; }
          C.sheets.combatPreview(su.id, u); return;
        }
        var re = C.E.reachable(st, su.id);
        if (re[u] != null) { C.moveUnit(su.id, u); return; }
      }
    }
    // 현판을 눌렀으면 그 고을 카드(부대는 카드 안 "여기 있는 부대" 줄이나 장기알로)
    if (fromBanner(u)) { bnPress = null; C.selectCity(u); return; }
    // 내 부대가 있는 고을: 움직일 수 있는 부대를 먼저 고름(두 번 누르면 고을)
    if (C.myTurn() && C.sel.city !== u) {
      // 할 일이 있는 부대(갈 곳이 있거나 전쟁 상대를 칠 수 있음)만 먼저 고름. 아니면 고을 시트(부대 목록에서 고름)
      var mine = st.units.filter(function (x) {
        if (x.at !== u || x.f !== C.viewer || x.mv <= 0) return false;
        if (Object.keys(C.E.reachable(st, x.id)).some(function (c) { return +c !== u; })) return true;
        if (x.t === "merchant") return C.E.checkRoute(st, x.id).ok;
        return C.E.attackTargets(st, x.id).some(function (t) { return st.owner[t.city] >= 0; });
      });
      if (mine.length) { C.selectUnit(mine[0].id); return; }
    }
    if (C.sel.unit != null && C.sel.city === u) {
      // 같은 고을 다시: 다음 부대 또는 고을
      var all = st.units.filter(function (x) { return x.at === u && x.f === C.viewer; });
      var idx = all.findIndex(function (x) { return x.id === C.sel.unit; });
      if (idx >= 0 && idx < all.length - 1) { C.selectUnit(all[idx + 1].id); return; }
    }
    C.selectCity(u);
  }

  C.pick = onPick;   // 키보드·시험용(지도 누르기와 같은 처리)

  C.moveUnit = function (uid, to) {
    var r = C.act({ type: "move", unit: uid, to: to });
    if (r.ok) {
      if (C.audio) C.audio.play("select");
      var u = C.unitById(uid);
      if (u && u.mv > 0) C.selectUnit(uid);
      else { C.sel.unit = null; C.sel.city = to; applyHighlights(); C.sheets.openCity(to); pushMarkers(); }
      K.bus.emit("a2:moved", { unit: uid, to: to });
    }
    return r;
  };
  C.attack = function (uid, city) {
    var r = C.act({ type: "attack", unit: uid, city: city });
    if (r.ok) {
      var u = C.unitById(uid);
      if (u && u.mv > 0) C.selectUnit(uid);
      else { C.clearSel(); C.sheets.openCity(city); }
    }
    return r;
  };

  /* ---------------- 턴 종료(인장) ---------------- */
  C.endTurn = function () {
    if (!C.myTurn()) return;
    var st = C.st;
    if (st.phase === "choice") { C.ui.live(C.why("choiceFirst")); C.sheets.eventCard(st.event ? st.event.id : null, true); return; }
    var snap = st;
    C.clearSel();
    C.sheets.close();
    C.closeOver();
    C.log.close();
    NW().close();
    if (C.audio) C.audio.play("stamp");
    var r = C.act({ type: "endTurn" });
    if (!r.ok) return;
    if ((C.kind === "solo" || C.kind === "tutorial") && C.st && C.st.phase !== "over" && !C.st.winner) {
      C.note("턴을 마쳤어요.", { ms: 3000, action: { label: "되돌리기", onClick: function () { undoEndTurn(snap); } } });
    }
  };
  function undoEndTurn(snap) {
    if (!C.st || C.st.turn > snap.turn + 1) return;
    // 다시 내 차례 전이면 되돌림
    C.abortAI++;
    C.busy = false;
    looping = false;
    C.st = snap;
    C.log.unstamp();
    NW().clearNotes();
    syncMap(true);
    refresh();
    save();
    C.ui.live("턴 종료를 되돌렸어요.");
  }

  /* ================================================================ 결과 */
  function showResult() {
    C.busy = false;
    NW().clearNotes(); NW().close(); C.log.close();
    C.sheets.close();
    C.closeOver();
    C.hud.render();
    try { store.del(saveKey()); } catch (e) {}
    setTimeout(function () { K.require("a2result").show(); }, 600);
  }

  /* ================================================================ 덮개 화면(기술·무역·외교·공사·승리·일지) */
  var overMods = { tech: "a2tech", trade: "a2trade", diplo: "a2diplo", queue: "a2queue", victory: "a2result", log: "a2log", culture: "a2tech" };
  /* 덮개·판을 열 때 카메라(MV.getView)·insets를 쥐었다가 닫을 때 그대로 돌려놓는다(4.5.7, C-15 "view 차이 0").
   * 판 안에서 고른 줄이 지도를 움직였어도 닫으면 열기 전 자리로. 단 닫기 직전(300ms 안)에 누가 일부러 초점을 옮겼으면(무역 판 [보내기]처럼) 그 자리를 둔다. */
  var overView = null, lastFocusAt = 0;
  function wrapFocus() {
    var MV = C.MV;
    if (!MV || MV._b2wrap) return;
    MV._b2wrap = true;
    ["focus", "setCameraPreset"].forEach(function (k) {
      var f0 = MV[k];
      if (typeof f0 !== "function") return;
      MV[k] = function () { lastFocusAt = Date.now(); return f0.apply(MV, arguments); };
    });
  }
  function grabView() {
    if (overView || !C.MV || !C.MV.getView) return;
    try { overView = { v: C.MV.getView(), ins: C.MV.getInsets ? C.MV.getInsets() : null, sel: { city: C.sel.city, unit: C.sel.unit } }; } catch (e) { overView = null; }
  }
  function restoreView() {
    var o = overView;
    overView = null;
    if (!o || !C.MV || !C.st) return;
    try {
      if (o.ins && C.MV.setInsets) C.MV.setInsets(o.ins);
      if (Date.now() - lastFocusAt > 300) { C.MV.setView(o.v, 0); lastFocusAt = 0; }
    } catch (e) {}
  }
  C.openOver = function (name, arg) {
    if (name === "log") { C.log.toggle(); return; }    // 전황 일지는 덮개가 아니라 왼쪽 서랍(4.5.4)
    var host = document.getElementById("a2-over");
    if (C.over === name && !arg) { C.closeOver(); return; }
    C.log.close();
    NW().close();
    C.sheets.close();
    grabView();
    host.textContent = "";
    host.hidden = false;
    host.className = "a2-over is-" + name;
    C.over = name;
    var mod = K.require(overMods[name]);
    var head = el("div", { class: "a2-over__head" });
    var body = el("div", { class: "a2-over__body" });
    var closeB = C.ui.btn({ kind: "icon", icon: "close", label: "닫기", class: "a2-over__close", onClick: C.closeOver });
    host.append(head, body, closeB);
    mod.renderOver(name, head, body, arg);
    host.setAttribute("role", "dialog");
    host.setAttribute("aria-label", head.textContent || name);
    C.hud.render();
    if (name === "victory") K.bus.emit("a2:victory-open");
  };
  C.closeOver = function () {
    var host = document.getElementById("a2-over");
    if (!host) return;
    host.hidden = true;
    host.textContent = "";
    var was = C.over;
    C.over = null;
    if (was) restoreView();
    if (was && C.hud) { C.hud.render(); C.redraw(); }
  };
  K.bus.on("a2:over-refresh", function (name) {
    var host = document.getElementById("a2-over");
    if (!name || host.hidden) return;
    var body = host.querySelector(".a2-over__body"), head = host.querySelector(".a2-over__head");
    if (!body) return;
    var sc = body.scrollTop;
    var keep = host._arg;
    head.textContent = "";
    body.textContent = "";
    K.require(overMods[name]).renderOver(name, head, body, keep);
    body.scrollTop = sc;
  });

  /* ================================================================ 키보드 */
  /* 단축키(4.11): E/Enter 다음 행동 · Shift+E 바로 턴 마치기(hud) · . , 다음/이전 대상 · Space 이번 계절 대기 · H 도읍 · 1~4 0 렌즈 ·
   * T 할 일 서랍(hud) · N 소식함 · L 일지 서랍 · Ctrl+Z 되돌리기 · Esc 닫기(서랍 → 판 → 선택). Tab은 초점 이동에 남긴다. */
  var LENS = { "1": "faction", "2": "settle", "3": "trade", "4": "terrain", "0": "off" };
  function isCtl(t) {
    if (!t || t === document.body || t === document.documentElement) return false;
    return !!(t.closest && t.closest("button, a[href], [role=button], [role=tab], [role=option], [role=switch], [role=menuitem], summary, .k-dialog, .a2-over"));
  }
  /** . / , 순환(4.7.1): 명령이 필요한 부대(nextActions의 상인·부대) 먼저 → 이동이 남은 부대. 대기·계속 지키기·이동 중 상인은 빼고.
   *  내 고을 카드가 열려 있으면 고을 순환(C.sheets.cycle), 돌 부대가 없어도 그쪽으로. */
  function cycleKey(dir) {
    var st = C.st, f = C.viewer, cur = C.sheets.current ? C.sheets.current() : null;
    if (cur && cur.kind === "city" && st.owner[cur.id] === f && C.sheets.cycle) { C.sheets.cycle(dir); return; }
    var sk = C.skip || {}, need = [], ids = {};
    try {
      var na = C.E.nextActions(st, f, { skip: Object.keys(sk).filter(function (id) { return sk[id] === st.turn; }).map(Number) });
      na.must.forEach(function (m) { if (m.kind === "merchant" || m.kind === "unit") m.items.forEach(function (it) { if (!ids[it.unit]) { ids[it.unit] = 1; need.push(it.unit); } }); });
    } catch (e) {}
    var order = C.sheets.unitOrder ? C.sheets.unitOrder().map(function (u) { return u.id; }) : st.units.filter(function (u) { return u.f === f; }).map(function (u) { return u.id; });
    var rest = order.filter(function (id) {
      var u = C.unitById(id);
      if (!u || u.f !== f || ids[id] || u.hold || sk[id] === st.turn || u.mv <= 0 || u.moved || u.acted) return false;
      return !(u.t === "merchant" && u.goal != null);
    });
    var list = need.concat(rest);
    if (!list.length) { if (C.sheets.cycle) C.sheets.cycle(dir); return; }
    var i = list.indexOf(C.sel.unit);
    var nx = list[i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length];
    var u = C.unitById(nx);
    C.MV.focus(u.at, { zoom: Math.max(0.6, C.MV.getView().zoom || 0), ms: K.reducedMotion() ? 0 : 300 });
    C.selectUnit(nx);
  }
  function attachKeys() {
    document.addEventListener("keydown", function (e) {
      if (C.screen !== "game" || !C.st || e.defaultPrevented) return;
      if (document.querySelector(".k-scrim, .a2-era")) return;
      if (e.target && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable)) return;
      var k = e.key;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === "z" || k === "Z")) { e.preventDefault(); C.undo.undo(); return; }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var cover = document.getElementById("a2-cover");
      if (cover && !cover.hidden) return;
      var ctl = isCtl(e.target);
      if ((k === "e" || k === "E") && !e.shiftKey) { if (C.myTurn()) { e.preventDefault(); C.hud.pressSeal(); } return; }
      if (k === "Enter" && !ctl && !(C.MV && C.MV.root && C.MV.root.contains(e.target))) { if (C.myTurn()) { e.preventDefault(); C.hud.pressSeal(); } return; }
      if (k === "." || k === ",") {
        if (!C.myTurn()) return;
        e.preventDefault();
        if (C.over) C.closeOver();
        cycleKey(k === "." ? 1 : -1);
        return;
      }
      if (k === " " || k === "Spacebar") {
        if (ctl) return;
        var u = C.sel.unit != null ? C.unitById(C.sel.unit) : null;
        if (u && u.f === C.viewer && C.myTurn() && C.sheets.waitUnit) { e.preventDefault(); C.sheets.waitUnit(u.id); }
        return;
      }
      if (k === "h" || k === "H") { e.preventDefault(); C.MV.focus(C.st.factions[C.viewer].capital, { zoom: 0.68, ms: K.reducedMotion() ? 0 : 500 }); return; }
      if (LENS[k] != null) {
        var LZ = K.has("a2lens") ? K.require("a2lens") : null;
        if (LZ && LZ.set && !LZ.ownKeys) { e.preventDefault(); LZ.set(LENS[k]); }
        return;
      }
      if (k === "n" || k === "N") { e.preventDefault(); NW().toggle(); return; }
      if (k === "l" || k === "L") { e.preventDefault(); C.log.toggle(); return; }
      if (k === "Escape") {
        if (NW().isOpen()) { NW().close(); e.preventDefault(); return; }
        if (C.log.isOpen()) { C.log.close(); e.preventDefault(); return; }
        if (C.over) { C.closeOver(); e.preventDefault(); }
        else if (C.sel.unit != null || C.sel.city != null) { C.clearSel(); C.sheets.close(); }
      }
    });
    // 지도 초점: 화살표 = 선택 고을의 이웃을 차례로, Enter = 시트 열기
    var MV = C.MV;
    MV.root.addEventListener("keydown", function (e) {
      if (!C.st) return;
      var cur = C.sel.city != null ? C.sel.city : C.st.factions[C.viewer].capital;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        var nb = C.map.neighbors(cur, { land: true, strait: true }).slice().sort(function (a, b) { return a - b; });
        if (!nb.length) return;
        C._kn = ((C._kn || 0) + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : nb.length - 1)) % nb.length;
        C.sel.city = nb[C._kn];
        applyHighlights();
        MV.focus(C.sel.city, { zoom: MV.getView().zoom, ms: 200 });
        C.ui.live(C.cname(C.sel.city));
      } else if (e.key === "Enter") {
        e.preventDefault();
        onPick(cur);
      }
    });
  }

  return { boot: boot, startGame: startGame };
});

(function () {
  function go() {
    try { K.require("a2main").boot(); } catch (e) { console.error(e); }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
  else go();
})();
