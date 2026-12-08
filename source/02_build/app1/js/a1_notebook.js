/* a1_notebook.js — 답사 수첩(01_plan 앱1 4.8): 고을 도감 167 · 시·도 인장 16(2026-07 광주·전남 통합) · 임무 장부 20 · 기록(특산물 45·탐구 카드 12·쪽지·날 수)
 * 수첩은 새 답사를 시작해도 남는다(gtc1.book). 지금 답사에서 찍은 것과 예전에 찍은 것을 함께 보여 준다.
 * 지도 위 전체 덮개 화면(제자리 불투명도 240ms), 닫으면 지도 상태 그대로.
 */
K.define("a1notebook", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var el = K.el;
  var page = null, tabsApi = null;

  function has(u) { return !!((C.S && C.S.stamped[u]) || C.book.towns[u]); }
  function sealHas(code) { return !!((C.S && C.S.seals[code]) || C.book.seals[code]); }
  function goodHas(g) { return !!((C.S && C.S.goods.indexOf(g) >= 0) || C.book.goods[g]); }

  function open(tab) {
    var ui = C.ui;
    page = document.getElementById("a1-page");
    page.textContent = "";
    var I = K.require("icons");
    var sealsRow = el("div", { class: "a1-cover", "aria-label": "수첩 표지 인장" });
    C.D.sidoOrder.forEach(function (code) { if (sealHas(code)) { var s = el("span", { title: C.A.sidoName(code) }); s.innerHTML = ui.stamp({ size: 24, label: C.A.sidoName(code) + " 인장" }); sealsRow.appendChild(s.firstChild); } });
    var back = ui.btn({ kind: "icon", icon: "back", label: "지도로 돌아가기", onClick: close });
    var head = el("header", { class: "a1-page__head" }, back, el("h2", { class: "a1-page__h", text: "답사 수첩" }), sealsRow);
    tabsApi = ui.tabs({
      label: "수첩",
      active: tab || "towns",
      tabs: [
        { id: "towns", label: "고을 도감", icon: "seal", render: towns },
        { id: "seals", label: "시·도 인장", icon: "knowledge", render: seals },
        { id: "missions", label: "임무", icon: "mission", render: missions },
        { id: "record", label: "기록", icon: "notebook", render: record },
      ],
    });
    page.append(head, tabsApi.el);
    page.hidden = false;
    document.documentElement.classList.add("a1-has-page");
    void page.offsetWidth;
    page.classList.add("is-open");
    page.addEventListener("keydown", onKey);
    setTimeout(function () { back.focus({ preventScroll: true }); }, 30);
    K.bus.emit("a1:notebook", true);
    void I;
  }
  function onKey(e) { if (e.key === "Escape" && !document.querySelector(".k-scrim")) { e.preventDefault(); close(); } }
  function close() {
    if (!page) return;
    page.classList.remove("is-open");
    page.removeEventListener("keydown", onKey);
    document.documentElement.classList.remove("a1-has-page");
    setTimeout(function () { page.hidden = true; }, 150);
    K.bus.emit("a1:notebook", false);
    var r = C.MV && C.MV.root; if (r) r.focus({ preventScroll: true });
  }

  /* ---- 고을 도감 167: 시·도별 육각 칸 ---- */
  function towns() {
    var D = C.D, ui = C.ui;
    var n = 0; for (var u = 0; u < D.U; u++) if (has(u)) n++;
    var wrap = el("div", { class: "a1-towns" });
    wrap.appendChild(el("p", { class: "a1-nb__sum" }, "도장 찍은 고을 ", el("b", { class: "k-num", text: String(n) }), " / " + D.U));
    if (!n) wrap.appendChild(ui.hexSlot(C.t("W1.empty_towns", "도장을 찍은 고을이 여기에 채워져요.")));
    D.sidoOrder.forEach(function (code) {
      var ids = D.sido[code];
      var got = ids.filter(has).length;
      var sec = el("section", { class: "a1-towns__g" },
        el("h4", { class: "a1-towns__h" }, C.A.sidoName(code), el("span", { class: "k-num k-muted", text: " " + got + " / " + ids.length })));
      var grid = el("ul", { class: "a1-hexgrid" });
      ids.forEach(function (u) {
        var c = D.cities[u], on = has(u);
        var b = el("button", { type: "button", class: "a1-hex" + (on ? " is-on" : ""), "aria-label": on ? c.name + " — 도장 찍음" : "아직 답사하지 않은 고을" });
        b.innerHTML = '<svg class="a1-hex__bg" viewBox="0 0 64 72" aria-hidden="true"><path d="M32 2 62 19V53L32 70 2 53V19Z"/></svg>';
        if (on) {
          var st = el("span", { class: "a1-hex__seal" }); st.innerHTML = ui.stamp({ size: 20 });
          b.append(st, el("span", { class: "a1-hex__t", text: c.name }));
          b.addEventListener("click", function () { townCard(u); });
        } else {
          b.setAttribute("aria-disabled", "true");
          b.appendChild(el("span", { class: "a1-hex__t k-vh", text: "빈 칸" }));
        }
        grid.appendChild(el("li", {}, b));
      });
      sec.appendChild(grid);
      wrap.appendChild(sec);
    });
    return wrap;
  }
  function townCard(u) {
    var D = C.D, city = D.cities[u];
    var CS = K.require("citysheet");
    var node = CS.render(city, { app: "app1", goods: D.goods, terr: D.graph.terr[u], status: { stamped: true } });
    var acts = [{ label: "지도에서 보기", kind: "primary", value: 1, onClick: function () { setTimeout(function () { close(); K.require("a1explore").select(u, { fly: true, snap: "peek" }); }, 170); } }];
    if (C.S && C.S.cardsOpen[city.key]) acts.unshift({ label: "탐구 카드", kind: "secondary", value: 2, onClick: function () { setTimeout(function () { close(); K.require("a1inquiry").open(city.key); }, 170); } });
    C.ui.dialog({ label: city.name + " 고을 카드", body: node, actions: acts, width: 520 });
  }

  /* ---- 시·도 인장 16 ----
   * 인장마다 ① 찍을 때 걸린 날 수를 새김(그 시·도 첫 도장 날 ~ 마지막 도장 날) ② 가장 빠른 기록(수첩에 남음) ③ 계속 남는 효과:
   * 그 시·도에서 나가는 길 발걸음 −1(a1_state edgeCost). */
  function seals() {
    var D = C.D, ui = C.ui;
    var wrap = el("div", { class: "a1-seals" });
    var got = D.sidoOrder.filter(sealHas).length;
    var best = C.book.sealBest || {};
    wrap.appendChild(el("p", { class: "a1-nb__sum" }, "모은 인장 ", el("b", { class: "k-num", text: String(got) }), " / " + D.sidoOrder.length));
    wrap.appendChild(el("p", { class: "a1-hint", text: C.t("W1.empty_seals", "") + " " + C.t("W1.seal_effect", "") }));
    wrap.appendChild(el("p", { class: "a1-hint", text: C.t("W1.seal_record", "") }));
    var ul = el("ul", { class: "a1-seals__list" });
    D.sidoOrder.forEach(function (code) {
      var ids = D.sido[code], on = sealHas(code);
      var cur = !!(C.S && C.S.seals[code]);
      var n = C.S ? ids.filter(function (u) { return C.S.stamped[u]; }).length : ids.filter(has).length;
      var days = cur && C.S.sealDays ? C.S.sealDays[code] : 0, bd = best[code] || 0;
      var w = C.t("W8." + code, { name: C.A.sidoName(code), text: "" });
      var mark = el("span", { class: "a1-seals__mark" });
      var shown = days || (on ? bd : 0);
      mark.innerHTML = ui.stamp({ size: 44, empty: !on, label: on ? w.name + " 인장" + (shown ? ", " + shown + "일 만에" : "") : w.name + " 인장 — 아직" });
      if (shown) mark.appendChild(el("span", { class: "a1-seals__d k-num", "aria-hidden": "true", text: shown + "일" }));
      var rec = null;
      if (cur && days) rec = days + "일 만에 찍었어요" + (bd && bd < days ? " · 가장 빠른 기록 " + bd + "일" : bd === days ? " · 가장 빠른 기록" : "") + " · 여기서 나가는 길 발걸음 −1";
      else if (on && bd) rec = "지난 답사에서 " + bd + "일 만에 찍었어요" + (C.S ? " · 이번 답사에서 다시 찍으면 효과가 생겨요" : "");
      else if (bd) rec = "가장 빠른 기록 " + bd + "일 — 이번에는 더 빨리 찍어 볼까요";
      var main = el("div", { class: "a1-seals__main" }, el("p", { class: "a1-seals__n", text: w.name }), el("p", { class: "a1-seals__t", text: w.text }),
        w.note ? el("p", { class: "a1-seals__note k-ui", text: w.note }) : null);
      if (!cur) main.appendChild(el("div", { class: "a1-mission__prog" }, ui.bar(n / ids.length, w.name + " 고을"), el("span", { class: "k-num a1-mission__n", text: n + " / " + ids.length })));
      if (rec) main.appendChild(el("p", { class: "a1-seals__rec k-ui", text: rec }));
      var li = el("li", { class: "a1-seals__i" + (on ? " is-on" : "") }, mark, main);
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
    return wrap;
  }

  /* ---- 임무 장부 ---- */
  function missions() {
    if (!C.S) return C.ui.empty({ text: C.t("W1.empty_missions", "") });
    return K.require("a1missions").ledger(C.S, C.D, { img: C.img, onMark: function (mk) { close(); setTimeout(function () { K.require("a1explore").openMark(mk); }, 180); } });
  }

  /* ---- 기록: 특산물 45 · 탐구 카드 12 · 쪽지 ---- */
  function record() {
    var D = C.D, ui = C.ui, I = K.require("icons"), CS = K.require("citysheet");
    var wrap = el("div", { class: "a1-record" });
    // 특산물(분류별)
    var cats = [];
    D.goods.forEach(function (g) { if (cats.indexOf(g.cat) < 0) cats.push(g.cat); });
    var gotG = D.goods.filter(function (g) { return goodHas(g.id); }).length;
    var gsec = el("section", { class: "a1-rec__sec" }, el("h3", { class: "a1-rec__h" }, "특산물", el("span", { class: "k-num k-muted", text: " " + gotG + " / " + D.goods.length })));
    if (!gotG) gsec.appendChild(el("p", { class: "a1-hint", text: C.t("W1.empty_goods", "") }));
    cats.forEach(function (cat) {
      var ul = el("ul", { class: "a1-goods" });
      D.goods.filter(function (g) { return g.cat === cat; }).forEach(function (g) {
        var on = goodHas(g.id);
        ul.appendChild(on ? el("li", { class: "a1-goods__i is-on" }, I.node(CS.GOODS_ICON[cat] || "f-market", 20), el("span", { text: g.name }))
          : el("li", { class: "a1-goods__i", title: "아직 만나지 못한 특산물" }, el("span", { class: "k-vh", text: "아직 만나지 못한 특산물" })));   // 빈 칸은 점선만(같은 아이콘을 늘어놓지 않음)
      });
      gsec.append(el("h4", { class: "a1-rec__cat", text: cat }), ul);
    });
    wrap.appendChild(gsec);
    // 탐구 카드
    var csec = el("section", { class: "a1-rec__sec" }, el("h3", { class: "a1-rec__h", text: "탐구 카드" }));
    var opened = D.cardKeys.filter(function (k) { return C.S && C.S.cardsOpen[k]; });
    if (!opened.length && !Object.keys(C.book.cards).length) csec.appendChild(el("p", { class: "a1-hint", text: C.t("W1.empty_inquiry", "") }));
    var cl = el("ul", { class: "a1-cards" });
    D.cardKeys.forEach(function (k) {
      var u = D.byKey[k], w = C.t("W4." + k, {});
      var sc = C.S && C.S.cards[k] ? C.S.cards[k].score : C.book.cards[k] ? C.book.cards[k] - 1 : -1;
      var isOpen = C.S && C.S.cardsOpen[k];
      var mark = el("span", { class: "a1-cards__m" });
      mark.innerHTML = ui.stamp({ size: 28, empty: sc < 0 });
      var li = el("li", { class: "a1-cards__i" + (sc >= 0 ? " is-on" : "") }, mark,
        el("div", { class: "a1-cards__main" }, el("p", { class: "a1-cards__n", text: D.cities[u].name }), el("p", { class: "a1-cards__q", text: isOpen || sc >= 0 ? w.question : "그 고을에 도장을 찍으면 열려요" })),
        el("span", { class: "a1-cards__s k-ui", text: sc >= 0 ? (sc === 2 ? "만점" : sc === 1 ? "일부" : "다시") : "" }));
      if (isOpen) {
        var b = ui.btn({ kind: "secondary", label: sc >= 0 ? "다시 풀기" : "풀기", onClick: function () { close(); setTimeout(function () { K.require("a1inquiry").open(k); }, 170); } });
        li.appendChild(b);
      }
      cl.appendChild(li);
    });
    csec.appendChild(cl);
    wrap.appendChild(csec);
    // 쪽지·하루 기록
    if (C.S) {
      var pool = []; C.S.order.forEach(function (u) { pool = pool.concat(K.require("quiz").forCity(D.cities[u])); });
      var st = K.require("quiz").stats(C.S.hist, pool);
      var fin = C.book.best && C.book.best.finish;
      var dl = el("dl", { class: "k-dl" },
        el("dt", { text: "답사한 날" }), el("dd", { text: C.S.day + "일째 · " + (C.S.ended ? (C.S.endedDay || C.S.day) + "일 만에 " + D.U + "곳 모두" : C.S.day + "일 동안 " + C.S.order.length + "곳") }),
        fin ? el("dt", { text: "가장 빠른 완주" }) : null, fin ? el("dd", { text: fin + "일 만에 " + D.U + "곳" }) : null,
        el("dt", { text: "시·도 인장" }), el("dd", { text: Object.keys(C.S.seals).length + "개 / " + D.sidoOrder.length + "개" }),
        el("dt", { text: "쪽지 푼 횟수" }), el("dd", { text: st.attempts + "번 (맞힘 " + st.correct + ")" }),
        el("dt", { text: "오늘의 국토 문제" }), el("dd", { text: C.S.concept.n + "번 풂 · " + C.S.concept.right + "번 맞힘" }),
        el("dt", { text: "교통" }), el("dd", { text: C.S.stage + "단계 · " + C.t("W6." + C.S.stage + ".name", "") }),
        el("dt", { text: "지식" }), el("dd", { text: "모은 " + C.S.kEarned + " · 쓴 " + C.S.kSpent }));
      var log = el("ol", { class: "a1-log" });
      C.S.log.slice(-12).reverse().forEach(function (x) {
        var t = x.t === "도장" ? C.name(x.u) + "에 도장" : x.t === "출발" ? C.name(x.u) + "에서 출발" : x.t === "교통" ? "교통 " + x.n + "단계 열림" : x.t === "인장" ? C.A.sidoName(x.c) + " 인장(" + x.n + "일 만에)" : "새날";
        log.appendChild(el("li", {}, el("span", { class: "k-num k-muted", text: x.d + "일 " }), t));
      });
      wrap.appendChild(el("section", { class: "a1-rec__sec" }, el("h3", { class: "a1-rec__h", text: "답사 기록" }), dl, el("h4", { class: "a1-rec__cat", text: "최근 일지" }), log));
    }
    return wrap;
  }

  return { open: open, close: close, isOpen: function () { return !!(page && !page.hidden); } };
});
