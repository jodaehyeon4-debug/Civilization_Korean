# 2차 작업자 전달 메모 (1차 작업자 보고에서 모음)

## C2(기술·무역·도감·외교 판) 완료
- 새 셀렉터: `.a2-panel`, `.a2-pn-tab[data-tab=routes|codex|mono]`, `.a2-tr-*`, `.a2-cx-tile[data-region]`, `.a2-tt-rec`, `.a2-tcard[data-tech]`, `.a2-tt-path`. 기술·문화만 전체 덮개(`a2-over--full`).
- B2에게: 덮개·판 닫을 때 카메라·insets 복원. 옛 토스트·옛 일지 열이 판 아래를 덮음(390) — 정리. 첫 특산물 얻을 때 쪽지.
- C1에게: queue.js가 `a2-panel`이 되고 `C.openOver("queue",{city,merchant:true})`(무역 CTA가 상인 만들기로 부름) 처리 필요.
- A1/A2에게: `MV.setInsets` 아직 없음(있으면 부름). 무역 판은 `C.mdest={unit,to,c2:true}` + `C.syncMap(false)`로 경로 미리보기 — 상인 없을 때 미리보기 선 없음.
- 전체 크기 2.64MB로 2.5MB 초과(앱2) — E3가 줄이기(주석 걷기, 그림 재압축 등).

## C3(설정·결과·국토 보고서·수업 목표 줄) 완료
- B2(a2_main.js)에게: `C.settings` 기본값 `chalk:false`, `applySettings`에서 `document.documentElement.classList.toggle("a2--chalk", !!C.settings.chalk)` + `C.ui.setTextScale(text, chalk?1:0)`. `startGame(opts)`가 `opts.lessonGoal`을 `E.newGame`에 넘기기. 메뉴 [마무리] = `K.require("a2result").finishAsk()`.
- B1(HUD)에게: `#a2-todo-drawer` 맨 위에 `.a2-goalrow`(N 화면). 수업 목표 줄 `#a2-goalbar` 위치는 `--hud-top`, `--goal-left`(기본 56px) — 새 레이아웃에 맞추기. 높이 48px.
- 승리 현황 판 CSS `.a2.is-game .a2-over.is-victory`(C3) — C2 판 전환 CSS와 겹치면 하나로.
- E2(a2_e2e.py)에게: 설정 셀렉터 변경 — `.k-choice__opt has_text="빠른 판"` → `"45분 수업"`(quick), 30분 수업=lesson(기본값), 길게=standard. 도움말·단축키 문구 변경.
- T(글) 후보: `W24.time.lesson_name|quick_name|standard_name` + `_desc`, `W25.save2` — 지금은 코드 기본값.
- D1에게: `MODES.lesson`, `st.hist` 모양 `{t:[…], own:["0123-…"]}`, `E.lessonGoal`에 달성 `turn`, `endAt`은 호스트가 자기 차례 아닐 때도, 온라인 방 cfg에 `lessonGoal`(room.js).
- 크기: C3 몫 JS ~56KB + CSS 13KB.

## C1(선택 카드·공사 판) 완료
- 카드: `.a2-card > .a2-card__what/__result/__acts/__more`, 순환 `.a2-cycle__prev|__next`. 넓은 화면 오른쪽 판(폭 --card-w, 인장 판 위까지), 좁은 화면 아래 시트 40%/75%. `MV.setInsets` 호출.
- 공개: `C.sheets.cycle(±1)`, `unitOrder()`, `cityOrder()`, `waitUnit(id)`, `holdUnit(id,on)`, `slotInfo(i)`, `card()`, `C.sheets.sheet()`(옛 snap 호환). 대기 바뀌면 `a2:skip` 이벤트.
- B2에게: 키 `.`/`,` = `C.sheets.cycle(±1)`, Space = `C.sheets.waitUnit(id)`. 루트에 `has-card`, `has-side`, `data-card`, `--a2-card-w`, `--a2-sheet-h` — 쪽지를 카드 왼쪽에 둘 때 사용. 카드·대화상자 보조 글은 `.a2-hint`(`.a2-note`는 B2 쪽지 전용).
- A2에게: 카드 산출 칸 누르면 `K.bus.emit("a2:pins",{city})` — 근거 핀 연결.
- E2(a2_e2e.py)에게: 444행 `do_queue`의 `.a2-opt:not([aria-disabled])` → `.a2-qp__now .a2-opt__add:not([aria-disabled])`; 818행·44행 `.k-sheet` → `.a2-card`. 호환 유지: `.a2-peek__acts .k-btn--primary`, `.a2-sheet .k-btn`, `.a2-sheet .a2-dest__b`, `.a2-sheet .a2-urow`, `.a2-qrow .k-btn--secondary`. 확인 쪽지(개척했어요 등)는 이제 안 나옴(`C.ui.live`만).
- T에게: W22 `preview.merchant_now`("이번 턴 도착 · 매 턴 엽전 +{gold}") 키 추가 권함.
- 크기: C1 몫 ~53KB.

