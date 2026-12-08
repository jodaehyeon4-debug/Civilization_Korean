/* ui/nextact.js — 「문명: 한국」 07 UX 개편: 다음 행동 인장 판·할 일 서랍 (07_ux_plan 4.2)
 * 소유: B1. K.require("a2nextact"). 화면 상태는 K.require("a2ctx")(C), 순서는 엔진 C.E.nextActions(ENGINE_API 13.1).
 *
 * 인장 판(#a2-next, 오른쪽 아래 가장자리에 붙음):
 *   [#a2-undo 되돌리기] [.a2-next__main 라벨 1줄 + 둘째 줄] [.a2-next__more "남은 일 N"] [.a2-next__seal 인장]
 *   - 라벨 판(.a2-next__main)·인장을 누르면 그 대상으로 "초점"만 옮긴다(행동을 대신 하지 않음). 필수 일이 없으면 = 턴 종료(1탭).
 *   - 인장 0.6초 길게 누르기 · Shift+E · 서랍의 [할 일 남기고 턴 마치기] = 필수가 남아도 바로 턴 마치기.
 *   - 숫자 배지는 없다(숫자는 둘째 줄 글로).
 * 할 일 서랍(#a2-todo-drawer): 필수 줄(석황 아이콘) → 선택 줄 → [할 일 남기고 턴 마치기](필수가 있을 때만). 지금의 [할 일] 띠·대화상자를 대신.
 *
 * 다른 작업과의 약속(훅) — 모듈이 있으면 쓰고, 없으면 조용히 넘어간다:
 *   K.require("a2undo").state() → {can, label, why, hidden} / .undo()          (B2)
 *   K.require("a2lens").set(name)                                              (A2: 개척 할 일을 누르면 "settle")
 *   C.skip[unitId] = turn  (B2 "이번 계절 대기")
 *   bus "a2:next-focus" {kind, item}  — 인장 판이 초점을 옮긴 직후(렌즈·카드가 붙어 반응할 수 있게)
 */
