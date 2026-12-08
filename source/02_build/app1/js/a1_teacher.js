/* a1_teacher.js — 교사용 수업 화면(01_plan 앱1 4.9, 글 W9)
 * 안개 없음, 글자 1.25배, 이름표 시·군 전부. 차시 6개(레이어 + 카메라 + 설명 띠 + 발문 3개) · 문제 띄우기(정답 공개 전까지 숨김)
 * · 고을 비교 · 무작위 고을 뽑기. 학생이 들어와도 저장 기록에는 영향 없음(별도 상태).
 */
K.define("a1teacher", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var el = K.el;
  var CAM = { 1: { lonlat: [127.9, 36.0], zoom: 0.06, tilt: 50 }, 2: { lonlat: [127.9, 36.4], zoom: 0.18, tilt: 38 }, 3: { lonlat: [127.8, 35.9], zoom: 0.1, tilt: 50 }, 4: "metro", 5: "southeast", 6: "center" };
  var cur = 1, hist = null;
  /* 차시 지도 맞춤(검수 1·2): 1차시는 백령도·독도·제주·마라도 표식까지, 3차시(기후)는 본토와 제주가 차시 설명 띠·차시 줄·지도 도구에
   * 가리지 않는 남은 칸 안에 다 들어오게 카메라 중심·확대를 잡는다(화면 투영으로 재서 맞춤 — 3D·2D 같은 방법, 공통 mapview는 그대로). */
  var LAND = [[128.4, 38.6], [126.95, 38.25], [126.1, 37.6], [126.05, 36.7], [125.35, 34.65], [126.55, 33.2], [126.9, 33.45], [129.6, 36.05], [129.3, 35.3], [128.5, 34.7]];
  var FIT = {
    1: { pts: LAND.concat([[124.68, 37.97], [131.87, 37.24], [126.27, 33.12], [130.87, 37.5]]), pin: true },
    3: { pts: LAND, pin: false },
  };

  function enter() {
    var ui = C.ui;
    C.teacher = true;
    C.sel = null;
    document.getElementById("a1-title").hidden = true;
    document.getElementById("a1-pick").hidden = true;
    K.require("a1explore").closeSheet();
    K.require("a1layers").closeBand(true);
    C.setScreen("teacher");
    C.applyTextScale();
    var X = K.require("a1explore");
    X.resetFogCache();
    C.MV.highlight(null);
    X.refreshAll({});
    // 머리 띠
    var h = document.getElementById("a1-thead");
    h.textContent = "";
    // 상단 띠에는 행동 버튼을 두지 않는다(DESIGN 7장) — 도구는 왼쪽 차시 목록 아래
    h.append(ui.btn({ kind: "icon", icon: "back", label: "타이틀로", onClick: exit }),
      el("h2", { class: "a1-thead__h", text: "수업 화면" }),
      el("p", { class: "a1-thead__note k-ui", text: "안개 없이 167개 시·군을 모두 보여 줘요. 학생 기록은 바뀌지 않아요." }));
    // 차시 목록
    var nav = document.getElementById("a1-lessons");
    nav.textContent = "";
    var ol = el("ol", { class: "a1-lessons__list", "aria-label": "차시" });
    for (var n = 1; n <= 6; n++) (function (n) {
      var w = C.t("W9." + n, { title: n + "차시" });
      var b = el("button", { type: "button", class: "a1-lesson", "data-n": String(n), "aria-pressed": "false" }, el("span", { class: "a1-lesson__no k-num", text: String(n) }), el("span", { text: w.title }));
      b.addEventListener("click", function () { lesson(n); });
      ol.appendChild(el("li", {}, b));
    })(n);
    nav.appendChild(ol);
    nav.appendChild(el("div", { class: "a1-lessons__tools", role: "group", "aria-label": "수업 도구" },
      ui.btn({ kind: "quiet", label: "고을 비교", icon: "layer-pop", onClick: compare }),
      ui.btn({ kind: "quiet", label: "무작위 뽑기", icon: "locate", onClick: randomPick })));
    // 좁은 화면: 차시 줄이 옆으로 넘치면 오른쪽 끝에 [더 보기] 표시(누르면 옆으로 밀어 줌). 끝까지 밀면 사라짐.
    var more = ui.btn({ kind: "icon", icon: "next", label: "차시 더 보기", class: "a1-lessons__more", onClick: function () { nav.scrollBy({ left: nav.clientWidth * 0.7, behavior: K.reducedMotion() ? "auto" : "smooth" }); } });
    more.tabIndex = -1;   // 키보드는 차시 버튼을 Tab으로 차례로 지나가며 저절로 보임
    nav.appendChild(more);
    if (!nav._a1more) { nav._a1more = true; nav.addEventListener("scroll", K.debounce(syncMore, 60), { passive: true }); }
    measure();
    if (!resizeOn) {
      resizeOn = true;
      K.bus.on("a1:resize", function () { if (C.teacher) { measure(); setTimeout(function () { aim(cur); }, 40); } });
      K.bus.on("ui:textscale", function () { if (C.teacher) setTimeout(function () { measure(); aim(cur); }, 30); });
    }
    lesson(1);
  }
  var resizeOn = false;
  /* 머리 띠 높이(글자 1.25배·좁은 화면에서 줄바꿈)에 맞춰 지도·차시 목록 위치를 잡음 */
  function measure() {
    var h = document.getElementById("a1-thead").offsetHeight;
    document.documentElement.style.setProperty("--a1-thead-h", h + "px");
    var nav = document.getElementById("a1-lessons");
    var row = getComputedStyle(nav).flexDirection === "row";
    document.documentElement.style.setProperty("--a1-lessons-h", (row ? nav.offsetHeight : 0) + "px");
    // 좁은 화면: 지도 상자를 차시 설명 띠 위까지만(그래야 가장 멀리 본 지도가 남은 칸에 맞춰 그려짐 — 검수 2)
    var band = document.getElementById("a1-tband");
    document.documentElement.style.setProperty("--a1-tband-h", (band && !band.hidden ? band.offsetHeight : 0) + "px");
    syncMore();
  }
  function syncMore() {
    var nav = document.getElementById("a1-lessons"), more = nav && nav.querySelector(".a1-lessons__more");
    if (!more) return;
    var row = getComputedStyle(nav).flexDirection === "row";
    more.hidden = !(row && nav.scrollWidth - nav.clientWidth - nav.scrollLeft > 8);
  }

  function lesson(n, keep) {
    cur = n;
    C.pinEdge = n === 1;   // 화면 밖 섬 표식을 가장자리 화살표로 보이는 것은 1차시(위치와 영역)만
    var w = C.t("W9." + n, null);
    if (!w) return;
    document.querySelectorAll(".a1-lesson").forEach(function (b) {
      var on = +b.dataset.n === n;
      b.setAttribute("aria-pressed", String(on));
      if (on && b.scrollIntoView) { var nav = document.getElementById("a1-lessons"); if (nav.scrollWidth > nav.clientWidth) b.scrollIntoView({ block: "nearest", inline: "nearest" }); }
    });
    syncMore();
    var L = K.require("a1layers");
    if (!keep) {
      L.setLayer(w.layer, null);   // 기후 차시도 "한 해"부터: 수업 질문 1·2(어디가 더 따뜻한가, 비가 많은 곳)가 한 해 지도 내용이고, 계절풍은 [여름]·[겨울]로 넘겨 본다
      C.MV.setCameraPreset(CAM[n], 0);
    }
    var band = document.getElementById("a1-tband");
    band.textContent = "";
    var lw = C.t("W3." + w.layer, { body: [] });
    var lg = el("ul", { class: "a1-legend", "aria-label": "범례" });
    L.legendItems(w.layer, C.season).forEach(function (it) { var li = el("li"); li.innerHTML = it[0]; li.appendChild(el("span", { text: it[1] })); lg.appendChild(li); });
    var asks = el("ol", { class: "a1-asks" });
    w.asks.forEach(function (a) { asks.appendChild(el("li", { text: a })); });
    var extra = null;
    if (w.layer === "climate") {
      extra = C.ui.choice({ legend: "계절", value: C.season || "year", options: [{ value: "year", label: "한 해" }, { value: "summer", label: "여름" }, { value: "winter", label: "겨울" }],
        onChange: function (v) { L.setLayer("climate", v === "year" ? null : v); lesson(n, true); } }).el;
      extra.classList.add("a1-season");
    }
    // 몸만 스크롤하고 [문제 띄우기]는 아래에 고정. 아래로 더 있으면 끝 줄을 흐리게 해 "잘린 글"이 아니라 "이어지는 글"로 보이게(검수 2)
    var body = el("div", { class: "a1-tband__body" },
      el("div", { class: "a1-tband__head" }, el("span", { class: "a1-tband__no k-num", text: n + "차시" }), el("h3", { class: "a1-tband__h", text: w.title }), extra),
      el("p", { class: "a1-tband__goal" }, el("b", { text: "목표 " }), w.goal),
      lg,
      el("p", { class: "a1-tband__p", text: (C.season && lw[C.season] ? lw[C.season] : lw.body).join(" ") }),
      el("h4", { class: "a1-tband__sub", text: "수업 질문" }), asks);   // 교사용 말 "발문" 대신(검수 55)
    band.append(body,
      el("div", { class: "a1-tband__act" }, C.ui.btn({ kind: "primary", label: "문제 띄우기", icon: "help", onClick: function () { showQuiz(); } })));
    var more = function () { body.classList.toggle("is-more", body.scrollHeight - body.clientHeight - body.scrollTop > 6); };
    body.addEventListener("scroll", K.debounce(more, 30), { passive: true });
    band.hidden = false;
    setTimeout(more, 30);
    K.require("a1explore").refreshPins();
    measure();
    if (!keep) setTimeout(function () { aim(n); }, 60);
  }

  /* 지도를 가리는 것(차시 설명 띠·차시 줄·지도 도구)을 뺀 남은 칸(지도 상자 좌표) */
  function freeRect() {
    var root = C.MV.root.getBoundingClientRect();
    var band = document.getElementById("a1-tband"), nav = document.getElementById("a1-lessons"), rail = document.getElementById("a1-rail");
    var br = band.hidden ? null : band.getBoundingClientRect();
    var navCol = getComputedStyle(nav).flexDirection === "column" && getComputedStyle(nav).display !== "grid";
    var nl = navCol ? nav.getBoundingClientRect().right : root.left;
    var W = root.right, H = root.bottom, cand = [];
    if (!br || !br.width) cand.push({ l: nl, t: root.top, r: W, b: H });
    else {
      cand.push({ l: Math.max(nl, br.right), t: root.top, r: W, b: H });          // 띠 오른쪽(넓은 화면)
      cand.push({ l: nl, t: root.top, r: W, b: Math.min(H, br.top) });           // 띠 위쪽(좁은 화면 아래 시트)
    }
    var best = null, bs = -1;
    cand.forEach(function (q) { var sc = Math.min(q.r - q.l, (q.b - q.t) * 1.05); if (sc > bs) { bs = sc; best = q; } });
    var rr = rail && getComputedStyle(rail).display !== "none" ? rail.getBoundingClientRect() : null;
    if (rr && rr.width && rr.left < best.r && rr.right > best.l && rr.bottom > best.t && rr.top < best.b) best.r = Math.min(best.r, rr.left - 4);
    return { l: best.l - root.left, t: best.t - root.top, r: best.r - root.left, b: best.b - root.top };
  }
  function syncCam(R) { var t = R.three && R.three(); if (t && t.camera) t.camera.updateMatrixWorld(); }
  /** 점들(경도·위도)이 rect(지도 상자 좌표) 안에 다 들어오는 가장 가까운 확대를 찾고 가운데를 맞춤 */
  function fitTo(lls, rect, pin, force) {
    var MV = C.MV, R = MV.renderer && MV.renderer();
    if (!R || !R.project) return false;
    var ws = lls.map(function (ll) { return MV.resolvePos({ lonlat: ll, y: 0.3 }); }).filter(Boolean);
    if (!ws.length) return false;
    // 표식(점 + 오른쪽 이름 + 위쪽 손잡이) 자리만큼 안쪽으로
    var m = pin ? { l: 18, t: 44, r: 64, b: 16 } : { l: 12, t: 12, r: 12, b: 12 };
    var tg = { l: rect.l + m.l, t: rect.t + m.t, r: rect.r - m.r, b: rect.b - m.b };
    if (tg.r - tg.l < 80 || tg.b - tg.t < 80) return false;
    var v0 = MV.getView(), tilt = v0.tilt;
    var cx = 0, cz = 0;
    ws.forEach(function (w) { cx += w.x; cz += w.z; }); cx /= ws.length; cz /= ws.length;
    function box() {
      var b = { l: 1e9, t: 1e9, r: -1e9, b: -1e9 };
      ws.forEach(function (w) { var p = R.project(w); b.l = Math.min(b.l, p.x); b.r = Math.max(b.r, p.x); b.t = Math.min(b.t, p.y); b.b = Math.max(b.b, p.y); });
      return b;
    }
    function centre(z) {
      for (var k = 0; k < 4; k++) {
        R.setView({ x: cx, z: cz, zoom: z, tilt: tilt, yaw: 0 }, 0); syncCam(R);
        var bb = box();
        var sx = (tg.l + tg.r) / 2 - (bb.l + bb.r) / 2, sy = (tg.t + tg.b) / 2 - (bb.t + bb.b) / 2;
        if (Math.abs(sx) < 0.5 && Math.abs(sy) < 0.5) return bb;
        var p0 = R.project({ x: cx, y: 0, z: cz }), px = R.project({ x: cx + 1, y: 0, z: cz }), pz = R.project({ x: cx, y: 0, z: cz + 1 });
        var a = px.x - p0.x, b = pz.x - p0.x, c = px.y - p0.y, d = pz.y - p0.y, det = a * d - b * c;
        if (Math.abs(det) < 1e-9) break;
        cx -= (d * sx - b * sy) / det;
        cz -= (-c * sx + a * sy) / det;
      }
      R.setView({ x: cx, z: cz, zoom: z, tilt: tilt, yaw: 0 }, 0); syncCam(R);
      return box();
    }
    function fits(bb) { return bb.r - bb.l <= tg.r - tg.l + 0.5 && bb.b - bb.t <= tg.b - tg.t + 0.5; }
    var lo = 0, hi = 0.7, best = null;
    var ok = fits(centre(0));
    best = { zoom: 0, x: cx, z: cz };
    if (ok) {
      for (var i = 0; i < 9; i++) {
        var mid = (lo + hi) / 2;
        if (fits(centre(mid))) { lo = mid; best = { zoom: mid, x: cx, z: cz }; } else hi = mid;
      }
    }
    if (ok || force) MV.setView({ x: best.x, z: best.z, zoom: best.zoom, tilt: tilt, yaw: 0 }, 0);
    else MV.setView(v0, 0);
    return ok;
  }
  /** 차시 카메라: 맞춤 차시는 남은 칸에 맞추고, 나머지는 정한 자리에서 넓은 화면만 띠 폭만큼 비켜 줌 */
  function aim(n) {
    if (!C.teacher) return;
    var f = FIT[n];
    if (f) {
      // 섬까지 다 못 넣는 좁은 화면(가장 멀리 봐도 폭이 모자람): 본토·제주를 맞추고, 화면 밖 섬 표식은 가장자리에 화살표로(a1_explore.placePins)
      var rc = freeRect();
      if (fitTo(f.pts, rc, f.pin) || fitTo(LAND, rc, false, true)) { K.require("a1explore").refreshPins(); return; }
    }
    C.MV.setCameraPreset(CAM[n], 0);
    var band = document.getElementById("a1-tband");
    if (window.innerWidth >= 900 && band && !band.hidden) K.require("a1layers").shiftForPanel(band.getBoundingClientRect().right, 0);
  }

  /* 문제 띄우기: 보기 3개를 크게, [정답 공개] 전까지 정답 숨김, 해설 한 줄 */
  function showQuiz() {
    var w = C.t("W9." + cur, null);
    var Q = K.require("quiz");
    var pool = Q.fromConcept(C.D.quiz);
    var sq = Q.pickConcept(pool, { domain: w ? w.domain : null, history: hist });
    if (!sq) return;
    hist = Q.record(hist, sq.id, true);
    sq = Q.shuffle(sq);
    var I = K.require("icons");
    var box = el("div", { class: "a1-tq" });
    box.appendChild(el("p", { class: "a1-tq__q", text: sq.q }));
    var ol = el("ol", { class: "a1-tq__opts" });
    var lis = sq.choices.map(function (c, i) { var li = el("li", { class: "a1-tq__o" }, el("span", { class: "a1-tq__no k-num", text: String(i + 1) }), el("span", { class: "a1-tq__t", text: c }), el("span", { class: "a1-tq__res" })); ol.appendChild(li); return li; });
    box.appendChild(ol);
    var exp = el("div", { class: "a1-tq__exp", "aria-live": "polite" });
    box.appendChild(exp);
    var revealed = false;
    var dlg = C.ui.dialog({
      title: "국토 문제 · " + Q.DOMAIN_LABEL[sq.domain], body: box, width: 760,
      actions: [
        { label: "다른 문제", kind: "secondary", onClick: function () { setTimeout(showQuiz, 180); } },
        { label: "정답 공개", kind: "primary", primary: true, onClick: function () {
          if (revealed) return false;
          revealed = true;
          lis.forEach(function (li, i) {
            if (i === sq.answer) { li.classList.add("is-answer"); li.querySelector(".a1-tq__res").append(I.node("check", 24), el("span", { text: "정답" })); }
            else li.classList.add("is-dim");
          });
          exp.appendChild(el("div", { class: "k-explain is-right" }, I.node("check", 24), el("p", {}, el("span", { class: "k-explain__h", text: (sq.answer + 1) + "번 " }), sq.explain)));
          var b = dlg.el.querySelector(".k-dialog__actions .k-btn--primary");
          if (b) C.ui.setDisabled(b, true, "이미 공개했어요");
          return false;
        } },
      ],
    });
    dlg.el.classList.add("a1-tq-dlg");
  }

  /* 고을 비교: 두 고을을 나란히 */
  function compare() {
    var pick = [];
    C.openSearch(function (a) {
      pick.push(a);
      setTimeout(function () {
        C.openSearch(function (b) { pick.push(b); showCompare(pick[0], pick[1]); }, "비교할 둘째 고을");
      }, 60);
    }, "비교할 첫째 고을");
  }
  function showCompare(a, b) {
    var CS = K.require("citysheet"), D = C.D;
    function col(u) {
      var c = D.cities[u];
      var terr = CS.terrain(D.graph.terr[u], { app: "app1" });
      var dl = el("dl", { class: "k-dl" },
        el("dt", { text: "기후" }), el("dd", { text: CS.zoneName(c.climateZone) + " 지역 · " + ({ 3: "비 많음", 2: "비 보통", 1: "비 적음" }[c.rainClass]) + (c.snowy ? " · 눈 많음" : "") + " · 어림 기온 한 해 " + K.require("a1layers").tempOf(u).toFixed(1) + "℃, 1월 " + K.require("a1layers").tempOf(u, "winter").toFixed(1) + "℃, 8월 낮 " + K.require("a1layers").tempOf(u, "summer").toFixed(1) + "℃" }),
        el("dt", { text: "인구" }), el("dd", { text: CS.POP[(c.popClass || 1) - 1] }),
        el("dt", { text: "산업" }), el("dd", { text: (c.industry || []).slice(0, 4).map(function (x) { return CS.A1.ind[x] || x; }).join(" · ") }),
        el("dt", { text: "바다" }), el("dd", { text: c.sea ? c.sea : "닿지 않음" }));
      var tt = CS.title(c, { app: "app1", status: { stamped: true } });
      var se = tt.querySelector(".k-cs__status"); if (se) se.remove();
      return el("section", { class: "a1-cmp__col" }, tt, CS.nickname(c), K.require("a1explore").terrNote(el("div", {}, terr), c, D.graph.terr[u]), dl, CS.goods(c, { goods: D.goods, app: "app1" }));
    }
    C.MV.highlight([a, b], "select");
    C.ui.dialog({ title: "고을 비교", body: el("div", { class: "a1-cmp" }, col(a), col(b)), width: 900 }).then(function () { C.MV.highlight(null); });
  }

  function randomPick() {
    var u = Math.floor(Math.random() * C.D.U);
    K.require("a1explore").select(u, { snap: "half" });
    C.MV.focus(u, { zoom: 0.62 });
    C.ui.live("뽑힌 고을은 " + K.josa(C.name(u), "이에요") + ".");
  }

  function exit() {
    C.teacher = false;
    C.pinEdge = false;
    K.require("a1layers").setLayer(null);
    K.require("a1explore").closeSheet();
    document.getElementById("a1-tband").hidden = true;
    K.require("a1explore").resetFogCache();
    C.applyTextScale();
    C.MV.highlight(null);
    document.documentElement.style.removeProperty("--a1-thead-h");
    C.showTitle();
  }

  return { enter: enter, exit: exit, lesson: lesson, aim: aim, freeRect: freeRect, showQuiz: showQuiz, compare: compare, showCompare: showCompare, randomPick: randomPick };
});
