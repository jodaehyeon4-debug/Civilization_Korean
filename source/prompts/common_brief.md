# 공통 브리핑 (모든 하위 에이전트용)

당신은 멀티모델 파이프라인 3단계(구현·데이터·글) 담당 중 하나입니다. 한국어로 일하세요.

## 프로젝트
초등 5~6학년용 웹앱 두 개(같은 3D 헥스 한국 지도 167개 시·군 공유):
- 앱1 「국토 답사첩」 — 국토 탐험·학습(답사·퀴즈·안개·교통 6단계·지도 레이어 7종·탐구 카드·임무·수첩·교사 화면).
- 앱2 「문명: 한국」 — 4세력(사람1+AI3, 핫시트·온라인 방) 문명식 전략 게임(특산물 무역·상인 제도·문화·과학·외교·전투).
사용자(초등 교사)의 핵심 요구: ① 원본(atlas-civil)의 **"클로드가 만든 티 나는 UI"를 철저히 없앨 것** ② 원본의 3D 지도 느낌은 유지 ③ 실제 대한민국 도시 특성을 반영한 문명 요소 ④ 원본보다 훨씬 풍부하게.

## 반드시 읽을 문서 (경로: /home/claude/pipeline/korea-civ/)
- `00_brief.md` — 개요·인터뷰 답변·아티팩트 제약(단일 HTML, cdnjs만, data: 이미지만, alert 금지, localStorage try/catch).
- `01_plan.md` — 두 앱 기획서(당신 작업에 해당하는 장 + 공통 구조 C1~C4는 꼭).
- `DESIGN.md` — 디자인 시스템과 금지 목록(UI를 만지는 작업이면 전부).
- `02_build/data/SCHEMA.md` — 데이터 형식(데이터 작업이면 전부).

## 공통 규칙
- 파일은 01_plan.md C1 폴더 구조의 경로에 저장. 다른 에이전트가 동시에 다른 파일을 쓰고 있으니 **맡은 파일만** 만들고 고치세요.
- 원본 저장소(/home/claude/ref/atlas-civil)의 코드·문장·퀴즈 복사 금지(라이선스 없음).
- 글은 해요체, 초등 눈높이, 이모지 금지, 실존 인물·기업 이름 금지(지역 산업은 "자동차 공장", "제철소"처럼 일반 명칭).
- 사실은 널리 알려진 것만. 확실하지 않으면 빼거나 `"check": true`.
- 패키지 설치(pip/npm)는 네트워크가 막혀 있어 안 됩니다. 있는 것만 쓰세요: python3(numpy, matplotlib, PIL, scipy, playwright+chromium), node 22. three.js r128은 로컬 `/home/claude/ref/three/three.js/build/three.min.js`(테스트용; 배포본은 cdnjs `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js`).
- 헤드리스 크롬 WebGL: `chromium.launch(args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"])`.
- 끝나면 만든 파일 목록, 확인한 것(실행·검사 결과), 남은 문제를 짧게 보고하세요.
