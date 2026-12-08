/* tests/sim.js — AI 4좌석 자동 대국 (01_plan 앱2 6장 완료 기준)
 *   node tests/sim.js [--games 50] [--mode standard|quick] [--preset sabang|inland|random] [--diff normal] [--report] [--verbose]
 *   --report 이면 tests/sim_last.json 을 새로 쓴다.
 *   --from S : 시드 S..S+N−1 (기본 1)
 *   --score-mode : VICTORY.scoreMode[모드]를 점수식으로(victory.js 연결 전 확인용)
 *   --set 경로=값[,경로=값…] : 실험용으로 rules 수치를 잠깐 바꿈(파일은 안 바뀜). 예) --set GOODS_SET.cult=2,VICTORY.lesson.culture=1800
 *   --mode grand [--nolimit] : 큰 판(90턴) / 턴 제한 없음(즉시 승리까지, 200턴 안전장치)
 * 판마다: 시드 1..N, 사람 0 + AI 4. 기록: 승리 세력·종류·턴, AI 한 턴 계산 시간, 예외, 결정성(같은 시드 두 번·행동 재생 해시). */
"use strict";
const path = require("path"), fs = require("fs");
const H = require("./harness.js");
const args = process.argv.slice(2);
function arg(k, d) { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; }
const N = +arg("games", 50), S0 = +arg("from", 1), MODE = arg("mode", "standard"), PRESET = arg("preset", "sabang"), DIFF = arg("diff", "normal");
const NOLIMIT = args.includes("--nolimit");
const { E } = H();
const RU = E.rules;
applySet(RU, arg("set", ""));
// --score-mode : rules VICTORY.scoreMode[모드](수업 판 점수식)를 이 실행의 점수식으로 씀 — victory.js가 scoreMode를 읽기 전 확인용(한 모드만 도는 실행이라 같은 결과)
if (args.includes("--score-mode") && RU.VICTORY.scoreMode && RU.VICTORY.scoreMode[MODE]) { RU.VICTORY.score = RU.VICTORY.scoreMode[MODE]; console.log("--score-mode", MODE, JSON.stringify(RU.VICTORY.score)); }
// --set 경로=값 (여러 개는 쉼표, 경로는 rules 묶음 기준 점 표기) — 실험용, 파일은 그대로
function applySet(R, spec) {
  if (!spec) return;
  spec.split(",").filter(Boolean).forEach(kv => {
    const [p, v] = kv.split("="), ks = p.split("."); let o = R;
    for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null) throw new Error("--set 경로 없음: " + p); o = o[ks[i]]; }
    o[ks[ks.length - 1]] = v === "true" ? true : v === "false" ? false : isNaN(+v) ? v : +v;
  });
  console.log("--set", spec);
}

function playOne(seed, recordActions) {
  let st = E.newGame({ seed, mode: MODE, preset: PRESET, difficulty: DIFF, noLimit: NOLIMIT || undefined });
  const init = recordActions ? E.clone(st) : null;
  const actions = [];
  const times = [];
  let guard = 0;
  while (st.phase !== "over") {
    if (++guard > Math.max(400, (st.limits.turns + 2) * st.factions.length + 40)) throw new Error("턴이 끝나지 않아요(무한 루프 의심) seed " + seed);
    const r = E.ai.runTurn(st, { inPlace: true, force: true });
    times.push(r.ms);
    if (recordActions) for (const a of r.actions) actions.push(a);
    st = r.state;
  }
  return { st, times, init, actions };
}

