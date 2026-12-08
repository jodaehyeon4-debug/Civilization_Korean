/* tests/make_ux_fixtures.js — 07_ux_plan 6장 시험용 "상태 고정본" 12개를 엔진(node, harness.js)으로 만든다.
 *
 *   node 02_build/tests/make_ux_fixtures.js              # tests/fixtures/ux_*.json 12개 쓰기 + 기대값 검사
 *   node 02_build/tests/make_ux_fixtures.js --check      # 쓰지 않고 검사만(엔진이 바뀐 뒤 고정본이 낡았는지 보기)
 *   node 02_build/tests/make_ux_fixtures.js --only ux_war,ux_choice
 *
 * 저장 모양 = 앱의 저장(a2_main.js save): { fmt:"ngf-save", v, dataSig, savedTurn, state, ui:{kind:"solo", viewer:0}, ux:{…메타} }
 *   → 시험(a2_ux_check.py)이 localStorage "ngf1.save.solo" 에 그대로 넣고 새로고침 → [이어 하기]로 연다.
 *   ux 메타 = { name, desc, mode, seed, hash, nextKind, nextN, softKinds, … 고정본마다 다른 기대값 }.
 *
 * 만드는 법: 사람 좌석 0(현무, "초보 아이" 봇이 대신 둠) + AI 3을 원하는 턴까지 돌리고, 그 턴 시작 상태를 정리(clean)해
 * 필요한 "할 일"만 남긴다. 정리·덧붙임은 가능하면 엔진 행동(E.applyMut)으로 하고, 엔진 행동이 없는 것(엽전 얹기,
 * 탐구 끝냄, 상인 순간이동, 안개 걷기)만 상태를 직접 고친다 — 그 고친 곳은 아래 각 고정본에 주석으로 적었다.
 * 같은 엔진 + 같은 시드 → 같은 파일(해시 같음). 12개 모두 마지막에 E.nextActions 기대값을 검사하고, 어긋나면 종료 코드 1.
 */
"use strict";
const fs = require("fs"), path = require("path");
const H = require("./harness.js");
const { E, K, data } = H();
const S = K.require("eng.state");
const CB = K.require("eng.combat");
const TR = K.require("eng.trade");
const CU = K.require("eng.culture");
const RU = K.require("eng.rules");
const W = E.W();

const ARGS = process.argv.slice(2);
const CHECK_ONLY = ARGS.includes("--check");
const ONLY = ARGS.includes("--only") ? ARGS[ARGS.indexOf("--only") + 1].split(",") : null;
const OUT = path.join(__dirname, "fixtures");
const SEATS = [{ faction: "hyeonmu", kind: "human", name: "나" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }];

/* ------------------------------------------------------------------ 봇 */
const A = (st, a) => E.applyMut(st, Object.assign({ f: st.cur }, a));
function freeCity(st, f) { // 비어 있는 시설 칸이 있는 내 고을(도읍 먼저)
  const F = st.factions[f];
  const cs = [F.capital].concat(S.citiesOf(st, f).filter(c => c !== F.capital));
  return cs;
}
/** 초보 아이 봇(human_sim_kid.js와 같은 결, 상인·장터도 조금) — 사람 좌석 한 턴을 두고 endTurn까지 */
function kidTurn(st, o) {
  o = o || {};
  const f = st.cur, F = st.factions[f];
  if (st.phase === "choice") A(st, { type: "eventChoice", choice: 1 });
  (E.legal(st, f).proposals || []).forEach(p => A(st, { type: "respond", pid: p.id, accept: true }));
  let L = E.legal(st, f);
  let n = 9;
  while (n-- > 0 && L.settleLeft > 0 && L.settle.length) {
    const c = L.settle.filter(s => F.food >= s.food && F.gold >= s.gold)[0]; if (!c) break;
    if (!A(st, { type: "settle", city: c.city }).ok) break;
    L = E.legal(st, f);
  }
  if (F.research == null && L.research.length) {
    const want = o.techFirst && L.research.some(r => (r.id != null ? r.id : r) === o.techFirst) ? o.techFirst : (L.research[0].id != null ? L.research[0].id : L.research[0]);
    A(st, { type: "research", tech: want });
  }
  if (F.queue.length < 2) {
    outer: for (const c of freeCity(st, f)) for (const x of E.buildOptions(st, f, c)) {
      if (x.ok && x.kind === "bld" && x.id !== "wall") { if (A(st, { type: "queueAdd", item: { kind: "bld", id: x.id, city: c } }).ok) break outer; }
    }
  }
  st.units.filter(u => u.f === f && u.t === "merchant" && u.goal == null).forEach(u => {
    const b = E.routeCandidates(st, f, u.home, u.mk, 1)[0]; if (b) A(st, { type: "merchantGoto", unit: u.id, to: b.to });
  });
  A(st, { type: "endTurn" });
}
/** 사람(좌석 0) 차례로 turn 시작까지 진행 */
function play(opts) {
  const mode = opts.mode || "standard";
  let st = E.newGame(Object.assign({ seed: opts.seed, mode, preset: "sabang", difficulty: opts.difficulty || "normal", seats: SEATS }, opts.game || {}));
  let g = 0;
  const done = () => st.turn >= opts.turn && st.cur === 0 && (!opts.untilChoice || st.phase === "choice");
  while (!done() && st.phase !== "over" && g++ < 4000) {
    if (st.cur === 0) { if (opts.untilChoice && st.phase === "choice" && st.turn >= opts.turn) break; kidTurn(st, opts); }
    else st = E.ai.runTurn(st, { inPlace: true }).state;
  }
  return st;
}

