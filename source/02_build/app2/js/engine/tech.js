/* engine/tech.js — 기술 24·시대·국토 부스트 (01_plan 4.9)
 *   var TE = K.require("eng.tech")
 *   TE.cost(st, f, t)        TE.available(st, f) → [기술 번호]     TE.canResearch(st, f, t) → {ok, why}
 *   TE.tree(st, f)           → [{id, era, pre, state:"done"|"doing"|"open"|"locked", cost, prog, boostUsed, boostRetryAt, domain}]
 *   TE.addScience(st, f, n, ev)   연구 진행(넘친 과학은 sciBank)
 *   TE.applyBoost(st, f, t, correct, ev)
 *   TE.nextFromPlan(st, f, ev)   연구 예약(F.rplan, 07 UX researchGoal)에서 다음 기술 자동 선택(complete 끝에서 부름)
 */
K.define("eng.tech", function (K) {
  "use strict";
  var RU = K.require("eng.rules");
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }
  var IDS = Object.keys(RU.TECHS).map(Number).sort(function (a, b) { return a - b; });

  function cost(st, f, t) {
    // techMul: 판 모드별 기술 비용 배율(큰 판 grand만 씀, 없으면 1 — 다른 모드는 그대로). 배열이면 시대별 [_, 1시대, 2시대, 3시대, 4시대]
    var era = RU.TECHS[t].era, tm = (RU.MODES[st.mode] && RU.MODES[st.mode].techMul) || 1;
    if (typeof tm !== "number") tm = tm[era] || 1;
    return Math.max(1, Math.round(RU.TECH_COST[era] * st.limits.costMul * tm * ((RU.TECH_DISCOUNT || {})[t] || 1)));
  }
  function canResearch(st, f, t) {
    var T = RU.TECHS[t], F = st.factions[f];
    if (!T) return { ok: false, why: "noTech" };
    if (F.techs[t]) return { ok: false, why: "done" };
    if (T.era > F.era) return { ok: false, why: "era" };
    for (var i = 0; i < T.pre.length; i++) if (!F.techs[T.pre[i]]) return { ok: false, why: "prereq", need: T.pre[i] };
    if (T.policies && F.policyAdopted < T.policies) return { ok: false, why: "policies", need: T.policies };
    return { ok: true };
  }
  function available(st, f) { return IDS.filter(function (t) { return canResearch(st, f, t).ok; }); }

  function tree(st, f) {
    var F = st.factions[f];
    return IDS.map(function (t) {
      var T = RU.TECHS[t], ch = canResearch(st, f, t);
      return {
        id: t, era: T.era, pre: T.pre.slice(), domain: T.domain, cost: cost(st, f, t), prog: F.prog[t] || 0,
        state: F.techs[t] ? "done" : F.research === t ? "doing" : ch.ok ? "open" : "locked", why: ch.ok ? null : ch.why,
        boostUsed: F.boost[t] === "used", boostRetryAt: typeof F.boost[t] === "number" ? F.boost[t] : 0
      };
    });
  }

  function complete(st, f, t, ev) {
    var F = st.factions[f];
    F.techs[t] = 1; delete F.prog[t];
    if (F.research === t) F.research = null;
    var e = { type: "techDone", f: f, tech: t };
    ev.push(e); S().pushLog(st, Object.assign({ t: "techDone" }, e));
    // 「장터와 보부상」을 마치면 보부상 1명이 찾아온다(rules MERCHANT_GIFT — 초반에 무역이 보이게)
    var G = RU.MERCHANT_GIFT;
    if (G && G.tech === t) {
      var at = L("eng.culture").placeUnit(st, f, { kind: "unit", id: "merchant", mk: G.mk, city: F.capital });
      if (at != null && st.owner[F.capital] === f) {
        var u = S().addUnit(st, f, "merchant", at, { mk: G.mk, tier: RU.MERCHANTS[G.mk].tier, home: F.capital });
        u.mv = 0;
        var eg = { type: "unitBuilt", f: f, city: at, unit: u.id, ut: "merchant", mk: G.mk, gift: true };
        ev.push(eg); S().pushLog(st, Object.assign({ t: "merchantGift" }, eg));
      }
    }
    // 시대
    var cur = F.era, done = 0;
    IDS.forEach(function (x) { if (RU.TECHS[x].era === cur && F.techs[x]) done++; });
    if (cur < 4 && done >= RU.ERA_NEED) {
      F.era = cur + 1;
      var e2 = { type: "eraUp", f: f, era: F.era };
      ev.push(e2); S().pushLog(st, Object.assign({ t: "eraUp" }, e2));
      // 3시대 정책 칸 +1 은 culture.slots가 era로 계산
    }
    nextFromPlan(st, f, ev);
  }

  /* 연구 예약(07 UX researchGoal): F.rplan = 목표까지 선행 길. 기술을 마칠 때마다 다 배운 것을 빼고,
   * 연구가 비었으면 계획에서 지금 연구할 수 있는 첫 기술을 저절로 고른다(이벤트 researchSet{auto:true}). 계획이 비면 지움. AI는 rplan을 쓰지 않음. */
  function nextFromPlan(st, f, ev) {
    var F = st.factions[f];
    if (!F.rplan) return null;
    F.rplan = F.rplan.filter(function (x) { return !F.techs[x]; });
    if (!F.rplan.length) { delete F.rplan; return null; }
    if (F.research) return null;
    var nx = F.rplan.filter(function (x) { return canResearch(st, f, x).ok; })[0];
    if (nx == null) return null;
    setResearch(st, f, nx);
    if (ev) ev.push({ type: "researchSet", f: f, tech: nx, auto: true });
    return nx;
  }

  function addScience(st, f, n, ev) {
    var F = st.factions[f];
    if (!F.research) { F.sciBank += n; return; }
    var t = F.research;
    F.prog[t] = (F.prog[t] || 0) + n + F.sciBank; F.sciBank = 0;
    var c = cost(st, f, t);
    if (F.prog[t] >= c) {
      var over = F.prog[t] - c;
      complete(st, f, t, ev);
      F.sciBank += over;
    }
  }

  function setResearch(st, f, t) {
    var F = st.factions[f];
    F.research = t;
    if (F.sciBank) { F.prog[t] = (F.prog[t] || 0) + F.sciBank; F.sciBank = 0; }
  }

  function applyBoost(st, f, t, correct, ev) {
    var F = st.factions[f];
    if (correct) {
      F.boost[t] = "used";
      var add = Math.round(cost(st, f, t) * RU.BOOST.share);
      F.prog[t] = (F.prog[t] || 0) + add;
      ev.push({ type: "boost", f: f, tech: t, add: add, correct: true });
      if (F.prog[t] >= cost(st, f, t)) { var over = F.prog[t] - cost(st, f, t); complete(st, f, t, ev); F.sciBank += over; }
    } else {
      F.boost[t] = st.turn + RU.BOOST.retryTurns;
      ev.push({ type: "boost", f: f, tech: t, correct: false, retryAt: F.boost[t] });
    }
  }
  function canBoost(st, f, t) {
    var F = st.factions[f];
    if (F.research !== t) return { ok: false, why: "notResearching" };
    if (F.boost[t] === "used") return { ok: false, why: "boostUsed" };
    if (typeof F.boost[t] === "number" && st.turn < F.boost[t]) return { ok: false, why: "boostWait", at: F.boost[t] };
    return { ok: true };
  }

  function count(st, f) { return Object.keys(st.factions[f].techs).length; }

  return { IDS: IDS, cost: cost, canResearch: canResearch, available: available, tree: tree, addScience: addScience,
           setResearch: setResearch, applyBoost: applyBoost, canBoost: canBoost, complete: complete, count: count, nextFromPlan: nextFromPlan };
});
