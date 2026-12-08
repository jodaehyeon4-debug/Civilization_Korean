/* ui/report.js — 「문명: 한국」 07 UX 개편: 수업 목표 줄 + 국토 보고서(영토 변천 4컷·내가 고른 고을·대표 무역로·문장 틀·복사 글·크게 보기)
 * 소유: C3 (07_ux_plan 7.1, 4.9 G3·G4). 모듈 이름 K.require("a2report").
 *   goalInfo(st, f)           수업 초점 목표 진행(E.lessonGoal + 글) | null
 *   installGoalBar()          게임 화면 위쪽 수업 목표 줄(자동 설치: 이 모듈을 처음 require 할 때 bus 'a2:state'에 걸림)
 *   build(opts)               결과 화면 [국토 보고서] 탭 내용 → DOM(.a2-report)
 *   cuts(st)                  영토 변천 컷 목록 [{turn, label, own}] (st.hist가 없으면 지금 상태 1컷)
 *   drawCut(canvas, own)      고을 칸을 세력색으로 칠한 2D 미니 지도
 *   plainText(opts)           복사용 글
 * 이미지 저장(PNG 다운로드)은 아티팩트에서 막히므로 [글로 복사] + [크게 보기](화면 찍기)로 대신한다.
 * 새 글 키는 C.t(키, 기본값) 꼴 — 없으면 기본값이 나온다(T가 W25 아래에 넣을 후보는 보고서에 적음).
 */
