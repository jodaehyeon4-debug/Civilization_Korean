/* tests/unit_ux.js — 07 UX 엔진 조회·행동(ENGINE_API.md 13장, 07_ux_plan 6장 C-4·C-30·C-33·C-34 엔진 쪽)
 * nextActions 순서·조건 / buildPreview(실제 완공·산출 차) / incomeGroups 합 / suggest 결정성 / lessonGoal / codex·gsets 1회 /
 * unitHold 깸 / researchGoal 길·자동 다음 / endAt / st.hist 4장 / 결정성·저장·옛 저장 / 손님 허용 행동 */
"use strict";
const fs = require("fs"), path = require("path");
const { E, K, data } = require("./harness.js")();
const { ok, eq, done } = require("./t.js");
const S = K.require("eng.state"), RU = E.rules, W = E.W();
const HUMAN = [{ faction: "hyeonmu", kind: "human", name: "가" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }];
const TWO = [{ faction: "hyeonmu", kind: "human", name: "가" }, { faction: "cheongryong", kind: "human", name: "나" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }];
const A = (st, a) => E.apply(st, Object.assign({ f: st.cur }, a));
function must(st, f, o) { return E.nextActions(st, f, o).must.map(m => m.kind); }
function soft(st, f, o) { return E.nextActions(st, f, o).soft.map(m => m.kind); }
function aiOn(st) { while (st.phase !== "over" && st.factions[st.cur].kind === "ai") st = E.ai.runTurn(st).state; return st; }
// 사람 좌석 0: 간단한 봇(추천 연구·추천 공사·개척 1·상인 추천 목적지·사건 둘째·제안 거절)
function bot(st) {
  const f = st.cur; let r;
  if (st.phase === "choice") st = A(st, { type: "eventChoice", choice: 1 }).state;
  st.proposals.filter(p => p.to === f).forEach(p => { st = A(st, { type: "respond", pid: p.id, accept: false }).state; });
  const F = st.factions[f];
  if (!F.research) { const s = E.suggest(st, f, "tech", 1)[0]; if (s) st = A(st, { type: "research", tech: s.id }).state; }
  if (F.queue.length < 2) { const b = E.suggest(st, f, "build", 1)[0]; if (b) { r = A(st, { type: "queueAdd", item: { kind: b.kind, id: b.id, city: b.city, mk: b.mk } }); if (r.ok) st = r.state; } }
  const tg = E.settleTargets(st, f)[0];
  if (tg) { r = A(st, { type: "settle", city: tg.city }); if (r.ok) st = r.state; }
  st.units.filter(u => u.f === f && u.t === "merchant" && u.goal == null).forEach(u => {
    const b = E.routeCandidates(st, f, u.home, u.mk, 1)[0]; if (b) { r = A(st, { type: "merchantGoto", unit: u.id, to: b.to }); if (r.ok) st = r.state; }
  });
  return A(st, { type: "endTurn" }).state;
}
function play(st, rounds) {
  const t = st.turn + rounds;
  while (st.phase !== "over" && st.turn < t) { st = aiOn(st); if (st.phase === "over") break; st = st.factions[st.cur].kind === "ai" ? st : bot(st); }
  return aiOn(st);
}

/* ---------- 1. nextActions 순서(4.2.2) ---------- */
let st = E.newGame({ seed: 5, seats: HUMAN, mode: "quick" });
let na = E.nextActions(st, 0);
eq(na.must.map(m => m.kind), ["research", "queue"], "1턴: 연구 → 공사");
ok(na.must[0].items[0].tech > 0 && na.must[0].items[0].turns >= 1, "연구 추천 기술·턴");
ok(na.must[1].items[0].city === st.factions[0].capital && na.must[1].items[0].id, "공사 추천 고을·시설");
ok(soft(st, 0).indexOf("settle") >= 0 && soft(st, 0).indexOf("unitPeace") >= 0, "개척 남음·평화 부대는 선택 일(soft)");
eq(na.end, { turn: 1, season: "spring", left: 29, limit: 30, endAt: null }, "end 정보");
let s2 = A(st, { type: "research", tech: na.must[0].items[0].tech }).state;
eq(must(s2, 0), ["queue"], "연구 고른 뒤 공사만");
s2 = A(s2, { type: "queueAdd", item: { kind: "bld", id: na.must[1].items[0].id, city: na.must[1].items[0].city } }).state;
eq(must(s2, 0), [], "필수 없음 → 다음 계절로");
// 사건 선택지가 맨 앞, 선택 단계에서는 그것만
let sc = E.clone(s2); sc.pendingChoice[0] = { id: "ev_heatwave", turn: sc.turn }; sc.phase = "choice";
eq(must(sc, 0), ["choice"], "사건 선택 단계: choice만");
eq(E.nextActions(sc, 0).must[0].items, [{ event: "ev_heatwave" }], "choice items = 사건 id");
// 제안
let sp = E.clone(st); sp.proposals.push({ id: 99, from: 1, to: 0, give: [{ k: "trade" }], get: [{ k: "trade" }], turn: 1 });
eq(must(sp, 0).slice(0, 2), ["proposal", "research"], "제안 → 연구 순");
eq(E.nextActions(sp, 0).must[0].items, [{ pid: 99, from: 1, deal: "trade" }], "제안 items(pid·from·deal)");
// 상인: 목적지 없음 → must, 지키기·대기면 빠짐
let sm = E.newGame({ seed: 5, seats: HUMAN, mode: "tutorial" });
const mu = sm.units.find(u => u.f === 0 && u.t === "merchant");
ok(must(sm, 0).indexOf("merchant") >= 0, "배우기 판: 쉬는 보부상 → 상인 보내기");
const mi = E.nextActions(sm, 0).must.find(m => m.kind === "merchant").items[0];
ok(mi.unit === mu.id && mi.city === mu.at && mi.to >= 0 && mi.gold > 0, "상인 items: unit·city·추천 to·gold");
ok(must(sm, 0, { skip: [mu.id] }).indexOf("merchant") < 0, "이번 계절 대기(skip) 상인은 빠짐");
let smh = A(sm, { type: "unitHold", unit: mu.id, hold: true });
ok(smh.ok && smh.state.units.find(u => u.id === mu.id).hold === 1, "unitHold → u.hold = 1");
ok(must(smh.state, 0).indexOf("merchant") < 0, "계속 지키기 상인은 빠짐");
ok(must(A(smh.state, { type: "unitHold", unit: mu.id, hold: false }).state, 0).indexOf("merchant") >= 0, "지키기 풀면 다시");
eq(A(sm, { type: "unitHold", unit: 2 + 1000, hold: true }).why, "notYourUnit", "남의/없는 부대 지키기 거절");
let smg = A(sm, { type: "merchantGoto", unit: mu.id, to: mi.to });
ok(smg.ok && must(smg.state, 0).indexOf("merchant") < 0, "목적지를 정하면 빠짐");
// 전쟁: 부대는 적과 맞닿을 때만 must, 평화 때는 soft
let sw = E.newGame({ seed: 8, seats: HUMAN, mode: "quick" });
sw.factions.forEach(F => { F.research = 1; F.queue.push({ kind: "unit", id: "inf", city: F.capital, prog: 0, cost: 99 }); });
const myInf = sw.units.find(u => u.f === 0 && u.t === "inf");
const enemyCity = W.land[myInf.at].find(c => sw.owner[c] < 0);
sw.owner[enemyCity] = 1; S.rel(sw, 0, 1).contact = true;
ok(must(sw, 0).indexOf("unit") < 0 && soft(sw, 0).indexOf("unitPeace") >= 0, "평화: 부대는 soft");
S.rel(sw, 0, 1).st = "war"; S.rel(sw, 0, 1).warSince = sw.turn;
na = E.nextActions(sw, 0);
const um = na.must.find(m => m.kind === "unit");
ok(um && um.items.some(x => x.unit === myInf.id && x.near === 1), "전쟁 + 적 고을과 맞닿음 → 부대 must(near = 적 세력)");
ok(soft(sw, 0).indexOf("unitPeace") < 0, "전쟁 중엔 unitPeace 없음");
ok(!E.nextActions(sw, 0, { skip: [myInf.id] }).must.find(m => m.kind === "unit" && m.items.some(x => x.unit === myInf.id)), "skip 부대 빠짐");
// 판 끝·탈락
let so = E.clone(st); so.phase = "over"; eq(E.nextActions(so, 0).must, [], "판 끝 must 없음");

