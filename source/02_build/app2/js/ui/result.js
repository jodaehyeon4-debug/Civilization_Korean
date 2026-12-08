/* ui/result.js — 승리 현황(오른쪽 판: 수업 목표 · 마무리 · 다섯 길 진행 막대) · 결과 화면([점수] [국토 보고서] 탭)
 * 01_plan 4.14, 07_ux_plan 4.9 G1·G3·G4(C3). 패배는 같은 그림을 먹색으로(그림 필터).
 *   finishAsk()  교사 [마무리](endAt) 확인창 — 승리 현황 판 버튼이 쓰고, 메뉴(B1/B2)도 K.require("a2result").finishAsk()로 부를 수 있음
 */
K.define("a2result", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var TYPES = [["conquest", "정복"], ["science", "과학"], ["culture", "문화"], ["economy", "경제"], ["score", "점수"]];
  // 승리 현황에 쓰는 "이기는 법" 한 줄(W19는 이긴 뒤에 읽는 글이라 여기에 쓰면 "…되었어요"로 읽혀 어색했음)
  var GOAL = {
    conquest: "다른 세력의 첫 도읍 두 곳을 차지하거나, 고을 {need}곳을 다스리면 이겨요.",
    science: "「우주 발사체」를 연구하고 인공위성을 쏘아 올리면 이겨요.",
    culture: "문화 점수를 채우고 세계유산을 지으면 이겨요.",
    economy: "엽전을 많이 벌고 무역로와 독점을 갖춘 뒤 국토 박람회를 열면 이겨요.",
    score: "마지막 턴까지 아무도 못 이루면 점수가 가장 높은 세력이 이겨요."
  };

  function T(path, def, vars) { return C.t(path, def, vars); }
  function Rep() { return K.require("a2report"); }
  function isGuest() { return !!(C.ses && C.ses.role && C.ses.role !== "host"); }

  /* ---------------- 교사 [마무리] (G1 endAt) ---------------- */
  function finishAsk() {
    var st = C.st;
    if (!st || st.phase === "over") return Promise.resolve(false);
    if (isGuest()) { C.note(T("W24.time.finish_host", "온라인 방에서는 방을 연 선생님만 마무리할 수 있어요."), { kind: "warn" }); return Promise.resolve(false); }
    return C.ui.confirm({ title: T("W24.time.finish", "마무리"), message: T("W24.time.finish_ask", "이번 계절이 끝나면 점수로 마무리할까요") + "?",
      ok: T("W24.time.finish_yes", "이번 계절 뒤 마무리"), cancel: T("W24.time.finish_no", "그대로 하기") }).then(function (yes) {
      if (!yes) return false;
      var r = C.act({ type: "endAt", turn: C.st.turn, f: C.viewer });   // 누른 사람(교사) 좌석으로 기록 — AI 차례 중이어도(08 검토 사소 11)
      return !!(r && r.ok);
    });
  }
  function finishCancel() {
    var e = C.st && C.st.endAt;
    if (!e) return;
    C.act({ type: "endAt", turn: e.orig || e.turn, f: C.viewer });
  }

  function knows(f) {
    if (f === C.viewer) return true;
    var ds = C.E.diploStatus(C.st, C.viewer, f);
    return ds.contact;
  }
  function detail(type, p) {
    switch (type) {
      case "conquest": return "다른 세력 첫 도읍 " + p.have + "/" + p.need + (p.ownedNeed ? " · 고을 " + p.owned + "/" + p.ownedNeed : "");
      case "science": return "기술 " + p.techs + "/24 · " + (p.tech24 ? "우주 발사체 연구함" : "우주 발사체 아직") + " · " + (p.satellite ? "인공위성 발사" : "인공위성 아직");
      case "culture": return "문화 점수 " + Math.round(p.score) + "/" + p.need + " · 유산 " + p.wonders + "/" + p.wondersNeed;
      case "economy": return "누적 엽전 " + Math.round(p.gold) + "/" + p.goldNeed + " · 무역로 " + p.routes + "/" + p.routesNeed + " · 독점 " + p.mono + "/" + p.monoNeed + (p.ready ? " · 국토 박람회(엽전 " + p.expoGold + ")를 열 수 있어요" : "");
      case "score": return "점수 " + p.total;
    }
    return "";
  }

  /* 승리 현황 판 맨 위: 수업 목표 · 마무리(교사) */
  function topBlocks(st, tut) {
    var box = el("div", { class: "a2-vtop" });
    var g = Rep().goalInfo(st, C.viewer);
    if (g) {
      var sec = el("section", { class: "a2-vgoal" + (g.done ? " is-done" : "") },
        el("h3", { class: "a2-vic__h" }, g.done ? el("span", { class: "a2-vgoal__stamp", html: C.ui.stamp({ size: 24, label: g.name }) }) : I.node("mission", 24),
          el("span", { text: T("W25.goal.title", "수업 목표") + " · " + g.name })));
      var ul = el("ul", { class: "a2-vgoal__steps" });
      g.steps.forEach(function (s) {
        ul.appendChild(el("li", { class: s.done ? "is-done" : "" },
          s.done ? I.node("check", 20) : el("span", { class: "a2-rp__box", "aria-hidden": "true" }),
          el("span", { class: "a2-vgoal__tx", text: Rep().stepLine(s) }),
          C.ui.bar(Math.min(1, s.have / s.need), Rep().stepText(g.id, s.code))));
      });
      sec.appendChild(ul);
      sec.appendChild(el("p", { class: "a2-vgoal__r k-muted", text: g.done ? T("W24." + g.id + ".done", "") : T("W24.goal_ui.reward", "목표를 이루면 도장을 받아요. 점수와 자원은 바뀌지 않아요.") }));
      box.appendChild(sec);
    }
    if (!tut && st.phase !== "over") {
      var fin = el("section", { class: "a2-vfin" });
      if (st.endAt && st.endAt.turn <= st.turn) {
        fin.append(el("p", { class: "a2-vfin__t", text: T("W24.time.finish_yes", "이번 계절 뒤 마무리") }),
          isGuest() ? null : C.ui.btn({ kind: "quiet", label: "마무리 취소", onClick: function () { finishCancel(); } }));
      } else if (isGuest()) {
        fin.appendChild(el("p", { class: "k-muted", text: T("W24.time.finish_host", "온라인 방에서는 방을 연 선생님만 마무리할 수 있어요.") }));
      } else {
        fin.append(el("p", { class: "a2-vfin__d k-muted", text: T("W24.time.finish_ask", "이번 계절이 끝나면 점수로 마무리할까요") + "?" }),
          C.ui.btn({ kind: "secondary", icon: "score", label: T("W24.time.finish", "마무리"), onClick: function () { finishAsk(); } }));
      }
      box.appendChild(fin);
    }
    return box.childNodes.length ? box : document.createDocumentFragment();
  }

  function renderOver(name, head, body) {
    var st = C.st;
    var tut = st.mode === "tutorial";
    head.append(el("h2", { text: "승리 현황" }), el("p", { class: "a2-over__sub", text: tut ? "배우기 판은 20턴이 끝났을 때 점수로 승부를 가려요. 다른 네 가지 길도 미리 살펴봐요." : (st.mode === "lesson" ? "네 가지 길 중 하나를 먼저 이루면 이겨요. " : "다섯 가지 길 중 하나를 먼저 이루면 이겨요. ") +
      (st.noLimit && !st.endAt ? T("W24.time.grand_free_rule", "턴 제한이 없어요. {n}턴이 되도록 아무도 못 이루면 점수로 가려요.", { n: st.limits.turns })   // 큰 판 "끝까지"(안전장치 턴)
        : st.limits.turns + "턴이 끝나면 점수로 가려요. (남은 턴 " + Math.max(0, st.limits.turns - st.turn + 1) + ")") }));
    body.appendChild(topBlocks(st, tut));
    var fs = st.factions.map(function (F, f) { return f; }).filter(function (f) { return st.factions[f].alive || f === C.viewer; });
    var prog = {};
    fs.forEach(function (f) { prog[f] = C.E.victoryProgress(st, f); });
    var grid = el("div", { class: "a2-vic" });
    var R = C.E.rules || {}, lessonSci = st.mode === "lesson";
    TYPES.forEach(function (t) {
      if (t[0] === "science" && lessonSci) {
        // 30분 수업(18턴)은 기술 24개를 다 배울 수 없어 과학 승리가 닫혀 있음 → 막대 대신 회색 안내(08 검토 M5)
        var sm = R.VICTORY && R.VICTORY.scoreMode && R.VICTORY.scoreMode.lesson;
        grid.appendChild(el("section", { class: "a2-vic__row is-off" },
          el("h3", { class: "a2-vic__h" }, I.node(C.VICT.science, 24), el("span", { text: "과학 승리 · 45분 수업·긴 수업에서만" })),
          el("p", { class: "a2-vic__d k-muted", text: "30분 수업은 " + st.limits.turns + "턴이라 기술을 다 배울 수 없어요. 배운 기술은 점수에 들어가요" + (sm && sm.tech ? "(기술 1개 = " + sm.tech + "점)" : "") + "." })));
        return;
      }
      if (tut && t[0] !== "score") {
        // 배우기 판은 점수로만 승부(엔진이 다른 길 목표를 닿을 수 없는 값으로 막아 둠) → 막대·목표 숫자 대신 안내 글(09 검토 #35)
        grid.appendChild(el("section", { class: "a2-vic__row is-off" },
          el("h3", { class: "a2-vic__h" }, I.node(C.VICT[t[0]], 24), el("span", { text: t[1] + " 승리 · 본 판에서" })),
          el("p", { class: "a2-vic__d k-muted", text: "배우기 판에서는 점수로만 승부를 가려요. 본 판에서는 " + GOAL[t[0]].replace("{need}", String((prog[C.viewer] || prog[fs[0]]).conquest.ownedNeed)) })));
        return;
      }
      var sec = el("section", { class: "a2-vic__row" },
        el("h3", { class: "a2-vic__h" }, I.node(C.VICT[t[0]], 24), el("span", { text: t[1] + " 승리" })),
        el("p", { class: "a2-vic__d k-muted", text: GOAL[t[0]].replace("{need}", String((prog[C.viewer] || prog[fs[0]]).conquest.ownedNeed)) }));
      var ul = el("ul", { class: "a2-vic__bars" });
      var maxScore = Math.max.apply(null, fs.map(function (f) { return prog[f].score.total; }).concat([1]));
      fs.forEach(function (f) {
        var p = prog[f][t[0]];
        var known = knows(f);
        var r = t[0] === "score" ? p.total / maxScore : p.ratio || 0;
        ul.appendChild(el("li", { class: "a2-vic__b" + (f === C.viewer ? " is-me" : "") },
          el("span", { class: "a2-vic__who" }, C.seal(f, 20), el("span", { text: C.fname(f) })),
          known ? C.ui.bar(Math.min(1, r), C.fname(f) + " " + t[1]) : el("span", { class: "a2-vic__unk k-muted", text: "아직 만나지 않음" }),
          el("span", { class: "a2-vic__n k-num", text: known ? (t[0] === "score" ? String(p.total) : Math.round(Math.min(1, r) * 100) + "%") : "" }),
          f === C.viewer || known && t[0] === "score" ? el("span", { class: "a2-vic__x k-muted", text: detail(t[0], p) }) : null));
      });
      sec.appendChild(ul);
      grid.appendChild(sec);
    });
    var sc = C.E.score(st, C.viewer).parts;
    grid.appendChild(el("section", { class: "a2-vic__row" }, el("h3", { class: "a2-vic__h" }, I.node("score", 24), el("span", { text: "우리 점수 내역" })),
      el("dl", { class: "k-dl" }, [["고을", sc.cities], ["기술", sc.techs], ["유산", sc.wonders], ["문화", sc.culture], ["엽전", sc.gold], ["독점", sc.mono], ["국토 퀴즈", sc.quiz]].map(function (x) {
        return [el("dt", { text: x[0] }), el("dd", { class: "k-num", text: String(x[1] || 0) })];
      }))));
    body.appendChild(grid);
  }

  /* ---------------- 결과 화면 ---------------- */
  function show() {
    var st = C.st;
    if (!st) return;
    C.screen = "result";
    // 판이 끝나기 직전에 뜬 띠 알림(사건·상인 소식)이 결과 화면 위에 남지 않게 걷어 낸다
    Array.prototype.forEach.call(document.querySelectorAll(".k-toasts .k-toast"), function (t) { t.remove(); });
    var w = st.winner || { f: -1, type: "score" };
    var me = C.viewer;
    var humans = st.factions.map(function (F, f) { return f; }).filter(function (f) { return st.factions[f].kind !== "ai"; });
    var win = w.f === me || C.kind === "hotseat" && humans.indexOf(w.f) >= 0;
    var s = document.getElementById("a2-screen");
    s.hidden = false;
    s.textContent = "";
    s.className = "a2-screen a2-result" + (win ? " is-win" : " is-lose");
    var type = w.type || "score";
    var title = win ? C.t("W19." + type + ".name", "승리") : C.t("W19.defeat.title", "이번 판은 졌어요");
    // 졌을 때: 점수로 끝난 판은 "먼저 승리 조건을 이루었어요"가 아니라 점수 비교 글(09 검토 #31)
    var text = win ? C.t("W19." + type + ".text", "", { need: (C.E.victoryProgress(st, w.f).conquest || {}).ownedNeed || "" }) : (st.factions[me].alive ? C.t(type === "score" ? "W19.defeat.score" : "W19.defeat.text", "") : C.t("W19.defeat.eliminated", ""));
    var img = C.img.a2_victory;
    var art = el("div", { class: "a2-result__art" }, img ? el("img", { src: img, alt: "" }) : null);
    var head = el("div", { class: "a2-result__head" },
      w.f >= 0 ? el("div", { class: "a2-result__seal" }, C.seal(w.f, 64, C.fname(w.f))) : null,
      el("div", {}, el("h1", { class: "a2-result__t", text: title }),
        el("p", { class: "a2-result__w", text: (w.f >= 0 ? C.who(w.f) + " · " + C.t("W19." + type + ".name", "") : "") + " · " + C.when(w.turn || st.turn) + "(턴 " + (w.turn || st.turn) + ")" }),
        el("p", { class: "a2-result__p", text: text })));
    // 점수표
    var tbl = el("table", { class: "a2-score" });
    tbl.appendChild(el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "세력" }), el("th", { scope: "col", text: "고을" }), el("th", { scope: "col", text: "기술" }), el("th", { scope: "col", text: "유산" }), el("th", { scope: "col", text: "점수" }))));
    var tb = el("tbody");
    // 이긴 세력을 맨 위에(점수가 아니라 승리 조건으로 이겼을 수 있다), 나머지는 점수 순. 이긴 줄에는 "승리" 표시.
    st.factions.map(function (F, f) { return { f: f, s: C.E.score(st, f) }; }).sort(function (a, b) { return (b.f === w.f) - (a.f === w.f) || b.s.total - a.s.total; }).forEach(function (x) {
      var F = st.factions[x.f];
      tb.appendChild(el("tr", { class: (x.f === me ? "is-me" : "") + (x.f === w.f ? " is-winner" : "") },
        el("th", { scope: "row" }, el("span", { class: "a2-score__who" }, C.seal(x.f, 20), el("span", { text: C.who(x.f) + (F.alive ? "" : " (탈락)") }),
          x.f === w.f ? el("span", { class: "a2-score__win" }, I.node("check", 20), el("span", { text: C.t("W19." + type + ".name", "승리") })) : null)),
        el("td", { class: "k-num", text: String(C.myCities(x.f).length) }), el("td", { class: "k-num", text: String(Object.keys(F.techs).length) }),
        el("td", { class: "k-num", text: String(Object.keys(st.wonders || {}).filter(function (k) { return st.owner[st.wonders[k]] === x.f; }).length) }),
        el("td", { class: "k-num a2-strong", text: String(x.s.total) })));
    });
    tbl.appendChild(tb);
    // 이번 판에 알게 된 것
    var learn = el("section", { class: "a2-learn" }, el("h2", { text: "이번 판에 알게 된 것" }));
    var mine = C.myCities(me).map(function (i) { var y = C.E.baseYield(i); return { i: i, y: y, sum: y.food + y.prod + y.gold + y.cult + y.sci }; }).sort(function (a, b) { return b.sum - a.sum; }).slice(0, 5);
    if (mine.length) {
      var ul = el("ul", { class: "a2-learn__cities" });
      mine.forEach(function (m) {
        var why = [];
        C.RES.forEach(function (r) { if (m.y[r[0]] >= 3 && m.y.why && m.y.why[r[0]] && m.y.why[r[0]].length) why.push(r[1] + " " + m.y[r[0]] + "(" + m.y.why[r[0]].join(", ").replace(/교통결절/g, "교통이 모이는 곳") + " 덕분)"); });
        ul.appendChild(el("li", {}, el("strong", { text: C.cname(m.i) }), el("span", { class: "k-muted", text: " " + (why.slice(0, 2).join(" / ") || "고르게 내는 고을") })));
      });
      learn.append(el("h3", { class: "a2-h", text: "우리 고을이 잘한 까닭" }), ul);
    }
    var F = st.factions[me];
    var ql = F.quizLog || [];
    var right = ql.filter(function (q) { return q.ok; }).length;
    learn.append(el("h3", { class: "a2-h", text: "국토 퀴즈" }), el("p", { text: "퀴즈 " + ql.length + "문제 중 " + right + "문제를 맞혔어요(개척 퀴즈 " + ql.filter(function (q) { return q.kind === "settle"; }).length + "번 · 연구 앞당기기 퀴즈 " + ql.filter(function (q) { return q.kind === "boost"; }).length + "번 · 오늘의 국토 탐구 " + ql.filter(function (q) { return q.kind === "daily"; }).length + "번)." }));
    var gd = Object.keys(C.E.goodsOf(st, me));
    if (gd.length) learn.append(el("h3", { class: "a2-h", text: "가진 특산물 " + gd.length + "가지" }), el("p", { text: gd.map(C.goodName).join(", ") }));
    var acts = el("div", { class: "a2-result__acts" },
      C.ui.btn({ kind: "primary", icon: "next", label: "다시 하기", onClick: function () { var k = C.kind === "tutorial" ? "solo" : C.kind; C.quitToTitle(); K.require("a2setup").showSetup(k === "hotseat" ? "hotseat" : "solo"); } }),
      C.ui.btn({ kind: "secondary", icon: "back", label: "타이틀로", onClick: function () { C.quitToTitle(); } }));
    // [점수] [국토 보고서] 탭(07 4.9 G4)
    var scorePane = el("div", { class: "a2-result__pane" }, el("div", { class: "a2-tablewrap" }, tbl), learn);
    var rep = Rep();
    rep.resetPick();
    var tabs = C.ui.tabs({ label: "결과", active: "score", tabs: [
      { id: "score", label: T("W25.tab.score", "점수"), render: function () { return scorePane; } },
      { id: "report", label: T("W25.tab.report", "국토 보고서"), render: function () { return rep.build(); } }],
      onChange: function (id, panel) {
        var r = panel.querySelector(".a2-report");
        if (r && r._draw) r._draw();
        if (id === "report") C.ui.live(T("W25.title", "국토 보고서"));
      } });
    tabs.el.classList.add("a2-result__tabs");
    s.append(art, el("div", { class: "a2-result__panel" }, head, tabs.el, acts));
    result.tabs = tabs;
    if (C.audio) C.audio.play(win ? "correct" : "turn");
    C.ui.live(title + ". " + text);
    setTimeout(function () { var b = s.querySelector(".k-btn--primary"); if (b) b.focus({ preventScroll: true }); }, 60);
  }
  var result = { renderOver: renderOver, show: show, finishAsk: finishAsk, finishCancel: finishCancel };
  return result;
});
