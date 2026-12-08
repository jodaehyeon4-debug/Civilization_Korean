# 「문명: 한국」 엔진 API (UI·네트워크 담당용)

엔진 파일: `app2/js/engine/` rules · state · yields · combat · trade · tech · culture · diplomacy · events · victory · ux(13장) · apply · ai
DOM·three 참조 없음. node 테스트: `node tests/run_all.js`(단위), `node tests/sim.js`(AI 50판).
정면 묶음 하나만 쓰면 된다:

```js
var E = K.require("engine");          // apply.js 맨 아래에 정의
E.init({cities, graph, goods, routes, quiz});   // 데이터 태그 d-cities d-graph d-goods d-routes d-quiz 를 JSON.parse 한 것. 한 번만.
var st = E.newGame({seed, mode, preset, seats, difficulty});
var r  = E.apply(st, {type:"settle", f:0, city:12});   // → {state, events, ok, why?}
```

원칙
- **모든 상태 변경은 `E.apply(state, action)`** 하나로. 원본은 건드리지 않고 복제본을 돌려준다. 실패하면 `ok:false`, `why`(아래 코드), `state`는 원본 그대로, `events:[{type:"rejected", why}]`.
- 상태는 JSON으로 그대로 직렬화되는 평범한 객체. 난수는 `st.rng` 하나(시드 mulberry32). **같은 시드 + 같은 행동 목록 → 같은 상태**(테스트됨). 온라인 호스트는 손님 행동을 `apply`로 검증·적용하고 결과 상태를 통째로 방송하면 된다.
- AI 좌석은 `apply`가 대신 두지 않는다. `st.cur` 좌석이 AI면 호스트(또는 혼자 하기 화면)가 `E.ai.runTurn(st)`를 부른다(아래).
- 고을 번호 = `graph.keys` 순서 = `cities[i].id`(0~166). 세력 번호 f = 좌석 번호(0~3).

---

## 1. 새 판

```js
E.newGame({
  seed: 1234,                    // 숫자 또는 문자열(해시). 기본 1
  mode: "standard",              // "standard"(45턴) | "quick"(30턴) | "lesson"(18턴 수업 판, 13.9) | "grand"(90턴 큰 판, 14장) | "tutorial"(20턴)
  noLimit: true,                 // 선택: grand만 — "끝까지"(턴 제한 없음, 200턴 안전장치, 14장). 다른 모드는 무시
  lessonGoal: "exchange",        // 선택: 수업 초점 목표 "exchange"|"terrain"|"industry"(13.5)
  preset: "sabang",              // "sabang"(서울·강릉·광주·부산) | "inland"(원주·안동·전주·진주) | "random"(서로 거리 ≥ 6인 시)
  difficulty: "normal",          // 좌석에 diff가 없을 때 AI 난이도 "easy"|"normal"|"hard"
  seats: [                       // 2~4개. 생략하면 AI 4좌석
    {faction:"hyeonmu", kind:"human", name:"민지"},
    {faction:"cheongryong", kind:"ai", diff:"hard"},
    {faction:"baekho", kind:"remote", name:"손님1"},   // 온라인 손님(엔진에는 사람과 같음)
    {faction:"jujak", kind:"ai"}
  ],
  name: "민지"                   // tutorial 모드일 때만: 사람 이름
})
```
- 사방·내륙 배치는 **세력의 기본 방위 칸**에 놓는다(현무=서울/원주, 청룡=강릉/안동, 백호=광주/전주, 주작=부산/진주). 좌석 순서와 무관.
- `mode:"tutorial"`: 시드 1207 고정, 사람 = 현무(서울), 나머지 AI 보통, 점수 승리만, AI는 8턴까지 선전포고 못 함, 비용 ×0.5.
- 만들어진 상태는 이미 **1턴 좌석 0의 턴 시작**(수입 처리 끝)이다.

## 2. 상태 구조(`st`)

| 필드 | 뜻 |
|---|---|
| `fmt:"ngf-state"`, `v` | 형식·저장 버전(`E.SAVE_VERSION` = 1) |
| `dataSig` | 데이터 서명(cities 산출이 바뀌면 달라짐) |
| `seed`, `rng`, `seq` | 시드, 지금 난수 상태, 성공한 행동 수 |
| `mode`, `preset`, `limits:{turns, costMul, settlePerTurn}` | 판 설정 |
| `turn` | 라운드 번호(1부터). 계절 = `["spring","summer","autumn","winter"][(turn-1)%4]`, 년 = `floor((turn-1)/4)+1` → "3년 가을" |
| `cur` | 지금 차례 좌석 |
| `phase` | `"play"` 행동 가능 / `"choice"` 사건 선택지를 먼저 골라야 함 / `"over"` 끝 |
| `owner[i]` | 고을 주인 세력(-1 = 중립) |
| `ghp[i]`, `gAtt[i]` | 수비대 HP, 마지막으로 공격받은 턴 (최대 HP는 `K.require("eng.combat").garrisonMax(st,i)`) |
| `bld[i]` | 시설 `{market:1, port:1|2, academy:1|2|3, wall:1, …}` (숫자 = 단계) |
| `wonder[i]`, `wonders{id:i}` | 고을에 지어진 유산 / 유산 → 고을 |
| `fest[i]` | 그 고을 축제를 다시 열 수 있는 턴 |
| `units[]` | `{id, f, t:"inf"|"cav"|"art"|"navy"|"merchant", at, hp(0~10), mv, moved, acted, fort}` 상인은 `+{mk, tier, home}` |
| `routes[]` | 무역로 `{id, f, from, to, kind:"land"|"sea", dist, newN, goods, foreign, mk, since, off, offUntil}` |
| `factions[f]` | 아래 |
| `rel["a-b"]` (a<b) | `{contact, st:"none"|"peace"|"war"|"truce", trade, tradeSince, ally, truceUntil, warSince, lastWar, gifts[], lastProp{}}` |
| `proposals[]` | 사람(또는 remote) 좌석에 온 제안 `{id, from, to, give[], get[], turn}` |
| `deals[]` | 엽전/턴 거래 `{kind:"gpt", from, to, n, until}` |
| `event` | 이번 라운드 사건 `{id, turn, choosers[]}` 또는 null |
| `pendingChoice{f:{id}}` | 아직 고르지 않은 사건 선택지(사람 좌석) |
| `mods[]` | 사건 효과(이번 턴) — UI는 읽기만 |
| `log[]` | 전황 일지 최근 60개 `{t, turn, n, …}` (t = 아래 events의 type과 같은 이름) |
| `winner` | `{f, type, turn}` (type: conquest·science·culture·economy·score) |
| `tutorial` | `{step, done}` (튜토리얼 판만) |
| `stats` | `{rounds, wars, captures, capitalCaptures …}` |

`factions[f]`: `{idx, id, persona, kind, name, diff, alive, capital, firstCapital, capBonus{}, food, gold, cult, sciBank, techs{번호:1}, research, prog{번호:진행}, boost{번호:"used"|다시 가능한 턴}, era(1~4), queue[], policies[], policyAdopted, settles, cultureSettles, cultureSettleUsed, dailyQuiz, licenses[{g, from, until}], festivalUntil, satellite?, expo?, tot{gold, cult, quiz, festivals, captures, lostCities, goodsUsed{}}, lastIncome{food,prod,gold,cult,sci,happy,starving}, quizLog[], seen("0101…" 167자), startRV}`
- `food`·`gold`·`cult` = 창고. 과학은 연구에 바로 들어가고(연구 없으면 `sciBank`), 생산은 대기열에 바로 들어간다.
- 대기열 항목: `{kind:"bld"|"unit"|"wonder"|"project", id, city, prog, cost, mk?}`

## 3. 행동(`action`) — 모두 `{type, f, …}`, f = `st.cur`

