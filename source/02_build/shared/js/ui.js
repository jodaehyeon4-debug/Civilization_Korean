/* ui.js — 공통 구성 요소 (DESIGN.md 8장)
 *   버튼·선택 목록·시트(3단 스냅/가로 오른쪽 패널)·페이지 안 대화상자(약속)·띠 알림·탭·입력·스위치·선택지
 *   인장(세력)·낙관(앱1)·빈/오류 상태·첫 로딩 그림
 * alert / confirm / prompt 는 쓰지 않는다. 대신 ui.alert / ui.confirm / ui.prompt (Promise).
 * 스타일은 css/base.css + css/components.css (클래스 접두어 k-).
 */
K.define("ui", (K) => {
  "use strict";
  const I = K.require("icons");
  const el = K.el;
  const doc = document;
  const root = doc.documentElement;

  /* ------------------------------------------------------------------ 공통 도우미 */
  const reduced = () => K.reducedMotion();
  const isNode = (x) => x && typeof x === "object" && typeof x.nodeType === "number";
  const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

  /** 문자열(글자 그대로)·노드·배열·함수를 받아 노드 조각으로 */
  function toNodes(x) {
    if (x == null || x === false) return [];
    if (Array.isArray(x)) return x.flatMap(toNodes);
    if (typeof x === "function") return toNodes(x());
    if (isNode(x)) return [x];
    return String(x).split(/\n\n+/).map((t) => el("p", { text: t }));
  }
  function fill(host, x) {
    host.textContent = "";
    for (const n of toNodes(x)) host.appendChild(n);
    return host;
  }
  function iconEl(name, size, label) { return I.node(name, size, label); }
  function visible(n) { return !!(n.offsetWidth || n.offsetHeight || n.getClientRects().length); }
  function focusables(c) { return Array.from(c.querySelectorAll(FOCUSABLE)).filter((n) => !n.closest("[inert]") && visible(n)); }
  function px(v) { const n = parseFloat(v); return isFinite(n) ? n : 0; }
  function tok(name) { return px(getComputedStyle(root).getPropertyValue(name)); }

  /* ------------------------------------------------------------------ 층(알림·화면읽기) */
  let layer = null, toastHost = null, liveHost = null;
  function ensureLayer() {
    if (layer && layer.isConnected) return layer;
    I.install();
    layer = el("div", { class: "k-layer", "data-k-keep": "" });
    liveHost = el("div", { class: "k-vh", role: "status", "aria-live": "polite", "aria-atomic": "true" });
    toastHost = el("div", { class: "k-toasts", role: "region", "aria-label": "알림" });
    layer.append(liveHost, toastHost);
    (doc.body || root).appendChild(layer);
    return layer;
  }
  /** 화면 읽기용 한 문장(턴 시작·사건·퀴즈 결과) */
  function live(msg) {
    ensureLayer();
    liveHost.textContent = "";
    setTimeout(() => { liveHost.textContent = String(msg); }, 30);
  }

  /* ------------------------------------------------------------------ 앱 설정(테마·글자 크기) */
  function setApp(app) { root.dataset.app = app === "app2" ? "app2" : "app1"; }
  /** 글자 크게: 1 / 1.15 / 1.3  (rem 기준 루트 크기만 바꾼다)
   *  큰 화면(교실 프로젝터·전자칠판)에서는 뒤에서도 읽히게 저절로 한 단계 더 키운다:
   *  폭 1700·높이 850 이상 ×1.2, 폭 2400·높이 1250 이상 ×1.5, 폭 3400·높이 1800 이상 ×2.2.
   *  같은 배율을 --k-big 에도 넣어 px로 잡은 패널 폭(--side-w 등)이 글자와 함께 넓어지게 한다. 1700 미만 화면은 전과 똑같다. */
  let userScale = 1, bigK = 1, bigCap = 0;
  function bigScreen() {
    const w = window.innerWidth || 0, h = window.innerHeight || 0;
    return w >= 3400 && h >= 1800 ? 2.2 : w >= 2400 && h >= 1250 ? 1.5 : w >= 1700 && h >= 850 ? 1.2 : 1;
  }
  function applyScale(force) {
    const k = bigCap ? Math.min(bigScreen(), bigCap) : bigScreen();
    root.style.fontSize = Math.round(100 * userScale * k) + "%";
    if (k !== 1) root.style.setProperty("--k-big", String(k)); else root.style.removeProperty("--k-big");
    if (force || k !== bigK) { bigK = k; K.bus.emit("ui:textscale", userScale); }
  }
  /** cap: 큰 화면 배율의 상한(앱1 수업 화면처럼 이미 글자를 키운 화면이 두 번 커지지 않게). 생략하면 상한 없음 */
  function setTextScale(s, cap) { userScale = s || 1; bigCap = cap || 0; applyScale(true); }
  window.addEventListener("resize", K.debounce(function () { applyScale(false); }, 160));

  /* ------------------------------------------------------------------ 버튼 */
  /**
   * ui.btn({label, icon, kind:"primary"|"secondary"|"quiet"|"icon", onClick, disabled, reason,
   *         loading, loadingText, pressed, ariaLabel, title, class, type, size})
   *  - kind "icon"은 label을 aria-label로 쓴다(글자는 보이지 않음).
   *  - 비활성은 disabled 속성이 아니라 aria-disabled(키보드 초점은 유지, 클릭은 막음). 이유는 reason.
   */
  function btn(o) {
    o = o || {};
    const kind = o.kind || "secondary";
    const b = el("button", { type: o.type || "button", class: ["k-btn", "k-btn--" + kind, o.class] });
    if (o.title) b.title = o.title;
    b._o = o;
    b._label = o.label || "";
    if (kind === "icon") {
      b.setAttribute("aria-label", o.ariaLabel || o.label || "");
      if (!(o.ariaLabel || o.label) && window.console) console.warn("[ui.btn] 아이콘 버튼에는 aria-label이 필요해요");
      b.appendChild(iconEl(o.icon || "menu", o.size || 24));
      if (o.pressed != null) b.setAttribute("aria-pressed", String(!!o.pressed));
    } else {
      if (o.icon) b.appendChild(iconEl(o.icon, 20));
      b._text = el("span", { text: o.label || "" });
      b.appendChild(b._text);
      if (o.ariaLabel) b.setAttribute("aria-label", o.ariaLabel);
      if (o.pressed != null) b.setAttribute("aria-pressed", String(!!o.pressed));
    }
    b.addEventListener("click", (e) => {
      if (b.getAttribute("aria-disabled") === "true" || b.classList.contains("is-loading")) {
        e.preventDefault(); e.stopImmediatePropagation(); return;
      }
      if (b._o.onClick) b._o.onClick(e, b);
    });
    if (o.disabled) setDisabled(b, true, o.reason);
    if (o.loading) setLoading(b, true, o.loadingText);
    return b;
  }
  function setDisabled(b, on, reason) {
    if (on) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
    if (reason !== undefined) b._reason = reason;
    if (b.reasonEl) {
      const text = on ? b._reason : "";
      b.reasonEl.hidden = !text;
      const t = b.reasonEl.querySelector(".k-reason__t");
      if (t) t.textContent = text || "";
    }
    return b;
  }
  /** 불러오는 중: 글자 자리에 "…중", 아래 4px 막대가 왼쪽에서 오른쪽으로 채워짐 */
  function setLoading(b, on, text) {
    if (on) {
      if (b.classList.contains("is-loading")) return b;
      if (b._text) { b._prev = b._text.textContent; b._text.textContent = text || b._o.loadingText || "…중"; }
      b.classList.add("is-loading");
      b.setAttribute("aria-busy", "true");
    } else {
      b.classList.remove("is-loading");
      b.removeAttribute("aria-busy");
      if (b._text && b._prev != null) { b._text.textContent = b._prev; b._prev = null; }
    }
    return b;
  }
  function setLabel(b, text) { b._label = text; if (b._text) b._text.textContent = text; else b.setAttribute("aria-label", text); return b; }
  function setPressed(b, on) { b.setAttribute("aria-pressed", String(!!on)); return b; }

  /** 버튼 + 이유 글(비활성일 때 버튼 아래에 "필요: …" 한 줄) */
  function action(o) {
    const b = btn(o);
    const id = K.uid("reason");
    const r = el("div", { class: "k-reason", id, hidden: true }, iconEl("lock", 20), el("span", { class: "k-reason__t" }));
    b.reasonEl = r;
    b.setAttribute("aria-describedby", id);
    const wrap = el("div", { class: "k-action" }, b, r);
    wrap.btn = b;
    setDisabled(b, !!o.disabled, o.reason);
    return wrap;
  }

  /* ------------------------------------------------------------------ 인장(세력) · 낙관(앱1) */
  const FACTIONS = {
    hyeonmu:     { id: "hyeonmu", name: "현무", color: "흑", shape: "육각", pattern: "육각 격자" },
    cheongryong: { id: "cheongryong", name: "청룡", color: "청", shape: "원", pattern: "물결" },
    baekho:      { id: "baekho", name: "백호", color: "백", shape: "정사각", pattern: "굵은 사선 줄무늬" },
    jujak:       { id: "jujak", name: "주작", color: "적", shape: "마름모", pattern: "톱니" }
  };
  const FKOR = { "현무": "hyeonmu", "청룡": "cheongryong", "백호": "baekho", "주작": "jujak" };
  function fid(f) { return FKOR[f] || f; }
  const SHAPE = {
    hyeonmu: '<polygon %c points="12,1.8 20.9,6.9 20.9,17.1 12,22.2 3.1,17.1 3.1,6.9"/>',
    cheongryong: '<circle %c cx="12" cy="12" r="10"/>',
    baekho: '<rect %c x="3" y="3" width="18" height="18" rx="1"/>',
    jujak: '<polygon %c points="12,1.5 22.5,12 12,22.5 1.5,12"/>'
  };
  const MARK = {
    hyeonmu: '<path d="M12 7.6 15.8 9.8V14.2L12 16.4 8.2 14.2V9.8Z"/><path d="M12 7.6V4.6M15.8 9.8 18.4 8.3M15.8 14.2 18.4 15.7M12 16.4V19.4M8.2 14.2 5.6 15.7M8.2 9.8 5.6 8.3"/>',
    cheongryong: '<path d="M6 9.5Q8 7.5 10 9.5T14 9.5 18 9.5"/><path d="M6 14.5Q8 12.5 10 14.5T14 14.5 18 14.5"/>',
    baekho: '<path d="M6 18 18 6M3.8 12.6 12.6 3.8M11.4 20.2 20.2 11.4"/>',
    jujak: '<path d="M5.5 14.5 8.5 9.5 11.5 14.5 14.5 9.5 17.5 14.5"/>'
  };
  /** 세력 인장(색 + 모양 + 무늬). 문자열 반환. size: 16/20/24/32/64 등 */
  function seal(faction, size, label) {
    const f = fid(faction);
    if (!SHAPE[f]) return "";
    const s = size || 24;
    const a = label ? 'role="img" aria-label="' + K.esc(label) + '"' : 'aria-hidden="true" focusable="false"';
    return '<svg class="k-seal k-seal--' + f + '" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" ' + a + '>' +
      SHAPE[f].replace("%c", 'class="k-seal__shape"') + '<g class="k-seal__mark">' + MARK[f] + "</g></svg>";
  }
  function sealNode(faction, size, label) { const t = doc.createElement("template"); t.innerHTML = seal(faction, size, label); return t.content.firstChild; }

  /** 앱1 낙관(사각 도장). mark: 안쪽 실루엣 path(24 격자) — 없으면 육각(고을 한 칸) */
  function stamp(o) {
    o = o || {};
    const s = o.size || 24;
    const mark = o.mark || '<path d="M12 5 18 8.5V15.5L12 19 6 15.5V8.5Z"/>';
    const cls = "k-stamp" + (o.empty ? " k-stamp--empty" : "") + (o.isNew ? " is-new" : "");
    const a = o.label ? 'role="img" aria-label="' + K.esc(o.label) + '"' : 'aria-hidden="true"';
    if (o.empty) {
      return '<span class="' + cls + '" style="width:' + s + "px;height:" + s + 'px" ' + a + '><svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><path d="M12 3 20 7.5V16.5L12 21 4 16.5V7.5Z"/></svg></span>';
    }
    return '<span class="' + cls + '" style="width:' + s + "px;height:" + s + 'px" ' + a + '><svg width="' + (s - 6) + '" height="' + (s - 6) + '" viewBox="0 0 24 24">' + mark + "</svg></span>";
  }

  /** 턴 종료 인장 버튼(64px, 세력 인장 모양). state: ready | waiting(다른 사람 차례) | busy(AI 처리 중) */
  function sealButton(o) {
    o = o || {};
    const f = fid(o.faction || "jujak");
    const b = el("button", { type: "button", class: "k-btn k-btn--seal" });
    b.setAttribute("aria-label", o.ariaLabel || o.label || "턴 종료");
    b.innerHTML = '<svg class="k-sealbtn" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      SHAPE[f].replace("%c", 'class="k-sealbtn__shape" pathLength="12"') +
      SHAPE[f].replace("%c", 'class="k-sealbtn__ticks" pathLength="12"') + "</svg>" +
      '<span class="k-sealbtn__label">' + K.esc(o.label || "턴 종료") + "</span>";
    b.ticks = b.querySelector(".k-sealbtn__ticks");
    b.setState = function (state, progress) {
      b.classList.toggle("is-busy", state === "busy");
      if (state === "waiting" || state === "busy") b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
      if (state === "busy") b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy");
      const lab = b.querySelector(".k-sealbtn__label");
      lab.textContent = state === "waiting" ? "기다림" : state === "busy" ? "AI 차례" : (o.label || "턴 종료");
      b.setAttribute("aria-label", state === "waiting" ? "다른 사람 차례예요" : state === "busy" ? "AI가 차례를 진행하고 있어요" : (o.ariaLabel || o.label || "턴 종료"));
      const n = Math.max(0, Math.min(12, Math.round(progress || 0)));
      b.ticks.style.strokeDasharray = state === "busy" && n > 0 ? Array(n).fill("0.8 0.2").join(" ") + " 0 " + (12 - n) : "0 12";
      return b;
    };
    b.addEventListener("click", (e) => {
      if (b.getAttribute("aria-disabled") === "true") { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (!reduced()) { b.classList.remove("is-stamped"); void b.offsetWidth; b.classList.add("is-stamped"); }
      else { b.classList.remove("is-stamped"); void b.offsetWidth; b.classList.add("is-stamped"); }
      if (o.onClick) o.onClick(e, b);
    });
    b.setState(o.state || "ready", o.progress);
    return b;
  }

  /** 수첩 빈 칸: 점선 육각 + 조용한 글 */
  function hexSlot(text) {
    const d = el("div", { class: "k-state" });
    d.innerHTML = '<svg class="k-state__hex" viewBox="0 0 64 72" aria-hidden="true"><path d="M32 3 59 18.5V53.5L32 69 5 53.5V18.5Z"/></svg>';
    d.appendChild(el("p", { class: "k-state__p", text: text || "아직 답사하지 않았어요" }));
    return d;
  }

  /* ------------------------------------------------------------------ 선택 목록 */
  /**
   * ui.list({items:[{id,label,sub,icon,meta,disabled,reason,progress}], selected, onSelect(id,item), onBlocked(id,item), label, multi})
   *  -> {el, select(id), update(items), selected()}
   *  선택됨 = 테두리 + 왼쪽 확인 아이콘(옆줄 막대 없음). 비활성 = 잠금 아이콘 + "필요: …" 한 줄. 진행 중 = 아래 4px 막대 + 남은 턴.
   */
  function list(o) {
    o = o || {};
    const ul = el("ul", { class: "k-list", role: "listbox", "aria-label": o.label || "목록" });
    if (o.multi) ul.setAttribute("aria-multiselectable", "true");
    let items = o.items || [];
    let sel = new Set(o.selected == null ? [] : Array.isArray(o.selected) ? o.selected : [o.selected]);
    let cur = 0;
    const api = { el: ul };

    function build() {
      ul.textContent = "";
      items.forEach((it, i) => {
        const dis = !!it.disabled;
        const on = sel.has(it.id);
        const b = el("button", { type: "button", class: "k-row" + (it.progress != null ? " is-progress" : ""), role: "option", tabindex: i === cur ? "0" : "-1" });
        b.dataset.id = it.id;
        b.setAttribute("aria-selected", String(on));
        if (dis) b.setAttribute("aria-disabled", "true");
        const lead = el("span", { class: "k-row__lead" }, on ? iconEl("check", 24) : dis ? iconEl("lock", 20) : it.icon ? iconEl(it.icon, 24) : null);
        const main = el("span", { class: "k-row__main" }, el("span", { class: "k-row__title", text: it.label }));
        const sub = dis && it.reason ? it.reason : it.sub;
        if (sub) main.appendChild(el("span", { class: "k-row__sub", text: sub }));
        const meta = el("span", { class: "k-row__meta", text: it.meta == null ? "" : it.meta });
        b.append(lead, main, meta);
        if (it.progress != null) {
          const bar = el("span", { class: "k-row__bar", "aria-hidden": "true" }, el("i"));
          bar.firstChild.style.setProperty("--v", Math.max(0, Math.min(1, it.progress)));
          b.appendChild(bar);
        }
        b.addEventListener("click", () => choose(i));
        ul.appendChild(el("li", { role: "presentation" }, b));
      });
    }
    function rows() { return Array.from(ul.querySelectorAll(".k-row")); }
    function choose(i) {
      const it = items[i];
      if (!it) return;
      if (it.disabled) { if (o.onBlocked) o.onBlocked(it.id, it); return; }
      if (o.multi) { sel.has(it.id) ? sel.delete(it.id) : sel.add(it.id); }
      else sel = new Set([it.id]);
      cur = i;
      build();
      rows()[i].focus({ preventScroll: true });
      if (o.onSelect) o.onSelect(it.id, it, Array.from(sel));
    }
    ul.addEventListener("keydown", (e) => {
      const r = rows();
      const i = r.indexOf(doc.activeElement);
      if (i < 0) return;
      let n = i;
      if (e.key === "ArrowDown") n = Math.min(r.length - 1, i + 1);
      else if (e.key === "ArrowUp") n = Math.max(0, i - 1);
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = r.length - 1;
      else return;
      e.preventDefault();
      cur = n;
      r.forEach((x, k) => x.setAttribute("tabindex", k === n ? "0" : "-1"));
      r[n].focus();
    });
    api.select = (id) => { const i = items.findIndex((x) => x.id === id); if (i >= 0) { if (o.multi) sel.add(id); else sel = new Set([id]); cur = i; build(); } };
    api.update = (next) => { items = next || []; build(); };
    api.selected = () => (o.multi ? Array.from(sel) : Array.from(sel)[0]);
    build();
    return api;
  }

  /* ------------------------------------------------------------------ 시트 */
  /**
   * ui.sheet({title, subtitle, head, peek, body, foot, snap:"peek"|"half"|"full", closable, parent, label, onSnap(name), onClose()})
   *  - 세로 화면: 아래에서 올라오는 3단(엿보기 peek / 절반 half / 전체 full). 끌기 손잡이(32×4) + 제목 탭으로 단계 전환.
   *  - 가로 화면(900px 이상): 화면 오른쪽에 붙은 고정 패널(스냅 없음).
   *  - head: 제목줄(항상 보임) / peek: 엿보기에 보일 두 번째 줄(대개 별명 + 기본 버튼) / body: 스크롤 영역 / foot: 아래 고정 줄
   *  반환: {el, headEl, peekEl, bodyEl, footEl, open(snap), close(), snap(name), cycle(), isOpen(), setBody/setHead/setPeek/setFoot(x), destroy()}
   */
  const SNAPS = ["peek", "half", "full"];
  function sheet(o) {
    o = o || {};
    I.install();
    const parent = o.parent || doc.body;
    const contained = parent !== doc.body;
    const s = el("section", { class: "k-sheet" + (contained ? " is-contained" : ""), role: "region", "aria-label": o.label || o.title || "상세" });
    const grip = el("button", { type: "button", class: "k-sheet__grip", "aria-label": "시트 크기 바꾸기" });
    const head = el("div", { class: "k-sheet__head" });
    const peek = el("div", { class: "k-sheet__peek" });
    const body = el("div", { class: "k-sheet__body", tabindex: "-1" });
    const foot = el("div", { class: "k-sheet__foot" });
    const closeBtn = btn({ kind: "icon", icon: "close", label: "닫기", class: "k-sheet__close", onClick: () => api.close() });
    s.append(grip, head, peek, body, foot);
    if (o.closable !== false) s.appendChild(closeBtn);

    let cur = o.snap || "peek";
    let open = false, side = false, sizes = { full: 0, half: 0, peek: 0 };
    const api = { el: s, headEl: head, peekEl: peek, bodyEl: body, footEl: foot };

    function setHead(x) {
      if (x === undefined && o.title) {
        fill(head, [el("h3", { text: o.title }), o.subtitle ? el("p", { class: "k-cs__sido", text: o.subtitle }) : null]);
        return;
      }
      fill(head, x);
    }
    function wrapTitleButton() {
      // 제목 탭으로 단계 전환(끌기 대체)
      if (side || !head.firstChild) return;
      if (head.querySelector(".k-sheet__titlebtn")) return;
      const tb = el("button", { type: "button", class: "k-sheet__titlebtn", "aria-label": "시트 크기 바꾸기" });
      while (head.firstChild) tb.appendChild(head.firstChild);
      head.appendChild(tb);
      tb.addEventListener("click", () => { if (!suppressClick) cycle(); });
    }
    function setPeek(x) { fill(peek, x); peek.hidden = !peek.firstChild; measure(); }
    function setBody(x) { fill(body, x); }
    function setFoot(x) { fill(foot, x); foot.hidden = !foot.firstChild; }
    api.setHead = (x) => { fill(head, x); wrapTitleButton(); measure(); layout(); };
    api.setPeek = (x) => { setPeek(x); layout(); };
    api.setBody = setBody;
    api.setFoot = setFoot;

    function stageSize() { return contained ? { w: parent.clientWidth, h: parent.clientHeight } : { w: window.innerWidth, h: window.innerHeight }; }
    function measure() {
      const st = stageSize();
      side = st.w >= 900;
      s.classList.toggle("is-side", side);
      if (side) { s.style.height = ""; return; }
      const full = Math.round(st.h * 0.92);
      const half = Math.round(st.h * 0.5);
      const gripH = grip.offsetHeight || 16;
      const need = gripH + head.offsetHeight + (peek.hidden ? 0 : peek.offsetHeight) + px(getComputedStyle(s).borderTopWidth);
      const peekH = Math.max(tok("--sheet-peek"), need);
      sizes = { full, half: Math.max(half, peekH + 40), peek: peekH };
      s.style.height = full + "px";
    }
    function offsetFor(name) { return Math.max(0, sizes.full - sizes[name]); }
    function layout() {
      measure();
      if (!open) return;
      s.dataset.snap = side ? "full" : cur;
      if (!side) s.style.setProperty("--k-y", offsetFor(cur) + "px");
      // 시트는 전체 높이(92%)짜리를 아래로 밀어 단계를 나타낸다. 밀린 만큼 아래를 비워 두지 않으면
      // 절반 단계에서 몸통 아래쪽과 아래 고정 줄(foot)이 화면 밖에 놓여 버튼에 닿을 수 없다 → 밀린 만큼 안쪽 여백으로 메운다.
      s.style.paddingBottom = side ? "" : offsetFor(cur) + "px";
      body.inert = !side && cur === "peek";
      grip.setAttribute("aria-expanded", String(cur !== "peek"));
    }
    function snap(name, silent) {
      if (!SNAPS.includes(name)) return;
      cur = name;
      layout();
      if (!silent && o.onSnap) o.onSnap(name);
    }
    function cycle() { snap(SNAPS[(SNAPS.indexOf(cur) + 1) % SNAPS.length]); }
    api.snap = snap; api.cycle = cycle; api.current = () => cur; api.isOpen = () => open;

    api.open = function (name, tries) {
      if (name) cur = name;
      if (contained && !parent.clientHeight && (tries || 0) < 20) {          // 아직 화면에 안 붙은 부모: 붙을 때까지 잠깐 기다림
        requestAnimationFrame(() => api.open(cur, (tries || 0) + 1));
        return api;
      }
      if (!s.isConnected) parent.appendChild(s);
      s.hidden = false;
      s.classList.remove("is-closing");
      measure();
      if (!open) {
        // 시작 위치(화면 밖)에서 한 프레임 쉬었다가 목표 위치로
        s.style.setProperty("--k-y", (sizes.full + 4) + "px");
        void s.offsetWidth;
      }
      open = true;
      s.classList.add("is-open");
      layout();
      wrapTitleButton();
      if (o.onOpen) o.onOpen();
      return api;
    };
    api.close = function () {
      if (!open) return api;
      open = false;
      s.classList.remove("is-open");
      s.classList.add("is-closing");
      if (!side) s.style.setProperty("--k-y", (sizes.full + 4) + "px");
      const done = () => { if (!open) { s.hidden = true; s.classList.remove("is-closing"); } };
      setTimeout(done, 170);
      if (o.onClose) o.onClose();
      return api;
    };
    api.destroy = function () { open = false; window.removeEventListener("resize", onResize); s.remove(); };

    // 끌기: 시작하면 window에서 움직임을 받는다(손가락이 손잡이 밖으로 나가도 이어짐)
    let drag = null, suppressClick = false;
    function down(e) {
      if (side || e.button > 0) return;
      if (e.target.closest(".k-sheet__close")) return;
      drag = { y: e.clientY, off: offsetFor(cur), moved: false, id: e.pointerId, lastY: e.clientY, lastT: performance.now(), v: 0, off2: null };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    }
    function move(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dy) < 6) return;
      drag.moved = true;
      s.classList.add("is-dragging");
      const off = Math.max(0, Math.min(sizes.full - sizes.peek, drag.off + dy));
      s.style.setProperty("--k-y", off + "px");
      const now = performance.now();
      drag.v = (e.clientY - drag.lastY) / Math.max(1, now - drag.lastT);
      drag.lastY = e.clientY; drag.lastT = now;
      drag.off2 = off;
    }
    function up(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      s.classList.remove("is-dragging");
      if (!d.moved) return;
      suppressClick = true; setTimeout(() => { suppressClick = false; }, 60);
      const off = d.off2 != null ? d.off2 : d.off;
      let best = cur, bd = 1e9;
      for (const n of SNAPS) { const dd = Math.abs(offsetFor(n) - off); if (dd < bd) { bd = dd; best = n; } }
      if (Math.abs(d.v) > 0.5) {                // 빠르게 던지면 한 단계만 이동
        const i = SNAPS.indexOf(cur);
        best = SNAPS[Math.max(0, Math.min(2, i + (d.v < 0 ? 1 : -1)))];
      }
      snap(best);
    }
    for (const t of [grip, head]) t.addEventListener("pointerdown", down);
    grip.addEventListener("click", () => { if (!suppressClick) cycle(); });
    s.addEventListener("keydown", (e) => { if (e.key === "Escape" && o.closable !== false && !e.defaultPrevented) { e.stopPropagation(); api.close(); } });
    const onResize = K.debounce(() => { if (open) layout(); }, 80);
    window.addEventListener("resize", onResize);

    if (o.head !== undefined) fill(head, o.head); else if (o.title) setHead();
    if (o.peek !== undefined) setPeek(o.peek); else peek.hidden = true;
    if (o.body !== undefined) setBody(o.body);
    if (o.foot !== undefined) setFoot(o.foot); else foot.hidden = true;
    s.hidden = true;
    parent.appendChild(s);
    return api;
  }

  /* ------------------------------------------------------------------ 대화상자 (페이지 안, 약속) */
  const stack = [];
  function refreshInert() {
    const kids = Array.from(doc.body.children);
    const top = stack.length ? stack[stack.length - 1].scrim : null;
    for (const k of kids) {
      if (k.hasAttribute("data-k-keep") || k.tagName === "SCRIPT" || k.tagName === "STYLE") continue;
      const isScrim = k.classList.contains("k-scrim");
      const should = stack.length > 0 && k !== top;
      if (should) { if (!k.inert) { k.inert = true; k.dataset.kInert = "1"; } }
      else if (k.dataset.kInert) { k.inert = false; delete k.dataset.kInert; }
      if (isScrim) k.setAttribute("aria-hidden", k === top ? "false" : "true");
    }
    root.classList.toggle("k-lock", stack.length > 0);
  }

  /**
   * ui.dialog({title, body, actions:[{label, kind, value, onClick, disabled}], dismissible=true, backdropClose=true,
   *            focus:"primary"|"close"|selector, role, width, closeLabel, onOpen(dlg)})
   *  -> Promise<value>. Esc·닫기·뒤 배경 클릭으로 닫히면 undefined(또는 dismissValue). promise.close(v) 로 밖에서 닫기.
   *  포커스를 안에 가두고(Tab 순환) 닫으면 열기 전 위치로 돌려준다. 뒤 배경은 불투명도 40% 덮개(블러 없음).
   */
  function dialog(o) {
    o = o || {};
    I.install();
    ensureLayer();
    const returnTo = doc.activeElement;
    const dismissible = o.dismissible !== false;
    const backdropClose = dismissible && o.backdropClose !== false;
    const titleId = K.uid("dlg-t");
    const scrim = el("div", { class: "k-scrim" });
    const dlg = el("div", { class: "k-dialog", role: o.role || "dialog", "aria-modal": "true", tabindex: "-1" });
    if (o.title) dlg.setAttribute("aria-labelledby", titleId); else if (o.label) dlg.setAttribute("aria-label", o.label);
    if (o.width) dlg.style.maxWidth = typeof o.width === "number" ? o.width + "px" : o.width;
    if (o.title) dlg.appendChild(el("h2", { class: "k-dialog__title", id: titleId, text: o.title }));
    const bodyEl = el("div", { class: "k-dialog__body" });
    fill(bodyEl, o.body);
    dlg.appendChild(bodyEl);
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    const entry = { scrim, close };
    const acts = (o.actions || []).map((a) => {
      const b = btn({
        label: a.label, kind: a.kind || "secondary", icon: a.icon, disabled: a.disabled,
        onClick: (e) => { if (a.onClick && a.onClick(e, close) === false) return; close(a.value); }
      });
      b._a = a;
      return b;
    });
    if (acts.length) dlg.appendChild(el("div", { class: "k-dialog__actions" }, acts));
    if (dismissible) dlg.appendChild(btn({ kind: "icon", icon: "close", label: o.closeLabel || "닫기", class: "k-dialog__close", onClick: () => close(o.dismissValue) }));
    scrim.appendChild(dlg);
    doc.body.appendChild(scrim);
    stack.push(entry);
    refreshInert();
    void scrim.offsetWidth;
    scrim.classList.add("is-open");

    // 첫 초점
    setTimeout(() => {
      let t = null;
      if (typeof o.focus === "string" && o.focus !== "primary" && o.focus !== "close") t = dlg.querySelector(o.focus);
      if (!t && o.focus === "close") t = dlg.querySelector(".k-dialog__close");
      if (!t) t = dlg.querySelector("input,textarea,select");
      if (!t && o.focus !== "close") t = acts.find((b) => b._a.primary || b._a.kind === "primary") || acts[acts.length - 1];
      if (!t) t = dlg;
      if (o.focusFirst !== false && t) t.focus({ preventScroll: true });
      if (o.onOpen) o.onOpen(dlg, close);
    }, 0);

    scrim.addEventListener("pointerdown", (e) => { scrim._down = e.target === scrim; });
    scrim.addEventListener("click", (e) => { if (e.target === scrim && scrim._down && backdropClose) close(o.dismissValue); });
    scrim.addEventListener("mousedown", (e) => { if (e.target === scrim) e.preventDefault(); });   // 뒤 배경을 눌러도 초점이 대화상자 밖으로 새지 않게
    function onKey(e) {
      if (stack[stack.length - 1] !== entry) return;
      if (e.key === "Escape" && dismissible) { e.preventDefault(); e.stopPropagation(); close(o.dismissValue); return; }
      if (e.key === "Tab") {
        const f = Array.from(dlg.querySelectorAll(FOCUSABLE)).filter((n) => visible(n));
        if (!f.length) { e.preventDefault(); dlg.focus(); return; }
        const first = f[0], last = f[f.length - 1];
        const a = doc.activeElement;
        if (!dlg.contains(a)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        else if (e.shiftKey && (a === first || a === dlg)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
      }
    }
    doc.addEventListener("keydown", onKey, true);
    function close(v) {
      if (entry.closed) return;
      entry.closed = true;
      doc.removeEventListener("keydown", onKey, true);
      scrim.classList.remove("is-open");
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      refreshInert();
      setTimeout(() => {
        scrim.remove();
        if (returnTo && returnTo.isConnected && typeof returnTo.focus === "function") returnTo.focus({ preventScroll: true });
        resolve(v);
      }, reduced() ? 130 : 160);
    }
    promise.close = close;
    promise.el = dlg;
    promise.bodyEl = bodyEl;
    return promise;
  }

  /** ui.confirm({title, message, ok, cancel, danger}) -> Promise<boolean> (danger면 취소에 첫 초점, 뒤 배경 클릭으로 안 닫힘) */
  function confirm(o) {
    o = typeof o === "string" ? { message: o } : o || {};
    const p = dialog({
      title: o.title || "확인해 주세요",
      body: o.body || o.message,
      dismissValue: false,
      backdropClose: o.danger ? false : o.backdropClose,
      actions: [
        { label: o.cancel || "취소", kind: "secondary", value: false },
        { label: o.ok || "확인", kind: "primary", value: true, primary: true }
      ],
      onOpen: (d) => { if (o.danger) { const c = d.querySelector(".k-dialog__actions .k-btn"); if (c) c.focus(); } }
    });
    return p.then((v) => v === true);
  }
  /** ui.alert({title, message, ok}) -> Promise<void> */
  function alertDlg(o) {
    o = typeof o === "string" ? { message: o } : o || {};
    return dialog({ title: o.title || "알려 드려요", body: o.body || o.message, role: "alertdialog", actions: [{ label: o.ok || "확인", kind: "primary", value: true, primary: true }] }).then(() => undefined);
  }
  /** ui.prompt({title, label, value, ok, cancel, placeholder, maxLength, validate(v)->오류글|null, hint}) -> Promise<string|null> */
  function prompt(o) {
    o = o || {};
    const f = field({ label: o.label || "입력", value: o.value || "", placeholder: o.placeholder, maxLength: o.maxLength, hint: o.hint, autocomplete: "off" });
    let close;
    const submit = () => {
      const v = f.input.value.trim();
      const err = o.validate ? o.validate(v) : (o.required !== false && !v ? "값을 입력해 주세요." : null);
      if (err) { f.setError(err); f.input.focus(); return; }
      close(v);
    };
    f.input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
    f.input.addEventListener("input", () => f.setError(null));
    const p = dialog({
      title: o.title || "입력",
      body: f.el,
      dismissValue: null,
      focus: "input",
      actions: [
        { label: o.cancel || "취소", kind: "secondary", value: null },
        { label: o.ok || "확인", kind: "primary", primary: true, onClick: () => { submit(); return false; } }
      ],
      onOpen: (d, c) => { close = c; f.input.select(); }
    });
    return p;
  }

  /* ------------------------------------------------------------------ 띠 알림 */
  /**
   * ui.toast(message, {kind:"info"|"ok"|"warn"|"error", ms, action:{label,onClick}, icon, parent}) -> {close()}
   * 화면 가장자리에 붙은 한 줄 띠. 꼭 해야 하는 오류는 띠가 아니라 대화상자·오류 상태로.
   * 되돌리기 띠: ui.toast("턴을 마쳤어요.", {action:{label:"되돌리기", onClick}, ms:3000})
   */
  function toast(msg, o) {
    o = o || {};
    ensureLayer();
    const host = o.parent ? (o.parent._k_toasts || (o.parent._k_toasts = (() => { const h = el("div", { class: "k-toasts is-contained", role: "region", "aria-label": "알림" }); o.parent.appendChild(h); return h; })())) : toastHost;
    const kind = o.kind || "info";
    const ic = o.icon || (kind === "ok" ? "check" : kind === "warn" || kind === "error" ? "warn" : "help");
    const t = el("div", { class: "k-toast is-" + kind });
    const inner = el("div", { class: "k-toast__in" }, iconEl(ic, 24), el("span", { class: "k-toast__msg", text: msg }));
    t.appendChild(inner);
    let timer = null, closed = false;
    function close() {
      if (closed) return; closed = true; clearTimeout(timer);
      t.classList.add("is-leaving");
      setTimeout(() => t.remove(), 160);
    }
    if (o.action) inner.appendChild(btn({ kind: "quiet", label: o.action.label, onClick: () => { close(); o.action.onClick && o.action.onClick(); } }));
    inner.appendChild(btn({ kind: "icon", icon: "close", label: "알림 닫기", onClick: close }));
    host.appendChild(t);
    while (host.children.length > 3) host.firstChild.remove();
    const ms = o.ms == null ? (o.action ? 5000 : 3600) : o.ms;
    if (ms > 0) timer = setTimeout(close, ms);
    return { close, el: t };
  }

  /* ------------------------------------------------------------------ 탭 */
  /**
   * ui.tabs({tabs:[{id,label,icon,render}], active, onChange(id, panel), label}) -> {el, panelEl, select(id), selected()}
   * 접힌 지도첩 면 모양. 선택 = 면이 이어지는 것(굵기 변화 없음). 방향키·Home·End 이동.
   */
  function tabs(o) {
    o = o || {};
    const list = el("div", { class: "k-tablist", role: "tablist", "aria-label": o.label || "탭" });
    const panel = el("div", { class: "k-tabpanel", role: "tabpanel", tabindex: "0" });
    const wrap = el("div", { class: "k-tabs" }, list, panel);
    const uid = K.uid("tab");
    let act = o.active || (o.tabs[0] && o.tabs[0].id);
    const btns = o.tabs.map((t) => {
      const b = el("button", { type: "button", class: "k-tab", role: "tab", id: uid + "-" + t.id, "aria-controls": uid + "-p" }, t.icon ? iconEl(t.icon, 20) : null, el("span", { text: t.label }));
      b.addEventListener("click", () => select(t.id));
      list.appendChild(b);
      return b;
    });
    panel.id = uid + "-p";
    function select(id, silent) {
      act = id;
      o.tabs.forEach((t, i) => {
        const on = t.id === id;
        btns[i].setAttribute("aria-selected", String(on));
        btns[i].tabIndex = on ? 0 : -1;
        if (on) panel.setAttribute("aria-labelledby", btns[i].id);
      });
      const t = o.tabs.find((x) => x.id === id);
      if (t && t.render) fill(panel, t.render(id));
      if (!silent && o.onChange) o.onChange(id, panel);
    }
    list.addEventListener("keydown", (e) => {
      const i = btns.indexOf(doc.activeElement);
      if (i < 0) return;
      let n = i;
      if (e.key === "ArrowRight") n = (i + 1) % btns.length;
      else if (e.key === "ArrowLeft") n = (i - 1 + btns.length) % btns.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = btns.length - 1;
      else return;
      e.preventDefault();
      btns[n].focus();
      select(o.tabs[n].id);
    });
    select(act, true);
    return { el: wrap, panelEl: panel, select, selected: () => act };
  }

  /* ------------------------------------------------------------------ 진행 막대 */
  function bar(v, label) {
    const b = el("span", { class: "k-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round((v || 0) * 100)), "aria-label": label || "진행" }, el("i"));
    b.firstChild.style.setProperty("--v", Math.max(0, Math.min(1, v || 0)));
    b.set = (x) => { b.firstChild.style.setProperty("--v", Math.max(0, Math.min(1, x))); b.setAttribute("aria-valuenow", String(Math.round(x * 100))); };
    return b;
  }

  /* ------------------------------------------------------------------ 입력 · 스위치 · 선택지 */
  function field(o) {
    o = o || {};
    const id = K.uid("fld");
    const input = el(o.multiline ? "textarea" : "input", {
      class: "k-input", id, type: o.multiline ? null : o.type || "text", value: o.value != null && !o.multiline ? o.value : null,
      placeholder: o.placeholder, maxlength: o.maxLength, autocomplete: o.autocomplete || "off", inputmode: o.inputmode, name: o.name, required: o.required
    });
    if (o.multiline && o.value) input.value = o.value;
    if (o.spellcheck === false || o.type === "text") input.spellcheck = false;
    const label = el("label", { class: "k-field__label", for: id, text: o.label || "" });
    const hint = o.hint ? el("span", { class: "k-field__hint", id: id + "-h", text: o.hint }) : null;
    const err = el("div", { class: "k-field__err", id: id + "-e", role: "alert", hidden: true }, iconEl("warn", 20), el("span", { class: "k-field__errt" }));
    const wrap = el("div", { class: "k-field" }, label, hint, input, err);
    function setError(msg) {
      err.hidden = !msg;
      err.querySelector(".k-field__errt").textContent = msg || "";
      if (msg) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
      input.setAttribute("aria-describedby", [hint ? id + "-h" : "", msg ? id + "-e" : ""].filter(Boolean).join(" "));
    }
    if (o.onInput) input.addEventListener("input", () => o.onInput(input.value));
    return { el: wrap, input, setError, value: () => input.value };
  }

  /** 스위치: 켬/끔을 글자로도 보여 줌(색에만 기대지 않음). 알약이 아니라 네모 트랙 */
  function toggle(o) {
    o = o || {};
    const input = el("input", { type: "checkbox", role: "switch" });
    input.checked = !!o.checked;
    if (o.disabled) input.disabled = true;
    const state = el("span", { class: "k-switch__state", "aria-hidden": "true" });
    const upd = () => { state.textContent = input.checked ? "켬" : "끔"; };
    const lab = el("span", { class: "k-switch__label", text: o.label || "" });
    const w = el("label", { class: "k-switch" }, input, lab, el("span", { class: "k-switch__track", "aria-hidden": "true" }, el("span", { class: "k-switch__knob" })), state);
    input.addEventListener("change", () => { upd(); if (o.onChange) o.onChange(input.checked); });
    upd();
    return { el: w, input, get: () => input.checked, set: (v) => { input.checked = !!v; upd(); } };
  }

  /** 선택지(라디오 묶음): 선택됨 = 눌린 면 + 확인 아이콘 */
  function choice(o) {
    o = o || {};
    const name = o.name || K.uid("ch");
    const fs = el("fieldset", { class: "k-choice" }, o.legend ? el("legend", { class: "k-choice__legend", text: o.legend }) : null);
    const row = el("div", { class: "k-choice__row" });
    for (const op of o.options || []) {
      const input = el("input", { type: "radio", name, value: op.value });
      input.checked = op.value === o.value;
      input.addEventListener("change", () => { if (input.checked && o.onChange) o.onChange(op.value); });
      row.appendChild(el("label", { class: "k-choice__opt" }, input, iconEl("check", 20), el("span", { text: op.label })));
    }
    fs.appendChild(row);
    return { el: fs, set: (v) => { for (const i of fs.querySelectorAll("input")) i.checked = i.value === String(v); }, get: () => { const c = fs.querySelector("input:checked"); return c ? c.value : null; } };
  }

  /* ------------------------------------------------------------------ 빈 상태 · 오류 상태 · 첫 로딩 */
  /** ui.empty({icon, title, text, action:{label, onClick, kind}}) */
  function empty(o) {
    o = o || {};
    const d = el("div", { class: "k-state" });
    if (o.icon) d.appendChild(iconEl(o.icon, 32));
    if (o.title) d.appendChild(el("p", { class: "k-state__t", text: o.title }));
    if (o.text) d.appendChild(el("p", { class: "k-state__p", text: o.text }));
    if (o.action) d.appendChild(btn({ kind: o.action.kind || "secondary", label: o.action.label, onClick: o.action.onClick }));
    return d;
  }
  /** 오류 상태: 무엇이 + 어떻게 */
  function errorState(o) {
    o = o || {};
    const d = el("div", { class: "k-state is-error", role: "alert" });
    d.appendChild(iconEl("warn", 32));
    d.appendChild(el("p", { class: "k-state__t", text: o.title || "문제가 생겼어요" }));
    if (o.text) d.appendChild(el("p", { class: "k-state__p", text: o.text }));
    if (o.action) d.appendChild(btn({ kind: "secondary", label: o.action.label, onClick: o.action.onClick }));
    return d;
  }
  /* 한반도 윤곽(첫 로딩 그림): 육각 지도 데이터의 육지 칸을 윤곽선으로 단순화한 것 */
  const OUTLINE = "M65.4 0.1L67.8 1.8L71.5 8.5L74.0 15.9L82.6 27.6L93.5 46.5L97.7 64.8L95.1 78.0L96.1 87.9L96.9 90.1L100.0 91.2L97.3 106.1L90.3 118.5L86.4 121.4L83.6 123.0L78.8 123.0L73.1 120.8L70.2 122.1L67.3 131.6L64.5 127.8L62.1 129.3L61.6 131.6L58.7 129.5L56.3 135.9L54.9 136.4L50.1 131.3L48.4 135.9L46.2 135.9L45.3 139.7L42.9 137.6L41.7 132.6L39.6 132.1L38.8 135.9L40.1 139.2L36.9 144.2L35.8 144.6L32.9 142.5L32.0 145.9L31.0 145.9L30.6 144.2L33.1 137.6L32.0 136.7L30.0 137.4L27.0 139.2L23.4 151.2L20.5 149.3L18.6 151.0L16.7 148.7L13.8 149.3L10.0 142.1L8.6 142.6L6.1 147.8L4.2 148.3L1.6 145.9L3.1 142.6L0.5 135.9L0.0 129.3L1.2 126.0L0.1 122.7L1.4 120.8L4.2 121.4L6.7 119.4L13.2 106.1L12.6 102.8L17.4 96.2L15.9 92.9L16.1 87.9L13.5 84.6L13.7 79.7L10.7 71.4L10.0 70.3L9.0 74.0L8.1 73.3L5.2 65.8L4.2 64.9L2.3 65.9L2.1 63.1L5.2 58.8L9.0 59.6L9.4 56.5L11.9 53.0L20.5 55.8L22.4 59.1L22.8 58.1L20.5 51.5L16.9 46.5L13.9 35.0L11.1 35.0L12.2 38.3L10.0 40.1L8.7 38.3L9.9 35.0L9.2 33.3L4.2 30.0L5.2 28.3L8.1 28.6L10.0 26.5L15.7 28.5L21.8 18.4L20.7 15.1L22.4 12.7L26.2 12.5L29.1 9.8L33.9 8.2L41.5 9.2L44.4 7.7L49.2 8.7L53.0 7.7L56.8 9.2L63.5 5.4L65.4 0.1ZM7.1 124.2L2.8 129.3L4.2 139.0L6.1 135.7L8.3 134.3L5.8 131.0L8.1 124.3L7.1 124.2ZM73.1 125.8L75.0 126.9L76.7 131.0L73.5 135.9L72.1 136.5L71.1 135.9L69.7 129.3L73.1 125.8ZM14.8 176.9L20.5 176.6L24.4 179.0L23.4 184.2L14.8 188.0L4.2 187.7L3.8 183.9L7.1 180.3L14.8 176.9Z";
  function loadView(o) {
    o = o || {};
    const d = el("div", { class: "k-loadview", role: "status" });
    d.innerHTML = '<svg viewBox="-2 -2 104 192" aria-hidden="true"><path class="k-outline" d="' + OUTLINE + '"/></svg>';
    d.appendChild(el("p", { class: "k-loadview__t", text: o.text || "지도 그리는 중" }));
    d.bar = bar(o.progress || 0, "지도 불러오기");
    d.appendChild(d.bar);
    d.setProgress = (v, t) => { d.bar.set(v); if (t) d.querySelector(".k-loadview__t").textContent = t; };
    return d;
  }

  /* ------------------------------------------------------------------ 공개 */
  return {
    init: ensureLayer, setApp, setTextScale, live,
    btn, action, setDisabled, setLoading, setLabel, setPressed,
    seal, sealNode, stamp, sealButton, hexSlot, FACTIONS,
    list, sheet, dialog, confirm, alert: alertDlg, prompt, toast, tabs, bar,
    field, toggle, choice, empty, errorState, loadView,
    fill, focusables
  };
});
