# 「문명: 한국」 UX 개편 — 공통 브리핑 (모든 작업자용)

사용자(초등 교사) 요청: "실제 문명같은 편의성, UI, UX 제작해." "지금 편의성이 너무 구리다. 가독성도 좋지 않고." "Neon, ASTRA한테 조언 구해 게임 발전시켜."

## 반드시 읽을 것 (`/home/claude/pipeline/korea-civ/`)
- `prompts/common_brief.md` — 프로젝트 공통 규칙(해요체·이모지 금지·설치 불가·헤드리스 크롬 WebGL 옵션 등)
- **`07_ux_plan.md` — 이번 개편 설계서(정답). 특히 당신 작업 id의 행(7.1)과 관련 4장 절, 4.10 API 계약, 7.0 파일 소유권, 7.2 셀렉터 약속, 6장 완료 기준.**
- `DESIGN.md`(v0.5 갱신분 포함) — 'AI 티' 금지 목록(14장)은 여전히 최우선
- `02_build/app2/ENGINE_API.md`, `02_build/shared/SHARED_API.md`, `02_build/text/IDS_NOTE.md`, `scripts/README.md`
- 참고 자문: `advice/advice_neon.md`, `advice/advice_astra.md`, 화면 `advice/shots/*.jpg`

## 규칙
- **7.0 파일 소유권을 지키세요.** 당신 작업 행의 "소유 파일"만 만들고 고칩니다. 다른 작업자가 동시에 다른 파일을 고치는 중이에요. 남의 파일에 꼭 필요한 변경은 보고에 적으세요.
- 앱1(「국토 답사첩」)이 깨지면 안 됩니다. 공통 파일 변경은 선택 인자·app2 테마 키로만.
- 시험용 빌드: `python3 02_build/build.py --app 2 --local-three --out /tmp/<작업id>` (dist/는 마지막 통합 때만). 앱1 확인은 `--app 1 ... --out /tmp/<작업id>_a1`.
- 시험: `node 02_build/tests/run_all.js`, 필요 시 `node 02_build/tests/net_sim.js`, Playwright(WebGL swiftshader).
- 끝나면 보고: 만든·고친 파일, 확인한 것(명령과 결과), 다른 작업자에게 알릴 것, 남은 문제.

## Z0·D0·T 결과(먼저 끝난 것) — 꼭 참고
- 지도 동기화는 `02_build/app2/js/ui/mapsync.js`(`K.require("a2mapsync")`: syncMap, pushMarkers, applyHighlights, merchantPaths, setLunge, TERR; `C.syncMap` 등으로도 걸림). 배너는 A1, highlight 부분은 A2가 이 파일을 고침.
- CSS: 앱2만 `app2.css` 뒤에 `ux_base → ux_map → ux_hud → ux_panels`. 토큰은 `ux_base.css`(`:root[data-app="app2"]`): --fs-cap/body/ui/num/delta/banner/next/h3/h2, --tap 48, --res-food/prod/gold/cult/sci/happy/neg, --muted-hi, --meta, --tabs-h 64, --next-h 72, --next-seal, --card-w 340, --note-w 420, --drawer-w 360, --bn-k, 칠판 모드 클래스 `a2--chalk`. `app2.css`·`index.tpl.html`은 Z0가 안 건드림(index.tpl.html은 B1 소유).
- 빈 모듈 자리(order.txt에 이미 있음): a2banners(A1) a2lens(A2) a2nextact(B1) a2news·a2undo(B2) a2codex(C2) a2report(C3), `engine/ux.js`(eng.ux).
- 엔진 새 조회(D0 시제품, ENGINE_API.md 13장): `E.nextActions(st,f,{skip})` → {must:[{kind,n,items}] (choice→proposal→research→queue→merchant→unit), soft:[…], end:{turn,season,left,endAt}}, `E.buildPreview(st,f,item)` → {ok,why,cost,turns,pos,queued,delta{food,prod,gold,cult,sci,happy},extra,buy}, `E.incomeGroups(st,f)` → {food:{total,plus[{g,v}],minus[]},…}, `E.suggest(st,f,"tech"|"build"|"policy")`, `E.lessonGoal(st,f,goalId)`, `E.codex(st,f)`, `E.eventArea(st,evId)`. 새 행동 `unitHold{unit,hold}`, `researchGoal{tech}`, `endAt{turn}`.
- 글 W22~W27 키·자리표시자: `02_build/text/IDS_NOTE.md` 맨 아래 "UX 개편 글" 절 + 각 글 파일 `_format`. 코드에서 `C.t("W22.label.research")` 꼴.
- e2e 실행 시 `A2_DIST=/tmp/<id>/app2_문명한국.html A2_SHOTS=/tmp/<id>_shots python3 02_build/tests/a2_e2e.py --only 1366` — A2_SHOTS 안 주면 저장소 스크린샷을 덮어씀.
- 다른 작업자 파일에 필요한 변경은 직접 고치지 말고 보고에 적기(총괄이 전달).