## B1(상단바·탭 판·다음 행동 인장·할 일 서랍) 완료
- 템플릿: `#a2-bar`·`#a2-ticker`·`#a2-todo` 없앰 → `#a2-tabs`, `#a2-next`, `#a2-todo-drawer`, `#a2-restip`, B2용 빈 자리 `#a2-notes`, `#a2-newsbox`.
- hud 공개: `pressSeal()`(=다음 행동, E 키), `endNow()`(바로 턴 끝), `toggleDrawer()`, `setNewsCount(n)`, `setUndo(state)`. 인장 0.6초 길게·Shift+E·서랍 [할 일 남기고 턴 마치기] = 바로 종료. T=서랍, Esc=서랍·자원 판 먼저(hud.js capture).
- B2에게: `a2undo`에 `state()→{can,label,why,hidden}`, `undo()` + 상태 바뀌면 `C.hud.setUndo()` 호출. `a2news`에 `toggle()`·`count()` 또는 bus `"a2:news-count"`(n). 일지는 아직 260px 기둥 — 서랍으로(`#a2-drawer-log`). `C.endTurn`의 3초 되돌리기 쪽지는 아직 남음(정리 대상). bus `"a2:next-focus"`({kind,item})가 초점 이동마다 나감.
- **`.a2-note` 충돌**: C1이 카드 보조 글을 `.a2-hint`로 바꿨지만 B1은 sheets/queue에서 `.a2-note`가 문단 메모로 쓰였다고 봄 — B2가 쪽지 클래스 `.a2-note`를 쓰기 전에 앱 전체 `grep`으로 다른 용도가 남았는지 확인하고 정리.
- 남은 문제(B2가 ux_hud.css에서 고칠 것): 390·768 세로 상단바 버튼 높이 28px, 390 인장 판 "남은 일" 줄 24px → 48px 터치(C-10) 맞추기(상단바를 버튼 영역만 48px로 키우거나, 2줄 중 한 줄을 접고 [자원 전체] 버튼).
- E2에게(a2_e2e.py): `.a2-bar__btn[data-over=X]` → `#a2-tabs .a2-tab[data-tab=X]`; `.a2-bar__seal` 턴 종료 → `K.require('a2ctx').hud.endNow()` 또는 Shift+E; `#a2-todo` → `#a2-next .a2-next__more`; `.k-scrim .a2-todolist .a2-opt(__t)` → `#a2-todo-drawer .a2-tdr__row`(`.a2-tdr__t`); `.a2-hud__res` → `.a2-res--food` 등 + [내역 전체]; NO_OCCLUDE_CSS `.a2-bar, .a2-todo, .a2-ticker` → `.a2-tabs, .a2-next, .a2-drawer`. B1 사본 `/tmp/b1e2e/a2_e2e_b1.py` 참고.
- 발견된 다른 문제: 튜토리얼 3단계에서 안 넘어감(B3), e2e `do_research` 옛 기술표 셀렉터(C2 셀렉터로), 결과 화면 `.a2-result` 없음(C3 셀렉터 확인).
- A2에게: `a2lens.railButton()`이 있으면 hud가 지도 도구 맨 위에 붙임, 개척 할 일은 `a2lens.set("settle")` 호출.