/* ---------- 2. unitHold 자동 깸 ---------- */
let sh = E.clone(sw); sh.units.find(u => u.id === myInf.id).hold = 1;
const enemyU = S.addUnit(sh, 1, "inf", enemyCity);
ok(!E.nextActions(sh, 0).must.some(m => m.kind === "unit" && m.items.some(x => x.unit === myInf.id)), "지키기 부대는 전쟁 중에도 빠짐");
// 다음 내 턴 시작에 적 부대가 곁에 있으면 깸
let ev = [];
K.require("eng.apply").beginTurn(sh, 0, ev);
ok(!sh.units.find(u => u.id === myInf.id).hold, "beginTurn: 적 부대가 곁에 오면 hold 풀림");
ok(ev.some(e => e.type === "unitWoke" && e.unit === myInf.id && e.why === "enemy" && e.f === 0), "이벤트 unitWoke{why:enemy}");
void enemyU;
// 선전포고 → 두 세력의 지키기 부대 깸
let sd = E.newGame({ seed: 8, seats: TWO, mode: "quick" });
sd.owner[W.land[sd.factions[0].capital][0]] = 1; S.rel(sd, 0, 1).contact = true; S.rel(sd, 0, 1).st = "peace";
sd.units.forEach(u => { if (u.f <= 1) u.hold = 1; });
let rd = A(sd, { type: "declareWar", to: 1 });
ok(rd.ok && !rd.state.units.some(u => u.f <= 1 && u.hold), "선전포고 → 양쪽 지키기 부대 모두 깸");
ok(rd.events.filter(e => e.type === "unitWoke" && e.why === "war").length === sd.units.filter(u => u.f <= 1).length, "unitWoke{why:war} 부대 수만큼");
// 손으로 옮기면 풀림
let sv = E.newGame({ seed: 5, seats: HUMAN, mode: "quick" });
sv = A(sv, { type: "unitHold", unit: sv.units[0].id, hold: true }).state;
const to1 = Object.keys(E.reachable(sv, sv.units[0].id)).map(Number).find(c => c !== sv.units[0].at);
if (to1 != null) { const rm = A(sv, { type: "move", unit: sv.units[0].id, to: to1 }); ok(rm.ok && !rm.state.units[0].hold, "이동하면 hold 풀림"); }

