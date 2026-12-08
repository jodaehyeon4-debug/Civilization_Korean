/* ui/queue.js — 공사 판(07_ux_plan 4.8.1)
 *   머리: 공사 · 매 턴 생산 N · 대기열 n/4 + [규칙 보기 ▾]
 *   짓는 순서: 줄 64px(아이콘 · 이름 · 고을 · 진행 · 8px 막대 · %·턴 · [↑][↓] · [사기 엽전 N] · [빼기]) — 빼기는 되돌리기가 있어 확인창 없음
 *   넣을 수 있는 것: 고을 순환 머리(◀ 고을 ▶ + "지은 N + 대기 M = K/2칸" + [빈 칸 있는 고을만]) → 추천(최대 2, 이유)
 *     → 지금 넣을 수 있음(효과 수치 · 걸리는 턴 · 사기 값 · [넣기], 지형 조건 시설은 근거 한 줄) → 부대·상인 → 잠김(접힘)
 *   다른 모듈이 여는 법: C.openOver("queue", {city, hl:"rec"|"merchant"|"<시설 id>"}) — hl 줄을 석황 테두리로 강조하고 그 줄로 스크롤.
 * 데이터: E.buildOptions · E.buildPreview(턴·효과) · E.suggest(…,"build") · E.buyPrice
 */
