# 05 무결성 검사 보고서

- 실행: 2026-12-07 07:56:08 · 걸린 시간 15.0분 · 옵션 (기본: 전부)
- 결과: 통과 23 · 경고 2 · 실패 1 · 건너뜀 0
- 산출물: /tmp/integrity (빌드·사본·스크린샷). 소스·dist는 고치지 않음.
- 다시 돌리기: `python3 scripts/integrity_check.py [--quick] [--skip-e2e]`

| 묶음 | 항목 | 결과 | 요약 | 초 |
|---|---|---|---|---|
| A | A1 validate_data 오류 0 | **경고** | 오류 0, 경고 197(13종) | 0.1 |
| A | A2 merge_cities 재현성(사본에서 두 번) | **통과** | 두 번 해시 같음, 지금 cities.json(game 제외)과도 같음 | 0.2 |
| A | A3 derive_yields 재현성(사본에서 두 번) | **통과** | 두 번 해시 같음, merge→derive 결과 = 지금 cities.json(바이트 같음) | 0.1 |
| A | A4 key 일치(units·cities·graph·map.pack·bundles·시·도) | **통과** | 167곳·셀 5814·시·도 16·통합특별시 23 모두 일치 |  |
| A | A5 key 참조(routes·goods·W4·W7·W16·임무·코드 속 key·CQ id) | **통과** | 없는 key 0건, 경고 0건 | 0.1 |
| A | A6 퀴즈(고을 501 + 개념 84) 형식·정답 분포 | **통과** | 고을 501·개념 84문항, 형식 오류 0 |  |
| A | A7 그림(images.json a1_*/a2_*) 디코딩·용량 | **통과** | 앱1 1.38MB · 앱2 1.01MB, 디코딩 실패 0 | 0.1 |
| B | B1 코드가 부르는 글 경로 ↔ 글 파일(W1~W21) | **통과** | 없는 경로 0건, 경고 0건 | 0.1 |
| B | B2 자리표시자 짝·일관성 | **통과** | 짝 오류 0, 경고 0, 자리표시자 종류 2 | 0.1 |
| B | B3 이모지 0(글·데이터) | **통과** | 이모지 0건 |  |
| B | B4 느낌표 과다 | **통과** | 느낌표 있는 문자열 0개, 과다 0건 |  |
| B | B5 실존 기업명 0(글·데이터·앱 코드 문자열) | **통과** | 기업명 0건 |  |
| C | C0 빌드 실행(cdnjs판 a1·a2, 재빌드, local-three판) | **통과** | 빌드 5/5 성공, 빌드 경고 0 | 0.4 |
| C | C1 앱1 HTML(cdnjs판) 구조·URL·대화상자·저장·이모지·크기 | **통과** | 실패 0, 경고 0 · app1_답사첩.html 2.37MB | 0.1 |
| C | C2 앱2 HTML(cdnjs판) 구조·URL·대화상자·저장·이모지·크기 | **통과** | 실패 0, 경고 0 · app2_문명한국.html 2.32MB | 0.1 |
| C | C3 local-three판 구조·d-* JSON | **통과** | 실패 0 | 0.1 |
| C | C4 빌드 재현성(같은 소스 두 번 → 같은 바이트) | **통과** | 두 앱 모두 같음 |  |
| C | C5 dist/ 현재본 ↔ 지금 소스 빌드 | **경고** | 다름·없음 2 |  |
| D | D1 node tests/run_all.js (엔진 단위 시험) | **통과** | 단위 테스트 모두 통과 (3s) | 3.0 |
| D | D2 node tests/a1_unit.js (앱1 규칙) | **통과** | 통과 1773 / 실패 0 (0s) | 0.2 |
| D | D3 node tests/net_sim.js (온라인 방·핫시트 모의) | **실패** | 실패 2개 (47개, 실제 6초) (6s) | 6.4 |
| D | D4 node tests/sim.js (AI 4좌석 자동 대국) | **통과** | --games 10: 10판, 오류 0, 평균 35.3턴 (11s) | 11.3 |
| D | D5 a1_e2e.py (앱1 끝까지, local-three판) | **통과** | 종료 코드 0 (227s) | 227.4 |
| D | D6 a2_e2e.py (앱2 끝까지, local-three판) | **통과** | 종료 코드 0 (648s) | 648.3 |
| E | E1 앱2 결정성(같은 시드 두 번·행동 재생·저장/불러오기) | **통과** | 같은 시드 True · 행동 1443개 재생 True · 저장/불러오기 True (저장 38KB) — sim.js 시드 7 인용 |  |
| E | E2 저장 형식 버전 필드 | **통과** | 두 앱 모두 버전 필드·확인 있음 |  |