/* ---------- 3. buildPreview: 산출 차 = 실제로 지은 뒤 차, 턴 = 실제 완공 ---------- */
let nDelta = 0, badDelta = 0, nTurns = 0, badTurns = 0, nTurnsAll = 0;
for (let seed = 1; seed <= 6; seed++) {
  let g = play(E.newGame({ seed, seats: HUMAN, mode: "quick" }), 6 + seed);
  if (g.phase === "over" || g.cur !== 0) continue;
  const F = g.factions[0];
  S.citiesOf(g, 0).forEach(c => {
    RU.FAC_ORDER.forEach(id => {
      if (nDelta >= 120) return;
      const it = { kind: "bld", id, city: c };
      const pv = E.buildPreview(g, 0, it);
      if (!pv.ok || pv.queued) return;
      const h0 = E.hash(g);
      const g2 = E.clone(g); g2.factions[0].gold = 99999;
      let r = A(g2, { type: "queueAdd", item: it, at: 0 }); if (!r.ok) return;
      const y0 = E.cityYield(r.state, 0, c), hp0 = E.happiness(r.state, 0).value;
      r = A(r.state, { type: "buy", idx: 0 }); if (!r.ok) return;
      const y1 = E.cityYield(r.state, 0, c), hp1 = E.happiness(r.state, 0).value;
      nDelta++;
      const d = { food: y1.food - y0.food, prod: y1.prod - y0.prod, gold: y1.gold - y0.gold, cult: y1.cult - y0.cult, sci: y1.sci - y0.sci, happy: hp1 - hp0 };
      if (JSON.stringify(d) !== JSON.stringify(pv.delta)) { badDelta++; if (badDelta < 4) console.log("  delta", id, c, JSON.stringify(d), JSON.stringify(pv.delta)); }
      if (E.hash(g) !== h0) badDelta++;
    });
  });
  // 완공 턴: 대기열 맨 뒤에 넣고 실제로 몇 번째 내 턴 시작에 지어지는지(생산이 그 사이 같으면 정확히 같아야 함)
  const cand = [];
  S.citiesOf(g, 0).forEach(c => RU.FAC_ORDER.forEach(id => { const p = E.buildPreview(g, 0, { kind: "bld", id, city: c }); if (p.ok && !p.queued && p.turns) cand.push({ it: { kind: "bld", id, city: c }, p }); }));
  cand.slice(0, 6).forEach(({ it, p }) => {
    let r = A(g, { type: "queueAdd", item: it }); if (!r.ok) return;
    let s = r.state, prods = [], k = 0, built = false;
    while (k < 12 && s.phase !== "over") {
      s = A(s, { type: "endTurn" }).state; s = aiOn(s); if (s.phase === "over") break;
      if (s.phase === "choice") s = A(s, { type: "eventChoice", choice: 1 }).state;   // 사건을 고른 뒤에 내 턴 시작(생산) 처리
      k++; prods.push(s.factions[0].lastIncome.prod);
      if (s.bld[it.city][it.id] >= 1 && !s.factions[0].queue.some(q => q.kind === "bld" && q.id === it.id && q.city === it.city)) { built = true; break; }
    }
    if (!built) return;
    nTurnsAll++;
    const prod0 = E.income(g, 0).total.prod;
    if (prods.every(x => x === prod0)) { nTurns++; if (k !== p.turns) { badTurns++; console.log("  turns", it.id, k, p.turns); } }
  });
}
ok(nDelta >= 60 && badDelta === 0, `buildPreview 산출 차 = 실제(${nDelta}건, 틀림 ${badDelta}) · 조회 뒤 해시 그대로`);
ok(nTurnsAll >= 10 && badTurns === 0, `buildPreview 완공 턴 = 실제(생산이 같았던 ${nTurns}건 정확, 전체 ${nTurnsAll}건)`);
// 대기열 자리·사기 값·부대
let sb2 = E.newGame({ seed: 2, seats: HUMAN, mode: "quick" });
const cap0 = sb2.factions[0].capital;
let pv0 = E.buildPreview(sb2, 0, { kind: "unit", id: "inf", city: cap0 });
eq(pv0.extra.unit, { atk: 10, def: 10, mv: 1 }, "부대 미리 보기 공·방·이동");
eq(pv0.buy, pv0.cost * RU.ECON.buyGoldPerProd, "사기 값 = 비용 × 2");
sb2 = A(sb2, { type: "queueAdd", item: { kind: "unit", id: "inf", city: cap0 } }).state;
let pv1 = E.buildPreview(sb2, 0, { kind: "unit", id: "inf", city: cap0 });
ok(pv1.queued && pv1.pos === 0, "이미 대기열에 있으면 queued·그 자리");
let pv2 = E.buildPreview(sb2, 0, { kind: "bld", id: "academy", city: cap0 });
ok(pv2.pos === 1 && pv2.turns >= pv0.turns, "뒤 자리 → 앞 항목만큼 더 걸림");
ok(E.buildPreview(sb2, 0, { kind: "bld", id: "academy", city: cap0 }, 0).turns <= pv2.turns, "at 0 → 더 빨리");
eq(E.buildPreview(sb2, 0, { kind: "bld", id: "factory", city: cap0 }).why, "needTech", "못 짓는 이유(why)");

/* ---------- 4. incomeGroups: 묶음 합 = 상단 +N ---------- */
let nInc = 0, badInc = 0;
for (let seed = 1; seed <= 5; seed++) {
  let g = E.newGame({ seed, seats: HUMAN, mode: "quick" });
  for (let k = 0; k < 4; k++) {
    g = play(g, 3); if (g.phase === "over") break;
    for (let f = 0; f < 4; f++) {
      if (!g.factions[f].alive) continue;
      const ig = E.incomeGroups(g, f), inc = E.income(g, f);
      ["food", "prod", "gold", "cult", "sci"].forEach(k2 => {
        nInc++;
        const o = ig[k2], sum = o.plus.concat(o.minus).reduce((a, x) => a + x.v, 0);
        if (sum !== o.total || o.total !== inc.net[k2] || o.plus.length > 4 || o.minus.length > 4) { badInc++; if (badInc < 4) console.log("  inc", k2, sum, o.total, inc.net[k2]); }
      });
      const hs = ig.happy.plus.concat(ig.happy.minus).reduce((a, x) => a + x.v, 0);
      if (hs !== inc.happy.value) badInc++;
    }
  }
}
ok(nInc >= 200 && badInc === 0, `incomeGroups 합 = income().net (${nInc}건)`);

