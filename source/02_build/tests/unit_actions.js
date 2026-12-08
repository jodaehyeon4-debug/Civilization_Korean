/* 행동 검증·턴 흐름·퀴즈·외교 제안·사건 선택·저장 (ENGINE_API.md) */
"use strict";
const { E, K } = require("./harness.js")();
const { ok, eq, done } = require("./t.js");
const S = K.require("eng.state");
const W = E.W();
const seats = [{ faction: "hyeonmu", kind: "human", name: "가" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "human", name: "나" }, { faction: "jujak", kind: "ai" }];
let st = E.newGame({ seed: 11, seats });
eq([st.cur, st.phase, st.turn], [0, "play", 1], "시작: 좌석 0, 1턴");
let r = E.apply(st, { type: "endTurn", f: 1 });
ok(!r.ok && r.why === "notYourTurn" && r.state === st, "남의 차례 거절, 원본 그대로");
eq(E.apply(st, { type: "fly", f: 0 }).why, "badAction", "모르는 행동");
// 개척 + 퀴즈
const tg = E.settleTargets(st, 0);
ok(tg.length > 0 && tg[0].goldQuiz < tg[0].gold, "개척 후보와 퀴즈 할인 값");
const c0 = tg[0].city, qa = W.city[c0].quizAns[0];
const g0 = st.factions[0].gold;
r = E.apply(st, { type: "settle", f: 0, city: c0, quiz: { qi: 0, choice: qa } });
ok(r.ok && r.state.owner[c0] === 0, "개척 성공");
eq(g0 - r.state.factions[0].gold, tg[0].goldQuiz, "퀴즈 맞힘 → 엽전 반값");
eq(r.state.factions[0].tot.quiz, 1, "퀴즈 정답 수 +1");
st = r.state;
const tg2 = E.settleTargets(st, 0);
eq(E.apply(st, { type: "settle", f: 0, city: tg2[0].city }).why, "settleLimit", "표준: 턴당 개척 1");
eq(E.apply(st, { type: "settle", f: 0, city: c0 }).why, "notNeutral", "이미 가진 고을");
eq(E.apply(st, { type: "settle", f: 0, city: 0, quiz: { auto: true } }).why, "notNeutral", "사람 좌석 auto 금지 전에 검사 순서");
// 연구
eq(E.apply(st, { type: "research", f: 0, tech: 7 }).why, "era", "2시대 기술은 아직");
r = E.apply(st, { type: "research", f: 0, tech: 3 }); ok(r.ok, "봉수 연구"); st = r.state;
// 부스트 퀴즈: 영역이 다르면 거절, 맞으면 40%
const loc = W.quiz.byId; const qLoc = Object.keys(loc).find(q => loc[q].domain === "loc"), qLand = Object.keys(loc).find(q => loc[q].domain === "land");
eq(E.apply(st, { type: "quizAnswer", f: 0, kind: "boost", qid: qLand, choice: loc[qLand].answer }).why, "wrongDomain", "부스트: 기술 영역 문항만");
const prog0 = st.factions[0].prog[3] || 0;
r = E.apply(st, { type: "quizAnswer", f: 0, kind: "boost", qid: qLoc, choice: loc[qLoc].answer });
ok(r.ok && r.correct, "부스트 정답");
eq(r.state.factions[0].prog[3] - prog0, Math.round(30 * 0.4), "부스트 = 비용의 40%");
st = r.state;
eq(E.apply(st, { type: "quizAnswer", f: 0, kind: "boost", qid: qLoc, choice: loc[qLoc].answer }).why, "boostUsed", "부스트는 기술당 1번");
// 오늘의 탐구
r = E.apply(st, { type: "quizAnswer", f: 0, kind: "daily", qid: qLoc, choice: (loc[qLoc].answer + 1) % 3, reward: "cult" });
ok(r.ok && r.correct === false, "오늘의 탐구 오답 처리"); st = r.state;
eq(E.apply(st, { type: "quizAnswer", f: 0, kind: "daily", qid: qLoc, choice: 0 }).why, "dailyUsed", "오늘의 탐구 턴당 1번");
eq(E.apply(st, { type: "quizAnswer", f: 0, kind: "daily", auto: true }).why, "autoOnlyAi", "사람은 auto 불가");
// 정책
eq(E.apply(st, { type: "policy", f: 0, id: "silhak" }).why, "needCulture", "정책: 문화 부족");
st.factions[0].cult = 200;
r = E.apply(st, { type: "policy", f: 0, id: "silhak" }); ok(r.ok, "정책 채택"); st = r.state;
r = E.apply(st, { type: "policy", f: 0, id: "hyangyak" }); ok(r.ok, "둘째 정책"); st = r.state;
eq(E.apply(st, { type: "policy", f: 0, id: "heritage" }).why, "noSlot", "칸이 차면 replace 필요");
const cult0 = st.factions[0].cult;
r = E.apply(st, { type: "policy", f: 0, id: "heritage", replace: "silhak" });
ok(r.ok && r.state.factions[0].policies.includes("heritage") && !r.state.factions[0].policies.includes("silhak"), "정책 교체");
eq(cult0 - r.state.factions[0].cult, Math.round((30 + 15 * 2) * 0.5), "교체 비용 = 채택 비용의 절반");
st = r.state;
// 대기열
const cap = st.factions[0].capital;
r = E.apply(st, { type: "queueAdd", f: 0, item: { kind: "bld", id: "barracks", city: cap } }); ok(r.ok, "병영 넣기"); st = r.state;
eq(E.apply(st, { type: "queueAdd", f: 0, item: { kind: "bld", id: "barracks", city: cap } }).why, "queued", "같은 시설 두 번 안 됨");
eq(E.apply(st, { type: "queueAdd", f: 0, item: { kind: "bld", id: "market", city: cap } }).why, "needTech", "장터는 기술 필요");
const price = E.buyPrice(st, 0, 0);
st.factions[0].gold = price + 1;
r = E.apply(st, { type: "buy", f: 0, idx: 0 }); ok(r.ok && r.state.bld[cap].barracks === 1 && r.state.factions[0].gold === 1, "엽전으로 사기(남은 생산×2)");
st = r.state;
// 외교: 사람 → 사람 제안은 상대 차례에 답함
const rel = S.rel(st, 0, 2); rel.contact = true; rel.st = "peace";
r = E.apply(st, { type: "propose", f: 0, to: 2, give: [], get: [{ k: "trade" }] });
ok(r.ok && r.state.proposals.length === 1, "사람에게 제안 → 대기"); st = r.state;
eq(E.apply(st, { type: "propose", f: 0, to: 2, give: [{ k: "gold", n: 1 }], get: [] }).why, "pending", "같은 상대 대기 중 제안 금지");
r = E.apply(st, { type: "endTurn", f: 0 }); st = r.state;
eq(st.cur, 1, "다음 좌석(AI)");
let threw = false; try { E.ai.runTurn(E.clone(st)); } catch (e) { threw = true; }
ok(!threw, "AI 좌석 runTurn");
st = E.ai.runTurn(st).state;
eq(st.cur, 2, "AI 턴 뒤 사람 좌석 2");
threw = false; try { E.ai.runTurn(st); } catch (e) { threw = true; } ok(threw, "사람 좌석에 AI.runTurn은 오류");
const pr = st.proposals.find(p => p.to === 2 && p.from === 0);
ok(!!pr && E.legal(st, 2).proposals.length >= 1, "legal에 받은 제안");
r = E.apply(st, { type: "respond", f: 2, pid: pr.id, accept: true });
ok(r.ok && S.rel(r.state, 0, 2).trade, "수락 → 통상 조약"); st = r.state;
// 사람 → AI 제안은 바로 판정
const rel13 = S.rel(st, 2, 3); rel13.contact = true; rel13.st = "peace";
r = E.apply(st, { type: "propose", f: 2, to: 3, give: [{ k: "gold", n: 5 }], get: [] });
ok(r.ok && r.events.some(e => e.type === "proposalResult" && typeof e.accept === "boolean" && e.line), "AI는 즉시 수락/거절 + 대사 상황");
// 선전포고·휴전
r = E.apply(st, { type: "warnWar", f: 2, to: 0 });
ok(r.ok && r.events.some(e => e.type === "warWarning" && e.f === 2 && e.to === 0) && S.rel(r.state, 0, 2).st === "peace", "선전포고 예고: 상태는 평화 그대로");
eq(E.apply(r.state, { type: "warnWar", f: 2, to: 0 }).why, "alreadyWarned", "예고 중복 금지");
r = E.apply(st, { type: "declareWar", f: 2, to: 0 }); ok(r.ok && S.rel(r.state, 0, 2).st === "war" && !S.rel(r.state, 0, 2).trade, "선전포고: 통상 조약 파기"); st = r.state;
eq(E.apply(st, { type: "declareWar", f: 2, to: 0 }).why, "alreadyWar", "이미 전쟁");
// 사건 선택 단계
st.pendingChoice[0] = { id: "ev_yellow_dust", turn: st.turn };
r = E.apply(st, { type: "endTurn", f: 2 }); st = r.state;
st = E.ai.runTurn(st).state; // 좌석 3 AI
eq([st.cur, st.phase], [0, "choice"], "선택이 남은 사람 좌석은 턴 시작 전에 choice 단계");
eq(E.apply(st, { type: "endTurn", f: 0 }).why, "choiceFirst", "선택 먼저");
st.factions[0].gold = 30;
const gold = st.factions[0].gold;
r = E.apply(st, { type: "eventChoice", f: 0, choice: 0 });
ok(r.ok && r.state.phase === "play" && r.events.some(e => e.type === "turnStart"), "선택 뒤 턴 시작(수입)");
const chId = r.events.find(e => e.type === "eventChoice").id, pay = K.require("eng.events").CHOICES[chId][0].gold || 0;
eq(r.state.factions[0].gold, gold + pay + r.state.factions[0].lastIncome.gold, "선택지 비용(" + chId + ") 뒤 수입");
st = r.state;
// 저장·불러오기·해시
const sv = JSON.stringify(E.save(st));
const ld = E.load(sv);
ok(ld.ok && E.hash(ld.state) === E.hash(st), "저장 → 불러오기 같은 해시");
const bad = JSON.parse(sv); bad.v = 0;
eq(E.load(bad).why, "version", "버전 다르면 거절");
eq(E.load("{}").why, "format", "형식 오류");
// 같은 시드·같은 행동 → 같은 해시(핫시트·온라인 재현)
function play(seed) { let s = E.newGame({ seed }); const acts = []; for (let i = 0; i < 12; i++) { const x = E.ai.runTurn(s); acts.push(...x.actions); s = x.state; } return { s, acts }; }
const a = play(21); let b = E.newGame({ seed: 21 }); for (const x of a.acts) b = E.apply(b, x).state;
eq(E.hash(b), E.hash(a.s), "행동 목록 재생 = 같은 최종 상태");
// 튜토리얼: AI는 8턴까지 선전포고 못 함
const tu = E.newGame({ seed: 3, mode: "tutorial", seats: [{ faction: "hyeonmu", kind: "human" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }] });
const DI = K.require("eng.diplomacy"); const rr = S.rel(tu, 2, 0); rr.contact = true; rr.st = "peace";
eq(DI.canDeclareWar(tu, 2, 0).why, "tutorialPeace", "튜토리얼: AI 8턴까지 평화");
eq([tu.limits.turns, tu.limits.costMul], [20, 0.5], "튜토리얼 20턴·비용 ×0.5");
eq(W.city[tu.factions[0].capital].key, "11-서울", "튜토리얼 서울 시작");
// legal·fog
const lg = E.legal(st, 0); if (!("units" in lg)) console.log(Object.keys(lg), st.phase);
ok(["units", "settle", "research", "policies", "diplomacy", "todo"].every(k => k in lg), "legal 구조");
const fg = E.fog(st, 0); ok(fg.length === 167 && fg[st.factions[0].capital] === 2, "안개: 도읍은 보임");
// AI는 선전포고 전에 반드시 예고(전체 판 기록)
{
  let g = E.newGame({ seed: 4 }); const warned = {}; let bad = 0, wars = 0;
  while (g.phase !== "over") {
    const x = E.ai.runTurn(g); g = x.state;
    for (const a of x.actions) {
      if (a.type === "warnWar") warned[a.f + ">" + a.to] = g.turn;
      if (a.type === "declareWar") { wars++; if (!(a.f + ">" + a.to in warned)) bad++; }
    }
  }
  ok(wars > 0 && bad === 0, "AI 선전포고 " + wars + "번 모두 예고 뒤");
}
done("unit_actions");
