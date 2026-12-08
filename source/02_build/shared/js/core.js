/* core.js — 모듈 정의·이벤트 버스·DOM 도우미 (01_plan.md C2)
 * 전역은 window.K 하나.
 *
 *   K.define(name, factory)   factory(K) → 모듈 객체. 처음 K.require(name) 할 때 한 번 실행(지연·캐시).
 *                             build.py가 파일을 어떤 순서로 이어 붙여도 require 시점에만 맞으면 된다.
 *   K.require(name)           모듈 객체. 없으면 오류(이름 포함). 순환 참조도 오류.
 *   K.has(name)               정의 여부
 *   K.bus.on(evt, fn) → off() / K.bus.once(evt, fn) / K.bus.off(evt, fn) / K.bus.emit(evt, data)
 *                             한 처리기가 오류를 내도 나머지는 계속 불림(console.error로 알림).
 *   K.esc(s)                  HTML 이스케이프(& < > " ')
 *   K.$(sel, root) / K.$$(sel, root)   querySelector / querySelectorAll(배열)
 *   K.el(tag, attrs, ...children)       DOM 만들기. attrs: class, style(문자열|객체), dataset, aria(객체),
 *                             text, html(신뢰한 문자열만), on: {click: fn}, onclick: fn, 그 밖은 setAttribute.
 *                             children: 문자열(글자 노드)·노드·배열·null/false(건너뜀).
 *   추가 도우미: K.clamp, K.lerp, K.reducedMotion(), K.raf(fn) (한 프레임에 한 번), K.debounce(fn, ms),
 *                K.uid(prefix), K.now(), K.query (주소 ?플래그 읽기: K.query.has("2d"))
 */