/* ---------- 5. suggest 결정성·모양·why 코드 ---------- */
const WHY = ["settleUp", "capFull", "coastN", "plainN", "mountainN", "goal", "soon", "boost", "defense", "happyLow"];
let sg = play(E.newGame({ seed: 9, seats: HUMAN, mode: "quick" }), 10);
const h9 = E.hash(sg);
["tech", "build", "policy"].forEach(k => {
  const a1 = JSON.stringify(E.suggest(sg, 0, k, 3)), a2 = JSON.stringify(E.suggest(E.clone(sg), 0, k, 3));
  ok(a1 === a2, "suggest " + k + " 결정적");
  JSON.parse(a1).forEach(x => ok(Array.isArray(x.why) && x.why.every(w => WHY.indexOf(w.code) >= 0), "why 코드는 W27 키(" + k + ")"));
});
ok(E.hash(sg) === h9, "조회(nextActions·suggest·buildPreview·codex) 뒤 해시 그대로");
E.nextActions(sg, 0); E.codex(sg, 0); E.incomeGroups(sg, 0); E.lessonGoal(sg, 0, "terrain"); E.eventArea(sg, "ev_drought");
ok(E.hash(sg) === h9, "조회 여러 개 뒤에도 해시 그대로");
const tsug = E.suggest(sg, 0, "tech", 5);
ok(tsug.every(x => E.techTree(sg, 0).find(t => t.id === x.id).state === "open" && x.turns >= 1), "기술 추천은 지금 연구 가능한 것만");
const bsug = E.suggest(sg, 0, "build", 5);
ok(bsug.every(x => E.buildPreview(sg, 0, x).ok), "공사 추천은 지금 넣을 수 있는 것만");
// 수업 목표 가산
let sgl = E.newGame({ seed: 9, seats: HUMAN, mode: "lesson", lessonGoal: "terrain" });
ok(E.suggest(sgl, 0, "tech", 6).some(x => x.why.some(w => w.code === "goal")), "수업 목표 → why goal");

/* ---------- 6. researchGoal ---------- */
let sr = E.newGame({ seed: 4, seats: HUMAN, mode: "quick" });
let rg = A(sr, { type: "researchGoal", tech: 13 });
ok(rg.ok, "연구 예약 13(경부고속도로)");
eq(rg.state.factions[0].rplan, [2, 8, 13], "선행 길 = 역참 → 철도 → 경부고속도로");
eq(rg.state.factions[0].research, 2, "연구가 비어 있으면 길의 첫 기술을 바로");
ok(rg.events.some(e => e.type === "researchSet" && e.auto && e.tech === 2), "researchSet{auto:true}");
eq(A(sr, { type: "researchGoal", tech: 99 }).why, "noTech", "없는 기술");
// 마치면 다음 계획 기술 자동(시대가 모자라면 기다림)
let sr2 = E.clone(rg.state); sr2.factions[0].prog[2] = 9999;
let evs = []; K.require("eng.tech").addScience(sr2, 0, 1, evs);
ok(sr2.factions[0].techs[2] && evs.some(e => e.type === "techDone" && e.tech === 2), "역참 완료");
ok(sr2.factions[0].research == null && sr2.factions[0].rplan.join() === "8,13", "철도는 2시대라 아직 못 고름 — 예약은 남음");
// 시대 채우기용 손 연구는 예약을 지우지 않음
let sr3 = A(sr2, { type: "research", tech: 1 });
ok(sr3.ok && sr3.state.factions[0].rplan && sr3.state.factions[0].rplan.join() === "8,13", "예약에 지금 가능한 기술이 없으면 손 연구해도 예약 유지");
sr3.state.factions[0].era = 2; sr3.state.factions[0].research = null;
evs = []; K.require("eng.tech").nextFromPlan(sr3.state, 0, evs);
eq(sr3.state.factions[0].research, 8, "시대가 오르면 다음 계획 기술(철도) 저절로");
// 예약에 가능한 기술이 있는데 다른 기술을 손으로 고르면 예약 지움
let sr4 = A(rg.state, { type: "research", tech: 3 });
ok(sr4.ok && !sr4.state.factions[0].rplan, "예약에서 벗어난 손 연구 → 예약 지움");
let sr5 = A(rg.state, { type: "research", tech: 2 });
ok(sr5.ok && sr5.state.factions[0].rplan, "예약 안의 기술을 손으로 고르면 유지");
ok(E.nextActions(rg.state, 0).must.every(m => m.kind !== "research"), "예약으로 연구가 정해지면 연구 고르기 없음");
let sr6 = E.clone(sr2); sr6.factions[0].era = 2;
eq(E.nextActions(sr6, 0).must.find(m => m.kind === "research").items[0].tech, 8, "연구 고르기 추천 = 예약 길의 다음 기술");
ok(E.suggest(sr6, 0, "tech", 1)[0].plan === true, "추천에 plan:true");

/* ---------- 7. endAt(교사 마무리) ---------- */
let se = E.newGame({ seed: 6, seats: HUMAN, mode: "lesson" });
eq([se.limits.turns, se.limits.costMul, se.limits.settlePerTurn], [18, RU.MODES.lesson.costMul, 2], "수업 판 18턴");
eq(E.apply(se, { type: "endAt", f: 0, turn: 0 }).why, "badTurn", "지난 턴 거절");
eq(E.apply(se, { type: "endAt", f: 0, turn: 19 }).why, "badTurn", "원래 턴 수보다 길게 거절");
eq(E.apply(se, { type: "endAt", f: 0, turn: 2.5 }).why, "badTurn", "정수가 아니면 거절");
se = aiOn(bot(se));
ok(se.cur === 0 && se.turn === 2, "2턴 사람 차례");
// AI 차례 중에도(차례와 상관없이) 받는다
let seAi = E.clone(se); seAi.cur = 2;
let re = E.apply(seAi, { type: "endAt", f: 0, turn: 3 });
ok(re.ok && re.state.limits.turns === 3 && re.state.endAt.turn === 3 && re.state.endAt.orig === 18, "endAt: 남의 차례에도 받음, 원래 턴 보존");
ok(re.events.some(e => e.type === "endSet" && e.turn === 3) && re.state.log.some(l => l.t === "endSet"), "이벤트·일지 endSet");
eq(E.nextActions(re.state, 0).end.endAt, 3, "nextActions.end.endAt");
let reC = E.apply(re.state, { type: "endAt", f: 0, turn: 18 });
ok(reC.ok && reC.state.limits.turns === 18 && !reC.state.endAt, "원래 턴 수로 → 마무리 취소");
let rs = E.apply(se, { type: "endAt", f: 0, turn: 3 }).state;
for (let g = 0; g < 30 && rs.phase !== "over"; g++) rs = rs.factions[rs.cur].kind === "ai" ? aiOn(rs) : bot(rs);
ok(rs.phase === "over" && rs.winner.turn <= 3, "마무리 턴이 끝나면 결산(" + (rs.winner && rs.winner.type) + " " + (rs.winner && rs.winner.turn) + "턴)");
eq(E.apply(rs, { type: "endAt", f: 0, turn: 5 }).why, "gameOver", "판 끝 뒤 endAt 거절");
eq(E.apply(se, { type: "endAt", f: 9, turn: 5 }).why, "badSeat", "없는 좌석");
// 손님 허용 행동(net/hotseat.js GUEST_TYPES)
const hs = fs.readFileSync(path.join(__dirname, "../app2/js/net/hotseat.js"), "utf8");
const GT = new Function("return " + hs.match(/var GUEST_TYPES = (\{[\s\S]*?\});/)[1])();
ok(GT.unitHold && GT.researchGoal && !GT.endAt && !GT.seat, "GUEST_TYPES: unitHold·researchGoal 있음, endAt·seat 없음(호스트만)");

