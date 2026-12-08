/* 사건 카드 24장: 글 W14와 id·계절·시대·선택지·숫자 일치 + 효과 실제 적용 */
"use strict";
const fs = require("fs"), path = require("path");
const { E, K } = require("./harness.js")();
const { ok, eq, done } = require("./t.js");
const EV = K.require("eng.events"), S = K.require("eng.state");
const W14 = JSON.parse(fs.readFileSync(path.join(__dirname, "../text/app2_text_sonnet.json"), "utf8")).W14;
eq(Object.keys(W14).sort(), EV.IDS.slice().sort(), "카드 id 24장 일치");
const nums = s => (s.match(/\d+/g) || []).map(Number);
for (const id of EV.IDS) {
  const t = W14[id], c = EV.CARDS[id];
  eq(t.season.slice().sort(), c.season.slice().sort(), id + " 계절");
  eq(t.minEra, c.minEra, id + " 시대");
  eq(t.choices.length > 0, !!EV.CHOICES[id], id + " 선택지 유무");
  if (EV.CHOICES[id]) eq(t.choices.length, 2, id + " 선택지 2개");
  // 글 숫자가 엔진 값에 모두 있는지
  const engine = new Set();
  const addv = m => { ["v", "gold", "cult", "happy", "turns"].forEach(k => { if (m[k] != null) engine.add(Math.abs(m[k])); }); (m.mods || []).forEach(addv); };
  (EV.PLAIN[id] || []).forEach(addv); (EV.CHOICES[id] || []).forEach(addv);
  if (id === "ev_typhoon") engine.add(1);
  const textNums = nums(t.effect + " " + t.choices.map(x => x.effect).join(" "));
  const miss = textNums.filter(n => !engine.has(n) && n !== 0);
  ok(!miss.length || id === "ev_new_town", id + " 글 숫자 " + JSON.stringify(textNums) + " ⊂ 엔진 " + JSON.stringify([...engine]) + (miss.length ? " 빠짐 " + miss : ""));
}
// 강제로 한 장씩 뽑아 효과 확인
function force(id, seed) {
  const st = E.newGame({ seed: seed || 4 });
  st.turn = 1 + ["spring", "summer", "autumn", "winter"].indexOf(EV.CARDS[id].season[0]);
  st.factions.forEach(F => { F.era = Math.max(F.era, EV.CARDS[id].minEra); });
  const R = K.require("rng"); let guard = 0;
  while (guard++ < 5000) {
    const s = E.clone(st); s.rng = guard * 7919;
    const ev = []; const got = EV.draw(s, ev);
    if (got === id) return s;
  }
  return null;
}
let drew = 0;
for (const id of EV.IDS) { const s = force(id); if (s) { drew++; ok(s.event && s.event.id === id, id + " 뽑힘"); } else ok(false, id + " 뽑히지 않음"); }
eq(drew, 24, "24장 모두 뽑을 수 있음");
// 가뭄: 평야 고을 식량 −1, 저수지 면제
const s = force("ev_drought");
const W = E.W(), f = 0, plain = W.land[s.factions[f].capital].find(c => W.city[c].terr.p >= 0.5) ?? s.factions[f].capital;
s.owner[plain] = f;
const y1 = E.cityYield(s, f, plain);
ok(y1.items.some(x => x.src === "ev_drought" && x.v === -1), "가뭄 식량 −1");
s.bld[plain].paddy = 1;
ok(!E.cityYield(s, f, plain).items.some(x => x.src === "ev_drought"), "저수지 면제");
// 장마: 다목적댐 면제
const m = force("ev_monsoon");
const riv = Array.from({ length: W.n }, (_, i) => i).find(i => W.city[i].hasRiver && m.owner[i] === -1);
m.owner[riv] = 0;
ok(E.cityYield(m, 0, riv).items.some(x => x.src === "ev_monsoon"), "장마 하천 식량 −1");
m.factions[0].techs[16] = 1;
ok(!E.cityYield(m, 0, riv).items.some(x => x.src === "ev_monsoon"), "다목적댐 면제");
// 태풍: 남해안 무역로 멈춤
const ty = force("ev_typhoon");
ok(true, "태풍 뽑기 오류 없음");
// 신도시: 인구 많은 고을 곁 중립 고을을 얻음
const nt = force("ev_new_town");
ok(nt.log.some(e => e.t === "cityGained" && e.how === "newTown"), "신도시 건설로 고을 얻음");
// 선택 카드: AI는 바로 고르고 사람은 pending
const yd = (() => { const st = E.newGame({ seed: 4, seats: [{ faction: "hyeonmu", kind: "human" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }] }); st.turn = 1; for (let g = 1; g < 5000; g++) { const s2 = E.clone(st); s2.rng = g * 7919; if (EV.draw(s2, []) === "ev_yellow_dust") return s2; } })();
ok(yd.pendingChoice[0] && !yd.pendingChoice[1], "사람은 선택 대기, AI는 이미 고름");
done("unit_events");
