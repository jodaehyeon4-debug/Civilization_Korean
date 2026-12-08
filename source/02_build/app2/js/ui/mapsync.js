/* ui/mapsync.js — 상태 → 지도 동기화(영토 색·무늬, 이름표, 장기알·성·깃발, 무역로 선, 고르기 강조)
 * a2_main.js에서 떼어 옴(07_ux_plan Z0, 동작 동일). 상태는 읽기만 한다.
 *
 * K.require("a2mapsync") → { syncMap, pushMarkers, applyHighlights, merchantPaths, setLunge, TERR }
 *   syncMap(force)      fog 계산(C.fogArr) → MV.setUnitStyles(바뀐 칸만)
 *                       → pushMarkers(+ 배너) → pushLines(무역로·상인 길, 무역 렌즈면 내 길 굵게·남의 길 숨김) → applyHighlights. force = 캐시 무시
 *   pushMarkers()       장기알(부대)·도읍 성·깃발 → MV.setMarkers, 이어서 고을 배너(ui/banners.js refresh → MV.labels)
 *                       배너는 고른 고을·말 자리·공사·체력에 따라 바뀌므로 고르기가 바뀔 때도(C.selectCity → pushMarkers) 다시 만든다.
 *   확대 단계(MV.onZoomBand): Z0 전국 보기에서 영토 색을 진하게(MV.setTerritoryEmphasis 3 → 무늬 ×1.4), 나머지 1
 *   applyHighlights()   렌즈(ui/lens.js view: 어둡게·후보·사건) + 고른 고을·부대의 이동/공격 후보·상인 목적지 → MV.highlight
 *   merchantPaths()     [{id, to, eta, path, preview}] 내 상인의 길(목적지 있음 + 고르는 중 C.mdest)
 *   setLunge(l)         전투 연출용 장기알 위치 덮어쓰기 {id, xy} 또는 null(그 뒤 pushMarkers 호출은 부른 쪽)
 *   TERR                세력별 영토 표시 값(DESIGN 3.3: 색 + 무늬)
 * 같은 함수를 C.syncMap / C.pushMarkers / C.applyHighlights / C.merchantPaths 로도 건다(ui/*.js·시험이 씀).
 * 배너(A1)·렌즈(A2) 작업이 이 파일을 이어서 고친다.
 */
