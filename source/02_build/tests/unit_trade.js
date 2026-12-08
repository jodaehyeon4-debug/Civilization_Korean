/* 무역로 가치식·상인 3단계 거리 제한·독점·전략 특산물·용량 (01_plan 4.8) */
"use strict";
const { E, K } = require("./harness.js")();
const { ok, eq, done } = require("./t.js");
const S = K.require("eng.state"), TR = K.require("eng.trade"), CU = K.require("eng.culture");
const W = E.W(), id = k => W.byKey[k];
const TD = E.rules.TRADE;
function fresh() { const st = E.newGame({ seed: 1 }); st.factions[0].techs[4] = 1; return st; }
function merchant(st, f, mk, home, at) { return S.addUnit(st, f, "merchant", at, { mk, tier: E.rules.MERCHANTS[mk].tier, home }); }
const land = h => S.bfs(h, a => W.land[a].concat(W.strait[a]), 30);

// 1) 보부상: 육로 6고을까지, 철도 +3
let st = fresh(); const seoul = id("11-서울");
const d = land(seoul);
const st0 = fresh(); const at = n => d.findIndex((x, i) => x === n && st0.owner[i] < 0);
const at6 = at(6), at7 = at(7), at9 = at(9), at10 = at(10);
let u = merchant(st, 0, "bobusang", seoul, at6);
ok(TR.checkRoute(st, u.id).ok, "보부상 거리 6 가능");
u.at = at7; eq(TR.checkRoute(st, u.id).why, "tooFar", "보부상 거리 7 너무 멂");
st.factions[0].techs[8] = 1; ok(TR.checkRoute(st, u.id).ok, "철도 뒤 거리 7 가능");
u.at = at9; ok(TR.checkRoute(st, u.id).ok, "철도 뒤 거리 9 가능");
u.at = at10; eq(TR.checkRoute(st, u.id).why, "tooFar", "철도 뒤 거리 10 너무 멂");

// 2) 가치식 손 계산
st = fresh(); const to = at6;
u = merchant(st, 0, "bobusang", seoul, to);
const have = TR.goodsOf(st, 0);
const ng = W.city[to].goods.filter(g => !have[g]).length;
const bothPorts = (TR.isPort(st, seoul) && TR.isPort(st, to)) ? TD.bothPorts : 0;
const expect = TD.base + ng * TD.perNewGood + Math.min(TD.distMax, Math.floor(6 / TD.distDiv)) + bothPorts;
const pv = TR.checkRoute(st, u.id).preview;
eq(pv.gold, expect, "무역로 가치 = 2 + 새 특산물×2 + min(3, 거리/2) + 항구");
eq(pv.dist, 6, "거리 6");
// 경부고속도로(육로 +1)·KTX(+1)
st.factions[0].techs[13] = 1; st.factions[0].techs[20] = 1;
eq(TR.checkRoute(st, u.id).preview.gold, expect + 2, "경부고속도로 +1, KTX +1");
// 열기 → 상인 사라짐, 도착 특산물을 가진 것으로
const ev = []; const r = TR.openRoute(st, u.id, ev);
ok(r.ok && !S.unitById(st, u.id), "무역로 열면 상인 사라짐");
ok(W.city[to].goods.every(g => TR.goodsOf(st, 0)[g]), "도착 고을 특산물을 수입");
// 용량 초과
const u2 = merchant(st, 0, "bobusang", seoul, d.findIndex(x => x === 3));
eq(TR.checkRoute(st, u2.id).why, "capacity", "용량 1 넘으면 못 엶");
st.bld[seoul].market = 1; ok(TR.checkRoute(st, u2.id).ok, "장터 +1 용량");
eq(TR.capacity(st, 1), 2, "청룡 기본 용량 2(고유 특성 +1)");

// 3) 객주: 바닷길 포함 10고을, 상단: 무역항끼리
st = fresh(); st.factions[0].techs[12] = 1; st.factions[0].techs[6] = 1; st.factions[0].techs[7] = 1;
const inch = id("23-인천"), busan = id("21-부산"), gimje = id("35-김제시");
st.owner[inch] = 0;
let s1 = merchant(st, 0, "gaehangjang_sangdan", inch, busan);
eq(TR.checkRoute(st, s1.id).why, "needTreaty", "상단: 남의 무역항은 통상 조약 필요");
const rel = S.rel(st, 0, 3); rel.contact = true; rel.st = "peace"; rel.trade = true; rel.tradeSince = 1;
const p3 = TR.checkRoute(st, s1.id);
ok(p3.ok && p3.preview.foreign, "상단: 통상 조약 + 개항장 → 외국 무역항과 거래");
ok(p3.preview.items.some(x => x.src === "다른 세력 고을" && x.v === TD.foreignDest) && p3.preview.items.some(x => x.src === "통상 조약"), "외국 +3, 통상 +1");
s1.at = gimje; st.owner[gimje] = -1;
eq(TR.checkRoute(st, s1.id).why, "needTradePort", "상단: 무역항이 아닌 곳은 안 됨");
const gk = merchant(st, 0, "gaekju", seoul, inch);
ok(TR.checkRoute(st, gk.id).why !== "tooFar", "객주 서울→인천 가능");