/* ---------- 8. st.hist(영토 4컷) ---------- */
let sl = E.newGame({ seed: 12, seats: HUMAN, mode: "lesson" });
eq(sl.hist.t, [1], "새 판: 1장");
ok(sl.hist.own[0].length === W.n && /^[-0-3]+$/.test(sl.hist.own[0]) && sl.hist.own[0][sl.factions[0].capital] === "0", "소유 문자열 167자, 도읍 = 세력 번호");
for (let g = 0; g < 200 && sl.phase !== "over"; g++) sl = sl.factions[sl.cur].kind === "ai" ? aiOn(sl) : bot(sl);
ok(sl.phase === "over" && sl.hist.t.length <= 4, "판 끝: 최대 4장");
if (sl.winner.turn === 18) eq(sl.hist.t, [1, 6, 12, 18], "18턴 판 = 1·6·12·18턴");
else ok(sl.hist.t[sl.hist.t.length - 1] === sl.winner.turn, "즉시 승리: 마지막 장 = 끝난 턴");
eq(sl.hist.own[sl.hist.own.length - 1], S.ownString(sl), "마지막 장 = 판 끝 지도");
// endAt으로 T가 줄면 남은 장을 새 T로
let sh2 = E.newGame({ seed: 12, seats: HUMAN, mode: "quick" });
for (let g = 0; g < 400 && sh2.turn < 8 && sh2.phase !== "over"; g++) sh2 = sh2.factions[sh2.cur].kind === "ai" ? aiOn(sh2) : bot(sh2);
sh2 = E.apply(sh2, { type: "endAt", f: 0, turn: 9 }).state;
for (let g = 0; g < 400 && sh2.phase !== "over"; g++) sh2 = sh2.factions[sh2.cur].kind === "ai" ? aiOn(sh2) : bot(sh2);
ok(sh2.phase === "over" && sh2.hist.t.length >= 3 && sh2.hist.t.every((t, i) => i === 0 || t > sh2.hist.t[i - 1]), "endAt 뒤 기록 " + JSON.stringify(sh2.hist.t));

/* ---------- 9. 수업 목표(G3) ---------- */
eq(E.lessonGoal(sl, 0, "nope"), null, "모르는 목표 null");
eq(E.lessonGoal(E.newGame({ seed: 1, seats: HUMAN }), 0), null, "목표 없는 판 null");
let sx = E.newGame({ seed: 3, seats: HUMAN, mode: "lesson", lessonGoal: "exchange" });
eq(sx.lessonGoal, "exchange", "st.lessonGoal 저장");
eq(E.lessonGoal(sx, 0).steps.map(s => s.code), ["goods2", "region_route"], "exchange 단계 code(W24)");
eq(E.lessonGoal(sx, 0, "terrain").steps.map(s => [s.code, s.need]), [["land3", 3], ["terrain_fac", 2]], "terrain 단계 code·need");
eq(E.lessonGoal(sx, 0, "industry").steps.map(s => [s.code, s.need]), [["transport_tech", 2], ["industry_route", 2]], "industry 단계 code·need");
let si = E.clone(sx); si.factions[0].techs[6] = 1; si.factions[0].techs[11] = 1; si.factions[0].techs[7] = 1;
eq(E.lessonGoal(si, 0, "industry").steps[0].have, 2, "교통 기술 = [2,6,8,11,13,17,20,21] 중 가진 수(7 개항장은 빠짐)");
// 무역로 두 개(다른 특산물·다른 권역) → 달성, 도장 기록은 끊겨도 남음
let sxr = E.clone(sx); const F0 = sxr.factions[0], home = F0.capital;
const far = [];
for (let c = 0; c < W.n && far.length < 2; c++) if (c !== home && W.city[c].goods.length && E.regionOfCity(c) !== E.regionOfCity(home)) far.push(c);
far.forEach((c, i) => sxr.routes.push({ id: 900 + i, f: 0, from: home, to: c, kind: "land", dist: 7, newN: W.city[c].goods.length, goods: W.city[c].goods.slice(0, 1).concat(i ? W.city[far[0]].goods.slice(0, 0) : []), foreign: false, since: 1, off: false, offUntil: 0 }));
if (W.city[far[0]].goods[0] === W.city[far[1]].goods[0]) sxr.routes[1].goods = ["__x"];
const lg = E.lessonGoal(sxr, 0);
ok(lg.done && lg.steps[0].have === 2 && lg.steps[1].have === 1, "exchange 달성(들여온 특산물 2·다른 권역 무역로 1)");
let rl = A(sxr, { type: "queueRemove", idx: 0 });
if (!rl.ok) rl = A(sxr, { type: "unitHold", unit: sxr.units.find(u => u.f === 0).id, hold: true });
ok(rl.ok && rl.state.factions[0].lgoal && rl.state.factions[0].lgoal.id === "exchange" && rl.events.some(e => e.type === "lessonGoalDone" && e.f === 0), "행동 뒤 F.lgoal 기록 + lessonGoalDone");
let rl2 = E.clone(rl.state); rl2.routes = [];
ok(E.lessonGoal(rl2, 0).done && E.lessonGoal(rl2, 0).turn === rl.state.factions[0].lgoal.turn, "무역로가 끊겨도 달성 유지(turn)");

