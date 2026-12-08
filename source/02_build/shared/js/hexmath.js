/* hexmath.js — 육각 좌표 계산 (pointy-top, odd-r offset; 01_plan.md C2)
 * 월드 단위: 기본 D = 1 (이웃 칸 중심 사이 거리). km 로 쓰려면 D = meta.hexKm.
 *   cellToWorld(col,row,D) → {x,z}       x = col·D + (row 홀수? D/2 : 0), z = row·D·√3/2
 *   worldToCell(x,z,D)     → {col,row}   (반올림 — 픽킹용)
 *   offsetToCube(col,row)  → {q,r,s}     cubeToOffset(q,r) → {col,row}
 *   cubeRound(q,r)         → {q,r,s}     distance(c1,r1,c2,r2) → 칸 수
 *   neighbors(col,row)     → [[col,row]×6]  순서: 동, 서, 북동, 북서, 남동, 남서
 *   corners(x,z,size)      → [[x,z]×6]   size = 중심→꼭짓점(= D/√3). 0번 = 위(북, z 작은 쪽) 꼭짓점에서 시계 방향
 *   lonlatToWorld(lon,lat,meta,D) → {x,z}    worldToLonLat(x,z,meta,D) → {lon,lat}
 *   EDGE[dir] = [꼭짓점 a, b] — neighbors 순서 dir 쪽 변의 두 꼭짓점 번호(corners 기준)
 *   SQ3, size(D)
 */
K.define("hexmath", function (K) {
  "use strict";
  var SQ3 = Math.sqrt(3);
  function cellToWorld(col, row, D) {
    D = D || 1;
    return { x: col * D + (row & 1 ? D / 2 : 0), z: (row * D * SQ3) / 2 };
  }
  function offsetToCube(col, row) {
    var q = col - (row - (row & 1)) / 2;
    return { q: q, r: row, s: -q - row };
  }
  function cubeToOffset(q, r) {
    return { col: q + (r - (r & 1)) / 2, row: r };
  }
  function cubeRound(q, r) {
    var s = -q - r;
    var rq = Math.round(q), rr = Math.round(r), rs = Math.round(s);
    var dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
    if (dq > dr && dq > ds) rq = -rr - rs;
    else if (dr > ds) rr = -rq - rs;
    else rs = -rq - rr;
    return { q: rq, r: rr, s: rs };
  }
  function worldToCell(x, z, D) {
    D = D || 1;
    var size = D / SQ3;
    var q = ((SQ3 / 3) * x - z / 3) / size;
    var r = ((2 / 3) * z) / size;
    var c = cubeRound(q, r);
    return cubeToOffset(c.q, c.r);
  }
  function distance(c1, r1, c2, r2) {
    var a = offsetToCube(c1, r1), b = offsetToCube(c2, r2);
    return (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.s - b.s)) / 2;
  }
  var NE = [[1, 0], [-1, 0], [0, -1], [-1, -1], [0, 1], [-1, 1]];
  var NO = [[1, 0], [-1, 0], [1, -1], [0, -1], [1, 1], [0, 1]];
  function neighbors(col, row) {
    var d = row & 1 ? NO : NE;
    var out = [];
    for (var i = 0; i < 6; i++) out.push([col + d[i][0], row + d[i][1]]);
    return out;
  }
  function corners(x, z, size) {
    var out = [];
    for (var i = 0; i < 6; i++) {
      var a = (Math.PI / 180) * (-90 + 60 * i);
      out.push([x + size * Math.cos(a), z + size * Math.sin(a)]);
    }
    return out;
  }
  function lonlatToWorld(lon, lat, meta, D) {
    var s = (D || 1) / meta.hexKm;
    return { x: (lon - meta.lon0) * meta.kx * s, z: (meta.latTop - lat) * meta.ky * s };
  }
  function worldToLonLat(x, z, meta, D) {
    var s = (D || 1) / meta.hexKm;
    return { lon: x / s / meta.kx + meta.lon0, lat: meta.latTop - z / s / meta.ky };
  }
  return {
    SQ3: SQ3,
    EDGE: [[1, 2], [4, 5], [0, 1], [5, 0], [2, 3], [3, 4]],
    size: function (D) { return (D || 1) / SQ3; },
    cellToWorld: cellToWorld,
    worldToCell: worldToCell,
    offsetToCube: offsetToCube,
    cubeToOffset: cubeToOffset,
    cubeRound: cubeRound,
    distance: distance,
    neighbors: neighbors,
    corners: corners,
    lonlatToWorld: lonlatToWorld,
    worldToLonLat: worldToLonLat,
  };
});
