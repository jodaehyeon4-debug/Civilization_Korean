/* engine/apply.js — 모든 상태 변경의 입구 apply(state, action) → {state, events, ok, why} + 턴 흐름 + 조회 (01_plan 4.18)
 *   var E = K.require("engine")     ← UI·AI·네트워크가 쓰는 정면 묶음(이 파일 맨 아래)
 *   E.apply(st, a)      복제본에 적용(원본은 그대로). 실패하면 원본 state + ok:false + why
 *   E.applyMut(st, a)   제자리 적용(AI·시뮬레이션용) → {ok, why, events}
 * 행동 a = {type, f, …}. f는 지금 차례 좌석(st.cur)이어야 한다(HOST 표의 seat·endAt은 차례와 무관). 목록·필드는 ENGINE_API.md.
 * 성공한 행동 뒤에는 늘 trade.trackGoods(특산물 첫 기록·권역 세트 G5)와 victory.trackLesson(수업 목표 G3)을 부른다.
 */
K.define("eng.apply", function (K) {
  "use strict";
  var RU = K.require("eng.rules");
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }

  function fail(why, extra) { var r = { ok: false, why: why, events: [] }; if (extra) for (var k in extra) r[k] = extra[k]; return r; }

  /* ---------- 고을 얻기(개척·문화 개척·사건) ---------- */
  function takeCity(st, f, c, how, ev) {
    st.owner[c] = f;
    st.ghp[c] = L("eng.combat").garrisonMax(st, c);
    st.gAtt[c] = 0;
    var e = { type: "cityGained", f: f, city: c, how: how };
    ev.push(e); S().pushLog(st, Object.assign({ t: "cityGained" }, e));
    L("eng.diplomacy").updateContacts(st, ev);
    L("eng.trade").refreshRoutes(st, ev);
  }

  function settleLimit(st, f) {
    var F = st.factions[f], n = st.limits.settlePerTurn;
    if (F.techs[2]) n++;
    if (F.techs[13]) n++;
    if (F.kind === "ai") { var D = RU.DIFFICULTY[F.diff] || {}; if (D.aiSettle) n = Math.max(1, n + D.aiSettle); if (D.aiSettleCap) n = Math.min(n, D.aiSettleCap); if (D.aiSettleEvery && st.turn % D.aiSettleEvery !== 0) n = 0; }
    return n;
  }
  function settleCost(st, f, quizRight) {
    var F = st.factions[f], E = RU.ECON;
    var n = S().citiesOf(st, f).length;
    var g = (E.settleGoldBase + E.settleGoldPer * n) * (1 + n / E.settleGrowDiv) * st.limits.costMul;
    if (quizRight) g *= E.settleQuizDiscount;
    return { food: E.settleFood, gold: Math.max(1, Math.floor(g + 0.5)) };
  }
  // 개척 가능한 이웃: land / strait(조운) / sea(조운) / far(연안 여객선)
  function settleVia(st, f, c) {
    var W = S().W(), F = st.factions[f], best = null;
    function chk(list, via) { if (!best && list.some(function (x) { return st.owner[x] === f; })) best = via; }
    chk(W.land[c], "land");
    if (F.techs[6]) { chk(W.strait[c], "strait"); chk(W.sea[c], "sea"); }
    if (F.techs[11]) chk(W.far[c], "far");
    return best;
  }
  function settleTargets(st, f) {
    var W = S().W(), out = [];
    for (var c = 0; c < W.n; c++) {
      if (st.owner[c] >= 0) continue;
      var via = settleVia(st, f, c); if (!via) continue;
      var full = settleCost(st, f, false), half = settleCost(st, f, true);
      out.push({ city: c, via: via, food: full.food, gold: full.gold, goldQuiz: half.gold });
    }
    return out;
  }
  function cultureTargets(st, f) {
    var W = S().W(), F = st.factions[f], out = [];
    for (var c = 0; c < W.n; c++) {
      if (st.owner[c] >= 0) continue;
      var ok = W.land[c].some(function (x) { return st.owner[x] === f; }) || (F.techs[6] && W.strait[c].some(function (x) { return st.owner[x] === f; }));
      if (ok) out.push(c);
    }
    return out;
  }

  /* ---------- 턴 흐름 ---------- */
  function startTurn(st, ev) {
    ev = ev || [];
    var f = st.cur, F = st.factions[f];
    if (st.pendingChoice[f]) { st.phase = "choice"; ev.push({ type: "choiceNeeded", f: f, id: st.pendingChoice[f].id }); return ev; }
    beginTurn(st, f, ev);
    return ev;
  }

  function beginTurn(st, f, ev) {
    var F = st.factions[f], CB = L("eng.combat"), CO = RU.COMBAT, W = S().W();
    st.phase = "play";
    F.dailyQuiz = false; F.settles = 0; F.cultureSettleUsed = false;
    F.licenses = F.licenses.filter(function (l) { return l.until >= st.turn; });
    st.deals = st.deals.filter(function (d) { return d.until >= st.turn; });
    L("eng.trade").refreshRoutes(st, ev);
    // 부대: 수비 태세·회복·이동력
    st.units.forEach(function (u) {
      if (u.f !== f) return;
      u.fort = !u.moved && !u.acted && !RU.UNITS[u.t].civilian;
      if (!u.moved && !u.acted && u.hp < CO.maxHp) u.hp = Math.min(CO.maxHp, u.hp + (st.owner[u.at] === f ? CO.healOwn : CO.healIdle));
      u.moved = false; u.acted = false; u.mv = CB.unitMoves(st, u);
    });
    // 계속 지키기(07 UX unitHold): 그 고을이나 이웃 고을에 전쟁 상대 부대가 오면 저절로 풂
    st.units.forEach(function (u) {
      if (u.f === f && u.hold && enemyNear(st, f, u.at)) wake(st, u, "enemy", ev);
    });
    // 수비대 회복
    S().citiesOf(st, f).forEach(function (c) {
      if (st.gAtt[c] < st.turn) st.ghp[c] = Math.min(CB.garrisonMax(st, c), st.ghp[c] + CO.garrisonRegen);
    });
    // 수입
    var inc = L("eng.yields").income(st, f);
    var T = inc.total;
    F.gold += inc.net.gold;
    F.food += inc.net.food;
    var starving = false;
    if (F.food < 0) {
      F.food = 0; starving = true;
      st.units.forEach(function (u) { if (u.f === f && !RU.UNITS[u.t].civilian) u.hp -= 1; });
      st.units = st.units.filter(function (u) { return u.hp > 0; });
    }
    var cap = RU.ECON.foodCapBase + RU.ECON.foodCapPer * S().citiesOf(st, f).length;
    if (F.food > cap) F.food = cap;
    if (F.gold < 0) {
      // 빚: 가장 약한 전투 부대 하나 해산
      var mine = st.units.filter(function (u) { return u.f === f && !RU.UNITS[u.t].civilian; }).sort(function (a, b) { return a.hp - b.hp || a.id - b.id; });
      if (mine.length) { CB.removeUnit(st, mine[0].id); ev.push({ type: "unitDisbanded", f: f, unit: mine[0].id, why: "debt" }); }
      F.gold = 0;
    }
    F.cult += T.cult; F.tot.cult += T.cult;
    F.tot.gold += Math.max(0, T.gold);
    L("eng.tech").addScience(st, f, T.sci, ev);
    L("eng.culture").runQueue(st, f, T.prod, ev);
    F.lastIncome = { food: inc.net.food, prod: T.prod, gold: inc.net.gold, cult: T.cult, sci: T.sci, happy: inc.happy.value, starving: starving };
    L("eng.diplomacy").updateContacts(st, ev);
    // 상인 자동 걷기: 목적지가 있는 내 상인은 턴이 시작되면 저절로 걷고, 닿으면 무역로를 연다(사람·AI 같은 규칙)
    st.units.filter(function (u) { return u.f === f && u.t === "merchant" && u.goal != null; })
      .forEach(function (u) { if (S().unitById(st, u.id)) L("eng.trade").merchantAdvance(st, u, ev); });
    // 배우기 판: 수비대 약한 고을에 주인이 생겼고 아직 아무 고을도 차지해 보지 않았으면 곁의 다른 고을로 옮김
    if (st.tutorial && F.kind !== "ai" && st.weak && st.owner[st.weak.city] >= 0 && !F.tot.captures) S().pickWeakTown(st, f);
    updateSeen(st, f);
    if (F.techs[3]) {
      // 봉수: 전쟁 상대 부대가 내 고을 곁에 오면 경보
      var near = [];
      st.units.forEach(function (u) {
        if (u.f === f || RU.UNITS[u.t].civilian || !CB.atWar(st, u.f, f)) return;
        W.land[u.at].concat(W.sea[u.at]).forEach(function (c) { if (st.owner[c] === f && near.indexOf(c) < 0) near.push(c); });
      });
      if (near.length) ev.push({ type: "alarm", f: f, cities: near });
    }
    ev.push({ type: "turnStart", f: f, turn: st.turn, income: F.lastIncome });
    void W;
  }

  function nextAlive(st, from) {
    for (var i = from + 1; i < st.factions.length; i++) if (st.factions[i].alive) return i;
    return -1;
  }

  function endTurn(st, ev) {
    var f = st.cur;
    // 나에게 온 제안 중 답하지 않은 것은 거절로
    st.proposals = st.proposals.filter(function (p) {
      if (p.to === f) { ev.push({ type: "proposalExpired", pid: p.id, from: p.from, to: p.to }); return false; }
      return true;
    });
    ev.push({ type: "turnEnd", f: f });
    var nx = nextAlive(st, f);
    if (nx < 0) { roundEnd(st, ev); return; }
    st.cur = nx;
    startTurn(st, ev);
  }

  function roundEnd(st, ev) {
    var CB = L("eng.combat"), W = S().W();
    for (var c = 0; c < W.n; c++) if (st.owner[c] < 0 && st.gAtt[c] < st.turn) st.ghp[c] = Math.min(S().neutralMaxHp(c, st), st.ghp[c] + RU.COMBAT.garrisonRegen);
    L("eng.diplomacy").roundTick(st, ev);
    st.stats.rounds = st.turn;
    var final = st.turn >= st.limits.turns;
    var win = L("eng.victory").check(st, final);
    ev.push({ type: "roundEnd", turn: st.turn });
    if (win) {
      st.winner = { f: win.f, type: win.type, turn: st.turn };
      st.phase = "over";
      S().snapHist(st);
      var e = { type: "gameOver", f: win.f, victory: win.type, turn: st.turn };
      ev.push(e); S().pushLog(st, Object.assign({ t: "gameOver" }, e));
      return;
    }
    if (S().histDue(st)) S().snapHist(st);   // 국토 보고서 영토 4컷(⌈T/3⌉·⌈2T/3⌉)
    st.turn++;
    ev.push({ type: "roundStart", turn: st.turn, season: RU.SEASONS[(st.turn - 1) % 4] });
    L("eng.events").draw(st, ev);
    st.cur = nextAlive(st, -1);
    startTurn(st, ev);
    void CB;
  }

  /* ---------- 안개(봉수 시야) ---------- */
  function visibleSet(st, f) {
    var W = S().W(), vis = {}, F = st.factions[f];
    var team = [f];
    st.factions.forEach(function (O, o) { if (o !== f && S().rel(st, f, o) && S().rel(st, f, o).ally) team.push(o); });
    function ring(c, deep) {
      vis[c] = 1;
      W.land[c].concat(W.strait[c], W.sea[c]).forEach(function (x) {
        vis[x] = 1;
        if (deep) W.land[x].forEach(function (y) { vis[y] = 1; });
      });
    }
    team.forEach(function (t) {
      var deep = !!st.factions[t].techs[3];
      for (var c = 0; c < W.n; c++) if (st.owner[c] === t) ring(c, deep);
      st.units.forEach(function (u) { if (u.f === t) ring(u.at, false); });
    });
    void F;
    return vis;
  }
  function updateSeen(st, f) {
    var F = st.factions[f], W = S().W(), vis = visibleSet(st, f);
    var s = F.seen && F.seen.length === W.n ? F.seen.split("") : new Array(W.n).fill("0");
    for (var c in vis) s[c] = "1";
    F.seen = s.join("");
  }
  // 0 = 가려짐, 1 = 본 적 있음, 2 = 지금 보임
  function fog(st, f) {
    var W = S().W(), vis = visibleSet(st, f), F = st.factions[f], out = [];
    for (var c = 0; c < W.n; c++) out.push(vis[c] ? 2 : (F.seen && F.seen[c] === "1") ? 1 : 0);
    return out;
  }

  /* ---------- 행동 처리 ---------- */
  var H = {};

  H.endTurn = function (st, a, ev) { endTurn(st, ev); return { ok: true }; };

  H.eventChoice = function (st, a, ev) {
    if (!st.pendingChoice[a.f]) return fail("noChoice");
    var r = L("eng.events").choose(st, a.f, a.choice, ev);
    if (!r.ok) return r;
    if (st.phase === "choice") beginTurn(st, a.f, ev);
    return { ok: true };
  };

  H.move = function (st, a, ev) {
    var CB = L("eng.combat"), u = S().unitById(st, a.unit);
    if (!u || u.f !== a.f) return fail("notYourUnit");
    if (u.acted && !RU.UNITS[u.t].civilian) return fail("noMoves");
    if (u.mv <= 0) return fail("noMoves");
    if (a.to === u.at) return fail("sameCity");
    if (!CB.canStand(st, u, a.to, false)) return fail("cannotEnter");
    var p = CB.pathTo(st, u, a.to);
    if (!p) return fail("unreachable");
    var from = u.at;
    u.at = a.to; u.mv = p.left; u.moved = true;
    if (u.goal != null) u.goal = null;   // 손으로 옮기면 자동 걷기는 그만
    if (u.hold) delete u.hold;           // 손으로 옮기면 계속 지키기도 풂
    ev.push({ type: "move", f: a.f, unit: u.id, ut: u.t, from: from, to: a.to, path: p.path });
    L("eng.diplomacy").updateContacts(st, ev);
    return { ok: true };
  };

  H.attack = function (st, a, ev) {
    var CB = L("eng.combat"), u = S().unitById(st, a.unit);
    if (!u || u.f !== a.f) return fail("notYourUnit");
    if (RU.UNITS[u.t].civilian) return fail("civilian");
    if (u.acted || u.mv <= 0) return fail("noMoves");
    var ok = CB.attackTargets(st, u.id).some(function (t) { return t.city === a.city; });
    if (!ok) {
      var x = CB.calc(st, u, a.city);
      return fail(x.ok ? "cannotAttack" : x.why);
    }
    if (u.hold) delete u.hold;
    var r = CB.resolveAttack(st, u.id, a.city, ev);
    return r.ok ? { ok: true } : fail(r.why);
  };

  H.settle = function (st, a, ev) {
    var f = a.f, F = st.factions[f], c = a.city, W = S().W();
    if (c == null || c < 0 || c >= W.n) return fail("badCity");
    if (st.owner[c] >= 0) return fail("notNeutral");
    if (!settleVia(st, f, c)) return fail("notAdjacent");
    if (F.settles >= settleLimit(st, f)) return fail("settleLimit", { limit: settleLimit(st, f) });
    var right = false, q = a.quiz;
    if (q) {
      if (q.auto) {
        if (F.kind !== "ai") return fail("autoOnlyAi");
        right = K.require("rng").chance(st, (RU.DIFFICULTY[F.diff] || RU.DIFFICULTY.normal).quiz);
      } else if (q.qi != null) {
        right = W.city[c].quizAns[q.qi] === q.choice;
      }
    }
    var cost = settleCost(st, f, right);
    if (F.food < cost.food) return fail("needFood", { cost: cost });
    if (F.gold < cost.gold) return fail("needGold", { cost: cost });
    F.food -= cost.food; F.gold -= cost.gold; F.settles++;
    if (q && !q.auto && right) { F.tot.quiz++; F.quizLog.push({ kind: "settle", city: c, qi: q.qi, ok: true, turn: st.turn }); }
    else if (q && !q.auto) F.quizLog.push({ kind: "settle", city: c, qi: q.qi, ok: false, turn: st.turn });
    else if (q && q.auto && right) F.tot.quiz++;
    ev.push({ type: "settled", f: f, city: c, gold: cost.gold, food: cost.food, quizRight: right });
    takeCity(st, f, c, "settle", ev);
    return { ok: true };
  };

  H.cultureSettle = function (st, a, ev) {
    var f = a.f, F = st.factions[f], c = a.city;
    if (st.owner[c] == null || st.owner[c] >= 0) return fail("notNeutral");
    if (F.cultureSettleUsed) return fail("cultureSettleUsed");
    if (F.kind === "ai" && (RU.DIFFICULTY[F.diff] || {}).aiCultureSettle === false) return fail("aiNoCultureSettle");
    if (cultureTargets(st, f).indexOf(c) < 0) return fail("notAdjacent");
    var cost = L("eng.culture").cultureSettleCost(st, f);
    if (F.cult < cost) return fail("needCulture", { cost: cost });
    F.cult -= cost; F.cultureSettles++; F.cultureSettleUsed = true;
    takeCity(st, f, c, "culture", ev);
    return { ok: true };
  };

  H.queueAdd = function (st, a, ev) {
    var f = a.f, F = st.factions[f], it = a.item, CU = L("eng.culture");
    if (!it) return fail("badItem");
    var ch = CU.checkItem(st, f, it);
    if (!ch.ok) return fail(ch.why, ch);
    if (it.kind === "project" && it.id === "expo") {
      F.gold -= ch.gold; F.expo = st.turn;
      var e0 = { type: "expo", f: f, gold: ch.gold };
      ev.push(e0); S().pushLog(st, Object.assign({ t: "expo" }, e0));
      return { ok: true };
    }
    var q = { kind: it.kind, id: it.id, city: it.city, prog: 0, cost: ch.cost };
    if (it.mk) q.mk = it.mk;
    if (it.id === "merchant" && !q.mk) q.mk = "bobusang";
    var at = a.at != null ? Math.max(0, Math.min(F.queue.length, a.at)) : F.queue.length;
    F.queue.splice(at, 0, q);
    ev.push({ type: "queueChanged", f: f });
    return { ok: true };
  };
  H.queueRemove = function (st, a, ev) {
    var F = st.factions[a.f];
    if (!F.queue[a.idx]) return fail("badIndex");
    F.queue.splice(a.idx, 1);
    ev.push({ type: "queueChanged", f: a.f });
    return { ok: true };
  };
  H.queueMove = function (st, a, ev) {
    var F = st.factions[a.f], q = F.queue[a.idx];
    if (!q) return fail("badIndex");
    var to = a.to != null ? a.to : a.idx + (a.dir || 0);
    if (to < 0 || to >= F.queue.length) return fail("badIndex");
    F.queue.splice(a.idx, 1); F.queue.splice(to, 0, q);
    ev.push({ type: "queueChanged", f: a.f });
    return { ok: true };
  };
  H.buy = function (st, a, ev) {
    var CU = L("eng.culture"), F = st.factions[a.f];
    var price = CU.buyPrice(st, a.f, a.idx);
    if (price == null) return fail(F.queue[a.idx] ? "cannotBuy" : "badIndex");
    if (F.gold < price) return fail("needGold", { price: price });
    var r = CU.buyItem(st, a.f, a.idx, ev);
    return r.ok ? { ok: true } : fail(r.why);
  };

  H.research = function (st, a, ev) {
    var TE = L("eng.tech"), ch = TE.canResearch(st, a.f, a.tech), F = st.factions[a.f];
    if (!ch.ok) return fail(ch.why, ch);
    // 연구 예약(rplan)에서 벗어나면 예약을 지움. 예약 안의 기술을 고르거나, 예약에 지금 연구할 수 있는 기술이 없을 때(시대 채우기)는 그대로 둠
    if (F.rplan && F.rplan.indexOf(a.tech) < 0 && F.rplan.some(function (x) { return TE.canResearch(st, a.f, x).ok; })) {
      delete F.rplan;
      ev.push({ type: "researchPlan", f: a.f, tech: null, plan: [] });
    }
    TE.setResearch(st, a.f, a.tech);
    ev.push({ type: "researchSet", f: a.f, tech: a.tech });
    return { ok: true };
  };

  H.policy = function (st, a, ev) {
    var CU = L("eng.culture"), F = st.factions[a.f];
    var ch = CU.checkPolicy(st, a.f, a.id, a.replace);
    if (!ch.ok) return fail(ch.why, ch);
    F.cult -= ch.cost;
    if (ch.swap) F.policies.splice(F.policies.indexOf(a.replace), 1, a.id);
    else { F.policies.push(a.id); F.policyAdopted++; }
    var e = { type: "policy", f: a.f, id: a.id, replaced: ch.swap ? a.replace : null, cost: ch.cost };
    ev.push(e); S().pushLog(st, Object.assign({ t: "policy" }, e));
    return { ok: true };
  };

  H.openRoute = function (st, a, ev) {
    var u = S().unitById(st, a.unit);
    if (!u || u.f !== a.f) return fail("notYourUnit");
    var r = L("eng.trade").openRoute(st, a.unit, ev);
    return r.ok ? { ok: true } : fail(r.why, r);
  };

  // 상인 자동 걷기: 목적지를 정하면 지금 남은 이동만큼 바로 걷고, 다음 턴부터는 턴이 시작될 때 저절로 걷는다.
  // a.to = 고을(무역로를 열 수 있는 곳이어야 함) 또는 null(그만), a.open = 닿으면 바로 무역로를 열지(기본 true)
  H.merchantGoto = function (st, a, ev) {
    var u = S().unitById(st, a.unit), TR = L("eng.trade");
    if (!u || u.f !== a.f) return fail("notYourUnit");
    if (u.t !== "merchant") return fail("notMerchant");
    if (a.to == null || a.to < 0) {
      if (u.goal == null) return fail("noGoal");
      u.goal = null;
      ev.push({ type: "merchantGoal", f: a.f, unit: u.id, to: null });
      return { ok: true };
    }
    var to = a.to | 0;
    if (to !== a.to || to >= S().W().n) return fail("badCity");
    if (to === u.at) {
      var ch0 = TR.checkRoute(st, u.id);
      if (!ch0.ok) return fail(ch0.why, ch0);
    } else {
      var ch = TR.checkFromHome(st, a.f, u.home, to, u.mk);
      if (!ch.ok) return fail(ch.why, ch);
    }
    var plan = TR.merchantPlan(st, u.id, to);
    if (!plan.ok) return fail(plan.why === "blocked" ? "unreachable" : plan.why);
    u.goal = to; u.autoOpen = a.open !== false;
    if (u.hold) delete u.hold;
    ev.push({ type: "merchantGoal", f: a.f, unit: u.id, to: to, eta: plan.eta });
    TR.merchantAdvance(st, u, ev);
    return { ok: true };
  };

  H.propose = function (st, a, ev) {
    var DI = L("eng.diplomacy"), give = a.give || [], get = a.get || [];
    var ch = DI.checkProposal(st, a.f, a.to, give, get);
    if (!ch.ok) return fail(ch.why, ch);
    var T = st.factions[a.to], rl = S().rel(st, a.f, a.to);
    rl.lastProp = rl.lastProp || {}; rl.lastProp[a.f] = st.turn;
    var p = { id: st.nextProp++, from: a.f, to: a.to, give: give, get: get, turn: st.turn };
    if (T.kind === "ai") {
      var v = DI.evaluate(st, a.to, a.f, give, get);
      if (v.accept) DI.execute(st, p, ev);
      ev.push({ type: "proposalResult", pid: p.id, from: a.f, to: a.to, accept: v.accept, line: v.line, eval: v });
      return { ok: true, accept: v.accept };
    }
    st.proposals.push(p);
    ev.push({ type: "proposalSent", pid: p.id, from: a.f, to: a.to });
    return { ok: true };
  };

  H.respond = function (st, a, ev) {
    var DI = L("eng.diplomacy");
    var p = st.proposals.filter(function (x) { return x.id === a.pid; })[0];
    if (!p || p.to !== a.f) return fail("noProposal");
    st.proposals = st.proposals.filter(function (x) { return x.id !== a.pid; });
    if (a.accept) {
      var ch = DI.checkProposal(st, p.from, p.to, p.give, p.get.slice());
      // 같은 제안이 이미 대기 중이라 pending 오류가 나지 않게 위에서 뺐음
      if (!ch.ok) { ev.push({ type: "proposalResult", pid: p.id, from: p.from, to: p.to, accept: false, why: ch.why }); return { ok: true, accept: false, why: ch.why }; }
      DI.execute(st, p, ev);
    }
    ev.push({ type: "proposalResult", pid: p.id, from: p.from, to: p.to, accept: !!a.accept });
    return { ok: true };
  };

  H.declareWar = function (st, a, ev) {
    var DI = L("eng.diplomacy"), ch = DI.canDeclareWar(st, a.f, a.to), CB = L("eng.combat");
    if (!ch.ok) return fail(ch.why);
    var before = {};
    st.factions.forEach(function (O, x) { st.factions.forEach(function (P, y) { if (x < y && CB.atWar(st, x, y)) before[x + "-" + y] = 1; }); });
    DI.declareWar(st, a.f, a.to, ev);
    // 새로 전쟁에 들어간 세력의 "계속 지키기" 부대는 모두 깨움(07 UX unitHold)
    var woke = {};
    st.factions.forEach(function (O, x) { st.factions.forEach(function (P, y) { if (x < y && CB.atWar(st, x, y) && !before[x + "-" + y]) { woke[x] = 1; woke[y] = 1; } }); });
    st.units.forEach(function (u) { if (u.hold && woke[u.f]) wake(st, u, "war", ev); });
    return { ok: true };
  };

  // 선전포고 예고(AI는 선전포고 1턴 전에 반드시 보냄, 사람도 쓸 수 있음). 상태는 바뀌지 않고 기록·알림만
  H.warnWar = function (st, a, ev) {
    var DI = L("eng.diplomacy"), ch = DI.canDeclareWar(st, a.f, a.to);
    if (!ch.ok) return fail(ch.why);
    var r = S().rel(st, a.f, a.to);
    if (r.warn && r.warn.by === a.f && st.turn - r.warn.turn <= RU.AI.warnTurns) return fail("alreadyWarned");
    r.warn = { by: a.f, turn: st.turn };
    var e = { type: "warWarning", f: a.f, to: a.to };
    ev.push(e); S().pushLog(st, Object.assign({ t: "warWarning" }, e));
    return { ok: true };
  };

  H.quizAnswer = function (st, a, ev) {
    var F = st.factions[a.f], W = S().W(), right;
    if (a.auto) {
      if (F.kind !== "ai") return fail("autoOnlyAi");
      var DQ = RU.DIFFICULTY[F.diff] || RU.DIFFICULTY.normal;
      right = K.require("rng").chance(st, a.kind === "boost" && DQ.boostQuiz != null ? DQ.boostQuiz : DQ.quiz);
    } else {
      var q = W.quiz.byId[a.qid];
      if (!q) return fail("badQuiz");
      if (a.kind === "boost" && F.research && q.domain !== RU.TECHS[F.research].domain) return fail("wrongDomain");
      right = q.answer === a.choice;
    }
    if (a.kind === "daily") {
      if (F.dailyQuiz) return fail("dailyUsed");
      F.dailyQuiz = true;
      var reward = a.reward === "cult" ? "cult" : "sci";
      if (right) {
        F.tot.quiz++;
        var n = RU.ECON.dailyQuizReward;
        if (reward === "cult") { F.cult += n; F.tot.cult += n; } else L("eng.tech").addScience(st, a.f, n, ev);
      }
      F.quizLog.push({ kind: "daily", qid: a.qid || null, ok: right, turn: st.turn });
      ev.push({ type: "quiz", f: a.f, kind: "daily", correct: right, reward: right ? reward : null, qid: a.qid || null });
      return { ok: true, correct: right };
    }
    if (a.kind === "boost") {
      var TE = L("eng.tech"), t = F.research;
      if (!t) return fail("notResearching");
      var cb = TE.canBoost(st, a.f, t);
      if (!cb.ok) return fail(cb.why, cb);
      if (right) F.tot.quiz++;
      F.quizLog.push({ kind: "boost", qid: a.qid || null, tech: t, ok: right, turn: st.turn });
      TE.applyBoost(st, a.f, t, right, ev);
      return { ok: true, correct: right };
    }
    return fail("badKind");
  };

  H.disband = function (st, a, ev) {
    var u = S().unitById(st, a.unit);
    if (!u || u.f !== a.f) return fail("notYourUnit");
    L("eng.combat").removeUnit(st, u.id);
    ev.push({ type: "unitDisbanded", f: a.f, unit: u.id, why: "order" });
    return { ok: true };
  };

  H.tutorialStep = function (st, a, ev) {
    if (!st.tutorial) return fail("notTutorial");
    st.tutorial.step = Math.max(1, Math.min(9, a.step | 0));
    ev.push({ type: "tutorialStep", step: st.tutorial.step });
    return { ok: true };
  };

  // 호스트 전용: 좌석 바꾸기(온라인 손님이 나가면 AI로, 돌아오면 remote로). 차례와 상관없이 받는다.
  H.seat = function (st, a, ev) {
    var F = st.factions[a.seat];
    if (!F) return fail("badSeat");
    if (["human", "ai", "remote"].indexOf(a.kind) < 0) return fail("badKind");
    F.kind = a.kind; if (a.name != null) F.name = String(a.name).slice(0, 12);
    if (a.diff && RU.DIFFICULTY[a.diff]) F.diff = a.diff;
    ev.push({ type: "seatChanged", seat: a.seat, kind: a.kind });
    return { ok: true };
  };
  /* ---------- 07 UX 새 행동 (ENGINE_API.md 13.8) ---------- */
  function enemyNear(st, f, c) {
    var W = S().W(), CB = L("eng.combat"), near = [c].concat(W.land[c], W.strait[c], W.sea[c]);
    return st.units.some(function (x) { return x.f !== f && !RU.UNITS[x.t].civilian && near.indexOf(x.at) >= 0 && CB.atWar(st, x.f, f); });
  }
  function wake(st, u, why, ev) {
    delete u.hold;
    if (ev) ev.push({ type: "unitWoke", f: u.f, unit: u.id, ut: u.t, city: u.at, why: why });
  }
  // 계속 지키기: {unit, hold:true|false} → u.hold = 1(풀면 필드 삭제). nextActions·순환에서 빠짐. 적이 오거나 전쟁이 나면 저절로 풂(unitWoke)
  H.unitHold = function (st, a, ev) {
    var u = S().unitById(st, a.unit);
    if (!u || u.f !== a.f) return fail("notYourUnit");
    if (a.hold) u.hold = 1; else delete u.hold;
    ev.push({ type: "unitHold", f: a.f, unit: u.id, hold: !!a.hold });
    return { ok: true };
  };
  // 연구 예약: {tech} → F.rplan = 목표까지 안 배운 선행 길(시대·번호 순, 목표 포함). 연구가 비었으면 길에서 지금 가능한 첫 기술을 바로 고름.
  //   기술을 마칠 때마다 다음 계획 기술을 저절로 고름(tech.nextFromPlan). 손 research로 벗어나면 지움(H.research).
  H.researchGoal = function (st, a, ev) {
    var F = st.factions[a.f], TE = L("eng.tech"), t = a.tech;
    if (!RU.TECHS[t]) return fail("noTech");
    if (F.techs[t]) return fail("done");
    var acc = {};
    (function walk(x) { if (acc[x] || F.techs[x]) return; acc[x] = 1; RU.TECHS[x].pre.forEach(walk); })(t);
    var plan = Object.keys(acc).map(Number).sort(function (x, y) { return RU.TECHS[x].era - RU.TECHS[y].era || x - y; });
    F.rplan = plan;
    ev.push({ type: "researchPlan", f: a.f, tech: t, plan: plan.slice() });
    TE.nextFromPlan(st, a.f, ev);
    return { ok: true, plan: plan };
  };
  // 교사 마무리: {turn} → limits.turns = turn (st.turn ≤ turn ≤ 원래 턴 수). 원래 턴 수를 주면 마무리 취소.
  //   차례와 상관없이 받는 메타 행동(HOST). 온라인 방은 호스트만(net GUEST_TYPES에 없음), 혼자·핫시트는 누구나.
  H.endAt = function (st, a, ev) {
    var turn = a.turn, orig = st.endAt ? st.endAt.orig : st.limits.turns;
    if (a.f == null || !st.factions[a.f]) return fail("badSeat");
    if (typeof turn !== "number" || turn !== Math.floor(turn)) return fail("badTurn");
    if (turn < st.turn || turn > orig) return fail("badTurn", { min: st.turn, max: orig });
    if (turn === orig) delete st.endAt;
    else st.endAt = { turn: turn, orig: orig, by: a.f, at: st.turn };
    st.limits.turns = turn;
    var e = { type: "endSet", f: a.f, turn: turn, cancel: turn === orig };
    ev.push(e); S().pushLog(st, Object.assign({ t: "endSet" }, e));
    return { ok: true };
  };

  var GOODS_EV = { cityGained: 1, capture: 1, routeOpened: 1, dealDone: 1, turnStart: 1 };
  // 차례·사건 선택과 상관없이 받는 행동(호스트 화면·교사 메뉴)
  var HOST = { seat: 1, endAt: 1 };
  var ALWAYS = { eventChoice: 1 };

  function applyMut(st, a) {
    if (!a || !H[a.type]) return fail("badAction");
    if (st.phase === "over") return fail("gameOver");
    if (HOST[a.type]) {
      var hev = [], hr = H[a.type](st, a, hev);
      if (hr.ok) { st.seq++; hr.events = hev; } else hr.events = [];
      return hr;
    }
    if (a.f !== st.cur) return fail("notYourTurn");
    if (!st.factions[a.f] || !st.factions[a.f].alive) return fail("eliminated");
    if (st.phase === "choice" && !ALWAYS[a.type]) return fail("choiceFirst", { id: st.pendingChoice[a.f] && st.pendingChoice[a.f].id });
    L("eng.trade").invalidate();
    var ev = [];
    var r;
    try { r = H[a.type](st, a, ev); }
    catch (e) { throw e; }
    if (!r || !r.ok) { r = r || fail("unknown"); r.events = []; L("eng.trade").invalidate(); return r; }
    st.seq++;
    if (st.factions[a.f] && st.factions[a.f].alive && st.phase !== "over") updateSeen(st, st.cur);
    // 07 UX: 새로 가진 특산물·권역 세트(G5) — 특산물이 늘 수 있는 행동 뒤에만(고을 얻음·무역로·거래·턴 시작의 무역로 재개), 수업 목표 도장(G3)
    if (ev.some(function (e) { return GOODS_EV[e.type]; })) L("eng.trade").trackGoods(st, ev);
    L("eng.victory").trackLesson(st, ev);
    r.events = ev;
    return r;
  }

  function apply(st, a) {
    var s2 = S().clone(st);
    var r = applyMut(s2, a);
    if (!r.ok) return { state: st, events: [{ type: "rejected", why: r.why, action: a && a.type }], ok: false, why: r.why, detail: r };
    var out = { state: s2, events: r.events, ok: true };
    if (r.accept != null) out.accept = r.accept;
    if (r.correct != null) out.correct = r.correct;
    return out;
  }

  /* ---------- 조회 ---------- */
  function todo(st, f) {
    var F = st.factions[f];
    return {
      noResearch: !F.research && L("eng.tech").available(st, f).length > 0,
      queueEmpty: F.queue.length === 0,
      unitsToMove: st.units.filter(function (u) { return u.f === f && u.mv > 0 && !u.acted && !u.moved; }).length,
      proposals: st.proposals.filter(function (p) { return p.to === f; }).length,
      choice: !!st.pendingChoice[f],
      dailyQuiz: !F.dailyQuiz,
      settleLeft: Math.max(0, settleLimit(st, f) - F.settles),
      cultureSettleReady: !F.cultureSettleUsed && F.cult >= L("eng.culture").cultureSettleCost(st, f) && cultureTargets(st, f).length > 0
    };
  }

  function legal(st, f) {
    var CB = L("eng.combat"), TR = L("eng.trade"), TE = L("eng.tech"), CU = L("eng.culture"), DI = L("eng.diplomacy"), F = st.factions[f];
    if (st.phase === "choice") return { phase: "choice", eventChoice: st.pendingChoice[f] };
    var units = st.units.filter(function (u) { return u.f === f; }).map(function (u) {
      var o = { id: u.id, t: u.t, at: u.at, hp: u.hp, mv: u.mv, moves: CB.reachable(st, u.id), attacks: CB.attackTargets(st, u.id) };
      if (u.t === "merchant") {
        var ch = TR.checkRoute(st, u.id); o.route = ch.ok ? ch.preview : { why: ch.why };
        o.goal = u.goal != null ? u.goal : null;
        if (u.goal != null) { var pl = TR.merchantPlan(st, u.id); o.eta = pl.ok ? pl.eta : -1; }
      }
      return o;
    });
    var others = st.factions.map(function (O, o) {
      if (o === f) return null;
      var c = DI.canDeclareWar(st, f, o);
      return { f: o, status: DI.status(st, f, o), canDeclareWar: c.ok };
    }).filter(Boolean);
    return {
      phase: st.phase, units: units,
      settle: F.settles < settleLimit(st, f) ? settleTargets(st, f) : [], settleLeft: settleLimit(st, f) - F.settles,
      cultureSettle: !F.cultureSettleUsed ? { cost: CU.cultureSettleCost(st, f), have: F.cult, targets: cultureTargets(st, f) } : null,
      research: TE.available(st, f), policies: RU.POLICY.order.map(function (id) { var c = CU.checkPolicy(st, f, id, F.policies[0]); return { id: id, ok: c.ok, why: c.why || null, cost: c.cost || CU.policyCost(st, f, F.policies.length >= CU.policySlots(st, f)) }; }),
      policySlots: CU.policySlots(st, f), diplomacy: others,
      proposals: st.proposals.filter(function (p) { return p.to === f; }),
      dailyQuiz: !F.dailyQuiz, boost: F.research ? TE.canBoost(st, f, F.research) : { ok: false, why: "notResearching" },
      todo: todo(st, f)
    };
  }

  /* 이번 라운드 사건을 좌석 f에게 어떻게 알릴지(2026-12-07): 선택지를 골라야 하면 "dialog"(대화상자), 아니면 "band"(띠 알림 + 일지).
   * → {id, mode, choice(카드에 선택지가 있나), mine(이 좌석이 고를 차례)} 또는 null(이번 라운드 사건 없음) */
  function eventNotice(st, f) {
    var ev = st.event;
    if (!ev || ev.turn !== st.turn) {
      if (st.pendingChoice && st.pendingChoice[f]) return { id: st.pendingChoice[f].id, mode: "dialog", choice: true, mine: true };
      return null;
    }
    var EVM = L("eng.events"), card = EVM.CARDS[ev.id] || {};
    var mine = !!(st.pendingChoice && st.pendingChoice[f]);
    return { id: ev.id, mode: mine ? "dialog" : "band", choice: !!card.choice, mine: mine };
  }

  /* 튜토리얼 8단계 중 상태로 알 수 있는 조건(1·8은 화면 조작이라 UI가 판단) */
  function tutorialStatus(st, f) {
    var F = st.factions[f], TR = L("eng.trade");
    var marketQ = F.queue.some(function (q) { return q.kind === "bld" && q.id === "market"; }) || S().citiesOf(st, f).some(function (c) { return st.bld[c].market; });
    var anyQ = F.queue.length > 0 || S().citiesOf(st, f).some(function (c) { return Object.keys(st.bld[c]).length > 0; });
    var treaty = st.factions.some(function (O, o) { return o !== f && S().rel(st, f, o) && S().rel(st, f, o).trade; });
    return { 1: null, 2: S().citiesOf(st, f).length >= 2, 3: marketQ || anyQ, 4: !!F.research || Object.keys(F.techs).length > ((st.tutorial && (RU.MODES.tutorial.start || {}).techs) || []).length,
             5: TR.activeRoutes(st, f).length > 0, 6: treaty, 7: F.tot.captures > 0, 8: null };
  }

  return { applyMut: applyMut, apply: apply, tutorialStatus: tutorialStatus, eventNotice: eventNotice, startTurn: startTurn, beginTurn: beginTurn, endTurn: endTurn, takeCity: takeCity,
           settleTargets: settleTargets, settleCost: settleCost, settleLimit: settleLimit, settleVia: settleVia,
           cultureTargets: cultureTargets, visibleSet: visibleSet, fog: fog, legal: legal, todo: todo, HANDLERS: H };
});

