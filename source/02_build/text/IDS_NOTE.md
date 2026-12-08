# 글 파일에서 정한 id (01_plan에 id가 없던 항목) — 코드는 이 id를 쓴다

출처: app1_text_sonnet.json / app2_text_sonnet.json (작성 스크립트 /tmp/w/gen.py)

- 임무 id(앱1 4.7 표 순서): m_dokdo, m_marado, m_baengnyeong, m_ieodo, m_sea_area, m_han_river, m_nakdong_river, m_plains3, m_mountain3, m_coast3, m_rain_compare, m_snow_region, m_pop_compare, m_new_town, m_southeast_belt, m_hightech3, m_goods_market, m_gyeongbu, m_ports3, m_seals5
- 정책 id: hyangyak, silhak, market_day, military_reform, open_port, industrial_park, heritage, research_support, balanced_dev, mudflat_care
- 시설 id: market, paddy, orchard, port(포구·무역항 묶음), mine, factory, academy(서원·학교·연구소 묶음), festival_hall, barracks, wall
- 상인 id: bobusang, gaekju, gaehangjang_sangdan
- 세력 id: hyeonmu, cheongryong, baekho, jujak
- 지도자 대사 상황: first_meet, trade_offer, trade_accept, refuse, declare_war, truce_ask, alliance, defeat
- 사건 카드: ev_* 24장, 필드 {title, season[spring|summer|autumn|winter], minEra, situation, effect, choices[], why}. 01_plan 4.13 예시 12장 + 새 12장(늦서리, 봄꽃 축제, 폭염, 피서철, 적조, 고랭지 배추 풍작, 추석 귀성, 철도 개통, 한파, 눈꽃 관광, 반도체 호황, 철새 도래) — 새 카드 효과는 engine이 정의해야 함(문장의 effect와 맞출 것). 선택지 카드 6장: 황사, 늦서리, 갯벌 보전 협약, 폭염, 석탄에서 석유로, 한파.
- W19: 승리 5종 + defeat(+eliminated). W21: `{name}` 자리표시자 있음.
- W8 시·도 코드: SCHEMA의 "11"~"39". 2026-07-01 광주·전남 통합으로 "24"는 쓰지 않고 "36"(전남광주통합특별시)에 합친다(시·도 16개, 앱1 a1_state가 units[].sido 이름으로 묶음).
- 앱 수치가 글에 박혀 있음: W11 단계2 "개척 퀴즈 맞히면 엽전 반값", 단계4 "연구 40% 앞당김", W17 상인 거리(6고을·10고을) — engine 수치와 맞출 것.

## Opus 글(app1_text_opus.json / app2_text_opus.json)에서 정한 것과 총괄 결정
- W3 레이어 id: area, terrain, water, climate, pop, industry, transport (climate에 summer/winter 보충).
- W4 탐구 카드 키 = 고을 key. answer = 01_plan 요인 7종 이름.
  - **결정**: 정답 요인이 1개뿐인 카드(평창 등)가 있음 → 채점은 "정답 집합과 똑같이 고르면 만점(지식 2), 일부만 맞으면 지식 1". 고르는 개수는 1~3개 허용(안내 문구도 "알맞은 까닭을 모두 고르세요").
- W7 영역 카드 키: dokdo, marado, baengnyeong, ieodo, territorial_sea.
- W9 차시 "1"~"6". W13 기술 "1"~"24"(01_plan 4.9 번호). 
- W16 유산 id: bulguksa, janggyeong, jongmyo, hwaseong, namhansanseong, baekje, hahoe, dolmen, jeju, getbol, royaltombs, sansa.
  - **결정**: 한국의 갯벌은 2026년 7월 2단계 확대 등재(여수·고흥·무안·서산 추가)를 반영 → 유산 고을 목록은 W16의 `keys`를 정답으로 쓴다(01_plan 4.10 후보 목록보다 우선).

## routes.json 결정
- KTX 6개 선(경부·호남·강릉 + 전라·경전·동해) 모두 사용한다(전라선은 남원 정차 — 사용자 학교 지역). 교통 5단계 "KTX 정차 고을끼리 이웃"은 6개 선 정차 고을 전체(31곳).
- 고속도로·산맥은 check:true(교육용 근사) — 그림·레이어용으로 사용.

