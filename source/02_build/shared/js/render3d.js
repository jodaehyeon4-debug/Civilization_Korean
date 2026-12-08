/* render3d.js — three.js r128 장면 구성(규칙 모름). mapview 가 감싸서 쓴다. (01_plan.md C4, DESIGN.md 11장)
 *
 *   var R3 = K.require("render3d")
 *   var r = R3.create(rootEl, map, {quality, theme})     // WebGL 실패 시 throw → mapview 가 2D로
 *   r.update(V, cellList|null, {borders, props, styles})  // V = mapview 셀 상태(color/height/fx/patColor/prop)
 *   r.setMarkers(list)  r.setLines(list)  r.setLayerOpts({snow, houses})  r.setPop(arr)
 *   r.setQuality(q)  r.setTheme(theme)  r.getView()  r.setView(v, ms) → Promise
 *   r.onPick(cb(cell))  r.onHover(cb(cell))  r.onView(cb(view))  r.project({x,y,z}) → {x,y,visible}
 *   r.pickCell(px,py) → cell|-1   r.stats() → {calls, triangles, fps?}   r.bench(ms) → Promise<{fps, calls, triangles}>
 *   r.destroy()
 *
 *   07 UX 렌즈 강조(A2, 앱2): mapview 하이라이트 style.ink 에 음수를 실으면 V.fx kind 가 그대로 음수로 온다.
 *     kind = −(코드 + 양): 5 후보(한지 쪽으로 양만큼 밝힘 + 고을 경계 석황 점선) · 6 이동(밝힘 + 석황 실선) · 7 어둡게(먹 theme.bg 쪽으로 양만큼)
 *     예) MV.highlight(ids, {name:"cand", ink:-5.12}) · {name:"move", ink:-6.12} · {name:"dim", ink:-7.35}. 2D(render2d)도 같은 규격(prompts/ux_notes_wave2.md "A2 하이라이트 규격").
 *
 *   R3.registerMarker(kind, {create(ctx) → state, update(state, entries, ctx), dispose?(state), theme?(state, ctx)})
 *     entries: [{item, x, y, z, alpha, scale}]  (y = 고을 중심 칸 윗면 높이, 움직임·찍힘 연출 반영)
 *     ctx: {THREE, group, theme, tok(name)→THREE.Color, atlas:{seal, glyph, faction}, quality, invalidate()}
 */
