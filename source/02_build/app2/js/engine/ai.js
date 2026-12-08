/* engine/ai.js — AI 4성격(과학·무역·공격·문화) × 3난이도, 한 턴 9단계 결정 (01_plan 4.16)
 *   var AI = K.require("eng.ai")   (UI는 K.require("engine").ai 로)
 *   AI.runTurn(st, {maxActions})  → {state, events, actions, ms}
 *        st.cur 좌석이 AI일 때 그 좌석의 한 턴을 끝까지(endTurn 포함) 둔다. 원본 st는 그대로(복제본에서 진행).
 *        연출은 actions(차례대로 apply하면 같은 결과)나 events로 재생한다.
 *   AI.planTurn(st) → actions (runTurn의 actions만)
 * 결정적: 난수는 상태 안 rng만(퀴즈 확률 처리 = 엔진의 auto 퀴즈). 같은 상태 → 같은 행동.
 * 단계: 1 상황 읽기 → 2 연구(+부스트·오늘의 탐구) → 3 문화 개척·정책 → 4 개척 → 5 공사 대기열 → 6 상인 → 7 군사 → 8 외교 → 9 턴 종료
 */
K.define("eng.ai", function (K) {
  "use strict";
  var RU = K.require("eng.rules");
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }
  function now() { return (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now(); }

  // 기술 가치(범주별) — 성격 가중치와 곱한다
  var TECH_VAL = {
    1: { expand: 2 }, 2: { expand: 2, military: 2 }, 3: { defense: 1, science: 1 }, 4: { trade: 4 }, 5: { defense: 3, military: 1 },
    6: { trade: 1, expand: 2, military: 1 }, 7: { trade: 4 }, 8: { trade: 2, military: 2 }, 9: { military: 1, expand: 2 }, 10: { science: 4 },
    11: { expand: 2 }, 12: { trade: 4 }, 13: { trade: 2, expand: 2 }, 14: { military: 4 }, 15: { expand: 3, military: 1 }, 16: { expand: 3 },
    17: { trade: 4 }, 18: { science: 5 }, 19: { science: 4 }, 20: { trade: 3, military: 2 }, 21: { trade: 3 }, 22: { science: 4 },
    23: { culture: 6 }, 24: { science: 6 }
  };
  var GOAL_PATH = {
    science: [3, 10, 18, 22, 5, 9, 6, 7, 15, 19, 24],
    economy: [4, 12, 6, 7, 17, 8, 13, 20, 21],
    culture: [4, 12, 10, 23, 3, 1],
    conquest: [2, 5, 9, 14, 8, 13, 20]
  };
  var POLICY_VAL = {
    hyangyak: { culture: 2, expand: 2 }, silhak: { science: 4 }, market_day: { trade: 3 }, military_reform: { military: 4 },
    open_port: { trade: 3 }, industrial_park: { expand: 2, military: 1 }, heritage: { culture: 4 }, research_support: { science: 3 },
    balanced_dev: { expand: 3, culture: 1 }, mudflat_care: { expand: 1, culture: 1 }
  };

  // 기술 t를 얻는 데 필요한 선행 기술 전부(자기 포함)
  function closure(t, acc) { acc = acc || {}; if (acc[t]) return acc; acc[t] = 1; RU.TECHS[t].pre.forEach(function (p) { closure(p, acc); }); return acc; }
  var SCI_NEED = closure(24);
  var WAR_NEED = closure(14);

  function wOf(F) { return RU.AI.weights[F.persona] || RU.AI.weights.trade; }
  function resW(w) { var V = RU.AI.resValue; return { food: w.expand * V.food, prod: (w.expand + w.military) / 2 * V.prod, gold: w.trade * V.gold, cult: w.culture * V.cult, sci: w.science * V.sci }; }
  function dot(vals, w) { var s = 0; for (var k in vals) s += (w[k] || 0) * vals[k]; return s; }

  /* ---------- 위협 ---------- */
  function threatMap(st, f) {
    var W = S().W(), CB = L("eng.combat"), out = {};
    var enemyUnits = st.units.filter(function (u) { return u.f !== f && !RU.UNITS[u.t].civilian && CB.atWar(st, u.f, f); });
    S().citiesOf(st, f).forEach(function (c) {
      var t = 0;
      enemyUnits.forEach(function (u) { if (u.at === c || W.land[c].indexOf(u.at) >= 0 || W.sea[c].indexOf(u.at) >= 0) t += CB.eff(CB.unitStr(st, u, "atk"), u.hp); });
      if (!t) return;
      var d = CB.eff(CB.garrisonStr(st, c), st.ghp[c], CB.garrisonMax(st, c));
      st.units.forEach(function (u) { if (u.f === f && u.at === c && !RU.UNITS[u.t].civilian) d += CB.eff(CB.unitStr(st, u, "def"), u.hp); });
      out[c] = t - d;
    });
    return out;
  }

  /* ---------- 고을 점수(개척 후보) ---------- */
  function cityScore(st, f, c, w, have) {
    var W = S().W(), C = W.city[c];
    var s = dot(C.y, resW(w));
    C.goods.forEach(function (g) {
      if (have[g]) return;
      var gd = W.goods[g]; if (!gd) return;
      s += gd.grade === "사치" ? RU.AI.luxScore : gd.grade === "전략" ? RU.AI.stratScore : RU.AI.goodScore;
    });
    for (var wid in W.wonderCities) if (st.wonders[wid] == null && W.wonderCities[wid].indexOf(c) >= 0) { s += w.culture * RU.AI.wonderScore; break; }
    if (C.coast) s += 1;
    if (C.dataPort) s += w.trade * 1.5;
    // 남의 국경과 맞닿으면 조금 감점
    var near = W.land[c].filter(function (x) { return st.owner[x] >= 0 && st.owner[x] !== f; }).length;
    s -= near * w.defense * 0.5;
    return s;
  }

  /* ---------- 공사 후보 점수 ---------- */
  function facValue(st, f, it, w, ctx) {
    var W = S().W(), C = W.city[it.city], F = st.factions[f], D = RU.FAC[it.id], lv = (st.bld[it.city][it.id] || 0) + 1;
    var rw = resW(w), v = 0;
    var y = D.yields[lv - 1] || {};
    var prevY = lv > 1 ? D.yields[lv - 2] : {};
    for (var k in y) v += (y[k] - (prevY[k] || 0)) * rw[k];
    if (it.id === "market" && F.policies.indexOf("market_day") >= 0) v += rw.gold;
    if (D.cap && lv === 1) v += ctx.merchants ? w.trade * 3 : w.trade;
    if (it.id === "academy" && lv === 3 && C.ind["연구"]) v += 2 * rw.sci;
    if (it.id === "factory") v += 1 * rw.prod;
    if (it.id === "festival_hall") v += 1.5;
    if (it.id === "barracks") v = (ctx.atWar ? 3 : 0.5) * w.military;
    if (it.id === "wall") v = (ctx.threat[it.city] != null ? 6 : ctx.border[it.city] ? 1.5 : 0.2) * w.defense + (it.city === F.capital ? 1 : 0);
    if (it.id === "wall" && ctx.front && ctx.front[it.city]) v = Math.max(v, ctx.wallV * w.defense);   // [GRAND] 전시 체제: 전선 성곽
    if (it.id === "port" && lv === 1) v += 0.5 * w.military;
    return v;
  }

  function act(s, a, out) {
    var r = L("eng.apply").applyMut(s, a);
    if (r.ok) { out.actions.push(a); Array.prototype.push.apply(out.events, r.events); }
    return r;
  }

  /* 다음 걸음: target까지 그래프 거리(통과 가능한 곳만)를 재고, 이번 턴 갈 수 있는 곳 중 가장 가까운 곳 */
  function stepToward(s, u, target, out) {
    var CB = L("eng.combat"), W = S().W();
    if (u.at === target) return false;
    var dist = S().bfs(target, function (a) {
      var nb = W.land[a].concat(W.strait[a]);
      if (u.t === "navy" || (u.t === "merchant" && u.tier >= 2)) nb = nb.concat(W.sea[a]);
      if (u.t === "navy") nb = W.sea[a].concat(W.far[a]);
      return nb.filter(function (b) { return b === u.at || CB.canStand(s, u, b, true); });
    }, 40);
    var here = dist[u.at];
    var R = CB.reachable(s, u.id), best = -1, bd = here < 0 ? 1e9 : here, bl = -1;
    for (var c in R) {
      c = +c; var d = dist[c];
      if (d < 0) continue;
      if (d < bd || (d === bd && R[c] > bl)) { bd = d; best = c; bl = R[c]; }
    }
    if (best < 0) return false;
    return act(s, { type: "move", f: u.f, unit: u.id, to: best }, out).ok;
  }

  /* 원정 계획(공격형): 가장 약한 이웃 세력의 도읍 T를 정하고, T까지 가는 길에서 내 땅과 맞닿은 다음 목표 N과 집결 고을을 고른다.
   * 상태에 따로 적지 않고 매 턴 다시 계산(결정적). */
  function campaign(s, f, wars, w) {
    var W = S().W(), CB = L("eng.combat"), DI = L("eng.diplomacy"), C = RU.AI.campaign;
    var F = s.factions[f], all = S().citiesOf(s, f);
    if (!all.length) return null;
    // 군대가 실제로 걸어갈 수 있는 내 땅(도읍과 이어진 덩어리)만 집결지로 쓴다
    var nbOwn = function (a) { return W.land[a].concat(F.techs[6] ? W.strait[a] : []).filter(function (b) { return s.owner[b] === f; }); };
    var dCap = S().bfs(F.capital, nbOwn, 60);
    var mine = all.filter(function (c) { return dCap[c] >= 0; });
    var cand = wars.slice();
    var GAd = ((RU.MODES[s.mode] || {}).ai || {}).deterAlly || 0;
    if (!cand.length) {
      if (w.goal !== "conquest") return null;
      s.factions.forEach(function (O, o) {
        if (o === f || !O.alive) return;
        var r = S().rel(s, f, o);
        if (r.contact && !r.ally && r.st !== "truce") cand.push(o);
      });
      // 쉬움: 사람 좌석은 원정 대상에서 뺀다(사람이 먼저 걸어 온 전쟁은 wars에 들어 있어 그대로 응전)
      if ((RU.DIFFICULTY[F.diff] || {}).spareHuman) cand = cand.filter(function (o) { return s.factions[o].kind === "ai"; });
    }
    var nb = function (a) { return F.techs[6] ? W.land[a].concat(W.strait[a]) : W.land[a]; };
    var best = null;
    cand.forEach(function (o) {
      var O = s.factions[o];
      var T = s.owner[O.firstCapital] === o ? O.firstCapital : O.capital;
      if (s.owner[T] !== o) return;
      var D = S().bfs(T, nb, 40);
      var md = 1e9; mine.forEach(function (c) { if (D[c] >= 0 && D[c] < md) md = D[c]; });
      if (md > (wars.indexOf(o) >= 0 ? 40 : C.maxCapDist)) return;
      var pw = CB.power(s, o) + md * 2;
      // [GRAND] 억지력: 상대의 동맹(나와 아직 싸우지 않는)도 함께 맞설 힘으로 센다 — 동맹이 있는 세력은 덜 노린다
      if (GAd) s.factions.forEach(function (A2, a2) { if (a2 !== f && a2 !== o && A2.alive && S().rel(s, o, a2).ally && S().rel(s, f, a2).st !== "war") pw += CB.power(s, a2) * GAd; });
      if (!best || pw < best.pw || (pw === best.pw && o < best.o)) best = { o: o, T: T, D: D, md: md, pw: pw };
    });
    if (!best) return null;
    // 다음 목표: 내 고을과 맞닿고 T에 더 가까운 고을(전쟁 상대 또는 중립)
    var atWarO = wars.indexOf(best.o) >= 0, N = -1, nd = 1e9;
    var seen = {};
    mine.forEach(function (c) {
      nb(c).forEach(function (x) {
        if (seen[x] || s.owner[x] === f) return; seen[x] = 1;
        var ox = s.owner[x];
        if (ox >= 0 && !(atWarO && ox === best.o) && wars.indexOf(ox) < 0) return;
        if (ox < 0 && (RU.DIFFICULTY[F.diff] || {}).aiNeutralAttack === false) return;
        var d = best.D[x]; if (d < 0) return;
        var byLand = W.land[c].indexOf(x) >= 0 ? 0 : 50;   // 육지로 맞닿은 고을 먼저(섬은 뒤로)
        var key = d * 100 + byLand + s.ghp[x];
        if (key < nd) { nd = key; N = x; }
      });
    });
    best.N = N;
    best.stage = N >= 0 ? mine.filter(function (c) { return nb(c).indexOf(N) >= 0; }) : [];
    if (!best.stage.length) {
      var md2 = 1e9; mine.forEach(function (c) { if (best.D[c] >= 0 && best.D[c] < md2) md2 = best.D[c]; });
      best.stage = mine.filter(function (c) { return best.D[c] === md2; });
    }
    return best;
  }

  /* [GRAND 2026-12-08] 판 모드별 AI 행동(RU.MODES[mode].ai — 지금은 큰 판만). 없으면 null → 아래 분기가 모두 꺼져 다른 모드는 그대로.
   *   footing  : 전시 체제 — 나보다 센 상대와 싸우거나 최근 고을을 잃으면 성곽 기술·전선 성곽·수비대를 먼저, 모아 둔 엽전으로 사들임
   *   X        : 크게 앞선 세력(DI.runaway) — 다른 AI는 견제(동맹·군비·함께 참전), 그 세력과 싸우는 약자는 노리지 않음
   *   front    : 전쟁 상대 고을과 맞닿은 내 고을 */
  function grandRead(s, f, wars, GA) {
    var CB = L("eng.combat"), DI = L("eng.diplomacy"), W = S().W(), F = s.factions[f];
    var g = { X: DI.runaway(s), myPow: CB.power(s, f), footing: false, front: {}, coal: false, enemies: [], xPow: 0, coalPow: 0 };
    if (GA.defend && wars.length) {
      var D = GA.defend, ep = 0;
      wars.forEach(function (o) { ep = Math.max(ep, CB.power(s, o)); });
      var lost = (F.lostTurns || []).filter(function (t) { return s.turn - t <= D.lostTurns; }).length;
      g.footing = ep > g.myPow * D.ratio || lost > 0;
      S().citiesOf(s, f).forEach(function (c) {
        if (W.land[c].concat(W.strait[c]).some(function (x) { var o = s.owner[x]; return o >= 0 && wars.indexOf(o) >= 0; })) g.front[c] = 1;
      });
    }
    if (GA.coalition && g.X >= 0 && g.X !== f) {
      g.coal = true;
      g.xPow = CB.power(s, g.X);
      s.factions.forEach(function (O, o) { if (o !== f && o !== g.X && O.alive && S().rel(s, o, g.X).st === "war") g.enemies.push(o); });
      g.coalPow = g.myPow;
      g.enemies.forEach(function (o) { g.coalPow += CB.power(s, o); });
    }
    return g;
  }

  /* 전시·견제 동원: 대기열에 넣고 곧바로 사들임(엽전 reserve는 남김). 성공하면 true */
  function buyNow(s, f, it, reserve, out) {
    var CU = L("eng.culture"), F = s.factions[f];
    var ch = CU.checkItem(s, f, it);
    if (!ch.ok || F.gold < ch.cost * RU.ECON.buyGoldPerProd + reserve) return false;
    if (!act(s, { type: "queueAdd", f: f, item: it }, out).ok) return false;
    var idx = F.queue.length - 1;
    if (act(s, { type: "buy", f: f, idx: idx }, out).ok) return true;
    act(s, { type: "queueRemove", f: f, idx: idx }, out);   // 자리가 없어 못 샀으면 되돌림
    return false;
  }

  function planTurnInto(s, out, opts) {
    var f = s.cur, F = s.factions[f], W = S().W(), w = wOf(F), CB = L("eng.combat"), TR = L("eng.trade"),
        TE = L("eng.tech"), CU = L("eng.culture"), DI = L("eng.diplomacy"), AP = L("eng.apply"), M = RU.MODES[s.mode];
    var diff = RU.DIFFICULTY[F.diff] || RU.DIFFICULTY.normal;
    if (s.phase === "choice") act(s, { type: "eventChoice", f: f, choice: 1 }, out);
    if (s.phase !== "play") return;

    // 1 상황 읽기
    var threat = threatMap(s, f);
    var wars = [];
    s.factions.forEach(function (O, o) { if (o !== f && O.alive && S().rel(s, f, o).st === "war") wars.push(o); });
    var border = {};
    S().citiesOf(s, f).forEach(function (c) { if (W.land[c].some(function (x) { return s.owner[x] !== f; })) border[c] = 1; });
    var camp = (w.goal === "conquest" && s.turn >= diff.firstWar - 4 && !M.aiPeaceUntil) || (w.goal === "conquest" && M.aiPeaceUntil && s.turn > M.aiPeaceUntil - 3)
      ? campaign(s, f, wars, w) : null;
    var GA = M.ai || null;                          // [GRAND] 판 모드별 AI 행동(큰 판만)
    var gx = GA ? grandRead(s, f, wars, GA) : null;

    // 2 연구
    if (!F.research) {
      var av = TE.available(s, f), bestT = null, bv = -1;
      var path = GOAL_PATH[w.goal] || [];
      av.forEach(function (t) {
        var v = dot(TECH_VAL[t] || {}, w) + 0.5;
        if (path.indexOf(t) >= 0) v *= 1 + (w.goal === "science" ? RU.AI.goalTechBonusMain : RU.AI.goalTechBonus);
        if (RU.TECHS[t].era === F.era) v *= 1.15;
        if (w.goal === "science" && SCI_NEED[t]) v *= 3;
        if (w.goal === "conquest" && WAR_NEED[t]) v *= 1.5;
        v = v / TE.cost(s, f, t);
        if (gx && gx.footing && t === 5) v *= GA.defend.wallTech;
        if (v > bv) { bv = v; bestT = t; }
      });
      if (bestT) act(s, { type: "research", f: f, tech: bestT }, out);
    }
    if (F.research && TE.canBoost(s, f, F.research).ok) act(s, { type: "quizAnswer", f: f, kind: "boost", auto: true }, out);
    if (!F.dailyQuiz) act(s, { type: "quizAnswer", f: f, kind: "daily", auto: true, reward: w.culture > w.science ? "cult" : "sci" }, out);

    var have = TR.goodsOf(s, f);
    // 3 문화 개척·정책
    var csCost = CU.cultureSettleCost(s, f);
    var cultReserve = (w.culture >= 1.5) ? 0.5 : 1; // 문화형은 정책을 먼저
    if (F.cult >= csCost && !F.cultureSettleUsed && diff.aiCultureSettle !== false) {
      var cts = AP.cultureTargets(s, f), bc = -1, bs = -1e9;
      cts.forEach(function (c) { var v = cityScore(s, f, c, w, have); if (v > bs) { bs = v; bc = c; } });
      var slotFree = F.policies.length < CU.policySlots(s, f);
      if (bc >= 0 && !(slotFree && w.culture >= 1.5 && F.cult < csCost + CU.policyCost(s, f, false))) act(s, { type: "cultureSettle", f: f, city: bc }, out);
    }
    void cultReserve;
    if (F.policies.length < CU.policySlots(s, f)) {
      var bp = null, bpv = -1;
      RU.POLICY.order.forEach(function (p) {
        if (F.policies.indexOf(p) >= 0) return;
        var v = dot(POLICY_VAL[p], w);
        if (v > bpv) { bpv = v; bp = p; }
      });
      if (bp && CU.checkPolicy(s, f, bp).ok) act(s, { type: "policy", f: f, id: bp }, out);
    }

    // 4 개척
    var reserve = Math.max(0, (F.lastIncome ? F.lastIncome.gold : 0)) * RU.AI.reserveTurns;
    for (var guard = 0; guard < 4; guard++) {
      if (F.settles >= AP.settleLimit(s, f)) break;
      var tg = AP.settleTargets(s, f);
      if (!tg.length) break;
      var cost = AP.settleCost(s, f, false);
      if (F.food < cost.food || F.gold < cost.gold + Math.min(reserve, cost.gold)) break;
      have = TR.goodsOf(s, f);
      var bt = null, btv = -1e9;
      tg.forEach(function (t) { var v = cityScore(s, f, t.city, w, have) - (threat[t.city] ? 5 : 0); if (v > btv) { btv = v; bt = t; } });
      if (!bt) break;
      if (!act(s, { type: "settle", f: f, city: bt.city, quiz: { auto: true } }, out).ok) break;
    }

    // 5 공사 대기열
    var merchants = s.units.filter(function (u) { return u.f === f && u.t === "merchant"; }).length;
    var qMerch = F.queue.filter(function (q) { return q.id === "merchant"; }).length;
    var routeRoom = TR.capacity(s, f) - TR.activeRoutes(s, f).length - merchants - qMerch;
    var ctx = { threat: threat, border: border, atWar: wars.length > 0, merchants: TR.merchantKinds(s, f).length > 0,
                front: gx && gx.footing ? gx.front : null, wallV: GA && GA.defend ? GA.defend.wallV : 0 };
    var combat = CU.combatCount(s, f);
    var inc = F.lastIncome || { prod: 3 };
    var expoCh = CU.checkItem(s, f, { kind: "project", id: "expo" });
    if (expoCh.ok) act(s, { type: "queueAdd", f: f, item: { kind: "project", id: "expo" } }, out);
    var cities = S().citiesOf(s, f);
    var want = Math.min(RU.ECON.queueMax, 2 + (inc.prod >= 20 ? 1 : 0));
    for (var qg = 0; qg < 4 && F.queue.length < want; qg++) {
      var cand = [];
      function push(it, v, forced) {
        var ch = CU.checkItem(s, f, it); if (!ch.ok) return;
        cand.push({ it: it, score: forced ? 1e6 + v : v / Math.max(8, ch.cost) });
      }
      // 강제: 승리 프로젝트
      cities.forEach(function (c) { if (s.bld[c].academy === 3) push({ kind: "project", id: "satellite", city: c }, 1, true); });
      // 과학 승리 길: 「대학과 연구소」가 있으면 연구소 하나는 꼭(과학형은 처음부터, 나머지는 「우주 발사체」 뒤)
      if (F.techs[18] && (w.goal === "science" || F.techs[24]) && !cities.some(function (c) { return s.bld[c].academy === 3; })) {
        var acs = cities.filter(function (c) { return CU.checkItem(s, f, { kind: "bld", id: "academy", city: c }).ok; })
          .sort(function (a, b) { return (s.bld[b].academy || 0) - (s.bld[a].academy || 0) || (W.city[b].ind["연구"] ? 1 : 0) - (W.city[a].ind["연구"] ? 1 : 0) || a - b; });
        if (acs.length) push({ kind: "bld", id: "academy", city: acs[0] }, 1, true);
      }
      // 강제: 위협 고을에 방어 부대 없음 / 부대 2 미만
      var unitCity = F.capital;
      var threatened = Object.keys(threat).map(Number).filter(function (c) { return threat[c] > 0; });
      var undefended = threatened.filter(function (c) { return !s.units.some(function (u) { return u.f === f && u.at === c && !RU.UNITS[u.t].civilian; }); });
      var queuedUnits = F.queue.filter(function (q) { return q.kind === "unit" && q.id !== "merchant"; }).length;
      if ((undefended.length || combat + queuedUnits < 2) && queuedUnits < 2) push({ kind: "unit", id: "inf", city: unitCity }, 2, true);
      // 원정 군대(공격형): 목표 수까지 보병·기병·포병을 섞어 강제로 채움
      if (camp) {
        var CP = RU.AI.campaign, armyT = CP.armyBase + CP.armyPerEra * F.era + (wars.length ? 2 : 0);
        var arts = s.units.filter(function (u) { return u.f === f && u.t === "art"; }).length + F.queue.filter(function (q) { return q.id === "art"; }).length;
        if (combat + queuedUnits < armyT && queuedUnits < 2) {
          var bases = cities.filter(function (c) { return c === F.capital || s.bld[c].barracks; });
          bases.sort(function (a, b) { return (camp.D[a] < 0 ? 99 : camp.D[a]) - (camp.D[b] < 0 ? 99 : camp.D[b]) || a - b; });
          var kind = arts < Math.ceil(armyT * CP.artShare) ? "art" : (F.techs[2] ? "cav" : "inf");
          push({ kind: "unit", id: kind, city: bases[0] }, 3, true);
          if (bases.length && camp.D[bases[0]] > 4 && camp.stage.length) push({ kind: "bld", id: "barracks", city: camp.stage[0] }, 40);
        }
      }
      // 부대
      var milNeed = (wars.length ? 2.2 : 0.35) * w.military + (threatened.length ? 2 * w.defense : 0);
      if (w.goal === "conquest" && s.turn >= diff.firstWar - 3) milNeed += 1.2;
      if (gx && gx.footing) milNeed = milNeed * GA.defend.unitMul;                       // [GRAND] 전시 체제
      if (gx && gx.coal && gx.enemies.length) milNeed += GA.coalition.prepNeed;          // [GRAND] 견제 군비
      var ut = F.techs[2] && w.military > 1.2 ? "cav" : "inf";
      push({ kind: "unit", id: ut, city: unitCity }, milNeed * 10);
      if (wars.length && w.military >= 1) push({ kind: "unit", id: "art", city: unitCity }, milNeed * 8);
      // 상인: 도읍·항구·장터 고을 몇 곳에서 가장 좋은 무역로
      if (routeRoom > 0 && ctx.merchants) {
        var homes = [F.capital];
        cities.forEach(function (c) { if (homes.length < 6 && c !== F.capital && (TR.isTradePort(s, c) || s.bld[c].market)) homes.push(c); });
        var br = TR.bestRoutes(s, f, 1, homes)[0];
        if (br) push({ kind: "unit", id: "merchant", mk: br.merchant, city: br.home },
          (br.gold * 10 + br.newGoods.length * 6) * w.trade * (w.trade >= 1 ? 1 + RU.AI.merchantBonus : 1));
      }
      // 시설
      cities.forEach(function (c) {
        RU.FAC_ORDER.forEach(function (id) {
          var it = { kind: "bld", id: id, city: c };
          if (CU.checkItem(s, f, it).ok) push(it, facValue(s, f, it, w, ctx) * 10);
        });
        // 유산
        RU.WONDER_ORDER.forEach(function (wid) {
          if (W.wonderCities[wid].indexOf(c) < 0) return;
          var WD = RU.WONDERS[wid];
          var v = (dot(WD.y, resW(w)) + 3 * w.culture + (WD.happy || 0)) * 14 + (w.goal === "culture" ? 40 : 0);
          push({ kind: "wonder", id: wid, city: c }, v);
        });
        if (W.city[c].festival) push({ kind: "project", id: "festival", city: c }, (6 + 3) * w.culture * 6 + (w.goal === "culture" ? 20 : 0));
      });
      if (!cand.length) break;
      cand.sort(function (a, b) { return b.score - a.score; });
      var top = cand[0].it;
      if (!act(s, { type: "queueAdd", f: f, item: top }, out).ok) break;
      if (top.id === "merchant") routeRoom--;
    }
    // 급하면 사들이기(위협 고을 방어)
    if (Object.keys(threat).some(function (c) { return threat[c] > 0; })) {
      var qi = F.queue.findIndex ? F.queue.findIndex(function (q) { return q.kind === "unit" && q.id !== "merchant"; }) : -1;
      if (qi >= 0) { var pr = CU.buyPrice(s, f, qi); if (pr != null && F.gold >= pr + 5) act(s, { type: "buy", f: f, idx: qi }, out); }
    } else if (F.queue.length && F.gold > 120 + 4 * cities.length) {
      var pr0 = CU.buyPrice(s, f, 0);
      if (pr0 != null && pr0 > 0 && F.gold - pr0 > 60) act(s, { type: "buy", f: f, idx: 0 }, out);
    }
    // [GRAND] 동원: 전시 체제면 전선 고을 성곽(위협 큰 순)과 수비대(보병)를, 견제 중이면 함께 싸울 군대를 모아 둔 엽전으로 바로 산다.
    //   엽전은 reserve + 고을당 reservePer는 남긴다. 부대 수 한도(unitCap)는 규칙 그대로.
    if (gx && (gx.footing || (gx.coal && gx.enemies.length))) {
      var GD = GA.defend || {}, GC = GA.coalition || {};
      var gm = gx.footing ? GD : GC, keep = gm.reserve + gm.reservePer * cities.length, buys = 0;
      if (gx.footing) {
        Object.keys(gx.front).map(Number).filter(function (c) { return !s.bld[c].wall && s.owner[c] === f; })
          .sort(function (a, b) { return (threat[b] != null ? threat[b] : -1e9) - (threat[a] != null ? threat[a] : -1e9) || a - b; })
          .forEach(function (c) { if (buys < gm.buyMax && buyNow(s, f, { kind: "bld", id: "wall", city: c }, keep, out)) buys++; });
      }
      var armyT = Math.ceil(CU.unitCap(s, f) * gm.armyShare);
      for (var gb = 0; buys < gm.buyMax && CU.combatCount(s, f) < armyT && gb < gm.buyMax; gb++) {
        var nArt = s.units.filter(function (u) { return u.f === f && u.t === "art"; }).length;
        var uk = gx.footing ? "inf" : (nArt < Math.ceil(armyT * RU.AI.campaign.artShare) ? "art" : F.techs[2] ? "cav" : "inf");
        if (!buyNow(s, f, { kind: "unit", id: uk, city: F.capital }, keep, out)) break;
        buys++;
      }
    }

    // 6 상인
    s.units.filter(function (u) { return u.f === f && u.t === "merchant"; }).forEach(function (u) {
      if (!S().unitById(s, u.id)) return;
      var here = TR.checkRoute(s, u.id);
      var cands = TR.routeCandidates(s, f, u.home, u.mk, 1);
      var goal = cands[0];
      if (here.ok && (!goal || here.preview.gold >= goal.gold - 1)) { act(s, { type: "openRoute", f: f, unit: u.id }, out); return; }
      // 사람과 같은 규칙: 목적지를 정하면(merchantGoto) 턴마다 저절로 걷고 닿으면 무역로를 연다. 이미 가는 곳이 있으면 그대로 둔다.
      if (u.goal != null) return;
      if (!goal) return;
      if (!act(s, { type: "merchantGoto", f: f, unit: u.id, to: goal.to }, out).ok) {
        // 그곳까지 길이 막혔으면 다음 후보
        var alt = TR.routeCandidates(s, f, u.home, u.mk, 4).slice(1);
        for (var k = 0; k < alt.length; k++) if (act(s, { type: "merchantGoto", f: f, unit: u.id, to: alt[k].to }, out).ok) break;
      }
    });

    // 7 군사
    // 7-A 원정 공성: 목표 N에 붙은 부대 — 포병이 먼저 수비대를 깎고, 근접은 점령할 수 있거나 모두 합쳐 깎을 만할 때
    if (camp && camp.N >= 0 && (s.owner[camp.N] < 0 || wars.indexOf(s.owner[camp.N]) >= 0)) {
      var Nc = camp.N;
      var ids0 = s.units.filter(function (u) { return u.f === f && !RU.UNITS[u.t].civilian && !u.acted && u.mv > 0; })
        .filter(function (u) { return CB.attackTargets(s, u.id).some(function (t) { return t.city === Nc; }); })
        .map(function (u) { return u.id; });
      var hpN = CB.hostileAt(s, f, Nc).reduce(function (a, x) { return a + x.hp; }, 0) + s.ghp[Nc], expN = 0;
      ids0.forEach(function (id) { var p = CB.previewCombat(s, id, Nc); if (p.ok) expN += (p.def.min + p.def.max) / 2; });
      var commit = expN >= hpN * RU.AI.campaign.siegeCommit;
      ids0.sort(function (a, b) { var ua = S().unitById(s, a), ub = S().unitById(s, b); return (RU.UNITS[ub.t].ranged ? 1 : 0) - (RU.UNITS[ua.t].ranged ? 1 : 0) || ub.hp - ua.hp || a - b; });
      ids0.forEach(function (id) {
        if (s.owner[Nc] === f) return;
        var u = S().unitById(s, id); if (!u || u.acted || u.mv <= 0) return;
        var p = CB.previewCombat(s, id, Nc); if (!p.ok) return;
        var go = p.ranged || p.kind === "capture" || p.captureLikely || p.killLikely;
        if (!go && u.hp > RU.AI.retreatHp) {
          var give = (p.def.min + p.def.max) / 2, take = Math.max(0.5, (p.atk.min + p.atk.max) / 2);
          go = give / take >= 1.0 || (commit && take < u.hp - 1);
        }
        if (go) act(s, { type: "attack", f: f, unit: id, city: Nc }, out);
      });
    }
    // 7-0 집중 공격: 전쟁 상대 고을 하나에 붙은 내 부대들의 예상 피해 합이 수비를 넘으면 원거리 → 근접 순으로 모두 친다
    if (wars.length) {
      var tgtCities = {};
      s.units.forEach(function (u) {
        if (u.f !== f || RU.UNITS[u.t].civilian || u.acted || u.mv <= 0) return;
        CB.attackTargets(s, u.id).forEach(function (t) { var o = s.owner[t.city]; if (o >= 0 && wars.indexOf(o) >= 0) (tgtCities[t.city] = tgtCities[t.city] || []).push(u.id); });
      });
      Object.keys(tgtCities).map(Number).sort(function (a, b) {
        var ca = s.factions[s.owner[a]].firstCapital === a ? 1 : 0, cb = s.factions[s.owner[b]].firstCapital === b ? 1 : 0;
        return cb - ca || s.ghp[a] - s.ghp[b] || a - b;
      }).forEach(function (c) {
        var ids = tgtCities[c].filter(function (id) { var u = S().unitById(s, id); return u && !u.acted && u.mv > 0; });
        if (ids.length < 2) return;
        var exp = 0, melee = false, hp = 0;
        var defs = CB.hostileAt(s, f, c);
        hp = defs.length ? defs.reduce(function (a, x) { return a + x.hp; }, 0) + s.ghp[c] : s.ghp[c];
        ids.forEach(function (id) {
          var p = CB.previewCombat(s, id, c); if (!p.ok) return;
          exp += (p.def.min + p.def.max) / 2;
          if (!p.ranged && RU.UNITS[S().unitById(s, id).t].capture) melee = true;
        });
        if (!melee || exp < hp * 0.9) return;
        ids.sort(function (a, b) { var ua = S().unitById(s, a), ub = S().unitById(s, b); return (RU.UNITS[ub.t].ranged ? 1 : 0) - (RU.UNITS[ua.t].ranged ? 1 : 0) || ub.hp - ua.hp || a - b; });
        for (var i = 0; i < ids.length; i++) {
          if (s.owner[c] === f) break;
          var u = S().unitById(s, ids[i]); if (!u || u.acted || u.mv <= 0) continue;
          if (!CB.attackTargets(s, u.id).some(function (t) { return t.city === c; })) continue;
          act(s, { type: "attack", f: f, unit: u.id, city: c }, out);
        }
      });
    }
    var mil = s.units.filter(function (u) { return u.f === f && !RU.UNITS[u.t].civilian; }).map(function (u) { return u.id; });
    var neutralOk = w.goal === "conquest" ? 1.0 : 1.8;
    mil.forEach(function (id) {
      var u = S().unitById(s, id); if (!u) return;
      // (a)(b) 공격
      for (var tries = 0; tries < 2; tries++) {
        u = S().unitById(s, id); if (!u || u.acted || u.mv <= 0) break;
        var tg = CB.attackTargets(s, id), pick = null, pv = 0;
        tg.forEach(function (t) {
          var o = s.owner[t.city];
          if (o >= 0 && wars.indexOf(o) < 0) return;
          if (o < 0 && (s.turn < 4 || (threat[u.at] > 0) || diff.aiNeutralAttack === false)) return;
          var p = CB.previewCombat(s, id, t.city); if (!p.ok) return;
          if (camp && o < 0 && t.city !== camp.N && !(p.kind === "capture" || p.captureLikely)) return; // 원정 중엔 길을 벗어난 중립 공격 안 함
          var v;
          if (p.kind === "capture") v = 100;
          else {
            var give = (p.def.min + p.def.max) / 2, take = Math.max(0.5, (p.atk.min + p.atk.max) / 2);
            v = give / take;
            if (p.captureLikely) v += 3;
            if (o < 0 && v < neutralOk * RU.AI.attackRatio) return;
            if (o >= 0 && v < RU.AI.attackRatio && !p.killLikely) return;
            if (u.hp <= RU.AI.retreatHp && !p.captureLikely) return;
            if (o >= 0 && s.factions[o].firstCapital === t.city) v += 1;
          }
          if (v > pv) { pv = v; pick = t; }
        });
        if (!pick) break;
        if (!act(s, { type: "attack", f: f, unit: id, city: pick.city }, out).ok) break;
      }
      u = S().unitById(s, id); if (!u || u.acted || u.mv <= 0) return;
      // (c) 이동
      if (u.hp <= RU.AI.retreatHp) return; // 이동 안 하면 회복
      var goal = null;
      var hot = Object.keys(threat).map(Number).filter(function (c) { return threat[c] > 0; }).sort(function (a, b) { return threat[b] - threat[a]; });
      if (hot.length && hot[0] !== u.at && (!camp || threat[hot[0]] > 15 || hot[0] === F.capital)) goal = hot[0];
      else if (camp && camp.stage.length) {
        if (camp.stage.indexOf(u.at) < 0) {
          var dU = S().bfs(u.at, function (a) { return W.land[a].concat(W.strait[a]).filter(function (b) { return s.owner[b] === f; }); }, 30);
          var bs2 = -1, bd2 = 1e9;
          camp.stage.forEach(function (c) {
            var crowd = s.units.filter(function (x) { return x.at === c && x.f === f && !RU.UNITS[x.t].civilian; }).length;
            if (crowd >= RU.COMBAT.stackMax) return;
            var dd = dU[c] < 0 ? 999 : dU[c];
            if (dd < bd2 || (dd === bd2 && c < bs2)) { bd2 = dd; bs2 = c; }
          });
          if (bs2 < 0) { // 집결지가 다 찼으면 그 곁 내 고을
            camp.stage.forEach(function (c) { W.land[c].forEach(function (x) { if (bs2 < 0 && s.owner[x] === f && x !== u.at) bs2 = x; }); });
          }
          goal = bs2 >= 0 ? bs2 : null;
        }
      }
      else if (wars.length) {
        // 적 고을과 맞닿은 내 고을 중, 목표(공격형은 첫 도읍) 쪽
        var targets = [];
        wars.forEach(function (o) {
          S().citiesOf(s, o).forEach(function (c) { targets.push(c); });
        });
        if (targets.length) {
          var dT = S().bfs(targets, function (a) { return W.land[a].concat(W.strait[a]); }, 30);
          var bestC = -1, bd = 1e9;
          S().citiesOf(s, f).forEach(function (c) {
            var d = dT[c]; if (d < 0) return;
            var crowd = s.units.filter(function (x) { return x.at === c && x.f === f && !RU.UNITS[x.t].civilian; }).length;
            if (crowd >= RU.COMBAT.stackMax && c !== u.at) return;
            if (d < bd) { bd = d; bestC = c; }
          });
          goal = bestC >= 0 && bestC !== u.at ? bestC : null;
        }
      } else if (w.goal === "conquest" && s.turn >= diff.firstWar - 2) {
        // 전쟁 준비: 이웃 세력 국경 쪽
        var bcs = Object.keys(border).map(Number).filter(function (c) { return W.land[c].some(function (x) { return s.owner[x] >= 0 && s.owner[x] !== f; }); });
        if (bcs.length && !border[u.at]) goal = bcs[id % bcs.length];
      }
      if (goal != null) stepToward(s, u, goal, out);
    });

    // 8 외교
    var myPow = CB.power(s, f);
    s.factions.forEach(function (O, o) {
      if (o === f || !O.alive) return;
      var r = S().rel(s, f, o);
      if (!r.contact) return;
      var last = (r.lastProp && r.lastProp[f] != null) ? r.lastProp[f] : -99;
      var toHuman = O.kind !== "ai";
      var early = s.turn <= RU.AI.earlyTurns;
      var cool = toHuman ? (early ? RU.AI.coolHumanEarly : RU.AI.coolHuman) : RU.AI.coolAi;
      if (r.st === "war") {
        var ratio = myPow / Math.max(1, CB.power(s, o));
        var recentLost = (F.lostTurns || []).filter(function (t) { return s.turn - t <= 6; }).length;
        var wantTruce = w.goal === "conquest" ? ratio < RU.AI.truceRatio : (recentLost >= RU.AI.truceLost || ratio < RU.AI.truceRatio);
        // [GRAND] 견제 전쟁(크게 앞선 세력과 싸움): 혼자 힘이 아니라 함께 싸우는 세력의 힘을 합쳐 보고, 고을을 잃을 때만 휴전을 청한다
        if (gx && gx.coal && o === gx.X && gx.enemies.length) wantTruce = recentLost >= RU.AI.truceLost || gx.coalPow < gx.xPow * RU.AI.truceRatio;
        if (s.turn - r.warSince >= RU.AI.truceWarTurns && wantTruce && s.turn - last >= cool) {
          act(s, { type: "propose", f: f, to: o, give: [], get: [{ k: "truce" }] }, out);
        }
        return;
      }
      if (r.st === "peace" && !r.ally) {
        var pr = CB.power(s, o);
        var ratio2 = myPow / Math.max(1, pr);
        var fv = DI.favor(s, f, o).value;
        var near = DI.borderPairs(s, f, o) > 0;
        var firstWar = diff.firstWar;
        if (M.aiPeaceUntil) firstWar = Math.max(firstWar, M.aiPeaceUntil + 1);
        var canWar = s.turn >= firstWar && wars.length === 0 && DI.canDeclareWar(s, f, o).ok && !(diff.spareHuman && O.kind !== "ai");
        var go;
        if (w.goal === "conquest") {
          var CP2 = RU.AI.campaign;
          go = !!camp && camp.o === o && CU.combatCount(s, f) >= CP2.minArmyToWar && ratio2 >= CP2.powerRatio;
        } else go = near && w.military * ratio2 >= RU.AI.warRatio && fv < 0;
        if (gx && gx.X >= 0 && o !== gx.X && S().rel(s, o, gx.X).st === "war") go = false;   // [GRAND] 앞선 세력에게 먹히는 약자는 노리지 않음
        if (gx && gx.coal && o === gx.X && gx.enemies.length) {                                // [GRAND] 견제: 앞선 세력과 싸우는 쪽에 함께 참전
          var GC2 = GA.coalition;
          go = go || (CU.combatCount(s, f) >= Math.min(GC2.minArmy, CU.unitCap(s, f)) && gx.coalPow >= GC2.powRatio * gx.xPow);
        }
        if (canWar && go) {
          // 선전포고 1턴 전 예고(사람·AI 모두에게)
          var wn = r.warn;
          if (wn && wn.by === f && wn.turn < s.turn && s.turn - wn.turn <= RU.AI.warnTurns) { act(s, { type: "declareWar", f: f, to: o }, out); wars.push(o); return; }
          if (!(wn && wn.by === f && s.turn - wn.turn <= RU.AI.warnTurns)) act(s, { type: "warnWar", f: f, to: o }, out);
          return;
        }
        var tf = toHuman && early ? RU.AI.tradeFavorHumanEarly : RU.AI.tradeFavor;
        if (!r.trade && s.turn - last >= cool && (w.goal === "economy" || fv >= tf)) {
          act(s, { type: "propose", f: f, to: o, give: [], get: [{ k: "trade" }] }, out);
          return;
        }
        if (r.trade && s.turn - r.tradeSince >= RU.DIPLO.allianceTradeTurns && fv >= RU.AI.allyFavor && s.turn - last >= cool) {
          var common = DI.favor(s, f, o).items.some(function (x) { return x.src === "공동의 적"; });
          if (common) { act(s, { type: "propose", f: f, to: o, give: [], get: [{ k: "ally" }] }, out); return; }
        }
        // [GRAND] 공동 방어 동맹: 크게 앞선 세력이 있으면 그 세력이 아닌 통상 상대에게 동맹을 청한다(받는 쪽도 diplomacy.evaluate에서 같은 기준)
        if (gx && gx.coal && o !== gx.X && r.trade && s.turn - r.tradeSince >= RU.DIPLO.allianceTradeTurns && fv >= GA.coalition.allyFavor && s.turn - last >= cool) {
          act(s, { type: "propose", f: f, to: o, give: [], get: [{ k: "ally" }] }, out);
        }
      }
    });

    // 남은 엽전으로 하나 더 개척(군사 뒤 남은 돈)
    if (F.settles < AP.settleLimit(s, f)) {
      var tg2 = AP.settleTargets(s, f), cost2 = AP.settleCost(s, f, false);
      if (tg2.length && F.food >= cost2.food && F.gold >= cost2.gold * 2) {
        have = TR.goodsOf(s, f);
        tg2.sort(function (a, b) { return cityScore(s, f, b.city, w, have) - cityScore(s, f, a.city, w, have) || a.city - b.city; });
        act(s, { type: "settle", f: f, city: tg2[0].city, quiz: { auto: true } }, out);
      }
    }
    void opts;
  }

  function runTurn(st, opts) {
    opts = opts || {};
    var t0 = now();
    var s = opts.inPlace ? st : S().clone(st);
    var out = { actions: [], events: [] };
    var f = s.cur;
    if (s.phase === "over") return { state: s, events: [], actions: [], ms: 0 };
    if (s.factions[f].kind !== "ai" && !opts.force) throw new Error("AI 좌석이 아니에요: " + f);
    planTurnInto(s, out, opts);
    var tPlan = now() - t0;
    if (s.phase !== "over" && s.cur === f) act(s, { type: "endTurn", f: f }, out);
    return { state: s, events: out.events, actions: out.actions, ms: tPlan, msTotal: now() - t0 };
  }
  function planTurn(st, opts) { return runTurn(st, opts).actions; }

  return { runTurn: runTurn, planTurn: planTurn, threatMap: threatMap, cityScore: cityScore, campaign: campaign, grandRead: grandRead };
});
