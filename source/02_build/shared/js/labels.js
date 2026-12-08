/* labels.js — 지도 이름표 DOM 층 (01_plan.md C2, DESIGN.md 10·11장, 07_ux_plan 4.3)
 * 카메라가 바뀔 때만 transform 을 갱신한다(매 프레임 아님). 겹치면 priority 낮은 것부터 숨김.
 * 이름표는 상자·알약 없이 "한지 후광 글자"(글자 둘레 2px 테두리 — 지도 제작의 글자 후광).
 * DOM 층이라 3D·2D 렌더러와 무관하게 같은 모양으로 보인다.
 *
 *   var L = K.require("labels").create(rootEl, {project(w)→{x,y,visible}, zoom()→0..1, theme, resolve(item)→{x,y,z},
 *                                               band?()→0|1|2, insets?()→{top,right,bottom,left},
 *                                               blockers?()→[{x0,y0,x1,y1}] (root 좌표: 지도 위에 뜬 판 — 배너만 피함)})
 *   L.set(list)   [{id, text, unitId|xy|lonlat, priority(클수록 먼저), minZoom(0..1), kind, seal, sealColor, dy, cls, always, above, nudge}]
 *       kind: "unit"(기본) | "region"(산맥·평야: 띄어 쓴 글자) | "cost"(발걸음 숫자) | "note"(표식 이름) | "banner"(고을 배너, 아래)
 *       seal: "hex"|"circle"|"square"|"diamond" — 앱2 세력 고을 이름 앞 6px 인장 모양, sealColor "#hex"
 *       above: 다른 이름표 id — 그 이름표가 보이면 바로 위에 붙여 놓고(겹침 판정은 둘을 한 덩어리로), 안 보이면 제 자리(dy)
 *   L.update()  L.setTheme(theme)  L.destroy()  L.count()  L.remeasure()
 *   L.pressedUnit() → 방금 누른 배너의 unitId(0.8초 안, 한 번 읽으면 지움) 또는 null — mapview가 지도 누르기를 그 고을로 바꿈
 *   L.stats() → {n, shown, ms(마지막 갱신), avg(평균), runs}   (성능 측정용)
 *   글자 크기는 루트 글자 크기(rem)를 따른다 → 앱의 "글자 크게" 설정이 그대로 적용됨(ui:textscale 때 크기 다시 잼).
 *
 * 고을 배너(kind "banner", 07_ux_plan 4.3 — 앱2만 씀. 모양은 앱 CSS가 .kmap-bn 으로 정한다)
 *   {id, kind:"banner", unitId, priority, dy, always?, bn:{…}, lod?:{0:{…}|false, 1:…, 2:…}}
 *   bn(배너 내용) — 확대 단계(band)마다 lod[band]를 bn 위에 덮어씀. lod[band] === false 면 그 단계에서 숨김.
 *     city(data-city), f(세력 id | null → data-f="none"), shape("hex"|"circle"|"square"|"diamond"|"pole"),
 *     fill(문장 칸 바탕 #hex), mark(문장 모양 색 #hex), name, cap(도읍 성곽 아이콘), pop(인구 상자 숫자 | null),
 *     row2:{icon, text} | null(둘째 줄), slots:["b"|"e"|"W"|"w"] | null(시설 칸: 지음/빈칸/성곽 지음/성곽 빈칸),
 *     hp: 0..10 | null(수비 체력 10칸), st: "sel cand bad war seen mine flag"(공백으로 나눈 상태 → data-st),
 *     pin: true 면 화면 밖이어도 가장자리 안쪽에 붙여 보임(전국 보기 세력 깃발)
 *   item.pad: 겹침 판정 여백(px) — 배너 바깥 먹 고리(ux_map.css)만큼
 *   단계가 바뀌거나 내용(서명)이 바뀐 배너만 DOM을 다시 만들고 크기를 다시 잰다.
 */
