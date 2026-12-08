/* mapview.js — 두 앱이 쓰는 유일한 지도 API (01_plan.md C2, C4, DESIGN.md 5·11장)
 *
 *   var MV = K.require("mapview")
 *   MV.init(container, {quality:"full"|"lite", mode:"3d"|"2d"|"auto", theme:"app1"|"app2",
 *                       map?: mapdata 객체(없으면 mapdata.current), pop?: [popClass 1..6 ×167],
 *                       label?: "지도 설명(화면 읽기용)"})  → {mode, quality, theme}
 *       mode "auto": THREE 없음·WebGL 실패·주소에 ?2d 이면 2D.
 *   MV.setUnitStyle(unitId, {fill, fillMix, paint, pattern, patStrength, patColor, fog, border, roof, ink})
 *       fill      : 색 토큰 이름(theme.tok) | "#rrggbb" | null      — 윗면에 섞을 색
 *       fillMix   : 0..1 (기본 0.35)
 *       paint     : 0..1 (기본 1)  0 = 아직 칠하지 않은 한지 밑그림(낮은 칸 + 먹선), 1 = 제 색·제 높이
 *       pattern   : "wave"|"hatch"|"hex"|"stripe"|"zigzag"|"dots"|"ripple"|"cross"|null
 *       fog       : "hidden"|"seen"|"clear" (기본 "clear")
 *       border    : 세력 토큰(hyeonmu|cheongryong|baekho|jujak) | null — 국경 리본(영토 바깥 변) + 앱2 윗면 섞기
 *       roof      : 지붕 색 토큰(없으면 앱2는 border 세력색, 앱1은 먹)
 *     MV.setUnitStyles({id: style, …}) / MV.resetStyles()  여러 개 한 번에
 *     MV.paintSweep(unitId, {ms:600, from:0}) — 시그니처 채색 연출(seat → 바깥, 칸마다 30ms 지연). Promise.
 *   MV.setLayer(name|null, payload)
 *       payload = {heightScale?: 1.6, tile?(cell, unitId, map) → TileFx|null, unit?(unitId) → TileFx|null,
 *                  lines?: [Line], marks?: [Marker], snow?: bool, houses?(unitId) → {n, scale}}
 *       TileFx = {color: 토큰|hex, mix: 0..1, h: 높이 배수, pattern, patStrength, patColor}
 *       Line   = {id, pts:[[lon,lat]…] | xy:[[x,z]…] | units:[id…], color: 토큰|hex, width: 0.35, dash: false}
 *   MV.setLines(list)       레이어와 상관없이 늘 보이는 선(무역로 등) — Line 형식
 *   MV.setMarkers(list)     [{id, kind, unitId | xy:[x,z] | lonlat:[lon,lat], faction, label, ...종류별 값}]
 *       kind: "seal"(낙관) "flag"(깃발) "piece"(장기알: glyph, hp 0..10, lift, slot) "castle"(성곽 고리)
 *             "pin"(표식 기둥: color) "badge"(윗면 둥근 표: glyph, color) "swords"(엇갈린 칼)
 *       같은 id가 다른 자리로 바뀌면 moveMs(기본 250) 동안 직선으로 미끄러짐. 새 낙관은 160ms 찍힘.
 *       새 종류: MV.registerMarker(kind, {d3: {...}, d2: fn})  (render3d.registerMarker / render2d.registerMarker 참고)
 *       장기알·표 그림: MV.registerGlyph(name, draw(ctx, size))  (캔버스 2D 그리기 함수)
 *   MV.highlight(unitIds, style)   style: "select"|"move"|"attack"|"target"|"path" | {ink, lift, pattern, patColor, patStrength}
 *       같은 style 이름끼리 덮어씀. MV.highlight(null) = 모두 지움. MV.highlight([], "move") = 그 묶음만 지움.
 *   MV.focus(unitId, {zoom: 0..1, ms}) → Promise     zoom 0 = 전국 한눈, 1 = 고을 3개 화면
 *   MV.setCameraPreset(name, ms?)   "all" "home" "metro" "center" "east" "southwest" "southeast" "jeju" "ulleung" 또는 {x,z,zoom,tilt,yaw}
 *   MV.setHome(unitId)         [내 위치] 기준 고을
 *   MV.getView() / MV.setView({x,z,zoom,tilt,yaw}, ms)
 *   MV.onPick(cb(unitId|null, cellIdx))   → 해제 함수.  K.bus "map:pick" 도 같이 나감
 *   MV.onHover(cb(unitId|null, cellIdx))  (마우스만)
 *   MV.setQuality(q)  MV.setTheme(t)  MV.setMode(m)
 *   MV.labels(list)   [{id, text, unitId | xy | lonlat, priority, minZoom, kind:"unit"|"region"|"cost"|"note"|"banner", seal, sealColor, above}]
 *       kind "banner" = 고을 배너(bn, lod — labels.js 머리 설명). 배너를 누르면 onPick 이 그 고을로 나감(끌기는 지도 이동 그대로)
 *   --- 07 UX 개편(앱2가 씀 · 모두 선택 사항이라 부르지 않으면 앱1은 전과 똑같다) ---
 *   MV.zoomBand() → 0|1|2      확대 단계 Z0 전국(zoom < 0.32) · Z1 중간(< 0.58) · Z2 가까이. 경계에서 0.006 머뭇거림(깜빡임 방지)
 *   MV.onZoomBand(cb(band, prev)) → 해제 함수   단계가 바뀔 때만 부름(카메라·2D 같은 값). MV.ZOOM_BANDS = [0.32, 0.58]
 *   MV.setInsets({top, right, bottom, left}) → 지금 값   지도 위를 덮는 판(px). focus()가 남은 영역 가운데로 옮기고,
 *       이름표·배너는 덮인 곳에 놓지 않는다. 일부만 주면 나머지는 그대로. MV.getInsets()
 *   MV.focus(id, {zoom, ms, inset:false})   inset:false 면 덮개를 무시하고 화면 한가운데로
 *   MV.setTerritoryEmphasis(k | {mix, pat})  세력 영토 섞기 배율(전국 보기 ×3 → 무늬 ×1.4). app2 테마(terrEmphasis)만, 1 = 끔
 *   MV.setLabelBlockers(fn → [Element | {left,top,right,bottom}(화면 좌표)] | null)  지도 위에 뜬 판(하단 탭·인장 판·지도 도구):
 *       배너는 그 위에 놓지 않는다(가려진 반쪽 배너 방지). 갱신마다 부르므로 가볍게(요소 몇 개)
 *   MV.labelStats() → {n, shown, ms, avg, runs, band}   이름표 갱신 시간(성능 측정). MV.labelsRemeasure()
 *   MV.setPop(arr)    고을별 popClass(1..6) → 집 모형 개수
 *   MV.worldOfUnit(id) → {x,y,z}   MV.screenOfUnit(id) → {x,y,visible}
 *   MV.stats() → {mode, quality, calls, triangles, fps}
 *   MV.themes, MV.tok(name) → "#rrggbb"(현재 테마), MV.PATTERNS
 *   MV.destroy()
 */