/* ---------- 10. 특산물 도감·권역 세트(G5) ---------- */
// 기록은 특산물이 늘 수 있는 행동(고을 얻음·무역로·거래·턴 시작) 뒤에 한다 → 사람 4좌석 판에서 endTurn(다음 좌석 turnStart)으로 확인
const FOUR = ["hyeonmu", "cheongryong", "baekho", "jujak"].map((f, i) => ({ faction: f, kind: "human", name: "사람" + i }));
let sg5 = E.newGame({ seed: 7, seats: FOUR, mode: "quick" });
const cx = E.codex(sg5, 0);
eq(cx.regions.map(r => r.id), ["capital", "gangwon", "chungcheong", "honam", "yeongnam", "jeju"], "권역 6개 id(W26)");
eq(cx.regions.map(r => r.need), [3, 3, 3, 3, 3, 2], "제주 need 2 · 나머지 3");
eq(cx.regions.find(r => r.id === "jeju").goods.map(g => g.g).sort(), ["citrus", "tea"], "제주 = 녹차·감귤");
eq(cx.total.all, W.goodsIds.length, "전체 특산물 수");
eq(cx.cult, RU.GOODS_SET.cult, "세트 보너스 문화");
// 강원 3종을 한 번에 → 세트 기록(문화 +GOODS_SET.cult) 한 번, 다시 얻어도 또 안 줌
let sk = E.clone(sg5); const Fk = sk.factions[0];
const gw = [];
for (let c = 0; c < W.n && gw.length < 3; c++) if (sk.owner[c] < 0 && E.regionOfCity(c) === "gangwon" && W.city[c].goods.some(g => E.regionGoods("gangwon").indexOf(g) >= 0 && gw.every(x => W.city[x].goods.indexOf(g) < 0))) gw.push(c);
gw.forEach(c => { sk.owner[c] = 0; });
const cult0 = Fk.cult, tot0 = Fk.tot.cult;
let rq = A(sk, { type: "queueAdd", item: { kind: "unit", id: "inf", city: Fk.capital } });
ok(rq.ok && !rq.events.some(e => e.type === "goodFirst"), "공사 넣기 같은 행동 뒤에는 기록 검사 안 함");
let rk = A(rq.state, { type: "endTurn" });
ok(rk.ok && rk.state.factions[0].gsets.gangwon === sk.turn, "강원 세트 기록(gsets)");
const SC = RU.GOODS_SET.cult;
ok(rk.state.factions[0].cult >= cult0 + SC && rk.state.factions[0].tot.cult >= tot0 + SC, "세트 문화 +" + SC + "(창고·누적)");
// D2 결정: 지금 규칙은 cult 0(도감 도장·쪽지만). 보너스 장치 자체는 값을 잠깐 바꿔 같은 행동을 다시 두어 차이로 확인
eq(SC, 0, "G5 세트 보너스 문화 0(D2 결정 — 학습용 수집 보상만)");
{
  const keep = RU.GOODS_SET.cult; RU.GOODS_SET.cult = 4;
  try {
    const rkT = A(A(sk, { type: "queueAdd", item: { kind: "unit", id: "inf", city: Fk.capital } }).state, { type: "endTurn" });
    ok(rkT.ok && rkT.state.factions[0].cult - rk.state.factions[0].cult === 4 && rkT.state.factions[0].tot.cult - rk.state.factions[0].tot.cult === 4 &&
       rkT.events.some(e => e.type === "goodsSet" && e.region === "gangwon" && e.cult === 4), "보너스 값이 있으면 창고·누적 문화에 그만큼(장치 확인, cult 4로)");
  } finally { RU.GOODS_SET.cult = keep; }
}
ok(rk.events.some(e => e.type === "goodsSet" && e.region === "gangwon" && e.goods.length === 3 && e.cult === RU.GOODS_SET.cult), "이벤트 goodsSet");
ok(rk.events.filter(e => e.type === "goodFirst").length >= 3 && rk.state.factions[0].gfirst[W.city[gw[0]].goods[0]][1] === "settle", "goodFirst 기록 [turn, how, from, to]");
const cxk = E.codex(rk.state, 0).regions.find(r => r.id === "gangwon");
ok(cxk.done && cxk.turn === sk.turn && cxk.have >= 3 && cxk.goods.some(g => g.first), "codex: done·turn·first");
let rk2 = E.clone(rk.state); gw.forEach(c => { rk2.owner[c] = -1; });
let rk3 = A(rk2, { type: "endTurn" }); gw.forEach(c => { rk3.state.owner[c] = 0; });
let rk4 = A(rk3.state, { type: "endTurn" });
ok(rk4.ok && rk4.state.factions[0].cult === rk3.state.factions[0].cult && !rk4.events.some(e => e.type === "goodsSet" && e.f === 0), "세트 보너스는 권역마다 한 번(gsets 1회)");
// 무역로로 얻은 특산물 how = route
let sroute = E.clone(sg5);
const rto = W.land[sroute.factions[0].capital].find(c => sroute.owner[c] < 0 && W.city[c].goods.some(g => !E.goodsOf(sroute, 0)[g]));
if (rto != null) {
  sroute.routes.push({ id: 950, f: 0, from: sroute.factions[0].capital, to: rto, kind: "land", dist: 1, newN: 1, goods: [], foreign: false, since: 1, off: false, offUntil: 0 });
  const rr = A(sroute, { type: "endTurn" });
  const gid = W.city[rto].goods.find(g => !E.goodsOf(sg5, 0)[g]);
  eq(rr.state.factions[0].gfirst[gid], [sroute.turn, "route", sroute.factions[0].capital, rto], "무역로로 얻음 → [turn,'route',from,to]");
}
// 처음부터 가진 것 = start
let sst = E.newGame({ seed: 1, seats: HUMAN, preset: "sabang" });
const cg = W.city[sst.factions[1].capital].goods[0];
if (cg) eq(sst.factions[1].gfirst[cg][1], "start", "도읍 특산물 how = start");

