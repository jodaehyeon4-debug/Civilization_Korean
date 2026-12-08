/* 상인 자동 걷기(merchantGoto)·첫 보부상·만남 거리·배우기 판 시작 상태·사건 알림 분기 (2026-12-07 손맛 수정) */
"use strict";
const { E, K } = require("./harness.js")();
const { ok, eq, done } = require("./t.js");
const S = K.require("eng.state"), TR = K.require("eng.trade"), TE = K.require("eng.tech");
const W = E.W(), id = k => W.byKey[k];
const RU = E.rules;
const seats = [{ faction: "hyeonmu", kind: "human", name: "가" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }];
function fresh(seed) { const st = E.newGame({ seed: seed || 5, seats }); st.factions[0].techs[4] = 1; return st; }
function merchant(st, f, mk, home, at) { const u = S.addUnit(st, f, "merchant", at, { mk, tier: RU.MERCHANTS[mk].tier, home }); u.mv = K.require("eng.combat").unitMoves(st, u); return u; }
const seoul = id("11-서울");
// 사람 차례(좌석 0)가 다시 올 때까지 AI를 돌림
function round(st) {
  let r = E.apply(st, { type: "endTurn", f: 0 }); st = r.state; const evs = r.events.slice();
  while (st.cur !== 0 && st.phase !== "over") { const o = E.ai.runTurn(st); st = o.state; evs.push(...o.events); }
  if (st.phase === "choice" && st.cur === 0) { const c = E.apply(st, { type: "eventChoice", f: 0, choice: 1 }); st = c.state; evs.push(...c.events); }
  return { st, evs };
}

// 1) 목적지 정하기 → 지금 남은 이동만큼 걷고, 다음 턴부터 저절로 걷다가 닿으면 무역로
let st = fresh();
let u = merchant(st, 0, "bobusang", seoul, seoul);
const cands = E.routeCandidates(st, 0, seoul, "bobusang");
const far = cands.filter(c => { const p = E.merchantPlan(st, u.id, c.to); return p.ok && p.eta >= 1; }).sort((a, b) => b.dist - a.dist)[0];
ok(!!far, "한 턴에 못 닿는 무역로 후보가 있음");
const plan0 = E.merchantPlan(st, u.id, far.to);
ok(plan0.ok && plan0.path[0] === seoul && plan0.path[plan0.path.length - 1] === far.to, "계획: 서울에서 목적지까지 길");
ok(plan0.legs.length === plan0.eta + 1, "계획: 걷는 턴 수 = 남은 턴 + 1 (지금 이동이 남아 있으면)");
let r = E.apply(st, { type: "merchantGoto", f: 0, unit: u.id, to: far.to });
ok(r.ok, "merchantGoto 받음");
let u1 = r.state.units.find(x => x.id === u.id);
ok(u1 && u1.goal === far.to && u1.at !== seoul && u1.mv === 0, "바로 첫걸음(남은 이동 다 씀), 목적지 기억");
eq(u1.at, plan0.legs[0][plan0.legs[0].length - 1], "첫걸음이 계획한 곳");
ok(r.events.some(e => e.type === "merchantGoal" && e.to === far.to) && r.events.some(e => e.type === "move" && e.auto), "이벤트 merchantGoal + 자동 move");
eq(E.legal(r.state, 0).units.find(x => x.id === u.id).goal, far.to, "legal 상인에 goal");
// 저장(직렬화) 뒤에도 목적지가 남는다
const sv = E.load(JSON.stringify(E.save(r.state)));
ok(sv.ok && sv.state.units.find(x => x.id === u.id).goal === far.to && E.hash(sv.state) === E.hash(r.state), "저장·불러오기 뒤 목적지 유지, 해시 같음");
st = r.state;
let opened = null, guard = 0, arrivedEv = null;
while (!opened && guard++ < 8) {
  const o = round(st); st = o.st;
  const ro = o.evs.find(e => e.type === "routeOpened" && e.f === 0);
  if (ro) { opened = ro; arrivedEv = o.evs.find(e => e.type === "merchantArrived" && e.f === 0); }
}
ok(!!opened && opened.to === far.to && opened.from === seoul, "턴이 지나며 저절로 걸어가 무역로를 엶");
ok(arrivedEv && arrivedEv.opened === true, "merchantArrived(opened) 이벤트");
ok(!st.units.some(x => x.id === u.id), "무역로를 연 상인은 사라짐");
ok(guard - 1 <= plan0.eta + 1, "계획한 턴 수 안에 도착(" + (guard - 1) + " ≤ " + (plan0.eta + 1) + ")");

