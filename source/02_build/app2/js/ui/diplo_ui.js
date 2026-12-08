/* ui/diplo_ui.js — 외교 탁자(01_plan 4.12)
 *   지도자 초상 3명 · 관계 상태 인장(글자 "전쟁/평화/통상/동맹/휴전") · 우호(숫자 + 말) · 제안(통상·동맹·휴전·거래·선전포고)
 *   거래: 엽전 일시금 · 엽전/턴(10턴) · 특산물 사용권(10턴). 보내기 전에 상대가 받아들일지 미리 보여 준다.
 */
K.define("a2diplo", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var MOOD = { warm: "따뜻함", normal: "보통", cold: "차가움" };

  function stName(ds) {
    if (!ds.contact) return "none";
    if (ds.ally) return "ally";
    if (ds.st === "peace" && ds.trade) return "trade";
    return ds.st;
  }
  function stamp(key) {
    return el("span", { class: "a2-rel a2-rel--" + key }, I.node(C.STICON[key] || "peace", 20), el("span", { text: C.STNAME[key] }));
  }
  C.relStamp = stamp;

  var S = { favor: {}, more: {}, rules: false, msg: {} };   // 판을 다시 그려도 남는 상태(세력 번호별)

  function host() { return document.getElementById("a2-over"); }
  function insetMap() {
    var h = host();
    if (!h || !C.MV || !C.MV.setInsets) return;
    var w = h.getBoundingClientRect().width;
    if (w > 0 && w < window.innerWidth * 0.8) { S.inset = true; C.MV.setInsets({ right: Math.round(w) }); }
  }
  var watching = false;
  function watch() {
    var h = host();
    if (watching || !h || !window.MutationObserver) return;
    watching = true;
    new MutationObserver(function () {
      if (!h.hidden) return;
      var cur = C.sheets && C.sheets.current && C.sheets.current();
      if (cur || !S.inset || !C.MV || !C.MV.setInsets) return;
      S.inset = false; C.MV.setInsets({ right: 0 });
    }).observe(h, { attributes: true, attributeFilter: ["hidden", "class"] });
  }

  /** 우호 근거 한 줄: "국경 맞닿음 −4 · 무역형 +3" */
  function favorLine(items) {
    return (items || []).filter(function (x) { return x && x.v; }).map(function (x) { return x.src + " " + C.fmt(x.v); }).join(" · ") || "아직 쌓인 일이 없어요.";
  }
  function power(o) {
    var st = C.st;
    var cities = 0;
    for (var i = 0; i < st.owner.length; i++) if (st.owner[i] === o) cities++;
    var routes = st.routes.filter(function (r) { return r.f === o && !r.off; }).length;
    var gs = Object.keys(C.E.goodsOf(st, o)).length;
    return "고을 " + cities + " · 무역로 " + routes + " · 특산물 " + gs;
  }

  function renderOver(name, head, body, arg) {
    var st = C.st, me = C.viewer;
    var my = C.myTurn();
    var h = host();
    if (h) { h.classList.add("a2-panel"); watch(); }
    var range = ((C.E.rules.DIPLO || {}).contactRange) || 2;
    head.append(el("h2", { text: "외교" }),
      el("p", { class: "a2-over__sub" }, I.node("peace", 20), el("span", { text: " 세력 " + (st.factions.length - 1) + " · 만난 세력 " + st.factions.filter(function (O, o) { return o !== me && C.E.diploStatus(st, me, o).contact; }).length })));
    var list = el("div", { class: "a2-dp-list" });
    var focusRow = null;
    st.factions.forEach(function (O, o) {
      if (o === me) return;
      var row = factionRow(o, O, my, range);
      if (arg && arg.f === o) focusRow = row;
      list.appendChild(row);
    });
    body.appendChild(list);
    var rules = el("details", { class: "a2-pn-rules" }, el("summary", { text: "규칙 보기" }),
      el("p", { text: "평화 → 통상 조약 → 동맹 순서예요(동맹은 통상 조약 5턴 이상 + 우호 8 이상). 선전포고하면 통상이 깨져요. 다른 세력 고을과 무역로를 내려면 그 세력과 통상 조약(또는 동맹)을 맺고 「개항장」 기술을 연구해야 해요. 전쟁 중에는 안 돼요." }));
    if (S.rules) rules.open = true;
    rules.addEventListener("toggle", function () { S.rules = rules.open; });
    body.appendChild(rules);
    if (focusRow) setTimeout(function () { focusRow.scrollIntoView({ block: "nearest" }); var t = focusRow.querySelector(".a2-dp-row__n"); if (t) { t.setAttribute("tabindex", "-1"); t.focus({ preventScroll: true }); } }, 0);
    if (h) setTimeout(insetMap, 0);
  }

  function factionRow(o, O, my, range) {
    var st = C.st, me = C.viewer;
    var ds = C.E.diploStatus(st, me, o);       // 내가 본 관계
    var key = stName(ds);
    var row = el("article", { class: "a2-dp-row is-" + (O.alive ? key : "gone"), "data-f": String(o), "aria-label": C.fname(o) + " 외교" });
    var pt = C.portrait ? C.portrait(o, 64) : C.seal(o, 48);
    var idBox = el("div", { class: "a2-dp-row__id" },
      el("h3", { class: "a2-dp-row__n" }, C.seal(o, 22), el("span", { text: C.fname(o) })));
    if (!O.alive) {
      row.append(pt, idBox);
      idBox.appendChild(el("p", { class: "a2-dp-row__lead k-muted", text: "깃발이 내려졌어요." }));
      return row;
    }
    if (!ds.contact) {
      row.classList.add("is-unmet");
      idBox.appendChild(el("p", { class: "a2-dp-row__lead", text: "아직 못 만났어요 — 우리 고을에서 " + range + "고을 안에 그 세력 고을이 있거나, 우리 부대가 그 세력 고을·부대 바로 옆에 가면 만나요." }));
      row.append(pt, idBox);
      return row;
    }
    var their = C.E.diploStatus(st, o, me);   // 상대가 나를 보는 우호
    var fav = C.E.favor(st, o, me);
    idBox.firstChild.appendChild(stamp(key));
    idBox.firstChild.appendChild(el("span", { class: "a2-dp-row__lead k-muted", text: C.leader(o) + (O.kind === "ai" ? " · AI" : " · " + (O.name || "사람")) }));
    var favBtn = el("button", { type: "button", class: "a2-dp-favor", "aria-expanded": String(!!S.favor[o]) },
      el("span", { class: "k-num", text: "우호 " + C.fmt(Math.round(their.favor)) }), el("span", { text: " · " + MOOD[their.mood || "normal"] }),
      I.node(S.favor[o] ? "chevron-up" : "chevron-down", 20));
    var favTxt = el("p", { class: "a2-dp-favor__d", hidden: !S.favor[o], text: favorLine(fav.items) });
    favBtn.addEventListener("click", function () { S.favor[o] = !S.favor[o]; favTxt.hidden = !S.favor[o]; favBtn.setAttribute("aria-expanded", String(!!S.favor[o])); favBtn.lastChild.replaceWith(I.node(S.favor[o] ? "chevron-up" : "chevron-down", 20)); });
    var info = [];
    if (ds.st === "truce" && ds.truceLeft) info.push("휴전 " + ds.truceLeft + "턴 남음");
    if (ds.trade) info.push("통상 " + ds.tradeTurns + "턴째");
    var routesWith = st.routes.filter(function (r) { return (r.f === me && st.owner[r.to] === o) || (r.f === o && st.owner[r.to] === me); }).length;
    info.push("서로 잇는 무역로 " + routesWith);
    var meta = el("div", { class: "a2-dp-row__meta" },
      el("div", { class: "a2-dp-row__l2" }, favBtn, el("span", { class: "a2-dp-row__pw", text: power(o) })),
      favTxt,
      el("p", { class: "a2-dp-row__info k-muted", text: info.join(" · ") }));
    var main = el("div", { class: "a2-dp-row__main" }, idBox, meta);
    row.append(pt, main);
    if (S.msg[o] && S.msg[o].turn === st.turn) row.appendChild(el("p", { class: "a2-dp-row__msg", role: "status" }, I.node(S.msg[o].ok ? "check" : "warn", 20), el("span", { text: S.msg[o].text })));

    if (my) {
      var atWar = ds.st === "war";
      var leg = C.legal().diplomacy.find(function (x) { return x.f === o; });
      var pending = st.proposals.some(function (p) { return p.from === me && p.to === o; });
      var acts = el("div", { class: "a2-dp-row__acts" });
      // 이 세력이 보낸 제안(09 검수 #26): 소식에서 본 제안을 여기서도 [거절]/[받아들이기]. 답하지 않고 지나간 제안은 그렇다고 알림
      var inc = st.proposals.filter(function (p) { return p.from === o && p.to === me; })[0];
      if (inc) row.appendChild(incomingBox(o, inc));
      else if (C.propGone && C.propGone[me + ":" + o] != null && C.propGone[me + ":" + o] >= st.turn - 1)
        row.appendChild(el("p", { class: "a2-dp-row__gone" }, I.node("help", 20), el("span", { text: C.t("WD.diplo.expired", "") })));
      var prim = null;
      if (atWar) prim = { label: "휴전 제안", icon: "truce", give: [], get: [{ k: "truce" }], ok: true, why: "" };
      else if (!ds.trade && ds.st === "peace" && !(inc && dealKind(inc) === "trade")) prim = { label: "통상 조약 제안", icon: "gold", give: [], get: [{ k: "trade" }], ok: true, why: "" };
      else if (!ds.trade && ds.st === "truce") prim = null;
      else if (ds.trade && !ds.ally) prim = { label: "동맹 제안", icon: "alliance", give: [], get: [{ k: "ally" }], ok: ds.tradeTurns >= 5, why: C.t("W22.preview.diplo_no_trade_turns", "통상 조약을 {n}턴 넘게 이어야 해요", { n: 5 }) };
      if (prim) {
        var okNow = prim.ok && !pending;
        var w = C.ui.action({ kind: "secondary", icon: prim.icon, label: prim.label, class: "a2-dp-row__go", disabled: !okNow, reason: pending ? C.t("W22.preview.diplo_no_pending", "이미 보낸 제안이 있어요. 답을 기다려요") : prim.why,
          onClick: function () { send(o, prim.give, prim.get, prim.label); } });
        acts.appendChild(w);
        if (okNow) {
          var hint;
          if (O.kind === "ai") {
            var ev = C.E.evaluateDeal(st, o, me, prim.give, prim.get);
            if (ev && ev.accept) hint = C.t("W22.preview.diplo_yes", "받아들일 것 같아요");
            else {
              var neg = (fav.items || []).filter(function (x) { return x.v < 0; }).sort(function (a, b) { return a.v - b.v; })[0];
              hint = C.t("W22.preview.diplo_hard", "어려워요 — 우호 {favor}({why})", { favor: C.fmt(Math.round(their.favor)), why: neg ? neg.src : "아직 믿음이 모자라요" });
            }
          } else hint = "상대 차례에 답해요";
          w.appendChild(el("p", { class: "a2-dp-row__hint", text: hint }));
        }
      }
      acts.appendChild(C.ui.btn({ kind: "secondary", icon: "f-market", label: "거래", onClick: function () { dealDialog(o); }, disabled: atWar, reason: C.why("atWar") }));
      var more = el("button", { type: "button", class: "k-btn k-btn--quiet a2-dp-more", "aria-expanded": String(!!S.more[o]) }, el("span", { text: "더 보기" }), I.node(S.more[o] ? "chevron-up" : "chevron-down", 20));
      acts.appendChild(more);
      row.appendChild(acts);
      var box = el("div", { class: "a2-dp-row__more", hidden: !S.more[o] });
      box.appendChild(el("p", { class: "a2-dp-row__intro k-muted", text: C.t("W12." + C.fid(o) + ".intro", "") }));
      if (!atWar) {
        var why = ds.st === "truce" ? C.why("truce") : ds.ally ? "동맹은 먼저 깨야 해요." : C.st.mode === "tutorial" ? C.why("tutorialPeace") : "지금은 할 수 없어요.";
        var can = !!(leg && leg.canDeclareWar);
        box.appendChild(C.ui.action({ kind: "quiet", icon: "war", label: "선전포고", class: "a2-dp-war", disabled: !can, reason: why, onClick: function () { declare(o, ds); } }));
      }
      row.appendChild(box);
      more.addEventListener("click", function () {
        S.more[o] = !S.more[o]; box.hidden = !S.more[o]; more.setAttribute("aria-expanded", String(!!S.more[o])); more.lastChild.replaceWith(I.node(S.more[o] ? "chevron-up" : "chevron-down", 20));
      });
    }
    return row;
  }

  function dealKind(p) {
    var ks = (p.give || []).concat(p.get || []).map(function (x) { return x.k; });
    return ks.indexOf("truce") >= 0 ? "truce" : ks.indexOf("ally") >= 0 ? "ally" : ks.indexOf("trade") >= 0 ? "trade" : "swap";
  }
  /** 받은 제안 한 칸: 무엇을 받고 주는지 + [거절] [받아들이기] — 답은 sheets.proposals와 같은 respond 행동 */
  function incomingBox(o, p) {
    var DT = C.dealText || function () { return []; };
    var none = "—";
    var box = el("div", { class: "a2-dp-in", role: "group", "aria-label": C.t("W23.decide.proposal", "", { name: C.fname(o), deal: C.t("W22.deal." + dealKind(p), "") }) },
      el("p", { class: "a2-dp-in__t" }, I.node("peace", 20), el("span", { text: C.t("W23.decide.proposal", "", { name: C.fname(o), deal: C.t("W22.deal." + dealKind(p), "") }) })),
      el("p", { class: "a2-dp-in__d" }, el("span", { text: C.t("WD.diplo.get", "", { list: DT(p.give).join(", ") || none }) }), el("span", { text: C.t("WD.diplo.give", "", { list: DT(p.get).join(", ") || none }) })));
    function answer(ok) {
      var r = C.act({ type: "respond", pid: p.id, accept: ok });
      if (!r || !r.ok) return;
      var okA = ok && r.accept !== false;
      var t = okA ? C.t("WD.diplo.accepted", "", { name: C.fname(o) }) : ok && r.why ? C.why(r.why) : C.t("WD.diplo.refused", "", { name: C.fname(o) });
      S.msg[o] = { turn: C.st.turn, ok: okA, text: t };
      C.ui.live(t);
      K.bus.emit("a2:over-refresh", C.over);
    }
    box.appendChild(el("div", { class: "a2-dp-in__acts" },
      C.ui.btn({ kind: "secondary", label: C.t("WD.diplo.refuse", ""), onClick: function () { answer(false); } }),
      C.ui.btn({ kind: "primary", label: C.t("WD.diplo.accept", ""), onClick: function () { answer(true); } })));
    return box;
  }

  function send(o, give, get, label) {
    var r = C.act({ type: "propose", to: o, give: give, get: get }, { quiet: true });
    if (!r.ok) {
      S.msg[o] = { turn: C.st.turn, ok: false, text: C.why(r.why) };
      K.bus.emit("a2:over-refresh", "diplo");
      return;
    }
    var res = r.events.find(function (e) { return e.type === "proposalResult"; });
    var text = !res ? C.fname(o) + "에게 제안을 보냈어요. 그쪽 차례에 답이 와요." : res.accept ? K.josa(C.fname(o), "이") + " 받아들였어요." : K.josa(C.fname(o), "이") + " 거절했어요.";
    S.msg[o] = { turn: C.st.turn, ok: !res || !!res.accept, text: text };
    C.ui.live(text);
    K.bus.emit("a2:proposed", { to: o, accept: res && res.accept });
    K.bus.emit("a2:over-refresh", "diplo");
  }
  function declare(o, ds) {
    C.ui.confirm({ title: C.fname(o) + "에 선전포고", danger: true, ok: "선전포고", cancel: "취소",
      message: (ds.trade ? "통상 조약이 깨지고 우호가 내려가요. " : "우호가 내려가요. ") + (ds.ally ? "동맹을 깨면 모든 세력의 우호가 6 떨어져요. " : "") + "그 세력 고을로 낸 무역로는 끊겨요. 되돌릴 수 없어요." }).then(function (y) {
      if (!y) return;
      var r = C.act({ type: "declareWar", to: o });
      if (r.ok) { S.msg[o] = { turn: C.st.turn, ok: false, text: K.josa(C.fname(o), "와") + " 전쟁이 시작됐어요." }; if (C.st.factions[o].kind === "ai" && C.sheets.leaderLine) C.sheets.leaderLine(o, "declare_war"); }
    });
  }

  /* ---------------- 거래 만들기 ---------------- */
  function dealDialog(o) {
    var st = C.st, me = C.viewer, F = st.factions[me], O = st.factions[o];
    var mine = C.E.goodsOf(st, me), theirs = C.E.goodsOf(st, o);
    var state = { gGold: 0, gGpt: 0, gGood: "", tGold: 0, tGpt: 0, tGood: "" };
    function num(label, key, max) {
      var inp = el("input", { class: "k-input a2-num", type: "number", min: "0", max: String(max), step: "5", value: "0", inputmode: "numeric", "aria-label": label });
      inp.addEventListener("input", function () { state[key] = Math.max(0, Math.min(max, parseInt(inp.value, 10) || 0)); upd(); });
      return el("label", { class: "a2-deal__f" }, el("span", { text: label }), inp);
    }
    function goodSel(label, key, list) {
      var s = el("select", { class: "k-input", "aria-label": label }, el("option", { value: "", text: "없음" }));
      list.forEach(function (g) { s.appendChild(el("option", { value: g, text: C.goodName(g) })); });
      s.addEventListener("change", function () { state[key] = s.value; upd(); });
      return el("label", { class: "a2-deal__f" }, el("span", { text: label }), s);
    }
    var giveGoods = Object.keys(mine).filter(function (g) { return !theirs[g]; });
    var getGoods = Object.keys(theirs).filter(function (g) { return !mine[g]; });
    var verdict = el("p", { class: "a2-deal__v", role: "status" });
    var body = el("div", { class: "a2-deal" },
      el("div", { class: "a2-deal__who" }, C.portrait(o, 64), el("p", { text: C.fname(o) + "의 " + K.josa(C.leader(o), "와") + " 거래해요. 특산물을 나눠 써도 우리 특산물은 그대로 남아요." })),
      el("div", { class: "a2-deal__cols" },
        el("fieldset", { class: "a2-deal__col" }, el("legend", { text: "우리가 주는 것" }),
          num("한 번에 주는 엽전", "gGold", Math.floor(F.gold)), num("10턴 동안 매 턴 주는 엽전", "gGpt", 20), goodSel("특산물 나눠 쓰기(10턴)", "gGood", giveGoods)),
        el("fieldset", { class: "a2-deal__col" }, el("legend", { text: "우리가 받는 것" }),
          num("한 번에 받는 엽전", "tGold", Math.floor(O.gold)), num("10턴 동안 매 턴 받는 엽전", "tGpt", 20), goodSel("특산물 나눠 쓰기(10턴)", "tGood", getGoods))),
      verdict);
    function lists() {
      var give = [], get = [];
      if (state.gGold) give.push({ k: "gold", n: state.gGold });
      if (state.gGpt) give.push({ k: "gpt", n: state.gGpt });
      if (state.gGood) give.push({ k: "good", g: state.gGood });
      if (state.tGold) get.push({ k: "gold", n: state.tGold });
      if (state.tGpt) get.push({ k: "gpt", n: state.tGpt });
      if (state.tGood) get.push({ k: "good", g: state.tGood });
      return { give: give, get: get };
    }
    function upd() {
      var l = lists();
      verdict.textContent = "";
      if (!l.give.length && !l.get.length) { verdict.textContent = "주고받을 것을 골라 주세요."; return; }
      if (O.kind !== "ai") { verdict.textContent = "상대 차례에 받아들일지 정해요."; return; }
      var ev = C.E.evaluateDeal(st, o, me, l.give, l.get);
      verdict.append(I.node(ev.accept ? "check" : "warn", 20), el("span", { text: ev.accept ? " 받아들일 것 같아요." : " 이대로는 어려워 보여요. 더 주거나 덜 받아 보세요." }));
    }
    upd();
    C.ui.dialog({ title: "거래", body: body, actions: [{ label: "취소", kind: "secondary", value: null },
      { label: "제안 보내기", kind: "primary", primary: true, onClick: function () { var l = lists(); if (!l.give.length && !l.get.length) { C.note(C.why("empty"), { kind: "warn" }); return false; } send(o, l.give, l.get); } }] });
  }

  return { renderOver: renderOver, dealDialog: dealDialog };
});
