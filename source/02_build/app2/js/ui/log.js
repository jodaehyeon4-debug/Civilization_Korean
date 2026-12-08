/* ui/log.js — 전황 일지 = 닫힌 서랍(07_ux_plan 4.5.4, 소유 B2)
 *   st.log(엔진 기록 최근 60개)를 한 줄 문장으로. 내가 볼 수 있는 일만(안개). 턴마다 묶고, 턴을 마친 세력의 인장이 찍힌다.
 *   기본 닫힘(모든 크기). W·M: 왼쪽 가장자리 탭 [일지](48×120) → 폭 340 서랍(#a2-drawer-log)이 지도 위로. N: 메뉴 [전황 일지]·소식함 [일지 전체].
 *   서랍 머리: [우리 세력] [모두] 거르기. 덮개·판이 열리면 서랍은 닫힌다(a2_main openOver). L 키.
 */
K.define("a2log", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  function LT(k, def) { return C.t("W23.log." + k, def); }
  var el = K.el;
  var I = K.require("icons");
  var drawer, tab, list, stamps = [], isOpen = false, mineOnly = false, fb = {};

  function build() {
    var old = document.getElementById("a2-log");
    if (old) { old.textContent = ""; old.hidden = true; }
    var a2 = document.getElementById("a2");
    tab = document.getElementById("a2-log-tab");
    if (!tab) {
      tab = el("button", { type: "button", id: "a2-log-tab", class: "a2-ldr-tab", "aria-controls": "a2-drawer-log", "aria-expanded": "false", "aria-label": LT("title", "활동 일지") + " 열기" },
        I.node("notebook", 24), el("span", { class: "a2-ldr-tab__t", text: LT("tab", "일지") }));
      tab.addEventListener("click", function () { toggle(); });
      a2.appendChild(tab);
    }
    drawer = document.getElementById("a2-drawer-log");
    if (!drawer) {
      drawer = el("section", { id: "a2-drawer-log", class: "a2-ldr", role: "region", "aria-label": LT("title", "활동 일지"), hidden: "" });
      a2.appendChild(drawer);
    }
    drawer.textContent = "";
    fb.mine = C.ui.btn({ kind: "secondary", label: LT("mine", "우리 세력"), class: "a2-ldr__f", pressed: false, onClick: function () { setFilter(true); } });
    fb.all = C.ui.btn({ kind: "secondary", label: LT("all", "모두"), class: "a2-ldr__f", onClick: function () { setFilter(false); } });
    var head = el("div", { class: "a2-ldr__head" },
      el("h2", { class: "a2-ldr__h" }, I.node("notebook", 20), el("span", { text: LT("title", "활동 일지") })),
      C.ui.btn({ kind: "icon", icon: "close", label: "일지 닫기", class: "a2-ldr__close", onClick: function () { close(); } }));
    var filt = el("div", { class: "a2-ldr__filter", role: "group", "aria-label": "일지 거르기" }, fb.mine, fb.all);
    list = el("ol", { class: "a2-log__list a2-ldr__list", "aria-live": "off" });
    drawer.append(head, filt, list);
    syncFilter();
    if (!build._doc) {
      build._doc = true;
      document.addEventListener("pointerdown", function (e) {
        if (!isOpen || !drawer) return;
        if (drawer.contains(e.target) || tab.contains(e.target)) return;
        if (e.target.closest && e.target.closest(".k-scrim, .k-dialog, #a2-hud, #a2-newsbox")) return;
        close();
      }, true);
    }
  }
  function syncFilter() {
    if (!fb.mine) return;
    fb.mine.setAttribute("aria-pressed", String(mineOnly));
    fb.all.setAttribute("aria-pressed", String(!mineOnly));
  }
  function setFilter(m) { mineOnly = !!m; syncFilter(); render(); }
  function open() {
    if (!drawer || !C.st) return;
    if (C.over && C.closeOver) C.closeOver();
    var N = K.has("a2news") ? K.require("a2news") : null;
    if (N && N.close) N.close();
    isOpen = true;
    drawer.hidden = false;
    tab.setAttribute("aria-expanded", "true");
    document.getElementById("a2").classList.add("has-logdrawer");
    render();
    setTimeout(function () { var b = drawer.querySelector(".a2-ldr__close"); if (b) b.focus({ preventScroll: true }); }, 30);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    drawer.hidden = true;
    tab.setAttribute("aria-expanded", "false");
    document.getElementById("a2").classList.remove("has-logdrawer");
    if (document.activeElement && drawer.contains(document.activeElement)) tab.focus({ preventScroll: true });
  }
  function toggle() { if (isOpen) close(); else open(); }

  function visible(e) {
    var me = C.viewer, fog = C.fogArr || [];
    if (e.f === me || e.to === me || e.defF === me || e.from === me && e.t === "capture" || e.a === me || e.b === me || e.by === me) return true;
    switch (e.t) {
      case "start": case "event": case "war": case "eliminated": case "gameOver": case "wonderBuilt": case "eraUp": case "expo": case "satellite": return true;
      case "combat": case "capture": case "cityGained": case "built": return e.city != null && fog[e.city] === 2;
      case "routeOpened": return fog[e.to] === 2 && fog[e.from] === 2;
      case "merchantStopped": case "merchantGift": return e.f === me;
    }
    return false;
  }
  function mine(e) {
    var me = C.viewer;
    if (e.f == null && e.a == null && e.to == null) return true;      // 판 전체 일(사건·시작)
    return e.f === me || e.to === me || e.defF === me || e.from === me || e.a === me || e.b === me || e.by === me || e.owner === me;
  }
  function line(e) {
    var who = e.f != null ? C.fname(e.f) : "";
    switch (e.t) {
      case "start": return "판이 시작됐어요.";
      case "cityGained": return K.josa(who, "이") + " " + K.josa(C.cname(e.city), "을") + " " + (e.how === "culture" ? "문화로 끌어들였어요." : e.how === "newTown" ? "신도시로 얻었어요." : "개척했어요.");
      case "capture": return K.josa(who, "이") + " " + K.josa(C.cname(e.city), "을") + " 차지했어요" + (e.from >= 0 ? "(" + C.fname(e.from) + "에게서)" : "") + "." + (e.firstCapital ? " 첫 도읍이 넘어갔어요." : "");
      case "combat":
        var tgt = e.target === "unit" ? (e.defF != null ? C.fname(e.defF) + " " : "") + (C.UT[e.defT] || "부대") : (e.owner >= 0 ? C.fname(e.owner) + " " : "주인 없는 고을 ") + "수비대";
        return who + " " + K.josa((C.UT[e.ut] || "부대"), "이") + " " + C.cname(e.city) + "의 " + K.josa(tgt, "을") + " 공격: 상대 −" + e.defDmg + (e.atkDmg ? ", 공격 쪽 −" + e.atkDmg : "") + (e.defKilled ? " (물리침)" : "") + (e.atkKilled ? " (공격 부대 잃음)" : "");
      case "built": return K.josa(who, "이") + " " + C.cname(e.city) + "에 " + K.josa(C.facName(e.id, e.level), "을") + " 지었어요.";
      case "unitBuilt": return K.josa(who, "이") + " " + C.cname(e.city) + "에서 " + K.josa((e.ut === "merchant" ? C.t("W17.merchant." + e.mk + ".name", "상인") : C.UT[e.ut]), "을") + " 만들었어요.";
      case "wonderBuilt": return K.josa(who, "이") + " " + C.cname(e.city) + "에 " + K.josa(C.wonderName(e.id), "을") + " 완성했어요.";
      case "wonderLost": return C.fname(e.f) + "의 " + C.wonderName(e.id) + " 공사가 사라졌어요.";
      case "festival": return K.josa(who, "이") + " " + C.cname(e.city) + "에서 축제를 열었어요. 문화 +" + (e.cult || 6);
      case "techDone": return K.josa(who, "이") + " " + C.techName(e.tech) + " 연구를 마쳤어요.";
      case "eraUp": return K.josa(who, "이") + " " + e.era + "시대에 들어섰어요.";
      case "war": return K.josa(who, "이") + " " + C.fname(e.to) + "에 선전포고했어요." + (e.brokeAlliance ? " 동맹이 깨졌어요." : "");
      case "warWarning": return K.josa(who, "이") + " " + C.fname(e.to) + " 쪽 국경에 군사를 모으고 있어요.";
      case "truceEnd": return K.josa(C.fname(e.a), "와") + " " + C.fname(e.b) + "의 휴전이 끝났어요.";
      case "merchantStopped": return who + "의 상인이 " + (e.to != null ? K.josa(C.cname(e.to), "으로") + " 가다가 " : "") + "멈췄어요(" + C.why(e.why).replace(/\.$/, "") + ").";
      case "merchantGift": return who + "에게 보부상이 찾아왔어요(" + C.cname(e.city) + ").";
      case "routeOpened": return K.josa(who, "이") + " " + C.cname(e.from) + " → " + C.cname(e.to) + " 무역로를 열었어요(엽전 +" + e.gold + ").";
      case "routeClosed": return who + "의 " + C.cname(e.from) + " → " + C.cname(e.to) + " 무역로가 끊겼어요" + ({ war: "(전쟁)", homeLost: "(출발 고을을 잃음)", noTreaty: "(통상 조약 없는 세력의 고을이 됨)", eliminated: "" }[e.why] || "") + ".";
      case "event": var w = C.t("W14." + e.id, null); return "사건: " + (w && w.title ? w.title + " — " + w.situation : e.id);
      case "eventChoice": var w2 = C.t("W14." + e.id, null); return who + "의 선택: " + (w2 && w2.choices && w2.choices[e.choice] ? w2.choices[e.choice].label : "");
      case "policy": return K.josa(who, "이") + " " + C.policyName(e.id) + " 정책을 골랐어요.";
      case "dealDone": return K.josa(C.fname(e.from), "와") + " " + K.josa(C.fname(e.to), "이") + " 약속을 맺었어요: " + C.dealText((e.give || []).concat(e.get || [])).join(", ");
      case "contact": return K.josa(C.fname(e.a), "와") + " " + K.josa(C.fname(e.b), "이") + " 처음 만났어요.";
      case "eliminated": return C.fname(e.f) + "의 깃발이 내려졌어요.";
      case "capitalMoved": return K.josa(who, "이") + " 도읍을 " + K.josa(C.cname(e.city != null ? e.city : e.to), "으로") + " 옮겼어요.";
      case "expo": return K.josa(who, "이") + " 국토 박람회를 열었어요.";
      case "satellite": return K.josa(who, "이") + " 인공위성을 쏘아 올렸어요.";
      case "gameOver": return "판이 끝났어요.";
    }
    return null;
  }
  function entries() {
    var st = C.st;
    if (!st) return [];
    var out = [];
    for (var i = st.log.length - 1; i >= 0; i--) {
      var e = st.log[i];
      if (!e.t && e.type) e.t = e.type;
      if (!visible(e)) continue;
      if (mineOnly && !mine(e)) continue;
      var s = line(e);
      if (s) out.push({ turn: e.turn, text: s, e: e });
    }
    return out;
  }
  function latest() { var x = entries()[0]; return x ? x.text : ""; }

  function fill(host, max) {
    host.textContent = "";
    var es = entries();
    var turns = {};
    stamps.forEach(function (s) { (turns[s.turn] = turns[s.turn] || []).push(s); });
    var byTurn = {};
    es.forEach(function (x) { (byTurn[x.turn] = byTurn[x.turn] || []).push(x); });
    var keys = Object.keys(Object.assign({}, byTurn, turns)).map(Number).sort(function (a, b) { return b - a; });
    if (!keys.length) { host.appendChild(el("li", { class: "a2-log__empty k-muted", text: C.t("W21.empty_log", "아직 기록할 일이 없어요.") })); return; }
    var n = 0;
    keys.forEach(function (t) {
      if (max && n >= max) return;
      var sl = el("span", { class: "a2-log__seals" });
      (turns[t] || []).forEach(function (s) { var sn = C.seal(s.f, 20, C.fname(s.f) + " 턴 마침"); if (s.isNew) { sn.classList.add("is-new"); } sl.appendChild(sn); });
      host.appendChild(el("li", { class: "a2-log__turn" }, el("span", { text: C.when(t) + " · 턴 " + t }), sl));
      (byTurn[t] || []).forEach(function (x) {
        if (max && n >= max) return;
        n++;
        var txt = el("span", { text: x.text });
        if (x.e.t === "event" && x.e.id) {
          // 사건 줄은 눌러서 카드("왜 이런 일이?")를 다시 볼 수 있다(선택지 없는 사건은 띠 알림으로만 지나가므로)
          var eb = el("button", { type: "button", class: "a2-log__ev", "aria-label": x.text + " — 왜 이런 일이? 보기" }, txt, el("span", { class: "a2-log__why", text: "왜?" }));
          eb.addEventListener("click", function (ev) { ev.stopPropagation(); K.require("a2sheets").eventCard(x.e.id, false); });
          txt = eb;
        }
        host.appendChild(el("li", { class: "a2-log__row" + (x.e.f === C.viewer ? " is-mine" : "") }, x.e.f != null && x.e.f >= 0 ? C.seal(x.e.f, 16) : I.node(x.e.t === "event" ? "day" : "help", 20), txt));
      });
    });
  }
  function render() { if (list && C.st && isOpen) fill(list, 80); }

  /** 턴 종료 인장 찍기(일지 첫 줄에 내려앉음) */
  function stamp(f) {
    if (!C.st) return;
    var turn = C.st.turn;
    // endTurn 뒤 st.turn 이 이미 다음 라운드일 수 있음 → 마지막 좌석이면 이전 턴
    if (C.st.cur <= f && turn > 1 && C.st.phase !== "over") turn = turn - 1;   // 라운드가 넘어갔으면 앞 턴에 찍음
    stamps.forEach(function (s) { s.isNew = false; });
    stamps.push({ f: f, turn: turn, isNew: !K.reducedMotion() });
    if (stamps.length > 200) stamps.shift();
  }
  function unstamp() { stamps.pop(); render(); }

  function renderOver(name, head, body) {
    head.append(el("h2", { text: LT("title", "활동 일지") }), el("p", { class: "a2-over__sub", text: LT("sub", "우리가 볼 수 있는 일만 적혀요. 봉수와 동맹이 시야를 넓혀 줘요.") }));
    var ol = el("ol", { class: "a2-log__list is-full" });
    fill(ol, 0);
    body.appendChild(ol);
  }
  function reset() { stamps = []; close(); }

  return { build: build, render: render, latest: latest, stamp: stamp, unstamp: unstamp, renderOver: renderOver, reset: reset, line: line,
    open: open, close: close, toggle: toggle, isOpen: function () { return isOpen; }, setFilter: setFilter };
});
