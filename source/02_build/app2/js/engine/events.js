/* engine/events.js — 사건 카드 24장·계절 (01_plan 4.13, 글 W14의 effect 문장과 1:1)
 *   var EV = K.require("eng.events")
 *   EV.CARDS[id] = {season:[…], minEra, choice:bool, desc}   (desc = 엔진이 실제로 하는 일, 사람이 읽는 한 줄 — 글 W14 effect와 같은 뜻)
 *   EV.draw(st, ev)                  라운드 마감 뒤 새 계절 첫머리에 45% 확률로 1장(apply가 부름)
 *   EV.choose(st, f, idx, ev)        선택지 카드 고르기(0 = 첫째 선택지, 1 = 둘째)
 *   EV.affected(st, id, f)           그 세력이 선택지를 받아야 하나
 *   EV.cityMods / factionMods / moveMalus   (yields·combat이 부름)
 * 효과는 st.mods에 {id, f|null, until, kind:"city"|"happy"|"gold"|"move"|"navyMove", pred, k, v, exempt, src}로 넣고 그 턴(라운드)에만 쓴다.
 */
K.define("eng.events", function (K) {
  "use strict";
  var RU = K.require("eng.rules");
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }

  /* 고을 조건(글 W14의 "평야 고을", "동해안 산 고을" … 을 데이터로 판정) */
  var PRED = {
    plain: function (C) { return C.terr.p >= 0.5; },
    eastMountain: function (C) { return (C.seas.indexOf("동") >= 0 || C.zone === "영동" || C.zone === "동해안") && (C.dom === "m" || C.mount >= 0.4); },
    fruit: function (C, st) { return !!st.bld[C.id].orchard || C.goods.some(function (g) { var d = S().W().goods[g]; return d && d.cat === "과일"; }); },
    fishing: function (C) { return !!(C.ind["어업·양식"] || C.ind["염전·갯벌"]); },
    coast: function (C) { return C.coast; },
    festival: function (C) { return C.festival; },
    river: function (C) { return C.hasRiver; },
    southCoast: function (C) { return C.seas.indexOf("남") >= 0 || C.zone === "제주" || C.zone === "남해안"; },
    coastOrMountainTour: function (C) { return (C.coast || C.dom === "m") && !!C.ind["관광"]; },
    tradePort: function (C, st) { return st.bld[C.id].port === 2 || C.dataPort; },
    southFishing: function (C) { return PRED.southCoast(C) && !!C.ind["어업·양식"]; },
    highland: function (C) { return !!C.ind["고랭지농업"]; },
    granary: function (C) { return !!C.ind["곡창"]; },
    tour: function (C) { return !!C.ind["관광"]; },
    hub: function (C) { return !!(C.ind["교통결절"] || C.tr.hub); },
    coalMine: function (C, st) { return C.goods.indexOf("coal") >= 0 && !!st.bld[C.id].mine; },
    coalCity: function (C) { return C.goods.indexOf("coal") >= 0; },
    snowZone: function (C) { return C.zone === "영동" || C.dom === "m"; },
    mountain: function (C) { return C.dom === "m"; },
    snowTour: function (C) { return (C.zone === "영동" || C.dom === "m") && !!C.ind["관광"]; },
    lab: function (C, st) { return st.bld[C.id].academy === 3; },
    birdTour: function (C) { return (C.coast || C.landform.indexOf("갯벌") >= 0 || !!C.ind["염전·갯벌"]) && !!C.ind["관광"]; }
  };
  var EXEMPT = {
    paddy: function (C, st) { return !!st.bld[C.id].paddy; },
    dam: function (C, st, f) { return !!st.factions[f].techs[16]; }
  };

  // season·minEra는 글 W14와 같음. desc는 엔진이 하는 일.
  var CARDS = {
    ev_drought:        { season: ["spring"], minEra: 1, desc: "평야 고을 식량 −1(이번 턴), 논과 저수지가 있는 고을은 면제" },
    ev_yellow_dust:    { season: ["spring"], minEra: 1, choice: true, desc: "선택: 엽전 −10 / 민심 −1(이번 턴)" },
    ev_wildfire:       { season: ["spring"], minEra: 1, desc: "동해안 산 고을 생산 −1(이번 턴)" },
    ev_late_frost:     { season: ["spring"], minEra: 1, choice: true, desc: "과수원·과일 특산물 고을이 있는 세력 선택: 엽전 −6 / 그 고을 식량 −1(이번 턴)" },
    ev_mudflat:        { season: ["spring"], minEra: 1, choice: true, desc: "해안 고을이 있는 세력 선택: 엽전 −8·민심 +1·어업 고을 식량 +1 / 엽전 +4·어업 고을 식량 −1(이번 턴)" },
    ev_spring_flower:  { season: ["spring"], minEra: 1, desc: "축제가 있는 고을 문화 +2(이번 턴)" },
    ev_monsoon:        { season: ["summer"], minEra: 1, desc: "하천 고을 식량 −1(이번 턴), 다목적댐 기술이 있으면 면제" },
    ev_typhoon:        { season: ["summer", "autumn"], minEra: 1, desc: "남해안·제주 고을에 닿은 무역로 1턴 멈춤, 수군 이동 −1(이번 턴)" },
    ev_heatwave:       { season: ["summer"], minEra: 1, choice: true, desc: "선택: 엽전 −8 / 민심 −1(이번 턴)" },
    ev_summer_resort:  { season: ["summer"], minEra: 1, desc: "해안·산 고을 중 관광 고을 엽전 +2(이번 턴)" },
    ev_export_boom:    { season: ["summer", "winter"], minEra: 3, desc: "무역항 고을 엽전 +3(이번 턴)" },
    ev_red_tide:       { season: ["summer"], minEra: 1, desc: "남해안 어업·양식 고을 식량 −1(이번 턴)" },
    ev_cabbage:        { season: ["summer"], minEra: 1, desc: "고랭지농업 고을 식량 +1, 엽전 +1(이번 턴)" },
    ev_good_harvest:   { season: ["autumn"], minEra: 1, desc: "곡창 고을 식량 +2(이번 턴)" },
    ev_foliage:        { season: ["autumn"], minEra: 1, desc: "관광 고을 엽전 +2(이번 턴)" },
    ev_chuseok:        { season: ["autumn"], minEra: 1, desc: "교통결절 고을 엽전 +2, 모든 세력 민심 +1(이번 턴)" },
    ev_rail_open:      { season: ["autumn"], minEra: 2, desc: "교통결절 고을 엽전 +2(이번 턴)" },
    ev_new_town:       { season: ["autumn"], minEra: 3, desc: "인구 등급 4 이상 고을 곁 주인 없는 고을 하나를 비용 없이 얻음(세력마다 1곳)" },
    ev_coal_to_oil:    { season: ["autumn"], minEra: 3, choice: true, desc: "석탄 고을이 있는 세력 선택: 엽전 −6·문화 +2·3턴 동안 엽전 +1 / 석탄 광산 생산 −1(이번 턴)" },
    ev_heavy_snow:     { season: ["winter"], minEra: 1, desc: "영동·산 고을에서 출발하는 부대 이동 −1(이번 턴)" },
    ev_cold_wave:      { season: ["winter"], minEra: 1, choice: true, desc: "산 고을이 있는 세력 선택: 엽전 −6 / 산 고을 생산 −1(이번 턴)" },
    ev_ski_season:     { season: ["winter"], minEra: 1, desc: "영동·산 고을 중 관광 고을 엽전 +2(이번 턴)" },
    ev_chip_boom:      { season: ["winter"], minEra: 4, desc: "반도체를 가진 세력의 연구소 고을 과학 +2, 엽전 +2(이번 턴)" },
    ev_migratory_birds:{ season: ["winter"], minEra: 1, desc: "해안·갯벌 고을 중 관광 고을 문화 +1, 엽전 +1(이번 턴)" }
  };
  var IDS = Object.keys(CARDS);

  // 선택지 비용·효과(0 = 첫째, 1 = 둘째). pay: 즉시 엽전, cult: 즉시 문화, mods: 이번 턴 효과
  var CHOICES = {
    ev_yellow_dust: [{ gold: -10 }, { mods: [{ kind: "happy", happy: -1 }] }],
    ev_late_frost: [{ gold: -6 }, { mods: [{ kind: "city", pred: "fruit", k: "food", v: -1 }] }],
    ev_mudflat: [
      { gold: -8, mods: [{ kind: "happy", happy: 1 }, { kind: "city", pred: "fishing", k: "food", v: 1 }] },
      { gold: 4, mods: [{ kind: "city", pred: "fishing", k: "food", v: -1 }] }],
    ev_heatwave: [{ gold: -8 }, { mods: [{ kind: "happy", happy: -1 }] }],
    ev_coal_to_oil: [{ gold: -6, cult: 2, mods: [{ kind: "gold", v: 1, turns: 3 }] }, { mods: [{ kind: "city", pred: "coalMine", k: "prod", v: -1 }] }],
    ev_cold_wave: [{ gold: -6 }, { mods: [{ kind: "city", pred: "mountain", k: "prod", v: -1 }] }]
  };
  var AFFECT = { ev_late_frost: "fruit", ev_mudflat: "coast", ev_coal_to_oil: "coalCity", ev_cold_wave: "mountain" };
  // 사건 영향 지역(07 UX eventArea): 효과 목록(mods)에 술어가 없는 카드의 지역 술어. 태풍 = 남해안·제주 무역로 멈춤
  var AREA = { ev_typhoon: "southCoast" };

  // 선택지 없는 카드 효과
  var PLAIN = {
    ev_drought: [{ kind: "city", pred: "plain", k: "food", v: -1, exempt: "paddy" }],
    ev_wildfire: [{ kind: "city", pred: "eastMountain", k: "prod", v: -1 }],
    ev_spring_flower: [{ kind: "city", pred: "festival", k: "cult", v: 2 }],
    ev_monsoon: [{ kind: "city", pred: "river", k: "food", v: -1, exempt: "dam" }],
    ev_typhoon: [{ kind: "navyMove", v: 1 }],
    ev_summer_resort: [{ kind: "city", pred: "coastOrMountainTour", k: "gold", v: 2 }],
    ev_export_boom: [{ kind: "city", pred: "tradePort", k: "gold", v: 3 }],
    ev_red_tide: [{ kind: "city", pred: "southFishing", k: "food", v: -1 }],
    ev_cabbage: [{ kind: "city", pred: "highland", k: "food", v: 1 }, { kind: "city", pred: "highland", k: "gold", v: 1 }],
    ev_good_harvest: [{ kind: "city", pred: "granary", k: "food", v: 2 }],
    ev_foliage: [{ kind: "city", pred: "tour", k: "gold", v: 2 }],
    ev_chuseok: [{ kind: "city", pred: "hub", k: "gold", v: 2 }, { kind: "happy", happy: 1 }],
    ev_rail_open: [{ kind: "city", pred: "hub", k: "gold", v: 2 }],
    ev_heavy_snow: [{ kind: "move", pred: "snowZone", v: 1 }],
    ev_ski_season: [{ kind: "city", pred: "snowTour", k: "gold", v: 2 }],
    ev_chip_boom: [{ kind: "city", pred: "lab", k: "sci", v: 2, needGood: "semi" }, { kind: "city", pred: "lab", k: "gold", v: 2, needGood: "semi" }],
    ev_migratory_birds: [{ kind: "city", pred: "birdTour", k: "cult", v: 1 }, { kind: "city", pred: "birdTour", k: "gold", v: 1 }]
  };

  function worldEra(st) { var e = 1; st.factions.forEach(function (F) { if (F.alive && F.era > e) e = F.era; }); return e; }

  function addMods(st, id, f, list) {
    list.forEach(function (m) {
      var x = { id: id, f: f, until: st.turn + (m.turns ? m.turns - 1 : 0), kind: m.kind, src: id };
      for (var k in m) if (k !== "turns") x[k] = m[k];
      if (x.needGood && f != null && !L("eng.trade").goodsOf(st, f)[x.needGood]) return;
      if (x.needGood && f == null) {
        // 세력마다 따로 판정
        st.factions.forEach(function (F, i) { if (F.alive && L("eng.trade").goodsOf(st, i)[x.needGood]) { var y = Object.assign({}, x, { f: i }); st.mods.push(y); } });
        return;
      }
      st.mods.push(x);
    });
  }

  function affected(st, id, f) {
    var p = AFFECT[id];
    if (!CHOICES[id]) return false;
    if (!p) return true;
    var W = S().W();
    return S().citiesOf(st, f).some(function (i) { return PRED[p](W.city[i], st); });
  }

  function aiChoice(st, id, f) {
    var F = st.factions[f], c0 = CHOICES[id][0];
    var pay = -(c0.gold || 0);
    if (id === "ev_mudflat") return F.gold >= 25 ? 0 : 1;
    if (id === "ev_coal_to_oil") return F.gold >= 20 ? 0 : 1;
    // 민심 −1이 0 아래로 떨어질 때만 돈을 냄, 산출 −1은 돈이 넉넉하면 막음
    if (id === "ev_yellow_dust" || id === "ev_heatwave") {
      var h = L("eng.yields").happiness(st, f).value;
      return (h - 1 < 0 || h - 1 < RU.HAPPY.goldenAt && h >= RU.HAPPY.goldenAt) && F.gold >= pay * 2 ? 0 : 1;
    }
    return F.gold >= pay * 4 ? 0 : 1;
  }

  function choose(st, f, idx, ev) {
    var pc = st.pendingChoice[f];
    var id = pc ? pc.id : null;
    if (!id || !CHOICES[id]) return { ok: false, why: "noChoice" };
    var C = CHOICES[id][idx === 0 ? 0 : 1], F = st.factions[f];
    if (C.gold && F.gold + C.gold < 0) return { ok: false, why: "needGold" };
    if (C.gold) F.gold += C.gold;
    if (C.cult) { F.cult += C.cult; F.tot.cult += C.cult; }
    if (C.mods) addMods(st, id, f, C.mods);
    delete st.pendingChoice[f];
    var e = { type: "eventChoice", f: f, id: id, choice: idx === 0 ? 0 : 1 };
    ev.push(e); S().pushLog(st, Object.assign({ t: "eventChoice" }, e));
    return { ok: true };
  }

  function newTown(st, ev) {
    var W = S().W();
    st.factions.forEach(function (F, f) {
      if (!F.alive) return;
      var best = -1, bv = -1;
      S().citiesOf(st, f).forEach(function (c) {
        if (W.city[c].pop < 4) return;
        W.land[c].forEach(function (n) {
          if (st.owner[n] >= 0) return;
          var y = W.city[n].y, v = y.food + y.prod + y.gold + y.cult + y.sci + W.city[n].pop * 0.1;
          if (v > bv || (v === bv && n < best)) { bv = v; best = n; }
        });
      });
      if (best >= 0) {
        L("eng.apply").takeCity(st, f, best, "newTown", ev);
      }
    });
  }

  function draw(st, ev) {
    st.mods = st.mods.filter(function (m) { return m.until >= st.turn; });
    st.event = null;
    var RNG = K.require("rng");
    if (!RNG.chance(st, RU.EVENT.chance)) return null;
    var season = RU.SEASONS[(st.turn - 1) % 4], era = worldEra(st);
    var pool = [];
    IDS.forEach(function (id) {
      var c = CARDS[id];
      if (c.season.indexOf(season) < 0 || c.minEra > era) return;
      var w = (season === "summer" && RU.SEASON.summerDouble.indexOf(id) >= 0) ? 2 : 1;
      for (var i = 0; i < w; i++) pool.push(id);
    });
    if (!pool.length) return null;
    var id = RNG.pick(st, pool);
    st.event = { id: id, turn: st.turn, choosers: [] };
    if (PLAIN[id]) addMods(st, id, null, PLAIN[id]);
    if (id === "ev_typhoon") {
      st.routes.forEach(function (r) {
        var W = S().W();
        if (PRED.southCoast(W.city[r.from]) || PRED.southCoast(W.city[r.to])) { r.off = true; r.offUntil = st.turn; }
      });
    }
    if (id === "ev_new_town") newTown(st, ev);
    var e = { type: "event", id: id, season: season };
    ev.push(e); S().pushLog(st, Object.assign({ t: "event" }, e));
    if (CHOICES[id]) {
      st.factions.forEach(function (F, f) {
        if (!F.alive || !affected(st, id, f)) return;
        st.event.choosers.push(f);
        st.pendingChoice[f] = { id: id, turn: st.turn };
        if (F.kind === "ai") choose(st, f, aiChoice(st, id, f), ev);
      });
    }
    return id;
  }

  /* ---------- yields·combat 연결 ---------- */
  function cityMods(st, f, i, ctx, add) {
    var C = S().W().city[i];
    for (var j = 0; j < ctx.mods.length; j++) {
      var m = ctx.mods[j];
      if (m.kind !== "city") continue;
      if (!PRED[m.pred](C, st)) continue;
      if (m.exempt && EXEMPT[m.exempt](C, st, f)) continue;
      add(m.k, m.v, m.src, "event");
    }
  }
  function factionMods(st, f, ctx, add) {
    ctx.mods.forEach(function (m) { if (m.kind === "gold") add("gold", m.v, m.src, "event"); });
  }
  function moveMalus(st, u, c) {
    var C = S().W().city[c], n = 0;
    st.mods.forEach(function (m) {
      if (m.until < st.turn || (m.f != null && m.f !== u.f)) return;
      if (m.kind === "move" && RU.UNITS[u.t].land && PRED[m.pred](C, st)) n += m.v;
      if (m.kind === "navyMove" && u.t === "navy") n += m.v;
    });
    return n;
  }

  return { CARDS: CARDS, IDS: IDS, CHOICES: CHOICES, PLAIN: PLAIN, PRED: PRED, EXEMPT: EXEMPT, AFFECT: AFFECT, AREA: AREA, draw: draw, choose: choose, affected: affected,
           aiChoice: aiChoice, cityMods: cityMods, factionMods: factionMods, moveMalus: moveMalus, worldEra: worldEra };
});
