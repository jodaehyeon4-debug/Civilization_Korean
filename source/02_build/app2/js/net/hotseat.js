/* net/hotseat.js — 혼자 하기(local: 사람1+AI3) · 한 기기 번갈아(hotseat) 세션 + 네트워크 공통 바탕
 * (01_plan 앱2 4.17·4.18·4.20·4.22, NET_API.md)
 *
 *   K.require("net.base")  : 작은 이벤트 통, 시계, 이름 다듬기, 행동 검사, 저장 도우미, 좌석 목록 만들기
 *   K.require("net.local") : create(mode:"local"|"hotseat", opts) → 세션 (NET_API.md 3장과 같은 모양)
 *
 * 엔진 규칙: 상태 변경은 E.apply / E.ai.runTurn 만. DOM 참조 없음(node 시험 가능).
 */
K.define("net.base", function (K) {
  "use strict";

  var SAVE_KEYS = { local: "ngf1.save.solo", hotseat: "ngf1.save.hotseat", host: "ngf1.save.host" };

  // 손님이 보낼 수 있는 행동(seat·tutorialStep·endAt(교사 마무리)은 호스트/로컬 전용)
  var GUEST_TYPES = {
    move: 1, attack: 1, settle: 1, cultureSettle: 1, queueAdd: 1, queueRemove: 1, queueMove: 1, buy: 1,
    research: 1, policy: 1, openRoute: 1, propose: 1, respond: 1, declareWar: 1, quizAnswer: 1,
    endTurn: 1, eventChoice: 1, disband: 1, merchantGoto: 1, warnWar: 1,
    unitHold: 1, researchGoal: 1   // 07 UX: 계속 지키기 · 연구 예약
  };

  function emitter() {
    var h = Object.create(null);
    return {
      on: function (evt, fn) {
        (h[evt] || (h[evt] = [])).push(fn);
        return function () { var a = h[evt]; if (!a) return; var i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); };
      },
      emit: function (evt, data) {
        var a = h[evt]; if (!a) return;
        a = a.slice();
        for (var i = 0; i < a.length; i++) {
          try { a[i](data); } catch (e) { if (typeof console !== "undefined") console.error("[net " + evt + "]", e); }
        }
      }
    };
  }

  function clock(c) {
    if (c) return c;
    return {
      now: function () { return Date.now(); },
      set: function (f, ms) { return setTimeout(f, ms); },
      clear: function (t) { clearTimeout(t); }
    };
  }

  function engine(opts) { return (opts && opts.engine) || K.require("engine"); }
  function store(opts) {
    if (opts && opts.store !== undefined) return opts.store;
    try { return K.has("store") ? K.require("store") : null; } catch (e) { return null; }
  }

  // 남이 친 이름: 제어·서식(보이지 않는) 문자 제거, 앞뒤 공백, 12자
  var BAD_CH = /[\u0000-\u001f\u007f-\u009f­؜ᅟᅠ᠎​-‏‪-‮⁠-⁯ㅤ﻿￰-￿]/g;
  function cleanName(s, def) {
    if (typeof s !== "string") return def || "";
    s = s.replace(BAD_CH, "").replace(/\s+/g, " ").trim();
    if (s.length > 12) s = Array.from(s).slice(0, 12).join("");
    return s || def || "";
  }

  // 받은 JSON 값 모양 검사(깊이·크기·종류). 통과하면 true.
  function plainJson(v, depth, budget) {
    budget = budget || { n: 0 };
    if (++budget.n > 200) return false;
    if (v === null) return true;
    var t = typeof v;
    if (t === "number") return isFinite(v);
    if (t === "boolean") return true;
    if (t === "string") return v.length <= 64;
    if (depth > 4 || t !== "object") return false;
    if (Array.isArray(v)) {
      if (v.length > 16) return false;
      for (var i = 0; i < v.length; i++) if (!plainJson(v[i], depth + 1, budget)) return false;
      return true;
    }
    var keys = Object.keys(v);
    if (keys.length > 12) return false;
    for (var k = 0; k < keys.length; k++) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,15}$/.test(keys[k]) || keys[k] === "__proto__" || keys[k] === "constructor" || keys[k] === "prototype") return false;
      if (!plainJson(v[keys[k]], depth + 1, budget)) return false;
    }
    return true;
  }

  // 손님 행동 정리: 모양 검사 + 허용 종류 + auto 플래그 제거. 실패 시 null
  function cleanAction(a, seat) {
    if (!a || typeof a !== "object" || Array.isArray(a)) return null;
    if (typeof a.type !== "string" || !GUEST_TYPES[a.type]) return null;
    if (!plainJson(a, 0)) return null;
    var s;
    try { s = JSON.stringify(a); } catch (e) { return null; }
    if (s.length > 800) return null;
    var b = JSON.parse(s);
    b.f = seat;
    delete b.auto;
    if (b.quiz && typeof b.quiz === "object") delete b.quiz.auto;
    return b;
  }

  function factionOrder(E) { return (E.rules && E.rules.FACTION_ORDER) || ["hyeonmu", "cheongryong", "baekho", "jujak"]; }

  // 저장(전체 상태 + 네트워크 메모). 실패해도 판은 계속.
  function save(E, st, key, meta, opts) {
    if (!key || !st) return false;
    var S = store(opts);
    if (!S) return false;
    try {
      var obj = E.save(st);
      if (meta) obj.net = meta;
      return !!S.set(key, obj);
    } catch (e) { return false; }
  }

  // resume 인자(여러 모양) → 상태
  function resumeState(E, r) {
    if (!r) return null;
    if (typeof r === "string") { try { r = E.load(r); } catch (e) { return null; } }
    if (r.fmt === "ngf-state") return r;
    if (r.state && r.state.fmt === "ngf-state") return r.state;
    return null;
  }

  function lastEndTurn(events) {
    if (!events) return false;
    for (var i = 0; i < events.length; i++) if (events[i] && (events[i].type === "turnEnd" || events[i].type === "gameOver")) return true;
    return false;
  }

  return {
    SAVE_KEYS: SAVE_KEYS, GUEST_TYPES: GUEST_TYPES, emitter: emitter, clock: clock, engine: engine, store: store,
    cleanName: cleanName, plainJson: plainJson, cleanAction: cleanAction, factionOrder: factionOrder,
    save: save, resumeState: resumeState, lastEndTurn: lastEndTurn
  };
});