(function (g) {
  "use strict";
  var K = g.K || {};
  g.K = K;
  if (K.__core) return;
  K.__core = true;
  K.version = "1";

  /* ---------- 모듈 ---------- */
  var factories = Object.create(null);
  var mods = Object.create(null);
  var loading = Object.create(null);

  K.define = function (name, factory) {
    if (typeof name !== "string" || typeof factory !== "function") {
      throw new Error("K.define(name, factory) 형식이 아니에요: " + name);
    }
    if (factories[name]) throw new Error("모듈이 두 번 정의됐어요: " + name);
    factories[name] = factory;
    return K;
  };

  K.require = function (name) {
    if (name in mods) return mods[name];
    var f = factories[name];
    if (!f) throw new Error("정의되지 않은 모듈이에요: " + name);
    if (loading[name]) throw new Error("모듈 순환 참조: " + name);
    loading[name] = true;
    try {
      var m = f(K);
      mods[name] = m === undefined ? {} : m;
    } finally {
      delete loading[name];
    }
    return mods[name];
  };

  K.has = function (name) {
    return !!factories[name];
  };

  /* ---------- 이벤트 버스 ---------- */
  var handlers = Object.create(null);
  K.bus = {
    on: function (evt, fn) {
      (handlers[evt] || (handlers[evt] = [])).push(fn);
      return function () {
        K.bus.off(evt, fn);
      };
    },
    once: function (evt, fn) {
      var off = K.bus.on(evt, function (d) {
        off();
        fn(d);
      });
      return off;
    },
    off: function (evt, fn) {
      var a = handlers[evt];
      if (!a) return;
      if (!fn) {
        delete handlers[evt];
        return;
      }
      var i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    emit: function (evt, data) {
      var a = handlers[evt];
      if (!a || !a.length) return 0;
      a = a.slice();
      for (var i = 0; i < a.length; i++) {
        try {
          a[i](data, evt);
        } catch (e) {
          if (g.console) console.error("[bus " + evt + "]", e);
        }
      }
      return a.length;
    },
  };

  /* ---------- DOM ---------- */
  var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  K.esc = function (s) {
    if (s === null || s === undefined) return "";
    return String(s).replace(/[&<>"']/g, function (c) {
      return ESC[c];
    });
  };

  K.$ = function (sel, root) {
    return (root || g.document).querySelector(sel);
  };
  K.$$ = function (sel, root) {
    return Array.prototype.slice.call((root || g.document).querySelectorAll(sel));
  };

  function append(node, c) {
    if (c === null || c === undefined || c === false || c === true) return;
    if (Array.isArray(c)) {
      for (var i = 0; i < c.length; i++) append(node, c[i]);
      return;
    }
    if (typeof c === "string" || typeof c === "number") {
      node.appendChild(g.document.createTextNode(String(c)));
      return;
    }
    node.appendChild(c);
  }

  var SVG_NS = "http://www.w3.org/2000/svg";
  var SVG_TAGS = { svg: 1, path: 1, g: 1, use: 1, circle: 1, rect: 1, line: 1, polyline: 1, polygon: 1, text: 1, defs: 1, symbol: 1 };

  K.el = function (tag, attrs) {
    var node = SVG_TAGS[tag] ? g.document.createElementNS(SVG_NS, tag) : g.document.createElement(tag);
    if (attrs && (typeof attrs !== "object" || attrs.nodeType || Array.isArray(attrs))) {
      // attrs 자리에 자식이 왔을 때
      append(node, attrs);
      attrs = null;
    }
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === "class" || k === "className") {
          if (SVG_TAGS[tag]) node.setAttribute("class", v);
          else node.className = Array.isArray(v) ? v.filter(Boolean).join(" ") : v;
        } else if (k === "style") {
          if (typeof v === "string") node.style.cssText = v;
          else for (var s in v) {
            if (s.indexOf("--") === 0) node.style.setProperty(s, v[s]);
            else node.style[s] = v[s];
          }
        } else if (k === "dataset") {
          for (var dk in v) node.dataset[dk] = v[dk];
        } else if (k === "aria") {
          for (var ak in v) node.setAttribute("aria-" + ak, v[ak]);
        } else if (k === "text") {
          node.textContent = v;
        } else if (k === "html") {
          node.innerHTML = v;
        } else if (k === "on") {
          for (var ek in v) node.addEventListener(ek, v[ek]);
        } else if (k.length > 2 && k.slice(0, 2) === "on" && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          node.setAttribute(k, "");
        } else {
          node.setAttribute(k, v);
        }
      }
    }
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  };

  /* ---------- 한국어 조사 ----------
   * K.josa("서울", "을") → "서울을" · K.josa("원주시", "이") → "원주시가" · K.josa(12, "으로") → "12로" · K.josa("「터널」", "가") → "「터널」이"
   * 낱말 끝소리(받침)를 보고 조사를 고른다. 화면에 "을(를)" "이(가)" 같은 괄호 조사를 쓰지 않으려고 둔다.
   * particle은 짝의 어느 쪽을 줘도 된다: 이/가 · 을/를 · 은/는 · 과/와 · 으로/로 · 이에요/예요 · 이라/라 · 이랑/랑 · 아/야.
   * 숫자는 읽는 소리(1 일, 3 삼, 6 육, 7 칠, 8 팔, 0 영·십), 로마자는 글자 이름(L·R 엘·알, M·N 엠·엔) 기준. */
  var JOSA = { "이": ["이", "가"], "가": ["이", "가"], "을": ["을", "를"], "를": ["을", "를"], "은": ["은", "는"], "는": ["은", "는"],
    "과": ["과", "와"], "와": ["과", "와"], "으로": ["으로", "로"], "로": ["으로", "로"], "이에요": ["이에요", "예요"], "예요": ["이에요", "예요"],
    "이라": ["이라", "라"], "라": ["이라", "라"], "이랑": ["이랑", "랑"], "랑": ["이랑", "랑"], "아": ["아", "야"], "야": ["아", "야"] };
  var DIGIT_FINAL = [1, 2, 0, 1, 0, 0, 1, 2, 2, 0];       // 0 없음 · 1 받침 · 2 ㄹ받침 (영 일 이 삼 사 오 육 칠 팔 구)
  /** 끝소리: 0 받침 없음 · 1 받침 있음 · 2 ㄹ받침 */
  K.finalOf = function (word) {
    // 끝의 괄호 풀이 "장터(5일장)"는 읽지 않는 것으로 보고 괄호 앞 말에 맞춘다. 닫는 따옴표·낫표는 건너뛴다.
    var s = String(word === null || word === undefined ? "" : word).replace(/\s*\([^()]*\)\s*$/, "").replace(/[\s」』)\]"'’”.,!?·…]+$/g, "");
    if (!s) return 0;
    var ch = s.charAt(s.length - 1), c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) { var j = (c - 0xac00) % 28; return j === 0 ? 0 : j === 8 ? 2 : 1; }
    if (c >= 48 && c <= 57) return DIGIT_FINAL[c - 48];
    var l = ch.toLowerCase();
    if (l === "l" || l === "r") return 2;
    if (l === "m" || l === "n") return 1;
    return 0;
  };
  K.josa = function (word, particle) {
    var pair = JOSA[particle], w = String(word === null || word === undefined ? "" : word);
    if (!pair) return w + particle;
    var f = K.finalOf(w);
    if (pair[0] === "으로") return w + (f === 1 ? "으로" : "로");
    return w + (f ? pair[0] : pair[1]);
  };

  /* ---------- 작은 도우미 ---------- */
  K.clamp = function (v, a, b) {
    return v < a ? a : v > b ? b : v;
  };
  K.lerp = function (a, b, t) {
    return a + (b - a) * t;
  };
  K.now = function () {
    return g.performance && performance.now ? performance.now() : Date.now();
  };
  K.reducedMotion = function () {
    try {
      return !!(g.matchMedia && g.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) {
      return false;
    }
  };
  K.raf = function (fn) {
    // 같은 fn을 한 프레임에 여러 번 요청해도 한 번만
    if (fn.__kq) return;
    fn.__kq = true;
    (g.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(function (t) {
      fn.__kq = false;
      fn(t);
    });
  };
  K.debounce = function (fn, ms) {
    var t = null;
    return function () {
      var a = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () {
        fn.apply(self, a);
      }, ms);
    };
  };
  var uidN = 0;
  K.uid = function (p) {
    return (p || "k") + "-" + ++uidN;
  };
  K.query = (function () {
    var q = {};
    try {
      var s = (g.location && g.location.search) || "";
      s.replace(/^\?/, "").split("&").forEach(function (p) {
        if (!p) return;
        var kv = p.split("=");
        q[decodeURIComponent(kv[0])] = kv.length > 1 ? decodeURIComponent(kv[1]) : "";
      });
    } catch (e) {}
    return {
      has: function (k) {
        return Object.prototype.hasOwnProperty.call(q, k);
      },
      get: function (k) {
        return q[k];
      },
    };
  })();
})(typeof window !== "undefined" ? window : globalThis);
