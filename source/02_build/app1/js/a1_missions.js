/* a1_missions.js — 국토 지킴이 임무 20개(01_plan 앱1 4.7, id는 IDS_NOTE)
 * 판정은 순수 함수(상태 S + 데이터 D) → node 단위 시험(tests/a1_unit.js)에서 상태를 꾸며 넣고 확인한다.
 *
 *   var M = K.require("a1missions")
 *   M.list                         [{id, group, reward, badge?, check(S,D)→{done, n, need}}]
 *   M.progress(S, D, id)           → {done, n, need}
 *   M.evaluate(S, D)               → 새로 끝난 임무 id 배열(보상 지식을 S에 더하고 S.missions에 기록)
 *   M.ledger(S, D, {onMark})       → 임무 장부 DOM(화면에서만)
 */
K.define("a1missions", function (K) {
  "use strict";
  function st(S) { return S.order; }
  function cityOf(D, u) { return D.cities[u]; }
  function countWhere(S, D, f) {
    var n = 0;
    st(S).forEach(function (u) { if (f(cityOf(D, u), u)) n++; });
    return n;
  }
  function res(n, need) { return { done: n >= need, n: Math.min(n, need), need: need }; }
  function keysToIds(D, keys) { return keys.map(D.id).filter(function (x) { return x !== undefined; }); }

  var BELT = ["26-울산", "37-포항시", "38-창원시", "38-거제시", "36-여수시", "36-광양시"];

  var list = [
    { id: "m_dokdo", group: "영역", reward: 4, badge: "동쪽 끝", check: function (S, D) {
      var u = D.id("37-울릉군"); var a = S.stamped[u] ? 1 : 0; var b = S.marks.dokdo ? 1 : 0; return res(a + b, 2); } },
    { id: "m_marado", group: "영역", reward: 4, badge: "남쪽 끝", check: function (S, D) {
      var u = D.id("39-서귀포시"); return res((S.stamped[u] ? 1 : 0) + (S.marks.marado ? 1 : 0), 2); } },
    { id: "m_baengnyeong", group: "영역", reward: 4, check: function (S, D) {
      var u = D.id("23-옹진군"); return res((S.stamped[u] ? 1 : 0) + (S.marks.baengnyeong ? 1 : 0), 2); } },
    { id: "m_ieodo", group: "영역", reward: 3, check: function (S) {
      return res((S.missions.m_marado ? 1 : 0) + (S.marks.ieodo ? 1 : 0), 2); } },
    { id: "m_sea_area", group: "영역", reward: 2, check: function (S) { return res((S.seaTaps || []).length, 3); } },
    { id: "m_han_river", group: "지형", reward: 4, check: function (S, D) {
      return res(countWhere(S, D, function (c) { return (c.rivers || []).indexOf("한강") >= 0; }), 5); } },
    { id: "m_nakdong_river", group: "지형", reward: 4, check: function (S, D) {
      return res(countWhere(S, D, function (c) { return (c.rivers || []).indexOf("낙동강") >= 0; }), 5); } },
    // 큰 평야: routes.json plains 7곳(김포·김제·나주·논산·김해·평택·철원 — 하천과 평야 레이어 이름표와 같음)의 고을만 인정.
    // 전에는 "landform 평야 또는 곡창"이라 167곳 중 69곳이 해당해 창원처럼 큰 평야가 아닌 고을로도 끝났다(04 검토 3-3).
    { id: "m_plains3", group: "지형", reward: 3, check: function (S, D) {
      var ids = D.plains || [];
      return res(ids.filter(function (u) { return S.stamped[u]; }).length, 3); } },
    { id: "m_mountain3", group: "지형", reward: 3, check: function (S, D) {
      return res(countWhere(S, D, function (c, u) { return D.highMountain.indexOf(u) >= 0; }), 3); } },
    { id: "m_coast3", group: "지형", reward: 3, check: function (S, D) {
      var seen = {};
      st(S).forEach(function (u) { (D.graph.seas[u] || []).forEach(function (s) { seen[s] = 1; }); });
      return res((seen["서"] ? 1 : 0) + (seen["남"] ? 1 : 0) + (seen["동"] ? 1 : 0), 3); } },
    { id: "m_rain_compare", group: "기후", reward: 3, check: function (S, D) {
      var wet = countWhere(S, D, function (c) { return c.rainClass === 3; }) > 0 ? 1 : 0;
      var dry = countWhere(S, D, function (c) { return c.rainClass === 1; }) > 0 ? 1 : 0;
      return res(wet + dry, 2); } },
    { id: "m_snow_region", group: "기후", reward: 2, check: function (S, D) {
      return res(countWhere(S, D, function (c) { return c.climateZone === "영동"; }), 2); } },
    { id: "m_pop_compare", group: "인구", reward: 4, check: function (S) {
      var p = S.popTaps || { hi: [], lo: [] };
      return res(Math.min(5, p.hi.length) + Math.min(5, p.lo.length), 10); } },
    { id: "m_new_town", group: "인구", reward: 2, check: function (S, D) {
      return res(countWhere(S, D, function (c) { return (c.industry || []).indexOf("신도시") >= 0; }), 2); } },
    { id: "m_southeast_belt", group: "산업", reward: 5, check: function (S, D) {
      var ids = keysToIds(D, BELT); return res(ids.filter(function (u) { return S.stamped[u]; }).length, 4); } },
    { id: "m_hightech3", group: "산업", reward: 3, check: function (S, D) {
      return res(countWhere(S, D, function (c) { return (c.industry || []).some(function (t) { return t === "전자·반도체" || t === "바이오"; }); }), 3); } },
    { id: "m_goods_market", group: "산업", reward: 3, check: function (S, D) {
      var cats = {};
      (S.goods || []).forEach(function (g) { var x = D.goodsById[g]; if (x) cats[x.cat] = 1; });
      return res(Object.keys(cats).length, 5); } },
    { id: "m_gyeongbu", group: "교통", reward: 5, check: function (S, D) {
      var line = D.ktxLines.filter(function (l) { return l.id === "ktx_gyeongbu"; })[0];
      if (!line) return res(0, 1);
      var seoul = D.id("11-서울");
      var ids = line.ids.slice(Math.max(0, line.ids.indexOf(seoul)));
      return res(ids.filter(function (u) { return S.stamped[u]; }).length, ids.length); } },
    { id: "m_ports3", group: "교통", reward: 3, check: function (S, D) {
      return res(D.ports.filter(function (u) { return S.stamped[u]; }).length, 3); } },
    { id: "m_seals5", group: "종합", reward: 5, check: function (S) { return res(Object.keys(S.seals || {}).length, 5); } },
  ];
  // 임무를 끝내면 함께 열리는 탐구 카드(01_plan 4.6 "임무로도 열림")
  var CARD_OF = {
    m_han_river: "11-서울", m_plains3: "35-김제시", m_mountain3: "32-태백시", m_snow_region: "32-평창군", m_southeast_belt: "26-울산",
    m_hightech3: "37-구미시", m_gyeongbu: "25-대전", m_ports3: "21-부산", m_new_town: "29-세종", m_coast3: "36-신안군", m_nakdong_river: "37-포항시",
  };
  var byId = {};
  list.forEach(function (m) { byId[m.id] = m; });

  function progress(S, D, id) { return byId[id].check(S, D); }
  function evaluate(S, D) {
    var out = [];
    // 임무 하나가 다른 임무 조건이 될 수 있으므로(마라도 → 이어도) 두 번 돈다
    for (var pass = 0; pass < 2; pass++) {
      list.forEach(function (m) {
        if (S.missions[m.id]) return;
        if (m.check(S, D).done) {
          S.missions[m.id] = S.day;
          S.kEarned += m.reward;
          out.push(m.id);
          var ck = CARD_OF[m.id];
          if (ck && D.cardKeys.indexOf(ck) >= 0 && !S.cardsOpen[ck]) S.cardsOpen[ck] = S.day;
        }
      });
    }
    return out;
  }

  var MISSION_PIC = {
    m_coast3: { img: "a1_inq_mudflat", alt: "서해 갯벌에서 조개를 캐는 사람들과 바닷가 염전, 섬을 잇는 다리를 그린 목판화풍 그림" },
  };

  /* ---------- 장부 화면 ---------- */
  function ledger(S, D, o) {
    o = o || {};
    var ui = K.require("ui"), I = K.require("icons"), el = K.el;
    var W5 = D.text.W5 || {};
    var wrap = el("div", { class: "a1-ledger" });
    var groups = [];
    list.forEach(function (m) { if (groups.indexOf(m.group) < 0) groups.push(m.group); });
    var doneN = list.filter(function (m) { return S.missions[m.id]; }).length;
    wrap.appendChild(el("p", { class: "a1-ledger__sum" }, "끝낸 임무 ", el("b", { class: "k-num", text: String(doneN) }), " / " + list.length));
    groups.forEach(function (g) {
      var sec = el("section", { class: "a1-ledger__g" }, el("h4", { class: "a1-ledger__h", text: g }));
      var ul = el("ul", { class: "a1-ledger__list" });
      list.filter(function (m) { return m.group === g; }).forEach(function (m) {
        var w = W5[m.id] || { title: m.id, guide: "", done: "" };
        var p = m.check(S, D);
        var done = !!S.missions[m.id];
        var li = el("li", { class: "a1-mission" + (done ? " is-done" : ""), "data-mission": m.id });
        var lead = el("span", { class: "a1-mission__lead" });
        lead.innerHTML = done ? ui.stamp({ size: 28, label: "끝냄" }) : ui.stamp({ size: 28, empty: true });
        var main = el("div", { class: "a1-mission__main" },
          el("p", { class: "a1-mission__t", text: w.title }),
          el("p", { class: "a1-mission__g", text: done ? w.done : w.guide }));
        // 끝낸 임무 가운데 그림이 있는 것(세 바다: 서해 갯벌·염전)은 장부에 그림을 붙여 준다
        var pic = MISSION_PIC[m.id];
        if (done && pic && o.img && o.img[pic.img]) main.appendChild(el("figure", { class: "a1-fig a1-mission__fig" }, el("img", { src: o.img[pic.img], alt: pic.alt, loading: "lazy" })));
        if (!done) {
          var bar = ui.bar(p.n / p.need, w.title + " 진행");
          main.appendChild(el("div", { class: "a1-mission__prog" }, bar, el("span", { class: "k-num a1-mission__n", text: p.n + " / " + p.need })));
        }
        var meta = el("span", { class: "a1-mission__meta" }, I.node("knowledge", 20), el("span", { class: "k-num", text: "+" + m.reward }));
        li.append(lead, main, meta);
        if (!done && o.onMark && /^m_(dokdo|marado|baengnyeong|ieodo)$/.test(m.id)) {
          var mk = m.id.slice(2);
          var unlocked = mk === "ieodo" ? !!S.missions.m_marado : !!S.stamped[D.id({ dokdo: "37-울릉군", marado: "39-서귀포시", baengnyeong: "23-옹진군" }[mk])];
          main.appendChild(ui.action({ kind: "secondary", label: "표식 살펴보기", icon: "locate", disabled: !unlocked,
            reason: mk === "ieodo" ? "필요: 마라도 임무 먼저" : "필요: " + ({ dokdo: "울릉군", marado: "서귀포시", baengnyeong: "옹진군" }[mk]) + " 도장",
            onClick: function () { o.onMark(mk); } }));
        }
        ul.appendChild(li);
      });
      sec.appendChild(ul);
      wrap.appendChild(sec);
    });
    return wrap;
  }

  return { CARD_OF: CARD_OF, list: list, byId: byId, progress: progress, evaluate: evaluate, ledger: ledger, BELT: BELT };
});
