/* citysheet.js — 고을 정보 블록 (DESIGN.md 8.5, SCHEMA.md 3장 필드)
 *
 * 배치(두 앱 공통 틀):
 *   제목줄(이름·시도·상태 인장) -> 별명 -> [앱2] 산출 5칸 표 -> 특산물 줄 -> 지형 막대 -> 이야기 -> 명소·고을 정보(정의 목록) -> 행동 버튼
 * 원본처럼 "명소 · 명소 · 매 턴 +5"를 한 줄에 섞지 않고, 항목마다 제목이 붙은 정의 목록으로 보여 준다.
 *
 *   citysheet.render(city, opts) -> 노드(.k-cs)         한 번에 전체
 *   citysheet.parts(city, opts)  -> {head, peek, body}  ui.sheet의 head(제목줄)·peek(별명 + opts.action 버튼)·body 로 나눠 쓸 때
 *   citysheet.title / nickname / yields / goods / terrain / story / facts  개별 조각
 *
 * opts
 *   app      "app1"(기본) | "app2"
 *   goods    goods.json 배열 또는 {id: 항목}  — city.goods(id 배열)를 이름·분류로 풀 때
 *   terr     graph.json terr[i] = {p,h,m,M}  (평야·언덕·산지·높은산 비율 0~1)
 *   status   앱1 {stamped:true|false}   앱2 {faction:"hyeonmu"|…|null}
 *   game     앱2 cities[i].game = {food,prod,gold,cult,sci, why:{…}} — 있으면 산출 5칸 표를 넣음
 *   slots    {afterTitle, beforeYields, afterYields, afterGoods, afterTerrain, afterStory, afterFacts, actions}
 *            각 값은 노드 · 문자열 · 배열 · 함수(city)->그것들. 앱2의 수치·근거·시설 칸 등을 끼우는 자리.
 *   show     {goods:true, terrain:true, story:true, facts:true, whyHere:true} 로 일부만 끄기
 *   action   parts().peek 오른쪽에 둘 기본 버튼 노드(답사하기 등)
 *   stampMark  앱1 낙관 안쪽 실루엣 path(24 격자)
 */
