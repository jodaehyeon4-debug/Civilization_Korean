/* 산출식: JS 이식(yields.deriveGame) = derive_yields.py 결과(cities.json game) — 167고을 전부 + SCHEMA 예시 */
"use strict";
const { E, K, data } = require("./harness.js")();
const { ok, eq, done } = require("./t.js");
const Y = K.require("eng.yields");
let same = 0;
data.cities.forEach((c, i) => {
  ok(c.game && typeof c.game.food === "number", c.key + " game 블록 있음");
  const g = Y.deriveGame(c, data.graph.terr[i], !!data.graph.coast[i]);
  const s1 = JSON.stringify(g), s2 = JSON.stringify(c.game);
  if (s1 === s2) same++; else console.log("  다름", c.key, s1, s2);
});
eq(same, 167, "deriveGame = derive_yields.py (167고을)");
const by = k => data.cities.find(c => c.key === k).game;
const pick = g => [g.food, g.prod, g.gold, g.cult, g.sci];
eq(pick(by("36-보성군")), [4, 1, 3, 3, 0], "SCHEMA 예시 보성군");
eq(pick(by("11-서울")), [3, 1, 7, 6, 3], "SCHEMA 예시 서울");
eq(by("36-보성군").why.food, ["평야 48%", "언덕 38%", "밭농사·과수", "어업·양식"], "보성 식량 근거");
// 엔진 세계도 같은 값
const W = E.W();
ok(W.city.every((c, i) => c.y.food === data.cities[i].game.food && c.y.sci === data.cities[i].game.sci), "세계 W가 game 블록 사용");
// 도읍 최소 보장 + 근거 내역
const st = E.newGame({ seed: 1 });
st.factions.forEach((F, f) => {
  const y = E.cityYield(st, f, F.capital);
  ["food", "prod", "gold", "cult", "sci"].forEach(k => {
    ok(y[k] >= E.rules.START.capMin[k] || k === "food" , `${F.id} 도읍 ${k} ≥ 최소`);
    const sum = y.items.filter(x => x.k === k).reduce((a, x) => a + x.v, 0);
    eq(sum, y[k], `${F.id} ${k} 근거 합 = 값`);
  });
});
// 출발 보정: 둘레 가치가 가장 큰 세력은 보너스 0
const rv = st.factions.map(F => F.startRV); const mx = Math.max(...rv);
st.factions.forEach(F => { if (F.startRV === mx) eq(F.capBonus, {}, F.id + " 최대 둘레 가치 → 보정 없음"); else ok(Object.keys(F.capBonus).length > 0, F.id + " 보정 받음"); });
done("unit_yields");
