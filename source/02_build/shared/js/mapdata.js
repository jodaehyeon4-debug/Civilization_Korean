/* mapdata.js — map.pack + graph 해석 (01_plan.md C2)
 *   var MD = K.require("mapdata")
 *   var map = MD.load({pack, graph})          // 객체(JSON 해석된 것). MD.current 에도 저장
 *   var map = MD.loadFromDom("d-map", "d-graph") // <script type="application/json" id=…> 에서
 *
 * map 객체
 *   meta                         korea_hex meta (+ n)
 *   n                            셀 수
 *   cells = {col,row,terrain,coast,elev: Uint8Array, unit: Int16Array(-1 = 바다/지도 밖)}
 *       terrain: 0큰바다 1얕은바다 2평야 3언덕 4산지 5높은산 6지도 밖 땅(휴전선 북쪽)
 *   T = {DEEP:0, SHALLOW:1, PLAIN:2, HILL:3, MOUNT:4, HIGH:5, OUT:6}
 *   units[i] = {id,key,name,sido,seat:[col,row],tiles, adj(=graph.land[i]), seatCell}
 *   unitByKey[key] → id
 *   unitCells[i]  → Int32Array(셀 번호)
 *   graph                        graph.json 원본
 *   cellAt(col,row) → 셀 번호 | -1
 *   cellNeighbors(c) → [셀 번호|-1 ×6]  (hexmath.neighbors 순서)
 *   neighbors(i, opts) → [고을 id]  opts = {land:true, strait:true, sea:false, far:false,
 *                                          ktx:[id…]|null, air:[id…]|null, detail:false}
 *        detail:true 이면 [{id, via:"land"|"strait"|"sea"|"far"|"ktx"|"air", steps?}]
 *   bfs(from, opts) → {dist:Int16Array(-1 = 못 감), prev:Int16Array}
 *        opts 는 neighbors 옵션 + cost(via, a, b) → 비용(없으면 1), max(최대 비용), from 은 id 또는 [id…]
 */