K.define("a2queue", function (K) {
  "use strict";
  var C = K.require("a2ctx");
  var el = K.el;
  var I = K.require("icons");
  var pickCity = null, onlyFree = false, hl = null, lockOpen = false;

  /** 공사 줄을 가리키면 지도 렌즈에 그 시설을 지을 수 있는 고을을 밝힘(a2lens 없으면 아무 일 없음). 판이 닫히면 끔 */
  var lensOn = null, lensTimer = null;
  function lensPv(spec) {
    var L = null;
    try { L = K.require("a2lens"); } catch (e) { L = null; }
    if (!L || !L.preview) return;
    var key = spec ? spec.id : null;
    if (key === lensOn) return;
    lensOn = key;
    try { L.preview(spec || null); } catch (e) {}
    if (spec && !lensTimer) lensTimer = setInterval(function () { if (C.over !== "queue") { clearInterval(lensTimer); lensTimer = null; lensPv(null); } }, 300);
    if (!spec && lensTimer) { clearInterval(lensTimer); lensTimer = null; }
  }
  function T(path, def, vars) { return C.t("W22." + path, def, vars); }
  function W27(path, def, vars) { return C.t("W27." + path, def, vars); }

  /** 효과 조각(자원색 아이콘 + 숫자) — sheets.js와 같은 모양 */
  var RES_IC = { food: "food", prod: "prod", gold: "gold", cult: "culture", sci: "science", happy: "morale" };
  function effNodes(pv) {
    var out = [];
    ["food", "prod", "gold", "cult", "sci", "happy"].forEach(function (k) {
      var v = pv.delta && pv.delta[k];
      if (!v) return;
      var tpl = T("delta." + k, { food: "식량 {v}/턴", prod: "생산 {v}/턴", gold: "엽전 {v}/턴", cult: "문화 {v}/턴", sci: "과학 {v}/턴", happy: "민심 {v}" }[k]);
      var at = tpl.indexOf("{v}");
      out.push(el("span", { class: "a2-eff a2-eff--" + k + (v < 0 ? " is-neg" : "") }, I.node(RES_IC[k], 20),
        el("span", { text: tpl.slice(0, at) }), el("span", { class: "a2-eff__v", text: C.fmt(v) }), el("span", { text: tpl.slice(at + 3) })));
    });
    if (pv.extra && pv.extra.routeCap) out.push(el("span", { class: "a2-eff" }, I.node("u-merchant", 20), el("span", { text: T("delta.routeCap", "무역로 +{v}", { v: pv.extra.routeCap }) })));
    if (pv.extra && pv.extra.defense) out.push(el("span", { class: "a2-eff" }, I.node("f-castle", 20), el("span", { text: T("delta.defense", "수비 +{v}", { v: pv.extra.defense.def }) })));
    return out;
  }
  function unitLine(t) {
    var R = C.E.rules.UNITS[t];
    var era = C.st.factions[C.viewer].era, b = 3 * (era - 1);
    return "공 " + (R.atk + b) + " · 방 " + (R.def + b) + " · 이동 " + R.mv + (R.ranged ? " · 원거리" : "") + (R.naval ? " · 바닷길" : "");
  }
  function projDesc(id) {
    if (id === "festival") { var P = C.E.rules.PROJECTS.festival; return "문화 +" + P.cult + " 바로 · " + P.turns + "턴 동안 민심 +" + P.happy + " · 같은 고을은 " + P.cooldown + "턴 뒤에 다시"; }
    if (id === "satellite") return "과학 승리의 마지막 단계";
    if (id === "expo") return "경제 승리의 마지막 단계 · 엽전을 내면 바로 열려요";
    return "";
  }
  function merchantLine(mk) {
    var M = C.E.rules.MERCHANTS[mk] || {};
    return "무역로 1개 · 최대 " + (M.maxDist >= 99 ? "바닷길 어디든" : M.maxDist + "고을");
  }
  /** 지형 조건 시설의 근거 한 줄(규칙 변경 없이 학습 효과 — Neon G3) */
  function landWhy(id, city) {
    var Wc = C.E.W().city[city];
    if (!Wc) return "";
    var land = W27("lens.land", {});
    if (id === "paddy") return W27("lens.banner.build_ok", "{fac} 가능 · {land} {p}%", { fac: C.facName(id, 1), land: land.plain || "평야", p: Math.round((Wc.terr.p || 0) * 100) });
    if (id === "mine") return W27("lens.banner.build_ok", "{fac} 가능 · {land} {p}%", { fac: C.facName(id, 1), land: land.mountain || "산", p: Math.round((Wc.mount || 0) * 100) });
    if (id === "port") return C.facName(id, 1) + " 가능 · " + (land.sea || "바닷가");
    return "";
  }
  function lockWhy(o, city) {
    var cn = C.cname(city);
    if (o.why === "needTech" && o.tech) return T("preview.build_no_tech", "필요: {tech}", { tech: C.techName(o.tech) });
    if (o.why === "needPlain") return T("preview.build_no_plain", "평야가 40% 안 돼요");
    if (o.why === "needCoast") return T("preview.build_no_coast", "바닷가 고을이 아니에요");
    if (o.why === "needMountain") return T("preview.build_no_mountain", "산이 40% 안 되고 광물 특산물도 없어요");
    if (o.why === "noSlot") { var s = C.sheets.slotInfo(city); return T("preview.build_no_full", "{city} 칸이 꽉 찼어요(지은 {built} + 대기 {queued} = {used}/{cap}칸)", { city: cn, built: s.built, queued: s.queued, used: s.used, cap: s.cap }); }
    if (o.why === "queueFull") return T("preview.build_no_queue", "대기열이 꽉 찼어요({n}/{n})", { n: C.E.rules.ECON.queueMax || 4 });
    return C.why(o.why);
  }

  function renderOver(name, head, body, arg) {
    var st = C.st, f = C.viewer, F = st.factions[f];
    var my = C.myTurn();
    var QMAX = C.E.rules.ECON.queueMax || 4;
    var refreshing = !!arg && arg === (document.getElementById("a2-over") || {})._arg;   // 행동 뒤 다시 그리기(a2:over-refresh)
    if (arg && arg.city != null) pickCity = arg.city;
    if (arg && arg.hl !== undefined) hl = arg.hl;
    // 한 줄의 진실(08 검토 M2): 인장이 말한 추천(E.nextActions 공사 1순위 = suggest 1위)이 판의 첫 [넣기] · 기본 버튼.
    // 판을 (탭 등에서) 고을 지정 없이 열면 그 추천 고을부터 보여 준다. 그 고을의 추천은 "지금 넣을 수 있음" 맨 위(상인 포함).
    var recs = [];
    try { recs = C.E.suggest(st, f, "build", 2) || []; } catch (e) { recs = []; }
    var want = arg && arg.rec && arg.rec.id ? arg.rec : null;
    if (want) {
      var wi = -1;
      recs.forEach(function (r, k) { if (wi < 0 && r.id === want.id && r.city === want.city) wi = k; });
      if (wi > 0) recs.unshift(recs.splice(wi, 1)[0]);
      else if (wi < 0) recs.unshift({ id: want.id, city: want.city, kind: want.kind, mk: want.mk, why: [] });
      recs = recs.slice(0, 2);
    }
    if (!refreshing && !(arg && arg.city != null) && recs[0] && st.owner[recs[0].city] === f) pickCity = recs[0].city;
    var merchFirst = !!(arg && arg.merchant);       // 무역 판 [상인 만들기](C2): 상인 줄을 맨 위·강조
    if (merchFirst) hl = "merchant";
    var order = C.sheets.cityOrder ? C.sheets.cityOrder() : C.myCities(f);
    if (pickCity == null || st.owner[pickCity] !== f) pickCity = F.capital != null && st.owner[F.capital] === f ? F.capital : order[0];
    var host = document.getElementById("a2-over");
    host._arg = merchFirst ? { city: pickCity, merchant: true } : { city: pickCity };
    host.classList.add("a2-panel", "a2-qp");
    var prod = C.E.income(st, f).net.prod || 0;

    /* ---- 머리 ---- */
    var rules = el("details", { class: "a2-qp__rules" }, el("summary", {}, I.node("help", 20), el("span", { text: "규칙 보기" })),
      el("p", { text: "생산은 짓는 순서 맨 위(1번) 공사에 먼저 들어가고, 남으면 다음 공사로 넘어가요. [바로 짓기]는 남은 생산 1당 엽전 2를 내고 바로 끝내요. 유산과 인공위성은 바로 지을 수 없어요." }));
    head.append(el("h2", { text: "공사" }),
      el("div", { class: "a2-qp__headrow" }, el("p", { class: "a2-over__sub" }, I.node("prod", 20), el("span", { text: "매 턴 생산 " + prod + " · 대기열 " + F.queue.length + "/" + QMAX })), rules));

    /* ---- 짓는 순서 ---- */
    var qsec = el("section", { class: "a2-qp__sec a2-qp__queue" }, el("h3", { class: "a2-h", text: "짓는 순서 " + F.queue.length + "/" + QMAX }));
    if (!F.queue.length) qsec.appendChild(el("p", { class: "a2-qp__empty" }, I.node("prod", 20), el("span", { text: "대기열이 비었어요. 아래 추천이나 목록에서 [넣기]를 눌러요." })));
    var ol = el("ol", { class: "a2-qlist" }), cum = 0;
    F.queue.forEach(function (q, idx) {
      var price = C.E.buyPrice(st, f, idx);
      cum += Math.max(0, q.cost - q.prog);
      var turns = prod > 0 ? Math.max(1, Math.ceil(cum / prod)) : null;
      var pct = Math.round(q.prog / Math.max(1, q.cost) * 100);
      var sub = C.cname(q.city) + " · " + q.prog + "/" + q.cost;
      // 사기 미리보기는 고을·진행 줄과 떼어 [사기] 버튼 쪽 셋째 줄로(09 검수 #59: "지금 완공"과 "3턴"이 한 줄에 붙어 헷갈림)
      var buyLine = price == null ? null : F.gold >= price
        ? C.t("WD.queue.buy_line", "", { gold: Math.floor(F.gold), gold2: Math.floor(F.gold - price) })
        : T("preview.buy_no", "엽전이 {n} 모자라요", { n: Math.ceil(price - F.gold) });
      var row = el("li", { class: "a2-qrow" },
        el("span", { class: "a2-qrow__no k-num", text: String(idx + 1) }),
        I.node(C.itemIcon(q), 24),
        el("div", { class: "a2-qrow__main" },
          el("p", { class: "a2-qrow__t", text: C.itemName(q) }),
          el("p", { class: "a2-qrow__s", text: sub }),
          buyLine ? el("p", { class: "a2-qrow__buy" + (F.gold >= price ? "" : " is-no") }, I.node("gold", 20), el("span", { text: buyLine })) : null,
          el("div", { class: "a2-qrow__bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(q.cost), "aria-valuenow": String(q.prog), "aria-label": C.itemName(q) + " 진행" }, el("i", { style: "width:" + pct + "%" }))),
        el("p", { class: "a2-qrow__eta k-num", text: pct + "% · " + (turns != null ? turns + "턴" : "멈춤") }),
        el("div", { class: "a2-qrow__acts" },
          // 대기열이 1개면 순서 화살표를 감춤(09 검수 #59)
          F.queue.length > 1 ? C.ui.btn({ kind: "icon", icon: "chevron-up", label: "앞으로", disabled: !my || idx === 0, onClick: function () { C.act({ type: "queueMove", idx: idx, dir: -1 }); } }) : null,
          F.queue.length > 1 ? C.ui.btn({ kind: "icon", icon: "chevron-down", label: "뒤로", disabled: !my || idx === F.queue.length - 1, onClick: function () { C.act({ type: "queueMove", idx: idx, dir: 1 }); } }) : null,
          price != null ? C.ui.btn({ kind: "secondary", icon: "gold", label: "바로 짓기 " + price, disabled: !my || F.gold < price, reason: "엽전이 모자라요",
            onClick: function () { var r = C.act({ type: "buy", idx: idx }); if (r.ok) C.ui.live(K.josa(C.itemName(q), "을") + " 엽전 " + K.josa(price, "으로") + " 바로 지었어요."); } }) : null,
          C.ui.btn({ kind: "icon", icon: "close", label: "빼기", disabled: !my, onClick: function () {
            var r = C.act({ type: "queueRemove", idx: idx });
            if (r.ok) C.ui.live(K.josa(C.itemName(q), "을") + " 대기열에서 뺐어요" + (q.prog > 0 ? ". 쌓인 진행 " + K.josa(q.prog, "이") + " 사라졌어요." : "."));
          } })));
      ol.appendChild(row);
    });
    qsec.appendChild(ol);

    /* ---- 넣을 수 있는 것 ---- */
    var asec = el("section", { class: "a2-qp__sec a2-qp__add" }, el("h3", { class: "k-vh", text: "넣을 수 있는 것" }));
    var qFull = F.queue.length >= QMAX;
    function addItem(item) {
      if (!my) { C.note(C.why("notYourTurn"), { kind: "warn" }); return; }
      var r = C.act({ type: "queueAdd", item: item });
      if (r.ok) { C.ui.live(C.cname(item.city) + " 대기열에 " + K.josa(C.itemName(item), "을") + " 넣었어요."); K.bus.emit("a2:queued", item); }
    }
    function addBtn(item, ok, why) {
      return C.ui.btn({ kind: "secondary", label: "넣기", class: "a2-opt__add", disabled: !ok || !my || qFull, reason: why || "",
        ariaLabel: C.cname(item.city) + "에 " + C.itemName(item) + " 넣기", onClick: function () { addItem(item); } });
    }
    // 1. 고을 순환 머리
    var list = order.filter(function (c) { return !onlyFree || !C.sheets.slotInfo(c).full || c === pickCity; });
    var ci = Math.max(0, list.indexOf(pickCity));
    function go(d) { var n = list[(ci + d + list.length) % list.length]; pickCity = n; C.openOver("queue", { city: n }); }
    var sel = el("select", { class: "k-input a2-citysel", "aria-label": "공사할 고을" });
    list.forEach(function (c) { var o = el("option", { value: String(c), text: C.cname(c) + (c === F.capital ? " · 도읍" : "") }); if (c === pickCity) o.selected = true; sel.appendChild(o); });
    sel.addEventListener("change", function () { pickCity = +sel.value; C.openOver("queue", { city: pickCity }); });
    var si = C.sheets.slotInfo(pickCity);
    var cyc = el("div", { class: "a2-cycle a2-qp__cycle" },
      C.ui.btn({ kind: "icon", icon: "back", label: "이전 고을", class: "a2-cycle__prev", disabled: list.length < 2, onClick: function () { go(-1); } }),
      el("span", { class: "a2-cycle__t" }, sel, el("span", { class: "a2-cycle__i k-num", text: "고을 " + (ci + 1) + "/" + list.length })),
      C.ui.btn({ kind: "icon", icon: "next", label: "다음 고을", class: "a2-cycle__next", disabled: list.length < 2, onClick: function () { go(1); } }));
    var free = C.ui.btn({ kind: "quiet", icon: onlyFree ? "check" : "f-market", label: "빈 칸 있는 고을만", pressed: onlyFree, onClick: function () { onlyFree = !onlyFree; C.openOver("queue", { city: pickCity }); } });
    var slotP = el("p", { class: "a2-qp__slots" + (si.full ? " is-full" : "") }, I.node(si.full ? "lock" : "f-market", 20),
      el("span", { text: T("preview.build_slots", "지은 {built} + 대기 {queued} = {used}/{cap}칸", si) + (si.full ? " · 꽉 참" : "") }));
    asec.append(cyc, el("div", { class: "a2-qp__cityrow" }, slotP, free));
    if (si.full) {
      var other = order.filter(function (c) { return !C.sheets.slotInfo(c).full; })[0];
      if (other != null) asec.appendChild(C.ui.btn({ kind: "quiet", icon: "next", label: "빈 칸 있는 고을로: " + C.cname(other), class: "a2-qp__jump", onClick: function () { pickCity = other; C.openOver("queue", { city: other }); } }));
    }
    if (qFull) asec.appendChild(el("p", { class: "a2-qp__warn" }, I.node("lock", 20), el("span", { text: T("preview.build_no_queue", "대기열이 꽉 찼어요({n}/{n})", { n: QMAX }) })));

    var mslot = el("div", { class: "a2-qp__merch" });
    asec.appendChild(mslot);
    // 2. 추천 이유 한 줄
    function whyOf(r) {
      return (r.why || []).map(function (w) { return W27("why." + w.code, "", { n: w.n != null ? w.n : (w.code === "capFull" ? C.E.routeCapacity(st, f) : ""), city: w.city != null ? C.cname(w.city) : "" }); }).filter(Boolean)[0] || "";
    }
    function rkey(id, mk) { return id + (mk ? ":" + mk : ""); }
    var recHere = {}, recRank = {};
    recs.forEach(function (r, ri) { if (r.city === pickCity && recHere[rkey(r.id, r.mk)] == null) { recHere[rkey(r.id, r.mk)] = r; recRank[rkey(r.id, r.mk)] = ri; } });
    var recOther = recs.filter(function (r) { return r.city !== pickCity; });

    // 3~5. 이 고을 목록
    var opts = C.E.buildOptions(st, f, pickCity);
    var now = [], units = [], locked = [];
    opts.forEach(function (o) {
      if (o.why === "queued" || o.why === "maxLevel" || o.why === "wrongCity" || o.why === "wonderTaken") return;
      if (o.kind === "project" && o.id === "expo" && !o.ok) return;
      var isUnit = o.kind === "unit" && !recHere[rkey(o.id, o.mk)];   // 추천된 부대·상인은 "지금 넣을 수 있음" 맨 위로
      if (!o.ok && o.why !== "queueFull") locked.push(o);
      else (isUnit ? units : now).push(o);
    });
    function rr(o) { var k = recRank[rkey(o.id, o.mk)]; return k == null ? 99 : k; }
    now = now.map(function (o, k) { return { o: o, k: k }; }).sort(function (a, b) { return rr(a.o) - rr(b.o) || a.k - b.k; }).map(function (x) { return x.o; });
    function optRow(o) {
      var item = { kind: o.kind, id: o.id, city: pickCity };
      if (o.mk) item.mk = o.mk;
      var pv = C.E.buildPreview(st, f, item);
      var nm = C.itemName(item);
      var eff = o.kind === "bld" ? effNodes(pv) : [];
      var desc = o.kind === "unit" ? (o.id === "merchant" ? merchantLine(o.mk) : unitLine(o.id))
        : o.kind === "wonder" ? (C.t("W16." + o.id + ".desc", []) || [])[0] || "" : o.kind === "project" ? projDesc(o.id)
        : C.t("W17.facility." + o.id + ".text", "");
      var land = o.kind === "bld" ? landWhy(o.id, pickCity) : "";
      var rec = recHere[rkey(o.id, o.mk)] || null;
      var on = (hl === "rec" && rec && recRank[rkey(o.id, o.mk)] === 0) || hl === o.id || (hl === "merchant" && o.id === "merchant");
      var rw = rec ? whyOf(rec) : "";
      var li = el("li", { class: "a2-opt" + (rec ? " is-rec" : "") + (on ? " is-hl" : ""), "data-id": o.id + (o.mk ? ":" + o.mk : "") },
        el("span", { class: "a2-opt__ic" }, I.node(C.itemIcon(item), 24)),
        el("span", { class: "a2-opt__main" },
          el("span", { class: "a2-opt__t" }, el("span", { text: nm }), rec ? el("span", { class: "a2-opt__rec", text: "추천" + (rw ? " · " + rw : "") }) : null),
          eff.length ? el("span", { class: "a2-opt__eff" }, eff) : desc ? el("span", { class: "a2-opt__s", text: desc }) : null,
          land ? el("span", { class: "a2-opt__s", text: land }) : null),
        el("span", { class: "a2-opt__c k-num" },
          el("span", { class: "a2-opt__turns", text: pv.turns != null ? pv.turns + "턴" : "" }),
          pv.buy != null && o.kind !== "project" ? el("span", { class: "a2-opt__buy" }, I.node("gold", 20), el("span", { text: String(pv.buy) })) : null),
        addBtn(item, o.ok || o.why === "queueFull", o.why === "queueFull" ? lockWhy(o, pickCity) : ""));
      if (o.kind === "bld") {
        var pvOn = function () { lensPv({ kind: "build", id: o.id }); }, pvOff = function () { lensPv(null); };
        li.addEventListener("mouseenter", pvOn); li.addEventListener("mouseleave", pvOff);
        li.addEventListener("focusin", pvOn); li.addEventListener("focusout", pvOff);
      }
      return li;
    }
    if (now.length) {
      var ul = el("ul", { class: "a2-opts a2-qp__now" });
      now.forEach(function (o) { ul.appendChild(optRow(o)); });
      asec.append(el("h4", { class: "a2-h4", text: "지금 넣을 수 있음 · " + C.cname(pickCity) }), ul);
    } else asec.appendChild(el("p", { class: "a2-qp__empty" }, I.node("lock", 20), el("span", { text: si.full ? lockWhy({ why: "noSlot" }, pickCity) : "이 고을에 지금 넣을 수 있는 시설이 없어요." })));
    // 다른 고을 추천(최대 2, 이유 한 줄) — 고른 고을 목록 아래
    if (recOther.length) {
      var rl = el("ul", { class: "a2-opts a2-qp__recs" });
      recOther.forEach(function (r) {
        var item = { kind: r.kind || "bld", id: r.id, city: r.city };
        if (r.mk) item.mk = r.mk;
        var pv = C.E.buildPreview(st, f, item);
        var why = whyOf(r);
        var on = (hl === "rec" && recs[0] === r) || hl === r.id;
        rl.appendChild(el("li", { class: "a2-opt is-rec" + (on ? " is-hl" : ""), "data-id": rkey(r.id, r.mk) },
          el("span", { class: "a2-opt__ic" }, I.node(C.itemIcon(item), 24)),
          el("span", { class: "a2-opt__main" },
            el("span", { class: "a2-opt__t" }, el("span", { text: C.itemName(item) + " · " + C.cname(r.city) + (pv.turns != null ? " · " + pv.turns + "턴" : "") }), el("span", { class: "a2-opt__rec", text: "추천" })),
            el("span", { class: "a2-opt__eff" }, effNodes(pv)),
            why ? el("span", { class: "a2-opt__s", text: why }) : null),
          addBtn(item, pv.ok && !pv.queued, "")));
      });
      asec.append(el("h4", { class: "a2-h4", text: "다른 고을 추천" }), rl);
    }
    if (merchFirst) {
      // 상인 줄(만들 수 있는 것 → 잠긴 것 이유)을 고을 머리 바로 아래로
      var mOk = units.filter(function (o) { return o.id === "merchant"; });
      var mNo = locked.filter(function (o) { return o.kind === "unit" && o.id === "merchant"; });
      units = units.filter(function (o) { return o.id !== "merchant"; });
      var mul = el("ul", { class: "a2-opts a2-qp__mlist" });
      mOk.forEach(function (o) { mul.appendChild(optRow(o)); });
      if (!mOk.length) mNo.forEach(function (o) {
        mul.appendChild(el("li", { class: "a2-opt is-locked is-hl", "data-id": "merchant:" + o.mk },
          el("span", { class: "a2-opt__ic" }, I.node("lock", 24)),
          el("span", { class: "a2-opt__main" }, el("span", { class: "a2-opt__t", text: C.itemName({ kind: "unit", id: "merchant", mk: o.mk, city: pickCity }) }), el("span", { class: "a2-opt__s", text: lockWhy(o, pickCity) }))));
      });
      if (mul.children.length) mslot.append(el("h4", { class: "a2-h4", text: "상인 · " + C.cname(pickCity) + "에서 출발" }), mul);
    }
    if (units.length) {
      var cap = K.require("eng.culture").unitCap ? K.require("eng.culture").unitCap(st, f) : null;
      var have = st.units.filter(function (u) { return u.f === f && u.t !== "merchant"; }).length;
      var uul = el("ul", { class: "a2-opts a2-qp__units" });
      units.forEach(function (o) { uul.appendChild(optRow(o)); });
      asec.append(el("h4", { class: "a2-h4", text: "부대·상인" + (cap != null ? " · 전투 부대 " + have + "/" + cap : "") }), uul);
    }
    if (locked.length) {
      var lul = el("ul", { class: "a2-opts a2-qp__locked" });
      locked.forEach(function (o) {
        var item = { kind: o.kind, id: o.id, city: pickCity };
        if (o.mk) item.mk = o.mk;
        lul.appendChild(el("li", { class: "a2-opt is-locked" },
          el("span", { class: "a2-opt__ic" }, I.node("lock", 24)),
          el("span", { class: "a2-opt__main" }, el("span", { class: "a2-opt__t", text: C.itemName(item) }), el("span", { class: "a2-opt__s", text: lockWhy(o, pickCity) }))));
      });
      var lact = el("span", { class: "a2-qp__lock-act", text: lockOpen ? T("W22.queue.lock_close", "접기") : T("W22.queue.lock_open", "펼치기") });
      var det = el("details", { class: "a2-qp__lock" }, el("summary", {}, I.node("lock", 20), el("span", { text: T("W22.queue.lock_n", "잠긴 것 {n}개", { n: locked.length }) }), lact), lul);
      if (lockOpen) det.open = true;
      det.addEventListener("toggle", function () { lockOpen = det.open; lact.textContent = det.open ? T("W22.queue.lock_close", "접기") : T("W22.queue.lock_open", "펼치기"); });
      asec.appendChild(det);
    }
    body.append(el("div", { class: "a2-qp__cols" }, qsec, asec));
    // 화면의 기본(석황) 버튼은 하나: 강조한 줄, 없으면 첫 추천 줄의 [넣기]
    var lead = body.querySelector(".a2-opt.is-hl .a2-opt__add:not([aria-disabled])") || body.querySelector(".a2-opt.is-rec .a2-opt__add:not([aria-disabled])");
    if (lead) lead.classList.replace("k-btn--secondary", "k-btn--primary");
    // 강조한 줄로 스크롤(인장 판 "공사 넣기"·무역 판 "상인 만들기"에서 열 때)
    if (hl != null) {
      var tgt = body.querySelector(".a2-opt.is-hl");
      if (tgt && arg && arg.hl !== undefined) setTimeout(function () { try { tgt.scrollIntoView({ block: "nearest" }); } catch (e) {} }, 0);
      if (!arg || arg.hl === undefined) hl = null;     // 다시 그릴 때(행동 뒤) 한 번 더 보이고 사라짐
    }
    if (!refreshing) { var fc = pickCity; requestAnimationFrame(function () { if (C.over === "queue") insetFocus(fc); }); }
  }
  /** 판이 열리면(또는 고을을 바꾸면) 지도 카메라 오른쪽 여백 = 판 폭, 그 고을을 남은 지도 가운데로(08 검토 Fable 보통2·사소12).
   *  닫을 때 여백·시점은 a2_main closeOver(restoreView)가 되돌림. 전체 폭 판(N·M 세로)에서는 안 함 */
  function insetFocus(city) {
    var h = document.getElementById("a2-over"), MV = C.MV;
    if (!h || h.hidden || !MV || !MV.setInsets) return;
    var w = h.getBoundingClientRect().width;
    if (!(w > 0 && w < window.innerWidth * 0.8)) return;
    MV.setInsets({ right: Math.round(w) });
    if (city != null && MV.focus) MV.focus(city, { zoom: MV.getView().zoom, ms: K.reducedMotion() ? 0 : 300 });
  }
  /** 덮개 닫힐 때 다음 번 강조 지움(외부에서 부를 수 있음) */
  function clearHl() { hl = null; lensPv(null); }
  return { renderOver: renderOver, clearHl: clearHl };
});