K.define("citysheet", (K) => {
  "use strict";
  const I = K.require("icons");
  const el = K.el;

  const POP = ["3만 명 미만", "3만~10만 명", "10만~30만 명", "30만~60만 명", "60만~150만 명", "150만 명 이상"];
  const RAIN = { 3: "비가 많이 내리는 편", 2: "비가 보통이에요", 1: "비가 적게 내리는 편" };
  const TRANSPORT = {
    ktx: "KTX(고속 철도) 정차역", airport: "공항", port: "무역항", hub: "철도·고속도로가 크게 만나요",
    island: "섬이라 배로 가요", bridge: "다리로 육지와 이어진 섬"
  };
  // 앱1(opts.app === "app1")에서만 쓰는 쉬운 말 — 앱2 화면은 그대로
  const A1 = {
    rain: { 3: "비가 많은 편이에요", 2: "비가 알맞게 내려요", 1: "비가 적은 편이에요" },
    ind: { "교통결절": "교통의 중심지", "항만물류": "항구·물류", "바이오": "바이오(생명 과학)", "역사문화": "역사·문화", "밭농사·과수": "밭농사·과일 농사" },
    cat: { "농산": "농산물", "수산": "수산물", "광물·임산": "광물·임산물", "공예": "공예품", "첨단": "첨단 산업" },
  };
  const GRADE_NAME = { "사치": "귀한 물건(문화)", "전략": "전략 물자(부대)" };
  const zoneName = (z) => String(z).replace(/(.)내륙$/, "$1 내륙");
  const GOODS_ICON = { "농산": "food", "과일": "goods-fruit", "수산": "goods-fish", "광물·임산": "goods-ore", "공예": "goods-craft", "공산품": "layer-industry", "첨단": "goods-tech" };
  const YIELDS = [["food", "식량", "food"], ["prod", "생산", "prod"], ["gold", "엽전", "gold"], ["cult", "문화", "culture"], ["sci", "과학", "science"]];
  // 지형 막대 색: 3D 지도의 지형색 계열(앱1 밝게, 앱2는 같은 색상각에서 밝기·채도를 낮춰 물러나게)
  const TERR = [
    { key: "p", name: "평야", fill: "oklch(0.84 0.07 105)", fill2: "oklch(0.62 0.06 105)", pat: "dots" },
    { key: "h", name: "언덕", fill: "oklch(0.74 0.08 125)", fill2: "oklch(0.54 0.06 125)", pat: "hatch" },
    { key: "m", name: "산지", fill: "oklch(0.60 0.07 140)", fill2: "oklch(0.44 0.05 140)", pat: "peaks" },
    { key: "M", name: "높은 산", fill: "oklch(0.46 0.05 150)", fill2: "oklch(0.36 0.04 150)", pat: "solid" }
  ];

  const nodes = (x, city) => {
    if (typeof x === "function") x = x(city);
    if (x == null || x === false) return [];
    if (Array.isArray(x)) return x.flatMap((i) => nodes(i, city));
    if (typeof x === "object" && typeof x.nodeType === "number") return [x];
    return [el("p", { text: String(x) })];
  };
  function slot(name, opts, city) {
    const v = opts.slots && opts.slots[name];
    const n = nodes(v, city);
    if (!n.length) return null;
    return el("div", { class: "k-slot", "data-slot": name }, n);
  }
  const goodsMap = (g) => {
    if (!g) return {};
    if (Array.isArray(g)) { const m = {}; g.forEach((x) => { m[x.id] = x; }); return m; }
    return g;
  };
  const ratio = (n) => Math.round(n * 100);

  /* ---- 제목줄: 이름 · 시도 · 상태 인장 ---- */
  function title(city, opts) {
    opts = opts || {};
    const ui = K.require("ui");
    const app = opts.app || "app1";
    const st = opts.status || {};
    let status;
    if (app === "app2") {
      const fac = st.faction ? ui.FACTIONS[st.faction] : null;
      status = el("span", { class: "k-cs__status" });
      if (fac) { status.innerHTML = ui.seal(st.faction, 24); status.appendChild(el("span", { text: fac.name })); }
      else status.appendChild(el("span", { text: "주인 없는 고을" }));
    } else {
      status = el("span", { class: "k-cs__status" });
      status.innerHTML = ui.stamp({ size: 28, empty: !st.stamped, mark: opts.stampMark, label: st.stamped ? "도장 찍은 고을" : "아직 답사하지 않은 고을", isNew: st.isNew });
      status.appendChild(el("span", { text: st.stamped ? "도장 찍음" : "답사 전" }));
    }
    return el("div", { class: "k-cs__title" }, el("h3", { text: city.name }), el("span", { class: "k-cs__sido", text: city.sido }), status);
  }
  function nickname(city) { return el("p", { class: "k-cs__nick", text: city.nickname ? "「" + city.nickname + "」" : "" }); }

  /* ---- 산출 5칸 표(앱2): 아이콘 · 이름 · 숫자(오른쪽 정렬) · 근거 한 줄 ---- */
  function yields(game, opts) {
    if (!game) return null;
    const why = game.why || {};
    const tb = el("table", { class: "k-yield" });
    tb.appendChild(el("caption", { class: "k-vh", text: "한 턴에 얻는 것" }));
    const body = el("tbody");
    for (const [k, name, ic] of YIELDS) {
      body.appendChild(el("tr", {},
        el("th", { scope: "row" }, el("span", { class: "k-yield__name" }, I.node(ic, 20), name)),
        el("td", { class: "k-yield__val", text: String(game[k] == null ? 0 : game[k]) }),
        el("td", { class: "k-yield__why", text: (why[k] || []).join(" · ") || "근거 없음" })));
    }
    tb.appendChild(body);
    return el("section", { class: "k-cs__sec" }, el("h4", { class: "k-cs__h", text: "이 고을이 내는 것" }), tb);
  }

  /* ---- 특산물 줄: 작은 아이콘 + 이름, 등급은 글자("사치"·"전략") ---- */
  function goods(city, opts) {
    const map = goodsMap(opts && opts.goods);
    const ul = el("ul", { class: "k-goods" });
    for (const id of city.goods || []) {
      const g = map[id];
      const li = el("li", {}, I.node(g ? GOODS_ICON[g.cat] || "f-market" : "f-market", 24), el("span", { text: g ? g.name : id }));
      // 앱1은 게임 등급("사치"·"전략") 대신 분류 이름(답사 수첩과 같은 말)
      if (opts && opts.app === "app1") { if (g && g.cat) li.appendChild(el("span", { class: "k-goods__grade", text: A1.cat[g.cat] || g.cat })); }
      // 앱2: 등급 이름을 도감·독점 화면과 같게("사치" → "귀한 물건(문화)", "전략" → "전략 물자(부대)", 2026-12-08 총괄)
      else if (g && g.grade && g.grade !== "일반") li.appendChild(el("span", { class: "k-goods__grade", text: GRADE_NAME[g.grade] || g.grade }));
      ul.appendChild(li);
    }
    for (const t of city.goodsExtra || []) ul.appendChild(el("li", {}, I.node("f-market", 24), el("span", { text: t })));
    if (!ul.children.length) return null;
    return el("section", { class: "k-cs__sec" }, el("h4", { class: "k-cs__h", text: "특산물" }), ul);
  }

  /* ---- 지형 막대: 무늬 + 이름 + 비율 ---- */
  function patDefs(id) {
    return '<defs>' +
      '<pattern id="' + id + '-dots" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="0.9" fill="oklch(0.24 0.015 60 / 0.55)"/></pattern>' +
      '<pattern id="' + id + '-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V6" stroke="oklch(0.24 0.015 60 / 0.55)" stroke-width="1.2"/></pattern>' +
      '<pattern id="' + id + '-peaks" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0.5 6.5 4 2 7.5 6.5" fill="none" stroke="oklch(0.97 0.01 90 / 0.8)" stroke-width="1.2" stroke-linejoin="round"/></pattern>' +
      '</defs>';
  }
  function swatch(id, t, dark) {
    const fill = dark ? t.fill2 : t.fill;
    const pat = t.pat === "solid" ? "" : '<rect width="16" height="12" fill="url(#' + id + "-" + t.pat + ')"/>';
    return '<svg class="k-terr__sw" width="16" height="12" viewBox="0 0 16 12" aria-hidden="true"><rect width="16" height="12" fill="' + fill + '"/>' + pat + "</svg>";
  }
  function terrain(terr, opts) {
    if (!terr) return null;
    const dark = opts && opts.app === "app2";
    const id = K.uid("tr");
    const tot = (terr.p || 0) + (terr.h || 0) + (terr.m || 0) + (terr.M || 0) || 1;
    const W = 300;
    let x = 0, rects = "";
    const parts = [];
    for (const t of TERR) {
      const v = (terr[t.key] || 0) / tot;
      if (v <= 0) continue;
      const w = v * W;
      rects += '<rect x="' + x.toFixed(2) + '" y="0" width="' + w.toFixed(2) + '" height="20" fill="' + (dark ? t.fill2 : t.fill) + '"/>';
      if (t.pat !== "solid") rects += '<rect x="' + x.toFixed(2) + '" y="0" width="' + w.toFixed(2) + '" height="20" fill="url(#' + id + "-" + t.pat + ')"/>';
      if (x > 0) rects += '<path d="M' + x.toFixed(2) + ' 0V20" stroke="var(--line)" stroke-width="1"/>';
      x += w;
      parts.push({ t, v });
    }
    // 반올림 합이 100이 되게(예: 부산 38+63=101 → 37+63): 내림한 뒤 나머지가 큰 것부터 1씩 더함
    const fl = parts.map((p) => Math.floor(p.v * 100 + 1e-9));
    let left = 100 - fl.reduce((a, b) => a + b, 0);
    parts.map((p, i) => [p.v * 100 - fl[i], i]).sort((a, b) => b[0] - a[0]).forEach((q) => { if (left > 0) { fl[q[1]]++; left--; } });
    parts.forEach((p, i) => { p.pct = fl[i]; });
    const desc = parts.map((p) => p.t.name + " " + p.pct + "%").join(", ");
    const wrap = el("section", { class: "k-cs__sec k-terr" });
    wrap.appendChild(el("h4", { class: "k-cs__h", text: "땅의 생김새" }));
    const box = el("div", { class: "k-terr__bar" });
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' 20" preserveAspectRatio="none" role="img" aria-label="' + K.esc("땅의 생김새: " + desc) + '">' + patDefs(id) + rects + "</svg>";
    wrap.appendChild(box);
    const lg = el("ul", { class: "k-terr__legend" });
    for (const p of parts) {
      const li = el("li");
      li.innerHTML = swatch(id, p.t, dark);
      li.appendChild(el("span", { text: p.t.name + " " + p.pct + "%" }));
      lg.appendChild(li);
    }
    wrap.appendChild(lg);
    return wrap;
  }

  function story(city, opts) {
    if (!city.story) return null;
    const s = el("section", { class: "k-cs__sec" }, el("h4", { class: "k-cs__h", text: "이야기" }), el("p", { class: "k-cs__story", text: city.story }));
    if (city.whyHere && (!opts || !opts.show || opts.show.whyHere !== false)) s.appendChild(el("p", { class: "k-cs__why", text: "이 자리에 있는 까닭: " + city.whyHere }));
    return s;
  }

  /* ---- 정의 목록: 명소 · 유산 · 축제 · 기후 · 인구 · 산업 · 교통 · 연구 ---- */
  function facts(city, opts) {
    const dl = el("dl", { class: "k-dl" });
    const a1 = !!(opts && opts.app === "app1");
    const rows = [];                              // 같은 제목(예: 세계유산 둘)은 한 줄로 모음
    const row = (t, d) => {
      if (d == null || d === "" || (Array.isArray(d) && !d.length)) return;
      const list = Array.isArray(d) ? d : [d];
      const hit = rows.find((r) => r[0] === t);
      if (hit) hit[1].push(...list); else rows.push([t, list.slice()]);
    };
    for (const s of city.sights || []) row(s.kind, s.name);
    for (const h of city.heritage || []) row(h.unesco ? "세계유산" : "문화유산", h.name);
    row("축제", city.festival);
    row(a1 ? "주요 지형" : "땅", city.landform);
    row("강", city.rivers);
    row("바다", city.sea ? city.sea + "에 닿아요" : "바다에 닿지 않아요");
    const cl = [];
    if (city.climateZone) cl.push(a1 ? zoneName(city.climateZone) + " 지역" : city.climateZone + " 지역");
    if (city.rainClass) cl.push(a1 ? A1.rain[city.rainClass] : RAIN[city.rainClass]);
    if (city.snowy) cl.push("겨울에 눈이 많아요");
    row("기후", a1 ? cl.join(" · ") : cl.join(", "));
    row("인구", city.popClass ? POP[city.popClass - 1] : "");
    row("산업", (city.industry || []).slice(0, 4).map((x) => (a1 && A1.ind[x]) || x));
    row("교통", (city.transport || []).map((t) => TRANSPORT[t] || t));
    row("연구", city.science);
    for (const [t, list] of rows) dl.append(el("dt", { text: t }), el("dd", { text: list.join(" · ") }));
    if (!dl.children.length) return null;
    return el("section", { class: "k-cs__sec" }, el("h4", { class: "k-cs__h", text: "고을 정보" }), dl);
  }

  /* ---- 엿보기 줄: 별명 + (오른쪽) 기본 버튼 한 개 ---- */
  function peek(city, opts) {
    const r = el("div", { class: "k-cs__peek" }, nickname(city));
    if (opts && opts.action) r.appendChild(opts.action);
    return r;
  }

  /* ---- 조립 ---- */
  function bodyOf(city, opts) {
    const show = Object.assign({ goods: true, terrain: true, story: true, facts: true }, opts.show || {});
    const app = opts.app || "app1";
    const body = el("div", { class: "k-cs" });
    const add = (n) => { if (n) body.appendChild(n); };
    add(slot("afterTitle", opts, city));
    add(slot("beforeYields", opts, city));
    if (app === "app2" && opts.game) add(yields(opts.game, opts));
    add(slot("afterYields", opts, city));
    if (show.goods) add(goods(city, opts));
    add(slot("afterGoods", opts, city));
    if (show.terrain) add(terrain(opts.terr, opts));
    add(slot("afterTerrain", opts, city));
    if (show.story) add(story(city, opts));
    add(slot("afterStory", opts, city));
    if (show.facts) add(facts(city, opts));
    add(slot("afterFacts", opts, city));
    add(slot("actions", opts, city));
    return body;
  }
  /** ui.sheet 용: head = 제목줄, peek = 별명(+ opts.action 버튼), body = 나머지 */
  function parts(city, opts) {
    opts = opts || {};
    return { head: title(city, opts), peek: peek(city, opts), body: bodyOf(city, opts) };
  }
  function render(city, opts) {
    opts = opts || {};
    const root = el("article", { class: "k-cs", "aria-label": city.name + " 고을 정보" });
    root.append(title(city, opts), nickname(city), ...Array.from(bodyOf(city, opts).childNodes));
    return root;
  }

  return { render, parts, peek, title, nickname, yields, goods, terrain, story, facts, POP, GOODS_ICON, A1, zoneName };
});