K.define("mapdata", function (K) {
  "use strict";
  var T = { DEEP: 0, SHALLOW: 1, PLAIN: 2, HILL: 3, MOUNT: 4, HIGH: 5, OUT: 6 };

  function b64(s) {
    var bin = atob(s);
    var a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }

  function load(src) {
    var pack = src.pack, graph = src.graph || null;
    var meta = pack.meta;
    var col = b64(pack.cells.col), row = b64(pack.cells.row), tc = b64(pack.cells.tc);
    var u1 = b64(pack.cells.unit), elev = b64(pack.cells.elev);
    var n = col.length;
    var terrain = new Uint8Array(n), coast = new Uint8Array(n), unit = new Int16Array(n);
    var ncol = meta.ncol, nrow = meta.nrow;
    var grid = new Int32Array(ncol * nrow).fill(-1);
    var U = pack.units.length;
    var counts = new Int32Array(U);
    for (var i = 0; i < n; i++) {
      terrain[i] = tc[i] & 15;
      coast[i] = (tc[i] >> 4) & 1;
      unit[i] = u1[i] - 1;
      grid[row[i] * ncol + col[i]] = i;
      if (unit[i] >= 0) counts[unit[i]]++;
    }
    var unitCells = [];
    for (var u = 0; u < U; u++) unitCells.push(new Int32Array(counts[u]));
    var fill = new Int32Array(U);
    for (i = 0; i < n; i++) if (unit[i] >= 0) unitCells[unit[i]][fill[unit[i]]++] = i;

    function cellAt(c, r) {
      if (c < 0 || r < 0 || c >= ncol || r >= nrow) return -1;
      return grid[r * ncol + c];
    }
    var HM = K.require("hexmath");
    function cellNeighbors(ci) {
      var nb = HM.neighbors(col[ci], row[ci]);
      var out = new Array(6);
      for (var k = 0; k < 6; k++) out[k] = cellAt(nb[k][0], nb[k][1]);
      return out;
    }

    var units = pack.units.map(function (x, id) {
      var o = {};
      for (var k in x) o[k] = x[k];
      o.adj = graph ? graph.land[id] : [];
      o.seatCell = cellAt(x.seat[0], x.seat[1]);
      return o;
    });
    var unitByKey = Object.create(null);
    units.forEach(function (x) { unitByKey[x.key] = x.id; });

    // 그래프 인접 목록 미리 만들기
    var straitN = [], farN = [];
    for (u = 0; u < U; u++) { straitN.push([]); farN.push([]); }
    (graph ? graph.strait : pack.straits || []).forEach(function (p) {
      straitN[p[0]].push(p[1]);
      straitN[p[1]].push(p[0]);
    });
    if (graph && graph.far) graph.far.forEach(function (f) {
      farN[f.a].push(f.b);
      farN[f.b].push(f.a);
    });

    function neighbors(i, opts) {
      opts = opts || {};
      var seen = Object.create(null);
      var out = [];
      var detail = !!opts.detail;
      function add(j, via, steps) {
        if (j === i || seen[j]) return;
        seen[j] = 1;
        out.push(detail ? (steps ? { id: j, via: via, steps: steps } : { id: j, via: via }) : j);
      }
      var k;
      if (opts.land !== false) units[i].adj.forEach(function (j) { add(j, "land"); });
      if (opts.strait !== false) straitN[i].forEach(function (j) { add(j, "strait"); });
      if (opts.sea && graph) {
        var s = graph.sea[i], st = graph.seaSteps[i];
        for (k = 0; k < s.length; k++) add(s[k], "sea", st[k]);
      }
      if (opts.far) farN[i].forEach(function (j) { add(j, "far"); });
      [["ktx", opts.ktx], ["air", opts.air]].forEach(function (p) {
        var list = p[1];
        if (list && list.indexOf(i) >= 0) list.forEach(function (j) { add(j, p[0]); });
      });
      return out;
    }

    function bfs(from, opts) {
      opts = opts || {};
      var dist = new Int16Array(U).fill(-1);
      var prev = new Int16Array(U).fill(-1);
      var cost = opts.cost;
      var max = opts.max === undefined ? 32767 : opts.max;
      var nopts = {};
      for (var k in opts) nopts[k] = opts[k];
      nopts.detail = true;
      var starts = Array.isArray(from) ? from : [from];
      // 다익스트라(비용이 작아 단순 배열 큐로 충분)
      var open = [];
      starts.forEach(function (s) { dist[s] = 0; open.push(s); });
      while (open.length) {
        var bi = 0;
        for (var q = 1; q < open.length; q++) if (dist[open[q]] < dist[open[bi]]) bi = q;
        var a = open[bi];
        open[bi] = open[open.length - 1];
        open.pop();
        var nb = neighbors(a, nopts);
        for (var t = 0; t < nb.length; t++) {
          var b = nb[t].id;
          var c = cost ? cost(nb[t].via, a, b, nb[t]) : 1;
          if (c === null || c === undefined || c < 0 || c === Infinity) continue;
          var d = dist[a] + c;
          if (d > max) continue;
          if (dist[b] < 0 || d < dist[b]) {
            if (dist[b] < 0) open.push(b);
            dist[b] = d;
            prev[b] = a;
          }
        }
      }
      return { dist: dist, prev: prev };
    }

    var map = {
      meta: meta,
      n: n,
      T: T,
      cells: { col: col, row: row, terrain: terrain, coast: coast, unit: unit, elev: elev },
      units: units,
      unitByKey: unitByKey,
      unitCells: unitCells,
      graph: graph,
      cellAt: cellAt,
      cellNeighbors: cellNeighbors,
      neighbors: neighbors,
      bfs: bfs,
    };
    api.current = map;
    K.bus.emit("map:loaded", map);
    return map;
  }

  function readJSON(id) {
    var node = document.getElementById(id);
    if (!node) throw new Error("데이터 블록이 없어요: #" + id);
    return JSON.parse(node.textContent);
  }

  var api = {
    T: T,
    current: null,
    load: load,
    loadFromDom: function (mapId, graphId) {
      return load({ pack: readJSON(mapId || "d-map"), graph: graphId === null ? null : readJSON(graphId || "d-graph") });
    },
  };
  return api;
});