/* ------------------------------------------------------------------ 정리·덧붙임 */
function firstResearch(st) { const L = E.legal(st, 0); const r = L.research[0]; return r ? (r.id != null ? r.id : r) : null; }
function addQueue(st, preferKinds) {
  const F = st.factions[0];
  for (const c of freeCity(st, 0)) for (const x of E.buildOptions(st, 0, c)) {
    if (!x.ok || x.id === "wall" || x.id === "expo") continue;
    if (preferKinds && preferKinds.indexOf(x.kind) < 0) continue;
    const it = { kind: x.kind, id: x.id, city: c }; if (x.mk) it.mk = x.mk;
    if (A(st, { type: "queueAdd", item: it }).ok) return it;
  }
  return null;
}
/** must가 하나도 없게: 연구 있음·대기열 있음·상인 목적지 있음·제안 없음·사건 고름·전쟁 없음 */
function clean(st) {
  const F = st.factions[0];
  if (st.cur !== 0) throw new Error("clean: 사람 차례가 아님");
  if (st.phase === "choice") A(st, { type: "eventChoice", choice: 1 });
  (E.legal(st, 0).proposals || []).forEach(p => A(st, { type: "respond", pid: p.id, accept: false }));
  if (F.research == null) { const t = firstResearch(st); if (t != null) A(st, { type: "research", tech: t }); }
  if (!F.queue.length) addQueue(st, ["bld"]) || addQueue(st);
  st.units.filter(u => u.f === 0 && u.t === "merchant" && u.goal == null).forEach(u => {
    const b = E.routeCandidates(st, 0, u.home, u.mk, 1)[0];
    if (b) A(st, { type: "merchantGoto", unit: u.id, to: b.to });
    if (S.unitById(st, u.id) && u.goal == null) A(st, { type: "disband", unit: u.id });
  });
  F.dailyQuiz = true;   // [직접 고침] 오늘의 탐구를 이미 푼 것으로(soft 줄을 짧게)
  return st;
}
function mustKinds(st) { return E.nextActions(st, 0).must.map(m => m.kind); }
function softKinds(st) { return E.nextActions(st, 0).soft.map(m => m.kind); }
function firstMust(st) { const m = E.nextActions(st, 0).must[0]; return m ? { kind: m.kind, n: m.n } : { kind: "end", n: 0 }; }
function giveGold(st, gold, food) { const F = st.factions[0]; F.gold += gold; if (food) F.food += food; return st; }   // [직접 고침] 엽전·식량 얹기
function makeMerchant(st, at) {
  const mk = "bobusang";
  const u = S.addUnit(st, 0, "merchant", at != null ? at : st.factions[0].capital, { mk, tier: RU.MERCHANTS[mk].tier, home: st.factions[0].capital });
  u.mv = CB.unitMoves(st, u);   // [직접 고침] 방금 만든 상인도 이번 턴 이동력을 가지게
  return u;
}
function ensureTech(st, id) { const F = st.factions[0]; if (!F.techs[id]) { F.techs[id] = 1; } }   // [직접 고침] 기술 주기
function routesFull(st) {
  const cap = TR.capacity(st, 0); let guard = 0;
  while (TR.activeRoutes(st, 0).length < cap && guard++ < 12) {
    const u = makeMerchant(st);
    const c = E.routeCandidates(st, 0, u.home, u.mk, 1)[0];
    if (!c) { S.unitById(st, u.id) && A(st, { type: "disband", unit: u.id }); break; }
    u.at = c.to;   // [직접 고침] 상인 순간이동(걷기 대신) → openRoute는 엔진 행동
    if (!A(st, { type: "openRoute", unit: u.id }).ok) { st.units = st.units.filter(x => x.id !== u.id); break; }
  }
  return TR.activeRoutes(st, 0).length >= cap;
}
/** 그 고을에 시설을 바로 지음(엔진 행동 queueAdd + buy, 엽전은 얹음 — [직접 고침] 엽전) */
function buildNow(st, id, city) {
  const F = st.factions[0];
  if (st.bld[city][id]) return true;
  if (F.queue.length >= 4) F.queue.pop();
  if (!A(st, { type: "queueAdd", item: { kind: "bld", id, city }, at: 0 }).ok) return false;
  const gold = F.gold; F.gold = 9999;
  const ok = A(st, { type: "buy", idx: F.queue.findIndex(q => q.id === id && q.city === city) }).ok;
  F.gold = gold;
  return ok;
}
/** 무역로 한도에 여유 n개를 만든다(장터 짓기 — 엔진 행동). 추천 목적지·추천 무역로가 보이게 */
function routeRoom(st, n) {
  let g = 0;
  const cs = S.citiesOf(st, 0);
  while (TR.capacity(st, 0) - TR.activeRoutes(st, 0).length < n && g < cs.length) buildNow(st, "market", cs[g++]);
  return TR.capacity(st, 0) - TR.activeRoutes(st, 0).length;
}
function mkSave(st, meta) {
  const obj = E.save(st);
  obj.ui = { kind: "solo", viewer: 0 };
  meta.hash = E.hash(st);
  meta.turn = st.turn; meta.mode = st.mode; meta.seed = st.seed; meta.limitTurns = st.limits.turns;
  const na = E.nextActions(st, 0);
  meta.nextKind = na.must.length ? na.must[0].kind : "end";
  meta.mustKinds = na.must.map(m => m.kind + ":" + m.n);
  meta.softKinds = na.soft.map(m => m.kind + ":" + m.n);
  meta.cities = [0, 1, 2, 3].map(f => st.owner.filter(o => o === f).length);
  meta.capital = st.factions[0].capital;
  meta.engineHasUx = typeof E.nextActions === "function";
  obj.ux = meta;
  return obj;
}