K.define("render3d", function (K) {
  "use strict";
  var HM = K.require("hexmath");
  var CAM = K.require("camera");
  var TH = K.require("maptheme");
  var GLY = K.require("mapglyphs");
  var SQ3 = Math.sqrt(3);
  var HEX_R = (1 / SQ3) * 0.965; // 칸 반경(꼭짓점까지) — 칸 사이 가는 틈
  var BEVEL = 0.12; // 윗면 테두리 베벨(반경 비율)
  var BEVEL_DROP = 0.05;
  var GROUND_Y = 0.5;
  var markerDefs = Object.create(null);

  /* ================= 기하 ================= */
  function hexPrismGeometry(bevel) {
    var pos = [], kind = [];
    var rTop = bevel ? HEX_R * (1 - BEVEL) : HEX_R;
    var yB = bevel ? -BEVEL_DROP : 0;
    var c = [], o = [];
    for (var i = 0; i < 6; i++) {
      var a = (Math.PI / 180) * (-90 + 60 * i);
      c.push([Math.cos(a) * rTop, Math.sin(a) * rTop]);
      o.push([Math.cos(a) * HEX_R, Math.sin(a) * HEX_R]);
    }
    function v(x, y, z, k) {
      pos.push(x, y, z);
      kind.push(k);
    }
    // 윗면(부채꼴) — 반시계(위에서 볼 때)로 감아 법선이 위로
    [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 5, 4]].forEach(function (t) {
      v(c[t[0]][0], 0, c[t[0]][1], 0);
      v(c[t[1]][0], 0, c[t[1]][1], 0);
      v(c[t[2]][0], 0, c[t[2]][1], 0);
    });
    var j;
    if (bevel) {
      for (i = 0; i < 6; i++) {
        j = (i + 1) % 6;
        v(c[i][0], 0, c[i][1], 1); v(c[j][0], 0, c[j][1], 1); v(o[j][0], yB, o[j][1], 1);
        v(c[i][0], 0, c[i][1], 1); v(o[j][0], yB, o[j][1], 1); v(o[i][0], yB, o[i][1], 1);
      }
    }
    // 옆면: 위 꼭짓점 kind 2, 아래 꼭짓점 kind 3(셰이더에서 y=0으로)
    for (i = 0; i < 6; i++) {
      j = (i + 1) % 6;
      v(o[i][0], yB, o[i][1], 2); v(o[j][0], yB, o[j][1], 2); v(o[j][0], -1, o[j][1], 3);
      v(o[i][0], yB, o[i][1], 2); v(o[j][0], -1, o[j][1], 3); v(o[i][0], -1, o[i][1], 3);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aKind", new THREE.Float32BufferAttribute(kind, 1));
    g.computeVertexNormals();
    // 감김 방향 검사: 윗면 법선이 아래면 뒤집기
    var n = g.attributes.normal;
    if (n.getY(0) < 0) {
      var p = g.attributes.position.array, k = g.attributes.aKind.array;
      for (var t = 0; t < p.length; t += 9) {
        for (var q = 0; q < 3; q++) {
          var tmp = p[t + 3 + q]; p[t + 3 + q] = p[t + 6 + q]; p[t + 6 + q] = tmp;
        }
        var tk = k[t / 3 + 1]; k[t / 3 + 1] = k[t / 3 + 2]; k[t / 3 + 2] = tk;
      }
      g.computeVertexNormals();
    }
    return g;
  }

  function mergeGeos(list) {
    // list: [{geo, attrs:{name: value(상수)}}] → 하나의 비색인 기하
    var names = {};
    list.forEach(function (e) {
      for (var a in e.attrs || {}) names[a] = 1;
    });
    var pos = [], nor = [], uv = [], extra = {}, nm;
    for (var a in names) extra[a] = [];
    list.forEach(function (e) {
      var g = e.geo.index ? e.geo.toNonIndexed() : e.geo;
      var P = g.attributes.position, Nn = g.attributes.normal, UV = g.attributes.uv;
      for (var i = 0; i < P.count; i++) {
        pos.push(P.getX(i), P.getY(i), P.getZ(i));
        nor.push(Nn.getX(i), Nn.getY(i), Nn.getZ(i));
        if (UV) uv.push(UV.getX(i), UV.getY(i));
        else uv.push(0, 0);
        for (var n2 in names) extra[n2].push(e.attrs && e.attrs[n2] !== undefined ? e.attrs[n2] : 0);
      }
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    for (nm in names) out.setAttribute(nm, new THREE.Float32BufferAttribute(extra[nm], 1));
    return out;
  }

  function treeGeometry() {
    var a = new THREE.ConeGeometry(0.115, 0.2, 6, 1, true);
    a.translate(0, 0.13, 0);
    var b = new THREE.ConeGeometry(0.085, 0.17, 6, 1, true);
    b.translate(0, 0.25, 0);
    var t = new THREE.CylinderGeometry(0.018, 0.022, 0.06, 4, 1, true);
    t.translate(0, 0.03, 0);
    return mergeGeos([{ geo: t, attrs: { aTrunk: 1 } }, { geo: a }, { geo: b }]);
  }

  // 가벼운 모드용 소나무: 네모뿔 두 단(삼각형 8개, 줄기 없음) — 숲의 모양만 남김
  function treeGeometryLite() {
    var a = new THREE.ConeGeometry(0.125, 0.22, 4, 1, true);
    a.translate(0, 0.12, 0);
    var b = new THREE.ConeGeometry(0.09, 0.18, 4, 1, true);
    b.rotateY(Math.PI / 4);
    b.translate(0, 0.25, 0);
    return mergeGeos([{ geo: a, attrs: { aTrunk: 0 } }, { geo: b, attrs: { aTrunk: 0 } }]);
  }

  function peakGeometry(seed) {
    // 다면체 봉우리: 밑 고리(5) → 중간 고리(5) → 꼭짓점
    var rnd = K.require("rng").mulberry32(seed);
    var base = [], mid = [];
    var ax = (rnd() - 0.5) * 0.06, az = (rnd() - 0.5) * 0.06;
    var H = 0.5;
    for (var i = 0; i < 5; i++) {
      var ang = (i / 5) * Math.PI * 2 + rnd() * 0.4;
      var r = 0.27 + rnd() * 0.05;
      base.push([Math.cos(ang) * r, 0, Math.sin(ang) * r]);
      var r2 = 0.12 + rnd() * 0.03;
      mid.push([Math.cos(ang + 0.2) * r2 + ax * 0.5, 0.26 + rnd() * 0.05, Math.sin(ang + 0.2) * r2 + az * 0.5]);
    }
    var apex = [ax, H, az];
    var pos = [], top = [];
    function tri(p, q, s, t) {
      pos.push(p[0], p[1], p[2], q[0], q[1], q[2], s[0], s[1], s[2]);
      top.push(t, t, t);
    }
    for (i = 0; i < 5; i++) {
      var j = (i + 1) % 5;
      tri(base[i], mid[j], base[j], 0);
      tri(base[i], mid[i], mid[j], 0);
      tri(mid[i], apex, mid[j], 1);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aTop", new THREE.Float32BufferAttribute(top, 1));
    g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0 && g.attributes.normal.getY(6) < 0) {
      // 감김 반대면 뒤집기
      var p = g.attributes.position.array;
      for (var t2 = 0; t2 < p.length; t2 += 9)
        for (var q2 = 0; q2 < 3; q2++) {
          var tmp = p[t2 + 3 + q2]; p[t2 + 3 + q2] = p[t2 + 6 + q2]; p[t2 + 6 + q2] = tmp;
        }
      g.computeVertexNormals();
    }
    return g;
  }

  function houseGeometry() {
    var w = new THREE.BoxGeometry(0.15, 0.09, 0.11);
    w.translate(0, 0.045, 0);
    // 맞배지붕: 삼각 기둥
    var shape = new THREE.Shape();
    shape.moveTo(-0.072, 0);
    shape.lineTo(0.072, 0);
    shape.lineTo(0, 0.065);
    shape.lineTo(-0.072, 0);
    var r = new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: false });
    r.translate(0, 0.09, -0.09);
    r.rotateY(Math.PI / 2);
    return mergeGeos([{ geo: w, attrs: { aRoof: 0 } }, { geo: r, attrs: { aRoof: 1 } }]);
  }

  function castleGeometry() {
    var parts = [];
    var R = 0.36;
    for (var i = 0; i < 6; i++) {
      var a0 = (Math.PI / 180) * (-90 + 60 * i), a1 = (Math.PI / 180) * (-90 + 60 * (i + 1));
      var x0 = Math.cos(a0) * R, z0 = Math.sin(a0) * R, x1 = Math.cos(a1) * R, z1 = Math.sin(a1) * R;
      var len = Math.hypot(x1 - x0, z1 - z0);
      var wall = new THREE.BoxGeometry(len * 0.82, 0.08, 0.04);
      wall.rotateY(-Math.atan2(z1 - z0, x1 - x0));
      wall.translate((x0 + x1) / 2, 0.04, (z0 + z1) / 2);
      parts.push({ geo: wall });
      var tw = new THREE.CylinderGeometry(0.045, 0.05, 0.12, 6);
      tw.translate(x0, 0.06, z0);
      parts.push({ geo: tw });
    }
    return mergeGeos(parts);
  }

  /* ================= 셰이더 덧대기 ================= */
  var CELL_VERT_HEAD = [
    "attribute float aH;", "attribute float aKind;", "attribute vec4 aFx;", "attribute vec3 aPatCol;", "attribute float aEdge;", "varying float vEdge;", "attribute vec4 aBorder;", "attribute vec3 aBCol;", "varying vec4 vBorder;", "varying vec3 vBCol;",
    "uniform float uSideDark;", "uniform vec3 uSideBottom;", "uniform float uSideFade;", "uniform float uBevel;",
    "varying vec4 vFx;", "varying vec3 vPatCol;", "varying vec2 vLocal;", "varying vec2 vWorld;", "varying float vTop;",
  ].join("\n");

  function patchCellShader(sh, uniforms, depthOnly) {
    for (var k in uniforms) sh.uniforms[k] = uniforms[k];
    var head = depthOnly ? "attribute float aH;\nattribute float aKind;\n" : CELL_VERT_HEAD + "\n";
    sh.vertexShader = head + sh.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n if (aKind > 2.5) transformed.y = 0.0; else transformed.y += aH;\n" +
        (depthOnly ? "" : " vLocal = position.xz; vTop = aKind < 0.5 ? 1.0 : (aKind < 1.5 ? 0.5 : 0.0); vFx = aFx; vPatCol = aPatCol; vEdge = aEdge; vBorder = aBorder; vBCol = aBCol;\n vWorld = (instanceMatrix * vec4(transformed, 1.0)).xz;\n")
    );
    if (depthOnly) return;
    sh.vertexShader = sh.vertexShader.replace(
      "#include <color_vertex>",
      "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n vec3 topC = instanceColor.rgb;\n if (aKind > 2.5) vColor.rgb = mix(topC * uSideDark, uSideBottom, uSideFade);\n else if (aKind > 1.5) vColor.rgb = topC * uSideDark;\n else if (aKind > 0.5) vColor.rgb = topC + vec3(uBevel);\n#endif\n"
    );
    sh.fragmentShader = [
      "uniform vec3 uInk;", "uniform vec3 uSel;", "uniform float uRin;", "uniform float uInkOn;", "uniform float uUnitLine;", "uniform float uSketchGrid;", "uniform float uSketchBevel;", "uniform float uLineW;", "uniform float uBorderPat;", "uniform float uBorderW;", "uniform vec3 uPaper;", "uniform vec3 uDim;", "varying vec4 vBorder;", "varying vec3 vBCol;", "varying float vEdge;",
      "varying vec4 vFx;", "varying vec3 vPatCol;", "varying vec2 vLocal;", "varying vec2 vWorld;", "varying float vTop;",
      "float hexD(vec2 p){ p = abs(p); return max(p.x, p.x*0.5 + p.y*0.8660254); }",
      "float band(float v, float w){ float f = abs(fract(v)-0.5); float aa = max(fwidth(v), 0.0001); return 1.0 - smoothstep(w-aa, w+aa, f); }",
      "float hexGrid(vec2 p){ vec2 s = vec2(1.0, 1.7320508); vec4 hc = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;",
      "  vec4 h = vec4(p - hc.xy*s, p - (hc.zw + 0.5)*s); vec2 q = dot(h.xy,h.xy) < dot(h.zw,h.zw) ? h.xy : h.zw;",
      "  q = abs(q); float d = max(dot(q, s*0.5), q.x); float aa = fwidth(p.x); return 1.0 - smoothstep(0.42-aa, 0.42+aa, d); }",
      "float patCov(float id, vec2 w, vec2 l){",
      "  if (id < 0.5) return 0.0;",
      "  if (id < 1.5) return band(w.y*2.2 + 0.16*sin(w.x*4.5), 0.07);",
      "  if (id < 2.5) return band((w.x + w.y)*3.2, 0.15);",
      "  if (id < 3.5) return hexGrid(w*3.5);",
      "  if (id < 4.5) return band((w.x - w.y)*2.0, 0.22);",
      "  if (id < 5.5) return band(w.y*3.0 + abs(fract(w.x*3.0)-0.5)*1.2, 0.09);",
      "  if (id < 6.5) { vec2 f = fract(w*4.0)-0.5; float aa = fwidth(w.x)*4.0; return 1.0 - smoothstep(0.15-aa, 0.15+aa, length(f)); }",
      "  if (id < 7.5) { float y = l.y + 0.05*sin(l.x*15.0 + w.y); float aa = fwidth(y); return 1.0 - smoothstep(0.018-aa, 0.018+aa, abs(y - 0.04)); }",
      "  return max(band((w.x + w.y)*3.0, 0.1), band((w.x - w.y)*3.0, 0.1));",
      "}",
    ].join("\n") + "\n" + sh.fragmentShader.replace(
      "#include <color_fragment>",
      [
        "#include <color_fragment>",
        "float hk = -vFx.x, hc = 0.0, ha = 0.0;",
        "if (hk > 0.5) { hc = floor(hk + 0.001); ha = hk - hc; }",
        "if (vTop > 0.25) {",
        "  float cov = patCov(vFx.z, vWorld, vLocal) * vFx.w * (vTop > 0.75 ? 1.0 : 0.6);",
        "  cov = 1.0 - pow(1.0 - clamp(cov, 0.0, 1.0), 2.2);",
        "  diffuseColor.rgb = mix(diffuseColor.rgb, vPatCol, cov);",
        "  float e = uRin - hexD(vLocal);",
        "  float aa = max(fwidth(e), 0.0012);",
        "  float lwU = max(uLineW, aa * 1.5);",
        "  float lwG = max(0.02, aa * 1.2);",
        "  float nearU = vTop > 0.75 ? 1.0 - smoothstep(lwU - aa, lwU + aa, e) : 1.0;",
        "  float nearG = vTop > 0.75 ? 1.0 - smoothstep(lwG - aa, lwG + aa, e) : 0.5;",
        "  float near = vTop > 0.75 ? 1.0 - smoothstep(0.03 - aa, 0.03 + aa, e) : 1.0;",
        "  float ang = atan(vLocal.y, vLocal.x);",
        "  float sec = mod(floor((ang + 0.5236) / 1.0472) + 6.0, 6.0);",
        "  float dir = sec < 0.5 ? 0.0 : (sec < 1.5 ? 4.0 : (sec < 2.5 ? 5.0 : (sec < 3.5 ? 1.0 : (sec < 4.5 ? 3.0 : 2.0))));",
        "  float bit = mod(floor(vEdge / pow(2.0, dir) + 0.001), 2.0);",
        "  float sk = vFx.x > 3.5 && vFx.x < 4.5 ? vFx.y : 0.0;",
        "  float bevK = vTop > 0.75 ? 1.0 : mix(1.0, uSketchBevel, step(0.001, sk));",
        "  float ink = max(bit * nearU * max(uUnitLine, sk) * bevK, nearG * sk * uSketchGrid * bevK) * uInkOn;",
        "  vec3 ic = uInk;",
        "  if (vFx.x > 0.5 && vFx.x < 3.5) {",
        "    float k = 0.0;",
        "    if (vFx.x < 1.5) { k = near * bit; }",
        "    else if (vFx.x < 2.5) { ic = uSel; k = bit * (vTop > 0.75 ? max(1.0 - smoothstep(0.03-aa, 0.03+aa, e), smoothstep(0.065-aa, 0.065+aa, e) * (1.0 - smoothstep(0.095-aa, 0.095+aa, e))) : 1.0); }",
        "    else { ic = uSel; k = bit * (vTop > 0.75 ? 1.0 - smoothstep(0.05-aa, 0.05+aa, e) : 1.0); }",
        "    if (vFx.x > 2.5 && vFx.x < 3.5 && vPatCol.r + vPatCol.g + vPatCol.b < 2.9 && vFx.w > 0.01) ic = vPatCol;",
        "    ink = max(ink, k * vFx.y);",
        "  }",
        "  ink = 1.0 - pow(1.0 - clamp(ink, 0.0, 1.0), 2.2);",
        "  diffuseColor.rgb = mix(diffuseColor.rgb, ic, ink);",
        "  if (vBorder.x > 0.5) {",
        "    float bm = mod(floor(vBorder.x / pow(2.0, dir) + 0.001), 2.0);",
        "    if (bm > 0.5) {",
        "      float bw = max(uBorderW, aa * 3.5);",
        "      float inB = vTop > 0.75 ? 1.0 - smoothstep(bw - aa, bw + aa, e) : 1.0;",
        "      vec3 bc = vBCol;",
        "      if (uBorderPat > 0.5) { float pc = patCov(vBorder.y, vWorld * 1.7, vLocal); float lum = dot(bc, vec3(0.2126, 0.7152, 0.0722)); bc = mix(bc, lum < 0.12 ? bc + vec3(0.16) : bc * 0.6, pc * 0.65); }",
        "      if (vBorder.z > 0.5) { float ow = max(0.022, aa * 1.3); float ol = vTop > 0.75 ? 1.0 - smoothstep(ow - aa, ow + aa, e) : 1.0; bc = mix(bc, vBorder.z > 1.5 ? vec3(0.02, 0.017, 0.014) : uPaper, ol); }",
        "      diffuseColor.rgb = mix(diffuseColor.rgb, bc, inB);",
        "    }",
        "  }",
        // 07 UX 렌즈 강조(A2): 음수 kind = −(코드 + 양) · 5 후보(한지 밝힘 + 석황 점선) · 6 이동(밝힘 + 석황 실선) · 7 어둡게(먹)
        "  if (hc > 4.5 && hc < 6.5) {",
        "    diffuseColor.rgb = mix(diffuseColor.rgb, uPaper, ha);",
        "    float rw = hc < 5.5 ? 0.055 : 0.035;",
        "    float rk = bit * (vTop > 0.75 ? 1.0 - smoothstep(rw - aa, rw + aa, e) : 1.0);",
        "    if (hc < 5.5) { float sc = sec * 1.0472; float tq = (-sin(sc) * vLocal.x + cos(sc) * vLocal.y) * 8.0; float wq = max(fwidth(tq), 0.001); rk *= 1.0 - smoothstep(0.27 - wq, 0.27 + wq, abs(fract(tq) - 0.5)); }",
        "    diffuseColor.rgb = mix(diffuseColor.rgb, uSel, rk);",
        "  } else if (hc > 6.5) diffuseColor.rgb = mix(diffuseColor.rgb, uDim, ha);",
        "} else if (hc > 6.5) diffuseColor.rgb = mix(diffuseColor.rgb, uDim, ha);",
        "else if (hc > 4.5) diffuseColor.rgb = mix(diffuseColor.rgb, uPaper, ha);",
      ].join("\n")
    );
  }

  /* ================= 텍스처 아틀라스 ================= */
  function canvas(w, h) {
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  function texOf(c, repeat) {
    var t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    if (repeat) {
      t.wrapS = THREE.RepeatWrapping;
    }
    return t;
  }

  /* ================= 본체 ================= */
  function create(root, map, o) {
    if (typeof THREE === "undefined") throw new Error("THREE 없음");
    var theme = o.theme;
    var quality = o.quality || "full";
    var N = map.n;
    var listeners = { pick: [], hover: [], view: [] };
    var renderer = null, canvasEl = null;
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(35, 1, 0.5, 2000);
    var W = 1, H = 1;
    var needs = true, rafId = 0, destroyed = false;
    var lastV = null;
    var frameCount = 0;
    var tok = function (n) {
      var c = TH.color(theme, n);
      return c ? new THREE.Color(c[0], c[1], c[2]) : new THREE.Color(1, 0, 1);
    };
    var col3 = function (a) {
      return new THREE.Color(a[0], a[1], a[2]);
    };

    // 셀 월드 좌표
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
    var center = { x: (bx0 + bx1) / 2, z: (bz0 + bz1) / 2 };

    function makeRenderer() {
      var full = quality !== "lite";
      var r;
      try {
        r = new THREE.WebGLRenderer({ antialias: full, alpha: false, powerPreference: full ? "default" : "low-power", preserveDrawingBuffer: false });
      } catch (e) {
        throw new Error("WebGL 만들기 실패: " + (e && e.message));
      }
      if (!r.getContext()) throw new Error("WebGL 컨텍스트 없음");
      r.outputEncoding = THREE.sRGBEncoding;
      r.setPixelRatio(full ? Math.min(window.devicePixelRatio || 1, 2) : 1);
      r.shadowMap.enabled = full;
      r.shadowMap.type = THREE.PCFShadowMap;
      r.shadowMap.autoUpdate = false;
      r.info.autoReset = true;
      r.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;";
      r.domElement.addEventListener("webglcontextlost", function (ev) {
        ev.preventDefault();
        // 우리가 일부러 버린 컨텍스트(품질 바꾸기·destroy)는 알리지 않음
        if (destroyed || r.__retired) return;
        K.bus.emit("map:contextlost", {});
      });
      root.insertBefore(r.domElement, root.firstChild);
      return r;
    }
    renderer = makeRenderer();
    canvasEl = renderer.domElement;

    /* ---- 빛 ---- */
    var hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 0.5);
    var sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.02;
    scene.add(hemi, sun, sun.target);
    var SUN_DIR = new THREE.Vector3(-0.62, 0.95, -0.5).normalize();

    /* ---- 칸 ---- */
    var cellU = {
      uSideDark: { value: 0.7 }, uSideBottom: { value: new THREE.Color() }, uSideFade: { value: 0.5 }, uBevel: { value: 0.04 },
      uInk: { value: new THREE.Color() }, uSel: { value: new THREE.Color() }, uRin: { value: 0 }, uInkOn: { value: 1 },
      uUnitLine: { value: 0.3 }, uSketchGrid: { value: 0.2 }, uSketchBevel: { value: 1 }, uLineW: { value: 0.03 }, uBorderPat: { value: 1 }, uBorderW: { value: 0.1 }, uPaper: { value: new THREE.Color() },
      uDim: { value: new THREE.Color() },   // 07 UX 렌즈 "어둡게"(먹) — theme.bg
    };
    var cellMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    cellMat.extensions = { derivatives: true };
    cellMat.onBeforeCompile = function (sh) {
      patchCellShader(sh, cellU, false);
    };
    var cellDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    cellDepth.onBeforeCompile = function (sh) {
      patchCellShader(sh, {}, true);
    };
    var aH = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
    var aFx = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    var aPat = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    var iCol = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    [aH, aFx, aPat, iCol].forEach(function (a) { a.setUsage(THREE.DynamicDrawUsage); });
    // 칸 변마다 "고을 경계·해안" 표시(6비트) — 먹선 윤곽용
    var edgeArr = new Float32Array(N);
    for (i = 0; i < N; i++) {
      var uu = map.cells.unit[i];
      if (uu < 0) continue;
      var nbs = map.cellNeighbors(i), mask = 0;
      for (var d = 0; d < 6; d++) {
        var nn = nbs[d];
        if (nn < 0 || map.cells.unit[nn] !== uu) mask += 1 << d;
      }
      edgeArr[i] = mask;
    }
    var aEdge = new THREE.InstancedBufferAttribute(edgeArr, 1);
    var aBorder = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    var aBCol = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    aBorder.setUsage(THREE.DynamicDrawUsage);
    aBCol.setUsage(THREE.DynamicDrawUsage);
    var cellMesh = null;
    function buildCells() {
      if (cellMesh) {
        scene.remove(cellMesh);
        cellMesh.geometry.dispose();
      }
      var bevel = quality !== "lite";
      var g = hexPrismGeometry(bevel);
      g.setAttribute("aH", aH);
      g.setAttribute("aFx", aFx);
      g.setAttribute("aPatCol", aPat);
      g.setAttribute("aEdge", aEdge);
      g.setAttribute("aBorder", aBorder);
      g.setAttribute("aBCol", aBCol);
      cellU.uBorderPat.value = bevel ? 1 : 0;
      cellU.uRin.value = (bevel ? HEX_R * (1 - BEVEL) : HEX_R) * (SQ3 / 2);
      cellU.uLineW.value = bevel ? 0.025 : 0.055;
      var m = new THREE.InstancedMesh(g, cellMat, N);
      m.instanceColor = iCol;
      var mat = new THREE.Matrix4();
      for (var k = 0; k < N; k++) {
        mat.makeTranslation(cx[k], 0, cz[k]);
        m.setMatrixAt(k, mat);
      }
      m.instanceMatrix.needsUpdate = true;
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      m.customDepthMaterial = cellDepth;
      cellMesh = m;
      scene.add(m);
    }
    buildCells();

    /* ---- 소품: 나무·봉우리·집 ---- */
    var propState = { V: null, pop: null, houseFn: null };
    var tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    function hash(n) {
      var x = Math.sin(n * 91.3458 + 17.17) * 47453.5453;
      return x - Math.floor(x);
    }

    // 나무 배치(한 번)
    var trees = []; // {cell, dx, dz, s, rot}
    var housesCells = null;
    function planTrees(houseSet) {
      trees = [];
      var TP = theme.props && theme.props.tree;
      for (var c = 0; c < N; c++) {
        var t = map.cells.terrain[c];
        if (t < 2 || t > 5 || (houseSet && houseSet.has(c))) continue;
        var r = hash(c);
        var n = 0;
        if (TP) {
          // 테마가 밀도를 정한 경우(앱1): 산·언덕은 빽빽한 솔숲, 평야는 드문드문 마을 숲
          var ti = t - 2;
          if (r < TP.prob[ti]) n = TP.min[ti] + Math.floor(hash(c + 7) * (TP.max[ti] - TP.min[ti] + 1));
          var liteT = quality === "lite" ? TP.lite : null;
          if (quality === "lite" && !liteT) n = 0;
          if (liteT) n = Math.min(n, liteT.max[ti]);
          var a0 = hash(c * 3) * Math.PI * 2;
          for (var q = 0; q < n; q++) {
            // 칸 안에 고르게 흩되(각도 등분 + 흔들림) 가운데 한 그루는 크게
            var ang = a0 + (q / n) * Math.PI * 2 + (hash(c * 5 + q) - 0.5) * 0.9;
            var dd = n === 1 ? hash(c + q * 13) * 0.14 : q === 0 && n >= 3 ? hash(c + 31) * 0.06 : TP.spread * (0.62 + hash(c + q * 5) * 0.38);
            if (t === 5) dd = 0.3 + hash(c + q * 5) * 0.06; // 높은 산: 봉우리 발치에
            var sz = TP.scale[0] + hash(c + q * 17) * TP.scale[1];
            if (q === 0 && n >= 3) sz *= 1.12;
            if (t === 5) sz *= 0.78;
            if (liteT) sz *= liteT.scale;
            trees.push({ cell: c, dx: Math.cos(ang) * dd, dz: Math.sin(ang) * dd, s: sz, rot: hash(c + q) * 6.28, v: hash(c * 7 + q) < 0.55 ? 0 : 1 });
          }
          continue;
        }
        if (t === 4) n = r < 0.62 ? 2 + Math.floor(hash(c + 7) * 3) : 0;
        else if (t === 3) n = r < 0.5 ? 1 + Math.floor(hash(c + 7) * 3) : 0;
        else if (t === 2) n = r < 0.1 ? 1 : 0;
        else if (t === 5) n = r < 0.3 ? 1 : 0;
        for (var k = 0; k < n; k++) {
          var a = hash(c * 3 + k) * Math.PI * 2, d = n === 1 ? hash(c + k * 13) * 0.12 : 0.12 + hash(c + k * 5) * 0.14;
          trees.push({ cell: c, dx: Math.cos(a) * d, dz: Math.sin(a) * d, s: 1.0 + hash(c + k * 17) * 0.55, rot: hash(c + k) * 6.28, v: hash(c * 7 + k) < 0.5 ? 0 : 1 });
        }
      }
    }
    var treeMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    var treeU = { uTrunk: { value: new THREE.Color() } };
    treeMat.onBeforeCompile = function (sh) {
      sh.uniforms.uTrunk = treeU.uTrunk;
      sh.vertexShader = "attribute float aTrunk;\nuniform vec3 uTrunk;\n" + sh.vertexShader.replace("#include <color_vertex>", "#include <color_vertex>\n if (aTrunk > 0.5) vColor.rgb = uTrunk;\n");
    };
    var treeMesh = null;
    function buildTrees() {
      if (treeMesh) {
        scene.remove(treeMesh);
        treeMesh.geometry.dispose();
        treeMesh.dispose && treeMesh.dispose();
      }
      var liteTrees = quality === "lite" && theme.props && theme.props.tree && theme.props.tree.lite;
      treeMesh = new THREE.InstancedMesh(liteTrees ? treeGeometryLite() : treeGeometry(), treeMat, Math.max(1, trees.length));
      treeMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, trees.length) * 3), 3);
      treeMesh.castShadow = true;
      treeMesh.receiveShadow = false;
      treeMesh.frustumCulled = false;
      treeMesh.visible = quality !== "lite" || !!liteTrees;
      treeMesh.count = trees.length;
      scene.add(treeMesh);
    }

    var peaks = [];
    function planPeaks() {
      peaks = [];
      for (var c = 0; c < N; c++) {
        if (map.cells.terrain[c] !== 5) continue;
        var e = map.cells.elev[c];
        var s = (0.75 + Math.min(1, (e - 105) / 80) * 0.6) * ((theme.props && theme.props.peak && theme.props.peak.scale) || 1);
        peaks.push({ cell: c, dx: (hash(c) - 0.5) * 0.1, dz: (hash(c + 3) - 0.5) * 0.1, s: s, rot: hash(c + 9) * 6.28 });
        if (hash(c + 21) < 0.55) peaks.push({ cell: c, dx: 0.2 * (hash(c + 5) < 0.5 ? -1 : 1), dz: 0.12, s: s * 0.55, rot: hash(c + 11) * 6.28 });
      }
    }
    var peakU = { uPeakTop: { value: 0.1 }, uSnow: { value: 0 }, uSnowCol: { value: new THREE.Color() } };
    var peakMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    peakMat.onBeforeCompile = function (sh) {
      for (var k in peakU) sh.uniforms[k] = peakU[k];
      sh.vertexShader = "attribute float aTop;\nuniform float uPeakTop;\nuniform float uSnow;\nuniform vec3 uSnowCol;\n" +
        sh.vertexShader.replace("#include <color_vertex>", "#include <color_vertex>\n if (aTop > 0.5) vColor.rgb = mix(vColor.rgb + vec3(uPeakTop), uSnowCol, uSnow);\n");
    };
    var peakMesh = null;
    function buildPeaks() {
      if (peakMesh) {
        scene.remove(peakMesh);
        peakMesh.geometry.dispose();
      }
      peakMesh = new THREE.InstancedMesh(peakGeometry(7), peakMat, Math.max(1, peaks.length));
      peakMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, peaks.length) * 3), 3);
      peakMesh.castShadow = true;
      peakMesh.frustumCulled = false;
      scene.add(peakMesh);
    }

    var houses = []; // {cell, unit, dx, dz, rot, s}
    var houseU = { uWall: { value: new THREE.Color() } };
    var houseMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    houseMat.onBeforeCompile = function (sh) {
      sh.uniforms.uWall = houseU.uWall;
      sh.vertexShader = "attribute float aRoof;\nuniform vec3 uWall;\n" + sh.vertexShader.replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n vColor.rgb = mix(uWall, instanceColor.rgb, aRoof);\n#endif\n");
    };
    var houseMesh = null;
    var unitRoof = null; // 고을별 지붕 색
    var POPH = [0, 1, 2, 3, 4, 6, 8];
    var SLOT = [[0.02, -0.06], [0.2, 0.08], [-0.18, 0.04], [0.05, -0.24], [-0.17, -0.2], [0.22, -0.14]];
    function planHouses() {
      houses = [];
      var lite = quality === "lite";
      var set = new Set();
      var HP = (theme.props && theme.props.house) || null;
      var popN = HP && HP.count ? HP.count : POPH;
      var slots = HP && HP.slots ? HP.slots : SLOT;
      var perSeat = HP && HP.perSeat ? HP.perSeat : 3, perCell = HP && HP.perCell ? HP.perCell : 2, nCells = HP && HP.cells ? HP.cells : 4;
      var baseScl = HP && HP.scale ? HP.scale : 1;
      for (var u = 0; u < map.units.length; u++) {
        var n = 1, scl = 1;
        if (propState.houseFn) {
          var r = propState.houseFn(u) || {};
          n = r.n === undefined ? 1 : r.n;
          scl = r.scale || 1;
          if (HP && scl > 1) scl = 1 + (scl - 1) * 0.5; // 이미 큰 집 모형이라 레이어 배율은 절반만
        } else if (propState.pop) n = popN[K.clamp(propState.pop[u] | 0, 1, 6)];
        scl *= baseScl;
        if (lite) n = Math.min(n, 3);
        var seat = map.units[u].seatCell;
        if (seat < 0 || n <= 0) continue;
        var cells = [seat];
        if (!lite && n > perSeat) {
          var s = map.units[u].seat;
          var others = Array.prototype.slice.call(map.unitCells[u]).filter(function (c) {
            return c !== seat;
          });
          others.sort(function (a, b) {
            return HM.distance(map.cells.col[a], map.cells.row[a], s[0], s[1]) - HM.distance(map.cells.col[b], map.cells.row[b], s[0], s[1]) || a - b;
          });
          cells = cells.concat(others.slice(0, nCells));
        }
        var left = n;
        for (var ci = 0; ci < cells.length && left > 0; ci++) {
          var c = cells[ci];
          var take = ci === 0 ? Math.min(perSeat, left) : Math.min(perCell, left);
          for (var k = 0; k < take; k++) {
            var sl = slots[(k + (ci === 0 ? 0 : 1)) % slots.length];
            houses.push({ cell: c, unit: u, dx: sl[0] + (hash(c + k) - 0.5) * 0.04, dz: sl[1] + (hash(c + k + 9) - 0.5) * 0.04, rot: (hash(c * 5 + k) - 0.5) * (HP ? 0.5 : 0.9), s: scl * (ci === 0 && k === 0 ? 1.15 : 0.9), alt: hash(c * 11 + k * 3) < 0.42 });
          }
          set.add(c);
          left -= take;
        }
      }
      housesCells = set;
    }
    function buildHouses() {
      if (houseMesh) {
        scene.remove(houseMesh);
        houseMesh.geometry.dispose();
      }
      houseMesh = new THREE.InstancedMesh(houseGeometry(), houseMat, Math.max(1, houses.length));
      houseMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, houses.length) * 3), 3);
      houseMesh.castShadow = true;
      houseMesh.frustumCulled = false;
      scene.add(houseMesh);
    }

    function layoutProps(cellSet) {
      var V = propState.V;
      if (!V) return;
      var i, e, c, vis, h;
      var tc = theme.tree;
      var washTo = theme.seenWashTo || theme.sketch;
      for (i = 0; i < trees.length; i++) {
        e = trees[i];
        c = e.cell;
        if (cellSet && !cellSet.has(c)) continue;
        vis = V.prop[c];
        h = V.height[c];
        tmpP.set(cx[c] + e.dx, h, cz[c] + e.dz);
        tmpQ.setFromAxisAngle(UP, e.rot);
        var s = e.s * vis * (V.tree ? V.tree[c] : 1);
        tmpS.set(s, s, s);
        tmpM.compose(tmpP, tmpQ, tmpS);
        treeMesh.setMatrixAt(i, tmpM);
        var tcol = tc[e.v];
        var tw = V.wash ? V.wash[c] * 0.6 : 0;
        if (tw) treeMesh.instanceColor.setXYZ(i, tcol[0] + (washTo[0] - tcol[0]) * tw, tcol[1] + (washTo[1] - tcol[1]) * tw, tcol[2] + (washTo[2] - tcol[2]) * tw);
        else treeMesh.instanceColor.setXYZ(i, tcol[0], tcol[1], tcol[2]);
      }
      treeMesh.instanceMatrix.needsUpdate = true;
      treeMesh.instanceColor.needsUpdate = true;
      var pk = theme.peak, sk = theme.sketch;
      for (i = 0; i < peaks.length; i++) {
        e = peaks[i];
        c = e.cell;
        if (cellSet && !cellSet.has(c)) continue;
        var pv = V.prop[c];
        h = V.height[c];
        // 앱1: 안개 칸에서도 봉우리는 한지색 기호로 남김(밑그림)
        var keep = !theme.dark ? 0.55 : 0;
        var sc = e.s * (keep + (1 - keep) * pv);
        tmpP.set(cx[c] + e.dx, h - 0.02, cz[c] + e.dz);
        tmpQ.setFromAxisAngle(UP, e.rot);
        tmpS.set(sc, sc * (0.6 + 0.4 * pv), sc);
        tmpM.compose(tmpP, tmpQ, tmpS);
        peakMesh.setMatrixAt(i, tmpM);
        var mixT = theme.dark ? 1 : pv;
        if (V.wash && V.wash[c]) mixT *= 1 - V.wash[c] * 0.7;
        peakMesh.instanceColor.setXYZ(i, sk[0] + (pk[0] - sk[0]) * mixT, sk[1] + (pk[1] - sk[1]) * mixT, sk[2] + (pk[2] - sk[2]) * mixT);
      }
      peakMesh.instanceMatrix.needsUpdate = true;
      peakMesh.instanceColor.needsUpdate = true;
      for (i = 0; i < houses.length; i++) {
        e = houses[i];
        c = e.cell;
        if (cellSet && !cellSet.has(c)) continue;
        vis = V.prop[c];
        h = V.height[c];
        tmpP.set(cx[c] + e.dx, h, cz[c] + e.dz);
        tmpQ.setFromAxisAngle(UP, e.rot);
        var hs = e.s * vis;
        tmpS.set(hs, hs, hs);
        tmpM.compose(tmpP, tmpQ, tmpS);
        houseMesh.setMatrixAt(i, tmpM);
        var rc = unitRoof ? unitRoof[e.unit] : theme.roof;
        if (e.alt && theme.roofAlt && rc === theme.roof) rc = theme.roofAlt; // 앱1: 기와집 사이 초가집(고을 지붕색을 따로 정하지 않았을 때만)
        var hw = V.wash ? V.wash[c] * 0.8 : 0;
        if (hw) houseMesh.instanceColor.setXYZ(i, rc[0] + (washTo[0] - rc[0]) * hw, rc[1] + (washTo[1] - rc[1]) * hw, rc[2] + (washTo[2] - rc[2]) * hw);
        else houseMesh.instanceColor.setXYZ(i, rc[0], rc[1], rc[2]);
      }
      houseMesh.instanceMatrix.needsUpdate = true;
      houseMesh.instanceColor.needsUpdate = true;
    }

    function rebuildProps() {
      planHouses();
      planTrees(housesCells);
      planPeaks();
      buildTrees();
      buildPeaks();
      buildHouses();
      layoutProps(null);
    }

    /* ---- 아틀라스 ---- */
    var atlas = {};
    // 세력 무늬 띠(국경 리본·깃발·장기알 옆): 가로 128 × 세로 32 한 줄씩, 5줄(4세력 + 중립)
    var FACTIONS = ["hyeonmu", "cheongryong", "baekho", "jujak", "neutral"];
    function drawFactionAtlas() {
      var c = atlas.factionCanvas || (atlas.factionCanvas = canvas(128, 32 * 6));
      var g0 = c.getContext("2d");
      g0.fillStyle = "#ffffff";
      g0.fillRect(0, 160, 128, 32);
      var g = c.getContext("2d");
      FACTIONS.forEach(function (f, row) {
        var y0 = row * 32;
        var base = TH.color(theme, f) || theme.roof;
        var hexc = TH.hex(base);
        g.fillStyle = hexc;
        g.fillRect(0, y0, 128, 32);
        var L = 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2];
        g.strokeStyle = L > 0.35 ? "rgba(30,24,20,0.45)" : "rgba(240,234,222,0.55)";
        g.fillStyle = g.strokeStyle;
        g.lineWidth = 2;
        g.save();
        g.beginPath();
        g.rect(0, y0, 128, 32);
        g.clip();
        var x, y;
        if (f === "hyeonmu") {
          for (x = -8; x < 140; x += 16)
            for (y = 0; y < 3; y++) {
              var ox = x + (y % 2) * 8, oy = y0 + y * 13 + 3;
              g.beginPath();
              for (var k = 0; k < 7; k++) {
                var a = (Math.PI / 3) * k + Math.PI / 6;
                g.lineTo(ox + Math.cos(a) * 6.5, oy + Math.sin(a) * 6.5);
              }
              g.stroke();
            }
        } else if (f === "cheongryong") {
          for (y = 4; y < 32; y += 10) {
            g.beginPath();
            for (x = 0; x <= 128; x += 2) g.lineTo(x, y0 + y + Math.sin((x / 128) * Math.PI * 8) * 3);
            g.stroke();
          }
        } else if (f === "baekho") {
          g.lineWidth = 6;
          for (x = -32; x < 160; x += 16) {
            g.beginPath();
            g.moveTo(x, y0 + 32);
            g.lineTo(x + 32, y0);
            g.stroke();
          }
        } else if (f === "jujak") {
          for (y = 6; y < 32; y += 12) {
            g.beginPath();
            for (x = 0; x <= 128; x += 8) g.lineTo(x, y0 + y + (x % 16 === 0 ? 5 : -5));
            g.stroke();
          }
        }
        g.restore();
      });
      if (!atlas.faction) atlas.faction = texOf(c, true);
      atlas.faction.needsUpdate = true;
    }
    function factionRow(f) {
      var i = FACTIONS.indexOf(f);
      return i < 0 ? 4 : i;
    }

    // 낙관 아틀라스: 16×16 칸(64px). 칸 번호 = 고을 id
    function sealAtlas() {
      if (!atlas.seal) {
        atlas.sealCanvas = canvas(1024, 1024);
        atlas.seal = texOf(atlas.sealCanvas);
        atlas.sealDone = new Uint8Array(256);
      }
      return atlas.seal;
    }
    function drawSeal(u) {
      sealAtlas();
      if (atlas.sealDone[u]) return;
      atlas.sealDone[u] = 1;
      var g = atlas.sealCanvas.getContext("2d");
      var tx = (u % 16) * 64, ty = Math.floor(u / 16) * 64;
      var red = TH.hex(TH.THEMES.app1.tok.accent), paper = TH.hex(TH.THEMES.app1.tok.paper);
      g.fillStyle = red;
      g.fillRect(tx, ty, 64, 64);
      g.strokeStyle = paper;
      g.lineWidth = 2.5;
      g.strokeRect(tx + 6, ty + 6, 52, 52);
      // 고을 모양 실루엣
      var cs = map.unitCells[u];
      var minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
      for (var k = 0; k < cs.length; k++) {
        minx = Math.min(minx, cx[cs[k]]); maxx = Math.max(maxx, cx[cs[k]]);
        minz = Math.min(minz, cz[cs[k]]); maxz = Math.max(maxz, cz[cs[k]]);
      }
      var span = Math.max(maxx - minx + 1, maxz - minz + 1);
      var sc = 38 / span;
      var mx = (minx + maxx) / 2, mz = (minz + maxz) / 2;
      g.fillStyle = paper;
      for (k = 0; k < cs.length; k++) {
        var px = tx + 32 + (cx[cs[k]] - mx) * sc, pz = ty + 32 + (cz[cs[k]] - mz) * sc;
        g.beginPath();
        for (var j = 0; j < 6; j++) {
          var a = (Math.PI / 180) * (-90 + 60 * j);
          g.lineTo(px + Math.cos(a) * sc * 0.6, pz + Math.sin(a) * sc * 0.6);
        }
        g.fill();
      }
      // 도장 결: 작은 빈 점
      var rr = K.require("rng").mulberry32(u * 31 + 7);
      g.fillStyle = red;
      for (k = 0; k < 26; k++) {
        g.globalAlpha = 0.5 + rr() * 0.5;
        g.fillRect(tx + 8 + rr() * 48, ty + 8 + rr() * 48, 1 + rr() * 2, 1 + rr() * 2);
      }
      g.globalAlpha = 1;
      g.fillStyle = paper;
      for (k = 0; k < 10; k++) {
        g.globalAlpha = 0.25 + rr() * 0.4;
        g.fillRect(tx + rr() * 64, ty + rr() * 64, 1 + rr() * 1.5, 1 + rr() * 1.5);
      }
      g.globalAlpha = 1;
      atlas.seal.needsUpdate = true;
    }

    // 그림 아틀라스: 8×8 칸(64px), 흰 바탕 + 먹 그림
    var glyphIdx = Object.create(null), glyphN = 0;
    function glyphAtlas() {
      if (!atlas.glyph) {
        atlas.glyphCanvas = canvas(512, 512);
        atlas.glyph = texOf(atlas.glyphCanvas);
      }
      return atlas.glyph;
    }
    function glyphRect(name) {
      glyphAtlas();
      if (!(name in glyphIdx)) {
        if (glyphN >= 64) return [0, 0, 0.125, 0.125];
        glyphIdx[name] = glyphN++;
        drawGlyph(name);
      }
      var i = glyphIdx[name];
      return [(i % 8) / 8, 1 - (Math.floor(i / 8) + 1) / 8, 1 / 8, 1 / 8];
    }
    function drawGlyph(name) {
      var i = glyphIdx[name];
      var g = atlas.glyphCanvas.getContext("2d");
      var tx = (i % 8) * 64, ty = Math.floor(i / 8) * 64;
      g.save();
      g.clearRect(tx, ty, 64, 64);
      g.fillStyle = "#ffffff";
      g.fillRect(tx, ty, 64, 64);
      g.translate(tx, ty);
      g.strokeStyle = "rgba(40,30,22,0.9)";
      g.fillStyle = "rgba(40,30,22,0.9)";
      g.lineWidth = 4;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.beginPath();
      g.arc(32, 32, 27, 0, Math.PI * 2);
      g.lineWidth = 2;
      g.globalAlpha = 0.35;
      g.stroke();
      g.globalAlpha = 1;
      g.lineWidth = 4;
      var fn = GLY.get(name);
      if (fn) {
        try {
          fn(g, 64);
        } catch (e) {}
      }
      g.restore();
      atlas.glyph.needsUpdate = true;
    }
    var offGly = K.bus.on("mapglyphs:change", function (name) {
      if (name in glyphIdx) {
        drawGlyph(name);
        invalidate();
      }
    });

    /* ---- 국경 리본 ---- */
    var lipMesh = null;
    var lipMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    // 국경: 칸 셰이더가 세력 경계 변에 띠(세력색 + 무늬, 화면에서 최소 3px)를 칠하고,
    // 보통 모드에서는 바깥 변에 낮은 세로 둑(리본)을 덧붙인다.
    var PATID = { hyeonmu: 3, cheongryong: 1, baekho: 4, jujak: 5 };
    function buildBorders(styles, V) {
      if (lipMesh) {
        scene.remove(lipMesh);
        lipMesh.geometry.dispose();
        lipMesh = null;
      }
      var B = aBorder.array, BC = aBCol.array;
      B.fill(0);
      if (!styles) {
        aBorder.needsUpdate = true;
        return;
      }
      var lpos = [], lcol = [], lnor = [];
      var lite = quality === "lite";
      var rTop = lite ? HEX_R : HEX_R;
      var LIP = 0.05;
      var paper = theme.tok.paper;
      for (var c = 0; c < N; c++) {
        var u = map.cells.unit[c];
        if (u < 0) continue;
        var f = styles[u].border;
        if (!f || styles[u].fog === "hidden") continue;
        var fc = TH.color(theme, f);
        if (!fc) continue;
        var nb = map.cellNeighbors(c);
        var mask = 0;
        var h = V.height[c];
        for (var d = 0; d < 6; d++) {
          var n = nb[d];
          var nu = n >= 0 ? map.cells.unit[n] : -1;
          if (nu >= 0 && styles[nu].border === f && styles[nu].fog !== "hidden") continue;
          mask += 1 << d;
          if (lite) continue;
          var e = HM.EDGE[d];
          var a0 = (Math.PI / 180) * (-90 + 60 * e[0]), a1 = (Math.PI / 180) * (-90 + 60 * e[1]);
          var ox0 = cx[c] + Math.cos(a0) * rTop, oz0 = cz[c] + Math.sin(a0) * rTop;
          var ox1 = cx[c] + Math.cos(a1) * rTop, oz1 = cz[c] + Math.sin(a1) * rTop;
          var lc = f === "hyeonmu" ? paper : [fc[0] * 0.8, fc[1] * 0.8, fc[2] * 0.8];
          var mx = (ox0 + ox1) / 2 - cx[c], mz = (oz0 + oz1) / 2 - cz[c];
          var ml = Math.hypot(mx, mz);
          var yb = h - BEVEL_DROP - 0.005, yt = h + LIP;
          [[ox0, yb, oz0], [ox1, yb, oz1], [ox1, yt, oz1], [ox0, yb, oz0], [ox1, yt, oz1], [ox0, yt, oz0]].forEach(function (p) {
            lpos.push(p[0], p[1], p[2]);
            lcol.push(lc[0], lc[1], lc[2]);
            lnor.push(mx / ml, 0, mz / ml);
          });
        }
        B[c * 4] = mask;
        B[c * 4 + 1] = PATID[f] || 0;
        // 바깥선: 어두운 세력(현무)은 한지색, 밝은 세력(백호)은 먹색 — 어떤 땅 위에서도 띠가 묻히지 않게
        B[c * 4 + 2] = theme.borderOutline ? (theme.borderOutline[f] || 0) : f === "hyeonmu" ? 1 : 0;   // 1 = 한지색, 2 = 먹색
        BC[c * 3] = fc[0]; BC[c * 3 + 1] = fc[1]; BC[c * 3 + 2] = fc[2];
      }
      aBorder.needsUpdate = true;
      aBCol.needsUpdate = true;
      if (!lpos.length) return;
      var lg = new THREE.BufferGeometry();
      lg.setAttribute("position", new THREE.Float32BufferAttribute(lpos, 3));
      lg.setAttribute("color", new THREE.Float32BufferAttribute(lcol, 3));
      lg.setAttribute("normal", new THREE.Float32BufferAttribute(lnor, 3));
      lipMesh = new THREE.Mesh(lg, lipMat);
      lipMesh.frustumCulled = false;
      lipMesh.castShadow = false;
      scene.add(lipMesh);
    }

    /* ---- 선(하천·교통·무역로) ---- */
    var lineMesh = null;
    var lineMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, transparent: true, depthWrite: false });
    var lineList = [];
    function topAt(x, z) {
      var c = HM.worldToCell(x, z, 1);
      var ci = map.cellAt(c.col, c.row);
      return ci >= 0 && propState.V ? propState.V.height[ci] : 0.2;
    }
    function linePts(l) {
      if (l.xy) return l.xy.map(function (p) { return [p[0], p[1]]; });
      if (l.pts) return l.pts.map(function (p) { var w = HM.lonlatToWorld(p[0], p[1], map.meta, 1); return [w.x, w.z]; });
      if (l.units) return l.units.map(function (u) { var s = map.units[u].seat; var w = HM.cellToWorld(s[0], s[1], 1); return [w.x, w.z]; });
      return [];
    }
    function buildLines() {
      if (lineMesh) {
        scene.remove(lineMesh);
        lineMesh.geometry.dispose();
        lineMesh = null;
      }
      if (!lineList.length || !propState.V) return;
      var pos = [], colr = [];
      lineList.forEach(function (l) {
        var P = linePts(l);
        if (P.length < 2) return;
        var col = TH.color(theme, l.color || "river") || theme.tok.ink;
        var wdt = (l.width || 0.35) / 2;
        // 촘촘하게 나누기
        var D = [];
        for (var i = 0; i < P.length - 1; i++) {
          var a = P[i], b = P[i + 1];
          var len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          var n = Math.max(1, Math.ceil(len / 0.25));
          for (var k = 0; k < n; k++) D.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
        }
        D.push(P[P.length - 1]);
        var hs = D.map(function (p) { return topAt(p[0], p[1]); });
        var ys = hs.map(function (h, j) {
          return Math.max(h, hs[Math.max(0, j - 1)], hs[Math.min(hs.length - 1, j + 1)]) + (l.y || 0.03);
        });
        var acc = 0;
        for (i = 0; i < D.length - 1; i++) {
          var p0 = D[i], p1 = D[i + 1];
          var dx = p1[0] - p0[0], dz = p1[1] - p0[1];
          var sl = Math.hypot(dx, dz) || 1;
          acc += sl;
          if (l.dash && Math.floor(acc / 0.5) % 2 === 1) continue;
          var nx = (-dz / sl) * wdt, nz = (dx / sl) * wdt;
          var y0 = ys[i], y1 = ys[i + 1];
          var q = [[p0[0] + nx, y0, p0[1] + nz], [p1[0] + nx, y1, p1[1] + nz], [p1[0] - nx, y1, p1[1] - nz], [p0[0] - nx, y0, p0[1] - nz]];
          [0, 1, 2, 0, 2, 3].forEach(function (j) {
            pos.push(q[j][0], q[j][1], q[j][2]);
            colr.push(col[0], col[1], col[2], l.alpha === undefined ? 0.92 : l.alpha);
          });
        }
      });
      if (!pos.length) return;
      var g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color4", new THREE.Float32BufferAttribute(colr, 4));
      lineMesh = new THREE.Mesh(g, lineMat);
      lineMesh.frustumCulled = false;
      lineMesh.renderOrder = 2;
      scene.add(lineMesh);
    }
    // 색 + 투명도: color4(vec4) 속성을 직접 씀
    lineMat.vertexColors = false;
    lineMat.onBeforeCompile = function (sh) {
      sh.vertexShader = "attribute vec4 color4;\nvarying vec4 vC4;\n" + sh.vertexShader.replace("#include <color_vertex>", "#include <color_vertex>\n vC4 = color4;");
      sh.fragmentShader = "varying vec4 vC4;\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor *= vC4;");
    };

    /* ---- 표식(마커) ---- */
    var markerGroup = new THREE.Group();
    scene.add(markerGroup);
    var mkState = Object.create(null); // kind → state
    var mkPos = Object.create(null); // id → {x,y,z, from, to, t0, dur, born}
    var mkItems = [];
    var mkAnim = false;
    var mctx = {
      THREE: THREE, group: markerGroup, get theme() { return theme; }, tok: tok, quality: function () { return quality; },
      atlas: {
        seal: function (u) { drawSeal(u); return { tex: atlas.seal, rect: [(u % 16) / 16, 1 - (Math.floor(u / 16) + 1) / 16, 1 / 16, 1 / 16] }; },
        glyph: function (name) { var r = glyphRect(name); return { tex: atlas.glyph, rect: r }; },
        faction: function (f) { var row = factionRow(f); return { tex: atlas.faction, rect: [0, 1 - (row * 32 + 32) / 192, 1, 32 / 192] }; },
      },
      invalidate: function () { invalidate(); },
      seatTop: function (u) { var c = map.units[u].seatCell; return c >= 0 && propState.V ? propState.V.height[c] : 0.6; },
    };
    function resolveTarget(it) {
      var V = propState.V;
      var x, z, y;
      if (it.unitId !== undefined && it.unitId !== null && map.units[it.unitId]) {
        var s = map.units[it.unitId].seat;
        var w = HM.cellToWorld(s[0], s[1], 1);
        x = w.x; z = w.z;
        var c = map.units[it.unitId].seatCell;
        y = c >= 0 && V ? V.height[c] : 0.6;
      } else {
        if (it.xy) { x = it.xy[0]; z = it.xy[1]; }
        else if (it.lonlat) { var p = HM.lonlatToWorld(it.lonlat[0], it.lonlat[1], map.meta, 1); x = p.x; z = p.z; }
        else return null;
        y = topAt(x, z);
      }
      var off = it.offset || slotOffset(it);
      return { x: x + off[0], y: y, z: z + off[1] };
    }
    function slotOffset(it) {
      var S = { seal: [-0.17, 0.2], castle: [0, 0], flag: [0.24, -0.1], piece: [0, 0.05], pin: [0, 0], badge: [0.18, 0.2], swords: [0, -0.05] };
      var base = S[it.kind] || [0, 0];
      if (it.kind === "piece" && it.slot) {
        var P = [[0, 0.05], [0.2, 0.14], [-0.2, 0.14], [0, -0.2]];
        base = P[it.slot % P.length];
      }
      return base;
    }
    function setMarkers(list) {
      var now = K.now();
      var rm = K.reducedMotion();
      var seen = Object.create(null);
      mkItems = list.slice();
      mkItems.forEach(function (it) {
        seen[it.id] = 1;
        var t = resolveTarget(it);
        if (!t) return;
        var p = mkPos[it.id];
        if (!p) {
          mkPos[it.id] = { x: t.x, y: t.y, z: t.z, to: t, from: null, t0: now, dur: 0, born: it.kind === "seal" && !rm && it.stamp !== false ? now : 0 };
          if (mkPos[it.id].born) mkAnim = true;
        } else if (Math.abs(p.to.x - t.x) > 1e-4 || Math.abs(p.to.z - t.z) > 1e-4) {
          var dur = rm ? 0 : it.moveMs === undefined ? 250 : it.moveMs;
          p.from = { x: p.x, y: p.y, z: p.z };
          p.to = t;
          p.t0 = now;
          p.dur = dur;
          if (dur) mkAnim = true;
          else { p.x = t.x; p.y = t.y; p.z = t.z; }
        } else {
          p.to = t;
          p.x = t.x; p.y = t.y; p.z = t.z;
        }
      });
      for (var id in mkPos) if (!seen[id]) delete mkPos[id];
      drawMarkers();
    }
    function relayoutMarkers() {
      mkItems.forEach(function (it) {
        var t = resolveTarget(it);
        var p = mkPos[it.id];
        if (!t || !p) return;
        p.to = t;
        if (!p.dur || K.now() - p.t0 >= p.dur) { p.x = t.x; p.y = t.y; p.z = t.z; }
      });
      drawMarkers();
    }
    function drawMarkers() {
      var now = K.now();
      var byKind = Object.create(null);
      var still = false;
      mkItems.forEach(function (it) {
        var p = mkPos[it.id];
        if (!p) return;
        var alpha = 1, scale = 1, lift = it.lift || 0;
        if (p.dur && p.from) {
          var t = K.clamp((now - p.t0) / p.dur, 0, 1);
          p.x = K.lerp(p.from.x, p.to.x, t);
          p.z = K.lerp(p.from.z, p.to.z, t);
          p.y = K.lerp(p.from.y, p.to.y, t);
          lift += Math.sin(t * Math.PI) * 0.1;
          if (t < 1) still = true;
          else p.dur = 0;
        }
        if (p.born) {
          var tb = K.clamp((now - p.born) / 160, 0, 1);
          alpha = tb;
          scale = 0.9 + 0.1 * tb;
          if (tb < 1) still = true;
          else p.born = 0;
        }
        (byKind[it.kind] || (byKind[it.kind] = [])).push({ item: it, x: p.x, y: p.y + lift, z: p.z, alpha: alpha, scale: scale });
      });
      for (var k in markerDefs) {
        var list = byKind[k] || [];
        if (!mkState[k]) {
          if (!list.length) continue;
          mkState[k] = markerDefs[k].create(mctx);
        }
        markerDefs[k].update(mkState[k], list, mctx);
      }
      for (k in byKind) if (!markerDefs[k] && typeof console !== "undefined") console.warn("[render3d] 모르는 표식 종류:", k);
      mkAnim = still;
      invalidate();
    }

    /* ---- 카메라 ---- */
    var minD = 6.5, maxD = 200;
    var rig = CAM.createRig({
      bounds: { x0: bx0 - 2, x1: bx1 + 2, z0: bz0 - 2, z1: bz1 + 2 },
      onChange: function () {
        applyCamera();
      },
    });
    // 본토+제주(경도 125.9~129.7, 위도 33.1~38.65)가 zoom 0 에서 화면에 들어오는 거리
    var FIT = (function () {
      var a = HM.lonlatToWorld(125.95, 38.62, map.meta, 1), b = HM.lonlatToWorld(129.62, 33.1, map.meta, 1);
      return { x0: a.x, x1: b.x, z0: a.z, z1: b.z };
    })();
    function fitDistances() {
      var v = rig.get();
      var t = (v.tilt * Math.PI) / 180, y = (v.yaw * Math.PI) / 180;
      var mx = (FIT.x0 + FIT.x1) / 2, mz = (FIT.z0 + FIT.z1) / 2;
      var cam = camera.clone();
      var pts = [[FIT.x0, FIT.z0], [FIT.x1, FIT.z0], [FIT.x0, FIT.z1], [FIT.x1, FIT.z1]];
      var tmp = new THREE.Vector3();
      function fits(d) {
        cam.position.set(mx + d * Math.cos(t) * Math.sin(y), GROUND_Y + d * Math.sin(t), mz + d * Math.cos(t) * Math.cos(y));
        cam.lookAt(mx, GROUND_Y, mz);
        cam.near = 0.5; cam.far = d * 4;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        for (var k = 0; k < 4; k++) {
          tmp.set(pts[k][0], 0.5, pts[k][1]).project(cam);
          if (Math.abs(tmp.x) > 0.96 || Math.abs(tmp.y) > 0.94) return false;
        }
        return true;
      }
      var lo = 10, hi = 3000;
      for (var k = 0; k < 28; k++) {
        var mid = (lo + hi) / 2;
        if (fits(mid)) hi = mid;
        else lo = mid;
      }
      maxD = hi;
      minD = 6.5;
    }
    function dist() {
      var z = rig.get().zoom;
      return maxD * Math.pow(minD / maxD, z);
    }
    function applyCamera() {
      var v = rig.get();
      var d = dist();
      var t = (v.tilt * Math.PI) / 180, y = (v.yaw * Math.PI) / 180;
      camera.position.set(v.x + d * Math.cos(t) * Math.sin(y), GROUND_Y + d * Math.sin(t), v.z + d * Math.cos(t) * Math.cos(y));
      camera.up.set(0, 1, 0);
      camera.lookAt(v.x, GROUND_Y, v.z);
      camera.near = Math.max(0.3, d * 0.05);
      camera.far = d * 3 + 60;
      camera.updateProjectionMatrix();
      // 그림자 범위를 보이는 곳에 맞춤
      var r = Math.min(80, (d * Math.tan((camera.fov * Math.PI) / 360) * 2.2) / Math.max(0.5, Math.sin(t)) + 2);
      var sc = sun.shadow.camera;
      sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r;
      sc.near = 1; sc.far = 200;
      sc.updateProjectionMatrix();
      sun.target.position.set(v.x, 0, v.z - d * Math.cos(t) * 0.25);
      sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 80);
      renderer.shadowMap.needsUpdate = true;
      cellU.uInkOn.value = 0.55 + 0.45 * K.clamp(v.zoom / 0.5, 0, 1);
      lastV = v;
      invalidate();
      listeners.view.forEach(function (cb) { cb(viewOut()); });
    }
    function viewOut() {
      var v = rig.get();
      v.distance = dist();
      return v;
    }

    function resize() {
      var r = root.getBoundingClientRect();
      W = Math.max(1, Math.round(r.width));
      H = Math.max(1, Math.round(r.height));
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      fitDistances();
      applyCamera();
    }
    var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(function () { resize(); }) : null;
    if (ro) ro.observe(root);
    else window.addEventListener("resize", resize);

    /* ---- 픽킹 ---- */
    var ray = new THREE.Raycaster();
    var ndc = new THREE.Vector2();
    function rayAt(px, py) {
      ndc.set((px / W) * 2 - 1, -(py / H) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray.ray;
    }
    function planeHit(r, y) {
      if (Math.abs(r.direction.y) < 1e-6) return null;
      var t = (y - r.origin.y) / r.direction.y;
      if (t < 0) return null;
      return { x: r.origin.x + r.direction.x * t, z: r.origin.z + r.direction.z * t };
    }
    function pickCell(px, py) {
      var r = rayAt(px, py);
      var V = propState.V;
      // 높은 칸부터 내려오며 처음 맞는 칸(기둥 윗면) 찾기
      var best = -1;
      var ys = [2.4, 1.8, 1.4, 1.1, 0.9, 0.75, 0.6, 0.45, 0.3, 0.15];
      for (var k = 0; k < ys.length; k++) {
        var p = planeHit(r, ys[k]);
        if (!p) continue;
        var c = HM.worldToCell(p.x, p.z, 1);
        var ci = map.cellAt(c.col, c.row);
        if (ci < 0) continue;
        var h = V ? V.height[ci] : 0.5;
        if (h >= ys[k] - 0.05) {
          // 정밀: 그 칸 윗면 높이로 다시
          var p2 = planeHit(r, h);
          if (p2) {
            var c2 = HM.worldToCell(p2.x, p2.z, 1);
            var ci2 = map.cellAt(c2.col, c2.row);
            if (ci2 >= 0 && V && Math.abs(V.height[ci2] - h) < 0.12) return ci2;
          }
          best = ci;
          break;
        }
      }
      if (best < 0) {
        var p3 = planeHit(r, 0.2);
        if (p3) {
          var c3 = HM.worldToCell(p3.x, p3.z, 1);
          best = map.cellAt(c3.col, c3.row);
        }
      }
      return best;
    }

    var detach = CAM.attach(root, {
      ground: function (px, py) {
        return planeHit(rayAt(px, py), GROUND_Y);
      },
      pan: function (dx, dz) {
        rig.panBy(dx, dz);
      },
      zoomAt: function (f, px, py) {
        var before = planeHit(rayAt(px, py), GROUND_Y);
        rig.zoomBy(CAM.zoomDelta(f, minD, maxD));
        var after = planeHit(rayAt(px, py), GROUND_Y);
        if (before && after) rig.panBy(before.x - after.x, before.z - after.z);
      },
      rotate: function (dy, dt) {
        rig.rotateBy(dy, dt);
        fitDistances();
      },
      tap: function (px, py) {
        var c = pickCell(px, py);
        listeners.pick.forEach(function (cb) { cb(c); });
      },
      hover: K.debounce(function (px, py) {
        var c = px < 0 ? -1 : pickCell(px, py);
        listeners.hover.forEach(function (cb) { cb(c); });
      }, 30),
      key: function (e) {
        if (e.key === "+" || e.key === "=") { rig.zoomBy(0.08); e.preventDefault(); }
        else if (e.key === "-" || e.key === "_") { rig.zoomBy(-0.08); e.preventDefault(); }
      },
    });

    /* ---- 테마 적용 ---- */
    function applyTheme() {
      // 배경(clear color)은 출력 sRGB 변환을 거치지 않으므로 sRGB 값으로 넣음
      scene.background = new THREE.Color(TH.hex(theme.bg));
      hemi.color = col3(theme.light.sky);
      hemi.groundColor = col3(theme.light.ground);
      hemi.intensity = theme.light.hemi;
      sun.color = col3(theme.light.warm);
      sun.intensity = theme.light.dir;
      cellU.uSideDark.value = theme.sideDark;
      cellU.uSideBottom.value = col3(theme.sideBottom);
      cellU.uSideFade.value = theme.sideFade;
      cellU.uBevel.value = theme.bevel;
      cellU.uInk.value = col3(theme.ink);
      cellU.uSel.value = col3(theme.sel);
      cellU.uUnitLine.value = theme.unitLine;
      cellU.uPaper.value = col3(theme.tok.paper);
      cellU.uDim.value = col3(theme.bg || theme.ink);
      cellU.uSketchGrid.value = theme.sketchGrid;
      cellU.uSketchBevel.value = theme.sketchBevel === undefined ? 1 : theme.sketchBevel;
      cellU.uBorderW.value = theme.borderW || 0.1;
      var lk = theme.light.k || 1;
      hemi.intensity = theme.light.hemi * lk;
      sun.intensity = theme.light.dir * lk;
      treeU.uTrunk.value = col3(theme.dark ? [0.05, 0.035, 0.025] : [0.12, 0.08, 0.05]);
      peakU.uPeakTop.value = theme.peakTop;
      peakU.uSnowCol.value = col3(theme.snow);
      houseU.uWall.value = col3(theme.wall);
      drawFactionAtlas();
      for (var k in mkState) if (markerDefs[k].theme) markerDefs[k].theme(mkState[k], mctx);
    }

    /* ---- 그리기 ---- */
    function invalidate() {
      needs = true;
      if (!rafId && !destroyed) rafId = requestAnimationFrame(frame);
    }
    var benchUntil = 0, benchFrames = 0;
    function frame() {
      rafId = 0;
      if (destroyed) return;
      if (mkAnim) drawMarkers();
      if (needs || benchUntil) {
        needs = false;
        renderer.render(scene, camera);
        frameCount++;
        if (benchUntil) benchFrames++;
      }
      if (mkAnim || benchUntil) {
        if (benchUntil && K.now() > benchUntil) benchUntil = 0;
        invalidate();
      }
    }

    applyTheme();
    rebuildProps();
    resize();
    (function () {
      var c0 = HM.lonlatToWorld(127.78, 35.85, map.meta, 1);
      rig.set({ x: c0.x, z: c0.z, zoom: 0 }, 0);
    })();

    var propPrev = new Float32Array(N * 3).fill(-1), lastBorderKey = null;
    var api = {
      kind: "3d",
      update: function (V, list, f) {
        propState.V = V;
        var n, i;
        // 07 UX(A2) 성능: 강조(렌즈 어둡게 등)처럼 색·무늬만 바뀐 칸은 소품 다시 놓기·국경 띠 다시 만들기를 건너뜀.
        // 높이·소품 보임·나무·담채가 바뀐 칸만 layoutProps, 높이나 국경(세력·안개)이 바뀔 때만 buildBorders.
        var propSet = null, hMoved = !list;
        if (list) {
          propSet = new Set();
          for (n = 0; n < list.length; n++) {
            i = list[n];
            if (aH.array[i] !== V.height[i]) hMoved = true;
            if (aH.array[i] !== V.height[i] || propPrev[i * 3] !== V.prop[i] || propPrev[i * 3 + 1] !== (V.tree ? V.tree[i] : 1) || propPrev[i * 3 + 2] !== (V.wash ? V.wash[i] : 0)) propSet.add(i);
          }
        }
        for (n = 0, i = list ? list.length : N; n < i; n++) {
          var pc = list ? list[n] : n;
          propPrev[pc * 3] = V.prop[pc]; propPrev[pc * 3 + 1] = V.tree ? V.tree[pc] : 1; propPrev[pc * 3 + 2] = V.wash ? V.wash[pc] : 0;
        }
        var bKey = null;
        if (f && f.borders) {
          var sty = f.styles || api._styles, parts = [theme.name, quality];
          if (sty) for (n = 0; n < sty.length; n++) parts.push((sty[n].border || "") + (sty[n].fog === "hidden" ? "h" : ""));
          bKey = parts.join(",");
        }
        if (!list) {
          iCol.array.set(V.color);
          aH.array.set(V.height);
          aFx.array.set(V.fx);
          aPat.array.set(V.patColor);
        } else {
          for (n = 0; n < list.length; n++) {
            i = list[n];
            iCol.array[i * 3] = V.color[i * 3]; iCol.array[i * 3 + 1] = V.color[i * 3 + 1]; iCol.array[i * 3 + 2] = V.color[i * 3 + 2];
            aH.array[i] = V.height[i];
            aFx.array[i * 4] = V.fx[i * 4]; aFx.array[i * 4 + 1] = V.fx[i * 4 + 1]; aFx.array[i * 4 + 2] = V.fx[i * 4 + 2]; aFx.array[i * 4 + 3] = V.fx[i * 4 + 3];
            aPat.array[i * 3] = V.patColor[i * 3]; aPat.array[i * 3 + 1] = V.patColor[i * 3 + 1]; aPat.array[i * 3 + 2] = V.patColor[i * 3 + 2];
          }
        }
        iCol.needsUpdate = aH.needsUpdate = aFx.needsUpdate = aPat.needsUpdate = true;
        if (f && f.styles) {
          // 지붕 색: 앱2는 국경 세력색(중립 먹회색), 앱1은 먹
          unitRoof = f.styles.map(function (s) {
            return TH.color(theme, s.roof) || (theme.dark && s.border ? TH.color(theme, s.border) : null) || theme.roof;
          });
          api._styles = f.styles;
        }
        if (f && f.props && (!propSet || propSet.size)) layoutProps(propSet);
        var bNeed = f && f.borders && (hMoved || bKey !== lastBorderKey);
        if (bNeed) { buildBorders(api._styles, V); lastBorderKey = bKey; }
        if (list === null || bNeed) {
          if (lineList.length) buildLines();
          relayoutMarkers();
        } else if (list && list.length) {
          relayoutMarkers();
        }
        renderer.shadowMap.needsUpdate = true;
        invalidate();
      },
      setMarkers: setMarkers,
      setLines: function (l) {
        lineList = l || [];
        buildLines();
        invalidate();
      },
      setLayerOpts: function (lo) {
        peakU.uSnow.value = lo.snow ? 1 : 0;
        var hf = lo.houses || null;
        if (hf !== propState.houseFn) {
          propState.houseFn = hf;
          rebuildProps();
        }
        invalidate();
      },
      setPop: function (p) {
        propState.pop = p;
        rebuildProps();
        invalidate();
      },
      setQuality: function (q) {
        if (q === quality) return;
        var v = rig.get();
        quality = q;
        // 안티앨리어싱은 컨텍스트 속성 → 렌더러 새로 만듦
        var old = renderer;
        old.__retired = true;
        root.removeChild(old.domElement);
        old.dispose();
        if (old.forceContextLoss) old.forceContextLoss();
        renderer = makeRenderer();
        canvasEl = renderer.domElement;
        buildCells();
        if (propState.V) api.update(propState.V, null, { props: false, borders: true, styles: api._styles });
        rebuildProps();
        [cellMat, treeMat, peakMat, houseMat, lipMat, lineMat].forEach(function (m) { m.needsUpdate = true; });
        sun.castShadow = q !== "lite";
        resize();
        rig.set(v, 0);
        drawMarkers();
        invalidate();
      },
      setTheme: function (t) {
        var propsChanged = (theme.props || null) !== (t.props || null);
        theme = t;
        applyTheme();
        if (propsChanged) rebuildProps();
        if (atlas.glyph) Object.keys(glyphIdx).forEach(drawGlyph);
        invalidate();
      },
      getView: viewOut,
      setView: function (v, ms) {
        return rig.set(v, ms);
      },
      onPick: function (cb) { listeners.pick.push(cb); },
      onHover: function (cb) { listeners.hover.push(cb); },
      onView: function (cb) { listeners.view.push(cb); },
      project: function (w) {
        var p = new THREE.Vector3(w.x, w.y, w.z).project(camera);
        var x = (p.x * 0.5 + 0.5) * W, y = (-p.y * 0.5 + 0.5) * H;
        return { x: x, y: y, visible: p.z < 1 && p.z > -1 && x > -40 && x < W + 40 && y > -40 && y < H + 40 };
      },
      pickCell: pickCell,
      stats: function () {
        // 그림자 지도까지 다시 그리는 경우(최악)를 셈
        renderer.shadowMap.needsUpdate = quality !== "lite";
        renderer.render(scene, camera);
        var inf = renderer.info;
        // r128 의 info 는 그림자 패스를 세지 않음 → 그림자를 드리우는 보이는 메시 수를 따로 셈
        var sh = 0;
        if (quality !== "lite") scene.traverse(function (o) { if (o.isMesh && o.castShadow && o.visible && (!o.isInstancedMesh || o.count > 0)) sh++; });
        return { calls: inf.render.calls, shadowCalls: sh, totalCalls: inf.render.calls + sh, triangles: inf.render.triangles, textures: inf.memory.textures, geometries: inf.memory.geometries, frames: frameCount, pixelRatio: renderer.getPixelRatio() };
      },
      bench: function (ms) {
        ms = ms || 2000;
        return new Promise(function (res) {
          benchFrames = 0;
          var t0 = K.now();
          benchUntil = t0 + ms;
          // 매 프레임 그림자까지 다시 그리게
          var orig = renderer.shadowMap.autoUpdate;
          renderer.shadowMap.autoUpdate = quality !== "lite";
          invalidate();
          setTimeout(function () {
            renderer.shadowMap.autoUpdate = orig;
            var s = api.stats();
            s.fps = Math.round((benchFrames * 1000) / (K.now() - t0));
            res(s);
          }, ms + 50);
        });
      },
      _debug: function () { return { cellU: cellU }; },
      three: function () {
        return { renderer: renderer, scene: scene, camera: camera };
      },
      destroy: function () {
        destroyed = true;
        renderer.__retired = true;
        if (rafId) cancelAnimationFrame(rafId);
        detach();
        offGly();
        if (ro) ro.disconnect();
        else window.removeEventListener("resize", resize);
        for (var k in mkState) if (markerDefs[k].dispose) markerDefs[k].dispose(mkState[k], mctx);
        scene.traverse(function (o) {
          if (o.geometry) o.geometry.dispose();
        });
        renderer.dispose();
        if (renderer.forceContextLoss) renderer.forceContextLoss();
        if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
      },
    };
    return api;
  }

  /* ================= 기본 표식 종류 ================= */
  // 공통: 인스턴스 메시(용량 늘리며) + 아틀라스 칸(aUvRect) + 투명도(aAlpha)
  function atlasMaterial(opts) {
    var m = new THREE.MeshLambertMaterial(opts);
    m.transparent = true;
    m.onBeforeCompile = function (sh) {
      sh.vertexShader = "attribute vec4 aUvRect;\nattribute float aAlpha;\nvarying float vAlpha;\n" +
        sh.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_UV\n vUv = uv * aUvRect.zw + aUvRect.xy;\n#endif\n vAlpha = aAlpha;");
      sh.fragmentShader = "varying float vAlpha;\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor.a *= vAlpha;");
    };
    return m;
  }
  function pool(ctx, geo, mat, extra) {
    return { geo: geo, mat: mat, mesh: null, cap: 0, extra: extra || {}, ctx: ctx };
  }
  function ensure(p, n) {
    if (p.mesh && p.cap >= n) return p.mesh;
    var T = p.ctx.THREE;
    if (p.mesh) {
      p.ctx.group.remove(p.mesh);
      p.mesh.dispose && p.mesh.dispose();
    }
    p.cap = Math.max(8, Math.ceil(n * 1.5));
    var g = p.geo.clone();
    p.uv = new T.InstancedBufferAttribute(new Float32Array(p.cap * 4), 4);
    p.alpha = new T.InstancedBufferAttribute(new Float32Array(p.cap).fill(1), 1);
    g.setAttribute("aUvRect", p.uv);
    g.setAttribute("aAlpha", p.alpha);
    var m = new T.InstancedMesh(g, p.mat, p.cap);
    m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(p.cap * 3).fill(1), 3);
    m.frustumCulled = false;
    m.castShadow = !!p.extra.shadow;
    m.renderOrder = p.extra.order || 0;
    p.mesh = m;
    p.ctx.group.add(m);
    return m;
  }
  var _m = null, _q = null, _s = null, _p = null, _e = null;
  function put(p, i, x, y, z, rotY, sx, sy, sz, col, rect, alpha, rotX) {
    var T = p.ctx.THREE;
    if (!_m) { _m = new T.Matrix4(); _q = new T.Quaternion(); _s = new T.Vector3(); _p = new T.Vector3(); _e = new T.Euler(); }
    _e.set(rotX || 0, rotY || 0, 0, "YXZ");
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s);
    p.mesh.setMatrixAt(i, _m);
    if (col) p.mesh.instanceColor.setXYZ(i, col[0], col[1], col[2]);
    else p.mesh.instanceColor.setXYZ(i, 1, 1, 1);
    var r = rect || [0, 0, 1, 1];
    p.uv.setXYZW(i, r[0], r[1], r[2], r[3]);
    p.alpha.setX(i, alpha === undefined ? 1 : alpha);
  }
  function finish(p, n) {
    p.mesh.count = n;
    p.mesh.instanceMatrix.needsUpdate = true;
    p.mesh.instanceColor.needsUpdate = true;
    p.uv.needsUpdate = true;
    p.alpha.needsUpdate = true;
  }
  function colOf(ctx, v, fallback) {
    var c = TH.color(ctx.theme, v);
    return c || fallback;
  }

  // 낙관: 윗면에 붙는 평면 사각 인장(고을 모양 실루엣)
  markerDefs.seal = {
    create: function (ctx) {
      var T = ctx.THREE;
      var g = new T.BoxGeometry(0.36, 0.03, 0.36);
      var mat = atlasMaterial({ color: 0xffffff });
      return pool(ctx, g, mat, { order: 3 });
    },
    update: function (p, list, ctx) {
      ensure(p, list.length);
      list.forEach(function (e, i) {
        var u = e.item.unitId === undefined ? 0 : e.item.unitId;
        var a = ctx.atlas.seal(u);
        if (p.mat.map !== a.tex) { p.mat.map = a.tex; p.mat.needsUpdate = true; }
        var rot = e.item.rot === undefined ? ((u * 37) % 11 - 5) * 0.02 : e.item.rot;
        var s = (e.item.size || 1) * e.scale;
        put(p, i, e.x, e.y + 0.016, e.z, rot, s, 1, s, null, a.rect, e.alpha);
      });
      finish(p, list.length);
    },
  };

  // 깃발: 장대 + 세력 무늬 천
  markerDefs.flag = {
    create: function (ctx) {
      var T = ctx.THREE;
      var pole = new T.CylinderGeometry(0.014, 0.016, 0.72, 5);
      pole.translate(0, 0.36, 0);
      var cloth = new T.PlaneGeometry(0.34, 0.22, 6, 1);
      var pa = cloth.attributes.position;
      for (var i = 0; i < pa.count; i++) {
        var x = pa.getX(i);
        pa.setZ(i, Math.sin((x + 0.17) * 12) * 0.025);
      }
      cloth.translate(0.17, 0.6, 0);
      cloth.computeVertexNormals();
      var pm = new T.MeshLambertMaterial({ color: 0xffffff });
      var p1 = { pole: new T.InstancedMesh(pole, pm, 32), poleCap: 32 };
      var p2 = pool(ctx, cloth, atlasMaterial({ color: 0xffffff, side: T.DoubleSide }), {});
      p1.pole.castShadow = false;
      p1.pole.frustumCulled = false;
      p1.pole.instanceColor = new T.InstancedBufferAttribute(new Float32Array(32 * 3), 3);
      ctx.group.add(p1.pole);
      return { poleGeo: pole, pm: pm, p1: p1, cloth: p2 };
    },
    update: function (st, list, ctx) {
      var T = ctx.THREE;
      if (list.length > st.p1.poleCap) {
        ctx.group.remove(st.p1.pole);
        st.p1.poleCap = list.length * 2;
        st.p1.pole = new T.InstancedMesh(st.poleGeo, st.pm, st.p1.poleCap);
        st.p1.pole.instanceColor = new T.InstancedBufferAttribute(new Float32Array(st.p1.poleCap * 3), 3);
        st.p1.pole.frustumCulled = false;
        st.p1.pole.castShadow = false;
        ctx.group.add(st.p1.pole);
      }
      ensure(st.cloth, list.length);
      var m = new T.Matrix4();
      var wood = ctx.theme.dark ? [0.1, 0.08, 0.06] : [0.08, 0.06, 0.045];
      list.forEach(function (e, i) {
        var s = (e.item.size || 1) * e.scale;
        m.makeScale(s, s, s);
        m.setPosition(e.x, e.y, e.z);
        st.p1.pole.setMatrixAt(i, m);
        st.p1.pole.instanceColor.setXYZ(i, wood[0], wood[1], wood[2]);
        var a = ctx.atlas.faction(e.item.faction || "neutral");
        if (st.cloth.mat.map !== a.tex) { st.cloth.mat.map = a.tex; st.cloth.mat.needsUpdate = true; }
        put(st.cloth, i, e.x, e.y, e.z, e.item.rot || -0.5, s, s, s, null, a.rect, e.alpha);
      });
      st.p1.pole.count = list.length;
      st.p1.pole.instanceMatrix.needsUpdate = true;
      st.p1.pole.instanceColor.needsUpdate = true;
      finish(st.cloth, list.length);
    },
  };

  // 장기알: 팔각 나무 말. 4단계 검토(앱2) — 위에서 봐도 세력이 읽히게 고침:
  //   세력 무늬 받침(반지름 0.44, 말 둘레로 고리처럼 보임) + 아래가 넓은 팔각 몸통(옆 = 세력 무늬) + 나무 윗면(부대 그림) + 둘레 HP 눈금 10칸
  markerDefs.piece = {
    create: function (ctx) {
      var T = ctx.THREE;
      var side = new T.CylinderGeometry(0.3, 0.37, 0.2, 8, 1, true);
      side.rotateY(Math.PI / 8);
      side.translate(0, 0.135, 0);
      var top = new T.CircleGeometry(0.3, 8);
      top.rotateX(-Math.PI / 2);
      top.rotateY(Math.PI / 8);
      top.translate(0, 0.236, 0);
      var base = new T.CylinderGeometry(0.44, 0.44, 0.035, 8, 1, false);
      var bu = base.attributes.uv, bn = base.attributes.normal;
      for (var i = 0; i < bu.count; i++) if (Math.abs(bn.getY(i)) > 0.5) bu.setX(i, bu.getX(i) * 0.25); // 윗면: 무늬 띠의 1/4만(찌그러짐 방지)
      base.rotateY(Math.PI / 8);
      base.translate(0, 0.0175, 0);
      var tick = new T.BoxGeometry(0.055, 0.02, 0.032);
      return {
        base: pool(ctx, base, atlasMaterial({ color: 0xffffff }), { shadow: true }),
        side: pool(ctx, side, atlasMaterial({ color: 0xffffff }), { shadow: true }),
        top: pool(ctx, top, atlasMaterial({ color: 0xffffff }), {}),
        tick: pool(ctx, tick, atlasMaterial({ color: 0xffffff }), {}),
      };
    },
    update: function (st, list, ctx) {
      ensure(st.base, list.length);
      ensure(st.side, list.length);
      ensure(st.top, list.length);
      ensure(st.tick, list.length * 10);
      var wood = ctx.theme.wood;
      var inkC = [0.03, 0.025, 0.02];
      var faint = [wood[0] * 0.72, wood[1] * 0.72, wood[2] * 0.7];
      var nt = 0;
      list.forEach(function (e, i) {
        var it = e.item;
        var s = (it.size || 1) * e.scale;
        var fa = ctx.atlas.faction(it.faction || "neutral");
        if (st.side.mat.map !== fa.tex) { st.side.mat.map = fa.tex; st.side.mat.needsUpdate = true; }
        if (st.base.mat.map !== fa.tex) { st.base.mat.map = fa.tex; st.base.mat.needsUpdate = true; }
        put(st.base, i, e.x, e.y, e.z, 0, s, s, s, null, fa.rect, e.alpha);
        put(st.side, i, e.x, e.y, e.z, 0, s, s, s, null, fa.rect, e.alpha);
        var gl = ctx.atlas.glyph(it.glyph || "infantry");
        if (st.top.mat.map !== gl.tex) { st.top.mat.map = gl.tex; st.top.mat.needsUpdate = true; }
        put(st.top, i, e.x, e.y, e.z, 0, s, s, s, wood, gl.rect, e.alpha);
        var hp = it.hp === undefined ? 10 : it.hp;
        for (var k = 0; k < 10; k++) {
          var a = (k / 10) * Math.PI * 2 - Math.PI / 2;
          var r = 0.252 * s;
          put(st.tick, nt++, e.x + Math.cos(a) * r, e.y + 0.243 * s, e.z + Math.sin(a) * r, -a, s, s, s, k < hp ? inkC : faint, null, e.alpha);
        }
      });
      finish(st.base, list.length);
      finish(st.side, list.length);
      finish(st.top, list.length);
      finish(st.tick, nt);
    },
  };

  // 성곽 고리
  markerDefs.castle = {
    create: function (ctx) {
      return pool(ctx, castleGeometry(), atlasMaterial({ color: 0xffffff }), { shadow: true });
    },
    update: function (p, list, ctx) {
      ensure(p, list.length);
      list.forEach(function (e, i) {
        var s = (e.item.size || 1) * e.scale;
        put(p, i, e.x, e.y, e.z, 0, s, s, s, colOf(ctx, e.item.color, ctx.theme.stone), null, e.alpha);
      });
      finish(p, list.length);
    },
  };

  // 표식 기둥(마름모 머리)
  markerDefs.pin = {
    create: function (ctx) {
      var T = ctx.THREE;
      var st = new T.CylinderGeometry(0.012, 0.012, 0.42, 4);
      st.translate(0, 0.21, 0);
      var hd = new T.OctahedronGeometry(0.075, 0);
      hd.scale(1, 1.4, 1);
      hd.translate(0, 0.5, 0);
      return pool(ctx, mergeGeos([{ geo: st }, { geo: hd }]), atlasMaterial({ color: 0xffffff }), {});
    },
    update: function (p, list, ctx) {
      ensure(p, list.length);
      list.forEach(function (e, i) {
        var s = (e.item.size || 1) * e.scale;
        put(p, i, e.x, e.y, e.z, 0, s, s, s, colOf(ctx, e.item.color || "accent", [0.5, 0.1, 0.05]), null, e.alpha);
      });
      finish(p, list.length);
    },
  };

  // 윗면 둥근 표(그림)
  markerDefs.badge = {
    create: function (ctx) {
      var T = ctx.THREE;
      var g = new T.CylinderGeometry(0.16, 0.16, 0.04, 16);
      g.translate(0, 0.02, 0);
      // 윗면 uv 를 원 안 0..1 로
      return pool(ctx, g, atlasMaterial({ color: 0xffffff }), { order: 3 });
    },
    update: function (p, list, ctx) {
      ensure(p, list.length);
      list.forEach(function (e, i) {
        var gl = ctx.atlas.glyph(e.item.glyph || "dot");
        if (p.mat.map !== gl.tex) { p.mat.map = gl.tex; p.mat.needsUpdate = true; }
        var s = (e.item.size || 1) * e.scale;
        put(p, i, e.x, e.y + 0.01, e.z, 0, s, s, s, colOf(ctx, e.item.color || "paper", [1, 1, 1]), gl.rect, e.alpha);
      });
      finish(p, list.length);
    },
  };

  // 엇갈린 칼(공격 목표)
  markerDefs.swords = {
    create: function (ctx) {
      var T = ctx.THREE;
      var a = new T.BoxGeometry(0.05, 0.02, 0.5);
      a.rotateY(Math.PI / 4);
      var b = new T.BoxGeometry(0.05, 0.02, 0.5);
      b.rotateY(-Math.PI / 4);
      var g = mergeGeos([{ geo: a }, { geo: b }]);
      g.translate(0, 0.35, 0);
      return pool(ctx, g, atlasMaterial({ color: 0xffffff }), {});
    },
    update: function (p, list, ctx) {
      ensure(p, list.length);
      list.forEach(function (e, i) {
        var s = (e.item.size || 1) * e.scale;
        put(p, i, e.x, e.y, e.z, 0, s, s, s, colOf(ctx, e.item.color || "ganju", [0.7, 0.2, 0.1]), null, e.alpha, -0.5);
      });
      finish(p, list.length);
    },
  };

  return {
    create: create,
    registerMarker: function (kind, def) {
      markerDefs[kind] = def;
    },
    markerKinds: function () {
      return Object.keys(markerDefs);
    },
    _mergeGeos: mergeGeos,
  };
});
