/* ui/lobby.js — 온라인 방(01_plan 4.19, NET_API.md): 방 만들기(호스트) · 코드로 들어가기(손님) · 대기실(좌석 고르기)
 *   room이 없으면 타이틀에 메뉴 자체가 안 보인다(net.onlineAvailable). 남이 친 이름은 textContent로만.
 *   판이 시작되면 C.attachSession(ses)로 게임 화면에 넘긴다(a2_main.js).
 */
K.define("a2lobby", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var FAC = ["hyeonmu", "cheongryong", "baekho", "jujak"];
  var ses = null, offs = [];

  function net() { return K.has("net") ? K.require("net") : null; }
  function available() { var N = net(); return N ? N.onlineAvailable() : Promise.resolve(false); }
  function msg(why) {
    var N = net();
    var map = { hostLost: "host_lost", noRoom: "room_unavailable", notFound: "room_code_wrong" };
    if (map[why]) return C.t("W21." + map[why], N && N.TEXT[why] || "");
    return (N && N.TEXT[why]) || "";
  }
  function screen() {
    var s = document.getElementById("a2-screen");
    s.hidden = false;
    s.textContent = "";
    s.className = "a2-screen a2-setup a2-lobby";
    return s;
  }
  function cleanup() { offs.forEach(function (f) { f(); }); offs = []; }

  function show() {
    C.screen = "lobby";
    cleanup();
    var s = screen(), ui = C.ui, N = net();
    var nameF = ui.field({ label: "내 이름", value: "", maxLength: 12, placeholder: "예: 3모둠" });
    var codeF = ui.field({ label: "방 코드(낱말 + 숫자 둘)", value: "", maxLength: 8, placeholder: "예: 바다 37" });
    var err = el("p", { class: "a2-setup__err", role: "alert", hidden: true });
    var preset = "sabang", diff = "easy", goal = "";   // 수업 판 AI 기본 쉬움(4.9 G1 — 혼자 하기 설정과 같게)
    var SU = K.require("a2setup");
    var timeCh = SU.timeChoice({ onChange: function (v) { mode = v; err.hidden = true; } });   // 수업 시간 3칸(07 C3)
    var mode = timeCh.value;
    var goalCh = SU.goalChoice({ onChange: function (v) { goal = v; } });   // 수업 초점 목표(G3)
    var diffCh = ui.choice({ legend: "AI 난이도", value: diff, options: [{ value: "easy", label: "쉬움" }, { value: "normal", label: "보통" }, { value: "hard", label: "어려움" }],
      onChange: function (v) { diff = v; err.hidden = true; } });
    diffCh.el.appendChild(el("p", { class: "a2-setup__hint k-muted", text: "빈자리를 맡는 AI예요. 처음에는 쉬움을 권해요." }));
    s.appendChild(el("div", { class: "a2-setup__in" },
      el("div", { class: "a2-setup__top" }, ui.btn({ kind: "icon", icon: "back", label: "타이틀로", onClick: function () { K.require("a2setup").showTitle(); } }), el("h2", { text: "함께 하기 · 온라인 방" })),
      el("p", { class: "a2-setup__lead", text: "선생님 기기에서 방을 만들고, 학생 기기에서 코드로 들어와요. 빈자리는 AI가 맡아요." }),
      nameF.el,
      el("div", { class: "a2-lobby__cols" },
        el("section", { class: "a2-col" }, el("h3", { class: "a2-h", text: "방 만들기" }),
          timeCh.el,
          goalCh.el,
          diffCh.el,
          ui.choice({ legend: "출발 자리", value: preset, options: [{ value: "sabang", label: "사방" }, { value: "inland", label: "내륙" }, { value: "random", label: "무작위" }], onChange: function (v) { preset = v; } }).el,
          err,
          ui.btn({ kind: "primary", icon: "next", label: "방 만들기", onClick: function () {
            if (mode === "lesson" && diff === "hard") { err.hidden = false; err.textContent = "30분 수업은 쉬움이나 보통으로 해요. 어려움은 45분 수업이나 긴 수업에서 골라요."; return; }
            host(nameF.value() || "선생님", { gameMode: mode, preset: preset, difficulty: diff, lessonGoal: goal || null });
          } })),
        el("section", { class: "a2-col" }, el("h3", { class: "a2-h", text: "코드로 들어가기" }), codeF.el,
          ui.btn({ kind: "secondary", icon: "next", label: "들어가기", onClick: function () {
            var c = N.parseCode(codeF.value());
            if (!c) { codeF.setError(C.t("W21.room_code_wrong", "방 코드를 확인해 주세요.")); return; }
            guest(nameF.value() || "손님", c);
          } })))));
  }

  function host(name, cfg) {
    var N = net();
    try {
      ses = N.create("host", { name: name, gameMode: cfg.gameMode, preset: cfg.preset, difficulty: cfg.difficulty, lessonGoal: cfg.lessonGoal || undefined, seatPlan: ["host", "open", "open", "open"] });
    } catch (e) { C.note(msg("joinFailed"), { kind: "warn" }); return; }
    wire();
    lobbyView();
  }
  function guest(name, code) {
    var N = net();
    try { ses = N.create("guest", { code: code, name: name, want: -1 }); } catch (e) { C.note(msg("joinFailed"), { kind: "warn" }); return; }
    wire();
    lobbyView();
  }
  function wire() {
    offs.push(ses.on("seats", function () { if (C.screen === "lobby") lobbyView(); }));
    offs.push(ses.on("status", function (st) { if (C.screen === "lobby") lobbyView(); }));
    offs.push(ses.on("error", function (e) { C.note(e.msg || msg(e.code), { kind: "warn" }); }));
    offs.push(ses.on("state", function (d) {
      if (C.screen === "lobby" && d.state) { var s0 = ses; cleanup(); C.attachSession(s0, d); }
    }));
    if (ses.start && ses.role === "guest") { /* 손님은 start 없음 */ }
  }

  function lobbyView() {
    if (!ses) return;
    var s = screen(), ui = C.ui, st = ses.status || {};
    var isHost = ses.role === "host";
    var list = el("ul", { class: "a2-seats" });
    (ses.seats || []).forEach(function (x, i) {
      var f = x.faction || FAC[i];
      var who = x.kind === "ai" ? "AI" : x.name ? x.name : x.kind === "open" ? "빈자리" : "";
      var row = el("li", { class: "a2-seat" + (x.mine ? " is-mine" : "") },
        ui.sealNode(f, 32, C.FNAME[f]),
        el("div", { class: "a2-seat__m" }, el("p", { class: "a2-seat__f", text: C.FNAME[f] + " · " + C.t("W12." + f + ".leader", "") }),
          el("p", { class: "a2-seat__n k-muted", text: who + (x.host ? " (방장)" : "") + (x.online === false && x.kind !== "ai" && x.kind !== "open" ? " · 연결 끊김" : "") })));
      if (!isHost && !x.mine && (x.kind === "open" || x.plan === "open") && !x.name) row.appendChild(ui.btn({ kind: "secondary", label: "이 자리", onClick: function () { ses.chooseSeat(i); } }));
      if (!isHost && x.mine) row.appendChild(ui.btn({ kind: "quiet", label: "비우기", onClick: function () { ses.chooseSeat(-1); } }));
      if (isHost && !x.host) {
        row.appendChild(ui.btn({ kind: "quiet", label: x.plan === "ai" ? "사람 자리로" : "AI로", onClick: function () { ses.assignSeat(i, x.plan === "ai" ? "open" : "ai"); } }));
      }
      list.appendChild(row);
    });
    var status = el("p", { class: "a2-lobby__st", role: "status" }, I.node(st.why ? "warn" : "check", 20),
      el("span", { text: " " + (st.msg || msg(st.why) || (st.phase === "connecting" ? C.t("W21.room_joining", "방에 들어가는 중이에요.") : isHost ? "학생들이 들어오기를 기다리고 있어요." : "선생님이 판을 시작하기를 기다리고 있어요.")) }));
    var body = el("div", { class: "a2-setup__in" },
      el("div", { class: "a2-setup__top" }, ui.btn({ kind: "icon", icon: "back", label: "방에서 나가기", onClick: function () { try { ses.leave(); } catch (e) {} ses = null; cleanup(); K.require("a2setup").showTitle(); } }),
        el("h2", { text: isHost ? "대기실 · 방장" : "대기실" })),
      el("div", { class: "a2-lobby__code" }, el("p", { class: "k-muted", text: "방 코드" }), el("p", { class: "a2-lobby__codev", text: st.code || "" })),
      status, list);
    if (st.phase === "hostLost") body.appendChild(ui.btn({ kind: "primary", label: C.t("W21.host_takeover", "이 기기에서 이어 하기"), onClick: function () { ses.takeOver(); } }));
    if (isHost) body.appendChild(el("div", { class: "a2-setup__foot" }, ui.btn({ kind: "primary", icon: "next", label: "판 시작", onClick: function () { ses.start(); } })));
    s.appendChild(body);
  }

  return { available: available, show: show };
});
