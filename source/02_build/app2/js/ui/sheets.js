/* ui/sheets.js — 선택 카드(고을·부대: 무엇 / 결과 / 행동) · 전투 미리 보기 · 퀴즈 쪽지(개척·부스트·오늘의 탐구)
 *                · 사건 카드 · 제안 도착 · 지도자 대사 · 수입 내역
 * 07_ux_plan 4.5.6(선택 카드) · 4.6.1(결과 한 줄 — 누르기 전에 보임) · 4.7(부대·고을 순환, 대기·계속 지키기) · 4.9 G2(산출 근거 표)
 *
 * 카드 자리
 *   넓은 화면(폭 ≥ 900): 오른쪽 가장자리 판(폭 --card-w), 위 = 상단바 아래, 아래 = 인장 판(#a2-next)·하단 막대 위 — 재서 맞춤.
 *   좁은 화면: 아래 시트 두 단계 peek 40% / full 75%(화면 높이 기준, 하단 막대 위). 끌기·[자세히]로 바꿈.
 * 카드 구조(셀렉터 약속 07 7.2): .a2-card > .a2-card__what(머리, 순환 .a2-cycle__prev|__next) · .a2-card__result(결과 줄)
 *   · .a2-card__acts(기본 1 + 보조 ≤ 2 + [자세히]) · .a2-card__more(산출 근거 · 특산물 · 시설 칸 · 부대 · 이웃 · 이야기 · 명소)
 * 다른 모듈이 쓰는 것: C.sheets.openCity/openUnit/close/refresh/current/sheet()(튜토리얼 호환: snap·current·isOpen·_mark)
 *   C.sheets.cycle(dir) — 지금 카드 종류(부대·고을)에서 다음(+1)/이전(−1). 키 `.`/`,`(B2)가 부르면 된다.
 *   C.sheets.unitOrder() — 부대 순환 순서(명령이 필요한 부대 → 이동이 남은 부대 → 나머지 → 대기·지키기), 도읍에서 가까운 순.
 *   C.sheets.waitUnit(id) — [이번 계절 대기](C.skip[id] = 이번 턴). Space 키(B2)가 부르면 된다.
 */