## 실패 상세

### D D3 node tests/net_sim.js (온라인 방·핫시트 모의)
실패 2개 (47개, 실제 6초) (6s)

-   XX  이어 한 뒤 4라운드 더 진행  — 라운드 3 → 3, ep 2
-   XX  남은 손님 상태 해시 = 새 호스트  — 3c8d6135 / d64010d3
- 실패 2개 (47개, 실제 6초)
-   ok  짧은 끊김(5초)은 AI로 안 바뀜  — t3 손님2 5초 끊김 | t5 손님3 탭 닫힘 | t5 seat ["h","r","r","a"] | t8 손님3 새로고침 접속 | t8 seat ["h","r","r","r"] | t10 관전자 접속
-   ok  emit 4 KiB·presence 4 KiB 제한 안 넘음  — 최대 emit 3076B, presence 851B
-   ok  초당 40회 예산 안(페이지당 최대)  — 최대 26회/초, 예산 초과로 버림 0
-    손님 행동 왕복(가상 ms) 중앙/90%/최대 — act emit 가능: 1079/1983/3971  presence만: 975/1902/3753  시간 초과 0
-   ok  손님 행동 시간 초과(15초) 0건  — 보낸 335, 거절 9
-   ok  손님 merchantGoto(상인 자동 걷기) 적용 + 상태 동기화  — G1·G2 merchantGoto 32건 받아들여짐, 손님 좌석 무역로 13개
- [2] 호스트 emit 거절 → presence 대체 경로, 8라운드
-   ok  8라운드 진행  — round 9, 가상 41초
-   ok  호스트 status: emitOk=false, why=fallback  — why 기록 [null,"fallback"]
-   ok  손님 상태 해시 일치(presence 조각만으로)  — f6d2f42b / f6d2f42b
-   ok  presence 4 KiB 안  — 최대 presence 2531B
- [3] 호스트 끊김 → 손님 이어 하기(동시 2명)
-   ok  호스트가 사라지고 약 20초 뒤 두 손님 모두 hostLost  — 20.3초, why=hostLost
-   ok  hostLost 동안 손님 canAct() = false
-   ok  동시 이어 하기 → 호스트는 하나만 남음(ep 같으면 peer 작은 쪽)  — 가온=host, 나래=guest (누른 직후 host/host)
-   XX  이어 한 뒤 4라운드 더 진행  — 라운드 3 → 3, ep 2
-   XX  남은 손님 상태 해시 = 새 호스트  — 3c8d6135 / d64010d3
-   ok  옛 호스트 좌석(0번) → AI
-   ok  새 호스트 좌석은 사람(human), 남은 손님 좌석은 remote  — 새 호스트 1, 손님 2
- 실패 2개 (47개, 실제 6초)


## 경고 상세

### A A1 validate_data 오류 0
오류 0, 경고 197(13종)

