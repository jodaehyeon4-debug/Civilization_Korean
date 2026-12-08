/* rng.js — 결정적 난수 (01_plan.md C2)
 *   var R = K.require("rng")
 *   R.mulberry32(seed) → () => [0,1)        (닫힌 생성기, UI 장식용)
 *   R.seed(strOrNum)   → uint32 씨앗(문자열이면 해시)
 *   R.step(s)          → [value, s2]       순수 함수(상태 s 는 uint32)
 *   R.next(state)      → value             state.rng(uint32)를 읽고 state.rng 를 다음 값으로 바꿈(같은 state면 같은 결과)
 *   R.int(state, n)    → 0..n-1    R.pick(state, arr)    R.shuffle(state, arr) → 새 배열
 *   R.chance(state, p) → bool
 */
K.define("rng", function (K) {
  "use strict";
  function step(s) {
    s = (s + 0x6d2b79f5) >>> 0;
    var t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    var v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return [v, s];
  }
  function mulberry32(seed) {
    var s = seed >>> 0;
    return function () {
      var r = step(s);
      s = r[1];
      return r[0];
    };
  }
  function seed(x) {
    if (typeof x === "number") return x >>> 0;
    var str = String(x);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function next(state) {
    var r = step(state.rng >>> 0);
    state.rng = r[1];
    return r[0];
  }
  function int(state, n) {
    return Math.floor(next(state) * n);
  }
  function pick(state, arr) {
    return arr.length ? arr[int(state, arr.length)] : undefined;
  }
  function shuffle(state, arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = int(state, i + 1);
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }
  function chance(state, p) {
    return next(state) < p;
  }
  return { mulberry32: mulberry32, seed: seed, step: step, next: next, int: int, pick: pick, shuffle: shuffle, chance: chance };
});