| type | 필드 | 하는 일 | 주요 실패 why |
|---|---|---|---|
| `endTurn` | — | 턴 종료(인장). 내게 온 제안은 거절 처리. 다음 좌석 턴 시작, 마지막 좌석이면 **라운드 마감**(중립 수비대 회복 → 휴전 만료 → 승리 판정 → 다음 계절 → 사건 카드) | |
| `move` | `unit, to` | 이번 턴 갈 수 있는 곳(`E.reachable`)으로. 경로는 엔진이 고름 | notYourUnit noMoves sameCity cannotEnter unreachable |
| `attack` | `unit, city` | 이웃 고을 공격(부대 먼저, 없으면 수비대). 수비대 0 + 근접 → 점령 | civilian noMoves notAdjacent notAtWar cannotCapture cannotAttack |
| `settle` | `city, quiz?:{qi, choice}` | 개척. `qi` = 그 고을 `quiz` 배열 번호(0~2), `choice` = **원래 보기 번호**(화면에서 섞었으면 되돌려서). 맞으면 엽전 반값, 틀려도 정가로 개척 | notNeutral notAdjacent settleLimit needFood needGold autoOnlyAi |
| `cultureSettle` | `city` | 문화 개척(턴당 1번, 한도와 별개) | notNeutral cultureSettleUsed notAdjacent needCulture |
| `queueAdd` | `item:{kind, id, city, mk?}`, `at?` | 대기열에 넣기(최대 4). 상인은 `{kind:"unit", id:"merchant", mk:"bobusang"|"gaekju"|"gaehangjang_sangdan", city}`. **`{kind:"project", id:"expo"}`는 엽전을 내고 바로 완료**(경제 승리 마지막 단계) | queueFull notYourCity queued needTech noSlot needPop needPlain needCoast needGoods needMountain needIndustry needFestival maxLevel unitCap needBarracks needPort needTradePort wonderTaken wrongCity cityHasWonder cooldown festivalActive needLab needSemi econNotReady needGold done |
| `queueRemove` | `idx` | 빼기(진행 사라짐) | badIndex |
| `queueMove` | `idx, to` 또는 `idx, dir:±1` | 순서 바꾸기 | badIndex |
| `buy` | `idx` | 엽전으로 즉시 완성(남은 생산 1당 엽전 2, 상인은 표의 엽전 값이 더 싸면 그 값). 유산·인공위성은 못 삼 | badIndex cannotBuy needGold noRoom |
| `research` | `tech`(1~24) | 연구 고르기/바꾸기(진행은 기술마다 남음) | done era prereq policies noTech |
| `policy` | `id, replace?` | 정책 채택. 칸이 차 있으면 `replace`(뺄 정책) 필수, 비용 절반 | badPolicy adopted noSlot needCulture |
| `openRoute` | `unit` | 상인이 지금 있는 고을로 무역로 열기(상인 사라짐) | notMerchant notThere homeLost sameCity capacity duplicate atWar needTreaty needTradePort tooFar |
| `merchantGoto` | `unit, to, open?` | **상인 자동 걷기**(11장). `to` = 무역로를 열 수 있는 고을(`null` = 그만). 지금 남은 이동만큼 바로 걷고, 다음 턴부터는 턴 시작 때 저절로 걷다가 닿으면 무역로를 연다(`open:false`면 열지 않고 알림만) | notYourUnit notMerchant noGoal badCity unreachable + checkRoute의 why(sameCity capacity duplicate atWar needTreaty needTradePort tooFar homeLost) |
| `propose` | `to, give[], get[]` | 외교 제안. 상대가 AI면 **즉시 판정**(events `proposalResult`에 accept·line), 사람/remote면 `st.proposals`에 대기 | badTarget empty noContact atWar notAtWar notPeace alreadyTrade alreadyAlly needTradeTurns pending badAmount badItem needGold noGood theyNeedGold theyNoGood |
| `respond` | `pid, accept` | 내게 온 제안 답하기 | noProposal |
| `declareWar` | `to` | 선전포고(통상 조약 자동 파기, 동맹이었다면 모든 세력 우호 −6, 상대 동맹도 참전) | badTarget noContact alreadyWar truce tutorialPeace |
| `warnWar` | `to` | 선전포고 예고(상태는 그대로, 알림·일지만). AI는 선전포고 1턴 이상 전에 반드시 보냄 | badTarget noContact alreadyWar truce tutorialPeace alreadyWarned |
| `quizAnswer` | `kind:"daily", qid, choice, reward:"sci"|"cult"` | 오늘의 국토 탐구(턴당 1번, 맞으면 +3) | dailyUsed badQuiz |
| `quizAnswer` | `kind:"boost", qid, choice` | 연구 중 기술 부스트(맞으면 비용 40%, 기술당 1번, 틀리면 3턴 뒤). 문항은 그 기술 영역(`E.pickQuiz`) | notResearching boostUsed boostWait wrongDomain badQuiz |
| `eventChoice` | `choice:0|1` | 사건 선택지(0 = 첫째). `phase:"choice"`일 때 이것만 됨. 고른 뒤 턴 시작 처리 | noChoice needGold |
| `disband` | `unit` | 부대 해산 | notYourUnit |
| `tutorialStep` | `step` | 튜토리얼 단계 기록 | notTutorial |
| `seat` | `seat, kind:"human"|"ai"|"remote", name?, diff?` | **호스트 전용**, 차례와 무관. 손님이 나가면 AI로, 돌아오면 remote로 | badSeat badKind |

공통 실패: `badAction`(모르는 type) `gameOver` `notYourTurn` `eliminated` `choiceFirst`.
AI만: `settle`의 `quiz:{auto:true}`, `quizAnswer`의 `auto:true`(난이도 확률로 정답 처리). 사람 좌석은 `autoOnlyAi`.

거래 항목(`give`/`get`): `{k:"gold", n}` 일시금, `{k:"gpt", n}` 10턴 동안 매 턴 n, `{k:"good", g}` 특산물 사용권 10턴(빌려줘도 나는 그대로 가짐), `{k:"truce"}` 휴전 10턴, `{k:"trade"}` 통상 조약, `{k:"ally"}` 동맹(통상 5턴 뒤). truce·trade·ally는 어느 쪽 목록에 넣어도 같은 뜻. 기술·고을 거래 없음.

## 4. events (apply 결과 `events[]`, 연출·알림용)

| type | 필드 |
|---|---|
| `turnStart` | f, turn, income{food,prod,gold,cult,sci,happy,starving} — 턴 시작 띠 |
| `turnEnd` / `roundEnd` / `roundStart` | f / turn / turn, season |
| `choiceNeeded` | f, id — 이 좌석은 사건 선택지부터 |
| `event` | id(ev_*), season — 사건 카드(글 W14) |
| `eventChoice` | f, id, choice |
| `move` | f, unit, ut, from, to, path[] |
| `combat` | f, unit, ut, city, target("unit"|"garrison"), defDmg, atkDmg, owner, defUnit?, defF?, defT?, defKilled?, atkKilled?, ghp? |
| `capture` | f, city, from(-1 중립), gold, firstCapital |
| `cityGained` | f, city, how("settle"|"culture"|"newTown") |
| `settled` | f, city, gold, food, quizRight |
| `eliminated` | f, by |
| `built` | f, city, id, level, bought? |
| `unitBuilt` | f, city, unit, ut, mk?, bought? |
| `wonderBuilt` / `wonderLost` | f, city, id / f, id, by |
| `festival` / `satellite` / `expo` | f, city, cult / f, city / f, gold |
| `queueChanged` / `queueDropped` | f / f, item |
| `researchSet` / `techDone` / `eraUp` / `boost` | f, tech / f, tech / f, era(시대 전환 화면) / f, tech, correct, add?, retryAt? |
| `quiz` | f, kind:"daily", correct, reward, qid |
| `policy` | f, id, replaced, cost |
| `merchantGoal` / `merchantArrived` / `merchantStopped` | f, unit, to, eta? / f, unit, to, opened, route? / f, unit, to, at, why(blocked·capacity·…) — 11장 |
| `unitBuilt` + `gift:true` | 「장터와 보부상」을 마쳐 보부상이 찾아옴(일지 t:"merchantGift") |
| `routeOpened` / `routeClosed` | f, route, from, to, gold, newGoods[] / f, route, from, to, why(war·homeLost·noTreaty·eliminated) |
| `contact` | a, b — 첫 만남(지도자 대사 first_meet) |
| `warWarning` | f, to — 선전포고 예고(사람이 대상이면 "○○가 다음 턴에 전쟁을 걸 수 있어요" 띠 권장) |
| `war` | f, to, joined, brokeAlliance — 대사 declare_war |
| `truceEnd` | a, b |
| `proposalSent` / `proposalResult` / `proposalExpired` | pid, from, to / + accept, line("trade_accept"|"alliance"|"refuse"), eval? / |
| `dealDone` | from, to, give, get |
| `alarm` | f, cities[] — 봉수 경보(전쟁 상대 부대가 내 고을 곁) |
| `unitDisbanded` | f, unit, why("debt"|"order") |
| `seatChanged` | seat, kind |
| `gameOver` | f, victory, turn |
| `rejected` | why, action (apply 실패 때만) |

지도자 대사(W12 lines) 고르기: contact→first_meet, AI가 보낸 trade 제안→trade_offer, proposalResult.line, war(AI가 선전포고)→declare_war, AI가 보낸 truce 제안→truce_ask, eliminated→defeat.

## 5. 조회 함수(상태를 바꾸지 않음)

