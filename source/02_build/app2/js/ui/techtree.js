/* ui/techtree.js — 기술표(24개, 시대 4열) + 문화(정책·유산·축제) 전체 덮개 (07_ux_plan 4.8.2 · 4.8.5, C2)
 *   기술: 맨 위 띠(추천 2장 또는 고른 기술의 상세) · 시대 열 안 순서 = 연구 중 → 연구 가능(추천 먼저) → 잠김 → 마친 것(접힘)
 *         카드 ≤ 112px(이름·진행·효과 1~2줄·걸리는 턴) · 잠긴 카드는 [여기까지 연구 예약](researchGoal) · 고른 기술의 선행 길은 석황 2px 선
 *         연구를 고르면 덮개가 저절로 닫힘(클릭 3). 문화는 독립 탭(`C.openOver("culture")`) — 이 안에 탭 바꾸기 없음.
 *   기술마다 효과 한 줄 + "국토 연결" 한 줄(W13)은 카드를 고르면 위 상세 띠에 나온다.
 */
K.define("a2tech", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  // 기술 분야별 아이콘(국토 단원 지도 레이어 아이콘과 같은 그림 — 기술이 국토의 어느 면과 이어지는지)
  var DOM_ICON = { land: "layer-terrain", trans: "layer-transport", loc: "layer-region", ind: "layer-industry", pop: "layer-pop", climate: "layer-climate" };
  // 기술마다 뜻에 맞는 그림(09 검수 #22: 시장에 공장, 뱃길·농사에 산, 공항에 기찻길이 붙던 것). 분야 아이콘은 자세히 보기의 "국토 연결" 줄에만
  var TECH_ICON = { 1: "food", 2: "u-cavalry", 3: "beacon", 4: "f-market", 5: "f-castle", 6: "u-navy", 7: "f-port", 8: "layer-transport",
    9: "f-mine", 10: "f-school", 11: "ferry", 12: "u-merchant", 13: "road", 14: "prod", 15: "layer-industry", 16: "layer-river",
    17: "container", 18: "science", 19: "goods-tech", 20: "train", 21: "plane", 22: "f-complex", 23: "culture", 24: "win-science" };
  function techIcon(t) { return TECH_ICON[t.id] || DOM_ICON[t.domain] || "science"; }
  var RES_KEY = [["엽전", "gold", "gold"], ["식량", "food", "food"], ["생산", "prod", "prod"], ["문화", "culture", "cult"], ["과학", "science", "sci"]];
  var S = { sel: null, other: false, wonderOther: false, doneOpen: {} };

  function host() { return document.getElementById("a2-over"); }
  /** 효과 글에 나오는 자원 이름 → 그 자원 아이콘(자원색). 없으면 분야 아이콘 */
  function effIcon(text, dom, t) {
    for (var i = 0; i < RES_KEY.length; i++) if ((text || "").indexOf(RES_KEY[i][0]) >= 0) return { icon: RES_KEY[i][1], res: RES_KEY[i][2] };
    return { icon: t ? techIcon(t) : DOM_ICON[dom] || "science", res: null };
  }
  function whyText(w, effect) {
    if (w.code === "settleUp" && /개척/.test(effect || "")) return "";   // 효과 글이 이미 말함
    return C.t("W27.why." + w.code, "", { n: w.n, city: w.city != null ? C.cname(w.city) : "" });
  }
  function lockWhy(t) {
    var F = C.st.factions[C.viewer];
    var pre = (t.pre || []).filter(function (p) { return !F.techs[p]; });
    if (pre.length) return "필요: " + pre.map(C.techName).join(", ");
    if (t.why === "era") return "필요: " + t.era + "시대";
    if (t.why === "policies") return "필요: 정책 2개";
    return C.why(t.why);
  }
  /** 걸리는 턴(매 턴 과학 기준). boost = 퀴즈를 맞힌 경우 */
  // 인장 판 추천·탭 판과 같은 계산(eng.ux techTurns — 쌓아 둔 과학 포함, 09 검수 #33)
  function turnsOf(t, F, sci, boost) {
    if (t.state === "done" || sci <= 0) return null;
    return K.require("eng.ux").techTurns(C.st, C.viewer, t.id, { boost: boost, sci: sci });
  }
  function chain(tree, id) {
    var by = {}; tree.forEach(function (t) { by[t.id] = t; });
    var F = C.st.factions[C.viewer], set = {}, edges = [];
    (function walk(x) {
      (by[x].pre || []).forEach(function (p) {
        if (F.techs[p]) return;
        edges.push([p, x]);
        if (!set[p]) { set[p] = 1; walk(p); }
      });
    })(id);
    return { ids: set, edges: edges };
  }

  function renderOver(name, head, body, arg) {
    var h = host();
    var first = h && !/\ba2-over--full\b/.test(h.className);
    if (h) h.classList.add("a2-over--full");
    if (name === "culture") return renderCulture(head, body, first);
    var st = C.st, f = C.viewer, F = st.factions[f];
    var my = C.myTurn();
    var tree = C.E.techTree(st, f);
    var sci = C.E.income(st, f).net.sci || 0;
    var legal = C.legal();
    var cur = tree.filter(function (t) { return t.state === "doing"; })[0] || null;
    var curTurns = cur ? turnsOf(cur, F, sci, false) : null;
    head.append(el("h2", { text: "기술" }),
      el("p", { class: "a2-over__sub" }, I.node("science", 20),
        el("span", { class: "k-num", text: " 매 턴 과학 " + sci + (F.sciBank ? " · 모아 둔 과학 " + F.sciBank : "") + " · 지금 연구: " + (cur ? C.techName(cur.id) + (curTurns ? " " + curTurns + "턴" : "") : "없음") + " · " + F.era + "시대" + (F.era < 4 ? " (마친 기술 " + tree.filter(function (t) { return t.era === F.era && t.state === "done"; }).length + "/" + C.E.rules.ERA_NEED + "이면 다음 시대)" : "") })));

    var recs = C.E.suggest(st, f, "tech", 3);
    var recIds = {}; recs.forEach(function (r) { recIds[r.id] = r; });
    var plan = F.rplan || [];
    var byId = {}; tree.forEach(function (t) { byId[t.id] = t; });
    if (S.sel != null && (!byId[S.sel] || byId[S.sel].state === "done")) S.sel = null;

    var strip = el("div", { class: "a2-tt-strip", role: "region", "aria-label": "추천 연구" });
    var tcards = {};
    if (S.sel != null) strip.appendChild(detail(byId[S.sel], { F: F, sci: sci, my: my, legal: legal, cur: cur, plan: plan, tree: tree, rec: recIds[S.sel] }));
    else strip.appendChild(recStrip(tree, recs, cur, { F: F, sci: sci, my: my, legal: legal, curTurns: curTurns }));
    body.appendChild(strip);

    var wrap = el("div", { class: "a2-tt-tree" });
    var cols = el("div", { class: "a2-tt-cols" });
    wrap.appendChild(cols);
      var path = S.sel != null ? chain(tree, S.sel) : { ids: {}, edges: [] };
    [1, 2, 3, 4].forEach(function (era) {
      var list = tree.filter(function (t) { return t.era === era; });
      var done = list.filter(function (t) { return t.state === "done"; });
      var col = el("section", { class: "a2-tt-era" + (era === F.era ? " is-now" : ""), "aria-label": era + "시대" },
        el("h3", { class: "a2-tt-era__h" }, el("span", { text: era + "시대 · " + C.t("W18." + era + ".name", "") }), el("span", { class: "a2-tt-era__n k-num", text: done.length + "/6" })));
      var order = { doing: 0, open: 1, locked: 2 };
      list.filter(function (t) { return t.state !== "done"; }).sort(function (a, b) {
        return order[a.state] - order[b.state] || (recIds[a.id] ? 0 : 1) - (recIds[b.id] ? 0 : 1) || a.id - b.id;
      }).forEach(function (t) {
        var c = techCard(t, { F: F, sci: sci, rec: recIds[t.id], plan: plan, inPath: !!path.ids[t.id] });
        tcards[t.id] = c;
        col.appendChild(c);
      });
      if (done.length) {
        var d = el("details", { class: "a2-tt-done" }, el("summary", { text: "마친 기술 " + done.length }),
          el("ul", {}, done.map(function (t) { var w = C.t("W13." + t.id, {}); return el("li", {}, I.node("check", 20), el("span", { text: w.name || C.techName(t.id) })); })));
        if (S.doneOpen[era]) d.open = true;
        d.addEventListener("toggle", function () { S.doneOpen[era] = d.open; });
        col.appendChild(d);
      }
      cols.appendChild(col);
    });
    body.appendChild(wrap);
    if (S.sel != null) drawPath(wrap, tcards, path, S.sel);
    if (first && my && !F.research) {
      var pb = strip.querySelector(".a2-tt-rec .k-btn--primary, .a2-tt-rec .k-btn");
      if (pb) setTimeout(function () { try { pb.focus({ preventScroll: true }); } catch (e) {} }, 60);
    }
  }

  /* ------------------------------------------------ 위 띠: 추천 */
  function recStrip(tree, recs, cur, X) {
    var cards = [];
    if (cur) cards.push({ kind: "doing", t: cur });
    recs.forEach(function (r) { if (!cur || r.id !== cur.id) cards.push({ kind: "rec", t: tree.filter(function (x) { return x.id === r.id; })[0], rec: r }); });
    cards = cards.slice(0, 2);
    var box = el("div", { class: "a2-tt-recs" });
    if (!cards.length) { box.appendChild(el("p", { class: "a2-pn-empty", text: "지금 연구할 수 있는 기술이 없어요. 정책이나 시대 조건을 살펴봐요." })); return box; }
    cards.forEach(function (c, i) {
      var t = c.t, w = C.t("W13." + t.id, {});
      var turns = turnsOf(t, X.F, X.sci, false), turnsQ = turnsOf(t, X.F, X.sci, true);
      var why = (c.rec ? c.rec.why : []).filter(function (x) { return x.code !== "soon" && x.code !== "boost"; }).map(function (x) { return whyText(x, w.effect); }).filter(Boolean);
      var tx = (w.effect || "") + (why.length ? " " + why.join(". ") : "");
      var el1 = el("div", { class: "a2-tt-rec a2-rec" + (c.kind === "doing" ? " is-doing" : ""), "data-rec": String(t.id) },
        el("div", { class: "a2-tt-rec__m" },
          el("p", { class: "a2-tt-rec__t" },
            el("strong", { text: w.name || C.techName(t.id) }),
            el("span", { class: "k-num", text: c.kind === "doing" ? " 연구 중 · " + Math.min(t.prog, t.cost) + "/" + t.cost + (turns ? " · " + turns + "턴" : "") : (turns ? " · " + turns + "턴" : "") }),
            c.kind !== "doing" && t.boostUsed !== true && turnsQ && turnsQ < turns ? el("span", { class: "a2-tt-badge", text: "퀴즈 맞히면 40% 앞당김" }) : null),
          el("p", { class: "a2-tt-rec__e", text: tx })));
      var btn = null;
      if (X.my) {
        if (c.kind === "doing") {
          var bq = X.legal.boost;
          btn = C.ui.btn({ kind: "secondary", icon: "knowledge", label: "퀴즈로 앞당기기", disabled: !bq.ok,
            ariaLabel: bq.ok ? "국토 문제를 풀어 연구를 40% 앞당기기" : null,
            onClick: function () { K.require("a2sheets").boostQuiz(); } });
          if (!bq.ok) el1.querySelector(".a2-tt-rec__m").appendChild(el("p", { class: "a2-tt-rec__why k-muted", text: bq.why === "boostUsed" ? "이 기술은 이미 문제를 풀었어요." : bq.why === "boostWait" ? "턴 " + t.boostRetryAt + "부터 다시 풀 수 있어요." : C.why(bq.why) }));
        } else {
          btn = C.ui.btn({ kind: i === 0 && !cur ? "primary" : "secondary", icon: "science", label: cur ? "연구 바꾸기" : "연구 시작", onClick: function () { startResearch(t.id); } });
        }
      }
      if (btn) el1.appendChild(btn);
      box.appendChild(el1);
    });
    return box;
  }

  /* ------------------------------------------------ 위 띠: 고른 기술 상세 */
  function detail(t, X) {
    var w = C.t("W13." + t.id, {});
    var turns = turnsOf(t, X.F, X.sci, false), turnsQ = turnsOf(t, X.F, X.sci, true);
    var box = el("div", { class: "a2-tt-det", role: "region", "aria-label": (w.name || "") + " 자세히" });
    var pre = (t.pre || []).length ? el("p", { class: "a2-tt-det__pre" }, el("span", { text: "필요:" }), t.pre.map(function (p) {
      var ok = !!X.F.techs[p];
      return el("span", { class: ok ? "is-done" : "" }, I.node(ok ? "check" : "lock", 20), el("span", { text: C.techName(p) }));
    })) : null;
    var main = el("div", { class: "a2-tt-det__m" },
      el("p", { class: "a2-tt-det__t" }, el("strong", { text: w.name || C.techName(t.id) }),
        el("span", { class: "k-num k-muted", text: " " + t.era + "시대 · " + Math.min(t.prog, t.cost) + "/" + t.cost + (turns && t.state !== "locked" ? " · " + turns + "턴" : "") })),
      el("p", { class: "a2-tt-det__e", text: w.effect || "" }),
      el("p", { class: "a2-tt-det__l k-muted" }, el("span", { class: "a2-tt-det__dom" }, I.node(DOM_ICON[t.domain] || "science", 20), el("span", { text: " 국토 연결 · " + (C.DOMAIN[t.domain] || "") + " " })), el("span", { text: w.link || "" })),
      pre);
    var acts = el("div", { class: "a2-tt-det__a" });
    if (X.my) {
      if (t.state === "open") acts.appendChild(C.ui.btn({ kind: "primary", icon: "science", label: X.cur ? "연구 바꾸기" : "연구 시작", onClick: function () { startResearch(t.id); } }));
      else if (t.state === "doing") {
        var bq = X.legal.boost;
        acts.appendChild(C.ui.btn({ kind: "secondary", icon: "knowledge", label: "퀴즈로 앞당기기", disabled: !bq.ok, onClick: function () { K.require("a2sheets").boostQuiz(); } }));
        if (!bq.ok) main.appendChild(el("p", { class: "a2-tt-rec__why k-muted", text: bq.why === "boostUsed" ? "이 기술은 이미 문제를 풀었어요." : bq.why === "boostWait" ? "턴 " + t.boostRetryAt + "부터 다시 풀 수 있어요." : C.why(bq.why) }));
      } else if (t.state === "locked") {
        var idx = X.plan.indexOf(t.id);
        acts.appendChild(C.ui.btn({ kind: "secondary", icon: "next", label: idx >= 0 ? "예약됨 " + (idx + 1) + "/" + X.plan.length : "여기까지 연구 예약", disabled: idx >= 0 || !!(t.why === "policies"),
          onClick: function () {
            var r = C.act({ type: "researchGoal", tech: t.id });
            if (r.ok) { C.ui.live((w.name || "") + "까지 연구를 예약했어요."); var F2 = C.st.factions[C.viewer]; if (F2.research != null && !X.cur) C.closeOver(); }
          } }));
      }
    }
    var x = C.ui.btn({ kind: "icon", icon: "close", label: "자세히 닫기", class: "a2-tt-det__x", onClick: function () { S.sel = null; K.bus.emit("a2:over-refresh", C.over); } });
    acts.appendChild(x);
    box.append(main, acts);
    return box;
  }

  function startResearch(id) {
    var r = C.act({ type: "research", tech: id });
    if (!r.ok) return;
    S.sel = null;
    C.ui.live(C.techName(id) + " 연구를 시작했어요.");
    K.bus.emit("a2:research", id);
    C.closeOver();
  }

  /* ------------------------------------------------ 시대 열 안 카드(≤112px) */
  function techCard(t, X) {
    var w = C.t("W13." + t.id, {});
    var F = X.F;
    var ei = effIcon(w.effect, t.domain, t);
    var turns = turnsOf(t, F, X.sci, false), turnsQ = turnsOf(t, F, X.sci, true);
    var idx = X.plan.indexOf(t.id);
    var stText;
    if (t.state === "doing") stText = "연구 중" + (turns ? " · " + turns + "턴" : "");
    else if (t.state === "open") stText = "연구 가능" + (turns ? " · " + turns + "턴" : "");
    else stText = lockWhy(t);
    var sub = el("span", { class: "a2-tcard__s" }, el("span", { class: "a2-tcard__st", text: stText }));
    if (idx >= 0 && t.state !== "doing") sub.appendChild(el("span", { class: "a2-tt-badge is-plan", text: "예약 " + (idx + 1) + "/" + X.plan.length }));
    if ((X.rec || t.state === "doing") && t.boostUsed !== true && turnsQ && turns && turnsQ < turns) sub.appendChild(el("span", { class: "a2-tt-badge", text: "퀴즈 맞히면 40% 앞당김" }));
    if (t.boostUsed === true) sub.appendChild(el("span", { class: "a2-tt-badge is-used", text: "문제 풂" }));
    if (X.rec && t.state === "open") sub.appendChild(el("span", { class: "a2-tt-badge is-rec", text: "추천" }));
    var card = el("button", { type: "button", class: "a2-tcard is-" + t.state + (X.inPath ? " is-path" : "") + (S.sel === t.id ? " is-sel" : "") + (X.rec && t.state === "open" ? " is-rec" : ""), "data-tech": String(t.id), "aria-pressed": String(S.sel === t.id) },
      el("span", { class: "a2-tcard__top" },
        el("span", { class: "a2-tcard__ic" }, I.node(t.state === "locked" ? "lock" : techIcon(t), 20)),
        el("span", { class: "a2-tcard__n", text: w.name || C.techName(t.id) }),
        el("span", { class: "a2-tcard__c k-num", text: Math.min(t.prog, t.cost) + "/" + t.cost })),
      el("span", { class: "a2-tcard__e" }, el("span", { class: "a2-tcard__ei" + (ei.res ? " res-" + ei.res : "") }, I.node(ei.icon, 20)), el("span", { class: "a2-tcard__et", text: w.effect || "" })),
      sub,
      C.ui.bar(t.prog / Math.max(1, t.cost), (w.name || "") + " 진행"));
    card.addEventListener("click", function () {
      S.sel = S.sel === t.id ? null : t.id;
      K.bus.emit("a2:over-refresh", C.over);
      var h = host(), b = h && h.querySelector(".a2-over__body");
      if (b && S.sel != null) b.scrollTop = 0;
    });
    return card;
  }

  /** 고른 기술의 선행 길: 시대 열 사이 석황 2px 직선 */
  function drawPath(wrap, tcards, path, sel) {
    var edges = path.edges;
    if (!edges.length) return;
    var svg = el("svg", { class: "a2-tt-path", "aria-hidden": "true", focusable: "false" });
    wrap.appendChild(svg);
    function layout() {
      if (!wrap.isConnected) return;
      svg.textContent = "";
      var wr = wrap.getBoundingClientRect();
      svg.setAttribute("width", String(Math.round(wr.width)));
      svg.setAttribute("height", String(Math.round(wr.height)));
      edges.forEach(function (e) {
        var a = tcards[e[0]], b = tcards[e[1]] || (e[1] === sel ? tcards[sel] : null);
        if (!a || !b) return;
        var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        var x1, y1, x2, y2;
        if (ra.right <= rb.left + 2) { x1 = ra.right; y1 = ra.top + ra.height / 2; x2 = rb.left; y2 = rb.top + rb.height / 2; }
        else if (rb.right <= ra.left + 2) { x1 = ra.left; y1 = ra.top + ra.height / 2; x2 = rb.right; y2 = rb.top + rb.height / 2; }
        else if (ra.bottom <= rb.top + 2) { x1 = ra.left + ra.width / 2; y1 = ra.bottom; x2 = rb.left + rb.width / 2; y2 = rb.top; }
        else { x1 = ra.left + ra.width / 2; y1 = ra.top; x2 = rb.left + rb.width / 2; y2 = rb.bottom; }
        svg.appendChild(el("line", { x1: x1 - wr.left, y1: y1 - wr.top, x2: x2 - wr.left, y2: y2 - wr.top }));
      });
    }
    requestAnimationFrame(layout);
    var onR = function () { if (!wrap.isConnected) { window.removeEventListener("resize", onR); return; } layout(); };
    window.addEventListener("resize", onR);
  }

  /* ---------------- 문화: 정책 · 문화 개척 · 유산 · 축제 ---------------- */
  function renderCulture(head, body, first) {
    var st = C.st, f = C.viewer, F = st.factions[f];
    var my = C.myTurn();
    var legal = C.legal();
    var slots = legal.policySlots, used = F.policies.length;
    var cult = Math.floor(F.cult);
    var cands = legal.policies.filter(function (p) { return F.policies.indexOf(p.id) < 0; });
    var next = cands.length ? Math.min.apply(null, cands.map(function (p) { return p.cost; })) : 0;
    head.append(el("h2", { text: "문화" }),
      el("p", { class: "a2-over__sub" }, I.node("culture", 20),
        el("span", { class: "k-num", text: " 문화 " + cult + " · 정책 칸 " + used + "/" + slots + (used < slots ? " · 빈 칸 " + (slots - used) : " · 꽉 참") + (next ? " · 다음 정책 " + next : "") + (next && cult < next ? " · " + (next - cult) + " 모자라요" : "") })));
    var rec = C.E.suggest(st, f, "policy", 1)[0];
    var wrap = el("div", { class: "a2-cols a2-cu" });

    // 정책
    var pol = el("section", { class: "a2-col", "aria-label": "정책" }, el("h3", { class: "a2-pn-h", text: "정책 " + used + "/" + slots + "칸" }),
      el("p", { class: "a2-pn-rule", text: "문화를 써서 정책을 골라요. 칸이 차면 하나를 바꿀 수 있고, 바꿀 때는 비용이 절반이에요. 3시대에 한 칸이 늘어요." }));
    var order = legal.policies.slice().sort(function (a, b) {
      var ra = F.policies.indexOf(a.id) >= 0 ? 0 : rec && rec.id === a.id ? 1 : 2, rb = F.policies.indexOf(b.id) >= 0 ? 0 : rec && rec.id === b.id ? 1 : 2;
      return ra - rb;
    });
    var ul = el("ul", { class: "a2-pc-rows" });
    order.forEach(function (p) {
      var adopted = F.policies.indexOf(p.id) >= 0;
      var full = used >= slots;
      var can = !adopted && F.cult >= p.cost;
      var isRec = rec && rec.id === p.id && !adopted;
      var why = isRec ? (rec.why || []).map(function (x) { return whyText(x, C.t("W15." + p.id + ".text", "")); }).filter(Boolean).join(". ") : "";
      var li = el("li", { class: "a2-pc-row" + (adopted ? " is-on" : "") + (isRec ? " is-rec" : "") },
        el("span", { class: "a2-pc-row__ic" }, I.node(adopted ? "check" : "culture", 24)),
        el("span", { class: "a2-pc-row__m" },
          el("span", { class: "a2-pc-row__t" }, el("strong", { text: C.policyName(p.id) }), isRec ? el("span", { class: "a2-tt-badge is-rec", text: "추천" }) : null),
          el("span", { class: "a2-pc-row__s", text: C.t("W15." + p.id + ".text", "") }),
          why ? el("span", { class: "a2-pc-row__w k-muted", text: why }) : null),
        el("span", { class: "a2-pc-row__c" }, adopted ? el("span", { class: "a2-pc-row__done", text: "고름" }) : el("span", { class: "k-num a2-pc-row__cost" }, I.node("culture", 20), el("span", { text: String(p.cost) })),
          !adopted && my ? C.ui.btn({ kind: "secondary", label: full ? "바꾸기" : "고르기", disabled: !can, onClick: function () { adopt(p, full, F); } }) : null));
      ul.appendChild(li);
    });
    pol.appendChild(ul);

    // 문화 개척 · 축제
    var cset = legal.cultureSettle;
    var other = el("section", { class: "a2-col a2-cu-more", "aria-label": "문화 개척과 축제" },
      el("h3", { class: "a2-pn-h", text: "문화 개척" }),
      el("p", { text: cset ? "문화 " + K.josa(cset.cost, "으로") + " 맞닿은 주인 없는 고을 하나를 싸우지 않고 우리 땅으로 만들어요(턴마다 한 번). 지금 고를 수 있는 고을 " + cset.targets.length + "곳. 지도에서 이웃한 주인 없는 고을을 누르면 [문화 개척] 버튼이 있어요." : "이번 턴에는 이미 문화 개척을 했어요." }),
      el("h3", { class: "a2-pn-h", text: "축제" }),
      el("p", { text: festText() }));
    // 축제 규칙 글: 수치는 엔진(RU.PROJECTS.festival · buildPreview 비용)에서 읽어 공사 판과 같게(09 검토 #25)
    function festText() {
      var P = C.E.rules.PROJECTS.festival, cost = P.cost;
      try { cost = C.E.buildPreview(st, f, { kind: "project", id: "festival", city: F.capital }).cost || cost; } catch (e) {}
      return "고을 카드에 [축제]가 적힌 고을에서 생산 " + K.josa(cost, "을") + " 들여 열어요. 문화 +" + K.josa(P.cult, "을") + " 바로 얻고, " + P.turns + "턴 동안 민심이 +" + P.happy + " 올라요. 한 번에 한 곳만 열 수 있고, 같은 고을은 " + P.cooldown + "턴 뒤에 다시 열 수 있어요. [공사]에서 그 고을을 고른 뒤 [축제]를 넣어요.";
    }

    // 유산 — 내 땅에 있는 것 먼저, 남의 것·고을이 없는 것은 접힘
    var mineL = [], restL = [];
    C.E.rules.WONDER_ORDER.forEach(function (id) {
      var W = C.E.rules.WONDERS[id];
      var at = st.wonders ? st.wonders[id] : undefined;
      var builtAt = at != null && at >= 0;
      var builder = builtAt ? st.owner[at] : -1;
      var mineAt = (W.keys || []).map(function (k) { var c = C.D.cities.find(function (x) { return x.key === k; }); return c ? c.id : -1; }).filter(function (i) { return i >= 0 && st.owner[i] === f; });
      var o = { id: id, W: W, at: at, builtAt: builtAt, builder: builder, mineAt: mineAt };
      (mineAt.length && !builtAt || (builtAt && builder === f) ? mineL : restL).push(o);
    });
    // 유산 비용: 판 종류(30분 수업 등)에 따라 줄어든 실제 값을 엔진 미리보기에서 읽음(09 검토 #69 단위·값)
    function wonderCost(o) {
      var k = (o.W.keys || [])[0], c = C.D.cities.find(function (x) { return x.key === k; });
      try { if (c) return C.E.buildPreview(st, f, { kind: "wonder", id: o.id, city: c.id }).cost || o.W.cost; } catch (e) {}
      return o.W.cost;
    }
    function wonderLi(o) {
      var W = o.W;
      var desc = C.t("W16." + o.id + ".desc", []);
      var where = (W.keys || []).map(function (k) { var c = C.D.cities.find(function (x) { return x.key === k; }); return c ? c.name : k.split("-")[1]; });
      var status = o.builtAt ? (o.builder === f ? "우리가 지음 · " + C.cname(o.at) : K.josa(C.fname(o.builder), "이") + " 지음") : o.mineAt.length ? "지을 수 있음 · " + o.mineAt.map(C.cname).join(", ") : "그 고을이 우리 땅이 아니에요";
      var li = el("li", { class: "a2-wonder" + (o.builtAt ? " is-built" : "") },
        el("div", { class: "a2-wonder__h" }, I.node(o.builtAt ? "check" : "win-culture", 20), el("span", { class: "a2-wonder__n", text: C.wonderName(o.id) }),
          el("span", { class: "a2-wonder__c k-num" }, I.node("prod", 20), el("span", { text: "생산 " + wonderCost(o) }))),
        el("p", { class: "a2-wonder__d", text: (Array.isArray(desc) ? desc.join(" ") : desc) }),
        el("p", { class: "a2-wonder__w k-muted", text: "어디: " + where.slice(0, 6).join(", ") + (where.length > 6 ? " 등" : "") + " · " + status }));
      if (o.mineAt.length && !o.builtAt && my) li.appendChild(C.ui.btn({ kind: "secondary", icon: "prod", label: "공사에서 보기", onClick: function () { C.openOver("queue", { city: o.mineAt[0] }); } }));
      return li;
    }
    var wsec = el("section", { class: "a2-col a2-col--wide", "aria-label": "세계유산" }, el("h3", { class: "a2-pn-h", text: "세계유산 " + C.E.rules.WONDER_ORDER.length }),
      el("p", { class: "a2-pn-rule", text: "그 고을을 가진 세력만, 한 번만 지을 수 있어요. 짓는 동안 고을을 빼앗기면 진행이 사라져요." }));
    if (mineL.length) wsec.appendChild(el("ul", { class: "a2-wonders" }, mineL.map(wonderLi)));
    else wsec.appendChild(el("p", { class: "a2-pn-empty", text: "지금 지을 수 있는 유산이 없어요. 유산이 있는 고을을 우리 땅으로 만들어 봐요." }));
    if (restL.length) {
      var d = el("details", { class: "a2-pn-rules a2-cu-rest" }, el("summary", { text: "다른 유산 " + restL.length }), el("ul", { class: "a2-wonders" }, restL.map(wonderLi)));
      if (S.wonderOther) d.open = true;
      d.addEventListener("toggle", function () { S.wonderOther = d.open; });
      wsec.appendChild(d);
    }
    var right = el("div", { class: "a2-cu-r" }, other, wsec);
    wrap.append(pol, right);
    body.appendChild(wrap);
  }

  function adopt(p, full, F) {
    if (full) {
      var choice = C.ui.choice({ legend: "뺄 정책", value: F.policies[0], options: F.policies.map(function (x) { return { value: x, label: C.policyName(x) }; }) });
      C.ui.dialog({ title: K.josa(C.policyName(p.id), "으로") + " 바꾸기", body: [el("p", { text: "칸이 모두 찼어요. 하나를 빼고 바꿔요." }), choice.el],
        actions: [{ label: "취소", kind: "secondary", value: null }, { label: "바꾸기", kind: "primary", primary: true, value: "ok" }] }).then(function (v) {
        if (v === "ok") { var r = C.act({ type: "policy", id: p.id, replace: choice.get() }); if (r.ok) C.ui.live(C.policyName(p.id) + " 정책을 골랐어요."); }
      });
      return;
    }
    var r = C.act({ type: "policy", id: p.id });
    if (r.ok) C.ui.live(C.policyName(p.id) + " 정책을 골랐어요.");
  }

  return { renderOver: renderOver, state: S };
});