K.define("a2report", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");

  var GOAL_IDS = ["exchange", "terrain", "industry"];
  // 엔진 step code → 글 키(W24 steps)
  var STEPKEY = { goodsIn: "goods2", crossRegion: "region_route", terrainCities: "land3", terrainFac: "terrain_fac", transTech: "transport_tech", industryRoute: "industry_route" };
  var GOAL_DEF = { exchange: "지역 간 교류", terrain: "지형과 생활", industry: "산업과 교통" };
  var REASONS = ["plain", "port", "goods", "mountain", "road", "wonder"];
  var ACTIONS = ["settle", "route", "build"];
  var REASON_DEF = { plain: "평야가 넓어서", port: "항구가 있어서", goods: "특산물이 달라서", mountain: "산이 많아 자원이 풍부해서", road: "길이 이어져서", wonder: "세계유산이 있어서" };
  var ACTION_DEF = { settle: ["개척했어요", "까지 땅을 넓혔어요."], route: ["무역로를 이었어요", "까지 무역로를 이었어요."], build: ["시설을 지었어요", "에 시설을 지었어요."] };

  function T(path, def, vars) { return C.t(path, def, vars); }

  /* ================================================================ 수업 목표 */
  function goalName(id) { return T("W24." + id + ".name", GOAL_DEF[id] || ""); }
  function stepText(id, code) { return T("W24." + id + ".steps." + (STEPKEY[code] || code), ""); }
  function goalIds() { return GOAL_IDS.slice(); }
  /** {id, name, steps:[{code, text, have, need, done}], done, nDone, nAll} | null */
  function goalInfo(st, f) {
    st = st || C.st;
    if (!st || !st.lessonGoal || !C.E || !C.E.lessonGoal) return null;
    var g = null;
    try { g = C.E.lessonGoal(st, f == null ? C.viewer : f, st.lessonGoal); } catch (e) { g = null; }
    if (!g || !g.steps) return null;
    var steps = g.steps.map(function (s) {
      return { code: s.code, text: stepText(g.id, s.code), have: Math.min(s.have, s.need), need: s.need, done: !!s.done };
    });
    var nDone = steps.filter(function (s) { return s.done; }).length;
    return { id: g.id, name: goalName(g.id), steps: steps, done: !!g.done, nDone: nDone, nAll: steps.length };
  }
  function stepLine(s) { return T("W24.goal_ui.step", "{text} ({have}/{need})", { text: s.text, have: s.have, need: s.need }); }

  // 달성한 턴 기억(엔진이 달성 턴을 주지 않으므로 이 화면이 처음 본 턴)
  var doneTurn = {}, lastDone = {}, collapsed = false;
  // 목표 줄 자동 접기(08 검토 Fable 보통6): 내 차례가 시작되면 펼쳐 보이고, 4초 뒤 또는 첫 조작 뒤 접힌 표(인장 + n/m)로.
  // [펼치기]로 다시 열면 그 턴에는 그대로 둠. [접기](손으로)는 판 내내 접힘.
  var autoFold = false, pinned = false, foldKey = null, foldTimer = null, FOLD_MS = 4000;
  function foldNow() {
    if (foldTimer) { clearTimeout(foldTimer); foldTimer = null; }
    if (autoFold || pinned || collapsed) return;
    autoFold = true; update();
  }
  document.addEventListener("pointerdown", function (e) {
    if (!foldTimer || (bar && bar.contains(e.target))) return;
    setTimeout(foldNow, 300);
  }, true);
  function watchFold(st) {
    var key = st.turn + ":" + st.cur + ":" + C.viewer;
    if (key === foldKey) return;
    foldKey = key; autoFold = false; pinned = false;
    if (foldTimer) { clearTimeout(foldTimer); foldTimer = null; }
    if (!collapsed && C.myTurn && C.myTurn()) foldTimer = setTimeout(foldNow, FOLD_MS);
  }
  function gkey(st) { return String(st.seed) + ":" + (st.lessonGoal || ""); }

  /* ================================================================ 수업 목표 줄 (게임 화면) */
  var bar = null;
  function barHost() { return document.getElementById("a2"); }
  function ensureBar() {
    if (bar && bar.isConnected) return bar;
    var host = barHost();
    if (!host) return null;
    bar = el("div", { id: "a2-goalbar", class: "a2-goalbar", hidden: true });
    host.appendChild(bar);
    return bar;
  }
  function fillGoal(node, g, withBtn) {
    node.textContent = "";
    node.classList.toggle("is-done", g.done);
    var folded = collapsed || (withBtn && autoFold);
    node.classList.toggle("is-fold", folded);
    var cur = g.steps.filter(function (s) { return !s.done; })[0];
    var head = el("span", { class: "a2-goalbar__t" },
      g.done ? el("span", { class: "a2-goalbar__ok", html: C.ui.stamp({ size: 22, label: T("W25.goal.title", "수업 목표") }) }) : null,
      el("span", { text: T("W24.goal_ui.bar", "수업 목표: {goal} {done}/{all}", { goal: g.name, done: g.nDone, all: g.nAll }) }));
    node.appendChild(head);
    if (!folded) node.appendChild(el("span", { class: "a2-goalbar__s", text: g.done ? T("W24." + g.id + ".done", "") : cur ? stepLine(cur) : "" }));
    if (withBtn) {
      var b = el("button", { type: "button", class: "a2-goalbar__x", "aria-expanded": String(!folded), text: folded ? "펼치기" : T("W24.goal_ui.fold", "접기") });
      b.addEventListener("click", function () {
        if (foldTimer) { clearTimeout(foldTimer); foldTimer = null; }
        if (folded) { collapsed = false; autoFold = false; pinned = true; } else { collapsed = true; }
        update();
      });
      node.appendChild(b);
    }
  }
  function update() {
    var st = C.st, g = (C.screen === "game" && st) ? goalInfo(st, C.viewer) : null;
    var b = ensureBar();
    var drawer = document.getElementById("a2-todo-drawer");
    var row = drawer && drawer.querySelector(".a2-goalrow");
    if (!g) {
      if (b) b.hidden = true;
      if (row) row.remove();
      return;
    }
    // 달성 알림(처음 본 상태가 이미 달성이면 알리지 않음)
    var k = gkey(st);
    if (lastDone[k] == null) lastDone[k] = g.done;
    else if (g.done && !lastDone[k]) {
      lastDone[k] = true;
      doneTurn[k] = st.turn;
      if (C.note) C.note(T("W24." + g.id + ".done", ""), { kind: "ok", icon: "check" });
      K.bus.emit("a2:goal-done", g.id);
    }
    watchFold(st);
    if (b) { b.hidden = false; fillGoal(b, g, true); b.setAttribute("aria-label", g.name); }
    if (drawer) {   // 좁은 화면: 할 일 서랍 맨 위(B1이 #a2-todo-drawer를 만들면)
      if (!row) { row = el("div", { class: "a2-goalrow" }); drawer.insertBefore(row, drawer.firstChild); }
      fillGoal(row, g, false);
    }
  }
  var installed = false;
  function installGoalBar() {
    if (installed) return;
    installed = true;
    K.bus.on("a2:state", update);
    K.bus.on("a2:turn", update);
  }
  installGoalBar();

  /* ================================================================ 영토 변천 4컷 */
  function ownNow(st) { return st.owner.map(function (o) { return o >= 0 ? String(o) : "-"; }).join(""); }
  /** [{turn, label, own}] — st.hist {t:[…], own:[…]} 가 있으면 그 컷(최대 4), 없으면 지금 상태 1컷 */
  function cuts(st) {
    st = st || C.st;
    var h = st.hist, out = [];
    if (h && h.t && h.own && h.own.length) {
      for (var i = 0; i < h.own.length && i < 4; i++) out.push({ turn: h.t[i], own: String(h.own[i]) });
      if (out[out.length - 1].turn < st.turn && out.length < 4) out.push({ turn: st.turn, own: ownNow(st) });   // 마지막 컷이 비었으면 지금 상태로
    } else out.push({ turn: st.turn, own: ownNow(st), single: true });
    out.forEach(function (c, i) {
      c.label = c.single ? T("W25.map4.last", "마지막 {turn}턴", { turn: c.turn }) :
        i === 0 ? T("W25.map4.first", "1턴") : i === out.length - 1 ? T("W25.map4.last", "마지막 {turn}턴", { turn: c.turn }) : T("W25.map4.mid", "{turn}턴", { turn: c.turn });
    });
    return out;
  }
  function countsOf(own) {
    var n = [0, 0, 0, 0];
    for (var i = 0; i < own.length; i++) { var d = own.charCodeAt(i) - 48; if (d >= 0 && d < 4) n[d]++; }
    return n;
  }

  var BB = null;
  function bbox() {
    if (BB) return BB;
    var M = C.map, c = M.cells, minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, SQ = Math.sqrt(3) / 2;
    for (var i = 0; i < M.n; i++) {
      if (c.unit[i] < 0) continue;
      var x = c.col[i] + (c.row[i] & 1 ? 0.5 : 0), z = c.row[i] * SQ;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (z < minz) minz = z; if (z > maxz) maxz = z;
    }
    BB = { x0: minx - 0.5, z0: minz - 0.5, w: maxx - minx + 1, h: maxz - minz + 1 };
    return BB;
  }
  function tok(name, fb) {
    var v = "";
    try { v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch (e) {}
    return v || fb;
  }
  function shapePath(g, shape, x, y, r) {
    g.beginPath();
    if (shape === "circle") g.arc(x, y, r, 0, Math.PI * 2);
    else if (shape === "square") g.rect(x - r * 0.88, y - r * 0.88, r * 1.76, r * 1.76);
    else if (shape === "diamond") { g.moveTo(x, y - r * 1.15); g.lineTo(x + r * 1.15, y); g.lineTo(x, y + r * 1.15); g.lineTo(x - r * 1.15, y); g.closePath(); }
    else { for (var k = 0; k < 6; k++) { var a = Math.PI / 180 * (-90 + 60 * k); g.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)); } g.closePath(); }
  }
  /** 비율은 지도 칸 범위(bbox) 그대로. 캔버스 크기는 호출하는 쪽이 정함(drawCut이 CSS 크기 × dpr로 다시 맞춤) */
  function aspect() { var b = bbox(); return b.w / b.h; }
  function drawCut(cv, own, o) {
    o = o || {};
    var M = C.map; if (!M || !cv || !cv.getContext) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1), cssW = o.w || 220, cssH = Math.round(cssW / aspect());
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    cv.style.width = cssW + "px"; cv.style.height = cssH + "px";
    var g = cv.getContext("2d"), B = bbox(), s = cv.width / B.w, SQ = Math.sqrt(3) / 2;
    var c = M.cells;
    g.clearRect(0, 0, cv.width, cv.height);
    var land = tok("--map-land", "#5c5649"), paper = tok("--fg", "#f2ede0");
    function xy(col, row) { return [(col + (row & 1 ? 0.5 : 0) - B.x0) * s, (row * SQ - B.z0) * s]; }
    var cw = s + 0.6, ch = s * SQ + 0.9;
    var ids = [], cols = [];
    for (var f = 0; f < 4; f++) ids.push(C.fid(f));
    ids.forEach(function (id) { cols.push(C.FHEX[id] || "#888"); });
    for (var i = 0; i < M.n; i++) {
      var u = c.unit[i]; if (u < 0) continue;
      var d = own.charCodeAt(u) - 48, p = xy(c.col[i], c.row[i]);
      g.fillStyle = d >= 0 && d < 4 ? cols[d] : land;
      g.fillRect(p[0] - cw / 2, p[1] - ch / 2, cw, ch);
    }
    // 세력 문장 모양 점(색에만 기대지 않게): 고을 중심에
    var r = Math.max(2.2 * dpr, s * 1.7);
    for (var u2 = 0; u2 < M.units.length; u2++) {
      var d2 = own.charCodeAt(u2) - 48; if (!(d2 >= 0 && d2 < 4)) continue;
      var sc = M.units[u2].seat, q = xy(sc[0], sc[1]);
      shapePath(g, C.SHAPE[ids[d2]] || "hex", q[0], q[1], r + dpr * 0.9);
      g.fillStyle = paper; g.fill();
      shapePath(g, C.SHAPE[ids[d2]] || "hex", q[0], q[1], r);
      g.fillStyle = cols[d2]; g.fill();
    }
  }
  function legend(own) {
    var n = countsOf(own), ul = el("ul", { class: "a2-rp__cnt" });
    for (var f = 0; f < 4; f++) {
      if (!C.st.factions[f]) continue;
      ul.appendChild(el("li", { class: f === C.viewer ? "is-me" : "" }, C.seal(f, 18, C.fname(f)), el("span", { class: "k-num", text: C.fname(f) + " " + n[f] })));   // 세력 이름을 함께(09 검토 #67)
    }
    return ul;
  }

  /* ================================================================ 내가 고른 고을 · 대표 무역로 */
  function myCityList(me) {
    return C.myCities(me).map(function (i) { var y = C.E.baseYield(i); return { i: i, y: y, sum: y.food + y.prod + y.gold + y.cult + y.sci }; })
      .sort(function (a, b) { return b.sum - a.sum || a.i - b.i; });
  }
  function cityTags(i, y) {
    var tags = [], G = C.D.graph, c = C.D.cities[i], terr = G && G.terr ? G.terr[i] : null;
    if (terr) {
      var p = Math.round((terr.p || 0) * 100), m = Math.round(((terr.m || 0) + (terr.M || 0)) * 100);
      if (p >= 40 && p >= m) tags.push(T("W25.city.tag_plain", "평야 {n}%", { n: p }));
      else if (m >= 40) tags.push(T("W25.city.tag_mountain", "산 {n}%", { n: m }));
    }
    if (G && G.coast && G.coast[i]) tags.push(T("W25.city.tag_coast", "바닷가"));
    else if (c && c.rivers && c.rivers.length) tags.push(T("W25.city.tag_river", "강가"));
    var wid = C.st.wonder && C.st.wonder[i];
    if (wid) tags.push(T("W25.city.tag_wonder", "세계유산 {name}", { name: C.wonderName(wid) }));
    else if (c && c.goods && c.goods.length) {
      var g0 = c.goods[0], gid = typeof g0 === "string" ? g0 : g0 && (g0.id || g0.g);
      if (gid) tags.push(T("W25.city.tag_good", "특산물 {good}", { good: C.goodName(gid) }));
    }
    var best = null;
    C.RES.forEach(function (r) { if (!best || y[r[0]] > y[best[0]]) best = r; });
    var yt = best ? T("W25.city.tag_yield", "{res} {n}", { res: best[1], n: y[best[0]] }) : null;
    var out = tags.slice(0, yt ? 2 : 3);
    if (yt) out.push(yt);
    return out;
  }
  /** 가치(엽전+과학) 1위 무역로(멈춘 길 제외) | null */
  function bestRoute(me) {
    var best = null;
    (C.st.routes || []).forEach(function (r) {
      if (r.f !== me || r.off) return;
      var v = C.E.routeValue(C.st, r), score = (v.gold || 0) + (v.sci || 0) + (r.newN || 0) * 0.01;
      if (!best || score > best.score) best = { r: r, v: v, score: score };
    });
    return best;
  }
  function routeLine(b) {
    var r = b.r, from = C.cname(r.from), to = C.cname(r.to);
    if (r.goods && r.goods.length) return T("W25.route.line", "{from} → {to} · 새 특산물 {goods}", { from: from, to: to, goods: r.goods.map(C.goodName).join(", ") });
    return T("W25.route.line_plain", "{from} → {to} · 매 턴 엽전 +{gold}", { from: from, to: to, gold: b.v.gold || 0 });
  }

  /* ================================================================ 문장 틀 */
  var S = { city: null, reason: "", action: "" };
  function resetPick() { S.city = null; S.reason = ""; S.action = ""; }
  function sentence() {
    if (S.city == null || !S.reason || !S.action) return "";
    var a = ACTION_DEF[S.action];
    return T("W25.sentence.frame", "나는 {reason} {city}{tail}", {
      reason: T("W25.sentence.reason." + S.reason, REASON_DEF[S.reason]), city: C.cname(S.city),
      tail: T("W25.sentence.action." + S.action + ".tail", a[1])
    });
  }

  /* ================================================================ 복사용 글 */
  function plainText(o) {
    var st = C.st, me = C.viewer, L = [];
    L.push("[" + T("W25.title", "국토 보고서") + "] " + "문명: 한국 · " + C.who(me) + " · " + C.when(st.turn) + "(턴 " + st.turn + ")");
    var cs = cuts(st);
    L.push(T("W25.map4.title", "영토 변화") + ": " + cs.map(function (c) { return c.label + " 우리 고을 " + countsOf(c.own)[me] + "곳"; }).join(" → "));
    if (S.city != null) {
      var y = C.E.baseYield(S.city);
      L.push(T("W25.city.title", "내가 고른 고을") + ": " + C.cname(S.city) + " (" + cityTags(S.city, y).join(" · ") + ")");
    }
    var br = bestRoute(me);
    L.push(T("W25.route.title", "대표 무역로") + ": " + (br ? routeLine(br) : T("W25.route.none", "이번 판에는 무역로를 잇지 않았어요.")));
    var sn = sentence();
    L.push(T("W25.sentence.title", "내 생각 한 문장") + ": " + (sn || "(아직 고르지 않았어요)"));
    var g = goalInfo(st, me);
    L.push(T("W25.goal.title", "수업 목표") + ": " + (g ? g.name + " — " + (g.done ? T("W25.goal.done", "이뤘어요 · {turn}턴", { turn: doneTurn[gkey(st)] || st.turn }) : T("W25.goal.not", "아직 못 이뤘어요 ({done}/{all})", { done: g.nDone, all: g.nAll })) : T("W25.goal.none", "이번 판에는 수업 목표가 없었어요.")));
    return L.join("\n");
  }
  function copyToClipboard(text, ta) {
    function fallback() {
      try {
        ta.hidden = false; ta.focus(); ta.select();
        var ok = document.execCommand && document.execCommand("copy");
        return !!ok;
      } catch (e) { return false; }
    }
    return new Promise(function (res) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { res(true); }, function () { res(fallback()); });
      } else res(fallback());
    });
  }

  /* ================================================================ 크게 보기 */
  function openBig() {
    var st = C.st, me = C.viewer, prev = document.activeElement;
    var wrap = el("div", { class: "a2-rp-big", role: "dialog", "aria-modal": "true", "aria-label": T("W25.title", "국토 보고서") });
    var close = C.ui.btn({ kind: "primary", icon: "close", label: "닫기", class: "a2-rp-big__x", onClick: done });
    var cs = cuts(st), grid = el("div", { class: "a2-rp-big__cuts" });
    cs.forEach(function (c) {
      var cv = el("canvas", { class: "a2-rp__cv", role: "img", "aria-label": c.label });
      grid.appendChild(el("figure", { class: "a2-rp__cut" }, cv, el("figcaption", {}, el("strong", { text: c.label }), legend(c.own))));
      c._cv = cv;
    });
    var sn = sentence();
    wrap.append(
      el("div", { class: "a2-rp-big__head" }, el("h2", { text: T("W25.title", "국토 보고서") + " · " + C.who(me) }), close),
      grid,
      el("p", { class: "a2-rp-big__s", text: sn || T("W25.guide.0", "세 칸을 골라 내 문장을 만들어요. 지도의 근거를 함께 봐요.") }),
      el("p", { class: "a2-rp-big__h k-muted", text: "화면을 찍어 패들렛에 올리거나, 짝에게 30초 동안 이 화면을 보며 설명해요." }));
    document.body.appendChild(wrap);
    // 컷 크기: 한 줄 4개(넓은 화면) 또는 2×2(좁은 화면)가 화면에 들어가게
    var W = wrap.clientWidth, per = Math.min(cs.length, W >= 1000 ? 4 : 2), w = Math.floor((W - 48 - (per - 1) * 16) / per);
    cs.forEach(function (c) { drawCut(c._cv, c.own, { w: Math.max(120, Math.min(w, 520)) }); });
    function key(e) { if (e.key === "Escape") { e.stopPropagation(); done(); } }
    function done() { document.removeEventListener("keydown", key, true); wrap.remove(); if (prev && prev.focus) prev.focus(); }
    document.addEventListener("keydown", key, true);
    setTimeout(function () { close.focus(); }, 30);
  }

  /* ================================================================ 보고서 화면 */
  function selectField(label, value, options, onChange, cls) {
    var id = K.uid("rp");
    var sel = el("select", { id: id, class: "a2-rp__sel " + (cls || "") });
    options.forEach(function (o) { var op = el("option", { value: o.value, text: o.text }); if (String(o.value) === String(value)) op.selected = true; sel.appendChild(op); });
    sel.addEventListener("change", function () { onChange(sel.value); });
    return el("div", { class: "a2-rp__fld" }, el("label", { for: id, class: "a2-rp__lab", text: label }), sel);
  }
  function build() {
    var st = C.st, me = C.viewer, root = el("div", { class: "a2-report" });
    var list = myCityList(me);
    if (S.city == null || list.every(function (m) { return m.i !== S.city; })) S.city = list.length ? list[0].i : null;

    /* 영토 변천 */
    var cs = cuts(st), cutsBox = el("div", { class: "a2-rp__cuts" });
    cs.forEach(function (c) {
      var cv = el("canvas", { class: "a2-rp__cv", role: "img", "aria-label": T("W25.map4.title", "영토 변화") + " " + c.label });
      cutsBox.appendChild(el("figure", { class: "a2-rp__cut" }, cv, el("figcaption", {}, el("strong", { text: c.label }), legend(c.own))));
      c._cv = cv;
    });
    var mapSec = el("section", { class: "a2-rp__sec a2-rp__sec--maps" }, el("h3", { class: "a2-rp__h", text: T("W25.map4.title", "영토 변화") }), cutsBox);
    if (cs.length === 1) mapSec.appendChild(el("p", { class: "a2-rp__note k-muted", text: "이번 판은 중간 기록이 없어 마지막 모습만 보여요." }));

    /* 고을 + 무역로 */
    var cityBox = el("div", { class: "a2-rp__body" });
    function drawCity() {
      cityBox.textContent = "";
      if (S.city == null) { cityBox.appendChild(el("p", { class: "k-muted", text: "고를 수 있는 고을이 없어요." })); return; }
      var y = C.E.baseYield(S.city), tags = cityTags(S.city, y);
      cityBox.append(
        el("p", { class: "a2-rp__big", text: C.cname(S.city) }),
        el("ul", { class: "a2-rp__tags" }, tags.map(function (t) { return el("li", { text: t }); })));
    }
    drawCity();
    var cityFld = list.length ? selectField(T("W25.city.change", "다른 고을 고르기"), S.city, list.map(function (m) { return { value: m.i, text: C.cname(m.i) }; }),
      function (v) { S.city = +v; drawCity(); drawSent(); }) : null;
    var citySec = el("section", { class: "a2-rp__sec" }, el("h3", { class: "a2-rp__h", text: T("W25.city.title", "내가 고른 고을") }), cityBox, cityFld);
    var br = bestRoute(me);
    var routeSec = el("section", { class: "a2-rp__sec" }, el("h3", { class: "a2-rp__h", text: T("W25.route.title", "대표 무역로") }),
      el("div", { class: "a2-rp__body" }, el("p", { class: br ? "a2-rp__big" : "k-muted", text: br ? routeLine(br) : T("W25.route.none", "이번 판에는 무역로를 잇지 않았어요.") }),
        br ? el("p", { class: "k-muted", text: "거리 " + br.r.dist + " · 매 턴 엽전 +" + (br.v.gold || 0) + (br.v.sci ? " · 과학 +" + br.v.sci : "") }) : null));

    /* 문장 틀 */
    var sentOut = el("p", { class: "a2-rp__sent", "aria-live": "polite" });
    function drawSent() {
      var sn = sentence();
      sentOut.textContent = sn || T("W25.sentence.empty", "까닭·고을·한 일을 고르면 여기에 내 문장이 만들어져요.");   // 아래 안내(guide.0)와 같은 글이 두 번 보이지 않게(09 검토 #67)
      sentOut.classList.toggle("is-empty", !sn);
    }
    var reasonOpts = [{ value: "", text: T("W25.sentence.pick_reason", "까닭 고르기") }].concat(REASONS.map(function (k) { return { value: k, text: T("W25.sentence.reason." + k, REASON_DEF[k]) }; }));
    var actionOpts = [{ value: "", text: T("W25.sentence.pick_action", "한 일 고르기") }].concat(ACTIONS.map(function (k) { return { value: k, text: T("W25.sentence.action." + k + ".label", ACTION_DEF[k][0]) }; }));
    var sentSec = el("section", { class: "a2-rp__sec a2-rp__sec--sent" }, el("h3", { class: "a2-rp__h", text: T("W25.sentence.title", "내 생각 한 문장") }),
      el("div", { class: "a2-rp__row" },
        selectField(T("W25.sentence.pick_reason", "까닭 고르기"), S.reason, reasonOpts, function (v) { S.reason = v; drawSent(); }),
        list.length ? selectField(T("W25.sentence.pick_city", "고을 고르기"), S.city, list.map(function (m) { return { value: m.i, text: C.cname(m.i) }; }), function (v) { S.city = +v; drawCity(); drawSent(); cityFldSync(); }, "js-city2") : null,
        selectField(T("W25.sentence.pick_action", "한 일 고르기"), S.action, actionOpts, function (v) { S.action = v; drawSent(); })),
      sentOut);
    function cityFldSync() { if (cityFld) { var s = cityFld.querySelector("select"); if (s) s.value = String(S.city); } }
    // 위쪽 고을 고르기와 문장 안 고을 고르기를 맞춤
    if (cityFld) cityFld.querySelector("select").addEventListener("change", function () { var s2 = sentSec.querySelector(".js-city2"); if (s2) s2.value = String(S.city); });
    drawSent();

    /* 수업 목표 */
    var g = goalInfo(st, me), goalSec = el("section", { class: "a2-rp__sec" }, el("h3", { class: "a2-rp__h", text: T("W25.goal.title", "수업 목표") }));
    if (!g) goalSec.appendChild(el("p", { class: "k-muted", text: T("W25.goal.none", "이번 판에는 수업 목표가 없었어요.") }));
    else {
      goalSec.appendChild(el("p", { class: "a2-rp__big" }, g.done ? el("span", { class: "a2-rp__stamp", html: C.ui.stamp({ size: 28, label: g.name }) }) : null, el("span", { text: g.name })));
      goalSec.appendChild(el("ul", { class: "a2-rp__steps" }, g.steps.map(function (s) {
        return el("li", { class: s.done ? "is-done" : "" }, s.done ? I.node("check", 20) : el("span", { class: "a2-rp__box", "aria-hidden": "true" }), el("span", { text: stepLine(s) }));
      })));
      goalSec.appendChild(el("p", { class: "a2-rp__goalres", text: g.done ? T("W25.goal.done", "이뤘어요 · {turn}턴", { turn: doneTurn[gkey(st)] || st.turn }).replace(/ · \s*턴$/, "") : T("W25.goal.not", "아직 못 이뤘어요 ({done}/{all})", { done: g.nDone, all: g.nAll }) }));
    }

    /* 복사 · 크게 보기 */
    var ta = el("textarea", { class: "a2-rp__ta", readonly: "readonly", rows: "7", hidden: true, "aria-label": "복사용 글" });
    var msg = el("p", { class: "a2-rp__msg k-muted", role: "status" });
    var copyB = C.ui.btn({ kind: "secondary", icon: "notebook", label: "글 복사하기", onClick: function () {
      var t = plainText(); ta.value = t;
      copyToClipboard(t, ta).then(function (ok) {
        msg.textContent = ok ? "복사했어요. 패들렛이나 공책에 붙여 넣어요." : "복사가 막혔어요. 아래 글을 눌러 골라서 복사해요.";
        if (!ok) { ta.hidden = false; }
      });
    } });
    var bigB = C.ui.btn({ kind: "secondary", icon: "zoom-in", label: "크게 보기", onClick: openBig });
    var shareSec = el("section", { class: "a2-rp__sec a2-rp__sec--share" },
      el("div", { class: "a2-rp__acts" }, copyB, bigB),
      msg, ta,
      el("ul", { class: "a2-rp__guide k-muted" }, [0, 1].map(function (i) { return el("li", { text: T("W25.guide." + i, "") }); })));

    root.append(mapSec, el("div", { class: "a2-rp__two" }, citySec, routeSec), sentSec, goalSec, shareSec);
    // 캔버스는 DOM에 붙은 뒤에 그린다
    root._draw = function () {
      var avail = root.clientWidth || 600, gap = 16, per = Math.min(cs.length, avail >= 880 ? 4 : 2);
      var w = Math.max(110, Math.min(320, Math.floor((avail - gap * (per - 1)) / per)));
      cs.forEach(function (c) { drawCut(c._cv, c.own, { w: w }); });
    };
    return root;
  }

  return { goalInfo: goalInfo, goalName: goalName, goalIds: goalIds, stepText: stepText, stepLine: stepLine, installGoalBar: installGoalBar, updateGoalBar: update,
    cuts: cuts, drawCut: drawCut, build: build, resetPick: resetPick, plainText: plainText, openBig: openBig, doneTurn: function (st) { return doneTurn[gkey(st || C.st)]; } };
});