## 빌드 규칙(build.py 담당 보고)
- 템플릿 자리표시: `<!--BUILD:STYLE-->`, `<!--BUILD:DATA-->`, `<!--BUILD:THREE-->`, `<!--BUILD:SCRIPT-->` (없으면 </head>, </body> 앞에 자동).
- 데이터 태그: d-map, d-graph, d-cities, d-quiz(고을 퀴즈는 cities 안), d-concept?, d-routes, d-text(appN_text_opus+sonnet 합침, `_` 키 제외), d-img(images.json; a1_*/a2_* 접두로 앱 구분), **d-goods 추가**. 정확한 id는 build.py 참조.
- 사용: `python3 02_build/build.py [--local-three]` → dist/. 스크립트 사용법은 scripts/README.md.
- goods.json: 산지 표기 메모는 srcCheck/srcMemo 필드로 분리.
- **독점 결정**: 산지(cities.json에서 그 goods를 goods 배열에 가진 고을)가 1곳뿐인 특산물(밤·굴비·죽세공품·유기·나전칠기·기계·섬유 등)은 "그 고을 소유 + 그 특산물로 무역로 2개 이상"이면 독점. 2곳 이상이면 01_plan대로 전부 소유.
- food 식은 SCHEMA 4장을 정답으로(01_plan 4.3과 다르면 SCHEMA 우선).

## UX 개편 글(W22~W27, 2026-12-07) — 키·자리표시자 전체 목록은 각 글 파일 `_format`과 아래
- W22 인장 판·결과 한 줄·되돌리기(`label.*`, `sub.*`, `drawer.*`, `unitBtn.*`, `preview.*`, `delta.*`, `undo.*`) — 개척 미리보기 `식량 {food} → {food2} · 엽전 {gold} → {gold2}`(U+2192, 빼기 U+2212), 공격 `{dmin}~{dmax}`=상대, `{amin}~{amax}`=우리.
- W23 소식(`bundle`, `btn.*`, `box.*`, `forecast.*`, `decide.*`, `danger.*`, `victory.*`, `news.*`, `how.*`)
- W24 수업 시간·목표: 목표 id `exchange|terrain|industry`, 단계 code exchange=`goods2`,`region_route` / terrain=`land3`,`terrain_fac` / industry=`transport_tech`,`industry_route`; 교통 기술 [2,6,8,11,13,17,20,21].
- W25 보고서: 문장 틀 `나는 {reason} {city}{tail}` (reason id plain|port|goods|mountain|road|wonder).
- W26 도감: 권역 id capital|gangwon|chungcheong|honam|yeongnam|jeju — `RU.GOODS_SET.regions` 키를 이 id로. **총괄 결정: 제주 권역은 특산물이 2종(녹차·감귤)뿐이라 need 2, 다른 권역은 need 3.** **사용자 결정 (다) 2026-12-08: 권역 도장에는 그 권역 고을에서 얻은 특산물만 센다** — 글 `WD.codex.rule_region`·`got {city}`·`got_when {turn} {how}`·`other`·`news_set {region} {need} {goods}`(app2_text_design.json). 옛 `WD.codex.anywhere`·`from_region`은 지움.
- W27 근거·렌즈·핀·수입 묶음·칠판·단축키: 렌즈 id(data-lens) faction|settle|trade|terrain|off|event.
- 조사 계산을 피하는 문장 구조로 씀(괄호 조사 금지 C-12).

## UX 개편 추가 키 (F1·총괄)
- W22.queue.lock_n / lock_open / lock_close — 공사 판 잠긴 줄 접기.
- W23.news.unit_woke_war / unit_woke_enemy({unit}=조사 붙은 이름) / end_cancel.
- W23.log.title / tab / mine / all / sub — 일지 서랍.
- W26.ui.head0 / rule0 — 권역 세트 문화 보너스 0일 때 도감 문구.
- W27.lens.opt.off.menu, lens.preview_bar/info/bad/none — 렌즈 끄기·공사 미리보기(F2).

## 큰 판(grand, 2026-12-08) 글 키
- W24.time(app2_text_opus.json): `group_free`(자유 대전 묶음 이름) · `grand`·`grand_name`·`grand_desc` · `grand_free`·`grand_free_name`·`grand_free_sub`·`grand_free_desc`(끝까지 = 턴 제한 없음 — 화면 값 `grand_free` = 엔진 `{mode:"grand", noLimit:true}`) · `grand_free_rule {n}`(승리 현황 줄, n = 안전장치 턴) · `grand_save`(혼자·한 기기 저장 안내) · `grand_save_room`(온라인 방장 저장 안내) · `grand_over_title`·`grand_over {turn}`·`grand_over_ok`·`grand_over_no`(저장된 큰 판 덮어쓰기 확인) · `room_resume`(대기실 [지난 방 이어 하기]).
- W22.sub.end_free `{turn}`(app2_text_sonnet.json) — 턴 제한 없는 판의 인장 판 턴 줄("턴 12").
- W20.length(app2_text_sonnet.json) — 도움말 "판 길이" 절(title·lines 6줄). 큰 판 기준 숫자(93곳·47,500·16,000)는 rules VICTORY.grand와 맞출 것.

