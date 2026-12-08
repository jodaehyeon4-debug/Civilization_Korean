/* a1_state.js — 앱1 「국토 답사첩」 상태와 규칙(01_plan 앱1 4.3·4.4·4.8·4.11)
 * DOM을 만지지 않는다(node 단위 시험에서 그대로 불러 씀).
 *
 *   var A = K.require("a1state")
 *   A.init({cities, map, goods, quiz, routes, text})   → D(공유 데이터·파생 목록)
 *   A.newGame(home) → S      A.normalize(S) → S(옛 저장도 안전하게)
 *   A.stepsMax(S) / A.stepsLeft(S) / A.knowledge(S)
 *   A.reachable(S) → Map(unitId → {cost, via, from})
 *   A.tryCost(S, u) → 이번 시도에 드는 발걸음
 *   A.beginAttempt(S, u) → {ok, cost, reason}
 *   A.answer(S, u, correct, qid) → {stamped, gain, bonus, events…}
 *   A.endDay(S) → 요약
 *   A.stampUnit(S, u, gain) → 도장·특산물·인장·임무 처리(answer 안에서 부름. 시험에서 직접 부르기도 함)
 *
 * 시·도(인장) 묶음은 key 앞 두 자리가 아니라 units[].sido 이름으로 나눈다. 2026-07-01 광주광역시(24)와
 * 전라남도(36)가 「전남광주통합특별시」로 합쳐져 시·도가 16개가 되었는데, 고을 key("24-광주", "36-…")는
 * 저장·두 앱 코드가 쓰므로 그대로 두었다. 합쳐진 시·도의 코드는 고을이 가장 많은 옛 코드(36)로 정한다.
 * D.unitSido[u] = 그 고을의 시·도 코드.
 */
