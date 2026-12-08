/* engine/culture.js — 고을 건설(시설·부대·유산·프로젝트 대기열) + 정책·문화 개척·축제·문화 점수 (01_plan 4.7·4.10)
 *   var CU = K.require("eng.culture")
 *   CU.buildOptions(st, f, c)        → [{kind, id, mk?, level?, cost, ok, why?}]  고을 c에서 넣을 수 있는 것 전부(안 되는 것은 why)
 *   CU.checkItem(st, f, item)        → {ok, why?, cost}      item = {kind:"bld"|"unit"|"wonder"|"project", id, city, mk?}
 *   CU.itemCost(st, f, item)         CU.unitCap(st, f)     CU.slotsUsed(st, c)
 *   CU.policyCost(st, f, swap?)      CU.policySlots(st, f)    CU.checkPolicy(st, f, id, replace?)
 *   CU.cultureSettleCost(st, f)      CU.cultureScore(st, f)
 *   CU.runQueue(st, f, prod, ev)     (턴 시작에만)
 */
K.define("eng.culture", function (K) {
  "use strict";
  var RU = K.require("eng.rules");
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }
  function R(x) { return Math.floor(x + 0.5 + 1e-9); }

  function trait(st, f) { return (RU.FACTIONS[st.factions[f].id] || {}).trait || {}; }
  function goods(st, f) { return L("eng.trade").goodsOf(st, f); }

  function slotsUsed(st, c, f) {
    var B = st.bld[c], n = 0;
    RU.FAC_ORDER.forEach(function (id) { if (id !== "wall" && B[id]) n++; });
    if (f != null) st.factions[f].queue.forEach(function (q) {
      if (q.kind === "bld" && q.city === c && q.id !== "wall" && !B[q.id]) n++;
    });
    return n;
  }

  function combatCount(st, f) { return st.units.filter(function (u) { return u.f === f && !RU.UNITS[u.t].civilian; }).length; }
  function unitCap(st, f) { return RU.ECON.unitCapBase + Math.floor(S().citiesOf(st, f).length / RU.ECON.unitCapPerCities); }

  function bldLevelTarget(st, c, id) { var cur = st.bld[c][id] || 0; return cur + 1; }

  function itemCost(st, f, it) {
    var F = st.factions[f], cm = st.limits.costMul, tr = trait(st, f), g;
    if (it.kind === "bld") {
      var D = RU.FAC[it.id], lv = bldLevelTarget(st, it.city, it.id);
      var c = D.cost[lv - 1] * cm;
      if (it.id === "academy" && lv === 3 && tr.labCost) c *= tr.labCost;
      if (it.id === "academy" && lv === 2 && goods(st, f).display) c *= 0.8;
      if (it.id === "wall" && goods(st, f).limestone) c *= 0.7;
      return Math.max(1, R(c));
    }
    if (it.kind === "unit") {
      var U = RU.UNITS[it.id];
      var base = it.id === "merchant" ? RU.MERCHANTS[it.mk || "bobusang"].prod : U.cost;
      var m = cm;
      if (it.id !== "merchant") {
        if (tr.unitCost) m *= tr.unitCost;
        if (F.policies.indexOf("military_reform") >= 0) m *= RU.POLICY.list.military_reform.unitCost;
        g = goods(st, f);
        var miss = RU.MISSING_STRATEGIC_MUL;
        if (it.id === "navy" && !g.timber) m *= miss;
        if (F.era >= 3) {
          if ((it.id === "inf" || it.id === "art") && !g.steel) m *= miss;
          if (it.id === "cav" && !g.petro) m *= miss;
          if (it.id === "navy" && !g.ship) m *= miss;
        }
      }
      return Math.max(1, R(base * m));
    }
    if (it.kind === "wonder") return Math.max(1, R(RU.WONDERS[it.id].cost * cm));
    if (it.kind === "project") {
      if (it.id === "festival") return Math.max(1, R(RU.PROJECTS.festival.cost * cm * (tr.festivalCost || 1)));
      if (it.id === "satellite") {
        var v = L("eng.victory").thresholds(st, f).satellite;
        var gk = S().W().byKey[RU.PROJECTS.satellite.goheungKey];
        if (gk != null && st.owner[gk] === f) v *= RU.PROJECTS.satellite.goheung;
        if (goods(st, f).aero) v *= RU.PROJECTS.satellite.aero;
        return Math.max(1, R(v));
      }
      if (it.id === "expo") return 0;
    }
    return 9999;
  }

  function inQueue(st, f, pred) { return st.factions[f].queue.some(pred); }

  function checkItem(st, f, it) {
    var W = S().W(), F = st.factions[f];
    if (!it || !it.kind) return { ok: false, why: "badItem" };
    var c = it.city;
    if (it.kind !== "project" || it.id !== "expo") {
      if (c == null || st.owner[c] !== f) return { ok: false, why: "notYourCity" };
    }
    if (F.queue.length >= RU.ECON.queueMax && !(it.kind === "project" && it.id === "expo")) return { ok: false, why: "queueFull" };
    var C = c != null ? W.city[c] : null;
    if (it.kind === "bld") {
      var D = RU.FAC[it.id]; if (!D) return { ok: false, why: "badItem" };
      var cur = st.bld[c][it.id] || 0, lv = cur + 1;
      if (lv > D.cost.length) return { ok: false, why: "maxLevel" };
      if (inQueue(st, f, function (q) { return q.kind === "bld" && q.city === c && q.id === it.id; })) return { ok: false, why: "queued" };
      var t = D.tech[lv - 1]; if (t && !F.techs[t]) return { ok: false, why: "needTech", tech: t };
      if (cur === 0 && it.id !== "wall" && slotsUsed(st, c, f) >= RU.CITY_SLOTS) return { ok: false, why: "noSlot" };
      if (D.minPop && C.pop < D.minPop) return { ok: false, why: "needPop" };
      if (D.minPlain && C.terr.p < D.minPlain) return { ok: false, why: "needPlain" };
      if (D.coast && !C.coast) return { ok: false, why: "needCoast" };
      if (it.id === "orchard" && !C.goods.some(function (g) { var d = W.goods[g]; return d && D.goodsCat.indexOf(d.cat) >= 0; })) return { ok: false, why: "needGoods" };
      if (it.id === "mine" && !(C.mount >= D.minMount || C.goods.some(function (g) { var d = W.goods[g]; return d && D.goodsCat.indexOf(d.cat) >= 0; }))) return { ok: false, why: "needMountain" };
      if (it.id === "factory" && !(C.pop >= D.industryOrPop || RU.INDUSTRY_TAGS.some(function (x) { return C.ind[x]; }))) return { ok: false, why: "needIndustry" };
      if (D.needFestival && !C.festival) return { ok: false, why: "needFestival" };
      return { ok: true, cost: itemCost(st, f, it), level: lv };
    }
    if (it.kind === "unit") {
      var U = RU.UNITS[it.id]; if (!U) return { ok: false, why: "badItem" };
      if (it.id === "merchant") {
        var mk = it.mk || "bobusang", M = RU.MERCHANTS[mk];
        if (!M) return { ok: false, why: "badItem" };
        if (!F.techs[M.tech]) return { ok: false, why: "needTech", tech: M.tech };
        if (mk === "gaehangjang_sangdan" && !L("eng.trade").isTradePort(st, c)) return { ok: false, why: "needTradePort" };
        return { ok: true, cost: itemCost(st, f, it) };
      }
      if (U.tech && !F.techs[U.tech]) return { ok: false, why: "needTech", tech: U.tech };
      if (!(F.capital === c || st.bld[c].barracks || (it.id === "navy"))) return { ok: false, why: "needBarracks" };
      if (it.id === "navy" && !(C.coast && (st.bld[c].port || C.dataPort))) return { ok: false, why: "needPort" };
      var queued = F.queue.filter(function (q) { return q.kind === "unit" && q.id !== "merchant"; }).length;
      if (combatCount(st, f) + queued >= unitCap(st, f)) return { ok: false, why: "unitCap" };
      return { ok: true, cost: itemCost(st, f, it) };
    }
    if (it.kind === "wonder") {
      var WD = RU.WONDERS[it.id]; if (!WD) return { ok: false, why: "badItem" };
      if (st.wonders[it.id] != null) return { ok: false, why: "wonderTaken" };
      if (W.wonderCities[it.id].indexOf(c) < 0) return { ok: false, why: "wrongCity" };
      if (st.wonder[c]) return { ok: false, why: "cityHasWonder" };
      if (inQueue(st, f, function (q) { return q.kind === "wonder" && (q.id === it.id || q.city === c); })) return { ok: false, why: "queued" };
      return { ok: true, cost: itemCost(st, f, it) };
    }
    if (it.kind === "project") {
      if (it.id === "festival") {
        if (!C.festival) return { ok: false, why: "needFestival" };
        if (st.fest[c] > st.turn) return { ok: false, why: "cooldown", at: st.fest[c] };
        // [조정] 축제는 세력마다 한 번에 하나(진행 중이거나 대기열에 있으면 안 됨) — 축제만 줄줄이 넣는 문제
        if (F.festivalUntil >= st.turn || inQueue(st, f, function (q) { return q.kind === "project" && q.id === "festival"; })) return { ok: false, why: "festivalActive" };
        if (inQueue(st, f, function (q) { return q.kind === "project" && q.id === "festival" && q.city === c; })) return { ok: false, why: "queued" };
        return { ok: true, cost: itemCost(st, f, it) };
      }
      if (it.id === "satellite") {
        if (!F.techs[RU.PROJECTS.satellite.tech]) return { ok: false, why: "needTech", tech: 24 };
        if (st.bld[c].academy !== 3) return { ok: false, why: "needLab" };
        if (!goods(st, f).semi) return { ok: false, why: "needSemi" };
        if (F.satellite) return { ok: false, why: "done" };
        if (inQueue(st, f, function (q) { return q.id === "satellite"; })) return { ok: false, why: "queued" };
        return { ok: true, cost: itemCost(st, f, it) };
      }
      if (it.id === "expo") {
        var vp = L("eng.victory").progress(st, f).economy;
        if (F.expo) return { ok: false, why: "done" };
        if (!vp.ready) return { ok: false, why: "econNotReady" };
        var gc = L("eng.victory").thresholds(st, f).expo;
        if (F.gold < gc) return { ok: false, why: "needGold", gold: gc };
        return { ok: true, cost: 0, gold: gc };
      }
    }
    return { ok: false, why: "badItem" };
  }

  function buildOptions(st, f, c) {
    var out = [];
    RU.FAC_ORDER.forEach(function (id) { var it = { kind: "bld", id: id, city: c }; var ch = checkItem(st, f, it); out.push(mk(it, ch)); });
    ["inf", "cav", "art", "navy"].forEach(function (id) { var it = { kind: "unit", id: id, city: c }; out.push(mk(it, checkItem(st, f, it))); });
    RU.MERCHANT_ORDER.forEach(function (m) { var it = { kind: "unit", id: "merchant", mk: m, city: c }; out.push(mk(it, checkItem(st, f, it))); });
    RU.WONDER_ORDER.forEach(function (w) {
      if (S().W().wonderCities[w].indexOf(c) < 0) return;
      var it = { kind: "wonder", id: w, city: c }; out.push(mk(it, checkItem(st, f, it)));
    });
    ["festival", "satellite"].forEach(function (p) { var it = { kind: "project", id: p, city: c }; out.push(mk(it, checkItem(st, f, it))); });
    return out;
    function mk(it, ch) { var o = { kind: it.kind, id: it.id, city: c, ok: ch.ok, why: ch.why || null, cost: ch.cost != null ? ch.cost : itemCost(st, f, it) }; if (it.mk) o.mk = it.mk; if (ch.level) o.level = ch.level; if (ch.tech) o.tech = ch.tech; return o; }
  }

  /* ---------- 대기열 진행 ---------- */
  function placeUnit(st, f, it) {
    var CB = L("eng.combat"), probe = { id: -1, f: f, t: it.id, at: it.city, tier: it.mk ? RU.MERCHANTS[it.mk].tier : 0 };
    if (CB.canStand(st, probe, it.city, false)) return it.city;
    var W = S().W(), near = W.land[it.city];
    for (var i = 0; i < near.length; i++) if (st.owner[near[i]] === f && CB.canStand(st, probe, near[i], false)) return near[i];
    return null;
  }

  function finish(st, f, it, ev) {
    var F = st.factions[f], W = S().W();
    if (it.kind === "bld") {
      st.bld[it.city][it.id] = (st.bld[it.city][it.id] || 0) + 1;
      if (it.id === "wall") st.ghp[it.city] = Math.min(L("eng.combat").garrisonMax(st, it.city), st.ghp[it.city] + RU.FAC.wall.garrisonHp);
      return { type: "built", f: f, city: it.city, id: it.id, level: st.bld[it.city][it.id] };
    }
    if (it.kind === "unit") {
      var at = placeUnit(st, f, it);
      if (at == null) return null; // 자리가 없으면 다음 턴까지 기다림
      if (it.id !== "merchant") {
        var cap = unitCap(st, f);
        if (combatCount(st, f) >= cap) return null;
      }
      var extra = it.id === "merchant" ? { mk: it.mk || "bobusang", tier: RU.MERCHANTS[it.mk || "bobusang"].tier, home: it.city } : null;
      var u = S().addUnit(st, f, it.id, at, extra);
      u.mv = 0;
      return { type: "unitBuilt", f: f, city: at, unit: u.id, ut: u.t, mk: u.mk };
    }
    if (it.kind === "wonder") {
      st.wonders[it.id] = it.city; st.wonder[it.city] = it.id;
      // 같은 유산을 짓던 다른 세력의 진행은 사라짐
      st.factions.forEach(function (O, o) {
        if (o === f) return;
        var before = O.queue.length;
        O.queue = O.queue.filter(function (q) { return !(q.kind === "wonder" && q.id === it.id); });
        if (O.queue.length !== before) { ev.push({ type: "wonderLost", f: o, id: it.id, by: f }); S().pushLog(st, { t: "wonderLost", f: o, id: it.id, by: f }); }
      });
      return { type: "wonderBuilt", f: f, city: it.city, id: it.id };
    }
    if (it.kind === "project") {
      if (it.id === "festival") {
        var P = RU.PROJECTS.festival;
        F.cult += P.cult; F.tot.cult += P.cult; F.tot.festivals++;
        F.festivalUntil = st.turn + P.turns - 1;
        st.fest[it.city] = st.turn + P.cooldown;
        return { type: "festival", f: f, city: it.city, cult: P.cult };
      }
      if (it.id === "satellite") { F.satellite = st.turn; return { type: "satellite", f: f, city: it.city }; }
    }
    void W;
    return null;
  }

  function stillValid(st, f, it) {
    if (it.kind === "project" && it.id === "expo") return true;
    if (st.owner[it.city] !== f) return false;
    if (it.kind === "wonder" && st.wonders[it.id] != null) return false;
    if (it.kind === "bld") { var D = RU.FAC[it.id], cur = st.bld[it.city][it.id] || 0; if (cur >= D.cost.length) return false; }
    return true;
  }

  function runQueue(st, f, prod, ev) {
    var F = st.factions[f], left = prod, i = 0;
    F.queue = F.queue.filter(function (q) {
      var ok = stillValid(st, f, q);
      if (!ok) ev.push({ type: "queueDropped", f: f, item: { kind: q.kind, id: q.id, city: q.city } });
      return ok;
    });
    while (i < F.queue.length) {
      var q = F.queue[i];
      q.cost = itemCost(st, f, q);
      var need = Math.max(0, q.cost - q.prog);
      var put = Math.min(need, left);
      q.prog += put; left -= put;
      if (q.prog >= q.cost) {
        var e = finish(st, f, q, ev);
        if (e) { ev.push(e); S().pushLog(st, Object.assign({ t: e.type }, e)); F.queue.splice(i, 1); continue; }
        i++; continue; // 막힘(부대 자리 없음) — 다음 항목으로
      }
      break;
    }
    return left;
  }

  function buyItem(st, f, idx, ev) {
    var F = st.factions[f], q = F.queue[idx];
    q.cost = itemCost(st, f, q);
    var price = Math.max(0, q.cost - q.prog) * RU.ECON.buyGoldPerProd;
    if (q.kind === "unit" && q.id === "merchant") price = Math.min(price, Math.round(RU.MERCHANTS[q.mk || "bobusang"].gold * st.limits.costMul));
    var save = q.prog;
    q.prog = q.cost;
    var e = finish(st, f, q, ev);
    if (!e) { q.prog = save; return { ok: false, why: "noRoom" }; }
    F.gold -= price;
    F.queue.splice(idx, 1);
    e.bought = price;
    ev.push(e); S().pushLog(st, Object.assign({ t: e.type }, e));
    return { ok: true, price: price };
  }
  function buyPrice(st, f, idx) {
    var F = st.factions[f], q = F.queue[idx];
    if (!q) return null;
    if (q.kind === "wonder" || (q.kind === "project" && q.id === "satellite")) return null;
    var c = itemCost(st, f, q), price = Math.max(0, c - q.prog) * RU.ECON.buyGoldPerProd;
    if (q.kind === "unit" && q.id === "merchant") price = Math.min(price, Math.round(RU.MERCHANTS[q.mk || "bobusang"].gold * st.limits.costMul));
    return price;
  }

  /* ---------- 정책 ---------- */
  function policySlots(st, f) { return RU.POLICY.slots + (st.factions[f].era >= 3 ? RU.POLICY.era3Slot : 0); }
  function policyCost(st, f, swap) {
    var F = st.factions[f], c = (RU.POLICY.baseCost + RU.POLICY.perAdopted * F.policyAdopted) * st.limits.costMul;
    var jm = st.wonders.jongmyo; if (jm != null && st.owner[jm] === f) c *= RU.WONDERS.jongmyo.policyCost;
    if (swap) c *= RU.POLICY.swapMul;
    return Math.max(1, R(c));
  }
  function checkPolicy(st, f, id, replace) {
    var F = st.factions[f];
    if (!RU.POLICY.list[id]) return { ok: false, why: "badPolicy" };
    if (F.policies.indexOf(id) >= 0) return { ok: false, why: "adopted" };
    var full = F.policies.length >= policySlots(st, f);
    if (full && (replace == null || F.policies.indexOf(replace) < 0)) return { ok: false, why: "noSlot" };
    var swap = full;
    var c = policyCost(st, f, swap);
    if (F.cult < c) return { ok: false, why: "needCulture", cost: c };
    return { ok: true, cost: c, swap: swap };
  }

  /* ---------- 문화 개척·문화 점수 ---------- */
  function cultureSettleCost(st, f) {
    var F = st.factions[f], c = (RU.ECON.cultureSettleBase + RU.ECON.cultureSettlePer * F.cultureSettles + RU.ECON.cultureSettlePerCity * S().citiesOf(st, f).length) * st.limits.costMul;
    var dm = st.wonders.dolmen; if (dm != null && st.owner[dm] === f) c *= RU.WONDERS.dolmen.cultureSettle;
    return Math.max(1, R(c));
  }
  function wondersOf(st, f) { var n = 0; for (var w in st.wonders) if (st.owner[st.wonders[w]] === f) n++; return n; }
  function cultureScore(st, f) {
    var F = st.factions[f], CS = RU.VICTORY.cultureScore;
    return Math.floor(F.tot.cult + wondersOf(st, f) * CS.wonder + F.tot.festivals * CS.festival + F.policyAdopted * CS.policy);
  }

  return {
    slotsUsed: slotsUsed, unitCap: unitCap, combatCount: combatCount, itemCost: itemCost, checkItem: checkItem,
    buildOptions: buildOptions, runQueue: runQueue, buyItem: buyItem, buyPrice: buyPrice, finish: finish, placeUnit: placeUnit,
    policySlots: policySlots, policyCost: policyCost, checkPolicy: checkPolicy,
    cultureSettleCost: cultureSettleCost, wondersOf: wondersOf, cultureScore: cultureScore
  };
});