| 함수 | 돌려주는 것 |
|---|---|
| `E.legal(st, f)` | `{phase, units:[{id,t,at,hp,mv, moves:{city:남는이동}, attacks:[{city,via,kind}], route?}], settle:[{city,via,food,gold,goldQuiz}], settleLeft, cultureSettle:{cost,have,targets[]}|null, research:[기술], policies:[{id,ok,why,cost}], policySlots, diplomacy:[{f,status,canDeclareWar}], proposals[], dailyQuiz, boost:{ok,why}, todo}` — 한 번에 다 필요할 때 |
| `E.todo(st, f)` | `{noResearch, queueEmpty, unitsToMove, proposals, choice, dailyQuiz}` — 할 일 숫자 |
| `E.cityYield(st, f, city)` | `{food,prod,gold,cult,sci, items:[{k, v, src, tag}]}` — **산출 근거 내역**(고을 패널 "식량 6 ← 평야 80%, 곡창"). src는 사람이 읽는 말, tag는 base·capmin·capbonus·market·…·policy·wonder·route·event·season |
| `E.baseYield(city)` | 데이터 기본값 + why 태그(중립·남의 고을 패널) |
| `E.income(st, f)` | `{total, net:{food,gold,prod,cult,sci}, cities:{i:cityYield}, items[], happy:{value, items}, upkeep:{food,gold,units}}` — 세력 수입 내역(태평성대·민심 감소·난이도·계절 포함) |
| `E.happiness(st, f)` | `{value, items}` — 0 아래 산출 감소, 6 이상 태평성대 |
| `E.reachable(st, unitId)` | `{city: 남는이동}` 이동 가능 칸 |
| `E.attackTargets(st, unitId)` | `[{city, via:"land"|"river"|"strait"|"sea"|"amphib", kind:"unit"|"garrison"|"capture"}]` |
| `E.previewCombat(st, unitId, city)` | `{ok, kind, def:{min,max}, atk:{min,max}, defHp, atkHp, atkStr, defStr, mods:{atk:[{v,src}], def:[…]}, defender, killLikely, captureLikely, ranged}` — "예상: 상대 −5~7, 우리 −1~3". 실제 결과는 항상 이 범위 안(테스트 300회) |
| `E.goodsOf(st, f)` | `{goodId:"own"|"route"|"license"}` 가진 특산물 |
| `E.checkRoute(st, unitId, to?)` | `{ok, why?, preview:{gold, sci, items:[{v,src}], kind, dist, newGoods[], foreign, home, to}}` — **무역로 가치 내역** |
| `E.routeCandidates(st, f, home, mk, n?)` | 그 고을에서 그 상인으로 열 수 있는 곳, 값 큰 순 |
| `E.bestRoutes(st, f, n)` | 무역 장부 "추천 무역로 n개" `{…preview, merchant}` |
| `E.routeValue(st, route)` / `E.routeCapacity(st, f)` | 열린 무역로 가치 / 용량 |
| `E.monopolyStatus(st)` | `{goodId:{owner(-1 없음), single, have{f:n}, need, total | routes}}` — 독점 현황 |
| `E.techTree(st, f)` | `[{id, era, pre[], domain, cost, prog, state:"done"|"doing"|"open"|"locked", why, boostUsed, boostRetryAt}]` |
| `E.buildOptions(st, f, city)` | `[{kind, id, mk?, level?, cost, ok, why, tech?}]` — 공사 후보 전부(안 되는 이유 포함) |
| `E.buyPrice(st, f, idx)` | 사기 값(null = 못 삼) |
| `E.settleTargets / E.cultureTargets / E.settleCost(st,f,quizRight)` | 개척 후보·비용 |
| `E.diploStatus(st, a, b)` | `{contact, st, trade, ally, truceLeft, tradeTurns, favor, mood:"warm"|"normal"|"cold"}` (a가 b를 보는 우호) |
| `E.favor(st, a, b)` | `{value, items[{v,src}]}` 우호 근거 |
| `E.evaluateDeal(st, ai, from, give, get)` | AI가 받아들일지 미리 보기 `{accept, gain, cost, need, line}` |
| `E.victoryProgress(st, f)` | `{conquest:{have,need,cities,owned,ownedNeed,ratio}, science:{tech24,satellite,techs,ratio}, culture:{score,need,wonders,wondersNeed,ratio}, economy:{gold,goldNeed,routes,routesNeed,mono,monoNeed,ready,expo,expoGold,ratio}, score:{total,parts}}` — 승리 현황 막대 |
| `E.score(st, f)` / `E.cultureScore(st, f)` | 점수 내역 / 문화 점수 |
| `E.fog(st, f)` | 길이 167 배열 0 가려짐 · 1 본 적 있음 · 2 지금 보임(동맹 시야·봉수 포함) |
| `E.pickQuiz(st, f, "boost"|"daily")` | 문항 id(결정적, 안 푼 것 우선). 문항 내용은 d-quiz에서 |
| `E.eventCards()` | `{ev_*: {season, minEra, choice, desc}}` — desc는 엔진이 실제로 하는 일(검수용) |
| `E.tutorialStatus(st, f)` | `{1:null, 2..7: bool, 8:null}` 튜토리얼 단계 중 상태로 판단되는 것 |
| `E.rules` | rules.js 전체(비용·표·이름 id) |
| `E.W()` | 고정 세계 색인(`city[i].{key,name,pop,goods,coast,dom,terr,y,why,…}`, `land/strait/sea/far`, `goods`, `airports`, `wonderCities`) |

## 6. AI 부르기

```js
// st.cur 좌석이 AI일 때
var out = E.ai.runTurn(st);          // {state, events, actions, ms, msTotal}  — 원본 st는 그대로
// 연출: out.actions를 하나씩 E.apply로 재생하면 out.state와 같은 결과(결정적).
// 빠르게/건너보기: out.state를 바로 쓰고 out.events로 요약만.
```
- `actions` 마지막은 항상 `endTurn` → 다음 좌석 턴 시작까지 끝난 상태가 돌아온다. 다음 좌석도 AI면 또 부른다.
- 사람 좌석에 부르면 오류. 시뮬레이션용 `E.ai.runTurn(st, {inPlace:true})`는 원본을 고친다(UI에서는 쓰지 말 것).
- 계산 시간(node, 이 기기): AI 한 턴 평균 5.6ms, 95% 21ms, 최대 40ms(표준 50판). 크롬북이 3~5배 느려도 평균 50ms 안.
- AI가 사람에게 보낸 제안은 `st.proposals`에 쌓이고 사람 턴에 `E.legal().proposals`로 보인다(사람에게는 8턴에 한 번까지).

## 7. 저장

```js
var obj = E.save(st);      // {fmt:"ngf-save", v:1, dataSig, savedTurn, state}
safeStore.set("ngf1.save.solo", JSON.stringify(obj));
var r = E.load(text);      // {ok, state, warn:"dataChanged"|null} | {ok:false, why:"format"|"version", v?}
```
- 키: `ngf1.save.solo` `ngf1.save.hotseat` `ngf1.save.host` `ngf1.settings`. 매 `endTurn` 뒤 저장. 크기 약 25~45KB.
- `warn:"dataChanged"`: 저장 뒤 cities 산출이 바뀐 빌드에서 연 것(계속 진행 가능, 한 줄 안내 권장).
- `E.hash(st)`: 상태 해시(일지 제외) — 온라인 동기화 확인용.

## 8. UI 담당이 꼭 알 것
1. **퀴즈 보기 순서**: 화면에서 섞으면 `choice`는 원래 번호로 되돌려 보낸다(엔진이 데이터의 answer와 비교).
2. **사건 선택지**: `phase:"choice"`면 그 좌석은 카드부터(`eventChoice`). 첫째 선택지(돈 내기)는 엽전이 모자라면 `needGold` → 둘째만 고를 수 있게.
3. 라운드 마감에 새 사건이 나오면 이전에 안 고른 선택지는 새 카드로 바뀐다.
4. 개척 퀴즈를 틀려도 개척은 된다(정가). 엽전이 정가보다 적으면 퀴즈 전에 막을 것(`E.settleTargets`의 gold·goldQuiz).
5. 부대는 **내 고을·동맹 고을에만 설 수 있다**(중립·남의 고을은 공격으로만 들어감). 상인은 전쟁 상대 고을이 아니면 어디든 다님(한 고을에 내 상인 1).
6. 무역로 출발지는 상인을 만든 고을(`home`). 상인이 목적지에 가서 `openRoute`. 외국 무역로는 통상 조약(또는 동맹) + 「개항장」 기술 필요.
7. why 코드 → 한 줄 문구는 UI가 정한다(W21 `action_rejected`를 기본으로, 자주 나는 것: settleLimit needGold needFood notAdjacent queueFull noSlot needTech capacity tooFar needTreaty notAtWar noMoves).
8. 수치는 모두 `E.rules`(rules.js)에서 읽을 것. 글(W17 등)에 박힌 숫자와 다른 것은 아래 9장.