// 4) 독점: 산지 2곳 이상 60%, 1곳이면 소유 + 무역로 2
st = fresh();
const multi = W.goodsIds.find(g => W.goods[g].src.length === 5);
const src = W.goods[multi].src, need = Math.ceil(src.length * 0.6);
src.slice(0, need - 1).forEach(c => st.owner[c] = 0);
ok(!TR.monopolies(st, 0).includes(multi), `${multi}: ${need - 1}/${src.length} 은 독점 아님`);
st.owner[src[need - 1]] = 0;
ok(TR.monopolies(st, 0).includes(multi), `${multi}: ${need}/${src.length}(60%) 독점`);
const single = W.goodsIds.find(g => W.goods[g].src.length === 1);
const sc = W.goods[single].src[0];
st.owner[sc] = 0;
ok(!TR.monopolies(st, 0).includes(single), `${single}(산지 1곳): 소유만으로는 독점 아님`);
st.routes.push({ id: 90, f: 0, from: sc, to: seoul, kind: "land", dist: 3, newN: 0, off: false }, { id: 91, f: 0, from: sc, to: at6, kind: "land", dist: 3, newN: 0, off: false });
ok(TR.monopolies(st, 0).includes(single), `${single}: 소유 + 무역로 2 → 독점`);
const inc = E.income(st, 0);
ok(inc.items.some(x => x.tag === "monopoly" && x.v >= TD.monopolyGold * 2), "독점마다 엽전 +3");

// 5) 전략 특산물: 목재 없으면 수군 +50%, 3시대 철강 없으면 보병 +50%
st = fresh();
const navyBase = CU.itemCost(st, 0, { kind: "unit", id: "navy", city: seoul });
eq(navyBase, Math.round(35 * 1.5), "목재 없음: 수군 52.5→53");
st.factions[0].licenses.push({ g: "timber", from: 1, until: 99 });
eq(CU.itemCost(st, 0, { kind: "unit", id: "navy", city: seoul }), 35, "목재 사용권: 수군 35");
st.factions[0].era = 3;
eq(CU.itemCost(st, 0, { kind: "unit", id: "inf", city: seoul }), 30, "3시대 철강 없음: 보병 30");
st.factions[0].licenses.push({ g: "steel", from: 1, until: 99 });
eq(CU.itemCost(st, 0, { kind: "unit", id: "inf", city: seoul }), 20, "철강 있음: 보병 20");
// 6) 중립 고을로 낸 무역로: 남이 그 고을을 가져도 전쟁이 아니면 유지(외국 무역로가 되어 이문을 나눔), 전쟁이면 끊김
st = fresh();
{
  const nt = at(4);
  const m = merchant(st, 0, "bobusang", seoul, nt);
  eq(TR.checkRoute(st, m.id).preview.endpoint, "neutral", "미리 보기 endpoint = neutral");
  TR.openRoute(st, m.id, []);
  const rid = st.routes[st.routes.length - 1].id;
  st.owner[nt] = 2; const rr = S.rel(st, 0, 2); rr.contact = true; rr.st = "peace";
  const ev2 = []; TR.refreshRoutes(st, ev2);
  const rt = st.routes.find(x => x.id === rid);
  ok(rt && rt.foreign, "통상 조약 없어도 평화면 무역로 유지, 외국 무역로로");
  ok(E.income(st, 2).items.some(x => x.src === "다른 세력 무역로 도착"), "새 주인도 엽전 +2");
  rr.st = "war"; TR.refreshRoutes(st, ev2);
  ok(!st.routes.some(x => x.id === rid) && ev2.some(e => e.type === "routeClosed" && e.why === "war"), "전쟁이 되면 끊김");
}
eq("settleLeft" in E.todo(st, 0) && "cultureSettleReady" in E.todo(st, 0), true, "todo에 개척 남은 횟수");
done("unit_trade");