K.define("a2sheets", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var CS = K.require("citysheet");
  var card = null, cur = null;   // cur = {kind:"city"|"unit", id}
  var ARW = " → ";          // →
  var pick = { unit: null, target: null };   // 부대 카드에서 고른 공격 대상

  function T(path, def, vars) { return C.t("W22." + path, def, vars); }
  function fl(n) { return Math.floor(n + 1e-9); }
  function skipMap() { return (C.skip = C.skip || {}); }
  function skipped(id) { var s = skipMap(); return C.st && s[id] === C.st.turn; }
  function skipList() {
    var s = skipMap(), t = C.st ? C.st.turn : -1;
    return Object.keys(s).filter(function (k) { return s[k] === t; }).map(Number);
  }

  /* ================================================================ 카드 틀(자리·단계·끌기) */
  function build() {
    var root = document.getElementById("a2");
    var c = el("section", { class: "a2-card a2-sheet", role: "region", "aria-label": "고른 곳", hidden: true, "data-snap": "peek" });
    var grip = el("div", { class: "a2-card__grip", "aria-hidden": "true" });
    var closeB = C.ui.btn({ kind: "icon", icon: "close", label: "닫기", class: "a2-card__close", onClick: function () { close(); C.clearSel && C.clearSel(); } });
    var what = el("header", { class: "a2-card__what" });
    var result = el("div", { class: "a2-card__result", role: "status" });
    var acts = el("div", { class: "a2-card__acts a2-peek__acts" });
    var more = el("div", { class: "a2-card__more", tabindex: "-1" });
    c.append(grip, what, result, acts, more, closeB);
    root.appendChild(c);
    card = { el: c, grip: grip, what: what, result: result, acts: acts, more: more, open: false, side: true, snap: "peek", full: 0, peek: 0 };
    attachDrag();
    window.addEventListener("resize", function () { if (card.open) layout(); });
  }

  /** 카드 아래 끝: 카드 기둥(오른쪽 폭 또는 전폭)과 겹치는 아래 판(#a2-next 인장 판, #a2-tabs, 옛 #a2-bar) 위 */
  function bottomGap(x0, x1) {
    var H = window.innerHeight, gap = 0;
    ["a2-next", "a2-bar", "a2-tabs"].forEach(function (id) {
      var n = document.getElementById(id);
      if (!n || n.hidden) return;
      var r = n.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom < H - 2) return;        // 화면 아래 끝에 붙은 것만
      if (r.right <= x0 + 1 || r.left >= x1 - 1) return;                  // 카드 기둥과 겹치지 않음
      gap = Math.max(gap, Math.round(H - r.top));
    });
    return gap;
  }
  function layout() {
    if (!card) return;
    var root = document.getElementById("a2"), c = card.el, W = window.innerWidth, H = window.innerHeight;
    card.side = W >= 900;
    c.classList.toggle("is-side", card.side);
    c.classList.toggle("is-bottom", !card.side);
    var cw = card.side ? Math.round(c.getBoundingClientRect().width || 340) : W;
    var gap = card.side ? bottomGap(W - cw, W) : bottomGap(0, W);
    c.style.setProperty("--a2-card-bottom", gap + "px");
    if (card.side) {
      c.style.height = "";
      c.style.removeProperty("--a2-card-y");
      c.dataset.snap = "full";
      card.more.inert = false;
    } else {
      var top = (document.getElementById("a2-hud") || { getBoundingClientRect: function () { return { bottom: 56 }; } }).getBoundingClientRect().bottom || 0;
      card.full = Math.min(Math.round(H * 0.75), Math.max(160, H - gap - top));
      card.peek = Math.min(card.full, Math.round(H * 0.40));
      c.style.height = card.full + "px";
      // 낮은 단계 높이 = 행동 줄 끝까지(내용에 맞춤). 키 큰 세로 화면(768×1024 등)에서 40%가 지도를 너무 덮던 것(08 검토 C-13) →
      // 행동 줄이 40%보다 위에서 끝나면 거기까지만, 40%에 다 안 들어오면 행동 줄 끝까지 올림(인장 판·탭 판 밑에 깔리지 않게)
      var cr = c.getBoundingClientRect(), ar = card.acts.getBoundingClientRect();
      var tall = W >= 600 && H >= 900;   // 세로 태블릿만 내용에 맞춤(휴대폰은 40% 그대로 — 튜토리얼 띠·결과 줄이 늦게 늘어도 행동 줄이 막대 밑에 안 깔리게)
      if (ar.height > 0) card.peek = Math.min(card.full, Math.max(tall ? Math.round(H * 0.22) : card.peek, Math.ceil(ar.bottom - cr.top) + (tall ? 16 : 8)));
      c.dataset.snap = card.snap;
      if (card.open) c.style.setProperty("--a2-card-y", (card.snap === "full" ? 0 : card.full - card.peek) + "px");
      card.more.inert = card.snap !== "full";
    }
    mark();
  }
  /** 루트에 상태를 알림(지도 도구·쪽지·튜토리얼이 카드를 피해 섬) + 지도 카메라 여백(MV.setInsets, A1) */
  function mark() {
    var root = document.getElementById("a2");
    if (!root || !card) return;
    if (!card.open) {
      root.classList.remove("has-sheet", "has-side", "has-card");
      delete root.dataset.sheet; delete root.dataset.card;
      root.style.removeProperty("--a2-sheet-h"); root.style.removeProperty("--a2-card-w");
      return;
    }
    root.classList.add("has-sheet", "has-card");
    root.classList.toggle("has-side", card.side);
    var vis = card.side ? 0 : (card.snap === "full" ? card.full : card.peek);
    root.dataset.sheet = card.side ? "full" : card.snap === "full" ? "full" : "half";
    root.dataset.card = card.side ? "side" : card.snap;
    root.style.setProperty("--a2-sheet-h", vis + "px");
    root.style.setProperty("--a2-card-w", (card.side ? Math.round(card.el.getBoundingClientRect().width) : 0) + "px");
  }
  function insets(on) {
    var MV = C.MV;
    if (!MV || typeof MV.setInsets !== "function") return;
    try {
      if (!on) MV.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
      else if (card.side) MV.setInsets({ right: Math.round(card.el.getBoundingClientRect().width), bottom: 0 });
      else MV.setInsets({ right: 0, bottom: card.snap === "full" ? card.full : card.peek });
    } catch (e) { /* 지도 쪽 준비 전 */ }
  }
  /** 고른 고을이 카드에 가리면 남은 지도 가운데로(가리지 않으면 카메라를 건드리지 않음) */
  function keepVisible(unitId) {
    var MV = C.MV;
    if (!MV || unitId == null || !MV.screenOfUnit) return;
    var p = MV.screenOfUnit(unitId);
    if (!p) return;
    var r = MV.root.getBoundingClientRect(), cr = card.el.getBoundingClientRect();
    var x = r.left + p.x, y = r.top + p.y, pad = 48;
    var hidden = !p.visible || (card.side ? x > cr.left - pad : y > window.innerHeight - (card.snap === "full" ? card.full : card.peek) - card.gapPx - pad);
    if (hidden) MV.focus(unitId, { zoom: MV.getView().zoom, ms: K.reducedMotion() ? 0 : 300 });
  }
  function openCard(o) {
    var c = card.el, was = card.open;
    c.hidden = false;
    if (!was) {
      card.snap = (o && o.snap) || "peek";
      c.classList.remove("is-open");
      layout();
      if (!card.side) c.style.setProperty("--a2-card-y", card.full + 8 + "px");
      void c.offsetWidth;
    }
    card.open = true;
    c.classList.add("is-open");
    layout();
    requestAnimationFrame(function () { if (card.open && !card.side) { layout(); insets(true); } });   // 글꼴·늦게 붙은 줄로 높이가 바뀌었으면 다시 잼
    card.gapPx = parseFloat(c.style.getPropertyValue("--a2-card-bottom")) || 0;
    insets(true);
  }
  function snap(name, silent) {
    if (!card) return;
    if (name === "half") name = "peek";
    if (name !== "peek" && name !== "full") return;
    card.snap = name;
    layout();
    insets(card.open);
    syncMoreBtn();
    void silent;
  }
  function close() {
    pick.target = null;
    if (!card || !card.open) { cur = null; return; }
    card.open = false;
    var c = card.el;
    c.classList.remove("is-open");
    if (!card.side) c.style.setProperty("--a2-card-y", card.full + 8 + "px");
    setTimeout(function () { if (!card.open) c.hidden = true; }, 180);
    mark();
    insets(false);
    setTimeout(C.redraw, 200);
    cur = null;
    if (C.sel && C.sel.unit == null) { C.sel.city = null; if (C.applyHighlights) C.applyHighlights(); }
  }
  function refresh() {
    if (!cur || !card || !card.open) return;
    if (cur.kind === "city") openCity(cur.id, { keep: true });
    else if (cur.kind === "unit") { if (C.unitById(cur.id)) openUnit(cur.id, { keep: true }); else close(); }
  }
  /** 끌기(아래 시트만): 손잡이·머리를 위로 → 75%, 아래로 → 40%, 40%에서 더 아래로 → 닫기 */
  function attachDrag() {
    var d = null;
    function down(e) {
      if (card.side || e.button > 0) return;
      if (e.target.closest("button, a, select, input")) return;
      d = { y: e.clientY, id: e.pointerId, moved: false, base: card.snap === "full" ? 0 : card.full - card.peek };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    }
    function move(e) {
      if (!d || e.pointerId !== d.id) return;
      var dy = e.clientY - d.y;
      if (!d.moved && Math.abs(dy) < 6) return;
      d.moved = true;
      card.el.classList.add("is-dragging");
      card.el.style.setProperty("--a2-card-y", Math.max(0, d.base + dy) + "px");
      d.dy = dy;
    }
    function up(e) {
      if (!d || e.pointerId !== d.id) return;
      var x = d; d = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      card.el.classList.remove("is-dragging");
      if (!x.moved) return;
      if (x.dy < -40) snap("full");
      else if (x.dy > 40 && card.snap === "full") snap("peek");
      else if (x.dy > 90 && card.snap === "peek") { close(); if (C.clearSel) C.clearSel(); }
      else snap(card.snap);
    }
    card.grip.addEventListener("pointerdown", down);
    card.what.addEventListener("pointerdown", down);
  }
  /** [자세히 ▾] — 아래 시트: 40% ↔ 75%. 넓은 화면은 자세히가 늘 펼쳐져 있어 버튼을 숨김(CSS) */
  function moreBtn() {
    var b = C.ui.btn({ kind: "quiet", icon: "chevron-down", label: "자세히", class: "a2-card__morebtn", onClick: function () {
      if (card.side) { card.more.scrollTop = 0; card.more.focus(); return; }
      snap(card.snap === "full" ? "peek" : "full");
      if (card.snap === "full") card.more.scrollTop = 0;
    } });
    b.setAttribute("aria-expanded", "false");
    return b;
  }
  function syncMoreBtn() {
    var b = card && card.acts.querySelector(".a2-card__morebtn");
    if (!b) return;
    var full = !card.side && card.snap === "full";
    C.ui.setLabel ? C.ui.setLabel(b, full ? "접기" : "자세히") : (b.lastChild.textContent = full ? "접기" : "자세히");
    b.setAttribute("aria-expanded", String(full || card.side));
    var ic = b.querySelector(".k-ic");
    if (ic) ic.replaceWith(I.node(full ? "chevron-up" : "chevron-down", 20));
  }
  /** 카드 내용 채우기(스크롤 자리 유지) */
  function fill(kind, id, parts, o) {
    var keepScroll = o && o.keep ? card.more.scrollTop : 0;
    card.el.dataset.kind = kind;
    card.el.setAttribute("aria-label", parts.label || "고른 곳");
    card.what.replaceChildren.apply(card.what, parts.what);
    card.result.replaceChildren.apply(card.result, parts.result);
    card.result.classList.toggle("is-calm", !!parts.calm);
    var acts = parts.acts.filter(Boolean);
    acts.push(moreBtn());
    card.acts.replaceChildren.apply(card.acts, acts);
    card.more.replaceChildren.apply(card.more, parts.more.filter(Boolean));
    if (!o || !o.keep) openCard(o);
    else layout();
    syncMoreBtn();
    card.more.scrollTop = keepScroll;
  }

  /* ================================================================ 작은 조각 */
  function hpTicks(hp, max) {
    max = max || 10;
    var s = el("span", { class: "a2-hp", role: "img", "aria-label": "체력 " + hp + "/" + max });
    for (var k = 0; k < max; k++) s.appendChild(el("i", { class: k < hp ? "is-on" : "" }));
    return s;
  }
  function section(title, kids, cls) { return el("section", { class: "k-cs__sec" + (cls ? " " + cls : "") }, el("h4", { class: "k-cs__h", text: title }), kids); }
  function line(text, o) {
    o = o || {};
    return el("p", { class: "a2-card__line" + (o.no ? " is-no" : "") + (o.sub ? " is-sub" : "") },
      o.no ? I.node(o.icon || "lock", 20) : o.icon ? I.node(o.icon, 20) : null, el("span", { text: text }));
  }
  function relWord(f) {
    if (f === C.viewer) return "우리 고을";
    return C.fname(f) + " 소속";
  }
  /** 대표 지형 한 줄: "산 64% · 바닷가" */
  function terrWord(i) {
    var t = C.D.graph && C.D.graph.terr ? C.D.graph.terr[i] : null, Wc = C.E.W().city[i], parts = [];
    if (t) {
      var p = t.p || 0, h = t.h || 0, m = (t.m || 0) + (t.M || 0), tot = p + h + m || 1;
      var best = [["평야", p], ["언덕", h], ["산", m]].sort(function (a, b) { return b[1] - a[1]; })[0];
      parts.push(best[0] + " " + Math.round(best[1] / tot * 100) + "%");
    }
    if (Wc && Wc.coast) parts.push("바닷가");
    if (Wc && Wc.hasRiver) parts.push("강");
    return parts.join(" · ");
  }
  function isNextToMine(i) {
    var nb = C.map.neighbors(i, { land: true, strait: true });
    return nb.some(function (j) { return C.st.owner[j] === C.viewer; });
  }
  /** 자원 효과 조각: 아이콘(자원색) + "식량 +2/턴"(숫자만 자원색) */
  var RES_IC = { food: "food", prod: "prod", gold: "gold", cult: "culture", sci: "science", happy: "morale" };
  function effNode(k, v) {
    var tpl = C.t("W22.delta." + k, { food: "식량 {v}/턴", prod: "생산 {v}/턴", gold: "엽전 {v}/턴", cult: "문화 {v}/턴", sci: "과학 {v}/턴", happy: "민심 {v}" }[k] || "{v}");
    var at = tpl.indexOf("{v}");
    var n = el("span", { class: "a2-eff a2-eff--" + k + (v < 0 ? " is-neg" : "") }, I.node(RES_IC[k] || "prod", 20),
      el("span", { text: tpl.slice(0, at) }), el("span", { class: "a2-eff__v", text: C.fmt(v) }), el("span", { text: tpl.slice(at + 3) }));
    return n;
  }
  /** buildPreview → 효과 글(문자열) "식량 +2/턴 · 무역로 +1" */
  function deltaText(pv) {
    var out = [];
    ["food", "prod", "gold", "cult", "sci", "happy"].forEach(function (k) { if (pv.delta && pv.delta[k]) out.push(T("delta." + k, "", { v: C.fmt(pv.delta[k]) })); });
    if (pv.extra && pv.extra.routeCap) out.push(T("delta.routeCap", "무역로 +{v}", { v: pv.extra.routeCap }));
    if (pv.extra && pv.extra.defense) out.push(T("delta.defense", "수비 +{v}", { v: pv.extra.defense.def }));
    return out.join(" · ");
  }
  C.deltaText = C.deltaText || deltaText;

  /* ================================================================ 순환(부대·고을) */
  function distFromCapital() {
    var F = C.me(), cap = F && F.capital != null && F.capital >= 0 ? F.capital : null;
    if (cap == null) return null;
    try { return C.map.bfs(cap, { land: true, strait: true, sea: true }).dist; } catch (e) { return null; }
  }
  function unitOrder() {
    var st = C.st, f = C.viewer;
    if (!st) return [];
    var need = {};
    try {
      C.E.nextActions(st, f, { skip: skipList() }).must.forEach(function (m) {
        if (m.kind === "merchant" || m.kind === "unit") m.items.forEach(function (it) { need[it.unit] = 1; });
      });
    } catch (e) { /* nextActions 없음(옛 엔진) */ }
    var dist = distFromCapital();
    function grp(u) {
      if (u.hold || skipped(u.id)) return 3;
      if (need[u.id]) return 0;
      if (u.mv > 0 && !u.acted && !(u.t === "merchant" && u.goal != null)) return 1;
      return 2;
    }
    function dd(u) { var d = dist ? dist[u.at] : 0; return d == null || d < 0 ? 999 : d; }
    return st.units.filter(function (u) { return u.f === f; }).sort(function (a, b) {
      return grp(a) - grp(b) || dd(a) - dd(b) || a.id - b.id;
    });
  }
  function cityOrder() {
    var st = C.st, F = C.me(), Wc = C.E.W().city;
    return C.myCities(C.viewer).sort(function (a, b) {
      return (a === F.capital ? -1 : 0) - (b === F.capital ? -1 : 0) || (Wc[b].pop || 0) - (Wc[a].pop || 0) || a - b;
    });
    void st;
  }
  function cycleBox(label, idx, n, go) {
    var prev = C.ui.btn({ kind: "icon", icon: "back", label: "이전", class: "a2-cycle__prev", disabled: n < 2, onClick: function () { go(-1); } });
    var next = C.ui.btn({ kind: "icon", icon: "next", label: "다음", class: "a2-cycle__next", disabled: n < 2, onClick: function () { go(1); } });
    return el("div", { class: "a2-cycle" }, prev,
      el("span", { class: "a2-cycle__t" }, el("span", { class: "a2-cycle__n", text: label }), el("span", { class: "a2-cycle__i k-num", text: (idx + 1) + "/" + n })), next);
  }
  function goUnit(u) {
    if (!u) return;
    C.selectUnit(u.id);
    if (C.MV && C.MV.focus) C.MV.focus(u.at, { zoom: Math.max(C.MV.getView().zoom || 0, 0.6), ms: K.reducedMotion() ? 0 : 300 });
  }
  function goCity(i) {
    if (i == null) return;
    C.selectCity(i);
    if (C.MV && C.MV.focus) C.MV.focus(i, { zoom: Math.max(C.MV.getView().zoom || 0, 0.6), ms: K.reducedMotion() ? 0 : 300 });
  }
  /** 다음(+1)/이전(−1) 대상. 부대 카드면 부대, 고을 카드(내 고을)면 고을, 카드가 없으면 명령이 필요한 첫 부대 */
  function cycle(dir) {
    dir = dir < 0 ? -1 : 1;
    if (!C.st) return null;
    if (cur && cur.kind === "city" && C.st.owner[cur.id] === C.viewer) {
      var cs = cityOrder(), ci = cs.indexOf(cur.id);
      var nc = cs[(ci + dir + cs.length) % cs.length];
      goCity(nc);
      return { kind: "city", id: nc };
    }
    var us = unitOrder();
    if (!us.length) return null;
    var idx = cur && cur.kind === "unit" ? us.findIndex(function (u) { return u.id === cur.id; }) : -1;
    var nu = idx < 0 ? us[0] : us[(idx + dir + us.length) % us.length];
    goUnit(nu);
    return { kind: "unit", id: nu.id };
  }
  /** 이번 계절 대기: 이번 턴만 순환·할 일에서 뺌(저장 안 함). 다음 명령이 필요한 부대로 넘어감 */
  function waitUnit(id, on) {
    var s = skipMap(), u = C.unitById(id);
    if (!u || !C.st) return;
    if (on === false || (on == null && s[id] === C.st.turn)) delete s[id];
    else s[id] = C.st.turn;
    K.bus.emit("a2:skip", { unit: id, on: s[id] === C.st.turn });
    if (C.hud && C.hud.render) C.hud.render();
    if (s[id] === C.st.turn) { C.ui.live(K.josa(C.unitName(u), "이") + " 이번 계절을 쉬어요."); nextNeeding(id); }
    else refresh();
  }
  function holdUnit(id, on) {
    var u = C.unitById(id);
    if (!u) return;
    var r = C.act({ type: "unitHold", unit: id, hold: !!on });
    if (!r.ok) return;
    C.ui.live(K.josa(C.unitName(u), on ? "이" : "의") + (on ? " 이 고을을 계속 지켜요." : " 계속 지키기를 풀었어요."));
    if (on) nextNeeding(id); else refresh();
  }
  /** 명령이 필요한 다음 부대로(없으면 카드 닫기) */
  function nextNeeding(fromId) {
    var us = unitOrder(), need = null;
    try {
      var na = C.E.nextActions(C.st, C.viewer, { skip: skipList() });
      var ids = {};
      na.must.forEach(function (m) { if (m.kind === "merchant" || m.kind === "unit") m.items.forEach(function (it) { ids[it.unit] = 1; }); });
      need = us.filter(function (u) { return ids[u.id] && u.id !== fromId; })[0];
    } catch (e) { need = null; }
    if (!need) need = us.filter(function (u) { return u.id !== fromId && !u.hold && !skipped(u.id) && u.mv > 0 && !u.acted && !(u.t === "merchant" && u.goal != null); })[0];
    if (need) goUnit(need);
    else { close(); if (C.clearSel) C.clearSel(); }
  }

  /* ================================================================ 산출 근거 표(G2 카드 쪽) */
  var LAND_TAGS = { terr: 1 };   // 땅 = 지형·자연(엔진 tag "terr")만. 도읍 보장·시설·유산 등은 사람 쪽(08 검토 M4)
  function yieldOf(i) {
    var st = C.st, o = st.owner[i];
    if (o === C.viewer) return { y: C.E.cityYield(st, o, i), mine: true };
    var b = C.E.baseYield(i);
    return { y: { food: b.food, prod: b.prod, gold: b.gold, cult: b.cult, sci: b.sci, items: (b.items || []).slice() }, mine: false };
  }
  function miniYields(i, fogOk) {
    if (!fogOk) return null;
    var y = yieldOf(i).y;
    var b = el("button", { type: "button", class: "a2-card__yields", "aria-label": "이 고을이 내는 것과 그 근거 보기" });
    C.RES.forEach(function (x) {
      b.appendChild(el("span", { class: "a2-mini__i a2-eff--" + x[0] }, I.node(x[2], 20), el("span", { class: "a2-mini__v k-num", text: String(y[x[0]] || 0) }), el("span", { class: "k-vh", text: x[1] })));
    });
    b.addEventListener("click", function () {
      K.bus.emit("a2:pins", { city: i });    // 지도 근거 핀(렌즈 A2)
      if (!card.side) snap("full");
      var w = card.more.querySelector(".a2-card__why");
      if (w) { card.more.scrollTop = Math.max(0, w.offsetTop - card.more.offsetTop - 8); }
    });
    return b;
  }
  /** 자원마다 한 줄: "식량 6 = 땅 +4(평야 72%, 곡창) · 사람 +2(논과 저수지)" — 합과 땅/사람 구분을 한 번에(전에는 같은 내용이 두 번, 08 검토 Fable 보통5) */
  function whyTable(i) {
    var yo = yieldOf(i), y = yo.y;
    var sums = el("ul", { class: "a2-why2__sum" });
    function part(list, key, def) {
      if (!list.length) return null;
      var v = list.reduce(function (a, it) { return a + it.v; }, 0);
      // 근거가 여럿이면 항목마다 값을 붙이고(한 항목 안 이유들은 "·"로 묶음): "세계유산 2·역사문화 +6, 축제마당 +2"
      var src = list.length === 1 ? list[0].src : list.map(function (it) { return String(it.src).split(/,\s*/).join("·") + " " + C.fmt(it.v); }).join(", ");
      return C.t("W27.pin." + key, def, { v: C.fmt(v), src: src });
    }
    C.RES.forEach(function (r) {
      var k = r[0], its = y.items.filter(function (it) { return it.k === k && it.tag !== "floor" && it.v; });
      if (!y[k] && !its.length) return;
      var land = its.filter(function (it) { return LAND_TAGS[it.tag]; }), ppl = its.filter(function (it) { return !LAND_TAGS[it.tag]; });
      var parts = [part(land, "land_part", "땅 {v}({src})"), part(ppl, "people_part", "사람 {v}({src})")].filter(Boolean).join(" · ");
      sums.appendChild(el("li", {}, I.node(r[2], 20),
        el("span", { text: C.t("W27.pin.sum", "{res} {total} = {parts}", { res: r[1], total: y[k] || 0, parts: parts || "0" }) })));
    });
    return section("이 고을이 내는 것", [sums, el("p", { class: "a2-why2__legend k-muted", text: C.t("W27.pin.legend", "") })], "a2-card__why");
  }

  /* ================================================================ 고을 카드 */
  /** 공사 칸 셈: 지은 N + 대기 M = K/cap칸 (성곽 칸 제외, 06 모순 수정) */
  function slotInfo(i) {
    var st = C.st, B = st.bld[i] || {}, R = C.E.rules, cap = R.CITY_SLOTS || 2, built = 0, queued = 0;
    (R.FAC_ORDER || Object.keys(B)).forEach(function (id) { if (id !== "wall" && B[id]) built++; });
    C.me().queue.forEach(function (q) { if (q.kind === "bld" && q.city === i && q.id !== "wall" && !B[q.id]) queued++; });
    return { built: built, queued: queued, used: built + queued, cap: cap, full: built + queued >= cap };
  }
  C.slotInfo = slotInfo;
  /** 이 고을에 지금 넣을 만한 시설 1개(buildPreview 효과 ÷ 비용) */
  function bestBuild(i) {
    var st = C.st, f = C.viewer, best = null;
    C.E.buildOptions(st, f, i).forEach(function (o) {
      if (!o.ok || o.kind !== "bld" || o.id === "barracks" || o.id === "wall") return;
      var pv = C.E.buildPreview(st, f, { kind: "bld", id: o.id, city: i });
      var d = pv.delta || {}, v = (d.food + d.prod + d.gold + d.cult + d.sci + (d.happy || 0)) + (pv.extra && pv.extra.routeCap ? 2 : 0);
      v = v / Math.max(1, pv.cost || o.cost || 1);
      if (!best || v > best.v) best = { v: v, o: o, pv: pv };
    });
    return best;
  }
  function openCity(i, o) {
    o = o || {};
    var st = C.st, city = C.D.cities[i];
    if (!st || !city || !card) return;
    if (cur && (cur.kind !== "city" || cur.id !== i)) pick.target = null;
    cur = { kind: "city", id: i };
    var own = st.owner[i], f = C.viewer, F = st.factions[f];
    var fog = C.fogArr || C.E.fog(st, f);
    var seen = fog[i] > 0;
    var choice = C.myTurn() && st.phase === "choice";
    var my = C.myTurn() && !choice;
    var legal = my ? C.legal() : null;
    var lines = [], acts = [], calm = false;

    /* ---- 무엇 ---- */
    var who = own >= 0 ? el("span", { class: "a2-card__who" }, C.seal(own, 20), el("span", { text: relWord(own) }))
      : el("span", { class: "a2-card__who is-none" }, I.node("f-castle", 20), el("span", { text: "주인 없는 고을" }));
    var row1 = el("div", { class: "a2-card__row1" }, el("h3", { class: "a2-card__name", text: city.name }), who,
      own >= 0 && st.factions[own].capital === i ? el("span", { class: "a2-card__tag", text: "도읍" }) : null);
    var row2 = el("p", { class: "a2-card__meta", text: [city.sido, terrWord(i)].filter(Boolean).join(" · ") });
    var row3 = el("div", { class: "a2-card__row3" }, miniYields(i, seen),
      own === f ? (function () { var cs = cityOrder(), k = cs.indexOf(i); return cycleBox(city.name, k, cs.length, function (d) { cycle(d); }); })() : null);
    var what = [row1, row2, row3];

    /* ---- 결과 · 행동 ---- */
    if (choice) lines.push(line(C.why("choiceFirst"), { no: true, icon: "warn" }));
    else if (!my) {
      var waitName = st.phase === "over" ? "" : C.who(st.cur);
      lines.push(line(waitName ? T("state.wait", "{name} 차례를 기다려요", { name: waitName }) : (city.nickname ? "「" + city.nickname + "」" : city.name), { icon: "help" }));
      calm = true;
    } else if (own < 0) {
      var inc = C.E.income(st, f).net;
      var tgt = C.E.settleTargets(st, f).find(function (x) { return x.city === i; });
      if (tgt) {
        var left = legal.settleLeft, limit = left + (F.settles || 0);
        if (left <= 0) lines.push(line(T("preview.settle_no_limit", "이번 턴 개척을 다 했어요(다음 턴 {n}번)", { n: limit }), { no: true }));
        else if (F.food < tgt.food) lines.push(line(T("preview.settle_no_food", "식량이 {n} 모자라요(다음 턴 +{next})", { n: Math.ceil(tgt.food - F.food), next: Math.max(0, Math.round(inc.food || 0)) }), { no: true, icon: "food" }));
        else if (F.gold < tgt.gold) lines.push(line(T("preview.settle_no_gold", "엽전이 {n} 모자라요(다음 턴 +{next})", { n: Math.ceil(tgt.gold - F.gold), next: Math.max(0, Math.round(inc.gold || 0)) }), { no: true, icon: "gold" }));
        else {
          var vars = { food: fl(F.food), food2: fl(F.food - tgt.food), gold: fl(F.gold), gold2: fl(F.gold - tgt.gold), left: left - 1 };
          lines.push(line(left - 1 > 0 ? T("preview.settle", "개척하면 식량 {food} → {food2} · 엽전 {gold} → {gold2} · 이번 턴 {left}번 더", vars)
            : T("preview.settle_last", "개척하면 식량 {food} → {food2} · 엽전 {gold} → {gold2} · 이번 턴 마지막", vars), { icon: "seal" }));
          if (tgt.goldQuiz < tgt.gold) lines.push(line(T("preview.settle_quiz", "퀴즈 맞히면 엽전 {gold} → {goldQ}", { gold: fl(F.gold), goldQ: fl(F.gold - tgt.goldQuiz) }), { sub: true }));
        }
        var canSettle = left > 0 && F.food >= tgt.food && F.gold >= tgt.gold;
        var sb = C.ui.btn({ kind: "primary", icon: "seal", label: "개척하기", disabled: !canSettle, reason: "", onClick: function () { settleFlow(i); } });
        sb.setAttribute("aria-label", "개척하기: 식량 " + tgt.food + ", 엽전 " + tgt.gold + (tgt.goldQuiz < tgt.gold ? " (퀴즈를 맞히면 " + tgt.goldQuiz + ")" : ""));
        acts.push(sb);
      } else if (!isNextToMine(i)) lines.push(line(T("preview.settle_no_adj", "우리 땅과 붙어 있지 않아요"), { no: true }));
      // 문화 개척
      if (C.E.cultureTargets(st, f).indexOf(i) >= 0) {
        var cs = legal.cultureSettle;
        if (!cs) lines.push(line(T("preview.culture_used", "문화 개척은 한 턴에 한 번이에요"), { no: true, icon: "culture" }));
        else if (cs.have < cs.cost) lines.push(line(T("preview.culture_no", "문화가 {n} 모자라요", { n: Math.ceil(cs.cost - cs.have) }), { no: true, icon: "culture" }));
        else lines.push(line(T("preview.culture", "문화 {cult} → {cult2} · 한 턴에 한 번", { cult: fl(cs.have), cult2: fl(cs.have - cs.cost) }), { icon: "culture" }));
        if (cs) acts.push(C.ui.btn({ kind: acts.length ? "secondary" : "primary", icon: "culture", label: "문화 개척", disabled: cs.have < cs.cost,
          onClick: function () { var r = C.act({ type: "cultureSettle", city: i }); if (r.ok) { C.ui.live(K.josa(city.name, "이") + " 우리 문화에 끌려 함께하기로 했어요."); K.bus.emit("a2:settled", i); } } }));
      }
    } else if (own === f) {
      var si = slotInfo(i), qHere = F.queue.map(function (q, k) { return { q: q, k: k }; }).filter(function (x) { return x.q.city === i; });
      if (qHere.length) {
        var q0 = qHere[0], pv0 = C.E.buildPreview(st, f, { kind: q0.q.kind, id: q0.q.id, city: i, mk: q0.q.mk });
        var dt0 = q0.q.kind === "bld" ? deltaText(pv0) : "";
        lines.push(line(C.itemName(q0.q) + " · " + (pv0.turns != null ? T("preview.build", "{turns}턴 뒤 완공(대기열 {pos}번째)", { turns: pv0.turns, pos: q0.k + 1 }) : "생산이 없어 멈췄어요")
          + (dt0 ? T("preview.build_delta", " · 그 뒤 {delta}", { delta: dt0 }) : ""), { icon: C.itemIcon(q0.q) }));
      }
      var qFull = F.queue.length >= (C.E.rules.ECON.queueMax || 4);
      var best = !qFull ? bestBuild(i) : null;
      if (qFull) lines.push(line(T("preview.build_no_queue", "대기열이 꽉 찼어요({n}/{n})", { n: C.E.rules.ECON.queueMax || 4 }), { no: true }));
      else if (best && !qHere.length) {
        var it = { kind: "bld", id: best.o.id, city: i };
        var dtb = deltaText(best.pv);
        lines.push(line(C.itemName(it) + " · " + (best.pv.turns != null ? T("preview.build", "{turns}턴 뒤 완공(대기열 {pos}번째)", { turns: best.pv.turns, pos: best.pv.pos + 1 }) : "생산이 없어 멈춰요")
          + (dtb ? T("preview.build_delta", " · 그 뒤 {delta}", { delta: dtb }) : ""), { icon: C.itemIcon(it) }));
        acts.push(C.ui.btn({ kind: "primary", icon: C.itemIcon(it), label: C.itemName(it) + " 넣기", onClick: function () {
          var r = C.act({ type: "queueAdd", item: it });
          if (r.ok) { C.ui.live(C.cname(i) + " 대기열에 " + K.josa(C.itemName(it), "을") + " 넣었어요."); K.bus.emit("a2:queued", it); }
        } }));
      } else if (!best && si.full && !qHere.length) {
        lines.push(line(T("preview.build_no_full", "{city} 칸이 꽉 찼어요(지은 {built} + 대기 {queued} = {used}/{cap}칸)", { city: city.name, built: si.built, queued: si.queued, used: si.used, cap: si.cap }), { no: true }));
        si = null;   // 칸 문구는 위 줄에 이미 있음(같은 문구 두 번 — 08 검토 사소 8)
      }
      if (si) lines.push(line(T("preview.build_slots", "지은 {built} + 대기 {queued} = {used}/{cap}칸", si), { sub: true }));
      acts.push(C.ui.btn({ kind: acts.length ? "secondary" : "primary", icon: "prod", label: "공사 판", onClick: function () { C.openOver("queue", { city: i }); } }));
    } else {
      // 남의 고을
      if (isNextToMine(i)) lines.push(line(T("preview.settle_no_owner", "주인이 있는 고을은 개척할 수 없어요"), { no: true }));
      else { lines.push(line(city.nickname ? "「" + city.nickname + "」" : relWord(own), {})); calm = true; }
    }
    // 부대를 고른 채 누른 고을: 공격 미리 보기도 같은 자리에
    if (my && o.attackWith != null && C.unitById(o.attackWith)) {
      var au = C.unitById(o.attackWith);
      attackLines(au.id, i).forEach(function (n) { lines.push(n); });
      acts.push(C.ui.btn({ kind: acts.length ? "secondary" : "primary", icon: "war", label: "공격", onClick: function () { combatPreview(au.id, i); } }));
    }

    /* ---- 자세히 ---- */
    var here = st.units.filter(function (u) { return u.at === i && (u.f === f || fog[i] === 2); });
    var more = [
      seen ? whyTable(i) : null,
      CS.goods(city, { goods: C.D.goodsById }),
      ownBlock(i),
      unitsBlock(here),
      neighborsBlock(i),
      CS.terrain(C.D.graph && C.D.graph.terr ? C.D.graph.terr[i] : null, { app: "app2" }),
      statusBlock(i),
      CS.story(city, {}),
      CS.facts(city, {})
    ];
    fill("city", i, { label: city.name + " — " + (own >= 0 ? relWord(own) : "주인 없는 고을"), what: what, result: lines, acts: acts.slice(0, 3), more: more, calm: calm }, o);
    if (!o.keep) keepVisible(i);
    K.bus.emit("a2:city-open", i);
  }
  function statusBlock(i) {
    var st = C.st;
    var gmax = K.require("eng.combat").garrisonMax ? K.require("eng.combat").garrisonMax(st, i) : 10;
    return section("수비대", el("p", { class: "a2-card__hp" }, hpTicks(Math.max(0, Math.round(st.ghp[i] * 10 / Math.max(1, gmax))), 10), el("span", { class: "k-num", text: " " + st.ghp[i] + "/" + gmax })));
  }
  function ownBlock(i) {
    var st = C.st;
    if (st.owner[i] !== C.viewer) return null;
    var b = st.bld[i] || {}, si = slotInfo(i);
    var ul = el("ul", { class: "a2-blds" });
    Object.keys(b).forEach(function (k) { ul.appendChild(el("li", {}, I.node(C.FICON[k] || "prod", 20), el("span", { text: C.facName(k, b[k]) }))); });
    if (st.wonder && st.wonder[i]) ul.appendChild(el("li", {}, I.node("win-culture", 20), el("span", { text: C.wonderName(st.wonder[i]) })));
    var kids = [el("p", { class: "a2-hint", text: T("preview.build_slots", "지은 {built} + 대기 {queued} = {used}/{cap}칸", si) + (b.wall ? " · 성곽 있음" : " · 성곽 칸 비었음") })];
    if (ul.children.length) kids.push(ul);
    var q = C.me().queue.filter(function (x) { return x.city === i; });
    if (q.length) {
      var ql = el("ul", { class: "a2-blds" });
      q.forEach(function (x) { ql.appendChild(el("li", {}, I.node(C.itemIcon(x), 20), el("span", { text: C.itemName(x) + " 짓는 중 " + x.prog + "/" + x.cost }))); });
      kids.push(ql);
    }
    return section("시설 칸", kids);
  }
  function unitsBlock(list) {
    if (!list.length) return null;
    var ul = el("ul", { class: "a2-units" });
    list.forEach(function (u) {
      var mine = u.f === C.viewer;
      var b = el("button", { type: "button", class: "a2-urow", disabled: !mine },
        C.seal(u.f, 20), I.node(C.UICON[u.t], 24),
        el("span", { class: "a2-urow__n", text: C.unitName(u) }),
        u.t !== "merchant" ? hpTicks(u.hp) : el("span"),
        el("span", { class: "a2-urow__m k-num", text: mine ? (u.hold ? "지키는 중" : skipped(u.id) ? "대기" : "이동 " + u.mv) : C.fname(u.f) }));
      if (mine) b.addEventListener("click", function () { C.selectUnit(u.id); });
      ul.appendChild(el("li", {}, b));
    });
    return section("여기 있는 부대", ul);
  }
  function neighborsBlock(i) {
    var nb = C.map.neighbors(i, { land: true, strait: true, sea: true, detail: true });
    if (!nb.length) return null;
    var ul = el("ul", { class: "a2-nb" });
    nb.slice(0, 14).forEach(function (n) {
      var o = C.st.owner[n.id];
      var b = el("button", { type: "button", class: "a2-nb__b" }, o >= 0 ? C.seal(o, 16) : I.node("next", 20), el("span", { text: C.cname(n.id) }),
        n.via !== "land" ? el("span", { class: "k-muted", text: n.via === "sea" ? " 뱃길" : " 해협" }) : null);
      b.addEventListener("click", function () { C.MV.focus(n.id, { zoom: C.MV.getView().zoom, ms: 300 }); C.selectCity(n.id); });
      ul.appendChild(el("li", {}, b));
    });
    return section("이웃 고을", ul);
  }

  /* ================================================================ 공격 결과 줄 */
  function attackLines(uid, city) {
    var p = C.E.previewCombat(C.st, uid, city), out = [];
    if (!p.ok) {
      out.push(line(p.why === "notAtWar" ? T("preview.attack_no", "전쟁 중인 세력만 공격할 수 있어요") : p.why === "noMoves" ? T("preview.attack_no_moves", "이 부대는 이번 턴에 더 움직일 수 없어요") : C.why(p.why), { no: true, icon: "war" }));
      return out;
    }
    if (p.kind === "capture") {
      out.push(line(C.cname(city) + " — 수비대가 모두 물러났어요. 들어가면 싸우지 않고 차지해요.", { icon: "war" }));
      return out;
    }
    var main = T("preview.attack", "예상 피해: 상대 {dmin}~{dmax} · 우리 {amin}~{amax}", { dmin: p.def.min, dmax: p.def.max, amin: p.ranged ? 0 : p.atk.min, amax: p.ranged ? 0 : p.atk.max })
      + (p.captureLikely ? T("preview.attack_capture", " · 수비대가 0이 되면 차지해요") : "");
    out.push(line(C.cname(city) + " " + main, { icon: "war" }));
    var mods = (p.mods.atk || []).map(function (m) { return { src: m.src, v: m.v }; }).concat((p.mods.def || []).map(function (m) { return { src: m.src, v: -m.v }; }))
      .filter(function (m) { return m.v; }).sort(function (a, b) { return Math.abs(b.v) - Math.abs(a.v); }).slice(0, 2);
    if (mods.length) out.push(line(mods.map(function (m) { return T("preview.attack_mod", "{src} {v}", { src: m.src, v: C.fmt(m.v) }); }).join(" · "), { sub: true }));
    return out;
  }
  function bestTarget(u) {
    var ts = C.E.attackTargets(C.st, u.id);
    if (!ts.length) return null;
    if (pick.unit === u.id && pick.target != null && ts.some(function (t) { return t.city === pick.target; })) return pick.target;
    var rank = { capture: 0, garrison: 1, unit: 2 };
    var list = ts.filter(function (t) { return C.st.owner[t.city] >= 0 && C.st.owner[t.city] !== u.f; });
    if (!list.length) return null;
    list = list.slice().sort(function (a, b) { return (rank[a.kind] || 3) - (rank[b.kind] || 3) || a.city - b.city; });
    return list[0].city;
  }

  /* ================================================================ 부대 카드 */
  function openUnit(id, o) {
    o = o || {};
    var st = C.st, u = C.unitById(id);
    if (!u || !card) return;
    if (pick.unit !== id) { pick.unit = id; pick.target = null; }
    cur = { kind: "unit", id: id };
    var mine = u.f === C.viewer, my = C.myTurn() && mine && st.phase !== "choice";
    var R = C.E.rules.UNITS[u.t];
    var lines = [], acts = [], more = [];

    /* ---- 무엇 ---- */
    var us = mine ? unitOrder() : [u], k = us.findIndex(function (x) { return x.id === u.id; });
    var head = mine && us.length > 1 ? cycleBox(C.unitName(u), k, us.length, function (d) { cycle(d); })
      : el("div", { class: "a2-cycle is-single" }, el("span", { class: "a2-cycle__t" }, el("span", { class: "a2-cycle__n", text: C.unitName(u) })));
    var row1 = el("div", { class: "a2-card__row1" }, I.node(C.UICON[u.t], 24), head,
      el("span", { class: "a2-card__who" }, C.seal(u.f, 20), el("span", { text: mine ? "우리 부대" : C.fname(u.f) })));
    var stat = [C.cname(u.at)];
    if (u.t !== "merchant") stat.push("이동 " + u.mv + "/" + R.mv);
    if (u.hold) stat.push("계속 지키는 중");
    else if (skipped(u.id)) stat.push("이번 계절 대기");
    else if (u.t === "merchant" && u.goal != null) stat.push(K.josa(C.cname(u.goal), "으로") + " 가는 중");
    var row2 = el("p", { class: "a2-card__meta" }, u.t !== "merchant" ? hpTicks(u.hp) : null, el("span", { text: stat.join(" · ") }));
    var what = [row1, row2];

    /* ---- 결과 · 행동 ---- */
    if (u.t === "merchant") merchantParts(u, my, lines, acts, more);
    else {
      var tgt = my ? bestTarget(u) : null;
      if (tgt != null) {
        attackLines(u.id, tgt).forEach(function (n) { lines.push(n); });
        var pc = C.E.previewCombat(st, u.id, tgt);
        acts.push(C.ui.btn({ kind: "primary", icon: "war", label: (pc.ok && pc.kind === "capture" ? "들어가기: " : "공격: ") + C.cname(tgt), onClick: function () {
          if (C.audio) C.audio.play("battle");
          pick.target = null;
          C.attack(u.id, tgt);
        } }));
      } else if (my && u.mv <= 0) lines.push(line(T("preview.attack_no_moves", "이 부대는 이번 턴에 더 움직일 수 없어요"), { no: true }));
      else if (my) {
        var nMove = Object.keys(C.E.reachable(st, u.id)).filter(function (c) { return +c !== u.at; }).length;
        lines.push(line(nMove ? "갈 수 있는 곳 " + nMove + "곳 — 지도에서 밝은 고을을 눌러 옮겨요" : "부대는 우리 고을과 동맹 고을에만 설 수 있어요", { icon: "step" }));
      } else lines.push(line(mine ? T("state.wait", "{name} 차례를 기다려요", { name: C.who(st.cur) }) : C.fname(u.f) + " 부대예요", { icon: "help" }));
    }
    if (my) {
      var canWait = u.mv > 0 && !u.acted && !(u.t === "merchant" && u.goal != null);
      if (canWait || skipped(u.id)) acts.push(C.ui.btn({ kind: "secondary", icon: skipped(u.id) ? "check" : "day", label: T("unitBtn.wait", "이번 계절 대기"), pressed: skipped(u.id), onClick: function () { waitUnit(u.id); } }));
      if (!(u.t === "merchant" && u.goal != null)) acts.push(C.ui.btn({ kind: "secondary", icon: "f-castle", label: u.hold ? T("unitBtn.hold_off", "지키기 풀기") : T("unitBtn.hold", "계속 지키기"), onClick: function () { holdUnit(u.id, !u.hold); } }));
      if (u.t !== "merchant") lines.push(line(T("unitBtn.fort_hint", "움직이지 않으면 방어 +1을 받아요."), { sub: true }));
    }

    /* ---- 자세히 ---- */
    if (u.t !== "merchant") {
      var bonus = 3 * (st.factions[u.f].era - 1);
      more.push(section("부대", el("dl", { class: "k-dl" },
        el("dt", { text: "공격" }), el("dd", { class: "k-num", text: String(R.atk + bonus) + (R.ranged ? " (원거리)" : "") }),
        el("dt", { text: "방어" }), el("dd", { class: "k-num", text: String(R.def + bonus) }),
        el("dt", { text: "체력" }), el("dd", {}, hpTicks(u.hp), el("span", { class: "k-num", text: " " + u.hp + "/10" })),
        el("dt", { text: "남은 이동" }), el("dd", { class: "k-num", text: u.mv + "/" + R.mv }))));
      if (my) {
        var at = C.E.attackTargets(st, u.id), cho = bestTarget(u);
        if (at.length) {
          var al = el("ul", { class: "a2-dest" });
          at.forEach(function (t) {
            var o2 = st.owner[t.city], on = t.city === cho;
            var b = el("button", { type: "button", class: "a2-dest__b a2-dest--atk" + (on ? " is-on" : ""), "aria-pressed": on ? "true" : "false" }, I.node(on ? "check" : "war", 20),
              el("span", { class: "a2-dest__n", text: C.cname(t.city) }),
              el("span", { class: "a2-dest__g", text: (o2 >= 0 ? C.fname(o2) : "주인 없는 고을") + " · " + (t.kind === "unit" ? "부대" : t.kind === "capture" ? "차지 가능" : "수비대") + (t.via === "river" ? " · 강 건너기" : t.via === "amphib" ? " · 상륙" : "") }));
            b.addEventListener("click", function () { pick.unit = u.id; pick.target = t.city; openUnit(u.id, { keep: true }); if (!card.side) snap("peek"); });
            al.appendChild(el("li", {}, b));
          });
          more.push(section("공격할 수 있는 곳 — 골라서 결과를 봐요", al));
        }
      }
    }
    if (my) {
      var re = C.E.reachable(st, u.id);
      var ids = Object.keys(re).map(Number).filter(function (c) { return c !== u.at; });
      if (ids.length) {
        var ml = el("ul", { class: "a2-nb" });
        ids.forEach(function (c) {
          var b = el("button", { type: "button", class: "a2-nb__b" }, I.node("next", 20), el("span", { text: C.cname(c) }));
          b.addEventListener("click", function () { C.moveUnit(u.id, c); });
          ml.appendChild(el("li", {}, b));
        });
        more.push(section("갈 수 있는 곳(지도의 밝은 고을)", ml));
      }
      more.push(el("div", { class: "a2-actions" },
        C.ui.btn({ kind: "quiet", label: "고을 보기", icon: "search", onClick: function () { C.selectCity(u.at); } }),
        C.ui.btn({ kind: "quiet", label: "해산", icon: "close", onClick: function () {
          C.ui.confirm({ title: "부대 해산", message: K.josa(C.unitName(u), "을") + " 해산할까요?", ok: "해산", danger: true }).then(function (y) { if (y) { C.act({ type: "disband", unit: u.id }); close(); C.clearSel(); } });
        } })));
    }
    if (u.t === "merchant") more.push(section("상인", el("p", { text: C.t("W17.merchant." + u.mk + ".text", "") })));
    fill("unit", id, { label: C.unitName(u) + " — " + C.cname(u.at), what: what, result: lines, acts: acts.slice(0, 3), more: more }, o);
    if (!o.keep) keepVisible(u.at);
    K.bus.emit("a2:unit-open", id);
  }

  /** 상인 카드: 결과 = 보낼 곳(고른 곳 → 가는 곳 → 지금 자리 → 추천 1위), 행동 = [이리로 보내기]/[무역로 열기]/[보내기: …]/[그만 가기] */
  function merchantLine(u, to, eta) {
    var cr = C.E.checkRoute(C.st, u.id, to), out = [];
    if (!cr.ok && !(cr.why === "notThere" && cr.preview)) { out.push(line(merchantWhy(u, cr.why), { no: true, icon: "u-merchant" })); return { ok: false, lines: out }; }
    var p = cr.preview;
    var head = C.cname(to) + " · " + (eta === 0 ? "이번 턴 도착 · 매 턴 엽전 +" + p.gold : T("preview.merchant", "{turns}턴 뒤 도착 · 매 턴 엽전 +{gold}", { turns: eta, gold: p.gold }))
      + (p.newGoods && p.newGoods.length ? T("preview.merchant_goods", " · 새 특산물 {goods}", { goods: p.newGoods.map(C.goodName).join("·") }) : "");
    out.push(line(head, { icon: "u-merchant" }));
    if (p.endpoint === "neutral") out.push(line(T("preview.merchant_neutral", "주인 없는 고을 — 주인이 생기면 번 엽전을 그 세력과 나눠요"), { sub: true }));
    else if (p.endpoint === "foreign") out.push(line(T("preview.merchant_foreign", "다른 세력 고을 — 번 엽전을 그 세력과 나눠요"), { sub: true }));
    return { ok: true, lines: out, gold: p.gold };
  }
  function merchantWhy(u, why) {
    var st = C.st, f = u.f;
    if (why === "capacity") {
      var have = st.routes.filter(function (r) { return r.f === f && !r.off; }).length;
      return T("preview.merchant_no_cap", "무역로 한도가 꽉 찼어요({have}/{cap}) — 장터나 포구를 지어요", { have: have, cap: C.E.routeCapacity(st, f) });
    }
    if (why === "tooFar") return T("preview.merchant_no_far", "이 상인이 가기에는 너무 멀어요(최대 {n}고을)", { n: (C.E.rules.MERCHANTS[u.mk] || {}).maxDist || "" });
    if (why === "needTreaty") return T("preview.merchant_no_treaty", "통상 조약과 「개항장」 기술이 있어야 갈 수 있어요");
    return C.why(why);
  }
  function merchantParts(u, my, lines, acts, more) {
    var st = C.st;
    var pend = C.mdest && C.mdest.unit === u.id ? C.mdest.to : null;
    var goal = u.goal != null ? u.goal : null;
    var cr = C.E.checkRoute(st, u.id);
    var cands = C.E.routeCandidates(st, u.f, u.home, u.mk, 6);
    function eta(to) { var pl = C.E.merchantPlan(st, u.id, to); return pl.ok ? pl.eta : null; }
    if (pend != null) {
      var e1 = eta(pend), m1 = merchantLine(u, pend, e1 == null ? 0 : e1);
      m1.lines.forEach(function (n) { lines.push(n); });
      if (my) acts.push(C.ui.btn({ kind: "primary", icon: "u-merchant", label: "이리로 보내기" + (e1 != null ? " · " + (e1 === 0 ? "이번 턴" : e1 + "턴") : ""), disabled: e1 == null || !m1.ok,
        onClick: function () { C.sendMerchant(u.id, pend); } }));
    } else if (goal != null) {
      var e2 = eta(goal), m2 = merchantLine(u, goal, e2 == null ? 0 : e2);
      m2.lines.forEach(function (n) { lines.push(n); });
      if (my) acts.push(C.ui.btn({ kind: "secondary", icon: "close", label: "그만 가기", onClick: function () { C.stopMerchant(u.id); } }));
    } else if (cr.ok) {
      var m3 = merchantLine(u, u.at, 0);
      m3.lines.forEach(function (n) { lines.push(n); });
      if (my) acts.push(C.ui.btn({ kind: "primary", icon: "gold", label: "무역로 열기 · 엽전 +" + cr.preview.gold,
        onClick: function () { var r = C.act({ type: "openRoute", unit: u.id }); if (r.ok) { C.clearSel(); close(); K.bus.emit("a2:route"); } } }));
    } else if (cands.length) {
      var best = cands[0], e4 = eta(best.to), m4 = merchantLine(u, best.to, e4 == null ? 0 : e4);
      m4.lines.forEach(function (n) { lines.push(n); });
      if (my) acts.push(C.ui.btn({ kind: "primary", icon: "u-merchant", label: "보내기: " + C.cname(best.to), disabled: e4 == null,
        onClick: function () { C.sendMerchant(u.id, best.to); } }));
    } else {
      var why = st.routes.filter(function (r) { return r.f === u.f && !r.off; }).length >= C.E.routeCapacity(st, u.f) ? "capacity" : (cr.why || "unreachable");
      lines.push(line(merchantWhy(u, why), { no: true, icon: "u-merchant" }));
    }
    if (cands.length && my) {
      var ul = el("ul", { class: "a2-dest" });
      cands.forEach(function (c) {
        var pl = C.E.merchantPlan(st, u.id, c.to);
        var on = pend === c.to || (pend == null && goal === c.to);
        var b = el("button", { type: "button", class: "a2-dest__b" + (on ? " is-on" : ""), disabled: !pl.ok, "aria-pressed": on ? "true" : "false" },
          on ? I.node("check", 20) : null,
          el("span", { class: "a2-dest__n", text: C.cname(c.to) }),
          el("span", { class: "a2-dest__g", text: (c.newGoods.length ? "새 특산물 " + c.newGoods.map(C.goodName).join(", ") : "새 특산물 없음") + (c.endpoint ? " · " + C.endName(c.endpoint) : "") + " · " + (pl.ok ? (pl.eta === 0 ? "이번 턴" : pl.eta + "턴") : "길 막힘") }),
          el("span", { class: "a2-dest__v k-num" }, I.node("gold", 20), el("span", { text: "+" + c.gold })));
        b.addEventListener("click", function () { C.previewMerchant(u.id, c.to); if (!card.side) snap("peek"); });
        ul.appendChild(el("li", {}, b));
      });
      more.push(section("가 볼 만한 곳(" + C.cname(u.home) + "에서 출발)", [el("p", { class: "a2-hint", text: "곳을 고르면 지도에 길과 걸리는 턴이 보여요." }), ul]));
    }
    var showP = pend != null ? C.E.checkRoute(st, u.id, pend) : cr.ok ? cr : null;
    if (showP && showP.preview) more.push(section("무역로 값 내역", routeBreakdown(showP.preview)));
  }
  function routeBreakdown(p) {
    var dl = el("dl", { class: "k-dl" });
    (p.items || []).forEach(function (it) { dl.append(el("dt", { text: it.src }), el("dd", { class: "k-num", text: C.fmt(it.v) })); });
    dl.append(el("dt", { text: "매 턴 엽전" }), el("dd", { class: "k-num a2-strong", text: "+" + p.gold }));
    if (p.sci) dl.append(el("dt", { text: "기술 전파(과학)" }), el("dd", { class: "k-num", text: "+" + p.sci }));
    if (p.newGoods && p.newGoods.length) dl.append(el("dt", { text: "새로 얻는 특산물" }), el("dd", { text: p.newGoods.map(C.goodName).join(", ") }));
    if (p.endpoint && p.endpoint !== "own") dl.append(el("dt", { text: "도착 고을" }), el("dd", { text: p.endpoint === "foreign" ? "다른 세력 고을 — 그 세력도 엽전을 받아요" : "주인 없는 고을 — 주인이 생기면 번 엽전을 나눠요(끊기지 않아요)" }));
    return dl;
  }

  /* ================================================================ 전투 미리 보기 */
  function combatPreview(uid, city) {
    var st = C.st, u = C.unitById(uid);
    var p = C.E.previewCombat(st, uid, city);
    if (!p.ok) { C.note(C.why(p.why), { kind: "warn" }); return; }
    var o = st.owner[city];
    if (p.kind === "capture") {
      // 수비대가 0인 고을: 싸움 없이 들어가 차지한다(엔진 미리 보기에 강도·보정 값이 없음 — 전에는 여기서 오류가 나 차지할 수 없었음)
      return C.ui.dialog({
        title: C.cname(city) + " 차지하기",
        body: el("div", { class: "a2-combat" },
          el("p", { class: "a2-combat__est", text: "수비대가 모두 물러났어요." }),
          el("p", { class: "a2-hint is-good" }, I.node("check", 20), el("span", { text: K.josa(C.unitName(u), "이") + " 들어가면 싸우지 않고 이 고을을 차지해요." })),
          p.via === "river" || p.via === "amphib" ? el("p", { class: "a2-hint", text: p.via === "river" ? "강을 건너 들어가요." : "배에서 내려 들어가요." }) : null),
        actions: [{ label: "취소", kind: "secondary", value: false }, { label: "들어가기", kind: "primary", value: true, primary: true }]
      }).then(function (go) { if (go) C.attack(uid, city); return go; });
    }
    var defName = p.kind === "unit" && p.defender ? C.unitName(p.defender) + " (" + C.fname(p.defender.f) + ")" : (o >= 0 ? C.fname(o) : "주인 없는 고을") + " 수비대";
    function mods(list) {
      if (!list || !list.length) return el("p", { class: "k-muted", text: "보정 없음" });
      var ul = el("ul", { class: "a2-mods" });
      list.forEach(function (m) { ul.appendChild(el("li", {}, el("span", { text: m.src }), el("span", { class: "k-num", text: C.fmt(m.v) }))); });
      return ul;
    }
    var body = el("div", { class: "a2-combat" },
      el("div", { class: "a2-combat__sides" },
        el("div", { class: "a2-combat__side" }, el("p", { class: "a2-combat__who" }, C.seal(u.f, 20), el("span", { text: "우리 " + C.unitName(u) })),
          hpTicks(p.atkHp), el("p", { class: "k-num", text: "강도 " + p.atkStr }), mods(p.mods.atk)),
        el("div", { class: "a2-combat__vs", "aria-hidden": "true" }, I.node("war", 32)),
        el("div", { class: "a2-combat__side" }, el("p", { class: "a2-combat__who" }, o >= 0 ? C.seal(o, 20) : I.node("f-castle", 20), el("span", { text: defName })),
          hpTicks(Math.min(10, p.defHp), 10), el("p", { class: "k-num", text: "강도 " + p.defStr + " · 체력 " + p.defHp }), mods(p.mods.def))),
      el("p", { class: "a2-combat__est" }, el("strong", { text: "예상 피해: " }),
        el("span", { text: "상대 " + p.def.min + "~" + p.def.max }), el("span", { text: p.ranged ? " · 우리 피해 없음(원거리)" : " · 우리 " + p.atk.min + "~" + p.atk.max })),
      p.captureLikely ? el("p", { class: "a2-hint is-good" }, I.node("check", 20), el("span", { text: "이기면 이 고을을 차지할 수 있어요." })) : null,
      p.killLikely ? el("p", { class: "a2-hint is-good" }, I.node("check", 20), el("span", { text: "상대 부대를 물리칠 가능성이 커요." })) : null,
      p.atk.max >= p.atkHp ? el("p", { class: "a2-hint is-bad" }, I.node("warn", 20), el("span", { text: "우리 부대가 사라질 수 있어요." })) : null);
    return C.ui.dialog({
      title: C.cname(city) + " 공격",
      body: body,
      actions: [{ label: "취소", kind: "secondary", value: false }, { label: "공격", kind: "primary", value: true, primary: true }]
    }).then(function (go) {
      if (go) { if (C.audio) C.audio.play("battle"); C.attack(uid, city); }
      return go;
    });
  }

  /* ================================================================ 퀴즈 쪽지 */
  /** 섞인 문항 sq → Promise<{orig, correct, choice}|null> (보기를 섞었으면 원래 번호로 되돌린 orig) */
  function quizDialog(o) {
    var res = null;
    var host = el("div", { class: "a2-quiz" });
    if (o.lead) host.appendChild(o.lead);
    var qbox = el("div");
    host.appendChild(qbox);
    var p = C.ui.dialog({
      title: o.title, body: host, dismissValue: null, focus: ".k-opt",
      actions: o.skip ? [{ label: o.skip, kind: "quiet", value: "skip" }] : [],
      onOpen: function () {
        K.require("quiz").view(qbox, o.sq, {
          meta: o.meta, nextLabel: o.nextLabel || "계속",
          onAnswer: function (r) {
            res = { choice: r.choice, correct: r.correct, orig: o.sq.order ? o.sq.order[r.choice] : r.choice };
            if (C.audio) C.audio.play(r.correct ? "correct" : "wrong");
            if (o.onAnswer) o.onAnswer(res);
            var sk = p.el.querySelector(".k-dialog__actions");
            if (sk) sk.hidden = true;
          },
          onNext: function () { p.close(res); }
        });
      }
    });
    return p.then(function (v) { return v === "skip" ? "skip" : res; });
  }
  C.quizDialog = quizDialog;

  function settleFlow(i) {
    var st = C.st, F = st.factions[C.viewer], city = C.D.cities[i];
    var se = C.legal().settle.find(function (x) { return x.city === i; });
    if (!se) { C.note(C.why("notAdjacent"), { kind: "warn" }); return; }
    if (F.food < se.food) { C.note(C.why("needFood"), { kind: "warn" }); return; }
    if (F.gold < se.gold) { C.note("엽전이 " + (se.gold - F.gold) + " 모자라요. 개척에는 엽전 " + K.josa(se.gold, "이") + " 들어요.", { kind: "warn" }); return; }
    var Q = K.require("quiz");
    var sq0 = Q.pickForCity(city, { history: C.qhist });
    if (!sq0) { C.act({ type: "settle", city: i }); return; }
    var sq = Q.shuffle(sq0, null);
    var qi = parseInt(String(sq0.id).split("#")[1], 10) || 0;
    quizDialog({
      title: city.name + " 개척", sq: sq, meta: "개척 퀴즈 · 맞히면 엽전 " + se.goldQuiz + "(반값)",
      nextLabel: "개척하기", skip: "퀴즈 안 풀고 엽전 " + K.josa(se.gold, "으로") + " 개척",
      lead: el("p", { class: "a2-hint", text: "식량 " + K.josa(se.food, "과") + " 엽전 " + K.josa(se.gold, "을") + " 써서 이 고을을 우리 땅으로 만들어요. 퀴즈를 맞히면 엽전이 반값이에요." })
    }).then(function (res) {
      if (res == null) return;
      var a = { type: "settle", city: i };
      if (res !== "skip") { a.quiz = { qi: qi, choice: res.orig }; C.qhist = Q.record(C.qhist, sq0.id, res.correct); }
      var r = C.act(a);
      if (r.ok) {
        var ev = r.events.find(function (e) { return e.type === "settled"; });
        // 확인 쪽지 없음(지도가 바뀐 것이 결과) — 화면 읽기 프로그램에만 알림(07 4.5.5)
        C.ui.live(K.josa(city.name, "을") + " 개척했어요. 엽전 −" + (ev ? ev.gold : se.gold) + (ev && ev.quizRight ? " (반값)" : ""));
        K.bus.emit("a2:settled", i);
        openCity(i);
      }
    });
  }

  function conceptSq(qid) {
    var q = C.D.conceptById[qid];
    if (!q) return null;
    var sq = K.require("quiz").fromConcept([q])[0];
    return K.require("quiz").shuffle(sq, null);
  }
  function dailyQuiz() {
    if (!C.myTurn()) { C.note(C.why("notYourTurn"), { kind: "warn" }); return; }
    var F = C.st.factions[C.viewer];
    if (F.dailyQuiz) { C.note(C.why("dailyUsed")); return; }
    var qid = C.E.pickQuiz(C.st, C.viewer, "daily");
    var sq = conceptSq(qid);
    if (!sq) return;
    var reward = "sci";
    var ch = C.ui.choice({ legend: "맞히면 받을 것", value: "sci", options: [{ value: "sci", label: "과학 +3" }, { value: "cult", label: "문화 +3" }], onChange: function (v) { reward = v; } });
    quizDialog({ title: "오늘의 국토 탐구", sq: sq, meta: C.DOMAIN[sq.domain] || "", lead: ch.el }).then(function (res) {
      if (!res || res === "skip") return;
      var r = C.act({ type: "quizAnswer", kind: "daily", qid: qid, choice: res.orig, reward: reward });
      if (r.ok) C.ui.live(res.correct ? (reward === "sci" ? "과학" : "문화") + " +3을 받았어요." : "다음 턴에 또 풀어 봐요.");
    });
  }
  function boostQuiz() {
    if (!C.myTurn()) return Promise.resolve();
    var F = C.st.factions[C.viewer];
    var qid = C.E.pickQuiz(C.st, C.viewer, "boost");
    var sq = conceptSq(qid);
    if (!sq) { C.note("풀 문제가 없어요."); return Promise.resolve(); }
    return quizDialog({ title: C.techName(F.research) + " 연구 앞당기기 퀴즈", sq: sq, meta: (C.DOMAIN[sq.domain] || "") + " · 맞히면 연구 40% 앞당김",
      lead: el("p", { class: "a2-hint", text: C.t("W13." + F.research + ".link", "") }) }).then(function (res) {
      if (!res || res === "skip") return;
      var r = C.act({ type: "quizAnswer", kind: "boost", qid: qid, choice: res.orig });
      if (r.ok) C.ui.live(res.correct ? "연구가 앞당겨졌어요." : "3턴 뒤에 다시 풀 수 있어요.");
    });
  }

  /* ================================================================ 사건 카드 */
  function eventCard(id, choose) {
    if (!id) return Promise.resolve();
    var w = C.t("W14." + id, null);
    if (!w || typeof w !== "object") return Promise.resolve();
    var st = C.st;
    var seasons = (w.season || []).map(function (s) { return I.node(s, 24); });
    var body = el("div", { class: "a2-event" },
      el("p", { class: "a2-event__season" }, seasons, el("span", { text: (w.season || []).map(function (s) { return C.SEASON[s]; }).join("·") + " 사건" })),
      el("p", { class: "a2-event__sit", text: w.situation }),
      el("p", { class: "a2-event__eff" }, el("strong", { text: "효과 " }), el("span", { text: w.effect })),
      el("div", { class: "a2-event__why" }, el("h4", { text: "왜 이런 일이?" }), el("p", { text: w.why })));
    var acts = [];
    if (choose && w.choices && w.choices.length) {
      body.appendChild(el("p", { class: "a2-hint", text: "둘 중 하나를 골라 주세요." }));
      w.choices.forEach(function (c, k) {
        body.appendChild(el("p", { class: "a2-event__opt" }, el("strong", { text: c.label }), el("span", { class: "k-muted", text: " — " + c.effect })));
        acts.push({ label: c.label, kind: k === 0 ? "secondary" : "primary", primary: k === 1, onClick: function () {
          var r = C.act({ type: "eventChoice", choice: k });
          return r.ok ? true : false;
        } });
      });
    } else acts.push({ label: "확인", kind: "primary", primary: true, value: true });
    C.ui.live("사건: " + w.title + ". " + w.situation);
    return C.ui.dialog({ title: w.title, body: body, actions: acts, dismissible: !(choose && w.choices && w.choices.length), role: "alertdialog" }).then(function () {
      if (C.st && C.st.phase === "choice" && C.st.cur === C.viewer && choose) return eventCard(id, true);
    });
  }

  /** 선택지 없는 사건: 띠 알림(쌓임) + [왜 이런 일이?] → 사건 카드(확인만). 일지에도 남는다 */
  function eventBand(id) {
    var w = C.t("W14." + id, null);
    if (!w || typeof w !== "object") return null;
    var season = (w.season || [])[0];
    C.ui.live("사건: " + w.title + ". " + w.effect);
    var t = C.news(w.title + " — " + w.effect, { icon: season || "help", ms: 9000, action: { label: "왜 이런 일이?", onClick: function () { eventCard(id, false); } } });
    if (t && t.el) t.el.classList.add("a2-evband");
    K.bus.emit("a2:event-band", id);
    return t;
  }

  /* ================================================================ 제안 · 지도자 대사 */
  function portrait(f, size) {
    var src = C.img["a2_leader_" + C.fid(f)];
    var box = el("span", { class: "a2-portrait a2-portrait--" + C.fid(f), style: "width:" + size + "px;height:" + size + "px" });
    if (src) box.appendChild(el("img", { src: src, alt: C.fname(f) + "의 " + C.leader(f), width: size, height: size }));
    box.appendChild(el("span", { class: "a2-portrait__seal" }, C.seal(f, Math.max(16, Math.round(size / 4)))));
    return box;
  }
  C.portrait = portrait;
  function dealText(list, f) {
    return (list || []).map(function (it) {
      if (it.k === "gold") return "엽전 " + it.n;
      if (it.k === "gpt") return "10턴 동안 매 턴 엽전 " + it.n;
      if (it.k === "good") return C.goodName(it.g) + " 사용권(10턴)";
      if (it.k === "truce") return "휴전(10턴)";
      if (it.k === "trade") return "통상 조약";
      if (it.k === "ally") return "동맹";
      return it.k;
    });
  }
  C.dealText = dealText;
  /** 제안 내용 줄: 통상 조약·동맹·휴전은 두 세력이 함께 맺는 약속이라 "받는 것/주는 것"이 아니라 "서로 맺는 약속"으로 적음(09 검토 #32) */
  function dealRows(p) {
    var MUT = { trade: 1, ally: 1, truce: 1 };
    var mutual = (p.give || []).concat(p.get || []).filter(function (x) { return MUT[x.k]; });
    var give = (p.give || []).filter(function (x) { return !MUT[x.k]; }), get = (p.get || []).filter(function (x) { return !MUT[x.k]; });
    var dl = el("dl", { class: "k-dl" });
    if (mutual.length) dl.append(el("dt", { text: "서로 맺는 약속" }), el("dd", { text: dealText(mutual).join(", ") }));
    if (give.length || !mutual.length) dl.append(el("dt", { text: "우리가 받는 것" }), el("dd", { text: dealText(give).join(", ") || "없음" }));
    if (get.length || !mutual.length) dl.append(el("dt", { text: "우리가 주는 것" }), el("dd", { text: dealText(get).join(", ") || "없음" }));
    var box = el("div", {}, dl);
    if (mutual.some(function (x) { return x.k === "trade"; })) box.appendChild(el("p", { class: "a2-hint", text: "통상 조약을 맺으면 사이가 가까워지고, 「개항장」 기술이 있으면 서로의 고을로 무역로를 낼 수 있어요." }));
    return box;
  }
  async function proposals() {
    while (C.st && C.myTurn()) {
      var p = C.st.proposals.find(function (x) { return x.to === C.viewer; });
      if (!p) break;
      var kinds = (p.give || []).concat(p.get || []).map(function (x) { return x.k; });
      var line = kinds.indexOf("truce") >= 0 ? "truce_ask" : kinds.indexOf("ally") >= 0 ? "alliance" : "trade_offer";
      var body = el("div", { class: "a2-prop" },
        el("div", { class: "a2-prop__who" }, portrait(p.from, 96),
          el("div", {}, el("p", { class: "a2-prop__name", text: C.fname(p.from) + "의 " + C.leader(p.from) }),
            el("p", { class: "a2-line", text: "“" + C.t("W12." + C.fid(p.from) + ".lines." + line, "") + "”" }))),
        dealRows(p));
      var ok = await C.ui.dialog({ title: "제안이 왔어요", body: body, dismissValue: false,
        actions: [{ label: "거절", kind: "secondary", value: false }, { label: "받아들이기", kind: "primary", value: true, primary: true }] });
      var r = C.act({ type: "respond", pid: p.id, accept: !!ok });
      if (!r.ok) break;
      if (ok) C.ui.live(K.josa(C.fname(p.from), "와") + " 약속을 맺었어요.");
    }
  }
  /** 지도자 대사 한 줄 카드(막지 않음, 4.5초) */
  function leaderLine(f, line, good) {
    var text = C.t("W12." + C.fid(f) + ".lines." + line, "");
    if (!text) return;
    var host = document.getElementById("a2-stage");
    var old = host.querySelector(".a2-lcard");
    if (old) { old.remove(); C.redraw(); }
    var card = el("div", { class: "a2-lcard" + (line === "declare_war" ? " is-war" : ""), role: "status" },
      portrait(f, 56),
      el("div", { class: "a2-lcard__t" }, el("p", { class: "a2-lcard__n", text: C.fname(f) + "의 " + C.leader(f) + (line === "declare_war" ? " · 선전포고" : line === "first_meet" ? " · 첫 만남" : good === true ? " · 수락" : good === false ? " · 거절" : "") }),
        el("p", { class: "a2-line", text: "“" + text + "”" })),
      C.ui.btn({ kind: "icon", icon: "close", label: "닫기", onClick: function () { card.remove(); C.redraw(); } }));
    host.appendChild(card);
    C.ui.live(C.fname(f) + "의 " + C.leader(f) + ": " + text);
    setTimeout(function () { if (card.isConnected) { card.remove(); C.redraw(); } }, 4500);
  }
  async function flushLines() {
    var mine = C.lines.filter(function (l) { return l.to === C.viewer; });
    C.lines = C.lines.filter(function (l) { return l.to !== C.viewer; });
    for (var i = 0; i < mine.length; i++) {
      leaderLine(mine[i].f, mine[i].line);
      if (i < mine.length - 1) await new Promise(function (r) { setTimeout(r, 1600); });
    }
  }

  /* ================================================================ 수입 내역 */
  function incomeDialog() {
    var st = C.st, f = C.viewer, inc = C.E.income(st, f), F = st.factions[f];
    var GR = K.require("eng.ux").incomeGroups(st, f, { all: true });
    var body = el("div", { class: "a2-income" });
    var stock = { food: F.food, gold: F.gold, cult: F.cult };
    C.RES.forEach(function (r) {
      // 자원 판(마우스 올림)과 같은 묶음(eng.ux incomeGroups)을 줄이지 않고 다 — 두 곳 합계·이름이 어긋나던 것(09 검수 #29)
      var G = GR[r[0]] || { plus: [], minus: [] };
      var dl = el("dl", { class: "k-dl" });
      G.plus.concat(G.minus).forEach(function (x) { dl.append(el("dt", { text: C.t("W27.income.g." + x.g, "") || x.g }), el("dd", { class: "k-num", text: C.fmt(x.v) })); });
      body.appendChild(el("section", { class: "k-cs__sec" },
        el("h4", { class: "k-cs__h" }, I.node(r[2], 20), el("span", { text: " " + r[1] + " 매 턴 " + C.fmt(inc.net[r[0]] || 0) + (stock[r[0]] != null ? " · 모아 둔 " + r[1] + " " + Math.floor(stock[r[0]]) : "") })),
        dl));
    });
    var hp = C.E.happiness(st, f);
    var hdl = el("dl", { class: "k-dl" });
    hp.items.forEach(function (x) { hdl.append(el("dt", { text: x.src }), el("dd", { class: "k-num", text: C.fmt(x.v) })); });
    body.appendChild(el("section", { class: "k-cs__sec" }, el("h4", { class: "k-cs__h" }, I.node("morale", 20), el("span", { text: " 민심 " + hp.value + (hp.value < 0 ? " · 모든 자원이 적게 나와요" : hp.value >= 6 ? " · 태평성대(엽전·문화 +10%)" : "") })), hdl));
    body.appendChild(el("p", { class: "a2-hint", text: "생산은 공사 대기열에, 과학은 연구 중인 기술에 바로 들어가요." }));
    C.ui.dialog({ title: "수입 내역", body: body, actions: [{ label: "닫기", kind: "secondary", value: true }] });
  }

  /** 튜토리얼·시험 호환(옛 ui.sheet 모양): snap("peek"|"half"|"full"), current(), isOpen(), _mark() */
  var sheetApi = {
    get el() { return card && card.el; },
    snap: function (n, silent) { snap(n, silent); }, current: function () { return card ? (card.side ? "full" : card.snap) : "peek"; },
    isOpen: function () { return !!(card && card.open); }, cycle: function () { snap(card.snap === "full" ? "peek" : "full"); },
    close: function () { close(); }, _mark: function () { if (card && card.open) layout(); }
  };
  return {
    build: build, close: close, refresh: refresh, openCity: openCity, openUnit: openUnit, combatPreview: combatPreview,
    settleFlow: settleFlow, dailyQuiz: dailyQuiz, boostQuiz: boostQuiz, eventCard: eventCard, eventBand: eventBand, proposals: proposals,
    leaderLine: leaderLine, flushLines: flushLines, incomeDialog: incomeDialog, portrait: portrait, quizDialog: quizDialog,
    cycle: cycle, unitOrder: unitOrder, cityOrder: cityOrder, waitUnit: waitUnit, holdUnit: holdUnit, slotInfo: slotInfo,
    current: function () { return cur; }, sheet: function () { return sheetApi; }, card: function () { return card && card.el; }
  };
});
