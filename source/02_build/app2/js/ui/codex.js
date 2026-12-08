/* ui/codex.js — 「문명: 한국」 07 UX 개편: 특산물 도감 화면(E.codex, 4.9 G5) · C2
 * 모듈 이름: K.require("a2codex"). 무역 판의 [특산물 도감] 탭 안에 그려진다(trade_ui.js가 render를 부름).
 *   - 권역 6칸(가로 3×2, 좁으면 2×3) = 이름·가진 수/필요 수·문화 보상 / 칸을 누르면 아래에 그 권역 특산물 목록
 *   - 가진 것 = 세력 문장 도장 + (처음 얻은 기록), 없는 것 = 점선 도장 칸 + 산지 고을 이름 + [지도에서 보기]
 *   - 글은 W26(`C.t("W26.ui.*")`, `W26.regions.<id>`). 한 권역에서 서로 다른 need종이면 문화 +cult 한 번(엔진 E.codex가 done 판정).
 *   - 제주처럼 특산물이 need보다 적은 권역은 need를 그 수로 낮춰 보여 준다(총괄 결정: 제주 need 2).
 *   - 사용자 결정 (다) 2026-12-08: 권역 도장에는 그 권역 고을에서 얻은 특산물만 센다(E.codex goods[].inRegion·src·got).
 *     다른 권역 고을에서만 얻은 것은 "다른 권역에서 얻음" + 이 권역 산지 + [지도에서 보기].
 */