K.define("labels", function (K) {
  "use strict";
  var STYLE_ID = "kmap-label-style";
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".kmap-labels{position:absolute;inset:0;pointer-events:none;overflow:hidden;contain:strict;}",
      ".kmap-lb{position:absolute;left:0;top:0;white-space:nowrap;will-change:transform;line-height:1.2;",
      "font-family:'IBM Plex Sans KR','Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-weight:600;font-size:0.875rem;",
      "color:var(--kmap-lb-fg,#251e18);letter-spacing:0;word-break:keep-all;",
      "text-shadow:var(--kmap-halo);}",
      ".kmap-lb[hidden]{display:none}",
      ".kmap-lb--region{font-weight:500;font-size:0.8125rem;letter-spacing:0.32em;color:var(--kmap-lb-muted,#564b42);}",
      ".kmap-lb--note{font-weight:500;font-size:0.8125rem;}",
      ".kmap-lb--cost{font-size:0.8125rem;font-variant-numeric:tabular-nums;min-width:1.25rem;text-align:center;padding:0 0.25rem;",
      "border:1.5px solid var(--kmap-lb-fg,#251e18);border-radius:2px;background:var(--kmap-lb-halo,#f2ece0);text-shadow:none;}",
      ".kmap-lb--big{font-size:1rem;}",
      ".kmap-lb svg{width:0.5rem;height:0.5rem;margin-right:0.25rem;vertical-align:0.05em;overflow:visible}",
      // 배너: 누를 수 있음(지도 끌기는 그대로 — 누르기만 mapview가 그 고을로 바꿈). 모양은 앱 CSS
      ".kmap-bn{pointer-events:auto;cursor:pointer;text-shadow:none;}",
    ].join("");
    document.head.appendChild(K.el("style", { id: STYLE_ID, text: css }));
  }
  function halo(c) {
    // 2px 날카로운 후광(번짐 없는 8방향 + 1px 보강)
    var o = [];
    [[2, 0], [-2, 0], [0, 2], [0, -2], [1.5, 1.5], [-1.5, 1.5], [1.5, -1.5], [-1.5, -1.5], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      o.push(d[0] + "px " + d[1] + "px 0 " + c);
    });
    return o.join(",");
  }
  function sealSvg(shape, color, stroke) {
    var s = { hex: '<polygon points="4,0 7.5,2 7.5,6 4,8 0.5,6 0.5,2"/>', circle: '<circle cx="4" cy="4" r="3.6"/>', square: '<rect x="0.6" y="0.6" width="6.8" height="6.8"/>', diamond: '<polygon points="4,0 8,4 4,8 0,4"/>' }[shape];
    if (!s) return "";
    return '<svg viewBox="0 0 8 8" aria-hidden="true"><g fill="' + K.esc(color || "currentColor") + '" stroke="' + K.esc(stroke) + '" stroke-width="1">' + s + "</g></svg>";
  }

  /* ---------- 고을 배너 ---------- */
  // 문장 모양(16 격자): 세력 인장 넷 + 주인 없는 고을의 빈 깃대
  var CREST = {
    hex: '<polygon points="8,1.2 14,4.6 14,11.4 8,14.8 2,11.4 2,4.6"/>',
    circle: '<circle cx="8" cy="8" r="6.4"/>',
    square: '<rect x="2.2" y="2.2" width="11.6" height="11.6"/>',
    diamond: '<polygon points="8,0.8 15.2,8 8,15.2 0.8,8"/>',
  };
  function crestSvg(shape) {
    if (shape === "pole")
      return '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15V1.5"/><path d="M4 2.5H13L10.6 5.6 13 8.7H4Z" fill="currentColor"/></svg>';
    var s = CREST[shape];
    return s ? '<svg viewBox="0 0 16 16" aria-hidden="true"><g fill="currentColor">' + s + "</g></svg>" : "";
  }
  function icon(name, size) {
    if (!name || !K.has || !K.has("icons")) return "";
    var I = K.require("icons");
    return I.has && !I.has(name) ? "" : I.icon(name, size || 16);
  }
  function bnEffective(d, band) {
    var base = d.bn || {};
    if (!d.lod || band == null || !(band in d.lod)) return base;
    var l = d.lod[band];
    if (l === false || l === null) return null;
    var o = {};
    for (var k in base) o[k] = base[k];
    for (k in l) o[k] = l[k];
    return o;
  }
  function bnSig(b) {
    if (!b) return "-";
    return [b.city, b.f, b.shape, b.fill, b.mark, b.name, b.cap ? 1 : 0, b.pop == null ? "" : b.pop,
      b.row2 ? (b.row2.icon || "") + "/" + b.row2.text : "", b.slots ? b.slots.join("") : "", b.hp == null ? "" : b.hp, b.st || "", b.pin ? 1 : 0].join("|");
  }
  function bnHtml(b) {
    var h = '<span class="kmap-bn__row"><span class="kmap-bn__crest" data-shape="' + K.esc(b.shape || "pole") + '"' +
      (b.fill ? ' style="--bn-fill:' + K.esc(b.fill) + ";--bn-mark:" + K.esc(b.mark || "currentColor") + '"' : "") + ">" + crestSvg(b.shape || "pole") + "</span>" +
      '<span class="kmap-bn__name">' + K.esc(b.name || "") + "</span>";
    if (b.cap) h += '<span class="kmap-bn__cap" title="도읍">' + icon("f-castle", 16) + "</span>";
    if (b.pop != null && b.pop !== "") h += '<span class="kmap-bn__pop">' + K.esc(String(b.pop)) + "</span>";
    h += "</span>";
    if (b.row2 || b.slots) {
      h += '<span class="kmap-bn__row2">';
      if (b.row2) h += (b.row2.icon ? '<span class="kmap-bn__ic" data-ic="' + K.esc(b.row2.icon) + '">' + icon(b.row2.icon, 16) + "</span>" : "") + '<span class="kmap-bn__t">' + K.esc(b.row2.text || "") + "</span>";
      if (b.slots && b.slots.length) {
        h += '<span class="kmap-bn__slots">';
        for (var i = 0; i < b.slots.length; i++) h += '<i data-s="' + K.esc(b.slots[i]) + '"></i>';
        h += "</span>";
      }
      h += "</span>";
    }
    if (b.hp != null) {
      h += '<span class="kmap-bn__hp" data-hp="' + b.hp + '">';
      for (var j = 0; j < 10; j++) h += j < b.hp ? "<i data-on></i>" : "<i></i>";
      h += "</span>";
    }
    return h;
  }
  function paintBanner(e, d, b, band) {
    e.className = "kmap-lb kmap-bn" + (d.cls ? " " + d.cls : "");
    e.setAttribute("data-city", b.city == null ? (d.unitId == null ? "" : d.unitId) : b.city);
    e.setAttribute("data-f", b.f || "none");
    e.setAttribute("data-band", band == null ? "" : band);
    if (b.st) e.setAttribute("data-st", b.st);
    else e.removeAttribute("data-st");
    e.innerHTML = bnHtml(b);
  }

  var DX0 = [0], DX = [0, -0.25, 0.25, -0.42, 0.42];   // 배너 옆으로 비키기(폭 비율)
  function create(root, o) {
    injectStyle();
    var layer = K.el("div", { class: "kmap-labels", aria: { hidden: "true" } });
    root.appendChild(layer);
    var items = [];
    var byId = Object.create(null);
    var theme = o.theme;
    var curBand = o.band ? o.band() : null;
    var perf = { ms: 0, sum: 0, runs: 0 };
    function applyTheme() {
      layer.style.setProperty("--kmap-lb-fg", theme.label.fg);
      layer.style.setProperty("--kmap-lb-halo", theme.label.halo);
      layer.style.setProperty("--kmap-lb-muted", theme.dark ? "#b2aa9d" : "#564b42");
      layer.style.setProperty("--kmap-halo", halo(theme.label.halo));
    }
    applyTheme();

    // 배너 누르기 기록: 지도 끌기(카메라)는 그대로 두고, "누르기"로 끝나면 mapview가 그 배너의 고을로 바꾼다
    var pressed = null;
    function onDown(e) {
      var t = e.target, b = t && t.closest ? t.closest(".kmap-bn") : null;
      pressed = b && b._unit != null ? { u: b._unit, t: K.now() } : null;
    }
    root.addEventListener("pointerdown", onDown, true);

    function measure(list) {
      // 쓰기(보이기) 다 하고 한 번에 읽기 → 배치 계산 한 번
      var need = [];
      list.forEach(function (it) {
        if (!it.w && !it.off) {
          it.el.hidden = false;
          need.push(it);
        }
      });
      need.forEach(function (it) {
        it.w = it.el.offsetWidth;
        it.h = it.el.offsetHeight;
      });
    }

    function buildBanner(it) {
      var b = bnEffective(it.d, curBand);
      var sig = bnSig(b);
      it.eff = b;
      it.off = !b;
      it.pin = !!(b && b.pin);
      it.pad = it.d.pad || 0;
      if (sig === it.sig) return false;
      it.sig = sig;
      if (b) paintBanner(it.el, it.d, b, curBand);
      it.el._unit = it.d.unitId;
      it.w = 0;
      it.h = 0;
      return true;
    }

    function set(list) {
      var old = Object.create(null);
      items.forEach(function (it) { old[it.d.id] = it; });
      var next = [];
      (list || []).forEach(function (d) {
        var it = old[d.id];
        if (d.kind === "banner") {
          if (it && it.d.kind === "banner") {
            delete old[d.id];
            it.d = d;
          } else {
            if (it) {
              delete old[d.id];
              layer.removeChild(it.el);
            }
            var eb = K.el("div", { class: "kmap-lb kmap-bn" });
            layer.appendChild(eb);
            it = { d: d, el: eb, w: 0, h: 0, sig: null, banner: true };
          }
          buildBanner(it);
        } else if (it && !it.banner && it.d.text === d.text && it.d.kind === d.kind && it.d.seal === d.seal) {
          it.d = d;
          delete old[d.id];
        } else {
          if (it) {
            delete old[d.id];
            layer.removeChild(it.el);
          }
          var cls = "kmap-lb kmap-lb--" + (d.kind || "unit") + (d.cls ? " " + d.cls : "");
          var e = K.el("div", { class: cls });
          if (d.seal) e.innerHTML = sealSvg(d.seal, d.sealColor, theme.label.halo) + K.esc(d.text);
          else e.textContent = d.text;
          layer.appendChild(e);
          it = { d: d, el: e, w: 0, h: 0 };
        }
        next.push(it);
      });
      for (var k in old) layer.removeChild(old[k].el);
      items = next;
      byId = Object.create(null);
      items.forEach(function (it) { byId[it.d.id] = it; });
      // 크기 재기(새로 만든 것만, 한 번에)
      measure(items);
      update();
    }

    function reband() {
      var changed = [];
      items.forEach(function (it) {
        if (it.banner && buildBanner(it)) changed.push(it);
      });
      measure(changed);
    }

    var pending = false;
    function update() {
      if (pending) return;
      pending = true;
      K.raf(doUpdate);
    }
    function doUpdate() {
      pending = false;
      var t0 = typeof performance !== "undefined" ? performance.now() : 0;
      var z = o.zoom();
      if (o.band) {
        var bnow = o.band();
        if (bnow !== curBand) {
          curBand = bnow;
          reband();
        }
      }
      var ins = o.insets ? o.insets() : null;
      var W = root.clientWidth, H = root.clientHeight;
      var X0 = ins ? ins.left || 0 : 0, Y0 = ins ? ins.top || 0 : 0;
      var X1 = W - (ins ? ins.right || 0 : 0), Y1 = H - (ins ? ins.bottom || 0 : 0);
      var blk = o.blockers ? o.blockers() : null;
      if (blk && !blk.length) blk = null;
      function blocked(r) {
        for (var b = 0; b < blk.length; b++) {
          var q = blk[b];
          if (r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0) return true;
        }
        return false;
      }
      // above(위에 붙는 이름표): 기준 이름표와 한 덩어리로 판정
      var kids = null;
      for (var a = 0; a < items.length; a++) {
        var ad = items[a].d;
        if (ad.above != null && byId[ad.above] && byId[ad.above] !== items[a]) {
          if (!kids) kids = Object.create(null);
          (kids[ad.above] = kids[ad.above] || []).push(items[a]);
        }
      }
      var kprio = function (it) {
        var p = it.d.priority || 0, ks = kids && kids[it.d.id];
        if (ks) for (var q = 0; q < ks.length; q++) p = Math.max(p, ks[q].d.priority || 0);
        return p;
      };
      var placed = [];
      var order = items.slice().sort(function (a, b) {
        return kids ? kprio(b) - kprio(a) : (b.d.priority || 0) - (a.d.priority || 0);
      });
      var done = kids ? Object.create(null) : null;
      var later = [];
      function place(it, free) {
        var d = it.d;
        if (it.off) return false;
        if (!it.banner && (d.minZoom || 0) > z + 1e-6) return false;
        var w = o.resolve(d);
        if (!w) return false;
        var p = o.project(w);
        if (!p.visible && !(it.pin && isFinite(p.x) && isFinite(p.y))) return false;
        if (!it.w) {
          it.el.hidden = false;
          it.w = it.el.offsetWidth;
          it.h = it.el.offsetHeight;
        }
        var x0 = p.x - it.w / 2, y = p.y - it.h + (d.dy || -6);
        if (it.pin) return placePin(it, x0, y);
        if (!(x0 > X0 - it.w && y > Y0 - it.h && x0 < X1 && y < Y1)) return false;
        if (it.banner && (y < Y0 || y + it.h > Y1)) return false;
        var ks = kids && kids[d.id];
        var top = y, kw = [];
        if (ks) {
          for (var q = 0; q < ks.length; q++) {
            var k = ks[q];
            if (k.off || (k.d.minZoom || 0) > z + 1e-6) continue;
            if (!k.w) {
              k.el.hidden = false;
              k.w = k.el.offsetWidth;
              k.h = k.el.offsetHeight;
            }
            top -= k.h + 2;
            kw.push([k, top]);
          }
        }
        var pd = it.pad || 0;
        // 배너는 자리가 막히면 옆으로 조금(폭의 절반 안 — 고을 점은 늘 배너 밑) 비켜 본다. 다른 이름표는 제자리만
        var tries = it.banner || d.nudge ? DX : DX0;   // d.nudge(앱1 발걸음 표 묶음): 배너처럼 옆으로 조금 비켜 봄 — 쓰지 않으면 전과 같음
        for (var t = 0; t < tries.length; t++) {
          var x = x0 + tries[t] * it.w;
          // 배너는 잘린 채로 두지 않는다(글자를 줄이지도 않음): 화면(덮인 곳 뺀 영역) 안에 다 들어올 때만
          if (it.banner && (x < X0 || x + it.w > X1)) continue;
          var r = { x0: x - 2 - pd, y0: top - 1 - pd, x1: x + it.w + 2 + pd, y1: y + it.h + 1 + pd };
          for (q = 0; q < kw.length; q++) {
            var kx = x + it.w / 2 - kw[q][0].w / 2;
            if (kx - 2 < r.x0) r.x0 = kx - 2;
            if (kx + kw[q][0].w + 2 > r.x1) r.x1 = kx + kw[q][0].w + 2;
          }
          if (blk && it.banner && blocked(r)) continue;
          var hit = false;
          if (!free) {
            for (var j = 0; j < placed.length; j++) {
              var pq = placed[j];
              if (r.x0 < pq.x1 && r.x1 > pq.x0 && r.y0 < pq.y1 && r.y1 > pq.y0) { hit = true; break; }
            }
          }
          if (hit) continue;
          placed.push(r);
          it.el.style.transform = "translate3d(" + Math.round(x) + "px," + Math.round(y) + "px,0)";
          for (q = 0; q < kw.length; q++) {
            var kk = kw[q][0];
            kk.el.style.transform = "translate3d(" + Math.round(x + it.w / 2 - kk.w / 2) + "px," + Math.round(kw[q][1]) + "px,0)";
            if (kk.el.hidden) kk.el.hidden = false;
            done[kk.d.id] = 1;
          }
          return true;
        }
        return false;
      }
      // 화면 밖으로 나간 "붙임(pin)" 배너(전국 보기 세력 깃발): 가장자리 안쪽으로 당겨 놓는다(아래는 하단 판 자리를 비움)
      function placePin(it, x, y) {
        var m = 8, mb = Math.min(84, Math.max(8, (Y1 - Y0) * 0.12)), pd = it.pad || 0;
        x = Math.max(X0 + m, Math.min(X1 - m - it.w, x));
        y = Math.max(Y0 + m, Math.min(Y1 - mb - it.h, y));
        for (var tr = 0; tr < 9; tr++) {
          var yy = y + (tr === 0 ? 0 : (tr % 2 ? 1 : -1) * Math.ceil(tr / 2) * (it.h + 6));
          if (yy < Y0 + m || yy > Y1 - mb - it.h) continue;
          var r = { x0: x - 2 - pd, y0: yy - 1 - pd, x1: x + it.w + 2 + pd, y1: yy + it.h + 1 + pd }, hit = blk ? blocked(r) : false;
          for (var j = 0; j < placed.length; j++) {
            var pq = placed[j];
            if (r.x0 < pq.x1 && r.x1 > pq.x0 && r.y0 < pq.y1 && r.y1 > pq.y0) { hit = true; break; }
          }
          if (hit) continue;
          placed.push(r);
          it.el.style.transform = "translate3d(" + Math.round(x) + "px," + Math.round(yy) + "px,0)";
          return true;
        }
        return false;
      }
      for (var i = 0; i < order.length; i++) {
        var it = order[i];
        if (kids && it.d.above != null && byId[it.d.above] && byId[it.d.above] !== it) {
          later.push(it);
          continue;
        }
        var show = place(it, !!it.d.always);
        if (it.el.hidden === show) it.el.hidden = !show;
      }
      // 기준 이름표가 안 보여서 위에 못 붙은 것: 제 자리에
      for (i = 0; i < later.length; i++) {
        var lt = later[i];
        if (done[lt.d.id]) continue;
        var sh = place(lt, !!lt.d.always);
        if (lt.el.hidden === sh) lt.el.hidden = !sh;
      }
      if (t0) {
        perf.ms = performance.now() - t0;
        perf.sum += perf.ms;
        perf.runs++;
      }
    }
    function remeasure() {
      items.forEach(function (it) { it.w = 0; it.h = 0; });
      measure(items);
      update();
    }
    var offScale = K.bus && K.bus.on ? K.bus.on("ui:textscale", function () { if (items.length) remeasure(); }) : null;
    return {
      set: set,
      update: update,
      remeasure: remeasure,
      setTheme: function (t) {
        theme = t;
        applyTheme();
        var cur = items.map(function (it) { return it.d; });
        items.forEach(function (it) { layer.removeChild(it.el); });
        items = [];
        set(cur);
      },
      destroy: function () {
        if (layer.parentNode) layer.parentNode.removeChild(layer);
        root.removeEventListener("pointerdown", onDown, true);
        if (typeof offScale === "function") offScale();
        items = [];
      },
      count: function () {
        return items.filter(function (it) { return !it.el.hidden; }).length;
      },
      pressedUnit: function () {
        var p = pressed;
        pressed = null;
        return p && K.now() - p.t < 800 ? p.u : null;
      },
      stats: function () {
        return { n: items.length, shown: items.filter(function (it) { return !it.el.hidden; }).length, ms: perf.ms, avg: perf.runs ? perf.sum / perf.runs : 0, runs: perf.runs, band: curBand };
      },
      resetStats: function () { perf = { ms: 0, sum: 0, runs: 0 }; },
      _doUpdate: doUpdate,
    };
  }
  return { create: create };
});
