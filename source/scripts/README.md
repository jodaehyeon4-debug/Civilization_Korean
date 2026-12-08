# scripts 사용법

모두 `korea-civ/` 폴더에서 실행. python3 표준 + PIL만 씀.

| 순서 | 명령 | 하는 일 |
|---|---|---|
| 1 | `python3 scripts/merge_cities.py` | `02_build/data/bundles/{A..F}.json` 검사 → `data/cities.json`(units id 순, `id` 붙임). 오류가 있으면 안 씀. `--partial`(있는 묶음만), `--force`(오류 무시하고 씀), `--bundles DIR --out PATH`(시험용), `--quiet`(경고 숨김) |
| 2 | `python3 scripts/derive_yields.py` | cities.json에 game 블록(D7, 다른 작업) |
| 3 | `python3 scripts/validate_data.py` | SCHEMA 10장 검사 전부. bundles가 있으면 bundles를, 없으면 cities.json을 검사(`--source bundles|cities`로 지정). goods·enums·concept_quiz·routes·graph도 있으면 검사. `data/check_list.md`(check:true 목록) 씀. 오류가 있으면 종료 코드 1. `--quiet`는 경고를 개수만 |
| - | `python3 scripts/make_images.py` | `02_build/images/*.jpg|png` → 7.2 목표(비율·최대 크기·용량)로 `images/out/*.jpg` + `images/images.json`({이름: data URI}). `--only a1_title …`, `--spec a1_title`(규칙 강제), `--qmax 85`, `--no-crop`, `--dir DIR` |
| 4 | `python3 02_build/build.py` | 단일 HTML 두 개 → `dist/app1_답사첩.html`, `dist/app2_문명한국.html`, 항목별 KB 보고. `--app 1|2`, `--local-three`(three.min.js 인라인, 헤드리스 시험용), `--strict`(빠진 입력이 있으면 실패), `--out DIR` |

## build.py 약속(앱 작성자용)
- 템플릿 `02_build/appN/index.tpl.html`에 자리표시 `<!--BUILD:STYLE-->` `<!--BUILD:DATA-->` `<!--BUILD:THREE-->` `<!--BUILD:SCRIPT-->`를 두면 그 자리에 넣는다. 없으면 STYLE은 `</head>` 앞, 나머지는 `</body>` 앞(DATA→THREE→SCRIPT 순서).
- CSS: `shared/css/base.css` → `components.css` → `appN/appN.css`.
- JS 순서: `appN/order.txt`(한 줄에 `02_build` 기준 경로, 예 `shared/js/core.js`, `#` 주석)가 있으면 그대로. 없으면 01_plan C1 순서(`*_main.js` 맨 끝), 목록 밖 .js는 main 앞에 붙이고 경고.
- 데이터 태그 id: `d-map d-graph d-cities d-goods d-quiz d-routes d-text d-img`. `d-text`는 `text/appN_text*.json`을 맨 위 키로 합친 것(`_`로 시작하는 키는 뺌). `d-img`는 images.json 중 `a1_`/`a2_`로 시작하는 것만.
- three: cdnjs r128 `<script … onerror="window.__noThree=true">`(앱 코드보다 먼저). 앱은 `window.__noThree || typeof THREE === "undefined"`면 2D로.
- 빠진 입력은 경고만 하고 넘어감. 경고: 이미지(d-img, data URI 기준) 1.5MB, 전체 2.5MB(three 인라인 제외).
