/* ui/hud.js — 「문명: 한국」 상단바 · 왼쪽 아래 탭 판 · 오른쪽 지도 도구 · 메뉴 · 시대 전환 (07_ux_plan 4.4.4 · 4.5.1~4.5.3)
 * 소유: B1. 다음 행동 인장 판·할 일 서랍은 ui/nextact.js(a2nextact)가 그리고, 여기서는 build/render를 함께 부른다.
 *
 * 상단바(#a2-hud, W 56px · 칠판 72px): [메뉴] [세력 인장 + 이름] [계절 + "2년 가을 · 턴 7/30"] │ 자원 6칸(아이콘 자원색 · 이름(W≥1500) ·
 *   보유 18/600 · +N 14/500 자원색, 상시) │ 상대 세력 인장 3개(W≥1200, 관계 글자 13px — 누르면 외교 판 그 세력) │ [소식 N] [승리 현황] [설정]
 *   N(<900): 두 줄 — 1줄 [메뉴] 인장 계절·턴 민심 [소식 N] / 2줄 자원 5칸.
 *   자원 칸을 누르거나(탭) 마우스를 올리거나 키보드 초점이 오면 3줄 판(.a2-tip): 합계 +N/턴 · 더하는 묶음 · 빼는 묶음 [내역 전체].
 * 탭 판(#a2-tabs): 기술·무역·외교·공사·문화 5칸. 1줄 이름 17/600(할 일이 있으면 왼쪽 석황 점), 2줄 상태 14px, 진행 4px 막대.
 *   상단에는 행동 버튼을 두지 않는다(DESIGN 7 원칙 1). 턴 종료·되돌리기는 인장 판에.
 *
 * 다른 작업과의 약속(훅):
 *   K.require("a2news").toggle()/count()  (B2 소식함) — 없으면 [소식]은 전황 일지 덮개를 연다
 *   C.hud.setNewsCount(n)  또는 bus "a2:news-count"(n) — B2가 안 읽은 소식 수를 알려 줌
 *   K.require("a2lens").railButton()  (A2) — 있으면 지도 도구 맨 위에 [렌즈]
 *   C.over 이름 tech|trade|diplo|queue|culture 가 탭과 같다. 외교 판은 openOver("diplo", {f}) 로 그 세력을 넘긴다.
 */