// 2) 거절: 남의 상인·상인 아님·열 수 없는 곳·없는 목적지 취소
st = fresh(); u = merchant(st, 0, "bobusang", seoul, seoul);
eq(E.apply(st, { type: "merchantGoto", f: 0, unit: st.units.find(x => x.f === 0 && x.t === "inf").id, to: far.to }).why, "notMerchant", "보병은 거절");
eq(E.apply(st, { type: "merchantGoto", f: 0, unit: u.id, to: seoul }).why, "sameCity", "출발 고을은 거절");
const tooFar = W.city.findIndex((c, i) => st.owner[i] < 0 && !E.routeCandidates(st, 0, seoul, "bobusang").some(x => x.to === i) && i !== seoul);
eq(E.apply(st, { type: "merchantGoto", f: 0, unit: u.id, to: tooFar }).why, "tooFar", "보부상이 못 가는 먼 곳 거절");
eq(E.apply(st, { type: "merchantGoto", f: 0, unit: u.id, to: null }).why, "noGoal", "목적지 없는데 취소");
r = E.apply(st, { type: "merchantGoto", f: 0, unit: u.id, to: far.to, open: false });
ok(r.ok && r.state.units.find(x => x.id === u.id).autoOpen === false, "open:false 저장");
r = E.apply(r.state, { type: "merchantGoto", f: 0, unit: u.id, to: null });
ok(r.ok && r.state.units.find(x => x.id === u.id).goal == null, "목적지 취소");

// 3) 손으로 옮기면 자동 걷기 그만
st = fresh(); u = merchant(st, 0, "bobusang", seoul, seoul);
r = E.apply(st, { type: "merchantGoto", f: 0, unit: u.id, to: far.to }); st = r.state;
st.units.find(x => x.id === u.id).mv = 2;
const re = Object.keys(E.reachable(st, u.id)).map(Number)[0];
r = E.apply(st, { type: "move", f: 0, unit: u.id, to: re });
ok(r.ok && r.state.units.find(x => x.id === u.id).goal == null, "손으로 옮기면 goal 지움");

// 4) 목적지에 닿았을 때 열 수 없으면(용량) 멈추고 이벤트, 막힌 길이면 멈춤
st = fresh(); u = merchant(st, 0, "bobusang", seoul, seoul);
r = E.apply(st, { type: "merchantGoto", f: 0, unit: u.id, to: far.to }); st = r.state;
// 용량을 가득 채움(가짜 무역로)
st.routes.push({ id: 99, f: 0, from: seoul, to: cands[cands.length - 1].to, kind: "land", dist: 1, newN: 0, goods: [], foreign: false, mk: "bobusang", since: 1, off: false, offUntil: 0 });
let o = round(st);
const stop = o.evs.find(e => e.type === "merchantStopped" && e.f === 0);
ok(stop && stop.why === "capacity", "용량이 차면 merchantStopped(capacity)");
ok(o.st.units.find(x => x.id === u.id).goal == null, "멈추면 목적지 지움");
// 막힌 길: 목적지 둘레를 전쟁 상대 땅으로 바꿈
st = fresh(); u = merchant(st, 0, "bobusang", seoul, seoul);
u.mv = 0;
r = E.apply(st, { type: "merchantGoto", f: 0, unit: u.id, to: far.to }); st = r.state;
ok(r.ok && st.units.find(x => x.id === u.id).at === seoul, "이동이 0이면 이번 턴에는 제자리(다음 턴부터 걷기)");
st.rel["0-1"].contact = true; st.rel["0-1"].st = "war";
W.land[seoul].concat(W.strait[seoul]).forEach(c => { if (c !== far.to) st.owner[c] = 1; });
o = round(st);
const blk = o.evs.find(e => e.type === "merchantStopped" && e.f === 0);
ok(blk && blk.why === "blocked" && o.st.units.find(x => x.id === u.id).at === seoul, "둘레가 전쟁 상대 땅이면 merchantStopped(blocked), 제자리");

