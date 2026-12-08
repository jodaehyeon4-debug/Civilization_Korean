/* engine/combat.js — 부대 강도·이동·전투식·미리 보기·점령 (01_plan 4.11)
 *   var CB = K.require("eng.combat")
 *   CB.unitStr(st, u, role)            role "atk"|"def" → 기본 강도(시대·기술 포함, HP 반영 전)
 *   CB.garrisonMax(st, c) / CB.garrisonStr(st, c)
 *   CB.reachable(st, unitId)           → {cityId: 남는 이동력}  (지금 위치 제외)
 *   CB.attackTargets(st, unitId)       → [{city, via, kind:"unit"|"garrison"|"capture"}]
 *   CB.previewCombat(st, unitId, city) → {ok, why?, kind, def:{min,max}, atk:{min,max}, atkStr, defStr, mods:{atk:[…],def:[…]}, captureLikely}
 *   CB.resolveAttack(st, unitId, city, events)  (apply 안에서만; 상태를 바꿈)
 *   CB.moveCost / CB.canStand …
 */
K.define("eng.combat", function (K) {
  "use strict";
  var RU = K.require("eng.rules"), CO = RU.COMBAT;
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }
  function R(x) { return Math.floor(x + 0.5 + 1e-9); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function eraOf(st, f) { return f >= 0 ? st.factions[f].era : 1; }

  function unitStr(st, u, role) {
    var T = RU.UNITS[u.t], F = st.factions[u.f];
    var base = role === "atk" ? T.atk : T.def;
    if (T.civilian) return 0;
    base += CO.eraBonus * (F.era - 1);
    if (role === "atk" && u.t === "art" && F.techs[5]) base += CO.artTech;
    return base;
  }
  function eff(str, hp, max) { return str * (0.5 + 0.5 * hp / (max || CO.maxHp)); }

  function isCapital(st, c) { var o = st.owner[c]; return o >= 0 && st.factions[o].capital === c; }

  function garrisonMax(st, c) {
    var o = st.owner[c];
    if (o < 0) return S().neutralMaxHp(c, st);
    return CO.garrisonHp + (st.bld[c].wall ? RU.FAC.wall.garrisonHp : 0) + (isCapital(st, c) ? CO.garrisonCapitalHp : 0);
  }

  /* 방어 보정(지형·성곽·도읍·수비 태세·유산). u가 없으면 수비대 기준 */
  function defMods(st, c, u) {
    var W = S().W(), C = W.city[c], o = st.owner[c], mods = [];
    var td = CO.terrDef[C.dom] || 0;
    if (td && !(u && RU.UNITS[u.t].noMountainDef && C.dom === "m")) mods.push({ v: td, src: C.dom === "m" ? "산 고을" : "언덕 고을" });
    if (o >= 0) {
      if (st.bld[c].wall) {
        var wv = CO.wall + ((RU.FACTIONS[st.factions[o].id] || {}).trait.wallDef || 0);
        mods.push({ v: wv, src: "성곽" });
      }
      if (isCapital(st, c)) mods.push({ v: CO.capital, src: "도읍" });
      if (st.wonder[c] === "hwaseong" && st.wonders.hwaseong === c) mods.push({ v: RU.WONDERS.hwaseong.cityDef, src: "수원 화성" });
      var nh = st.wonders.namhansanseong;
      if (nh != null && st.owner[nh] === o && (nh === c || W.land[nh].indexOf(c) >= 0)) mods.push({ v: RU.WONDERS.namhansanseong.nearDef, src: "남한산성" });
    }
    if (u && !u.moved && u.fort) mods.push({ v: CO.fortify, src: "수비 태세" });
    return mods;
  }
  function sum(m) { var s = 0; m.forEach(function (x) { s += x.v; }); return s; }

  function garrisonStr(st, c) {
    var o = st.owner[c], W = S().W();
    if (o < 0 && st.weak && st.weak.city === c) return st.weak.str;   // 배우기 판 수비대 약한 고을
    if (o < 0) return CO.neutralStrBase + W.city[c].pop + (CO.terrDef[W.city[c].dom] || 0) + CO.neutralEra * (L("eng.events").worldEra(st) - 1);
    return CO.garrisonBase + CO.eraBonus * (eraOf(st, o) - 1);
  }

  /* ---------- 이동 ---------- */
  function atWar(st, a, b) { if (a < 0 || b < 0 || a === b) return false; var r = S().rel(st, a, b); return r && r.st === "war"; }
  function allied(st, a, b) { if (a === b) return true; var r = S().rel(st, a, b); return !!(r && r.ally); }

  // 부대 u가 고을 c에 서 있을 수 있나(통과 포함)
  function canStand(st, u, c, ignoreStack) {
    var o = st.owner[c], T = RU.UNITS[u.t];
    var here = st.units.filter(function (x) { return x.at === c && x.id !== u.id; });
    if (here.some(function (x) { return x.f !== u.f && atWar(st, x.f, u.f); })) return false;
    if (T.civilian) {
      if (o >= 0 && atWar(st, o, u.f)) return false;
      if (!ignoreStack && here.filter(function (x) { return x.f === u.f && RU.UNITS[x.t].civilian; }).length >= 1) return false;
      return true;
    }
    if (o < 0 || !(o === u.f || allied(st, o, u.f))) return false;
    if (!ignoreStack && here.filter(function (x) { return x.f === u.f && !RU.UNITS[x.t].civilian; }).length >= CO.stackMax) return false;
    return true;
  }

  function unitMoves(st, u) {
    var T = RU.UNITS[u.t], F = st.factions[u.f], mv = T.mv;
    if (T.land || T.civilian) { if (F.techs[8]) mv += 1; if (F.techs[20] && !T.civilian) mv += 1; if (F.techs[20] && T.civilian) mv += 1; }
    if (T.naval && F.techs[11]) mv += 1;
    return mv;
  }

  // 이웃 목록 [{to, via, cost}] — cost "all" = 남은 이동 전부
  function edges(st, u, a) {
    var W = S().W(), T = RU.UNITS[u.t], F = st.factions[u.f], out = [];
    if (T.naval) {
      W.sea[a].forEach(function (b) { if (W.city[b].coast) out.push({ to: b, via: "sea", cost: 1 }); });
      if (F.techs[11]) W.far[a].forEach(function (b) { out.push({ to: b, via: "far", cost: 2 }); });
      return out;
    }
    W.land[a].forEach(function (b) { out.push({ to: b, via: "land", cost: 1 }); });
    if (F.techs[6]) W.strait[a].forEach(function (b) { out.push({ to: b, via: "strait", cost: "all" }); });
    if (T.civilian) {
      // 객주·상단 상인은 바닷길로도 다님
      if (u.tier >= 2) W.sea[a].forEach(function (b) { out.push({ to: b, via: "sea", cost: 1 }); });
      if (u.tier >= 3 && F.techs[11]) W.far[a].forEach(function (b) { out.push({ to: b, via: "far", cost: 2 }); });
    }
    if (F.techs[21] && W.airports.indexOf(a) >= 0 && st.owner[a] === u.f) {
      W.airports.forEach(function (b) { if (b !== a && st.owner[b] === u.f) out.push({ to: b, via: "air", cost: "all" }); });
    }
    return out;
  }

  function moveSlow(st, u, c) { return L("eng.events").moveMalus(st, u, c); }

  /* 다익스트라(작은 그래프) → {city: {left, prev, via}} */
  function reachInfo(st, u) {
    var W = S().W(), T = RU.UNITS[u.t];
    var info = {}, start = u.at;
    var mv0 = u.mv - moveSlow(st, u, start);
    if (mv0 <= 0) return info;
    info[start] = { left: mv0, prev: -1, via: null };
    var open = [start];
    while (open.length) {
      open.sort(function (x, y) { return info[y].left - info[x].left || x - y; });
      var a = open.shift(), la = info[a].left;
      if (la <= 0) continue;
      if (a !== start && T.mountainStop && W.city[a].dom === "m") continue;
      if (a !== start && info[a].stop) continue;
      var es = edges(st, u, a);
      for (var j = 0; j < es.length; j++) {
        var e = es[j], b = e.to;
        if (!canStand(st, u, b, true)) continue;
        var left = e.cost === "all" ? 0 : la - e.cost;
        if (left < 0) continue;
        if (!info[b] || info[b].left < left) {
          info[b] = { left: left, prev: a, via: e.via, stop: e.cost === "all" };
          open.push(b);
        }
      }
    }
    return info;
  }

  function reachable(st, unitId) {
    var u = S().unitById(st, unitId); if (!u) return {};
    var info = reachInfo(st, u), out = {};
    for (var c in info) { c = +c; if (c !== u.at && canStand(st, u, c, false)) out[c] = info[c].left; }
    return out;
  }

  function pathTo(st, u, to) {
    var info = reachInfo(st, u);
    if (!info[to]) return null;
    var p = [to], c = to;
    while (info[c].prev >= 0) { c = info[c].prev; p.unshift(c); }
    return { path: p, left: info[to].left, via: info[to].via };
  }

  /* ---------- 공격 ---------- */
  function hostileAt(st, f, c) {
    // c에 있는 적(전쟁 중) 전투 부대
    return st.units.filter(function (x) { return x.at === c && x.f !== f && !RU.UNITS[x.t].civilian && atWar(st, x.f, f); });
  }
  function canTargetCity(st, f, c) {
    var o = st.owner[c];
    if (o === f) return false;
    if (o < 0) return true;
    return atWar(st, f, o);
  }

  // u가 c를 칠 수 있는 길(via) 또는 null
  function attackVia(st, u, c) {
    var W = S().W(), T = RU.UNITS[u.t], F = st.factions[u.f], a = u.at;
    if (T.civilian) return null;
    if (T.naval) return (W.sea[a].indexOf(c) >= 0 && W.city[c].coast) ? "sea" : null;
    if (W.land[a].indexOf(c) >= 0) return W.river[a].indexOf(c) >= 0 ? "river" : "land";
    if (F.techs[6] && W.strait[a].indexOf(c) >= 0) return "strait";
    if (!T.ranged && W.sea[a].indexOf(c) >= 0 && W.city[c].coast &&
        st.units.some(function (x) { return x.at === a && x.f === u.f && x.t === "navy"; })) return "amphib";
    return null;
  }

  function attackTargets(st, unitId) {
    var u = S().unitById(st, unitId); if (!u || u.acted || u.mv <= 0 || RU.UNITS[u.t].civilian) return [];
    var W = S().W(), out = [], seen = {};
    var cand = W.land[u.at].concat(W.strait[u.at], W.sea[u.at]);
    cand.forEach(function (c) {
      if (seen[c]) return; seen[c] = 1;
      if (!canTargetCity(st, u.f, c)) return;
      var via = attackVia(st, u, c); if (!via) return;
      var hs = hostileAt(st, u.f, c);
      var kind = hs.length ? "unit" : (st.ghp[c] <= 0 ? "capture" : "garrison");
      if (kind === "capture" && !RU.UNITS[u.t].capture) return;
      out.push({ city: c, via: via, kind: kind });
    });
    return out;
  }

  function pickDefender(st, f, c) {
    var hs = hostileAt(st, f, c);
    if (!hs.length) return null;
    var best = null, bv = -1;
    hs.forEach(function (x) {
      var v = eff(unitStr(st, x, "def"), x.hp) + sum(defMods(st, c, x));
      if (v > bv || (v === bv && x.id < best.id)) { bv = v; best = x; }
    });
    return best;
  }

  function atkMods(st, u, c, via) {
    var W = S().W(), F = st.factions[u.f], m = [];
    var fl = 0;
    st.units.forEach(function (x) {
      if (x.f === u.f && x.id !== u.id && !RU.UNITS[x.t].civilian && (W.land[c].indexOf(x.at) >= 0 || x.at === u.at && x.at !== c)) fl++;
    });
    var hard = RU.DIFFICULTY[F.diff] && RU.DIFFICULTY[F.diff].flank;
    fl = Math.min(CO.flankMax, fl);
    if (fl) m.push({ v: fl * CO.flankPer, src: "측면 지원 " + fl });
    if (via === "river") m.push({ v: -CO.river, src: "강 건너기" });
    if (via === "amphib") m.push({ v: -CO.amphib, src: "상륙" });
    if (F.techs[14]) m.push({ v: CO.steel, src: "제철" });
    void hard;
    return m;
  }

  function calc(st, u, c) {
    var via = attackVia(st, u, c);
    if (!via) return { ok: false, why: "notAdjacent" };
    if (!canTargetCity(st, u.f, c)) return { ok: false, why: "notAtWar" };
    var T = RU.UNITS[u.t];
    var d = pickDefender(st, u.f, c);
    if (!d && st.ghp[c] <= 0) return T.capture ? { ok: true, kind: "capture", via: via } : { ok: false, why: "cannotCapture" };
    var aStr = eff(unitStr(st, u, "atk"), u.hp);
    var am = atkMods(st, u, c, via), dm, dStr, kind;
    if (d) { dStr = eff(unitStr(st, d, "def"), d.hp); dm = defMods(st, c, d); kind = "unit"; }
    else { dStr = eff(garrisonStr(st, c), st.ghp[c], garrisonMax(st, c)); dm = st.owner[c] >= 0 ? defMods(st, c, null) : []; kind = "garrison"; }
    var diff = (aStr + sum(am)) - (dStr + sum(dm));
    return { ok: true, kind: kind, via: via, defender: d, diff: diff, aStr: aStr, dStr: dStr, am: am, dm: dm, ranged: !!T.ranged };
  }

  function dmgDef(diff, r) { return clamp(R(CO.base + CO.k * diff + r), 1, 10); }
  function dmgAtk(diff, r) { return clamp(R(CO.base - CO.k * diff + r), 0, 10); }

  function previewCombat(st, unitId, c) {
    var u = S().unitById(st, unitId);
    if (!u) return { ok: false, why: "noUnit" };
    if (u.f !== st.cur) return { ok: false, why: "notYourUnit" };
    if (u.acted || u.mv <= 0) return { ok: false, why: "noMoves" };
    var x = calc(st, u, c);
    if (!x.ok) return x;
    if (x.kind === "capture") return { ok: true, kind: "capture", def: { min: 0, max: 0 }, atk: { min: 0, max: 0 }, captureLikely: true, via: x.via };
    var dHp = x.defender ? x.defender.hp : st.ghp[c];
    var def = { min: dmgDef(x.diff, CO.rMin), max: dmgDef(x.diff, CO.rMax) };
    var atk = x.ranged ? { min: 0, max: 0 } : { min: dmgAtk(x.diff, CO.rMin), max: dmgAtk(x.diff, CO.rMax) };
    return {
      ok: true, kind: x.kind, via: x.via, def: def, atk: atk, defHp: dHp, atkHp: u.hp,
      atkStr: Math.round((x.aStr + sum(x.am)) * 10) / 10, defStr: Math.round((x.dStr + sum(x.dm)) * 10) / 10,
      mods: { atk: x.am, def: x.dm }, defender: x.defender ? { id: x.defender.id, t: x.defender.t, f: x.defender.f } : null,
      killLikely: def.min >= dHp, captureLikely: x.kind === "garrison" && def.min >= dHp && RU.UNITS[u.t].capture,
      ranged: x.ranged
    };
  }

  function resolveAttack(st, unitId, c, ev) {
    var RNG = K.require("rng");
    var u = S().unitById(st, unitId);
    var x = calc(st, u, c);
    if (!x.ok) return x;
    u.acted = true; u.mv = 0; u.moved = true;
    var prevOwner = st.owner[c];
    if (x.kind === "capture") { capture(st, u, c, ev); return { ok: true }; }
    var r1 = RNG.int(st, 3) - 1, r2 = RNG.int(st, 3) - 1;
    var dd = dmgDef(x.diff, r1), ad = x.ranged ? 0 : dmgAtk(x.diff, r2);
    var rec = { type: "combat", f: u.f, unit: u.id, ut: u.t, city: c, target: x.kind, defDmg: dd, atkDmg: ad, owner: prevOwner };
    if (x.kind === "unit") {
      var d = x.defender; rec.defUnit = d.id; rec.defF = d.f; rec.defT = d.t;
      d.hp -= dd; if (d.hp <= 0) { rec.defKilled = true; removeUnit(st, d.id); }
    } else {
      st.ghp[c] = Math.max(0, st.ghp[c] - dd); st.gAtt[c] = st.turn; rec.ghp = st.ghp[c];
    }
    u.hp -= ad;
    if (u.hp <= 0) { rec.atkKilled = true; removeUnit(st, u.id); }
    ev.push(rec); S().pushLog(st, Object.assign({}, rec, { t: "combat" }));
    if (prevOwner >= 0) L("eng.diplomacy").noteHostility(st, u.f, prevOwner);
    // 수비대가 0이 되고 근접 부대가 살아 있으면 바로 들어가 점령
    if (x.kind === "garrison" && st.ghp[c] <= 0 && !rec.atkKilled && RU.UNITS[u.t].capture && !hostileAt(st, u.f, c).length) capture(st, u, c, ev);
    return { ok: true, rec: rec };
  }

  function removeUnit(st, id) {
    for (var i = 0; i < st.units.length; i++) if (st.units[i].id === id) { st.units.splice(i, 1); return; }
  }

  function capture(st, u, c, ev) {
    var old = st.owner[c], f = u.f, W = S().W();
    // 고을에 남은 다른 세력 상인(전쟁 상대)은 사라짐
    st.units = st.units.filter(function (x) { return !(x.at === c && x.f !== f && atWar(st, x.f, f)); });
    if (old >= 0) st.units = st.units.filter(function (x) { return !(x.at === c && x.f === old); });
    st.owner[c] = f;
    var stand = canStand(st, u, c, false);
    if (stand) u.at = c;
    st.ghp[c] = CO.captureHp; st.gAtt[c] = st.turn;
    var F = st.factions[f], gold = 0;
    var bt = (RU.FACTIONS[F.id] || {}).trait || {};
    if (bt.captureGold) gold += bt.captureGold;
    var firstCap = false;
    if (old >= 0) {
      var O = st.factions[old];
      O.tot.lostCities++;
      O.lostTurns = (O.lostTurns || []).filter(function (t) { return st.turn - t < 10; }); O.lostTurns.push(st.turn);
      if (O.firstCapital === c) { firstCap = true; gold += RU.ECON.capitalCaptureGold; st.stats.capitalCaptures = (st.stats.capitalCaptures || 0) + 1; }
      O.queue = O.queue.filter(function (q) { return q.city !== c; });
      if (O.capital === c) relocateCapital(st, old);
    }
    F.gold += gold; F.tot.captures++;
    st.stats.captures = (st.stats.captures || 0) + 1; if (old >= 0) st.stats.factionCaptures = (st.stats.factionCaptures || 0) + 1;
    // 이 고을에서 짓던 남의 유산·프로젝트 진행은 사라짐(위에서 대기열 정리), 무역로 점검
    L("eng.trade").refreshRoutes(st, ev);
    var e = { type: "capture", f: f, city: c, from: old, gold: gold, firstCapital: firstCap };
    ev.push(e); S().pushLog(st, Object.assign({ t: "capture" }, e));
    if (old >= 0 && S().citiesOf(st, old).length === 0) eliminate(st, old, f, ev);
    L("eng.diplomacy").updateContacts(st, ev);
    void W;
  }

  function relocateCapital(st, f) {
    var W = S().W(), cs = S().citiesOf(st, f);
    if (!cs.length) return;
    cs.sort(function (a, b) {
      var ya = W.city[a].y, yb = W.city[b].y;
      return (W.city[b].pop - W.city[a].pop) || ((yb.food + yb.prod + yb.gold + yb.cult + yb.sci) - (ya.food + ya.prod + ya.gold + ya.cult + ya.sci)) || a - b;
    });
    st.factions[f].capital = cs[0];
    S().pushLog(st, { t: "capitalMoved", f: f, city: cs[0] });
  }

  function eliminate(st, f, by, ev) {
    var F = st.factions[f];
    F.alive = false; F.eliminatedTurn = st.turn; F.queue = []; F.research = null;
    st.units = st.units.filter(function (x) { return x.f !== f; });
    st.routes = st.routes.filter(function (r) { return r.f !== f; });
    st.proposals = st.proposals.filter(function (p) { return p.from !== f && p.to !== f; });
    var e = { type: "eliminated", f: f, by: by };
    ev.push(e); S().pushLog(st, Object.assign({ t: "eliminated" }, e));
  }

  /* 군사력(AI·우호 계산용): 부대 유효 공격 합 */
  function power(st, f) {
    var p = 0;
    st.units.forEach(function (u) { if (u.f === f && !RU.UNITS[u.t].civilian) p += eff(unitStr(st, u, "atk"), u.hp); });
    return p + 4 * S().citiesOf(st, f).length * 0.25;
  }

  return {
    unitStr: unitStr, eff: eff, garrisonMax: garrisonMax, garrisonStr: garrisonStr, defMods: defMods,
    canStand: canStand, unitMoves: unitMoves, reachable: reachable, reachInfo: reachInfo, pathTo: pathTo,
    attackTargets: attackTargets, attackVia: attackVia, previewCombat: previewCombat, resolveAttack: resolveAttack,
    removeUnit: removeUnit, capture: capture, eliminate: eliminate, relocateCapital: relocateCapital,
    atWar: atWar, allied: allied, hostileAt: hostileAt, power: power, calc: calc, dmgDef: dmgDef, dmgAtk: dmgAtk
  };
});
