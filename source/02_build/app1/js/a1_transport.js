/* a1_transport.js — 교통 발달 6단계(01_plan 앱1 4.4, 글 W6)
 * 지식으로 해금: 1 옛길과 나루 → 2 철도(발걸음 +1) → 3 고속도로·터널(산 고을 비용 2→1) → 4 연안 여객선(먼 뱃길)
 * → 5 KTX(6개 선 정차 고을끼리 이웃, IDS_NOTE) → 6 하늘길(공항 고을끼리 이웃, 비용 2)
 */
K.define("a1transport", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var el = K.el;
  var EFFECT = {
    1: "육지로 이어진 이웃 고을로 걸어가요. 좁은 바다(해협)는 나룻배로 건너요(발걸음 2).",
    2: "하루 발걸음이 1 늘어요.",
    3: "산이 많은 고을도 발걸음 1로 갈 수 있어요.",
    4: "제주·울릉·옹진으로 가는 뱃길이 열려요(발걸음 3).",
    5: "KTX가 서는 고을끼리 바로 이어져요(발걸음 1).",
    6: "공항이 있는 고을끼리 바로 이어져요(발걸음 2).",
  };
  var dlg = null;

  function open() {
    if (!C.S) return;
    var body = el("div", { class: "a1-trans" });
    fill(body);
    dlg = C.ui.dialog({ title: "교통 발달", body: body, width: 520 });
  }
  function fill(body) {
    var S = C.S, A = C.A, ui = C.ui;
    body.textContent = "";
    body.appendChild(el("p", { class: "a1-trans__lead" }, "지식을 써서 다음 교통 단계를 열 수 있어요. 지금 가진 지식은 ", el("b", { class: "k-num", text: String(A.knowledge(S)) }), "이에요."));
    var ol = el("ol", { class: "a1-trans__list" });
    for (var n = 1; n <= 6; n++) (function (n) {
      var w = C.t("W6." + n, { name: n + "단계", text: "" });
      var done = n <= S.stage;
      var req = A.stageReq(S, n);
      var mark = el("span", { class: "a1-trans__no k-num", text: String(n) });
      var li = el("li", { class: "a1-trans__i" + (done ? " is-done" : "") + (n === S.stage + 1 ? " is-next" : "") }, mark,
        el("div", { class: "a1-trans__main" },
          el("p", { class: "a1-trans__n" }, w.name, done ? el("span", { class: "a1-trans__ok k-ui" }, K.require("icons").node("check", 20), "열림") : null),
          el("p", { class: "a1-trans__t", text: w.text }),
          el("p", { class: "a1-trans__fx k-ui" }, el("b", { text: "효과: " }), EFFECT[n] + (n > 1 ? " 필요한 지식 " + A.STAGE_COST[n] + "." : ""))));
      if (!done) {
        var b = ui.action({ kind: n === S.stage + 1 && req.ok ? "primary" : "secondary", label: n + "단계 열기", disabled: !req.ok, reason: req.reason, onClick: function () { unlock(n, body); } });
        li.querySelector(".a1-trans__main").appendChild(b);
      }
      ol.appendChild(li);
    })(n);
    body.appendChild(ol);
  }
  function unlock(n, body) {
    var r = C.A.unlockStage(C.S, n);
    if (!r.ok) { C.note(r.reason || "아직 열 수 없어요.", { kind: "warn" }); return; }
    C.save();
    C.audio.play("stamp");
    var w = C.t("W6." + n, { name: n + "단계" });
    C.note("교통 " + n + "단계 " + K.josa("「" + w.name + "」", "이") + " 열렸어요. 지식 −" + r.cost, { kind: "ok" });
    C.ui.live("교통 " + n + "단계가 열렸어요. " + EFFECT[n]);
    fill(body);
    K.require("a1explore").refreshAll({});
    // 새로 이어진 길이 보이도록 교통 레이어를 잠깐 켜 볼 수 있게
    K.bus.emit("a1:stage", n);
  }
  return { open: open, EFFECT: EFFECT };
});