// 5) AI도 같은 규칙: AI 상인에게 목적지가 생기고(merchantGoto 행동), 재생하면 같은 결과
st = E.newGame({ seed: 9 });
let sawGoto = false, replayOk = true;
for (let i = 0; i < 4 * 12 && !sawGoto; i++) {
  const before = E.clone(st);
  const out = E.ai.runTurn(st);
  if (out.actions.some(a => a.type === "merchantGoto")) {
    sawGoto = true;
    let s2 = before; for (const a of out.actions) { const rr = E.apply(s2, a); if (!rr.ok) { replayOk = false; break; } s2 = rr.state; }
    replayOk = replayOk && E.hash(s2) === E.hash(out.state);
  }
  st = out.state;
}
ok(sawGoto, "AI가 merchantGoto를 씀");
ok(replayOk, "AI 행동(merchantGoto 포함) 재생 → 같은 해시");

// 6) 첫 보부상: 「장터와 보부상」을 마치면 도읍에 보부상 1명
st = E.newGame({ seed: 5, seats });
eq(TE.cost(st, 0, 4), Math.round(RU.TECH_COST[1] * (RU.TECH_DISCOUNT[4] || 1)), "「장터와 보부상」 비용 할인");
st.factions[0].research = 4; st.factions[0].prog[4] = TE.cost(st, 0, 4) - 1;
const ev6 = []; TE.addScience(st, 0, 5, ev6);
const gift = ev6.find(e => e.type === "unitBuilt" && e.gift);
ok(gift && st.units.some(x => x.id === gift.unit && x.t === "merchant" && x.home === st.factions[0].capital), "연구를 마치면 보부상이 찾아옴(출발 = 도읍)");

// 7) 만남 거리 2: 두 세력 고을이 고을 2개 거리면 만남
st = E.newGame({ seed: 5, seats });
const d2 = S.bfs(seoul, a => W.land[a].concat(W.strait[a], W.sea[a]), 2);
const c2 = d2.findIndex((d, i) => d === 2 && st.owner[i] < 0);
st.owner[c2] = 1;
K.require("eng.diplomacy").updateContacts(st, []);
ok(st.rel["0-1"].contact, "고을 2칸 거리 → 만남(contactRange " + RU.DIPLO.contactRange + ")");
const d3 = S.bfs(seoul, a => W.land[a].concat(W.strait[a], W.sea[a]), 3);
st = E.newGame({ seed: 5, seats });
const c3 = d3.findIndex((d, i) => d === 3 && st.owner[i] < 0 && W.land[i].concat(W.strait[i], W.sea[i]).every(j => d3[j] >= 2 || d3[j] < 0));
st.owner[c3] = 2;
K.require("eng.diplomacy").updateContacts(st, []);
ok(!st.rel["0-2"].contact, "고을 3칸 거리 → 아직 못 만남");

