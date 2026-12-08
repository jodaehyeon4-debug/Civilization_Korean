/* a1_climate.js — 기후 레이어 기온 어림값(01_plan 앱1 4.5 식을 계절별로 다듬음). DOM을 만지지 않는다(node 단위 시험에서 그대로 씀).
 *
 *   var CL = K.require("a1climate")
 *   CL.temp(D, u, season)  → ℃ 어림값.  season: null(한 해 평균) | "summer"(8월 한낮 기온) | "winter"(1월 평균 기온)
 *   CL.step(T, season)     → 0..4 (색 단계: 0 가장 차가움 … 4 가장 따뜻함)
 *   CL.NAMES[season|"year"] → 단계 이름 5개
 *
 * 교과서 수준 사실에 맞춘 어림식(관측값 아님):
 *   - 여름: 대구 둘레 영남 내륙 분지가 가장 덥고, 바닷가(특히 서해안)와 높은 산지는 덜 덥다.
 *   - 겨울: 북쪽·산지·내륙이 춥고, 남해안·제주가 따뜻하다. 동해안(영동)은 태백산맥이 북서풍을 막고 동해가 따뜻해
 *     같은 위도의 서해안보다 덜 춥다.
 * 입력: 위도(graph.latlon), 고을의 가장 낮은 칸 높이(map.cells.elev ×10 m — 사람이 사는 골짜기·들 높이에 가까움),
 *       기후 지역(cities.climateZone: 중부내륙·남부내륙·영남내륙·서해안·남해안·동해안·영동·제주).
 * 모형 고도(elevMean)는 산을 많이 품은 고을(대구·속초·제주)에서 실제 시가지보다 수백 m 높아서 쓰지 않는다.
 * 바닷가 지역은 시가지가 바닷가에 있으므로 높이 항을 빼고, 영남 내륙은 분지 바닥에 사람이 살므로 높이 항을 뺀다.
 */
K.define("a1climate", function (K) {
  "use strict";
  // 기후 지역별 보정(℃): 겨울(1월 평균) / 여름(8월 한낮)
  var ZONE = {
    "중부내륙": { w: 0, s: 0.3, inland: 1 },
    "남부내륙": { w: 0, s: 0.7, inland: 1 },
    "영남내륙": { w: 0.9, s: 1.8, inland: 1, basin: 1 },
    "서해안": { w: 0.6, s: -1.2 },
    "남해안": { w: 2.6, s: -0.9 },
    "동해안": { w: 2.0, s: -0.6 },
    "영동": { w: 3.6, s: -0.6 },
    "제주": { w: 3.5, s: -0.5 },
  };
  var NAMES = {
    year: ["아주 추움", "추움", "보통", "따뜻함", "아주 따뜻함"],
    winter: ["아주 추움", "추움", "보통", "덜 추움", "포근함"],
    summer: ["아주 선선함", "선선함", "보통", "더움", "아주 더움"],
  };
  // 단계 경계(℃)
  var CUT = {
    year: [10, 11.5, 13, 14.5],
    winter: [-5, -2.5, 0, 2.5],
    summer: [27, 28.5, 29.5, 31.2],
  };

  var cache = null, cacheMap = null, seaD = null, seaMap = null;
  /** 고을 중심 칸에서 가장 가까운 바다 칸까지 칸 수 */
  function seaDist(D) {
    var map = D.map;
    if (seaD && seaMap === map) return seaD;
    var HM = K.require("hexmath"), N = map.cells.terrain.length, sea = [];
    for (var i = 0; i < N; i++) if (map.cells.terrain[i] <= 1) sea.push(i);
    var U = map.units.length, out = new Uint8Array(U);
    for (var u = 0; u < U; u++) {
      var s = map.units[u].seatCell, best = 99;
      if (s >= 0) for (var k = 0; k < sea.length; k++) {
        var d = HM.distance(map.cells.col[s], map.cells.row[s], map.cells.col[sea[k]], map.cells.row[sea[k]]);
        if (d < best) best = d;
      }
      out[u] = best;
    }
    seaD = out; seaMap = map;
    return out;
  }
  /** 바닷가 지역인데 중심 시가지가 바다에서 떨어진 고을(경주·울주 등): 0(바닷가) .. 1(내륙과 같음) */
  function inlandness(D, u) {
    var z = ZONE[D.cities[u].climateZone] || ZONE["중부내륙"];
    if (z.inland) return 1;
    return K.clamp((seaDist(D)[u] - 2) / 3, 0, 1);
  }
  function lowElev(D) {
    var map = D.map;
    if (cache && cacheMap === map) return cache;
    var U = map.units.length, out = new Float32Array(U);
    for (var u = 0; u < U; u++) {
      var cs = map.unitCells[u], lo = Infinity;
      for (var i = 0; i < cs.length; i++) { var e = map.cells.elev[cs[i]]; if (e < lo) lo = e; }
      out[u] = isFinite(lo) ? lo * 10 : D.graph.elevMean[u] || 0;
    }
    cache = out; cacheMap = map;
    return out;
  }

  /** 높이 효과에 쓰는 높이(m): 바닷가·분지 지역은 0, 그 밖은 300m 넘는 만큼 */
  function hEff(D, u) {
    var z = ZONE[D.cities[u].climateZone] || ZONE["중부내륙"];
    if (!z.inland || z.basin) return 0;
    return Math.max(0, lowElev(D)[u] - 300);
  }

  function winter(D, u) {
    var lat = D.graph.latlon[u][0];
    var z = ZONE[D.cities[u].climateZone] || ZONE["중부내륙"];
    // 위도 1도에 1.2℃, 중부 내륙 북쪽(37.4도 위)은 대륙 쪽 찬 공기로 1.8℃ 더
    var north = z.inland ? 1.8 * Math.max(0, lat - 37.4) : 0;
    var zw = z.inland ? z.w : K.lerp(z.w, z.w * 0.5, inlandness(D, u));   // 바다에서 떨어질수록 바다의 덕을 덜 봄
    return -0.5 - 1.2 * (lat - 36) - north - 0.006 * hEff(D, u) + zw;
  }
  function summer(D, u) {
    var lat = D.graph.latlon[u][0];
    var z = ZONE[D.cities[u].climateZone] || ZONE["중부내륙"];
    // 바다에서 떨어진 시가지는 바닷바람이 덜 닿아 남부 내륙만큼 더움
    var zs = z.inland ? z.s : K.lerp(z.s, ZONE["남부내륙"].s, inlandness(D, u));
    return 30 - 0.25 * (lat - 36) - 0.006 * hEff(D, u) + zs;
  }
  function temp(D, u, season) {
    if (season === "winter") return winter(D, u);
    if (season === "summer") return summer(D, u);
    // 한 해 평균 ≈ (1월 평균 + 8월 한낮) / 2 − 1.5
    return (winter(D, u) + summer(D, u)) / 2 - 1.5;
  }
  function step(T, season) {
    var c = CUT[season === "winter" || season === "summer" ? season : "year"];
    for (var i = 0; i < c.length; i++) if (T < c[i]) return i;
    return c.length;
  }
  function names(season) { return NAMES[season === "winter" || season === "summer" ? season : "year"]; }

  return { temp: temp, step: step, names: names, NAMES: NAMES, CUT: CUT, ZONE: ZONE, lowElev: lowElev, seaDist: seaDist };
});
