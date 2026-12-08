/* ui/banners.js — 「문명: 한국」 고을 배너 목록 만들기(상태 → MV.labels kind:"banner", 07_ux_plan 4.3)
 * 소유: A1. 모양은 ux_map.css(.kmap-bn), 놓기·겹침·확대 단계는 shared/js/labels.js.
 *
 * K.require("a2banners") →
 *   refresh()        지금 상태(C.st·C.fogArr·C.sel·렌즈)로 배너 + 상인 도착 표를 만들어 MV.labels 로 보냄.
 *                    mapsync.pushMarkers 끝에서 부름(장기알이 움직이면 배너도 말 위로). 바뀐 배너만 DOM을 다시 만든다.
 *   list()           refresh 가 보내는 목록(시험·디버그용)
 *   setLens(o)       렌즈(A2)가 후보 고을을 배너에 표시: o = {cands: {city: {text, icon?, value?, bad?}}, keep?: [city]}
 *                      cands  → 테두리 석황 점선(data-st "cand", bad면 "cand bad") + 2줄 글(비용·결과) + 우선순위 500+value
 *                               Z1에서도 보임(Z0은 고른 고을·도읍만).
 *                      keep   → 후보는 아니지만 렌즈 중 꼭 보여야 할 고을(우선순위 400)
 *                    setLens(null) = 끔. 부르면 바로 refresh.
 *   PRIO             우선순위 표(4.3.2)
 * 확대 단계(band): Z0 < 0.32(전국: 세력 깃발 배너 — 도읍 자리에 "청룡 · 23곳", 화면 밖이면 가장자리에 붙여 늘 보임) · Z1 < 0.58(주인 있는 고을 전부·인구 3 이상 중립·후보·고른 곳 — 겹치면 우선순위로 정리)
 *                  · Z2(보이는 모든 고을). 단계 경계는 MV.ZOOM_BANDS, 단계가 바뀌면 labels.js 가 그 단계 내용으로 다시 그린다.
 */