## B3(튜토리얼) 완료
- 1~8단계가 새 UI를 가리킴(1366·390 끝까지, 가림 없음). 3단계 막힘 원인: 옛 강조 대상 사라짐 + e2e `do_queue`가 `<li>` 클릭. 0.35초마다 상태 재확인해 이어 넘김.
- E2에게: `do_queue` → `.a2-qp__now .a2-opt__add:not([aria-disabled])`; 튜토리얼 판정 `C.st.tutorial.step`; 6단계 제안이 턴 2에 대화상자나 인장으로; 7단계는 약한 고을 → 카드 [공격] → 전투 창 [공격]; 도읍을 누르면 상인이 먼저 골라지니 보병은 `.a2-cycle__next`.
- B2에게: `.a2-notes`가 `--a2-tut-h` 반영(390에서 쪽지가 안내 띠 덮음) — tutorial.js 임시 규칙 있음.
- T에게(선택): tutorial.js `DEFT`의 W11 새 키(t1cap, t2go, s5wait, s2~s8 등)를 W11 JSON에 옮길 수 있음.

## A1 완료 (배너) — 이후 작업자용
- 배너 API: `K.require("a2banners").setLens({cands:{city:{text,icon?,value?,bad?}}, keep?:[city]})` / `setLens(null)`. 후보 고을 석황 점선 + 2줄 글, Z1에서도 보임(우선순위 500+value), bad면 석간주.
- mapview: `MV.zoomBand()`, `MV.onZoomBand(cb(band,prev))`, `MV.ZOOM_BANDS`, `MV.setInsets({top,right,bottom,left})`/`getInsets()`, `focus(...,{inset:false})`, `MV.setTerritoryEmphasis(k|{mix,pat})`, `MV.setLabelBlockers(fn)`, `MV.labelStats()`, `MV.labelsRemeasure()`.
- 판을 닫을 때 `MV.setInsets({right:0})`로 되돌릴 것(C1·C2 판).
- mapsync.js `applyHighlights`는 A2 몫으로 손대지 않음.
- 전국 보기 깃발: 계획 C-1(f)대로 만나지 않은 세력도 표시(아는 고을이 없으면 도읍 자리에 깃발+고을 수). 총괄 결정: 유지.
- 겹침 판정은 배너 사각형만 봄 → 3D 말 위 겹침은 `dy −30` 규칙으로만 막음.
- 빌드 2.52MB(A1로 JS·CSS 약 31KB 증가) → E3.
- a2_e2e.py 옛 셀렉터(`.a2-bar__btn`, `.a2-bar__seal`, `.a2-result`, `.a2-hud__res`) → E2. A1 임시 수정본 `/tmp/A1_work/a2_e2e_tmp.py` 참고 가능(`.a2-tab` 또는 `C.openOver`, `C.endTurn()`). 결과 화면 뒤 "타이틀로" 단계에서 멈춤 확인 필요(C3 결과 화면).
- 스크린샷 `/tmp/A1_shots/` 37장.

## B2 완료 (알림·되돌리기·키·일지 서랍) — 총괄 결정 포함
- 새 id: `#a2-notes`(쪽지 묶음), `#a2-newsbox`, `#a2-drawer-log`, `#a2-log-tab`. 쪽지 `.a2-note`, 사건 쪽지 `.a2-note--ev`, 버튼 `.a2-note__act`.
- undo API `K.require("a2undo")`: state()/undo()/before/after/cut/clear. 전투·퀴즈·외교·사건·턴 종료·endAt·핫시트 넘김에서 끊김. 온라인 방 숨김.
- 키: E/Enter, `.`/`,`, Space, H, 1~4·0(a2lens.set), N, L, Ctrl+Z, Esc. 렌즈가 키를 직접 받으려면 `ownKeys:true`.
- 렌즈 버튼 자리: hud.js build()가 `K.require("a2lens").railButton()` 결과를 `#a2-rail` 맨 위에 붙임(이미 있음).
- 제안 대화상자는 턴 시작에 안 뜸 → 인장 "제안 답하기" 또는 쪽지 [답하기].
- **총괄 결정: 휴대폰(N) 쪽지는 1장**(계획 4.5.2·4.5.5). C-14 390 기대값을 1장으로 맞출 것(E2).
- **총괄 결정: N 메뉴에 [되돌리기] 한 줄 추가**(F1).
- a2_ux_check.py `click_btn_in` 중복 버그: 범위가 겹치면 같은 버튼이 두 번 담김 → Set으로 중복 제거 후 C-20 개척·"Neon 한 턴 ≤ 9" 다시 측정(E2).
- e2e 셀렉터: `.k-toast.a2-evband` → `.a2-note.a2-note--ev`; NO_OCCLUDE_CSS `.a2-log, .k-toast, .a2-lcard` → `.a2-note, .a2-newsbox, .a2-ldr`.
- 쪽지·소식은 저장 안 함(다시 불러오면 비어 있음) — 허용.