- 166건 — check가 거짓인데 checkNote가 있어요 (예: [A] 11-서울: check가 거짓인데 checkNote가 있어요)
- 11건 — snowy 참 — N.N 목록 밖(표의 '등'에 해당하면 괜찮음) (예: 24-광주: snowy 참 — 3.4 목록 밖(표의 '등'에 해당하면 괜찮음))
- 4건 — rivers 목록 밖 강 이름: 남강 (예: [F] 38-산청군: rivers 목록 밖 강 이름: 남강)
- 3건 — rivers 목록 밖 강 이름: 한탄강 (예: [A] 31-연천군: rivers 목록 밖 강 이름: 한탄강)
- 3건 — rainClass N — N.N 목록 밖(표의 '등'에 해당하면 괜찮음) (예: 31-연천군: rainClass 3 — 3.4 목록 밖(표의 '등'에 해당하면 괜찮음))
- 2건 — sights[N].name 기업 이름처럼 보이는 낱말 '삼성' (예: [A] 31-안양시: sights[1].name 기업 이름처럼 보이는 낱말 '삼성')
- 2건 — rivers 목록 밖 강 이름: 소양강 (예: [B] 32-인제군: rivers 목록 밖 강 이름: 소양강)
- 1건 — rivers 목록 밖 강 이름: 섬강 (예: [B] 32-횡성군: rivers 목록 밖 강 이름: 섬강)
- 1건 — rivers 목록 밖 강 이름: 황강 (예: [F] 38-합천군: rivers 목록 밖 강 이름: 황강)
- 1건 — climateZone '남해안'인데 sea '동해' (예: 21-기장군: climateZone '남해안'인데 sea '동해')
- 1건 — climateZone '남해안'(해안 구역)인데 sea가 null (예: 38-김해시: climateZone '남해안'(해안 구역)인데 sea가 null)
- 1건 — sea=None인데 graph.coast=True (예: 31-파주시: sea=None인데 graph.coast=True)
- 1건 —   ? routes ports: N곳(N장: N~N곳) (예: routes ports: 13곳(6장: 10~12곳))

### C C5 dist/ 현재본 ↔ 지금 소스 빌드
다름·없음 2

- cdnjs판 앱2: dist가 소스보다 오래됨(또는 다른 옵션으로 빌드됨) — dist 12-07 07:49
- local-three판 앱2: dist가 소스보다 오래됨(또는 다른 옵션으로 빌드됨) — dist 12-07 07:42
- cdnjs판 앱1: dist 12-07 07:56 같음
- cdnjs판 앱2: dist 12-07 07:49 다름
- local-three판 앱1: dist 12-07 07:56 같음
- local-three판 앱2: dist 12-07 07:42 다름


## 통과 항목 근거