## 9. 01_plan과 달라진 수치(시뮬레이션 균형 조정 — 근거는 tests/sim_report.md)
| 항목 | 01_plan | 엔진 |
|---|---|---|
| 기술 비용(시대 1~4) | 15/35/60/90 | 30/75/150/260 |
| 개척 엽전 | (6+2n)×배율 | (6+2n)×(1+n/10)×배율 (n = 가진 고을 수) |
| 문화 개척 | 20+5×횟수 | 20+10×횟수+2×고을 수 |
| 중립 수비대 | HP 4+인구, 강도 6+인구+지형 | HP 6+인구, 강도 8+인구+지형+3×(세계 시대−1) |
| 정복 승리 | 다른 세력 3곳의 첫 도읍 모두 | 첫 도읍 2곳 **또는** 전체 고을 35.7%(60곳, 빠른 판 32.5% = 55곳, 내륙 64곳) **또는** 혼자 남음 |
| 문화 승리(표준/빠른) | 500·유산3 / 300·유산2 | 4300·유산3 / 2200·유산2 (내륙 2666) |
| 경제 승리(표준) | 누적 900·무역로 5·독점 2·박람회 250 | 9500·10·3·400 (내륙 누적 9358) |
| 경제 승리(빠른) | 540·4·1·150 | 4700·6·2·240 |
| 인공위성 발사(표준/빠른) | 생산 120/72 | 520/180 (내륙 572) |
| 축제 프로젝트 | 고을마다 8턴에 한 번 | + 세력마다 한 번에 하나(진행 3턴 동안 새 축제 못 넣음) |
| 출발 보정 | 도읍 최소 보장만 | + 도읍 둘레 가치(과학 ×3) 부족분만큼 도읍 산출 +0~6, 엽전 +0~40, 식량 +0~10 |
| 식량 창고 | 상한 없음 | 60+6×고을 수(넘치면 버림) |
| 민심 | 식 없음 | 3 − 고을4개마다1 + 사치×2 + 정책·유산·축제·바이오 − 오래된 전쟁. 0 미만 산출 ×(1+0.08×민심, 최소 0.6), 6 이상 엽전·문화 +10% |

## 10. 변경 (2026-12-07, 첫 배포 뒤)
API 이름·기존 행동 형식은 그대로다. 더해지거나 바뀐 것만:
1. **새 행동 `warnWar {f, to}`** — 선전포고 예고. 상태(관계)는 바뀌지 않고 `rel.warn = {by, turn}` 기록 + 이벤트 `warWarning`. 같은 상대에게 4턴 안에 다시 보내면 `alreadyWarned`. **AI는 선전포고 전에 반드시 예고**하고, 예고한 다음 턴부터 4턴 안에만 선전포고한다. 사람은 예고 없이 `declareWar` 해도 된다(엔진이 막지 않음).
2. **새 이벤트 `warWarning {f, to}`** — 사람이 대상이면 턴 시작 띠로 알려 주면 좋다(W12 declare_war 대사를 미리 써도 됨).
3. **정복 승리 조건 변경** — 다른 세력 첫 도읍 2곳(다른 세력이 둘 이하면 전부) **또는** 전체 고을의 일정 비율(표준 60곳 / 빠른 55곳 / 내륙 64곳 — 11항에서 다시 조정) **또는** 혼자 남음. `E.victoryProgress(st,f).conquest`에 `owned`(지금 고을 수)·`ownedNeed` 필드가 추가됐고 `ratio`는 두 길 중 큰 쪽. 승리 현황 막대는 "첫 도읍 have/need · 고을 owned/ownedNeed" 두 줄 권장.
4. **글 W19 conquest 문장**("세 세력의 첫 도읍이 모두…")은 새 조건과 맞지 않음 → 글 담당 수정 필요(예: "다른 세력의 도읍을 차지하고 나라 고을의 열에 넷 가까이를 다스리게 되었어요.").
5. 수치: 문화·경제·인공위성 기준값과 출발 보정(과학 ×3)이 바뀜(9장 표 갱신). 모두 `E.rules`에서 읽으면 UI 변경 없음.
6. 상태 필드 추가(읽기만): `rel["a-b"].warn`, `factions[f].lostTurns`(최근 10턴 안에 고을을 잃은 턴), `stats.capitalCaptures`.
7. **내륙 배치 = 원주·안동·전주·진주**(청주 제외, 총괄 결정). 내륙 판은 승리 기준값이 다르다: 인공위성 572, 문화 2666, 경제 누적 9358, 정복 64곳(`VICTORY.presetMul.inland` 배율). UI는 기준값을 `E.victoryProgress()`의 need 값으로만 보여 주면 된다(규칙 표를 직접 읽지 말 것). 내부 함수 `K.require("eng.victory").thresholds(st)`가 판별 기준값을 돌려준다.
8. 어려움 난이도: AI 산출 ×1.15는 그대로지만 과학은 ×1.02, 기술 부스트 퀴즈 확률은 65%(개척·오늘의 탐구는 80% 그대로). 화면 영향 없음. (D3: 개척·오늘의 탐구 80% → 75%, 12장)
9. **무역로 유지 규칙 변경(UI 통합 시험 2번)** — 이미 열린 무역로는 도착 고을 주인이 바뀌어도 **전쟁이 아니면 이어진다**. 중립 고을로 낸 길을 다른 세력이 개척하면 그 길은 외국 무역로가 되어 새 주인도 엽전 +2(이문을 나눔)를 받는다. 끊기는 경우는 전쟁(`routeClosed.why:"war"`), 출발 고을을 잃음(`homeLost`), 세력 탈락뿐(`noTreaty`는 더 나오지 않음). 새로 열 때는 전처럼 외국 고을이면 통상 조약 + 「개항장」 필요. 규칙 도움말 한 줄 예: "이미 낸 무역로는 싸우지 않는 한 끊기지 않아요. 도착 고을 주인이 바뀌면 그 세력과 이문을 나눠요."
10. **무역로 미리 보기에 `endpoint` 필드 추가** — `checkRoute`·`routeCandidates`·`bestRoutes`의 preview에 `endpoint: "own"|"neutral"|"foreign"`. 9항 덕분에 neutral도 끊길 걱정은 없고, "주인이 바뀌면 이문을 나눠요" 정도로 표시하면 된다. 추천 순서는 그대로(가치 큰 순).
11. **개척 속도 조사(UI 통합 시험 1번) — 엔진 규칙은 그대로, AI 전용 보너스 없음.** 보통 난이도에서 AI 산출 배율 1.0, AI도 사람과 같은 `settle` 행동·같은 횟수 제한·같은 비용이다. "성실한 사람" 봇(매 턴 한도까지 개척, 퀴즈 65% 정답, 문화 개척 사용)을 좌석 0에 두고 재면 빠른 판 12턴에 사람 25~28곳 / AI 23~27곳(보통), 사람 25~28 / AI 17~22(쉬움), 사람 26~28 / AI 25~31(어려움). UI 시험의 10곳은 **한 턴에 여러 번 개척할 수 있다는 것**과 **문화 개척**을 쓰지 않은 탓으로 보인다.
    - 개척 한도(한 턴): 빠른 판 2, 표준 1, 튜토리얼 2. 「역참」 +1, 「경부고속도로」 +1. 문화 개척은 이와 별도로 한 턴 1번(문화 창고 소모).
    - 초반 개척은 **식량 10**에 자주 막힌다(엽전보다 먼저). 개척 버튼 옆에 식량·엽전·남은 횟수를 같이 보여 줄 것.
    - **`E.todo(st,f)`에 `settleLeft`(이번 턴 남은 개척 횟수)·`cultureSettleReady`(문화 개척 가능) 추가** — 할 일 숫자·버튼 강조에 써 달라.
12. 수치 재조정(9항 규칙 변경 뒤 다시 맞춤): 표준 문화 4300 · 경제 누적 9500 · 인공위성 520 · 정복 60곳, 내륙 배율 다시 계산(7항 값). 표준·사방 50판 28/36/22/14%, 빠른 30판 17/33/27/23%, 내륙 30판 20/37/37/7%, 어려움 20판 15/40/25/20%.

## 11. 손맛 수정 (2026-12-07, 03_review_app2 B-1·B-2·B-3·B-8)
기존 행동·이벤트 형식은 그대로, 더해지거나 바뀐 것만. 수치는 모두 rules.js(각 항목에 "[조정 2026-12-07 손맛]" 주석).
1. **새 행동 `merchantGoto {f, unit, to, open?}`** — 상인 자동 걷기. 상인에 `goal`(목적지)·`autoOpen`이 저장된다(상태 직렬화·해시에 포함 → 저장·온라인 동기화 그대로).
   - 확정 순간: `to`가 그 상인으로 무역로를 열 수 있는 곳인지(`checkFromHome`) + 길이 있는지 검사 → 지금 남은 이동으로 첫걸음.
   - 그 뒤: 그 세력 **턴 시작(beginTurn)** 때 저절로 한 번 걷는다(이번 턴 갈 수 있는 곳 중 목적지에 가장 가까운 곳). 닿으면 `openRoute`(이벤트 `routeOpened` + `merchantArrived{opened:true}`).
   - 멈춤: 목적지가 더는 열 수 없는 곳이 되거나(용량·전쟁 등, why = checkRoute 코드) 더 가까워질 수 없으면(`blocked`) `merchantStopped` + `goal = null`. 손으로 `move`하면 `goal = null`.
   - AI도 같은 규칙: 상인에게 목적지가 없으면 `merchantGoto`(전에는 매 턴 한 걸음씩 목적지를 바꿔 헤맴).
   - 온라인: 손님 허용 행동(`net/hotseat.js` GUEST_TYPES)에 `merchantGoto`(그리고 빠져 있던 `warnWar`) 추가.
