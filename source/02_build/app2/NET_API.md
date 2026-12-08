# 「문명: 한국」 네트워크·좌석 API (UI 담당용) — A2-6

파일: `app2/js/net/hotseat.js`(공통 바탕 `net.base` + 혼자/한 기기 `net.local`), `app2/js/net/room.js`(온라인 방 `net.room`, 압축 `net.codec`, 유실 모의 `net.lossy`, 정면 묶음 `net`).
build 순서: engine/* 다음에 `net/hotseat.js` → `net/room.js` (K.define는 지연 실행이라 순서가 바뀌어도 require 시점에만 있으면 됨).
엔진은 `K.require("engine")`을 쓰며, **UI가 먼저 `E.init(...)`을 불러 둬야 한다**(손님도 받은 상태를 `E.hash`로 검증함).

```js
var net = K.require("net");
net.onlineAvailable().then(function (ok) { onlineButton.hidden = !ok; });   // room 없으면 false(최대 11초)
var ses = net.create("local" | "hotseat" | "host" | "guest", opts);
ses.on("state", function (d) { draw(d.state, d.events); });
ses.start();
```

## 1. 정면 묶음 `net`

| 함수 | 설명 |
|---|---|
| `net.onlineAvailable()` | `Promise<bool>`. `claude.use("room")`가 null이 아니면 true. 한 번만 묻고 기억. **false면 [함께 하기: 온라인 방] 메뉴를 숨긴다.** |
| `net.getRoom()` | `Promise<room|null>` (내부·시험용) |
| `net.create(mode, opts)` | 세션(아래 3장). mode: `"local"`(사람1+AI3, 혼자 하기·튜토리얼) `"hotseat"`(한 기기 번갈아) `"host"`(방 만들기) `"guest"`(코드로 들어가기) |
| `net.makeCode()` | 새 방 코드 `{code:"바다 37", name:"ngf-0537"}` (낱말 24개 × 숫자 2자리(2~9) = 4글자) |
| `net.parseCode(text)` | 사용자가 친 글 → `{code, name}` 또는 `null`(빈칸 무시, "바다37"·"바다 37" 모두 됨) |
| `net.codeWords()` | 코드 낱말 목록(입력 도우미·자동 완성용) |
| `net.lossy(room, {drop, dup, delay:[min,max], seed})` | 메시지 유실 모의 감싸기(시험 스위치). 주소에 `?netdrop=30`이 있으면 온라인 세션이 자동으로 30% 버림 모드로 돈다 |
| `net.TEXT` | 상태 코드 → 기본 안내 문구(해요체). UI가 W21 글로 바꿔 써도 됨 |
| `net.SAVE_KEYS` | `{local:"ngf1.save.solo", hotseat:"ngf1.save.hotseat", host:"ngf1.save.host"}` |

## 2. `opts`

공통
| 키 | 기본 | 뜻 |
|---|---|---|
| `seats` | 아래 | `[{faction, kind:"human"|"ai", name, diff}]` 2~4개. local 기본 = 0번 사람 + AI 3 |
| `seed` `gameMode` `preset` `difficulty` | 무작위·`"standard"`·`"sabang"`·`"normal"` | `E.newGame`에 그대로(`gameMode` → `mode`) |
| `resume` | — | `E.load(text)`의 결과(`{ok, state}`)나 저장 객체(`{fmt:"ngf-save", state, net?}`)나 상태 자체. 주면 새 판 대신 이어 하기 |
| `aiDelay` | 700 | AI 좌석 차례를 시작하기 전 쉬는 시간(ms) — 이 사이에 UI가 직전 연출을 끝냄. `ses.pauseAI(true)`로 멈춤 |
| `saveKey` | 모드별(`SAVE_KEYS`), 튜토리얼은 `null` | 매 턴 끝마다 저장할 키. `null`이면 저장 안 함 |
| `engine` `clock` `store` | `K.require(...)`·`Date.now/setTimeout` | 시험용 주입 |

host 전용
| 키 | 기본 | 뜻 |
|---|---|---|
| `name` | "선생님" | 호스트 이름(12자) |
| `code` | 새로 만듦 | `{code, name}`(makeCode/parseCode 결과). 이어 하기면 저장된 코드 |
| `seatPlan` | `["host","open","open","open"]` | 좌석별 `"host"`(이 기기 사람) `"open"`(손님 자리, 아무도 없으면 시작할 때 AI) `"ai"`. 호스트가 직접 안 두면 `"host"`를 빼면 됨(관전 호스트) |
| `lateJoin` | true | 판 도중 들어온 손님이 **주인이 한 번도 없던** AI 좌석을 고르면 사람으로 바꿔 줌 |
| `turnLimitSec` | 0 | 손님 차례 제한(0 = 없음). 넘으면 호스트가 그 좌석 턴을 끝냄 |
| `room` | `net.getRoom()` | 시험용 가짜 room |
| `sim` | — | `{drop:0.3, dup:0.1, delay:[20,400]}` 유실 모의 |

guest 전용: `code`(parseCode 결과, 필수), `name`, `want`(처음 원하는 좌석, 기본 -1), `room`, `sim`.

## 3. 세션 `ses`

속성(읽기 전용으로 다룰 것)
| 이름 | 뜻 |
|---|---|
| `mode` / `role` | 만든 mode / `"local"` `"host"` `"guest"` (손님이 이어 하기를 누르면 `"host"`로 바뀜) |
| `state` | 지금 보여 줄 엔진 상태(손님은 호스트가 보낸 **절대 상태**). 판 전(대기실)에는 null |
| `ver`, `ep` | 상태 판 번호, 호스트 세대(온라인) |
| `seats` | `[{seat, faction, kind:"human"|"remote"|"ai"|"open", plan, name, mine, host, online, lost}]` — 이름은 남이 친 글이므로 **반드시 textContent/esc** |
| `mySeat` | 이 기기 사람이 두는 좌석(local=사람 좌석, hotseat=지금 차례인 사람 좌석, 손님=배정된 좌석, 관전 -1) |
| `viewSeat` | 안개·정보를 그릴 기준 좌석(hotseat는 넘김 화면을 지난 사람). -1이면 관전(전체 공개 여부는 UI가 정함) |
| `hidden` | hotseat: 넘김 화면 중 → **지도·패널을 가려야 함**. 이때 `send`는 거절(`hidden`) |
| `status` | `{phase, role, conn, code, codeName, emitOk, hostOk, peers, why, msg, cfg?, actVia?}` (5장). `code`는 화면에 보여 줄 "바다 37", `codeName`은 room 이름 |

메서드
| 이름 | 설명 |
|---|---|
| `on(evt, fn)` → `off()` | 아래 4장 |
| `start()` | local/hotseat: 판 시작(첫 `state`·`handoff` 발생, AI 차례면 예약). host: 대기실에서 판 시작(빈 open 좌석 → AI). guest: 아무것도 안 함 |
| `send(action)` → `Promise<{ok, why?}>` | 내 좌석 행동. `f`는 자동으로 `mySeat`. local/host는 곧바로 `E.apply`, 손님은 호스트에 요청하고 **호스트가 처리해 그 결과 상태가 도착했을 때** resolve(거절이면 `{ok:false, why}`, 15초 무응답 `timeout`). why는 ENGINE_API 3장 코드 + `notYourSeat` `hidden` `notReady` `badAction` `spectator` |
| `canAct()` | 지금 내가 둘 수 있나(내 좌석 차례, 가림 아님, 판 진행 중) |
| `ready()` | hotseat 넘김 화면의 [시작] → `hidden=false`, `handoff` 끝 |
| `pauseAI(bool)` | AI 차례 자동 진행 멈춤/재개(연출이 길 때) |
| `leave()` | 방 나가기·타이머 정리(호스트는 손님에게 "방을 닫았어요" 알림). local도 타이머 정리 |
| 대기실(손님) `chooseSeat(i)` / `setName(n)` | 원하는 좌석(-1 = 관전), 이름 |
| 호스트 `assignSeat(seat, "ai"|"open"|"host")` | 선생님이 좌석을 직접 바꿈(판 중 "ai"면 바로 AI, 사람이 있던 자리는 비움) |
| 호스트 `configure({gameMode, preset, difficulty, seed, seatPlan})` | 대기실에서 설정 바꾸기(손님 대기실 화면에 `status.cfg`로 보임) |
| 손님 `takeOver()` | `status.phase==="hostLost"`일 때 [이 기기에서 이어 하기] → 이 기기가 마지막 상태로 호스트가 됨(ep+1) |

## 4. 이벤트

| evt | 데이터 | 언제 |
|---|---|---|
| `state` | `{state, events, cause, ver, seat?, actions?, gap?}` | 상태가 바뀔 때마다. cause: `"start"` `"local"`(내 행동) `"remote"`(손님 행동, 호스트에서) `"ai"`(AI 한 턴 — `actions`를 하나씩 `E.apply`로 재생하면 연출 가능) `"seat"`(좌석 사람↔AI) `"sync"`(손님이 받은 절대 상태; events는 호스트가 실어 보낸 최근 이벤트, 놓친 판이 있으면 `gap:true` → 연출 생략하고 그냥 그리기) `"timeout"` |
| `seats` | `seats` 배열 | 좌석·이름·연결 상태가 바뀔 때 |
| `status` | `status` | 연결·단계·호스트 상태가 바뀔 때 |
| `handoff` | `{seat, name, faction}` | hotseat: 다른 사람 차례가 됨 → 넘김 화면 띄우고 `ready()` 기다림 |
| `reject` | `{why, action}` | 내 요청이 거절됨(손님: 호스트의 rej) → 짧은 띠 |
| `error` | `{code, msg}` | `noRoom` `joinFailed` `needEditor` `badState` 등 |
| `saved` | `{key, ok}` | 자동 저장 결과 |

## 5. `status.phase`와 `why`(안내 문구는 `net.TEXT[why]`)

| phase | 뜻 |
|---|---|
| `connecting` | 방 연결 중 |
| `lobby` | 대기실(좌석 고르기). 손님은 `status.cfg`로 판 설정을 봄 |
| `game` | 판 진행 |
| `over` | 판 끝(`state.winner`) |
| `hostLost` | 손님: 호스트가 20초 넘게 안 보임 → [이 기기에서 이어 하기](`takeOver`) |
| `closed` | 호스트가 방을 닫음 / 내가 나감 |
| `error` | 연결 불가(`why` 참고) |

why: `fallback`(호스트가 이벤트를 못 보내 presence로 느리게 보냄 — 대기실 띠 "선생님 기기에서 만들면 더 빨라요") · `needEditor`("방은 선생님 기기(편집 권한)에서 만들어 주세요") · `hostWaiting`(호스트 신호가 잠깐 끊김) · `hostLost` · `hostClosed` · `notFound`(그 코드의 방이 안 보임, 계속 기다림) · `codeBusy` · `reconnecting` · `noRoom` · `joinFailed`.
손님이 `act`를 못 보내는 Viewer면 `status.actVia = "presence"`(정상 동작 — 표시 불필요, 요청이 조금 느릴 뿐).

## 6. 동기화 규칙(요약 — 구현 세부는 room.js 머리말)
- **호스트만 `E.apply`·`E.ai.runTurn`** 을 부른다. 상태가 바뀌면(최소 300ms 간격으로 묶어) `{s:상태, rec:최근 이벤트, acks}`를 JSON → deflate(가능하면) → base64 → 3000자 조각으로 나눠 `st` topic으로 보냄. 조각마다 `ep, ver, h(E.hash), n, i`.
- 손님은 조각을 모아 풀고 `E.hash`가 `h`와 같을 때만 받아들임. 더 오래된 판(ep, ver)은 버림. 모자란 조각은 presence `need`로 다시 달라고 함; 호스트는 presence `have`가 뒤처진 손님에게 다시 보냄(1초 간격).
- 손님 행동은 presence `pend`(최근 미처리 요청 목록 `{s, a}`)에 늘 실려 있고, 보낼 수 있으면 `act` topic으로도 보냄. 호스트는 `(cid, sn)`별 처리 번호 `acks`로 중복을 버리고, 순서대로 그 손님 **좌석의 행동으로만**(`f` 덮어씀) 적용.
- 호스트가 `st`를 못 보내면(`not_permitted`) 상태 조각을 presence `fb`에 돌려 가며 실음(느림). presence도 안 되면 `needEditor`.
- 좌석 주인은 `cid`(기기 localStorage `ngf1.net.cid`)와 platform `by`로 기억 → 새로고침해도 같은 좌석으로 돌아옴. 연결이 20초 끊긴 좌석은 `{type:"seat", kind:"ai"}`, 돌아오면 `kind:"remote"`.
- 아티팩트 선언: `capabilities: {room: {topics: {act: "interact"}}}` (`st`·`ping`은 편집자 전용 그대로). 새 페이지면 publish 뒤 declare_capabilities.
- **호스트 믿기 규칙**: presence는 누구나 꾸밀 수 있으므로, 손님은 관리자 전용 topic(`st`·`ping`)을 실제로 보낸 peer(= 플랫폼이 편집자임을 보증)를 "증명된 호스트"로 삼고 그쪽을 먼저 따른다. 호스트는 5초마다 `ping`. 증명된 호스트는 증명 안 된 호스트에게 절대 물러나지 않는다. 증명 안 된 호스트끼리(학생 기기의 이어 하기)는 ep 큰 쪽, 같으면 peer 작은 쪽.
- **이어 하기 뒤 호스트 바뀜**(2026-12-07): 손님이 따르는 호스트가 바뀌면(동시 이어 하기에서 물러남 등) 판 번호 비교를 새로 시작하고, 새 호스트의 상태가 올 때까지 `canAct()` = false·`send` → `{ok:false, why:"notReady"}`(보통 1초 안). 옛 호스트 좌석은 이어 한 즉시 AI.
- 시간 값(room.js `T`): 방송 최소 간격 300ms, 조각 emit 간격 45ms, 다시 보내기 800ms(전체)/450ms(조각), 호스트 끊김 판정 20초(3초부터 `hostWaiting` 띠), 좌석 AI 전환 20초, 요청 시간 초과 15초.
- 크기: 상태 JSON 18~35KB → deflate+base64 4~7천 자 → 2~3조각. CompressionStream이 없으면 base64만(9~16조각, 그래도 동작).
- 보안 한계(교실용으로 받아들임): 손님은 전체 상태를 받으므로 개발자 도구로 남의 안개 속을 볼 수 있음. `user` capability를 선언하지 않으면 좌석 되찾기는 기기 cid로만 확인 → 같은 cid를 꾸민 사람이 **끊긴** 좌석을 가져갈 수 있음(앉아 있는 좌석은 못 뺏음). `user: {}`를 선언하면 플랫폼 `by`로 확인해 막힘(코드는 이미 by를 씀).

## 7. UI가 꼭 지킬 것
1. 남이 보낸 이름·문자는 textContent로만. `seats[].name`은 이미 12자·제어문자 제거했지만 HTML로 넣지 말 것.
2. 손님 화면은 `send` 후 상태가 올 때까지 해당 버튼을 "보내는 중"으로(보통 0.3~1초).
3. 손님도 전체 상태를 받는다 → 안개는 `E.fog(state, viewSeat)`로 그려서 가릴 것.
4. hotseat `hidden` 동안 지도·패널·제안·일지를 가리고 넘김 화면만.
5. `state` 이벤트 `cause:"ai"`일 때 연출은 `aiDelay` 안에 끝내거나 `pauseAI(true)` → 끝나면 `pauseAI(false)`.
