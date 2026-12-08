/* a1_inquiry.js — 탐구 카드 "왜 이 도시는 여기에?"(01_plan 앱1 4.6, 글 W4, 채점은 IDS_NOTE 결정)
 * 질문(그림) → 지도 증거 보기(레이어 2개 전환) → 이유 고르기(요인 7종 중 1~3개) → 설명(3문장) → 카드 수집
 * 채점: 정답 집합과 똑같이 고르면 지식 2, 일부만 맞으면 지식 1 + 다시 보기 힌트, 틀려도 설명은 보여 준다.
 * 지도가 보이도록 고을 시트 자리(세로: 아래 절반, 가로: 오른쪽 패널)에서 진행한다.
 */
K.define("a1inquiry", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var el = K.el;
  var cur = null;

  function pictureFor(key, card) {
    var a = card.answer;
    if (key === "36-신안군") return "a1_inq_mudflat";
    // 대전(교통·연구 단지)·세종(새로 만든 행정 도시)에 맞는 그림이 없어 그림 없이(강·평야 그림은 질문과 어긋남)
    if (key === "25-대전" || key === "29-세종") return null;
    if (a.indexOf("땅속 자원") >= 0 || key === "32-평창군") return "a1_inq_mountain";
    if (a.indexOf("항구·바다") >= 0) return "a1_inq_port";
    return "a1_inq_river";
  }
  var ALT = {
    a1_inq_river: "큰 강이 평야를 지나 바다로 가는 목판화풍 그림. 강가에 논과 마을이 있어요.",
    a1_inq_port: "깊은 만의 항구와 큰 배, 바닷가 공장 지대를 그린 목판화풍 그림",
    a1_inq_mountain: "눈 덮인 산줄기와 고원 밭, 산비탈 탄광 입구를 그린 목판화풍 그림",
    a1_inq_sea: "넓은 바다 위 바위섬과 갈매기를 그린 목판화풍 그림",
    a1_inq_mudflat: "서해 갯벌에서 조개를 캐는 사람들, 바닷가에 네모나게 나뉜 염전과 소금 더미, 섬을 잇는 다리를 그린 목판화풍 그림",
  };

  function open(key) {
    var card = C.t("W4." + key, null);
    if (!card) return;
    var u = C.D.byKey[key];
    var X = K.require("a1explore");
    var sh = X.sheet();
    X.setSheetMode("card");
    cur = { key: key, card: card, u: u, step: "question", picked: [], prevLayer: C.layer };
    C.MV.highlight([u], "select");
    C.MV.focus(u, { zoom: 0.5 });
    sh.setHead(el("div", { class: "a1-sheet__title" }, el("h3", { text: "탐구 카드" }), el("span", { class: "k-cs__sido", text: C.name(u) })));
    sh.setPeek(null);
    render();
    sh.open("half");
    sh.snap("half", true);
  }

  function stepper(n) {
    var names = ["질문", "증거", "고르기", "설명"];
    var ol = el("ol", { class: "a1-steps", "aria-label": "탐구 단계" });
    names.forEach(function (t, i) { ol.appendChild(el("li", { class: i < n ? "is-done" : i === n ? "is-on" : "", "aria-current": i === n ? "step" : null }, el("span", { class: "k-num", text: String(i + 1) }), t)); });
    return ol;
  }

  function render() {
    var X = K.require("a1explore"), sh = X.sheet(), ui = C.ui, card = cur.card, L = K.require("a1layers");
    var body = el("div", { class: "a1-inq" });
    if (cur.step === "question") {
      body.appendChild(stepper(0));
      body.appendChild(el("p", { class: "a1-inq__q", text: card.question }));
      var pic = pictureFor(cur.key, card);
      if (pic && C.img[pic]) body.appendChild(el("figure", { class: "a1-fig" }, el("img", { src: C.img[pic], alt: ALT[pic] })));
      body.appendChild(el("div", { class: "a1-inq__act" }, ui.btn({ kind: "primary", label: "지도에서 증거 보기", icon: "next", onClick: function () { cur.step = "evidence"; L.setLayer(card.evidence[0].layer); render(); } })));
    } else if (cur.step === "evidence") {
      body.appendChild(stepper(1));
      body.appendChild(el("p", { class: "a1-inq__lead", text: "아래 증거를 눌러 지도 보기를 바꿔 가며 " + C.name(cur.u) + " 둘레를 살펴보세요." }));
      var row = el("div", { class: "a1-inq__ev" });
      card.evidence.forEach(function (ev, i) {
        var w = C.t("W3." + ev.layer, { title: ev.layer });
        var on = C.layer === ev.layer;
        var b = el("button", { type: "button", class: "a1-evi", "aria-pressed": String(on) },
          K.require("icons").node(L.META[ev.layer] ? L.META[ev.layer].icon : "layer-terrain", 24),
          el("span", { class: "a1-evi__t" }, el("b", { text: "증거 " + (i + 1) + " · " + w.title }), el("span", { text: ev.text })));
        b.addEventListener("click", function () { L.setLayer(ev.layer); C.MV.focus(cur.u, { zoom: 0.5 }); cur.seen = cur.seen || {}; cur.seen[i] = 1; render(); });
        row.appendChild(b);
      });
      body.appendChild(row);
      body.appendChild(el("div", { class: "a1-inq__act" }, ui.btn({ kind: "primary", label: "이유 고르기", icon: "next", onClick: function () { cur.step = "choose"; render(); } })));
    } else if (cur.step === "choose") {
      body.appendChild(stepper(2));
      body.appendChild(el("p", { class: "a1-inq__q", text: card.question }));
      body.appendChild(el("p", { class: "a1-inq__lead", text: "알맞은 까닭을 모두 골라 보세요. 하나일 수도, 여러 개일 수도 있어요(세 개까지)." }));
      var grid = el("div", { class: "a1-factors", role: "group", "aria-label": "까닭 고르기" });
      C.A.FACTORS.forEach(function (f) {
        var on = cur.picked.indexOf(f) >= 0;
        var b = el("button", { type: "button", class: "a1-factor", "aria-pressed": String(on) }, on ? K.require("icons").node("check", 20) : el("span", { class: "a1-factor__box", "aria-hidden": "true" }), el("span", { text: f }));
        b.addEventListener("click", function () {
          var i = cur.picked.indexOf(f);
          if (i >= 0) cur.picked.splice(i, 1);
          else if (cur.picked.length < 3) cur.picked.push(f);
          else { C.note("세 개까지 고를 수 있어요. 하나를 빼고 골라 주세요.", { kind: "warn", ms: 2400 }); return; }
          render();
          var again = document.querySelectorAll(".a1-factor");
          for (var k = 0; k < again.length; k++) if (again[k].textContent.indexOf(f) >= 0) again[k].focus({ preventScroll: true });
        });
        grid.appendChild(b);
      });
      body.appendChild(grid);
      var ok = ui.action({ kind: "primary", label: "확인", icon: "check", disabled: !cur.picked.length, reason: "까닭을 하나 이상 골라 주세요", onClick: function () { grade(); } });
      body.appendChild(el("div", { class: "a1-inq__act" }, el("button", { type: "button", class: "k-btn k-btn--quiet", onclick: function () { cur.step = "evidence"; render(); } }, "증거 다시 보기"), ok));
    } else if (cur.step === "explain") {
      body.appendChild(stepper(3));
      var r = cur.result;
      var good = r.exact;
      var res = el("div", { class: "k-explain " + (good ? "is-right" : "is-wrong") }, K.require("icons").node(good ? "check" : r.score ? "warn" : "close", 24),
        el("p", {}, el("span", { class: "k-explain__h", text: good ? "맞아요" : r.score ? "일부만 맞았어요" : "아니에요" }),
          "알맞은 까닭: " + r.answer.join(", ") + (r.gain ? " · 지식 +" + r.gain : "")));
      body.appendChild(res);
      if (!good) body.appendChild(el("p", { class: "a1-inq__hint" }, el("b", { text: "다시 보기 " }), card.hint));
      var ex = el("div", { class: "a1-inq__exp" });
      card.explain.forEach(function (s) { ex.appendChild(el("p", { text: s })); });
      body.appendChild(ex);
      body.appendChild(el("div", { class: "a1-inq__act" }, ui.btn({ kind: "primary", label: "카드 수집", icon: "notebook", onClick: done })));
    }
    sh.setBody(body);
    if (sh.bodyEl) sh.bodyEl.scrollTop = 0;
  }

  function grade() {
    var S = C.S;
    if (C.teacher || !S) cur.result = C.A.scoreCard(cur.key, cur.picked);
    else { cur.result = C.A.finishCard(S, cur.key, cur.picked); C.save(); C.refreshHud(); }
    C.audio.play(cur.result.exact ? "correct" : "wrong");
    C.ui.live(cur.result.exact ? "맞아요. 탐구 카드를 모았어요." : "알맞은 까닭은 " + K.josa(cur.result.answer.join(", "), "이에요") + ".");
    cur.step = "explain";
    render();
    K.bus.emit("a1:card", { key: cur.key, score: cur.result.score });
  }
  function done() {
    var L = K.require("a1layers");
    if (!L.isOpen()) L.setLayer(null);
    else L.setLayer(cur.prevLayer || null);
    var u = cur.u;
    cur = null;
    K.require("a1explore").select(u, { snap: "peek" });
    C.note("탐구 카드를 답사 수첩에 모았어요.", { kind: "ok", ms: 2400, action: { label: "답사 수첩", onClick: function () { K.require("a1notebook").open("record"); } } });
  }

  return { open: open, pictureFor: pictureFor };
});