2. **조회 `E.merchantPlan(st, unitId, to?)`** → `{ok, why?, path:[고을…], legs:[[…]…](턴마다 걷는 길), eta(0 = 이번 턴 도착), turns}`. `to` 없으면 지금 목적지. 지도 경로 선·"N턴" 표시에 쓴다. `E.legal().units[]`의 상인에 `goal`·`eta` 추가.
3. **조회 `E.eventNotice(st, f)`** → `{id, mode:"dialog"|"band", choice, mine}` 또는 null. 이번 라운드 사건을 그 좌석에 어떻게 알릴지: 내가 고를 선택지가 있으면 대화상자, 아니면 띠 알림(+ 일지, 눌러서 "왜 이런 일이?").
4. **첫 보부상**: 「장터와 보부상」(4번)을 처음 마치면 도읍(자리가 없으면 곁의 내 고을)에 보부상 1명(출발 고을 = 도읍). 이벤트 `unitBuilt{gift:true}`. `RU.MERCHANT_GIFT`.
5. **「장터와 보부상」 비용 ×0.7**(30 → 21, `RU.TECH_DISCOUNT`). `E.techTree`의 cost에 반영.
6. **첫 만남 거리 2**: 내 고을 둘레 2고을(뭍·해협·뱃길) 안에 상대 고을이 있으면 만남(전에는 1 = 국경이 맞닿아야). 부대는 1 그대로(`RU.DIPLO.contactRange / contactUnitRange`).
7. **AI → 사람 초반 통상 제안**: 15턴까지는 우호 1 이상이면 제안, 사람에게 다시 보내는 간격 4턴(평소 8). AI끼리는 그대로(`RU.AI.earlyTurns, tradeFavorHumanEarly, coolHumanEarly`).
8. **배우기 판 시작 상태**(`RU.MODES.tutorial.start`): 「장터와 보부상」 연구됨 · 도읍에 보부상 · 청룡과 이미 만남(평화) · **수비대 약한 고을** `st.weak = {city, hp:3, str:7, f}`(도읍 곁 주인 없는 고을 중 인구가 가장 작은 곳 — 보병 한 번 공격으로 차지). 그 고을에 주인이 생기고 아직 차지해 본 적이 없으면 사람 턴 시작 때 곁의 다른 고을로 옮긴다. 조회 `E.tutorialWeak(st)` → 고을 번호|null. `tutorialStatus[4]`는 시작 때 받은 기술을 빼고 센다.
9. **승리 기준값 다시 맞춤**(상인이 헤매지 않아 무역형 경제가 빨라짐): 표준 문화 4300 → 3900 · 경제 9500 → 11800 · 인공위성 520 → 470 / 빠른 문화 2200 → 2300 · 경제 4700 → 5400 · 인공위성 180 → 185 / 내륙 배율 인공위성 1.1 → 1.22 · 문화 0.62 → 0.68(내륙 값은 전과 거의 같게 573 · 2652 · 11623). 근거 tests/sim_report.md 5장.

## 12. 난이도 (2026-12-07, 최종 검토 "처음 하는 아이는 쉬움에서도 거의 진다")
API·행동 형식은 그대로. 쉬움·보통의 AI 핸디캡을 `rules.js` DIFFICULTY에 모음(AI 좌석에만). 쉬움: AI 산출 ×0.7, AI는 두 턴에 한 번만 개척(최대 1번), AI 문화 개척·중립 고을 공격 없음, AI가 먼저 전쟁을 걸지 않음. 사람 좌석이 있는 판에서는 AI의 문화·경제·인공위성 기준이 쉬움 ×1.3, 보통 ×1.08(정복 고을 비율 ×1.15 / ×1.04) — `E.victoryProgress(st, f)`의 need 값이 세력마다 다를 수 있으니 승리 현황에서 다른 세력 막대는 그 세력의 need로 그릴 것. 새 거절 사유 `aiNoCultureSettle`(AI 전용, 사람에게는 안 나옴). 설정 화면 난이도 설명 예: 쉬움 "AI가 천천히 넓히고 먼저 싸움을 걸지 않아요", 보통 "AI가 사람과 같은 규칙으로 해요".
- **어려움(D3 2026-12-07)**: AI 산출 ×1.15(과학 ×1.02) 그대로, AI 개척·오늘의 탐구 퀴즈 정답 확률 80% → **75%**(기술 부스트 퀴즈 65% 그대로). 사람 좌석이 있는 판에서는 AI의 문화·경제·인공위성 기준 **×1.4**, 정복 고을 비율 **×1.08**(새로 넣음 — 전에는 ×1). 쉬움보다 배율은 크지만 AI 산출이 ×1.15라 AI가 기준에 닿는 턴은 어려움이 가장 빠르다(빠른 판 평균 23턴). API·화면 영향 없음 — 다른 세력 승리 현황 막대는 위처럼 그 세력의 need로. 근거 `tests/sim_report.md` 6.4절.

---

## 13. 07 UX 개편 API (확정 — D1 2026-12-07, 수치 D2 2026-12-07: 특산물 세트 문화 0 · 수업 판 기준값·점수식. 근거 `tests/sim_report.md` 6장)

파일 `engine/ux.js`(`K.define("eng.ux")`)는 **조회만**. 새 행동은 `apply.js`, 기록은 `state.js`(hist)·`trade.js`(특산물 도감)·`victory.js`(수업 목표)·`tech.js`(연구 예약) — ux.js 없이도 행동·기록은 그대로 돈다. 정면 묶음 `E`에 붙음. 07_ux_plan 4.10이 계약이다.
- **조회는 상태를 바꾸지 않고 난수를 쓰지 않는다**(같은 상태 → 같은 답, `E.hash` 그대로 — buildPreview는 시설·유산을 잠깐 넣었다 `finally`로 되돌림, 시험됨).
- 새 상태 필드는 모두 직렬화·해시에 들어간다. 옛 저장(SAVE v1, 새 필드 없음)은 그대로 열리고, 진행하면서 필드가 생긴다(`SAVE_VERSION` 1 유지, 시험됨).
- 시험: `tests/unit_ux.js`(124개). node 환경(`tests/harness.js`, `net_sim.js`)은 `ux`를 `apply` 앞에 싣는다.

### 13.1 `E.nextActions(st, f, {skip:[unitId]})` — 다음 행동 인장(4.2.2)
```js
{ must: [ {kind, n, items:[…]} ],   // 순서 = 인장 우선순위. 비었으면 "다음 계절로"
  soft: [ {kind, n, items:[…]} ],   // 턴을 막지 않는 선택 일
  end:  {turn, season:"spring"|"summer"|"autumn"|"winter", left: limits.turns − turn, limit: limits.turns, endAt: 마무리 턴|null} }
```
| 순서 | must kind | 조건 | items(글 W22 sub 자리표시자에 맞춤) |
|---:|---|---|---|
| 1 | `choice` | `st.pendingChoice[f]`. **사건 선택 단계(phase "choice")면 must = [choice]만, soft = []** | `[{event:"ev_…"}]` |
| 2 | `proposal` | 내게 온 제안 | `[{pid, from, deal:"trade"|"ally"|"truce"|"swap"}]` (n = 건수) |
| 3 | `research` | 연구 없음 & 가능한 기술 있음 | `[{tech, turns}]` = 연구 예약 길의 다음 기술, 없으면 추천 1위 |
| 4 | `queue` | 대기열 빔 | `[{city, kind, id, mk?, level, turns}]` = 공사 추천 1위(추천이 없으면 `[{city: 도읍}]`) |
| 5 | `merchant` | 내 상인 중 `goal == null` & `mv > 0` & `!hold` & skip 아님 & **열 수 있는 무역로가 있음** | `[{unit, city, to, gold}]` (to·gold = 그 상인의 추천 목적지) |
| 6 | `unit` | **전쟁 중일 때만**: 전투 부대 `mv>0` & 안 움직임 & `!hold` & skip 아님 & (전쟁 상대 고을 공격 가능 또는 전쟁 상대 고을·부대와 맞닿음) | `[{unit, city, near: 상대 세력}]` |

soft kind: `settle`(n = 남은 개척 — 비용을 낼 수 있고 후보가 있을 때만) · `culture`(문화 개척 가능) · `policy`(빈 칸 + 채택 가능) · `daily` · `route`(n = 무역로 한도 − 열린 무역로 − 있는 상인 − 대기열 상인 > 0, 상인 기술이 있을 때만) · `unitPeace`(평화 때 움직일 수 있는 전투 부대, items `[{unit, city}]`).
- 판 끝(phase "over")·탈락 세력: must·soft 빈 배열.
- "이번 계절 대기"는 엔진 상태가 아니다 → UI가 `skip`에 부대 id를 넘긴다. "계속 지키기"는 `u.hold`(13.8).

