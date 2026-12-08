// "초보 아이" 봇: 턴마다 개척 1번(퀴즈 60% 정답), 연구 고르기, 대기열 1개 채우기, 상인이 있으면 가장 좋은 곳으로. 군사·문화 개척·정책·외교는 안 함.
// kind "human" 좌석 0. 난이도별로 결과를 본다.
//   node tests/human_sim_kid.js [--games 10] [--mode quick|lesson|standard] [--level kid|keen] [--diffs easy,normal] [--from 1] [--set 경로=값,…] [--score-mode]
const H = require("./harness.js");
const { E, K } = H();
const args = process.argv.slice(2);
function arg(k, d) { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; }
const N = +arg("games", 10), MODE = arg("mode", "quick"), LEVEL = arg("level", "kid");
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
function kid(st, level) {
  const f = st.cur, F = st.factions[f];
  const A = (a) => E.applyMut(st, Object.assign({ f }, a));
  if (st.phase === "choice") A({ type: "eventChoice", choice: 1 });
  (E.legal(st, f).proposals || []).forEach(p => A({ type: "respond", pid: p.id, accept: true }));
  let L = E.legal(st, f);
  const rnd = (K.require("rng").seed(st.seed + ":" + st.turn) % 100);
  // 개척: kid 1번, keen 가능한 만큼
  let n = level === "kid" ? 1 : 9;
  while (n-- > 0 && L.settleLeft > 0 && L.settle.length) {
    const c = L.settle.filter(s => F.food >= s.food && F.gold >= s.gold)[0]; if (!c) break;
    const q = E.W().city[c.city]; const right = rnd < 60;
    const quiz = { qi: 0, choice: right ? data().cities[c.city].quiz[0].answer : (data().cities[c.city].quiz[0].answer + 1) % 3 };
    const r = A({ type: "settle", city: c.city, quiz }); if (!r.ok) break; L = E.legal(st, f);
  }
  if (level !== "kid" && L.cultureSettle && L.cultureSettle.targets.length && L.cultureSettle.have >= L.cultureSettle.cost) A({ type: "cultureSettle", city: L.cultureSettle.targets[0].city != null ? L.cultureSettle.targets[0].city : L.cultureSettle.targets[0] });
  if (F.research == null && L.research.length) A({ type: "research", tech: (L.research[0].id != null ? L.research[0].id : L.research[0]) });
  if (!F.dailyQuiz) { const qid = E.pickQuiz(st, f, "daily"); const q = E.W().quiz.byId[qid]; if (q) A({ type: "quizAnswer", kind: "daily", qid, choice: rnd < 60 ? q.answer : (q.answer + 1) % 3, reward: "sci" }); }
  if (F.queue.length < (level === "kid" ? 1 : 3)) {
    const cities = st.owner.map((o, i) => o === f ? i : -1).filter(i => i >= 0);
    outer: for (const c of cities) { for (const o of E.buildOptions(st, f, c)) { if (o.ok && o.kind === "bld") { A({ type: "queueAdd", item: { kind: "bld", id: o.id, city: c } }); break outer; } } }
  }
  st.units.filter(u => u.f === f && u.t === "merchant" && u.goal == null).forEach(u => { const b = E.routeCandidates(st, f, u.home, u.mk, 1)[0]; if (b) A({ type: "merchantGoto", unit: u.id, to: b.to }); });
  A({ type: "endTurn" });
}
function data() { return H().data; }
for (const diff of DIFFS) {
  const res = [];
  for (let seed = S0; seed < S0 + N; seed++) {
    let st = E.newGame({ seed, mode: MODE, preset: "sabang", difficulty: diff, seats: [{ faction: "hyeonmu", kind: "human", name: "아이" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }] });
    let guard = 0, attacked = 0, lost = 0;
    while (st.phase !== "over" && guard++ < 400) {
      if (st.cur === 0 && st.factions[0].alive) kid(st, LEVEL);
      else if (st.factions[st.cur].kind === "ai") st = E.ai.runTurn(st, { inPlace: true }).state;
      else E.applyMut(st, { type: "endTurn", f: st.cur });
    }
    const own = st.factions.map((F, i) => st.owner.filter(o => o === i).length);
    const sc = st.factions.map((F, i) => E.score(st, i).total != null ? E.score(st, i).total : E.score(st, i));
    const rank = sc.slice().sort((a, b) => b - a).indexOf(sc[0]) + 1;
    res.push({ seed, win: st.winner.f, type: st.winner.type, turn: st.winner.turn, own, rank, alive: st.factions[0].alive, lostCities: st.factions[0].tot.lostCities, wars: st.stats.wars });
  }
  const wins = res.filter(r => r.win === 0).length;
  console.log(`[${MODE} ${diff} ${LEVEL}] 사람 승 ${wins}/${N} · 평균 끝 턴 ${(res.reduce((a, r) => a + r.turn, 0) / N).toFixed(1)} · 사람 고을 평균 ${(res.reduce((a, r) => a + r.own[0], 0) / N).toFixed(1)} vs AI ${(res.reduce((a, r) => a + (r.own[1] + r.own[2] + r.own[3]) / 3, 0) / N).toFixed(1)} · 사람 순위 평균 ${(res.reduce((a, r) => a + r.rank, 0) / N).toFixed(1)} · 탈락 ${res.filter(r => !r.alive).length} · 빼앗긴 고을 평균 ${(res.reduce((a, r) => a + r.lostCities, 0) / N).toFixed(1)} · 2위 이상 ${res.filter(r => r.rank <= 2).length}/${N}`);
  console.log("   승리 종류", JSON.stringify(res.reduce((h, r) => { h[r.type] = (h[r.type] || 0) + 1; return h; }, {})), "끝 턴", res.map(r => r.turn).join(","));
}
