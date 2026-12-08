// "잘하는 사람" = AI 두뇌(force)로 사람 좌석을 둠 + 개척 퀴즈 quizP 확률 정답
//   node tests/human_sim_pro.js [--games 10] [--mode quick|lesson|standard] [--seat 0] [--quiz 80] [--diffs easy,normal] [--from 1] [--set 경로=값,…] [--score-mode] [--verbose]
const H = require("./harness.js");
const { E, K, data } = H();
const args = process.argv.slice(2);
function arg(k, d) { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; }
const NOLIMIT = args.includes("--nolimit");   // --mode grand --nolimit : 턴 제한 없음
const HS = +arg("seat", 0); const N = +arg("games", 10), MODE = arg("mode", "quick"), QP = +arg("quiz", 80);
// --set 경로=값[,…] : 실험용으로 rules 수치를 잠깐 바꿈(파일은 안 바뀜) — sim.js와 같음
(function applySet(R, spec) {
  if (!spec) return;
  spec.split(",").filter(Boolean).forEach(kv => {
    const [p, v] = kv.split("="), ks = p.split("."); let o = R;
    for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null) throw new Error("--set 경로 없음: " + p); o = o[ks[i]]; }
    o[ks[ks.length - 1]] = v === "true" ? true : v === "false" ? false : isNaN(+v) ? v : +v;
  });
  console.log("--set", spec);
})(E.rules, arg("set", ""));
// --score-mode : rules VICTORY.scoreMode[모드](수업 판 점수식)를 이 실행의 점수식으로 씀 — victory.js가 scoreMode를 읽기 전 확인용
if (args.includes("--score-mode") && E.rules.VICTORY.scoreMode && E.rules.VICTORY.scoreMode[MODE]) { E.rules.VICTORY.score = E.rules.VICTORY.scoreMode[MODE]; console.log("--score-mode", MODE, JSON.stringify(E.rules.VICTORY.score)); }
const DIFFS = arg("diffs", "easy,normal").split(",");   // --diffs easy | normal | easy,normal
const S0 = +arg("from", 1);                               // --from S : 시드 S..S+N−1
for (const diff of DIFFS) {
  const res = [];
  for (let seed = S0; seed < S0 + N; seed++) {
    let st = E.newGame({ seed, mode: MODE, preset: "sabang", difficulty: diff, noLimit: NOLIMIT || undefined, seats: ["hyeonmu","cheongryong","baekho","jujak"].map((id, i) => i === HS ? { faction: id, kind: "human", name: "아이" } : { faction: id, kind: "ai" }) });
    let guard = 0;
    while (st.phase !== "over" && guard++ < Math.max(600, (st.limits.turns + 2) * st.factions.length + 40)) {
      const f = st.cur;
      if (f === HS && st.factions[HS].alive) {
        if (st.phase === "choice") E.applyMut(st, { type: "eventChoice", f, choice: 1 });
        (E.legal(st, f).proposals || []).forEach(p => E.applyMut(st, { type: "respond", f, pid: p.id, accept: true }));
        const rnd = (K.require("rng").seed(st.seed + ":" + st.turn) % 100);
        // 개척 먼저(퀴즈)
        let L = E.legal(st, f), g = 0;
        while (L.settleLeft > 0 && L.settle.length && g++ < 4) {
          const F = st.factions[f]; const c = L.settle.filter(s => F.food >= s.food && F.gold >= s.gold).sort((a, b) => { const y = (x) => { const v = E.baseYield(x.city); return v.food + v.prod + v.gold + v.cult + v.sci; }; return y(b) - y(a); })[0]; if (!c) break;
          const q = data.cities[c.city].quiz[0];
          const r = E.applyMut(st, { type: "settle", f, city: c.city, quiz: { qi: 0, choice: rnd < QP ? q.answer : (q.answer + 1) % 3 } }); if (!r.ok) break; L = E.legal(st, f);
        }
        const boost = () => { const B = E.legal(st, f).boost; if (B && B.ok) { const qid = E.pickQuiz(st, f, "boost"); const q = E.W().quiz.byId[qid]; if (q) E.applyMut(st, { type: "quizAnswer", f, kind: "boost", qid, choice: rnd < QP ? q.answer : (q.answer + 1) % 3 }); } };
        boost();
        const out = E.ai.runTurn(st, { force: true });
        for (const a0 of out.actions) { let a = a0; if (a.type === "settle") continue;
          if (a.type === "quizAnswer") { const kind = a.kind; const qid = E.pickQuiz(st, f, kind); const q = E.W().quiz.byId[qid]; if (!q) continue; a = { type: "quizAnswer", f, kind, qid, choice: rnd < QP ? q.answer : (q.answer + 1) % 3, reward: a.reward || "sci" }; }
          if (a.type === "endTurn") { boost(); if (!st.factions[f].dailyQuiz) { const qid = E.pickQuiz(st, f, "daily"); const q = E.W().quiz.byId[qid]; if (q) E.applyMut(st, { type: "quizAnswer", f, kind: "daily", qid, choice: rnd < QP ? q.answer : (q.answer + 1) % 3, reward: "sci" }); } }
          E.applyMut(st, a); if (a.type === "endTurn") break; }
        if (st.cur === HS && st.phase !== "over") E.applyMut(st, { type: "endTurn", f: HS });
      } else if (st.factions[f].kind === "ai") st = E.ai.runTurn(st, { inPlace: true }).state;
      else E.applyMut(st, { type: "endTurn", f });
    }
    const own = st.factions.map((F, i) => st.owner.filter(o => o === i).length);
    const sc = st.factions.map((F, i) => { const s = E.score(st, i); return s.total != null ? s.total : s; });
    const rank = sc.slice().sort((a, b) => b - a).indexOf(sc[HS]) + 1;
    res.push({ win: st.winner.f, type: st.winner.type, turn: st.winner.turn, own, rank });
    if (args.includes("--verbose")) console.log(`  seed ${seed}: ${st.factions[st.winner.f].id} ${st.winner.type} t${st.winner.turn} · ` +
      st.factions.map((F, i) => { const s = E.score(st, i); return F.id[0] + (i === HS ? "*" : "") + " " + s.total + " " + JSON.stringify(s.parts).replace(/"/g, ""); }).join(" | "));
  }
  const wins = res.filter(r => r.win === HS).length;
  console.log(`[${MODE} ${diff} AI두뇌 사람 퀴즈${QP}%] 사람 승 ${wins}/${N} · 평균 끝 턴 ${(res.reduce((a, r) => a + r.turn, 0) / N).toFixed(1)} · 사람 고을 ${(res.reduce((a, r) => a + r.own[HS], 0) / N).toFixed(1)} vs AI ${(res.reduce((a, r) => a + (r.own.reduce((x,y)=>x+y,0) - r.own[HS]) / 3, 0) / N).toFixed(1)} · 사람 순위 ${(res.reduce((a, r) => a + r.rank, 0) / N).toFixed(1)} · 2위 이상 ${res.filter(r => r.rank <= 2).length}/${N} · 승리 ${JSON.stringify(res.reduce((h, r) => { const k = (r.win === HS ? "나:" : "AI:") + r.type; h[k] = (h[k] || 0) + 1; return h; }, {}))}`);
}
