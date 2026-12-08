/* ui/trade_ui.js — 무역 판(오른쪽 판, 07_ux_plan 4.8.3 · C2)
 *   머리 한 줄(무역로 n/cap · 매 턴 엽전 · 쉬는 상인) · 탭 3(무역로 / 특산물 도감 / 독점)
 *   무역로 탭: 문맥 행동 하나(놀고 있는 상인 먼저) → 추천 무역로 64px 줄 → 내 무역로 → 움직이는 상인 → [규칙 보기 ▾]
 *   줄을 고르면 지도에 그 길이 그려지고(왼쪽 지도가 보임) [값 내역]이 펼쳐진다. 값 내역 글자는 엔진 preview.items 그대로.
 * 도감 탭은 ui/codex.js(a2codex)가 그린다. 판 크기·자리는 ux_panels.css의 C2 구역(.a2-over.a2-panel).
 */
K.define("a2trade", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var CAT_ICON = { "농산": "food", "과일": "goods-fruit", "수산": "goods-fish", "광물·임산": "goods-ore", "공예": "goods-craft", "공산품": "layer-industry", "첨단": "goods-tech" };
  var S = { tab: "routes", sel: null, rules: false, shown: 5 };   // 판을 다시 그려도 남는 화면 상태
  var preview = false;                                              // 지도에 미리 보기를 걸어 둔 상태
  var watching = false;

  function host() { return document.getElementById("a2-over"); }

  /** 지도에 걸어 둔 미리 보기·여백을 판이 닫히면 거둔다(카메라 복원은 a2_main의 closeOver 몫) */
  function watch() {
    var h = host();
    if (watching || !h || !window.MutationObserver) return;
    watching = true;
    new MutationObserver(function () {
      var mine = !h.hidden && /\bis-trade\b/.test(h.className);
      if (mine) return;
      if (preview) {
        preview = false;
        if (C.mdest && C.mdest.c2) C.mdest = null;
        if (C.st && C.syncMap) C.syncMap(false);
      }
      var cur = C.sheets && C.sheets.current && C.sheets.current();
      if (!h.hidden || cur) return;
      if (C.MV && C.MV.setInsets && S.inset) { S.inset = false; C.MV.setInsets({ right: 0 }); }
    }).observe(h, { attributes: true, attributeFilter: ["hidden", "class"] });
  }
  function insetMap() {
    var h = host();
    if (!h || !C.MV || !C.MV.setInsets) return;
    var w = h.getBoundingClientRect().width;
    if (w > 0 && w < window.innerWidth * 0.8) { S.inset = true; C.MV.setInsets({ right: Math.round(w) }); }
  }

  function goods(list, n) {
    list = list || [];
    var nm = list.slice(0, n || 3).map(C.goodName).join("·");
    return nm + (list.length > (n || 3) ? " 외 " + (list.length - (n || 3)) : "");
  }
  function mkName(mk) { return C.t("W17.merchant." + mk + ".name", "상인"); }

  /** 지도에 이 무역로를 보여 주기(판은 그대로) */
  function showRoute(home, to, merchant) {
    preview = true;
    if (merchant) C.mdest = { unit: merchant.id, to: to, c2: true };
    if (C.syncMap) C.syncMap(false);
    if (C.MV) {
      if (!merchant) { try { C.MV.highlight([home, to], "target"); } catch (e) {} }
      var pl = merchant ? C.E.merchantPlan(C.st, merchant.id, to) : null;
      var mid = pl && pl.ok && pl.path.length > 2 ? pl.path[Math.floor(pl.path.length / 2)] : to;
      C.MV.focus(mid, { zoom: 0.5, ms: 350 });
    }
  }

  function renderOver(name, head, body, arg) {
    var st = C.st, f = C.viewer, F = st.factions[f];
    var h = host();
    if (h) { h.classList.add("a2-panel"); watch(); }
    if (arg && arg.tab) S.tab = arg.tab;
    var my = C.myTurn();
    var cap = C.E.routeCapacity(st, f);
    var mine = st.routes.filter(function (r) { return r.f === f; });
    var active = mine.filter(function (r) { return !r.off; });
    var total = 0;
    var vals = mine.map(function (r) { var v = C.E.routeValue(st, r); total += r.off ? 0 : v.gold; return v; });
    var merch = st.units.filter(function (u) { return u.f === f && u.t === "merchant"; });
    var idle = merch.filter(function (u) { return u.goal == null; });

    head.append(el("h2", { text: "무역" }),
      el("p", { class: "a2-over__sub" }, I.node("gold", 20), el("span", { class: "k-num", text: "무역로 " + active.length + "/" + cap + " · 매 턴 엽전 +" + total + " · 쉬는 상인 " + idle.length })));
    head.appendChild(tabs());
    var tp = el("div", { class: "a2-pn-tp", role: "tabpanel" });
    body.appendChild(tp);
    if (S.tab === "codex") K.require("a2codex").render(tp, { my: my });
    else if (S.tab === "mono") monopoly(tp);
    else routesTab(tp, { st: st, f: f, F: F, my: my, cap: cap, active: active, mine: mine, vals: vals, merch: merch, idle: idle });
    if (h) setTimeout(insetMap, 0);
  }

  function tabs() {
    var t = el("div", { class: "a2-pn-tabs", role: "tablist", "aria-label": "무역 보기" });
    [["routes", "무역로"], ["codex", "특산물 도감"], ["mono", "독점"]].forEach(function (x) {
      var b = el("button", { type: "button", class: "a2-pn-tab", role: "tab", "data-tab": x[0], "aria-selected": String(S.tab === x[0]) }, el("span", { text: x[1] }));
      b.addEventListener("click", function () { if (S.tab !== x[0]) { S.tab = x[0]; K.bus.emit("a2:over-refresh", "trade"); var bd = host().querySelector(".a2-over__body"); if (bd) bd.scrollTop = 0; } });
      t.appendChild(b);
    });
    return t;
  }

  /* ---------------------------------------------------------------- 무역로 탭 */
  function routesTab(root, X) {
    var st = X.st, f = X.f, F = X.F, my = X.my;
    var best = [];
    if (F.techs[4]) {
      var seenR = {};
      // 쉬는 상인이 지금 바로 갈 수 있는 곳을 먼저, 그다음 전체에서 값이 큰 순
      X.idle.forEach(function (u) {
        C.E.routeCandidates(st, f, u.home, u.mk, 2).forEach(function (p) { var k = p.home + ">" + p.to; if (!seenR[k]) { seenR[k] = 1; p.merchant = u.mk; best.push(p); } });
      });
      C.E.bestRoutes(st, f, 8).forEach(function (p) { var k = p.home + ">" + p.to; if (!seenR[k]) { seenR[k] = 1; best.push(p); } });
    }
    var bestAt = {};
    best.forEach(function (b) { if (!bestAt[b.home]) bestAt[b.home] = b; });

    root.appendChild(cta(X, best));

    /* 추천 무역로 */
    var rec = el("section", { class: "a2-pn-sec", "aria-label": "추천 무역로" }, el("h3", { class: "a2-pn-h", text: "추천 무역로" }));
    if (!best.length) {
      rec.appendChild(el("p", { class: "a2-pn-empty", text: !F.techs[4] ? "상인을 만들 수 있게 되면 여기에 추천 무역로가 보여요." : X.active.length >= X.cap ? "무역로를 더 낼 수 있게 되면 여기에 추천 무역로가 보여요." : "지금 열 수 있는 무역로가 없어요. 고을을 넓히거나 상인 길을 넓혀 봐요." }));
    } else {
      var ul = el("ul", { class: "a2-tr-rows" });
      best.slice(0, S.shown).forEach(function (b) { ul.appendChild(recRow(b, X)); });
      rec.appendChild(ul);
      if (best.length > S.shown) {
        var more = el("button", { type: "button", class: "a2-pn-more", text: "더 보기 " + (best.length - S.shown) });
        more.addEventListener("click", function () { S.shown += 5; K.bus.emit("a2:over-refresh", "trade"); });
        rec.appendChild(more);
      }
    }
    root.appendChild(rec);

    /* 내 무역로 */
    var rs = el("section", { class: "a2-pn-sec", "aria-label": "내 무역로" }, el("h3", { class: "a2-pn-h", text: "내 무역로 " + X.active.length }));
    if (!X.mine.length) {
      rs.appendChild(el("p", { class: "a2-pn-empty", text: "아직 무역로가 없어요. 상인을 보내 무역로를 열어 보세요. 내게 없는 특산물이 있는 고을일수록 값이 커요." }));
    } else {
      var ml = el("ul", { class: "a2-tr-mine" });
      X.mine.forEach(function (r, k) {
        var v = X.vals[k], o = st.owner[r.to];
        var meta = [];
        if (r.goods && r.goods.length) meta.push("새 특산물 " + goods(r.goods, 3));
        meta.push(o >= 0 && o !== f ? K.josa(C.fname(o), "와") + " 번 엽전을 나눔" : o < 0 ? "주인 없는 고을" : "우리 고을");
        meta.push(C.when(r.since) + "부터");
        var li = el("li", { class: "a2-tr-mrow" + (r.off ? " is-off" : "") },
          el("button", { type: "button", class: "a2-tr-mrow__b" },
            el("span", { class: "a2-tr-row__top" }, I.node(r.kind === "sea" ? "u-navy" : "u-merchant", 20),
              el("span", { class: "a2-tr-row__n", text: C.cname(r.from) + " → " + C.cname(r.to) }),
              o >= 0 && o !== f ? C.seal(o, 16) : null,
              el("span", { class: "a2-tr-row__v k-num", text: r.off ? "멈춤" : "+" + v.gold })),
            el("span", { class: "a2-tr-row__sub", text: (r.kind === "sea" ? "바닷길" : "육로") + " · 거리 " + r.dist + " · " + meta.join(" · ") })));
        li.querySelector("button").addEventListener("click", function () { showRoute(r.from, r.to, null); });
        ml.appendChild(li);
      });
      rs.appendChild(ml);
    }
    root.appendChild(rs);

    /* 움직이는 상인 */
    if (X.merch.length) {
      var ms = el("section", { class: "a2-pn-sec", "aria-label": "상인" }, el("h3", { class: "a2-pn-h", text: "상인 " + X.merch.length }));
      var mu = el("ul", { class: "a2-tr-mine" });
      X.merch.forEach(function (u) {
        var state = u.goal != null ? K.josa(C.cname(u.goal), "으로") + " 가는 중" : "쉬는 중";
        var b = el("button", { type: "button", class: "a2-tr-mrow__b" },
          el("span", { class: "a2-tr-row__top" }, I.node("u-merchant", 20), el("span", { class: "a2-tr-row__n", text: C.unitName(u) + " · " + C.cname(u.at) }),
            el("span", { class: "a2-tr-row__st" + (u.goal == null ? " is-idle" : ""), text: state })),
          el("span", { class: "a2-tr-row__sub", text: "출발 " + C.cname(u.home) + " · 한 턴에 " + u.mv + "칸" }));
        b.addEventListener("click", function () { goMerchant(u); });
        mu.appendChild(el("li", { class: "a2-tr-mrow" }, b));
      });
      ms.appendChild(mu);
      root.appendChild(ms);
    }

    /* 규칙 */
    var tiers = el("ol", { class: "a2-tr-tiers" });
    C.E.rules.MERCHANT_ORDER.forEach(function (mk) {
      var M = C.E.rules.MERCHANTS[mk], have = !!F.techs[M.tech];
      tiers.appendChild(el("li", { class: have ? "is-on" : "" }, I.node(have ? "check" : "lock", 20),
        el("p", {}, el("strong", { text: M.tier + "단계 " + mkName(mk) + (have ? "" : " · 필요: " + C.techName(M.tech)) }), el("span", { text: " " + C.t("W17.merchant." + mk + ".text", "") }))));
    });
    var rules = el("details", { class: "a2-pn-rules" }, el("summary", { text: "규칙 보기" }),
      el("p", { text: "한 번 낸 무역로는 싸우지 않는 한 끊기지 않아요. 도착 고을 주인이 바뀌면 번 엽전을 그 세력과 나눠요. 그 세력과 전쟁이 나거나 출발 고을을 잃으면 끊겨요." }),
      el("p", { text: "무역로를 낼 수 있는 수 = 기본 1 + 장터 수 + 포구·무역항 수" + (C.fid(f) === "cheongryong" ? " + 청룡 세력 1" : "") + (F.techs[12] ? " + 「" + C.techName(12) + "」 1" : "") + ". 지금 " + X.active.length + "/" + X.cap + "." }),
      tiers);
    if (S.rules) rules.open = true;
    rules.addEventListener("toggle", function () { S.rules = rules.open; });
    root.appendChild(rules);
  }

  /** 맨 위 문맥 행동 하나 */
  function cta(X, best) {
    var st = X.st, f = X.f, F = X.F, my = X.my;
    var box = el("div", { class: "a2-tr-cta" });
    if (!F.techs[4]) {
      box.append(el("p", { class: "a2-tr-cta__t", text: "「" + C.techName(4) + "」을 연구하면 상인을 만들 수 있어요." }),
        C.ui.btn({ kind: "primary", icon: "science", label: "기술 보기", class: "a2-tr-cta__b", onClick: function () { C.openOver("tech"); } }));
      return box;
    }
    if (!my) {
      box.appendChild(el("p", { class: "a2-tr-cta__t k-muted", text: C.who(st.cur) + " 차례예요. 우리 차례에 상인을 보낼 수 있어요." }));
      return box;
    }
    var pick = X.idle.slice().sort(function (a, b) { return (b.mv > 0 ? 1 : 0) - (a.mv > 0 ? 1 : 0) || a.id - b.id; })[0];
    if (pick) {
      var b0 = best.find(function (b) { return b.home === pick.home && (!b.merchant || b.merchant === pick.mk); });
      var label = C.cname(pick.home) + " " + C.unitName(pick) + " 보내기";
      box.append(C.ui.btn({ kind: "primary", icon: "u-merchant", label: label, class: "a2-tr-cta__b", onClick: function () { goMerchant(pick); } }),
        el("p", { class: "a2-tr-cta__t k-muted", text: b0 ? "추천 목적지 " + C.cname(b0.to) + " · 엽전 +" + b0.gold + (b0.newGoods && b0.newGoods.length ? " · 새 특산물 " + goods(b0.newGoods, 2) : "") : "지도에서 갈 고을을 골라요." }));
      return box;
    }
    if (X.active.length >= X.cap) {
      var sg = C.E.suggest(st, f, "build", 6).filter(function (s) { return s.id === "market" || s.id === "port"; })[0];
      var city = sg ? sg.city : F.capital;
      box.append(el("p", { class: "a2-tr-cta__t", text: "무역로가 꽉 찼어요(" + X.active.length + "/" + X.cap + "). 장터나 포구를 지으면 더 열 수 있어요." }),
        C.ui.btn({ kind: "primary", icon: "f-market", label: sg ? C.cname(city) + "에 " + C.facName(sg.id, sg.level || 1) + " 지으러 가기" : "공사에서 장터 지으러 가기", class: "a2-tr-cta__b", onClick: function () { C.openOver("queue", { city: city }); } }));
      return box;
    }
    var home = best[0] ? best[0].home : F.capital;
    box.append(C.ui.btn({ kind: "primary", icon: "prod", label: "상인 만들기", class: "a2-tr-cta__b", onClick: function () { C.openOver("queue", { city: home, merchant: true }); } }),
      el("p", { class: "a2-tr-cta__t k-muted", text: "상인이 없어요. " + C.cname(home) + "에서 만들면 무역로를 열 수 있어요." }));
    return box;
  }

  /** 놀고 있는 상인 쪽으로: 판을 닫고 그 상인을 골라 지도에서 갈 곳을 고르게 */
  function goMerchant(u) {
    C.closeOver();
    if (C.MV) C.MV.focus(u.at, { zoom: 0.68, ms: 400 });
    C.selectUnit(u.id);
  }

  /** 추천 무역로 한 줄(64px) */
  function recRow(b, X) {
    var st = X.st, f = X.f, F = X.F, my = X.my;
    var key = b.home + "-" + b.to;
    var here = X.idle.find(function (u) { return u.home === b.home && (u.mk === b.merchant || !b.merchant); });
    var any = X.merch.find(function (u) { return u.home === b.home && (u.mk === b.merchant || !b.merchant); });
    var plan = here ? C.E.merchantPlan(st, here.id, b.to) : null;
    var turns = plan && plan.ok ? (plan.eta === 0 ? "이번 턴에 닿아요" : plan.eta + "턴 뒤 닿아요") : "걸어서 약 " + Math.max(1, Math.ceil((b.dist || 2) / 2)) + "턴";
    var queued = F.queue.some(function (q) { return q.kind === "unit" && q.id === "merchant" && q.city === b.home && (!b.merchant || q.mk === b.merchant); });
    var sel = S.sel === key;
    var li = el("li", { class: "a2-tr-row" + (sel ? " is-sel" : ""), "data-home": String(b.home), "data-to": String(b.to) });
    var main = el("button", { type: "button", class: "a2-tr-row__b", "aria-pressed": String(sel) },
      el("span", { class: "a2-tr-row__top" }, sel ? I.node("check", 20) : null,
        el("span", { class: "a2-tr-row__n", text: C.cname(b.home) + " → " + C.cname(b.to) }),
        el("span", { class: "a2-tr-row__v k-num", text: "+" + b.gold })),
      el("span", { class: "a2-tr-row__sub", text: turns + " · " + (b.newGoods && b.newGoods.length ? "새 " + goods(b.newGoods, 3) : "새 특산물 없음") + " · " + C.endName(b.endpoint) }));
    main.addEventListener("click", function () {
      S.sel = S.sel === key ? null : key;
      showRoute(b.home, b.to, here || any || null);
      K.bus.emit("a2:over-refresh", "trade");
    });
    var act = el("span", { class: "a2-tr-row__act" });
    if (my) {
      if (here) act.appendChild(C.ui.btn({ kind: "secondary", icon: "u-merchant", label: "보내기", onClick: function () {
        var r = C.act({ type: "merchantGoto", unit: here.id, to: b.to });
        if (r.ok) { C.mdest = null; if (C.syncMap) C.syncMap(false); K.bus.emit("a2:route"); C.ui.live(C.cname(b.to) + "으로 상인을 보냈어요."); }
      } }));
      else if (any) act.appendChild(el("span", { class: "a2-tr-row__note", text: "상인이 가는 중" }));
      else if (queued) act.appendChild(el("span", { class: "a2-tr-row__note", text: "공사에 있어요" }));
      else {
        var opt = C.E.buildOptions(st, f, b.home).find(function (o) { return o.kind === "unit" && o.id === "merchant" && o.mk === b.merchant; });
        var why = !opt ? "만들 수 없어요" : F.queue.length >= 4 ? "대기열이 꽉 찼어요" : opt.ok ? "" : C.why(opt.why);
        if (why) act.appendChild(el("span", { class: "a2-tr-row__note", text: why }));
        else act.appendChild(C.ui.btn({ kind: "secondary", icon: "prod", label: "상인 만들기", onClick: function () {
          var r = C.act({ type: "queueAdd", item: { kind: "unit", id: "merchant", mk: b.merchant, city: b.home } });
          if (r.ok) C.ui.live("공사 대기열에 상인을 넣었어요.");
        } }));
      }
    }
    li.append(main, act);
    if (sel) {
      li.appendChild(el("div", { class: "a2-tr-row__why" },
        el("p", { class: "a2-tr-row__why-h", text: "값 내역" }),
        el("dl", { class: "k-dl" }, (b.items || []).map(function (it) { return [el("dt", { text: it.src }), el("dd", { class: "k-num", text: C.fmt(it.v) })]; }))));
    }
    return li;
  }

  /* ---------------------------------------------------------------- 독점 탭 */
  function monopoly(root) {
    var st = C.st, f = C.viewer;
    var mono = C.E.monopolyStatus(st);
    var have = C.E.goodsOf(st, f);
    root.appendChild(el("p", { class: "a2-pn-rule", text: "한 특산물 산지(나는 고을)의 60% 이상을 가지면 독점이 되어 매 턴 엽전을 3 더 받아요. 산지가 1곳뿐인 특산물은 그 고을을 가지고 그 특산물로 무역로를 2개 이상 열면 독점이에요." }));
    var ids = Object.keys(mono);
    function mineN(g) { var m = mono[g]; return m.have ? m.have[f] || 0 : 0; }
    var mineList = ids.filter(function (g) { return mono[g].owner === f; });
    var others = ids.filter(function (g) { return mono[g].owner >= 0 && mono[g].owner !== f; });
    var near = ids.filter(function (g) { return mono[g].owner < 0 && mineN(g) > 0; })
      .sort(function (a, b) { return (mineN(b) / (mono[b].need || 1)) - (mineN(a) / (mono[a].need || 1)) || (mono[b].need - mineN(b)) - (mono[a].need - mineN(a)); }).slice(0, 8);
    function line(g, kind) {
      var m = mono[g], gd = C.D.goodsById[g] || {};
      var n = mineN(g), need = m.need || 0;
      var sub = m.single ? (m.routes != null ? "산지 1곳 · 그 특산물로 무역로 " + (m.routes || 0) + "/2" : "산지 1곳") : "산지 " + (m.total || 0) + "곳 중 우리 " + n + "곳 · " + need + "곳이면 독점";
      return el("li", { class: "a2-mn-row" },
        el("span", { class: "a2-mn-row__ic" }, kind === "mine" ? C.seal(f, 20) : kind === "other" ? C.seal(m.owner, 20) : I.node(CAT_ICON[gd.cat] || "f-market", 20)),
        el("span", { class: "a2-mn-row__m" }, el("span", { class: "a2-mn-row__n", text: C.goodName(g) + (gd.grade ? " · " + ({ "사치": "귀한 물건(문화)", "전략": "전략 물자(부대)" }[gd.grade] || gd.grade) : "") }), el("span", { class: "a2-mn-row__s k-muted", text: kind === "other" ? C.fname(m.owner) + "의 독점 · " + sub : sub })));
    }
    function sec(title, list, kind, empty) {
      var s = el("section", { class: "a2-pn-sec" }, el("h3", { class: "a2-pn-h", text: title + " " + list.length }));
      if (!list.length) s.appendChild(el("p", { class: "a2-pn-empty", text: empty }));
      else s.appendChild(el("ul", { class: "a2-mn-rows" }, list.map(function (g) { return line(g, kind); })));
      root.appendChild(s);
    }
    sec("우리 독점", mineList, "mine", "아직 독점한 특산물이 없어요. 아래 후보부터 노려 봐요.");
    sec("독점에 가까운 것", near, "near", "산지를 가진 특산물이 아직 없어요.");
    if (others.length) sec("다른 세력 독점", others, "other", "");
    void have;
  }

  return { renderOver: renderOver, state: S };
});
