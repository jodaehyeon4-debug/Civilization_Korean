# 공통 코드 API 요약 (shared/js) — 앱 작성자용
작성: 각 담당 에이전트 보고를 총괄이 옮김. 세부는 소스와 데모(`demo_map.html`, `demo_ui.html`)를 보라.

## core / store / rng / hexmath / mapdata
- `K.define/require/has`, `K.bus.on(→off)/once/off/emit`, `K.esc`, `K.$`, `K.$$`, `K.el(tag, attrs, ...children)`, `K.clamp/lerp/now/reducedMotion/raf/debounce/uid`, `K.query.has/get`
- `K.require("store")` = safeStore: `get(k,def)`, `set(k,v)→bool`, `del`, `ok`, `ns(prefix)`; 실패 시 bus "store:fail"
- rng: `mulberry32, seed, step(s)→[v,s2], next(state), int, pick, shuffle, chance`
- hexmath: `cellToWorld, worldToCell, offsetToCube, cubeToOffset, distance, neighbors(동,서,북동,북서,남동,남서), corners, EDGE, lonlatToWorld, worldToLonLat` (월드 단위 D=1)
- mapdata: `load({pack,graph})` 또는 `loadFromDom("d-map","d-graph")` → `mapdata.current` { cells, T, units[i].adj/seatCell, unitByKey, unitCells, cellAt, cellNeighbors, `neighbors(i,{land,strait,sea,far,ktx:[ids],air:[ids],detail})`, `bfs(from|[from],{...opts, cost(via,a,b), max})→{dist,prev}` }
  - 지형 코드 6 = 지도 밖 땅(휴전선 북쪽). graph.json: land, strait, sea(+seaSteps), far(check), river(+riverPairs), terr, dom, coast, seas, seatXY, elevMean, latlon, keys
  - KTX·하늘길 이웃은 앱이 routes.json의 고을 id 목록을 넘겨야 함.

## mapview (두 앱이 쓰는 유일한 지도 API)
```
MV.init(el,{quality:"full"|"lite",mode:"3d"|"2d"|"auto",theme:"app1"|"app2",map?,pop?:[popClass×167],label?}) → {mode,quality,theme}
MV.setUnitStyle(id,{fill,fillMix=0.35,paint 0..1,pattern,patStrength,patColor,fog:"hidden"|"seen"|"clear",border:세력|null,roof,ink})
MV.setUnitStyles({id:style}) / MV.resetStyles() / MV.getUnitStyle(id)
MV.paintSweep(id,{ms=600,delay=30,from=0}) → Promise     // 앱1 시그니처(밑그림→채색)
MV.setLayer(name|null,{heightScale,tile(cell,unit,map),unit(id),lines:[Line],marks:[Marker],snow,houses(id)→{n,scale}})
MV.setLines([Line])   // {id, pts:[[lon,lat]]|xy|units:[id], color 토큰|#hex, width=0.35, dash, alpha}
MV.setMarkers([{id,kind,unitId|xy|lonlat,faction,label,glyph,hp 0..10,lift,slot,size,rot,color,moveMs,stamp}])
   // kind: seal(낙관) flag piece(장기알) castle pin badge swords — 같은 id 위치 변경 시 250ms 이동, 새 낙관 160ms 찍힘
MV.registerMarker(kind,{d3:{create,update,dispose,theme},d2:draw(ctx,e,s,h)})
MV.registerGlyph(name,draw(ctx,size))   // icons.js 그림을 장기알·표에 끼울 때
MV.highlight(ids,"select"|"move"|"attack"|"target"|"path"|{ink,lift,pattern,patColor,patStrength})  // null=모두 지움
MV.focus(id,{zoom 0..1,ms}) → Promise
MV.setCameraPreset("all"|"home"|"metro"|"center"|"east"|"southwest"|"southeast"|"jeju"|"ulleung"|{x,z,zoom,tilt,yaw},ms?)
MV.setHome(id) / MV.getView() / MV.setView(v,ms)
MV.onPick(cb(unitId|null,cell)) → off   // bus "map:pick"도 나감
MV.onHover(cb) / MV.setQuality(q) / MV.setTheme(t) / MV.setMode(m)
MV.labels([{id,text,unitId|xy|lonlat,priority,minZoom,kind:"unit"|"region"|"cost"|"note",seal:"hex"|"circle"|"square"|"diamond",sealColor,dy,always}])
MV.setPop(arr) / MV.worldOfUnit(id) / MV.screenOfUnit(id) / MV.tok(name)→"#hex" / MV.stats() / MV.renderer().bench(ms) / MV.destroy()
MV.root  // 키보드 처리를 붙일 요소(role=application, tabindex=0)
```
- **확대 단계·여백·이름표 보조(A1, 07 UX 4.3)** — 앱2가 씀, 앱1은 안 불러도 그대로
  - `MV.zoomBand()` → 0(전국)|1(권역)|2(고을) · `MV.ZOOM_BANDS`(경계 값) · `MV.onZoomBand(cb(band, prev))` → off
  - `MV.setInsets({top,right,bottom,left})` / `MV.getInsets()` — 지도 위에 뜬 판이 가린 px. `focus`가 가운데를 남은 영역으로 잡음(`focus(id,{inset:false})`로 무시). 판을 닫을 때 `setInsets({right:0})` 등으로 되돌릴 것
  - `MV.setTerritoryEmphasis(k | {mix, pat})` — 영토 색 섞기·무늬 배율(전국 보기에서 진하게: 앱2는 Z0 = 3)
  - `MV.setLabelBlockers(fn → [{x0,y0,x1,y1}])` — 배너가 피할 화면 사각형(root 좌표). 배너(kind "banner")만 피함
  - `MV.labelStats()` → `{n, shown, ms, avg, runs}` · `MV.labelsRemeasure()` — 글자 크기가 바뀐 뒤 이름표 크기 다시 재기
  - 이름표 항목 추가 필드: `cls`(추가 클래스), `dy`(px, 아래로 +), `above`(다른 이름표 id 위에 붙음), `pad`(겹침 여백), kind `"banner"` + `bn`/`lod`(labels.js 머리 주석)