K.define("maptheme", function (K) {
  "use strict";
  // OKLCH → 선형 sRGB (three는 선형 색을 받고 출력 때 sRGB로 바꿈)
  function oklchLin(L, C, h) {
    var hr = (h * Math.PI) / 180;
    var a = C * Math.cos(hr), b = C * Math.sin(hr);
    var l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    var m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    var s_ = L - 0.0894841775 * a - 1.291485548 * b;
    var l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    var r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    var g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    var bb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    return [clamp01(r), clamp01(g), clamp01(bb)];
  }
  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }
  function lin2srgb(c) {
    return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }
  function srgb2lin(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function hex(lin) {
    return "#" + lin.map(function (c) {
      var v = Math.round(lin2srgb(c) * 255);
      return (v < 16 ? "0" : "") + v.toString(16);
    }).join("");
  }
  function fromHex(h) {
    h = h.replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [0, 2, 4].map(function (i) {
      return srgb2lin(parseInt(h.substr(i, 2), 16) / 255);
    });
  }
  var O = oklchLin;

  var FACTION = {
    hyeonmu: { color: O(0.30, 0.02, 255), seal: "hex", pattern: "hex", name: "현무" },
    cheongryong: { color: O(0.63, 0.13, 235), seal: "circle", pattern: "wave", name: "청룡" },
    baekho: { color: O(0.93, 0.012, 90), seal: "square", pattern: "stripe", name: "백호" },
    jujak: { color: O(0.64, 0.19, 32), seal: "diamond", pattern: "zigzag", name: "주작" },
  };

  var THEMES = {
    app1: {
      name: "app1",
      dark: false,
      // terrain 0..6 (6 = 지도 밖 땅)
      // 4단계 검토(사용자: "원본 지도 느낌으로") — 채색된 땅은 원본 스크린샷처럼 밝고 선명한 연두·풀빛으로 올림.
      // 밝기 띠는 그대로 지켜 지형을 읽을 수 있게: 평야 0.85 > 언덕 0.76 > 산지 0.62 > 높은산 0.50
      terrain: [O(0.40, 0.085, 242), O(0.66, 0.09, 205), O(0.845, 0.125, 122), O(0.76, 0.145, 134), O(0.62, 0.13, 143), O(0.51, 0.105, 150), O(0.88, 0.022, 85)],
      // 같은 지형 안의 손 채색 얼룩(논밭 빛·풀빛이 조각보처럼 섞임). 낮은 주파수 무늬로 terrain 색과 섞는다.
      terrainAlt: [null, null, O(0.865, 0.105, 104), O(0.80, 0.13, 123), O(0.66, 0.12, 136), null, null],
      altAmount: 0.85,
      jitter: 0.016,
      bevel: 0.05,
      sideDark: 0.62,
      sideBottom: O(0.80, 0.035, 95),
      sideFade: 0.3,
      bg: O(0.905, 0.022, 85),
      floor: O(0.80, 0.02, 80),
      sketch: O(0.955, 0.016, 88), // 아직 칠하지 않은 한지(땅)
      sketchSea: O(0.905, 0.022, 85), // 묵은 한지(바다)
      sketchH: 0.25,
      ink: O(0.24, 0.015, 60),
      inkSketch: 0.5, // 밑그림 먹선 세기(연필 밑그림처럼 옅게)
      inkGrid: 0.0, // 보통 칸 경계선
      unitLine: 0.34, // 고을 경계·해안 먹선(칠한 땅)
      sketchGrid: 0.3, // 밑그림에서 고을 안 칸 경계 먹선 비율
      // 갈 수 있는 이웃 = 옅은 밑칠: 회색으로 빼지 않고 제 색 위에 한지를 덧씌운 담채(물감 한 번 칠한 느낌) + 밑그림 먹선
      seenSat: 1,
      seenLight: 0,
      seenWash: 0.38,
      seenWashTo: O(0.965, 0.035, 104), // 땅: 연둣빛 도는 한지
      seenWashSea: O(0.90, 0.035, 212), // 바다: 물빛 도는 한지(회색으로 죽지 않게)
      seenInk: 0.42,
      sketchBevel: 0.45, // 밑그림 먹선: 칸 모서리 경사면까지 진하게 칠하지 않음(굵은 띠 → 가는 선)
      sel: O(0.24, 0.015, 60), // 선택 = 먹 두 겹
      selDouble: true,
      light: { dir: 0.95, hemi: 0.56, k: 0.84, sky: O(0.98, 0.008, 95), ground: O(0.62, 0.04, 190), warm: O(0.985, 0.022, 85) },
      water: { ripple: 0.26, deepWave: 0.07 },
      tree: [O(0.50, 0.12, 148), O(0.43, 0.105, 152)],
      peak: O(0.44, 0.05, 168),
      peakTop: 0.17,
      snow: O(0.96, 0.012, 88),
      wall: O(0.95, 0.015, 88),
      roof: O(0.40, 0.035, 250), // 기와(먹 푸른 회색)
      roofAlt: O(0.78, 0.105, 78), // 초가(볏짚 빛) — 기와집과 섞여 마을이 살아 보이게
      stone: O(0.66, 0.025, 75),
      wood: O(0.78, 0.07, 70),
      // 소품 밀도(원본처럼 빽빽한 솔숲·또렷한 집 모형). 값이 없는 테마(app2)는 render3d 기본값 그대로.
      props: {
        tree: { prob: [0.14, 0.72, 0.94, 0.6], min: [1, 2, 3, 1], max: [2, 4, 5, 2], scale: [1.2, 0.5], spread: 0.3,
          lite: { max: [0, 0, 1, 0], scale: 1.45 } }, // 가벼운 모드: 산지 칸에만 한 그루(네모뿔, 조금 크게) — 숲 모양은 남기고 삼각형 12만 이하(검토 후속)
        house: { scale: 1.6, count: [0, 2, 3, 4, 6, 9, 13], perSeat: 3, perCell: 3, cells: 5,
          slots: [[0.1, -0.17], [-0.17, -0.2], [0.25, 0.12], [-0.05, 0.2], [-0.27, 0.06]] },
        peak: { scale: 1.12 },
      },
      tok: {
        accent: O(0.56, 0.175, 33), ink: O(0.24, 0.015, 60), water: O(0.48, 0.075, 200), ochre: O(0.72, 0.12, 75),
        success: O(0.50, 0.11, 150), error: O(0.47, 0.15, 25), paper: O(0.945, 0.018, 88), muted: O(0.42, 0.02, 60),
        river: O(0.55, 0.09, 215), ktx: O(0.47, 0.15, 25), road: O(0.30, 0.015, 60),
        warm1: O(0.80, 0.10, 75), warm2: O(0.72, 0.13, 55), warm3: O(0.62, 0.16, 38), cool1: O(0.70, 0.07, 220), cool2: O(0.58, 0.09, 235),
      },
      label: { fg: "#251e18", halo: "#f2ece0", font: "600 14px 'IBM Plex Sans KR','Apple SD Gothic Neo','Malgun Gothic',sans-serif" },
    },
    app2: {
      name: "app2",
      dark: true,
      // 4단계 검토(사용자: "원본의 3D 지도 느낌") — 먹판(바탕·미확인 땅)은 그대로 어둡게 두고, **보이는 땅은 원본처럼 생생하게**.
      // app1보다 밝기만 한 단계 낮춰(평야 0.80 > 언덕 0.71 > 산지 0.575 > 높은산 0.465) 먹판 위에서 눈부시지 않게, 채도는 그대로.
      terrain: [O(0.335, 0.078, 243), O(0.555, 0.088, 207), O(0.80, 0.125, 122), O(0.71, 0.142, 134), O(0.575, 0.128, 143), O(0.465, 0.10, 150), O(0.235, 0.01, 65)],
      terrainAlt: [null, null, O(0.82, 0.105, 104), O(0.75, 0.128, 123), O(0.615, 0.118, 136), null, null],
      altAmount: 0.85,
      jitter: 0.016,
      bevel: 0.045,
      sideDark: 0.6,
      sideBottom: O(0.205, 0.01, 65),
      sideFade: 0.42,
      bg: O(0.205, 0.01, 65),
      floor: O(0.18, 0.01, 65),
      // 미확인 = 먹 칠. 땅은 따뜻한 먹, 바다는 조금 더 어둡고 푸른 먹 → 먹판 위에 한반도 윤곽이 희미하게 읽힘
      sketch: O(0.275, 0.014, 92),
      sketchSea: O(0.205, 0.02, 245),
      sketchH: 0.25,
      ink: O(0.42, 0.015, 70),
      inkSketch: 0.3,
      inkGrid: 0.0,
      unitLine: 0.36,
      sketchGrid: 0.25,
      // 본 적 있음·지금 안 보임 = 해 진 뒤의 땅: 회색으로 빼지 않고 푸른 먹을 덧씌워 어둡게(제 색은 남김)
      seenSat: 0.8,
      seenLight: -0.2,
      seenWash: 0.42,
      seenWashTo: O(0.27, 0.03, 240),
      seenWashSea: O(0.22, 0.035, 245),
      sel: O(0.82, 0.14, 88),
      selDouble: false,
      borderW: 0.13, // 국경 띠 폭(칸 반지름 대비). 땅이 밝아져서 띠를 조금 넓힘
      // 국경 띠 바깥선(1 한지색 · 2 먹색): 띠와 땅의 밝기가 비슷해도(흑백에서도) 경계가 읽히게. 어두운 현무·푸른 청룡 = 한지색, 흰 백호·붉은 주작 = 먹색
      borderOutline: { hyeonmu: 1, cheongryong: 1, baekho: 2, jujak: 2 },
      terrEmphasis: true, // MV.setTerritoryEmphasis 를 받음(전국 보기에서 영토 색을 진하게 — 07 UX 4.3.2)
      light: { dir: 0.93, hemi: 0.54, k: 0.86, sky: O(0.97, 0.012, 90), ground: O(0.58, 0.04, 195), warm: O(0.98, 0.028, 80) },
      water: { ripple: 0.2, deepWave: 0, grid: 0.22 },
      tree: [O(0.47, 0.118, 148), O(0.40, 0.102, 152)],
      peak: O(0.42, 0.05, 168),
      peakTop: 0.16,
      snow: O(0.90, 0.015, 85),
      wall: O(0.93, 0.016, 88),
      roof: O(0.40, 0.035, 250), // 중립 고을 = 기와(먹 푸른 회색)
      roofAlt: O(0.76, 0.105, 78), // + 초가. 세력 고을은 지붕 = 세력 색
      stone: O(0.70, 0.022, 78),
      wood: O(0.80, 0.075, 72),
      // 소품 밀도: app1과 같은 방식(빽빽한 솔숲·또렷한 집 모형).
      props: {
        tree: { prob: [0.14, 0.72, 0.94, 0.6], min: [1, 2, 3, 1], max: [2, 4, 5, 2], scale: [1.2, 0.5], spread: 0.3,
          lite: { max: [0, 0, 1, 0], scale: 1.45 } }, // 가벼운 모드: 앱1과 같게 산지 칸에만 한 그루(삼각형 12만 이하 — 실측 11.97만)
        house: { scale: 1.6, count: [0, 2, 3, 4, 6, 9, 13], perSeat: 3, perCell: 3, cells: 5,
          slots: [[0.1, -0.17], [-0.17, -0.2], [0.25, 0.12], [-0.05, 0.2], [-0.27, 0.06]] },
        peak: { scale: 1.12 },
      },
      tok: {
        accent: O(0.82, 0.14, 88), ink: O(0.205, 0.01, 65), noerok: O(0.66, 0.085, 170), ganju: O(0.66, 0.15, 32),
        warning: O(0.78, 0.15, 65), paper: O(0.92, 0.018, 85), muted: O(0.74, 0.02, 80), water: O(0.60, 0.08, 210),
        river: O(0.60, 0.08, 210), ktx: O(0.66, 0.15, 32), road: O(0.92, 0.018, 85), trade: O(0.82, 0.14, 88),
        warm1: O(0.70, 0.10, 75), warm2: O(0.64, 0.13, 55), warm3: O(0.58, 0.16, 38), cool1: O(0.55, 0.07, 220), cool2: O(0.45, 0.09, 235),
      },
      label: { fg: "#eae4d7", halo: "#1a1612", font: "600 14px 'IBM Plex Sans KR','Apple SD Gothic Neo','Malgun Gothic',sans-serif" },
    },
  };
  // 두 테마가 서로의 토큰 이름도 알아듣게(같은 뜻의 색으로)
  var a1 = THEMES.app1.tok, a2 = THEMES.app2.tok;
  a1.ganju = a1.ganju || a1.error; a1.noerok = a1.noerok || a1.success; a1.trade = a1.trade || a1.ochre; a1.warning = a1.warning || O(0.70, 0.14, 70);
  a2.error = a2.error || a2.ganju; a2.success = a2.success || a2.noerok; a2.ochre = a2.ochre || O(0.72, 0.12, 75);
  Object.keys(THEMES).forEach(function (k) {
    var t = THEMES[k];
    for (var f in FACTION) t.tok[f] = FACTION[f].color;
    t.tok.neutral = t.roof;
  });

  var PATTERNS = { wave: 1, hatch: 2, hex: 3, stripe: 4, zigzag: 5, dots: 6, ripple: 7, cross: 8 };

  var warned = Object.create(null);
  function color(theme, v) {
    if (!v) return null;
    if (Array.isArray(v)) return v;
    if (v[0] === "#") return fromHex(v);
    var c = theme.tok[v];
    if (!c) {
      if (!warned[v] && typeof console !== "undefined") console.warn("[mapview] 모르는 색 토큰:", v);
      warned[v] = 1;
      return null;
    }
    return c;
  }
  return { oklch: oklchLin, hex: hex, fromHex: fromHex, THEMES: THEMES, FACTION: FACTION, PATTERNS: PATTERNS, color: color };
});

