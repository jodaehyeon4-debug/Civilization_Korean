/* a1_music.js — 앱1 배경 음악: 국악 5음 음계(평조 — 황·태·중·임·남) 가야금풍 가락을 WebAudio로 그 자리에서 지어 냄
 * 소리 파일 없음. 기본은 꺼짐(설정 [배경 음악]으로 켬, 켜고 끈 것은 gtc1.settings.music에 남음).
 * 공통 audio.js(효과음)는 건드리지 않고 AudioContext를 따로 둔다.
 *
 *   var M = K.require("a1music")
 *   M.init()          설정을 읽어, 켜져 있으면 첫 누르기·키 입력 뒤에 시작(브라우저 자동 재생 규칙)
 *   M.toggle()        설정 화면용 스위치(ui.toggle)
 *   M.set(on)         켜기/끄기(저장)
 *   M.state()         {on, playing, quiet, ducked, gain, ctx} — 시험용
 *
 * 크기: 아주 작게(효과음보다 훨씬 작음). 시트(쪽지·이야기·고을)·수첩·대화상자가 열리면 더 작게,
 * "교실 조용히"를 켜면 멈춤, 탭이 가려지면 멈춤.
 *
 * 가락 짓기: 세마치 느낌의 3박 마디(한 박 0.72초), 4마디가 한 가락. 가락 끝은 황(으뜸)이나 임(다섯째 음)에 길게 머묾.
 * 음은 이웃 음으로 한두 칸씩 걷고(가운데 음역으로 조금 끌림), 길게 끄는 음에는 농현(떨림)을 살짝 넣는다.
 * 마디 첫 박에 낮은 음(황·임)을 하나 짚어 받침을 만든다.
 */