K.define("a2mapsync", function (K) {
  "use strict";
  var C = K.require("a2ctx");

  var styleKey = [];
  var lunge = null;
  var bandHooked = false;
  var EMPH = { 0: 3, 1: 1, 2: 1 };   // 확대 단계별 영토 섞기 배율(07_ux_plan 4.3.2)
  function hookBand(MV) {
    if (bandHooked || !MV.onZoomBand) return;
    bandHooked = true;
    MV.onZoomBand(function (b) { MV.setTerritoryEmphasis(EMPH[b] || 1); });
    MV.setTerritoryEmphasis(EMPH[MV.zoomBand()] || 1);
  }
  // 영토 표시(DESIGN 3.3: 색 + 무늬). 무늬는 세력마다 다른 모양이라 흑백에서도 구분된다.
  var TERR = {
    hyeonmu: { mix: 0.1, pat: "hex", str: 0.1, col: "hyeonmu", roof: "#3f4b5e" },   // 지붕은 먹빛 기와(순흑이면 집이 덩어리로 보임)
    cheongryong: { mix: 0.06, pat: "wave", str: 0.42, col: "#8fd4f2" },   // 물결은 밝은 하늘빛(어두운 산 위·흑백에서도 보이게)
    baekho: { mix: 0.1, pat: "stripe", str: 0.17, col: "baekho" },
    jujak: { mix: 0.08, pat: "zigzag", str: 0.3, col: "jujak" }
  };
  C.fogArr = null;

  function syncMap(force) {
    var st = C.st;
    if (!st || !C.MV) return;
    var MV = C.MV;
    hookBand(MV);
    var fog = (C.fogArr = C.E.fog(st, C.viewer));
    var hide = document.getElementById("a2-cover").hidden === false;
    var n = st.owner.length;
    var styles = {};
    for (var i = 0; i < n; i++) {
      var o = st.owner[i];
      var fg = fog[i] === 2 ? "clear" : fog[i] === 1 ? "seen" : "hidden";
      var b = o >= 0 && fog[i] > 0 ? C.fid(o) : null;
      var k = fg + "|" + b;
      if (force || styleKey[i] !== k) {
        styleKey[i] = k;
        // 땅은 제 지형색을 살리고(세력 색은 옅게만 섞음) 세력은 국경 띠 + 영토 무늬 + 지붕 + 이름표 인장으로 읽는다
        var T = b ? TERR[b] : null;
        styles[i] = { fog: fg, border: b, fill: b, fillMix: T ? T.mix : 0.35, roof: T && T.roof ? T.roof : b, pattern: T ? T.pat : null, patStrength: T ? T.str : 0, patColor: T ? T.col : null };
      }
    }
    if (Object.keys(styles).length) MV.setUnitStyles(styles);
    // 이름표(고을 배너·상인 도착 표)는 pushMarkers 끝에서 ui/banners.js가 만든다
    pushMarkers();
    pushLines();
    applyHighlights();
    if (hide) return;
  }

  /* 무역로 선 + 상인이 걸어갈 길 → MV.setLines.
   * 무역 렌즈(07_ux_plan 4.6.3, a2lens.get()==="trade"): 내 무역로 0.13 → 0.18 · 진하게, 남의 길은 숨김. 렌즈를 끄면 원래대로.
   * 렌즈만 바뀔 때(syncMap 없이 applyHighlights만 불림)도 linesTrade가 달라지면 여기서 다시 건다. */
  var linesTrade = null;
  function tradeLens() {
    if (!K.has("a2lens")) return false;
    try { return K.require("a2lens").get() === "trade"; } catch (e) { return false; }
  }
  function pushLines() {
    var st = C.st, MV = C.MV;
    if (!st || !MV) return;
    var fog = C.fogArr || C.E.fog(st, C.viewer);
    var trade = tradeLens();
    linesTrade = trade;
    var lines = [];
    st.routes.forEach(function (r) {
      if (r.off) return;
      var mine = r.f === C.viewer;
      if (!mine && (trade || !(fog[r.from] === 2 && fog[r.to] === 2))) return;
      lines.push({ id: "r" + r.id, units: [r.from, r.to], color: mine ? "trade" : C.fid(r.f), width: mine ? (trade ? 0.18 : 0.13) : 0.09, dash: true, alpha: mine ? (trade ? 1 : 0.9) : 0.5 });
    });
    // 상인이 걸어갈 길(목적지를 정한 상인 · 고르는 중인 목적지는 더 굵게)
    merchantPaths().forEach(function (m) {
      if (m.path.length < 2) return;
      lines.push({ id: "mp" + m.id, units: m.path, color: "trade", width: m.preview ? 0.1 : 0.06, dash: !m.preview, alpha: m.preview ? 0.95 : 0.7 });
    });
    MV.setLines(lines);
  }

  /** 내 상인의 길: 목적지가 있는 상인 + 고르는 중인 목적지(C.mdest) → [{id, to, eta, path, preview}] */
  function merchantPaths() {
    var st = C.st, out = [];
    if (!st) return out;
    st.units.forEach(function (u) {
      if (u.f !== C.viewer || u.t !== "merchant") return;
      var pv = C.mdest && C.mdest.unit === u.id ? C.mdest.to : null;
      var to = pv != null ? pv : u.goal;
      if (to == null) return;
      var pl = C.E.merchantPlan(st, u.id, to);
      if (!pl.ok) return;
      out.push({ id: u.id, to: to, eta: pl.eta, path: pl.path, preview: pv != null });
    });
    return out;
  }

  function pushMarkers() {
    var st = C.st;
    if (!st) return;
    var fog = C.fogArr || C.E.fog(st, C.viewer);
    var mk = [];
    var stack = {}, cnt = {};
    var vis = st.units.filter(function (u) { return fog[u.at] === 2 || u.f === C.viewer; });
    vis.forEach(function (u) { cnt[u.at] = (cnt[u.at] || 0) + 1; });
    // 한 고을에 말이 여럿이면 겹치지 않게 나란히(둘) · 세모(셋)로 놓고 조금 줄인다
    var SPOT = { 1: [[0, 0.06]], 2: [[-0.23, 0.1], [0.23, 0.1]], 3: [[-0.25, 0.16], [0.25, 0.16], [0, -0.2]] };
    vis.forEach(function (u) {
      var slot = stack[u.at] = (stack[u.at] || 0) + 1;
      var n = Math.min(3, cnt[u.at]);
      var sz = (u.t === "merchant" ? 0.82 : 1) * (n === 1 ? 1 : n === 2 ? 0.78 : 0.7);
      var m = { id: "u" + u.id, kind: "piece", unitId: u.at, faction: C.fid(u.f), glyph: C.UGLYPH[u.t], hp: u.t === "merchant" ? 10 : u.hp,
        offset: SPOT[n][(slot - 1) % n], lift: C.sel.unit === u.id ? 0.1 : 0, size: sz };
      if (lunge && lunge.id === u.id) { delete m.unitId; m.xy = lunge.xy; m.moveMs = 100; }
      mk.push(m);
    });
    st.factions.forEach(function (F, f) {
      if (!F.alive || F.capital == null || F.capital < 0) return;
      if (fog[F.capital] === 0) return;
      mk.push({ id: "cap" + f, kind: "castle", unitId: F.capital, size: 1.15 });
      mk.push({ id: "flag" + f, kind: "flag", unitId: F.capital, faction: C.fid(f), size: 1.45, offset: [0.3, -0.26] });
    });
    C.MV.setMarkers(mk);
    // 고을 배너(A1): 말 자리·고르기·공사·체력이 바뀌었을 수 있음 → 다시 만듦(바뀐 배너만 DOM 갱신)
    K.require("a2banners").refresh();
  }

  /* 고르기 강조 + 렌즈(A2, 07_ux_plan 4.6): 렌즈(ui/lens.js view) → 어둡게·후보·사건, 그 위에 고른 고을·부대의 이동/공격·상인 목적지.
   * 스타일 규격(3D render3d·2D render2d 공통): prompts/ux_notes_wave2.md "A2 하이라이트 규격" — ink 음수 = −(코드 + 양).
   * 이동 가능 = 밝힘 12% + 석황 실선(빗금 없음, DESIGN v0.5) · 후보 = 밝힘 + 석황 점선 · 후보 아님 = 먹 35% · 공격 = 석간주 빗금(그대로).
   * 성능: "어둡게"는 후보 목록이 바뀔 때만 다시 건다(고을 160여 곳을 매번 다시 칠하지 않음). 나머지 이름은 매번 지우고 다시 건다. */
  var HL = {
    dim: { name: "dim", ink: -7.35, dim: 0.35 },
    cand: { name: "cand", ink: -5.12, ring: "dash", ringTok: "accent", lighten: 0.12 },
    candBad: { name: "candBad", ink: -5, ring: "dash", ringTok: "accent" },
    move: { name: "move", ink: -6.12, ring: "solid", ringTok: "accent", lighten: 0.12 },
    event: { name: "event", pattern: "hatch", patStrength: 0.1, patColorTok: "ganju" }
  };
  // 매번 지우는 이름(다른 화면이 거는 "target"·"path" 포함 — 예전 MV.highlight(null)과 같은 뜻)
  var HL_CLEAR = ["cand", "candBad", "event", "move", "attack", "attackN", "select", "target", "path", "custom"];
  var lastDim = null;
  function applyHighlights() {
    var MV = C.MV, st = C.st;
    if (!MV) return;
    if (!st) { MV.highlight(null); lastDim = null; return; }
    var LZ = K.has("a2lens") ? K.require("a2lens") : null, lv = null;
    if (LZ && LZ.view) { try { lv = LZ.view(); } catch (e) { if (window.console) console.warn("[a2mapsync] 렌즈", e); } }
    if (linesTrade !== null && tradeLens() !== linesTrade) pushLines();   // 무역 렌즈 켜기·끄기 → 선 굵기·남의 길
    var dim = lv && lv.dim ? lv.dim : [];
    var dk = dim.join(",");
    if (dk !== lastDim) { MV.highlight(dim, HL.dim); lastDim = dk; }   // 처음 한 번은 빈 묶음으로라도 먼저 걸어 늘 맨 아래(다른 강조가 이김)
    HL_CLEAR.forEach(function (n) { MV.highlight([], n); });
    if (lv) {
      if (lv.cand && lv.cand.length) MV.highlight(lv.cand, HL.cand);
      if (lv.candBad && lv.candBad.length) MV.highlight(lv.candBad, HL.candBad);
      if (lv.event && lv.event.length) MV.highlight(lv.event, HL.event);
    }
    if (C.sel.city != null) MV.highlight([C.sel.city], "select");
    if (C.sel.unit != null && C.myTurn()) {
      var u = C.unitById(C.sel.unit);
      if (u && u.f === C.viewer) {
        var re = C.E.reachable(st, u.id);
        var ids = Object.keys(re).map(Number).filter(function (c) { return c !== u.at; });
        // 상인은 무역 렌즈가 목적지 후보를 밝히므로, 갈 수 있는 곳 중 후보가 아닌 곳만 이동 테두리
        if (u.t === "merchant" && lv && lv.cand) { var cs = {}; lv.cand.forEach(function (c) { cs[c] = 1; }); ids = ids.filter(function (c) { return !cs[c]; }); }
        MV.highlight(ids, HL.move);
        var at = u.t === "merchant" ? [] : C.E.attackTargets(st, u.id).map(function (x) { return x.city; });
        // 전쟁 상대 = 진한 붉은 빗금, 주인 없는 고을(수비대) = 옅은 빗금 + 붉은 테두리 → 둘레 땅이 온통 붉어지지 않게
        MV.highlight(at.filter(function (c) { return st.owner[c] >= 0; }), "attack");
        MV.highlight(at.filter(function (c) { return st.owner[c] < 0; }), { name: "attackN", pattern: "hatch", patStrength: 0.13, patColorTok: "ganju", ink: 3 });
        MV.highlight([u.at], "select");
        if (C.mdest && C.mdest.unit === u.id) MV.highlight([C.mdest.to], "target");
        else if (u.t === "merchant" && u.goal != null) MV.highlight([u.goal], "target");
      }
    }
  }

  function setLunge(l) { lunge = l || null; }

  C.syncMap = syncMap;
  C.merchantPaths = merchantPaths;
  C.pushMarkers = pushMarkers;
  C.applyHighlights = applyHighlights;

  return { syncMap: syncMap, pushMarkers: pushMarkers, applyHighlights: applyHighlights, merchantPaths: merchantPaths, setLunge: setLunge, TERR: TERR };
});