- **A A2 merge_cities 재현성(사본에서 두 번)**: 1회 6f8c95d949011d8e · 2회 6f8c95d949011d8e
- **A A3 derive_yields 재현성(사본에서 두 번)**: 1회 1df748bb55032c16 · 2회 1df748bb55032c16
- **A A4 key 일치(units·cities·graph·map.pack·bundles·시·도)**: map.pack 셀 5814, 필드별 바이트 {'col': 5814, 'row': 5814, 'tc': 5814, 'unit': 5814, 'elev': 5814}, korea_hex 셀 5814 · map.pack: 시·도 16개, 전남광주통합특별시 23곳 · cities: 시·도 16개, 전남광주통합특별시 23곳 · korea_hex: 시·도 16개, 전남광주통합특별시 23곳
- **A A5 key 참조(routes·goods·W4·W7·W16·임무·코드 속 key·CQ id)**: 데이터 key 참조 455건, 코드 문자열 참조 101건 · routes.markers[ieodo]: unit 없음(바다 위 표식, 확인만) · W7 키 ['baengnyeong', 'dokdo', 'ieodo', 'marado', 'territorial_sea'], routes.markers ['baengnyeong', 'dokdo', 'ieodo', 'marado'] · 임무 정의 20개, W5 20개
- **A A6 퀴즈(고을 501 + 개념 84) 형식·정답 분포**: 고을 정답 위치 1·2·3번 = [167, 167, 167] ([33.3, 33.3, 33.3]%) · 개념 정답 위치 1·2·3번 = [29, 28, 27] ([34.5, 33.3, 32.1]%)
- **A A7 그림(images.json a1_*/a2_*) 디코딩·용량**: a1_inq_mountain: JPEG 900×678 163KB · a1_inq_mudflat: JPEG 900×678 154KB · a1_inq_port: JPEG 900×678 164KB · a1_inq_river: JPEG 900×678 163KB · a1_inq_sea: JPEG 900×678 163KB · a1_title: JPEG 1280×716 251KB
- **B B1 코드가 부르는 글 경로 ↔ 글 파일(W1~W21)**: 앱1 W4.*: id 목록을 몰라 접두만 확인(12개) · 앱1: 글 묶음 ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'W10', 'W21'], 고정 경로 24개, 동적 접두 ['W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8', 'W9'] · 앱2 W21.*: id 목록을 몰라 접두만 확인(20개) · 앱2: 글 묶음 ['W11', 'W12', 'W13', 'W14', 'W15', 'W16', 'W17', 'W18', 'W19', 'W20', 'W21'], 고정 경로 20개, 동적 접두 ['W11', 'W12', 'W13', 'W14', 'W15', 'W16', 'W17.facility', 'W17.merchant', 'W18', 'W19', 'W21']
- **B B2 자리표시자 짝·일관성**: 자리표시자 목록: {name}(text/app1_text_sonnet.json, text/app2_text_sonnet.json), {need}(text/app2_text_sonnet.json)
- **B B3 이모지 0(글·데이터)**: 
- **B B4 느낌표 과다**: 
- **B B5 실존 기업명 0(글·데이터·앱 코드 문자열)**: 
- **C C0 빌드 실행(cdnjs판 a1·a2, 재빌드, local-three판)**: a1: 종료 코드 0, 0.1s · a2: 종료 코드 0, 0.1s · a1_again: 종료 코드 0, 0.1s · a2_again: 종료 코드 0, 0.1s · local_three: 종료 코드 0, 0.1s
- **C C1 앱1 HTML(cdnjs판) 구조·URL·대화상자·저장·이모지·크기**: app1_답사첩.html 2.37MB · title '국토 답사첩' · 데이터 태그 ['d-map', 'd-graph', 'd-cities', 'd-goods', 'd-quiz', 'd-routes', 'd-rivers', 'd-text', 'd-img'] · 주소 호스트 ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'www.w3.org'] · alert/confirm/prompt: 기본 대화상자 호출 0곳 (파일 안 같은 이름 함수 호출 2곳은 제외) · localStorage: store.js(safeStore) 안 1곳, 밖 try 안 0곳
- **C C2 앱2 HTML(cdnjs판) 구조·URL·대화상자·저장·이모지·크기**: app2_문명한국.html 2.32MB · title '문명: 한국' · 데이터 태그 ['d-map', 'd-graph', 'd-cities', 'd-goods', 'd-quiz', 'd-routes', 'd-rivers', 'd-text', 'd-img'] · 주소 호스트 ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'www.w3.org'] · alert/confirm/prompt: 기본 대화상자 호출 0곳 (파일 안 같은 이름 함수 호출 2곳은 제외) · localStorage: store.js(safeStore) 안 1곳, 밖 try 안 0곳
- **C C3 local-three판 구조·d-* JSON**: 앱1: app1_답사첩.html 2.94MB · 앱1: title '국토 답사첩' · 앱1: 데이터 태그 ['d-map', 'd-graph', 'd-cities', 'd-goods', 'd-quiz', 'd-routes', 'd-rivers', 'd-text', 'd-img'] · 앱2: app2_문명한국.html 2.89MB · 앱2: title '문명: 한국' · 앱2: 데이터 태그 ['d-map', 'd-graph', 'd-cities', 'd-goods', 'd-quiz', 'd-routes', 'd-rivers', 'd-text', 'd-img']
- **C C4 빌드 재현성(같은 소스 두 번 → 같은 바이트)**: 앱1: 7f795592ea36d28c / 7f795592ea36d28c · 앱2: 2cb49315822dbc6b / 2cb49315822dbc6b
- **D D1 node tests/run_all.js (엔진 단위 시험)**: [unit_actions] 통과 56 실패 0 · [unit_combat] 통과 54 실패 0 · [unit_events] 통과 135 실패 0 · [unit_merchant] 통과 50 실패 0 · [unit_text] 통과 62 실패 0 · [unit_trade] 통과 32 실패 0
- **D D2 node tests/a1_unit.js (앱1 규칙)**: 통과 1773 / 실패 0 · - 답사 규칙(4.3) · - 교통 6단계(4.4) · - 시·도 인장 16 · - 임무 20개 판정(상태 꾸며 넣기) · - 임무로 열리는 탐구 카드
- **D D4 node tests/sim.js (AI 4좌석 자동 대국)**: 판 10·오류 0·승리 {'hyeonmu': 2, 'cheongryong': 2, 'baekho': 3, 'jujak': 3}·종류 {'conquest': 3, 'culture': 3, 'science': 2, 'economy': 2} · 평균 35.3턴(최소 34, 최대 38) · AI 한 턴 평균 5.85ms, p95 18.95ms, 최대 50.67ms · 결정성 {'sameSeed': True, 'replay': True, 'actions': 1443, 'saveLoad': True, 'saveKB': 38} ·   hyeonmu      승 2 (20%)  고을 38.6  기술 23.3  무역로 2.0  문화점수 2175  누적엽전 5313  유산 0.0  점수 781  탈락 0 ·   cheongryong  승 2 (20%)  고을 46.9  기술 16.9  무역로 37.5  문화점수 3708  누적엽전 11662  유산 0.3  점수 1277  탈락 0 ·   baekho       승 3 (30%)  고을 56.1  기술 17.0  무역로 1.7  문화점수 4604  누적엽전 5823  유산 0.9  점수 1120  탈락 0
- **D D5 a1_e2e.py (앱1 끝까지, local-three판)**: == 390x844 (104.0s) 콘솔 오류 0 · 기본 대화상자 0 · 복원 True · 2D True ·    글자 대비 미달(비활성 제외) 0건: [] ·    첫 화면 403ms · 시트 엿보기 때 지도 비율 [0.784, 0.784, 0.784, 0.784, 0.784, 0.784] · 캔버스 버퍼 검은 비율 [0, 0] · 외부 요청 ['https://fonts.googleapis.com/css2?family=Song+Myung&family=Gowun+Dodum&family=IBM+Plex+Sans+KR:wght@400;500;600&display='] · == 1366x768 (108.5s) 콘솔 오류 0 · 기본 대화상자 0 · 복원 True · 2D True ·    글자 대비 미달(비활성 제외) 0건: [] ·    첫 화면 383ms · 시트 엿보기 때 지도 비율 [0.938, 0.938, 0.938, 0.938, 0.938, 0.938] · 캔버스 버퍼 검은 비율 [0, 0] · 외부 요청 ['https://fonts.googleapis.com/css2?family=Song+Myung&family=Gowun+Dodum&family=IBM+Plex+Sans+KR:wght@400;500;600&display=']
- **D D6 a2_e2e.py (앱2 끝까지, local-three판)**: == 390: 오류 0개, 대화상자 0개, 한 일 {"tut_t0": 1796598021.7301934, "quiz": 60, "settle": 34, "queue": 11, "research": 13, "boost": 13, "tutorial_step": 5, "expect_event_card": 0, "event": 1, "event_choice": 1, "proposal_in": 3, "todo_merchant_row": 1, "merchant_preview": {"to": 33, "eta": 1, "path": 4, "labels": []}, "merchant_sent": [{"to": 33, "eta": 1, "after": {"at": 18, "goal": 33}}, {"to": 33, "eta": 2, "after": {"at": 0, "goal": 33}}, {"to": 48, "eta": 3, "after": {"at": 0, "goal": 48}}, {"to": 77, "eta": 2, "after": {"at": 36, "goal": 77}}], "merchant_going": 1, "event_band_seen": 1, "event_band_why": {"why": true, "opts": 0}, "tut_merchant_walk": [[2, 18, 33]], "tut7_info": [{"wk": 16, "owner": -1, "u": 1, "at": 0}], "tut7_preview": "예상: 상대 −3~5 · 우리 −1~3", "attack": 4, "tut8_hint": "k-btn k-btn--icon a2-hud__menu is-hint", "tutorial_final_step": 9, "tutorial_texts": {"5": "상인을 골라 갈 곳을 정해요. 상인이 턴마다 저절로 걸어가 닿으면 무역로를 열어요. 내게 없는 특산물이 있는", "5b": "상인을 골라 갈 곳을 정해요. 상인이 턴마다 저절로 걸어가 닿으면 무역로를 열어요. 내게 없는 특산물이 있는", "6": "부대를 고르고, 붉은 테두리가 선 이웃 고을을 눌러 공격해 봐요. 싸우기 전에 예상 피해를 먼저 볼 수 있어", "7": "부대를 고르고, 붉은 테두리가 선 이웃 고을을 눌러 공격해 봐요. 싸우기 전에 예상 피해를 먼저 볼 수 있어", "8": "[승리 현황]을 열어 다섯 가지 길을 살펴봐요. 어느 길이 가까운지 정해 두면 판을 짜기 쉬워요. / 왼쪽 "}, "tutorial_turn_end": 3, "tutorial_seconds_headless": 42, "todo": "이번 턴 할 일 5가지: 연구 고르기, 공사 넣기, 개척 2번 남음, 움직일 부대 1, 오늘의 국토 탐구", "todo_items": ["연구 고르기", "공사 넣기", "개척 2번 남음", "움직일 부대 1", "오늘의 국토 탐구"], "daily": 13, "culture_settle": 6, "merchant_walk": {"9": [[3, 18, 33]], "16": [[9, 85, 77]]}, "route_opened_shot": 1, "route": 2, "route_turns": [4, 10], "propose": "deal", "deal": 1, "era": 1, "queue_merchant": 1, "buy": 1, "event_bands": 3, "final": {"turn": 12, "cities": 25, "gold": 212, "routes": 2, "techs": [1, 2, 3, 4, 5, 6, 7, 8, 9]}, "restore": {"before": {"turn": 12, "hash": "c8283b8e"}, "after": {"turn": 12, "hash": "c8283b8e"}, "same": true}, "mode2d": "2d", "mode2d_turn": 15, "result": {"f": 1, "type": "score", "turn": 15}, "online_button_visible": false, "handoffs": 6, "hotseat": {"turn": 4, "kind": "hotseat"}, "hot4": {"handoffs": 12, "viewers": [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3], "covered_all": true, "fog_differs": true, "turn": 4, "humans": 4}} · == 1366: 오류 0개, 대화상자 0개, 한 일 {"tut_t0": 1796598355.3347685, "quiz": 60, "settle": 34, "queue": 10, "research": 13, "boost": 13, "tutorial_step": 5, "expect_event_card": 0, "event": 2, "event_choice": 2, "proposal_in": 3, "todo_merchant_row": 1, "merchant_preview": {"to": 33, "eta": 1, "path": 4, "labels": ["1턴"]}, "merchant_sent": [{"to": 33, "eta": 1, "after": {"at": 18, "goal": 33}}, {"to": 33, "eta": 2, "after": {"at": 0, "goal": 33}}, {"to": 48, "eta": 3, "after": {"at": 0, "goal": 48}}, {"to": 77, "eta": 2, "after": {"at": 36, "goal": 77}}], "merchant_going": 1, "event_band_seen": 2, "event_band_why": {"why": true, "opts": 0}, "tut_merchant_walk": [[2, 18, 33]], "tut7_info": [{"wk": 16, "owner": -1, "u": 1, "at": 0}], "tut7_preview": "예상: 상대 −3~5 · 우리 −1~3", "attack": 4, "tut8_hint": "k-btn k-btn--quiet a2-hud__vic is-hint", "tutorial_final_step": 9, "tutorial_texts": {"5": "상인을 골라 갈 곳을 정해요. 상인이 턴마다 저절로 걸어가 닿으면 무역로를 열어요. 내게 없는 특산물이 있는", "5b": "상인을 골라 갈 곳을 정해요. 상인이 턴마다 저절로 걸어가 닿으면 무역로를 열어요. 내게 없는 특산물이 있는", "6": "부대를 고르고, 붉은 테두리가 선 이웃 고을을 눌러 공격해 봐요. 싸우기 전에 예상 피해를 먼저 볼 수 있어", "7": "부대를 고르고, 붉은 테두리가 선 이웃 고을을 눌러 공격해 봐요. 싸우기 전에 예상 피해를 먼저 볼 수 있어", "8": "[승리 현황]을 열어 다섯 가지 길을 살펴봐요. 어느 길이 가까운지 정해 두면 판을 짜기 쉬워요. / 위쪽 "}, "tutorial_turn_end": 3, "tutorial_seconds_headless": 35, "todo": "이번 턴 할 일 5가지: 연구 고르기, 공사 넣기, 개척 2번 남음, 움직일 부대 1, 오늘의 국토 탐구", "todo_items": ["연구 고르기", "공사 넣기", "개척 2번 남음", "움직일 부대 1", "오늘의 국토 탐구"], "daily": 13, "culture_settle": 5, "merchant_walk": {"9": [[3, 18, 33]], "15": [[9, 85, 77]]}, "route_opened_shot": 1, "route": 2, "route_turns": [4, 10], "propose": "deal", "deal": 1, "era": 1, "queue_merchant": 1, "buy": 1, "event_bands": 5, "final": {"turn": 12, "cities": 24, "gold": 208, "routes": 2, "techs": [1, 2, 3, 4, 5, 6, 7, 8, 9]}, "restore": {"before": {"turn": 12, "hash": "4df4e88a"}, "after": {"turn": 12, "hash": "4df4e88a"}, "same": true}, "mode2d": "2d", "mode2d_turn": 15, "result": {"f": 1, "type": "score", "turn": 15}, "online_button_visible": false, "handoffs": 6, "hotseat": {"turn": 4, "kind": "hotseat"}, "hot4": {"handoffs": 12, "viewers": [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3], "covered_all": true, "fog_differs": true, "turn": 4, "humans": 4}} ·    [390] 글자 대비 미달(비활성 제외) 0건: [] ·    [1366] 글자 대비 미달(비활성 제외) 0건: [] · == rm(움직임 줄이기 390): 오류 0개, 한 일 {"reducedMotion": true, "sheet_transition": "opacity 0.12s", "over_anim": "a2-fade 0.12s", "era": {"btn": true, "transition": "none"}, "infinite_anims": 0, "attack": 3, "quiz": 4, "settle": 2, "research": 2, "boost": 2, "queue": 2, "turn": 4} · e2e_report_1366.json: 오류 0, 대화상자 0, 대비 미달 0, AI 대기 최대 2239ms
- **E E1 앱2 결정성(같은 시드 두 번·행동 재생·저장/불러오기)**: {"sameSeed": true, "replay": true, "actions": 1443, "saveLoad": true, "saveKB": 38}
- **E E2 저장 형식 버전 필드**: 앱2 E.save(): fmt=ngf-save v=1 dataSig=있음 필드 ['fmt', 'v', 'dataSig', 'savedTurn', 'state'] · 앱2 load(): v ≠ SAVE_VERSION이면 why:'version'으로 거절 · 앱1 a1_state: 새 상태 v:1, 불러오기에서 S.v !== 1이면 버림