const res = { games: 0, errors: [], wins: {}, types: {}, turns: [], times: [], byFaction: {}, cities: {}, wars: 0, routes: [], techs: [] };
RU.FACTION_ORDER.forEach(f => { res.wins[f] = 0; res.byFaction[f] = { cities: 0, score: 0, routes: 0, techs: 0, cult: 0, gold: 0, wonders: 0, eliminated: 0 }; });
const t0 = Date.now();
for (let seed = S0; seed < S0 + N; seed++) {
  try {
    const g = playOne(seed, false);
    const st = g.st, w = st.winner;
    res.games++;
    res.wins[st.factions[w.f].id]++;
    res.types[w.type] = (res.types[w.type] || 0) + 1;
    res.turns.push(st.turn);
    res.times.push(...g.times);
    st.factions.forEach((F, f) => {
      const b = res.byFaction[F.id];
      b.cities += st.owner.filter(o => o === f).length;
      b.score += E.score(st, f).total; b.techs += Object.keys(F.techs).length;
      b.routes += st.routes.filter(r => r.f === f).length; b.cult += E.cultureScore(st, f); b.gold += F.tot.gold;
      b.wonders += Object.values(st.wonders).filter(c => st.owner[c] === f).length;
      if (!F.alive) b.eliminated++;
    });
    res.wars += st.stats.wars || 0; res.fcap = (res.fcap || 0) + (st.stats.factionCaptures || 0); res.ccap = (res.ccap || 0) + (st.stats.capitalCaptures || 0);
    if (args.includes("--verbose")) console.log(`seed ${seed}: ${st.factions[w.f].id} ${w.type} t${st.turn}  ` +
      st.factions.map((F, f) => `${F.id[0]}:${st.owner.filter(o => o === f).length}c/${Object.keys(F.techs).length}t/${E.cultureScore(st, f)}cs/${F.tot.gold}g/${E.score(st, f).total}`).join(" "));
  } catch (e) {
    res.errors.push({ seed, msg: String(e && e.stack || e).split("\n").slice(0, 4).join(" | ") });
    console.log("ERROR seed", seed, e && e.stack);
  }
}
const wall = (Date.now() - t0) / 1000;

// 결정성: 같은 시드 두 번 → 같은 해시, 행동 목록 재생(apply 복제 경로) → 같은 해시
const det = {};
try {
  const a = playOne(7, true), b = playOne(7, false);
  det.sameSeed = E.hash(a.st) === E.hash(b.st);
  let s = a.init;
  for (const act of a.actions) { const r = E.apply(s, act); if (!r.ok) throw new Error("재생 실패 " + JSON.stringify(act) + " " + r.why); s = r.state; }
  det.replay = E.hash(s) === E.hash(a.st);
  det.actions = a.actions.length;
  const sv = E.load(JSON.stringify(E.save(a.st)));
  det.saveLoad = sv.ok && E.hash(sv.state) === E.hash(a.st);
  det.saveKB = Math.round(JSON.stringify(E.save(a.st)).length / 1024);
} catch (e) { det.error = String(e && e.message || e); }

const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const tsorted = res.times.slice().sort((a, b) => a - b);
const p95 = tsorted[Math.floor(tsorted.length * 0.95)] || 0;
const out = {
  games: res.games, errors: res.errors.length, wins: res.wins, types: res.types,
  avgTurn: +avg(res.turns).toFixed(1), minTurn: Math.min(...res.turns), maxTurn: Math.max(...res.turns),
  aiMsAvg: +avg(res.times).toFixed(2), aiMsP95: +p95.toFixed(2), aiMsMax: +(tsorted[tsorted.length - 1] || 0).toFixed(2),
  warsPerGame: +(res.wars / Math.max(1, res.games)).toFixed(2), factionCapturesPerGame: +((res.fcap || 0) / Math.max(1, res.games)).toFixed(1), capitalCapturesTotal: res.ccap || 0, wall: +wall.toFixed(1), det
};
out.instantPct = +(100 * (res.games - (res.types.score || 0)) / Math.max(1, res.games)).toFixed(0);  // 즉시 승리(점수 결산 아님) 비율
console.log(JSON.stringify(out, null, 1));
console.log("세력별 평균(판 끝):");
for (const f of RU.FACTION_ORDER) {
  const b = res.byFaction[f], n = Math.max(1, res.games);
  console.log(`  ${f.padEnd(12)} 승 ${res.wins[f]} (${(100 * res.wins[f] / n).toFixed(0)}%)  고을 ${(b.cities / n).toFixed(1)}  기술 ${(b.techs / n).toFixed(1)}  무역로 ${(b.routes / n).toFixed(1)}  문화점수 ${(b.cult / n).toFixed(0)}  누적엽전 ${(b.gold / n).toFixed(0)}  유산 ${(b.wonders / n).toFixed(1)}  점수 ${(b.score / n).toFixed(0)}  탈락 ${b.eliminated}`);
}
if (res.errors.length) console.log(res.errors);
module.exports = { out, res };
if (args.includes("--report")) {
  fs.writeFileSync(path.join(__dirname, "sim_last.json"), JSON.stringify({ args: { N, MODE, PRESET, DIFF }, out, byFaction: res.byFaction }, null, 1));
}
