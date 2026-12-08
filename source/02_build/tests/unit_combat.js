/* 전투식·미리 보기 범위·원거리·점령·도읍 함락 (01_plan 4.11) */
"use strict";
const { E, K } = require("./harness.js")();
const { ok, eq, done } = require("./t.js");
const S = K.require("eng.state"), CB = K.require("eng.combat");
const W = E.W();
let st = E.newGame({ seed: 5 });
const cap = st.factions[0].capital;
const target = W.land[cap].find(c => st.owner[c] < 0);
const inf = st.units.find(u => u.f === 0);
let inRange = 0, total = 0;
for (let k = 0; k < 300; k++) {
  const s = E.clone(st); s.rng = (k * 2654435761) >>> 0;
  const u = S.unitById(s, inf.id);
  u.hp = 3 + (k % 8); s.ghp[target] = 2 + (k % 9);
  const p = E.previewCombat(s, u.id, target);
  if (!p.ok) { ok(false, "미리 보기 실패 " + p.why); break; }
  const hp0 = s.ghp[target], uhp0 = u.hp;
  const r = E.applyMut(s, { type: "attack", f: 0, unit: u.id, city: target });
  if (!r.ok) { ok(false, "공격 실패 " + r.why); break; }
  const rec = r.events.find(e => e.type === "combat");
  total++;
  if (rec.defDmg >= p.def.min && rec.defDmg <= p.def.max && rec.atkDmg >= p.atk.min && rec.atkDmg <= p.atk.max) inRange++;
  else console.log("  범위 밖", JSON.stringify(p.def), JSON.stringify(p.atk), rec.defDmg, rec.atkDmg);
  if (rec.ghp === 0 && !rec.atkKilled) ok(s.owner[target] === 0, "수비대 0 + 근접 생존 → 점령");
  void hp0; void uhp0;
}
eq(inRange, total, "미리 보기 범위 안에 실제 결과(300번)");

// 원거리: 반격 없음, 점령 못 함
st = E.newGame({ seed: 5 });
const art = S.addUnit(st, 0, "art", cap); art.mv = 1;
st.ghp[target] = 1;
let p = E.previewCombat(st, art.id, target);
eq([p.atk.min, p.atk.max], [0, 0], "원거리 공격자 피해 0");
let r = E.applyMut(st, { type: "attack", f: 0, unit: art.id, city: target });
ok(r.ok && st.owner[target] === -1 && st.ghp[target] === 0, "포병은 수비대를 0으로 만들어도 점령 못 함");
const inf2 = st.units.find(u => u.f === 0 && u.t === "inf");
p = E.previewCombat(st, inf2.id, target);
eq(p.kind, "capture", "수비대 0이면 점령 미리 보기");
r = E.applyMut(st, { type: "attack", f: 0, unit: inf2.id, city: target });
ok(r.ok && st.owner[target] === 0 && S.unitById(st, inf2.id).at === target, "근접 부대 진입 → 점령");

// 전쟁 아닌 세력 고을은 칠 수 없음, 선전포고 뒤 가능 / 부대가 있으면 부대 먼저
st = E.newGame({ seed: 5 });
const enemyCity = W.land[cap].find(c => st.owner[c] < 0);
st.owner[enemyCity] = 3; st.ghp[enemyCity] = 8;
const rel = S.rel(st, 0, 3); rel.contact = true; rel.st = "peace";
const a0 = st.units.find(u => u.f === 0);
eq(E.previewCombat(st, a0.id, enemyCity).why, "notAtWar", "평화 중엔 공격 불가");
r = E.applyMut(st, { type: "declareWar", f: 0, to: 3 });
ok(r.ok && rel.st === "war", "선전포고");
const def = S.addUnit(st, 3, "inf", enemyCity);
p = E.previewCombat(st, a0.id, enemyCity);
ok(p.kind === "unit" && p.defender.id === def.id, "부대가 있으면 부대를 먼저 침");
ok(p.mods.def.some(m => m.src === "도읍") === false, "도읍 아님");

// 도읍 함락: 첫 도읍이면 엽전 +30, 도읍 옮김 + 백호 고유 +10
st = E.newGame({ seed: 5 });
const bk = 2, hy = 0, hcap = st.factions[hy].capital;
const near = W.land[hcap][0];
st.owner[near] = bk; st.owner[W.land[hcap][1]] = hy;
S.rel(st, bk, hy).contact = true; S.rel(st, bk, hy).st = "war";
st.units = st.units.filter(u => !(u.f === hy && u.at === hcap));
st.ghp[hcap] = 0;
const atk = S.addUnit(st, bk, "inf", near); atk.mv = 1;
st.cur = bk;
const g0 = st.factions[bk].gold;
r = E.applyMut(st, { type: "attack", f: bk, unit: atk.id, city: hcap });
ok(r.ok && st.owner[hcap] === bk, "첫 도읍 점령");
eq(st.factions[bk].gold - g0, 30 + 10, "첫 도읍 +30, 백호 점령 +10");
ok(st.factions[hy].capital !== hcap && st.owner[st.factions[hy].capital] === hy, "피점령 세력 도읍 이전");
eq(st.factions[hy].firstCapital, hcap, "정복 판정은 첫 도읍 기준(그대로)");
done("unit_combat");
