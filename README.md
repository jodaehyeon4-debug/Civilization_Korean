# 문명: 한국

전국 167개 시·군 지도 위에서 네 세력(현무·청룡·백호·주작)이 겨루는 문명식 전략 게임이에요. 초등 5~6학년 사회 「국토」 단원과 시·군 특산물·명소 학습에 맞춰 만들었어요.

- **바로 하기:** 이 저장소의 GitHub Pages 주소, 또는 `index.html`을 내려받아 브라우저로 열기
- 한 파일(`index.html`)에 게임 전체가 들어 있어요. three.js만 cdnjs에서 불러요.

## 놀이 방법
- 사람 1 + AI 3(기본), 한 기기로 2~4명 함께하기(핫시트)
- 판 길이: 30분 수업(18턴) · 45분 수업(30턴) · 길게(45턴)
- 승리 5가지: 정복 · 과학 · 문화 · 경제 · 점수
- 특산물 45종 무역로, 상인(보부상·객주·개항장 상단), 기술 24, 문화 정책·유산, 외교, 사건
- 편의 기능: 다음 행동 인장(E), 고을 현판, 렌즈(1~4), 같은 턴 되돌리기(Ctrl+Z), 소식함(N), 전황 일지(L), 칠판 모드(교실 TV)

## 온라인 방
온라인 방(교사 기기에서 방 만들기 → 학생 기기 참가)은 claude.ai 아티팩트의 room 기능을 써서, claude.ai에서 열 때만 동작해요. GitHub Pages에서는 혼자 하기·핫시트로 쓰세요.

## 소스
`source/`에 빌드 소스가 있어요(앱1 「국토 답사첩」과 함께 씀).
- 빌드: `python3 source/02_build/build.py` → `dist/app1_답사첩.html`, `dist/app2_문명한국.html`
- 시험: `node source/02_build/tests/run_all.js`, `python3 source/scripts/integrity_check.py`
- 기획·검토 문서: `source/01_plan.md`, `source/07_ux_plan.md`, `source/DESIGN.md`, `source/0*_review*.md`

## 자료 출처
- 시·군 경계: 통계청 공개 행정구역 경계(southkorea/southkorea-maps)
- 아이디어: atlas-civil(우리 땅 문명 탐험대)에서 출발해 코드·글은 새로 작성
- 2026-07-01 출범한 전남광주통합특별시 반영(시·도 16개)
- 지형 높이는 주요 산·평야 위치로 만든 근사 모형이에요.