K.define("a2banners", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var PRIO = { sel: 1000, eta: 600, cand: 500, keep: 400, cap: 300, mine: 200, other: 100, neutral: 0, perPop: 10 };
  // 문장 모양 색: DESIGN 3.3 "판 위 글자색"(현무 한지 · 나머지 먹)
  var MARK = { hyeonmu: "#eae4d7", cheongryong: "#1a1612", baekho: "#1a1612", jujak: "#1a1612" };
  var lens = null;
  var last = [];
  var incCache = { st: null, prod: 0 };

  function prodPerTurn(st, f) {
    if (incCache.st === st && incCache.f === f) return incCache.prod;
    var p = 0;
    try { p = C.E.income(st, f).net.prod || 0; } catch (e) { p = (st.factions[f].lastIncome || {}).prod || 0; }
    incCache = { st: st, f: f, prod: p };
    return p;
  }

  /* 내 고을의 지금 공사 줄: 대기열에서 그 고을 첫 항목 + 앞 항목까지 합친 남은 턴(첫 칸부터 차례로 채움) */
  function queueRows(st, f) {
    var F = st.factions[f], per = prodPerTurn(st, f), acc = 0, out = {};
    (F.queue || []).forEach(function (q) {
      acc += Math.max(0, (q.cost || 0) - (q.prog || 0));
      if (out[q.city]) return;
      var t = per > 0 ? Math.max(1, Math.ceil(acc / per)) + "턴" : "멈춤";
      out[q.city] = { icon: C.itemIcon(q), text: C.itemName(q) + " " + t };
    });
    return out;
  }

  /* 시설 칸: 보통 칸(RU.CITY_SLOTS) + 성곽 칸 하나 */
  function slotsOf(st, i) {
    var B = st.bld[i] || {}, RU = C.E.rules, n = 0, out = [];
    (RU.FAC_ORDER || []).forEach(function (id) { if (id !== "wall" && B[id]) n++; });
    var cap = RU.CITY_SLOTS || 2;
    for (var k = 0; k < Math.max(cap, n); k++) out.push(k < n ? "b" : "e");
    out.push(B.wall ? "W" : "w");
    return { list: out, built: n + (B.wall ? 1 : 0) };
  }

  function hp10(st, i) {
    var CB = K.require("eng.combat"), mx = CB.garrisonMax(st, i) || 1, hp = st.ghp[i];
    if (hp == null) return { v: 10, hurt: false };
    return { v: Math.max(0, Math.min(10, Math.round((hp / mx) * 10))), hurt: hp < mx };
  }

  function build() {
    var st = C.st, out = [];
    if (!st || !C.D) return out;
    var me = C.viewer;
    var fog = C.fogArr || C.E.fog(st, me);
    var sel = C.sel ? C.sel.city : null;
    var hasPiece = {};
    st.units.forEach(function (u) { if (fog[u.at] === 2 || u.f === me) hasPiece[u.at] = 1; });
    var war = {};
    st.factions.forEach(function (F, f) {
      if (f === me) return;
      try { war[f] = C.E.diploStatus(st, me, f).st === "war"; } catch (e) { war[f] = false; }
    });
    var count = {};
    st.owner.forEach(function (o) { if (o >= 0) count[o] = (count[o] || 0) + 1; });
    var qrow = st.factions[me] ? queueRows(st, me) : {};
    // 전국 보기 깃발 자리: 살아 있는 세력마다 하나(4.3.2 · C-1 f) — 도읍을 봤으면 도읍, 아니면 아는 고을 중 가장 큰 곳,
    // 아는 고을이 없으면 도읍 자리에 깃발만(시작 배치는 판 설정에서 이미 공개된 정보)
    var flagAt = {}, flagPop = {};
    st.factions.forEach(function (F, f) {
      if (F.alive && F.capital != null && F.capital >= 0 && fog[F.capital] > 0 && st.owner[F.capital] === f) { flagAt[f] = F.capital; flagPop[f] = 99; }
    });
    st.owner.forEach(function (o, i) {
      if (o < 0 || !st.factions[o].alive || fog[i] === 0 || flagPop[o] === 99) return;
      var pc = C.D.cities[i].popClass || 1;
      if (flagAt[o] == null || pc > flagPop[o]) { flagAt[o] = i; flagPop[o] = pc; }
    });
    var cands = lens && lens.cands ? lens.cands : null;
    var keep = {};
    if (lens && lens.keep) lens.keep.forEach(function (c) { keep[c] = 1; });

    C.D.cities.forEach(function (c, i) {
      if (fog[i] === 0) return;
      var o = st.owner[i];
      var fid = o >= 0 ? C.fid(o) : null;
      var F = o >= 0 ? st.factions[o] : null;
      var cap = !!(F && F.capital === i);
      var pop = c.popClass || 1;
      var mine = o === me && o >= 0;
      var isSel = sel === i;
      var cd = cands && cands[i];
      var stl = [];
      if (isSel) stl.push("sel");
      if (cd) stl.push(cd.bad ? "cand bad" : "cand");
      if (mine) stl.push("mine");
      if (o >= 0 && war[o]) stl.push("war");
      if (fog[i] === 1) stl.push("seen");
      var h = hp10(st, i);
      var showHp = h.hurt || (o >= 0 && war[o]) || isSel;
      var bn = {
        city: i, f: fid, shape: fid ? C.SHAPE[fid] : "pole", fill: fid ? C.FHEX[fid] : null, mark: fid ? MARK[fid] : null,
        name: c.name, cap: cap, pop: null, row2: null, slots: null, hp: null, st: stl.join(" ")
      };
      // Z2: 1줄 전체(인구 상자) + 내 고을 2줄(공사 있거나 시설이 있을 때: 공사 · 시설 칸) + 체력
      var z2 = { pop: o >= 0 ? pop : null, hp: showHp ? h.v : null };
      // 내 고을 2줄은 공사가 있을 때(고른 고을은 늘) — 공사 + 시설 칸
      if (mine && (qrow[i] || isSel)) { z2.row2 = qrow[i] || null; z2.slots = slotsOf(st, i).list; }
      if (cd) { z2.row2 = { icon: cd.icon || null, text: cd.text }; z2.slots = null; }
      // Z1: 문장 + 지명(+ 내 고을 인구 상자), 후보는 2줄 글, 전쟁 상대·고른 곳은 체력
      var z1show = isSel || o >= 0 || pop >= 3 || !!cd || !!keep[i];   // Z1: 주인 있는 고을 전부(누구 땅인지가 이 단계의 목적) + 큰 중립 고을
      var z1 = z1show ? { pop: mine ? pop : null, row2: cd ? { icon: cd.icon || null, text: cd.text } : null, hp: showHp && (isSel || (o >= 0 && war[o])) ? h.v : null } : false;
      // Z0: 세력 깃발 배너(세력마다 하나: 도읍, 도읍을 못 봤으면 아는 고을 중 가장 큰 곳) · 고른 고을
      var z0 = false;
      if (o >= 0 && flagAt[o] === i) z0 = { name: C.fname(o) + " · " + (count[o] || 0) + "곳", cap: false, pop: null, row2: null, slots: null, hp: null, pin: true,
        st: stl.filter(function (x) { return x !== "seen" && x !== "cand" && x !== "cand bad"; }).concat(["flag"]).join(" ") };
      else if (isSel) z0 = { pop: null, row2: null, slots: null, hp: h.v };
      var pr = isSel ? PRIO.sel : cd ? PRIO.cand + Math.max(0, Math.min(99, +cd.value || 0)) : keep[i] ? PRIO.keep : cap ? PRIO.cap : mine ? PRIO.mine + pop * PRIO.perPop : o >= 0 ? PRIO.other + pop * PRIO.perPop : pop * PRIO.perPop;
      pr += (200 - i) * 0.001; // 같은 점수면 고을 번호 작은 것
      out.push({ id: "c" + i, kind: "banner", unitId: i, priority: pr, dy: hasPiece[i] ? -30 : -6, pad: 3, bn: bn, lod: { 0: z0, 1: z1, 2: z2 } });
    });
    // 아는 고을이 하나도 없는 세력: 깃발만(전국 보기에서만)
    st.factions.forEach(function (F, f) {
      if (!F.alive || flagAt[f] != null || F.capital == null || F.capital < 0) return;
      var fid = C.fid(f);
      out.push({ id: "fz" + f, kind: "banner", unitId: F.capital, priority: PRIO.cap, dy: -6, pad: 3,
        bn: { city: F.capital, f: fid, shape: C.SHAPE[fid], fill: C.FHEX[fid], mark: MARK[fid], name: C.fname(f) + " · " + (count[f] || 0) + "곳", cap: false, pop: null, row2: null, slots: null, hp: null, st: "flag", pin: true },
        lod: { 0: {}, 1: false, 2: false } });
    });
    // 상인 도착 표: 배너 바로 위(배너가 안 보이면 제 자리), 늘 보임
    var mp = C.merchantPaths ? C.merchantPaths() : [];
    mp.forEach(function (m) {
      out.push({ id: "eta" + m.id, text: m.eta === 0 ? "이번 턴" : m.eta + "턴", unitId: m.to, kind: "cost", priority: PRIO.eta, minZoom: 0, always: true,
        above: "c" + m.to, dy: hasPiece[m.to] ? -54 : -30, cls: m.preview ? "a2-eta is-preview" : "a2-eta" });
    });
    return out;
  }

  // 지도 위에 뜬 판(B1·B2 소유 요소): 배너가 그 밑에 반쯤 깔리지 않게 피함
  var BLOCK = ["a2-tabs", "a2-next", "a2-rail", "a2-log-tab", "a2-todo-drawer", "a2-newsbox", "a2-drawer-log", "a2-notes", "a2-lensbar"];
  var blockHooked = null;
  function blockList() {
    var out = [];
    for (var i = 0; i < BLOCK.length; i++) {
      var e = document.getElementById(BLOCK[i]);
      if (!e || e.hidden || !e.getClientRects().length) continue;
      out.push(e);
    }
    return out;
  }
  function refresh() {
    if (!C.MV || !C.st) return;
    if (blockHooked !== C.MV && C.MV.setLabelBlockers) { blockHooked = C.MV; C.MV.setLabelBlockers(blockList); }
    last = build();
    C.MV.labels(last);
  }

  return {
    refresh: refresh,
    list: function () { return last; },
    build: build,
    setLens: function (o) { lens = o && (o.cands || o.keep) ? o : null; refresh(); },
    getLens: function () { return lens; },
    PRIO: PRIO,
  };
});