K.define("a1music", function (K) {
  "use strict";
  var C = K.require("a1ctx");
  var AC = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;

  var BASE = 311.13;                                   // 황종 ≈ Eb4
  var RATIO = [1, 9 / 8, 4 / 3, 3 / 2, 27 / 16];       // 삼분손익(피타고라스식) 5음
  // 음역: 하임(Bb3)부터 청태(F5)까지 — 0 = 하임
  var NOTES = (function () {
    var out = [];
    [[0.5, 3], [0.5, 4], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [2, 0], [2, 1]].forEach(function (x) { out.push(BASE * x[0] * RATIO[x[1]]); });
    return out;
  })();
  var HOME = [2, 5, 7];                                 // 황·임·청황 자리(가락 끝)
  var BEAT = 0.72;
  var RHY = [[3], [2, 1], [1, 1, 1], [1, 2], [1.5, 1.5], [2, 0.5, 0.5]];   // 한 마디(3박) 나누기
  var VOL = 0.05, DUCK = 0.016;

  var ctx = null, out = null, timer = null, playing = false, armed = false;
  var nextT = 0, bar = 0, cur = 4, seed = 20261207, notes = 0;

  function rnd() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
  function quiet() { try { return K.require("audio").isQuiet(); } catch (e) { return false; } }
  function on() { return !!(C.settings && C.settings.music); }

  function ensure() {
    if (ctx || !AC) return !!ctx;
    try {
      ctx = new AC();
      out = ctx.createGain();
      out.gain.value = 0.0001;
      var lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.value = 2600;
      out.connect(lp); lp.connect(ctx.destination);
    } catch (e) { ctx = null; return false; }
    return true;
  }

  /** 가야금풍 한 음: 세모파 + 두 배 사인(살짝), 빠른 시작 · 긴 감쇠, 길면 농현 */
  function pluck(t, f, dur, g, vib) {
    var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), e = ctx.createGain(), e2 = ctx.createGain();
    o1.type = "triangle"; o2.type = "sine";
    o1.frequency.setValueAtTime(f, t); o2.frequency.setValueAtTime(f * 2, t);
    var tail = Math.min(2.6, dur + 0.5);
    e.gain.setValueAtTime(0.0001, t);
    e.gain.linearRampToValueAtTime(g, t + 0.006);
    e.gain.exponentialRampToValueAtTime(g * 0.35, t + 0.18);
    e.gain.exponentialRampToValueAtTime(0.0001, t + tail);
    e2.gain.value = 0.22;
    if (vib) {
      var lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 5.2;
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(f * 0.012, t + 0.45);
      lfo.connect(lg); lg.connect(o1.frequency); lg.connect(o2.frequency);
      lfo.start(t); lfo.stop(t + tail + 0.05);
    }
    o1.connect(e); o2.connect(e2); e2.connect(e); e.connect(out);
    o1.start(t); o2.start(t); o1.stop(t + tail + 0.05); o2.stop(t + tail + 0.05);
    notes++;
  }

  /** 한 마디 짓기 */
  function scheduleBar(t) {
    var phraseEnd = bar % 4 === 3;
    var pat = phraseEnd ? (rnd() < 0.5 ? [3] : [1, 2]) : RHY[Math.floor(rnd() * RHY.length)];
    // 받침음(낮은 황 또는 임)
    var low = (bar % 2 === 0 ? NOTES[2] : NOTES[0]) / 2;
    pluck(t, low, BEAT * 3, 0.5, false);
    var x = t;
    pat.forEach(function (b, i) {
      var last = phraseEnd && i === pat.length - 1;
      if (last) {
        // 가락 끝: 가까운 으뜸 자리로
        var best = HOME[0];
        HOME.forEach(function (h) { if (Math.abs(h - cur) < Math.abs(best - cur)) best = h; });
        cur = best;
      } else {
        var step = rnd() < 0.7 ? 1 : 2;
        var dir = rnd() < (cur > 5 ? 0.65 : cur < 3 ? 0.35 : 0.5) ? -1 : 1;
        cur = Math.max(0, Math.min(NOTES.length - 1, cur + dir * step));
      }
      pluck(x, NOTES[cur], b * BEAT, 0.8, b >= 2);
      x += b * BEAT;
    });
    bar++;
    return t + BEAT * 3;
  }

  function tick() {
    if (!playing || !ctx) return;
    // 크기: 시트·수첩·대화상자가 열려 있으면 작게
    var r = document.documentElement;
    var ducked = r.classList.contains("a1-has-sheet") || r.classList.contains("a1-has-page") || !!document.querySelector(".k-dialog");
    var target = ducked ? DUCK : VOL;
    out.gain.setTargetAtTime(target, ctx.currentTime, 0.35);
    state.ducked = ducked;
    while (nextT < ctx.currentTime + 0.6) nextT = scheduleBar(Math.max(nextT, ctx.currentTime + 0.05));
  }
  var state = { ducked: false };

  function start() {
    if (playing || !on() || quiet()) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (!ensure()) return;
    if (ctx.state === "suspended") ctx.resume().catch(function () {});
    playing = true;
    nextT = ctx.currentTime + 0.15;
    bar = 0; cur = 4;
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setValueAtTime(0.0001, ctx.currentTime);
    timer = setInterval(tick, 160);
    tick();
  }
  function stop() {
    if (!playing) return;
    playing = false;
    clearInterval(timer); timer = null;
    if (ctx) {
      out.gain.cancelScheduledValues(ctx.currentTime);
      out.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
      var c = ctx;
      setTimeout(function () { if (!playing && c.state === "running") c.suspend().catch(function () {}); }, 700);
    }
  }
  function set(v) {
    C.settings.music = !!v;
    if (C.saveSettings) C.saveSettings();
    if (v) start(); else stop();
  }

  /** 켜져 있으면 첫 사용자 입력 뒤에 시작(자동 재생 막힘을 피함) */
  function arm() {
    if (armed || typeof document === "undefined") return;
    armed = true;
    var go = function () {
      document.removeEventListener("pointerdown", go, true); document.removeEventListener("keydown", go, true);
      armed = false;
      if (on()) start();
    };
    document.addEventListener("pointerdown", go, true);
    document.addEventListener("keydown", go, true);
  }
  function init() {
    K.bus.on("audio:quiet", function (q) { if (q) stop(); else if (on()) start(); });
    document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); else if (on()) start(); });
    if (on()) arm();
  }
  function toggle() {
    var t = C.ui.toggle({ label: C.t("W1.setting_music", "배경 음악(국악 가락)"), checked: on(), onChange: function (v) { set(v); } });
    return t;
  }

  return {
    init: init, toggle: toggle, set: set, start: start, stop: stop,
    state: function () { return { on: on(), playing: playing, quiet: quiet(), ducked: state.ducked, gain: out ? +out.gain.value.toFixed(4) : 0, ctx: ctx ? ctx.state : "idle", notes: notes }; },
  };
});
