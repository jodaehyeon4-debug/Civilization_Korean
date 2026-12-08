/* ui/lens.js — 「문명: 한국」 07 UX 개편: 지도 렌즈 4종·행동별 자동 렌즈·산출 근거 핀 G2·사건 렌즈(4.6, 4.9 G2)
 * 소유: A2 (07_ux_plan 7.1). 화면 상태는 K.require("a2ctx")(C)로, 엔진 조회는 C.E.*(ENGINE_API 5·13장)로.
 *
 * K.require("a2lens") →
 *   set(id)          손으로 고르는 렌즈: "faction"(기본) | "settle" | "trade" | "terrain" | "off" | "event"(그 턴 사건이 있을 때만).
 *                    키 1~4·0은 a2_main이 이 함수로 부름(ownKeys 없음). 자동 렌즈를 꺼 둔 것도 풂.
 *   get()            지금 보이는 렌즈 id(자동 렌즈 포함: "merchant" | "unit" | "build" 일 수 있음). manual() = 손으로 고른 것
 *   railButton()     지도 도구 맨 위 [렌즈] 묶음 요소(.a2-lens > #a2-lens-btn + .a2-lens-menu > .a2-lens-opt[data-lens]) — hud.js가 #a2-rail에 붙임
 *   view()           mapsync.applyHighlights가 부름 → {id, dim:[고을], cand:[], candBad:[], event:[]} (강조 묶음). 배너 2줄·렌즈 줄·핀도 여기서 맞춤
 *   preview(spec)    공사 판 등 잠깐 렌즈: {kind:"build", id:"paddy"} → 그 시설을 지을 수 있는 내 고을 밝힘 / null = 끔
 *   pins(city|null)  근거 핀(G2) 켜기·끄기(버스 "a2:pins" {city}도 같음). 고른 고을이 바뀌면 저절로 꺼짐
 *   ownKeys: false
 * 자동 렌즈(4.6.2): 내 상인 고름 → 무역로 후보 위 8곳 / 전투 부대 고름 → 공격 후보 배너 "−5~7" / 개척 가능한 고을 고름 → 개척 렌즈.
 *   고르기를 풀면 손으로 고른 렌즈로 돌아감. 렌즈 줄 [끄기]는 지금 자동 렌즈만 끔(다른 것을 고르면 다시 켜짐).
 * 지도 그림은 MV.highlight 스타일(render3d·render2d 공통 규격 — prompts/ux_notes_wave2.md "A2 하이라이트 규격"),
 * 배너 2줄은 K.require("a2banners").setLens, 핀은 이름표 kind "note"(cls a2-pin) — 모두 DOM·공통 API라 3D·2D 같음.
 */
