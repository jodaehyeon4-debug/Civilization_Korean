/* render2d.js — render3d 와 같은 API 의 2D 캔버스 대체 (01_plan.md C4, DESIGN.md 11장 "2D 대체")
 * 위에서 본 평면 육각, 같은 색 규칙, 고도는 왼쪽 위 빛을 받은 칸별 단색 밝기 차이(칸 안 그러데이션 없음).
 *
 *   var r = K.require("render2d").create(rootEl, map, {quality, theme})   — API 는 render3d 와 같음
 *   K.require("render2d").registerMarker(kind, draw(ctx2d, entry, s, h))
 *     entry = {item, x, y(px), sx, sy(화면 px)}, s = 화면 px / 월드 1, h = {theme, tok(name)→"#hex", glyph(name, size)→canvas, seal(unitId)→canvas}
 */
K.define("render2d", function (K) {
  "use strict";
  var HM = K.require("hexmath");
  var CAM = K.require("camera");
  var TH = K.require("maptheme");
  var GLY = K.require("mapglyphs");
  var SQ3 = Math.sqrt(3);
  var R = 1 / SQ3;
  var draws = Object.create(null);
  var PAT_NAMES = ["", "wave", "hatch", "hex", "stripe", "zigzag", "dots", "ripple", "cross"];

  function lin2s(c) {
    var v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(v * 255)));
  }
  function rgb(r, g, b, a) {
    return a === undefined || a >= 1 ? "rgb(" + lin2s(r) + "," + lin2s(g) + "," + lin2s(b) + ")" : "rgba(" + lin2s(r) + "," + lin2s(g) + "," + lin2s(b) + "," + a + ")";
  }
  function rgbA(c, a) {
    return rgb(c[0], c[1], c[2], a);
  }

  function create(root, map, o) {
    var theme = o.theme;
    var quality = o.quality || "full";
    var N = map.n;
    var cv = K.el("canvas", { style: "position:absolute;inset:0;width:100%;height:100%;display:block;" });
    root.insertBefore(cv, root.firstChild);
    var ctx = cv.getContext("2d");
    var W = 1, H = 1, dpr = 1;
    var V = null, styles = null;
    var markers = [], lines = [];
    var pop = null, houseFn = null, snow = false;
    var listeners = { pick: [], hover: [], view: [] };
    var needs = true, rafId = 0, destroyed = false, frames = 0;
    var cx = new Float32Array(N), cz = new Float32Array(N);
    var bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
    for (var i = 0; i < N; i++) {
      var w = HM.cellToWorld(map.cells.col[i], map.cells.row[i], 1);
      cx[i] = w.x;
      cz[i] = w.z;
      if (map.cells.unit[i] >= 0) {
        bx0 = Math.min(bx0, w.x); bx1 = Math.max(bx1, w.x); bz0 = Math.min(bz0, w.z); bz1 = Math.max(bz1, w.z);
      }
    }
    var edgeMask = new Uint8Array(N);
    for (i = 0; i < N; i++) {
      var uu = map.cells.unit[i];
      if (uu < 0) continue;
      var nbs = map.cellNeighbors(i), m = 0;
      for (var dd = 0; dd < 6; dd++) if (nbs[dd] < 0 || map.cells.unit[nbs[dd]] !== uu) m |= 1 << dd;
      edgeMask[i] = m;
    }
    var rig = CAM.createRig({ bounds: { x0: bx0 - 2, x1: bx1 + 2, z0: bz0 - 2, z1: bz1 + 2 }, onChange: function () { changed(); } });
    var sMin = 4, sMax = 60;
    function fit() {
      sMin = Math.min(W / 64, H / 106);
      sMax = Math.min(W, H) / 7;
    }
    function scale() {
      return sMin * Math.pow(sMax / sMin, rig.get().zoom);
    }
    function toScreen(x, z) {
      var v = rig.get(), s = scale();
      return { x: (x - v.x) * s + W / 2, y: (z - v.z) * s + H / 2 };
    }
    function toWorld(px, py) {
      var v = rig.get(), s = scale();
      return { x: (px - W / 2) / s + v.x, z: (py - H / 2) / s + v.z };
    }
    function changed() {
      invalidate();
      var v = rig.get();
      listeners.view.forEach(function (cb) { cb(v); });
    }
    function resize() {
      var r = root.getBoundingClientRect();
      W = Math.max(1, Math.round(r.width));
      H = Math.max(1, Math.round(r.height));
      dpr = quality === "lite" ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      fit();
      touchBase();
      changed();
    }
    var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(root);
    else window.addEventListener("resize", resize);

    /* ---- 무늬 ---- */
    var patCache = Object.create(null);
    function pattern(id, col) {
      var key = id + "|" + col;
      if (patCache[key]) return patCache[key];
      var c = document.createElement("canvas");
      c.width = c.height = 16;
      var g = c.getContext("2d");
      g.strokeStyle = col;
      g.fillStyle = col;
      g.lineWidth = 2;
      var name = PAT_NAMES[id];
      if (name === "hatch") { g.beginPath(); g.moveTo(-4, 20); g.lineTo(20, -4); g.moveTo(-4, 4); g.lineTo(4, -4); g.moveTo(12, 20); g.lineTo(20, 12); g.stroke(); }
      else if (name === "stripe") { g.lineWidth = 5; g.beginPath(); g.moveTo(-4, -4); g.lineTo(20, 20); g.moveTo(-4, 12); g.lineTo(4, 20); g.moveTo(12, -4); g.lineTo(20, 4); g.stroke(); }
      else if (name === "wave" || name === "ripple") { g.lineWidth = 1.5; g.beginPath(); for (var x = 0; x <= 16; x++) g.lineTo(x, 8 + Math.sin((x / 16) * Math.PI * 2) * 3); g.stroke(); }
      else if (name === "zigzag") { g.beginPath(); g.moveTo(0, 12); g.lineTo(4, 4); g.lineTo(8, 12); g.lineTo(12, 4); g.lineTo(16, 12); g.stroke(); }
      else if (name === "dots") { g.beginPath(); g.arc(8, 8, 2.2, 0, 6.3); g.fill(); }
      else if (name === "hex") { g.lineWidth = 1.2; g.beginPath(); for (var k = 0; k < 7; k++) { var a = (Math.PI / 3) * k + Math.PI / 6; g.lineTo(8 + Math.cos(a) * 6, 8 + Math.sin(a) * 6); } g.stroke(); }
      else if (name === "cross") { g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(16, 16); g.moveTo(16, 0); g.lineTo(0, 16); g.stroke(); }
      var p = ctx.createPattern(c, "repeat");
      patCache[key] = p;
      return p;
    }

    /* ---- 낙관·그림 캔버스 ---- */
    var sealC = Object.create(null), glyphC = Object.create(null);
    function sealCanvas(u) {
      if (sealC[u]) return sealC[u];
      var c = document.createElement("canvas");
      c.width = c.height = 48;
      var g = c.getContext("2d");
      g.fillStyle = TH.hex(TH.THEMES.app1.tok.accent);
      g.fillRect(0, 0, 48, 48);
      var paper = TH.hex(TH.THEMES.app1.tok.paper);
      g.strokeStyle = paper;
      g.lineWidth = 2;
      g.strokeRect(4, 4, 40, 40);
      var cs = map.unitCells[u];
      var mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
      for (var k = 0; k < cs.length; k++) {
        mnx = Math.min(mnx, cx[cs[k]]); mxx = Math.max(mxx, cx[cs[k]]); mnz = Math.min(mnz, cz[cs[k]]); mxz = Math.max(mxz, cz[cs[k]]);
      }
      var sp = Math.max(mxx - mnx + 1, mxz - mnz + 1), sc = 28 / sp, mx = (mnx + mxx) / 2, mz = (mnz + mxz) / 2;
      g.fillStyle = paper;
      for (k = 0; k < cs.length; k++) hexPath(g, 24 + (cx[cs[k]] - mx) * sc, 24 + (cz[cs[k]] - mz) * sc, sc * 0.6), g.fill();
      sealC[u] = c;
      return c;
    }
    function glyphCanvas(name, size) {
      var key = name + "|" + size;
      if (glyphC[key]) return glyphC[key];
      var c = document.createElement("canvas");
      c.width = c.height = size;
      var g = c.getContext("2d");
      g.strokeStyle = "rgba(40,30,22,0.92)";
      g.fillStyle = "rgba(40,30,22,0.92)";
      g.lineWidth = Math.max(1.5, size / 16);
      g.lineCap = g.lineJoin = "round";
      var fn = GLY.get(name);
      if (fn) {
        try { fn(g, size); } catch (e) {}
      }
      glyphC[key] = c;
      return c;
    }
    var offGly = K.bus.on("mapglyphs:change", function () {
      glyphC = Object.create(null);
      touchBase();
      invalidate();
    });

    function hexPath(g, x, y, r) {
      g.beginPath();
      for (var k = 0; k < 6; k++) {
        var a = (Math.PI / 180) * (-90 + 60 * k);
        g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      g.closePath();
    }

    /* ---- 그리기 ---- */
    function invalidate() {
      needs = true;
      if (!rafId && !destroyed) rafId = requestAnimationFrame(frame);
    }
    function frame() {
      rafId = 0;
      if (destroyed || !needs || !V) return;
      needs = false;
      draw();
      frames++;
    }
    /* 바탕 덮개(F2, 07 UX 성능): 칸 면·무늬·렌즈 덮기·테두리·국경·소품은 내용(update 등)과 배율이 그대로면
     * 화면보다 조금 넓은 오프스크린 캔버스에 한 번 그려 두고, 패닝 때는 그 그림을 옮겨 붙이기만 한다(선·표식만 매 프레임).
     * 내용이나 배율이 막 바뀌는 중(채색 연출·확대 애니메이션)에는 예전처럼 바로 그리고, 잠잠해지면(STABLE_MS) 다시 만든다. */
    var STABLE_MS = 140;
    var baseVer = 1, lastChange = 0, lastS = -1, cache = null, cacheTimer = 0;
    function touchBase() { baseVer++; lastChange = K.now(); }
    function cacheCovers(c, v, s) {
      // 지금 화면(월드 범위)이 덮개 안에 들어가는가
      var hw = W / 2 / s, hh = H / 2 / s, chw = c.Wc / 2 / c.s, chh = c.Hc / 2 / c.s;
      return v.x - hw >= c.vx - chw - 1e-6 && v.x + hw <= c.vx + chw + 1e-6 && v.z - hh >= c.vz - chh - 1e-6 && v.z + hh <= c.vz + chh + 1e-6;
    }
    function buildCache(s, v) {
      var mx = Math.round(W * 0.22), my = Math.round(H * 0.22);
      if ((W + 2 * mx) * (H + 2 * my) * dpr * dpr > 9e6) { mx = Math.round(W * 0.1); my = Math.round(H * 0.1); }
      var Wc = W + 2 * mx, Hc = H + 2 * my;
      var c = cache && cache.canvas ? cache : { canvas: document.createElement("canvas") };
      var pw = Math.round(Wc * dpr), ph = Math.round(Hc * dpr);
      if (c.canvas.width !== pw || c.canvas.height !== ph) { c.canvas.width = pw; c.canvas.height = ph; c.g = null; }
      var g = c.g || (c.g = c.canvas.getContext("2d"));
      var sW = W, sH = H, sCtx = ctx;
      W = Wc; H = Hc; ctx = g;
      try { g.setTransform(dpr, 0, 0, dpr, 0, 0); drawBase(s, v); } finally { W = sW; H = sH; ctx = sCtx; }
      c.Wc = Wc; c.Hc = Hc; c.s = s; c.vx = v.x; c.vz = v.z; c.ver = baseVer;
      cache = c;
      return c;
    }
    function blitCache(c, v, s) {
      var k = s / c.s;
      var dx = W / 2 + (c.vx - v.x) * s - (c.Wc / 2) * k, dy = H / 2 + (c.vz - v.z) * s - (c.Hc / 2) * k;
      if (k === 1) { dx = Math.round(dx * dpr) / dpr; dy = Math.round(dy * dpr) / dpr; }
      ctx.drawImage(c.canvas, dx, dy, c.Wc * k, c.Hc * k);
    }
    function scheduleCache() {
      if (cacheTimer || destroyed) return;
      cacheTimer = setTimeout(function () { cacheTimer = 0; invalidate(); }, STABLE_MS + 20);
    }
    function draw() {
      var s = scale();
      var v = rig.get();
      var now = K.now();
      if (s !== lastS) { lastS = s; lastChange = now; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var stable = now - lastChange >= STABLE_MS;
      var c = cache && cache.ver === baseVer ? cache : null;
      if (c && c.s === s && cacheCovers(c, v, s)) blitCache(c, v, s);
      else if (stable && !noCache) blitCache(buildCache(s, v), v, s);
      else {
        ctx.fillStyle = rgbA(theme.bg);
        ctx.fillRect(0, 0, W, H);
        drawBase(s, v);
        if (!noCache) scheduleCache();
      }
      // 선
      drawLines(s);
      // 표식
      drawMarkers(s);
    }
    var noCache = !!(K.query && K.query.has && K.query.has("nocache2d"));
    function drawBase(s, v) {
      ctx.fillStyle = rgbA(theme.bg);
      ctx.fillRect(0, 0, W, H);
      var x0 = v.x - W / 2 / s - 1, x1 = v.x + W / 2 / s + 1, z0 = v.z - H / 2 / s - 1, z1 = v.z + H / 2 / s + 1;
      var r = R * s * 1.005;
      var lite = quality === "lite";
      var ink = theme.ink, sel = theme.sel;
      var lw = Math.max(1, s * 0.035);
      var vis = [], hlCells = null;
      for (var i = 0; i < N; i++) {
        if (cx[i] < x0 || cx[i] > x1 || cz[i] < z0 || cz[i] > z1) continue;
        vis.push(i);
      }
      // 칸 면
      for (var k = 0; k < vis.length; k++) {
        i = vis[k];
        var p = toScreen(cx[i], cz[i]);
        var h = V.height[i];
        // 왼쪽 위(북서) 이웃과 높이 차 → 밝기
        var nb = map.cellNeighbors(i);
        var hn = nb[3] >= 0 ? V.height[nb[3]] : h;
        var hw = nb[1] >= 0 ? V.height[nb[1]] : h;
        var f = 1 + K.clamp((h - (hn + hw) / 2) * 0.45, -0.22, 0.22) + (h - 0.5) * 0.05;
        ctx.fillStyle = rgb(V.color[i * 3] * f, V.color[i * 3 + 1] * f, V.color[i * 3 + 2] * f);
        hexPath(ctx, p.x, p.y, r);
        ctx.fill();
        var pid = V.fx[i * 4 + 2];
        if (pid > 0 && V.fx[i * 4 + 3] > 0.02) {
          ctx.globalAlpha = Math.min(1, V.fx[i * 4 + 3] * 1.4);
          var pc = rgb(V.patColor[i * 3], V.patColor[i * 3 + 1], V.patColor[i * 3 + 2]);
          ctx.fillStyle = pattern(pid, pc);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        if (V.fx[i * 4] < -0.5) (hlCells || (hlCells = [])).push(i);
      }
      // 07 UX 4.6.4 — 음수 kind: dim(7)=먹 쪽으로 · cand(5)·move(6)=한지 쪽으로 덮기(3D와 같은 값). 같은 값끼리 한 경로로 묶어 한 번에 채움
      if (hlCells) {
        var hg = Object.create(null);
        for (k = 0; k < hlCells.length; k++) {
          i = hlCells[k];
          var hk = -V.fx[i * 4], hcode = Math.floor(hk + 0.001), hamt = Math.round((hk - hcode) * 1000) / 1000;
          if (hamt <= 0.001 || (hcode !== 7 && hcode !== 5 && hcode !== 6)) continue;
          var hkey = (hcode === 7 ? "d" : "p") + hamt;
          (hg[hkey] || (hg[hkey] = [])).push(i);
        }
        for (var gk in hg) {
          ctx.fillStyle = rgbA(gk.charAt(0) === "d" ? theme.bg : theme.tok.paper, +gk.slice(1));
          ctx.beginPath();
          var gl = hg[gk];
          for (k = 0; k < gl.length; k++) {
            var gp = toScreen(cx[gl[k]], cz[gl[k]]);
            for (var gv = 0; gv < 6; gv++) {
              var ga = (Math.PI / 180) * (-90 + 60 * gv);
              if (gv) ctx.lineTo(gp.x + Math.cos(ga) * r, gp.y + Math.sin(ga) * r);
              else ctx.moveTo(gp.x + Math.cos(ga) * r, gp.y + Math.sin(ga) * r);
            }
            ctx.closePath();
          }
          ctx.fill();
        }
      }
      // 칸 테두리: 고을 경계·해안 먹선, 밑그림 칸 경계, 선택·목표 선 — 종류별로 한 번에 긋기
      var paths = { unit: [], sketchU: [], grid: [], k1: [], k2: [], k3: [], k3p: [], cand: [], move: [] };
      for (k = 0; k < vis.length; k++) {
        i = vis[k];
        if (map.cells.unit[i] < 0 && map.cells.terrain[i] !== 6) continue;
        var kind = V.fx[i * 4], st = V.fx[i * 4 + 1];
        var mask = edgeMask[i];
        for (var d = 0; d < 6; d++) {
          var bit = (mask >> d) & 1;
          var e = HM.EDGE[d];
          var seg = [i, e[0], e[1]];
          if (kind < -0.5) {
            if (bit) {
              paths.unit.push(seg);
              var hc = Math.floor(-kind + 0.001);
              if (hc === 5) paths.cand.push(seg);
              else if (hc === 6) paths.move.push(seg);
            }
          } else if (kind > 3.5 && kind < 4.5) {
            if (bit) paths.sketchU.push(seg);
            else paths.grid.push(seg);
          } else if (bit) {
            paths.unit.push(seg);
            if (kind > 0.5 && st > 0.02) paths["k" + Math.round(kind) + (Math.round(kind) === 3 && V.fx[i * 4 + 3] > 0.01 ? "p" : "")].push(seg);
          }
        }
      }
      function strokeSegs(list, color, alpha, width, inset) {
        if (!list.length || alpha <= 0.01) return;
        ctx.strokeStyle = rgbA(color, Math.min(1, alpha));
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.beginPath();
        var rr = r - (inset || 0);
        for (var q = 0; q < list.length; q++) {
          var c0 = list[q][0];
          var pp = toScreen(cx[c0], cz[c0]);
          var a0 = (Math.PI / 180) * (-90 + 60 * list[q][1]), a1 = (Math.PI / 180) * (-90 + 60 * list[q][2]);
          ctx.moveTo(pp.x + Math.cos(a0) * rr, pp.y + Math.sin(a0) * rr);
          ctx.lineTo(pp.x + Math.cos(a1) * rr, pp.y + Math.sin(a1) * rr);
        }
        ctx.stroke();
      }
      var zf = 0.55 + 0.45 * K.clamp(v.zoom / 0.5, 0, 1);
      strokeSegs(paths.grid, ink, theme.inkSketch * theme.sketchGrid * zf, Math.max(0.6, lw * 0.6), 0);
      strokeSegs(paths.unit, ink, theme.unitLine * zf, lw, lw / 2);
      strokeSegs(paths.sketchU, ink, theme.inkSketch * zf, lw * 1.2, lw / 2);
      strokeSegs(paths.k1, ink, 1, lw * 1.5, lw);
      strokeSegs(paths.k2, sel, 1, lw * 1.2, lw * 0.8);
      if (paths.k2.length) strokeSegs(paths.k2, sel, 1, lw * 1.2, lw * 3.2);
      strokeSegs(paths.k3, sel, 1, lw * 2.2, lw * 1.2);
      strokeSegs(paths.k3p, theme.tok.ganju || theme.tok.error || sel, 1, lw * 2.2, lw * 1.2);
      // 국경
      if (styles) drawBorders(vis, s, r);
      // 행동 후보(점선)·이동 가능(실선) 석황 테두리 — 국경 띠 위에
      if (paths.cand.length) { ctx.setLineDash([lw * 2.2, lw * 1.8]); strokeSegs(paths.cand, sel, 1, lw * 1.6, lw); ctx.setLineDash([]); }
      strokeSegs(paths.move, sel, 1, lw * 1.2, lw);
      // 소품(가까울 때만)
      if (s > 9) drawProps(vis, s);
    }
    function drawBorders(vis, s, r) {
      var bw = Math.max(2, s * 0.12);
      for (var k = 0; k < vis.length; k++) {
        var i = vis[k];
        var u = map.cells.unit[i];
        if (u < 0) continue;
        var f = styles[u].border;
        if (!f || styles[u].fog === "hidden") continue;
        var col = TH.color(theme, f);
        if (!col) continue;
        var nb = map.cellNeighbors(i);
        var p = toScreen(cx[i], cz[i]);
        for (var d = 0; d < 6; d++) {
          var n = nb[d];
          var nu = n >= 0 ? map.cells.unit[n] : -1;
          if (nu >= 0 && styles[nu].border === f && styles[nu].fog !== "hidden") continue;
          var e = HM.EDGE[d];
          var rr = r - bw / 2;
          var a0 = (Math.PI / 180) * (-90 + 60 * e[0]), a1 = (Math.PI / 180) * (-90 + 60 * e[1]);
          ctx.beginPath();
          ctx.moveTo(p.x + Math.cos(a0) * rr, p.y + Math.sin(a0) * rr);
          ctx.lineTo(p.x + Math.cos(a1) * rr, p.y + Math.sin(a1) * rr);
          ctx.lineCap = "round";
          var ol = theme.borderOutline ? theme.borderOutline[f] || 0 : f === "hyeonmu" ? 1 : 0; // 바깥선: 1 한지색 · 2 먹색
          if (ol) {
            ctx.strokeStyle = ol === 2 ? "rgba(20,16,12,0.9)" : rgbA(theme.tok.paper);
            ctx.lineWidth = bw + 3;
            ctx.stroke();
          }
          ctx.strokeStyle = rgbA(col);
          ctx.lineWidth = bw;
          ctx.stroke();
        }
      }
    }
    function drawProps(vis, s) {
      var POPH = [0, 1, 2, 3, 4, 6, 8];
      var roofDef = theme.roof;
      for (var k = 0; k < vis.length; k++) {
        var i = vis[k];
        var pv = V.prop[i];
        var t = map.cells.terrain[i];
        var p = toScreen(cx[i], cz[i]);
        if (t === 5 && (pv > 0.3 || !theme.dark)) {
          // 높은 산: 먹선 봉우리 기호
          ctx.strokeStyle = rgbA(pv > 0.3 ? theme.ink : theme.ink, pv > 0.3 ? 0.85 : 0.45);
          ctx.lineWidth = Math.max(1, s * 0.05);
          ctx.beginPath();
          ctx.moveTo(p.x - s * 0.28, p.y + s * 0.18);
          ctx.lineTo(p.x - s * 0.05, p.y - s * 0.22);
          ctx.lineTo(p.x + s * 0.08, p.y - s * 0.02);
          ctx.lineTo(p.x + s * 0.16, p.y - s * 0.12);
          ctx.lineTo(p.x + s * 0.3, p.y + s * 0.18);
          ctx.stroke();
          if (snow) {
            ctx.fillStyle = rgbA(theme.snow);
            ctx.beginPath();
            ctx.moveTo(p.x - s * 0.12, p.y - s * 0.1);
            ctx.lineTo(p.x - s * 0.05, p.y - s * 0.22);
            ctx.lineTo(p.x + s * 0.02, p.y - s * 0.1);
            ctx.fill();
          }
        } else if ((t === 3 || t === 4) && pv > 0.3 && quality !== "lite" && (!V.tree || V.tree[i] > 0.3)) {
          var hs = Math.sin(i * 91.3458 + 17.17) * 47453.5453;
          if (hs - Math.floor(hs) < 0.5) {
            ctx.fillStyle = rgbA(theme.tree[0], pv);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y - s * 0.2);
            ctx.lineTo(p.x + s * 0.12, p.y + s * 0.08);
            ctx.lineTo(p.x - s * 0.12, p.y + s * 0.08);
            ctx.fill();
          }
        }
      }
      // 집(고을 중심 칸)
      for (var u = 0; u < map.units.length; u++) {
        var c = map.units[u].seatCell;
        if (c < 0 || V.prop[c] < 0.3) continue;
        if (cx[c] < 0) continue;
        var n = houseFn ? (houseFn(u) || {}).n || 0 : pop ? POPH[K.clamp(pop[u] | 0, 1, 6)] : 1;
        n = Math.min(3, n);
        var q = toScreen(cx[c], cz[c]);
        if (q.x < -20 || q.y < -20 || q.x > W + 20 || q.y > H + 20) continue;
        var rc = TH.color(theme, styles && styles[u].roof) || (theme.dark && styles && styles[u].border ? TH.color(theme, styles[u].border) : null) || roofDef;
        var off = [[0, 0], [0.17, 0.08], [-0.16, 0.1]];
        for (var j = 0; j < n; j++) {
          var hx = q.x + off[j][0] * s, hy = q.y + off[j][1] * s, hw = s * 0.07;
          ctx.fillStyle = rgbA(theme.wall);
          ctx.fillRect(hx - hw, hy - hw * 0.4, hw * 2, hw * 1.2);
          ctx.fillStyle = rgbA(rc);
          ctx.beginPath();
          ctx.moveTo(hx - hw * 1.25, hy - hw * 0.3);
          ctx.lineTo(hx, hy - hw * 1.2);
          ctx.lineTo(hx + hw * 1.25, hy - hw * 0.3);
          ctx.fill();
        }
      }
    }
    function linePts(l) {
      if (l.xy) return l.xy;
      if (l.pts) return l.pts.map(function (p) { var w = HM.lonlatToWorld(p[0], p[1], map.meta, 1); return [w.x, w.z]; });
      if (l.units) return l.units.map(function (u) { var s = map.units[u].seat; var w = HM.cellToWorld(s[0], s[1], 1); return [w.x, w.z]; });
      return [];
    }
    function drawLines(s) {
      lines.forEach(function (l) {
        var P = linePts(l);
        if (P.length < 2) return;
        var col = TH.color(theme, l.color || "river") || theme.tok.ink;
        ctx.strokeStyle = rgbA(col, l.alpha === undefined ? 0.92 : l.alpha);
        ctx.lineWidth = Math.max(1.5, (l.width || 0.35) * s);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.setLineDash(l.dash ? [0.5 * s, 0.5 * s] : []);
        ctx.beginPath();
        P.forEach(function (p, j) {
          var q = toScreen(p[0], p[1]);
          if (j) ctx.lineTo(q.x, q.y);
          else ctx.moveTo(q.x, q.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      });
    }
    function markerXY(it) {
      var x, z;
      if (it.unitId !== undefined && it.unitId !== null && map.units[it.unitId]) {
        var se = map.units[it.unitId].seat;
        var w = HM.cellToWorld(se[0], se[1], 1);
        x = w.x; z = w.z;
      } else if (it.xy) { x = it.xy[0]; z = it.xy[1]; }
      else if (it.lonlat) { var p = HM.lonlatToWorld(it.lonlat[0], it.lonlat[1], map.meta, 1); x = p.x; z = p.z; }
      else return null;
      var S = { seal: [-0.17, 0.2], flag: [0.24, -0.1], badge: [0.18, 0.2], piece: [0, 0.05] };
      var off = it.offset || S[it.kind] || [0, 0];
      if (it.kind === "piece" && it.slot) off = [[0, 0.05], [0.2, 0.14], [-0.2, 0.14], [0, -0.2]][it.slot % 4];
      return toScreen(x + off[0], z + off[1]);
    }
    var helpers = {
      get theme() { return theme; },
      tok: function (n) { var c = TH.color(theme, n); return c ? rgbA(c) : null; },
      glyph: glyphCanvas,
      seal: sealCanvas,
      hexPath: hexPath,
    };
    function drawMarkers(s) {
      var order = { castle: 0, seal: 1, badge: 2, pin: 3, flag: 4, swords: 5, piece: 6 };
      var list = markers.slice().sort(function (a, b) {
        return (order[a.kind] || 9) - (order[b.kind] || 9);
      });
      list.forEach(function (it) {
        var p = markerXY(it);
        if (!p || p.x < -60 || p.y < -60 || p.x > W + 60 || p.y > H + 60) return;
        var fn = draws[it.kind];
        if (fn) {
          ctx.save();
          try { fn(ctx, { item: it, sx: p.x, sy: p.y }, s, helpers); } finally { ctx.restore(); }
        }
      });
    }

    var detach = CAM.attach(root, {
      ground: function (px, py) { return toWorld(px, py); },
      pan: function (dx, dz) { rig.panBy(dx, dz); },
      zoomAt: function (f, px, py) {
        var b = toWorld(px, py);
        rig.zoomBy(CAM.zoomDelta(f, sMin, sMax));
        var a = toWorld(px, py);
        rig.panBy(b.x - a.x, b.z - a.z);
      },
      rotate: function () {},
      tap: function (px, py) { var c = pickCell(px, py); listeners.pick.forEach(function (cb) { cb(c); }); },
      hover: K.debounce(function (px, py) { var c = px < 0 ? -1 : pickCell(px, py); listeners.hover.forEach(function (cb) { cb(c); }); }, 30),
      key: function (e) {
        if (e.key === "+" || e.key === "=") { rig.zoomBy(0.08); e.preventDefault(); }
        else if (e.key === "-" || e.key === "_") { rig.zoomBy(-0.08); e.preventDefault(); }
      },
    });
    function pickCell(px, py) {
      var w = toWorld(px, py);
      var c = HM.worldToCell(w.x, w.z, 1);
      return map.cellAt(c.col, c.row);
    }

    resize();
    var api = {
      kind: "2d",
      update: function (v, list, f) {
        V = v;
        if (f && f.styles) styles = f.styles;
        touchBase();
        invalidate();
      },
      setMarkers: function (l) { markers = l || []; invalidate(); },
      setLines: function (l) { lines = l || []; invalidate(); },
      setLayerOpts: function (lo) { snow = !!lo.snow; houseFn = lo.houses || null; touchBase(); invalidate(); },
      setPop: function (p) { pop = p; touchBase(); invalidate(); },
      setQuality: function (q) { quality = q; resize(); },
      setTheme: function (t) { theme = t; patCache = Object.create(null); touchBase(); invalidate(); },
      getView: function () { var v = rig.get(); v.scale = scale(); return v; },
      setView: function (v, ms) { return rig.set(v, ms); },
      onPick: function (cb) { listeners.pick.push(cb); },
      onHover: function (cb) { listeners.hover.push(cb); },
      onView: function (cb) { listeners.view.push(cb); },
      project: function (w) { var p = toScreen(w.x, w.z); return { x: p.x, y: p.y, visible: p.x > -40 && p.x < W + 40 && p.y > -40 && p.y < H + 40 }; },
      pickCell: pickCell,
      stats: function () { return { calls: 0, triangles: 0, frames: frames, canvas2d: true }; },
      bench: function (ms) {
        ms = ms || 1500;
        return new Promise(function (res) {
          var t0 = K.now(), n = 0;
          (function loop() {
            draw();
            n++;
            if (K.now() - t0 < ms) requestAnimationFrame(loop);
            else res({ fps: Math.round((n * 1000) / (K.now() - t0)), canvas2d: true });
          })();
        });
      },
      destroy: function () {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (cacheTimer) clearTimeout(cacheTimer);
        cache = null;
        detach();
        offGly();
        if (ro) ro.disconnect();
        else window.removeEventListener("resize", resize);
        if (cv.parentNode) cv.parentNode.removeChild(cv);
      },
    };
    return api;
  }

  /* ---- 기본 표식(2D) ---- */
  draws.seal = function (g, e, s, h) {
    var sz = Math.max(10, s * 0.36);
    g.translate(e.sx, e.sy);
    g.rotate(((((e.item.unitId || 0) * 37) % 11) - 5) * 0.02);
    g.drawImage(h.seal(e.item.unitId || 0), -sz / 2, -sz / 2, sz, sz);
  };
  draws.castle = function (g, e, s, h) {
    g.strokeStyle = rgbA(h.theme.stone);
    g.lineWidth = Math.max(2, s * 0.06);
    h.hexPath(g, e.sx, e.sy, Math.max(7, s * 0.36));
    g.stroke();
    g.strokeStyle = rgbA(h.theme.ink, 0.6);
    g.lineWidth = 1;
    g.stroke();
  };
  draws.flag = function (g, e, s, h) {
    var hgt = Math.max(16, s * 0.7), fw = Math.max(10, s * 0.34), fh = Math.max(7, s * 0.22);
    g.strokeStyle = rgbA(h.theme.ink);
    g.lineWidth = Math.max(1.5, s * 0.03);
    g.beginPath();
    g.moveTo(e.sx, e.sy);
    g.lineTo(e.sx, e.sy - hgt);
    g.stroke();
    g.fillStyle = h.tok(e.item.faction || "neutral") || "#777";
    g.fillRect(e.sx, e.sy - hgt, fw, fh);
    g.strokeStyle = h.theme.dark ? "rgba(234,228,215,0.8)" : "rgba(37,30,24,0.8)";
    g.lineWidth = 1;
    g.strokeRect(e.sx, e.sy - hgt, fw, fh);
  };
  draws.piece = function (g, e, s, h) {
    var it = e.item;
    var r = Math.max(8, s * 0.35 * (it.size || 1));
    var y = e.sy - (it.lift || 0) * s;
    function oct(rad) {
      g.beginPath();
      for (var k = 0; k < 8; k++) {
        var a = (Math.PI / 4) * k + Math.PI / 8;
        g.lineTo(e.sx + Math.cos(a) * rad, y + Math.sin(a) * rad);
      }
      g.closePath();
    }
    oct(r);
    g.fillStyle = h.tok(it.faction || "neutral") || "#777";
    g.fill();
    if (it.faction === "hyeonmu" || h.theme.dark) {
      g.strokeStyle = rgbA(h.theme.tok.paper);
      g.lineWidth = 1.5;
      g.stroke();
    }
    oct(r * 0.78);
    g.fillStyle = rgbA(h.theme.wood);
    g.fill();
    var gs = Math.round(r * 1.4);
    g.drawImage(h.glyph(it.glyph || "infantry", Math.max(16, gs)), e.sx - gs / 2, y - gs / 2, gs, gs);
    var hp = it.hp === undefined ? 10 : it.hp;
    for (var k = 0; k < 10; k++) {
      var a = (k / 10) * Math.PI * 2 - Math.PI / 2;
      g.fillStyle = k < hp ? "rgba(20,16,12,0.95)" : "rgba(20,16,12,0.2)";
      g.beginPath();
      g.arc(e.sx + Math.cos(a) * r * 0.88, y + Math.sin(a) * r * 0.88, Math.max(1.2, r * 0.07), 0, 6.3);
      g.fill();
    }
  };
  draws.pin = function (g, e, s, h) {
    var c = h.tok(e.item.color || "accent") || "#c64026";
    var hh = Math.max(12, s * 0.45);
    g.strokeStyle = c;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(e.sx, e.sy);
    g.lineTo(e.sx, e.sy - hh);
    g.stroke();
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(e.sx, e.sy - hh - 6);
    g.lineTo(e.sx + 4.5, e.sy - hh);
    g.lineTo(e.sx, e.sy - hh + 6);
    g.lineTo(e.sx - 4.5, e.sy - hh);
    g.fill();
  };
  draws.badge = function (g, e, s, h) {
    var r = Math.max(8, s * 0.16);
    g.fillStyle = h.tok(e.item.color || "paper") || "#fff";
    g.beginPath();
    g.arc(e.sx, e.sy, r, 0, 6.3);
    g.fill();
    g.strokeStyle = rgbA(h.theme.ink, 0.8);
    g.lineWidth = 1;
    g.stroke();
    var gs = Math.round(r * 2);
    g.drawImage(h.glyph(e.item.glyph || "dot", Math.max(16, gs)), e.sx - gs / 2, e.sy - gs / 2, gs, gs);
  };
  draws.swords = function (g, e, s, h) {
    var r = Math.max(7, s * 0.2);
    g.strokeStyle = h.tok(e.item.color || "ganju") || "#df6a55";
    g.lineWidth = Math.max(2, s * 0.05);
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(e.sx - r, e.sy - r);
    g.lineTo(e.sx + r, e.sy + r);
    g.moveTo(e.sx + r, e.sy - r);
    g.lineTo(e.sx - r, e.sy + r);
    g.stroke();
  };

  return {
    create: create,
    registerMarker: function (kind, fn) {
      draws[kind] = fn;
    },
  };
});
