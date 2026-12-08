/* ui/setup.js — 타이틀 · 판 설정(혼자 / 한 기기 여럿) · 설정 · 도움말(W20)
 *   모드 고르기는 게임 안이 아니라 타이틀에서(DESIGN 7장 원칙 3). 온라인 방은 room이 있을 때만 보인다.
 *   07 UX 개편(C3): 수업 시간 3칸(30분 수업 18턴·45분 수업 30턴·길게 45턴) · 수업 초점 목표 3종 · 칠판 모드 토글·권함 · 단축키 표
 *   GRAND(2026-12-08): 판 길이에 "자유 대전" 묶음(큰 판 90턴 · 끝까지 = 턴 제한 없음) — 수업 시간과 상관없이 오래 하는 판
 *   timeChoice({value,onChange}) — 판 길이 고르기(lobby.js도 씀), timeMode(값) → {mode, noLimit}
 */
K.define("a2setup", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var FAC = ["hyeonmu", "cheongryong", "baekho", "jujak"];
  var PERSONA = { hyeonmu: "과학·수비형", cheongryong: "무역형", baekho: "공격형", jujak: "문화형" };
  var TRAIT = { hyeonmu: "연구소 비용 −25%, 성곽 방어 +1", cheongryong: "무역로 한도 +1, 바닷길 무역로 엽전 +1",
    baekho: "부대 만드는 비용 −15%, 고을을 차지하면 엽전 +10", jujak: "문화 +15%, 축제 비용 −30%" };
  var HOME = { sabang: ["서울", "강릉", "광주", "부산"], inland: ["원주", "안동", "전주", "진주"], random: ["무작위", "무작위", "무작위", "무작위"] };

  function homeName(preset, i) {   // 출발 고을은 엔진 규칙(E.rules.PRESETS)에서 읽음
    var P = C.E && C.E.rules.PRESETS[preset];
    if (!P) return HOME[preset] ? HOME[preset][i] : "무작위";
    var k = P[i], c = C.D.cities.find(function (x) { return x.key === k; });
    // 옛 광주광역시 자리(24-광주)는 경기 광주시와 헷갈리지 않게 "호남 광주"로 적음(글만)
    return c ? (c.key === "24-광주" ? "호남 광주" : c.name) : k.split("-")[1];
  }
  function presetLabel(preset, def) {
    var P = C.E && C.E.rules.PRESETS[preset];
    if (!P) return def;
    return def.split("(")[0] + "(" + P.map(function (k, i) { return homeName(preset, i).replace(/(시|군)$/, ""); }).join("·") + ")";
  }
  function T(path, def, vars) { return C.t(path, def, vars); }
  /** "엽전 +1"의 "+1"만 다음 줄로 떨어지지 않게 수치 앞 띄어쓰기를 줄바꿈 없는 칸으로(09 검수 #17) */
  function glueNum(s) { return String(s || "").replace(/ ([+\u2212\-]?\d)/g, "\u00a0$1"); }
  function Rep() { return K.require("a2report"); }

  /* ================================================================ 수업 시간 · 수업 목표 고르기 (카드형 라디오) */
  var TIME_DEF = {
    lesson: { title: "30분 수업", turns: 18, desc: "한 수업 시간에 끝나요. 승부가 빨리 나요." },
    quick: { title: "45분 수업", turns: 30, desc: "수업 한 시간을 넉넉히 써요. 지금까지의 빠른 판이에요." },
    standard: { title: "긴 수업", turns: 45, desc: "여러 시간에 걸쳐 이어서 해요." },
    // 자유 대전(GRAND 2026-12-08): 수업 시간과 상관없이 오래. grand_free = 큰 판 + 턴 제한 없음(엔진 newGame noLimit)
    grand: { title: "큰 판", turns: 90, desc: "네 가지 승리를 끝까지 겨뤄요." },
    grand_free: { title: "끝까지", turns: 0, desc: "누군가 네 가지 승리 중 하나를 이룰 때까지 해요." }
  };
  var LESSON_TIMES = ["lesson", "quick", "standard"], FREE_TIMES = ["grand", "grand_free"];
  /** 판 길이 고르기 값 → 엔진 newGame 인자 {mode, noLimit} (grand_free는 화면에서만 쓰는 값) */
  function timeMode(v) { return v === "grand_free" ? { mode: "grand", noLimit: true } : { mode: v, noLimit: false }; }
  function engMode(m) { return m === "grand_free" ? "grand" : m; }
  function modeTurns(m) {
    var M = C.E && C.E.rules && C.E.rules.MODES && C.E.rules.MODES[engMode(m)];
    return M && M.turns || TIME_DEF[m].turns;
  }
  function hasMode(m) {
    var M = C.E && C.E.rules && C.E.rules.MODES && C.E.rules.MODES[engMode(m)];
    return !!M && (m !== "grand_free" || !!M.noLimitTurns);
  }
  /** 판 길이 이름(이어 하기 단추·도움말용): 상태 st → "큰 판" 등 */
  function modeName(st) {
    if (!st || !st.mode) return "";
    var k = st.mode === "grand" && st.noLimit ? "grand_free" : st.mode;
    return TIME_DEF[k] ? T("W24.time." + k + "_name", TIME_DEF[k].title) : "";
  }
  /** 카드형 라디오: options [{value, title, sub, desc, disabled, reason, label}] */
  function pickCards(o) {
    var name = o.name || K.uid("pk");
    var fs = el("fieldset", { class: "k-choice a2-pick" + (o.cls ? " " + o.cls : "") }, o.legend ? el("legend", { class: "k-choice__legend", text: o.legend }) : null);
    var row = el("div", { class: "a2-pick__row" });
    var inputs = [];
    o.options.forEach(function (op) {
      var input = el("input", { type: "radio", name: name, value: op.value });
      input.checked = op.value === o.value;
      if (op.disabled) { input.disabled = true; }
      input.addEventListener("change", function () { if (input.checked && o.onChange) o.onChange(op.value); });
      inputs.push(input);
      row.appendChild(el("label", { class: "k-choice__opt a2-pick__opt" + (op.disabled ? " is-off" : ""), title: op.disabled ? op.reason || "" : null },
        input, I.node("check", 20),
        el("span", { class: "a2-pick__tx" },
          el("span", { class: "a2-pick__t" }, el("span", { class: "a2-pick__n", text: op.title }), op.sub ? el("span", { class: "a2-pick__sub k-num", text: op.sub }) : null),
          op.desc ? el("span", { class: "a2-pick__d", text: op.desc }) : null)));
    });
    fs.appendChild(row);
    return { el: fs, get: function () { var c = fs.querySelector("input:checked"); return c ? c.value : null; },
      set: function (v) { inputs.forEach(function (i) { i.checked = i.value === String(v); }); } };
  }
  /** 판 길이 고르기: "수업 시간" 묶음 3칸(lesson|quick|standard) + "자유 대전" 묶음 2칸(grand · grand_free).
   *  두 묶음은 한 라디오 무리(같은 name). 값 = 엔진 모드 이름, grand_free만 화면 값(timeMode()로 {mode:"grand", noLimit:true}). */
  function timeChoice(o) {
    o = o || {};
    var name = o.name || K.uid("tm");
    function opt(m) {
      var d = TIME_DEF[m], n = modeTurns(m), off = !hasMode(m);
      return { value: m, title: T("W24.time." + m + "_name", d.title),
        sub: m === "grand_free" ? T("W24.time.grand_free_sub", "제한 없음") : n + "턴",
        desc: off ? "" : T("W24.time." + m + "_desc", d.desc), disabled: off, reason: "이 버전에서는 아직 쓸 수 없어요." };
    }
    var value = o.value && hasMode(o.value) ? o.value : (hasMode("lesson") ? "lesson" : "quick");
    var a = pickCards({ legend: T("W24.time.label", "수업 시간"), name: name, value: value, options: LESSON_TIMES.map(opt), cls: "a2-pick--time", onChange: o.onChange });
    var free = FREE_TIMES.filter(hasMode);
    var b = free.length ? pickCards({ legend: T("W24.time.group_free", "자유 대전"), name: name, value: value, options: free.map(opt), cls: "a2-pick--time a2-pick--free", onChange: o.onChange }) : null;
    var wrap = el("div", { class: "a2-timeg" + (b ? " has-free" : "") }, a.el, b ? b.el : null);
    return { el: wrap, value: value,
      get: function () { return a.get() || (b && b.get()); },
      set: function (v) { a.set(v); if (b) b.set(v); } };
  }
  /** 수업 초점 목표: 없음 + 3종, 고른 것의 단계·교사용 설명을 아래에 */
  function goalChoice(o) {
    o = o || {};
    var detail = el("div", { class: "a2-goald", "aria-live": "polite" });
    function drawDetail(id) {
      detail.textContent = "";
      detail.hidden = !id;
      if (!id) return;
      var S = C.t("W24." + id + ".steps", {});
      var ul = el("ul", { class: "a2-goald__steps" }, Object.keys(S).map(function (k) { return el("li", {}, I.node("check", 20), el("span", { text: S[k] })); }));
      detail.append(ul, el("p", { class: "a2-goald__t k-muted", text: T("W24." + id + ".teacher", "") }),
        el("p", { class: "a2-goald__r k-muted", text: T("W24.goal_ui.reward", "목표를 이루면 도장을 받아요. 점수와 자원은 바뀌지 않아요.") }));
    }
    var opts = [{ value: "", title: T("W24.goal_ui.none", "고르지 않음") }].concat(Rep().goalIds().map(function (id) { return { value: id, title: Rep().goalName(id) }; }));
    var ch = pickCards({ legend: T("W24.goal_ui.label", "수업 초점 목표"), value: "", options: opts, cls: "a2-pick--goal", onChange: function (v) {
      drawDetail(v); if (o.onChange) o.onChange(v);
      if (v) setTimeout(function () { try { detail.scrollIntoView({ block: "center", behavior: K.reducedMotion && K.reducedMotion() ? "auto" : "smooth" }); } catch (e) {} }, 30);
    } });
    ch.el.appendChild(detail);
    drawDetail("");
    return ch;
  }

  /* ================================================================ 칠판 모드 */
  function chalkApply(on) {
    var root = document.documentElement;
    if (root.classList.contains("a2--chalk") !== !!on) {   // 총괄 앱(B2 applySettings)이 이미 맞췄으면 건드리지 않음
      root.classList.toggle("a2--chalk", !!on);
      try { C.ui.setTextScale((C.settings && C.settings.text) || 1, on ? 1 : 0); } catch (e) {}
    }
  }
  function chalkSet(on) {
    C.settings.chalk = !!on;
    C.applySettings();       // 저장 + (B2가 구현하면) 칠판 클래스·글자 배율 적용
    chalkApply(on);
  }
  function chalkRestore() {   // 저장된 설정이 있으면 되살림(C.settings 기본 값에 chalk가 없어도 읽음)
    if (C.settings.chalk === undefined) {
      try {
        var raw = K.require("store").get("ngf1.settings", null);
        if (raw && typeof raw === "object" && raw.chalk) C.settings.chalk = true;
      } catch (e) {}
    }
    if (C.settings.chalk) chalkApply(true);
  }
  function chalkAsked() { try { return !!K.require("store").get("ngf1.a2.chalkAsked", false); } catch (e) { return true; } }
  function chalkAskedSet() { try { K.require("store").set("ngf1.a2.chalkAsked", true); } catch (e) {} }

  function screen() {
    var s = document.getElementById("a2-screen");
    s.hidden = false;
    s.textContent = "";
    return s;
  }

  /* ================================================================ 타이틀 */
  function showTitle() {
    C.screen = "title";
    Rep();           // 수업 목표 줄(bus 걸기)이 게임 시작 전에 설치되도록
    chalkRestore();
    document.getElementById("a2").classList.remove("is-game");
    var s = screen();
    s.className = "a2-screen a2-title";
    var img = C.img.a2_title;
    var art = el("div", { class: "a2-title__art" }, img ? el("img", { src: img, alt: "" }) : null);
    var ui = C.ui;
    var saves = C.savedGames();
    var menu = el("div", { class: "a2-title__menu" });
    menu.appendChild(ui.btn({ kind: "primary", icon: "next", label: "혼자 하기", class: "a2-title__b", onClick: function () { showSetup("solo"); } }));
    menu.appendChild(ui.btn({ kind: "secondary", icon: "morale", label: "함께 하기: 한 기기", class: "a2-title__b", onClick: function () { showSetup("hotseat"); } }));
    var onlineSlot = el("div", { class: "a2-title__online", hidden: true });
    menu.appendChild(onlineSlot);
    menu.appendChild(ui.btn({ kind: "secondary", icon: "help", label: "처음 배우기", class: "a2-title__b", onClick: function () { C.startGame({ kind: "tutorial" }); } }));
    saves.forEach(function (sv) {
      var mn = sv.obj.state && sv.obj.state.mode !== "tutorial" ? modeName(sv.obj.state) : "";   // 판 길이(큰 판은 여러 시간에 걸쳐 이어 함)
      menu.appendChild(ui.btn({ kind: "secondary", icon: "notebook", label: "이어 하기 · " + (sv.kind === "hotseat" ? "한 기기" : sv.obj.state && sv.obj.state.mode === "tutorial" ? "배우기 판" : "혼자") + (mn ? " · " + mn : "") + " · 턴 " + sv.turn,
        class: "a2-title__b", onClick: function () { C.continueGame(sv.kind); } }));
    });
    var tools = el("div", { class: "a2-title__tools" },
      ui.btn({ kind: "quiet", icon: "help", label: "도움말", onClick: helpDialog }),
      ui.btn({ kind: "quiet", icon: "settings", label: "설정", onClick: settingsDialog }));
    var panel = el("div", { class: "a2-title__panel" },
      el("h1", { class: "a2-title__h", text: "문명: 한국" }),
      el("p", { class: "a2-title__p", text: "네 세력이 우리 국토의 고을을 넓히고, 특산물로 무역하고, 문화와 과학을 키우며 겨뤄요." }),
      el("ul", { class: "a2-title__seals", "aria-label": "네 세력" }, FAC.map(function (f) { return el("li", {}, ui.sealNode(f, 24), el("span", { text: C.FNAME[f] })); })),
      menu, chalkSuggest(), tools,
      el("p", { class: "a2-title__foot k-muted", text: "5학년 사회 · 국토의 위치와 영역, 지형, 기후, 인구, 산업, 교통" }));
    s.append(art, panel);
    // 온라인 방(room 있을 때만)
    var L = K.has("a2lobby") ? K.require("a2lobby") : null;
    if (L && L.available) {
      L.available().then(function (ok) {
        if (!ok || !onlineSlot.isConnected) return;
        onlineSlot.hidden = false;
        onlineSlot.appendChild(ui.btn({ kind: "secondary", icon: "alliance", label: "함께 하기: 온라인 방", class: "a2-title__b", onClick: function () { L.show(); } }));
      }).catch(function () {});
    }
    setTimeout(function () { var b = s.querySelector(".k-btn--primary"); if (b) b.focus({ preventScroll: true }); }, 40);
  }

  /* 큰 화면(폭 1700 이상 = 전자칠판 가능성)에서 처음 한 번만 칠판 모드를 권함(4.4.3) */
  function chalkSuggest() {
    if (window.innerWidth < 1700 || C.settings.chalk || chalkAsked()) return null;
    var row = el("div", { class: "a2-title__chalk", role: "group", "aria-label": T("W27.chalk.toggle", "칠판 모드") },
      el("p", { class: "a2-title__chalkt", text: T("W27.chalk.suggest", "전자칠판이면 칠판 모드를 켜 보세요") }),
      el("div", { class: "a2-title__chalka" },
        C.ui.btn({ kind: "secondary", label: T("W27.chalk.on", "켜기"), onClick: function () { chalkAskedSet(); chalkSet(true); showTitle(); } }),
        C.ui.btn({ kind: "quiet", label: "나중에", onClick: function () { chalkAskedSet(); row.remove(); } })));
    return row;
  }

  /* ================================================================ 판 설정 */
  function showSetup(kind) {
    C.screen = "setup";
    var s = screen();
    s.className = "a2-screen a2-setup";
    var ui = C.ui;
    // 기본 난이도는 "쉬움": 보통은 AI가 21~23턴에 승리 조건을 채워, 건물만 짓는 첫 판은 거의 지고 끝난다(최종 검토 모의 대국 — 06_fable_final.md).
    var cfg = { kind: kind, mode: hasMode("lesson") ? "lesson" : "quick", goal: "", difficulty: "easy", preset: "sabang", me: "hyeonmu",
      seats: FAC.map(function (f, i) { return { faction: f, kind: kind === "hotseat" ? (i < 2 ? "human" : "ai") : (i === 0 ? "human" : "ai"), name: kind === "hotseat" ? "사람 " + (i + 1) : "나", diff: null }; }) };
    var cards = el("div", { class: "a2-fcards", role: kind === "solo" ? "radiogroup" : null, "aria-label": kind === "solo" ? "내 세력" : null });

    function drawCards() {
      cards.textContent = "";
      FAC.forEach(function (f, i) {
        var seat = cfg.seats[i];
        var human = kind === "solo" ? cfg.me === f : seat.kind === "human";
        var src = C.img["a2_leader_" + f];
        var card = el("div", { class: "a2-fcard" + (human ? " is-human" : "") },
          el("div", { class: "a2-fcard__pic" }, src ? el("img", { src: src, alt: "" }) : null, el("span", { class: "a2-fcard__seal" }, ui.sealNode(f, 32, C.FNAME[f]))),
          el("div", { class: "a2-fcard__body" },
            el("h3", { class: "a2-fcard__n", text: C.FNAME[f] }),
            el("p", { class: "a2-fcard__l k-muted", text: C.t("W12." + f + ".leader", "") + " · " + PERSONA[f] + " · " + homeName(cfg.preset, i) }),
            el("p", { class: "a2-fcard__t", text: glueNum(TRAIT[f]) })));
        if (kind === "solo") {
          var b = el("button", { type: "button", class: "a2-fcard__pick", role: "radio", "aria-checked": String(human), "aria-label": C.FNAME[f] + " 고르기" },
            I.node(human ? "check" : "next", 20), el("span", { text: human ? "내 세력" : "이 세력으로" }));
          b.addEventListener("click", function () {
            cfg.me = f;
            cfg.seats.forEach(function (x) { x.kind = x.faction === f ? "human" : "ai"; });
            drawCards();
            var nb = cards.querySelector('[aria-checked="true"]'); if (nb) nb.focus();
          });
          card.appendChild(b);
        } else {
          var ch = ui.choice({ legend: "자리", name: "seat" + i, value: seat.kind, options: [{ value: "human", label: "사람" }, { value: "ai", label: "AI" }], onChange: function (v) { seat.kind = v; drawCards(); } });
          card.appendChild(ch.el);
          if (seat.kind === "human") {
            var fld = ui.field({ label: "이름", value: seat.name, maxLength: 8 });
            fld.input.addEventListener("input", function () { seat.name = fld.input.value.trim() || ("사람 " + (i + 1)); });
            card.appendChild(fld.el);
          }
        }
        cards.appendChild(card);
      });
    }
    drawCards();
    var time = timeChoice({ value: cfg.mode, onChange: function (v) { cfg.mode = v; drawTimeHint(); } });
    var timeHint = el("p", { class: "a2-setup__hint k-muted" });
    function drawTimeHint() {
      timeHint.textContent = cfg.mode === "lesson" ? "30분 수업에서는 AI 차례의 결과만 보여 줘요. 움직이는 모습을 보려면 판에서 [설정] → [AI 차례 보여 주기]를 [빠르게]로 바꿔요."
        : cfg.mode === "grand" || cfg.mode === "grand_free" ? T("W24.time.grand_save", "큰 판은 턴이 끝날 때마다 저절로 저장돼요. 다음 시간에 첫 화면의 [이어 하기]로 계속해요.") : "";
      timeHint.hidden = !timeHint.textContent;
    }
    drawTimeHint();
    time.el.appendChild(timeHint);
    var goal = goalChoice({ onChange: function (v) { cfg.goal = v; } });
    var diff = ui.choice({ legend: "AI 난이도", value: "easy", options: [{ value: "easy", label: "쉬움" }, { value: "normal", label: "보통" }, { value: "hard", label: "어려움" }], onChange: function (v) { cfg.difficulty = v; } });
    diff.el.appendChild(el("p", { class: "a2-setup__hint k-muted", text: "처음에는 쉬움을 권해요. 보통부터는 AI가 훨씬 빨리 자라요." }));
    var place = ui.choice({ legend: "출발 자리", value: "sabang", options: [{ value: "sabang", label: presetLabel("sabang", "사방(서울·강릉·광주·부산)") }, { value: "inland", label: presetLabel("inland", "내륙(원주·안동·전주·진주)") }, { value: "random", label: "무작위" }],
      onChange: function (v) { cfg.preset = v; drawCards(); } });
    var err = el("p", { class: "a2-setup__err", role: "alert", hidden: true });
    // 시작 바 왼쪽 요약(09 검수 #17): 아래로 내려야 보이던 AI 난이도·출발 자리를 시작 전에 늘 보이게. 누르면 그 칸으로
    var opts = el("div", { class: "a2-setup__opts" }, diff.el, place.el);
    var sumB = el("button", { type: "button", class: "a2-setup__sum" });
    sumB.addEventListener("click", function () {
      try { opts.scrollIntoView({ block: "center", behavior: K.reducedMotion && K.reducedMotion() ? "auto" : "smooth" }); } catch (e) {}
      var c = opts.querySelector("input:checked"); if (c) setTimeout(function () { c.focus({ preventScroll: true }); }, 250);
    });
    function pickedText(fs) { var c = fs.querySelector("input:checked"), l = c && c.closest("label"); return l ? l.textContent.trim().split("(")[0] : ""; }
    function drawSum() {
      sumB.textContent = "";
      sumB.append(el("span", { class: "a2-setup__sumt", text: T("WD.setup.sum", "", { diff: pickedText(diff.el), place: pickedText(place.el) }) }),
        el("span", { class: "a2-setup__sumc" }, el("span", { text: T("WD.setup.change", "") }), I.node("chevron-down", 20)));
    }
    var start = ui.btn({ kind: "primary", icon: "next", label: "시작", class: "a2-setup__go", onClick: function () {
      var humans = cfg.seats.filter(function (x) { return x.kind === "human"; }).length;
      if (kind === "hotseat" && humans < 2) { err.hidden = false; err.textContent = "한 기기로 함께 하려면 사람 자리가 둘 이상이어야 해요."; return; }
      if (cfg.mode === "lesson" && cfg.difficulty === "hard") { err.hidden = false; err.textContent = "30분 수업은 쉬움이나 보통으로 해요. 어려움은 45분 수업이나 긴 수업에서 골라요."; return; }
      function go() {
        var tm = timeMode(cfg.mode);
        // 30분 수업: AI 연출 기본 "결과만"은 C.aiSpeed()가 그 판에서만 적용(설정을 바꿔 저장하지 않음). 큰 판은 "보통"(MODES.grand.aiShow)
        C.startGame({ kind: kind, mode: tm.mode, noLimit: tm.noLimit || undefined, difficulty: cfg.difficulty, preset: cfg.preset, lessonGoal: cfg.goal || null,
          seats: cfg.seats.map(function (x) { return x.kind === "human" ? { faction: x.faction, kind: "human", name: x.name } : { faction: x.faction, kind: "ai" }; }) });
        // 판 만들기(a2_main startGame)가 lessonGoal을 아직 안 넘기면 여기서 상태에 직접 적음(없는 게 정상이면 건드리지 않음)
        if (cfg.goal && C.st && !C.st.lessonGoal) { C.st.lessonGoal = cfg.goal; Rep().updateGoalBar(); }
      }
      // 저장 칸은 혼자·한 기기마다 하나 → 이어 하던 큰 판이 있으면 새 판이 그 기록을 덮어씀을 먼저 알림
      var old = C.savedGames().filter(function (sv) { return sv.kind === kind && sv.obj.state && sv.obj.state.mode === "grand" && sv.obj.state.phase !== "over"; })[0];
      if (!old) { go(); return; }
      ui.confirm({ title: T("W24.time.grand_over_title", "이어 하던 큰 판이 있어요"),
        message: T("W24.time.grand_over", "새 판을 시작하면 저장된 큰 판(턴 {turn}) 기록이 지워져요.", { turn: old.turn }),
        ok: T("W24.time.grand_over_ok", "새 판 시작"), cancel: T("W24.time.grand_over_no", "그대로 두기") }).then(function (yes) { if (yes) go(); });
    } });
    s.append(
      el("div", { class: "a2-setup__in" },
        el("div", { class: "a2-setup__top" },
          ui.btn({ kind: "icon", icon: "back", label: "타이틀로", onClick: showTitle }),
          el("h2", { text: kind === "solo" ? "혼자 하기" : "함께 하기 · 한 기기" })),
        el("p", { class: "a2-setup__lead", text: kind === "solo" ? "내 세력을 고르세요. 나머지 세 자리는 AI가 맡아요. AI 성격은 세력마다 정해져 있어요." : "자리마다 사람과 AI를 정하세요. 차례가 바뀔 때 기기를 넘겨요. 넘기는 동안 지도는 가려져요." }),
        cards,
        el("div", { class: "a2-setup__time" }, time.el),
        el("div", { class: "a2-setup__goal" }, goal.el),
        opts,
        err,
        el("div", { class: "a2-setup__foot" }, sumB, start)));
    drawSum();
    [diff.el, place.el].forEach(function (x) { x.addEventListener("change", drawSum); });
    setTimeout(function () { start.focus({ preventScroll: true }); }, 40);
  }

  /* ================================================================ 설정 */
  function settingsDialog() {
    var ui = C.ui, S = C.settings;
    var chalk = ui.toggle({ label: T("W27.chalk.toggle", "칠판 모드"), checked: !!S.chalk, onChange: function (v) { chalkAskedSet(); chalkSet(v); } });
    var chalkBox = el("div", { class: "a2-set__chalk" }, chalk.el, el("p", { class: "a2-set__d k-muted", text: T("W27.chalk.desc", "교실 뒤에서도 잘 보이게 글자와 테두리를 크게 해요.") }));
    var text = ui.choice({ legend: "글자 크기", value: String(S.text || 1), options: [{ value: "1", label: "보통" }, { value: "1.15", label: "크게" }, { value: "1.3", label: "더 크게" }],
      onChange: function (v) { S.text = +v; C.applySettings(); } });
    var lite = ui.toggle({ label: "화면 가볍게 보기(느린 기기·크롬북)", checked: !!S.lite, onChange: function (v) { S.lite = v; C.applySettings(); if (v) C.note(C.t("W21.lite_on", "가벼운 모드를 켰어요.")); } });
    var flat = ui.toggle({ label: "평면 지도로 보기(입체 효과 끄기)", checked: !!S.mode2d, onChange: function (v) { S.mode2d = v; C.applySettings(); if (v) C.note(C.t("W21.fallback_2d", "평면 지도로 보고 있어요.")); } });
    var quiet = ui.toggle({ label: "효과음 끄기(교실용)", checked: !!S.quiet, onChange: function (v) { S.quiet = v; C.applySettings(); } });
    var speed = ui.choice({ legend: "AI 차례 보여 주기", value: S.speed || "normal", options: [{ value: "normal", label: C.st && C.st.mode === "lesson" ? "보통(30분 수업은 결과만)" : "보통" }, { value: "fast", label: "빠르게" }, { value: "result", label: "결과만" }],
      onChange: function (v) { S.speed = v; C.applySettings(); } });
    ui.dialog({ title: "설정", body: [chalkBox, text.el, lite.el, flat.el, quiet.el, speed.el,
      el("div", { class: "a2-set__keys" }, ui.btn({ kind: "secondary", icon: "help", label: T("W27.keys.title", "단축키") + " 보기", onClick: function () { helpDialog("keys"); } }))],
      actions: [{ label: "닫기", kind: "primary", value: true, primary: true }] });
  }

  /* ================================================================ 도움말(W20) */
  function K_TABLE() {
    var KT = C.t("W27.keys", {}), head = KT.head || ["키", "하는 일"], rows = KT.rows || [];
    var t = el("table", { class: "a2-keys" });
    t.appendChild(el("thead", {}, el("tr", {}, el("th", { scope: "col", text: head[0] }), el("th", { scope: "col", text: head[1] }))));
    t.appendChild(el("tbody", {}, rows.map(function (r) { return el("tr", {}, el("th", { scope: "row" }, el("kbd", { text: r[0] })), el("td", { text: r[1] })); })));
    return el("div", { class: "a2-tablewrap" }, t);
  }
  function helpDialog(section) {
    var W = C.t("W20", {});
    var box = el("div", { class: "a2-help" });
    ["resource", "combat", "trade", "diplomacy", "victory", "length"].forEach(function (k, i) {   // length = 판 길이(수업 시간·자유 대전)
      var x = W[k];
      if (!x) return;
      var d = el("details", { class: "a2-help__d" }, el("summary", { text: x.title }), el("ul", {}, (x.lines || []).map(function (l) { return el("li", { text: l }); })));
      if (i === 0) d.open = true;
      box.appendChild(d);
    });
    var turnLines = ["턴이 시작되면 위쪽 자원 옆에 한 턴 수입이 +N으로 보여요. 자원을 눌러 내역을 봐요.", "고을을 눌러 개척하거나 공사를 넣고, 부대를 골라 옮기거나 공격해요.",
      "개척은 한 턴에 30분·45분 수업은 2번, 긴 수업과 큰 판은 1번 할 수 있어요. 「역참」과 「경부고속도로」를 연구하면 한 번씩 늘어요. 한 번에 식량 10과 엽전이 들어요.",
      "문화가 모이면 개척과 따로 [문화 개척]을 턴마다 한 번 할 수 있어요.",
      "오른쪽 아래 다음 행동 버튼이 지금 할 일을 글로 알려 줘요. 누르면 그 일로 가요. 할 일이 없으면 다음 계절로 넘어가요. [남은 일]을 누르면 이번 턴 할 일 목록이 열려요.",
      "왼쪽 아래 [기술]에서 연구를 고르고, [무역]에서 상인과 무역로를, [외교]에서 다른 세력과의 사이를, [공사]에서 지을 것을, [문화]에서 정책과 세계유산을 살펴요.",
      "실수했으면 오른쪽 아래 [되돌리기]로 이번 턴에 한 행동을 되돌릴 수 있어요."].map(function (l) { return el("li", { text: l }); });
    var turn = el("details", { class: "a2-help__d" }, el("summary", { text: "한 턴에 하는 일" }), el("ul", {}, turnLines));
    box.appendChild(turn);
    var kt = K_TABLE();
    var keys = el("details", { class: "a2-help__d", id: "a2-help-keys" }, el("summary", { text: T("W27.keys.title", "단축키") }), kt);
    box.appendChild(keys);
    if (section === "keys") {
      Array.prototype.forEach.call(box.querySelectorAll("details[open]"), function (d) { d.open = false; });
      keys.open = true;
      setTimeout(function () { try { keys.scrollIntoView({ block: "start" }); } catch (e) {} }, 60);
    }
    C.ui.dialog({ title: "도움말", body: box, actions: [{ label: "닫기", kind: "primary", value: true, primary: true }] });
  }

  return { showTitle: showTitle, showSetup: showSetup, settingsDialog: settingsDialog, helpDialog: helpDialog, timeChoice: timeChoice, timeMode: timeMode, modeName: modeName, goalChoice: goalChoice, pickCards: pickCards,
    chalkSet: chalkSet, chalkRestore: chalkRestore };
});