예(1턴 혼자 판, 현무):
```js
{ must: [ {kind:"research", n:1, items:[{tech:4, turns:3}]}, {kind:"queue", n:1, items:[{city:0, kind:"bld", id:"academy", level:1, turns:3}]} ],
  soft: [ {kind:"settle", n:2, items:[]}, {kind:"daily", n:1, items:[]}, {kind:"unitPeace", n:2, items:[{unit:1, city:0}, {unit:2, city:0}]} ],
  end: {turn:1, season:"spring", left:17, limit:18, endAt:null} }
```

### 13.2 `E.buildPreview(st, f, item, at?)` — 공사 결과 줄
`item = {kind:"bld"|"unit"|"wonder"|"project", id, city, mk?}`, `at` = 넣을 대기열 자리(생략 = 맨 뒤, 이미 대기열에 있으면 그 자리).
```js
{ ok, why|null,           // checkItem 결과. 이미 대기열에 있으면 ok:true, why:"queued", queued:true
  cost,                   // 생산 비용
  turns,                  // ⌈(앞 항목 남은 비용 + 이것 남은 비용) ÷ 지금 생산⌉ — 내 다음 턴 시작부터 센 완공 턴(1 = 다음 내 턴). 생산 0이면 null
  pos, queued,            // 대기열 자리, 이미 있나
  delta: {food, prod, gold, cult, sci, happy},   // 시설·유산: 가상으로 넣은 그 고을 cityYield 차이 + 세력 민심 차이
  extra: {routeCap?:+1, defense?:{def, hp}, unit?:{atk, def, mv}, route?:{to, gold}(상인: 그 고을 추천 목적지), festival?:{cult, happy, turns}},
  buy }                   // 바로 사기 엽전(유산·인공위성·박람회 null)
```
- 시험: 산출 차는 실제로 사서 지은 뒤 차와 120건 모두 같음, 완공 턴은 그 사이 생산이 같았던 경우 모두 실제와 같음(계절·사건으로 생산이 바뀌면 ±1).
- 예: `E.buildPreview(st, 0, {kind:"bld", id:"academy", city:0})` → `{ok:true, why:null, cost:9, turns:3, pos:0, queued:false, delta:{food:0,prod:0,gold:0,cult:0,sci:1,happy:0}, extra:{}, buy:18}`

### 13.3 `E.incomeGroups(st, f)` — 자원 툴팁 3줄
```js
{ food: {total, plus:[{g, v}], minus:[{g, v}]}, prod, gold, cult, sci,
  happy: {total, plus:[{g:"happy", v, src}], minus:[…]} }   // 민심은 근거 글(src) 그대로
```
- `total` = 상단 `+N` = `E.income(st,f).net[k]`(식량·엽전은 유지비를 뺀 순수입). `plus`는 큰 순 3개 + 나머지 합 `{g:"etc"}`, `minus`도 같음. **Σplus + Σminus = total**(시험 200건 이상).
- g 코드 → 글 W27 `income.g`: `city` · `bld` · `route` · `goods`(독점 포함) · `policy` · `wonder` · `season` · `event` · `bonus`(도읍 최소치·출발 보정·세력 특성·난이도) · `upkeep` · `army` · `happy` · `floor`. 그 밖에 `etc` → W27 `income.other` "기타 {v}", **`tech`(기술 효과: 다목적댐·컨테이너 항만·반도체 기술·연구개발특구·한류)·`deal`(거래 엽전/턴)은 W27에 아직 없음 — 글 담당에 "기술"·"거래" 추가 요청**(없으면 UI가 기본 말로).

### 13.4 `E.suggest(st, f, kind, n=2)` — 추천 줄
- 점수: 중립 가중치(AI 성격 가중치 모두 1.0, 자원 가치 `RU.AI.resValue`) + 수업 목표 가산. AI 행동은 안 바뀜. 결정적(시험됨). 지금 할 수 있는 것만 나온다.
- `"tech"` → `[{id, turns, plan?:true, why}]` — plan = 연구 예약 길(점수 ×3, 맨 위)
- `"build"` → `[{kind:"bld", id, city, level, turns, why}]` + 무역로 자리가 남고 상인이 모자라면 `{kind:"unit", id:"merchant", mk, city(출발), turns, why}`. 지금 얻는 것이 거의 없는 것(평화 때 병영·성곽)은 빠짐
- `"policy"` → `[{id, why}]` — 빈 정책 칸이 없으면 `[]`
- why = `[{code, n?, city?, p?}]`, **code = 글 W27 why 키**:

| code | 붙는 곳 | n·city·p |
|---|---|---|
| `goal` | 수업 목표에 도움(기술·시설·정책·상인) | — |
| `settleUp` | 역참(2)·경부고속도로(13), 개척 후보가 있을 때 | — |
| `plainN` | 농경과 관개(1) / 논 | n = 평야 40% 넘는 내 고을 수(기술은 논 없는 곳만), 시설은 + city·p(그 고을 평야 %) |
| `mountainN` | 광업(9) / 광산 | n = 산 40% 넘는(또는 광산 있는) 내 고을 수, 시설은 + city·p |
| `coastN` | 조운(6) / 포구 / 갯벌 보전 | n = 내 바닷가 고을 수, 시설은 + city |
| `capFull` | 객주와 상회(12) / 장터·포구(한도 +1) — 무역로 한도가 꽉 찼을 때 | n = 한도(W27 "{n}/{n}") |
| `defense` | 전쟁 중 성곽 축조(5) / 적과 맞닿은 고을의 성곽 / 군제 개혁 | n = 전쟁 상대와 맞닿은 내 고을 수 |
| `happyLow` | 민심 낮을 때 축제마당(민심 < 1)·향약(민심 < 2) | — |
| `soon` | 기술은 늘, 공사는 3턴 이하 | n = 턴 |
| `boost` | 아직 퀴즈로 당겨 보지 않은 기술 | — |

### 13.5 `E.lessonGoal(st, f, id?)` — 수업 초점 목표(G3, 글 W24)
id = `"exchange"` | `"terrain"` | `"industry"`. 생략하면 `st.lessonGoal`, 없거나 모르는 id면 `null`.
```js
{ id:"exchange", steps:[{code:"goods2", have:0, need:2, done:false}, {code:"region_route", have:0, need:1, done:false}], done:false, turn?:7 }
```
| id | step code(W24) | have 세는 법 |
|---|---|---|
| exchange | `goods2` need 2 | 내 무역로가 열 때 새로 들여온 특산물(`route.goods`)의 서로 다른 종류 |
| | `region_route` need 1 | 출발·도착 권역(13.6)이 다른 내 무역로 수 |
| terrain | `land3` need 3 | 평야 40% · 산 40% · 바닷가 고을을 각각 하나라도 가졌나(0~3) |
| | `terrain_fac` need 2 | 내 고을의 논·광산·포구 수 |
| industry | `transport_tech` need 2 | 교통 기술 **[2,6,8,11,13,17,20,21]** 중 연구한 수 |
| | `industry_route` need 2 | (광산 또는 공업 단지 1곳 ? 1 : 0) + (거리 6 이상 무역로 ? 1 : 0) |
- `have`는 `need`에서 멈춤. **처음 이루면 `F.lgoal = {id, turn}`이 남아 뒤에 무역로가 끊겨도 done·turn 그대로**(사람 좌석만 기록, 이벤트 `lessonGoalDone {f, id}` + 일지). 규칙 수치는 `RU.LESSON_GOALS`.
- 판에 목표 넣기: `E.newGame({…, lessonGoal:"exchange"})` → `st.lessonGoal`. 혼자·핫시트 세션은 `net.local.create(mode, {…, lessonGoal})`, 온라인 방은 `ses.configure({lessonGoal})`(호스트, 시작 전 — presence cfg에도 실림, null·""이면 없음).

