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
done("unit_victory");