/* ---------- 정면 묶음: K.require("engine") ---------- */
K.define("engine", function (K) {
  "use strict";
  var S = K.require("eng.state"), A = K.require("eng.apply"), RU = K.require("eng.rules");
  function m(n) { return K.require(n); }
  // 07 UX 새 행동(unitHold · researchGoal · endAt)은 이 파일 H에 있다(ux.js 없이도 동작). ux.js는 조회만.
  return {
    version: "ngf-engine-1", SAVE_VERSION: RU.SAVE_VERSION, rules: RU,
    init: S.init, W: S.W, newGame: S.newGame, apply: A.apply, applyMut: A.applyMut,
    clone: S.clone, save: S.save, load: S.load, hash: S.hash,
    legal: A.legal, todo: A.todo, fog: A.fog, settleTargets: A.settleTargets, cultureTargets: A.cultureTargets, settleCost: A.settleCost,
    income: function (st, f) { return m("eng.yields").income(st, f); },
    cityYield: function (st, f, c) { return m("eng.yields").cityYield(st, f, c); },
    baseYield: function (c) { return m("eng.yields").baseYield(c); },
    happiness: function (st, f) { return m("eng.yields").happiness(st, f); },
    reachable: function (st, u) { return m("eng.combat").reachable(st, u); },
    attackTargets: function (st, u) { return m("eng.combat").attackTargets(st, u); },
    previewCombat: function (st, u, c) { return m("eng.combat").previewCombat(st, u, c); },
    goodsOf: function (st, f) { return m("eng.trade").goodsOf(st, f); },
    checkRoute: function (st, u, to) { return m("eng.trade").checkRoute(st, u, to); },
    routeCandidates: function (st, f, home, mk, n) { return m("eng.trade").routeCandidates(st, f, home, mk, n); },
    bestRoutes: function (st, f, n) { return m("eng.trade").bestRoutes(st, f, n); },
    routeValue: function (st, r) { return m("eng.trade").routeValue(st, r); },
    routeCapacity: function (st, f) { return m("eng.trade").capacity(st, f); },
    monopolyStatus: function (st) { return m("eng.trade").monopolyStatus(st); },
    techTree: function (st, f) { return m("eng.tech").tree(st, f); },
    buildOptions: function (st, f, c) { return m("eng.culture").buildOptions(st, f, c); },
    buyPrice: function (st, f, i) { return m("eng.culture").buyPrice(st, f, i); },
    cultureScore: function (st, f) { return m("eng.culture").cultureScore(st, f); },
    diploStatus: function (st, a, b) { return m("eng.diplomacy").status(st, a, b); },
    favor: function (st, a, b) { return m("eng.diplomacy").favor(st, a, b); },
    evaluateDeal: function (st, ai, from, give, get) { return m("eng.diplomacy").evaluate(st, ai, from, give, get); },
    victoryProgress: function (st, f) { return m("eng.victory").progress(st, f); },
    score: function (st, f) { return m("eng.victory").score(st, f); },
    eventCards: function () { return m("eng.events").CARDS; },
    pickQuiz: function (st, f, kind) { return pickQuiz(st, f, kind); },
    tutorialStatus: A.tutorialStatus,
    eventNotice: A.eventNotice,
    merchantPlan: function (st, u, to) { return m("eng.trade").merchantPlan(st, u, to); },
    tutorialWeak: function (st) { return st.weak ? st.weak.city : null; },
    // 07 UX 개편(engine/ux.js, ENGINE_API.md 13장)
    nextActions: function (st, f, o) { return m("eng.ux").nextActions(st, f, o); },
    buildPreview: function (st, f, item, at) { return m("eng.ux").buildPreview(st, f, item, at); },
    incomeGroups: function (st, f) { return m("eng.ux").incomeGroups(st, f); },
    suggest: function (st, f, kind, n) { return m("eng.ux").suggest(st, f, kind, n); },
    lessonGoal: function (st, f, id) { return m("eng.ux").lessonGoal(st, f, id); },
    codex: function (st, f) { return m("eng.ux").codex(st, f); },
    eventArea: function (st, id) { return m("eng.ux").eventArea(st, id); },
    regionOfCity: function (c) { return m("eng.trade").regionOfCity(c); },
    regionGoods: function (rid) { return m("eng.trade").regionGoods(rid); },
    ai: {
      runTurn: function (st, opts) { return m("eng.ai").runTurn(st, opts); },
      planTurn: function (st, opts) { return m("eng.ai").planTurn(st, opts); }
    }
  };
  // 결정적 문항 고르기(상태를 바꾸지 않음). kind "boost"면 연구 중인 기술의 영역, "daily"면 아무 영역.
  function pickQuiz(st, f, kind) {
    var W = S.W(), F = st.factions[f], pool;
    if (kind === "boost" && F.research) pool = W.quiz.byDomain[RU.TECHS[F.research].domain] || [];
    else { pool = []; for (var d in W.quiz.byDomain) pool = pool.concat(W.quiz.byDomain[d]); pool.sort(); }
    if (!pool.length) return null;
    var used = {}; F.quizLog.forEach(function (q) { if (q.qid) used[q.qid] = 1; });
    var fresh = pool.filter(function (q) { return !used[q]; });
    var list = fresh.length ? fresh : pool;
    var h = K.require("rng").seed(st.seed + ":" + f + ":" + st.turn + ":" + kind);
    return list[h % list.length];
  }
});
