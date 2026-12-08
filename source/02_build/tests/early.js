/* tests/early.js — 초반 손맛 재기: "성실한 사람"(좌석 0)이 10턴 안에 무역로를 몇 개 여는지, 15턴 안에 몇 세력을 만나는지
 *   node tests/early.js [--games 20] [--mode standard] [--preset sabang]
 * 성실한 사람 봇: 「장터와 보부상」부터 연구(부스트 퀴즈 65% 정답) → 상인이 되면 대기열 맨 앞에 넣고 엽전이 되면 사기 →
 *   상인은 가장 값진 목적지로 merchantGoto(도착하면 저절로 무역로) → 나머지는 AI 계획(개척·공사·외교 등)을 그대로 따름.
 *   (좌석 0을 kind "ai"로 두는 까닭: 개척 퀴즈 자동 처리를 쓰려고. AI가 사람에게 보내는 제안 쿨다운만 다르다.)
 * 출력: 첫 무역로 턴, 10턴 무역로 수, 15턴 만난 세력 수(분포), 첫 상인 턴. */
"use strict";
const H = require("./harness.js");
const { E, K } = H();
const RU = E.rules;
const args = process.argv.slice(2);
function arg(k, d) { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; }
const N = +arg("games", 20), MODE = arg("mode", "standard"), PRESET = arg("preset", "sabang");
const TR = K.require("eng.trade"), CU = K.require("eng.culture");

function diligent(st) {
  const f = st.cur, F = st.factions[f];
  const A = (a) => E.applyMut(st, Object.assign({ f }, a));
  if (st.phase === "choice") A({ type: "eventChoice", choice: 1 });
  if (!F.techs[4] && F.research !== 4) A({ type: "research", tech: 4 });
  if (F.research === 4 && K.require("eng.tech").canBoost(st, f, 4).ok) {
    // 65% 정답(사람이 국토 문제를 푼다고 봄) — 결정적이게 시드·턴으로
    const right = (K.require("rng").seed(st.seed + ":" + st.turn) % 100) < 65;
    const qid = E.pickQuiz(st, f, "boost"), q = E.W().quiz.byId[qid];
    A({ type: "quizAnswer", kind: "boost", qid, choice: right ? q.answer : (q.answer + 1) % 4 });
  }
  if (F.techs[4]) {
    const merch = st.units.filter(u => u.f === f && u.t === "merchant").length;
    const queued = F.queue.filter(q => q.id === "merchant").length;
    const room = TR.capacity(st, f) - TR.activeRoutes(st, f).length - merch - queued;
    if (room > 0) {
      const b = E.bestRoutes(st, f, 1)[0];
      if (b) {
        if (F.queue.length >= RU.ECON.queueMax) A({ type: "queueRemove", idx: F.queue.length - 1 });
        A({ type: "queueAdd", item: { kind: "unit", id: "merchant", mk: b.merchant, city: b.home }, at: 0 });
      }
    }
    const qi = F.queue.findIndex(q => q.id === "merchant");
    if (qi >= 0) { const p = CU.buyPrice(st, f, qi); if (p != null && F.gold >= p) A({ type: "buy", idx: qi }); }
    // 장터: 용량이 찼으면 도읍에 장터
    if (TR.activeRoutes(st, f).length >= TR.capacity(st, f) && !st.bld[F.capital].market) A({ type: "queueAdd", item: { kind: "bld", id: "market", city: F.capital }, at: 0 });
  }
}

const res = { firstRoute: [], routes10: [], contacts15: [], firstMerchant: [], contacts10: [] };
for (let seed = 1; seed <= N; seed++) {
  let st = E.newGame({ seed, mode: MODE, preset: PRESET });
  let first = null, firstM = null;
  while (st.phase !== "over" && st.turn <= 15) {
    const t = st.turn;
    if (st.cur === 0) diligent(st);
    st = E.ai.runTurn(st, { inPlace: true, force: true }).state;
    if (first == null && st.routes.some(r => r.f === 0)) first = t;
    if (firstM == null && st.units.some(u => u.f === 0 && u.t === "merchant")) firstM = t;
    if (st.turn !== t && st.cur === 0) {
      const cont = st.factions.filter((O, o) => o !== 0 && st.rel["0-" + o].contact).length;
      if (t === 10) { res.routes10.push(st.routes.filter(r => r.f === 0).length); res.contacts10.push(cont); }
      if (t === 15) res.contacts15.push(cont);
    }
  }
  res.firstRoute.push(first); res.firstMerchant.push(firstM);
}
const hist = a => { const h = {}; a.forEach(x => { h[x] = (h[x] || 0) + 1; }); return JSON.stringify(h); };
const avg = a => { const b = a.filter(x => x != null); return b.length ? (b.reduce((x, y) => x + y, 0) / b.length).toFixed(1) : "-"; };
console.log(`${MODE}/${PRESET} ${N}판 — 성실한 사람(좌석 0)`);
console.log("첫 상인 턴 평균", avg(res.firstMerchant), hist(res.firstMerchant));
console.log("첫 무역로 턴 평균", avg(res.firstRoute), hist(res.firstRoute));
console.log("10턴 무역로 수", hist(res.routes10), "1개 이상", res.routes10.filter(x => x >= 1).length + "/" + res.routes10.length);
console.log("10턴 만난 세력", hist(res.contacts10));
console.log("15턴 만난 세력", hist(res.contacts15), "2곳 이상", res.contacts15.filter(x => x >= 2).length + "/" + res.contacts15.length);
module.exports = res;