/* ------------------------------------------------------------------ 고정본 12개 */
const SEED = 7;
const FIX = {};

// 1 빈 턴: 필수 0, 선택 일도 거의 없음(엽전 1로 개척 못 함) — C-5(1클릭 종료), C-2(다음 계절로)
FIX.ux_empty = () => {
  const st = clean(play({ seed: SEED, turn: 8 }));
  const F = st.factions[0]; F.gold = 1; F.cult = 0;   // [직접 고침] 개척·문화·정책 선택 일이 안 뜨게
  return mkSave(st, { name: "ux_empty", desc: "빈 턴 — 필수 0, 다음 계절로 1탭", expectLabel: "다음 계절로" });
};
// 2 연구 빔 — C-2 연구 고르기, C-20 연구 3클릭
FIX.ux_research = () => {
  const st = clean(play({ seed: SEED, turn: 6, techFirst: 3 }));
  const F = st.factions[0]; F.research = null; F.gold = 1;   // [직접 고침] 연구를 비움(과학은 sciBank로)
  const t = E.suggest(st, 0, "tech", 1)[0];
  return mkSave(st, { name: "ux_research", desc: "연구 빔 — 추천 연구 1탭 뒤 종료", expectLabel: "연구 고르기", suggestTech: t ? t.id : null });
};
// 3 공사 빔 — C-2 공사 넣기, C-20 공사 2클릭
FIX.ux_queue_empty = () => {
  const st = clean(play({ seed: SEED, turn: 6 }));
  const F = st.factions[0]; F.queue = []; F.gold = 1;   // [직접 고침] 대기열 비움
  const sb = E.suggest(st, 0, "build", 1)[0];
  return mkSave(st, { name: "ux_queue_empty", desc: "공사 빔 — 추천 공사 [넣기] 뒤 종료", expectLabel: "공사 넣기", suggestBuild: sb ? { id: sb.id, city: sb.city, kind: sb.kind || "bld" } : null });
};
// 4 쉬는 상인 — C-2 상인 보내기 1/1, C-20 상인 2클릭
FIX.ux_merchant = () => {
  const st = clean(play({ seed: SEED, turn: 8, techFirst: 4 }));
  ensureTech(st, 4);
  const F = st.factions[0]; routeRoom(st, 1); F.gold = 1;
  const u = makeMerchant(st);
  const cands = E.routeCandidates(st, 0, u.home, u.mk, 3);
  return mkSave(st, { name: "ux_merchant", desc: "쉬는 상인 1명 — 추천 목적지 [보내기]", expectLabel: "상인 보내기 1/1", merchant: u.id, merchantCity: u.at, candidates: cands.map(c => ({ to: c.to, gold: c.gold })) });
};
// 5 전쟁 중 부대 + 봉수 경보 — 부대 움직이기, C-22 순환 (필요 묶음 먼저, 대기·지키기·이동 중 상인 제외)
FIX.ux_war = () => {
  const st = clean(play({ seed: SEED, turn: 12, techFirst: 4 }));
  ensureTech(st, 4);
  // 청룡(1)과 만난 것으로 하고 선전포고. [직접 고침] contact(맞닿지 않았어도 선전포고 시험이 되게)
  const foe = 1;
  const rel = S.rel(st, 0, foe); rel.contact = true; if (rel.st === "none") rel.st = "peace";
  const r = A(st, { type: "declareWar", to: foe });
  if (!r.ok) throw new Error("선전포고 실패 " + r.why);
  // 내 고을 중 적 고을과 맞닿은 곳(필요 묶음) / 안쪽 고을(필요 없음)
  const mine = S.citiesOf(st, 0);
  const border = mine.filter(c => W.land[c].some(n => st.owner[n] === foe));
  if (!border.length) throw new Error("적과 맞닿은 내 고을이 없음(시드를 바꿔요)");
  const inner = mine.filter(c => !border.includes(c) && !W.land[c].some(n => st.owner[n] >= 0 && st.owner[n] !== 0));
  const put = (c, t) => { const u = S.addUnit(st, 0, t, c); u.mv = CB.unitMoves(st, u); return u; };
  const need = [put(border[0], "inf"), put(border[0], "cav"), put(border[Math.min(1, border.length - 1)], "inf")];
  const idle = [put(inner[0], "inf"), put(inner[Math.min(1, inner.length - 1)], "inf")];
  // 예전 부대도 정리: 원래 있던 내 부대는 mv를 그대로 둠(필요 묶음 판정은 엔진이 함)
  // 이동 중 상인(목적지 있음) — 순환에서 빠져야 함
  routeRoom(st, 1);
  const mer = makeMerchant(st);
  const far = E.routeCandidates(st, 0, mer.home, mer.mk, 60).sort((x, y) => (y.dist || 0) - (x.dist || 0)).find(c => { const pl = E.merchantPlan(st, mer.id, c.to); return pl.ok && pl.eta > 0; });
  const gr = far ? A(st, { type: "merchantGoto", unit: mer.id, to: far.to }) : { ok: false, why: "noReachableCandidate" };
  if (!gr.ok) console.log("   (ux_war 상인 목적지 지정 실패:", gr.why, ")");
  // 적 부대를 우리 국경 곁에: 봉수 경보
  const enemyAt = W.land[border[0]].find(n => st.owner[n] === foe);
  const eu = S.addUnit(st, foe, "inf", enemyAt); eu.mv = CB.unitMoves(st, eu);
  st.factions[0].gold = 1;
  clean(st); // 연구·대기열 보장(전쟁 선포 뒤에도)
  return mkSave(st, { name: "ux_war", desc: "전쟁 중 — 국경 부대 3(필요) + 안쪽 부대 2 + 이동 중 상인 1 + 적 부대 곁에", expectLabel: "부대 움직이기",
    foe, needUnits: need.map(u => u.id), idleUnits: idle.map(u => u.id), merchantMoving: S.unitById(st, mer.id) && S.unitById(st, mer.id).goal != null ? mer.id : null, enemyUnit: eu.id, borderCity: border[0] });
};
// 6 사건 선택 — C-2 사건 고르기
FIX.ux_choice = () => {
  let st = null;
  for (let seed = SEED; seed < SEED + 40 && !st; seed++) {
    const s = play({ seed, turn: 8, untilChoice: true });
    if (s.phase === "choice" && s.cur === 0 && s.pendingChoice[0]) st = s;
  }
  if (!st) throw new Error("사건 선택 상태를 못 찾음");
  return mkSave(st, { name: "ux_choice", desc: "사건 선택지 — 사건 고르기", expectLabel: "사건 고르기", event: st.pendingChoice[0].id });
};
// 7 제안 도착 — C-2 제안 답하기
FIX.ux_proposal = () => {
  const st = clean(play({ seed: SEED, turn: 8 }));
  const rel = S.rel(st, 0, 1); rel.contact = true; if (rel.st === "none") rel.st = "peace";   // [직접 고침] 만난 사이
  const cur = st.cur; st.cur = 1;   // [직접 고침] 청룡 차례인 척 제안(엔진 행동 propose를 쓰려고)
  let r = A(st, { type: "propose", to: 0, give: [], get: [{ k: "ally" }] });
  if (!r.ok) r = A(st, { type: "propose", to: 0, give: [{ k: "gold", n: 5 }], get: [] });
  st.cur = cur;
  if (!r.ok) throw new Error("제안 실패 " + r.why);
  st.factions[0].gold = 1;
  return mkSave(st, { name: "ux_proposal", desc: "청룡이 제안을 보냄 — 제안 답하기", expectLabel: "제안 답하기", from: 1 });
};
// 8 개척 후보(엽전 넉넉) — C-3 결과 줄(엽전 a → b), C-6 개척 남음, C-20 개척 2클릭
FIX.ux_settle = () => {
  const st = clean(play({ seed: SEED, turn: 6 }));
  giveGold(st, 400, 100);
  const L = E.legal(st, 0);
  if (!L.settle.length || L.settleLeft < 1) throw new Error("개척 후보 없음");
  const c = L.settle[0];
  const F = st.factions[0];
  return mkSave(st, { name: "ux_settle", desc: "개척 후보 있음·필수 0 — 후보 누름 → [개척]", expectLabel: "다음 계절로",
    settle: { city: c.city, food: c.food, gold: c.gold, goldQuiz: c.goldQuiz, have: { gold: F.gold, food: F.food } }, settleLeft: L.settleLeft, candidates: L.settle.map(x => x.city) });
};
// 9 14턴 중반 — C-1(청룡 고을 15곳 이상), C-8~C-13, C-41
FIX.ux_mid14 = () => {
  const st = clean(play({ seed: SEED, turn: 14, techFirst: 4 }));
  ensureTech(st, 4);
  st.factions[0].seen = "1".repeat(st.owner.length);   // [직접 고침] 온 나라를 본 적 있음으로(배너 시험이 청룡 땅을 볼 수 있게)
  let mk = 0; S.citiesOf(st, 0).forEach(c => { if (mk < 2 && buildNow(st, "market", c)) mk++; });   // 장터 2개 → 무역로 한도에 여유(추천 무역로가 보임)
  clean(st);
  const f1 = S.citiesOf(st, 1);
  if (f1.length < 15) throw new Error("청룡 고을 " + f1.length + "곳 — 15곳 이상이어야 함(시드를 바꿔요)");
  // 청룡 땅 한가운데에 가까운 고을(카메라 시험이 거기를 봄)
  const mx = f1.reduce((s, c) => s + W.city[c].x, 0) / f1.length, mz = f1.reduce((s, c) => s + W.city[c].y, 0) / f1.length;
  const best = (E.bestRoutes(st, 0, 10) || []).length;
  return mkSave(st, { name: "ux_mid14", desc: "14턴 중반 — 청룡 고을 15곳 이상, 온 나라가 보임", expectLabel: "다음 계절로", rival: 1, rivalCities: f1.length,
    rivalCenterCity: f1.slice().sort((a, b) => Math.hypot(W.city[a].x - mx, W.city[a].y - mz) - Math.hypot(W.city[b].x - mx, W.city[b].y - mz))[0],
    ownCities: S.citiesOf(st, 0).length, bestRoutes: best, aliveFactions: st.factions.filter(F => F.alive).length });
};
// 10 Neon 한 턴: 연구·공사·상인·개척이 다 남음 — C-20 한 턴 ≤ 9클릭, C-43 키보드
FIX.ux_neon = () => {
  const st = clean(play({ seed: SEED, turn: 8, techFirst: 4 }));
  ensureTech(st, 4);
  const F = st.factions[0];
  routeRoom(st, 1);
  F.research = null; F.queue = [];   // [직접 고침] 연구·대기열 비움
  makeMerchant(st);
  giveGold(st, 400, 100);
  const L = E.legal(st, 0);
  return mkSave(st, { name: "ux_neon", desc: "연구 빔 + 공사 빔 + 쉬는 상인 + 개척 후보 — Neon 예시 한 턴", expectLabel: "연구 고르기", settle: L.settle[0] ? { city: L.settle[0].city, gold: L.settle[0].gold, goldQuiz: L.settle[0].goldQuiz } : null });
};
// 11 공사 칸 꽉 + 무역 한도 꽉 — C-16, C-15 무역 한도 문구
FIX.ux_queue_full = () => {
  const st = clean(play({ seed: SEED, turn: 14, techFirst: 4 }));
  ensureTech(st, 4); ensureTech(st, 12 in RU.TECHS ? 5 : 4);
  const F = st.factions[0];
  const full = routesFull(st);
  // "지은 1 + 대기 1 = 칸 수" 인 고을을 만든다: 지은 시설이 1개인 고을(없으면 0개인 고을)에 나머지를 대기열로
  F.queue = [];   // [직접 고침] 대기열 비움(채우는 것만 보이게)
  const builtOf = c => RU.FAC_ORDER.filter(id => id !== "wall" && st.bld[c][id]).length;
  const cs = S.citiesOf(st, 0);
  const city = cs.find(c => builtOf(c) === RU.CITY_SLOTS - 1) != null ? cs.find(c => builtOf(c) === RU.CITY_SLOTS - 1) : cs.find(c => builtOf(c) === 0);
  if (city == null) throw new Error("칸을 채울 고을이 없음");
  let built = 0, queued = 0, g = 0;
  while (builtOf(city) + F.queue.filter(q => q.city === city && q.kind === "bld").length < RU.CITY_SLOTS && g++ < 4) {
    const x = E.buildOptions(st, 0, city).find(o => o.ok && o.kind === "bld" && o.id !== "wall");
    if (!x) break;
    if (!A(st, { type: "queueAdd", item: { kind: "bld", id: x.id, city } }).ok) break;
  }
  built = builtOf(city);
  queued = F.queue.filter(q => q.kind === "bld" && q.city === city && q.id !== "wall" && !st.bld[city][q.id]).length;
  F.gold = 1;
  clean(st);
  return mkSave(st, { name: "ux_queue_full", desc: "공사 칸 꽉(지은 + 대기 = 칸 수) + 무역로 한도 꽉", expectLabel: "다음 계절로",
    city, builtN: built, queuedM: queued, slots: RU.CITY_SLOTS, routes: TR.activeRoutes(st, 0).length, routeCap: TR.capacity(st, 0), routesFull: full });
};
// 12 수업 판 마지막 턴 — 끝나면 점수 결산(판 끝: 인장 판 숨김)
FIX.ux_lesson_last = () => {
  const hasLesson = !!RU.MODES.lesson;
  const mode = hasLesson ? "lesson" : "quick";
  const limit = RU.MODES[mode].turns;
  const game = hasLesson ? { lessonGoal: "exchange" } : {};
  let st = null;
  for (let seed = SEED; seed < SEED + 30 && !st; seed++) {
    const s = play({ seed, turn: limit, mode, game, techFirst: 4, difficulty: hasLesson ? "easy" : "normal" });
    if (s.phase !== "over" && s.turn === limit && s.cur === 0) st = s;   // 일찍 승리로 끝나지 않은 판
  }
  if (!st) throw new Error("마지막 턴에 닿는 판을 못 찾음");
  clean(st);
  st.factions[0].gold = 1;
  return mkSave(st, { name: "ux_lesson_last", desc: (hasLesson ? "수업 판(18턴)" : "빠른 판(수업 판 모드가 아직 없어 대신)") + " 마지막 턴 — 끝내면 결과 화면", expectLabel: "다음 계절로", lastTurn: true, lessonMode: hasLesson, lessonGoal: st.lessonGoal || null });
};