K.define("a2hud", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var hud, rail, tabsEl, tip, resEls = {}, tabs = {}, oppBox, newsB, whoEl, whenEl, menuB;
  var newsCount = 0, tipFor = null, tipPinned = false;
  var RES6 = [["food", "식량", "food"], ["prod", "생산", "prod"], ["gold", "엽전", "gold"], ["cult", "문화", "culture"], ["sci", "과학", "science"], ["happy", "민심", "morale"]];
  var PER = { prod: 1, sci: 1 };
  var NARROW = window.matchMedia("(max-width: 599px)");   // N: 생산·과학 둘째 줄 "/턴" → "매 턴"(한 칸에 둘이 겹치지 않게 글 하나만 둠)
  if (NARROW.addEventListener) NARROW.addEventListener("change", function () { try { render(); } catch (e) {} });   // 쌓이지 않고 매 턴 쓰이는 자원: 보유량 대신 "N/턴"
  var GNAME = { tech: "기술", deal: "거래", etc: "기타" };
  var TABS = [["tech", "science", "기술"], ["trade", "gold", "무역"], ["diplo", "peace", "외교"], ["queue", "prod", "공사"], ["culture", "culture", "문화"]];

  /** 자원 아이콘은 그대로 두고, 줄어들 때만 옆에 작은 경고 표(어떤 자원인지 아이콘이 사라지지 않게 — 4.4.4, 08 검토 사소 10) */
  function resIcon(box, icon, neg) {
    box.textContent = "";
    box.appendChild(I.node(icon, 20));
    if (neg) box.appendChild(el("span", { class: "a2-res__warn", "aria-hidden": "true" }, I.node("warn", 12)));
  }
  function NA() { return K.require("a2nextact"); }
  function mod(name) { try { return K.has(name) ? K.require(name) : null; } catch (e) { return null; } }
  function T(path, vars) { return C.t(path, "", vars); }

  /* ================================================================ 만들기 */
  function build() {
    hud = document.getElementById("a2-hud");
    rail = document.getElementById("a2-rail");
    tabsEl = document.getElementById("a2-tabs");
    var ui = C.ui;

    /* ---- 상단바 ---- */
    hud.textContent = "";
    menuB = ui.btn({ kind: "icon", icon: "menu", label: "메뉴", class: "a2-hud__menu", onClick: openMenu });
    menuB.appendChild(el("span", { class: "a2-hud__btxt", "aria-hidden": "true", text: menuB.getAttribute("aria-label") || "" }));   // 아이콘 아래 보이는 이름(09 검수 #56)
    whoEl = el("div", { class: "a2-hud__who" });
    whenEl = el("div", { class: "a2-hud__when" });
    var res = el("div", { class: "a2-hud__res", role: "group", "aria-label": "자원" });
    RES6.forEach(function (r) {
      var v = el("span", { class: "a2-res__v k-num" });
      var d = el("span", { class: "a2-res__d k-num" });
      var ic = el("span", { class: "a2-res__ic" }, I.node(r[2], 20));
      // 이름(.a2-res__l): 넓은 화면은 숫자 아래 둘째 줄, 좁은 화면은 민심만(단위 대신). 생산·과학의 "/턴"은 좁은 화면(N) 둘째 줄에서 "매 턴"(09 검수 #15·#21)
      var b = el("button", { type: "button", class: "a2-res a2-res--" + r[0] + (PER[r[0]] ? " is-per" : ""), "data-res": r[0], "aria-expanded": "false", "aria-controls": "a2-restip" },
        ic, el("span", { class: "a2-res__l", text: r[1] }), v, d);
      b.addEventListener("mouseenter", function () { if (!tipPinned) openTip(r[0], false); });
      b.addEventListener("mouseleave", function () { if (!tipPinned) setTimeout(function () { if (!tipPinned && tip && !tip.matches(":hover")) closeTip(); }, 80); });
      b.addEventListener("focus", function () { if (!tipPinned && b.matches(":focus-visible")) openTip(r[0], false); });
      b.addEventListener("blur", function () { if (!tipPinned) setTimeout(function () { if (!tipPinned && tip && !tip.contains(document.activeElement)) closeTip(); }, 0); });
      b.addEventListener("click", function () {
        if (!C.st) return;
        if (tipFor === r[0] && tipPinned) closeTip(); else openTip(r[0], true);
      });
      resEls[r[0]] = { b: b, v: v, d: d, ic: ic };
      res.appendChild(b);
    });
    oppBox = el("div", { class: "a2-hud__opp", role: "group", "aria-label": "다른 세력" });
    newsB = el("button", { type: "button", id: "a2-news-btn", class: "a2-hud__news" });
    newsB.addEventListener("click", function () {
      var N = mod("a2news");
      if (N && N.toggle) N.toggle(); else if (C.st) C.openOver("log");
    });
    var vic = ui.btn({ kind: "quiet", icon: "score", label: "승리 현황", class: "a2-hud__vic", onClick: function () { C.openOver("victory"); } });
    var set = ui.btn({ kind: "icon", icon: "settings", label: "설정", class: "a2-hud__set", onClick: function () { K.require("a2setup").settingsDialog(); } });
    set.appendChild(el("span", { class: "a2-hud__btxt", "aria-hidden": "true", text: set.getAttribute("aria-label") || "" }));
    hud.append(menuB, whoEl, whenEl, res, oppBox, el("div", { class: "a2-hud__right" }, newsB, vic, set));

    tip = document.getElementById("a2-restip");
    if (!tip) { tip = el("div", { id: "a2-restip", class: "a2-tip", hidden: "" }); document.getElementById("a2").appendChild(tip); }
    tip.setAttribute("role", "group");
    tip.addEventListener("mouseleave", function () { if (!tipPinned) closeTip(); });
    document.addEventListener("pointerdown", function (e) {
      if (!tipFor) return;
      if (tip.contains(e.target) || (resEls[tipFor] && resEls[tipFor].b.contains(e.target))) return;
      closeTip();
    }, true);

    /* ---- 탭 판 ---- */
    if (tabsEl) {
      tabsEl.textContent = "";
      TABS.forEach(function (t) {
        var name = el("span", { class: "a2-tab__name" }, el("span", { class: "a2-tab__dot", "aria-hidden": "true" }), el("span", { text: t[2] }));
        var sub = el("span", { class: "a2-tab__sub" });
        var bar = el("span", { class: "a2-tab__bar", "aria-hidden": "true" });
        var b = el("button", { type: "button", class: "a2-tab", "data-tab": t[0], "data-over": t[0], "aria-pressed": "false" },
          el("span", { class: "a2-tab__ic" }, I.node(t[1], 24)), el("span", { class: "a2-tab__txt" }, name, sub), bar);
        b.addEventListener("click", function () { if (C.st) C.openOver(t[0]); });
        tabs[t[0]] = { b: b, sub: sub, bar: bar };
        tabsEl.appendChild(b);
      });
    }

    /* ---- 오른쪽 지도 도구 ---- */
    rail.textContent = "";
    var allBtn = ui.btn({ kind: "icon", icon: "zoom-out", label: "전국 보기", onClick: function () {
      var v = C.MV.getView();
      if (v.zoom > 0.15) { C.MV.setCameraPreset("all", 500); ui.setPressed(allBtn, true); }
      else { C.MV.setCameraPreset("home", 500); ui.setPressed(allBtn, false); }
    } });
    allBtn.setAttribute("aria-pressed", "false");
    var LZ = mod("a2lens");
    if (LZ && LZ.railButton) { try { var lb = LZ.railButton(); if (lb) rail.appendChild(lb); } catch (e) { console.warn("[a2hud] 렌즈 버튼", e); } }
    rail.append(
      allBtn,
      ui.btn({ kind: "icon", icon: "locate", label: "내 도읍으로", onClick: function () { if (!C.st) return; ui.setPressed(allBtn, false); C.MV.focus(C.st.factions[C.viewer].capital, { zoom: 0.68, ms: 500 }); } }),
      ui.btn({ kind: "icon", icon: "knowledge", label: "오늘의 국토 탐구", class: "a2-rail__daily", onClick: function () { K.require("a2sheets").dailyQuiz(); } })
    );
    rail._all = allBtn;
    // 지도 도구 이름(09 검수 #56): [렌즈]처럼 아이콘 아래 짧은 글(두 글자, 48px 칸 그대로). 전체 이름은 aria-label·title
    Array.prototype.forEach.call(rail.querySelectorAll(":scope > .k-btn--icon"), function (b, i) {
      var key = ["all", "home", "daily"][i];
      if (!key) return;
      b.classList.add("a2-rail__b");
      b.title = b.getAttribute("aria-label") || "";
      b.appendChild(el("span", { class: "a2-rail__lbl", "aria-hidden": "true", text: C.t("WD.rail." + key, "") }));
    });

    NA().build();
    attachKeys();
    K.bus.on("a2:news-count", function (n) { setNewsCount(n); });
  }

  /* ================================================================ 자원 3줄 판(마우스 올림·초점·탭 모두) */
  function gName(g, it) {
    if (g === "happy" && it && it.src) return it.src;
    return T("W27.income.g." + g) || GNAME[g] || g;
  }
  function groupText(list) {
    return list.map(function (it) { return gName(it.g, it) + " " + C.fmt(it.v); }).join(" · ");
  }
  function openTip(k, pinned) {
    if (!C.st || !tip) return;
    var st = C.st, f = C.viewer, F = st.factions[f];
    var G = C.E.incomeGroups(st, f)[k];
    if (!G) return;
    tipFor = k;
    tipPinned = !!pinned;
    var name = RES6.filter(function (r) { return r[0] === k; })[0][1];
    tip.textContent = "";
    var head;
    if (k === "happy") head = name + " " + C.E.happiness(st, f).value;   // 민심은 한 턴 수입이 아니라 지금 값 — 상단바·수입 내역과 같게 "+" 없이
    else if (PER[k]) head = name + " " + C.fmt(G.total) + "/턴";
    else head = T("W27.income.head", { res: name, total: Math.floor(F[k]), net: C.fmt(G.total) }) || (name + " " + Math.floor(F[k]) + "  " + C.fmt(G.total) + "/턴");
    tip.append(el("p", { class: "a2-tip__h a2-tip--" + k }, I.node(RES6.filter(function (r) { return r[0] === k; })[0][2], 20), el("span", { text: head })));
    if (G.plus && G.plus.length) tip.appendChild(el("p", { class: "a2-tip__l a2-tip__plus", text: groupText(G.plus) }));
    var last = el("div", { class: "a2-tip__row" });
    last.appendChild(el("p", { class: "a2-tip__l a2-tip__minus", text: G.minus && G.minus.length ? groupText(G.minus) : "" }));
    last.appendChild(C.ui.btn({ kind: "quiet", label: T("W27.income.all") || "내역 전체", class: "a2-tip__all", onClick: function () { closeTip(); K.require("a2sheets").incomeDialog(); } }));
    tip.appendChild(last);
    tip.setAttribute("aria-label", name + " 내역");
    Object.keys(resEls).forEach(function (r) { resEls[r].b.setAttribute("aria-expanded", String(r === k)); });
    tip.hidden = false;
    // 자리: 그 자원 칸 바로 아래(상단바 아랫선에 붙음), 화면 안으로
    var rb = resEls[k].b.getBoundingClientRect(), vw = window.innerWidth;
    var w = tip.offsetWidth;
    var left = Math.max(0, Math.min(vw - w, rb.left - 8));
    tip.style.left = left + "px";
    tip.classList.toggle("is-pinned", tipPinned);
  }
  function closeTip() {
    if (!tip) return;
    tipFor = null; tipPinned = false;
    tip.hidden = true;
    tip.textContent = "";
    Object.keys(resEls).forEach(function (r) { resEls[r].b.setAttribute("aria-expanded", "false"); });
  }

  /* ================================================================ 그리기 */
  function turnsTo(left, per) { if (per <= 0) return "—"; return Math.max(1, Math.ceil(left / per)) + "턴"; }

  function render() {
    var st = C.st;
    if (!st || !hud) return;
    var f = C.viewer, F = st.factions[f];
    var inc = C.E.income(st, f), net = inc.net || {};
    // 누구 · 언제
    whoEl.textContent = "";
    whoEl.append(C.seal(f, 28, C.fname(f) + " 세력"), el("span", { class: "a2-hud__fac", text: C.who(f) }));
    whenEl.textContent = "";
    var leftN = st.limits.turns - st.turn + 1;
    whenEl.append(el("span", { class: "a2-hud__season" }, I.node(C.season(st.turn), 20)),
      el("span", { class: "a2-hud__date", text: C.when() }),
      el("span", { class: "a2-hud__sep", "aria-hidden": "true", text: "·" }),
      el("span", { class: "a2-hud__turn k-num" }, el("span", { class: "a2-hud__tw", text: "턴" }), el("span", { text: C.turnText ? C.turnText(st) : st.turn + "/" + st.limits.turns })));
    if (leftN <= 3 && leftN > 0) whenEl.appendChild(el("span", { class: "a2-hud__left", text: T("W24.time.left", { n: leftN }) || "남은 계절 " + leftN }));
    whenEl.setAttribute("aria-label", C.when() + ", 턴 " + (C.turnText ? C.turnText(st) : st.turn + "/" + st.limits.turns) + ", " + F.era + "시대");
    // 자원: 보유 + "+N" 상시(DESIGN v0.5 7.3)
    var vals = { food: F.food, gold: F.gold, cult: F.cult };
    RES6.forEach(function (r) {
      var k = r[0], e = resEls[k];
      var n, d, aria;
      if (k === "happy") {
        n = C.E.happiness(st, f).value;
        e.v.textContent = String(n);
        e.d.textContent = "";
        e.b.classList.toggle("is-neg", n < 0);
        e.b.classList.toggle("is-gold", n >= 6);
        resIcon(e.ic, "morale", n < 0);
        aria = "민심 " + n + (n < 0 ? ", 낮아서 모든 자원이 적게 나와요" : n >= 6 ? ", 태평성대" : "");
      } else if (PER[k]) {
        n = net[k] || 0;
        e.v.textContent = String(n);
        e.d.textContent = NARROW.matches ? (C.t("WD.res.per", "") || "/턴") : "/턴";
        e.b.classList.toggle("is-neg", n < 0);
        aria = r[1] + " 매 턴 " + n;
      } else {
        n = Math.floor(vals[k]);
        d = net[k] || 0;
        e.v.textContent = String(n);
        e.d.textContent = C.fmt(d);
        e.b.classList.toggle("is-neg", d < 0);
        resIcon(e.ic, r[2], d < 0);
        aria = r[1] + " " + n + ", 매 턴 " + C.fmt(d);
      }
      e.b.setAttribute("aria-label", aria + ". 눌러서 내역 보기");
    });
    if (tipFor) openTip(tipFor, tipPinned);
    // 상대 세력 인장
    oppBox.textContent = "";
    st.factions.forEach(function (O, o) {
      if (o === f || !O.alive) return;
      var ds = C.E.diploStatus(st, f, o);
      var sname = C.STNAME[ds.st] || "";
      var b = el("button", { type: "button", class: "a2-opp is-" + ds.st, "data-f": String(o), "aria-label": C.fname(o) + " · " + sname + " — 외교 보기" },
        el("span", { class: "a2-opp__top" }, C.seal(o, 20), el("span", { class: "a2-opp__n", text: C.fname(o) })), el("span", { class: "a2-opp__st", text: sname }));   // 세력 이름 함께(09 검수 #73)
      b.addEventListener("click", function () { C.openOver("diplo", { f: o }); });
      oppBox.appendChild(b);
    });
    // 소식
    var N = mod("a2news");
    if (N && N.count) { try { newsCount = N.count() || 0; } catch (e) {} }
    renderNews();
    // 탭 판
    renderTabs(st, f, F, net);
    // 오늘의 탐구
    var dq = rail.querySelector(".a2-rail__daily");
    if (dq) { dq.classList.toggle("is-done", !!F.dailyQuiz); dq.setAttribute("aria-label", F.dailyQuiz ? "오늘의 국토 탐구(이번 턴 함)" : "오늘의 국토 탐구"); }
    NA().render();
  }
  function renderNews() {
    if (!newsB) return;
    newsB.textContent = "";
    newsB.append(I.node("notebook", 20), el("span", { text: T("W23.box.btn_zero") || "소식" }));
    if (newsCount > 0) newsB.appendChild(el("span", { class: "a2-hud__newsn k-num", text: String(newsCount) }));
    newsB.setAttribute("aria-label", newsCount > 0 ? T("W23.box.btn", { n: newsCount }) : (T("W23.box.btn_zero") || "소식"));
    newsB.classList.toggle("has-new", newsCount > 0);
  }
  function setNewsCount(n) { newsCount = Math.max(0, n | 0); renderNews(); }

  function renderTabs(st, f, F, net) {
    if (!tabsEl) return;
    var must = {}, soft = {};
    if (C.myTurn()) {
      var m = NA().model();
      if (m.mode === "mine") { m.must.forEach(function (r) { must[r.kind] = r.n; }); m.soft.forEach(function (r) { soft[r.kind] = r.n; }); }
    }
    function set(k, text, frac, todo, alts) {
      var t = tabs[k];
      // 칸 폭(1366 약 124px)에 안 들어가면 이름만 → 턴만(08 검토 M1·M7: 탭 둘째 줄 잘림)
      if (NA().fit) NA().fit(t.sub, text, alts || null); else t.sub.textContent = text;
      t.b.classList.toggle("has-todo", !!todo);
      t.bar.style.transform = "scaleX(" + (frac == null ? 0 : Math.max(0, Math.min(1, frac))) + ")";
      t.bar.hidden = frac == null;
      t.b.setAttribute("aria-pressed", String(C.over === k));
      t.b.setAttribute("aria-label", t.b.querySelector(".a2-tab__name").textContent + " · " + text + (todo ? " · 할 일 있음" : ""));
    }
    // 기술
    if (F.research) {
      var tt = C.E.techTree(st, f).filter(function (t) { return t.id === F.research; })[0];
      var tn = K.require("eng.ux").techTurns(st, f, F.research), tturn = tn == null ? "—" : tn + "턴";   // 인장·기술 판과 같은 계산(#33)
      set("tech", C.techName(F.research) + " " + tturn, tt.prog / Math.max(1, tt.cost), false, [C.techName(F.research), tturn]);
    } else set("tech", T("W22.label.research"), null, must.research);
    // 무역
    var cap = C.E.routeCapacity(st, f), mine = st.routes.filter(function (r) { return r.f === f && !r.off; });
    var rg = 0;
    mine.forEach(function (r) { try { rg += (C.E.routeValue(st, r).gold || 0); } catch (e) {} });
    // 무역로 수 · 엽전 +N/턴 — 단위 없이 "+9"만 있던 것(09 검수 #56). 칸이 좁으면 "엽전 +9" → "+9" → 무역로 수만
    var gName = RES6[2][1];
    set("trade", mine.length + "/" + cap + (rg ? " · " + gName + " " + C.fmt(rg) : ""), null, must.merchant, rg ? [mine.length + "/" + cap + " · " + C.fmt(rg), mine.length + "/" + cap] : [mine.length + "/" + cap]);
    // 외교
    var props = st.proposals.filter(function (p) { return p.to === f; }).length;
    var cnt = {};
    st.factions.forEach(function (O, o) { if (o === f || !O.alive) return; var s = C.E.diploStatus(st, f, o).st; cnt[s] = (cnt[s] || 0) + 1; });
    var order = ["war", "ally", "trade", "truce", "peace", "none"], parts = [];
    if (props) parts.push("제안 " + props);
    order.forEach(function (s) { if (cnt[s] && parts.length < 2) parts.push(C.STNAME[s] + " " + cnt[s]); });
    set("diplo", parts.join(" · ") || "관계 보기", null, must.proposal, parts.length > 1 ? [parts[0]] : null);
    // 공사
    var q = F.queue[0];
    if (q) { var qturn = turnsTo(q.cost - q.prog, net.prod || 0); set("queue", C.itemName(q) + " " + qturn, q.prog / Math.max(1, q.cost), false, [C.itemName(q), qturn]); }
    else set("queue", "대기열 비어 있음", null, must.queue);
    // 문화(정책·유산)
    var slots = 0;
    try { slots = C.legal().policySlots || 0; } catch (e) { slots = 0; }
    var empty = Math.max(0, slots - F.policies.length);
    set("culture", empty ? "빈 정책 칸 " + empty : "문화 " + Math.floor(F.cult), null, soft.policy);
  }

  /* ================================================================ 턴 시작·AI·키 */
  /** 턴 시작: 숫자는 바로 바뀌고 +N은 늘 보이므로(v0.5) 화면 읽기에만 알린다 */
  function flashIncome(inc) {
    if (!inc) return;
    var parts = C.RES.map(function (r) { return r[1] + " " + C.fmt(inc[r[0]] || 0); });
    C.ui.live("수입 " + parts.join(", "));
  }
  function aiProgress(f, p) { NA().progress(f, p); }
  /** E 키 = 다음 행동(인장 판 누르기). 이름은 a2_main.js 호환 */
  function pressSeal() { NA().press(); }
  function endNow() { NA().endNow(); }
  function toggleDrawer(on) { NA().toggleDrawer(on); }

  function attachKeys() {
    // Shift+E(바로 턴 마치기) · T(할 일 서랍) · Esc(서랍·자원 판 먼저 닫기). a2_main.js의 E/Esc 처리보다 먼저(capture) 받는다.
    document.addEventListener("keydown", function (e) {
      if (C.screen !== "game" || !C.st || document.querySelector(".k-scrim")) return;
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "Escape") {
        if (NA().isDrawerOpen()) { NA().closeDrawer(); e.preventDefault(); e.stopPropagation(); return; }
        if (tipFor) { var k = tipFor; closeTip(); if (resEls[k]) resEls[k].b.focus(); e.preventDefault(); e.stopPropagation(); return; }
        return;
      }
      if ((e.key === "E" || e.key === "e") && e.shiftKey) {
        e.preventDefault(); e.stopPropagation();
        if (C.myTurn()) endNow();
        return;
      }
      if ((e.key === "t" || e.key === "T") && !e.shiftKey) {
        if (!C.myTurn()) return;
        e.preventDefault(); e.stopPropagation();
        toggleDrawer();
      }
    }, true);
  }

  /* ================================================================ 메뉴 */
  function openMenu() {
    if (!C.st) return;
    var ui = C.ui;
    var p = ui.dialog({
      title: "메뉴",
      body: function () {
        var box = el("div", { class: "a2-menu" });
        // 되돌리기 한 줄(F1): 가능/불가와 이유. 온라인 방에서는 숨김
        var U = null, us = null;
        try { U = K.require("a2undo"); us = U && U.state ? U.state() : null; } catch (e) { U = null; }
        if (U && us && !us.hidden && C.kind !== "online") {
          var uT = function (k, d, v) { return C.t("W22.undo." + k, d, v); };
          var ub = ui.btn({ kind: "secondary", icon: "back", class: "a2-menu__b a2-menu__undo",
            label: us.can ? (us.label ? uT("last", "{action} 되돌리기", { action: us.label }) : uT("btn", "되돌리기")) : uT("btn", "되돌리기"),
            disabled: !us.can, onClick: function () { p.close(); setTimeout(function () { U.undo(); }, 170); } });
          box.appendChild(ub);
          if (!us.can && us.why) box.appendChild(el("p", { class: "a2-hint a2-menu__why", text: us.why }));
        }
        [
          ["score", "승리 현황", function () { C.openOver("victory"); }],
          ["notebook", C.t("W23.log.title", "활동 일지"), function () { C.openOver("log"); }],
          ["culture", "정책과 유산", function () { C.openOver("culture"); }],
          ["help", "도움말", function () { K.require("a2setup").helpDialog(); }],
          // 교사 [마무리](G1 endAt): 이번 계절이 끝나면 점수로 마무리(B2 · 배우기 판·온라인 손님 제외)
          C.kind !== "tutorial" && !(C.ses && C.ses.role !== "host") && !(C.st && C.st.endAt) ? ["score", C.t("W24.time.finish", "마무리"), function () { K.require("a2result").finishAsk(); }] : null,
          ["settings", "설정", function () { K.require("a2setup").settingsDialog(); }],
          ["back", C.kind === "online" ? "방에서 나가기" : "저장하고 타이틀로", function () { C.save(); C.quitToTitle(); }]
        ].filter(Boolean).forEach(function (m) {
          box.appendChild(ui.btn({ kind: "secondary", icon: m[0], label: m[1], class: "a2-menu__b", onClick: function () { p.close(); setTimeout(m[2], 170); } }));
        });
        return box;
      }
    });
  }

  /* ---------------- 시대 전환(전체 화면 그림 1.5초, 탭하면 건너뜀) ---------------- */
  function eraTransition(era) {
    return new Promise(function (resolve) {
      var img = C.img.a2_era_pan;
      var rm = K.reducedMotion();
      var lay = el("div", { class: "a2-era", role: "dialog", "aria-modal": "true", "aria-label": era + "시대 " + C.t("W18." + era + ".name", "") });
      var view = el("div", { class: "a2-era__view" });
      var pic = img ? el("img", { class: "a2-era__img", src: img, alt: "" }) : el("div", { class: "a2-era__img" });
      view.appendChild(pic);
      var txt = el("div", { class: "a2-era__txt" },
        // 제목 위 작은 라벨(eyebrow)을 두지 않는다(DESIGN 14장) — 시대 번호는 제목 줄 안의 번호 칸으로
        el("h1", { class: "a2-era__t" }, el("span", { class: "a2-era__no k-num", text: era + "시대" }), el("span", { text: C.t("W18." + era + ".name", era + "시대") })),
        el("p", { class: "a2-era__p", text: C.t("W18." + era + ".text", "") }),
        el("p", { class: "a2-era__p k-muted", text: "모든 부대의 공격·방어가 강해졌어요." }));
      lay.append(view, txt);
      document.body.appendChild(lay);
      var done = false;
      function finish() {
        if (done) return; done = true;
        lay.classList.add("is-leaving");
        setTimeout(function () { lay.remove(); resolve(); }, 160);
      }
      function place(seg, ms) {
        var vw = view.clientWidth, vh = view.clientHeight;
        var ar = pic.naturalWidth && pic.naturalHeight ? pic.naturalWidth / pic.naturalHeight : 21 / 9;
        var iw = vh * ar;
        if (iw < vw * 1.5) iw = vw * 1.5;
        var ih = iw / ar;
        pic.style.width = iw + "px";
        pic.style.height = ih + "px";
        var max = Math.max(0, iw - vw);
        var dy = Math.min(0, (vh - ih) * 0.42);
        pic.style.transition = ms ? "transform " + ms + "ms cubic-bezier(0.45,0,0.25,1)" : "none";
        pic.style.transform = "translate(" + (-max * seg / 3) + "px," + dy + "px)";
      }
      function go() {
        place(Math.max(0, era - 2), 0);
        void pic.offsetWidth;
        if (rm) { place(era - 1, 0); }
        else requestAnimationFrame(function () { place(era - 1, 1500); });
      }
      if (pic.complete !== false) go(); else pic.addEventListener("load", go, { once: true });
      if (rm) {
        var b = C.ui.btn({ kind: "primary", label: "계속", onClick: finish });
        txt.appendChild(b);
        setTimeout(function () { b.focus(); }, 30);
      } else {
        lay.addEventListener("click", finish);
        setTimeout(finish, 2600);
      }
      lay.addEventListener("keydown", function (e) { if (e.key === "Escape" || e.key === "Enter" || e.key === " ") { e.preventDefault(); finish(); } });
      lay.tabIndex = -1;
      setTimeout(function () { if (!rm) lay.focus(); }, 20);
      C.ui.live(era + "시대가 열렸어요. " + C.t("W18." + era + ".name", ""));
    });
  }

  return { build: build, render: render, flashIncome: flashIncome, aiProgress: aiProgress, pressSeal: pressSeal, endNow: endNow,
    toggleDrawer: toggleDrawer, todoDialog: function () { toggleDrawer(true); }, setNewsCount: setNewsCount,
    setUndo: function () { NA().renderUndo(); }, closeTip: closeTip, eraTransition: eraTransition, openMenu: openMenu };
});
