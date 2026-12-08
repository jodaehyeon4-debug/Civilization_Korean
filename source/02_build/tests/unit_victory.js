/* 승리 5종 강제 상태 판정 (01_plan 4.14) */
"use strict";
const { E, K } = require("./harness.js")();
const { ok, eq, done } = require("./t.js");
const S = K.require("eng.state"), VI = K.require("eng.victory"), TR = K.require("eng.trade");
const W = E.W(), V = E.rules.VICTORY.standard;

let st = E.newGame({ seed: 2 });
eq(VI.check(st, false), null, "처음엔 승리 없음");
// 정복
[1, 2, 3].forEach(f => { st.owner[st.factions[f].firstCapital] = 0; });
eq(VI.check(st, false), { f: 0, type: "conquest" }, "정복: 세 첫 도읍 소유");
// 정복: 첫 도읍 2곳이면 충분, 1곳은 아님
st = E.newGame({ seed: 2 });
st.owner[st.factions[1].firstCapital] = 0;
eq(VI.check(st, false), null, "정복: 첫 도읍 1곳은 아직");
st.owner[st.factions[3].firstCapital] = 0;
eq(VI.check(st, false), { f: 0, type: "conquest" }, "정복: 첫 도읍 2곳");
// 정복: 전체 고을의 39%(66곳)
st = E.newGame({ seed: 2 });
const needC = Math.ceil(167 * E.rules.VICTORY.conquestShare - 1e-9);
let k = 0; for (let i = 0; i < 167 && S.citiesOf(st, 2).length < needC - 1; i++) if (st.owner[i] < 0) st.owner[i] = 2;
eq(VI.check(st, false), null, "정복: " + (needC - 1) + "곳은 아직");
for (let i = 0; i < 167; i++) if (st.owner[i] < 0) { st.owner[i] = 2; break; }
eq(VI.check(st, false), { f: 2, type: "conquest" }, "정복: 고을 " + needC + "곳(39%)");
eq(VI.progress(st, 2).conquest.ownedNeed, needC, "진행도에 고을 기준");
// 과학
st = E.newGame({ seed: 2 }); st.factions[1].satellite = 10;
eq(VI.check(st, false), { f: 1, type: "science" }, "과학: 인공위성 발사");
// 문화
st = E.newGame({ seed: 2 });
st.factions[3].tot.cult = V.culture;
const ws = ["bulguksa", "janggyeong", "jongmyo"];
ws.forEach(w => { const c = W.wonderCities[w][0]; st.owner[c] = 3; st.wonders[w] = c; st.wonder[c] = w; });
eq(VI.check(st, false), { f: 3, type: "culture" }, "문화: 점수 + 유산 3");
st.wonders.jongmyo = undefined; delete st.wonders.jongmyo;
eq(VI.check(st, false), null, "문화: 유산 2개면 아직");
// 경제
st = E.newGame({ seed: 2 });
const F = st.factions[1]; F.tot.gold = V.econGold; F.gold = V.expo + 5;
const mono = W.goodsIds.filter(g => W.goods[g].src.length >= 2).slice(0, V.econMono);
mono.forEach(g => W.goods[g].src.forEach(c => { st.owner[c] = 1; }));
const own = S.citiesOf(st, 1);
for (let i = 0; i < V.econRoutes; i++) st.routes.push({ id: 100 + i, f: 1, from: own[0], to: own[(i % (own.length - 1)) + 1], kind: "land", dist: 2, newN: 0, off: false, foreign: false });
ok(TR.monopolies(st, 1).length >= V.econMono, "독점 수 채움");
ok(VI.progress(st, 1).economy.ready, "경제: 조건 충족");
st.cur = 1; st.phase = "play";
let r = E.applyMut(st, { type: "queueAdd", f: 1, item: { kind: "project", id: "expo" } });
ok(r.ok && F.expo && F.gold === 5, "국토 박람회: 엽전 소모");
eq(VI.check(st, false), { f: 1, type: "economy" }, "경제: 박람회 완료");
const st2 = E.newGame({ seed: 2 }); st2.factions[0].gold = 999;
eq(E.applyMut(st2, { type: "queueAdd", f: 0, item: { kind: "project", id: "expo" } }).why, "econNotReady", "조건 전 박람회 불가");
// 점수(턴 제한) — 라운드 마감 흐름으로
st = E.newGame({ seed: 2 });
st.turn = st.limits.turns;
let guard = 0;
while (st.phase !== "over" && guard++ < 8) { r = E.applyMut(st, { type: "endTurn", f: st.cur }); if (!r.ok) break; }
ok(st.phase === "over" && st.winner && st.winner.type === "score", "턴 제한 → 점수 승리");
const best = [0, 1, 2, 3].sort((a, b) => VI.score(st, b).total - VI.score(st, a).total || a - b)[0];
eq(st.winner.f, best, "점수 1위가 승리");
// 우선순위: 정복 > 과학
st = E.newGame({ seed: 2 }); st.factions[1].satellite = 3; [1, 2, 3].forEach(f => { st.owner[st.factions[f].firstCapital] = 0; });
eq(VI.check(st, false).type, "conquest", "같은 라운드면 정복 우선");
// 튜토리얼 판은 점수만
st = E.newGame({ seed: 2, mode: "tutorial" }); st.factions[1].satellite = 3;
eq(VI.check(st, false), null, "튜토리얼: 점수 승리만");
// 탈락 후 하나 남으면 정복
st = E.newGame({ seed: 2 }); [1, 2, 3].forEach(f => { st.factions[f].alive = false; });
eq(VI.check(st, false).type, "conquest", "남은 세력 하나 → 정복");
// 난이도: 사람이 있는 판의 AI만 승리 기준 배율(쉬움 ×1.3), AI끼리 판은 그대로
{
  const human = [{ faction: "hyeonmu", kind: "human" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }];
  const sh = E.newGame({ seed: 3, difficulty: "easy", seats: human });
  const sa = E.newGame({ seed: 3, difficulty: "easy" });
  const Vb = E.rules.VICTORY.standard;
  eq(VI.thresholds(sh, 0).culture, Vb.culture, "쉬움: 사람 좌석 기준 그대로");
  eq(VI.thresholds(sh, 1).culture, Math.round(Vb.culture * 1.3), "쉬움: 사람 있는 판 AI 문화 기준 ×1.3");
  eq(VI.thresholds(sa, 1).culture, Vb.culture, "AI끼리 판은 배율 없음");
  const AP = K.require("eng.apply");
  sh.turn = 3; eq(AP.settleLimit(sh, 1), 0, "쉬움 AI: 홀수 턴 개척 0");
  sh.turn = 4; eq(AP.settleLimit(sh, 1), 1, "쉬움 AI: 짝수 턴 개척 1");
  eq(AP.settleLimit(sh, 0), sh.limits.settlePerTurn, "사람 개척 한도는 그대로");
}
// 큰 판(grand, 2026-12-08): 90턴 · 표준 비용(개척 한도 1) · 기술만 techMul배 · 기준값 VICTORY.grand · 턴 제한 없음(noLimit)
{
  const RU = E.rules, TE = K.require("eng.tech"), AP = K.require("eng.apply");
  const g = E.newGame({ seed: 5, mode: "grand" }), s = E.newGame({ seed: 5, mode: "standard" });
  eq([g.limits.turns, g.limits.costMul, g.limits.settlePerTurn], [90, 1, 1], "큰 판: 90턴 · 비용 ×1 · 개척 한도 1");
  const TM = RU.MODES.grand.techMul;
  eq(TE.cost(g, 0, 7), Math.round(RU.TECH_COST[2] * TM[2]), "큰 판: 2시대 기술 비용 ×시대별 techMul");
  eq(TE.cost(g, 0, 24), Math.round(RU.TECH_COST[4] * TM[4]), "큰 판: 4시대 기술 비용 ×시대별 techMul");
  eq(TE.cost(s, 0, 7), RU.TECH_COST[2], "표준 판 기술 비용은 그대로");
  eq(TE.cost(g, 0, 4), Math.round(RU.TECH_COST[1] * TM[1] * 0.7), "큰 판: 장터와 보부상 할인도 그대로 곱함");
  const T = VI.thresholds(g);
  eq([T.culture, T.econGold, T.satellite], [RU.VICTORY.grand.culture, RU.VICTORY.grand.econGold, RU.VICTORY.grand.satellite], "큰 판 기준값");
  eq(VI.progress(g, 0).conquest.ownedNeed, Math.ceil(167 * RU.VICTORY.grand.conquestShare - 1e-9), "큰 판 정복: 고을 " + Math.ceil(167 * RU.VICTORY.grand.conquestShare - 1e-9) + "곳");
  eq(VI.progress(g, 0).conquest.ownedNeed, 72, "큰 판 정복 72곳(2026-12-08 AI 행동 뒤 다시 맞춤)");
  // 사람 좌석이 있는 큰 판: 보통 AI 기준 배율은 DIFFICULTY_MODE.grand.normal(goalMul 0.9), 다른 모드는 DIFFICULTY.normal(1.08) 그대로
  const hs = [{ faction: "hyeonmu", kind: "human" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }];
  const gh = E.newGame({ seed: 5, mode: "grand", difficulty: "normal", seats: hs }), qh = E.newGame({ seed: 5, mode: "quick", difficulty: "normal", seats: hs });
  eq(VI.thresholds(gh, 1).econGold, Math.round(RU.VICTORY.grand.econGold * RU.DIFFICULTY_MODE.grand.normal.goalMul), "큰 판 보통: AI 경제 기준 ×DIFFICULTY_MODE.grand.normal.goalMul");
  eq(VI.thresholds(gh, 0).econGold, RU.VICTORY.grand.econGold, "큰 판: 사람 좌석 기준 그대로");
  eq(VI.thresholds(qh, 1).econGold, Math.round(RU.VICTORY.quick.econGold * RU.DIFFICULTY.normal.goalMul), "빠른 판 보통은 DIFFICULTY.normal 그대로");
  ok(!g.noLimit && !("noLimit" in g), "큰 판(기본)에는 noLimit 필드 없음");
  ok(!("noLimit" in E.newGame({ seed: 5, mode: "standard", noLimit: true })), "noLimit은 큰 판에서만(표준은 무시)");
  const n = E.newGame({ seed: 5, mode: "grand", noLimit: true });
  eq([n.noLimit, n.limits.turns], [true, RU.MODES.grand.noLimitTurns], "끝까지: st.noLimit · 안전장치 200턴");
  eq(E.hash(E.newGame({ seed: 5, mode: "grand" })) === E.hash(g), true, "큰 판 결정성(같은 시드 같은 해시)");
  const sv = E.load(JSON.stringify(E.save(n)));
  ok(sv.ok && sv.state.noLimit === true && E.hash(sv.state) === E.hash(n), "끝까지: 저장 → 불러오기 그대로");
  // 국토 보고서 영토 기록: 끝까지 판은 90턴 기준 ⌈T/3⌉ = 30턴에 둘째 장
  const SS = K.require("eng.state");
  n.turn = 29; eq(SS.histDue(n), false, "끝까지: 29턴엔 영토 기록 아님");
  n.turn = 30; eq(SS.histDue(n), true, "끝까지: 30턴에 영토 기록(200이 아니라 90 기준)");
  // 교사 마무리(endAt): 끝까지 판도 지금 턴으로 마무리 → limits.turns = 지금 턴, 원래 턴(200)이면 취소
  const m = E.newGame({ seed: 5, mode: "grand", noLimit: true });
  const r1 = E.apply(m, { type: "endAt", f: 0, turn: 1 });
  ok(r1.ok && r1.state.limits.turns === 1 && r1.state.endAt.orig === 200, "끝까지: 마무리 가능(원래 200)");
  const r2 = E.apply(r1.state, { type: "endAt", f: 0, turn: 200 });
  ok(r2.ok && r2.state.limits.turns === 200 && !r2.state.endAt, "끝까지: 마무리 취소");
  void AP;
}
// 큰 판 AI 행동(GRAND AI 2026-12-08): MODES.grand.ai가 있을 때만 — 앞선 세력 견제·전시 체제·지친 공격자 휴전·어려움 AI 경제 기준
{
  const RU = E.rules, DI = K.require("eng.diplomacy"), AI = K.require("eng.ai"), SS = K.require("eng.state");
  ok(!!RU.MODES.grand.ai && ["quick", "standard", "lesson", "tutorial"].every(m => !RU.MODES[m].ai), "AI 행동 표는 큰 판에만");
  // 앞선 세력: 백호(2)가 고을 min곳 이상 & 다른 세력 평균의 ratio배 이상
  function grow(st, f, n) { for (let i = 0; i < 167 && SS.citiesOf(st, f).length < n; i++) if (st.owner[i] < 0) st.owner[i] = f; }
  const mk = (mode) => { const s0 = E.newGame({ seed: 3, mode }); [0, 1, 3].forEach(f => grow(s0, f, 20)); grow(s0, 2, 40); return s0; };
  const ga = mk("grand"), sa = mk("standard");
  eq(DI.runaway(ga), 2, "큰 판: 고을 40곳(다른 세력 평균 20곳의 2배) → 앞선 세력 백호");
  eq(DI.runaway(sa), -1, "표준 판: 앞선 세력 판단 없음(늘 −1)");
  const gb = E.newGame({ seed: 3, mode: "grand" }); [0, 1, 3].forEach(f => grow(gb, f, 28)); grow(gb, 2, 40);
  eq(DI.runaway(gb), -1, "큰 판: 40곳 vs 평균 28곳(1.43배 < 1.6) → 없음");
  // 공동 방어 동맹: 앞선 세력이 둘 다 아니면 우호 allyFavor 이상이면 받음(표준은 우호 8 필요)
  const setTrade = (st) => { const r = SS.rel(st, 0, 3); r.contact = true; r.st = "peace"; r.trade = true; r.tradeSince = st.turn - 10;
    SS.citiesOf(st, 3).slice(0, 4).forEach(c => st.routes.push({ f: 0, from: st.factions[0].capital, to: c })); };   // 서로 잇는 무역로 4개 → 우호 +8
  [ga, sa].forEach(s0 => { s0.turn = 20; setTrade(s0); });
  const fvG = DI.favor(ga, 3, 0).value;
  ok(fvG < RU.DIPLO.allianceFavor && fvG >= RU.MODES.grand.ai.coalition.allyFavor, "시험 전제: 주작이 현무를 보는 우호 2 이상 8 미만 (" + fvG + ")");
  const evG = DI.evaluate(ga, 3, 0, [], [{ k: "ally" }]), evS = DI.evaluate(sa, 3, 0, [], [{ k: "ally" }]);
  eq([evG.accept, evS.accept], [true, false], "공동 방어 동맹: 큰 판은 받음, 표준은 거절(우호 8 미만)");
  // 지친 공격자: 두 곳과 싸우는 백호는 이기고 있어도 휴전을 받는다(큰 판만)
  const warOn = (st, a, b) => { const r = SS.rel(st, a, b); r.contact = true; r.st = "war"; r.warSince = st.turn - 8; r.lastWar = st.turn; };
  const tG = mk("grand"), tS = mk("standard");
  [tG, tS].forEach(s0 => { s0.turn = 30; warOn(s0, 2, 3); warOn(s0, 2, 0); for (let i = 0; i < 6; i++) SS.addUnit(s0, 2, "inf", s0.factions[2].capital); });
  eq([DI.evaluate(tG, 2, 3, [], [{ k: "truce" }]).accept, DI.evaluate(tS, 2, 3, [], [{ k: "truce" }]).accept], [true, false], "두 전선 백호: 큰 판 휴전 받음, 표준은 \"이기는 중\" 거절");
  // 전시 체제: 나보다 센 상대와 싸우면 footing, 전선 고을 표시
  const fG = AI.grandRead(tG, 3, [2], RU.MODES.grand.ai);
  ok(fG.footing && Object.keys(fG.front).length > 0, "전시 체제: 주작이 센 백호와 싸우면 footing · 전선 고을 " + Object.keys(fG.front).length);
  ok(fG.coal && fG.X === 2, "견제: 앞선 세력 백호를 X로 봄");
  // 어려움 AI 경제 기준(aiGoal): AI끼리 판에도 쓰이고, 보통·다른 모드·사람 좌석은 그대로
  const hG = E.newGame({ seed: 5, mode: "grand", difficulty: "hard" }), nG = E.newGame({ seed: 5, mode: "grand", difficulty: "normal" }), hQ = E.newGame({ seed: 5, mode: "quick", difficulty: "hard" });
  eq(VI.thresholds(hG, 1).econGold, Math.round(RU.VICTORY.grand.econGold * RU.DIFFICULTY_MODE.grand.hard.aiGoal.econGold), "큰 판 어려움 AI끼리: 경제 기준 ×aiGoal");
  eq([VI.thresholds(nG, 1).econGold, VI.thresholds(hQ, 1).econGold], [RU.VICTORY.grand.econGold, RU.VICTORY.quick.econGold], "보통 큰 판·빠른 판 어려움은 그대로");
  const hs2 = [{ faction: "hyeonmu", kind: "human" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }];
  const hH = E.newGame({ seed: 5, mode: "grand", difficulty: "hard", seats: hs2 });
  eq(VI.thresholds(hH, 0).econGold, RU.VICTORY.grand.econGold, "큰 판 어려움: 사람 좌석 기준은 그대로");
  eq(VI.thresholds(hH, 1).econGold, Math.round(Math.round(RU.VICTORY.grand.econGold * RU.DIFFICULTY_MODE.grand.hard.aiGoal.econGold) * RU.DIFFICULTY.hard.goalMul), "큰 판 어려움 사람 판: AI는 aiGoal × goalMul");
  // 결정성: 큰 판 AI 한 턴을 같은 상태에서 두 번 → 같은 행동
  const d1 = AI.runTurn(tG, {}), d2 = AI.runTurn(tG, {});
  eq(JSON.stringify(d1.actions) === JSON.stringify(d2.actions) && E.hash(d1.state) === E.hash(d2.state), true, "큰 판 AI 한 턴 결정적");
}
done("unit_victory");