- **렌즈 하이라이트(A2·A3, 07 UX 4.6.4)** — 새 스타일은 **음수 `ink`** 로 싣는다(mapview는 그대로 `V.fx[i*4]`=kind, `fx[i*4+1]=1`). render3d·render2d가 같은 뜻으로 그림
  - 디코드: `kind < -0.5` 이면 `k=-kind; code=floor(k+0.001); amt=k-code`. 같은 칸에 여럿이면 나중에 건 이름이 이김
  - `MV.highlight(ids, {name:"dim", ink:-7.35, dim:0.35})` — 7·0.35: 후보 아닌 고을을 먹(theme.bg) 쪽으로 35% (테두리 없음, 3D는 칸 면만)
  - `{name:"cand", ink:-5.12, ring:"dash", ringTok:"accent", lighten:0.12}` — 5·0.12: 행동 후보. 한지(tok.paper) 쪽 12% + 고을 경계에 석황(theme.sel) **점선**
  - `{name:"candBad", ink:-5}` — 5·0: 비용 부족 후보. 밝힘 없이 점선만
  - `{name:"move", ink:-6.12, ring:"solid", ringTok:"accent", lighten:0.12}` — 6·0.12: 이동 가능. 한지 12% + 석황 **실선**(빗금 없음)
  - `"attack"`·`"select"`·`"target"`·`"path"`(양수 1~3)·무늬 스타일(`pattern:"hatch"` 등)은 예전 그대로
  - 2D 크기: cand 점선 `setLineDash([lw*2.2, lw*1.8])` 폭 `lw*1.6`, move 실선 폭 `lw*1.2`, 안쪽 inset `lw`(lw = max(1, 배율×0.035)), 국경 띠 위에 그음. 밑그림(kind 4) 판정은 `kind>3.5 && kind<4.5`
  - 앱2 호출 자리: `app2/js/ui/mapsync.js` applyHighlights(dim은 후보 목록이 바뀔 때만 다시 검) ← `app2/js/ui/lens.js` view()