/* ------------------------------------------------------------------ 실행 */
const names = Object.keys(FIX).filter(n => !ONLY || ONLY.includes(n));
if (!CHECK_ONLY && !fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
let bad = 0;
const EXPECT_FIRST = { ux_empty: "end", ux_research: "research", ux_queue_empty: "queue", ux_merchant: "merchant", ux_war: "unit", ux_choice: "choice", ux_proposal: "proposal",
  ux_settle: "end", ux_mid14: "end", ux_neon: "research", ux_queue_full: "end", ux_lesson_last: "end" };
const t0 = Date.now();
for (const n of names) {
  let obj;
  try { obj = FIX[n](); } catch (e) { console.log(`X ${n}: 만들기 실패 — ${e.message}`); bad++; continue; }
  const m = obj.ux, issues = [];
  if (m.nextKind !== EXPECT_FIRST[n]) issues.push(`첫 필수 ${m.nextKind} (기대 ${EXPECT_FIRST[n]})`);
  if (n === "ux_empty" && m.softKinds.some(k => /^(settle|culture|policy)/.test(k))) issues.push("빈 턴에 선택 일(개척·문화·정책)이 남음 " + m.softKinds);
  if (n === "ux_settle" && !m.softKinds.some(k => k.startsWith("settle"))) issues.push("개척 선택 일이 없음");
  if (n === "ux_war" && !(m.needUnits.length >= 3)) issues.push("필요 부대 부족");
  if (n === "ux_neon") { const k = m.mustKinds.map(x => x.split(":")[0]); if (!(k.includes("research") && k.includes("queue") && k.includes("merchant"))) issues.push("neon 필수가 모자람 " + m.mustKinds); if (!m.softKinds.some(x => x.startsWith("settle"))) issues.push("neon 개척 없음"); }
  if (n === "ux_mid14" && m.bestRoutes < 4) issues.push("추천 무역로 " + m.bestRoutes + "개(<4)");
  if (n === "ux_queue_full" && !(m.builtN + m.queuedM === m.slots)) issues.push(`칸 ${m.builtN}+${m.queuedM}≠${m.slots}`);
  if (n === "ux_queue_full" && !m.routesFull) issues.push("무역로가 한도까지 안 참 " + m.routes + "/" + m.routeCap);
  if (n === "ux_lesson_last" && m.turn !== m.limitTurns) issues.push("마지막 턴 아님");
  const hashCheck = (() => { const r = E.load(JSON.parse(JSON.stringify(obj))); return r.ok && E.hash(r.state) === m.hash; })();
  if (!hashCheck) issues.push("저장→불러오기 해시 불일치");
  const sizeKB = Math.round(JSON.stringify(obj).length / 1024);
  console.log(`${issues.length ? "X" : "OK"} ${n.padEnd(15)} 턴 ${String(m.turn).padStart(2)}/${m.limitTurns} ${m.mode.padEnd(8)} 첫 필수=${m.nextKind.padEnd(8)} 필수[${m.mustKinds}] 선택[${m.softKinds}] 고을 ${m.cities} ${sizeKB}KB${issues.length ? "  ← " + issues.join("; ") : ""}`);
  if (issues.length) bad++;
  if (!CHECK_ONLY) fs.writeFileSync(path.join(OUT, n + ".json"), JSON.stringify(obj));
  if (CHECK_ONLY && fs.existsSync(path.join(OUT, n + ".json"))) {
    const old = JSON.parse(fs.readFileSync(path.join(OUT, n + ".json"), "utf8"));
    if (old.ux && old.ux.hash !== m.hash) console.log(`   ! ${n}: 저장된 고정본과 해시가 다름(엔진이 바뀜) — 다시 만들어요`);
  }
}
console.log(`[make_ux_fixtures] ${names.length}개 ${bad ? "문제 " + bad : "모두 정상"} · ${((Date.now() - t0) / 1000).toFixed(1)}초${CHECK_ONLY ? "(쓰지 않음)" : " → " + OUT}`);
process.exitCode = bad ? 1 : 0;
