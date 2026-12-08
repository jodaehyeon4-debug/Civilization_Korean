/* engine/ux.js — 07 UX 개편 엔진 조회 (07_ux_plan 4.10, ENGINE_API.md 13장)
 *   var UX = K.require("eng.ux")   ← 보통은 정면 묶음 E(apply.js 맨 아래)로 쓴다
 *   UX.nextActions(st, f, {skip:[unitId]})   다음 행동 인장 순서(4.2.2)
 *   UX.buildPreview(st, f, item, at?)        공사 결과 미리 보기(가상으로 넣은 cityYield 차이·걸리는 턴)
 *   UX.incomeGroups(st, f)                   자원 툴팁 3줄 분해
 *   UX.suggest(st, f, kind, n)               추천(tech|build|policy) + why 코드(글 W27 why 키) — 중립 가중치, AI 행동은 안 바뀜
 *   UX.lessonGoal(st, f, id?)                수업 초점 목표 진행(G3, 계산은 victory.lessonProgress)
 *   UX.codex(st, f)                          특산물 도감(G5, 권역·기록은 trade.js)
 *   UX.eventArea(st, id)                     사건이 영향을 주는 고을(P2, 술어는 events.js)
 * 조회는 상태를 바꾸지 않고 난수를 쓰지 않는다(같은 상태 → 같은 답, E.hash 그대로 — buildPreview는 시설을 잠깐 넣었다 finally로 되돌림).
 * 새 행동(unitHold · researchGoal · endAt)과 기록(st.hist · F.gfirst · F.gsets · F.lgoal)은 apply.js·state.js·trade.js·victory.js에 있다(D1).
 */