/* ---------- 10b. 권역 세트 = 그 권역 고을에서 얻은 것만(사용자 결정 (다) 2026-12-08) ---------- */
{
  const YJ = W.city.findIndex(c => c.name === "여주시");
  ok(YJ >= 0 && E.regionOfCity(YJ) === "capital" && W.city[YJ].goods.indexOf("rice") >= 0, "여주시 = 수도권 · 쌀 산지");
  const yjG = W.city[YJ].goods.slice();
  ok(yjG.every(g => E.regionGoods("honam").indexOf(g) >= 0), "여주시 특산물 " + yjG.join("·") + "은 호남 목록에도 있음(옛 규칙이면 여주 하나로 호남 도장)");
  let sy = E.clone(sg5);
  const F0 = sy.factions[0], cap = F0.capital;
  ok(E.regionOfCity(cap) !== "honam", "현무 도읍은 호남 밖");
  sy.routes.push({ id: 960, f: 0, from: cap, to: YJ, kind: "land", dist: 3, newN: 3, goods: yjG.slice(), foreign: false, since: sy.turn, off: false, offUntil: 0 });
  const ry = A(sy, { type: "endTurn" });
  ok(ry.ok, "여주 무역로 뒤 턴 넘김");
  const Fy = ry.state.factions[0];
  ok(Fy.greg && Fy.greg.capital && Fy.greg.capital.rice && Fy.greg.capital.rice[1] === "route" && Fy.greg.capital.rice[4] === YJ, "greg.capital.rice = [turn,'route',도읍,여주,여주]");
  ok(!(Fy.greg.honam && Fy.greg.honam.rice), "호남 권역 기록에는 쌀 없음(여주는 수도권)");
  ok(Fy.gsets.capital != null && ry.events.some(e => e.type === "goodsSet" && e.f === 0 && e.region === "capital" && e.src.every(c => c === YJ || E.regionOfCity(c) === "capital")), "수도권 세트: 여주에서 얻은 3종으로 도장(goodsSet.src = 수도권 고을)");
  ok(Fy.gsets.honam == null && !ry.events.some(e => e.type === "goodsSet" && e.f === 0 && e.region === "honam"), "호남 세트는 안 찍힘(여주 무역로만으로는 셈 안 함)");
  const cxy = E.codex(ry.state, 0);
  const hcap = cxy.regions.find(r => r.id === "capital"), hho = cxy.regions.find(r => r.id === "honam");
  const rCap = hcap.goods.find(g => g.g === "rice"), rHo = hho.goods.find(g => g.g === "rice");
  ok(rCap.have && rCap.inRegion && rCap.src === YJ && rCap.got[4] === YJ, "도감 수도권 쌀: inRegion·src 여주");
  ok(rHo.have && !rHo.inRegion && rHo.src == null && !rHo.got, "도감 호남 쌀: 가졌지만 다른 권역에서 얻음(inRegion false)");
  ok(hho.have === hho.goods.filter(g => g.inRegion).length && !hho.done, "호남 have = 호남 고을 출처 수, done 아님");
  // 호남 고을(쌀 산지)을 차지하면 호남에도 셈
  const HN = W.goods.rice.src.find(c => E.regionOfCity(c) === "honam" && ry.state.owner[c] < 0);
  if (HN != null) {
    let sh = E.clone(ry.state); sh.owner[HN] = 0;
    const rh = A(aiOn(sh), { type: "endTurn" });
    const ns = rh.ok ? rh.state : sh;
    ok(rh.ok && ns.factions[0].greg.honam && ns.factions[0].greg.honam.rice && ns.factions[0].greg.honam.rice[4] === HN, "호남 쌀 산지(" + W.city[HN].name + ")를 가지면 greg.honam.rice 기록");
    ok(E.codex(ns, 0).regions.find(r => r.id === "honam").goods.find(g => g.g === "rice").inRegion, "도감 호남 쌀 inRegion");
  }
  // 거래(사용권): 준 세력이 그 특산물을 대는 고을의 권역으로 셈
  let sd = E.clone(sg5);
  const giver = 1, gcap = sd.factions[giver].capital, gg = W.city[gcap].goods.find(g => !E.goodsOf(sd, 0)[g]);
  if (gg) {
    sd.factions[0].licenses.push({ g: gg, from: giver, until: sd.turn + 5 });
    const rd = A(sd, { type: "endTurn" });
    const rr = E.regionOfCity(gcap), rec = rd.state.factions[0].greg[rr] && rd.state.factions[0].greg[rr][gg];
    ok(rd.ok && rec && rec[1] === "deal" && rec[4] === gcap, "거래로 얻은 " + gg + " → 준 세력 고을(" + W.city[gcap].name + ") 권역 " + rr + "에 기록");
    const other = E.regionGoods("capital").concat(E.regionGoods("honam"), E.regionGoods("yeongnam")).indexOf(gg) >= 0 &&
      RU.GOODS_SET.order.filter(x => x !== rr && E.regionGoods(x).indexOf(gg) >= 0);
    if (other && other.length) ok(!E.codex(rd.state, 0).regions.find(r => r.id === other[0]).goods.find(g => g.g === gg).inRegion, "거래 특산물은 다른 산지 권역(" + other[0] + ")에는 안 셈");
  }
  // 결정성: 같은 상태 → 같은 기록·해시
  const ry2 = A(sy, { type: "endTurn" });
  ok(E.hash(ry2.state) === E.hash(ry.state), "권역 출처 기록 결정적(같은 해시)");
  const ldy = E.load(JSON.stringify(E.save(ry.state)));
  ok(ldy.ok && E.hash(ldy.state) === E.hash(ry.state) && ldy.state.factions[0].greg.capital.rice, "저장 → 불러오기: greg 그대로");
  // 옛 저장(gfirst만 있고 greg 없음): 오류 없이 출처를 되살림(알면 그 고을 권역, 모르면 우리 고을이 있는 산지 권역)
  let og = E.clone(ry.state); og.factions.forEach(F => { delete F.greg; });
  let ogr;
  try { E.codex(og, 0); ogr = A(og, { type: "endTurn" }); } catch (e) { console.log(e.stack); }
  ok(ogr && ogr.ok && ogr.state.factions[0].greg && ogr.state.factions[0].greg.capital && ogr.state.factions[0].greg.capital.rice && !(ogr.state.factions[0].greg.honam || {}).rice,
     "옛 저장(greg 없음): 오류 없이 gfirst로 권역 출처 복원(여주 쌀 → 수도권만)");
  // 옛 규칙으로 찍힌 도장(여주만으로 호남): 불러온 뒤 도감은 호남 도장 없음, 첫 특산물 행동 때 gsets.honam 지움 · 수도권 도장은 그대로
  let og2 = E.clone(ry.state); og2.factions.forEach(F => { delete F.greg; }); og2.factions[0].gsets.honam = og2.turn;
  ok(!E.codex(og2, 0).regions.find(r => r.id === "honam").done && E.codex(og2, 0).regions.find(r => r.id === "capital").done, "옛 저장 도감: 옛 규칙 호남 도장은 안 보임, 수도권은 그대로");
  const og2r = A(og2, { type: "endTurn" });
  ok(og2r.ok && og2r.state.factions[0].gsets.honam == null && og2r.state.factions[0].gsets.capital != null, "옛 저장: 근거 없는 호남 도장 지움, 수도권 도장 유지");
}

