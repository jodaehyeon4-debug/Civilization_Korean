/* ui/undo.js — 「문명: 한국」 07 UX 개편: 같은 턴 되돌리기(4.7.4)
 * 소유: B2. K.require("a2undo").
 *   엔진 apply는 원본을 건드리지 않고 새 상태를 돌려주며 난수·일지도 상태 안에 있다 → 행동 전 상태를 쥐고 있다가 그대로 돌려놓으면
 *   재계산 없이 완전한 되돌리기(해시 같음). 같은 턴·같은 좌석 안에서 최대 30번.
 *   되돌릴 수 있는 행동: move settle(퀴즈 없이) cultureSettle queueAdd/Remove/Move buy research researchGoal policy merchantGoto openRoute disband unitHold
 *   끊는 행동(정보가 드러남): attack, 문제 풀이(quizAnswer·settle{quiz}), 외교(propose respond declareWar warnWar), eventChoice, endTurn, 핫시트 넘김
 *   온라인 방: 끔(버튼 숨김).
 * a2_main.js의 C.act가 before(a)/after(a, before, r)를 부른다. 상태가 바뀌면 C.hud.setUndo().
 */
K.define("a2undo", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var MAX = 30;
  var stack = [], why = null;
  var OK = { move: 1, settle: 1, cultureSettle: 1, queueAdd: 1, queueRemove: 1, queueMove: 1, buy: 1, research: 1, researchGoal: 1,
    policy: 1, merchantGoto: 1, openRoute: 1, disband: 1, unitHold: 1 };
  var BREAK = { attack: "combat", quizAnswer: "quiz", propose: "diplo", respond: "diplo", declareWar: "diplo", warnWar: "diplo",
    eventChoice: "event", endTurn: "turn", endAt: "turn" };
  var PASS = { tutorialStep: 1, seat: 1 };   // 상태에는 남지만 되돌리기 줄과 무관(튜토리얼 단계는 되돌린 뒤 다시 적음)

  function T(path, vars) { return C.t(path, "", vars); }
  function online() { return C.kind === "online" || !!C.ses; }
  function hud() { if (C.hud && C.hud.setUndo) try { C.hud.setUndo(state()); } catch (e) {} }

  function itemName(q) { try { return C.itemName(q); } catch (e) { return ""; } }
  function label(a, s) {
    var u = a.unit != null ? s.units.filter(function (x) { return x.id === a.unit; })[0] : null;
    var F = s.factions[a.f != null ? a.f : s.cur];
    var v = { unit: u ? C.unitName(u) : "", city: a.city != null ? C.cname(a.city) : "", tech: a.tech != null ? C.techName(a.tech) : "",
      policy: a.id ? C.policyName(a.id) : "", item: "" , from: "", to: "" };
    if (a.type === "queueAdd" && a.item) v.item = itemName(a.item);
    if ((a.type === "queueRemove" || a.type === "buy") && F && F.queue[a.idx]) v.item = itemName(F.queue[a.idx]);
    if (a.type === "openRoute" && u) { v.from = C.cname(u.home != null ? u.home : u.at); v.to = C.cname(u.at); }
    return T("W22.undo.action." + a.type, v) || T("W22.undo.btn");
  }
  function key() { var s = C.st; return s ? s.turn + ":" + s.cur : ""; }

  /** C.act가 apply 전에 부름 → 쌓을 준비(before 상태). 반환값을 after에 넘김 */
  function before(a) {
    if (online() || !C.st) return null;
    return { st: C.st, k: key() };
  }
  /** C.act가 apply 성공 뒤에 부름 */
  function after(a, tok, r) {
    if (!tok || !r || !r.ok) return;
    var t = a.type;
    if (PASS[t]) return;
    if (t === "settle" && a.quiz) { cut("quiz"); return; }
    if (OK[t]) {
      if (stack.length && stack[stack.length - 1].k !== tok.k) stack = [];
      stack.push({ st: tok.st, k: tok.k, label: label(a, tok.st), type: t });
      if (stack.length > MAX) stack.shift();
      why = null;
      hud();
      return;
    }
    cut(BREAK[t] || "turn");
  }
  /** 쌓인 것을 지우고 꺼짐(이유 코드: combat quiz diplo event turn pass) */
  function cut(code) { stack = []; why = code || null; hud(); }
  function clear() { stack = []; why = null; hud(); }

  function state() {
    if (online()) return { can: false, hidden: true, why: T("W22.undo.blocked.online") };
    var ok = stack.length > 0 && C.st && stack[stack.length - 1].k === key() && C.myTurn();
    if (stack.length && C.st && stack[stack.length - 1].k !== key()) { stack = []; why = why || "turn"; }
    if (ok) return { can: true, label: stack[stack.length - 1].label, hidden: false, n: stack.length };
    return { can: false, hidden: false, why: T("W22.undo.blocked." + (why || "empty")) || T("W22.undo.blocked.empty") };
  }

  function undo() {
    var s = state();
    if (!s.can) { if (s.why && !s.hidden) C.ui.live(s.why); return false; }
    var top = stack.pop();
    var tut = C.st.tutorial ? C.st.tutorial.step : null;
    C.st = top.st;
    if (tut != null && C.st.tutorial && C.st.tutorial.step !== tut) {
      try { var r = C.E.apply(C.st, { type: "tutorialStep", f: C.st.cur, step: tut }); if (r.ok) C.st = r.state; } catch (e) {}
    }
    C.mdest = null;
    if (C.sel.unit != null && !C.unitById(C.sel.unit)) { C.sel.unit = null; C.sel.city = null; if (C.sheets) C.sheets.close(); }
    else if (C.sel.unit != null) C.sel.city = C.unitById(C.sel.unit).at;
    if (C.syncMap) C.syncMap(true);
    if (C.refresh) C.refresh();
    if (C.sel.unit != null && C.selectUnit) C.selectUnit(C.sel.unit);
    if (C.save) C.save();
    C.ui.live(T("W22.undo.done", { action: top.label }) || top.label);
    K.bus.emit("a2:undo", top.type);
    hud();
    return true;
  }

  return { before: before, after: after, cut: cut, clear: clear, state: state, undo: undo };
});
