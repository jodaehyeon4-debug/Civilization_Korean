기획 모델: Opus (high) — 2D 헥스 지도 + 4인 문명 전략 게임(턴·경제·AI·온라인 동기화)이 맞물리는 다중 시스템 설계라서.

# 프로젝트 개요: 우리 국토 두 웹앱 (가칭)

## 요청자
초등 5학년 담임(IB PYP). 학생은 5~6학년.

## 원 요청 (요약)
- 참고: https://taehyeonglim.github.io/atlas-civil/ ("우리 땅 문명 탐험대", 167개 시·군 3D 헥스 지도 + 지리 퀴즈 정복 + AI 대결).
  저장소를 받아 둠: /home/claude/ref/atlas-civil (README.md에 기능 전체 설명). **라이선스 없음 → 코드·퀴즈·도감 문장은 복사 금지.** 아이디어만 참고.
- 사용자 평가: "원본의 가장 큰 단점은 누가 봐도 클로드가 만든 UI(개밤티)". → AI 티 나는 UI를 철저히 없앨 것.
- "실제 문명(Civilization)의 요소를 대거 도입: 특산물을 이용한 무역, 상인 제도, 문화, 과학 등 — 실제 대한민국 도시의 특성을 분석해서." "원본보다 100배 발전시켜."
- 두 개의 웹앱:
  - **앱 1**: 원본을 발전시킨 국토 탐험·학습 웹앱 (시·군 정복 + 퀴즈 + 도감 + 국토 단원 학습).
  - **앱 2**: 지도 바탕의 문명6 같은 전략 게임 — 도시끼리 싸움.

## 인터뷰 답변 (확정)
1. 앱2 대전 방식: **4인용. 기본은 사람 1 + AI 3.** 멀티플레이도 가능하게(빈자리는 AI).
2. 지도 단위: **전국 시·군 167개** (특별·광역시는 1개 단위, 광역시 소속 군 기장·달성·군위·강화·옹진·울주는 별도) — 앱1·앱2 공통.
3. 지도 표현: ~~2D 헥스~~ → **사용자가 정정: 원본의 3D 입체 헥스 지도 디자인이 좋으니 그걸로.** (원본 스크린샷: /mnt/user-data/uploads/282a3951-image.png — 베벨 육각 기둥, 지형별 높이차, 다면체 산봉우리·소나무 숲, 도시 칸 위 작은 집 모형, 수도 칸 금색 테두리, 깊은 남색 바다·얕은 바다 청록, 기울어진 원근 카메라.)
   - 지도(3D 장면)의 느낌은 이 스크린샷을 따른다. 단 **HUD·패널·버튼·카드 UI는 AI 티가 나는 부분**(이모지 아이콘, 알약 버튼, 반투명 둥근 카드)이므로 새로 디자인한다.
   - three.js (cdnjs, 정확한 버전 고정 UMD 빌드, 예: r128 `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js`) + InstancedMesh. 교실 크롬북용 **가벼운 그래픽 모드**(그림자·장식 끔, pixelRatio 1) 스위치 필수. WebGL 실패 시 2D 캔버스 대체 표시.
4. 학습 내용: **5학년 사회 국토 단원 연계(지형·기후·인구·산업·교통 등) + 시·군 특산물·명소 퀴즈**, 그림은 **Higgsfield 일러스트 사용**.

## 제약·환경
- 결과물은 각각 **단일 HTML 아티팩트**(claude.ai 링크로 공유). 외부 스크립트는 cdnjs/jsdelivr/unpkg만, 폰트는 Google Fonts만, 이미지는 data: URI만(원격 이미지 불가), fetch로 외부 호출 불가. alert/confirm/prompt 금지(페이지 안 대화상자로). localStorage는 try/catch로만.
- 앱 2 멀티플레이: 아티팩트 `room` 기능(지금 페이지를 연 사람들끼리 실시간 메시지·presence, 저장 안 됨, 메시지 유실 가능)을 쓸 수 있음. `claude.use("room")`이 null이면 기능 없음 → 한 기기 번갈아(핫시트) + AI로 대체. 호스트가 상태를 갖고 "절대 상태"를 방송하는 구조 권장. 방 이름은 join(name)으로.
- 이미지: Higgsfield로 생성 → 512KB 이하 JPEG로 받아 data URI로 삽입. 한 앱당 이미지 총량 1.5MB 이내 권장. 그림 안에 글자 없음.
- 이 세션엔 agy(Gemini)·baze 도구 없음 → 작문은 Claude 하위 에이전트, 검수는 Fable + 새 Opus.
- 학생 개인정보 없음.

## 이미 준비된 자료
- 지도 데이터: `02_build/data/korea_hex.json` (생성 스크립트 `scripts/gen_map.py`)
  - meta: hexKm=6, pointy-top, odd-r offset(홀수 행이 오른쪽으로 반 칸). 화면 좌표 x = col*D + (row%2? D/2:0), y = row*D*√3/2.
  - units[167]: id, key("31-수원시" 형태, 같은 이름 고성군 2개 구분), name, sido, seat[col,row](중심 칸), tiles(칸 수), adj(육지로 맞닿은 이웃 unit id).
  - straits: 짧은 바다(다리·해협)로 이어진 unit 쌍 18개.
  - cells[5814]: [col,row,terrain,unit,coast,elev10m]. terrain 0큰바다 1얕은바다 2평야 3언덕 4산지 5높은산. unit=-1이면 바다. 지형 고도는 **근사 모형**(주요 산·평야 좌표로 만든 것, 동고서저 반영).
  - 제주시·서귀포시, 울릉군(독도 칸 포함)은 본토와 육지 이웃 없음 → 뱃길 필요.
- 하천 근사 경로: `02_build/data/rivers.json` (한강·북한강·낙동강·금강·영산강·섬진강, [lon,lat]). lon/lat → 화면: x=(lon-124.5)*kx, y=(38.75-lat)*ky (meta.kx, meta.ky, km 단위) 후 hex 좌표와 같은 km 공간.
- 미리보기: /tmp/prev_t.png(지형), /tmp/prev_u.png(시군).
- AI 티 없애기 디자인 스킬(깃헙에서 받음, MIT/Apache):
  - /home/claude/ref/design/cc-skills/skills/frontend-design-deslop/SKILL.md (+ references/slop-checklist.md, artifact-types.md, typography.md, color-oklch.md 등)
  - /home/claude/ref/design/Uncodixfy/SKILL.md
  - /home/claude/ref/design/impeccable/.claude/skills/impeccable/SKILL.md (+ 같은 폴더 reference)
  - /home/claude/ref/design/taste-skill/skills/taste-skill/SKILL.md
  - /home/claude/ref/design/zero-slop/skills/no-slop/SKILL.md
- 시험 생성한 타이틀 그림(Higgsfield, 조선 목판 지도풍): /home/claude/pipeline/korea-civ/02_build/images/test_title.jpg

## 디자인 방향(메인 세션 초안 — 기획에서 확정)
- 원본은 이모지 범벅 + 둥근 카드 + 그라데이션의 전형적 AI UI. 이것을 버린다.
- 앱1: 한국 고지도(대동여지도·목판 지도첩) 세계관 — 한지 위 먹선, 오방색 중 청·적 위주, 목판 각인 같은 도장(낙관) 표식.
- 앱2: 작전 지도·전쟁 상황판 — 먹색 바탕, 단청(뇌록·석간주·황) 포인트, 깃발·인장으로 세력 표시.
- 아이콘은 이모지 대신 직접 그린 한 벌의 SVG(같은 선 굵기·격자).
