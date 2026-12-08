/* ui/news.js — 「문명: 한국」 07 UX 개편: 알림 통합(4.5.5) — 결정 / 위험 / 소식 / 확인
 * 소유: B2. K.require("a2news"). 옛 C.note·C.news·C.queueNews·지도자 대사 카드는 모두 여기로 온다(a2_main.js가 이어 줌).
 *
 *   결정(decide)  사건 선택지·외교 제안 → 인장 판이 1·2순위로 안내. 여기서는 도착 쪽지 1장 [답하기]만.
 *   위험(danger)  고을 잃음·선전포고·봉수 경보·승리 경쟁 → 쪽지 8초 + 소식함 맨 위(이번 턴)
 *   소식(news)    공사·연구 완료, 상인 도착, 무역로, 계절 사건, 첫 만남, 새 특산물 … → 턴 시작에 한 장으로 묶음
 *   확인(info)    거절 이유 같은 짧은 말. 소식함에 남기지 않음. 내 행동의 결과가 화면에 보이면 쪽지 없이 C.ui.live만(silent)
 *
 * 쪽지(.a2-note): #a2-notes, 상단바 아래 오른쪽(카드가 열리면 카드 왼쪽), 최대 2장(새 것이 위), 읽지 않아도 사라지고 턴을 막지 않음.
 * 소식함(#a2-newsbox): [소식 N](#a2-news-btn) · N 키. 이번 턴 → 지난 턴, 줄마다 [지도에서 보기]·[왜 이런 일이?]·[답하기], 맨 아래 [일지 전체].
 * 다른 좌석 차례(AI·핫시트 다른 사람)에 생긴 내 소식은 모아 두었다가 내 턴이 시작될 때 beginTurn()이 묶어서 보여 준다.
 */