/* mapglyphs — 장기알 윗면·표(badge) 그림 등록소. draw(ctx, size): 가운데 (size/2,size/2), 먹색 선 그리기.
 * 기본 그림은 단순한 기하 기호(아이콘 체계가 오면 MV.registerGlyph 로 바꿔 끼움). */
K.define("mapglyphs", function (K) {
  "use strict";
  var reg = Object.create(null);
  var ver = 0;
  function line(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (var i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.stroke();
  }
  var defaults = {
    infantry: function (c, s) { line(c, [s * 0.3, s * 0.72, s * 0.7, s * 0.28]); line(c, [s * 0.58, s * 0.26, s * 0.72, s * 0.26, s * 0.72, s * 0.4]); line(c, [s * 0.3, s * 0.52, s * 0.48, s * 0.7]); },
    archer: function (c, s) { c.beginPath(); c.arc(s * 0.42, s * 0.5, s * 0.26, -Math.PI / 2.2, Math.PI / 2.2); c.stroke(); line(c, [s * 0.5, s * 0.27, s * 0.5, s * 0.73]); line(c, [s * 0.3, s * 0.5, s * 0.76, s * 0.5, s * 0.66, s * 0.42]); line(c, [s * 0.76, s * 0.5, s * 0.66, s * 0.58]); },
    cavalry: function (c, s) { line(c, [s * 0.28, s * 0.72, s * 0.36, s * 0.42, s * 0.56, s * 0.3, s * 0.7, s * 0.36, s * 0.66, s * 0.46, s * 0.56, s * 0.44, s * 0.6, s * 0.72]); },
    siege: function (c, s) { c.beginPath(); c.arc(s * 0.36, s * 0.66, s * 0.1, 0, 6.3); c.stroke(); c.beginPath(); c.arc(s * 0.64, s * 0.66, s * 0.1, 0, 6.3); c.stroke(); line(c, [s * 0.26, s * 0.54, s * 0.74, s * 0.54]); line(c, [s * 0.4, s * 0.54, s * 0.7, s * 0.28]); },
    ship: function (c, s) { line(c, [s * 0.24, s * 0.58, s * 0.76, s * 0.58, s * 0.66, s * 0.72, s * 0.34, s * 0.72, s * 0.24, s * 0.58]); line(c, [s * 0.5, s * 0.58, s * 0.5, s * 0.26, s * 0.7, s * 0.5, s * 0.5, s * 0.5]); },
    merchant: function (c, s) { c.beginPath(); c.arc(s * 0.5, s * 0.5, s * 0.22, 0, 6.3); c.stroke(); c.strokeRect(s * 0.44, s * 0.44, s * 0.12, s * 0.12); },
    airport: function (c, s) { line(c, [s * 0.5, s * 0.24, s * 0.5, s * 0.76]); line(c, [s * 0.24, s * 0.52, s * 0.5, s * 0.42, s * 0.76, s * 0.52]); line(c, [s * 0.38, s * 0.72, s * 0.5, s * 0.66, s * 0.62, s * 0.72]); },
    port: function (c, s) { c.beginPath(); c.arc(s * 0.5, s * 0.3, s * 0.06, 0, 6.3); c.stroke(); line(c, [s * 0.5, s * 0.36, s * 0.5, s * 0.74]); c.beginPath(); c.arc(s * 0.5, s * 0.5, s * 0.24, 0.3, Math.PI - 0.3); c.stroke(); line(c, [s * 0.38, s * 0.46, s * 0.62, s * 0.46]); },
    factory: function (c, s) { line(c, [s * 0.24, s * 0.74, s * 0.24, s * 0.46, s * 0.4, s * 0.56, s * 0.4, s * 0.46, s * 0.56, s * 0.56, s * 0.56, s * 0.3, s * 0.66, s * 0.3, s * 0.66, s * 0.74, s * 0.24, s * 0.74]); line(c, [s * 0.66, s * 0.74, s * 0.76, s * 0.74]); },
    rice: function (c, s) { line(c, [s * 0.5, s * 0.76, s * 0.5, s * 0.3]); line(c, [s * 0.5, s * 0.46, s * 0.34, s * 0.34]); line(c, [s * 0.5, s * 0.46, s * 0.66, s * 0.34]); line(c, [s * 0.5, s * 0.6, s * 0.32, s * 0.5]); line(c, [s * 0.5, s * 0.6, s * 0.68, s * 0.5]); },
    star: function (c, s) { var p = []; for (var i = 0; i < 11; i++) { var r = i % 2 ? s * 0.12 : s * 0.26, a = -Math.PI / 2 + (i * Math.PI) / 5; p.push(s / 2 + r * Math.cos(a), s / 2 + r * Math.sin(a)); } line(c, p); },
    dot: function (c, s) { c.beginPath(); c.arc(s / 2, s / 2, s * 0.12, 0, 6.3); c.fill(); },
  };
  return {
    register: function (name, draw) { reg[name] = draw; ver++; K.bus.emit("mapglyphs:change", name); },
    get: function (name) { return reg[name] || defaults[name] || null; },
    names: function () { var o = Object.keys(defaults); Object.keys(reg).forEach(function (k) { if (o.indexOf(k) < 0) o.push(k); }); return o; },
    version: function () { return ver; },
  };
});

K.define("mapview", function (K) {
  "use strict";
  var TH = K.require("maptheme");
  var HM = K.require("hexmath");
  var PAT = TH.PATTERNS;
  var FOG = { hidden: 0, seen: 1, clear: 2 };

  var map = null, R = null, container = null, root = null;
  var opts = { quality: "full", mode: "auto", theme: "app1" };
  var theme = TH.THEMES.app1;
  var N = 0, U = 0;
  // 셀별 그림 상태(두 렌더러가 읽음)
  var V = null;
  var unitStyle = [];
  var layer = null, layerName = null;
  var highlights = {}; // style name → {ids:Set, fx}
  var markers = [], layerMarks = [], userLines = [], labelList = [];
  var pop = null;
  var pickCbs = [], hoverCbs = [];
  var dirtyAll = true, dirtyCells = null, dirtyBorders = true, dirtyProps = true;
  var anims = [];
  var homeUnit = null;
  var seaNearest = null; // 바다 칸 → 가장 가까운 고을
  var cellDistSeat = null; // 고을 안 seat 에서의 칸 거리
  // 07 UX(앱2): 확대 단계 · 덮인 가장자리 · 영토 강조
  var ZOOM_BANDS = [0.32, 0.58], BAND_HYST = 0.006;
  var band = null, bandCbs = [];
  var insets = { top: 0, right: 0, bottom: 0, left: 0 };
  var emph = null; // {mix, pat} | null
  var probing = false;
  var blockFn = null;
  function blockers() {
    if (!blockFn || !root) return null;
    var list;
    try { list = blockFn() || []; } catch (e) { return null; }
    var rr = root.getBoundingClientRect(), out = [];
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!b) continue;
      if (b.getBoundingClientRect) {
        if (b.hidden || !b.isConnected) continue;
        b = b.getBoundingClientRect();
      }
      if (!(b.right > b.left && b.bottom > b.top)) continue;
      out.push({ x0: b.left - rr.left, y0: b.top - rr.top, x1: b.right - rr.left, y1: b.bottom - rr.top });
    }
    return out;
  }

  var HSTYLE = {
    select: { ink: 2, lift: 0.08 },
    move: { pattern: "hatch", patStrength: 0.3, patColorTok: "ink" },
    attack: { pattern: "hatch", patStrength: 0.5, patColorTok: "ganju", ink: 3 },
    target: { ink: 3, lift: 0.04 },
    path: { pattern: "dots", patStrength: 0.5, patColorTok: "accent" },
  };

  function defStyle() {
    return { fill: null, fillMix: 0.35, paint: 1, pattern: null, patStrength: 0.35, patColor: null, fog: "clear", border: null, roof: null, ink: 0 };
  }

  /* ---------- 높이 ---------- */
  var BASE_H = [0.12, 0.24, 0.5, 0.55, 0.6, 0.65, 0.2];
  var ELEV_K = 0.008;
  function natHeight(i, hScale) {
    var t = map.cells.terrain[i];
    var h = BASE_H[t] + (t >= 2 && t <= 5 ? map.cells.elev[i] * ELEV_K : 0);
    if (hScale && hScale !== 1 && t >= 2 && t <= 5) h = 0.5 + (h - 0.5) * hScale;
    return h;
  }

  /* ---------- 색 계산 ---------- */
  function hash(i) {
    var x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }
  // 낮은 주파수 얼룩(0..1): 칸 좌표로 만든 값 잡음 — 이웃 칸끼리 비슷해 조각보처럼 뭉친다
  function h2(x, y) {
    var v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return v - Math.floor(v);
  }
  function patch(i) {
    var c = map.cells.col[i] + (map.cells.row[i] & 1) * 0.5, r = map.cells.row[i] * 0.866;
    var x = c / 2.6, y = r / 2.6;
    var x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var a = h2(x0, y0), b = h2(x0 + 1, y0), d = h2(x0, y0 + 1), e = h2(x0 + 1, y0 + 1);
    var n = a + (b - a) * fx + (d - a) * fy + (a - b - d + e) * fx * fy;
    // 가운데를 넓혀 두 색이 또렷이 갈리게
    n = (n - 0.5) * 2.4 + 0.5;
    return n < 0 ? 0 : n > 1 ? 1 : n;
  }
  function desat(c, s, dl) {
    var l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    var o = [l + (c[0] - l) * s, l + (c[1] - l) * s, l + (c[2] - l) * s];
    if (dl) for (var k = 0; k < 3; k++) o[k] = dl > 0 ? o[k] + (1 - o[k]) * dl : o[k] * (1 + dl);
    return o;
  }
  function mix3(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  function cellUnitForFog(i) {
    var u = map.cells.unit[i];
    return u >= 0 ? u : seaNearest[i];
  }

  function computeCell(i, hl) {
    var t = map.cells.terrain[i];
    var u = map.cells.unit[i];
    var fu = cellUnitForFog(i);
    var st = fu >= 0 ? unitStyle[fu] : null;
    var hScale = layer && layer.payload.heightScale ? layer.payload.heightScale : 1;
    var base = theme.terrain[t].slice();
    if (theme.terrainAlt && theme.terrainAlt[t]) base = mix3(base, theme.terrainAlt[t], patch(i) * (theme.altAmount || 1));
    var j = (hash(i) - 0.5) * 2 * theme.jitter * 2.2;
    base = [base[0] * (1 + j), base[1] * (1 + j), base[2] * (1 + j)];
    var h = natHeight(i, hScale);
    var ink = theme.inkGrid, inkKind = theme.inkGrid ? 1 : 0;
    var pat = 0, patS = 0, patC = theme.tok.paper;
    var propVis = 1;
    V.wash[i] = 0;
    V.tree[i] = 1;

    // 바다 물결(앱1)
    if (t === 1 && theme.water.ripple && map.cells.unit[i] < 0 && isCoastSea(i)) {
      pat = PAT.ripple; patS = theme.water.ripple; patC = [1, 1, 1];
    } else if (t === 0 && theme.water.deepWave) {
      pat = PAT.wave; patS = theme.water.deepWave; patC = [1, 1, 1];
    }
    if ((t === 0 || t === 1) && theme.water.grid) {
      inkKind = 1; ink = theme.water.grid;
    }
    var top = base;

    if (t === 6) {
      // 지도 밖 땅: 옅은 칸 경계만
      inkKind = 4; ink = theme.dark ? 0.5 : 0.45;
      propVis = 0;
      V.color.set(top, i * 3);
      V.height[i] = h;
      setFx(i, inkKind, ink, 0, 0, patC);
      V.prop[i] = 0;
      return;
    }

    // 레이어 칸 효과
    if (layer) {
      var fx = null;
      if (layer.payload.tile) fx = layer.payload.tile(i, u, map);
      if (!fx && u >= 0 && layer.unitFx) fx = layer.unitFx[u];
      if (fx) {
        var lc = TH.color(theme, fx.color);
        if (lc) top = mix3(top, lc, fx.mix === undefined ? 0.6 : fx.mix);
        if (fx.h) h = 0.12 + (h - 0.12) * fx.h;
        if (fx.trees !== undefined) V.tree[i] = fx.trees;
        if (fx.pattern) {
          pat = PAT[fx.pattern] || 0;
          patS = fx.patStrength === undefined ? 0.35 : fx.patStrength;
          patC = TH.color(theme, fx.patColor) || theme.tok.ink;
        }
      }
    }

    if (st) {
      // 고을 칠하기
      if (u >= 0) {
        var fc = TH.color(theme, st.fill);
        var ek = emph && st.border && theme.terrEmphasis ? emph : null;
        if (fc) top = mix3(top, fc, ek ? Math.min(0.6, st.fillMix * ek.mix) : st.fillMix);
        if (theme.dark && st.border && !fc) {
          var bc = TH.color(theme, st.border);
          if (bc) top = mix3(top, bc, 0.3);
        }
        if (st.pattern) {
          pat = PAT[st.pattern] || 0;
          patS = ek ? Math.min(1, st.patStrength * ek.pat) : st.patStrength;
          patC = TH.color(theme, st.patColor) || (st.border ? TH.color(theme, st.border) : theme.tok.ink);
        }
        if (st.ink) {
          inkKind = 1; ink = Math.max(ink, st.ink);
        }
      }
      var fog = FOG[st.fog];
      var p = u >= 0 ? V.paint[i] : Math.min(1, V.paint[i]);
      if (fog === 1) {
        top = desat(top, theme.seenSat, theme.seenLight);
        if (theme.seenWash) {
          // 옅은 밑칠(담채): 제 색을 지키며 한지 쪽으로. 땅은 밑그림 먹선을 비쳐 보이게
          top = t <= 1 ? mix3(top, theme.seenWashSea || theme.sketchSea, theme.seenWash * 0.8) : mix3(top, theme.seenWashTo || theme.sketch, theme.seenWash);
          if (t >= 2 && theme.seenInk > ink) { ink = theme.seenInk; inkKind = 4; }
          V.wash[i] = theme.seenWash;
        }
      }
      if (fog === 0) {
        p = 0;
      }
      if (p < 1) {
        var sk = t <= 1 ? theme.sketchSea : theme.sketch;
        top = mix3(sk, top, p);
        var sh = t <= 1 ? Math.min(h, theme.sketchH * 0.6) : theme.sketchH;
        h = sh + (h - sh) * p;
        var inkS = theme.inkSketch * (1 - p);
        if (t >= 2 && inkS > ink) {
          ink = inkS; inkKind = 4;
        }
        if (fog === 0 && pat !== PAT.ripple && pat !== PAT.wave) {
          pat = 0;
        }
        if (fog === 0 && (pat === PAT.ripple || pat === PAT.wave)) patS *= p;
      }
      propVis = fog === 0 ? 0 : Math.max(0, Math.min(1, (p - 0.4) / 0.6));
    }

    // 강조
    if (u >= 0 && hl) {
      for (var name in hl) {
        var hs = hl[name];
        if (!hs.ids.has(u)) continue;
        var f = hs.fx;
        if (f.lift) h += f.lift;
        if (f.ink) {
          inkKind = f.ink === 2 && !theme.selDouble ? 3 : f.ink; ink = 1;
        }
        if (f.pattern) {
          pat = PAT[f.pattern] || 0;
          patS = f.patStrength === undefined ? 0.4 : f.patStrength;
          patC = (f.patColor && TH.color(theme, f.patColor)) || (f.patColorTok && TH.color(theme, f.patColorTok)) || theme.tok.ink;
        }
      }
    }
    V.color[i * 3] = top[0];
    V.color[i * 3 + 1] = top[1];
    V.color[i * 3 + 2] = top[2];
    V.height[i] = h;
    setFx(i, inkKind, ink, pat, patS, patC);
    V.prop[i] = propVis;
  }

  function setFx(i, kind, ink, pat, patS, patC) {
    V.fx[i * 4] = kind;
    V.fx[i * 4 + 1] = ink;
    V.fx[i * 4 + 2] = pat;
    V.fx[i * 4 + 3] = patS;
    V.patColor[i * 3] = patC[0];
    V.patColor[i * 3 + 1] = patC[1];
    V.patColor[i * 3 + 2] = patC[2];
  }

  var coastSeaCache = null;
  function isCoastSea(i) {
    return coastSeaCache[i] === 1;
  }

  function precompute() {
    N = map.n;
    U = map.units.length;
    V = {
      color: new Float32Array(N * 3),
      height: new Float32Array(N),
      fx: new Float32Array(N * 4),
      patColor: new Float32Array(N * 3),
      paint: new Float32Array(N).fill(1),
      prop: new Float32Array(N).fill(1),
      wash: new Float32Array(N), // 옅은 밑칠 정도(0..1) — 소품(나무·집·봉우리) 색도 같이 옅게
      tree: new Float32Array(N).fill(1), // 나무 크기 배율(레이어 fx.trees: 색으로 읽는 레이어에서 숲을 걷어 냄)
    };
    unitStyle = [];
    for (var u = 0; u < U; u++) unitStyle.push(defStyle());
    // 바다 칸 → 가장 가까운 고을(다중 출발 BFS)
    seaNearest = new Int16Array(N).fill(-1);
    coastSeaCache = new Uint8Array(N);
    var q = [];
    for (var i = 0; i < N; i++) {
      if (map.cells.unit[i] >= 0) {
        seaNearest[i] = map.cells.unit[i];
        q.push(i);
      }
    }
    var head = 0;
    while (head < q.length) {
      var c = q[head++];
      var nb = map.cellNeighbors(c);
      for (var k = 0; k < 6; k++) {
        var m = nb[k];
        if (m < 0 || seaNearest[m] >= 0 || map.cells.terrain[m] === 6) continue;
        seaNearest[m] = seaNearest[c];
        if (map.cells.unit[c] >= 0) coastSeaCache[m] = 1;
        q.push(m);
      }
    }
    // seat 에서의 칸 거리(채색 연출용)
    cellDistSeat = new Float32Array(N);
    for (i = 0; i < N; i++) {
      var uu = map.cells.unit[i];
      if (uu < 0) continue;
      var s = map.units[uu].seat;
      cellDistSeat[i] = HM.distance(map.cells.col[i], map.cells.row[i], s[0], s[1]);
    }
  }

  function recomputeAll() {
    var hl = activeHL();
    for (var i = 0; i < N; i++) computeCell(i, hl);
  }
  function activeHL() {
    var any = false;
    for (var k in highlights) if (highlights[k].ids.size) any = true;
    return any ? highlights : null;
  }

  function markUnits(ids) {
    if (dirtyAll) return;
    if (!dirtyCells) dirtyCells = new Set();
    ids.forEach(function (u) {
      var cs = map.unitCells[u];
      for (var k = 0; k < cs.length; k++) dirtyCells.add(cs[k]);
      var sc = seaOf(u);
      for (k = 0; k < sc.length; k++) dirtyCells.add(sc[k]);
    });
  }
  var seaCellsOf = null;
  function seaOf(u) {
    if (!seaCellsOf) {
      seaCellsOf = [];
      for (var x = 0; x < U; x++) seaCellsOf.push([]);
      for (var i = 0; i < N; i++) if (map.cells.unit[i] < 0 && seaNearest[i] >= 0) seaCellsOf[seaNearest[i]].push(i);
    }
    return seaCellsOf[u];
  }

  function flush() {
    if (!R) return;
    var hl = activeHL();
    if (dirtyAll) {
      recomputeAll();
      R.update(V, null, { borders: true, props: true, styles: unitStyle });
      dirtyAll = false;
      dirtyCells = null;
      dirtyBorders = false;
      dirtyProps = false;
      return;
    }
    if (dirtyCells && dirtyCells.size) {
      var list = Array.from(dirtyCells);
      for (var k = 0; k < list.length; k++) computeCell(list[k], hl);
      R.update(V, list, { borders: dirtyBorders, props: true, styles: unitStyle });
      dirtyBorders = false;
    } else if (dirtyBorders) {
      R.update(V, [], { borders: true, props: false, styles: unitStyle });
      dirtyBorders = false;
    }
    dirtyCells = null;
  }
  function schedule() {
    K.raf(flush);
  }

  /* ---------- 애니메이션(채색 연출) ---------- */
  function animLoop() {
    var now = K.now();
    var touched = new Set();
    anims = anims.filter(function (a) {
      var done = a.step(now, touched);
      if (done && a.resolve) a.resolve();
      return !done;
    });
    if (touched.size) {
      markUnits(touched);
      flush();
    }
    if (anims.length) requestAnimationFrame(animLoop);
  }
  function startAnim(a) {
    anims.push(a);
    if (anims.length === 1) requestAnimationFrame(animLoop);
  }

  function paintSweep(u, o) {
    o = o || {};
    var ms = o.ms === undefined ? 600 : o.ms;
    var delay = o.delay === undefined ? 30 : o.delay;
    var from = o.from === undefined ? 0 : o.from;
    if (K.reducedMotion()) {
      ms = 150; delay = 0;
    }
    var st = unitStyle[u];
    st.paint = 1;
    if (st.fog === "hidden") st.fog = "clear";
    var cs = map.unitCells[u];
    var sea = seaOf(u);
    var all = Array.prototype.slice.call(cs).concat(sea);
    var maxD = 0;
    all.forEach(function (c) {
      V.paint[c] = from;
      if (cellDistSeat[c] > maxD) maxD = cellDistSeat[c];
    });
    var t0 = K.now();
    var dur = ms + maxD * delay;
    return new Promise(function (res) {
      startAnim({
        resolve: res,
        step: function (now, touched) {
          var el = now - t0;
          for (var k = 0; k < all.length; k++) {
            var c = all[k];
            var d = map.cells.unit[c] >= 0 ? cellDistSeat[c] : maxD;
            var tt = K.clamp((el - d * delay) / Math.max(1, ms), 0, 1);
            tt = tt < 0.5 ? 2 * tt * tt : 1 - Math.pow(-2 * tt + 2, 2) / 2;
            V.paint[c] = from + (1 - from) * tt;
          }
          touched.add(u);
          if (el >= dur) {
            dirtyBorders = true;
            return true;
          }
          return false;
        },
      });
    });
  }

  /* ---------- 공개 API ---------- */
  function makeRenderer(mode) {
    var want = mode;
    var q = K.query;
    if (q && q.has("2d")) want = "2d";
    if (want === "auto") want = typeof THREE !== "undefined" && webglOK() ? "3d" : "2d";
    if (want === "3d" && (typeof THREE === "undefined" || !webglOK())) want = "2d";
    var r = null;
    if (want === "3d") {
      try {
        r = K.require("render3d").create(root, map, { quality: opts.quality, theme: theme });
      } catch (e) {
        if (typeof console !== "undefined") console.warn("[mapview] 3D 지도를 만들지 못해 2D로 바꿔요:", e && e.message);
        r = null;
        want = "2d";
      }
    }
    if (!r) {
      r = K.require("render2d").create(root, map, { quality: opts.quality, theme: theme });
      want = "2d";
    }
    opts.activeMode = want;
    r.onPick(function (cell) {
      // 배너를 눌렀으면(끌지 않고) 그 배너의 고을을 고른 것으로
      var bu = labelsMod && labelsMod.pressedUnit ? labelsMod.pressedUnit() : null;
      // 단, 누른 자리가 다른 고을의 중심 칸이면 그 고을이 이김(이웃 배너가 고을 점 위에 겹친 경우)
      var cu = cell >= 0 ? map.cells.unit[cell] : -1;
      var onSeat = cu >= 0 && cu !== bu && map.units[cu] && map.units[cu].seatCell === cell;
      if (bu != null && map.units[bu] && !onSeat) cell = map.units[bu].seatCell >= 0 ? map.units[bu].seatCell : cell;
      var u = cell >= 0 ? map.cells.unit[cell] : -1;
      var uid = u >= 0 ? u : null;
      pickCbs.slice().forEach(function (cb) { cb(uid, cell); });
      K.bus.emit("map:pick", { unitId: uid, cell: cell });
    });
    r.onHover(function (cell) {
      var u = cell >= 0 ? map.cells.unit[cell] : -1;
      var uid = u >= 0 ? u : null;
      hoverCbs.slice().forEach(function (cb) { cb(uid, cell); });
    });
    r.onView(function (v) {
      if (probing) return;
      syncCam();
      checkBand(v.zoom);
      K.bus.emit("map:view", v);
      if (labelsMod) labelsMod.update();
    });
    return r;
  }

  var glOK = null;
  function webglOK() {
    if (glOK !== null) return glOK;
    try {
      var c = document.createElement("canvas");
      var g = c.getContext("webgl2") || c.getContext("webgl") || c.getContext("experimental-webgl");
      glOK = !!g;
      if (g && g.getExtension("WEBGL_lose_context")) g.getExtension("WEBGL_lose_context").loseContext();
    } catch (e) {
      glOK = false;
    }
    return glOK;
  }

  var labelsMod = null, offLost = null;

  /* ---------- 확대 단계(07 UX 4.3.2) ---------- */
  function bandOf(z, prev) {
    var b = z < ZOOM_BANDS[0] ? 0 : z < ZOOM_BANDS[1] ? 1 : 2;
    if (prev === null || prev === undefined || b === prev) return b;
    var t = b > prev ? ZOOM_BANDS[b - 1] : ZOOM_BANDS[b];
    return Math.abs(z - t) < BAND_HYST ? prev : b;
  }
  function checkBand(z) {
    var nb = bandOf(z, band);
    if (nb === band) return;
    var prev = band;
    band = nb;
    if (prev === null) return;
    bandCbs.slice().forEach(function (cb) { cb(nb, prev); });
  }
  // 3D 카메라 행렬은 그릴 때 갱신된다 → 그리기 전에 화면 투영을 쓰려면 먼저 맞춘다(2D는 해당 없음)
  function syncCam() {
    if (R && R.three) {
      var t = R.three();
      if (t && t.camera) t.camera.updateMatrixWorld();
    }
  }
  function hasInsets() {
    return !!(insets.top || insets.right || insets.bottom || insets.left);
  }
  /* 덮개가 있을 때 고을 w가 남은 영역 가운데에 오게 하는 카메라 중심(같은 기울기·회전, 목표 확대).
   * 카메라를 잠깐 목표 자리에 놓고 화면 투영으로 기울기(야코비안)를 재서 두 번(뉴턴) 맞춘 뒤 되돌린다 — 3D·2D 같은 방법. */
  function insetCenter(w, zoom) {
    var cur = R.getView();
    var Wd = root.clientWidth, Hd = root.clientHeight;
    var tx = (insets.left + Wd - insets.right) / 2, ty = (insets.top + Hd - insets.bottom) / 2;
    var c = { x: w.x, z: w.z };
    probing = true;
    try {
      R.setView({ x: c.x, z: c.z, zoom: zoom, tilt: cur.tilt, yaw: cur.yaw }, 0);
      syncCam();
      var p0 = R.project(w), px = R.project({ x: w.x + 1, y: w.y, z: w.z }), pz = R.project({ x: w.x, y: w.y, z: w.z + 1 });
      var a = px.x - p0.x, b = pz.x - p0.x, cc = px.y - p0.y, d = pz.y - p0.y, det = a * d - b * cc;
      if (Math.abs(det) > 1e-9) {
        for (var k = 0; k < 2; k++) {
          var p = k === 0 ? p0 : R.project(w);
          var sx = tx - p.x, sy = ty - p.y;
          // 점을 화면에서 (sx,sy)만큼 옮기려면 카메라 중심을 -J⁻¹·s 만큼
          c.x -= (d * sx - b * sy) / det;
          c.z -= (-cc * sx + a * sy) / det;
          R.setView({ x: c.x, z: c.z, zoom: zoom, tilt: cur.tilt, yaw: cur.yaw }, 0);
          syncCam();
        }
        var g = R.getView();
        c.x = g.x;
        c.z = g.z;
      }
    } finally {
      R.setView(cur, 0);
      syncCam();
      probing = false;
    }
    return c;
  }
  function allLabels() {
    var out = labelList.slice();
    markers.concat(layerMarks).forEach(function (m) {
      if (m.label) out.push({ id: "m:" + m.id, text: m.label, unitId: m.unitId, xy: m.xy, lonlat: m.lonlat, priority: m.labelPriority || (String(m.id).indexOf("L:") === 0 ? 5000 : 50), kind: "note", dy: -18, minZoom: m.minZoom || 0 });
    });
    return out;
  }

  function pushMarkers() {
    if (!R) return;
    var all = markers.concat(layerMarks);
    R.setMarkers(all);
    if (labelsMod) labelsMod.set(allLabels());
  }
  function pushLines() {
    if (!R) return;
    var l = userLines.concat(layer && layer.payload.lines ? layer.payload.lines : []);
    R.setLines(l);
  }

  var api = {
    themes: TH.THEMES,
    PATTERNS: PAT,
    init: function (el, o) {
      if (R) api.destroy();
      o = o || {};
      for (var k in o) opts[k] = o[k];
      map = o.map || K.require("mapdata").current;
      if (!map) throw new Error("mapview.init: 지도 데이터가 없어요(mapdata.load 먼저)");
      theme = TH.THEMES[opts.theme] || TH.THEMES.app1;
      container = el;
      root = K.el("div", { class: "kmap kmap--" + theme.name, style: "position:absolute;inset:0;overflow:hidden;touch-action:none;" });
      if (getComputedStyle(el).position === "static") el.style.position = "relative";
      el.appendChild(root);
      root.setAttribute("role", "application");
      root.setAttribute("tabindex", "0");
      root.setAttribute("aria-label", o.label || "대한민국 시·군 지도. 끌어서 움직이고, 두 손가락이나 휠로 확대해요.");
      precompute();
      if (o.pop) pop = o.pop.slice();
      else pop = defaultPop();
      R = makeRenderer(opts.mode || "auto");
      R.setPop(pop);
      band = bandOf(R.getView().zoom, null);
      labelsMod = K.require("labels").create(root, {
        project: function (w) { return R.project(w); },
        zoom: function () { return R.getView().zoom; },
        theme: theme,
        resolve: resolvePos,
        band: function () { return band; },
        insets: function () { return insets; },
        blockers: blockers,
      });
      dirtyAll = true;
      flush();
      pushMarkers();
      pushLines();
      if (!offLost) offLost = K.bus.on("map:contextlost", function () {
        // WebGL 이 끊기면(크롬북 메모리 부족 등) 2D 로 이어서 보여 줌
        if (R && R.kind === "3d") api.setMode("2d");
      });
      return { mode: opts.activeMode, quality: opts.quality, theme: theme.name };
    },
    destroy: function () {
      anims = [];
      if (labelsMod) labelsMod.destroy();
      if (R) R.destroy();
      if (root && root.parentNode) root.parentNode.removeChild(root);
      R = null; labelsMod = null; root = null;
    },
    get mode() {
      return opts.activeMode;
    },
    get map() {
      return map;
    },
    get root() {
      return root;
    },
    setUnitStyle: function (u, s) {
      var st = unitStyle[u];
      if (!st) return;
      var bOld = st.border;
      for (var k in s) st[k] = s[k] === undefined ? defStyle()[k] : s[k];
      if ("paint" in s) {
        var cs = map.unitCells[u];
        for (var j = 0; j < cs.length; j++) V.paint[cs[j]] = st.paint;
        seaOf(u).forEach(function (c) { V.paint[c] = st.paint; });
      }
      if (st.border !== bOld || "fog" in s || "paint" in s) dirtyBorders = true;
      markUnits([u]);
      schedule();
    },
    setUnitStyles: function (obj) {
      for (var u in obj) api.setUnitStyle(+u, obj[u]);
    },
    resetStyles: function () {
      for (var u = 0; u < U; u++) unitStyle[u] = defStyle();
      V.paint.fill(1);
      dirtyAll = true;
      schedule();
    },
    getUnitStyle: function (u) {
      var o = {}, s = unitStyle[u];
      for (var k in s) o[k] = s[k];
      return o;
    },
    paintSweep: paintSweep,
    setLayer: function (name, payload) {
      layerName = name || null;
      if (!name) {
        layer = null;
        layerMarks = [];
      } else {
        payload = payload || {};
        layer = { name: name, payload: payload, unitFx: null };
        if (payload.unit) {
          layer.unitFx = [];
          for (var u = 0; u < U; u++) layer.unitFx.push(payload.unit(u, map) || null);
        }
        layerMarks = (payload.marks || []).map(function (m) {
          var o = {};
          for (var k in m) o[k] = m[k];
          o.id = "L:" + m.id;
          return o;
        });
      }
      if (R) {
        R.setLayerOpts({ snow: !!(layer && layer.payload.snow), houses: layer && layer.payload.houses ? layer.payload.houses : null });
      }
      dirtyAll = true;
      schedule();
      pushMarkers();
      pushLines();
    },
    get layer() {
      return layerName;
    },
    setLines: function (list) {
      userLines = list || [];
      pushLines();
    },
    setMarkers: function (list) {
      markers = (list || []).slice();
      pushMarkers();
    },
    registerMarker: function (kind, def) {
      if (def.d3) K.require("render3d").registerMarker(kind, def.d3);
      if (def.d2) K.require("render2d").registerMarker(kind, def.d2);
    },
    registerGlyph: function (name, draw) {
      K.require("mapglyphs").register(name, draw);
    },
    highlight: function (ids, style) {
      var touched = [];
      if (ids === null || ids === undefined) {
        for (var k in highlights) highlights[k].ids.forEach(function (u) { touched.push(u); });
        highlights = {};
      } else {
        var name = typeof style === "string" ? style : (style && style.name) || "custom";
        var fx = typeof style === "string" ? HSTYLE[style] || HSTYLE.select : style || HSTYLE.select;
        var old = highlights[name];
        if (old) old.ids.forEach(function (u) { touched.push(u); });
        highlights[name] = { ids: new Set(ids), fx: fx };
        ids.forEach(function (u) { touched.push(u); });
      }
      markUnits(touched);
      dirtyBorders = true;
      schedule();
    },
    focus: function (u, o) {
      o = o || {};
      var w = api.worldOfUnit(u);
      if (!w) return Promise.resolve();
      var zm = o.zoom === undefined ? 0.7 : o.zoom;
      var c = o.inset !== false && hasInsets() ? insetCenter(w, zm) : w;
      return R.setView({ x: c.x, z: c.z, zoom: zm }, o.ms === undefined ? null : o.ms);
    },
    setHome: function (u) {
      homeUnit = u;
    },
    setCameraPreset: function (name, ms) {
      var P = {
        all: { lonlat: [127.78, 35.85], zoom: 0 },
        metro: { lonlat: [127.0, 37.45], zoom: 0.62 },
        center: { lonlat: [127.6, 36.4], zoom: 0.4 },
        east: { lonlat: [128.9, 36.9], zoom: 0.4 },
        southwest: { lonlat: [126.8, 34.9], zoom: 0.45 },
        southeast: { lonlat: [128.6, 35.3], zoom: 0.45 },
        jeju: { lonlat: [126.55, 33.4], zoom: 0.6 },
        ulleung: { lonlat: [130.9, 37.5], zoom: 0.65 },
      };
      var p = typeof name === "object" ? name : P[name];
      if (name === "home") {
        if (homeUnit === null) p = P.all;
        else return api.focus(homeUnit, { zoom: 0.6, ms: ms });
      }
      if (!p) return Promise.resolve();
      var v = { zoom: p.zoom, tilt: p.tilt, yaw: p.yaw === undefined ? 0 : p.yaw };
      if (p.lonlat) {
        var w = HM.lonlatToWorld(p.lonlat[0], p.lonlat[1], map.meta, 1);
        v.x = w.x; v.z = w.z;
      } else {
        v.x = p.x; v.z = p.z;
      }
      return R.setView(v, ms === undefined ? p.ms : ms);
    },
    getView: function () {
      return R.getView();
    },
    setView: function (v, ms) {
      return R.setView(v, ms);
    },
    onPick: function (cb) {
      pickCbs.push(cb);
      return function () {
        var i = pickCbs.indexOf(cb);
        if (i >= 0) pickCbs.splice(i, 1);
      };
    },
    onHover: function (cb) {
      hoverCbs.push(cb);
      return function () {
        var i = hoverCbs.indexOf(cb);
        if (i >= 0) hoverCbs.splice(i, 1);
      };
    },
    setQuality: function (q) {
      opts.quality = q;
      if (R) R.setQuality(q);
      if (labelsMod) labelsMod.update();
    },
    setTheme: function (t) {
      theme = TH.THEMES[t] || TH.THEMES.app1;
      opts.theme = theme.name;
      if (root) root.className = "kmap kmap--" + theme.name;
      if (R) R.setTheme(theme);
      if (labelsMod) labelsMod.setTheme(theme);
      dirtyAll = true;
      schedule();
      pushMarkers();
      pushLines();
    },
    setMode: function (m) {
      if (!R) return;
      var v = R.getView();
      opts.mode = m;
      R.destroy();
      R = makeRenderer(m);
      R.setPop(pop);
      R.setView(v, 0);
      dirtyAll = true;
      flush();
      pushMarkers();
      pushLines();
      if (layer) R.setLayerOpts({ snow: !!layer.payload.snow, houses: layer.payload.houses || null });
      if (labelsMod) labelsMod.update();
      return opts.activeMode;
    },
    labels: function (list) {
      labelList = list || [];
      if (labelsMod) labelsMod.set(allLabels());
    },
    ZOOM_BANDS: ZOOM_BANDS,
    zoomBand: function () {
      return band;
    },
    onZoomBand: function (cb) {
      bandCbs.push(cb);
      return function () {
        var i = bandCbs.indexOf(cb);
        if (i >= 0) bandCbs.splice(i, 1);
      };
    },
    setInsets: function (o) {
      o = o || {};
      ["top", "right", "bottom", "left"].forEach(function (k) {
        if (o[k] !== undefined) insets[k] = Math.max(0, +o[k] || 0);
      });
      if (labelsMod) labelsMod.update();
      return api.getInsets();
    },
    getInsets: function () {
      return { top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left };
    },
    setTerritoryEmphasis: function (k) {
      var nx = null;
      if (k && typeof k === "object") nx = { mix: k.mix || 1, pat: k.pat || 1 };
      else if (k && k !== 1) nx = { mix: k, pat: 1 + (k - 1) * 0.2 };
      if (nx && nx.mix === 1 && nx.pat === 1) nx = null;
      var same = (!nx && !emph) || (nx && emph && nx.mix === emph.mix && nx.pat === emph.pat);
      emph = nx;
      if (same || !theme.terrEmphasis || !R) return;
      dirtyAll = true;
      schedule();
    },
    setLabelBlockers: function (fn) {
      blockFn = typeof fn === "function" ? fn : null;
      if (labelsMod) labelsMod.update();
    },
    labelStats: function () {
      return labelsMod && labelsMod.stats ? labelsMod.stats() : null;
    },
    labelsRemeasure: function () {
      if (labelsMod) labelsMod.remeasure();
    },
    setPop: function (arr) {
      pop = arr.slice();
      if (R) R.setPop(pop);
    },
    worldOfUnit: function (u) {
      if (!map || !map.units[u]) return null;
      var s = map.units[u].seat;
      var w = HM.cellToWorld(s[0], s[1], 1);
      var c = map.units[u].seatCell;
      return { x: w.x, y: c >= 0 ? V.height[c] : 0.6, z: w.z };
    },
    screenOfUnit: function (u) {
      var w = api.worldOfUnit(u);
      return w ? R.project(w) : null;
    },
    tok: function (name) {
      var c = TH.color(theme, name);
      return c ? TH.hex(c) : null;
    },
    stats: function () {
      var s = R ? R.stats() : {};
      s.mode = opts.activeMode;
      s.quality = opts.quality;
      return s;
    },
    renderer: function () {
      return R;
    },
    _state: function () {
      return V;
    },
  };

  function resolvePos(item) {
    if (item.unitId !== undefined && item.unitId !== null) {
      var w = api.worldOfUnit(item.unitId);
      return w ? { x: w.x, y: w.y + (item.y || 0.15), z: w.z } : null;
    }
    if (item.xy) {
      var c = HM.worldToCell(item.xy[0], item.xy[1], 1);
      var ci = map.cellAt(c.col, c.row);
      return { x: item.xy[0], y: (ci >= 0 ? V.height[ci] : 0.3) + (item.y || 0.15), z: item.xy[1] };
    }
    if (item.lonlat) {
      var p = HM.lonlatToWorld(item.lonlat[0], item.lonlat[1], map.meta, 1);
      var c2 = HM.worldToCell(p.x, p.z, 1);
      var ci2 = map.cellAt(c2.col, c2.row);
      return { x: p.x, y: (ci2 >= 0 ? V.height[ci2] : 0.3) + (item.y || 0.15), z: p.z };
    }
    return null;
  }
  api.resolvePos = resolvePos;

  function defaultPop() {
    // cities.json 이 오기 전 임시: 특별·광역시 5(서울 6), 시 3, 군 1
    return map.units.map(function (u) {
      if (u.key === "11-서울") return 6;
      var nm = u.name;
      if (!/[시군]$/.test(nm)) return 5;
      return /시$/.test(nm) ? 3 : 1;
    });
  }

  return api;
});
