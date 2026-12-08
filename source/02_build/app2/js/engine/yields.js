/* engine/yields.js — 고을 산출(근거 내역 포함)·세력 수입·민심 (01_plan 4.2·4.3, SCHEMA 4장)
 *   var Y = K.require("eng.yields")
 *   Y.deriveGame(city, terr, coast)   SCHEMA 4장 식(derive_yields.py와 같음). game 블록이 없을 때 대신 계산.
 *   Y.cityYield(st, f, i)             → {food,prod,gold,cult,sci, items:[{k, v, src, tag?}]}   (f가 가진 고을 기준)
 *   Y.baseYield(i)                    → 데이터 기본값 + why 태그 + items(땅 terr / 사람 role로 나눈 기본 산출 — 중립 고을 패널용)
 *   Y.income(st, f)                   → {total:{food,prod,gold,cult,sci}, net:{food,gold}, cities:{i:…}, items:[…], happy:{value, items}}
 *   Y.happiness(st, f, ctx?)          → {value, items}
 * items의 src는 사람이 읽는 짧은 근거(한국어), tag는 UI가 아이콘·묶기용으로 쓰는 기계 id.
 */
K.define("eng.yields", function (K) {
  "use strict";
  var RU = K.require("eng.rules");
  function L(n) { return K.require(n); }
  var RES = RU.RES;
  var HEAVY = { "중화학": 1, "철강": 1, "조선": 1, "자동차": 1, "석유화학": 1 };
  var TECHI = { "전자·반도체": 1, "바이오": 1, "항공우주": 1 };

  function R(x) { return Math.floor(x + 0.5 + 1e-9); }
  function clip(v) { return v < 0 ? 0 : v > 9 ? 9 : v; }
  function pct(x) { return Math.floor(x * 100 + 0.5); }

  /* SCHEMA 4장 — derive_yields.py와 한 줄씩 같은 순서 */
  function deriveGame(c, terr, coast) {
    var ind = {}; (c.industry || []).forEach(function (t) { ind[t] = 1; });
    var tr = {}; (c.transport || []).forEach(function (t) { tr[t] = 1; });
    var p = terr.p, h = terr.h, m = terr.m, M = terr.M;
    var why = { food: [], prod: [], gold: [], cult: [], sci: [] };
    function tp(a, name, x) { if (x >= 0.10) a.push(name + " " + pct(x) + "%"); }
    var food = R(4 * p + 1.5 * h);
    if (food > 0) { tp(why.food, "평야", p); tp(why.food, "언덕", h); }
    if (ind["곡창"]) { food += 2; why.food.push("곡창"); }
    if (ind["밭농사·과수"]) { food += 1; why.food.push("밭농사·과수"); } else if (ind["축산"]) { food += 1; why.food.push("축산"); }
    if (ind["어업·양식"]) { food += 1; why.food.push("어업·양식"); } else if (ind["염전·갯벌"]) { food += 1; why.food.push("염전·갯벌"); }
    if (ind["고랭지농업"]) { food += 1; why.food.push("고랭지농업"); }
    food = Math.max(1, food);
    var prod = R(3 * (m + M) + 1.5 * h);
    if (prod > 0) { tp(why.prod, "언덕", h); tp(why.prod, "산지", m); tp(why.prod, "높은 산", M); }
    if (ind["광업"]) { prod += 2; why.prod.push("광업"); }
    if (ind["임업"]) { prod += 1; why.prod.push("임업"); }
    var hv = (c.industry || []).filter(function (t) { return HEAVY[t]; });
    if (hv.length) { prod += 3; why.prod.push(hv[0]); }
    if (ind["기계"]) { prod += 2; why.prod.push("기계"); } else if (ind["섬유"]) { prod += 2; why.prod.push("섬유"); }
    if (ind["발전"]) { prod += 1; why.prod.push("발전"); }
    var gold = 1;
    if (ind["항만물류"] || tr.port) { gold += 3; why.gold.push("무역항"); }
    else if (coast) { gold += 1; why.gold.push("바닷가"); }
    if (ind["상업·금융"]) { gold += 2; why.gold.push("상업·금융"); }
    if (ind["교통결절"] || tr.hub) { gold += 1; why.gold.push("교통결절"); }
    var pc = c.popClass || 1;
    if (Math.floor(pc / 2) > 0) { gold += Math.floor(pc / 2); why.gold.push("인구 등급 " + pc); }
    var her = c.heritage || [], n = Math.min(2, her.length), cult = n;
    if (n) {
      var u = her.slice(0, 2).filter(function (x) { return x.unesco; }).length;
      if (u) why.cult.push("세계유산 " + u);
      if (n - u) why.cult.push("문화유산 " + (n - u));
    }
    if (ind["역사문화"]) { cult += 2; why.cult.push("역사문화"); }
    if (ind["관광"]) { cult += 1; why.cult.push("관광"); }
    if (c.festival) { cult += 1; why.cult.push("축제"); }
    var sci = 0;
    if (ind["연구"]) { sci += 3; why.sci.push("연구"); }
    if (ind["대학"]) { sci += 1; why.sci.push("대학"); }
    var te = (c.industry || []).filter(function (t) { return TECHI[t]; });
    if (te.length) { sci += 1; why.sci.push(te[0]); }
    if (pc >= 5) { sci += 1; why.sci.push("인구 등급 " + pc); }
    if (ind["행정"]) { sci += 1; why.sci.push("행정"); }
    var g = { food: clip(food), prod: clip(prod), gold: clip(gold), cult: clip(cult), sci: clip(sci) };
    var adj = c.adjust;
    if (adj && typeof adj === "object") {
      RES.forEach(function (k) {
        if (adj[k] === 1 || adj[k] === -1) {
          g[k] = clip(g[k] + adj[k]);
          why[k].push("손보기 " + (adj[k] > 0 ? "+" : "") + adj[k] + (adj.reason ? "(" + adj.reason + ")" : ""));
        }
      });
    }
    g.why = why;
    return g;
  }

  /* 고을 기본 산출을 "땅이 준 것(terr)"과 "사람이 만든 것(role)"으로 나눔(07 G2 · 08 검토 M4). 합·수치는 그대로(조회용 items만).
   * 지형·자연(평야·언덕·산지·바닷가·곡창·어업·광업·임업 같은 1차 산업)은 땅, 상업·금융·교통·인구·행정·연구·유산·축제·관광·중공업은 사람.
   * role 쪽은 SCHEMA 4장 식의 더하는 값으로 세고, 나머지(지형 식·자르기·손보기)는 땅 쪽에 둔다. */
  var ROLE_V = { prod: { "중화학": 3, "철강": 3, "조선": 3, "자동차": 3, "석유화학": 3, "기계": 2, "섬유": 2, "발전": 1 },
    gold: { "무역항": 3, "상업·금융": 2, "교통결절": 1 } };
  var WHY_NAME = { "교통결절": "교통이 모이는 곳" };   // 초등 5학년에게 낯선 말(08 검토 사소 3)
  function whyName(w) { return WHY_NAME[w] || w; }
  function baseItems(i) {
    var c = L("eng.state").W().city[i], out = [];
    RES.forEach(function (k) {
      var b = c.y[k];
      if (!b) return;
      var why = (c.why && c.why[k]) || [], land = [], role = [], rv = 0;
      if (k === "gold") rv = 1;                                  // 고을 기본 엽전 1(사람이 사는 곳)
      why.forEach(function (w) {
        var m;
        if (k === "cult" || k === "sci") { role.push(w); return; }
        if (k === "gold" && (m = /^인구 등급 (\d+)/.exec(w))) { rv += Math.floor(+m[1] / 2); role.push(w); return; }
        if (ROLE_V[k] && ROLE_V[k][w] != null) { rv += ROLE_V[k][w]; role.push(w); return; }
        if (/^손보기/.test(w)) return;
        land.push(w);
      });
      if (k === "cult" || k === "sci") rv = b;
      rv = Math.max(0, Math.min(b, rv));
      var lv = b - rv;
      if (lv > 0 && !land.length) { rv = b; lv = 0; }               // 땅 쪽 근거가 없으면 모두 사람 쪽("고을 기본")
      if (lv > 0) out.push({ k: k, v: lv, src: land.map(whyName).join(", "), tag: "terr" });
      if (rv > 0) out.push({ k: k, v: rv, src: role.length ? role.map(whyName).join(", ") : "고을 기본", tag: "role" });
    });
    return out;
  }
  function baseYield(i) {
    var c = L("eng.state").W().city[i];
    return { food: c.y.food, prod: c.y.prod, gold: c.y.gold, cult: c.y.cult, sci: c.y.sci, why: c.why, items: baseItems(i) };
  }

  /* ---------- 세력 맥락(한 번 계산해 고을마다 씀) ---------- */
  function ctxOf(st, f) {
    var F = st.factions[f], TR = L("eng.trade");
    var goods = TR.goodsOf(st, f);
    var pol = {}; F.policies.forEach(function (p) { pol[p] = 1; });
    var won = {}; // 내가 가진 고을에 지어진 유산
    for (var wid in st.wonders) { var c = st.wonders[wid]; if (st.owner[c] === f) won[wid] = c; }
    var domIn = {}; // 국내 무역로 도착 고을 → 개수
    st.routes.forEach(function (r) {
      if (r.f === f && !r.off && st.owner[r.to] === f) domIn[r.to] = (domIn[r.to] || 0) + 1;
    });
    return { F: F, f: f, goods: goods, pol: pol, won: won, domIn: domIn, era: F.era, tech: F.techs,
             mods: st.mods.filter(function (m) { return m.until >= st.turn && (m.f == null || m.f === f); }) };
  }

  function has(ctx, g) { return !!ctx.goods[g]; }
  function hasTech(ctx, t) { return !!ctx.tech[t]; }

  function cityYield(st, f, i, ctx) {
    ctx = ctx || ctxOf(st, f);
    var W = L("eng.state").W(), C = W.city[i], F = ctx.F;
    var out = { food: 0, prod: 0, gold: 0, cult: 0, sci: 0, items: [] };
    function add(k, v, src, tag) { if (!v) return; out[k] += v; out.items.push({ k: k, v: v, src: src, tag: tag || "" }); }
    var isCap = F.capital === i;
    baseItems(i).forEach(function (it) { add(it.k, it.v, it.src, it.tag); });   // 고을 기본(땅 terr · 사람 role)
    RES.forEach(function (k) {
      var b = C.y[k];
      if (isCap) {
        var mn = RU.START.capMin[k];
        if (b < mn) add(k, mn - b, "도읍 최소 보장", "capmin");
        if (F.capBonus[k]) add(k, F.capBonus[k], "기본 지원", "capbonus");
      }
    });
    var B = st.bld[i] || {}, FAC = RU.FAC;
    if (B.market) { add("gold", 2, "장터", "market"); if (ctx.pol.market_day) add("gold", 1, "5일장 진흥", "policy"); }
    if (B.paddy) add("food", 2, "논과 저수지", "paddy");
    if (B.orchard) { add("food", 1, "과수원·약초밭", "orchard"); add("gold", 1, "과수원·약초밭", "orchard"); }
    if (B.port === 1) add("gold", 1, "포구", "port");
    if (B.port === 2) { add("gold", 3, "무역항", "port"); if (hasTech(ctx, 17)) add("gold", 2, "컨테이너 항만", "tech"); }
    if (B.mine) {
      add("prod", 3, "광산", "mine");
      if (hasTech(ctx, 9)) { add("prod", 1, "광업", "tech"); if (has(ctx, "coal")) add("prod", 1, "석탄", "good"); }
    }
    if (B.factory) {
      add("prod", 4, "공업 단지", "factory");
      if (C.goods.some(function (g) { var d = W.goods[g]; return d && (d.cat === "공산품" || d.cat === "첨단"); })) add("prod", 2, "공산품 특산물", "factory");
      if (has(ctx, "machine")) add("prod", 1, "기계", "good");
      if (ctx.pol.industrial_park) add("prod", 2, "산업 단지 육성", "policy");
    }
    if (B.academy) {
      var lv = B.academy, s = FAC.academy.yields[lv - 1].sci;
      add("sci", s, FAC.academy.levelName[lv - 1], "academy");
      if (lv === 3) {
        var labExtra = 0;
        if (C.ind["연구"]) { add("sci", 2, "연구 고을 연구소", "academy"); labExtra += 2; }
        if (has(ctx, "semi")) { add("sci", 2, "반도체", "good"); labExtra += 2; }
        if (has(ctx, "display")) { add("sci", 1, "전자·디스플레이", "good"); labExtra += 1; }
        if (ctx.pol.research_support) { add("sci", 2, "연구 지원", "policy"); labExtra += 2; }
        if (hasTech(ctx, 22)) add("sci", Math.floor((s + labExtra) * 0.5), "연구개발특구", "tech");
      }
    }
    if (B.festival_hall) add("cult", 2, "축제마당", "festival_hall");
    // 기술
    if (hasTech(ctx, 16) && C.hasRiver) { add("food", 1, "다목적댐", "tech"); add("prod", 1, "다목적댐", "tech"); }
    if (hasTech(ctx, 19) && C.goods.indexOf("semi") >= 0) { add("sci", 3, "반도체 기술", "tech"); add("prod", 2, "반도체 기술", "tech"); }
    // 정책
    if (ctx.pol.balanced_dev && C.pop <= RU.POLICY.list.balanced_dev.smallPop) RES.forEach(function (k) { add(k, 1, "균형 발전", "policy"); });
    if (ctx.pol.mudflat_care && (C.ind["어업·양식"] || C.ind["염전·갯벌"])) add("food", 1, "갯벌 보전", "policy");
    // 유산
    var wid = st.wonder[i];
    if (wid && st.wonders[wid] === i) {
      var WD = RU.WONDERS[wid];
      for (var k in WD.y) add(k, WD.y[k], "유산", "wonder");
      if (ctx.pol.heritage) add("cult", 2, "문화재 보호", "policy");
    }
    if (ctx.won.baekje != null && ctx.won.baekje !== i && W.land[ctx.won.baekje].indexOf(i) >= 0) add("cult", 1, "백제역사유적지구 이웃", "wonder");
    if (ctx.won.getbol != null && C.coast) add("food", 1, "한국의 갯벌", "wonder");
    // 국내 무역로 도착
    if (ctx.domIn[i]) { add("food", ctx.domIn[i] * RU.TRADE.domesticFood, "국내 무역로 도착", "route"); add("prod", ctx.domIn[i] * RU.TRADE.domesticProd, "국내 무역로 도착", "route"); }
    // 사건·계절
    L("eng.events").cityMods(st, f, i, ctx, add);
    var season = (st.turn - 1) % 4;
    if (season === 2 && C.terr.p >= RU.SEASON.autumnPlain && out.food > 0) add("food", R(out.food * (RU.SEASON.autumnMul - 1)), "가을 수확", "season");
    RES.forEach(function (k) { if (out[k] < 0) { out.items.push({ k: k, v: -out[k], src: "0 아래로 내려가지 않음", tag: "floor" }); out[k] = 0; } });
    return out;
  }

  function happiness(st, f, ctx) {
    ctx = ctx || ctxOf(st, f);
    var W = L("eng.state").W(), F = ctx.F, H = RU.HAPPY, items = [], v = 0;
    function add(x, src) { if (!x) return; v += x; items.push({ v: x, src: src }); }
    var cs = L("eng.state").citiesOf(st, f);
    add(H.base, "기본");
    add(-Math.floor(cs.length / H.perCities), "고을 수 " + cs.length);
    var lux = 0;
    for (var g in ctx.goods) if (W.goods[g] && W.goods[g].grade === "사치") lux++;
    add(lux * H.luxury, "귀한 특산물 " + lux + "종");
    if (ctx.pol.hyangyak) add(RU.POLICY.list.hyangyak.happy, "향약");
    if (ctx.pol.mudflat_care && cs.some(function (i) { return W.city[i].coast; })) add(1, "갯벌 보전");
    if (ctx.goods.bio) add(2, "바이오");
    var fh = cs.filter(function (i) { return st.bld[i].festival_hall; }).length;
    add(fh, "축제마당");
    if (ctx.won.bulguksa != null) add(1, "불국사와 석굴암");
    if (ctx.won.royaltombs != null) add(2, "조선왕릉");
    if (F.festivalUntil >= st.turn) add(RU.PROJECTS.festival.happy, "축제");
    var wars = 0;
    for (var o = 0; o < st.factions.length; o++) {
      if (o === f) continue;
      var r = L("eng.state").rel(st, f, o);
      if (r && r.st === "war" && st.turn - r.warSince > H.warWearyAfter) wars++;
    }
    add(-wars * H.warWeary, "오래 이어진 전쟁");
    ctx.mods.forEach(function (m) { if (m.happy) add(m.happy, m.src); });
    return { value: v, items: items };
  }

  function income(st, f) {
    var S = L("eng.state"), TR = L("eng.trade"), W = S.W();
    var ctx = ctxOf(st, f), F = ctx.F;
    var res = { total: { food: 0, prod: 0, gold: 0, cult: 0, sci: 0 }, cities: {}, items: [], happy: null, net: {} };
    var T = res.total;
    function add(k, v, src, tag) { if (!v) return; T[k] += v; res.items.push({ k: k, v: v, src: src, tag: tag || "" }); }
    var cs = S.citiesOf(st, f);
    var sum = { food: 0, prod: 0, gold: 0, cult: 0, sci: 0 };
    cs.forEach(function (i) {
      var y = cityYield(st, f, i, ctx);
      res.cities[i] = y;
      RES.forEach(function (k) { sum[k] += y[k]; });
    });
    RES.forEach(function (k) { add(k, sum[k], "고을 " + cs.length + "곳", "cities"); });
    // 무역
    var rv = 0, rvc = 0, rcult = 0;
    st.routes.forEach(function (r) {
      if (r.f === f && !r.off) {
        var v = TR.routeValue(st, r);
        rv += v.gold; rvc++;
        if (v.sci) add("sci", v.sci, "기술 전파", "route");
        if (r.foreign && F.techs[23]) rcult++;
      } else if (r.f !== f && !r.off && st.owner[r.to] === f && r.foreign) {
        add("gold", RU.TRADE.foreignDestGold, "다른 세력 무역로 도착", "route");
      }
    });
    add("gold", rv, "무역로 " + rvc + "개", "routes");
    if (rcult) add("cult", rcult, "한류 문화(다른 세력 무역로)", "tech");
    var common = 0, luxN = 0;
    for (var g in ctx.goods) {
      var gd = W.goods[g]; if (!gd) continue;
      if (gd.grade === "일반") common++;
      if (gd.grade === "사치") luxN++;
    }
    add("gold", Math.min(RU.ECON.commonMax, common * RU.ECON.goldenCommonPer), "일반 특산물 " + common + "종", "goods");
    add("cult", luxN * RU.ECON.luxCult, "귀한 특산물 " + luxN + "종", "goods");
    var mono = TR.monopolies(st, f);
    add("gold", mono.length * RU.TRADE.monopolyGold, "독점 " + mono.length, "monopoly");
    var monoIn = TR.monopolyInbound(st, f);
    add("gold", monoIn, "독점 특산물을 찾는 무역로", "monopoly");
    // 거래(엽전/턴)
    st.deals.forEach(function (d) {
      if (d.kind === "gpt" && d.until >= st.turn) { if (d.to === f) add("gold", d.n, "거래(엽전/턴)", "deal"); if (d.from === f) add("gold", -d.n, "거래(엽전/턴)", "deal"); }
    });
    L("eng.events").factionMods(st, f, ctx, add);
    // 비율 효과
    var H = happiness(st, f, ctx); res.happy = H;
    function mul(k, m, src, tag) { var d = Math.floor(T[k] * m + 0.5) - T[k]; add(k, d, src, tag); }
    if (ctx.pol.silhak) mul("sci", 1 + RU.POLICY.list.silhak.sciMul, "실학", "policy");
    var fd = RU.FACTIONS[F.id];
    if (fd && fd.trait.cultMul) mul("cult", fd.trait.cultMul, "주작 고유 특성", "trait");
    if (F.techs[23]) mul("cult", 1.25, "한류 문화", "tech");
    if (ctx.goods.coal && F.era >= 2) mul("prod", 1.05, "석탄(2시대)", "good");
    if (H.value >= RU.HAPPY.goldenAt) { mul("gold", 1 + RU.HAPPY.goldenMul, "태평성대", "happy"); mul("cult", 1 + RU.HAPPY.goldenMul, "태평성대", "happy"); }
    if (H.value < 0) {
      var m = Math.max(RU.HAPPY.lowMulMin, 1 + RU.HAPPY.lowMulPer * H.value);
      RES.forEach(function (k) { if (T[k] > 0) mul(k, m, "민심이 낮음", "happy"); });
    }
    if ((st.turn - 1) % 4 === 3) mul("food", RU.SEASON.winterMul, "겨울", "season");
    if (F.kind === "ai") {
      var DD = RU.DIFFICULTY[F.diff] || {}, dm = DD.yieldMul || 1;
      RES.forEach(function (k) {
        var m2 = k === "sci" && DD.sciMul != null ? DD.sciMul : dm;
        if (m2 !== 1 && T[k] > 0) mul(k, m2, "AI 난이도", "difficulty");
      });
    }
    // 유지비
    var combat = st.units.filter(function (u) { return u.f === f && !RU.UNITS[u.t].civilian; }).length;
    var upkeepFood = combat * RU.ECON.unitFood;
    var upkeepGold = Math.max(0, combat - RU.ECON.unitFreeGold) * RU.ECON.unitGoldUpkeep;
    res.upkeep = { food: upkeepFood, gold: upkeepGold, units: combat };
    res.net = { food: T.food - upkeepFood, gold: T.gold - upkeepGold, prod: T.prod, cult: T.cult, sci: T.sci };
    return res;
  }

  return { deriveGame: deriveGame, baseYield: baseYield, ctxOf: ctxOf, cityYield: cityYield, income: income, happiness: happiness, R: R };
});