K.define("a2news", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var notesEl, box, built = false;
  var items = {};      // 좌석 → [{id, turn, cat, kind, icon, text, city, ev, act, f, quote, read}]
  var pend = {};       // 좌석 → 아직 못 보여 준 항목(내 턴 시작에 묶음)
  var live = [];       // 떠 있는 쪽지 {el, item, timer, left, t0, close}
  var seq = 0, boxOpen = false, seen = {}, tally = {};
  var MAXN = 2, KEEP = 60;
  var MS = { info: 3600, news: 4000, decide: 8000, danger: 8000, bundle: 6000 };

  function T(path, vars) { return C.t(path, "", vars); }
  function st() { return C.st; }
  function list(seat) { return (items[seat] = items[seat] || []); }

  function build() {
    notesEl = document.getElementById("a2-notes");
    box = document.getElementById("a2-newsbox");
    if (!notesEl) { notesEl = el("div", { id: "a2-notes", class: "a2-notes", "aria-live": "polite" }); document.getElementById("a2").appendChild(notesEl); }
    if (!box) { box = el("section", { id: "a2-newsbox", class: "a2-newsbox", hidden: "" }); document.getElementById("a2").appendChild(box); }
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", T("W23.box.title") || "소식");
    if (built) return;
    built = true;
    document.addEventListener("pointerdown", function (e) {
      if (!boxOpen) return;
      var nb = document.getElementById("a2-news-btn");
      if (box.contains(e.target) || (nb && nb.contains(e.target)) || (notesEl && notesEl.contains(e.target))) return;
      if (e.target.closest && e.target.closest(".k-scrim, .k-dialog")) return;
      closeBox();
    }, true);
  }

  /* ================================================================ 항목 넣기 */
  /** push(글, {cat:"info"|"news"|"danger"|"decide", kind:"ok"|"warn", icon, ms, action:{label,onClick}, city, ev, seat, silent, defer, store, f, quote})
   *  돌려줌: {el, close()} (옛 ui.toast 모양 호환) */
  function push(text, o) {
    o = o || {};
    if (!text) return null;
    if (!built) build();
    var s = st();
    var cat = o.cat || "info";
    var seat = o.seat != null ? o.seat : C.viewer;
    var it = { id: ++seq, turn: s ? s.turn : 0, cat: cat, kind: o.kind || (cat === "danger" ? "warn" : ""), icon: o.icon || null, text: String(text),
      city: o.city != null && o.city >= 0 ? o.city : null, ev: o.ev || null, act: o.action || null, f: o.f != null ? o.f : null, quote: o.quote || null,
      warF: o.warF != null ? o.warF : null, pid: o.pid != null ? o.pid : null, ms: o.ms, read: false };
    var store = o.store != null ? !!o.store : cat !== "info";
    if (s && C.screen === "game" && cat !== "info") {
      if (C.kind === "online" && seat !== C.viewer) return null;          // 남의 기기 소식
      var away = seat !== C.viewer || o.defer || !C.myTurn();
      if (away) { (pend[seat] = pend[seat] || []).push(it); return handle(null, it); }
    }
    if (store && s) { add(seat, it); }
    if (o.silent) { C.ui.live(it.text); return handle(null, it); }
    return showNote(it, o.ms);
  }
  function add(seat, it) {
    var L = list(seat);
    L.push(it);
    if (L.length > KEEP) L.splice(0, L.length - KEEP);
    emitCount();
    if (boxOpen && seat === C.viewer) renderBox();
  }
  function handle(n, it) { return { el: n ? n.el : null, item: it, close: function () { if (n) n.close(); } }; }

  /* ================================================================ 쪽지 */
  function iconFor(it) {
    if (it.icon) return it.icon;
    if (it.cat === "danger") return "war";
    if (it.cat === "decide") return "peace";
    return it.kind === "warn" ? "warn" : it.kind === "ok" ? "check" : "notebook";
  }
  function showNote(it, ms) {
    if (!notesEl) build();
    var n = { item: it };
    var cls = "a2-note a2-note--" + it.cat + (it.kind === "warn" ? " is-warn" : "") + (it.quote ? " has-quote" : "") + (it.ev ? " a2-note--ev" : "");
    var node = el("div", { class: cls, role: it.cat === "danger" ? "alert" : "status", "data-id": String(it.id) });
    var lead = it.f != null && it.quote && C.portrait ? C.portrait(it.f, 40) : el("span", { class: "a2-note__ic" }, I.node(iconFor(it), 20));
    var txt = el("span", { class: "a2-note__t" });
    if (it.quote) txt.append(el("span", { class: "a2-note__who", text: it.text }), el("span", { class: "a2-note__q", text: "“" + it.quote + "”" }));
    else txt.textContent = it.text;
    var main = el("button", { type: "button", class: "a2-note__main", "aria-label": it.text + (it.quote ? " " + it.quote : "") + (it.cat !== "info" ? " — 소식함에서 보기" : "") }, lead, txt);
    main.addEventListener("click", function () {
      if (it.cat === "info") { if (it.act) { close(); it.act.onClick(); } else close(); return; }
      close(); openBox(it.id);
    });
    node.appendChild(main);
    if (it.act) {
      var ab = C.ui.btn({ kind: "quiet", label: it.act.label, class: "a2-note__act", onClick: function () { close(); try { it.act.onClick(); } catch (e) { console.error(e); } } });
      node.appendChild(ab);
    } else if (it.city != null && it.cat !== "info") {
      node.appendChild(C.ui.btn({ kind: "quiet", label: T("W23.btn.map") || "지도에서 보기", class: "a2-note__act", onClick: function () { close(); toMap(it.city); } }));
    }
    node.appendChild(C.ui.btn({ kind: "icon", icon: "close", label: T("W23.btn.close") || "닫기", class: "a2-note__x", onClick: function () { close(); } }));
    n.el = node;
    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(n.timer);
      live = live.filter(function (x) { return x !== n; });
      node.classList.add("is-leaving");
      setTimeout(function () { node.remove(); layoutNotes(); if (C.redraw) C.redraw(); }, K.reducedMotion() ? 0 : 140);
    }
    n.close = close;
    // 새 것이 위, 최대 2장
    notesEl.insertBefore(node, notesEl.firstChild);
    live.unshift(n);
    while (live.length > MAXN) live[live.length - 1].close();
    var dur = ms != null ? ms : (it.act && it.cat === "info" ? 5000 : MS[it.cat] || 4000);
    n.left = dur;
    function arm() { if (n.left > 0) { n.t0 = Date.now(); n.timer = setTimeout(close, n.left); } }
    function pause() { if (n.timer) { clearTimeout(n.timer); n.timer = null; n.left = Math.max(1200, n.left - (Date.now() - n.t0)); } }
    node.addEventListener("pointerenter", pause);
    node.addEventListener("focusin", pause);
    node.addEventListener("pointerleave", function () { if (!node.contains(document.activeElement)) arm(); });
    node.addEventListener("focusout", function () { setTimeout(function () { if (!node.contains(document.activeElement) && !node.matches(":hover")) arm(); }, 0); });
    if (dur > 0) arm();
    layoutNotes();
    return handle(n, it);
  }
  /** 카드(오른쪽 판)가 열려 있으면 쪽지를 카드 왼쪽으로 — CSS가 .a2.has-card 로 맞추고 여기서는 표시만 갱신 */
  function layoutNotes() { var a = document.getElementById("a2"); if (a) a.classList.toggle("has-notes", live.length > 0); }
  function clearNotes() { live.slice().forEach(function (n) { n.close(); }); }
  function last() { return live[0] ? handle(live[0], live[0].item) : null; }

  function toMap(city) {
    if (city == null || !C.st) return;
    if (window.innerWidth < 600) closeBox();
    if (C.over) C.closeOver();
    C.MV.focus(city, { zoom: Math.max(0.6, C.MV.getView().zoom || 0), ms: K.reducedMotion() ? 0 : 400 });
    if (C.selectCity) C.selectCity(city);
  }

  /* ================================================================ 턴 시작 묶음 */
  function seasonName(turn) { return C.SEASON[C.season(turn)] || ""; }
  function forecast(seat) {
    var s = st(), key = "fc:" + seat + ":" + s.turn;
    if (seen[key] || s.tutorial || C.kind === "tutorial") return null;
    seen[key] = 1;
    var se = C.season(s.turn);
    var nx = se === "spring" ? "summer" : se === "autumn" ? "winter" : null;
    if (!nx || s.turn >= s.limits.turns) return null;
    var tx = T("W23.forecast." + nx);
    return tx ? { id: ++seq, turn: s.turn, cat: "news", icon: nx, text: tx, read: false } : null;
  }
  /** AI 차례를 "결과만"으로 볼 때: 만난 세력마다 개척·공사 수 한 줄 */
  function aiTally(e) {
    var s = st();
    if (!s || e.f == null || C.isHuman(e.f)) return;
    var t = (tally[e.f] = tally[e.f] || { settle: 0, build: 0 });
    if (e.type === "cityGained") t.settle++;
    else t.build++;
  }
  function aiSummary(seat) {
    var out = [], s = st();
    if ((C.aiSpeed ? C.aiSpeed() : C.settings.speed) === "result") {
      Object.keys(tally).forEach(function (k) {
        var f = +k, t = tally[k];
        var met = false;
        try { met = !!C.E.diploStatus(s, seat, f).contact; } catch (e) {}
        if (met && (t.settle || t.build)) out.push({ id: ++seq, turn: s.turn, cat: "news", icon: "notebook", text: T("W23.news.ai_summary", { name: C.fname(f), settle: t.settle, build: t.build }), f: null, read: false });
      });
    }
    tally = {};
    return out;
  }
  /** 내 차례가 시작될 때(a2_main beginHumanTurn이 부름): 모은 소식을 이번 턴 칸에 넣고 쪽지는 최대 2장 */
  function beginTurn(seat) {
    var s = st();
    if (!s) return;
    if (!built) build();
    live.slice().forEach(function (n) { if (n.item.cat === "info") n.close(); });   // 앞 턴 "턴을 마쳤어요" 같은 확인 쪽지는 걷음
    var got = (pend[seat] || []).splice(0);
    var fc = forecast(seat);
    if (fc) got.push(fc);
    got = got.concat(aiSummary(seat));
    if (!got.length) { emitCount(); return; }
    got.forEach(function (it) { it.turn = s.turn; it.read = false; add(seat, it); });
    var rank = { danger: 0, decide: 1, news: 2 };
    var byRank = got.slice().sort(function (a, b) { return (rank[a.cat] - rank[b.cat]) || (a.ev ? -1 : 0) - (b.ev ? -1 : 0) || a.id - b.id; });
    var first = byRank[0], rest = byRank.slice(1);
    if (first.cat === "news" && !first.ev && got.length > 2) { showBundle(got.length, s.turn); return; }
    showNote(first, first.ms);
    if (rest.length === 1) showNote(rest[0], rest[0].ms);
    else if (rest.length > 1) showBundle(got.length, s.turn);
  }
  function showBundle(n, turn) {
    var it = { id: ++seq, turn: turn, cat: "info", icon: C.season(turn), text: T("W23.bundle", { season: seasonName(turn), n: n }) || (seasonName(turn) + " · 소식 " + n),
      act: { label: T("W23.btn.see") || "보기", onClick: function () { openBox(); } }, read: true };
    showNote(it, MS.bundle);
  }

  /* ================================================================ 결정·사건·지도자 */
  /** 내게 온 제안: 대화상자를 억지로 띄우지 않고 쪽지 1장 + 인장 "제안 답하기"(4.2.2) */
  function proposals(seat, defer) {
    var s = st();
    if (!s) return;
    s.proposals.filter(function (p) { return p.to === seat; }).forEach(function (p) {
      var key = "p:" + p.id;
      if (seen[key]) return;
      seen[key] = 1;
      var ks = (p.give || []).concat(p.get || []).map(function (x) { return x.k; });
      var deal = ks.indexOf("truce") >= 0 ? "truce" : ks.indexOf("ally") >= 0 ? "ally" : ks.indexOf("trade") >= 0 ? "trade" : "swap";
      push(T("W23.decide.proposal", { name: C.fname(p.from), deal: T("W22.deal." + deal) || "거래" }) || C.fname(p.from) + " 세력의 제안이 왔어요",
        { cat: "decide", icon: "peace", pid: p.id, seat: seat, defer: defer, action: { label: T("W23.btn.answer") || "답하기", onClick: function () { if (C.myTurn()) C.sheets.proposals(); } } });
    });
  }
  /** 선택지 없는 계절 사건: 소식(묶음에 들어감) + [왜 이런 일이?] */
  function event(id, seat, defer) {
    var w = C.t("W14." + id, null);
    if (!w || typeof w !== "object") return null;
    var season = (w.season || [])[0];
    C.ui.live("사건: " + w.title + ". " + w.effect);
    K.bus.emit("a2:event-band", id);
    return push(T("W23.news.season_event", { title: w.title, effect: w.effect }) || w.title + " — " + w.effect,
      { cat: "news", icon: season || "help", ev: id, seat: seat, defer: defer, ms: 8000,
        action: { label: T("W23.btn.why") || "왜 이런 일이?", onClick: function () { C.sheets.eventCard(id, false); } } });
  }
  var LTAG = { declare_war: " · 선전포고", first_meet: " · 첫 만남" };
  /** 지도자 한마디: 쪽지 안 초상 + 대사 1줄(옛 a2-lcard 대신) */
  function leader(f, line, good, o) {
    o = o || {};
    var q = C.t("W12." + C.fid(f) + ".lines." + line, "");
    if (!q) return null;
    var who = C.fname(f) + "의 " + C.leader(f) + (LTAG[line] || (good === true ? " · 수락" : good === false ? " · 거절" : ""));
    var cat = line === "declare_war" ? "danger" : "news";
    if (line === "declare_war") {
      // 같은 세력 선전포고 위험 소식이 이미 모여 있으면 그 줄에 초상·대사를 붙임(쪽지 두 장 대신 한 장)
      var P = pend[o.seat != null ? o.seat : C.viewer] || [];
      for (var i = 0; i < P.length; i++) if (P[i].cat === "danger" && P[i].warF === f && !P[i].quote) { P[i].f = f; P[i].quote = q; P[i].text = who; return null; }
    }
    return push(who, { cat: cat, f: f, quote: q, seat: o.seat, defer: o.defer, ms: 6000, kind: good === false ? "warn" : "" });
  }
  /** 쌓인 지도자 대사(C.lines) 중 이 좌석 것을 소식으로 */
  function flushLines(seat, defer) {
    var mine = C.lines.filter(function (l) { return l.to === seat; });
    C.lines = C.lines.filter(function (l) { return l.to !== seat; });
    mine.forEach(function (l) { leader(l.f, l.line, null, { seat: seat, defer: defer }); });
  }

  /* ================================================================ 소식함 */
  function count() {
    var s = st();
    if (!s) return 0;
    return list(C.viewer).filter(function (it) { return !it.read && it.turn === s.turn; }).length;
  }
  function emitCount() {
    var n = count();
    if (C.hud && C.hud.setNewsCount) C.hud.setNewsCount(n);
    K.bus.emit("a2:news-count", n);
  }
  function toggle() { if (boxOpen) closeBox(); else openBox(); }
  function openBox(focusId) {
    if (!C.st || !box) return;
    if (C.log && C.log.close) C.log.close();
    if (window.innerWidth < 600 && C.sheets) C.sheets.close();
    boxOpen = true;
    renderBox(focusId);
    box.hidden = false;
    document.getElementById("a2").classList.add("has-newsbox");
    var nb = document.getElementById("a2-news-btn");
    if (nb) nb.setAttribute("aria-expanded", "true");
    list(C.viewer).forEach(function (it) { it.read = true; });
    emitCount();
    setTimeout(function () {
      var t = focusId != null ? box.querySelector('[data-id="' + focusId + '"]') : null;
      var f = t ? t.querySelector("button") || t : box.querySelector(".a2-nb__close");
      if (t) { t.classList.add("is-focus"); try { t.scrollIntoView({ block: "nearest" }); } catch (e) {} }
      if (f) try { f.focus({ preventScroll: !!t }); } catch (e) {}
    }, 30);
  }
  function closeBox() {
    if (!boxOpen) return;
    boxOpen = false;
    box.hidden = true;
    box.textContent = "";
    document.getElementById("a2").classList.remove("has-newsbox");
    var nb = document.getElementById("a2-news-btn");
    if (nb) nb.setAttribute("aria-expanded", "false");
  }
  function row(it) {
    var acts = el("div", { class: "a2-nb__acts" });
    var live2 = it.pid == null || (C.st && C.st.proposals.some(function (x) { return x.id === it.pid; }));
    if (it.cat === "decide" && it.act && live2) acts.appendChild(C.ui.btn({ kind: "secondary", label: it.act.label, onClick: function () { closeBox(); it.act.onClick(); } }));
    if (it.ev) acts.appendChild(C.ui.btn({ kind: "quiet", label: T("W23.btn.why") || "왜 이런 일이?", onClick: function () { C.sheets.eventCard(it.ev, false); } }));
    if (it.city != null) acts.appendChild(C.ui.btn({ kind: "quiet", label: T("W23.btn.map") || "지도에서 보기", onClick: function () { toMap(it.city); } }));
    else if (it.act && it.cat !== "decide" && !it.ev) acts.appendChild(C.ui.btn({ kind: "quiet", label: it.act.label, onClick: function () { closeBox(); it.act.onClick(); } }));
    var lead = it.f != null && it.quote && C.portrait ? C.portrait(it.f, 40) : el("span", { class: "a2-nb__ic" }, I.node(iconFor(it), 20));
    var txt = el("p", { class: "a2-nb__t" }, el("span", { text: it.text }));
    if (it.quote) txt.appendChild(el("span", { class: "a2-nb__q", text: "“" + it.quote + "”" }));
    return el("li", { class: "a2-nb__row a2-nb__row--" + it.cat + (it.kind === "warn" ? " is-warn" : ""), "data-id": String(it.id) },
      lead, el("div", { class: "a2-nb__main" }, txt, acts.childNodes.length ? acts : null));
  }
  function renderBox(focusId) {
    if (!box) return;
    var s = st();
    box.textContent = "";
    box.appendChild(el("div", { class: "a2-nb__head" },
      el("h2", { class: "a2-nb__h", text: T("W23.box.title") || "소식" }),
      C.ui.btn({ kind: "icon", icon: "close", label: T("W23.btn.close") || "닫기", class: "a2-nb__close", onClick: closeBox })));
    var body = el("div", { class: "a2-nb__body" });
    var L = list(C.viewer).slice().reverse();
    var now = L.filter(function (it) { return it.turn === s.turn; }).sort(function (a, b) { return (b.cat === "danger") - (a.cat === "danger") || b.id - a.id; });
    var past = L.filter(function (it) { return it.turn !== s.turn && it.turn >= s.turn - 3; }).slice(0, 20);
    body.appendChild(el("h3", { class: "a2-nb__sec", text: T("W23.box.now") || "이번 턴" }));
    if (now.length) { var u = el("ul", { class: "a2-nb__list" }); now.forEach(function (it) { u.appendChild(row(it)); }); body.appendChild(u); }
    else body.appendChild(el("p", { class: "a2-nb__empty", text: T("W23.box.empty") || "이번 턴에는 새 소식이 없어요." }));
    if (past.length) {
      body.appendChild(el("h3", { class: "a2-nb__sec", text: T("W23.box.past") || "지난 턴" }));
      var u2 = el("ul", { class: "a2-nb__list is-past" }), lastT = null;
      past.forEach(function (it) {
        if (it.turn !== lastT) { lastT = it.turn; u2.appendChild(el("li", { class: "a2-nb__turn", text: C.when(it.turn) + " · 턴 " + it.turn })); }
        u2.appendChild(row(it));
      });
      body.appendChild(u2);
    }
    box.appendChild(body);
    box.appendChild(el("div", { class: "a2-nb__foot" },
      C.ui.btn({ kind: "secondary", icon: "notebook", label: T("W23.btn.log") || "일지 전체", class: "a2-nb__log", onClick: function () { closeBox(); if (C.log && C.log.open) C.log.open(); } })));
    void focusId;
  }

  /** 상태가 바뀐 뒤: 이미 답한 제안 쪽지는 걷음(a2_main refresh) */
  function prune() {
    var s = st();
    if (!s) return;
    live.slice().forEach(function (n) {
      var p = n.item.pid;
      if (p != null && !s.proposals.some(function (x) { return x.id === p; })) n.close();
    });
  }
  /** 새 판·타이틀로: 모두 비움 */
  function reset() { items = {}; pend = {}; seen = {}; tally = {}; clearNotes(); closeBox(); emitCount(); }
  /** 좌석이 바뀔 때(핫시트 넘김): 쪽지만 걷음 */
  function isOpen() { return boxOpen; }

  return { build: build, push: push, showNote: showNote, beginTurn: beginTurn, proposals: proposals, event: event, leader: leader, flushLines: flushLines,
    aiTally: aiTally, count: count, toggle: toggle, open: openBox, close: closeBox, isOpen: isOpen, clearNotes: clearNotes, last: last, reset: reset, toMap: toMap, prune: prune };
});