## A2 하이라이트 규격 (3D 확정 — A3가 2D를 같은 문법으로, 2026-12-07)
mapview.js는 고치지 않는다. `MV.highlight(ids, style)`의 `style.ink`를 mapview computeCell이 **그대로 `V.fx[i*4]`(kind)에 넣고 `V.fx[i*4+1]=1`** 로 만드는 것을 이용해, 새 스타일은 **음수 kind**로 실어 보낸다(옛 render2d는 음수 kind를 무시 → A3 전에도 안 깨짐, 효과만 없음).
- 디코드(3D·2D 같게): `if (kind < -0.5) { k = -kind; code = Math.floor(k + 0.001); amt = k - code; }`
- 같은 칸에 둘 이상이면 나중에 건 이름이 이김(applyHighlights가 dim → cand → move/attack → select/target 순으로 검).

| 이름 | 호출(mapsync.applyHighlights / ui/lens.js) | code·amt | 뜻 | 3D 그림 |
|---|---|---|---|---|
| `dim` | `MV.highlight(ids, {name:"dim", ink:-7.35, dim:0.35})` | 7 · 0.35 | 렌즈 중 후보 아닌 고을 | 윗면·옆면 색을 **먹 `theme.bg`(app2 #1a1612) 쪽으로 35%** 섞음. 테두리 없음 |
| `cand` | `{name:"cand", ink:-5.12, ring:"dash", ringTok:"accent", lighten:0.12}` | 5 · 0.12 | 행동 후보(개척·상인 목적지·무역 렌즈 새 특산물) | 색을 **한지 `tok.paper`(#eae4d7) 쪽으로 12%** + 고을 바깥 변(고을 경계 edge bit)에 **석황 `theme.sel`(#eabe4a) 점선** 테두리: 폭 0.055(칸 안쪽, 칸 반경 단위), 한 변(길이≈0.49)에 대시 약 4개(주기 0.125, 켜짐 54%) |
| `candBad` | `{name:"candBad", ink:-5}` | 5 · 0 | 비용 부족 후보 | 밝힘 없이 점선만 |
| `move` | `{name:"move", ink:-6.12, ring:"solid", ringTok:"accent", lighten:0.12}` | 6 · 0.12 | 부대 이동 가능(빗금 없음) | 한지 12% + 석황 **실선** 폭 0.035 |
| `attack`·`attackN`·`select`·`target` | 그대로(옛 규칙) | 양수 1~3 | | 그대로 |
| `event`(P2) | `{name:"event", pattern:"hatch", patStrength:0.1, patColorTok:"ganju"}` | — | 사건 영향 고을 | 기존 무늬 기능(2D도 이미 됨) |

2D 권장(A3): 칸 채운 뒤 같은 hexPath에 `rgba(bg, amt)`(dim) 또는 `rgba(paper, amt)`(cand·move) 덮기 → 고을 경계 변(bit)만 모아 석황 선: cand = `setLineDash([lw*2.2, lw*1.8])` 폭 `lw*1.6`, move = 실선 폭 `lw*1.2`, 안쪽 inset `lw`. 테두리는 국경 띠 **뒤에** 그어 덮이지 않게. kind 4(밑그림) 판정은 `kind > 3.5 && kind < 4.5`로(음수·5 이상 제외).
흑백: 후보 = 밝음 + 점선 / 아님 = 어두움 → 밝기 차 두 단계 + 테두리 모양으로 구분(색 하나에 기대지 않음).

## D2 완료 + 총괄 적용
- GOODS_SET.cult = 0 (권역 세트는 도감 도장·쪽지만). codex.js는 cult 0이면 `W26.ui.head0`/`rule0` 사용(총괄 수정). 소식 `goods_set` 글도 "도감에 도장 쾅!"으로.
- 수업 판: VICTORY.lesson culture 1750 / econGold 3900, `VICTORY.scoreMode.lesson` 점수식. victory.js score()가 `scoreMode[st.mode]`를 씀(총괄 연결). AI 30판 0/37/37/27, 즉시 승리 50%.
- 수업 판 + 어려움은 설정 화면에서 막음(총괄, setup.js 시작 버튼 오류 문구).
- 어려움 난이도 주작 55% → D3 진행 중(rules.js 수치).

## A2 완료 (렌즈·표시 문법) — 이후 작업자용
- 위 "A2 하이라이트 규격" 값 그대로 확정(바뀐 것 없음). 3D dim은 **칸 면(윗면·베벨·옆면)만** 어둡게 함 — 나무·집·봉우리 소품·장기알은 그대로(2D와 같음).
- `K.require("a2lens")`: `set(id)`, `get()`(자동 포함: merchant|unit|build), `manual()`, `off()`, `railButton()`, `view()`(mapsync가 부름), `preview({kind:"build", id}|null)`, `pins(city|null)`, `ownKeys:false`. 렌즈 줄 `#a2-lensbar`, 목록 `.a2-lens-opt[data-lens][aria-checked]`, 핀 `.kmap-lb.a2-pin.a2-pin--land|--people`, 루트 `data-a2lens`.
- 렌즈는 지도 이동(패닝) 때 다시 계산하지 않음(고르기·상태가 바뀔 때 applyHighlights에서만, 같은 상태면 캐시). dim 묶음은 후보가 바뀔 때만 다시 검.
- 근거 핀은 `MV.labels`를 lens.js가 감싸(배너 목록 뒤에 핀을 붙임) 내보냄 — mapview·banners 파일 변경 없음.
- A1(또는 배너 소유자)에게: banners.js `BLOCK`에 `"a2-lensbar"` 추가 권함(렌즈 줄 밑에 배너가 반쯤 깔릴 수 있음).
- C1에게(선택): 공사 판 시설 줄에 올리거나 고를 때 `K.require("a2lens").preview({kind:"build", id})`, 판 닫을 때 `preview(null)` → "그 시설을 지을 수 있는 고을" 렌즈(4.6.2).
- mapsync syncMap(무역로 선, A2 몫 아님): 무역 렌즈일 때 내 무역로 0.13 → 0.18·남의 길 숨김(4.6.3)은 아직 안 함 — `K.require("a2lens").get() === "trade"`로 분기하면 됨.
- E2에게: C-41 "같은 고을은 같은 배너"는 3D 스냅숏을 렌즈 켜기 **전**, 2D 스냅숏을 개척 렌즈 켠 **뒤**에 떠서 후보 13곳의 배너 상태(cand)가 다르다고 나옴(다른 13곳 = 개척 후보 13곳과 정확히 일치 확인). 3D 스냅숏을 `2` 누른 뒤로 옮기면 됨.

## A2·A3·F1·F2 완료 요약 (R 검토 대상)
- 렌즈 `K.require("a2lens")`: set/get/manual/off/railButton/view/preview/pins. 렌즈 줄 `#a2-lensbar`(미리보기 중 `[data-preview]`). 끄기 항목 `.a2-lens-opt--off`("렌즈 끄기").
- 2D 오프스크린 덮개 캐시(render2d), `?nocache2d`로 끔. 패닝 fps 앱2 14→54, 앱1 35→60(swiftshader).
- 무역 렌즈: 내 길 0.18 굵게, 남의 길 숨김.
- N 메뉴 [되돌리기], 잠긴 줄 접기, 버튼 글자 16px 이상, 기술표 열당 카드 증가.
- 알려진 남은 것: 1366에서 공사 판이 열리면 사건 쪽지(`#a2-notes`)가 렌즈 줄 설명을 덮음. 근거 핀은 글자만(아이콘 없음). 390 공사 판이 미리보기 줄을 덮음(터치라 허용).