K.define("net.local", function (K) {
  "use strict";
  var B = K.require("net.base");

  function create(mode, opts) {
    opts = opts || {};
    if (mode !== "local" && mode !== "hotseat") throw new Error("net.local: mode는 local 또는 hotseat이에요");
    var E = B.engine(opts), C = B.clock(opts.clock), bus = B.emitter();
    var FO = B.factionOrder(E);
    var aiDelay = opts.aiDelay == null ? 700 : opts.aiDelay;
    var gameMode = opts.gameMode || "standard";
    var saveKey = opts.saveKey !== undefined ? opts.saveKey : (gameMode === "tutorial" ? null : B.SAVE_KEYS[mode]);

    var st = B.resumeState(E, opts.resume);
    if (!st) {
      var seats = opts.seats;
      if (!seats) {
        seats = FO.map(function (f, i) { return { faction: f, kind: i === 0 ? "human" : "ai", name: i === 0 ? (opts.name || "") : undefined }; });
      }
      seats = seats.map(function (s, i) {
        var o = { faction: s.faction || FO[i], kind: s.kind === "ai" ? "ai" : "human" };
        if (s.name) o.name = B.cleanName(s.name);
        if (s.diff) o.diff = s.diff;
        return o;
      });
      var seed = opts.seed != null ? opts.seed : (Math.floor(Math.random() * 1e9) + 1);
      var ng = { seed: seed, mode: gameMode, preset: opts.preset || "sabang", difficulty: opts.difficulty || "normal", seats: seats };
      if (gameMode === "tutorial") ng.name = B.cleanName(opts.name || (seats[0] && seats[0].name) || "");
      if (opts.lessonGoal) ng.lessonGoal = opts.lessonGoal;   // 07 UX G3 수업 초점 목표
      if (opts.noLimit) ng.noLimit = true;                     // 큰 판 "끝까지"(턴 제한 없음)
      st = E.newGame(ng);
    }

    var ses = {
      mode: mode, role: "local", state: st, ver: 1, ep: 0, seats: [], mySeat: -1, viewSeat: -1, hidden: false,
      status: { phase: "lobby", role: "local", conn: true, code: null, emitOk: true, hostOk: true, peers: 1, why: null, msg: "" }
    };
    var started = false, closed = false, aiTimer = null, aiPaused = false, lastHuman = -1, handoffSeat = -1;

    function humanSeats(s) { var a = []; s.factions.forEach(function (F, i) { if (F.kind !== "ai" && F.alive !== false) a.push(i); }); return a; }
    function multiHuman() { return humanSeats(ses.state).length >= 2; }

    function refreshSeats() {
      var s = ses.state;
      ses.seats = s.factions.map(function (F, i) {
        return { seat: i, faction: F.id, kind: F.kind === "ai" ? "ai" : "human", plan: F.kind === "ai" ? "ai" : "host", name: B.cleanName(F.name || ""),
                 mine: F.kind !== "ai" && (mode === "local" || i === ses.mySeat), host: false, online: true, lost: false };
      });
      bus.emit("seats", ses.seats);
    }

    function setPhase() {
      var p = ses.state.phase === "over" ? "over" : (started ? "game" : "lobby");
      if (p !== ses.status.phase) { ses.status = Object.assign({}, ses.status, { phase: p }); bus.emit("status", ses.status); }
    }

    // 지금 차례가 사람이면 내 좌석으로. hotseat이고 직전 사람과 다르면 넘김 화면.
    function checkTurn() {
      var s = ses.state;
      if (s.phase === "over") { ses.hidden = false; return; }
      var F = s.factions[s.cur];
      if (F.kind === "ai") { scheduleAI(); return; }
      if (mode === "local") { ses.mySeat = s.cur; ses.viewSeat = s.cur; return; }
      // hotseat
      if (!multiHuman()) { ses.mySeat = s.cur; ses.viewSeat = s.cur; ses.hidden = false; lastHuman = s.cur; return; }
      if (s.cur !== lastHuman || ses.hidden) {
        if (handoffSeat === s.cur && ses.hidden) return;
        ses.hidden = true; handoffSeat = s.cur; ses.mySeat = -1;
        bus.emit("handoff", { seat: s.cur, name: B.cleanName(F.name || ""), faction: F.id });
      } else { ses.mySeat = s.cur; }
    }

    function changed(nst, events, cause, extra) {
      ses.state = nst; ses.ver++;
      var d = { state: nst, events: events || [], cause: cause, ver: ses.ver };
      if (extra) for (var k in extra) d[k] = extra[k];
      // 좌석 종류가 바뀌었으면 좌석 목록 갱신
      if (cause === "seat" || cause === "start") refreshSeats();
      checkTurn();
      bus.emit("state", d);
      setPhase();
      if (B.lastEndTurn(events) || cause === "ai") {
        var ok = B.save(E, nst, saveKey, { mode: mode }, opts);
        if (saveKey) bus.emit("saved", { key: saveKey, ok: ok });
      }
    }

    function scheduleAI() {
      if (closed || aiPaused || aiTimer || !started) return;
      var s = ses.state;
      if (s.phase === "over" || s.factions[s.cur].kind !== "ai") return;
      aiTimer = C.set(runAI, aiDelay);
    }
    function runAI() {
      aiTimer = null;
      if (closed || aiPaused) return;
      var s = ses.state;
      if (s.phase === "over" || s.factions[s.cur].kind !== "ai") return;
      var seat = s.cur, out;
      try { out = E.ai.runTurn(s); }
      catch (e) { bus.emit("error", { code: "aiError", msg: String(e && e.message || e) }); return; }
      changed(out.state, out.events, "ai", { actions: out.actions, seat: seat });
    }

    ses.on = bus.on;
    ses.start = function () {
      if (started || closed) return;
      started = true;
      refreshSeats();
      setPhase();
      checkTurn();
      bus.emit("state", { state: ses.state, events: [], cause: "start", ver: ses.ver });
      scheduleAI();
    };
    ses.canAct = function () {
      var s = ses.state;
      return started && !closed && !ses.hidden && s.phase !== "over" && s.factions[s.cur].kind !== "ai" && ses.mySeat === s.cur;
    };
    ses.send = function (a) {
      if (!started || closed) return Promise.resolve({ ok: false, why: "notReady" });
      if (ses.hidden) return Promise.resolve({ ok: false, why: "hidden" });
      var s = ses.state;
      if (!a || typeof a !== "object") return Promise.resolve({ ok: false, why: "badAction" });
      var act = Object.assign({}, a);
      if (act.type === "endAt") {
        // 교사 마무리(07 UX G1): 혼자·핫시트는 누구나, 차례와 상관없이(AI 차례 중에도). by = 지금 이 기기의 사람 좌석
        act.f = ses.mySeat >= 0 ? ses.mySeat : s.cur;
      } else if (act.type !== "seat" && act.type !== "tutorialStep") {
        if (s.factions[s.cur].kind === "ai") return Promise.resolve({ ok: false, why: "notYourTurn" });
        act.f = s.cur;
      }
      var r = E.apply(s, act);
      if (!r.ok) { bus.emit("reject", { why: r.why, action: act.type }); return Promise.resolve({ ok: false, why: r.why }); }
      changed(r.state, r.events, act.type === "seat" ? "seat" : "local");
      return Promise.resolve({ ok: true });
    };
    ses.ready = function () {
      if (!ses.hidden) return;
      ses.hidden = false; lastHuman = handoffSeat; ses.mySeat = handoffSeat; ses.viewSeat = handoffSeat; handoffSeat = -1;
      refreshSeats();
      bus.emit("state", { state: ses.state, events: [], cause: "handoff", ver: ses.ver });
    };
    ses.pauseAI = function (on) {
      aiPaused = !!on;
      if (aiPaused && aiTimer) { C.clear(aiTimer); aiTimer = null; }
      if (!aiPaused) scheduleAI();
    };
    ses.leave = function () {
      closed = true;
      if (aiTimer) { C.clear(aiTimer); aiTimer = null; }
      ses.status = Object.assign({}, ses.status, { phase: "closed" });
      bus.emit("status", ses.status);
      return Promise.resolve();
    };
    // 온라인 전용 메서드는 조용히 무시
    ses.chooseSeat = ses.setName = ses.takeOver = ses.configure = function () {};
    ses.assignSeat = function (seat, kind) {
      if (kind !== "ai" && kind !== "human") return Promise.resolve({ ok: false, why: "badKind" });
      var r = E.apply(ses.state, { type: "seat", seat: seat, kind: kind });
      if (r.ok) changed(r.state, r.events, "seat");
      return Promise.resolve({ ok: r.ok, why: r.why });
    };

    refreshSeats();
    // 첫 화면 기준 좌석: 첫 사람 좌석
    var hs = humanSeats(st);
    ses.viewSeat = hs.length ? hs[0] : -1;
    if (mode === "local") ses.mySeat = ses.viewSeat;
    return ses;
  }

  return { create: create };
});
