/* engine/diplomacy.js — 외교 4상태·우호·제안/거래 (01_plan 4.12)
 *   var DI = K.require("eng.diplomacy")
 *   상태(st.rel["a-b"]): {contact, st:"none"|"peace"|"war"|"truce", trade, tradeSince, ally, truceUntil, warSince, lastWar, gifts:[{n, turn, from}]}
 *   DI.status(st, a, b)      → {contact, st, trade, ally, truceLeft, tradeTurns, favor (a가 b를 보는 값), mood:"warm"|"normal"|"cold"}
 *   DI.favor(st, a, b)       → {value, items}
 *   DI.checkProposal(st, from, to, give, get) → {ok, why}
 *   DI.evaluate(st, ai, from, give, get) → {accept, gain, cost, need, line}   (AI가 받는 쪽일 때)
 *   DI.canDeclareWar(st, f, o) → {ok, why}
 *   거래 항목: {k:"gold", n} {k:"gpt", n} {k:"good", g} {k:"truce"} {k:"trade"} {k:"ally"}
 *     give = 제안한 쪽이 주는 것, get = 받는 것. truce·trade·ally는 어느 쪽에 넣어도 같은 뜻(공동 합의).
 */
K.define("eng.diplomacy", function (K) {
  "use strict";
  var RU = K.require("eng.rules"), D = RU.DIPLO;
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }

  function peaceLocked(st, f) {
    var M = RU.MODES[st.mode];
    return !!(M.aiPeaceUntil && st.factions[f].kind === "ai" && st.turn <= M.aiPeaceUntil);
  }

  function updateContacts(st, ev) {
    var W = S().W(), nf = st.factions.length;
    var todo = false;
    for (var a0 = 0; a0 < nf && !todo; a0++) for (var b0 = a0 + 1; b0 < nf; b0++) if (!st.rel[a0 + "-" + b0].contact) { todo = true; break; }
    if (!todo) return;
    // 만남 거리(rules DIPLO.contactRange): 내 고을에서 그 고을 수 안(뭍·해협·뱃길), 부대는 contactUnitRange(뭍)
    var R = D.contactRange || 1, RUn = D.contactUnitRange || 1;
    var near = [], own = [];
    for (var f = 0; f < nf; f++) { near.push({}); own.push([]); }
    for (var i = 0; i < W.n; i++) { var o = st.owner[i]; if (o >= 0) own[o].push(i); }
    var nbAll = function (x) { return W.land[x].concat(W.strait[x], W.sea[x]); };
    for (f = 0; f < nf; f++) {
      if (!own[f].length) continue;
      var dd = S().bfs(own[f], nbAll, R);
      for (i = 0; i < W.n; i++) if (dd[i] >= 0) near[f][i] = 1;
    }
    st.units.forEach(function (u) {
      if (RUn <= 1) { near[u.f][u.at] = 1; W.land[u.at].forEach(function (j) { near[u.f][j] = 1; }); return; }
      var du = S().bfs(u.at, function (x) { return W.land[x]; }, RUn);
      for (var k = 0; k < W.n; k++) if (du[k] >= 0) near[u.f][k] = 1;
    });
    for (var a = 0; a < nf; a++) for (var b = a + 1; b < nf; b++) {
      var r = st.rel[a + "-" + b];
      if (r.contact || !st.factions[a].alive || !st.factions[b].alive) continue;
      var met = false;
      for (var c = 0; c < W.n && !met; c++) {
        if ((st.owner[c] === b && near[a][c]) || (st.owner[c] === a && near[b][c])) met = true;
      }
      if (!met) met = st.units.some(function (u) { return (u.f === a && near[b][u.at]) || (u.f === b && near[a][u.at]); });
      if (met) {
        r.contact = true; r.st = "peace";
        var e = { type: "contact", a: a, b: b };
        if (ev) ev.push(e); S().pushLog(st, Object.assign({ t: "contact" }, e));
      }
    }
  }

  function borderPairs(st, a, b) {
    var W = S().W(), n = 0;
    for (var i = 0; i < W.n; i++) {
      if (st.owner[i] !== a) continue;
      W.land[i].forEach(function (j) { if (st.owner[j] === b) n++; });
    }
    return n;
  }

  function scoreOf(st, f) { return L("eng.victory").score(st, f).total; }

  /* [GRAND 2026-12-08] 크게 앞선 세력(문명 시리즈의 "선두 견제") — 판 모드에 AI 행동 표(RU.MODES[mode].ai.runaway)가 있을 때만.
   *   고을 수가 runaway.min 이상이고, 살아 있는 다른 세력 평균의 runaway.ratio배 이상인 세력 하나(가장 큰 쪽, 같으면 번호 작은 쪽). 없으면 −1.
   *   조회만(상태·난수 안 씀) — AI 판단과 제안 평가가 같이 쓴다. 다른 모드는 늘 −1. */
  function runaway(st) {
    var GA = (RU.MODES[st.mode] || {}).ai;
    if (!GA || !GA.runaway) return -1;
    var nf = st.factions.length, n = [], i;
    for (i = 0; i < nf; i++) n.push(0);
    for (i = 0; i < st.owner.length; i++) if (st.owner[i] >= 0) n[st.owner[i]]++;
    var X = -1;
    for (i = 0; i < nf; i++) if (st.factions[i].alive && (X < 0 || n[i] > n[X])) X = i;
    if (X < 0 || n[X] < GA.runaway.min) return -1;
    var sum = 0, k = 0;
    for (i = 0; i < nf; i++) if (i !== X && st.factions[i].alive) { sum += n[i]; k++; }
    if (!k) return -1;
    return n[X] >= GA.runaway.ratio * (sum / k) ? X : -1;
  }

  function favor(st, a, b) {
    var r = S().rel(st, a, b), items = [], v = 0;
    function add(x, src) { if (!x) return; v += x; items.push({ v: x, src: src }); }
    var A = st.factions[a];
    add(D.favorBase[A.persona] || 0, "성격");
    var routes = st.routes.filter(function (x) { return (x.f === a && st.owner[x.to] === b) || (x.f === b && st.owner[x.to] === a); }).length;
    add(Math.min(D.favorRouteMax, D.favorRoute * routes), "서로 잇는 무역로");
    var common = false;
    for (var c = 0; c < st.factions.length; c++) {
      if (c === a || c === b || !st.factions[c].alive) continue;
      var ra = S().rel(st, a, c), rb = S().rel(st, b, c);
      if (ra && rb && ra.st === "war" && rb.st === "war") common = true;
    }
    if (common) add(D.favorCommonEnemy, "공동의 적");
    add(Math.max(D.favorBorderMax, D.favorBorder * borderPairs(st, a, b)), "맞닿은 국경");
    if (r && (r.st === "war" || st.turn - r.lastWar <= D.recentWarTurns)) add(D.favorRecentWar, "최근 전쟁");
    var sa = scoreOf(st, a), sb = scoreOf(st, b);
    var lead = true;
    for (c = 0; c < st.factions.length; c++) if (c !== b && st.factions[c].alive && scoreOf(st, c) > sb) lead = false;
    if (lead && sb - sa >= D.leaderGap) add(D.favorLeader, "점수 1위 견제");
    var g = 0;
    (r ? r.gifts : []).forEach(function (x) {
      if (x.from !== b) return;
      var age = st.turn - x.turn; if (age >= D.giftDecay) return;
      g += D.giftPer * (x.n / D.giftDiv) * (1 - age / D.giftDecay);
    });
    add(Math.round(Math.min(D.giftMax, g) * 10) / 10, "받은 선물");
    var B = st.factions[b];
    if (B.betrayTurn && st.turn - B.betrayTurn < 20) add(D.breakAlliance, "동맹을 깬 적");
    v = Math.max(-20, Math.min(20, Math.round(v * 10) / 10));
    return { value: v, items: items };
  }

  function status(st, a, b) {
    var r = S().rel(st, a, b);
    if (!r) return null;
    var fv = favor(st, a, b).value;
    return {
      contact: r.contact, st: r.st, trade: r.trade, ally: r.ally,
      truceLeft: r.st === "truce" ? Math.max(0, r.truceUntil - st.turn + 1) : 0,
      tradeTurns: r.trade ? st.turn - r.tradeSince : 0, favor: fv,
      mood: fv >= 5 ? "warm" : fv <= -3 ? "cold" : "normal"
    };
  }

  function noteHostility(st, a, b) { var r = S().rel(st, a, b); if (r) r.lastWar = st.turn; }

  function canDeclareWar(st, f, o) {
    if (f === o || !st.factions[o] || !st.factions[o].alive) return { ok: false, why: "badTarget" };
    var r = S().rel(st, f, o);
    if (!r.contact) return { ok: false, why: "noContact" };
    if (r.st === "war") return { ok: false, why: "alreadyWar" };
    if (r.st === "truce" && r.truceUntil >= st.turn) return { ok: false, why: "truce" };
    if (peaceLocked(st, f)) return { ok: false, why: "tutorialPeace" };
    return { ok: true };
  }

  function setWar(st, f, o, ev, joined) {
    var r = S().rel(st, f, o);
    var wasAlly = r.ally;
    r.st = "war"; r.trade = false; r.ally = false; r.warSince = st.turn; r.lastWar = st.turn; r.warn = null;
    if (wasAlly) st.factions[f].betrayTurn = st.turn;
    st.stats.wars = (st.stats.wars || 0) + 1;
    var e = { type: "war", f: f, to: o, joined: !!joined, brokeAlliance: wasAlly };
    ev.push(e); S().pushLog(st, Object.assign({ t: "war" }, e));
  }

  function declareWar(st, f, o, ev) {
    setWar(st, f, o, ev, false);
    // o의 동맹은 함께 전쟁
    for (var c = 0; c < st.factions.length; c++) {
      if (c === f || c === o || !st.factions[c].alive) continue;
      var rc = S().rel(st, c, o), rf = S().rel(st, c, f);
      if (rc.ally && rf.contact && !rf.ally && rf.st !== "war") setWar(st, c, f, ev, true);
    }
    L("eng.trade").refreshRoutes(st, ev);
  }

  function roundTick(st, ev) {
    for (var k in st.rel) {
      var r = st.rel[k];
      if (r.st === "truce" && st.turn > r.truceUntil) {
        r.st = "peace";
        var ab = k.split("-").map(Number);
        var e = { type: "truceEnd", a: ab[0], b: ab[1] };
        ev.push(e); S().pushLog(st, Object.assign({ t: "truceEnd" }, e));
      }
      r.gifts = r.gifts.filter(function (g) { return st.turn - g.turn < D.giftDecay; });
    }
  }

  /* ---------- 제안·거래 ---------- */
  function hasKind(list, k) { return list.some(function (x) { return x.k === k; }); }

  function checkItems(st, giver, list) {
    var F = st.factions[giver], gold = 0, gpt = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it.k === "gold") { if (!(it.n > 0) || it.n !== Math.floor(it.n)) return "badAmount"; gold += it.n; }
      else if (it.k === "gpt") { if (!(it.n > 0) || it.n !== Math.floor(it.n)) return "badAmount"; gpt += it.n; }
      else if (it.k === "good") { if (!L("eng.trade").goodsOf(st, giver)[it.g]) return "noGood"; }
      else if (["truce", "trade", "ally"].indexOf(it.k) < 0) return "badItem";
    }
    if (gold > F.gold) return "needGold";
    if (gpt > 0 && gpt * 2 > Math.max(2, F.gold + 20)) return "needGold";
    return null;
  }

  function checkProposal(st, from, to, give, get) {
    give = give || []; get = get || [];
    if (from === to || !st.factions[to] || !st.factions[to].alive) return { ok: false, why: "badTarget" };
    if (!give.length && !get.length) return { ok: false, why: "empty" };
    var r = S().rel(st, from, to);
    if (!r.contact) return { ok: false, why: "noContact" };
    var all = give.concat(get);
    if (r.st === "war" && all.some(function (x) { return x.k !== "truce" && x.k !== "gold" && x.k !== "gpt"; })) return { ok: false, why: "atWar" };
    if (hasKind(all, "truce") && r.st !== "war") return { ok: false, why: "notAtWar" };
    if (hasKind(all, "trade") && (r.st !== "peace" || r.trade)) return { ok: false, why: r.trade ? "alreadyTrade" : "notPeace" };
    if (hasKind(all, "ally")) {
      if (r.ally) return { ok: false, why: "alreadyAlly" };
      if (!r.trade || st.turn - r.tradeSince < D.allianceTradeTurns) return { ok: false, why: "needTradeTurns", need: D.allianceTradeTurns };
    }
    if (st.proposals.some(function (p) { return p.from === from && p.to === to; })) return { ok: false, why: "pending" };
    var w1 = checkItems(st, from, give); if (w1) return { ok: false, why: w1 };
    var w2 = checkItems(st, to, get); if (w2) return { ok: false, why: w2 === "needGold" ? "theyNeedGold" : w2 === "noGood" ? "theyNoGood" : w2 };
    return { ok: true };
  }

  function stratNeeded(st, f, g) {
    var F = st.factions[f];
    if (F.era >= 3 && (g === "steel" || g === "petro" || g === "ship")) return true;
    if (g === "semi" && (F.techs[19] || F.techs[24])) return true;
    if (g === "timber" && F.techs[6]) return true;
    if (g === "coal" && F.era >= 2) return true;
    return false;
  }

  function itemValue(st, ai, other, it, receiving) {
    var W = S().W(), V = D.value;
    if (it.k === "gold") return it.n;
    if (it.k === "gpt") return it.n * RU.TRADE.gptTurns * V.gpt;
    if (it.k === "good") {
      var gd = W.goods[it.g]; if (!gd) return 0;
      var holder = receiving ? ai : other;
      var already = L("eng.trade").goodsOf(st, holder)[it.g];
      if (!receiving) return gd.grade === "사치" ? 6 : gd.grade === "전략" ? 8 : 4; // 빌려줘도 나는 그대로 가짐 → 작은 값
      if (already) return V.luxHave;
      if (gd.grade === "사치") return V.lux;
      if (gd.grade === "전략") return stratNeeded(st, ai, it.g) ? V.stratNeed : V.strat;
      return 12;
    }
    return 0;
  }

  function evaluate(st, ai, from, give, get) {
    // ai가 받는 쪽: gain = 제안자가 주는 것(give)의 가치, cost = ai가 주는 것(get)
    var A = st.factions[ai], fv = favor(st, ai, from).value, r = S().rel(st, ai, from);
    var wts = RU.AI.weights[A.persona] || RU.AI.weights.trade;
    var gain = 0, cost = 0, veto = null;
    give.forEach(function (x) { gain += itemValue(st, ai, from, x, true); });
    get.forEach(function (x) { cost += itemValue(st, ai, from, x, false); });
    var all = give.concat(get);
    if (hasKind(all, "trade")) {
      if (fv < 0 && A.persona !== "trade") veto = "cold";
      gain += 12 * wts.trade;
    }
    if (hasKind(all, "ally")) {
      var common = favor(st, ai, from).items.some(function (x) { return x.src === "공동의 적"; });
      // [GRAND] 공동 방어: 크게 앞선 세력이 둘 다 아니면 "공동의 위협"으로 보고 덜 친해도 동맹을 받는다(큰 판만)
      var GAc = ((RU.MODES[st.mode] || {}).ai || {}).coalition, rx = GAc ? runaway(st) : -1;
      var threatAlly = rx >= 0 && rx !== ai && rx !== from;
      if (threatAlly) common = true;
      if (fv < (threatAlly ? GAc.allyFavor : D.allianceFavor)) veto = "cold";
      gain += common ? 30 : 6;
    }
    if (hasKind(all, "truce")) {
      var CB = L("eng.combat");
      var ratio = CB.power(st, ai) / Math.max(1, CB.power(st, from));
      var losing = ratio < 0.8 || (A.lostTurns || []).filter(function (t) { return st.turn - t <= 6; }).length >= 2;
      if (A.persona === "war" && ratio >= 0.9) veto = "winning";        // 공격형은 밀리지 않는 한 휴전 안 받음
      else if (losing) gain += D.value.truceLosing; else if (ratio > 1.2) veto = "winning";
      // [GRAND] 싸움에 지친 공격자: 두 곳 이상과 싸우거나(한 전선에 힘을 모음) 전쟁이 truce.long턴 넘게 이어졌으면 이기고 있어도 휴전을 받는다
      var GAt = ((RU.MODES[st.mode] || {}).ai || {}).truce;
      if (GAt) {
        var nWar = 0;
        for (var c2 = 0; c2 < st.factions.length; c2++) if (c2 !== ai && st.factions[c2].alive && S().rel(st, ai, c2).st === "war") nWar++;
        if (nWar >= 2 || st.turn - r.warSince >= GAt.long) { if (veto === "winning") veto = null; if (!losing) gain += D.value.truceLosing; }
      }
      if (st.turn - r.warSince < 3) veto = veto || "tooSoon";
    }
    var need = cost * (D.acceptBase - fv / D.acceptDiv);
    var accept = !veto && gain >= need && gain > 0;
    if (!give.length && !hasKind(all, "trade") && !hasKind(all, "ally") && !hasKind(all, "truce")) accept = false;
    var line = accept ? (hasKind(all, "ally") ? "alliance" : "trade_accept") : "refuse";
    return { accept: accept, gain: Math.round(gain), cost: Math.round(cost), need: Math.round(need), favor: fv, veto: veto, line: line };
  }

  function execute(st, p, ev) {
    var from = p.from, to = p.to, A = st.factions[from], B = st.factions[to];
    var r = S().rel(st, from, to);
    function move(giver, recv, list) {
      var G = st.factions[giver], Rv = st.factions[recv];
      list.forEach(function (it) {
        if (it.k === "gold") { G.gold -= it.n; Rv.gold += it.n; r.gifts.push({ n: it.n, turn: st.turn, from: giver }); }
        else if (it.k === "gpt") st.deals.push({ kind: "gpt", from: giver, to: recv, n: it.n, until: st.turn + RU.TRADE.gptTurns });
        else if (it.k === "good") { Rv.licenses.push({ g: it.g, from: giver, until: st.turn + RU.TRADE.licenseTurns }); Rv.tot.goodsUsed[it.g] = 1; }
      });
    }
    move(from, to, p.give); move(to, from, p.get);
    var all = p.give.concat(p.get);
    if (hasKind(all, "truce")) { r.st = "truce"; r.truceUntil = st.turn + D.truceTurns; }
    if (hasKind(all, "trade")) { r.trade = true; r.tradeSince = st.turn; }
    if (hasKind(all, "ally")) r.ally = true;
    var e = { type: "dealDone", from: from, to: to, give: p.give, get: p.get };
    ev.push(e); S().pushLog(st, Object.assign({ t: "dealDone" }, e));
    L("eng.trade").refreshRoutes(st, ev);
    void A; void B;
  }

  return { peaceLocked: peaceLocked, updateContacts: updateContacts, favor: favor, status: status, noteHostility: noteHostility,
           canDeclareWar: canDeclareWar, declareWar: declareWar, roundTick: roundTick, checkProposal: checkProposal,
           evaluate: evaluate, execute: execute, borderPairs: borderPairs, itemValue: itemValue, runaway: runaway };
});