// 8) 배우기 판 시작 상태
st = E.newGame({ mode: "tutorial", name: "가" });
const F0 = st.factions[0];
ok(F0.techs[4] === 1, "배우기: 「장터와 보부상」 연구됨");
ok(st.units.some(x => x.f === 0 && x.t === "merchant" && x.at === F0.capital), "배우기: 도읍에 보부상");
const cr = st.factions.findIndex(F => F.id === "cheongryong");
ok(st.rel[S.relKey(0, cr)].contact && st.rel[S.relKey(0, cr)].st === "peace", "배우기: 청룡과 이미 만남");
ok(st.weak && W.land[F0.capital].indexOf(st.weak.city) >= 0 && st.owner[st.weak.city] < 0, "배우기: 도읍 곁 수비대 약한 고을");
eq(st.ghp[st.weak.city], RU.MODES.tutorial.start.weakTown.hp, "약한 고을 수비대 체력");
const inf = st.units.find(x => x.f === 0 && x.t === "inf");
const pv = E.previewCombat(st, inf.id, st.weak.city);
ok(pv.ok && pv.captureLikely, "보병 한 번 공격이면 차지할 가능성이 큼(미리 보기)");
r = E.apply(st, { type: "attack", f: 0, unit: inf.id, city: st.weak.city });
ok(r.ok && r.state.owner[r.state.weak.city] === 0 && r.state.factions[0].tot.captures === 1, "보병 한 번 공격으로 차지 → 7단계 조건");
ok(E.tutorialStatus(r.state, 0)[7], "tutorialStatus 7 참");
// 통상 조약: 청룡이 받아 줌(6단계)
r = E.apply(st, { type: "propose", f: 0, to: cr, give: [], get: [{ k: "trade" }] });
ok(r.ok && r.accept === true && E.tutorialStatus(r.state, 0)[6], "청룡이 통상 조약을 받아 줌 → 6단계 조건");
// 약한 고을을 개척해 버리면 곁의 다른 고을로 옮겨 감
st = E.newGame({ mode: "tutorial", name: "가" });
const wk = st.weak.city;
st.factions[0].food = 99; st.factions[0].gold = 999;
r = E.apply(st, { type: "settle", f: 0, city: wk }); st = r.state;
o = round(st);
ok(o.st.weak && o.st.weak.city !== wk && o.st.owner[o.st.weak.city] < 0 && o.st.ghp[o.st.weak.city] <= RU.MODES.tutorial.start.weakTown.hp + RU.COMBAT.garrisonRegen, "약한 고을을 개척하면 다음 턴에 다른 곁 고을로");
// 일반 판에는 약한 고을 없음
ok(!E.newGame({ seed: 3 }).weak, "일반 판에는 st.weak 없음");

// 9) 사건 알림 분기: 선택지를 골라야 하는 좌석만 대화상자, 나머지는 띠
st = E.newGame({ seed: 5, seats });
eq(E.eventNotice(st, 0), null, "사건 없으면 null");
st.event = { id: "ev_drought", turn: st.turn, choosers: [] };
eq(E.eventNotice(st, 0), { id: "ev_drought", mode: "band", choice: false, mine: false }, "선택지 없는 사건 → 띠");
st.event = { id: "ev_yellow_dust", turn: st.turn, choosers: [0] }; st.pendingChoice[0] = { id: "ev_yellow_dust", turn: st.turn };
eq(E.eventNotice(st, 0).mode, "dialog", "내가 고를 선택지 사건 → 대화상자");
eq(E.eventNotice(st, 2), { id: "ev_yellow_dust", mode: "band", choice: true, mine: false }, "선택지 사건이라도 내 몫이 아니면 띠");
st.event = { id: "ev_drought", turn: st.turn - 1, choosers: [] };
eq(E.eventNotice(st, 0).mode, "dialog", "지난 라운드 사건이라도 고르지 않은 선택지가 남았으면 대화상자");
delete st.pendingChoice[0];
eq(E.eventNotice(st, 0), null, "지난 라운드 사건 → 다시 알리지 않음");
// 실제 판에서: 라운드마다 알림 종류가 phase와 맞음
st = E.newGame({ seed: 21, seats });
let bands = 0, dialogs = 0;
for (let t = 0; t < 30 && st.phase !== "over"; t++) {
  const n = E.eventNotice(st, 0);
  if (n) { if (n.mode === "dialog") { dialogs++; ok(st.phase === "choice", "대화상자 알림이면 phase choice"); } else bands++; }
  if (st.phase === "choice") { st = E.apply(st, { type: "eventChoice", f: 0, choice: 1 }).state; }
  let r9 = E.apply(st, { type: "endTurn", f: 0 }); st = r9.state;
  while (st.cur !== 0 && st.phase !== "over") st = E.ai.runTurn(st).state;
}
ok(bands > dialogs && bands > 0, "띠 알림이 대화상자보다 많음(" + bands + " / " + dialogs + ")");

done("unit_merchant");
