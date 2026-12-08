/* engine/trade.js — 특산물 보유·무역로·상인 3단계·독점 (01_plan 4.8)
 *   var TR = K.require("eng.trade")
 *   TR.goodsOf(st, f)                  → {goodId: "own"|"route"|"license"}
 *   TR.capacity(st, f) / TR.activeRoutes(st, f)
 *   TR.merchantKinds(st, f)            → 만들 수 있는 상인 id 목록
 *   TR.checkRoute(st, unitId, to?)     → {ok, why?, preview:{gold, items, kind, dist, newGoods, foreign}}  (to 없으면 상인 위치)
 *   TR.routeCandidates(st, f, home, merchantKind) → [{to, gold, dist, kind, newGoods:[…], foreign}] 값 큰 순
 *   TR.bestRoutes(st, f, n)            → 추천 무역로(내 고을 어디서든, 지금 만들 수 있는 가장 좋은 상인 기준)
 *   TR.routeValue(st, route)           → {gold, sci, items}
 *   TR.monopolies(st, f) → [goodId]    TR.monopolyStatus(st) → {goodId: {owner|-1, have, need, single}}
 *   TR.openRoute(st, unitId, ev) / TR.refreshRoutes(st, ev)   (apply 안에서만)
 */
K.define("eng.trade", function (K) {
  "use strict";
  var RU = K.require("eng.rules"), TD = RU.TRADE;
  function L(n) { return K.require(n); }
  function S() { return L("eng.state"); }

  function goodsOf(st, f) {
    var W = S().W(), out = {};
    for (var i = 0; i < W.n; i++) if (st.owner[i] === f) W.city[i].goods.forEach(function (g) { out[g] = "own"; });
    st.routes.forEach(function (r) {
      if (r.f === f && !r.off) W.city[r.to].goods.forEach(function (g) { if (!out[g]) out[g] = "route"; });
    });
    st.factions[f].licenses.forEach(function (l) { if (l.until >= st.turn && !out[l.g]) out[l.g] = "license"; });
    return out;
  }

  function isPort(st, c) { return (st.bld[c].port || 0) >= 1 || S().W().city[c].dataPort; }
  function isTradePort(st, c) { return st.bld[c].port === 2 || S().W().city[c].dataPort; }

  function capacity(st, f) {
    var cap = TD.capBase, F = st.factions[f];
    S().citiesOf(st, f).forEach(function (c) { if (st.bld[c].market) cap++; if (st.bld[c].port) cap++; });
    var tr = (RU.FACTIONS[F.id] || {}).trait || {};
    if (tr.routeCap) cap += tr.routeCap;
    if (F.techs[12]) cap += 1;
    return cap;
  }
  function activeRoutes(st, f) { return st.routes.filter(function (r) { return r.f === f; }); }

  function merchantKinds(st, f) {
    var F = st.factions[f];
    return RU.MERCHANT_ORDER.filter(function (m) { return F.techs[RU.MERCHANTS[m].tech]; });
  }

  function tradeAllowed(st, f, o) {
    if (o < 0 || o === f) return true;
    var r = S().rel(st, f, o);
    return !!(r && (r.trade || r.ally) && r.st !== "war" && st.factions[f].techs[7]);
  }

  // 상인 종류별 그래프 거리
  function distMap(st, f, home, mk) {
    var W = S().W(), M = RU.MERCHANTS[mk], F = st.factions[f];
    if (M.graph === "port") {
      return S().bfs(home, function (a) {
        var nb = W.sea[a].filter(function (b) { return W.city[b].coast; });
        return nb.concat(W.far[a]);
      }, null);
    }
    var sea = M.graph === "landsea";
    var lim = maxDist(st, f, home, mk);
    return S().bfs(home, function (a) {
      var nb = W.land[a];
      if (F.techs[6]) nb = nb.concat(W.strait[a]);
      if (sea) nb = nb.concat(W.sea[a]);
      return nb;
    }, lim);
  }
  function maxDist(st, f, home, mk) {
    var M = RU.MERCHANTS[mk], F = st.factions[f], d = M.maxDist;
    if (M.graph !== "port") {
      if (F.techs[8]) d += TD.rail8Dist;
      if (M.hubBonus && (isPort(st, home) || st.bld[home].market)) d += M.hubBonus;
    }
    return d;
  }
  function landOnlyDist(st, f, home, to, lim) {
    var W = S().W(), F = st.factions[f];
    var d = S().bfs(home, function (a) { return F.techs[6] ? W.land[a].concat(W.strait[a]) : W.land[a]; }, lim);
    return d[to];
  }

  function newGoodsFor(st, f, to, have) {
    have = have || goodsOf(st, f);
    return S().W().city[to].goods.filter(function (g) { return !have[g]; });
  }

  // 무역로 가치(열려 있는 것 또는 가상의 것)
  function valueOf(st, f, from, to, kind, dist, newN, foreignOwner) {
    var F = st.factions[f], items = [], g = 0, sci = 0;
    function add(v, src) { if (!v) return; g += v; items.push({ v: v, src: src }); }
    add(TD.base, "기본");
    add(newN * TD.perNewGood, "새 특산물 " + newN + "종");
    add(Math.min(TD.distMax, Math.floor(dist / TD.distDiv)), "거리 " + dist);
    if (isPort(st, from) && isPort(st, to)) add(TD.bothPorts, "양 끝 항구");
    var foreign = foreignOwner >= 0 && foreignOwner !== f;
    if (foreign) {
      add(TD.foreignDest, "다른 세력 고을");
      var r = S().rel(st, f, foreignOwner);
      if (r && r.trade) add(TD.treaty, "통상 조약");
      if (F.policies.indexOf("open_port") >= 0) add(RU.POLICY.list.open_port.foreignRoute, "개항 정책");
      var mine = Object.keys(F.techs).length, theirs = Object.keys(st.factions[foreignOwner].techs).length;
      if (mine < theirs) sci += TD.techSpreadSci;
    }
    if (kind === "land") {
      if (F.techs[13]) add(TD.techLand13, "경부고속도로");
      if (goodsHave(st, f).car) add(1, "자동차");
    } else {
      if (F.techs[17]) add(TD.techSea17, "컨테이너 항만");
      if (goodsHave(st, f).ship) add(1, "선박");
      var tr = (RU.FACTIONS[F.id] || {}).trait || {};
      if (tr.seaRouteGold) add(tr.seaRouteGold, "청룡 고유 특성");
    }
    if (F.techs[20]) add(TD.techAll20, "KTX 고속철도");
    if (st.bld[to].orchard && st.owner[to] === f) add(RU.FAC.orchard.routeBonus, "과수원·약초밭");
    return { gold: g, sci: sci, items: items, foreign: foreign };
  }
  var _gh = { st: null, seq: -1, f: -1, v: null };
  function goodsHave(st, f) {
    if (_gh.st === st && _gh.seq === st.seq && _gh.f === f && _gh.turn === st.turn) return _gh.v;
    _gh = { st: st, seq: st.seq, f: f, turn: st.turn, v: goodsOf(st, f) };
    return _gh.v;
  }

  function routeValue(st, r) {
    if (r.off) return { gold: 0, sci: 0, items: [{ v: 0, src: "멈춤" }] };
    var o = st.owner[r.to];
    return valueOf(st, r.f, r.from, r.to, r.kind, r.dist, r.newN, o);
  }

  // 무역로를 열 수 있나(상인 u가 to에서; to 없으면 지금 위치)
  function checkRoute(st, unitId, to) {
    var u = S().unitById(st, unitId);
    if (!u || u.t !== "merchant") return { ok: false, why: "notMerchant" };
    var f = u.f, home = u.home;
    if (to == null) to = u.at;
    var chk = checkFromHome(st, f, home, to, u.mk);
    if (chk.ok && u.at !== to) return { ok: false, why: "notThere", preview: chk.preview };
    return chk;
  }
  // cache = {dm, ld, have}: routeCandidates가 한 번 계산한 거리표를 넘겨 BFS를 아낌
  function checkFromHome(st, f, home, to, mk, have, cache) {
    var M = RU.MERCHANTS[mk];
    if (!M) return { ok: false, why: "badMerchant" };
    if (st.owner[home] !== f) return { ok: false, why: "homeLost" };
    if (to === home) return { ok: false, why: "sameCity" };
    if (activeRoutes(st, f).length >= capacity(st, f)) return { ok: false, why: "capacity" };
    if (st.routes.some(function (r) { return r.f === f && r.from === home && r.to === to; })) return { ok: false, why: "duplicate" };
    var o = st.owner[to];
    if (o >= 0 && o !== f) {
      if (L("eng.combat").atWar(st, f, o)) return { ok: false, why: "atWar" };
      if (!tradeAllowed(st, f, o)) return { ok: false, why: "needTreaty" };
    }
    cache = cache || {};
    var kind, dist;
    if (M.graph === "port") {
      if (!isTradePort(st, home) || !isTradePort(st, to)) return { ok: false, why: "needTradePort" };
      var dm = cache.dm || distMap(st, f, home, mk);
      dist = dm[to] >= 0 ? dm[to] : 12;
      kind = "sea";
    } else {
      var lim = maxDist(st, f, home, mk);
      var d = (cache.dm || distMap(st, f, home, mk))[to];
      if (d < 0 || d > lim) return { ok: false, why: "tooFar", max: lim };
      dist = d;
      var ld = cache.ld ? cache.ld[to] : landOnlyDist(st, f, home, to, lim);
      kind = (ld >= 0 && ld <= lim) ? "land" : "sea";
    }
    var ng = newGoodsFor(st, f, to, have);
    var v = valueOf(st, f, home, to, kind, dist, ng.length, o);
    var endpoint = o === f ? "own" : o < 0 ? "neutral" : "foreign";
    return { ok: true, preview: { gold: v.gold, sci: v.sci, items: v.items, kind: kind, dist: dist, newGoods: ng, foreign: v.foreign, home: home, to: to, endpoint: endpoint } };
  }

  function routeCandidates(st, f, home, mk, limit) {
    var W = S().W(), out = [], have = goodsOf(st, f);
    if (!RU.MERCHANTS[mk]) return out;
    if (st.owner[home] !== f || activeRoutes(st, f).length >= capacity(st, f)) return out;
    var dm = distMap(st, f, home, mk), cache = { dm: dm };
    if (RU.MERCHANTS[mk].graph !== "port") {
      var Fx = st.factions[f];
      cache.ld = S().bfs(home, function (a) { return Fx.techs[6] ? W.land[a].concat(W.strait[a]) : W.land[a]; }, maxDist(st, f, home, mk));
    }
    for (var c = 0; c < W.n; c++) {
      if (c === home || dm[c] < 0) continue;
      var ch = checkFromHome(st, f, home, c, mk, have, cache);
      if (ch.ok) out.push(ch.preview);
    }
    out.sort(function (a, b) { return b.gold - a.gold || a.dist - b.dist || a.to - b.to; });
    return limit ? out.slice(0, limit) : out;
  }

  // homes 없으면 내 고을 전부(무역 장부 "추천 무역로"), AI는 몇 곳만 넘긴다
  function bestRoutes(st, f, n, homes) {
    var ks = merchantKinds(st, f); if (!ks.length) return [];
    var all = [];
    (homes || S().citiesOf(st, f)).forEach(function (home) {
      ks.forEach(function (mk) {
        routeCandidates(st, f, home, mk, 3).forEach(function (p) { p.merchant = mk; all.push(p); });
      });
    });
    all.sort(function (a, b) { return b.gold - a.gold || a.dist - b.dist || a.home - b.home || a.to - b.to; });
    var seen = {}, out = [];
    for (var i = 0; i < all.length && out.length < (n || 3); i++) { var k = all[i].home + ">" + all[i].to; if (!seen[k]) { seen[k] = 1; out.push(all[i]); } }
    return out;
  }

  function openRoute(st, unitId, ev) {
    var u = S().unitById(st, unitId);
    var ch = checkRoute(st, unitId);
    if (!ch.ok) return ch;
    var p = ch.preview, f = u.f;
    var r = { id: st.nextRoute++, f: f, from: p.home, to: p.to, kind: p.kind, dist: p.dist, newN: p.newGoods.length,
              goods: p.newGoods.slice(), foreign: p.foreign, mk: u.mk, since: st.turn, off: false, offUntil: 0 };
    st.routes.push(r);
    L("eng.combat").removeUnit(st, u.id);
    p.newGoods.forEach(function (g) { st.factions[f].tot.goodsUsed[g] = 1; });
    var e = { type: "routeOpened", f: f, route: r.id, from: r.from, to: r.to, gold: p.gold, newGoods: p.newGoods };
    ev.push(e); S().pushLog(st, Object.assign({ t: "routeOpened" }, e));
    return { ok: true, route: r };
  }

  /* ---------- 상인 자동 걷기 (merchantGoto, 2026-12-07 손맛) ----------
   * u.goal = 목적지 고을(없으면 null), u.autoOpen = 닿으면 무역로를 바로 열지(기본 true).
   * 걸음 고르기: 목적지까지 상인이 다닐 수 있는 길(뭍·해협(조운)·객주 이상 뱃길·상단 먼 뱃길)의 고을 수 거리를 재고,
   *   이번 턴 갈 수 있는 곳(combat.reachable — 한 고을에 내 상인 1) 중 가장 가까운 곳으로. 남는 이동이 많은 쪽, 번호 작은 쪽 먼저(결정적).
   *   더 가까워질 수 없으면 "막힘"으로 멈춘다. */
  function merchantNbr(st, u) {
    var W = S().W(), F = st.factions[u.f];
    return function (a) {
      var nb = W.land[a];
      if (F.techs[6]) nb = nb.concat(W.strait[a]);
      if (u.tier >= 2) nb = nb.concat(W.sea[a]);
      if (u.tier >= 3 && F.techs[11]) nb = nb.concat(W.far[a]);
      return nb;
    };
  }
  function goalDist(st, u, to) {
    var CB = L("eng.combat"), nb = merchantNbr(st, u);
    return S().bfs(to, function (a) { return nb(a).filter(function (b) { return CB.canStand(st, u, b, true); }); }, 60);
  }
  // 이번 턴 한 번에 갈 곳(없으면 -1). probe는 상인과 같은 모양의 객체(at·mv만 다를 수 있음)
  function nextStep(st, u, to, dist) {
    var CB = L("eng.combat");
    dist = dist || goalDist(st, u, to);
    var info = CB.reachInfo(st, u), here = dist[u.at], best = -1, bd = here < 0 ? 1e9 : here, bl = -1;
    for (var c in info) {
      c = +c;
      if (c === u.at || !CB.canStand(st, u, c, false)) continue;
      var d = dist[c]; if (d < 0) continue;
      var left = info[c].left;
      if (d < bd || (d === bd && best >= 0 && (left > bl || (left === bl && c < best)))) { bd = d; best = c; bl = left; }
    }
    return best;
  }
  /* 목적지까지 계획: {ok, why?, path:[고을…], legs:[[고을…]…](턴마다 걷는 길), eta(0 = 이번 턴 도착), turns} — 상태를 바꾸지 않음 */
  function merchantPlan(st, unitId, to) {
    var u = S().unitById(st, unitId);
    if (!u || u.t !== "merchant") return { ok: false, why: "notMerchant" };
    if (to == null) to = u.goal;
    if (to == null) return { ok: false, why: "noGoal" };
    var CB = L("eng.combat");
    var probe = { id: u.id, f: u.f, t: u.t, at: u.at, mv: u.mv, tier: u.tier, mk: u.mk, home: u.home };
    var dist = goalDist(st, probe, to);
    if (dist[u.at] < 0) return { ok: false, why: "unreachable", path: [u.at], legs: [], eta: -1, turns: 0 };
    var path = [u.at], legs = [], eta = 0;
    for (var guard = 0; guard < 40 && probe.at !== to; guard++) {
      if (probe.mv <= 0) { eta++; probe.mv = CB.unitMoves(st, probe); continue; }   // 다음 턴
      var nx = nextStep(st, probe, to, dist);
      if (nx < 0) return { ok: false, why: "blocked", path: path, legs: legs, eta: -1, turns: legs.length };
      var info = CB.reachInfo(st, probe), seg = [nx], c = nx;
      while (info[c] && info[c].prev >= 0 && info[c].prev !== probe.at) { c = info[c].prev; seg.unshift(c); }
      legs.push(seg); path = path.concat(seg);
      probe.at = nx; probe.mv = 0;   // 한 턴에 한 번 걷는다(남은 이동은 버림 — 실제 자동 걷기와 같음)
    }
    if (probe.at !== to) return { ok: false, why: "unreachable", path: path, legs: legs, eta: -1, turns: legs.length };
    return { ok: true, path: path, legs: legs, eta: eta, turns: legs.length };
  }
  function stopMerchant(st, u, why, ev) {
    var e = { type: "merchantStopped", f: u.f, unit: u.id, to: u.goal, at: u.at, why: why };
    u.goal = null;
    if (ev) ev.push(e);
    S().pushLog(st, Object.assign({ t: "merchantStopped" }, e));
  }
  /* 목적지 쪽으로 이번 턴 걷고(남은 이동이 있으면), 닿으면 무역로를 연다(autoOpen). apply 안에서만. */
  function merchantAdvance(st, u, ev) {
    if (!u || u.goal == null) return;
    var CB = L("eng.combat");
    var ch = checkFromHome(st, u.f, u.home, u.goal, u.mk);
    if (!ch.ok) { stopMerchant(st, u, ch.why, ev); return; }
    if (u.at !== u.goal && u.mv > 0) {
      var nx = nextStep(st, u, u.goal);
      if (nx < 0) { stopMerchant(st, u, "blocked", ev); return; }
      var p = CB.pathTo(st, u, nx);
      if (!p) { stopMerchant(st, u, "blocked", ev); return; }
      var from = u.at;
      u.at = nx; u.mv = p.left; u.moved = true;
      ev.push({ type: "move", f: u.f, unit: u.id, ut: u.t, from: from, to: nx, path: p.path, auto: true });
      L("eng.diplomacy").updateContacts(st, ev);
    }
    if (u.at === u.goal) {
      var goal = u.goal;
      if (u.autoOpen === false) {
        u.goal = null;
        ev.push({ type: "merchantArrived", f: u.f, unit: u.id, to: goal, opened: false });
        return;
      }
      var r = openRoute(st, u.id, ev);
      if (r.ok) {
        var e = { type: "merchantArrived", f: u.f, unit: u.id, to: goal, opened: true, route: r.route.id };
        ev.push(e);
      } else stopMerchant(st, u, r.why, ev);
    }
  }

  function refreshRoutes(st, ev) {
    var CB = L("eng.combat");
    st.routes = st.routes.filter(function (r) {
      var o = st.owner[r.to], why = null;
      if (!st.factions[r.f].alive) why = "eliminated";
      else if (st.owner[r.from] !== r.f) why = "homeLost";
      else if (o >= 0 && o !== r.f && CB.atWar(st, r.f, o)) why = "war";
      // [조정] 이미 열린 무역로는 도착 고을 주인이 바뀌어도 전쟁이 아니면 이어진다(새 주인과 이문을 나눔 = 외국 무역로).
      //        새로 열 때만 통상 조약이 필요. 중립 고을로 낸 길이 남이 개척하자마자 끊겨 초등생이 납득하기 어려웠다(UI 통합 시험).
      if (why) {
        var e = { type: "routeClosed", f: r.f, route: r.id, from: r.from, to: r.to, why: why };
        if (ev) ev.push(e); S().pushLog(st, Object.assign({ t: "routeClosed" }, e));
        return false;
      }
      r.foreign = o >= 0 && o !== r.f;
      if (r.off && r.offUntil < st.turn) r.off = false;
      return true;
    });
  }

  /* ---------- 독점 ---------- */
  function monopolyStatus(st) {
    var W = S().W(), out = {};
    W.goodsIds.forEach(function (g) {
      var src = W.goods[g].src; if (!src.length) return;
      var cnt = {}, owner = -1;
      src.forEach(function (c) { var o = st.owner[c]; if (o >= 0) cnt[o] = (cnt[o] || 0) + 1; });
      if (src.length === 1) {
        var c = src[0], o = st.owner[c];
        var n = o >= 0 ? st.routes.filter(function (r) { return !r.off && (r.to === c || (r.from === c && r.f === o)); }).length : 0;
        out[g] = { owner: (o >= 0 && n >= TD.monopolySingleRoutes) ? o : -1, single: true, routes: n, need: TD.monopolySingleRoutes, holder: o };
        return;
      }
      var need = Math.ceil(src.length * TD.monopolyShare - 1e-9);
      for (var f in cnt) if (cnt[f] >= need) owner = +f;
      out[g] = { owner: owner, single: false, have: cnt, need: need, total: src.length };
    });
    return out;
  }
  function monopolies(st, f) {
    var ms = monopolyStatus(st), out = [];
    for (var g in ms) if (ms[g].owner === f) out.push(g);
    return out;
  }
  function monopolyInbound(st, f) {
    var W = S().W(), mono = monopolies(st, f), n = 0;
    if (!mono.length) return 0;
    st.routes.forEach(function (r) {
      if (r.f !== f && !r.off && st.owner[r.to] === f && W.city[r.to].goods.some(function (g) { return mono.indexOf(g) >= 0; })) n += TD.monopolyInGold;
    });
    return n;
  }

  /* ---------- 특산물 도감·권역 세트 (07 UX G5) ----------
   * 권역 = 고을 key 앞 두 자리(시·도 코드) → RU.GOODS_SET.regions. 권역 특산물 목록 = 산지 고을이 그 권역에 있는 특산물.
   * F.gfirst = {goodId: [turn, how, from, to]}  처음 가진 순간. how: "start"(판 시작 도읍) | "settle"(개척·문화 개척·새 도시)
   *            | "capture"(점령) | "route"(무역로) | "deal"(거래 사용권). from·to = 고을 번호(사용권은 준 세력 도읍 → 내 도읍).
   * F.gsets  = {regionId: turn}  세트를 채운 턴(권역마다 한 번, 문화 +GOODS_SET.cult). 한 번 채우면 특산물을 잃어도 그대로.
 *            세트에는 그 권역 고을에서 얻은(지금 대고 있는) 특산물만 센다 — 아래 '권역 출처'(F.greg). */
  var _reg = null;
  function regionTable() {
    if (_reg && _reg.W === S().W()) return _reg;
    var W = S().W(), GS = RU.GOODS_SET, byCode = {}, city = [], goods = {};
    GS.order.forEach(function (rid) { GS.regions[rid].codes.forEach(function (c) { byCode[c] = rid; }); });
    for (var i = 0; i < W.n; i++) city.push(byCode[String(W.city[i].key).split("-")[0]] || null);
    GS.order.forEach(function (rid) {
      goods[rid] = W.goodsIds.filter(function (g) { return W.goods[g].src.some(function (c) { return city[c] === rid; }); });
    });
    _reg = { W: W, city: city, goods: goods };
    return _reg;
  }
  function regionOfCity(c) { return regionTable().city[c]; }
  function regionGoods(rid) { return (regionTable().goods[rid] || []).slice(); }
  function regionNeed(rid) { var R = RU.GOODS_SET.regions[rid]; return (R && R.need) || RU.GOODS_SET.need; }
  // 무역로로 들여온 서로 다른 특산물(열 때 새로 얻은 것, 지금 이어진 내 무역로 기준) — 수업 목표 goods2
  function importedGoods(st, f) {
    var out = {};
    st.routes.forEach(function (r) { if (r.f === f) (r.goods || []).forEach(function (g) { out[g] = 1; }); });
    return Object.keys(out).sort();
  }
  function nearOwn(st, f, c) {
    var W = S().W(), list = W.land[c].concat(W.strait[c], W.sea[c], W.far[c]).filter(function (x) { return st.owner[x] === f; });
    return list.length ? Math.min.apply(null, list) : c;
  }
  // 처음 가진 순간의 출처: 이번 행동 이벤트(ev)를 먼저 보고, 없으면 상태에서 찾는다
  function goodSource(st, f, g, kind, ev, silent) {
    var W = S().W(), F = st.factions[f];
    if (kind === "route") {
      var rs = st.routes.filter(function (r) { return r.f === f && !r.off && W.city[r.to].goods.indexOf(g) >= 0; });
      var opened = (ev || []).filter(function (e) { return e.type === "routeOpened" && e.f === f; }).map(function (e) { return e.route; });
      var r = rs.filter(function (x) { return opened.indexOf(x.id) >= 0; })[0] || rs[0];
      return r ? ["route", r.from, r.to] : ["route", F.capital, F.capital];
    }
    if (kind === "license") {
      var li = F.licenses.filter(function (l) { return l.g === g && l.until >= st.turn; })[0];
      var giver = li && st.factions[li.from] ? st.factions[li.from].capital : F.capital;
      return ["deal", giver, F.capital];
    }
    var cs = [];
    for (var i = 0; i < W.n; i++) if (st.owner[i] === f && W.city[i].goods.indexOf(g) >= 0) cs.push(i);
    var hit = null;
    (ev || []).forEach(function (e) {
      if (hit || cs.indexOf(e.city) < 0 || e.f !== f) return;
      if (e.type === "capture") hit = ["capture", nearOwn(st, f, e.city), e.city];
      else if (e.type === "cityGained") hit = ["settle", nearOwn(st, f, e.city), e.city];
    });
    if (hit) return hit;
    var c0 = cs.length ? cs[0] : F.capital;
    return [silent ? "start" : "settle", nearOwn(st, f, c0), c0];
  }
  /* ---------- 권역 출처 (사용자 결정 (다) 2026-12-08: "그 권역 고을에서 얻은 것만 센다") ----------
   * 권역 rid 세트에 특산물 g가 들어가려면 g를 "rid 권역 고을"에서 얻어야 한다.
   *   own   = 우리 고을(rid 안)이 g 산지        → [how(start|settle|capture), 곁의 내 고을, 그 고을, 그 고을]
   *   route = 우리 무역로 도착 고을(rid 안)이 g 산지 → ["route", 출발, 도착, 도착]
   *   deal  = 사용권: 준 세력이 g를 대는 고을(그 세력 고을 또는 그 세력 무역로 도착, rid 안) → ["deal", 준 세력 도읍, 내 도읍, 그 고을]
   * F.greg = {rid: {g: [turn, how, from, to, src]}}  그 권역 고을에서 처음 얻은 기록(src = 권역 안 출처 고을).
   * 세트 판정은 "지금 그 권역 고을에서 대고 있는 것"(goodsOf의 권역판) — 한 번 채우면 gsets 그대로. */
  function supplyOf(st, f) {
    var W = S().W(), F = st.factions[f], out = {};
    function add(g, x) { (out[g] || (out[g] = [])).push(x); }
    for (var i = 0; i < W.n; i++) if (st.owner[i] === f) W.city[i].goods.forEach(function (g) { add(g, { k: "own", c: i }); });
    st.routes.forEach(function (r) {
      if (r.f === f && !r.off) W.city[r.to].goods.forEach(function (g) { add(g, { k: "route", c: r.to, from: r.from, id: r.id }); });
    });
    F.licenses.forEach(function (l) {
      if (l.until < st.turn || !st.factions[l.from]) return;
      var o = l.from, cs = [];
      for (var j = 0; j < W.n; j++) if (st.owner[j] === o && W.city[j].goods.indexOf(l.g) >= 0) cs.push(j);
      st.routes.forEach(function (r) { if (r.f === o && !r.off && W.city[r.to].goods.indexOf(l.g) >= 0 && cs.indexOf(r.to) < 0) cs.push(r.to); });
      cs.forEach(function (c) { add(l.g, { k: "deal", c: c, from: st.factions[o].capital }); });
    });
    return out;
  }
  /** 지금 f가 rid 권역 고을에서 대고 있는 특산물 → {g: 출처 고을(가장 앞)}. 조회 전용 */
  function regionSupply(st, f, rid, sup) {
    sup = sup || supplyOf(st, f);
    var T = regionTable(), out = {};
    (T.goods[rid] || []).forEach(function (g) {
      var x = (sup[g] || []).filter(function (s) { return T.city[s.c] === rid; })[0];
      if (x) out[g] = x.c;
    });
    return out;
  }
  // 권역 rid에서 g를 처음 얻은 기록 [how, from, to, src] — 이번 행동 이벤트(새 무역로·점령·새 고을)를 먼저 본다
  function regionRecord(st, f, list, ev, quiet) {
    var F = st.factions[f];
    var opened = (ev || []).filter(function (e) { return e.type === "routeOpened" && e.f === f; }).map(function (e) { return e.route; });
    var pick = null;
    list.forEach(function (x) {
      if (pick) return;
      if (x.k === "route" && opened.indexOf(x.id) >= 0) pick = x;
      if (x.k === "own" && (ev || []).some(function (e) { return e.f === f && e.city === x.c && (e.type === "capture" || e.type === "cityGained"); })) pick = x;
    });
    pick = pick || list[0];
    if (pick.k === "route") return ["route", pick.from, pick.c, pick.c];
    if (pick.k === "deal") return ["deal", pick.from, F.capital, pick.c];
    var how = quiet ? "start" : "settle";
    (ev || []).forEach(function (e) { if (e.f === f && e.city === pick.c && (e.type === "capture" || e.type === "cityGained")) how = e.type === "capture" ? "capture" : "settle"; });
    return [how, nearOwn(st, f, pick.c), pick.c, pick.c];
  }
  // 옛 저장(F.greg 없음): F.gfirst 기록으로 권역 출처를 되살린다. 출처 고을을 알면(to가 g 산지) 그 고을 권역,
  // 모르면(거래 등) g 산지 권역 중 우리 고을이 있는 권역으로 추정. 지금 대고 있는 것은 trackGoods가 이어서 채운다.
  function migrateRegions(st, f) {
    var W = S().W(), F = st.factions[f], T = regionTable(), greg = {};
    var mine = {};
    for (var i = 0; i < W.n; i++) if (st.owner[i] === f && T.city[i]) mine[T.city[i]] = 1;
    Object.keys(F.gfirst || {}).sort().forEach(function (g) {
      var fr = F.gfirst[g], to = fr[3], rids = [];
      if (typeof to === "number" && fr[1] !== "deal" && W.city[to] && W.city[to].goods.indexOf(g) >= 0 && T.city[to]) rids.push([T.city[to], to]);
      else RU.GOODS_SET.order.forEach(function (rid) {
        if (!mine[rid]) return;
        var c = W.goods[g] ? W.goods[g].src.filter(function (x) { return T.city[x] === rid; })[0] : null;
        if (c != null) rids.push([rid, c]);
      });
      rids.forEach(function (p) { (greg[p[0]] || (greg[p[0]] = {}))[g] = [fr[0], fr[1], fr[2], fr[3], p[1]]; });
    });
    return greg;
  }

  /* 행동이 끝날 때(apply)와 새 판에서 부른다. 새로 가진 특산물 기록(이벤트 goodFirst) + 권역 출처 기록(F.greg)
   * + 권역 세트(이벤트 goodsSet, 문화 +cult — 그 권역 고을에서 대는 것만 셈).
   * silent: 새 판·옛 저장 첫 기록 — goodFirst 이벤트 없이 how "start"로 적음(세트 보너스·goodsSet 이벤트는 그대로). */
  function trackGoods(st, ev, silent) {
    if (!RU.GOODS_SET) return;
    var GS = RU.GOODS_SET, T = regionTable();
    st.factions.forEach(function (F, f) {
      if (!F.alive) return;
      var quiet = silent || !F.gfirst, mig = !F.greg;
      if (!F.greg) F.greg = F.gfirst ? migrateRegions(st, f) : {};
      if (!F.gfirst) F.gfirst = {};
      if (!F.gsets) F.gsets = {};
      var have = goodsOf(st, f), fresh = [];
      Object.keys(have).sort().forEach(function (g) {
        if (F.gfirst[g]) return;
        var src = goodSource(st, f, g, have[g], ev, quiet);
        F.gfirst[g] = [st.turn, src[0], src[1], src[2]];
        fresh.push(g);
        if (!quiet && ev) ev.push({ type: "goodFirst", f: f, g: g, how: src[0], from: src[1], to: src[2] });
      });
      var sup = supplyOf(st, f);
      GS.order.forEach(function (rid) {
        var cur = {};
        (T.goods[rid] || []).forEach(function (g) {
          var list = (sup[g] || []).filter(function (x) { return T.city[x.c] === rid; });
          if (!list.length) return;
          cur[g] = list;
          var R = F.greg[rid] || (F.greg[rid] = {});
          if (!R[g]) R[g] = [st.turn].concat(regionRecord(st, f, list, ev, quiet));
        });
        if (F.gsets[rid] != null) return;
        var got = (T.goods[rid] || []).filter(function (g) { return cur[g]; });
        if (got.length < regionNeed(rid)) return;
        F.gsets[rid] = st.turn;
        F.cult += GS.cult; F.tot.cult += GS.cult;
        var goods = got.slice(0, regionNeed(rid)), srcs = goods.map(function (g) { return F.greg[rid][g][4]; });
        var e = { type: "goodsSet", f: f, region: rid, goods: goods, src: srcs, cult: GS.cult };
        if (ev) ev.push(e);
        S().pushLog(st, Object.assign({ t: "goodsSet" }, e));
      });
      // 옛 저장(옛 규칙으로 찍힌 도장): 되살린 권역 출처로 need종이 안 되면 도장을 지운다(다시 모으면 찍힘). cult는 0이라 수치 영향 없음.
      if (mig) Object.keys(F.gsets).sort().forEach(function (rid) {
        if (Object.keys(F.greg[rid] || {}).length < regionNeed(rid)) delete F.gsets[rid];
      });
    });
  }

  return {
    regionOfCity: regionOfCity, regionGoods: regionGoods, regionNeed: regionNeed, importedGoods: importedGoods, trackGoods: trackGoods,
    supplyOf: supplyOf, regionSupply: regionSupply, migrateRegions: migrateRegions,
    goodsOf: goodsOf, isPort: isPort, isTradePort: isTradePort, capacity: capacity, activeRoutes: activeRoutes,
    merchantKinds: merchantKinds, tradeAllowed: tradeAllowed, checkRoute: checkRoute, checkFromHome: checkFromHome,
    routeCandidates: routeCandidates, bestRoutes: bestRoutes, routeValue: routeValue, valueOf: valueOf,
    invalidate: function () { _gh = { st: null }; },
    openRoute: openRoute, refreshRoutes: refreshRoutes, monopolyStatus: monopolyStatus, monopolies: monopolies,
    merchantPlan: merchantPlan, merchantAdvance: merchantAdvance, merchantNextStep: nextStep,
    monopolyInbound: monopolyInbound, maxDist: maxDist
  };
});
