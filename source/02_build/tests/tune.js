/* tests/tune.js — 승리를 끄고 45턴까지 둔 기록으로 승리 기준값을 고른다(균형 조정 도구).
 *   node tests/tune.js [--games 30] [--mode standard] [--preset sabang]
 * 판마다 세력별 턴 기록(문화 점수·유산·누적 엽전·무역로·독점·인공위성·첫 도읍 수)을 모으고,
 * 후보 기준값마다 "먼저 닿은 세력이 이긴다(같은 턴이면 정복>과학>문화>경제, 아무도 없으면 점수)"로 다시 판정해
 * 세력 최대 승률·평균 종료 턴·승리 종류 수를 보여 준다. */
"use strict";
const H = require("./harness.js");
const { E, K } = H();
const RU = E.rules;
const args = process.argv.slice(2);
function arg(k, d) { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; }
const N = +arg("games", 30), MODE = arg("mode", "standard"), PRESET = arg("preset", "sabang");
const CU = K.require("eng.culture"), TR = K.require("eng.trade"), VI = K.require("eng.victory");
const M = RU.MODES[MODE];
const games = [];
M.scoreOnly = true;
for (let seed = 1; seed <= N; seed++) {
  let st = E.newGame({ seed, mode: MODE, preset: PRESET });
  const ser = st.factions.map(() => []);
  while (st.phase !== "over") {
    const t = st.turn, cur = st.cur;
    st = E.ai.runTurn(st, { inPlace: true, force: true }).state;
    if (st.turn !== t || st.phase === "over") {
      st.factions.forEach((F, f) => {
        const others = st.factions.filter((o, i) => i !== f);
        ser[f].push({ t, cs: CU.cultureScore(st, f), w: CU.wondersOf(st, f), g: F.tot.gold, r: st.routes.filter(r => r.f === f && !r.off).length,
          m: TR.monopolies(st, f).length, sat: F.satellite ? 1 : 0, cap: others.filter(o => st.owner[o.firstCapital] === f).length, alive: F.alive,
          sc: VI.score(st, f).total, gold: F.gold, satReady: !!F.techs[24], c: st.owner.filter(o => o === f).length });
      });
    }
    void cur;
  }
  games.push(ser);
}
M.scoreOnly = false;
const names = RU.FACTION_ORDER;
function judge(th) {
  const wins = [0, 0, 0, 0], types = {}; let tsum = 0;
  for (const ser of games) {
    let res = null;
    const T = ser[0].length;
    for (let i = 0; i < T && !res; i++) {
      let best = null;
      for (let f = 0; f < 4; f++) {
        const x = ser[f][i]; if (!x || !x.alive) continue;
        // 경제: 조건 충족 다음 턴에 박람회(엽전이 있으면)
        const prev = ser[f][i - 1];
        const econ = x.g >= th.g && x.r >= th.r && x.m >= th.m;
        const cands = [];
        if (x.cap >= 2 || x.c >= (th.dom || 999)) cands.push(0);
        if (x.sat && th.sci) cands.push(1);
        if (x.cs >= th.cs && x.w >= th.w) cands.push(2);
        if (econ) cands.push(3);
        if (!cands.length) continue;
        const r = Math.min(...cands);
        if (!best || r < best.r || (r === best.r && x.sc > best.sc)) best = { f, r, sc: x.sc };
      }
      if (best) res = { f: best.f, type: ["conquest", "science", "culture", "economy"][best.r], t: ser[0][i].t };
    }
    if (!res) {
      let bf = 0; for (let f = 1; f < 4; f++) if (ser[f][T - 1].sc > ser[bf][T - 1].sc) bf = f;
      res = { f: bf, type: "score", t: ser[0][T - 1].t };
    }
    wins[res.f]++; types[res.type] = (types[res.type] || 0) + 1; tsum += res.t;
  }
  return { wins, types, avgT: tsum / games.length, maxShare: Math.max(...wins) / games.length };
}
// 세력별 도달 턴 요약
function firstTurn(f, pred) { const r = games.map(s => { const x = s[f].find(pred); return x ? x.t : null; }); const ok = r.filter(x => x != null); return ok.length ? (ok.reduce((a, b) => a + b, 0) / ok.length).toFixed(1) + ` [${Math.min(...ok)}~${Math.max(...ok)}] (${ok.length}/${games.length})` : "-"; }
const V = K.require("eng.victory").thresholds({ mode: MODE, preset: PRESET });
console.log("지금 기준", JSON.stringify(V));
for (let f = 0; f < 4; f++) {
  console.log(names[f].padEnd(12), "인공위성", firstTurn(f, x => x.sat), " 문화", firstTurn(f, x => x.cs >= V.culture && x.w >= V.cultureWonders),
    " 경제", firstTurn(f, x => x.g >= V.econGold && x.r >= V.econRoutes && x.m >= V.econMono), " 첫도읍3", firstTurn(f, x => x.cap >= 3));
}
const DOM0 = Math.ceil(167 * (V.conquestShare || RU.VICTORY.conquestShare) - 1e-9);
for (let f = 0; f < 4; f++) console.log(names[f].padEnd(12), "고을 " + DOM0 + "곳", firstTurn(f, x => x.c >= DOM0), " 도읍2", firstTurn(f, x => x.cap >= 2));
console.log("지금 기준 판정:", JSON.stringify(judge({ cs: V.culture, w: V.cultureWonders, g: V.econGold, r: V.econRoutes, m: V.econMono, expo: V.expo, sci: true, dom: DOM0 })));
const out = [];
const CS = (arg("cs", "") || "").split(",").filter(Boolean).map(Number);
const Q = MODE === "quick";
const DOM = (arg("dom", "") || "").split(",").filter(Boolean).map(Number);
const csL = CS.length ? CS : Q ? [2000, 2400, 2800, 3200, 3600] : [4500, 5000, 5500, 6000, 6500, 7000];
const GL = (arg("g", "") || "").split(",").filter(Boolean).map(Number);
const gL = GL.length ? GL : Q ? [2500, 3000, 3500, 4000, 4500] : [8500, 9500, 10500, 11500];
for (const dom of (DOM.length ? DOM : [999])) for (const cs of csL) for (const w of (Q ? [2, 3] : [3])) for (const g of gL) for (const r of (Q ? [5, 7, 9] : [10, 14])) for (const m of (Q ? [2, 3, 4] : [3, 5])) {
  const j = judge({ cs, w, g, r, m, sci: true, dom });
  out.push({ dom, cs, w, g, r, m, ...j });
}
const key = o => Math.max(0, o.maxShare - 0.36) * 100 + Math.abs(o.avgT - (Q ? 25 : 39)) - Object.keys(o.types).length * 0.5;
out.sort((a, b) => key(a) - key(b));
console.log("후보 상위 12:");
for (const o of out.slice(0, 12)) console.log(JSON.stringify(o));
const minT = +arg("minT", 0);
const maxS = +arg("maxShare", 0);
if (maxS) { console.log("최대 승률 <= " + maxS + " 중 백호(공격형) 승 많은 순:"); for (const o of out.filter(o => o.maxShare <= maxS).sort((a, b) => b.wins[2] - a.wins[2] || b.avgT - a.avgT).slice(0, 12)) console.log(JSON.stringify(o)); }
if (minT) { console.log("평균 종료 턴 >= " + minT + " 중 상위:"); for (const o of out.filter(o => o.avgT >= minT).slice(0, 12)) console.log(JSON.stringify(o)); }