/* ---------- 11. eventArea ---------- */
const harv = E.eventArea(sg5, "ev_good_harvest");
ok(harv.length > 0 && harv.every(c => W.city[c].ind["곡창"]) && harv.every((c, i) => i === 0 || c > harv[i - 1]), "풍년: 곡창 고을, 오름차순");
const dr = E.eventArea(sg5, "ev_drought");
ok(dr.every(c => W.city[c].terr.p >= 0.5 && !sg5.bld[c].paddy), "가뭄: 평야 고을(논 면제)");
ok(E.eventArea(sg5, "ev_typhoon").length > 0, "태풍: 남해안·제주");
eq(E.eventArea(sg5, "ev_yellow_dust"), [], "고을 효과 없는 사건 []");

/* ---------- 12. 결정성·저장·옛 저장 ---------- */
function run(seed, rec) {
  let s = E.newGame({ seed, seats: HUMAN, mode: "lesson", lessonGoal: "industry" }); const init = E.clone(s), acts = [];
  const push = (a) => { const r = E.apply(s, a); if (r.ok) { acts.push(a); s = r.state; } return r; };
  for (let g = 0; g < 300 && s.phase !== "over"; g++) {
    if (s.factions[s.cur].kind === "ai") { const o = E.ai.runTurn(s); o.actions.forEach(a => acts.push(a)); s = o.state; continue; }
    const f = s.cur;
    if (s.phase === "choice") { push({ type: "eventChoice", f, choice: 1 }); continue; }
    s.proposals.filter(p => p.to === f).forEach(p => push({ type: "respond", f, pid: p.id, accept: false }));
    if (s.turn === 2) push({ type: "researchGoal", f, tech: 8 });
    const tech = E.nextActions(s, f).must.find(m => m.kind === "research"); if (tech) push({ type: "research", f, tech: tech.items[0].tech });
    const q = E.nextActions(s, f).must.find(m => m.kind === "queue"); if (q && q.items[0].id) push({ type: "queueAdd", f, item: { kind: q.items[0].kind, id: q.items[0].id, city: q.items[0].city, mk: q.items[0].mk } });
    const tg = E.settleTargets(s, f)[0]; if (tg) push({ type: "settle", f, city: tg.city });
    const un = s.units.find(u => u.f === f && u.t !== "merchant"); if (un) push({ type: "unitHold", f, unit: un.id, hold: s.turn % 2 === 0 });
    if (s.turn === 10) push({ type: "endAt", f, turn: 14 });
    push({ type: "endTurn", f });
  }
  return { s, init, acts };
}
const r1 = run(21), r2 = run(21);
ok(r1.s.phase === "over" && E.hash(r1.s) === E.hash(r2.s), "같은 시드·같은 행동(새 행동 포함) → 같은 해시");
let rp = r1.init;
for (const a of r1.acts) { const r = E.apply(rp, a); if (!r.ok) { console.log("  replay fail", JSON.stringify(a), r.why); break; } rp = r.state; }
ok(E.hash(rp) === E.hash(r1.s), "행동 목록 재생 → 같은 해시(" + r1.acts.length + "개)");
ok(r1.s.limits.turns === 14 && r1.s.winner.turn <= 14, "재생 판: endAt 14 반영");
const ld = E.load(JSON.stringify(E.save(r1.s)));
ok(ld.ok && E.hash(ld.state) === E.hash(r1.s), "저장 → 불러오기 같은 해시");
// 옛 저장(새 필드 없음): 열고 계속 진행
let old = E.clone(play(E.newGame({ seed: 4, seats: HUMAN, mode: "quick" }), 3));
delete old.hist; delete old.lessonGoal; delete old.endAt;
old.factions.forEach(F => { delete F.gfirst; delete F.gsets; delete F.greg; delete F.rplan; delete F.lgoal; });
old.units.forEach(u => delete u.hold);
const lo = E.load(JSON.stringify({ fmt: "ngf-save", v: 1, dataSig: W.dataSig, savedTurn: old.turn, state: old }));
ok(lo.ok, "옛 저장(SAVE v1, 새 필드 없음) 열기");
let cont = lo.state, okRun = true;
try {
  E.nextActions(cont, cont.cur); E.codex(cont, 0); E.lessonGoal(cont, 0, "exchange"); E.incomeGroups(cont, 0);
  cont = play(cont, 6);
} catch (e) { okRun = false; console.log(e.stack); }
ok(okRun && cont.turn > old.turn, "옛 저장으로 몇 턴 더 진행(오류 없음)");
ok(cont.factions.every(F => !F.alive || (F.gfirst && F.greg)) && cont.hist && cont.hist.t.length >= 1, "옛 저장: 진행하면서 gfirst·hist가 생김");
const goodFirstSpam = cont.log.filter(l => l.t === "goodsSet").length;
ok(goodFirstSpam <= 24, "옛 저장 첫 기록에서 goodsSet 과다 없음(" + goodFirstSpam + ")");

done("unit_ux");