K.define("a2nextact", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");

  var SHAPE = {
    hyeonmu: '<polygon %c points="12,1.8 20.9,6.9 20.9,17.1 12,22.2 3.1,17.1 3.1,6.9"/>',
    cheongryong: '<circle %c cx="12" cy="12" r="10"/>',
    baekho: '<rect %c x="3" y="3" width="18" height="18" rx="1"/>',
    jujak: '<polygon %c points="12,1.5 22.5,12 12,22.5 1.5,12"/>'
  };
  var MARK = {
    hyeonmu: '<path d="M12 7.6 15.8 9.8V14.2L12 16.4 8.2 14.2V9.8Z"/><path d="M12 7.6V4.6M15.8 9.8 18.4 8.3M15.8 14.2 18.4 15.7M12 16.4V19.4M8.2 14.2 5.6 15.7M8.2 9.8 5.6 8.3"/>',
    cheongryong: '<path d="M6 9.5Q8 7.5 10 9.5T14 9.5 18 9.5"/><path d="M6 14.5Q8 12.5 10 14.5T14 14.5 18 14.5"/>',
    baekho: '<path d="M6 18 18 6M3.8 12.6 12.6 3.8M11.4 20.2 20.2 11.4"/>',
    jujak: '<path d="M5.5 14.5 8.5 9.5 11.5 14.5 14.5 9.5 17.5 14.5"/>'
  };
  var ICON = { choice: "warn", proposal: "peace", research: "science", queue: "prod", merchant: "u-merchant", unit: "war",
    settle: "seal", culture: "culture", policy: "culture", daily: "knowledge", route: "gold", unitPeace: "u-infantry" };
  var COUNTED = { merchant: 1, unit: 1 };   // 라벨에 "1/2"처럼 세는 종류(4.2.2)
  var LONG_MS = 600;

  var root, undoB, mainB, labEl, subEl, moreB, fastB, sealB, svgEl, icEl, capEl, drawer;
  var drawerOpen = false, sealFace = null, lastModel = null, memo = { key: null, st: null, m: null };

  function T(path, vars) { return C.t(path, "", vars); }
  function mod(name) { try { return K.has(name) ? K.require(name) : null; } catch (e) { return null; } }

  /* ================================================================ 모델(지금 무엇을 보여 줄지) */
  function skipList() {
    var sk = C.skip || {}, st = C.st, out = [];
    Object.keys(sk).forEach(function (id) { if (sk[id] === st.turn) out.push(+id); });
    return out;
  }
  function dealOf(p) {
    var ks = (p.give || []).concat(p.get || []).map(function (x) { return x.k; });
    return ks.indexOf("truce") >= 0 ? "truce" : ks.indexOf("ally") >= 0 ? "ally" : ks.indexOf("trade") >= 0 ? "trade" : "swap";
  }
  /** nextActions의 공사 추천 {city, id} → 대기열 항목 모양(시설·부대·유산·사업) */
  function qItem(it) {
    var R = C.E.rules || {}, kind = "bld";
    if (R.UNITS && R.UNITS[it.id]) kind = "unit";
    else if (R.WONDERS && R.WONDERS[it.id]) kind = "wonder";
    else if (R.PROJECTS && R.PROJECTS[it.id]) kind = "project";
    var q = { kind: kind, id: it.id, city: it.city };
    if (it.mk) q.mk = it.mk;
    return q;
  }
  // 기술 판·탭 판과 같은 계산(쌓아 둔 과학 포함 — 09 검수 #33: 인장 "3턴" vs 기술 판 "2턴")
  function techTurns(id) { return K.require("eng.ux").techTurns(C.st, C.viewer, id); }
  /** 같은 종류 안에서 지금 고른 부대 다음 대상(없으면 고른 곳에서 가까운 것) */
  function pickItem(kind, items) {
    if (!items || !items.length) return { i: 0, item: null };
    if (!COUNTED[kind]) return { i: 0, item: items[0] };
    var cur = -1;
    items.forEach(function (it, k) { if (cur < 0 && it.unit === C.sel.unit) cur = k; });
    if (cur >= 0) return { i: (cur + 1) % items.length, item: items[(cur + 1) % items.length] };
    var from = C.sel.city != null ? C.sel.city : C.st.factions[C.viewer].capital, best = 0;
    if (C.map && C.map.bfs && items.length > 1) {
      try {
        var d = C.map.bfs(from, { land: true, strait: true, sea: true }).dist;
        items.forEach(function (it, k) { var a = d[it.city], b = d[items[best].city]; if (a != null && a >= 0 && (b == null || b < 0 || a < b)) best = k; });
      } catch (e) { best = 0; }
    }
    return { i: best, item: items[best] };
  }
  function selIndex(kind, items) {
    if (!COUNTED[kind]) return 1;
    for (var k = 0; k < items.length; k++) if (items[k].unit === C.sel.unit) return k + 1;
    return 1;
  }
  function labelOf(row, short) {
    if (short) return T("W22.label_short." + row.kind) || T("W22.label." + row.kind);   // 좁은 판: 동사만(몇 번째인지는 빼고)
    var lab = T("W22.label." + row.kind);
    if (COUNTED[row.kind]) return T("W22.label_count", { label: lab, i: selIndex(row.kind, row.items), n: row.n });
    return lab;
  }
  /** 둘째 줄(필수 1순위의 구체 내용 — "추천: 역참 · 4턴") */
  /** short = 좁은 판(잘릴 때)용 — 잘리면 안 되는 핵심어(기술·시설·목적지·상대)를 앞에 */
  function subOf(row, short) {
    var st = C.st, f = C.viewer, it = row.items && row.items[0];
    function S(k, v) { return (short && T("W22.sub_short." + k, v)) || T("W22.sub." + k, v); }
    try {
      if (row.kind === "choice" && it) return S("choice", { title: C.t("W14." + it.event + ".title", "사건") });
      if (row.kind === "proposal" && it) {
        var p = st.proposals.filter(function (x) { return x.id === it.pid; })[0];
        if (p) return S("proposal", { name: C.fname(p.from), deal: T("W22.deal." + dealOf(p)) });
      }
      if (row.kind === "research" && it && it.tech != null) {
        var tt = techTurns(it.tech);
        return S("research", { tech: C.techName(it.tech), turns: tt == null ? "—" : tt });
      }
      if (row.kind === "queue" && it && it.id) {
        var q = qItem(it);
        var bp = C.E.buildPreview(st, f, q);
        return S("queue", { city: C.cname(it.city), item: C.itemName(q), turns: bp && bp.turns != null ? bp.turns : "—" });
      }
      if ((row.kind === "merchant" || row.kind === "unit") && it) {
        var pk = pickItem(row.kind, row.items).item || it;
        var u = C.unitById(pk.unit);
        if (!u) return "";
        if (row.kind === "merchant") {
          var cand = C.E.routeCandidates(st, f, u.home != null ? u.home : u.at, u.mk, 1)[0];
          if (cand) return S("merchant", { city: C.cname(u.at), unit: C.unitName(u), to: C.cname(cand.to), gold: cand.gold });
          return C.cname(u.at) + " " + C.unitName(u);
        }
        var foe = null;
        C.map.neighbors(u.at, { land: true, strait: true }).some(function (c) {
          var o = st.owner[c];
          if (o >= 0 && o !== f && C.E.diploStatus(st, f, o).st === "war") { foe = o; return true; }
          return false;
        });
        if (foe != null) return S("unit", { unit: C.UT[u.t] || C.unitName(u), city: C.cname(u.at), name: C.fname(foe) });
        return C.cname(u.at) + " " + (C.UT[u.t] || "");
      }
    } catch (e) { console.warn("[a2nextact] 둘째 줄", e); }
    return T("W22.drawer.row." + row.kind);
  }
  function softText(s, short) { return (short && T("W22.soft_short." + s.kind, { n: s.n })) || T("W22.soft." + s.kind, { n: s.n }); }
  /** 잘릴 때 차례로 써 볼 더 짧은 둘째 줄(핵심어만) */
  function subTiny(row) {
    var it = row.items && row.items[0], out = [];
    try {
      if (row.kind === "research" && it && it.tech != null) out.push(C.techName(it.tech));
      if (row.kind === "queue" && it && it.id) out.push(C.itemName(qItem(it)));
      if (row.kind === "merchant" && it) {
        var u = C.unitById((pickItem(row.kind, row.items).item || it).unit);
        var cand = u && C.E.routeCandidates(C.st, C.viewer, u.home != null ? u.home : u.at, u.mk, 1)[0];
        if (cand) out.push("→ " + C.cname(cand.to));
      }
      if (row.kind === "proposal" && it) {
        var p = C.st.proposals.filter(function (x) { return x.id === it.pid; })[0];
        if (p) out.push(C.fname(p.from));
      }
    } catch (e) {}
    return out;
  }
  function endSub(na, short) {
    var e = na.end, st = C.st, sep = T("W22.sub.sep") || " · ";
    // 턴 제한 없는 큰 판(st.noLimit)은 "턴 12"만(W22.sub.end_free)
    var turn = st.noLimit && !st.endAt ? (T("W22.sub.end_free", { turn: e.turn }) || "턴 " + e.turn)
      : T("W22.sub.end", { season: C.SEASON[e.season] || "", turn: e.turn, limit: st.limits.turns });
    var parts = [];
    if (e.endAt != null) parts.push(T("W22.sub.end_at"));
    else na.soft.slice(0, 2).forEach(function (s) { parts.push(softText(s, short)); });
    if (!short) return [turn].concat(parts).join(sep);
    // 좁은 판: 해도 좋은 일("개척 2번")을 턴 수보다 앞에, 그래도 길면 하나씩 덜어 냄 → 후보 목록
    var out = [parts.concat([turn]).join(sep)];
    if (parts.length > 1) out.push([parts[0], turn].join(sep), parts[0]);
    else if (parts.length) out.push(parts[0]);
    out.push(turn);
    return out;
  }

  function compute() {
    var st = C.st;
    if (!st || C.screen !== "game") return { mode: "hidden" };
    if (st.phase === "over" || st.winner) return { mode: "hidden" };
    var f = C.viewer;
    if (C.busy) return { mode: "ai", f: st.cur, label: T("W22.state.ai", { name: C.fname(st.cur) }) };
    if (!C.myTurn()) return { mode: "wait", f: st.cur, label: T("W22.state.wait", { name: C.who(st.cur) }) };
    var sk = skipList();
    var key = st.turn + ":" + st.cur + ":" + f + ":" + sk.join(",") + ":" + (C.sel.unit == null ? "" : C.sel.unit) + ":" + (C.sel.city == null ? "" : C.sel.city);
    if (memo.st === st && memo.key === key) return memo.m;
    var na = C.E.nextActions(st, f, { skip: sk });
    var m = { mode: "mine", f: f, na: na, must: na.must, soft: na.soft };
    if (na.must.length) {
      var top = na.must[0];
      m.kind = top.kind;
      m.label = labelOf(top);
      m.sub = subOf(top);
      m.labelShort = labelOf(top, true);
      m.subShort = [subOf(top, true)].concat(subTiny(top));
      m.icon = ICON[top.kind];
    } else {
      m.kind = "end";
      m.label = T("W22.label.end");
      m.sub = endSub(na);
      m.labelShort = T("W22.label_short.end") || m.label;
      m.subShort = endSub(na, true);
      m.icon = null;
    }
    memo = { st: st, key: key, m: m };
    return m;
  }

  /* ================================================================ 만들기 */
  function sealSvg(fid) {
    return '<svg class="a2-next__svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      SHAPE[fid].replace("%c", 'class="a2-next__shape" pathLength="12"') +
      SHAPE[fid].replace("%c", 'class="a2-next__ticks" pathLength="12"') +
      '<g class="a2-next__mark">' + MARK[fid] + "</g></svg>";
  }
  function build() {
    root = document.getElementById("a2-next");
    drawer = document.getElementById("a2-todo-drawer");
    if (!root) return;
    root.textContent = "";
    undoB = el("button", { type: "button", id: "a2-undo", class: "a2-next__undo", "aria-label": T("W22.undo.btn") });
    // 되돌리기(4.7.4): ↶ 아이콘 + 글 "되돌리기" + 무엇을(마지막 행동 이름). 좁은 판(M)은 "되돌리기"만 — 마우스 올리기 전용 정보 없음
    var uIc = el("span", { class: "a2-next__uic", "aria-hidden": "true" });
    uIc.innerHTML = '<svg class="k-ic" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
    undoB.append(uIc, el("span", { class: "a2-next__ut" },
      el("span", { class: "a2-next__ut1", text: T("W22.undo.btn") || "되돌리기" }), el("span", { class: "a2-next__ut2" })));
    undoB.addEventListener("click", function () {
      var U = mod("a2undo");
      if (undoB.getAttribute("aria-disabled") === "true") {
        // 못 하는 까닭을 눌러서도 볼 수 있게(터치 기기)
        var s0 = U && U.state ? U.state() : null;
        if (s0 && s0.why && C.note && !document.querySelector(".a2-note[data-undo-why]")) {
          var h = C.note(s0.why, { ms: 3000 });
          if (h && h.el) h.el.setAttribute("data-undo-why", "");
        }
        return;
      }
      if (U && U.undo) U.undo();
    });
    labEl = el("span", { class: "a2-next__label" });
    subEl = el("span", { class: "a2-next__sub" });
    mainB = el("button", { type: "button", class: "a2-next__main" }, labEl, subEl);
    // 판 전체가 버튼: 1줄(라벨) = 그 대상으로 초점, 2줄(둘째 줄) = 할 일 서랍, 0.6초 길게 = 바로 턴 마치기(B2 · C-7)
    attachLongPress(mainB, function (e) {
      if (e && e.target && subEl.contains(e.target) && lastModel && lastModel.mode === "mine") { toggleDrawer(); return; }
      press();
    });
    moreB = el("button", { type: "button", class: "a2-next__more", "aria-expanded": "false", "aria-controls": "a2-todo-drawer" });
    moreB.addEventListener("click", function (e) { e.stopPropagation(); toggleDrawer(); });
    fastB = el("button", { type: "button", class: "a2-next__fast", text: T("W22.state.ai_fast") || "빠르게" });
    fastB.addEventListener("click", function () { C.fastForward(); fastB.hidden = true; });
    var body = el("div", { class: "a2-next__body" }, mainB, moreB, fastB);
    sealB = el("button", { type: "button", class: "a2-next__seal" });
    svgEl = el("span", { class: "a2-next__svgwrap" });
    icEl = el("span", { class: "a2-next__ic", "aria-hidden": "true" });
    // 인장 아래 보이는 이름(09 검수 #16): 할 일이 있으면 "다음 행동", 없으면 "다음 계절"(= 턴 넘기기). 좁은 판(M)은 "다음"
    capEl = el("span", { class: "a2-next__cap", "aria-hidden": "true" }, el("span", { class: "a2-next__capl" }), el("span", { class: "a2-next__caps" }));
    sealB.append(svgEl, icEl, capEl);
    attachLongPress(sealB, function () { press(); });
    root.append(undoB, body, sealB);
    if (drawer) {
      drawer.textContent = "";
      drawer.hidden = true;
      drawer.setAttribute("role", "region");
      drawer.setAttribute("aria-label", T("W22.drawer.title"));
    }
    document.addEventListener("pointerdown", function (e) {
      if (!drawerOpen) return;
      if (drawer.contains(e.target) || moreB.contains(e.target) || subEl.contains(e.target)) return;
      closeDrawer();
    }, true);
  }
  /** 인장: 누르면 다음 행동, 0.6초 길게 누르면 바로 턴 마치기 */
  function attachLongPress(b, onTap) {
    var timer = null, fired = false;
    function clear() { if (timer) { clearTimeout(timer); timer = null; } b.classList.remove("is-holding"); }
    b.addEventListener("pointerdown", function (e) {
      if (e.button != null && e.button !== 0) return;
      fired = false;
      if (!C.myTurn()) return;
      b.classList.add("is-holding");
      timer = setTimeout(function () { timer = null; fired = true; b.classList.remove("is-holding"); endNow(); }, LONG_MS);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { b.addEventListener(n, clear); });
    b.addEventListener("contextmenu", function (e) { if (C.myTurn()) e.preventDefault(); });
    b.addEventListener("click", function (e) {
      if (fired) { fired = false; e.preventDefault(); return; }
      onTap(e);
    });
  }

  /* ================================================================ 그리기 */
  function setFace(fid) {
    if (sealFace === fid) return;
    sealFace = fid;
    svgEl.innerHTML = sealSvg(fid);
  }
  function render() {
    if (!root) return;
    var m = compute();
    lastModel = m;
    var hidden = m.mode === "hidden";
    root.hidden = hidden;
    document.getElementById("a2").classList.toggle("has-next", !hidden);
    if (hidden) { closeDrawer(); return; }
    setFace(C.fid(C.viewer));
    root.dataset.mode = m.mode;
    root.dataset.kind = m.kind || "";
    root.classList.toggle("is-must", m.mode === "mine" && m.kind !== "end");
    root.classList.toggle("is-end", m.mode === "mine" && m.kind === "end");
    // 둘째 줄
    subEl.textContent = "";
    subEl.classList.toggle("is-sending", !!(m.mode === "mine" && C.sending));
    if (m.mode === "mine") subEl.textContent = C.sending ? (T("W22.state.sending") || "보내는 중…") : (m.sub || "");
    // 남은 일 / 빠르게
    var nMust = m.mode === "mine" ? m.must.length : 0;
    var hasRows = m.mode === "mine" && (m.must.length + m.soft.length) > 0;
    // N(< 600): "남은 일" 칸(48px)을 접고 라벨 판이 폭을 다 씀 — 둘째 줄을 누르면 할 일 서랍(08 검토 M1)
    moreB.hidden = !hasRows || window.innerWidth < 600;
    moreB.textContent = "";
    if (hasRows) {
      if (nMust) moreB.append(el("span", { class: "a2-next__n", text: T("W22.sub.left", { n: nMust }) }), el("span", { class: "a2-next__nn", "aria-hidden": "true", text: String(nMust) }));
      moreB.appendChild(I.node("chevron-up", 20));
      moreB.setAttribute("aria-label", T("W22.drawer.title") + (nMust ? " · " + T("W22.sub.left", { n: nMust }) : ""));
    }
    root.classList.toggle("has-more", hasRows && !moreB.hidden);
    root.classList.toggle("has-n", hasRows && !moreB.hidden && nMust > 0);
    fastB.hidden = !(m.mode === "ai" && !C.skipAI);
    root.classList.toggle("has-fast", !fastB.hidden);
    // 인장 이름
    var mineEnd = m.mode === "mine" && m.kind === "end";
    capEl.firstChild.textContent = m.mode !== "mine" ? "" : mineEnd ? (T("W22.label_short.end") || T("W22.label.end")) : C.t("WD.seal.must", "");
    capEl.lastChild.textContent = m.mode !== "mine" ? "" : C.t("WD.seal.short", "");
    sealB.classList.toggle("has-cap", m.mode === "mine");
    // 인장 안 아이콘
    icEl.textContent = "";
    if (m.mode === "mine" && m.icon) icEl.appendChild(I.node(m.icon, 32));
    // 누름 가능 여부 · 읽기 글
    var can = m.mode === "mine";
    [mainB, sealB].forEach(function (b) { if (can) b.removeAttribute("aria-disabled"); else b.setAttribute("aria-disabled", "true"); });
    var aria = (m.label || "") + (m.mode === "mine" && m.sub ? ". " + m.sub : "");
    mainB.setAttribute("aria-label", aria);
    sealB.setAttribute("aria-label", m.mode === "mine" ? (m.kind === "end" ? m.label : m.label + " · " + T("W22.drawer.end_hint")) : m.label);
    if (m.mode !== "ai") setTicks(0);
    renderUndo();
    // 라벨·둘째 줄이 판 폭에서 잘리면 짧은 글로(390 인장 판 150px 등, 08 검토 M1) — "남은 일"·되돌리기 칸이 자리 잡은 뒤 잰다
    fit(labEl, m.label || "", m.labelShort);
    if (m.mode === "mine" && !C.sending) fit(subEl, m.sub || "", m.subShort); else subEl._fit = null;
    requestAnimationFrame(refit);
    if (drawerOpen) { if (m.mode === "mine") renderDrawer(m); else closeDrawer(); }
  }
  /** 판 폭에 맞는 첫 글(full → 짧은 글 후보들 차례로). 다 안 맞으면 마지막(가장 짧은) 후보 */
  var fitted = [];   // 다시 잴 글(글꼴이 늦게 도착하거나 창 크기가 바뀌면 — 잰 뒤에 글 폭이 달라짐)
  function refit() { fitted.forEach(function (n) { if (n._fit && n.isConnected) fit(n, n._fit.full, n._fit.alts, true); }); }
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", function () { refit(); });
  window.addEventListener("resize", function () { requestAnimationFrame(refit); });
  function fit(node, full, alts, again) {
    if (!again) { node._fit = { full: full, alts: alts }; if (fitted.indexOf(node) < 0) fitted.push(node); }
    node.textContent = full;
    node.classList.remove("is-short");
    if (!alts || !node.clientWidth || node.scrollWidth <= node.clientWidth) return;
    alts = [].concat(alts).filter(function (x) { return x && x !== full; });
    for (var i = 0; i < alts.length; i++) {
      node.textContent = alts[i];
      node.classList.add("is-short");
      if (node.scrollWidth <= node.clientWidth) return;
    }
  }
  function setTicks(n) {
    var t = svgEl && svgEl.querySelector(".a2-next__ticks");
    if (!t) return;
    n = Math.max(0, Math.min(12, Math.round(n || 0)));
    t.style.strokeDasharray = n > 0 ? Array(n).fill("0.8 0.2").join(" ") + " 0 " + (12 - n) : "0 12";
  }
  /** AI 차례 진행(p 0..1): 인장 둘레 눈금이 하나씩 */
  function progress(f, p) {
    if (!root) return;
    if (!lastModel || lastModel.mode !== "ai" || lastModel.f !== f) render();
    labEl.textContent = T("W22.state.ai", { name: C.fname(f) });
    setTicks(p * 12);
    fastB.hidden = !!C.skipAI;
    root.classList.toggle("has-fast", !fastB.hidden);
  }
  function renderUndo() {
    var U = mod("a2undo"), s = U && U.state ? U.state() : null;
    var online = C.kind === "online";
    if (!s) s = { can: false, why: online ? T("W22.undo.blocked.online") : T("W22.undo.blocked.empty"), hidden: online };
    undoB.hidden = !!s.hidden;
    root.classList.toggle("has-undo", !s.hidden);
    var mine = lastModel && lastModel.mode === "mine";
    if (s.can && mine) undoB.removeAttribute("aria-disabled"); else undoB.setAttribute("aria-disabled", "true");
    var lab = s.can ? (s.label ? T("W22.undo.last", { action: s.label }) : T("W22.undo.btn")) : T("W22.undo.btn") + (s.why ? " — " + s.why : "");
    undoB.setAttribute("aria-label", lab);
    undoB.title = lab;
    var ut2 = undoB.querySelector(".a2-next__ut2");
    if (ut2) ut2.textContent = s.can && mine && s.label ? s.label : "";
    undoB.classList.toggle("has-what", !!(ut2 && ut2.textContent));
  }

  /* ================================================================ 누르기 → 초점 */
  function press() {
    var m = compute();
    if (m.mode !== "mine") return;
    if (m.kind === "end") { stamp(); C.endTurn(); return; }
    closeDrawer();
    go(m.must[0]);
  }
  function endNow() {
    if (!C.myTurn()) return;
    closeDrawer();
    stamp();
    C.endTurn();
  }
  function stamp() {
    if (!sealB) return;
    sealB.classList.remove("is-stamped");
    void sealB.offsetWidth;
    sealB.classList.add("is-stamped");
  }
  function emitFocus(kind, item) { K.bus.emit("a2:next-focus", { kind: kind, item: item || null }); }
  function focusUnit(kind, items) {
    var pk = pickItem(kind, items);
    var u = pk.item && C.unitById(pk.item.unit);
    if (!u) return;
    C.closeOver();
    C.MV.focus(u.at, { zoom: Math.max(0.6, C.MV.getView().zoom), ms: 300 });
    C.selectUnit(u.id);
    emitFocus(kind, pk.item);
    render();
    // 키보드: 카드의 기본 버튼(추천 목적지 [보내기] 등)에 초점 → Enter 한 번이면 실행(C-20·C-43, B2)
    setTimeout(function () {
      var b = document.querySelector(".a2-card.is-open .a2-card__acts .k-btn--primary:not([aria-disabled=true])");
      if (b) try { b.focus({ preventScroll: true }); } catch (e) {}
    }, 60);
  }
  /** 덮개 화면을 열고 그 안의 대상 줄로 스크롤 + 초점(Enter = 그 행동) + 석황 테두리.
   *  targets = [{focus: 셀렉터, ring: 테두리를 줄 조상 셀렉터|null}] — 앞의 것부터 찾는다(판 모양이 C1·C2 작업으로 바뀌어도 견디게) */
  function overFocus(name, arg, targets) {
    if (C.over !== name || arg) C.openOver(name, arg);
    requestAnimationFrame(function () {
      var host = document.getElementById("a2-over");
      if (!host || host.hidden) return;
      var t = null, tg = null;
      (targets || []).some(function (x) { t = host.querySelector(x.focus); tg = x; return !!t; });
      if (!t) return;
      K.$$(".a2-focus-ring", host).forEach(function (x) { x.classList.remove("a2-focus-ring"); });
      var ring = tg.ring ? t.closest(tg.ring) : null;
      if (ring && !ring.classList.contains("is-hl")) ring.classList.add("a2-focus-ring");
      try { (ring || t).scrollIntoView({ block: "nearest", behavior: K.reducedMotion() ? "auto" : "smooth" }); } catch (e) { (ring || t).scrollIntoView(); }
      try { t.focus({ preventScroll: true }); } catch (e) {}
    });
  }
  function showTargets(ids, kind) {
    C.closeOver(); C.sheets.close(); C.clearSel();
    var LZ = mod("a2lens");
    if (kind === "settle" && LZ && LZ.set) LZ.set("settle");
    else C.MV.highlight(ids, "target");
    var cap = C.st.factions[C.viewer].capital;
    C.MV.focus(cap, { zoom: Math.min(0.6, C.MV.getView().zoom), ms: 400 });
  }
  function go(row) {
    if (!row || !C.myTurn()) return;
    var st = C.st, f = C.viewer, it = row.items && row.items[0];
    switch (row.kind) {
      case "choice":
        C.closeOver();
        C.sheets.eventCard(it ? it.event : st.pendingChoice[f] && st.pendingChoice[f].id, true);
        break;
      case "proposal":
        C.closeOver();
        C.sheets.proposals();
        break;
      case "research":
        // 기술표 맨 위 추천 띠의 [연구 시작](C2) → 없으면 그 기술 카드
        overFocus("tech", null, [{ focus: ".a2-tt-rec .k-btn--primary", ring: ".a2-tt-rec" }].concat(it && it.tech != null ? [{ focus: '[data-tech="' + it.tech + '"]', ring: '[data-tech="' + it.tech + '"]' }] : []));
        break;
      case "queue":
        // 공사 판(C1): {city, hl:"rec"} = 추천 줄 석황 테두리 + 스크롤. 초점은 그 줄의 [넣기]
        overFocus("queue", { city: it ? it.city : st.factions[f].capital, hl: "rec", rec: it && it.id ? { id: it.id, city: it.city, kind: qItem(it).kind, mk: it.mk } : null },
          [{ focus: ".a2-opt.is-hl .k-btn--primary, .a2-opt.is-hl button", ring: null }].concat(it && it.id ? [{ focus: '[data-id="' + it.id + '"] button', ring: '[data-id="' + it.id + '"]' }] : []));
        break;
      case "merchant": case "unit": case "unitPeace":
        focusUnit(row.kind, row.items);
        return;
      case "settle":
        showTargets((C.legal().settle || []).filter(function (x) { return st.factions[f].food >= x.food && st.factions[f].gold >= x.gold; }).map(function (x) { return x.city; }), "settle");
        break;
      case "culture":
        var cs = C.legal().cultureSettle;
        showTargets(cs ? cs.targets : [], "culture");
        break;
      case "policy": C.openOver("culture"); break;
      case "daily": C.sheets.dailyQuiz(); break;
      case "route": C.openOver("trade"); break;
    }
    emitFocus(row.kind, it);
  }

  /* ================================================================ 할 일 서랍 */
  function toggleDrawer(on) {
    var want = on == null ? !drawerOpen : !!on;
    if (want) openDrawer(); else closeDrawer();
  }
  function openDrawer() {
    if (!drawer) return;
    var m = compute();
    if (m.mode !== "mine") return;
    drawerOpen = true;
    renderDrawer(m);
    drawer.hidden = false;
    moreB.setAttribute("aria-expanded", "true");
    document.getElementById("a2").classList.add("has-drawer");
    setTimeout(function () { var b = drawer.querySelector(".a2-tdr__row"); if (b) b.focus({ preventScroll: true }); }, 30);
  }
  function closeDrawer() {
    if (!drawer || !drawerOpen) return;
    drawerOpen = false;
    drawer.hidden = true;
    drawer.textContent = "";
    if (moreB) moreB.setAttribute("aria-expanded", "false");
    document.getElementById("a2").classList.remove("has-drawer");
  }
  function row(icon, title, detail, must, onClick) {
    var b = el("button", { type: "button", class: "a2-tdr__row" + (must ? " is-must" : "") },
      el("span", { class: "a2-tdr__ic" }, I.node(icon, 24)),
      el("span", { class: "a2-tdr__main" }, el("span", { class: "a2-tdr__t", text: title }), detail ? el("span", { class: "a2-tdr__s", text: detail }) : null),
      el("span", { class: "a2-tdr__go" }, I.node("next", 20)));
    b.addEventListener("click", function () { closeDrawer(); onClick(); });
    return el("li", {}, b);
  }
  function renderDrawer(m) {
    drawer.textContent = "";
    var head = el("div", { class: "a2-tdr__head" },
      el("h2", { class: "a2-tdr__h", text: T("W22.drawer.title") }),
      C.ui.btn({ kind: "icon", icon: "close", label: T("W23.btn.close") || "닫기", class: "a2-tdr__close", onClick: closeDrawer }));
    drawer.appendChild(head);
    var body = el("div", { class: "a2-tdr__body" });
    if (m.must.length) {
      body.appendChild(el("h3", { class: "a2-tdr__sec", text: T("W22.drawer.must") }));
      var ul = el("ul", { class: "a2-tdr__list" });
      m.must.forEach(function (r, k) {
        var title = T("W22.label." + r.kind) + (r.n > 1 ? " " + r.n : "");
        ul.appendChild(row(ICON[r.kind] || "next", title, k === 0 ? m.sub : subOf(r), true, function () { go(r); }));
      });
      body.appendChild(ul);
    } else {
      body.appendChild(el("p", { class: "a2-tdr__none", text: T("W22.drawer.none") }));
    }
    if (m.soft.length) {
      body.appendChild(el("h3", { class: "a2-tdr__sec", text: T("W22.drawer.soft") }));
      var ul2 = el("ul", { class: "a2-tdr__list" });
      m.soft.forEach(function (r) {
        ul2.appendChild(row(ICON[r.kind] || "next", softText(r), T("W22.drawer.row." + r.kind), false, function () { go(r); }));
      });
      body.appendChild(ul2);
    }
    drawer.appendChild(body);
    if (m.must.length) {
      var inc = C.E.income(C.st, C.viewer).net || {};
      var warn = T("W22.drawer.warn." + m.must[0].kind, { sci: inc.sci || 0, prod: inc.prod || 0 });
      var foot = el("div", { class: "a2-tdr__foot" },
        warn ? el("p", { class: "a2-tdr__warn" }, I.node("warn", 20), el("span", { text: warn })) : null,
        C.ui.btn({ kind: "secondary", label: T("W22.drawer.end_anyway"), class: "a2-tdr__end", onClick: function () { endNow(); } }),
        el("p", { class: "a2-tdr__hint", text: T("W22.drawer.end_hint") }));
      drawer.appendChild(foot);
    }
  }

  function isDrawerOpen() { return drawerOpen; }
  function model() { return compute(); }

  return { fit: fit, refit: refit, build: build, render: render, press: press, endNow: endNow, progress: progress, toggleDrawer: toggleDrawer,
    closeDrawer: closeDrawer, isDrawerOpen: isDrawerOpen, model: model, go: go, renderUndo: renderUndo };
});