- **2D 바탕 덮개(F2)**: render2d는 칸 면·무늬·하이라이트·테두리·국경·소품을 화면보다 22% 넓은 오프스크린 캔버스에 그려 두고, 패닝 때는 옮겨 붙이기만 한다(선·표식은 매 프레임). 내용(`update`·setPop·setLayerOpts·setTheme·크기)이나 배율이 바뀌면 0.14초 동안은 바로 그리고 잠잠해지면 다시 만듦 → 채색 연출·확대 애니메이션은 예전과 같음. 끄기(비교용): 주소에 `?nocache2d`. 무늬 결은 덮개 기준이라 덮개를 다시 만들 때 몇 px 밀릴 수 있음.
- 앱이 해야 할 일: `MV.setPop(cities popClass 배열)`, 고을 이름표 `MV.labels(...)` 직접, KTX/하늘길 이웃 id 전달, 장기알·표 그림은 `registerGlyph`로 icons.js 그림 연결.
- **카메라 주의(총괄)**: 전국 화면(zoom 0)은 지도가 작고 평평해 보인다. 사용자는 원본처럼 **가까이 기울어진 입체 화면**을 좋아함 → 게임 시작·평소 화면은 내 고을/세력 근처로 확대(focus zoom 0.6~0.75 정도)한 상태가 기본. 전국 보기는 버튼으로.
- 성능: swiftshader에서 full 4~5fps, lite 16~21fps, 2D 45fps(실기기 GPU 미측정). F2 뒤 2D 패닝: 앱2 1366 약 14 → 54fps(하이라이트 켬 10 → 53), 앱1 35 → 60(같은 기계·같은 조건, 3회 평균). 첫 실행 시 기기 성능을 잠깐 재서 느리면 lite 권하기.

## icons / ui / quiz / citysheet / audio (DESIGN.md 규칙 구현)
- icons: `icon(name,size,label?)`(svg 문자열, 20/24/32), `node, sprite, install, names(), has(n)` — 68종
- ui: `init(), setApp("app1"|"app2"), setTextScale(1|1.15|1.3), live(msg)`
  - 버튼 `btn({label,icon,kind:"primary"|"secondary"|"quiet"|"icon",onClick,disabled,reason,loading,loadingText,pressed,ariaLabel,class,size})`, `action(o)`, `setDisabled(b,on,reason)`, `setLoading`, `setLabel`, `setPressed`
  - 인장 `seal(faction,size,label)`, `sealNode`, `stamp({size,empty,mark,label,isNew})`, `sealButton({faction,label,state:"ready|waiting|busy",progress,onClick})`(.setState), `hexSlot(text)`, `FACTIONS`
  - `list({items:[{id,label,sub,icon,meta,disabled,reason,progress}],selected,onSelect,onBlocked,label,multi})→{el,select,update,selected}`
  - `sheet({title,subtitle,head,peek,body,foot,snap,closable,parent,label,onSnap,onClose,onOpen})` 3단 스냅, 900px 이상 측면 패널
  - `dialog({...})→Promise`, `confirm({title,message,ok,cancel,danger})→Promise<bool>`, `alert`, `prompt` (alert/confirm/prompt 대체)
  - `toast(msg,{kind,ms,action,icon,parent})`, `tabs({tabs:[{id,label,icon,render}],active,onChange,label})`, `bar(v,label)`, `field`, `toggle`, `choice`, `empty`, `errorState`, `loadView({text,progress})`
- quiz: `makeHistory(), record(h,qid,correct), stats(h,pool), forCity(city), fromConcept(list), pick(pool,{history,seed,exclude,filter,count,avoidLast}), pickForCity, pickConcept, shuffle(sq,seed,h), check(sq,i), view(container,sq,{onAnswer,onNext,nextLabel,confirmLabel,meta,keyboard})`
- citysheet: `render(city,opts)`, `parts(city,opts)→{head,peek,body}` — opts: `app, goods, terr, status, game, slots{afterTitle,beforeYields,afterYields,afterGoods,afterTerrain,afterStory,afterFacts,actions}, show, action, stampMark`
- audio: `play(name)`(stamp select correct wrong turn battle), `unlock()`, `setQuiet/isQuiet/quietToggle()`(교실 조용히), `setVolume`