K.define("a2lens", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var MENU = ["faction", "settle", "trade", "terrain", "off"];
  var DEF = {
    faction: ["1", "세력", "고을마다 어느 세력 땅인지 보여요."],
    settle: ["2", "개척", "지금 개척할 수 있는 이웃 고을과 비용을 보여요."],
    trade: ["3", "특산물·무역", "고을 특산물을 보여요. 우리에게 없는 것은 밝게 보여요."],
    terrain: ["4", "지형·자원", "고을의 땅 모양과 가장 많이 나는 자원을 보여요."],
    off: ["0", "끄기", "다른 표시 없이 지도만 봐요."],
    event: ["", "사건", "이번 사건이 영향을 준 고을을 보여요."],
    merchant: ["", "무역로", ""], unit: ["", "부대", ""], build: ["", "공사", ""]
  };
  var RSHORT = { food: "식량", prod: "생산", gold: "엽전", cult: "문화", sci: "과학" };   // 약어 대신 낱말(08 검토 사소 4)
  var RICON = { food: "food", prod: "prod", gold: "gold", cult: "culture", sci: "science" };
  var RNAME = { food: "식량", prod: "생산", gold: "엽전", cult: "문화", sci: "과학" };

  var manual = "faction";
  var autoOff = null;          // 자동 렌즈를 끈 고르기(같은 고르기 동안만)
  var temp = null;             // preview(spec)
  var pinCity = null, pinLabels = [];
  var cache = { key: null, v: null };
  var bannerKey = null, barKey = null;
  var wrap = null, btn = null, menu = null, bar = null, opts = {};

  function W27(p, def, vars) { return C.t ? C.t("W27." + p, def, vars) : def; }
  function lensName(id) { var d = DEF[id] || ["", id, ""]; return W27("lens.opt." + id + ".name", d[1]) || d[1]; }
  function lensDesc(id) { var d = DEF[id] || ["", "", ""]; return W27("lens.opt." + id + ".desc", d[2]) || d[2]; }
  function myTurn() { try { return !!(C.st && C.myTurn && C.myTurn()); } catch (e) { return false; } }
  function selKey() { var s = C.sel || {}; return (s.unit != null ? "u" + s.unit : "") + "|" + (s.city != null ? s.city : ""); }
  function eventNow() { var st = C.st; return st && st.event && st.event.turn === st.turn && st.event.id ? st.event : null; }

  /* ---------------- 자동 렌즈 ---------------- */
  function autoKind() {
    var st = C.st;
    if (!st || !C.sel || !myTurn() || autoOff === selKey()) return null;
    if (C.sel.unit != null) {
      var u = C.unitById(C.sel.unit);
      if (!u || u.f !== C.viewer) return null;
      if (u.t === "merchant") return u.mv > 0 ? "merchant" : null;
      // 전투 부대: 손으로 고른 정보 렌즈(무역·지형·개척·사건)가 켜져 있으면 그것을 지킴(이동·공격 칸은 mapsync가 늘 그림)
      return u.mv > 0 && (manual === "faction" || manual === "off") ? "unit" : null;
    }
    var c = C.sel.city;
    if (c != null && st.owner[c] < 0) {
      try { if (C.E.settleTargets(st, C.viewer).some(function (x) { return x.city === c; })) return "settle"; } catch (e) {}
    }
    return null;
  }
  function effective() {
    if (temp && temp.kind === "build") return "build";
    var a = autoKind();
    if (a) return a;
    if (manual === "event" && !eventNow()) manual = "faction";
    return manual;
  }

  /* ---------------- 렌즈별 내용 ---------------- */
  function goodsHave(st, f) { try { return C.E.goodsOf(st, f) || {}; } catch (e) { return {}; } }
  function cityGoods(i) { var w = C.E.W().city[i]; return (w && w.goods) || []; }
  // 어둡게 할 고을: 후보가 아니고 보이는(안개 0이 아닌) 고을만 — 가려진 땅은 이미 밑그림이라 다시 칠할 까닭이 없음(성능)
  function others(n, set) { var fog = C.fogArr, out = []; for (var i = 0; i < n; i++) if (!set[i] && (!fog || fog[i] > 0)) out.push(i); return out; }

  function vSettle(st, f, v) {
    var F = st.factions[f], L = C.E.legal(st, f), left = Math.max(0, L.settleLeft || 0);
    var list = left > 0 ? L.settle : C.E.settleTargets(st, f);
    var have = goodsHave(st, f), set = {};
    list.forEach(function (s) {
      var c = s.city; set[c] = 1;
      var ng = cityGoods(c).filter(function (g) { return !have[g]; });
      var short = null;
      if (F.food < s.food) short = { res: RNAME.food, n: s.food - F.food };
      else if (F.gold < s.gold) short = { res: RNAME.gold, n: s.gold - F.gold };
      var ok = !short && left > 0;
      var txt;
      if (ok) {
        txt = W27("lens.banner.settle", "식량 {food} · 엽전 {gold}", { food: s.food, gold: s.gold });
        if (ng.length) txt += " · " + W27("lens.banner.new_good", "새: {good}", { good: ng.map(C.goodName).join("·") });
      } else txt = short ? W27("lens.banner.short", "{res} {n} 모자람", short) : "이번 턴 개척 끝";
      v.cands[c] = { text: txt, icon: ok ? (ng.length ? "goods-craft" : "gold") : null, value: (ok ? 50 : 0) + ng.length * 10, bad: !ok };
      (ok ? v.cand : v.candBad).push(c);
    });
    v.dim = others(st.owner.length, set);
    v.info = list.length ? (left > 0 ? "밝은 고을 = 개척 후보 · 이번 턴 " + left + "번 더" : "이번 턴 개척을 다 했어요") : W27("lens.settle_empty", "지금 개척할 수 있는 이웃이 없어요 — 상인·전쟁으로 넓혀요");
  }

  function vMerchant(st, f, u, v) {
    var list = [];
    try { list = C.E.routeCandidates(st, f, u.home, u.mk, 8) || []; } catch (e) { list = []; }
    var set = {};
    list.forEach(function (p) {
      var pl = C.E.merchantPlan(st, u.id, p.to);
      var eta = pl && pl.ok ? pl.eta : null;
      set[p.to] = 1; v.cand.push(p.to);
      v.cands[p.to] = { text: eta === 0 ? "+" + p.gold + " · 이번 턴" : W27("lens.banner.merchant", "+{gold} · {turns}턴", { gold: p.gold, turns: eta == null ? "?" : eta }), icon: "gold", value: Math.min(99, p.gold) };
    });
    if (u.home != null) { v.keep.push(u.home); set[u.home] = 1; }
    if (u.at != null) set[u.at] = 1;
    v.dim = list.length ? others(st.owner.length, set) : [];
    if (list.length) v.info = "밝은 고을 = 무역로 후보(엽전 큰 순 " + list.length + "곳)";
    else {
      var cap = C.E.routeCapacity(st, f), have = st.routes.filter(function (r) { return r.f === f; }).length;
      v.info = have >= cap ? C.t("W22.preview.merchant_no_cap", "무역로 한도가 꽉 찼어요({have}/{cap}) — 장터나 무역항을 지어요", { have: have, cap: cap }) : "이 상인이 무역로를 열 수 있는 고을이 없어요";
    }
  }

  function vUnit(st, f, u, v) {
    var at = [];
    try { at = C.E.attackTargets(st, u.id) || []; } catch (e) {}
    at.forEach(function (t) {
      var pv = null;
      try { pv = C.E.previewCombat(st, u.id, t.city); } catch (e) {}
      if (!pv || !pv.ok || !pv.def) return;
      v.cands[t.city] = { text: W27("lens.banner.attack", "−{min}~{max}", { min: pv.def.min, max: pv.def.max }), icon: null, value: 0, bad: true };
    });
    v.info = null;
  }

  function vTrade(st, f, v, fog) {
    var have = goodsHave(st, f), n = 0;
    for (var g in have) n++;
    var all = (C.D && C.D.goods ? C.D.goods.length : 45);
    st.owner.forEach(function (o, i) {
      if (fog && fog[i] === 0) return;
      var gs = cityGoods(i);
      if (!gs.length) return;
      var lack = gs.filter(function (g) { return !have[g]; });
      if (lack.length) v.cands[i] = { text: lack.map(C.goodName).join("·"), icon: "goods-craft", value: lack.length * 10 };
      else v.cands[i] = { text: gs.map(C.goodName).join("·"), icon: null, value: 0, bad: true };
    });
    v.info = W27("lens.trade_head", "가진 특산물 {have}/{all}", { have: n, all: all }) + " · 밝은 글자 = 아직 없는 것";
    v.codex = true;
  }

  function landOf(i) {
    var w = C.E.W().city[i] || {}, t = w.terr || {}, L = W27("lens.land", {}) || {};
    if ((t.p || 0) >= 0.4) return L.plain || "평야";
    if ((w.mount || 0) >= 0.4 || (t.m || 0) + (t.M || 0) >= 0.4) return L.mountain || "산";
    if (w.coast) return L.sea || "바닷가";
    if (w.hasRiver) return L.river || "하천";
    return w.dom === "p" ? L.plain || "평야" : w.dom === "h" ? "언덕" : L.mountain || "산";
  }
  function yieldOf(st, f, i) {
    try { return st.owner[i] === f ? C.E.cityYield(st, f, i) : C.E.baseYield(i); } catch (e) { return null; }
  }
  function vTerrain(st, f, v, fog) {
    st.owner.forEach(function (o, i) {
      if (fog && fog[i] === 0) return;
      var y = yieldOf(st, f, i);
      if (!y) return;
      var best = "food";
      ["prod", "gold", "cult", "sci"].forEach(function (k) { if ((y[k] || 0) > (y[best] || 0)) best = k; });
      v.cands[i] = { text: W27("lens.banner.terrain", "{land} · {res} {n}", { land: landOf(i), res: RSHORT[best], n: y[best] || 0 }), icon: RICON[best], value: 0 };
    });
    v.info = "고을을 누르면 자원이 나오는 까닭(근거 핀)이 보여요";
  }

  function vEvent(st, f, v) {
    var ev = eventNow();
    if (!ev) return;
    var area = [];
    try { area = C.E.eventArea(st, ev.id) || []; } catch (e) {}
    var m = (st.mods || []).filter(function (x) { return x.id === ev.id && x.kind === "city" && (x.f == null || x.f === f); })[0];
    var title = (C.t("W14." + ev.id, {}) || {}).title || lensName("event");
    area.forEach(function (c) {
      v.event.push(c);
      v.cands[c] = { text: m ? W27("lens.banner.event", "{res} {v}(이번 턴)", { res: RNAME[m.k] || m.k, v: (m.v > 0 ? "+" : "−") + Math.abs(m.v) }) : title, icon: null, value: 0, bad: true };
    });
    v.info = title + " · 빗금 = 영향을 받은 고을 " + area.length + "곳";
  }

  function vBuild(st, f, v) {
    var id = temp.id, set = {};
    C.myCities(f).forEach(function (c) {
      var o = null;
      try { o = (C.E.buildOptions(st, f, c) || []).filter(function (x) { return x.id === id; })[0]; } catch (e) {}
      if (!o) return;
      var w = C.E.W().city[c] || {}, t = w.terr || {}, L = W27("lens.land", {}) || {};
      if (o.ok) {
        set[c] = 1; v.cand.push(c);
        var txt = id === "paddy" ? W27("lens.banner.build_ok", "{fac} 가능 · {land} {p}%", { fac: C.facName(id, 1), land: L.plain || "평야", p: Math.round((t.p || 0) * 100) })
          : id === "mine" ? W27("lens.banner.build_ok", "{fac} 가능 · {land} {p}%", { fac: C.facName(id, 1), land: L.mountain || "산", p: Math.round((w.mount || 0) * 100) })
          : C.facName(id, 1) + " 가능";
        v.cands[c] = { text: txt, icon: "prod", value: 10 };
      } else if (o.why === "needPlain" || o.why === "needMountain") {
        set[c] = 1; v.candBad.push(c);
        v.cands[c] = { text: W27("lens.banner.build_no", "{land} 40%가 안 돼요", { land: o.why === "needPlain" ? L.plain || "평야" : L.mountain || "산" }), value: 0, bad: true };
      }
    });
    v.dim = others(st.owner.length, set);
    v.info = v.cand.length ? W27("lens.preview_info", "밝은 고을 {n}곳 = 지금 지을 수 있음", { n: v.cand.length }) + (v.candBad.length ? " · " + W27("lens.preview_bad", "점선만 = 땅이 맞지 않음 {n}곳", { n: v.candBad.length }) : "")
      : W27("lens.preview_none", "지금 이 시설을 지을 수 있는 우리 고을이 없어요");
  }

  function compute(id) {
    var st = C.st, f = C.viewer, v = { id: id, dim: [], cand: [], candBad: [], event: [], cands: {}, keep: [], info: null, codex: false };
    if (!st || !st.factions[f]) return v;
    var fog = C.fogArr || null;
    var u = C.sel && C.sel.unit != null ? C.unitById(C.sel.unit) : null;
    try {
      if (id === "settle") vSettle(st, f, v);
      else if (id === "merchant" && u) vMerchant(st, f, u, v);
      else if (id === "unit" && u) vUnit(st, f, u, v);
      else if (id === "trade") vTrade(st, f, v, fog);
      else if (id === "terrain") vTerrain(st, f, v, fog);
      else if (id === "event") vEvent(st, f, v);
      else if (id === "build") vBuild(st, f, v);
    } catch (e) { if (window.console) console.warn("[a2lens]", id, e); }
    return v;
  }

  /* ---------------- 근거 핀(G2) ---------------- */
  function pinList(city) {
    var st = C.st, f = C.viewer;
    if (!st || city == null) return [];
    var y = null, items;
    try { y = st.owner[city] === f ? C.E.cityYield(st, f, city) : null; } catch (e) {}
    if (y && y.items) items = y.items.slice();
    else {
      var b = C.E.baseYield(city); items = (b.items || []).slice();
    }
    function txt(it) {
      var src = String(it.src || "").split(/,\s*/).slice(0, 2).join(", ");
      return src + " · " + RSHORT[it.k] + " +" + it.v;
    }
    // 땅 = 지형·자연(엔진 tag "terr")만. 상업·교통·유산·시설·도읍 보장 같은 규칙은 사람 쪽(08 검토 M4)
    var land = items.filter(function (it) { return it.v > 0 && it.tag === "terr"; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 2);
    var ppl = items.filter(function (it) { return it.v > 0 && it.tag !== "terr" && it.tag !== "floor"; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 2);
    // 핀 사이 간격 = 실제 핀 높이 + 8px(이름표 겹침 판정 여백 2px×2 + 틈). 넓은 화면·글자 크게·칠판에서 핀이 커져도 둘 다 보이게
    var step = pinStep(), out = [], k = 0;
    land.forEach(function (it) { out.push({ id: "a2pin" + k, kind: "note", text: txt(it), unitId: city, priority: 950 - k, dy: 36 + k * step, cls: "a2-pin a2-pin--land" }); k++; });
    ppl.forEach(function (it) { out.push({ id: "a2pin" + k, kind: "note", text: txt(it), unitId: city, priority: 950 - k, dy: 36 + k * step, cls: "a2-pin a2-pin--people" }); k++; });
    return out;
  }
  function pinStep() {
    var host = document.getElementById("a2"), h = 0;
    if (host) {
      var pr = K.el("span", { class: "kmap-lb a2-pin a2-pin--people", text: "가 +1", style: "position:absolute;visibility:hidden;left:0;top:0;" });
      host.appendChild(pr); h = pr.offsetHeight; host.removeChild(pr);
    }
    return Math.max(30, Math.ceil(h || 26) + 8);
  }
  var hooked = null;
  function hookLabels() {
    var MV = C.MV;
    if (!MV || hooked === MV || typeof MV.labels !== "function") return;
    var orig = MV.labels;
    // 배너(A1)가 보내는 이름표 목록 뒤에 근거 핀을 붙인다(mapview·banners 파일은 그대로)
    MV.labels = function (list) { return orig.call(MV, pinLabels.length ? (list || []).concat(pinLabels) : list); };
    hooked = MV;
  }
  function setPins(city) {
    var c = city == null ? null : +city;
    var nx = c == null ? [] : pinList(c);
    var same = c === pinCity && JSON.stringify(nx) === JSON.stringify(pinLabels);
    pinCity = c; pinLabels = nx;
    if (same) return;
    hookLabels();
    try { K.require("a2banners").refresh(); } catch (e) {}
    renderBar(cache.v);
  }

  /* ---------------- 화면: [렌즈] 버튼·목록·렌즈 줄 ---------------- */
  function el(tag, a) { return K.el(tag, a); }
  function root() { return document.getElementById("a2") || document.body; }
  function closeMenu(focusBtn) {
    if (!menu || menu.hidden) return;
    menu.hidden = true; btn.setAttribute("aria-expanded", "false");
    if (focusBtn) btn.focus();
  }
  function openMenu() {
    build();
    renderMenu();
    menu.hidden = false; btn.setAttribute("aria-expanded", "true");
    placeMenu();
    var on = menu.querySelector('.a2-lens-opt[aria-checked="true"]') || menu.querySelector(".a2-lens-opt");
    if (on) on.focus();
  }
  function renderMenu() {
    if (!menu) return;
    var ids = MENU.slice();
    if (eventNow()) ids.splice(4, 0, "event");
    menu.textContent = "";
    var cur = effective();
    ids.forEach(function (id) {
      var d = DEF[id];
      var key = W27("lens.opt." + id + ".key", d[0]);
      var isOff = id === "off";
      var b = el("button", { type: "button", class: "a2-lens-opt" + (isOff ? " a2-lens-opt--off" : ""), role: "menuitemradio", "data-lens": id, "aria-checked": String(cur === id) });
      // "끄기"는 렌즈 종류가 아니라 동작 → 번호 칸 대신 ✕ 아이콘 칸, 이름 "렌즈 끄기", 번호는 뒤에 작게, 위에 굵은 구분선(CSS)
      var kb = el("span", { class: "a2-lens-opt__k", "aria-hidden": "true", text: isOff ? "" : key || "" });
      if (isOff) {
        if (C.ui && C.ui.icon) kb.innerHTML = C.ui.icon("close", 20);
        else if (K.has("icons")) kb.innerHTML = K.require("icons").icon("close", 20);
        else kb.textContent = "×";
      }
      b.appendChild(kb);
      var t = el("span", { class: "a2-lens-opt__t" });
      t.appendChild(el("span", { class: "a2-lens-opt__n", text: isOff ? W27("lens.opt.off.menu", "기본 지도로 돌아가기") : lensName(id) }));
      t.appendChild(el("span", { class: "a2-lens-opt__d", text: lensDesc(id) }));
      b.appendChild(t);
      if (isOff && key) b.appendChild(el("span", { class: "a2-lens-opt__kk", "aria-hidden": "true", text: key }));
      if (key) b.setAttribute("aria-keyshortcuts", key);
      b.addEventListener("click", function () { closeMenu(true); api.set(id); });
      menu.appendChild(b);
      opts[id] = b;
    });
  }
  // 목록이 아래 판(인장 판·탭 판)이나 화면 끝에 깔리지 않게 위로 올림
  function placeMenu() {
    menu.style.top = ""; menu.style.maxHeight = "";
    var wr = wrap.getBoundingClientRect(), mr = menu.getBoundingClientRect();
    var lim = window.innerHeight - 8, top0 = 8;
    ["a2-next", "a2-tabs"].forEach(function (id) {
      var e = document.getElementById(id);
      if (!e || e.hidden || !e.getClientRects().length) return;
      var r = e.getBoundingClientRect();
      if (r.left < mr.right && r.right > mr.left && r.top < lim) lim = r.top - 4;
    });
    var hud = document.getElementById("a2-hud");
    if (hud && hud.getClientRects().length) top0 = hud.getBoundingClientRect().bottom + 4;
    var h = Math.min(mr.height, lim - top0);
    if (h < mr.height) menu.style.maxHeight = Math.max(144, h) + "px";
    if (mr.top + h > lim) menu.style.top = Math.round(Math.max(top0, lim - h) - wr.top) + "px";
  }
  function build() {
    if (wrap) return wrap;
    wrap = el("div", { class: "a2-lens" });
    btn = C.ui && C.ui.btn ? C.ui.btn({ kind: "icon", icon: "layer-region", label: W27("lens.btn", "지도 보기"), onClick: function () { if (menu.hidden) openMenu(); else closeMenu(false); } })
      : el("button", { type: "button", class: "k-btn k-btn--icon", "aria-label": "지도 보기" });
    btn.id = "a2-lens-btn";
    btn.classList.add("a2-lens__btn");
    btn.setAttribute("aria-haspopup", "menu");
    btn.setAttribute("aria-expanded", "false");
    btn.appendChild(el("span", { class: "a2-lens__lbl", "aria-hidden": "true", text: W27("lens.btn", "지도 보기") }));
    menu = el("div", { class: "a2-lens-menu", role: "menu", "aria-label": "지도 보기" });
    menu.hidden = true;
    menu.addEventListener("keydown", function (e) {
      var list = Array.prototype.slice.call(menu.querySelectorAll(".a2-lens-opt")), i = list.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); var n = list[(i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length]; if (n) n.focus(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
    });
    wrap.appendChild(btn); wrap.appendChild(menu);
    document.addEventListener("pointerdown", function (e) { if (menu && !menu.hidden && !wrap.contains(e.target)) closeMenu(false); }, true);
    renderMenu();
    return wrap;
  }
  function ensureBar() {
    if (bar && bar.isConnected) return bar;
    bar = el("div", { id: "a2-lensbar", class: "a2-lensbar", role: "status", "aria-live": "polite" });
    bar.hidden = true;
    root().appendChild(bar);
    return bar;
  }
  function renderBar(v) {
    var b = ensureBar();
    var id = v ? v.id : "faction";
    var inGame = !!(C.st && C.screen === "game");
    var show = inGame && id !== "faction" && id !== "off" && id !== "unit";
    var pinOn = inGame && pinLabels.length > 0;
    document.documentElement.setAttribute("data-a2lens", inGame ? id : "faction");
    var bk = [show, pinOn, id, v && v.info, v && v.codex, pinCity, temp ? temp.id : ""].join("|");
    if (bk === barKey && b.isConnected) return;
    barKey = bk;
    if (!show && !pinOn) { b.hidden = true; b.textContent = ""; return; }
    b.textContent = "";
    var row = el("div", { class: "a2-lensbar__row" });
    var pv = id === "build" && temp;
    if (pv) b.setAttribute("data-preview", temp.id); else b.removeAttribute("data-preview");
    if (show) {
      // 공사 판 미리보기(F1 queue.js → preview): "미리보기: 논 지을 곳 · 밝은 고을 3곳" — 끄기는 판이 맡음(판을 닫거나 줄에서 벗어나면 꺼짐)
      var head = pv ? W27("lens.preview_bar", "미리보기: {fac} 지을 곳", { fac: C.facName ? C.facName(temp.id, 1) : temp.id }) : W27("lens.bar", "지도 보기: {name}", { name: lensName(id) });
      row.appendChild(el("span", { class: "a2-lensbar__h", text: head }));
      if (v.info) row.appendChild(el("span", { class: "a2-lensbar__i", text: v.info }));
      if (v.codex) row.appendChild(mkBtn(W27("lens.trade_codex", "도감"), function () { C.openOver("trade", { tab: "codex" }); }));
      if (!pv) row.appendChild(mkBtn(W27("lens.off_btn", "끄기"), function () { api.off(); }));
      b.appendChild(row);
    }
    if (pinOn) {
      var r2 = el("div", { class: "a2-lensbar__row a2-lensbar__pins" });
      r2.appendChild(el("span", { class: "a2-lensbar__h", text: (C.cname ? C.cname(pinCity) : "") + " 자원 근거" }));
      r2.appendChild(el("span", { class: "a2-pinkey a2-pinkey--land", text: W27("pin.land", "땅이 준 것") }));
      r2.appendChild(el("span", { class: "a2-pinkey a2-pinkey--people", text: W27("pin.people", "사람이 만든 것") }));
      r2.appendChild(mkBtn("핀 닫기", function () { setPins(null); }));
      b.appendChild(r2);
    }
    b.hidden = false;
    // 수업 목표 줄(#a2-goalbar)이 보이면 그 아래에 붙임
    var gb = document.getElementById("a2-goalbar");
    var gh = gb && !gb.hidden && gb.getClientRects().length ? gb.getBoundingClientRect().height + 4 : 0;
    b.style.setProperty("--a2-lensbar-off", gh + "px");
  }
  function mkBtn(text, fn) {
    var x = el("button", { type: "button", class: "a2-lensbar__b", text: text });
    x.addEventListener("click", fn);
    return x;
  }

  /* ---------------- 지도에 반영 ---------------- */
  function view() {
    var st = C.st;
    hookLabels();
    var id = effective();
    // 고른 고을이 바뀌면 핀은 꺼짐 · 지형 렌즈에서 고을을 고르면 그 고을 핀(G2)
    var sc = C.sel ? C.sel.city : null;
    if (pinCity != null && sc !== pinCity) setPins(null);
    if (manual === "terrain" && (id === "terrain" || id === "unit") && sc != null && pinCity !== sc) setPins(sc);
    var key = [id, st && st.turn, st && st.cur, selKey(), C.viewer, temp ? temp.id : "", C.fogArr ? C.fogArr.length : 0].join("|");
    var v;
    if (cache.key === key && cache.st === st) v = cache.v;
    else { v = compute(id); cache = { key: key, st: st, v: v }; }
    // 배너 2줄(A1 API) — 바뀔 때만
    var bk = JSON.stringify([v.cands, v.keep]);
    if (bk !== bannerKey) {
      bannerKey = bk;
      var has = false;
      for (var k in v.cands) { has = true; break; }
      try { K.require("a2banners").setLens(has || v.keep.length ? { cands: v.cands, keep: v.keep } : null); } catch (e) {}
    }
    renderBar(v);
    if (menu && !menu.hidden) renderMenu();
    else MENU.concat(["event"]).forEach(function (m) { if (opts[m]) opts[m].setAttribute("aria-checked", String(m === id)); });
    if (btn) btn.setAttribute("aria-pressed", String(id !== "faction" && id !== "off"));
    return v;
  }
  function apply() {
    if (C.applyHighlights) C.applyHighlights();
    else view();
  }

  var api = {
    ownKeys: false,
    set: function (id) {
      if (!DEF[id] || id === "merchant" || id === "unit" || id === "build") return;
      if (id === "event" && !eventNow()) return;
      manual = id;
      autoOff = selKey();   // 손으로 고르면 지금 고르기의 자동 렌즈보다 그것을 보여 줌
      if (id === "faction" || id === "off") setPins(null);
      apply();
      if (C.ui && C.ui.live) C.ui.live(W27("lens.bar", "지도 보기: {name}", { name: lensName(id) }));
    },
    off: function () {
      if (autoKind()) autoOff = selKey();
      manual = "off";
      temp = null;
      setPins(null);
      apply();
    },
    get: function () { return effective(); },
    manual: function () { return manual; },
    railButton: function () { return build(); },
    view: view,
    preview: function (spec) { temp = spec && spec.kind === "build" && spec.id ? { kind: "build", id: spec.id } : null; apply(); },
    pins: function (city) { setPins(city); },
    pinCity: function () { return pinCity; },
    reset: function () { manual = "faction"; autoOff = null; temp = null; pinCity = null; pinLabels = []; cache = { key: null }; bannerKey = null; barKey = null; }
  };

  K.bus.on("a2:pins", function (o) { if (C.st) setPins(o && o.city != null ? o.city : null); });
  return api;
});
