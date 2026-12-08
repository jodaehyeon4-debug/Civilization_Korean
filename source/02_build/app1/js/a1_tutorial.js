/* a1_tutorial.js — 첫 안내 5단계(01_plan 앱1 4.10, 글 W2) — 실제 지도 위에서
 * 1 지도 움직이기 → 2 이웃 고을 누르기 → 3 답사하기와 쪽지 → 4 레이어 하나 켜 보기 → 5 하루 마치기
 * 말풍선이 아니라 가장자리에 붙은 "안내 띠" + 대상에 먹선 테두리. 언제든 [안내 건너뛰기].
 * 띠는 상단 띠 바로 아래에 둔다(아래쪽은 고을 시트·하루 마치기 막대가 쓰는 자리라 가리지 않게).
 */
K.define("a1tutorial", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var el = K.el;
  var step = 0, offs = [], band = null, target = null;

  function start(force) {
    if (C.screen !== "map") return;
    if (C.settings.tutDone && !force) return;
    stopListen();
    step = 1;
    band = document.getElementById("a1-guide");
    render();
    band.hidden = false;
    document.documentElement.classList.add("a1-has-guide");
    listen();
  }
  function targetFor(n) {
    if (n === 3) return document.querySelector(".a1-peek__go .k-btn") || null;
    if (n === 4) return C.hud.rLayer;
    if (n === 5) return C.hud.endDay;
    return null;
  }
  function render() {
    var ui = C.ui;
    band.textContent = "";
    // 첫 문장 = 지금 할 일(또렷하게), 나머지 = 덧붙임(좁은 화면에서는 숨겨 지도를 덜 가림. 화면 읽기에는 전체를 읽어 줌)
    var full = C.t("W2." + step, "");
    var cut = full.indexOf(". ");
    var main = cut > 0 ? full.slice(0, cut + 1) : full, sub = cut > 0 ? full.slice(cut + 2) : "";
    band.append(
      el("span", { class: "a1-guide__no k-num", text: step + "/5", "aria-label": "안내 " + step + "단계, 모두 5단계" }),
      el("p", { class: "a1-guide__t" }, el("span", { class: "a1-guide__main", text: main }), sub ? el("span", { class: "a1-guide__sub", text: " " + sub }) : null),
      el("div", { class: "a1-guide__act" },
        ui.btn({ kind: "secondary", label: step < 5 ? "다음" : "마치기", onClick: next }),
        ui.btn({ kind: "icon", icon: "close", label: "안내 건너뛰기", class: "a1-guide__skip", onClick: finish })));
    setTarget(targetFor(step));
    C.ui.live("안내 " + step + "단계. " + C.t("W2." + step, ""));
  }
  function setTarget(t) {
    if (target) target.classList.remove("a1-target");
    target = t;
    if (target) target.classList.add("a1-target");
  }
  function next() {
    if (step >= 5) { finish(); return; }
    step++;
    render();
  }
  function goTo(n) { if (step && n > step) { step = n; render(); } else if (step === n) render(); }
  function listen() {
    var root = C.MV.root;
    var dragged = function () { if (step === 1) setTimeout(function () { goTo(2); }, 350); };
    root.addEventListener("pointerup", dragged);
    root.addEventListener("wheel", dragged, { passive: true });
    offs.push(function () { root.removeEventListener("pointerup", dragged); root.removeEventListener("wheel", dragged); });
    offs.push(K.bus.on("a1:select", function (d) { if (step <= 2 && d.reachable) goTo(3); else if (step === 3) setTarget(targetFor(3)); }));
    offs.push(K.bus.on("a1:sheet", function () { if (step === 3) setTimeout(function () { setTarget(targetFor(3)); }, 30); }));
    offs.push(K.bus.on("a1:quizdone", function () { if (step <= 3) goTo(4); }));
    offs.push(K.bus.on("a1:layer", function (l) { if (step === 4 && l) goTo(5); }));
    offs.push(K.bus.on("a1:dayend", function () { if (step === 5) finish(); }));
    offs.push(K.bus.on("a1:screen", function (s) { if (s !== "map") finish(true); }));
  }
  function stopListen() { offs.forEach(function (f) { f(); }); offs = []; }
  function finish(silent) {
    stopListen();
    setTarget(null);
    step = 0;
    if (band) band.hidden = true;
    document.documentElement.classList.remove("a1-has-guide");
    var first = !C.settings.tutDone;
    C.settings.tutDone = true;
    C.saveSettings();
    K.bus.emit("a1:tutdone", {});
    if (silent === true) return;
    // 출발 고을에 탐구 카드가 열려 있었다면(안내 중이라 미뤄 둔 알림) 지금 알려 줌
    var open = first && C.S ? Object.keys(C.S.cardsOpen).filter(function (k) { return !C.S.cards[k]; }) : [];
    if (open.length) C.note("안내를 마쳤어요. " + C.name(C.D.id(open[0])) + " 탐구 카드가 열려 있어요.", { kind: "ok", ms: 7000, action: { label: "카드 열기", onClick: function () { K.require("a1inquiry").open(open[0]); } } });
    else C.note("안내를 마쳤어요. 메뉴에서 언제든 다시 볼 수 있어요.", { kind: "info", ms: 2600 });
  }
  return { start: start, finish: finish, step: function () { return step; } };
});
