/* tests/a1_unit.js — 앱1 규칙 단위 시험 (node 02_build/tests/a1_unit.js)
 * 01_plan 앱1 6장: 모든 고을 경로, 퀴즈 형식, 임무 20개 판정(상태를 꾸며 넣고 확인), 교통 6단계 효과, 시·도 인장 16(2026-07 광주·전남 통합), 탐구 카드 채점.
 * 후속 결정(2026-12-07): 인장 날 수·인장 효과(나가는 길 −1)·이야기 읽기 보너스·큰 평야 7곳.
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const B = path.resolve(__dirname, "..");
const ctx = { console, Math, JSON, Date, atob: globalThis.atob, performance: globalThis.performance, Set, Map, Uint8Array, Int16Array, Int32Array, Float32Array };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["shared/js/core.js", "shared/js/hexmath.js", "shared/js/mapdata.js", "shared/js/rng.js", "app1/js/a1_state.js", "app1/js/a1_climate.js", "app1/js/a1_missions.js"]) {
  vm.runInContext(fs.readFileSync(path.join(B, f), "utf8"), ctx, { filename: f });
}
const K = ctx.K;
const rd = (f) => JSON.parse(fs.readFileSync(path.join(B, f), "utf8"));
const text = Object.assign({}, rd("text/app1_text_sonnet.json"), rd("text/app1_text_opus.json"));
const map = K.require("mapdata").load({ pack: rd("data/map.pack.json"), graph: rd("data/graph.json") });
const A = K.require("a1state"), M = K.require("a1missions");
const D = A.init({ cities: rd("data/cities.json"), map, goods: rd("data/goods.json"), quiz: rd("data/concept_quiz.json"), routes: rd("data/routes.json"), text });

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.log("  실패: " + msg); } }
function section(n) { console.log("- " + n); }
const id = (k) => { const v = D.id(k); if (v === undefined) throw new Error("key 없음 " + k); return v; };

section("데이터·퀴즈 형식");
ok(D.U === 167 && D.cities.length === 167, "고을 167개");
D.cities.forEach((c, i) => {
  ok(c.key === map.units[i].key, "cities 순서 = units 순서 " + c.key);
  ok(Array.isArray(c.quiz) && c.quiz.length === 3, c.key + " 퀴즈 3문항");
  (c.quiz || []).forEach((q, k) => {
    ok(q.choices.length === 3 && q.answer >= 0 && q.answer <= 2, c.key + "#" + k + " 정답 0~2");
    ok(new Set(q.choices).size === 3, c.key + "#" + k + " 보기 중복 없음");
  });
  ok(new Set(c.quiz.map((q) => q.type)).size === 3, c.key + " 퀴즈 유형 셋 다름");
});
ok(D.cardKeys.length === 12, "탐구 카드 12장");
D.cardKeys.forEach((k) => {
  ok(D.byKey[k] !== undefined, "카드 고을 존재 " + k);
  text.W4[k].answer.forEach((a) => ok(D.FACTORS.indexOf(a) >= 0, "카드 정답 요인 이름 " + k + " " + a));
});
ok(D.ktx.length >= 31, "KTX 6개 선 정차 고을 전체 (지금 " + D.ktx.length + "곳)"); console.log("  KTX 정차 고을 " + D.ktx.length + "곳(routes.json 6개 선)");
ok(D.sidoOrder.length === 16, "시·도 16개 (지금 " + D.sidoOrder.length + ")");
ok(D.unitSido[id("24-광주")] === "36" && D.unitSido[id("36-나주시")] === "36", "광주와 옛 전남 고을은 같은 시·도(코드 36)");
ok(D.sido["36"].length === 23 && !D.sido["24"], "전남광주통합특별시 23고을, 코드 24 묶음 없음");
ok(A.sidoName("36") === "전남광주통합특별시", "시·도 이름 " + A.sidoName("36"));
ok(map.units[id("24-광주")].sido === "전남광주통합특별시" && D.cities[id("24-광주")].sido === "전남광주통합특별시", "units·cities sido 통합 이름");
ok(!D.cities.some((c) => /광주광역시|전라남도/.test(JSON.stringify(c.quiz) + c.story + (c.whyHere || ""))), "고을 글·퀴즈에 옛 행정 이름(광주광역시·전라남도) 없음");
ok(!text.W8["24"] && text.W8["36"].name === "전남광주통합특별시" && /2026년 7월/.test(text.W8["36"].note || ""), "W8: 24 없음, 36 통합특별시 + 배울 점");

section("모든 고을 경로(교통 6단계 기준)");
{
  const S = A.newGame(id("11-서울")); S.stage = 6;
  const r = map.bfs(S.home, { land: true, strait: true, far: true, ktx: D.ktx, air: D.air });
  const miss = [];
  for (let u = 0; u < D.U; u++) if (r.dist[u] < 0) miss.push(map.units[u].key);
  ok(miss.length === 0, "닿지 못하는 고을 없음: " + miss.join(","));
  // 교통 3단계 전(바다길 없이)에는 울릉·제주가 닿지 않음
  const r2 = map.bfs(S.home, { land: true, strait: true });
  ok(r2.dist[id("37-울릉군")] < 0 && r2.dist[id("39-제주시")] < 0, "4단계 전 울릉·제주는 뱃길만");
  ok(r2.dist[id("23-옹진군")] >= 0, "옹진은 해협(나룻배)으로 닿음");
  // 실제 답사로 전부 도장 찍기(시뮬레이션): 가장 싼 이웃부터, 발걸음은 무시하고 퀴즈는 맞힘
  const T = A.newGame(id("35-남원시")); T.stage = 6;
  let guard = 0;
  while (A.count(T) < D.U && guard++ < 400) {
    const reach = A.reachable(T);
    if (!reach.size) break;
    const u = reach.keys().next().value;
    A.stampUnit(T, u, 1, {});
  }
  ok(A.count(T) === D.U, "남원에서 출발해 167곳 모두 도장 (" + A.count(T) + ")");
  ok(T.ended === true, "167곳이면 끝 표시");
  ok(Object.keys(T.seals).length === 16, "시·도 인장 16개 모두");
  ok(T.endedDay === T.day, "끝난 날 기록");
  ok(Object.keys(T.missions).length === 14, "표식·탭 임무 6개 빼고 14개 끝남 (" + Object.keys(T.missions).length + ")");
}

section("답사 규칙(4.3)");
{
  const S = A.newGame(id("35-남원시"));
  ok(A.stepsMax(S) === 3 && A.stepsLeft(S) === 3, "하루 발걸음 3");
  const reach = A.reachable(S);
  ok(reach.size > 0, "남원 이웃이 있음");
  // 산 고을 비용 2
  let mt = null, flat = null;
  reach.forEach((v, u) => { if (D.mountain[u] && mt === null) mt = u; if (!D.mountain[u] && flat === null) flat = u; });
  if (mt !== null) ok(reach.get(mt).cost === 2, "산 고을 비용 2");
  if (flat !== null) ok(reach.get(flat).cost === 1, "보통 고을 비용 1");
  const u = flat !== null ? flat : mt;
  const r1 = A.beginAttempt(S, u);
  ok(r1.ok && A.stepsLeft(S) === 3 - r1.cost, "답사 시작에 발걸음 씀");
  ok(A.beginAttempt(S, u).ok && A.stepsLeft(S) === 3 - r1.cost, "같은 시도 안에서는 두 번 안 냄");
  const w = A.answer(S, u, false, "x#0");
  ok(!w.stamped && S.tries[u].w === 1, "틀림 기록");
  ok(A.tryCost(S, u) === 1, "오늘 다시 시도는 발걸음 1");
  A.beginAttempt(S, u); A.answer(S, u, false, "x#1");
  A.beginAttempt(S, u); A.answer(S, u, false, "x#2");
  ok(A.needStory(S, u), "세 번 틀리면 이야기 먼저");
  ok(!A.beginAttempt(S, u).ok, "이야기 전에는 시작 못 함");
  A.readStory(S, u);
  ok(A.twoChoice(S, u), "이야기 뒤 2지선다");
  // 발걸음이 모자라면 막힘
  S.stepsUsed = A.stepsMax(S);
  const blocked = A.beginAttempt(S, u);
  ok(!blocked.ok && blocked.steps, "발걸음 모자라면 막힘(이유 글)");
  A.endDay(S);
  ok(S.day === 2 && A.stepsLeft(S) === 3, "하루 마치면 발걸음 충전");
  const kBefore = S.kEarned;
  A.beginAttempt(S, u);
  const ev = A.answer(S, u, true, "x#0");
  ok(ev.stamped && S.kEarned - kBefore >= 1 && ev.gain === 1 && !ev.read, "세 번 틀려 꼭 읽은 뒤 맞힘은 지식 1(읽기 보너스 없음)");
  // 이야기 읽기 보상(후속 결정 B-4): 스스로 먼저 읽고 맞히면 +1, 읽어도 줄지 않음
  {
    const R = A.newGame(id("11-서울")); R.stepsUsed = -100;
    const ids = Array.from(A.reachable(R).keys());
    A.readStory(R, ids[0]); A.beginAttempt(R, ids[0]);
    const e1 = A.answer(R, ids[0], true, "r0");
    ok(e1.gain === 3 && e1.read === 1, "이야기 먼저 읽고 처음에 맞힘: 지식 3(2 + 읽기 1)");
    A.beginAttempt(R, ids[1]); A.answer(R, ids[1], false, "r1"); A.readStory(R, ids[1]); A.beginAttempt(R, ids[1]);
    const e2 = A.answer(R, ids[1], true, "r2");
    ok(e2.gain === 2 && e2.read === 1, "한 번 틀린 뒤 이야기 읽고 맞힘: 지식 2(1 + 읽기 1)");
    A.beginAttempt(R, ids[2]);
    const e3 = A.answer(R, ids[2], true, "r3");
    ok(e3.gain === 2 && !e3.read, "읽지 않고 처음에 맞힘: 지식 2");
    ok(e1.gain >= e3.gain, "이야기를 읽어도 보상이 줄지 않음");
  }
  // 처음 맞힘 지식 2 + 연속 3회 보너스
  const S2 = A.newGame(id("11-서울"));
  S2.stepsUsed = -100;
  const g = [];
  for (let i = 0; i < 3; i++) { const v = A.reachable(S2).keys().next().value; A.beginAttempt(S2, v); g.push(A.answer(S2, v, true, "q" + i)); }
  ok(g[0].gain === 2 && g[0].bonus === 0, "처음 맞힘 지식 2");
  ok(g[2].bonus === 2, "연속 3회 보너스 2");
  // 발걸음 늘어남
  const S3 = A.newGame(id("11-서울"));
  for (let i = 0; i < 9; i++) A.stampUnit(S3, A.reachable(S3).keys().next().value, 0, {});
  ok(A.count(S3) === 10 && A.stepsMax(S3) === 4, "도장 10곳 발걸음 +1");
}

section("교통 6단계(4.4)");
{
  const S = A.newGame(id("11-서울"));
  ok(!A.stageReq(S, 2).ok, "2단계: 도장 8곳 필요");
  for (let i = 0; i < 7; i++) A.stampUnit(S, A.reachable(S).keys().next().value, 0, {});
  S.kEarned = 200;
  ok(A.unlockStage(S, 2).ok && S.stage === 2 && A.stepsMax(S) === 4, "2단계 철도: 발걸음 +1");
  // 3단계: 산 고을 비용 1
  const mtn = D.mountain.indexOf(1);
  const src = id("31-수원시");   // 인장이 없는 시·도(경기)에서 나가는 길로 잼(서울은 출발과 함께 인장 → −1)
  ok(A.edgeCost(S, "land", src, mtn) === 2, "3단계 전 산 비용 2");
  ok(A.unlockStage(S, 3).ok && A.edgeCost(S, "land", src, mtn) === 1, "3단계 뒤 산 비용 1");
  ok(!A.stageReq(S, 4).ok, "4단계: 바닷가 임무 필요");
  S.missions.m_coast3 = 1;
  ok(A.unlockStage(S, 4).ok, "4단계 열림");
  ok(A.edgeCost(S, "far", src, 1) === 3, "먼 뱃길 비용 3");
  ok(A.edgeCost(S, "far", id("11-서울"), 1) === 2, "인장 찍은 시·도(서울)에서 나가는 먼 뱃길 3 → 2");
  ok(A.unlockStage(S, 5).ok, "5단계 KTX");
  // KTX: 서울에서 부산이 한 걸음(비용 1)
  const T = A.newGame(id("11-서울")); T.stage = 5;
  const r = A.reachable(T);
  ok(r.has(id("21-부산")) && r.get(id("21-부산")).cost === 1 && r.get(id("21-부산")).via === "ktx", "KTX 정차 고을끼리 이웃(서울→부산 비용 1)");
  ok(r.has(id("35-남원시")), "전라선 남원도 KTX 이웃");
  ok(A.unlockStage(S, 6).ok, "6단계 하늘길");
  const T2 = A.newGame(id("33-청주시")); T2.stage = 6;
  const r6 = A.reachable(T2);
  ok(r6.has(id("39-제주시")) && r6.get(id("39-제주시")).cost === 2 && r6.get(id("39-제주시")).via === "air", "하늘길: 청주→제주 비용 2");
  const T3 = A.newGame(id("11-서울")); T3.stage = 6;
  const r7 = A.reachable(T3).get(id("39-제주시"));
  ok(r7 && r7.cost === 1 && r7.seal === true, "하늘길: 서울(인장)→제주 비용 1, 인장 표시");
  ok(A.knowledge(S) === 200 - (8 + 16 + 12 + 24 + 30), "교통 단계는 지식을 씀");
}

section("시·도 인장 16");
{
  D.sidoOrder.forEach((code) => {
    const S = A.newGame(D.sido[code][0]);
    D.sido[code].forEach((u) => { if (!S.stamped[u]) A.stampUnit(S, u, 0, {}); });
    ok(!!S.seals[code], "인장 " + code + " " + A.sidoName(code));
    ok(Object.keys(S.seals).length === 1, "다른 시·도 인장은 없음 " + code);
    ok(S.sealDays[code] === 1, "같은 날 다 찍으면 1일 " + code);
  });
  const S = A.newGame(id("11-서울"));
  ok(!!S.seals["11"] && S.sealDays["11"] === 1, "서울은 한 고을이라 출발과 함께 인장(1일)");
  // 광주만 찍어서는 인장이 없음(통합특별시 23고을을 다 찍어야)
  const G = A.newGame(id("24-광주"));
  ok(!G.seals["24"] && !G.seals["36"], "광주 한 곳으로는 인장 없음");
  D.sido["36"].forEach((u) => { if (!G.stamped[u]) A.stampUnit(G, u, 0, {}); });
  ok(!!G.seals["36"] && !G.seals["24"], "23고을을 다 찍으면 전남광주통합특별시 인장");
  // 날 수: 전북 14고을을 사흘에 걸쳐 찍으면 3일
  const J = A.newGame(id("35-남원시"));
  const jb = D.sido["35"].filter((u) => !J.stamped[u]);
  jb.forEach((u, i) => { if (i === 4 || i === 9) A.endDay(J); A.stampUnit(J, u, 0, {}); });
  ok(J.seals["35"] && J.sealDays["35"] === 3, "인장 날 수 = 첫 도장 날 ~ 마지막 도장 날 (" + J.sealDays["35"] + ")");
  ok(J.log.some((x) => x.t === "인장" && x.c === "35" && x.n === 3), "일지에 인장 기록");
  // 계속 남는 효과: 인장을 찍은 시·도에서 나가는 길 −1(가장 적게 1)
  let cheaper = 0, same = 0;
  J.order.filter((a) => D.unitSido[a] === "35").forEach((a) => {
    C_NEIGH(a).forEach((n) => {
      if (J.stamped[n.id]) return;
      const base = A.baseCost(J, n.via, n.id);
      if (base === null) return;
      const c = A.edgeCost(J, n.via, a, n.id);
      if (base > 1) { if (c === base - 1) cheaper++; } else if (c === 1) same++;
    });
  });
  ok(cheaper > 0 && same > 0, "전북 인장: 비용 2 길은 1로(" + cheaper + "개), 비용 1 길은 그대로(" + same + "개)");
  const rj = A.reachable(J);
  let seen = false; rj.forEach((v) => { if (v.seal) seen = true; });
  ok(seen, "reachable에 인장 덕분 표시(seal)");
  // 옛 저장: 없어진 시·도 코드 24 인장은 지워짐
  const old = JSON.parse(JSON.stringify(A.newGame(id("24-광주"))));
  old.seals = { "11": 1, "24": 1, "36": 2 }; delete old.sealDays;
  const nz = A.normalize(old);
  ok(nz && !nz.seals["24"] && nz.seals["11"] && nz.seals["36"] && nz.sealDays, "옛 저장의 24 인장은 지우고 나머지는 그대로");
}
function C_NEIGH(a) { return map.neighbors(a, A.nbOpts(A.newGame(a))); }

section("임무 20개 판정(상태 꾸며 넣기)");
{
  ok(M.list.length === 20, "임무 20개");
  const fresh = () => { const S = A.newGame(id("35-남원시")); S.missions = {}; return S; };
  const stamp = (S, keys) => keys.forEach((k) => { const u = id(k); if (!S.stamped[u]) { S.stamped[u] = { d: 1, k: 0 }; S.order.push(u); } });
  const check = (mid, S, want) => { const p = M.progress(S, D, mid); ok(p.done === want, mid + " → " + want + " (" + p.n + "/" + p.need + ")"); };
  let S;
  S = fresh(); stamp(S, ["37-울릉군"]); check("m_dokdo", S, false); S.marks.dokdo = 1; check("m_dokdo", S, true);
  S = fresh(); S.marks.marado = 1; check("m_marado", S, false); stamp(S, ["39-서귀포시"]); check("m_marado", S, true);
  S = fresh(); stamp(S, ["23-옹진군"]); S.marks.baengnyeong = 1; check("m_baengnyeong", S, true);
  S = fresh(); S.marks.ieodo = 1; check("m_ieodo", S, false); S.missions.m_marado = 1; check("m_ieodo", S, true);
  S = fresh(); S.seaTaps = [1, 2]; check("m_sea_area", S, false); S.seaTaps.push(3); check("m_sea_area", S, true);
  const han = D.cities.filter((c) => c.rivers.indexOf("한강") >= 0).map((c) => c.key);
  S = fresh(); stamp(S, han.slice(0, 4)); check("m_han_river", S, false); stamp(S, han.slice(4, 5)); check("m_han_river", S, true);
  const nak = D.cities.filter((c) => c.rivers.indexOf("낙동강") >= 0).map((c) => c.key);
  S = fresh(); stamp(S, nak.slice(0, 5)); check("m_nakdong_river", S, true);
  ok(D.plains.length === 7, "큰 평야 고을 7곳(routes.plains)");
  S = fresh(); stamp(S, ["35-김제시", "36-나주시"]); const p0 = M.progress(S, D, "m_plains3").n; stamp(S, ["31-김포시"]); ok(M.progress(S, D, "m_plains3").n > p0, "m_plains3 늘어남");
  S = fresh(); S.order = []; S.stamped = {}; stamp(S, ["38-창원시", "21-기장군", "38-양산시", "35-익산시"]); check("m_plains3", S, false);
  S = fresh(); S.order = []; S.stamped = {}; stamp(S, ["35-김제시", "36-나주시", "31-김포시"]); check("m_plains3", S, true);
  const hm = D.highMountain.slice(0, 3).map((u) => map.units[u].key);
  S = fresh(); S.order = []; S.stamped = {}; stamp(S, hm.slice(0, 2)); check("m_mountain3", S, false); stamp(S, hm.slice(2)); check("m_mountain3", S, true);
  S = fresh(); S.order = []; S.stamped = {}; stamp(S, ["23-인천", "21-부산"]); check("m_coast3", S, false); stamp(S, ["32-강릉시"]); check("m_coast3", S, true);
  const wet = D.cities.find((c) => c.rainClass === 3).key, dry = D.cities.find((c) => c.rainClass === 1).key;
  S = fresh(); S.order = []; S.stamped = {}; stamp(S, [wet]); check("m_rain_compare", S, false); stamp(S, [dry]); check("m_rain_compare", S, true);
  S = fresh(); stamp(S, ["32-강릉시"]); check("m_snow_region", S, false); stamp(S, ["32-속초시"]); check("m_snow_region", S, true);
  S = fresh(); S.popTaps = { hi: [1, 2, 3, 4, 5], lo: [6, 7, 8, 9] }; check("m_pop_compare", S, false); S.popTaps.lo.push(10); check("m_pop_compare", S, true);
  S = fresh(); stamp(S, ["29-세종"]); check("m_new_town", S, false); stamp(S, ["31-고양시"]); check("m_new_town", S, true);
  S = fresh(); stamp(S, ["26-울산", "37-포항시", "38-창원시"]); check("m_southeast_belt", S, false); stamp(S, ["36-광양시"]); check("m_southeast_belt", S, true);
  const ht = D.cities.filter((c) => c.industry.some((t) => t === "전자·반도체" || t === "바이오")).map((c) => c.key);
  S = fresh(); S.order = []; S.stamped = {}; stamp(S, ht.slice(0, 2)); check("m_hightech3", S, false); stamp(S, ht.slice(2, 3)); check("m_hightech3", S, true);
  const cats = {}; D.goods.forEach((g) => { if (!cats[g.cat]) cats[g.cat] = g.id; });
  const cl = Object.values(cats);
  S = fresh(); S.goods = cl.slice(0, 4); check("m_goods_market", S, false); S.goods = cl.slice(0, 5); check("m_goods_market", S, true);
  S = fresh(); S.goods = [cl[0], cl[0], cl[0], cl[0], cl[0]]; check("m_goods_market", S, false);
  const gb = D.ktxLines.find((l) => l.id === "ktx_gyeongbu");
  const gbKeys = gb.ids.slice(gb.ids.indexOf(id("11-서울"))).map((u) => map.units[u].key);
  S = fresh(); stamp(S, gbKeys.slice(0, -1)); check("m_gyeongbu", S, false); stamp(S, gbKeys.slice(-1)); check("m_gyeongbu", S, true);
  S = fresh(); stamp(S, ["21-부산", "23-인천"]); check("m_ports3", S, false); stamp(S, ["26-울산"]); check("m_ports3", S, true);
  S = fresh(); S.seals = { 11: 1, 21: 1, 22: 1, 23: 1 }; check("m_seals5", S, false); S.seals["25"] = 1; check("m_seals5", S, true);
  // evaluate: 보상 지식 + 기록
  S = fresh(); const k0 = S.kEarned; stamp(S, ["26-울산", "37-포항시", "38-창원시", "36-광양시"]);
  const got = M.evaluate(S, D);
  ok(got.indexOf("m_southeast_belt") >= 0 && S.missions.m_southeast_belt && S.kEarned - k0 >= 5, "evaluate가 보상·기록");
  ok(M.evaluate(S, D).length === 0, "같은 임무를 두 번 주지 않음");
  // 연쇄: 마라도 → 이어도
  S = fresh(); stamp(S, ["39-서귀포시"]); S.marks.marado = 1; S.marks.ieodo = 1;
  const g2 = M.evaluate(S, D);
  ok(g2.indexOf("m_marado") >= 0 && g2.indexOf("m_ieodo") >= 0, "마라도 → 이어도 연쇄 판정");
}

section("임무로 열리는 탐구 카드");
{
  const S = A.newGame(id("31-김포시"));
  ok(!S.cardsOpen["35-김제시"], "김제 카드는 아직 닫힘");
  ["35-김제시", "36-나주시"].forEach((k) => { S.stamped[id(k)] = { d: 1, k: 0 }; S.order.push(id(k)); });
  delete S.cardsOpen["35-김제시"];
  M.evaluate(S, D);
  ok(!!S.missions.m_plains3 && !!S.cardsOpen["35-김제시"], "큰 평야 임무 → 김제 카드 열림");
  Object.keys(M.CARD_OF).forEach((m) => ok(D.cardKeys.indexOf(M.CARD_OF[m]) >= 0, "임무 카드 키 " + m));
}

section("탐구 카드 채점(IDS_NOTE)");
{
  const S = A.newGame(id("11-서울"));
  ok(S.cardsOpen["11-서울"], "서울 도장 → 서울 카드 열림");
  let r = A.scoreCard("11-서울", ["하천·물", "교통의 길목", "넓은 평야"]);
  ok(r.score === 2 && r.exact, "정답 집합과 같으면 2");
  r = A.scoreCard("11-서울", ["하천·물", "땅속 자원"]);
  ok(r.score === 1, "일부만 맞으면 1");
  r = A.scoreCard("32-평창군", ["기후"]);
  ok(r.score === 2, "정답 1개 카드(평창)도 만점 가능");
  r = A.scoreCard("32-평창군", ["기후", "땅속 자원"]);
  ok(r.score === 1, "오답 섞이면 1");
  r = A.scoreCard("32-평창군", ["땅속 자원"]);
  ok(r.score === 0, "모두 틀리면 0");
  const k0 = S.kEarned;
  A.finishCard(S, "11-서울", ["하천·물"]);
  A.finishCard(S, "11-서울", ["하천·물", "교통의 길목", "넓은 평야"]);
  ok(S.kEarned - k0 === 2 && S.cards["11-서울"].score === 2, "다시 풀면 모자란 만큼만 지식");
}

section("오늘의 국토 문제");
{
  const S = A.newGame(id("11-서울"));
  const doms = new Set();
  for (let d = 1; d <= 6; d++) { S.day = d; doms.add(A.conceptDomain(S)); }
  ok(doms.size === 6, "6일 동안 6영역이 모두 나옴");
  ok(A.conceptAvailable(S), "하루 1회 열림"); A.conceptDone(S, true); ok(!A.conceptAvailable(S) && S.kEarned >= 1, "푼 뒤 닫힘");
  const byDom = {}; D.quiz.forEach((q) => { byDom[q.domain] = (byDom[q.domain] || 0) + 1; });
  ok(Object.keys(byDom).length === 6, "개념 퀴즈 6영역");
}

section("기후 레이어 기온 어림값(a1_climate)");
{
  const CL = K.require("a1climate");
  const T = (k, s) => CL.temp(D, id(k), s || null);
  const st = (k, s) => CL.step(T(k, s), s || null);
  // 대표 고을 값 고정(어림식이 바뀌면 여기서 걸림 — 바꿀 때는 아래 사실 검사를 먼저 통과시키고 값을 새로 적기)
  // [키, 한 해, 1월, 8월 낮, 단계(한 해·겨울·여름)]
  const FIX = [
    ["11-서울", 12.1, -2.7, 29.9, [2, 1, 3]],
    ["22-대구", 14.7, 0.5, 31.8, [4, 3, 4]],
    ["21-부산", 14.7, 3.1, 29.3, [4, 4, 2]],
    ["32-강릉시", 13.5, 1.0, 29.0, [3, 3, 2]],
    ["23-인천", 11.9, -1.6, 28.4, [2, 2, 1]],
    ["24-광주", 14.2, 0.5, 30.9, [3, 3, 3]],
    ["32-평창군", 9.0, -5.8, 26.8, [0, 0, 0]],   // 대관령이 있는 고을
    ["39-제주시", 16.6, 6.0, 30.1, [4, 4, 3]],
  ];
  FIX.forEach(([k, y, w, sm, steps]) => {
    const got = [T(k), T(k, "winter"), T(k, "summer")];
    [y, w, sm].forEach((v, i) => ok(Math.abs(got[i] - v) < 0.051, k + " " + ["한 해", "1월", "8월 낮"][i] + " " + v + "℃ (지금 " + got[i].toFixed(2) + ")"));
    ok(st(k) === steps[0] && st(k, "winter") === steps[1] && st(k, "summer") === steps[2], k + " 단계 " + steps.join("·") + " (지금 " + [st(k), st(k, "winter"), st(k, "summer")].join("·") + ")");
  });
  // 교과서 사실
  const reps = FIX.map((f) => f[0]);
  const hottest = reps.slice().sort((a, b) => T(b, "summer") - T(a, "summer"))[0];
  ok(hottest === "22-대구", "여름: 대표 고을 중 대구가 가장 더움 (지금 " + hottest + ")");
  let maxOther = -99, maxYn = -99;
  D.cities.forEach((c, u) => { const v = CL.temp(D, u, "summer"); if (c.climateZone === "영남내륙") maxYn = Math.max(maxYn, v); else maxOther = Math.max(maxOther, v); });
  ok(maxYn > maxOther, "여름: 가장 더운 곳은 영남 내륙(대구 둘레) 분지");
  ok(T("22-대구", "summer") > T("21-부산", "summer") && T("22-대구", "summer") > T("11-서울", "summer"), "여름: 대구 > 부산·서울");
  ok(T("23-인천", "summer") < T("11-서울", "summer"), "여름: 바닷가 인천이 내륙 서울보다 덜 더움");
  ok(T("32-평창군", "summer") === Math.min(...reps.map((k) => T(k, "summer"))), "여름: 대관령(평창)이 가장 선선함");
  const coldest = reps.slice().sort((a, b) => T(a, "winter") - T(b, "winter"));
  ok(coldest[0] === "32-평창군" && coldest[coldest.length - 1] === "39-제주시", "겨울: 평창이 가장 춥고 제주가 가장 따뜻함");
  ok(T("21-부산", "winter") > T("22-대구", "winter") && T("21-부산", "winter") > T("24-광주", "winter"), "겨울: 남해안 부산 > 남부 내륙 대구·광주");
  ok(T("11-서울", "winter") < T("22-대구", "winter"), "겨울: 북쪽 서울이 대구보다 추움");
  ok(T("32-춘천시", "winter") < T("11-서울", "winter") && T("32-철원군", "winter") < T("11-서울", "winter"), "겨울: 북부 내륙(춘천·철원) < 서울");
  ok(T("32-강릉시", "winter") > T("23-인천", "winter") && st("32-강릉시", "winter") > st("23-인천", "winter"), "겨울: 강릉(동해안) > 인천(서해안), 단계도 다름");
  // 같은 위도(±0.3도) 동해안·영동 고을은 서해안 고을보다 겨울에 덜 추움 — 전부
  let pairs = 0, bad = [];
  D.cities.forEach((a, ua) => {
    if (a.climateZone !== "영동" && a.climateZone !== "동해안") return;
    D.cities.forEach((b, ub) => {
      if (b.climateZone !== "서해안") return;
      if (Math.abs(D.graph.latlon[ua][0] - D.graph.latlon[ub][0]) > 0.3) return;
      pairs++;
      if (!(CL.temp(D, ua, "winter") > CL.temp(D, ub, "winter"))) bad.push(a.name + "<" + b.name);
    });
  });
  ok(pairs > 10 && bad.length === 0, "겨울: 같은 위도 동해안 > 서해안 (" + pairs + "쌍, 어긋남 " + bad.join(",") + ")");
  ok(T("22-대구") > T("11-서울") && T("39-제주시") > T("21-부산") && T("32-평창군") < T("32-춘천시"), "한 해: 대구 > 서울, 제주 > 부산, 평창 < 춘천");
  // 경주·대구 둘레가 "추움"으로 칠해지지 않음(4단계 검토 B-1)
  ["22-대구", "37-경주시", "37-경산시", "22-달성군", "37-영천시"].forEach((k) => ok(st(k) >= 3 && st(k, "summer") >= 3, k + " 한 해·여름 따뜻한 쪽(지금 " + st(k) + "·" + st(k, "summer") + ")"));
  ok(CL.names("summer").length === 5 && CL.names("winter").length === 5 && CL.names(null).length === 5, "단계 이름 5개씩");
  const used = { year: new Set(), winter: new Set(), summer: new Set() };
  D.cities.forEach((c, u) => { used.year.add(CL.step(CL.temp(D, u), null)); used.winter.add(CL.step(CL.temp(D, u, "winter"), "winter")); used.summer.add(CL.step(CL.temp(D, u, "summer"), "summer")); });
  ok(used.year.size === 5 && used.winter.size === 5 && used.summer.size === 5, "계절마다 5단계 색이 모두 쓰임");
}

section("저장 형식");
{
  const S = A.newGame(id("11-서울"));
  const back = A.normalize(JSON.parse(JSON.stringify(S)));
  ok(back && back.home === S.home && back.order.length === 1, "JSON 왕복");
  ok(A.normalize({ v: 0 }) === null, "옛 버전 거절");
  const partial = A.normalize({ v: 1, home: 0, order: [0], stamped: { 0: { d: 1, k: 0 } } });
  ok(partial && partial.popTaps && partial.concept, "빠진 칸 채움");
}

console.log("\n통과 " + pass + " / 실패 " + fail);
process.exit(fail ? 1 : 0);
