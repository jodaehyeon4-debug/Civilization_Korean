/* engine/rules.js — 「문명: 한국」 규칙 수치 한 곳 (01_plan 앱2 4장, 균형 조정은 이 파일만 고친다)
 *   var RU = K.require("eng.rules")
 * DOM·three 참조 없음. 값은 모두 평범한 객체(엔진·AI·UI가 읽기만 함).
 * 01_plan과 다르게 정한 값은 "[조정]" 주석에 이유를 적었다(sim_report.md 참고).
 */
K.define("eng.rules", function (K) {
  "use strict";

  var SAVE_VERSION = 1;
  var RES = ["food", "prod", "gold", "cult", "sci"];

  /* ---------- 세력 (4.1) ---------- */
  var FACTIONS = {
    hyeonmu:     { id: "hyeonmu",     dir: "북", home: "11-서울",   persona: "science", leader: "대제학",
                   trait: { labCost: 0.75, wallDef: 1 } },
    cheongryong: { id: "cheongryong", dir: "동", home: "32-강릉시", persona: "trade",   leader: "대행수",
                   trait: { routeCap: 1, seaRouteGold: 1 } },
    baekho:      { id: "baekho",      dir: "서", home: "24-광주",   persona: "war",     leader: "대장군",
                   trait: { unitCost: 0.85, captureGold: 10 } },
    jujak:       { id: "jujak",       dir: "남", home: "21-부산",   persona: "culture", leader: "악사장",
                   trait: { cultMul: 1.15, festivalCost: 0.7 } }
  };
  var FACTION_ORDER = ["hyeonmu", "cheongryong", "baekho", "jujak"];

  var PRESETS = {
    sabang: ["11-서울", "32-강릉시", "24-광주", "21-부산"],
    // [조정] 내륙: 01_plan 청주 → 원주. 청주는 대전 연구단지·세종·반도체 고을과 바로 붙어 과학형이 73%를 이겼다(총괄 결정). 충주·아산도 93·97%라 원주 + VICTORY.presetMul.inland로 맞춤.
    inland: ["32-원주시", "37-안동시", "35-전주시", "38-진주시"]
    // random: 서로 그래프 거리 >= RANDOM_MIN_DIST 인 시 4곳(state.newGame이 시드로 고름)
  };
  var RANDOM_MIN_DIST = 6;

  /* ---------- 판 크기 (4.4) ---------- */
  var MODES = {
    quick:    { turns: 30, costMul: 0.6, settlePerTurn: 2, victory: "quick" },
    standard: { turns: 45, costMul: 1.0, settlePerTurn: 1, victory: "standard" },
    // [07 UX G1 — D1 초안, D2 확정 2026-12-07] 30분 수업 판(18턴). 빠른 판(30턴 = 45분 수업)을 18턴에 줄인 것.
    //   costMul 0.45: 기술·공사·개척이 빠른 판(0.6)보다 싸서 18턴 안에 3~4시대까지 닿음. 개척 한도 2(빠른 판과 같음).
    //   D2: costMul 0.40·0.35도 재 봄 — 기술은 한 턴에 하나만 끝나 18턴 기술 수가 그대로(17~18개)라 과학 승리 길은 안 열리고
    //   다른 값만 조금씩 커져 0.45 유지. 승리 기준·점수식은 VICTORY.lesson·VICTORY.scoreMode.lesson.
    //   승리 기준은 VICTORY.lesson. defaultDiff·aiShow는 설정 화면(C3)이 읽는 기본값일 뿐 엔진 규칙이 아니다(난이도는 newGame 인자로).
    lesson:   { turns: 18, costMul: 0.45, settlePerTurn: 2, victory: "lesson", defaultDiff: "easy", aiShow: "result" },
    tutorial: { turns: 20, costMul: 0.5, settlePerTurn: 2, victory: "tutorial", aiPeaceUntil: 8, scoreOnly: true, seed: 1207, preset: "sabang",
      // [조정 2026-12-07 손맛] 배우기 판 8단계가 15분 안에 끝나게 시작 상태를 바꾼다(03_review_app2 B-1).
      //   전에는 5단계(상인)가 「장터와 보부상」 연구 → 상인 생산 → 여러 턴 걷기, 6단계가 "아직 아무도 못 만남", 7단계가 수비대를
      //   여러 턴 깎기라 e2e도 상태를 넣어야 통과했다. 이제 시작부터:
      //   techs: 「장터와 보부상」 연구됨(3단계에서 장터를 바로 지을 수 있음) · merchant: 도읍에 보부상 1명(5단계)
      //   contact: 이웃 세력 하나와 이미 만남(6단계 통상 조약 — 청룡은 무역형이라 받아 줌)
      //   weakTown: 도읍 곁 주인 없는 고을 하나는 수비대가 약함(체력 3, 강도 7 → 보병 한 번 공격으로 차지, 7단계)
      start: { techs: [4], merchant: "bobusang", contact: ["cheongryong"], weakTown: { hp: 3, str: 7 } } }
  };

  /* ---------- 난이도 (4.16) ---------- */
  var DIFFICULTY = {
    // [조정 2026-12-07 최종 검토] "처음 하는 아이는 쉬움에서도 거의 진다"(사람 모의 봇 human_sim_kid/pro).
    //   아래 값은 AI 좌석에만 쓰인다. goalMul·conquestMul(AI의 승리 기준 배율)은 사람(또는 원격) 좌석이 하나라도 있는 판에만 —
    //   AI끼리 판(sim.js)의 균형은 그대로다.
    //   easy: AI 산출 ×0.7, AI 개척 한도 −1(최소 1, 기술 보너스가 있어도 최대 aiSettleCap, aiSettleEvery턴에 한 번만), AI 문화 개척 없음, AI가 부대로 중립 고을을 치지 않음(aiNeutralAttack), AI 문화·경제·인공위성 기준 ×goalMul, 정복 고을 비율 ×conquestMul,
    //         firstWar 99 = AI가 먼저 전쟁을 걸지 않음(AI끼리도 — 백호가 다른 AI를 먹고 점수 1위로 크던 문제), 공격받으면 응전.
    //         spareHuman = 그래도 사람은 원정 대상에서 뺌(규칙이 바뀌어도 안전하게).
    //   normal: 꼼꼼한 사람이 25~45% 이기게 AI 승리 기준만 조금 올림.
    easy:   { yieldMul: 0.7, quiz: 0.50, firstWar: 99, aiSettle: -1, aiSettleCap: 1, aiSettleEvery: 2, aiCultureSettle: false, aiNeutralAttack: false, goalMul: 1.3, conquestMul: 1.15, spareHuman: true },
    normal: { yieldMul: 1.00, quiz: 0.65, firstWar: 8, goalMul: 1.08, conquestMul: 1.04 },
    // [조정] 어려움: 산출 ×1.15가 과학·생산(인공위성)만 빨리 해 주고 무역로 수·고을 수 조건은 그대로라 과학형이 65%를 이겼다.
    //        과학 배율(sciMul)과 기술 부스트 퀴즈 확률(boostQuiz)은 보통과 같게 둔다.
    // [조정 D3 2026-12-07] 어려움 AI끼리 40판(시드 1~40) 주작(문화형) 53%(20판 55%): 승리 21판이 모두 문화 승리(28~31턴).
    //   산출 ×1.15가 문화(누적 양 + 유산 수)에는 그대로 붙고, 경제(무역로·독점 "개수")·정복(고을 "개수")에는 덜 붙어 문화형이 먼저 닿는다.
    //   주작은 매일 퀴즈 보상을 문화로 받고(맞히면 +3), 개척 퀴즈 할인도 받아 퀴즈 확률이 문화 승리 시점을 바로 당긴다.
    //   quiz 0.80 → 0.75(보통 0.65보다는 여전히 높음): 40판 13/20/30/38%, 시드 41~80 15/35/18/33%.
    //   (재 본 값: quiz 0.70 → 10/28/28/35 · 15/20/25/40, 0.65 → 8/25/33/35; yieldMul 1.10 → 23/20/35/23 · 15/18/30/38, 1.08 → 백호 38%·주작 8%,
    //    1.05 → 주작 5%; sciMul 1.05 → 주작 58%, 1.10 → 43%; firstWar 6 → 바뀜 없음.) 산출 배율은 판 흐름을 크게 흔들어 퀴즈 확률만 바꿈.
    //   goalMul·conquestMul은 사람 좌석이 있는 판에만(AI끼리 판 영향 없음): 꼼꼼 봇(human_sim_pro --diffs hard, 빠른 판)이 0/20 →
    //   9/40(23%, 목표 10~30%). AI 산출 ×1.15가 20턴 무렵 누적 엽전·문화로 크게 쌓여 AI가 20~21턴에 이겨 사람(과학)이 24턴 인공위성에 못 닿았다.
    //   goalMul 1.08 → 0/20, 1.18 → 0/20, 1.30 → 1/20, 1.35 → 7/40(18%), 1.40 → 9/40(23%), 1.50 → 8/20(40%). 판 끝 평균 23.2턴(보통 23.5턴).
    //   (쉬움 goalMul 1.3보다 큰 값이지만 쉬움은 산출 ×0.7·개척 제한이 함께라 AI가 기준에 닿는 턴은 어려움이 가장 빠르다.)
    hard:   { yieldMul: 1.15, sciMul: 1.02, quiz: 0.75, boostQuiz: 0.65, firstWar: 8, flank: true, goalMul: 1.4, conquestMul: 1.08 }
  };

  /* ---------- 출발 (4.1 도읍 공정성 + D7 배치 보정) ----------
   * capMin: 도읍 최소 보장(각 항목 max(실제, 최소)).
   * balance: 도읍 둘레 가치 RV = Σ(거리 d ≤ radius 고을 산출합)/(1+d) (도읍 자신은 최소 보장 후).
   *   부족분 def = 1 − RV/최대RV (0~1). 도읍 보너스 산출 = round(def × capBonus) 점을 bonusOrder 순서로 1씩 나눠 줌,
   *   출발 엽전 += round(def × gold), 출발 식량 += round(def × food).
   *   근거(derive_yields.py 보고): 사방 배치 RV 서울 160.5 / 광주 82.5 / 부산 77.2 / 강릉 74.5 → 최대/최소 2.15배.
   *   서울은 거리 2 안 고을이 30곳(강릉 15, 부산 11)이라 개척 후보가 많고 산출도 높다.
   * [조정] 01_plan에 없던 규칙. 50판 시뮬레이션에서 세력별 승률이 40%를 넘지 않게 맞춘 값(sim_report.md).
   */
  var START = {
    capMin: { food: 3, prod: 3, gold: 3, cult: 2, sci: 2 },
    radius: 2,
    // [조정] 둘레 가치에서 과학은 ×rvWeight.sci(고을 기본 과학이 평균 0.4로 귀함). 내륙 배치 청주(대전·세종 곁) 과학 쏠림을 줄이려고
    //        넣음. 내륙은 이것만으로 안 돼서 배치 변경(청주 → 원주) + VICTORY.presetMul로 맞춤. 표준·사방은 이 값으로 맞춤.
    rvWeight: { food: 1, prod: 1, gold: 1, cult: 1, sci: 3 },
    balance: { capBonus: 6, gold: 40, food: 10, bonusOrder: ["prod", "gold", "food", "sci", "cult"] },
    res: { food: 10, gold: 25, cult: 0 },
    units: ["inf", "inf"]
  };

  /* ---------- 민심 (4.2) ---------- */
  var HAPPY = {
    base: 3, perCities: 4,         // 고을 perCities개마다 −1
    luxury: 2, warWeary: 1,        // 전쟁 상대 하나마다 −1 (6턴 넘게 이어지면)
    warWearyAfter: 6,
    lowMulPer: 0.08, lowMulMin: 0.6,  // 0 미만: 산출 × max(min, 1 + per×민심)
    goldenAt: 6, goldenMul: 0.10      // 6 이상 태평성대: 엽전·문화 +10%
  };

  /* ---------- 경제 ---------- */
  var ECON = {
    // [조정] 개척 엽전 = (base + per×고을 수) × (1 + 고을 수/settleGrowDiv). 01_plan은 (6 + 2n)뿐이었는데
    //        고을 산출이 처음부터 그대로 나와 20턴 만에 지도가 다 찼다(시뮬레이션). 넓어질수록 비싸지게.
    settleFood: 10, settleGoldBase: 6, settleGoldPer: 2, settleGrowDiv: 10, settleQuizDiscount: 0.5,
    // [조정] 문화 개척 = base + per×횟수 + perCity×고을 수 (01_plan 20 + 5×횟수)
    cultureSettleBase: 20, cultureSettlePer: 10, cultureSettlePerCity: 2,
    buyGoldPerProd: 2, queueMax: 4,
    foodCapBase: 60, foodCapPer: 6,     // 식량 창고 상한 = base + per×고을 수 (넘치면 버림)
    unitFood: 1,
    unitCapBase: 3, unitCapPerCities: 4, unitFreeGold: 3, unitGoldUpkeep: 1,
    dailyQuizReward: 3,
    capitalCaptureGold: 30,
    goldenCommonPer: 1, commonMax: 8,    // 일반 특산물 종류 × 1 엽전 (최대 8)
    luxCult: 1
  };

  /* ---------- 시설 (4.7) — id는 IDS_NOTE ---------- */
  var HEAVY = ["중화학", "철강", "조선", "자동차", "석유화학"];
  var INDUSTRY_TAGS = HEAVY.concat(["기계", "섬유", "전자·반도체", "바이오", "항공우주"]);
  var FAC = {
    market:        { cost: [20], tech: [4], minPop: 2, yields: [{ gold: 2 }], cap: 1 },
    paddy:         { cost: [20], tech: [1], minPlain: 0.4, yields: [{ food: 2 }] },
    orchard:       { cost: [20], tech: [0], goodsCat: ["농산", "과일"], yields: [{ food: 1, gold: 1 }], routeBonus: 1 },
    port:          { cost: [25, 40], tech: [6, 7], coast: true, yields: [{ gold: 1 }, { gold: 3 }], cap: 1, levelName: ["포구", "무역항"] },
    mine:          { cost: [25], tech: [0], minMount: 0.4, goodsCat: ["광물·임산"], yields: [{ prod: 3 }] },
    factory:       { cost: [40], tech: [15], industryOrPop: 4, yields: [{ prod: 4 }], goodsBonus: 2 },
    academy:       { cost: [20, 35, 60], tech: [0, 10, 18], yields: [{ sci: 1 }, { sci: 2 }, { sci: 4 }], researchTagBonus: 2,
                     levelName: ["서원", "학교", "연구소"] },
    festival_hall: { cost: [25], tech: [0], needFestival: true, yields: [{ cult: 2 }], happy: 1 },
    barracks:      { cost: [20], tech: [0], yields: [{}] },
    wall:          { cost: [25], tech: [5], slot: "wall", yields: [{}], def: 3, garrisonHp: 5 }
  };
  var FAC_ORDER = ["market", "paddy", "orchard", "port", "mine", "factory", "academy", "festival_hall", "barracks", "wall"];
  var CITY_SLOTS = 2;

  /* ---------- 부대 (4.11) ---------- */
  var UNITS = {
    inf:      { atk: 10, def: 10, mv: 1, cost: 20, tech: 0, melee: true, capture: true, land: true },
    cav:      { atk: 13, def: 9,  mv: 2, cost: 30, tech: 2, melee: true, capture: true, land: true, mountainStop: true, noMountainDef: true },
    art:      { atk: 11, def: 7,  mv: 1, cost: 28, tech: 0, ranged: true, land: true },
    navy:     { atk: 12, def: 12, mv: 3, cost: 35, tech: 6, melee: true, naval: true },
    merchant: { atk: 0,  def: 0,  mv: 2, cost: 25, tech: 4, civilian: true }
  };
  var COMBAT = {
    maxHp: 10, eraBonus: 3,
    terrDef: { m: 3, h: 2, p: 0 }, wall: 3, capital: 2, fortify: 1,
    flankPer: 1, flankMax: 3, river: 2, amphib: 3, steel: 2, artTech: 2,
    k: 0.35, base: 3, rMin: -1, rMax: 1,
    garrisonBase: 8, garrisonHp: 5, garrisonCapitalHp: 5,
    // [조정] 중립 수비대 HP 4+인구 → 6+인구, 강도 6+인구+지형 → 8+인구+지형+3×(세계 시대−1). 부대로 중립 고을을 너무 쉽게 먹었다.
    neutralHpBase: 6, neutralStrBase: 8, neutralEra: 3, garrisonRegen: 2,
    healIdle: 2, healOwn: 3, captureHp: 3,
    stackMax: 2
  };

  /* ---------- 상인 3단계 (4.8) — id는 IDS_NOTE ---------- */
  var MERCHANTS = {
    bobusang:            { tier: 1, tech: 4,  prod: 25, gold: 50, maxDist: 6,  graph: "land" },
    gaekju:              { tier: 2, tech: 12, prod: 30, gold: 60, maxDist: 10, graph: "landsea", hubBonus: 1 },
    gaehangjang_sangdan: { tier: 3, tech: 7,  prod: 35, gold: 70, maxDist: 99, graph: "port", foreignPort: true }
  };
  var MERCHANT_ORDER = ["bobusang", "gaekju", "gaehangjang_sangdan"];
  /* [조정 2026-12-07 손맛] 초반에 무역이 보이게(03_review_app2 B-3: e2e 12턴에 무역로 1개).
   *   성실한 사람 봇(tests/early.js, 표준·사방 20판): 고치기 전 첫 무역로 평균 8.9턴(10턴에 1개뿐) — 상인이 매 턴 목적지를 바꿔
   *   헤매고(인천→시흥→화성→광주→평택→청주…), 첫 상인은 연구 뒤에도 생산 25를 기다려야 했다.
   *   - merchantGift: 「장터와 보부상」을 처음 마치면 도읍(자리가 없으면 곁의 내 고을)에 보부상 1명이 찾아온다(이 기술의 보상이 바로 보이게).
   *   - techDiscount: 「장터와 보부상」 비용 ×0.7(30 → 21). 무역의 문을 여는 기술이라 첫 연구로 고르기 쉽게.
   *   - 상인 자동 걷기(merchantGoto): 목적지를 정하면 매 턴 저절로 걷고, 닿으면 무역로를 연다(AI도 같은 규칙). */
  var MERCHANT_GIFT = { tech: 4, mk: "bobusang" };
  var TECH_DISCOUNT = { 4: 0.7 };

  /* ---------- 무역로 가치식 (4.8) ---------- */
  var TRADE = {
    base: 2, perNewGood: 2, distDiv: 2, distMax: 3, bothPorts: 2, foreignDest: 3, treaty: 1,
    techLand13: 1, techSea17: 2, techAll20: 1,
    domesticFood: 1, domesticProd: 1, foreignDestGold: 2, techSpreadSci: 2,
    capBase: 1, rail8Dist: 3,
    monopolyShare: 0.6, monopolyGold: 3, monopolyInGold: 1, monopolySingleRoutes: 2,
    licenseTurns: 10, gptTurns: 10
  };

  /* ---------- 전략 특산물 효과 (4.8) ---------- */
  var STRATEGIC = {
    timber: "수군 생산 정상 비용(없으면 +50%)",
    coal: "광산 +1(광업 후), 2시대부터 생산 +5%",
    limestone: "성곽·고속도로·다목적댐 비용 −30%",
    steel: "3시대부터 육군 정상 비용(없으면 +50%)",
    ship: "3시대부터 수군 정상 비용, 해상 무역로 +1",
    petro: "3시대부터 기병 정상 비용",
    car: "육로 무역로 +1 엽전",
    machine: "공업 단지 생산 +1",
    semi: "연구소 과학 +2, 인공위성 발사 필수",
    display: "연구소 과학 +1, 학교 비용 −20%",
    bio: "민심 +2",
    aero: "인공위성 발사 비용 −30%"
  };
  var MISSING_STRATEGIC_MUL = 1.5;

  /* ---------- 기술 24 (4.9) — 번호 = W13 키 ---------- */
  // [조정] 01_plan 15/35/60/90 → 2배 안팎. 고을이 많아 과학이 빨리 쌓여 30턴 안에 24개가 다 끝났다.
  var TECH_COST = [0, 30, 75, 150, 260];
  var TECHS = {
    1:  { era: 1, pre: [],      domain: "land" },
    2:  { era: 1, pre: [],      domain: "trans" },
    3:  { era: 1, pre: [],      domain: "loc" },
    4:  { era: 1, pre: [],      domain: "ind" },
    5:  { era: 1, pre: [],      domain: "land" },
    6:  { era: 1, pre: [],      domain: "land" },
    7:  { era: 2, pre: [6],     domain: "trans" },
    8:  { era: 2, pre: [2],     domain: "trans" },
    9:  { era: 2, pre: [5],     domain: "ind" },
    10: { era: 2, pre: [3],     domain: "pop" },
    11: { era: 2, pre: [6],     domain: "loc" },
    12: { era: 2, pre: [4],     domain: "ind" },
    13: { era: 3, pre: [8],     domain: "trans" },
    14: { era: 3, pre: [9],     domain: "ind" },
    15: { era: 3, pre: [9, 7],  domain: "ind" },
    16: { era: 3, pre: [1],     domain: "climate" },
    17: { era: 3, pre: [7],     domain: "trans" },
    18: { era: 3, pre: [10],    domain: "pop" },
    19: { era: 4, pre: [15, 18], domain: "ind" },
    20: { era: 4, pre: [13],    domain: "trans" },
    21: { era: 4, pre: [17],    domain: "trans" },
    22: { era: 4, pre: [18],    domain: "pop" },
    23: { era: 4, pre: [12],    domain: "pop", policies: 2 },
    24: { era: 4, pre: [19, 22], domain: "loc" }
  };
  var ERA_NEED = 4;            // 지금 시대 기술 6개 중 4개 → 다음 시대
  var BOOST = { share: 0.4, retryTurns: 3 };
  // 4.9 "부스트 영역" 글 → concept_quiz domain: 지형(land) 교통(trans) 위치와 영역(loc) 산업(ind) 인구(pop) 기후(climate)

  /* ---------- 정책 10 (4.10) — id는 IDS_NOTE ---------- */
  var POLICY = {
    baseCost: 30, perAdopted: 15, slots: 2, era3Slot: 1, swapMul: 0.5,
    list: {
      hyangyak:         { happy: 2 },
      silhak:           { sciMul: 0.10 },
      market_day:       { marketGold: 1 },
      military_reform:  { unitCost: 0.8 },
      open_port:        { foreignRoute: 2 },
      industrial_park:  { factoryProd: 2 },
      heritage:         { wonderCult: 2 },
      research_support: { labSci: 2 },
      balanced_dev:     { smallCityAll: 1, smallPop: 2 },
      mudflat_care:     { coastHappy: 1, fishFood: 1 }
    },
    order: ["hyangyak", "silhak", "market_day", "military_reform", "open_port", "industrial_park", "heritage",
            "research_support", "balanced_dev", "mudflat_care"]
  };

  /* ---------- 유산 12 (4.10) — keys는 글 W16(정답), 비용·효과는 01_plan 표 ---------- */
  var WONDERS = {
    bulguksa:       { cost: 80, keys: ["37-경주시"], y: { cult: 4 }, happy: 1 },
    janggyeong:     { cost: 70, keys: ["38-합천군"], y: { sci: 2, cult: 2 } },
    jongmyo:        { cost: 70, keys: ["11-서울"], y: { cult: 3 }, policyCost: 0.9 },
    hwaseong:       { cost: 70, keys: ["31-수원시"], y: { cult: 3 }, cityDef: 4 },
    namhansanseong: { cost: 60, keys: ["31-광주시"], y: { cult: 2 }, nearDef: 2 },
    baekje:         { cost: 70, keys: ["34-공주시", "34-부여군", "35-익산시"], y: { cult: 3 }, nearCult: 1 },
    hahoe:          { cost: 60, keys: ["37-안동시"], y: { cult: 3, gold: 2 } },
    dolmen:         { cost: 50, keys: ["35-고창군", "36-화순군", "23-강화군"], y: { cult: 2 }, cultureSettle: 0.8 },
    jeju:           { cost: 70, keys: ["39-제주시"], y: { cult: 3, gold: 3 } },
    getbol:         { cost: 60, keys: ["36-신안군", "36-보성군", "36-순천시", "35-고창군", "34-서천군", "36-여수시", "36-고흥군", "36-무안군", "34-서산시"],
                      y: { cult: 2 }, coastFood: 1 },
    royaltombs:     { cost: 60, keys: ["31-구리시", "31-남양주시", "31-여주시", "31-고양시", "31-파주시", "31-김포시", "31-화성시", "11-서울", "32-영월군"],
                      y: { cult: 2 }, happy: 2 },
    sansa:          { cost: 60, keys: ["38-양산시", "37-영주시", "37-안동시", "33-보은군", "34-공주시", "36-순천시", "36-해남군"], y: { cult: 2, sci: 1 } }
  };
  var WONDER_ORDER = ["bulguksa", "janggyeong", "jongmyo", "hwaseong", "namhansanseong", "baekje", "hahoe", "dolmen",
                      "jeju", "getbol", "royaltombs", "sansa"];

  /* ---------- 프로젝트 ---------- */
  var PROJECTS = {
    festival:  { cost: 30, cult: 6, happy: 2, turns: 3, cooldown: 8 },
    satellite: { cost: 120, tech: 24, needLab: true, needGood: "semi", goheung: 0.6, goheungKey: "36-고흥군", aero: 0.7 },
    expo:      { gold: 250 }
  };

  /* ---------- 외교 (4.12) ---------- */
  var DIPLO = {
    truceTurns: 10, allianceTradeTurns: 5, allianceFavor: 8, breakAlliance: -6,
    favorBase: { war: -2, trade: 3, culture: 2, science: 1 },
    favorRoute: 2, favorRouteMax: 8, favorCommonEnemy: 3, favorBorder: -1, favorBorderMax: -6,
    favorRecentWar: -5, recentWarTurns: 10, favorLeader: -4, leaderGap: 5,
    giftDiv: 10, giftPer: 0.5, giftMax: 4, giftDecay: 10,
    acceptBase: 1.2, acceptDiv: 40,
    value: { gpt: 0.8, lux: 25, luxHave: 5, strat: 30, stratNeed: 45, truceLosing: 40 },
    proposalTtl: 1,
    // [조정 2026-12-07 손맛] 첫 만남 거리: 내 고을(또는 부대) 둘레 contactRange 고을 안에 상대 고을이 있으면 만남.
    //   01_plan "국경 이웃 또는 시야 안 부대"(= 1)였는데 사방 배치는 도읍이 멀어 외교 탁자가 15턴 넘게 "미접촉"으로 남았다
    //   (e2e 12턴에 대부분 미접촉, early.js 10턴에 만난 세력 1곳). 2 = "소문이 닿는 거리"(봉수 시야와 같은 폭).
    contactRange: 2, contactUnitRange: 1
  };

  /* ---------- 계절 (4.13) ---------- */
  var SEASONS = ["spring", "summer", "autumn", "winter"];
  var SEASON = { autumnPlain: 0.5, autumnMul: 1.25, winterMul: 0.85, summerDouble: ["ev_monsoon", "ev_typhoon"] };

  /* ---------- 사건 (4.13) — id·계절·시대는 글 W14. 효과 정의는 events.js ---------- */
  var EVENT = { chance: 0.45 };

  /* ---------- 승리 (4.14) ---------- */
  // [조정] 01_plan 문화 500·경제 900은 고을 10곳 안팎을 가정한 값. 실제로는 세력마다 고을 25~45곳이라
  //        12턴 만에 문화 승리가 났다. 50판 시뮬레이션으로 노리는 성격이 35~45턴에 닿게 다시 잡음(sim_report.md).
  var VICTORY = {
    // [조정 2026-12-07 손맛] 상인 자동 걷기·첫 보부상·만남 거리 2로 상인이 헤매지 않고 바로 닿아 무역형(청룡) 경제가 빨라졌다
    //   (그대로 두면 표준 50판 청룡 84%·현무 0%, 빠른 30판 청룡 73%). 표준: 경제 9500 → 11800, 문화 4300 → 3900, 인공위성 520 → 470.
    //   빠른: 경제 4700 → 5400, 문화 2200 → 2300, 인공위성 180 → 185. 결과는 sim_report.md 5장.
    standard: { culture: 3900, cultureWonders: 3, econGold: 11800, econRoutes: 10, econMono: 3, expo: 400, satellite: 470 },
    quick:    { culture: 2300, cultureWonders: 2, econGold: 5400, econRoutes: 6, econMono: 2, expo: 240, satellite: 185, conquestShare: 0.325 },
    // [07 UX G1 — D2 확정 2026-12-07] 수업 판 18턴. 총괄 목표: AI끼리 30판 즉시 승리 30~60%, 어떤 세력도 40% 넘지 않음(점수 결산 포함).
    //   D1 초안(문화 2000·경제 4000): 즉시 승리 17%(경제 5), 점수 결산은 백호 57%·청룡 43% — 점수식이 고을 수·문화·엽전(큰 나라)만 쳐서.
    //   18턴 안에는 기술이 한 턴에 하나씩만 끝나 기술 24·인공위성(과학 승리)에 닿지 못하고(costMul 0.40·0.35로도 기술 17~18개),
    //   AI 끝 무렵 값이 판마다 비슷해 기준이 마지막 1~2턴에 걸린다 → 기준값에 민감(sim_report.md 6장 표).
    //   문화 1750(유산 2 — 주작이 17~18턴에 닿는 판이 20~27%) · 경제 누적 3900(청룡이 18턴에 닿는 판 30%) + 수업 판 점수식(scoreMode.lesson).
    //   표준 시드 1~30: 0/37/37/27%, 즉시 승리 50%(경제 9·문화 6) / 31~60: 3/40/37/20%, 47% / 61~90: 0/33/40/27%, 33%.
    //   ±50·±100 민감도: 문화 1700 → 0/33/30/37%·57% 통과, 1800 → 청룡 47%; 경제 3800 → 0/37/37/27%·53% 통과, 4000 → 백호 43%.
    lesson:   { culture: 1750, cultureWonders: 2, econGold: 3900, econRoutes: 6, econMono: 2, expo: 160, satellite: 120, conquestShare: 0.36 },
    tutorial: { culture: 99999, cultureWonders: 99, econGold: 99999, econRoutes: 99, econMono: 99, expo: 99999, satellite: 99999 },
    // [조정] 정복: 01_plan "다른 세력 3곳의 첫 도읍 모두" →
    //        "다른 세력 첫 도읍 2곳을 차지" 또는 "전체 고을의 35.7%(60곳) 이상을 다스림" 또는 "혼자 남음".
    //        근거: AI끼리 50판에서 첫 도읍 함락은 3번뿐이었다(수비 측이 엽전으로 매 턴 부대를 사서 막음). 도읍 2곳만으로는
    //        정복 승리가 거의 안 나와, "나라 고을 셋 중 하나 넘게"를 함께 둠. 두 조건 모두 "도읍 두 곳" / "고을 60곳"처럼
    //        한 숫자로 말할 수 있어 초등생이 승리 현황 막대로 따라가기 쉽다. 60곳은 개척만으로는 닿기 어려워(평화형 평균 27~45곳)
    //        싸워서 넓힌 세력의 길로 남는다. 빠른 판은 conquestShare 0.325(55곳).
    // 배치별 기준값 배율(사방 = 1). 내륙은 항구가 없어 무역형이 늦고, 백호가 주작 곁에 없어 흐름이 사방과 달라 따로 맞춤
    //        (인공위성 572, 문화 2666, 경제 9358, 정복 64곳이 되도록). 내륙 30판 최대 37%(sim_report.md 2장).
    // [조정 2026-12-07] 표준 기준값을 바꾸며 내륙 배율도 다시 맞춤: 인공위성 1.1 → 1.22(470×1.22 ≈ 573, 전과 같은 572 안팎),
    //   문화 0.62 → 0.68(3900×0.68 ≈ 2652, 전 2666 안팎). 경제는 0.985 그대로(11800×0.985 ≈ 11623). 내륙 30판 37/27/30/7%.
    presetMul: { inland: { satellite: 1.22, econGold: 0.985, culture: 0.68, conquestShare: 1.073 } },
    conquestCapitals: 2,
    conquestShare: 0.357,  // 또는 전체 고을의 이만큼(167곳 중 60곳) 이상을 다스림 — 개척만으로는 닿기 어려워 싸워서 넓힌 세력의 길

    cultureScore: { wonder: 25, festival: 10, policy: 5 },
    score: { city: 3, tech: 4, wonder: 10, cultDiv: 10, goldDiv: 20, mono: 8, quiz: 1 },
    // [07 UX G1 — D2 2026-12-07] 판 모드별 점수식(없으면 score). 수업 판(18턴)은 판 대부분이 점수 결산으로 끝나는데,
    //   위 점수식으로는 고을(×3)·문화(÷10)·엽전(÷20)·독점(×8)이 거의 다라 고을이 많은 백호·청룡만 이겼다(30판 백호 57%·청룡 43%·현무·주작 0%,
    //   꼼꼼 봇(현무) 보통 0/20 — 기술 4점이라 과학형이 18턴에 쓸 길이 없음). 짧은 판에서 고을 수 가중을 줄이고(3 → 2)
    //   배운 것(기술 4 → 6, 국토 퀴즈 1 → 4)과 문화유산(10 → 30)을 더 친다. 문화 ÷20, 엽전 ÷40, 독점 2 → 1.
    //   AI끼리 90판을 즉시 승리 없이 18턴 점수로만 가리면 0/42/58/0% → 2/30/53/14%(현무/청룡/백호/주작). 즉시 승리(청룡 경제·주작 문화)와 합쳐
    //   VICTORY.lesson 주석의 승률이 된다. 꼼꼼 봇(현무) 보통 0/40 → 13/40(33%), 쉬움 40/40 그대로.
    //   ※ victory.js score()가 이 표를 읽어야 효과가 난다: P = (VICTORY.scoreMode && VICTORY.scoreMode[st.mode]) || VICTORY.score (D2 보고 — 엔진 한 줄 필요).
    scoreMode: { lesson: { city: 2, tech: 6, wonder: 30, cultDiv: 20, goldDiv: 40, mono: 1, quiz: 4 } }
  };

  /* ---------- AI (4.16) ---------- */
  var AI = {
    weights: {
      war:     { expand: 1.2, military: 1.6, trade: 0.6, culture: 0.6, science: 0.8, defense: 0.9, goal: "conquest" },
      trade:   { expand: 1.1, military: 0.8, trade: 1.7, culture: 0.9, science: 0.9, defense: 1.0, goal: "economy" },
      culture: { expand: 1.0, military: 0.7, trade: 1.0, culture: 1.7, science: 0.9, defense: 1.1, goal: "culture" },
      science: { expand: 0.9, military: 0.7, trade: 0.9, culture: 0.9, science: 1.7, defense: 1.4, goal: "science" }
    },
    goalTechBonus: 0.3, goalTechBonusMain: 1.0, warRatio: 1.5, warRatioAggro: 1.8, truceWarTurns: 6, truceLost: 2, truceRatio: 0.7,
    warnTurns: 4,                  // 예고 뒤 이 턴 안에 선전포고(넘으면 다시 예고)
    campaign: { armyBase: 4, armyPerEra: 1, artShare: 0.34, minArmyToWar: 4, powerRatio: 1.15, siegeCommit: 0.5, maxCapDist: 9 },
    tradeFavor: 3, allyFavor: 10,
    // [조정 2026-12-07 손맛] 사람 좌석에 보내는 초반 통상 제안: earlyTurns 턴까지는 우호 tradeFavorHumanEarly 이상이면 제안하고,
    //   사람에게 다시 보내는 간격도 coolHumanEarly 턴(평소 8). 성격 기본 우호가 무역 +3·문화 +2·과학 +1이라 전에는 청룡만 제안했다.
    //   AI끼리의 제안은 그대로라 시뮬레이션 승률에는 영향이 없다.
    earlyTurns: 15, tradeFavorHumanEarly: 1, coolHumanEarly: 4, coolHuman: 8, coolAi: 3, attackRatio: 1.3, retreatHp: 4, reserveTurns: 1, merchantBonus: 0.5,
    luxScore: 4, stratScore: 6, goodScore: 3, wonderScore: 4,
    // 자원 한 단위의 상대 가치(과학은 고을 기본값이 적어 귀함)
    resValue: { food: 0.8, prod: 1.2, gold: 1, cult: 1, sci: 3 }
  };

  /* ---------- 특산물 도감 권역 세트 (07 UX G5) ----------
   * 권역 = 특산물 산지 고을의 시·도 코드(고을 key 앞 두 자리). 한 특산물이 여러 권역에 들 수 있다.
   * 한 권역 목록에서 서로 다른 need종을 "가진 것"(goodsOf: 내 고을·무역로·사용권)으로 만들면 문화 +cult 한 번(권역마다 1번).
   * 제주는 특산물이 2종(녹차·감귤)뿐이라 need 2(총괄 결정, IDS_NOTE W26). AI도 같은 규칙.
   * [조정 기준] sim에서 세력 승률·문화 승리 비율이 ±5%p 넘게 흔들리면 cult 5 → 3(07_ux_plan 4.9 G5).
   * [조정 D1 2026-12-07] cult 5로 표준 50판: 세력 승률 22/30/30/18% → 20/42/32/6%, 문화 승리 18% → 6%(±5%p 넘음) → 3으로 내림.
   *   (cult 0 = 기능 끄기와 결과가 같음을 확인 — 기록 자체는 AI 행동을 바꾸지 않는다.) D2가 50판으로 다시 확인.
   * [결정 D2 2026-12-07] cult 0 = 도감 도장·쪽지만(학습용 수집 보상, 게임 수치 영향 0). AI도 같은 규칙(보너스 없음).
   *   총괄 기준 "개편 전 표준 50판 22/30/30/18%(현무/청룡/백호/주작) 대비 각 세력 ±5%p 안, 문화 +2 이하로 시험".
   *   표준 50판(시드 1~50): +3 → 24/34/34/8(주작 −10) · +2 → 16/38/32/14(청룡 +8) · +1 → 26/30/28/16(통과)
   *   그러나 +1도 빠른 30판 27/37/13/23 → 30/33/30/7(백호 +17·주작 −16), 표준 시드 51~100은 0 대비 백호 +10·현무 −8.
   *   문화 1~3만 더해도 판 흐름이 갈리고(누가 먼저 기준에 닿나) 그 방향이 일정하지 않다 → 0. 기록(F.gfirst·F.gsets)·
   *   이벤트 goodFirst·goodsSet(cult:0)·E.codex는 그대로라 도감 화면·쪽지·도장은 그대로 쓴다. 결과는 sim_report.md 6장. */
  var GOODS_SET = {
    need: 3, cult: 0,
    order: ["capital", "gangwon", "chungcheong", "honam", "yeongnam", "jeju"],
    regions: {
      capital:     { name: "수도권", codes: ["11", "23", "31"] },
      gangwon:     { name: "강원", codes: ["32"] },
      chungcheong: { name: "충청", codes: ["25", "29", "33", "34"] },
      honam:       { name: "호남", codes: ["24", "35", "36"] },
      yeongnam:    { name: "영남", codes: ["21", "22", "26", "37", "38"] },
      jeju:        { name: "제주", codes: ["39"], need: 2 }
    }
  };

  /* ---------- 수업 초점 목표 (07 UX G3, 글 W24) — 보상은 도장만(수치 영향 0) ---------- */
  var LESSON_GOALS = {
    exchange: { steps: [["goods2", 2], ["region_route", 1]] },
    terrain:  { steps: [["land3", 3], ["terrain_fac", 2]], plain: 0.4, mountain: 0.4, facs: ["paddy", "mine", "port"] },
    industry: { steps: [["transport_tech", 2], ["industry_route", 2]], techs: [2, 6, 8, 11, 13, 17, 20, 21], farDist: 6 }
  };

  /* ---------- 점수·기록 ---------- */
  var LOG_MAX = 60;

  return {
    SAVE_VERSION: SAVE_VERSION, RES: RES, FACTIONS: FACTIONS, FACTION_ORDER: FACTION_ORDER, PRESETS: PRESETS,
    RANDOM_MIN_DIST: RANDOM_MIN_DIST, MODES: MODES, DIFFICULTY: DIFFICULTY, START: START, HAPPY: HAPPY, ECON: ECON,
    HEAVY: HEAVY, INDUSTRY_TAGS: INDUSTRY_TAGS, FAC: FAC, FAC_ORDER: FAC_ORDER, CITY_SLOTS: CITY_SLOTS,
    UNITS: UNITS, COMBAT: COMBAT, MERCHANTS: MERCHANTS, MERCHANT_ORDER: MERCHANT_ORDER, TRADE: TRADE,
    MERCHANT_GIFT: MERCHANT_GIFT, TECH_DISCOUNT: TECH_DISCOUNT,
    STRATEGIC: STRATEGIC, MISSING_STRATEGIC_MUL: MISSING_STRATEGIC_MUL, TECH_COST: TECH_COST, TECHS: TECHS,
    ERA_NEED: ERA_NEED, BOOST: BOOST, POLICY: POLICY, WONDERS: WONDERS, WONDER_ORDER: WONDER_ORDER,
    PROJECTS: PROJECTS, DIPLO: DIPLO, SEASONS: SEASONS, SEASON: SEASON, EVENT: EVENT, VICTORY: VICTORY, AI: AI,
    GOODS_SET: GOODS_SET, LESSON_GOALS: LESSON_GOALS, LOG_MAX: LOG_MAX
  };
});
