/* engine/victory.js — 승리 5종·점수·진행도 (01_plan 4.14)
 *   var VI = K.require("eng.victory")
 *   VI.score(st, f)      → {total, parts:{cities, techs, wonders, culture, gold, mono, quiz}}
 *   VI.progress(st, f)   → {conquest:{have, need, cities:[…]}, science:{tech24, satellite, techs, ratio},
 *                           culture:{score, need, wonders, wondersNeed, ratio}, economy:{gold, goldNeed, routes, routesNeed, mono, monoNeed, ready, expo, ratio},
 *                           score:{…}}   ratio 0~1 (진행 막대용)
 *   VI.check(st)         → null | {f, type}   (라운드 마감에 apply가 부름)
 *   VI.thresholds(st)
 */
K.define("eng.victory", function (K) {
  "use strict";
  var RU = K.require("eng.rules");
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }
  var TYPES = ["conquest", "science", "culture", "economy", "score"];

  function hasHuman(st) { return st.factions.some(function (F) { return F.kind !== "ai"; }); }
  // f를 주면 그 세력 기준(사람이 있는 판의 AI 좌석은 난이도 goalMul·conquestMul 적용)
  function thresholds(st, f) {
    var base = RU.VICTORY[RU.MODES[st.mode].victory], pm = RU.VICTORY.presetMul && RU.VICTORY.presetMul[st.preset];
    var t = {}; for (var k in base) t[k] = base[k];
    if (t.conquestShare == null) t.conquestShare = RU.VICTORY.conquestShare;
    if (pm) for (var k2 in pm) if (typeof t[k2] === "number") t[k2] = k2 === "conquestShare" ? t[k2] * pm[k2] : Math.round(t[k2] * pm[k2]);
    var F = f != null ? st.factions[f] : null;
    // [GRAND 2026-12-08] 판 모드·난이도별 AI 좌석 기준 배율(aiGoal) — 사람이 없는 판(AI끼리)에도 쓰임. 지금은 큰 판 어려움 경제만.
    var DA = F && F.kind === "ai" && RU.DIFFICULTY_MODE && RU.DIFFICULTY_MODE[st.mode] && RU.DIFFICULTY_MODE[st.mode][F.diff];
    if (DA && DA.aiGoal) for (var k4 in DA.aiGoal) if (typeof t[k4] === "number") t[k4] = Math.round(t[k4] * DA.aiGoal[k4]);
    if (F && F.kind === "ai" && hasHuman(st)) {
      var D = RU.DIFFICULTY[F.diff] || {};
      var DM = RU.DIFFICULTY_MODE && RU.DIFFICULTY_MODE[st.mode] && RU.DIFFICULTY_MODE[st.mode][F.diff];   // 판 모드별 덮어쓰기(큰 판 보통)
      if (DM) D = Object.assign({}, D, DM);
      if (D.goalMul) ["culture", "econGold", "satellite"].forEach(function (k3) { t[k3] = Math.round(t[k3] * D.goalMul); });
      if (D.conquestMul) t.conquestShare = t.conquestShare * D.conquestMul;
    }
    return t;
  }

  function score(st, f) {
    var F = st.factions[f], P = (RU.VICTORY.scoreMode && RU.VICTORY.scoreMode[st.mode]) || RU.VICTORY.score, CU = L("eng.culture");
    var parts = {
      cities: S().citiesOf(st, f).length * P.city,
      techs: Object.keys(F.techs).length * P.tech,
      wonders: CU.wondersOf(st, f) * P.wonder,
      culture: Math.floor(CU.cultureScore(st, f) / P.cultDiv),
      gold: Math.floor(F.tot.gold / P.goldDiv),
      mono: L("eng.trade").monopolies(st, f).length * P.mono,
      quiz: F.tot.quiz * P.quiz
    };
    var t = 0; for (var k in parts) t += parts[k];
    return { total: t, parts: parts };
  }

  function progress(st, f) {
    var F = st.factions[f], T = thresholds(st, f), CU = L("eng.culture"), TR = L("eng.trade");
    var others = st.factions.filter(function (o, i) { return i !== f; });
    var held = others.filter(function (o) { return st.owner[o.firstCapital] === f; }).length;
    var needCap = Math.min(RU.VICTORY.conquestCapitals, others.length);
    var myCities = S().citiesOf(st, f).length, needCities = Math.ceil(S().W().n * T.conquestShare - 1e-9);
    var nt = Object.keys(F.techs).length;
    var cs = CU.cultureScore(st, f), wn = CU.wondersOf(st, f);
    var routes = TR.activeRoutes(st, f).filter(function (r) { return !r.off; }).length;
    var mono = TR.monopolies(st, f).length;
    var eco = { gold: F.tot.gold, goldNeed: T.econGold, routes: routes, routesNeed: T.econRoutes, mono: mono, monoNeed: T.econMono,
                expo: !!F.expo, expoGold: T.expo };
    eco.ready = eco.gold >= eco.goldNeed && routes >= eco.routesNeed && mono >= eco.monoNeed;
    eco.ratio = Math.min(1, (Math.min(1, eco.gold / eco.goldNeed) + Math.min(1, routes / eco.routesNeed) + Math.min(1, mono / eco.monoNeed) + (eco.expo ? 1 : 0)) / 4);
    return {
      conquest: { have: held, need: needCap, cities: others.map(function (o) { return o.firstCapital; }),
                  owned: myCities, ownedNeed: needCities,
                  ratio: Math.max(needCap ? Math.min(1, held / needCap) : 0, Math.min(1, myCities / needCities)) },
      science: { tech24: !!F.techs[24], satellite: !!F.satellite, techs: nt, ratio: Math.min(1, (nt / 24) * 0.8 + (F.satellite ? 0.2 : 0)) },
      culture: { score: cs, need: T.culture, wonders: wn, wondersNeed: T.cultureWonders,
                 ratio: Math.min(1, (Math.min(1, cs / T.culture) * 0.7 + Math.min(1, wn / T.cultureWonders) * 0.3)) },
      economy: eco,
      score: score(st, f)
    };
  }

  function achieved(st, f) {
    var P = progress(st, f), out = [];
    if (RU.MODES[st.mode].scoreOnly) return out;
    if ((P.conquest.need > 0 && P.conquest.have >= P.conquest.need) || P.conquest.owned >= P.conquest.ownedNeed) out.push("conquest");
    if (P.science.satellite) out.push("science");
    if (P.culture.score >= P.culture.need && P.culture.wonders >= P.culture.wondersNeed) out.push("culture");
    if (P.economy.expo) out.push("economy");
    return out;
  }

  function check(st, final) {
    var best = null;
    st.factions.forEach(function (F, f) {
      if (!F.alive) return;
      var a = achieved(st, f);
      if (!a.length) return;
      var type = a[0], rank = TYPES.indexOf(type), sc = score(st, f).total;
      if (!best || rank < best.rank || (rank === best.rank && sc > best.sc)) best = { f: f, type: type, rank: rank, sc: sc };
    });
    // 남은 세력이 하나뿐이면 정복
    var alive = st.factions.filter(function (F) { return F.alive; });
    if (!best && alive.length === 1) best = { f: alive[0].idx, type: "conquest", rank: 0, sc: 0 };
    if (!best && final) {
      st.factions.forEach(function (F, f) {
        if (!F.alive) return;
        var sc = score(st, f).total;
        if (!best || sc > best.sc || (sc === best.sc && f < best.f)) best = { f: f, type: "score", sc: sc };
      });
    }
    return best ? { f: best.f, type: best.type } : null;
  }

  /* ---------- 수업 초점 목표 (07 UX G3, 글 W24) — 보상은 도장만(수치 영향 0) ----------
   * lessonProgress(st, f, id) → {id, steps:[{code, have, need, done}], done, turn?}
   *   exchange: goods2(무역로로 들여온 서로 다른 특산물) · region_route(다른 권역 고을과 무역로)
   *   terrain : land3(평야 40%·산 40%·바닷가 고을을 하나씩) · terrain_fac(논·광산·포구를 지은 수)
   *   industry: transport_tech(교통 기술 RU.LESSON_GOALS.industry.techs) · industry_route(광산·공업 단지 1 + 거리 6 이상 무역로 1)
   * 한 번 이루면 F.lgoal = {id, turn}에 남아(trackLesson) 뒤에 무역로가 끊겨도 done 그대로. */
  function lessonProgress(st, f, id) {
    var LG = RU.LESSON_GOALS && RU.LESSON_GOALS[id];
    if (!LG || !st.factions[f]) return null;
    var W = S().W(), F = st.factions[f], TR = L("eng.trade"), cs = S().citiesOf(st, f);
    var routes = TR.activeRoutes(st, f), have = [];
    if (id === "exchange") {
      have.push(TR.importedGoods(st, f).length);
      have.push(routes.filter(function (r) { return TR.regionOfCity(r.from) !== TR.regionOfCity(r.to); }).length);
    } else if (id === "terrain") {
      var p = cs.some(function (c) { return (W.city[c].terr.p || 0) >= LG.plain; }) ? 1 : 0;
      var m = cs.some(function (c) { return W.city[c].mount >= LG.mountain; }) ? 1 : 0;
      var co = cs.some(function (c) { return W.city[c].coast; }) ? 1 : 0;
      var fac = 0; cs.forEach(function (c) { LG.facs.forEach(function (k) { if (st.bld[c][k]) fac++; }); });
      have.push(p + m + co, fac);
    } else {
      have.push(LG.techs.filter(function (t) { return F.techs[t]; }).length);
      var ind = cs.some(function (c) { return st.bld[c].mine || st.bld[c].factory; }) ? 1 : 0;
      var far = routes.some(function (r) { return (r.dist || 0) >= LG.farDist; }) ? 1 : 0;
      have.push(ind + far);
    }
    var kept = F.lgoal && F.lgoal.id === id;
    var steps = LG.steps.map(function (sx, i) {
      var h = kept ? sx[1] : Math.min(have[i], sx[1]);
      return { code: sx[0], have: h, need: sx[1], done: h >= sx[1] };
    });
    var out = { id: id, steps: steps, done: steps.every(function (x) { return x.done; }) };
    if (kept) out.turn = F.lgoal.turn;
    return out;
  }
  // 행동이 끝날 때(apply) 부른다: 판에 수업 목표가 있으면 사람 좌석마다 처음 이룬 턴을 남김 + 이벤트 lessonGoalDone{f, id}
  function trackLesson(st, ev) {
    var id = st.lessonGoal;
    if (!id || !RU.LESSON_GOALS || !RU.LESSON_GOALS[id]) return;
    st.factions.forEach(function (F, f) {
      if (!F.alive || F.kind === "ai" || (F.lgoal && F.lgoal.id === id)) return;
      var p = lessonProgress(st, f, id);
      if (!p || !p.done) return;
      F.lgoal = { id: id, turn: st.turn };
      var e = { type: "lessonGoalDone", f: f, id: id };
      if (ev) ev.push(e);
      S().pushLog(st, Object.assign({ t: "lessonGoalDone" }, e));
    });
  }

  return { TYPES: TYPES, thresholds: thresholds, score: score, progress: progress, achieved: achieved, check: check,
           lessonProgress: lessonProgress, trackLesson: trackLesson };
});
