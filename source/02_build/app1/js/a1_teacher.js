/* a1_teacher.js — 교사용 수업 화면(01_plan 앱1 4.9, 글 W9)
 * 안개 없음, 글자 1.25배, 이름표 시·군 전부. 차시 6개(레이어 + 카메라 + 설명 띠 + 발문 3개) · 문제 띄우기(정답 공개 전까지 숨김)
 * · 고을 비교 · 무작위 고을 뽑기. 학생이 들어와도 저장 기록에는 영향 없음(별도 상태).
 */
K.define("a1teacher", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var el = K.el;
  var CAM = { 1: { lonlat: [127.9, 36.0], zoom: 0.06, tilt: 50 }, 2: { lonlat: [127.9, 36.4], zoom: 0.18, tilt: 38 }, 3: { lonlat: [127.8, 35.9], zoom: 0.1, tilt: 50 }, 4: "metro", 5: "southeast", 6: "center" };
  var cur = 1, hist = null;

  function enter() {
    var ui = C.ui;
    C.teacher = true;
    C.sel = null;
    document.getElementById("a1-title").hidden = true;
    document.getElementById("a1-pick").hidden = true;
    K.require("a1explore").closeSheet();
    K.require("a1layers").closeBand(true);
    C.setScreen("teacher");
    C.applyTextScale();
    var X = K.require("a1explore");
    X.resetFogCache();
    C.MV.highlight(null);
    X.refreshAll({});
    // 머리 띠
    var h = document.getElementById("a1-thead");
    h.textContent = "";
    // 상단 띠에는 행동 버튼을 두지 않는다(DESIGN 7장) — 도구는 왼쪽 차시 목록 아래
    h.append(ui.btn({ kind: "icon", icon: "back", label: "타이틀로", onClick: exit }),
      el("h2", { class: "a1-thead__h", text: "수업 화면" }),
      el("p", { class: "a1-thead__note k-ui", text: "안개 없이 167개 시·군을 모두 보여 줘요. 학생 기록은 바뀌지 않아요." }));
    // 차시 목록
    var nav = document.getElementById("a1-lessons");
    nav.textContent = "";
    var ol = el("ol", { class: "a1-lessons__list", "aria-label": "차시" });
    for (var n = 1; n <= 6; n++) (function (n) {
      var w = C.t("W9." + n, { title: n + "차시" });
      var b = el("button", { type: "button", class: "a1-lesson", "data-n": String(n), "aria-pressed": "false" }, el("span", { class: "a1-lesson__no k-num", text: String(n) }), el("span", { text: w.title }));
      b.addEventListener("click", function () { lesson(n); });
      ol.appendChild(el("li", {}, b));
    })(n);
    nav.appendChild(ol);
    nav.appendChild(el("div", { class: "a1-lessons__tools", role: "group", "aria-label": "수업 도구" },
      ui.btn({ kind: "quiet", label: "고을 비교", icon: "layer-pop", onClick: compare }),
      ui.btn({ kind: "quiet", label: "무작위 뽑기", icon: "locate", onClick: randomPick })));
    // 좁은 화면: 차시 줄이 옆으로 넘치면 오른쪽 끝에 [더 보기] 표시(누르면 옆으로 밀어 줌). 끝까지 밀면 사라짐.
    var more = ui.btn({ kind: "icon", icon: "next", label: "차시 더 보기", class: "a1-lessons__more", onClick: function () { nav.scrollBy({ left: nav.clientWidth * 0.7, behavior: K.reducedMotion() ? "auto" : "smooth" }); } });
    more.tabIndex = -1;   // 키보드는 차시 버튼을 Tab으로 차례로 지나가며 저절로 보임
    nav.appendChild(more);
    if (!nav._a1more) { nav._a1more = true; nav.addEventListener("scroll", K.debounce(syncMore, 60), { passive: true }); }
    measure();
    if (!resizeOn) { resizeOn = true; K.bus.on("a1:resize", function () { if (C.teacher) measure(); }); K.bus.on("ui:textscale", function () { if (C.teacher) setTimeout(measure, 30); }); }
    lesson(1);
  }
  var resizeOn = false;
  /* 머리 띠 높이(글자 1.25배·좁은 화면에서 줄바꿈)에 맞춰 지도·차시 목록 위치를 잡음 */
  function measure() {
    var h = document.getElementById("a1-thead").offsetHeight;
    document.documentElement.style.setProperty("--a1-thead-h", h + "px");
    var nav = document.getElementById("a1-lessons");
    var row = getComputedStyle(nav).flexDirection === "row";
    document.documentElement.style.setProperty("--a1-lessons-h", (row ? nav.offsetHeight : 0) + "px");
    syncMore();
  }
  function syncMore() {
    var nav = document.getElementById("a1-lessons"), more = nav && nav.querySelector(".a1-lessons__more");
    if (!more) return;
    var row = getComputedStyle(nav).flexDirection === "row";
    more.hidden = !(row && nav.scrollWidth - nav.clientWidth - nav.scrollLeft > 8);
  }

  function lesson(n, keep) {
    cur = n;
    var w = C.t("W9." + n, null);
    if (!w) return;
    document.querySelectorAll(".a1-lesson").forEach(function (b) {
      var on = +b.dataset.n === n;
      b.setAttribute("aria-pressed", String(on));
      if (on && b.scrollIntoView) { var nav = document.getElementById("a1-lessons"); if (nav.scrollWidth > nav.clientWidth) b.scrollIntoView({ block: "nearest", inline: "nearest" }); }
    });
    syncMore();
    var L = K.require("a1layers");
    if (!keep) {
      L.setLayer(w.layer, null);   // 기후 차시도 "한 해"부터: 발문 1·2(어디가 더 따뜻한가, 비가 많은 곳)가 한 해 지도 내용이고, 계절풍은 [여름]·[겨울]로 넘겨 본다
      C.MV.setCameraPreset(CAM[n], 0);
      setTimeout(function () { L.shiftForPanel(document.getElementById("a1-tband").offsetWidth * 0.8 + 200, 400); }, 40);
    }
    var band = document.getElementById("a1-tband");
    band.textContent = "";
    var lw = C.t("W3." + w.layer, { body: [] });
    var lg = el("ul", { class: "a1-legend", "aria-label": "범례" });
    L.legendItems(w.layer, C.season).forEach(function (it) { var li = el("li"); li.innerHTML = it[0]; li.appendChild(el("span", { text: it[1] })); lg.appendChild(li); });
    var asks = el("ol", { class: "a1-asks" });
    w.asks.forEach(function (a) { asks.appendChild(el("li", { text: a })); });
    var extra = null;
    if (w.layer === "climate") {
      extra = C.ui.choice({ legend: "계절", value: C.season || "year", options: [{ value: "year", label: "한 해" }, { value: "summer", label: "여름" }, { value: "winter", label: "겨울" }],
        onChange: function (v) { L.setLayer("climate", v === "year" ? null : v); lesson(n, true); } }).el;
      extra.classList.add("a1-season");
    }
    band.append(
      el("div", { class: "a1-tband__head" }, el("span", { class: "a1-tband__no k-num", text: n + "차시" }), el("h3", { class: "a1-tband__h", text: w.title }), extra),
      el("p", { class: "a1-tband__goal" }, el("b", { text: "목표 " }), w.goal),
      lg,
      el("p", { class: "a1-tband__p", text: (C.season && lw[C.season] ? lw[C.season] : lw.body).join(" ") }),
      el("h4", { class: "a1-tband__sub", text: "발문" }), asks,
      el("div", { class: "a1-tband__act" }, C.ui.btn({ kind: "primary", label: "문제 띄우기", icon: "help", onClick: function () { showQuiz(); } })));
    band.hidden = false;
    K.require("a1explore").refreshPins();
  }

  /* 문제 띄우기: 보기 3개를 크게, [정답 공개] 전까지 정답 숨김, 해설 한 줄 */
  function showQuiz() {
    var w = C.t("W9." + cur, null);
    var Q = K.require("quiz");
    var pool = Q.fromConcept(C.D.quiz);
    var sq = Q.pickConcept(pool, { domain: w ? w.domain : null, history: hist });
    if (!sq) return;
    hist = Q.record(hist, sq.id, true);
    sq = Q.shuffle(sq);
    var I = K.require("icons");
    var box = el("div", { class: "a1-tq" });
    box.appendChild(el("p", { class: "a1-tq__q", text: sq.q }));
    var ol = el("ol", { class: "a1-tq__opts" });
    var lis = sq.choices.map(function (c, i) { var li = el("li", { class: "a1-tq__o" }, el("span", { class: "a1-tq__no k-num", text: String(i + 1) }), el("span", { class: "a1-tq__t", text: c }), el("span", { class: "a1-tq__res" })); ol.appendChild(li); return li; });
    box.appendChild(ol);
    var exp = el("div", { class: "a1-tq__exp", "aria-live": "polite" });
    box.appendChild(exp);
    var revealed = false;
    var dlg = C.ui.dialog({
      title: "국토 문제 · " + Q.DOMAIN_LABEL[sq.domain], body: box, width: 760,
      actions: [
        { label: "다른 문제", kind: "secondary", onClick: function () { setTimeout(showQuiz, 180); } },
        { label: "정답 공개", kind: "primary", primary: true, onClick: function () {
          if (revealed) return false;
          revealed = true;
          lis.forEach(function (li, i) {
            if (i === sq.answer) { li.classList.add("is-answer"); li.querySelector(".a1-tq__res").append(I.node("check", 24), el("span", { text: "정답" })); }
            else li.classList.add("is-dim");
          });
          exp.appendChild(el("div", { class: "k-explain is-right" }, I.node("check", 24), el("p", {}, el("span", { class: "k-explain__h", text: (sq.answer + 1) + "번 " }), sq.explain)));
          var b = dlg.el.querySelector(".k-dialog__actions .k-btn--primary");
          if (b) C.ui.setDisabled(b, true, "이미 공개했어요");
          return false;
        } },
      ],
    });
    dlg.el.classList.add("a1-tq-dlg");
  }

  /* 고을 비교: 두 고을을 나란히 */
  function compare() {
    var pick = [];
    C.openSearch(function (a) {
      pick.push(a);
      setTimeout(function () {
        C.openSearch(function (b) { pick.push(b); showCompare(pick[0], pick[1]); }, "비교할 둘째 고을");
      }, 60);
    }, "비교할 첫째 고을");
  }
  function showCompare(a, b) {
    var CS = K.require("citysheet"), D = C.D;
    function col(u) {
      var c = D.cities[u];
      var terr = CS.terrain(D.graph.terr[u], { app: "app1" });
      var dl = el("dl", { class: "k-dl" },
        el("dt", { text: "기후" }), el("dd", { text: c.climateZone + " · " + ({ 3: "비 많음", 2: "비 보통", 1: "비 적음" }[c.rainClass]) + (c.snowy ? " · 눈 많음" : "") + " · 어림 기온 한 해 " + K.require("a1layers").tempOf(u).toFixed(1) + "℃, 1월 " + K.require("a1layers").tempOf(u, "winter").toFixed(1) + "℃, 8월 낮 " + K.require("a1layers").tempOf(u, "summer").toFixed(1) + "℃" }),
        el("dt", { text: "인구" }), el("dd", { text: CS.POP[(c.popClass || 1) - 1] }),
        el("dt", { text: "산업" }), el("dd", { text: (c.industry || []).slice(0, 4).join(" · ") }),
        el("dt", { text: "바다" }), el("dd", { text: c.sea ? c.sea : "닿지 않음" }));
      var tt = CS.title(c, { app: "app1", status: { stamped: true } });
      var se = tt.querySelector(".k-cs__status"); if (se) se.remove();
      return el("section", { class: "a1-cmp__col" }, tt, CS.nickname(c), terr, dl, CS.goods(c, { goods: D.goods }));
    }
    C.MV.highlight([a, b], "select");
    C.ui.dialog({ title: "고을 비교", body: el("div", { class: "a1-cmp" }, col(a), col(b)), width: 900 }).then(function () { C.MV.highlight(null); });
  }

  function randomPick() {
    var u = Math.floor(Math.random() * C.D.U);
    K.require("a1explore").select(u, { snap: "half" });
    C.MV.focus(u, { zoom: 0.62 });
    C.ui.live("뽑힌 고을은 " + K.josa(C.name(u), "이에요") + ".");
  }

  function exit() {
    C.teacher = false;
    K.require("a1layers").setLayer(null);
    K.require("a1explore").closeSheet();
    document.getElementById("a1-tband").hidden = true;
    K.require("a1explore").resetFogCache();
    C.applyTextScale();
    C.MV.highlight(null);
    document.documentElement.style.removeProperty("--a1-thead-h");
    C.showTitle();
  }

  return { enter: enter, exit: exit, lesson: lesson, showQuiz: showQuiz, compare: compare, showCompare: showCompare, randomPick: randomPick };
});