K.define("a1state", function (K) {
  "use strict";
  var D = null;
  var STAGE_COST = { 1: 0, 2: 8, 3: 16, 4: 12, 5: 24, 6: 30 };
  var FACTORS = ["하천·물", "넓은 평야", "항구·바다", "교통의 길목", "땅속 자원", "기후", "나라의 계획"];

  function init(data) {
    var map = data.map;
    var U = map.units.length;
    var cities = data.cities;
    var byKey = Object.create(null);
    cities.forEach(function (c, i) { byKey[c.key] = i; });
    var id = function (k) { return map.unitByKey[k]; };
    var g = map.graph;
    // 산 고을: 산지+높은 산 50% 이상
    var mountain = new Uint8Array(U);
    for (var u = 0; u < U; u++) {
      var t = g.terr[u] || {};
      mountain[u] = (t.m || 0) + (t.M || 0) >= 0.5 ? 1 : 0;
    }
    // KTX 정차 고을(6개 선 전체 — IDS_NOTE), 공항·무역항
    var ktx = [], ktxLines = [];
    (data.routes.lines || []).forEach(function (l) {
      if (l.kind !== "ktx") return;
      var ids = l.stops.map(id).filter(function (x) { return x !== undefined; });
      ktxLines.push({ id: l.id, name: l.name, ids: ids, check: l.check });
      ids.forEach(function (x) { if (ktx.indexOf(x) < 0) ktx.push(x); });
    });
    var air = (data.routes.airports || []).map(function (a) { return id(a.key); }).filter(function (x) { return x !== undefined; });
    var ports = (data.routes.ports || []).map(function (a) { return id(a.key); }).filter(function (x) { return x !== undefined; });
    // 시·도: 같은 sido 이름끼리 묶고, 묶음 코드 = 그 이름의 고을이 가장 많은 key 앞자리(같으면 작은 코드)
    var byName = Object.create(null);
    map.units.forEach(function (x) {
      var nm = x.sido || x.key.slice(0, 2), p = x.key.slice(0, 2);
      var b = byName[nm] || (byName[nm] = Object.create(null));
      b[p] = (b[p] || 0) + 1;
    });
    var codeOfName = Object.create(null);
    Object.keys(byName).forEach(function (nm) {
      var best = null;
      Object.keys(byName[nm]).sort().forEach(function (p) { if (best === null || byName[nm][p] > byName[nm][best]) best = p; });
      codeOfName[nm] = best;
    });
    var sido = Object.create(null), sidoOrder = [], unitSido = [];
    map.units.forEach(function (x) {
      var code = codeOfName[x.sido || x.key.slice(0, 2)];
      unitSido[x.id] = code;
      if (!sido[code]) { sido[code] = []; sidoOrder.push(code); }
      sido[code].push(x.id);
    });
    sidoOrder.sort();
    // 임무 「큰 평야 세 곳」: routes.json plains(지도 레이어의 평야 이름표 7곳)에 속한 고을만
    var plains = (data.routes.plains || []).map(function (p) { return id(p.key); }).filter(function (x) { return x !== undefined; });
    var goodsById = Object.create(null);
    (data.goods || []).forEach(function (x) { goodsById[x.id] = x; });
    // 섬(육지·해협 이웃이 없는 고을): 출발 고을로 고를 수 없음
    var island = new Uint8Array(U);
    for (u = 0; u < U; u++) {
      var nb = map.neighbors(u, { land: true, strait: true });
      var bfs = map.bfs(u, { land: true, strait: true });
      var cnt = 0;
      for (var k = 0; k < U; k++) if (bfs.dist[k] >= 0) cnt++;
      island[u] = cnt < 20 ? 1 : 0; // 본토와 이어지지 않은 작은 덩어리
      void nb;
    }
    // 높은 산 고을(임무): 산 고을 중 평균 고도 상위
    var highs = [];
    for (u = 0; u < U; u++) if (mountain[u]) highs.push(u);
    highs.sort(function (a, b) { return g.elevMean[b] - g.elevMean[a]; });
    var highSet = highs.slice(0, Math.max(12, Math.round(highs.length * 0.5)));
    D = {
      map: map, U: U, cities: cities, byKey: byKey, id: id, graph: g, mountain: mountain, ktx: ktx, ktxLines: ktxLines,
      air: air, ports: ports, sido: sido, sidoOrder: sidoOrder, unitSido: unitSido, plains: plains, goods: data.goods || [], goodsById: goodsById,
      quiz: data.quiz || [], routes: data.routes, text: data.text || {}, island: island, highMountain: highSet,
      cardKeys: Object.keys((data.text && data.text.W4) || {}), FACTORS: FACTORS, STAGE_COST: STAGE_COST,
    };
    return D;
  }

  function newGame(home) {
    var S = {
      v: 1, home: home, day: 1, stepsUsed: 0, stamped: {}, order: [], kEarned: 0, kSpent: 0, stage: 1,
      hist: null, tries: {}, streak: 0, missions: {}, marks: {}, seaTaps: [], popTaps: { hi: [], lo: [] },
      cards: {}, cardsOpen: {}, seals: {}, sealDays: {}, goods: [], concept: { day: 0, n: 0, right: 0, hist: null },
      today: { stamps: 0, k: 0 }, log: [], started: Date.now(), ended: false, endedDay: 0,
    };
    stampUnit(S, home, 0, { home: true });
    S.log = [{ d: 1, t: "출발", u: home }];
    return S;
  }

  function normalize(S) {
    if (!S || S.v !== 1 || typeof S.home !== "number") return null;
    var def = newGameShape();
    for (var k in def) if (S[k] === undefined) S[k] = def[k];
    // 통합 전 저장(시·도 17개): 없어진 시·도 코드(24 광주광역시)의 인장은 지운다(받은 지식은 그대로).
    // 옛 전라남도(36) 인장은 그대로 인정한다.
    if (D && D.sido) for (var c in S.seals) if (!D.sido[c]) { delete S.seals[c]; delete S.sealDays[c]; }
    return S;
  }
  function newGameShape() {
    return { day: 1, stepsUsed: 0, stamped: {}, order: [], kEarned: 0, kSpent: 0, stage: 1, hist: null, tries: {}, streak: 0, missions: {}, marks: {}, seaTaps: [], popTaps: { hi: [], lo: [] }, cards: {}, cardsOpen: {}, seals: {}, sealDays: {}, goods: [], concept: { day: 0, n: 0, right: 0, hist: null }, today: { stamps: 0, k: 0 }, log: [], ended: false, endedDay: 0 };
  }

  function count(S) { return S.order.length; }
  function isStamped(S, u) { return !!S.stamped[u]; }
  function knowledge(S) { return S.kEarned - S.kSpent; }
  function stepsMax(S) {
    var n = count(S);
    var base = Math.min(6, 3 + (n >= 10 ? 1 : 0) + (n >= 40 ? 1 : 0) + (n >= 100 ? 1 : 0));
    return base + (S.stage >= 2 ? 1 : 0);
  }
  function stepsLeft(S) { return Math.max(0, stepsMax(S) - S.stepsUsed); }

  function nbOpts(S) {
    return { land: true, strait: true, far: S.stage >= 4, sea: false, ktx: S.stage >= 5 ? D.ktx : null, air: S.stage >= 6 ? D.air : null, detail: true };
  }
  function baseCost(S, via, b) {
    if (via === "land") return D.mountain[b] ? (S.stage >= 3 ? 1 : 2) : 1;
    if (via === "strait") return 2;
    if (via === "far") return S.stage >= 4 ? 3 : null;
    if (via === "ktx") return S.stage >= 5 ? 1 : null;
    if (via === "air") return S.stage >= 6 ? 2 : null;
    return null;
  }
  /* 시·도 인장의 계속 남는 효과(04_final_review 3-5, 후속 결정 B-5):
   *   인장을 찍은 시·도의 고을에서 "나가는" 길은 발걸음 −1(가장 적게 1).
   * 고른 까닭 — 다른 안이던 "하루 발걸음 +1(최대 3)"은 고을 하나짜리 시·도(서울·대전·세종)가 출발 날 바로 인장이 되어
   *   첫날부터 발걸음이 4~6이 되고, 3-2에서 살리려는 "발걸음을 아껴 쓰는 고민"을 지운다.
   *   이 안은 ① 인장마다 같은 효과(광역시·도 구분 없음) ② 효과가 그 시·도 둘레에만 있어 "다 다닌 지역은 길을 잘 알아
   *   다음 지역으로 나가기 쉽다"는 지리적 의미가 있고 ③ 비용 2·3인 길(산 고을, 해협 나룻배, 먼 뱃길, 하늘길)에서만
   *   차이가 나 크게 기울지 않는다(교통 3단계 뒤에는 산 고을이 이미 1). 한 번에 아끼는 것은 많아야 1. */
  function sealOff(S, a) { return a != null && D.unitSido && S.seals[D.unitSido[a]] ? 1 : 0; }
  function edgeCost(S, via, a, b) {
    var c = baseCost(S, via, b);
    if (c === null) return null;
    return Math.max(1, c - sealOff(S, a));
  }
  /** 도장 찍은 고을에서 한 걸음에 닿는, 아직 도장 없는 고을 → {cost, via, from} */
  function reachable(S) {
    var out = new Map();
    var o = nbOpts(S);
    S.order.forEach(function (a) {
      D.map.neighbors(a, o).forEach(function (n) {
        if (S.stamped[n.id]) return;
        var c = edgeCost(S, n.via, a, n.id);
        if (c === null) return;
        var cur = out.get(n.id);
        if (!cur || c < cur.cost) out.set(n.id, { cost: c, via: n.via, from: a, seal: c < baseCost(S, n.via, n.id) });
      });
    });
    return out;
  }
  /** 섬 등 아직 못 가는 까닭 */
  function blockReason(S, u) {
    if (S.stamped[u]) return null;
    var allOpts = { land: true, strait: true, far: true, ktx: D.ktx, air: D.air, detail: true };
    var viaFar = false, viaKtx = false, viaAir = false, near = false;
    S.order.forEach(function (a) {
      D.map.neighbors(a, allOpts).forEach(function (n) {
        if (n.id !== u) return;
        if (n.via === "far") viaFar = true;
        else if (n.via === "ktx") viaKtx = true;
        else if (n.via === "air") viaAir = true;
        else near = true;
      });
    });
    if (near) return null;
    if (viaFar) return "배로 가는 섬이에요. 교통 4단계(연안 여객선)를 열면 갈 수 있어요.";
    if (viaKtx) return "KTX로 이어진 고을이에요. 교통 5단계(KTX)를 열면 바로 갈 수 있어요.";
    if (viaAir) return "공항으로 이어진 고을이에요. 교통 6단계(하늘길)를 열면 갈 수 있어요.";
    return "아직 길이 이어지지 않았어요. 도장 찍은 고을의 이웃부터 가 보세요.";
  }

  function tr(S, u) { return S.tries[u] || (S.tries[u] = { w: 0, story: false, open: 0, wrongDay: 0, asked: [] }); }
  function needStory(S, u) { var t = S.tries[u]; return !!(t && t.w >= 3 && !t.story); }
  function twoChoice(S, u) { var t = S.tries[u]; return !!(t && t.w >= 3 && t.story); }
  /** 이번 시도에 드는 발걸음. 이미 값을 치르고 문제를 안 푼 상태면 0 */
  function tryCost(S, u) {
    var t = S.tries[u];
    if (t && t.open === S.day) return 0;
    var r = reachable(S).get(u);
    if (!r) return null;
    if (t && t.wrongDay === S.day) return 1;
    return r.cost;
  }
  function beginAttempt(S, u) {
    if (S.stamped[u]) return { ok: false, reason: "이미 도장을 찍은 고을이에요." };
    var c = tryCost(S, u);
    if (c === null) return { ok: false, reason: blockReason(S, u) };
    if (needStory(S, u)) return { ok: false, story: true, reason: "이야기를 먼저 읽어 주세요." };
    if (c > stepsLeft(S)) return { ok: false, steps: true, cost: c, reason: "발걸음이 모자라요(필요 " + c + ", 남은 " + stepsLeft(S) + "). 하루를 마치면 다시 채워져요." };
    var t = tr(S, u);
    if (t.open !== S.day) { S.stepsUsed += c; t.open = S.day; }
    return { ok: true, cost: c };
  }
  /** 이야기 읽음. w = 그때까지 틀린 횟수(3이면 세 번 다 틀려서 꼭 읽어야 했던 것 → 읽기 보너스 없음) */
  function readStory(S, u) { var t = tr(S, u); if (!t.story) t.storyW = t.w; t.story = true; }
  /** 스스로 이야기를 먼저 읽었나(읽기 보너스 대상) */
  function storyBonus(S, u) { var t = S.tries[u]; return !!(t && t.story && typeof t.storyW === "number" && t.storyW < 3); }

  /** 퀴즈 결과 반영 */
  function answer(S, u, correct, qid) {
    var t = tr(S, u);
    t.open = 0;
    if (qid && t.asked.indexOf(qid) < 0) t.asked.push(qid);
    if (!correct) {
      t.w++;
      t.wrongDay = S.day;
      S.streak = 0;
      return { stamped: false, gain: 0, bonus: 0, needStory: needStory(S, u) };
    }
    // 보상(후속 결정 B-4): 처음 시도에 맞히면 2, 틀린 뒤 맞히면 1 — 이야기를 읽었는지와 상관없이.
    // 스스로 이야기를 먼저 읽고 맞히면 읽기 보너스 +1(고을마다 한 번: 도장은 한 번뿐). 세 번 다 틀려 꼭 읽어야 했던 이야기는 보너스 없음.
    // 전에는 이야기를 읽으면 2 → 1로 줄어 "읽지 말고 찍어라"는 신호가 됐다.
    var read = storyBonus(S, u) ? 1 : 0;
    var gain = (t.w === 0 ? 2 : 1) + read;
    S.streak++;
    var bonus = 0;
    if (S.streak >= 3) { bonus = 2; S.streak = 0; }
    var ev = stampUnit(S, u, gain + bonus, {});
    ev.stamped = true; ev.gain = gain; ev.bonus = bonus; ev.read = read;
    return ev;
  }

  /** 도장 찍기: 지식·특산물·인장·탐구 카드·임무 */
  function stampUnit(S, u, gain, o) {
    o = o || {};
    var before = new Set(reachable(S).keys());
    S.stamped[u] = { d: S.day, k: gain || 0 };
    S.order.push(u);
    S.kEarned += gain || 0;
    if (!o.home) { S.today.stamps++; S.today.k += gain || 0; S.log.push({ d: S.day, t: "도장", u: u }); }
    var ev = { unit: u, newGoods: [], newSeals: [], newCards: [], newMissions: [], newlyReachable: [], stepsUp: false };
    var c = D.cities[u];
    (c.goods || []).forEach(function (gid) { if (S.goods.indexOf(gid) < 0) { S.goods.push(gid); ev.newGoods.push(gid); } });
    if (D.cardKeys.indexOf(c.key) >= 0 && !S.cardsOpen[c.key]) { S.cardsOpen[c.key] = S.day; ev.newCards.push(c.key); }
    var code = D.unitSido[u];
    if (!S.seals[code] && D.sido[code].every(function (x) { return S.stamped[x]; })) {
      // 인장에 새기는 기록: 그 시·도에서 첫 도장을 찍은 날부터 마지막 도장까지 걸린 날 수
      var first = S.day;
      D.sido[code].forEach(function (x) { if (S.stamped[x] && S.stamped[x].d < first) first = S.stamped[x].d; });
      S.seals[code] = S.day; S.sealDays[code] = S.day - first + 1; S.kEarned += 5; ev.newSeals.push(code);
      if (!o.home) S.log.push({ d: S.day, t: "인장", c: code, n: S.sealDays[code] });
    }
    var n = count(S);
    if (n === 10 || n === 40 || n === 100) ev.stepsUp = true;
    if (K.has("a1missions")) {
      var openBefore = Object.keys(S.cardsOpen);
      ev.newMissions = K.require("a1missions").evaluate(S, D);
      Object.keys(S.cardsOpen).forEach(function (k) { if (openBefore.indexOf(k) < 0 && ev.newCards.indexOf(k) < 0) ev.newCards.push(k); });
    }
    reachable(S).forEach(function (v, k) { if (!before.has(k)) ev.newlyReachable.push(k); });
    if (n === D.U && !S.ended) { S.ended = true; S.endedDay = S.day; }
    return ev;
  }

  function endDay(S) {
    var sum = { day: S.day, stamps: S.today.stamps, k: S.today.k };
    S.day++;
    S.stepsUsed = 0;
    S.today = { stamps: 0, k: 0 };
    S.log.push({ d: S.day, t: "새날" });
    if (S.log.length > 400) S.log = S.log.slice(-400);
    return sum;
  }

  /* ---- 교통 단계 ---- */
  function stageReq(S, n) {
    if (n <= S.stage) return { ok: false, done: true };
    if (n !== S.stage + 1) return { ok: false, reason: "필요: " + (n - 1) + "단계 먼저" };
    if (n === 2 && count(S) < 8) return { ok: false, reason: "필요: 도장 8곳 (지금 " + count(S) + "곳)" };
    if (n === 4 && !S.missions.m_coast3) return { ok: false, reason: "필요: 임무 「세 바다의 바닷가」 완료" };
    var cost = STAGE_COST[n];
    if (knowledge(S) < cost) return { ok: false, reason: "필요: 지식 " + cost + " (지금 " + knowledge(S) + ")" };
    return { ok: true, cost: cost };
  }
  function unlockStage(S, n) {
    var r = stageReq(S, n);
    if (!r.ok) return r;
    S.kSpent += r.cost;
    S.stage = n;
    S.log.push({ d: S.day, t: "교통", n: n });
    return { ok: true, cost: r.cost };
  }

  /* ---- 탐구 카드 채점(IDS_NOTE 결정) ---- */
  function scoreCard(key, picked) {
    var card = D.text.W4 && D.text.W4[key];
    if (!card) return { score: 0, right: [], wrong: [] };
    var ans = card.answer;
    var right = picked.filter(function (p) { return ans.indexOf(p) >= 0; });
    var wrong = picked.filter(function (p) { return ans.indexOf(p) < 0; });
    var exact = right.length === ans.length && wrong.length === 0;
    return { score: exact ? 2 : right.length > 0 ? 1 : 0, exact: exact, right: right, wrong: wrong, answer: ans };
  }
  function finishCard(S, key, picked) {
    var r = scoreCard(key, picked);
    var prev = S.cards[key];
    var add = prev ? Math.max(0, r.score - prev.score) : r.score; // 다시 풀면 모자란 만큼만
    S.cards[key] = { score: Math.max(r.score, prev ? prev.score : 0), d: S.day, picked: picked.slice() };
    S.kEarned += add;
    r.gain = add;
    return r;
  }

  /* ---- 오늘의 국토 문제(하루 1회) ---- */
  function conceptAvailable(S) { return S.concept.day !== S.day; }
  function conceptDomain(S) { return ["loc", "land", "climate", "pop", "ind", "trans"][(S.day - 1) % 6]; }
  function conceptDone(S, correct) {
    S.concept.day = S.day; S.concept.n++;
    if (correct) { S.concept.right++; S.kEarned += 1; }
  }

  function sidoName(code) {
    var w = D.text.W8 && D.text.W8[code];
    if (w) return w.name;
    var u = D.sido[code] && D.sido[code][0];
    return u !== undefined ? D.map.units[u].sido : code;
  }

  return {
    init: init, newGame: newGame, normalize: normalize, get D() { return D; },
    count: count, isStamped: isStamped, knowledge: knowledge, stepsMax: stepsMax, stepsLeft: stepsLeft,
    reachable: reachable, edgeCost: edgeCost, nbOpts: nbOpts, blockReason: blockReason, tryCost: tryCost,
    beginAttempt: beginAttempt, readStory: readStory, needStory: needStory, twoChoice: twoChoice, answer: answer,
    stampUnit: stampUnit, endDay: endDay, stageReq: stageReq, unlockStage: unlockStage, scoreCard: scoreCard,
    finishCard: finishCard, conceptAvailable: conceptAvailable, conceptDomain: conceptDomain, conceptDone: conceptDone,
    sidoName: sidoName, STAGE_COST: STAGE_COST, FACTORS: FACTORS, storyBonus: storyBonus, baseCost: baseCost, sealOff: sealOff,
  };
});