### 13.6 `E.codex(st, f)` — 특산물 도감(G5, 글 W26)
```js
{ regions:[{id:"capital", name:"수도권", goods:[{g:"rice", have:true, first?:[turn, how, from, to]}], have:1, need:3, done:false, turn?:9}, …6개],
  total:{have, all:45}, cult: RU.GOODS_SET.cult }
```
- 권역 id `capital gangwon chungcheong honam yeongnam jeju`(순서 고정) = 산지 고을 시·도 코드(수도권 11·23·31 / 강원 32 / 충청 25·29·33·34 / 호남 24·35·36 / 영남 21·22·26·37·38 / 제주 39). 한 특산물이 여러 권역에 든다. **need: 제주 2(녹차·감귤뿐), 나머지 3.** `E.regionOfCity(c)`, `E.regionGoods(rid)`.
- **[바뀜 2026-12-08 사용자 결정 (다)] 세트에는 그 권역 고을에서 얻은 특산물만 센다.** 권역 목록(후보)은 그대로 "그 권역에 산지가 있는 특산물"이지만, rid 세트에 g가 들려면 지금 g를 rid 권역 고을에서 대고 있어야 한다: 우리 고을(rid 안, g 산지) / 우리 무역로 도착 고을(rid 안) / 사용권(준 세력이 g를 대는 고을 — 그 세력 고을 또는 그 세력 무역로 도착 — 이 rid 안). 경기 여주시 무역로 하나(쌀·고구마·도자기)는 수도권에만 세고 호남·충청에는 안 센다. `TR.supplyOf(st,f)` → `{g:[{k:own|route|deal, c, from?, id?}]}`, `TR.regionSupply(st,f,rid)` → `{g: 출처 고을}`(조회 전용). 기록 `F.greg = {rid: {g: [turn, how, from, to, src]}}`(그 권역 고을에서 처음 얻은 순간, src = 권역 안 출처 고을, how는 gfirst와 같은 말). 이벤트 `goodsSet`에 `src:[고을…]`(goods와 같은 순서) 추가. `E.codex` goods 항목에 `inRegion`(지금 이 권역 고을에서 얻는 중)·`src`·`got`(= F.greg 기록) 추가, 권역 `have` = inRegion 수. **옛 저장(F.greg 없음)**: 다음 특산물 행동 때 `TR.migrateRegions`가 F.gfirst로 되살림(to 고을이 g 산지면 그 고을 권역, 모르면(거래 등) g 산지 권역 중 우리 고을이 있는 권역으로 추정) → 되살린 기록으로 need종이 안 되는 옛 도장(gsets)은 지움(다시 모으면 찍힘, cult 0이라 수치 영향 없음). 그 전에 `E.codex`는 같은 방법으로 읽기만 함. AI 행동·균형 영향 없음(AI는 gsets·greg를 안 읽음), 해시에는 greg가 들어감(결정적, 시험됨).
- (옛 설명) 세트: 한 권역 목록에서 need종을 "가진 것"(`goodsOf`: 내 고을·무역로·사용권)으로 만들면 **문화 +`RU.GOODS_SET.cult` 한 번**(창고·누적 문화 모두, 권역마다 1번, AI도 같음). `F.gsets{region: turn}` — 한 번 채우면 특산물을 잃어도 그대로(`done` 유지). **cult = 0(D2 확정) — 세트는 도감 도장·쪽지·일지만(학습용 수집 보상, 게임 수치 영향 0).** 표준 50판(개편 전 22/30/30/18%) 대비 +3 → 24/34/34/8(주작 −10%p), +2 → 16/38/32/14(청룡 +8), +1은 표준 시드 1~50은 통과했지만 빠른 30판 27/37/13/23 → 30/33/30/7(백호 +17·주작 −16) → 총괄 기준대로 0. 그래도 `F.gsets`·이벤트 `goodsSet{…, cult:0}`·`E.codex().cult`(= 0)는 그대로 나온다 — **UI는 cult가 0이면 "→ 문화 +N" 글을 빼고 도장만**(ui/codex.js는 지금 `s.cult || 5`라 0을 5로 보여 줌 → C2 수정 필요, 글 W26 `ui.head`·`ui.rule`에 문화 없는 문장 필요).
- `first` = `F.gfirst[g]` = `[turn, how, from, to]`, how: `"start"`(판 시작 도읍) · `"settle"`(개척·문화 개척·새 도시) · `"capture"`(점령) · `"route"`(무역로, from = 출발 고을, to = 도착) · `"deal"`(거래 사용권, from = 준 세력 도읍, to = 내 도읍). from·to는 고을 번호(settle·capture는 from = 곁의 내 고을). **W26 `ui.how`에는 settle·route·deal만 있음 — start("처음부터")·capture("차지") 추가 요청.**
- 기록 시점: 특산물이 늘 수 있는 행동(고을 얻음·점령·무역로·거래·턴 시작) 뒤 apply가 `trade.trackGoods`를 부름. 이벤트 `goodFirst {f, g, how, from, to}`(쪽지 "새 특산물: 철강(당진시에서 무역로로)"), `goodsSet {f, region, goods[], cult}`(+ 일지 t:"goodsSet").

### 13.7 `E.eventArea(st, id)` (P2)
사건 카드 id → 그 사건 효과 술어(`events.js` PRED, 선택지 효과·영향 세력 술어 AFFECT·`AREA` 포함)에 맞는 고을 번호(오름차순). 논이 있는 고을은 가뭄 면제라 뺌. 태풍 = 남해안·제주 고을. 새 도시(ev_new_town) = 이번 사건으로 얻은 고을(일지). 고을 효과가 없는 사건(황사·폭염: 엽전/민심만) → `[]`.

### 13.8 새 행동
| type | 필드 | 하는 일 | 이벤트 | 실패 why |
|---|---|---|---|---|
| `unitHold` | `unit, hold:bool` | `u.hold = 1`(false면 필드 삭제) — nextActions·순환에서 빠짐. **저절로 풂**: 그 세력 턴 시작에 그 고을·이웃 고을(뭍·해협·뱃길)에 전쟁 상대 전투 부대가 있으면 / 선전포고로 그 세력이 새로 전쟁에 들어가면(양쪽·동맹 참전 포함, 그 행동 안에서) / 손으로 `move`·`attack`·`merchantGoto` | `{type:"unitHold", f, unit, hold}` / 풀림 `{type:"unitWoke", f, unit, ut, city, why:"enemy"|"war"}` | `notYourUnit` |
| `researchGoal` | `tech` | 목표까지 안 배운 선행 길(시대·번호 순, 목표 포함)을 `F.rplan`에. 연구가 비었으면 길에서 지금 가능한 첫 기술을 바로 고름. **기술을 마칠 때마다 다음 계획 기술 자동**(연구가 비었을 때, 시대가 모자라면 기다림). 손 `research`로 예약에서 벗어나면 지움 — 예약 안의 기술을 고르거나 예약에 지금 가능한 기술이 없을 때(시대 채우기)는 유지 | `{type:"researchPlan", f, tech, plan[]}`(지울 때 tech:null, plan:[]) + 고르면 `{type:"researchSet", f, tech, auto:true}` | `noTech` `done` |
| `endAt` | `turn` | **차례와 상관없는 메타 행동(seat처럼 HOST 표)**. `st.turn ≤ turn ≤ 원래 턴 수`면 `st.limits.turns = turn`, `st.endAt = {turn, orig, by:f, at}`. `turn = 원래 턴 수`면 마무리 취소(`st.endAt` 지움). 그 라운드가 끝나면 점수 결산(roundEnd 규칙 그대로) | `{type:"endSet", f, turn, cancel}`(일지에도) | `badTurn` `badSeat` `gameOver` |
- 온라인: `unitHold`·`researchGoal`은 손님도(`net/hotseat.js` GUEST_TYPES), **`endAt`은 호스트만**(GUEST_TYPES에 없음 → 손님이 보내면 cleanAction이 버림). 호스트는 자기 차례가 아니어도 `ses.send({type:"endAt", turn})`. 혼자·핫시트 세션(`net.local`)은 AI 차례 중에도 받고 by = 지금 기기의 사람 좌석.

### 13.9 새 상태 필드·모드
| 필드 | 모양 | 언제 |
|---|---|---|
| `st.hist` | `{t:[턴…], own:["0-12…"(167자: 세력 번호 0~3 또는 "-")…]}` 최대 4장 | 새 판(1턴) · 라운드 마감이 ⌈T/3⌉·⌈2T/3⌉ 이상이 된 첫 때 · 판 끝(같은 턴이면 덮어씀). T = `limits.turns`(endAt으로 바뀌면 남은 장은 새 T로). 18턴 판 = [1, 6, 12, 18], 즉시 승리면 마지막 장 = 끝난 턴. `K.require("eng.state").ownString(st)` |
| `st.lessonGoal` | `"exchange"|"terrain"|"industry"` | newGame 옵션일 때만 |
| `st.endAt` | `{turn, orig, by, at}` | endAt 행동 |
| `u.hold` | `1` | unitHold |
| `F.rplan` | `[기술…]` | researchGoal |
| `F.gfirst` / `F.gsets` | 13.6 | 새 판부터 |
| `F.lgoal` | `{id, turn}` | 수업 목표 처음 달성(사람 좌석) |
- **모드 `lesson`**(30분 수업 판): `RU.MODES.lesson = {turns:18, costMul:0.45, settlePerTurn:2, victory:"lesson", defaultDiff:"easy", aiShow:"result"}` — defaultDiff·aiShow는 설정 화면이 읽는 기본값일 뿐(난이도는 newGame `difficulty`로). 승리 현황은 `E.victoryProgress()`의 need 값으로만.
  - 승리 기준 `RU.VICTORY.lesson`(D2 확정): **문화 1750·유산 2 / 경제 누적 3900·무역로 6·독점 2·박람회 160 / 정복 36%(61곳) 또는 첫 도읍 2 / 인공위성 120**. 18턴 안에는 기술이 한 턴에 하나만 끝나 과학 승리(기술 24 + 인공위성)는 사실상 안 난다.
  - 점수식 `RU.VICTORY.scoreMode.lesson = {city:2, tech:6, wonder:30, cultDiv:20, goldDiv:40, mono:1, quiz:4}`(기본 `VICTORY.score` = 3·4·10·10·20·8·1). `parts` 키는 같고 값만 다름(결과 화면 점수 내역은 그대로 씀). **엔진 연결 한 줄 필요(미적용, D2 보고)**: `victory.js` `score()`의 `var P = RU.VICTORY.score` → `var P = (RU.VICTORY.scoreMode && RU.VICTORY.scoreMode[st.mode]) || RU.VICTORY.score`. 연결 전에는 수업 판도 기본 점수식(시험 도구는 `--score-mode`로 연결 뒤 결과를 미리 잼).
  - 결과(연결 뒤, AI 보통 4좌석 30판 시드 1~30): 현무/청룡/백호/주작 0/37/37/27%, 즉시 승리 50%(경제 9·문화 6), 나머지 18턴 점수. 사람 봇: 초보 쉬움 6/20 승·2위 이상 20/20, 꼼꼼 쉬움 40/40, 꼼꼼 보통 13/40(33%). 기준값에 민감 — 문화 ±50·경제 ±100 표는 sim_report.md 6장.
