/* engine/state.js — 고정 세계(데이터 색인) + 판 상태 만들기·복제·저장·해시 (01_plan 4.18·4.22)
 *   var S = K.require("eng.state")
 *   S.init(data)            data = {cities, graph, goods, routes, quiz}  (JSON 해석된 객체). 세계 W를 만든다(한 번).
 *   S.W()                   세계(읽기 전용 색인)
 *   S.newGame(opts)         → state   (ENGINE_API.md "새 판")
 *   S.clone(state)          깊은 복제(JSON)
 *   S.save(state) / S.load(obj|string)  저장 형식 {fmt:"ngf-save", v, dataSig, state}
 *   S.hash(state)           결정성 비교용 32비트 해시(문자열)
 *   S.snapHist(state) / S.histDue(state)   영토 기록 st.hist(07 UX G4)
 * newGame opts.lessonGoal = "exchange"|"terrain"|"industry"(수업 초점 목표 G3, 없으면 st.lessonGoal 없음).
 * 상태는 직렬화 가능한 평범한 객체만 쓴다(Set·Map·함수·순환 없음).
 */
K.define("eng.state", function (K) {
  "use strict";
  var RU = K.require("eng.rules");
  var RNG = K.require("rng");
  var W = null;

  function L(n) { return K.require(n); }

  /* ---------- 세계 ---------- */
  function init(data) {
    if (!data || !data.cities || !data.graph) throw new Error("eng.state.init: cities·graph가 필요해요");
    var G = data.graph, C = data.cities, n = G.n;
    var w = {
      n: n, keys: G.keys.slice(), byKey: {}, city: [], land: [], strait: [], sea: [], far: [], river: [],
      goods: {}, goodsIds: [], airports: [], ktx: {}, dataSig: "", quiz: { byDomain: {}, byId: {} }
    };
    for (var i = 0; i < n; i++) { w.byKey[G.keys[i]] = i; w.land.push([]); w.strait.push([]); w.sea.push([]); w.far.push([]); }
    var Y = L("eng.yields");
    for (i = 0; i < n; i++) {
      var c = C[i];
      if (!c || c.key !== G.keys[i]) throw new Error("cities 순서가 graph.keys와 달라요: " + i);
      var ind = {}; (c.industry || []).forEach(function (t) { ind[t] = 1; });
      var tr = {}; (c.transport || []).forEach(function (t) { tr[t] = 1; });
      var terr = G.terr[i];
      var game = c.game && typeof c.game.food === "number" ? c.game : Y.deriveGame(c, terr, !!G.coast[i]);
      w.city.push({
        id: i, key: c.key, name: c.name, pop: c.popClass || 1, ind: ind, tr: tr,
        goods: (c.goods || []).slice(), festival: !!c.festival, heritageN: (c.heritage || []).length,
        coast: !!G.coast[i], seas: (G.seas && G.seas[i]) || [], dom: G.dom[i], terr: terr,
        hasRiver: (G.river[i] && G.river[i].length > 0) || (c.rivers && c.rivers.length > 0),
        zone: c.climateZone || "", landform: c.landform || [],
        dataPort: !!(tr.port || ind["항만물류"]),
        mount: (terr.m || 0) + (terr.M || 0),
        y: { food: game.food, prod: game.prod, gold: game.gold, cult: game.cult, sci: game.sci },
        why: game.why || { food: [], prod: [], gold: [], cult: [], sci: [] },
        quizN: (c.quiz || []).length,
        quizAns: (c.quiz || []).map(function (q) { return q.answer; })
      });
      w.land[i] = G.land[i].slice();
      w.sea[i] = (G.sea[i] || []).slice();
      w.river.push((G.river[i] || []).slice());
    }
    (G.strait || []).forEach(function (p) { w.strait[p[0]].push(p[1]); w.strait[p[1]].push(p[0]); });
    (G.far || []).forEach(function (p) { w.far[p.a].push(p.b); w.far[p.b].push(p.a); });
    // 특산물: 산지 = cities에서 그 goods를 가진 고을(IDS_NOTE 독점 결정)
    (data.goods || []).forEach(function (g) { w.goods[g.id] = { id: g.id, grade: g.grade, cat: g.cat, src: [] }; w.goodsIds.push(g.id); });
    for (i = 0; i < n; i++) w.city[i].goods.forEach(function (gid) { if (w.goods[gid]) w.goods[gid].src.push(i); });
    var R = data.routes || {};
    (R.airports || []).forEach(function (a) { var id = w.byKey[a.key]; if (id != null && w.airports.indexOf(id) < 0) w.airports.push(id); });
    (R.lines || []).forEach(function (l) {
      if (l.kind === "ktx") l.stops.forEach(function (k) { if (w.byKey[k] != null) w.ktx[w.byKey[k]] = 1; });
    });
    (data.quiz || []).forEach(function (q) {
      (w.quiz.byDomain[q.domain] = w.quiz.byDomain[q.domain] || []).push(q.id);
      w.quiz.byId[q.id] = { domain: q.domain, answer: q.answer };
    });
    w.wonderCities = {};
    RU.WONDER_ORDER.forEach(function (wid) {
      w.wonderCities[wid] = RU.WONDERS[wid].keys.map(function (k) { return w.byKey[k]; }).filter(function (x) { return x != null; });
    });
    // 데이터 서명: key 순서 + 기본 산출(저장 파일이 다른 데이터로 열리면 경고용)
    var s = "";
    for (i = 0; i < n; i++) { var y = w.city[i].y; s += w.keys[i] + y.food + y.prod + y.gold + y.cult + y.sci; }
    w.dataSig = String(RNG.seed(s));
    W = w;
    return w;
  }
  function getW() { if (!W) throw new Error("eng.state.init(data)를 먼저 불러 주세요"); return W; }

  /* ---------- 그래프 도우미 ---------- */
  function bfs(from, nbr, max) {
    var w = getW(), dist = new Array(w.n).fill(-1), q = [];
    (Array.isArray(from) ? from : [from]).forEach(function (s) { dist[s] = 0; q.push(s); });
    for (var h = 0; h < q.length; h++) {
      var a = q[h];
      if (max != null && dist[a] >= max) continue;
      var nb = nbr(a);
      for (var j = 0; j < nb.length; j++) { var b = nb[j]; if (dist[b] < 0) { dist[b] = dist[a] + 1; q.push(b); } }
    }
    return dist;
  }
  function landNbr(a) { var w = getW(); return w.land[a].concat(w.strait[a]); }

  /* ---------- 새 판 ---------- */
  /* opts = {seed, mode:"standard"|"quick"|"lesson"|"grand"|"tutorial", preset:"sabang"|"inland"|"random", noLimit(grand만: 턴 제한 없음),
   *         seats:[{faction, kind:"human"|"ai"|"remote", name, diff:"easy"|"normal"|"hard"}] (2~4, 기본 4 AI),
   *         difficulty: 기본 난이도(좌석에 diff 없을 때) } */
  function newGame(opts) {
    opts = opts || {};
    var w = getW();
    var mode = RU.MODES[opts.mode] ? opts.mode : "standard";
    if (opts.tutorial) mode = "tutorial";
    if (mode === "tutorial") {
      // 튜토리얼 판: 시드 고정, 사람 = 현무(서울), 나머지 AI 보통
      opts = Object.assign({}, opts, { preset: RU.MODES.tutorial.preset, seed: opts.seed != null ? opts.seed : RU.MODES.tutorial.seed,
        seats: RU.FACTION_ORDER.map(function (fid, i) { return { faction: fid, kind: i === 0 ? "human" : "ai", name: i === 0 ? (opts.name || "") : "", diff: "normal" }; }) });
    }
    var seed = RNG.seed(opts.seed != null ? opts.seed : 1);
    var st = {
      fmt: "ngf-state", v: RU.SAVE_VERSION, dataSig: w.dataSig,
      seed: seed, rng: seed, mode: mode, preset: opts.preset || "sabang",
      turn: 1, cur: 0, phase: "play", seq: 0,
      owner: new Array(w.n).fill(-1), ghp: [], gAtt: new Array(w.n).fill(0),
      bld: [], wonder: new Array(w.n).fill(null), fest: new Array(w.n).fill(0),
      units: [], nextUnit: 1, routes: [], nextRoute: 1,
      factions: [], rel: {}, proposals: [], nextProp: 1, deals: [],
      wonders: {}, mods: [], event: null, pendingChoice: {}, log: [], logSeq: 0,
      winner: null, stats: { rounds: 0 }
    };
    for (var i = 0; i < w.n; i++) { st.ghp.push(neutralMaxHp(i)); st.bld.push({}); }
    var seats = (opts.seats && opts.seats.length >= 2) ? opts.seats.slice(0, 4) : RU.FACTION_ORDER.map(function (f) { return { faction: f, kind: "ai" }; });
    var caps = pickCapitals(st, seats.length, st.preset, seats);
    seats.forEach(function (s, idx) {
      var fd = RU.FACTIONS[s.faction] || RU.FACTIONS[RU.FACTION_ORDER[idx]];
      st.factions.push({
        idx: idx, id: fd.id, persona: s.persona || fd.persona, kind: s.kind || "ai", name: s.name || "",
        diff: s.diff || opts.difficulty || "normal", alive: true,
        capital: caps[idx], firstCapital: caps[idx], capBonus: {},
        food: RU.START.res.food, gold: RU.START.res.gold, cult: RU.START.res.cult, sciBank: 0,
        techs: {}, research: null, prog: {}, boost: {}, era: 1,
        queue: [], policies: [], policyAdopted: 0,
        settles: 0, cultureSettles: 0, cultureSettleUsed: false, dailyQuiz: false,
        licenses: [], happyMods: [], festivalUntil: 0,
        tot: { gold: 0, cult: 0, quiz: 0, festivals: 0, captures: 0, lostCities: 0, goodsUsed: {} },
        lastIncome: null, quizLog: [], eliminatedTurn: 0, warSince: {}
      });
    });
    // 출발 보정(D7): 둘레 가치 부족분만큼 도읍 보너스·출발 자원
    var rv = caps.map(function (c) { return regionValue(c); });
    var mx = Math.max.apply(null, rv);
    var B = RU.START.balance;
    st.factions.forEach(function (f, idx) {
      var def = mx > 0 ? 1 - rv[idx] / mx : 0;
      var pts = Math.floor(def * B.capBonus + 0.5);
      for (var p = 0; p < pts; p++) { var k = B.bonusOrder[p % B.bonusOrder.length]; f.capBonus[k] = (f.capBonus[k] || 0) + 1; }
      f.gold += Math.floor(def * B.gold + 0.5);
      f.food += Math.floor(def * B.food + 0.5);
      f.startRV = Math.round(rv[idx] * 10) / 10;
      var c = caps[idx];
      st.owner[c] = idx;
      st.ghp[c] = L("eng.combat").garrisonMax(st, c);
      RU.START.units.forEach(function (t) { addUnit(st, idx, t, c); });
    });
    // 외교 관계 초기화
    for (var a = 0; a < st.factions.length; a++) for (var b = a + 1; b < st.factions.length; b++) {
      st.rel[a + "-" + b] = { contact: false, st: "none", trade: false, tradeSince: 0, ally: false, truceUntil: 0, warSince: 0, lastWar: -99, gifts: [] };
    }
    st.limits = { turns: RU.MODES[mode].turns, costMul: RU.MODES[mode].costMul, settlePerTurn: RU.MODES[mode].settlePerTurn };
    // 턴 제한 없음(큰 판 grand만 — MODES[mode].noLimitTurns가 있는 모드): 즉시 승리까지. 안전장치로 noLimitTurns(200)턴이 되면 점수 결산.
    if (opts.noLimit && RU.MODES[mode].noLimitTurns) { st.noLimit = true; st.limits.turns = RU.MODES[mode].noLimitTurns; }
    if (mode === "tutorial") {
      st.tutorial = { step: 1, done: {} };
      // 배우기 판 시작 상태(rules MODES.tutorial.start): 연구된 기술·상인·이미 만난 세력·수비대 약한 고을
      var TS = RU.MODES.tutorial.start || {}, hf = 0, HF = st.factions[hf];
      (TS.techs || []).forEach(function (t) { HF.techs[t] = 1; });
      if (TS.merchant) addUnit(st, hf, "merchant", HF.capital, { mk: TS.merchant, tier: RU.MERCHANTS[TS.merchant].tier, home: HF.capital });
      (TS.contact || []).forEach(function (fid) {
        var o = st.factions.findIndex(function (x) { return x.id === fid; });
        if (o > 0) { var r = st.rel[relKey(hf, o)]; r.contact = true; r.st = "peace"; pushLog(st, { t: "contact", a: hf, b: o }); }
      });
      pickWeakTown(st, hf);
    }
    L("eng.diplomacy").updateContacts(st, null);
    // 07 UX: 수업 초점 목표(G3) · 영토 기록 첫 장(G4) · 처음부터 가진 특산물 기록(G5)
    if (opts.lessonGoal && RU.LESSON_GOALS && RU.LESSON_GOALS[opts.lessonGoal]) st.lessonGoal = opts.lessonGoal;
    snapHist(st);
    L("eng.trade").trackGoods(st, null, true);
    pushLog(st, { t: "start", mode: mode, preset: st.preset });
    L("eng.apply").startTurn(st, null);
    return st;
  }

  // st를 주면 배우기 판의 "수비대 약한 고을"(st.weak) 값을 쓴다
  function neutralMaxHp(i, st) {
    if (st && st.weak && st.weak.city === i) return st.weak.hp;
    return RU.COMBAT.neutralHpBase + getW().city[i].pop;
  }

  /* 배우기 판: 도읍(없으면 내 고을) 곁 주인 없는 고을 중 인구가 가장 작은 곳 하나의 수비대를 약하게(rules MODES.tutorial.start.weakTown).
   * 그 고을에 주인이 생기면 다음 사람 차례에 다른 곳으로 옮긴다(apply.beginTurn). */
  function pickWeakTown(st, f) {
    var M = RU.MODES[st.mode], wt = M && M.start && M.start.weakTown;
    if (!wt || !st.factions[f]) return;
    var w = getW(), F = st.factions[f];
    if (st.weak && st.owner[st.weak.city] < 0) return;
    var pick = function (from) {
      var best = -1;
      from.forEach(function (c) {
        w.land[c].forEach(function (x) {
          if (st.owner[x] >= 0) return;
          if (best < 0 || w.city[x].pop < w.city[best].pop || (w.city[x].pop === w.city[best].pop && x < best)) best = x;
        });
      });
      return best;
    };
    var c = pick([F.capital]);
    if (c < 0) c = pick(citiesOf(st, f));
    if (c < 0) { st.weak = null; return; }
    st.weak = { city: c, hp: wt.hp, str: wt.str, f: f };
    st.ghp[c] = wt.hp;
  }

  function regionValue(cap) {
    var w = getW(), d = bfs(cap, landNbr, RU.START.radius), tot = 0, M = RU.START.capMin;
    for (var i = 0; i < w.n; i++) {
      if (d[i] < 0) continue;
      var y = w.city[i].y, s = 0;
      var RW = RU.START.rvWeight || {};
      RU.RES.forEach(function (k) { s += (i === cap ? Math.max(y[k], M[k]) : y[k]) * (RW[k] || 1); });
      tot += s / (1 + d[i]);
    }
    return tot;
  }

  function pickCapitals(st, nf, preset, seats) {
    var w = getW();
    var keys = RU.PRESETS[preset];
    if (keys) {
      // 좌석 세력의 기본 방위 순서로 놓는다(사방이면 현무=서울 …)
      return seats.map(function (s, idx) {
        var fo = RU.FACTION_ORDER.indexOf(s.faction);
        return w.byKey[keys[fo >= 0 ? fo : idx]];
      });
    }
    // 무작위: 시(kind 시·광역·특별) 중 서로 거리 >= RANDOM_MIN_DIST
    var cand = [];
    for (var i = 0; i < w.n; i++) if (w.city[i].pop >= 3 && w.land[i].length > 0) cand.push(i);
    for (var tries = 0; tries < 400; tries++) {
      var pick = [];
      var order = RNG.shuffle(st, cand);
      for (var j = 0; j < order.length && pick.length < nf; j++) {
        var c = order[j], ok = true;
        for (var q = 0; q < pick.length; q++) {
          var d = bfs(pick[q], landNbr, RU.RANDOM_MIN_DIST)[c];
          if (d >= 0 && d < RU.RANDOM_MIN_DIST) { ok = false; break; }
        }
        if (ok) pick.push(c);
      }
      if (pick.length === nf) return pick;
    }
    keys = RU.PRESETS.sabang;
    return seats.map(function (s, idx) { return w.byKey[keys[idx]]; });
  }

  /* ---------- 부대 ---------- */
  function addUnit(st, f, type, at, extra) {
    var u = { id: st.nextUnit++, f: f, t: type, at: at, hp: RU.COMBAT.maxHp, mv: 0, moved: false, acted: false };
    if (extra) for (var k in extra) u[k] = extra[k];
    st.units.push(u);
    return u;
  }
  function unitById(st, id) { for (var i = 0; i < st.units.length; i++) if (st.units[i].id === id) return st.units[i]; return null; }
  function unitsAt(st, c) { return st.units.filter(function (u) { return u.at === c; }); }
  function citiesOf(st, f) { var r = []; for (var i = 0; i < st.owner.length; i++) if (st.owner[i] === f) r.push(i); return r; }
  function relKey(a, b) { return a < b ? a + "-" + b : b + "-" + a; }
  function rel(st, a, b) { return st.rel[relKey(a, b)]; }

  /* ---------- 영토 기록(07 UX G4 국토 보고서 4컷) ----------
   * st.hist = {t:[턴…], own:["0-1…"(167자: 세력 번호 또는 "-")…]} 최대 4장: 새 판(1턴) · 라운드 마감이 ⌈T/3⌉·⌈2T/3⌉ 이상이 된 첫 때 · 판 끝.
   * T = st.limits.turns(교사 마무리 endAt으로 바뀌면 남은 장은 새 T로). 같은 턴이면 덮어씀. */
  function ownString(st) { var s = ""; for (var i = 0; i < st.owner.length; i++) s += st.owner[i] < 0 ? "-" : String(st.owner[i]); return s; }
  function snapHist(st) {
    if (!st.hist) st.hist = { t: [], own: [] };
    var H = st.hist, own = ownString(st), n = H.t.length;
    if (n && H.t[n - 1] === st.turn) { H.own[n - 1] = own; return; }
    if (n >= 4) { H.t[3] = st.turn; H.own[3] = own; return; }
    H.t.push(st.turn); H.own.push(own);
  }
  // 라운드 마감(판이 안 끝났을 때) 기록할 차례인가
  function histDue(st) {
    var H = st.hist;
    if (!H || !H.t.length) return true;
    var k = H.t.length;
    if (k >= 3) return false;
    // 턴 제한 없는 큰 판(st.noLimit)은 안전장치 턴(200)이 아니라 그 모드 기본 턴 수(90)로 나눠 찍음(30·60턴). 교사 마무리(endAt)로 더 짧아지면 그 턴으로.
    var T = st.noLimit && !st.endAt ? RU.MODES[st.mode].turns : st.limits.turns;
    return st.turn >= Math.ceil(T * k / 3 - 1e-9);
  }

  /* ---------- 기록(전황 일지 = UI events) ---------- */
  function pushLog(st, e) {
    e.turn = st.turn; e.n = ++st.logSeq;
    st.log.push(e);
    if (st.log.length > RU.LOG_MAX) st.log.splice(0, st.log.length - RU.LOG_MAX);
    return e;
  }

  /* ---------- 복제·저장·해시 ---------- */
  function clone(st) { return JSON.parse(JSON.stringify(st)); }
  function save(st) { return { fmt: "ngf-save", v: RU.SAVE_VERSION, dataSig: getW().dataSig, savedTurn: st.turn, state: st }; }
  function load(obj) {
    if (typeof obj === "string") obj = JSON.parse(obj);
    if (!obj || obj.fmt !== "ngf-save" || !obj.state) return { ok: false, why: "format" };
    if (obj.v !== RU.SAVE_VERSION) return { ok: false, why: "version", v: obj.v };
    var warn = obj.dataSig !== getW().dataSig ? "dataChanged" : null;
    return { ok: true, state: obj.state, warn: warn };
  }
  function hash(st) {
    var s = JSON.stringify(st, function (k, v) { return k === "log" ? undefined : v; });
    return RNG.seed(s).toString(16);
  }

  return {
    init: init, W: getW, bfs: bfs, landNbr: landNbr, newGame: newGame, neutralMaxHp: neutralMaxHp, pickWeakTown: pickWeakTown,
    regionValue: regionValue, addUnit: addUnit, unitById: unitById, unitsAt: unitsAt, citiesOf: citiesOf,
    relKey: relKey, rel: rel, pushLog: pushLog, clone: clone, save: save, load: load, hash: hash,
    snapHist: snapHist, histDue: histDue, ownString: ownString
  };
});
