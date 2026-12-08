/* a1_layers.js — 지도 레이어 7종 + 여름/겨울(01_plan 앱1 4.5, 글 W3) · "읽는 법" 띠
 * 레이어 id(IDS_NOTE): area terrain water climate pop industry transport
 * 표현: 3D 타일 색·높이·작은 모형·지도 위 선(MV.setLayer) + 범례(색 + 무늬 + 이름) + 설명 2~3문장 + 찾아보기 질문.
 */
K.define("a1layers", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var el = K.el;
  var ORDER = ["area", "terrain", "water", "climate", "pop", "industry", "transport"];
  var META = {
    area: { icon: "layer-region", short: "영역" }, terrain: { icon: "layer-terrain", short: "지형" }, water: { icon: "layer-river", short: "하천" },
    climate: { icon: "layer-climate", short: "기후" }, pop: { icon: "layer-pop", short: "인구" }, industry: { icon: "layer-industry", short: "산업" },
    transport: { icon: "layer-transport", short: "교통" },
  };
  var band = null, bandState = { open: false, collapsed: false, reveal: false };
  var seaDist = null, seaNear = null;

  /* ---------- 바다 칸: 해안에서 몇 칸(영해 띠 = 4칸 ≈ 12해리) ---------- */
  function seaPrep() {
    if (seaDist) return;
    var map = C.map, N = map.n;
    seaDist = new Int16Array(N).fill(-1);
    seaNear = new Int16Array(N).fill(-1);
    var q = [];
    for (var i = 0; i < N; i++) if (map.cells.unit[i] >= 0) { seaDist[i] = 0; seaNear[i] = map.cells.unit[i]; q.push(i); }
    for (var h = 0; h < q.length; h++) {
      var c = q[h], nb = map.cellNeighbors(c);
      for (var k = 0; k < 6; k++) {
        var m = nb[k];
        if (m < 0 || seaDist[m] >= 0 || map.cells.terrain[m] > 1) continue;
        seaDist[m] = seaDist[c] + 1; seaNear[m] = seaNear[c];
        if (seaDist[m] < 12) q.push(m);
      }
    }
  }
  /** 영해 띠 칸이면 가장 가까운 고을 id, 아니면 -1 */
  function seaBand(cell) { seaPrep(); return cell >= 0 && C.map.cells.unit[cell] < 0 && seaDist[cell] > 0 && seaDist[cell] <= 4 ? seaNear[cell] : -1; }

  /* ---------- 작은 그림(산업·평야 표) ---------- */
  function registerGlyphs() {
    var MV = C.MV;
    function ln(c, p) { c.beginPath(); c.moveTo(p[0], p[1]); for (var i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); }
    MV.registerGlyph("orchard", function (c, s) { c.beginPath(); c.arc(s * 0.5, s * 0.42, s * 0.18, 0, 6.3); c.stroke(); ln(c, [s * 0.5, s * 0.6, s * 0.5, s * 0.76]); ln(c, [s * 0.5, s * 0.24, s * 0.58, s * 0.18]); });
    MV.registerGlyph("fish", function (c, s) { c.beginPath(); c.ellipse(s * 0.45, s * 0.5, s * 0.2, s * 0.12, 0, 0, 6.3); c.stroke(); ln(c, [s * 0.65, s * 0.5, s * 0.78, s * 0.38, s * 0.78, s * 0.62, s * 0.65, s * 0.5]); });
    MV.registerGlyph("mine", function (c, s) { c.beginPath(); c.arc(s * 0.5, s * 0.52, s * 0.24, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); ln(c, [s * 0.5, s * 0.3, s * 0.5, s * 0.78]); });
    MV.registerGlyph("furnace", function (c, s) { ln(c, [s * 0.32, s * 0.76, s * 0.38, s * 0.3, s * 0.62, s * 0.3, s * 0.68, s * 0.76, s * 0.32, s * 0.76]); ln(c, [s * 0.44, s * 0.3, s * 0.44, s * 0.2]); ln(c, [s * 0.56, s * 0.3, s * 0.56, s * 0.2]); });
    MV.registerGlyph("lab", function (c, s) { ln(c, [s * 0.42, s * 0.22, s * 0.42, s * 0.44, s * 0.28, s * 0.76, s * 0.72, s * 0.76, s * 0.58, s * 0.44, s * 0.58, s * 0.22]); ln(c, [s * 0.36, s * 0.22, s * 0.64, s * 0.22]); });
    MV.registerGlyph("tour", function (c, s) { ln(c, [s * 0.24, s * 0.4, s * 0.5, s * 0.24, s * 0.76, s * 0.4]); ln(c, [s * 0.32, s * 0.42, s * 0.32, s * 0.72]); ln(c, [s * 0.68, s * 0.42, s * 0.68, s * 0.72]); ln(c, [s * 0.24, s * 0.74, s * 0.76, s * 0.74]); });
  }
  var IND_GLYPH = {
    "곡창": "rice", "밭농사·과수": "orchard", "고랭지농업": "orchard", "어업·양식": "fish", "염전·갯벌": "fish", "광업": "mine",
    "중화학": "factory", "석유화학": "factory", "자동차": "factory", "기계": "factory", "조선": "ship", "섬유": "factory", "철강": "furnace",
    "전자·반도체": "lab", "바이오": "lab", "항공우주": "lab", "연구": "lab", "관광": "tour", "역사문화": "tour", "항만물류": "port",
  };
  var HEAVY = ["중화학", "철강", "조선", "자동차", "석유화학", "기계"];

  /* ---------- 기온 어림값(a1_climate.js: 위도·높이·바다 보정, 계절별) ---------- */
  function tempOf(u, season) { return K.require("a1climate").temp(C.D, u, season || null); }
  var TSTEP = ["cool2", "cool1", "warm1", "warm2", "warm3"];
  function tempStep(T, season) { return K.require("a1climate").step(T, season || null); }
  function tnames(season) { return K.require("a1climate").names(season || null); }

  function arrow(id, pts, color, width, dash) {
    // 꺾은선 + 끝 화살촉(두 갈래) — lonlat
    var n = pts.length, a = pts[n - 2], b = pts[n - 1];
    var dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    var ux = dx / L, uy = dy / L, s = 0.46;      // 화살촉 길이(경위도 도) — 전국이 한 화면에 보일 때도 화살로 읽히게 키움(0.28 → 0.46)
    var w1 = [b[0] - ux * s - uy * s * 0.7, b[1] - uy * s + ux * s * 0.7], w2 = [b[0] - ux * s + uy * s * 0.7, b[1] - uy * s - ux * s * 0.7];
    return [{ id: id, pts: pts, color: color, width: width, dash: !!dash }, { id: id + "h1", pts: [b, w1], color: color, width: width }, { id: id + "h2", pts: [b, w2], color: color, width: width }];
  }

  /* ---------- 레이어 만들기 ---------- */
  function payload(name, season) {
    var D = C.D, map = C.map, R = D.routes;
    var id = D.id;
    if (name === "area") {
      seaPrep();
      var mk = (R.markers || []).map(function (m) { return { id: m.id, kind: "pin", lonlat: m.lonlat, color: m.id === "ieodo" ? "water" : "accent" }; });
      var ma = (R.markers || []).filter(function (m) { return m.id === "marado"; })[0], ie = (R.markers || []).filter(function (m) { return m.id === "ieodo"; })[0];
      return {
        tile: function (cell, u) {
          if (u >= 0) return { color: "ochre", mix: 0.5 };
          var d = seaDist[cell];
          if (d > 0 && d <= 4) return { color: "water", mix: 0.32, pattern: "ripple", patStrength: 0.35, patColor: "paper" };
          if (map.cells.terrain[cell] <= 1) return { pattern: "dots", patStrength: 0.28, patColor: "paper" };
          return null;
        },
        marks: mk,
        lines: ma && ie ? [{ id: "ieodo", pts: [ma.lonlat, ie.lonlat], color: "water", width: 0.12, dash: true }] : [],
      };
    }
    if (name === "terrain") {
      return {
        heightScale: 1.6,
        tile: function (cell, u) {
          var t = map.cells.terrain[cell];
          if (u < 0) return null;
          if (t === 5) return { color: "ink", mix: 0.22 };
          if (t === 4) return { color: "ink", mix: 0.12 };
          if (t === 2) return { color: "paper", mix: 0.12 };
          return null;
        },
        lines: (R.ranges || []).map(function (r, k) { return { id: "rg" + k, pts: r.pts, color: "ink", width: 0.18, dash: true, alpha: 0.7 }; }),
      };
    }
    if (name === "water") {
      var riv = C.rivers && C.rivers.rivers ? C.rivers.rivers : [];
      var plainIds = (R.plains || []).map(function (p) { return id(p.key); }).filter(function (x) { return x !== undefined; });
      return {
        unit: function (u) { return plainIds.indexOf(u) >= 0 ? { color: "ochre", mix: 0.3, pattern: "dots", patStrength: 0.3, patColor: "ink" } : null; },
        lines: riv.map(function (r, k) { return { id: "rv" + k, pts: r.pts, color: "river", width: 0.35 }; }),
        marks: plainIds.map(function (u) { return { id: "pl" + u, kind: "badge", unitId: u, glyph: "rice", color: "paper" }; }),
      };
    }
    if (name === "climate") {
      var winter = season === "winter", summer = season === "summer";
      var lines = [];
      if (summer) {
        lines = lines.concat(arrow("ms1", [[128.6, 33.3], [128.2, 34.4], [127.7, 35.4]], "warm3", 0.3));
        lines = lines.concat(arrow("ms2", [[130.0, 34.6], [129.4, 35.6], [128.9, 36.5]], "warm3", 0.3));
        lines = lines.concat(arrow("ty", [[125.6, 31.9], [126.6, 33.0], [127.9, 34.5], [129.3, 35.9], [130.4, 37.2]], "error", 0.24, true));
      }
      if (winter) {
        lines = lines.concat(arrow("nw1", [[124.7, 38.3], [125.6, 37.5], [126.4, 36.9]], "cool2", 0.3));
        lines = lines.concat(arrow("nw2", [[124.7, 36.8], [125.5, 36.1], [126.2, 35.6]], "cool2", 0.3));
        lines = lines.concat(arrow("ne", [[130.2, 38.4], [129.6, 38.0], [129.0, 37.7]], "cool1", 0.3));
      }
      return {
        unit: function (u) {
          var c = D.cities[u];
          var fx = { color: TSTEP[tempStep(tempOf(u, season), season)], mix: 0.88, trees: 0 };   // 색으로 읽는 레이어: 숲 모형을 걷어 내 색이 또렷이 보이게
          if (winter) {
            if (c.snowy) { fx.pattern = "dots"; fx.patStrength = 0.55; fx.patColor = "paper"; }
          } else if (c.rainClass === 3) { fx.pattern = "hatch"; fx.patStrength = 0.32; fx.patColor = "ink"; }
          else if (c.rainClass === 1) { fx.pattern = "dots"; fx.patStrength = 0.3; fx.patColor = "ink"; }
          return fx;
        },
        snow: winter,
        lines: lines,
      };
    }
    if (name === "pop") {
      // 단계 색은 한지 바탕에서 진해지는 한 줄(지형색과 섞여 탁해지지 않게 직접 섞어 넘김) — 범례 4칸과 같은 색
      var POPC = popColors();
      return {
        houses: function (u) { var pc = D.cities[u].popClass || 1; return { n: [0, 1, 2, 4, 6, 9, 13][pc], scale: 0.85 + pc * 0.07 }; },
        unit: function (u) { var pc = D.cities[u].popClass || 1; return { color: POPC[pc], mix: 0.84, trees: 0 }; },
      };
    }
    if (name === "industry") {
      var marks = [];
      D.cities.forEach(function (c, u) {
        var tag = (c.industry || []).filter(function (t) { return IND_GLYPH[t]; })[0];
        if (tag) marks.push({ id: "in" + u, kind: "badge", unitId: u, glyph: IND_GLYPH[tag], color: "paper" });
      });
      return {
        unit: function (u) {
          var c = D.cities[u];
          if ((c.industry || []).some(function (t) { return HEAVY.indexOf(t) >= 0; })) return { color: "ink", mix: 0.1, pattern: "hatch", patStrength: 0.42, patColor: "accent" };
          return null;
        },
        marks: marks,
      };
    }
    if (name === "transport") {
      var ls = [];
      D.ktxLines.forEach(function (l, k) { ls.push({ id: "k" + k, units: l.ids, color: "ktx", width: k < 3 ? 0.2 : 0.14, dash: k >= 3 }); });
      (R.lines || []).forEach(function (l) { if (l.id === "ex_gyeongbu") ls.push({ id: "exg", units: l.stops.map(id).filter(function (x) { return x !== undefined; }), color: "road", width: 0.12, dash: true }); });
      var m2 = D.air.map(function (u) { return { id: "a" + u, kind: "badge", unitId: u, glyph: "airport", color: "paper" }; })
        .concat(D.ports.filter(function (u) { return D.air.indexOf(u) < 0; }).map(function (u) { return { id: "p" + u, kind: "badge", unitId: u, glyph: "port", color: "paper" }; }));
      return {
        unit: function (u) { return D.ktx.indexOf(u) >= 0 ? { color: "accent", mix: 0.12 } : null; },
        lines: ls,
        marks: m2,
      };
    }
    return null;
  }

  /** 레이어 이름표(산맥·평야·바다 이름: 띄어 쓴 글자) */
  function layerLabels() {
    var R = C.D ? C.D.routes : null, out = [];
    if (!C.layer || !R) return out;
    var sp = function (s) { return s.replace(/\(.*\)/, "").split("").join(" "); };
    if (C.layer === "terrain") (R.ranges || []).forEach(function (r, k) { out.push({ id: "L-rg" + k, lonlat: r.pts[Math.floor(r.pts.length / 2)], text: sp(r.name), kind: "region", priority: 5000 }); });
    if (C.layer === "water") {
      (R.plains || []).forEach(function (p, k) { var u = C.D.id(p.key); if (u !== undefined) out.push({ id: "L-pl" + k, unitId: u, text: sp(p.name.replace(/·.*평야/, "평야")), kind: "region", priority: 4800, dy: -22 }); });
      var riv = C.rivers && C.rivers.rivers ? C.rivers.rivers : [];
      riv.forEach(function (r, k) { var p = r.pts[Math.floor(r.pts.length / 2)]; out.push({ id: "L-rv" + k, lonlat: p, text: r.name, kind: "note", priority: 4700 }); });
    }
    if (C.layer === "area" || C.layer === "climate") {
      [["동 해", [130.3, 37.0]], ["서 해", [125.3, 36.4]], ["남 해", [127.6, 33.9]]].forEach(function (s, k) { out.push({ id: "L-sea" + k, lonlat: s[1], text: s[0], kind: "region", priority: 4600 }); });
    }
    return out;
  }

  /* 인구 색 4묶음(등급 1 / 2·3 / 4 / 5·6): 한지 → 옅은 황토 → 주황 → 붉은 갈색. 지형색과 섞여 탁해지지 않게 직접 섞은 색을 넘긴다.
   * 더 잔 차이는 집 모형 개수로 보인다. 범례 4칸과 같은 색. */
  function popColors() {
    var TH = K.require("maptheme"), tk = TH.THEMES.app1.tok;
    var mx = function (a, b, k) { return TH.hex([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]); };
    var g = [mx(tk.paper, tk.warm1, 0.1), TH.hex(tk.warm1), TH.hex(tk.warm2), TH.hex(tk.warm3)];
    return [null, g[0], g[1], g[1], g[2], g[3], g[3]];
  }

  /* ---------- 범례 ---------- */
  function terrHex() {
    var TH = K.require("maptheme"), th = TH.THEMES.app1;
    var mix = function (c, k) { return TH.hex([c[0] * (1 - k) + 0.0185 * k, c[1] * (1 - k) + 0.0146 * k, c[2] * (1 - k) + 0.0112 * k]); };
    return th.terrain.map(function (c, i) { return mix(c, i === 5 ? 0.22 : i === 4 ? 0.12 : 0); });
  }
  function sw(fill, pat, line) {
    var tok = function (n) { return C.MV.tok(n) || n; };
    var s = '<svg class="a1-sw" width="20" height="14" viewBox="0 0 20 14" aria-hidden="true">';
    if (line) s += '<rect width="20" height="14" fill="' + tok("paper") + '"/><path d="M1 7H19" stroke="' + tok(line) + '" stroke-width="3"' + (pat === "dash" ? ' stroke-dasharray="4 3"' : "") + "/>";
    else {
      s += '<rect width="20" height="14" fill="' + tok(fill) + '"/>';
      if (pat === "hatch") s += '<path d="M-2 10 4-2M4 16 14-2M10 18 22-2" stroke="' + tok("ink") + '" stroke-width="1.2" opacity=".6"/>';
      if (pat === "dots") s += '<g fill="' + tok("ink") + '" opacity=".6"><circle cx="4" cy="4" r="1.2"/><circle cx="12" cy="4" r="1.2"/><circle cx="8" cy="10" r="1.2"/><circle cx="16" cy="10" r="1.2"/></g>';
      if (pat === "dotsw") s += '<g fill="#fff" opacity=".9"><circle cx="4" cy="4" r="1.4"/><circle cx="12" cy="4" r="1.4"/><circle cx="8" cy="10" r="1.4"/><circle cx="16" cy="10" r="1.4"/></g>';
      if (pat === "ripple") s += '<path d="M1 5Q5 2 9 5T17 5M1 11Q5 8 9 11T17 11" fill="none" stroke="#fff" stroke-width="1.2" opacity=".9"/>';
      if (pat === "hatchA") s += '<path d="M-2 10 4-2M4 16 14-2M10 18 22-2" stroke="' + tok("accent") + '" stroke-width="1.4"/>';
    }
    s += '<rect x=".5" y=".5" width="19" height="13" fill="none" stroke="' + tok("ink") + '" stroke-opacity=".5"/></svg>';
    return s;
  }
  function legendItems(name, season) {
    if (name === "area") return [[sw("ochre"), "영토(육지)"], [sw("water", "ripple"), "영해(해안에서 약 22km)"], [sw("cool2", "dotsw"), "그 밖의 바다"], [sw("accent"), "독도·마라도·백령도 표식"]];
    if (name === "terrain") { var T = terrHex(); return [[sw(T[2]), "평야"], [sw(T[3]), "언덕"], [sw(T[4]), "산지"], [sw(T[5]), "높은 산"], [sw(null, "dash", "ink"), "산맥(어림 위치)"]]; }
    if (name === "water") return [[sw(null, null, "river"), "큰 하천"], [sw("ochre", "dots"), "넓은 평야"]];
    if (name === "climate") {
      var TN = tnames(season);
      var it = TSTEP.map(function (t, i) { return [sw(t), TN[i]]; });
      if (season === "winter") it.push([sw("warm1", "dotsw"), "눈이 많이 오는 곳"], [sw(null, null, "cool2"), "북서 계절풍"]);
      else if (season === "summer") it.push([sw("warm2", "hatch"), "다우지"], [sw(null, null, "warm3"), "남동 계절풍"], [sw(null, "dash", "error"), "태풍이 오는 길"]);
      else it.push([sw("warm2", "hatch"), "다우지(비 많음)"], [sw("warm2", "dots"), "소우지(비 적음)"]);
      return it;
    }
    if (name === "pop") { var P = popColors(); return [[sw(P[1]), "3만 명 아래"], [sw(P[3]), "3만~30만 명"], [sw(P[4]), "30만~60만 명"], [sw(P[6]), "60만 명 넘음"]]; }
    if (name === "industry") return [[sw("paper", "hatchA"), "큰 공업 지역"], [sw("paper"), "표: 논·과수원·배·공장·용광로·연구소·관광"]];
    if (name === "transport") return [[sw(null, null, "ktx"), "KTX 고속 철도"], [sw(null, "dash", "road"), "경부고속도로"], [sw("paper"), "표: 공항·무역항"]];
    return [];
  }

  /* ---------- 켜기·끄기 ---------- */
  function setLayer(name, season) {
    C.layer = name || null;
    C.season = name === "climate" ? (arguments.length > 1 ? season || null : C.season || null) : null;
    C.MV.setLayer(C.layer, C.layer ? payload(C.layer, C.season) : null);
    var X = K.require("a1explore");
    X.applyFog();
    X.refreshLabels();
    X.refreshPins();
    if (C.hud && C.hud.rLayer) C.ui.setPressed(C.hud.rLayer, !!C.layer);
    K.bus.emit("a1:layer", C.layer);
  }

  function ensureBand() {
    if (band) return band;
    band = document.getElementById("a1-band");
    return band;
  }
  function renderBand() {
    ensureBand();
    var ui = C.ui, I = K.require("icons");
    band.textContent = "";
    var tabs = el("div", { class: "a1-band__tabs", role: "toolbar", "aria-label": "지도 보기 고르기" });
    ORDER.forEach(function (n) {
      var b = el("button", { type: "button", class: "a1-ltab", "aria-pressed": String(C.layer === n), "data-layer": n }, I.node(META[n].icon, 24), el("span", { text: META[n].short }));
      b.addEventListener("click", function () { setLayer(C.layer === n ? null : n); bandState.reveal = false; renderBand(); });
      tabs.appendChild(b);
    });
    var head = el("div", { class: "a1-band__head" });
    var seasonRow = null;
    var w = C.layer ? C.t("W3." + C.layer, null) : null;
    head.appendChild(el("h3", { class: "a1-band__h", text: w ? w.title : "지도 보기" }));
    if (C.layer === "climate") {
      var ch = ui.choice({ legend: "계절", value: C.season || "year", options: [{ value: "year", label: "한 해" }, { value: "summer", label: "여름" }, { value: "winter", label: "겨울" }],
        onChange: function (v) { setLayer("climate", v === "year" ? null : v); C.season = v === "year" ? null : v; renderBand(); } });
      ch.el.classList.add("a1-season");
      seasonRow = ch.el;
    }
    var fold = ui.btn({ kind: "icon", icon: bandState.collapsed ? "chevron-up" : "chevron-down", label: bandState.collapsed ? "읽는 법 펼치기" : "읽는 법 접기", onClick: function () { bandState.collapsed = !bandState.collapsed; renderBand(); } });
    var close = ui.btn({ kind: "icon", icon: "close", label: "지도 보기 끄고 닫기", onClick: function () { closeBand(); } });
    head.append(el("span", { class: "a1-band__sp" }));
    if (C.layer) head.append(fold);      // DOM append는 null을 글자 "null"로 붙인다
    head.append(close);
    band.append(tabs, head);
    if (seasonRow) band.appendChild(seasonRow);
    if (!C.layer) {
      band.appendChild(el("p", { class: "a1-band__p a1-band__empty" }, "위에서 하나를 고르면 같은 지도가 지형, 기후, 인구에 따라 다르게 보여요."));
    } else if (!bandState.collapsed && w) {
      var lg = el("ul", { class: "a1-legend", "aria-label": "범례" });
      legendItems(C.layer, C.season).forEach(function (it) { var li = el("li"); li.innerHTML = it[0]; li.appendChild(el("span", { text: it[1] })); lg.appendChild(li); });
      var lines = C.layer === "climate" && C.season && w[C.season] ? w[C.season] : w.body;
      var body = el("div", { class: "a1-band__body" }, lg);
      lines.forEach(function (s) { body.appendChild(el("p", { class: "a1-band__p", text: s })); });
      if (C.layer === "climate") body.appendChild(el("p", { class: "a1-band__note k-ui", text: (C.season === "summer" ? "기온 색은 한여름 낮 기온을" : C.season === "winter" ? "기온 색은 한겨울 평균 기온을" : "기온 색은 한 해 평균 기온을") + " 위도와 땅의 높이, 바다와의 거리로 어림한 값이에요. 실제로 잰 값과는 조금 다를 수 있어요." }));
      var ask = el("div", { class: "a1-ask" }, el("p", { class: "a1-ask__q" }, el("b", { text: "찾아보기: " }), w.ask));
      if (bandState.reveal) ask.appendChild(el("p", { class: "a1-ask__a", text: w.answer }));
      else ask.appendChild(ui.btn({ kind: "quiet", label: "답 보기", icon: "chevron-down", onClick: function () { bandState.reveal = true; renderBand(); } }));
      body.appendChild(ask);
      if (C.layer === "area" && C.S && !C.S.missions.m_sea_area && C.screen === "map") body.appendChild(el("p", { class: "a1-band__note k-ui", text: "임무: 바닷가를 두른 옅은 띠(영해)를 세 곳 눌러 보세요. (누른 곳 " + C.S.seaTaps.length + "/3)" }));
      if (C.layer === "pop" && C.S && !C.S.missions.m_pop_compare && C.screen === "map") body.appendChild(el("p", { class: "a1-band__note k-ui", text: "임무: 사람이 많은 곳(진한 색) 다섯 곳, 적은 곳(옅은 색) 다섯 곳을 눌러 보세요. (많은 곳 " + Math.min(5, C.S.popTaps.hi.length) + "/5 · 적은 곳 " + Math.min(5, C.S.popTaps.lo.length) + "/5)" }));
      band.appendChild(body);
    }
    band.classList.toggle("is-collapsed", bandState.collapsed);
    K.require("a1explore").syncToast();
  }
  function openBand(name) {
    // 쪽지(퀴즈)를 푸는 중에는 열지 않는다 — 열면 시트가 닫혀 문제가 사라진 것처럼 보임(04 검토 3-6)
    if (C.screen === "map" && K.require("a1explore").quizOpen()) {
      C.note("쪽지를 먼저 풀어 주세요.", { kind: "info", ms: 3000, sub: "답을 확인하고 시트를 닫으면 지도 보기를 켤 수 있어요." });
      return;
    }
    ensureBand();
    if (name !== undefined) setLayer(name);
    bandState.open = true;
    bandState.collapsed = false;
    renderBand();
    band.hidden = false;
    document.documentElement.classList.add("a1-has-band");
    var X = K.require("a1explore");
    X.closeSheet();
    if (window.innerWidth >= 900) setTimeout(function () { shiftForPanel(band.offsetWidth); }, 30);
    X.syncToast();
    K.bus.emit("a1:band", true);
  }
  function closeBand(silent) {
    ensureBand();
    if (C.layer) setLayer(null);
    bandState.open = false;
    band.hidden = true;
    document.documentElement.classList.remove("a1-has-band");
    K.require("a1explore").syncToast();
    if (!silent) K.bus.emit("a1:band", false);
  }
  function toggleBand() { if (bandState.open) closeBand(); else openBand(); }
  /** 가로 화면에서 왼쪽 아래 띠가 지도 서쪽을 가리지 않게, 띠 폭의 절반만큼 지도를 오른쪽으로 옮김 */
  function shiftForPanel(px, ms) {
    var R = C.MV.renderer && C.MV.renderer();
    if (!R || !px || window.innerWidth < 900) return;
    var v = C.MV.getView();
    var a = R.project({ x: v.x, y: 0.5, z: v.z }), b = R.project({ x: v.x + 10, y: 0.5, z: v.z });
    var ppw = (b.x - a.x) / 10;
    if (!(ppw > 0.01)) return;
    C.MV.setView({ x: v.x - (px / 2) / ppw }, ms === undefined ? 300 : ms);
  }
  C.shiftForPanel = shiftForPanel;
  K.bus.on("a1:layer", function () { if (bandState.open) renderBand(); });

  return {
    ORDER: ORDER, META: META, payload: payload, setLayer: setLayer, openBand: openBand, closeBand: closeBand, toggleBand: toggleBand,
    layerLabels: layerLabels, legendItems: legendItems, seaBand: seaBand, registerGlyphs: registerGlyphs, tempOf: tempOf,
    isOpen: function () { return bandState.open; }, renderBand: renderBand, shiftForPanel: shiftForPanel,
  };
});