K.define("a2codex", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var S = { region: null };
  var SHAPE = {
    hyeonmu: '<polygon points="12,1.8 20.9,6.9 20.9,17.1 12,22.2 3.1,17.1 3.1,6.9"/>',
    cheongryong: '<circle cx="12" cy="12" r="10"/>',
    baekho: '<rect x="3" y="3" width="18" height="18" rx="1"/>',
    jujak: '<polygon points="12,1.5 22.5,12 12,22.5 1.5,12"/>'
  };

  /** 점선 도장 칸(가지지 못한 것). 모양은 내 세력 문장과 같다 */
  function emptyStamp(size) {
    var t = document.createElement("template");
    t.innerHTML = '<svg class="a2-cx-empty" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (SHAPE[C.fid(C.viewer)] || SHAPE.hyeonmu) + "</svg>";
    return t.content.firstChild;
  }
  function setOf() { var s = (C.E.rules && C.E.rules.GOODS_SET) || {}; return { need: s.need || 3, cult: typeof s.cult === "number" ? s.cult : 0 }; }
  function needOf(r) { return Math.max(1, Math.min(r.need || setOf().need, r.goods.length)); }
  function sources(g) {
    return C.D.cities.filter(function (c) { return (c.goods || []).indexOf(g) >= 0; }).map(function (c) { return c.id; });
  }
  function regOf(c) { try { return C.E.regionOfCity(c); } catch (e) { return null; } }
  /** 이 권역 안에서 얻은 기록: "얻은 곳: 여주시 · 7턴 · 무역로". src = 지금 대고 있는 이 권역 고을, got = 처음 기록(F.greg) */
  function gotText(gd) {
    var c = gd.src != null ? gd.src : (gd.got ? gd.got[4] : null);
    if (c == null) return "";
    var t = C.t("WD.codex.got", "얻은 곳: {city}", { city: C.cname(c) });
    if (gd.got && gd.got[4] === c) t += " · " + C.t("WD.codex.got_when", "{turn}턴 · {how}", { turn: gd.got[0], how: C.t("W26.ui.how." + gd.got[1], gd.got[1] || "") });
    return t;
  }

  function render(root, o) {
    var st = C.st, f = C.viewer;
    var cx = C.E.codex(st, f);
    var set = setOf();
    root.appendChild(el("div", { class: "a2-cx-top" },
      el("p", { class: "a2-cx-top__n k-num", text: C.t("W26.ui.total", "가진 특산물 {have}/{all}", { have: cx.total.have, all: cx.total.all }) }),
      el("p", { class: "a2-cx-top__r k-muted", text: C.t(set.cult ? "W26.ui.rule" : "W26.ui.rule0", "", { need: set.need, cult: set.cult }) }),
      el("p", { class: "a2-cx-note a2-cx-top__rr" }, I.node("help", 20), el("span", { text: C.t("WD.codex.rule_region", "그 권역 고을에서 얻은 특산물만 도장에 세요") }))));

    // 처음 열 때: 모으기 가장 가까운(끝나지 않은) 권역
    if (!S.region || !cx.regions.some(function (r) { return r.id === S.region; })) {
      var best = null;
      cx.regions.forEach(function (r) {
        var n = needOf(r), left = Math.max(0, n - r.have);
        if (!r.done && (best == null || left < best.left)) best = { id: r.id, left: left };
      });
      S.region = best ? best.id : cx.regions[0].id;
    }

    var grid = el("div", { class: "a2-cx-grid", role: "group", "aria-label": "권역" });
    cx.regions.forEach(function (r) {
      var need = needOf(r);
      var rn = C.t("W26.regions." + r.id + ".name", r.name);
      var done = r.done;
      var line = done
        ? (r.turn != null ? C.t("W26.ui.head_done", "{region} 모았어요 · {turn}턴", { region: rn, turn: r.turn }) : rn + " 모았어요")
        : C.t(set.cult ? "W26.ui.head" : "W26.ui.head0", "{region} {have}/{need}", { region: rn, have: Math.min(r.have, need), need: need, cult: set.cult });
      var dots = el("span", { class: "a2-cx-dots", "aria-hidden": "true" });
      for (var i = 0; i < need; i++) dots.appendChild(i < r.have ? C.seal(f, 22) : emptyStamp(22));
      var b = el("button", { type: "button", class: "a2-cx-tile" + (done ? " is-done" : "") + (S.region === r.id ? " is-sel" : ""), "data-region": r.id, "aria-pressed": String(S.region === r.id) },
        el("span", { class: "a2-cx-tile__t", text: line }), dots);
      b.addEventListener("click", function () { S.region = r.id; K.bus.emit("a2:over-refresh", "trade"); });
      grid.appendChild(b);
    });
    root.appendChild(grid);

    var R = cx.regions.find(function (r) { return r.id === S.region; });
    if (!R) return;
    var have = R.goods.filter(function (g) { return g.inRegion; });
    var other = R.goods.filter(function (g) { return !g.inRegion && g.have; });
    var miss = R.goods.filter(function (g) { return !g.inRegion && !g.have; });
    var sec = el("section", { class: "a2-pn-sec a2-cx-list", "aria-label": C.t("W26.regions." + R.id + ".name", R.name) },
      el("h3", { class: "a2-pn-h", text: C.t("W26.regions." + R.id + ".name", R.name) + " 특산물 " + R.goods.length }),
      el("p", { class: "a2-cx-desc k-muted", text: C.t("W26.regions." + R.id + ".desc", "") }));
    var ul = el("ul", { class: "a2-cx-rows" });
    have.concat(other, miss).forEach(function (gd) { ul.appendChild(goodRow(gd, o, R.id)); });
    sec.appendChild(ul);
    root.appendChild(sec);
  }

  function goodRow(gd, o, rid) {
    var st = C.st, f = C.viewer;
    var data = C.D.goodsById[gd.g] || { name: gd.g, grade: "" };
    var li = el("li", { class: "a2-cx-row" + (gd.inRegion ? " is-have" : gd.have ? " is-other" : "") });
    if (gd.inRegion) {
      li.append(el("span", { class: "a2-cx-row__ic" }, C.seal(f, 24)),
        el("span", { class: "a2-cx-row__m" },
          el("span", { class: "a2-cx-row__n", text: data.name + (data.grade ? " · " + ({ "사치": "귀한 물건(문화)", "전략": "전략 물자(부대)" }[data.grade] || data.grade) : "") }),
          el("span", { class: "a2-cx-row__s k-muted", text: gotText(gd) })));
      return li;
    }
    // 이 권역 산지만(다른 권역 산지는 이 권역 도장에 안 세므로 — 사용자 결정 (다)). 없으면 전체
    var src = sources(gd.g), inR = src.filter(function (c) { return !rid || regOf(c) === rid; });
    if (inR.length) src = inR;
    // 우리 땅이 아닌 곳, 본 적 있는 곳을 먼저
    var fog = C.fogArr || [];
    // 보고 있는 권역의 산지를 맨 앞에(09 검수 #24: 수도권 쌀 "김포시·당진시", 제주 녹차 "보성군·하동군"처럼 다른 권역이 먼저 보이던 것)
    src.sort(function (a, b) {
      var ka = (rid && regOf(a) !== rid ? 4 : 0) + (st.owner[a] === f ? 2 : 0) + (fog[a] > 0 ? 0 : 1), kb = (rid && regOf(b) !== rid ? 4 : 0) + (st.owner[b] === f ? 2 : 0) + (fog[b] > 0 ? 0 : 1);
      return ka - kb || a - b;
    });
    var names = src.slice(0, 2).map(C.cname).join("·") + (src.length > 2 ? " 외 " + (src.length - 2) + "곳" : "");
    var b = el("button", { type: "button", class: "a2-cx-row__b" },
      el("span", { class: "a2-cx-row__ic" }, emptyStamp(24)),
      el("span", { class: "a2-cx-row__m" },
        el("span", { class: "a2-cx-row__n", text: data.name + (data.grade ? " · " + ({ "사치": "귀한 물건(문화)", "전략": "전략 물자(부대)" }[data.grade] || data.grade) : "") }),
        gd.have ? el("span", { class: "a2-cx-row__o", text: C.t("WD.codex.other", "다른 권역에서 얻음 — 이 권역 고을에서 얻으면 세어져요") }) : null,
        el("span", { class: "a2-cx-row__s k-muted", text: C.t("W26.ui.empty", "산지: {cities}", { cities: names }) })),
      el("span", { class: "a2-cx-row__go" }, I.node("locate", 20), el("span", { text: C.t("W26.ui.map", "지도에서 보기") })));
    b.addEventListener("click", function () {
      if (!C.MV || !src.length) return;
      C.MV.focus(src[0], { zoom: 0.55, ms: 500 });
      try { C.MV.highlight(src, "target"); } catch (e) {}
    });
    li.appendChild(b);
    return li;
  }

  return { render: render, state: S };
});
