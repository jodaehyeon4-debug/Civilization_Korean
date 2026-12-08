/* quiz.js — 문항 고르기 · 보기 섞기 · 기록 · 쪽지 화면 (01_plan.md C2, DESIGN.md 8.3)
 *
 * 데이터 모양(SCHEMA 3.2·7.1)
 *   고을 퀴즈  {type:"goods"|"place"|"geo", q, choices:[3], answer:0|1|2, explain}   <- cities[i].quiz[0..2]
 *   개념 퀴즈  {id:"CQ-land-01", domain, level, q, choices:[3], answer, explain, layer, keys}
 *
 * 기록(history)은 평범한 객체라서 앱이 store에 그대로 저장한다. 함수는 모두 순수하게 새 객체를 돌려준다.
 *   history = {v:1, seq:12, last:"31-수원시#1", q:{ "31-수원시#1": [시도, 맞힘, 마지막이 맞음(0|1), 마지막 순번] }}
 *
 * 시드를 주면 결정적이다(같은 기록 + 같은 시드 = 같은 문항·같은 보기 순서). 시드가 없으면 Math.random.
 */
K.define("quiz", (K) => {
  "use strict";
  const R = K.require("rng");
  const el = K.el;

  const TYPE_LABEL = { goods: "특산물·산업", place: "명소·문화유산", geo: "위치·지형·기후" };
  const DOMAIN_LABEL = { loc: "위치와 영역", land: "지형", climate: "기후", pop: "인구", ind: "산업", trans: "교통" };

  /* ---------- 기록 ---------- */
  function makeHistory() { return { v: 1, seq: 0, last: null, q: {} }; }
  function norm(h) { return h && h.q ? h : makeHistory(); }
  function record(history, qid, correct) {
    const h = norm(history);
    const prev = h.q[qid] || [0, 0, 0, 0];
    const seq = (h.seq || 0) + 1;
    const q = Object.assign({}, h.q);
    q[qid] = [prev[0] + 1, prev[1] + (correct ? 1 : 0), correct ? 1 : 0, seq];
    return { v: 1, seq, last: qid, q };
  }
  /** 풀 안에서의 진행: 한 번이라도 맞힌 문항 수 등 */
  function stats(history, pool) {
    const h = norm(history);
    let tried = 0, solved = 0, right = 0, total = 0;
    for (const sq of pool || []) {
      const r = h.q[sq.id];
      if (r) { tried++; total += r[0]; right += r[1]; if (r[1] > 0) solved++; }
    }
    return { size: (pool || []).length, tried, solved, attempts: total, correct: right, accuracy: total ? right / total : 0 };
  }

  /* ---------- 문항 만들기 ---------- */
  /** 고을 레코드 -> 질문 3개(id = 고을key#번호). 원본은 건드리지 않음 */
  function forCity(city) {
    return (city.quiz || []).map((x, i) => ({
      id: city.key + "#" + i, kind: "city", type: x.type, cityKey: city.key, cityName: city.name,
      q: x.q, choices: x.choices.slice(), answer: x.answer, explain: x.explain
    }));
  }
  /** 개념 퀴즈 배열 -> 질문 */
  function fromConcept(list) {
    return (list || []).map((x) => ({
      id: x.id, kind: "concept", type: x.domain, domain: x.domain, level: x.level, layer: x.layer, keys: x.keys || [],
      q: x.q, choices: x.choices.slice(), answer: x.answer, explain: x.explain
    }));
  }

  /* ---------- 고르기: 안 푼 것 우선, 같은 문항 연속 금지 ---------- */
  function rngFor(seed, history, salt) {
    if (seed == null) return Math.random;
    return R.mulberry32(R.seed(String(seed) + "|" + (norm(history).seq || 0) + "|" + (salt || "")));
  }
  /** 우선순위(작을수록 먼저): 0 한 번도 안 풂 / 1 마지막에 틀림 / 2 맞힘(많이 푼 것일수록 뒤) */
  function rank(history, sq) {
    const r = norm(history).q[sq.id];
    if (!r) return 0;
    if (!r[2]) return 1;
    return 2 + Math.min(r[0], 20) / 100;
  }
  /**
   * pick(pool, {history, seed, exclude:[id], filter(sq), count=1, avoidLast=true})
   *  -> count가 1이면 질문 하나(없으면 null), 아니면 배열
   */
  function pick(pool, o) {
    o = o || {};
    const h = norm(o.history);
    const rnd = rngFor(o.seed, h, o.salt);
    const ex = new Set(o.exclude || []);
    let cand = (pool || []).filter((sq) => !ex.has(sq.id) && (!o.filter || o.filter(sq)));
    if (o.avoidLast !== false && h.last && cand.length > 1) cand = cand.filter((sq) => sq.id !== h.last);
    const n = o.count || 1;
    const out = [];
    const left = cand.slice();
    while (out.length < n && left.length) {
      let best = Infinity;
      for (const sq of left) best = Math.min(best, Math.floor(rank(h, sq)));
      const tier = left.filter((sq) => Math.floor(rank(h, sq)) === best);
      // 같은 단계 안에서는 덜 푼 것 우선, 그다음 무작위
      const minTry = Math.min(...tier.map((sq) => (h.q[sq.id] ? h.q[sq.id][0] : 0)));
      const group = tier.filter((sq) => (h.q[sq.id] ? h.q[sq.id][0] : 0) === minTry);
      const got = group[Math.floor(rnd() * group.length)];
      out.push(got);
      left.splice(left.indexOf(got), 1);
    }
    return n === 1 ? out[0] || null : out;
  }
  /** 한 고을에서 문항 하나(같은 문항 연속 금지) */
  function pickForCity(city, o) { return pick(forCity(city), o); }
  /** 개념 퀴즈에서 영역·수준 조건으로 */
  function pickConcept(conceptPool, o) {
    o = o || {};
    return pick(conceptPool, Object.assign({}, o, { filter: (sq) => (!o.domain || sq.domain === o.domain) && (!o.level || sq.level === o.level) && (!o.filter || o.filter(sq)) }));
  }

  /* ---------- 보기 섞기(정답 위치 다시 계산) ---------- */
  function shuffle(sq, seed, history) {
    const n = sq.choices.length;
    const idx = Array.from({ length: n }, (_, i) => i);
    const rnd = seed == null ? Math.random : R.mulberry32(R.seed(String(seed) + "|" + sq.id + "|" + (norm(history).seq || 0)));
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
    return Object.assign({}, sq, {
      choices: idx.map((i) => sq.choices[i]),
      answer: idx.indexOf(sq.answer),
      order: idx,                       // 섞인 자리 -> 원래 보기 번호
      src: sq
    });
  }
  /** 고른 번호가 맞는지 */
  function check(sq, choiceIdx) { return { correct: choiceIdx === sq.answer, choice: choiceIdx, answer: sq.answer }; }

  /* ---------- 쪽지 화면 ---------- */
  /**
   * view(container, sq, {onAnswer(res), onNext(res), nextLabel, confirmLabel, meta, keyboard, history})
   *  - 1/2/3 으로 고르고 Enter(또는 [답 확인])로 확인. 확인 뒤에는 색 + 아이콘 + 글자로 결과와 해설을 알림.
   *  - sq 는 shuffle()을 거친 질문이어야 한다(안 거치면 순서 그대로).
   *  반환: {el, destroy(), answered(), choose(i), confirm()}
   */
  function view(container, sq, o) {
    o = o || {};
    const ui = K.require("ui");
    const I = K.require("icons");
    let sel = -1, done = false, res = null;
    const root = el("div", { class: "k-quiz" });
    const qid = K.uid("q");
    const meta = o.meta !== undefined ? o.meta : (sq.kind === "concept" ? DOMAIN_LABEL[sq.domain] : TYPE_LABEL[sq.type]) || "";
    if (meta) root.appendChild(el("p", { class: "k-quiz__meta", text: (sq.cityName ? sq.cityName + " · " : "") + meta }));
    root.appendChild(el("p", { class: "k-quiz__q", id: qid, text: sq.q }));
    const opts = el("div", { class: "k-opts", role: "radiogroup", "aria-labelledby": qid });
    const btns = sq.choices.map((c, i) => {
      const b = el("button", { type: "button", class: "k-opt", role: "radio", "aria-checked": "false", "data-i": String(i) },
        el("span", { class: "k-opt__no", "aria-hidden": "true", text: String(i + 1) }),
        el("span", { class: "k-opt__t", text: c }),
        el("span", { class: "k-opt__res" }));
      b.addEventListener("click", () => choose(i));
      b.tabIndex = i === 0 ? 0 : -1;
      opts.appendChild(b);
      return b;
    });
    root.appendChild(opts);
    const exp = el("div", { class: "k-quiz__exp" });
    const act = el("div", { class: "k-action" });
    const confirmBtn = ui.action({ kind: "primary", label: o.confirmLabel || "답 확인", disabled: true, reason: "보기를 먼저 골라 주세요", onClick: () => confirm() });
    act.appendChild(confirmBtn);
    root.append(exp, act);

    function choose(i) {
      if (done) return;
      sel = i;
      btns.forEach((b, k) => { b.setAttribute("aria-checked", String(k === i)); b.tabIndex = k === i ? 0 : -1; });
      ui.setDisabled(confirmBtn.btn, false);
      confirmBtn.btn.reasonEl.hidden = true;
    }
    function mark(b, cls, icon, text) {
      b.classList.add(cls);
      const r = b.querySelector(".k-opt__res");
      r.textContent = "";
      r.append(I.node(icon, 24), el("span", { text }));
    }
    function confirm() {
      if (done || sel < 0) return;
      done = true;
      const r = check(sq, sel);
      res = Object.assign({ sq, id: sq.id, src: sq.src || sq }, r);
      btns.forEach((b, k) => {
        b.setAttribute("aria-disabled", "true");
        b.setAttribute("tabindex", "-1");
        if (r.correct && k === sel) mark(b, "is-right", "check", "맞아요");
        else if (!r.correct && k === sel) mark(b, "is-wrong", "close", "아니에요");
        else if (!r.correct && k === sq.answer) mark(b, "is-answer", "check", "정답");
        else b.classList.add("is-dim");
      });
      const e = el("div", { class: "k-explain " + (r.correct ? "is-right" : "is-wrong") },
        I.node(r.correct ? "check" : "close", 24),
        el("p", {}, el("span", { class: "k-explain__h", text: r.correct ? "맞아요" : "아니에요" }), sq.explain || ""));
      exp.textContent = "";
      exp.appendChild(e);
      ui.live((r.correct ? "맞아요. " : "아니에요. 정답은 " + (sq.answer + 1) + "번이에요. ") + (sq.explain || ""));
      act.textContent = "";
      if (o.onNext !== null) {
        const nb = ui.btn({ kind: "primary", label: o.nextLabel || "다음", icon: "next", onClick: () => o.onNext && o.onNext(res) });
        act.appendChild(nb);
        setTimeout(() => nb.focus({ preventScroll: true }), 0);
      }
      if (o.onAnswer) o.onAnswer(res);
    }
    let wasShown = false;
    function onKey(e) {
      // 화면에 붙었다가 사라진 퀴즈는 키를 더 받지 않음(듣는 귀 정리). 아직 안 붙은 퀴즈는 그냥 지나감.
      if (root.isConnected) wasShown = true;
      else { if (wasShown) document.removeEventListener("keydown", onKey); return; }
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const inside = root.contains(e.target) || e.target === document.body || e.target === document.documentElement;
      const n = parseInt(e.key, 10);
      // 1·2·3 으로 고르기. 다른 대화상자가 위에 떠 있으면 무시하되, 이 퀴즈가 그 대화상자 안에 있으면 받는다.
      const scrims = document.querySelectorAll(".k-scrim");
      const topScrim = scrims.length ? scrims[scrims.length - 1] : null;
      const blocked = !!topScrim && !topScrim.contains(root);
      if (!done && n >= 1 && n <= btns.length && !blocked) {
        e.preventDefault(); choose(n - 1); btns[n - 1].focus({ preventScroll: true });
      } else if (!done && inside && (e.key === "ArrowDown" || e.key === "ArrowUp") && root.contains(e.target) && sel >= 0) {
        e.preventDefault(); const k = (sel + (e.key === "ArrowDown" ? 1 : btns.length - 1)) % btns.length; choose(k); btns[k].focus();
      } else if (!done && inside && e.key === "Enter" && sel >= 0 && !(e.target.closest && e.target.closest(".k-action"))) {
        e.preventDefault(); confirm();
      }
    }
    if (o.keyboard !== false) document.addEventListener("keydown", onKey);
    container.textContent = "";
    container.appendChild(root);
    return {
      el: root, answered: () => done, result: () => res, choose, confirm,
      destroy() { document.removeEventListener("keydown", onKey); root.remove(); }
    };
  }

  return { TYPE_LABEL, DOMAIN_LABEL, makeHistory, record, stats, forCity, fromConcept, pick, pickForCity, pickConcept, shuffle, check, view };
});