K.define("eng.ux", function (K) {
  "use strict";
  var RU = K.require("eng.rules");
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }
  var KEYS = ["food", "prod", "gold", "cult", "sci"];

  function atWarWith(st, f) {
    var CB = L("eng.combat"), out = [];
    for (var o = 0; o < st.factions.length; o++) if (o !== f && st.factions[o].alive && CB.atWar(st, f, o)) out.push(o);
    return out;
  }
  function isCombat(u) { return !(RU.UNITS[u.t] || {}).civilian; }
  function nbr(c) { var W = S().W(); return W.land[c].concat(W.strait[c], W.sea[c]); }

  /* ================================================================ nextActions (4.2.2) */
  function nextActions(st, f, opts) {
    opts = opts || {};
    var skip = {}; (opts.skip || []).forEach(function (id) { skip[id] = 1; });
    var F = st.factions[f];
    var end = { turn: st.turn, season: RU.SEASONS[(st.turn - 1) % 4], left: Math.max(0, st.limits.turns - st.turn),
                limit: st.limits.turns, endAt: st.endAt ? st.endAt.turn : null };
    var must = [], soft = [];
    function push(list, kind, items, n) { if (n > 0) list.push({ kind: kind, n: n, items: items || [] }); }
    if (!F || !F.alive || st.phase === "over") return { must: must, soft: soft, end: end };

    // 1 사건 선택지 — 고르기 전에는 다른 행동이 막히므로(choiceFirst) 이것만
    if (st.pendingChoice && st.pendingChoice[f]) {
      push(must, "choice", [{ event: st.pendingChoice[f].id }], 1);
      if (st.phase === "choice" && st.cur === f) return { must: must, soft: soft, end: end };
    }
    var A = L("eng.apply"), TE = L("eng.tech"), CB = L("eng.combat"), TR = L("eng.trade"), CU = L("eng.culture"), W = S().W();
    var inc = L("eng.yields").income(st, f);
    // 2 내게 온 제안
    var props = st.proposals.filter(function (p) { return p.to === f; });
    push(must, "proposal", props.map(function (p) { return { pid: p.id, from: p.from, deal: dealKind(p) }; }), props.length);
    // 3 연구(예약 길이 있으면 그 기술, 없으면 추천 1위)
    if (!F.research && TE.available(st, f).length) {
      var st3 = suggest(st, f, "tech", 1, { inc: inc });
      if (st3.length) push(must, "research", [{ tech: st3[0].id, turns: st3[0].turns }], 1);
    }
    // 4 공사 대기열
    if (!F.queue.length) {
      var sb = suggest(st, f, "build", 1, { inc: inc });
      push(must, "queue", sb.length ? [{ city: sb[0].city, kind: sb[0].kind, id: sb[0].id, mk: sb[0].mk, level: sb[0].level, turns: sb[0].turns }] : [{ city: F.capital }], 1);
    }
    // 5 상인: 목적지 없음 · 이동 남음 · 계속 지키기 아님 · 이번 턴 대기 아님 · 열 수 있는 곳이 있음
    var ms = [];
    st.units.forEach(function (u) {
      if (u.f !== f || u.t !== "merchant" || u.goal != null || u.mv <= 0 || u.hold || skip[u.id]) return;
      var best = TR.routeCandidates(st, f, u.home, u.mk, 1)[0];
      if (!best) return;
      ms.push({ unit: u.id, city: u.at, to: best.to, gold: best.gold });
    });
    push(must, "merchant", ms, ms.length);
    // 6 부대: 전쟁 중일 때만(공격할 곳이 있거나 적 고을·적 부대와 맞닿음)
    var wars = atWarWith(st, f), war = wars.length > 0;
    var mine = st.units.filter(function (u) { return u.f === f && isCombat(u); });
    if (war) {
      var us = [];
      mine.forEach(function (u) {
        if (u.mv <= 0 || u.moved || u.acted || u.hold || skip[u.id]) return;
        var near = -1;
        CB.attackTargets(st, u.id).forEach(function (t) { var o = st.owner[t.city]; if (near < 0 && wars.indexOf(o) >= 0) near = o; });
        if (near < 0) nbr(u.at).forEach(function (c) {
          if (near >= 0) return;
          var o = st.owner[c];
          if (wars.indexOf(o) >= 0) { near = o; return; }
          st.units.forEach(function (x) { if (near < 0 && x.at === c && wars.indexOf(x.f) >= 0 && isCombat(x)) near = x.f; });
        });
        if (near >= 0) us.push({ unit: u.id, city: u.at, near: near });
      });
      push(must, "unit", us, us.length);
    }

    // 선택 일(턴을 막지 않음)
    var left = Math.max(0, A.settleLimit(st, f) - F.settles);
    if (left > 0) {
      var cost = A.settleCost(st, f, false);
      if (F.food >= cost.food && F.gold >= cost.gold && A.settleTargets(st, f).length) push(soft, "settle", [], left);
    }
    if (!F.cultureSettleUsed && F.cult >= CU.cultureSettleCost(st, f) && A.cultureTargets(st, f).length &&
        !(F.kind === "ai" && (RU.DIFFICULTY[F.diff] || {}).aiCultureSettle === false)) push(soft, "culture", [], 1);
    if (F.policies.length < CU.policySlots(st, f) && RU.POLICY.order.some(function (id) { return CU.checkPolicy(st, f, id).ok; })) push(soft, "policy", [], 1);
    if (!F.dailyQuiz) push(soft, "daily", [], 1);
    if (TR.merchantKinds(st, f).length) {
      var merch = st.units.filter(function (u) { return u.f === f && u.t === "merchant"; }).length;
      var qm = F.queue.filter(function (q) { return q.kind === "unit" && q.id === "merchant"; }).length;
      var roomR = TR.capacity(st, f) - TR.activeRoutes(st, f).length - merch - qm;
      if (roomR > 0) push(soft, "route", [], roomR);
    }
    if (!war) {
      var up = mine.filter(function (u) { return u.mv > 0 && !u.moved && !u.acted && !u.hold && !skip[u.id]; });
      push(soft, "unitPeace", up.map(function (u) { return { unit: u.id, city: u.at }; }), up.length);
    }
    return { must: must, soft: soft, end: end };
  }
  // 제안 종류(글 W22 deal 키): trade | ally | truce | swap
  function dealKind(p) {
    var all = (p.give || []).concat(p.get || []);
    function has(k) { return all.some(function (x) { return x && x.k === k; }); }
    return has("ally") ? "ally" : has("trade") ? "trade" : has("truce") ? "truce" : "swap";
  }

  /* ================================================================ buildPreview */
  function itemCostOf(st, f, it) {
    var CU = L("eng.culture"), ch = CU.checkItem(st, f, it);
    if (ch.cost != null) return { ch: ch, cost: ch.cost };
    var o = CU.buildOptions(st, f, it.city).filter(function (x) { return x.kind === it.kind && x.id === it.id && (!it.mk || x.mk === it.mk); })[0];
    return { ch: ch, cost: o ? o.cost : 0 };
  }
  function buildPreview(st, f, item, at) { return preview(st, f, item, at, null); }
  // cx = {prod}: suggest가 여러 번 부를 때 세력 생산을 한 번만 계산
  function preview(st, f, item, at, cx) {
    var F = st.factions[f], Y = L("eng.yields"), TR = L("eng.trade");
    var it = { kind: item.kind, id: item.id, city: item.city }; if (item.mk) it.mk = item.mk;
    var cc = itemCostOf(st, f, it), ch = cc.ch, cost = cc.cost;
    // 이미 대기열에 있으면 그 자리, 아니면 at(없으면 맨 뒤)
    var qi = -1;
    F.queue.forEach(function (q, i) { if (qi < 0 && q.kind === it.kind && q.id === it.id && q.city === it.city && (!it.mk || q.mk === it.mk)) qi = i; });
    var pos = qi >= 0 ? qi : at != null ? Math.max(0, Math.min(F.queue.length, at)) : F.queue.length;
    var rem = 0;
    for (var i = 0; i < pos && i < F.queue.length; i++) rem += Math.max(0, (F.queue[i].cost || 0) - (F.queue[i].prog || 0));
    rem += Math.max(0, cost - (qi >= 0 ? F.queue[qi].prog || 0 : 0));
    var prod = cx && cx.prod != null ? cx.prod : Y.income(st, f).total.prod;
    // 생산은 내 다음 턴 시작부터 대기열 앞에서부터 채워진다(culture.runQueue) → 턴 = ⌈앞 항목 남은 비용 + 이것 ÷ 생산⌉
    var turns = prod > 0 ? Math.max(1, Math.ceil(rem / prod)) : null;

    var delta = { food: 0, prod: 0, gold: 0, cult: 0, sci: 0, happy: 0 }, extra = {};
    var c = it.city;
    if (it.kind === "bld" && st.owner[c] === f && RU.FAC[it.id]) {
      var B = st.bld[c], had = Object.prototype.hasOwnProperty.call(B, it.id), old = B[it.id];
      var D = RU.FAC[it.id];
      virtual(st, f, c, delta, extra, function () { B[it.id] = (old || 0) + 1; }, function () { if (had) B[it.id] = old; else delete B[it.id]; });
      if (D.def) extra.defense = { def: D.def, hp: D.garrisonHp || 0 };
    } else if (it.kind === "wonder" && st.owner[c] === f && RU.WONDERS[it.id] && st.wonders[it.id] == null && !st.wonder[c]) {
      virtual(st, f, c, delta, extra, function () { st.wonder[c] = it.id; st.wonders[it.id] = c; }, function () { st.wonder[c] = null; delete st.wonders[it.id]; });
    } else if (it.kind === "unit" && RU.UNITS[it.id]) {
      var U = RU.UNITS[it.id];
      extra.unit = { atk: U.atk, def: U.def, mv: U.mv };
      if (it.id === "merchant" && st.owner[c] === f) {
        var best = TR.routeCandidates(st, f, c, it.mk || "bobusang", 1)[0];
        if (best) extra.route = { to: best.to, gold: best.gold };
      }
    } else if (it.kind === "project" && it.id === "festival") {
      var P = RU.PROJECTS.festival;
      extra.festival = { cult: P.cult, happy: P.happy, turns: P.turns };
    }
    var buy = null;
    if (!(it.kind === "wonder" || (it.kind === "project" && (it.id === "satellite" || it.id === "expo")))) {
      buy = Math.max(0, cost - (qi >= 0 ? F.queue[qi].prog || 0 : 0)) * RU.ECON.buyGoldPerProd;
      if (it.kind === "unit" && it.id === "merchant") buy = Math.min(buy, Math.round(RU.MERCHANTS[it.mk || "bobusang"].gold * st.limits.costMul));
    }
    return { ok: !!ch.ok || ch.why === "queued", why: ch.ok ? null : ch.why, cost: cost, turns: turns, pos: pos, queued: qi >= 0, delta: delta, extra: extra, buy: buy };
  }
  // 상태를 잠깐 바꿔 고을 산출·민심·무역로 한도 차이를 잰다(언제나 되돌림)
  function virtual(st, f, c, delta, extra, put, undo) {
    var Y = L("eng.yields"), TR = L("eng.trade");
    var y0 = Y.cityYield(st, f, c), h0 = Y.happiness(st, f).value, cap0 = TR.capacity(st, f);
    try {
      put(); TR.invalidate();
      var y1 = Y.cityYield(st, f, c), h1 = Y.happiness(st, f).value, cap1 = TR.capacity(st, f);
      KEYS.forEach(function (k) { delta[k] = y1[k] - y0[k]; });
      delta.happy = h1 - h0;
      if (cap1 !== cap0) extra.routeCap = cap1 - cap0;
    } finally { undo(); TR.invalidate(); }
  }

  /* ================================================================ incomeGroups */
  // 수입 근거 tag → 묶음 g. 글 W27 income.g: city 고을 땅 · bld 시설 · route 무역로 · goods 특산물 · policy 정책 · wonder 유산 · season 계절
  //   event 사건 · bonus 출발 보정(도읍·특성·난이도) · upkeep 부대 유지 · army 부대 먹이 · happy 민심 · floor 0 아래로 안 내려감 · etc 기타(W27 income.other)
  //   + tech 기술 · deal 거래(W27에 아직 없음 — 글 담당에 요청)
  var TAG_G = { base: "city", terr: "city", role: "city", capmin: "bonus", capbonus: "bonus", market: "bld", paddy: "bld", orchard: "bld", port: "bld", mine: "bld",
    factory: "bld", academy: "bld", festival_hall: "bld", barracks: "bld", wall: "bld", good: "goods", goods: "goods", monopoly: "goods",
    policy: "policy", wonder: "wonder", route: "route", routes: "route", season: "season", event: "event", tech: "tech",
    trait: "bonus", difficulty: "bonus", deal: "deal", happy: "happy", floor: "floor" };
  function groupOf(tag) { return TAG_G[tag] || "event"; }
  function pack(sum, total, list, all) {
    var plus = [], minus = [];
    (list || Object.keys(sum).map(function (g) { return { g: g, v: sum[g] }; })).forEach(function (x) { if (x.v > 0) plus.push(x); else if (x.v < 0) minus.push(x); });
    plus.sort(function (a, b) { return b.v - a.v || (a.g < b.g ? -1 : a.g > b.g ? 1 : 0); });
    minus.sort(function (a, b) { return a.v - b.v || (a.g < b.g ? -1 : a.g > b.g ? 1 : 0); });
    function top(l) {
      if (l.length <= 3) return l;
      var rest = l.slice(3).reduce(function (s, x) { return s + x.v; }, 0);
      return l.slice(0, 3).concat([{ g: "etc", v: rest }]);
    }
    return { total: total, plus: all ? plus : top(plus), minus: all ? minus : top(minus) };
  }
  // o.all = 묶음을 4개(3 + 기타)로 줄이지 않음 — [내역 전체] 창이 자원 판과 같은 묶음을 다 보여 줄 때(09 검수 #29, 표시만)
  function incomeGroups(st, f, o) {
    var all = !!(o && o.all);
    var inc = L("eng.yields").income(st, f), out = {};
    var sums = {}; KEYS.forEach(function (k) { sums[k] = {}; });
    function add(k, g, v) { if (!v) return; sums[k][g] = (sums[k][g] || 0) + v; }
    Object.keys(inc.cities).forEach(function (c) { inc.cities[c].items.forEach(function (it) { add(it.k, groupOf(it.tag), it.v); }); });
    inc.items.forEach(function (it) { if (it.tag !== "cities") add(it.k, groupOf(it.tag), it.v); });
    add("food", "army", -(inc.upkeep ? inc.upkeep.food : 0));
    add("gold", "upkeep", -(inc.upkeep ? inc.upkeep.gold : 0));
    KEYS.forEach(function (k) {
      // 0인 묶음(더하고 빼서 0)은 빼고, 합이 total과 같게
      Object.keys(sums[k]).forEach(function (g) { if (!sums[k][g]) delete sums[k][g]; });
      out[k] = pack(sums[k], inc.net[k] != null ? inc.net[k] : inc.total[k], null, all);
    });
    // 민심은 묶음 코드 대신 근거 글(src)을 그대로: {g:"happy", v, src}
    out.happy = pack(null, inc.happy.value, (inc.happy.items || []).map(function (it) { return { g: "happy", v: it.v, src: it.src }; }), all);
    return out;
  }

  /* ================================================================ suggest */
  // 기술 가치(중립 가중치 1.0 — ai.js TECH_VAL 범주 합과 같은 크기)
  var TECH_VAL = { 1: 2, 2: 4, 3: 2, 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 9: 3, 10: 4, 11: 2, 12: 4, 13: 4, 14: 4, 15: 4, 16: 3, 17: 4, 18: 5, 19: 4, 20: 5, 21: 3, 22: 4, 23: 6, 24: 6 };
  var POLICY_VAL = { hyangyak: 4, silhak: 4, market_day: 3, military_reform: 4, open_port: 3, industrial_park: 3, heritage: 4, research_support: 3, balanced_dev: 4, mudflat_care: 2 };
  // 수업 초점 목표(G3)에 도움이 되는 기술·시설(추천 가산 + why "goal")
  var GOAL_TECH = { exchange: [4, 6, 7, 8, 12], terrain: [1, 6, 9], industry: [2, 6, 8, 9, 11, 13, 15, 17, 20, 21] };
  var GOAL_BLD = { exchange: ["market", "port"], terrain: ["paddy", "mine", "port"], industry: ["mine", "factory"] };

  function landCounts(st, f) {
    var W = S().W(), cs = S().citiesOf(st, f), o = { plain: 0, mountain: 0, coast: 0, border: 0 };
    var wars = atWarWith(st, f);
    cs.forEach(function (c) {
      var C = W.city[c];
      if ((C.terr.p || 0) >= 0.4) o.plain++;
      if (C.mount >= 0.4) o.mountain++;
      if (C.coast) o.coast++;
      if (wars.length && nbr(c).some(function (x) { return wars.indexOf(st.owner[x]) >= 0; })) o.border++;
    });
    return o;
  }

  /* techTurns(st, f, id, {boost?, sci?}) → 그 기술을 마치는 데 걸리는 턴(표시용, 09 검수 #33)
   *   연구 중이 아닌 기술은 연구를 시작할 때 쌓아 둔 과학(F.sciBank)이 한꺼번에 들어가므로(tech.js addScience) 그만큼 뺀다.
   *   boost = 퀴즈를 맞혀 비용의 BOOST.share만큼 앞당긴 경우. 매 턴 과학이 0 이하면 null. 인장 판·탭 판·기술 판이 모두 이것을 쓴다. */
  function techTurns(st, f, id, o) {
    o = o || {};
    var F = st.factions[f], TE = L("eng.tech");
    if (!F || F.techs[id]) return null;
    var sci = o.sci != null ? o.sci : L("eng.yields").income(st, f).total.sci;
    if (!(sci > 0)) return null;
    var cost = TE.cost(st, f, id), prog = (F.prog[id] || 0) + (F.research === id ? 0 : (F.sciBank || 0));
    if (o.boost) prog += Math.round(cost * ((RU.BOOST || {}).share || 0.4));
    return Math.max(1, Math.ceil(Math.max(0, cost - prog) / sci));
  }

  /* suggest(st, f, kind, n=2) → 추천 목록(점수 큰 순, 결정적)
   *   tech  : [{id, turns, plan?, why:[…]}]
   *   build : [{kind:"bld"|"unit", id, city, mk?, level?, turns, why:[…]}]
   *   policy: [{id, why:[…]}]
   * why = [{code, n?, city?, p?}] — code는 글 W27 why 키: settleUp capFull coastN plainN mountainN goal soon boost defense happyLow */
  function suggest(st, f, kind, n, cx) {
    n = n == null ? 2 : n;
    var F = st.factions[f], W = S().W(), out = [], goal = st.lessonGoal || null;
    if (!F || !F.alive) return [];
    var inc = (cx && cx.inc) || L("eng.yields").income(st, f), TR = L("eng.trade"), CU = L("eng.culture");
    var lc = landCounts(st, f), war = atWarWith(st, f).length > 0;
    var cap = TR.capacity(st, f), routesN = TR.activeRoutes(st, f).length, capFull = routesN >= cap;
    if (kind === "tech") {
      var TE = L("eng.tech"), sci = Math.max(1, inc.total.sci), plan = F.rplan || [];
      var settleable = L("eng.apply").settleTargets(st, f).length > 0;
      TE.available(st, f).forEach(function (t) {
        var c = TE.cost(st, f, t), turns = Math.max(1, Math.ceil(Math.max(0, c - (F.prog[t] || 0)) / sci));
        // 보여 주는 턴은 기술 판·탭 판과 같은 techTurns(쌓아 둔 과학 포함, 09 검수 #33). 순위 점수(v / turns)는 예전 값 그대로
        var shown = techTurns(st, f, t, { sci: inc.total.sci }) || turns;
        var v = TECH_VAL[t] + 0.5, why = [], inPlan = plan.indexOf(t) >= 0;
        if (goal && GOAL_TECH[goal] && GOAL_TECH[goal].indexOf(t) >= 0) { v *= 1.5; why.push({ code: "goal" }); }
        if ((t === 2 || t === 13) && settleable) { v += 2; why.push({ code: "settleUp" }); }
        if (t === 1) { var pn = S().citiesOf(st, f).filter(function (x) { return (W.city[x].terr.p || 0) >= 0.4 && !st.bld[x].paddy; }).length; if (pn) { v += Math.min(3, pn * 0.5); why.push({ code: "plainN", n: pn }); } }
        if (t === 6 && lc.coast) { v += Math.min(3, lc.coast * 0.5); why.push({ code: "coastN", n: lc.coast }); }
        if (t === 9) { var mn = S().citiesOf(st, f).filter(function (x) { return st.bld[x].mine || W.city[x].mount >= 0.4; }).length; if (mn) { v += Math.min(3, mn * 0.5); why.push({ code: "mountainN", n: mn }); } }
        if (t === 12 && capFull) { v += 3; why.push({ code: "capFull", n: cap }); }
        if (t === 5 && war && lc.border) { v += 4; why.push({ code: "defense", n: lc.border }); }
        if (RU.TECHS[t].era === F.era) v *= 1.15;
        if (inPlan) v *= 3;
        why.push({ code: "soon", n: shown });
        if (F.boost[t] == null) why.push({ code: "boost" });
        var o = { id: t, turns: shown, v: v / turns, why: why };
        if (inPlan) o.plan = true;
        out.push(o);
      });
    } else if (kind === "build") {
      var RV = RU.AI.resValue, hv = inc.happy.value, merchantOk = TR.merchantKinds(st, f).length > 0;
      var px = { prod: inc.total.prod };
      S().citiesOf(st, f).forEach(function (c) {
        RU.FAC_ORDER.forEach(function (id) {
          var it = { kind: "bld", id: id, city: c }, ch = CU.checkItem(st, f, it);
          if (!ch.ok) return;
          var pv = preview(st, f, it, null, px), C = W.city[c], why = [], d = pv.delta;
          var v = d.food * RV.food + d.prod * RV.prod + d.gold * RV.gold + d.cult * RV.cult + d.sci * RV.sci + d.happy * (hv < 1 ? 3 : 1);
          if (pv.extra.routeCap) { v += pv.extra.routeCap * (merchantOk ? 3 : 1); if (capFull) { v += 3; why.push({ code: "capFull", n: cap }); } }
          if (goal && GOAL_BLD[goal] && GOAL_BLD[goal].indexOf(id) >= 0) { v += 2; why.push({ code: "goal" }); }
          if (id === "paddy") why.push({ code: "plainN", n: lc.plain, city: c, p: Math.round((C.terr.p || 0) * 100) });
          if (id === "mine") why.push({ code: "mountainN", n: lc.mountain, city: c, p: Math.round((C.mount || 0) * 100) });
          if (id === "port" && (ch.level || 1) === 1) why.push({ code: "coastN", n: lc.coast, city: c });
          if (id === "festival_hall" && hv < 1) { why.push({ code: "happyLow" }); v += 3; }
          if (id === "wall") {
            var front = war && nbr(c).some(function (x) { return atWarWith(st, f).indexOf(st.owner[x]) >= 0; });
            if (front) { why.push({ code: "defense", n: lc.border }); v += 6; } else v = 0.1;
          }
          if (id === "barracks") v = war ? 1 : 0;
          if (pv.turns != null && pv.turns <= 3) why.push({ code: "soon", n: pv.turns });
          if (v <= 0.5) return;   // 지금은 얻는 것이 거의 없음(평화 때 병영·성곽 등) — 추천하지 않음
          out.push({ kind: "bld", id: id, city: c, level: ch.level || 1, turns: pv.turns, v: v / Math.max(1, pv.cost) * 20, why: why });
        });
      });
      // 상인: 무역로 자리가 남았는데 상인이 모자랄 때 — 지금 낼 수 있는 가장 좋은 무역로의 출발 고을에서
      if (merchantOk) {
        var merch = st.units.filter(function (u) { return u.f === f && u.t === "merchant"; }).length;
        var qm = F.queue.filter(function (q) { return q.kind === "unit" && q.id === "merchant"; }).length;
        if (cap - routesN - merch - qm > 0) {
          var br = TR.bestRoutes(st, f, 1)[0];
          if (br) {
            var mit = { kind: "unit", id: "merchant", mk: br.merchant, city: br.home };
            if (CU.checkItem(st, f, mit).ok) {
              var mp = preview(st, f, mit, null, px), mwhy = [];
              if (mp.turns != null && mp.turns <= 3) mwhy.push({ code: "soon", n: mp.turns });
              if (goal === "exchange") { mwhy.unshift({ code: "goal" }); }
              out.push({ kind: "unit", id: "merchant", mk: br.merchant, city: br.home, turns: mp.turns,
                         v: (br.gold + br.newGoods.length + (goal === "exchange" ? 2 : 0)) / Math.max(1, mp.cost) * 20, why: mwhy });
            }
          }
        }
      }
    } else if (kind === "policy") {
      var hv2 = inc.happy.value, cs = S().citiesOf(st, f);
      var cnt = function (pred) { return cs.filter(pred).length; };
      RU.POLICY.order.forEach(function (id, i) {
        if (!CU.checkPolicy(st, f, id).ok) return;
        var why = [], v = POLICY_VAL[id] - i * 0.01;
        if (id === "hyangyak" && hv2 < 2) { why.push({ code: "happyLow" }); v += 5; }
        if (id === "silhak") v += inc.total.sci * 0.1;
        if (id === "market_day") v += cnt(function (c) { return st.bld[c].market; }) * 0.8;
        if (id === "industrial_park") v += cnt(function (c) { return st.bld[c].factory; }) * 1.5;
        if (id === "research_support") v += cnt(function (c) { return st.bld[c].academy === 3; }) * 1.5;
        if (id === "heritage") v += L("eng.culture").wondersOf(st, f) * 1.5;
        if (id === "balanced_dev") v += Math.min(4, cnt(function (c) { return W.city[c].pop <= RU.POLICY.list.balanced_dev.smallPop; }) * 0.2);
        if (id === "mudflat_care") { v += Math.min(3, cnt(function (c) { return W.city[c].ind["어업·양식"] || W.city[c].ind["염전·갯벌"]; }) * 0.3); if (lc.coast) why.push({ code: "coastN", n: lc.coast }); }
        if (id === "open_port") v += TR.activeRoutes(st, f).filter(function (r) { return r.foreign; }).length;
        if (id === "military_reform") { if (war) { v += 3; why.push({ code: "defense", n: lc.border }); } else v -= 2; }
        if (goal === "exchange" && (id === "market_day" || id === "open_port")) { v += 1; why.unshift({ code: "goal" }); }
        if (goal === "industry" && id === "industrial_park") { v += 1; why.unshift({ code: "goal" }); }
        if (goal === "terrain" && id === "mudflat_care") { v += 1; why.unshift({ code: "goal" }); }
        out.push({ id: id, v: v, why: why });
      });
    } else return [];
    out.sort(function (a, b) {
      return b.v - a.v || (a.city || 0) - (b.city || 0) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
    });
    return out.slice(0, n).map(function (x) {
      var o = { id: x.id, why: x.why };
      if (x.kind) o.kind = x.kind;
      if (x.city != null) o.city = x.city;
      if (x.mk) o.mk = x.mk;
      if (x.level) o.level = x.level;
      if (x.turns !== undefined) o.turns = x.turns;
      if (x.plan) o.plan = true;
      return o;
    });
  }

  /* ================================================================ 수업 목표(G3)·특산물 도감(G5) */
  var GOALS = Object.keys(RU.LESSON_GOALS || {});
  function lessonGoal(st, f, id) {
    id = id || st.lessonGoal;
    if (GOALS.indexOf(id) < 0) return null;
    return L("eng.victory").lessonProgress(st, f, id);
  }

  /* 특산물 도감(G5). 권역 세트는 "그 권역 고을에서 얻은 것만"(사용자 결정 (다) 2026-12-08, trade.js 권역 출처).
   * goods[] = {g, have(어디서든 가짐), inRegion(지금 이 권역 고을에서 얻는 중), src?(이 권역 안 출처 고을),
   *            got?(F.greg — 이 권역 고을에서 처음 얻은 [turn, how, from, to, src]), first?(F.gfirst — 어디서든 처음 [turn, how, from, to])}
   * have(권역) = inRegion 수. */
  function codex(st, f) {
    var TR = L("eng.trade"), GS = RU.GOODS_SET, have = TR.goodsOf(st, f), F = st.factions[f], first = F.gfirst || {}, sets = F.gsets || {};
    // 옛 저장(F.greg 없음, 다음 특산물 행동 때 trade.trackGoods가 채움): 같은 방법으로 되살린 기록을 읽기만 한다(상태는 안 바꿈)
    var greg = F.greg || (F.gfirst ? TR.migrateRegions(st, f) : {}), sup = TR.supplyOf(st, f);
    var all = S().W().goodsIds;
    var regions = GS.order.map(function (rid) {
      var rs = TR.regionSupply(st, f, rid, sup), rg = greg[rid] || {};
      var gs = TR.regionGoods(rid).map(function (g) {
        var o = { g: g, have: !!have[g], inRegion: rs[g] != null };
        if (rs[g] != null) {   // 지금 이 권역에서 대는 고을 — 처음 기록한 고을이 아직 대고 있으면 그 고을
          var T0 = rg[g] && rg[g][4];
          o.src = (sup[g] || []).some(function (x) { return x.c === T0; }) ? T0 : rs[g];
        }
        if (rg[g]) o.got = rg[g].slice();
        if (first[g]) o.first = first[g].slice();
        return o;
      });
      var n = gs.filter(function (x) { return x.inRegion; }).length, need = TR.regionNeed(rid);
      var stamped = sets[rid] != null && (!!F.greg || Object.keys(rg).concat(Object.keys(rs)).filter(function (g, i, a) { return a.indexOf(g) === i; }).length >= need);
      var o = { id: rid, name: GS.regions[rid].name, goods: gs, have: n, need: need, done: stamped || n >= need };
      if (stamped) o.turn = sets[rid];
      return o;
    });
    return { regions: regions, total: { have: all.filter(function (g) { return have[g]; }).length, all: all.length }, cult: GS.cult };
  }

  /* ================================================================ eventArea (P2) */
  // 사건 카드 id → 그 사건 효과 술어(events.js PRED)에 맞는 고을 번호(오름차순). 세력과 무관한 면제(논)는 뺌.
  // 새 도시(ev_new_town)는 이번 사건 라운드에 그렇게 얻은 고을. 고을 효과가 없는 사건(민심·엽전만)은 [].
  function eventArea(st, id) {
    var EV = L("eng.events"), W = S().W(), pairs = [];
    function scan(list) { (list || []).forEach(function (m) { if (m.pred) pairs.push([m.pred, m.exempt || null]); }); }
    scan(EV.PLAIN && EV.PLAIN[id]);
    (EV.CHOICES && EV.CHOICES[id] || []).forEach(function (o) { scan(o.mods); });
    if (EV.AFFECT && EV.AFFECT[id]) pairs.push([EV.AFFECT[id], null]);
    if (EV.AREA && EV.AREA[id]) pairs.push([EV.AREA[id], null]);
    var out = [];
    if (id === "ev_new_town") {
      var t0 = st.event && st.event.id === id ? st.event.turn : null;
      (st.log || []).forEach(function (e) { if (e.t === "cityGained" && e.how === "newTown" && (t0 == null || e.turn === t0) && out.indexOf(e.city) < 0) out.push(e.city); });
      return out.sort(function (a, b) { return a - b; });
    }
    pairs = pairs.filter(function (p) { return EV.PRED && EV.PRED[p[0]]; });
    if (!pairs.length) return [];
    for (var c = 0; c < W.n; c++) {
      var C = W.city[c];
      if (pairs.some(function (p) { return EV.PRED[p[0]](C, st) && !(p[1] === "paddy" && EV.EXEMPT && EV.EXEMPT.paddy(C, st)); })) out.push(c);
    }
    return out;
  }

  /** 옛 이름 호환(D0): 새 행동은 apply.js H에 있으므로 아무것도 붙이지 않는다 */
  function install(handlers) { return handlers; }

  return { nextActions: nextActions, buildPreview: buildPreview, incomeGroups: incomeGroups, suggest: suggest, techTurns: techTurns,
           lessonGoal: lessonGoal, codex: codex, eventArea: eventArea, GOALS: GOALS,
           regionOfCity: function (c) { return L("eng.trade").regionOfCity(c); }, install: install };
});
