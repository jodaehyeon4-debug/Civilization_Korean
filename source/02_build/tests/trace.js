/* tests/trace.js — 승리를 끈 채로 판을 돌려 턴별 지표를 본다(균형 조정용).
 *   node tests/trace.js [--games 6] [--turns 10,20,30,40,45] */
"use strict";
const H = require("./harness.js");
const { E, K } = H();
const RU = E.rules;
const args = process.argv.slice(2);
function arg(k, d) { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; }
const N = +arg("games", 6), MARK = arg("turns", "10,20,30,40,45").split(",").map(Number), MODE = arg("mode", "standard");
const V = RU.VICTORY[MODE === "quick" ? "quick" : "standard"];
const save = Object.assign({}, V);
Object.assign(V, { culture: 1e9, econGold: 1e9, satellite: 1e9 });
const TR = K.require("eng.trade"), CU = K.require("eng.culture");
const acc = {};
for (let seed = 1; seed <= N; seed++) {
  let st = E.newGame({ seed, mode: MODE });
  while (st.phase !== "over") {
    const before = st.turn;
    st = E.ai.runTurn(st, { inPlace: true, force: true }).state;
    if (st.turn !== before && MARK.includes(before)) {
      st.factions.forEach((F, f) => {
        const k = before + ":" + F.id; const a = acc[k] = acc[k] || { n: 0, c: 0, cs: 0, g: 0, r: 0, m: 0, t: 0, era: 0, w: 0, inc: 0, ic: 0, sc: 0, u: 0 };
        a.n++; a.c += st.owner.filter(o => o === f).length; a.cs += CU.cultureScore(st, f); a.g += F.tot.gold;
        a.r += st.routes.filter(r => r.f === f).length; a.m += TR.monopolies(st, f).length; a.t += Object.keys(F.techs).length;
        a.era += F.era; a.w += CU.wondersOf(st, f); a.inc += (F.lastIncome || {}).gold || 0; a.ic += (F.lastIncome || {}).cult || 0; a.sc += (F.lastIncome || {}).sci || 0;
        a.p = (a.p||0) + ((F.lastIncome || {}).prod || 0); a.u += st.units.filter(u => u.f === f && u.t !== "merchant").length;
      });
    }
  }
}
Object.assign(V, save);
console.log("turn faction     cities cultScore cumGold routes mono techs era wonders | gold/t cult/t sci/t prod/t units");
for (const t of MARK) for (const f of RU.FACTION_ORDER) {
  const a = acc[t + ":" + f]; if (!a) continue; const n = a.n;
  console.log(`${String(t).padStart(3)} ${f.padEnd(12)} ${(a.c / n).toFixed(1).padStart(5)} ${(a.cs / n).toFixed(0).padStart(7)} ${(a.g / n).toFixed(0).padStart(7)} ${(a.r / n).toFixed(1).padStart(5)} ${(a.m / n).toFixed(1).padStart(4)} ${(a.t / n).toFixed(1).padStart(5)} ${(a.era / n).toFixed(1)} ${(a.w / n).toFixed(1).padStart(4)} | ${(a.inc / n).toFixed(0).padStart(4)} ${(a.ic / n).toFixed(0).padStart(4)} ${(a.sc / n).toFixed(0).padStart(4)} ${(a.p / n).toFixed(0).padStart(4)} ${(a.u / n).toFixed(1)}`);
}