- `E.todo`는 그대로(하위 호환). 새 UI는 `nextActions`만.

---

## 14. 큰 판 `grand` (2026-12-08 — "수업 관련없이 볼륨 크게 갈 수 있는" 판)
API·행동·이벤트 형식은 그대로. 더해진 것만. 수치 근거 `tests/sim_report.md` 6.5절.
- **모드 `grand`**: `RU.MODES.grand = {turns:90, costMul:1.0, settlePerTurn:1, victory:"grand", techMul:{1:1.5, 2:2.5, 3:3.4, 4:3.8}, noLimitTurns:200, aiShow:"normal"}`.
  공사·부대·개척·정책·문화 개척 비용과 개척 한도는 표준과 같고, **기술 비용만 시대별 `techMul`배**(`tech.js cost()`가 `RU.MODES[st.mode].techMul`을 읽음 — 숫자 또는 시대별 객체, 없으면 1이라 다른 모드는 그대로). `E.techTree`의 cost에 반영되어 UI 변경 없음.
- **승리 기준 `RU.VICTORY.grand`**(14.1의 AI 행동을 넣고 다시 맞춤): 문화 **12750**·유산 3 / 경제 누적 **46500**·무역로 14·독점 4·박람회 800 / 인공위성 생산 **1400** / 정복 첫 도읍 2곳 또는 고을 43.1%(**72곳**). (전: 문화 16000 · 경제 47500 · 인공위성 1350 · 93곳) 점수 결산은 마지막 턴에만(기본 점수식 `VICTORY.score`). 화면은 늘 `E.victoryProgress()`의 need 값으로(내륙 배치는 `presetMul.inland`가 그대로 곱해짐).
- **사람 좌석 판 배율**: 새 표 `RU.DIFFICULTY_MODE = {grand:{normal:{goalMul:0.95, conquestMul:0.95}, hard:{aiGoal:{econGold:1.06}}}}` — `goalMul`·`conquestMul`은 `victory.thresholds()`가 `DIFFICULTY[diff]` 위에 덮어씀(사람이 있는 판의 AI 좌석만, AI끼리 판 영향 없음). 쉬움은 `DIFFICULTY` 그대로. (보통 goalMul 0.9 → 0.95, 2026-12-08 AI 행동 뒤)
  - **`aiGoal`(새, 2026-12-08)**: AI 좌석의 기준 배율로 **사람이 없는 판(AI끼리)에도** 쓰임(사람 판에서는 그 위에 `goalMul`을 곱함). 지금은 큰 판 어려움 경제 ×1.06뿐(어려움 AI끼리 청룡 52~55% → 38% 이하). 다른 모드·난이도는 없음. 화면은 그대로 `E.victoryProgress(st, f)`의 need 값으로(세력마다 다를 수 있음).
- **끝까지(턴 제한 없음)**: `E.newGame({mode:"grand", noLimit:true})` → `st.noLimit = true`, `st.limits.turns = 200`(안전장치 — 그때까지 아무도 즉시 승리를 못 하면 점수 결산. AI끼리 판은 모두 54~73턴(14.1 뒤 63~78턴)에 즉시 승리로 끝남, 승리를 막은 시험 판은 200턴 점수로 끝남). `noLimit`은 `MODES[mode].noLimitTurns`가 있는 모드(grand)에서만 받고, 다른 모드에서는 무시(필드도 안 생김). 새 필드는 이 판에만 생겨 기존 저장·해시 그대로(SAVE v1).
  - UI: 턴 표시는 `st.noLimit && !st.endAt`이면 "턴 12"(분모 없음, `C.turnText()`·글 `W22.sub.end_free`). 교사 [마무리](`endAt`)는 그대로 됨(orig = 200, 취소도 200).
  - 국토 보고서 영토 4컷(`histDue`)은 noLimit 판이면 200이 아니라 `MODES.grand.turns`(90) 기준 ⌈T/3⌉·⌈2T/3⌉ = 30·60턴(마무리를 걸면 그 턴 기준).
- 온라인: 호스트 `N.create("host", {gameMode:"grand", noLimit:true, …})`, `ses.configure({noLimit})`(presence cfg에 `noLimit` 실림), 혼자·핫시트 `net.local.create(mode, {gameMode, noLimit})`. 손님 행동 목록은 바뀌지 않음.
- 시험: `tests/unit_victory.js`(큰 판 비용·기준값·사람 판 배율·noLimit·저장·영토 기록·마무리 19개), `node tests/sim.js --mode grand [--nolimit]`, `node tests/human_sim_pro.js --mode grand [--nolimit]`(두 도구 모두 무한 루프 방지 상한을 판 턴 수에 맞춤).

### 14.1 큰 판 AI 행동 `RU.MODES.grand.ai` (2026-12-08 — "주작이 80판 모두 0%" 대응, 근거 `tests/sim_report.md` 6.6절)
API·행동·이벤트·상태 형식은 그대로(새 상태 필드 없음 — 저장·해시·SAVE v1 그대로). AI가 고르는 행동만 바뀐다. **`ai.js`·`diplomacy.js`는 `RU.MODES[st.mode].ai`가 있을 때만 이 분기를 탄다 → 다른 모드(lesson·quick·standard·tutorial, 내륙·어려움 포함)는 한 판도 바뀌지 않음**(sim 표·행동 수·`net_sim` 출력 글자 그대로 확인).
| 키 | 하는 일 |
|---|---|
| `runaway {ratio, min}` | "크게 앞선 세력" X = 고을 min곳 이상 & 살아 있는 다른 세력 평균의 ratio배 이상. 조회 **`DI.runaway(st)`** → 세력 번호 또는 −1(다른 모드는 늘 −1, 상태·난수 안 씀) |
| `defend {…}` | 전시 체제: 전쟁 상대 힘(`CB.power`)이 내 힘의 ratio배를 넘거나 최근 고을을 잃으면 「성곽 축조」 연구 우선, 전선 고을(전쟁 상대 고을과 맞닿음) 성곽·보병을 대기열에 넣고 **모아 둔 엽전으로 바로 사들임**(`queueAdd` + `buy`, 한 턴 buyMax개, 엽전 reserve는 남김) |
| `coalition {…}` | 견제: X가 아닌 AI는 X가 아닌 통상 상대(5턴 이상)에게 **동맹 제안**(받는 쪽 `evaluate`도 X가 있으면 우호 allyFavor 이상이면 받음 — "공동의 위협"), X와 싸우는 세력이 있으면 군비(엽전으로 기병·포병)를 갖춘 뒤 **예고(`warnWar`) → 참전**. X에게 먹히는 약자(X와 전쟁 중인 세력)는 다른 AI가 노리지 않음 |
| `truce {long}` | 지친 공격자: 두 곳 이상과 싸우거나 전쟁이 long턴 넘게 이어지면, 이기고 있어도 휴전 제안을 받음(`evaluate`의 "winning" 거절을 풂) |
| `deterAlly` | 억지력: 공격형이 원정 상대를 고를 때 상대 동맹의 힘도 더해 봄 |
- UI·사람 좌석 영향: 사람이 X(크게 앞선 세력)가 되면 보통·어려움 AI가 서로 동맹을 맺고 함께 선전포고할 수 있다(언제나 **예고 뒤**, 쉬움은 `firstWar 99`·`spareHuman`이라 그대로 안 함). AI가 사람에게 **동맹 제안**(`deal:"ally"`)을 보내는 일이 늘 수 있다 — 기존 제안 쪽지·대화상자 그대로 쓰면 됨. 새 이벤트·글 없음.
- 시험: `tests/unit_victory.js` 끝 묶음(앞선 세력 판단·공동 방어 동맹·두 전선 휴전·전시 체제·어려움 aiGoal·결정성 14개, unit_victory 45 → 60), `ai.grandRead(st, f, wars, GA)`는 시험용으로 내보냄.

