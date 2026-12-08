/* audio.js — WebAudio 합성 효과음 6개 (DESIGN.md 12장: 앱1 붓·종이·도장 / 앱2 나무 말 놓기·북)
 *   도장(stamp) · 선택(select) · 맞음(correct) · 틀림(wrong) · 턴(turn) · 전투(battle)
 * 소리 파일 없이 오실레이터와 잡음으로 만든다. 브라우저 규칙상 첫 클릭·키 입력 뒤에야 시작한다.
 *
 *   audio.play(name)            이름은 audio.names 중 하나. 아직 풀리지 않았거나 조용히 상태면 아무 일도 없음
 *   audio.unlock()              (사용자 입력 안에서) 소리 켜기. 처음 입력에서 자동으로도 불림
 *   audio.setQuiet(true|false)  교실 조용히 스위치(저장됨). audio.isQuiet()
 *   audio.setTheme("app1"|"app2")   음색 고르기. audio.setVolume(0..1)
 *   audio.quietToggle()         설정 화면용 스위치 노드(ui.toggle)
 *   audio.render(name, theme)   (시험용) OfflineAudioContext로 그려서 {peak, rms, seconds} 를 돌려줌
 */
K.define("audio", (K) => {
  "use strict";
  const NAMES = ["stamp", "select", "correct", "wrong", "turn", "battle"];
  const LABEL = { stamp: "도장", select: "선택", correct: "맞음", wrong: "틀림", turn: "턴", battle: "전투" };
  const AC = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;

  let ctx = null, master = null;
  let quiet = false, volume = 0.7, theme = "app1";
  try { if (K.has("store")) quiet = !!K.require("store").get("audio.quiet", false); } catch (e) { /* 저장소가 막혀도 소리는 계속 */ }

  /* ---------- 재료 ---------- */
  const noiseCache = new WeakMap();
  function noiseBuf(c) {
    let b = noiseCache.get(c);
    if (b) return b;
    const len = Math.floor(c.sampleRate * 0.6);
    b = c.createBuffer(1, len, c.sampleRate);
    const d = b.getChannelData(0);
    let s = 12345;                                  // 같은 잡음(결정적)
    for (let i = 0; i < len; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; d[i] = (s / 4294967296) * 2 - 1; }
    noiseCache.set(c, b);
    return b;
  }
  /** 음 하나: 오실레이터 + 지수 감쇠 */
  function tone(c, out, t, o) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.glide || o.dur));
    const a = o.attack || 0.006;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    let node = osc;
    if (o.lp) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = o.lp; osc.connect(f); node = f; }
    node.connect(g); g.connect(out);
    osc.start(t); osc.stop(t + o.dur + 0.03);
  }
  /** 잡음 한 토막: 대역 필터(선택적으로 주파수 훑기) */
  function puff(c, out, t, o) {
    const src = c.createBufferSource();
    src.buffer = noiseBuf(c);
    const f = c.createBiquadFilter();
    f.type = o.type || "bandpass";
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    f.Q.value = o.q || 0.9;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.gain, t + (o.attack || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t, 0.05); src.stop(t + o.dur + 0.03);
  }

  /* ---------- 여섯 소리 (앱1 / 앱2 음색) ---------- */
  const SOUNDS = {
    // 도장: 낮고 둔한 눌림 + 종이에 닿는 짧은 잡음
    stamp(c, out, t, th) {
      tone(c, out, t, { f0: th === "app2" ? 170 : 150, f1: 52, glide: 0.11, dur: 0.2, gain: 0.8, type: "sine" });
      puff(c, out, t, { type: "lowpass", f0: 900, dur: 0.05, gain: 0.35, q: 0.6 });
      if (th === "app2") tone(c, out, t, { f0: 420, f1: 300, dur: 0.05, gain: 0.18, type: "triangle", lp: 1800 });
      return 0.24;
    },
    // 선택: 앱1 종이 스치는 짧은 소리 / 앱2 나무 말이 판에 닿는 소리
    select(c, out, t, th) {
      if (th === "app2") {
        tone(c, out, t, { f0: 340, f1: 250, dur: 0.07, gain: 0.5, type: "triangle", lp: 2200 });
        puff(c, out, t, { f0: 1800, dur: 0.025, gain: 0.25, q: 1.4 });
      } else {
        puff(c, out, t, { f0: 2600, f1: 3400, dur: 0.06, gain: 0.28, q: 1.2 });
        tone(c, out, t, { f0: 560, dur: 0.05, gain: 0.16, type: "sine" });
      }
      return 0.1;
    },
    // 맞음: 부드럽게 올라가는 두 음(5음 음계)
    correct(c, out, t, th) {
      const a = th === "app2" ? 392 : 587.33, b = th === "app2" ? 587.33 : 783.99;   // G4->D5 / D5->G5
      tone(c, out, t, { f0: a, dur: 0.24, gain: 0.34, type: "sine", attack: 0.01 });
      tone(c, out, t + 0.11, { f0: b, dur: 0.34, gain: 0.34, type: "sine", attack: 0.01 });
      tone(c, out, t + 0.11, { f0: b * 2, dur: 0.2, gain: 0.07, type: "sine", attack: 0.01 });
      return 0.48;
    },
    // 틀림: 낮고 둥근 한 음. 경고음처럼 날카롭지 않게
    wrong(c, out, t, th) {
      tone(c, out, t, { f0: th === "app2" ? 196 : 233, f1: th === "app2" ? 165 : 196, glide: 0.22, dur: 0.3, gain: 0.4, type: "triangle", lp: 900, attack: 0.012 });
      return 0.34;
    },
    // 턴: 앱1 붓이 종이를 쓸고 가는 소리 / 앱2 북 두 번
    turn(c, out, t, th) {
      if (th === "app2") {
        tone(c, out, t, { f0: 120, f1: 58, glide: 0.14, dur: 0.22, gain: 0.8, type: "sine" });
        tone(c, out, t + 0.16, { f0: 150, f1: 62, glide: 0.14, dur: 0.26, gain: 0.85, type: "sine" });
        puff(c, out, t, { type: "lowpass", f0: 600, dur: 0.05, gain: 0.25 });
        puff(c, out, t + 0.16, { type: "lowpass", f0: 600, dur: 0.05, gain: 0.25 });
        return 0.46;
      }
      puff(c, out, t, { f0: 700, f1: 2600, dur: 0.3, gain: 0.3, q: 0.8, attack: 0.05 });
      tone(c, out, t + 0.2, { f0: 140, f1: 55, glide: 0.1, dur: 0.16, gain: 0.5, type: "sine" });
      return 0.4;
    },
    // 전투: 북 셋(앞 둘은 가볍게, 마지막은 크게) + 짧은 잡음
    battle(c, out, t, th) {
      const hit = (dt, g, f) => {
        tone(c, out, t + dt, { f0: f, f1: f * 0.45, glide: 0.12, dur: 0.2, gain: g, type: "sine" });
        puff(c, out, t + dt, { f0: 1500, dur: 0.06, gain: g * 0.45, q: 0.7, type: "highpass" });
      };
      hit(0, 0.55, 105); hit(0.15, 0.6, 118); hit(0.34, 0.95, 88);
      return 0.62;
    }
  };

  // 소리마다 크기가 고르게 들리도록 보정(OfflineAudioContext로 잰 값을 바탕으로)
  const LEVEL = { stamp: 1.7, select: 2.4, correct: 1.3, wrong: 2.0, turn: 1.1, battle: 0.75 };
  function voice(c, out, name, t, th) {
    const g = c.createGain();
    g.gain.value = LEVEL[name] || 1;
    g.connect(out);
    return SOUNDS[name](c, g, t, th);
  }

  /* ---------- 켜기·재생 ---------- */
  function ensure() {
    if (ctx || !AC) return !!ctx;
    try {
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();             // 겹쳐 울려도 터지지 않게
      comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.12;
      master = ctx.createGain();
      master.gain.value = volume * 0.6;
      master.connect(comp); comp.connect(ctx.destination);
    } catch (e) { ctx = null; return false; }
    return true;
  }
  function unlock() {
    if (!ensure()) return false;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return true;
  }
  let armed = false;
  function arm() {
    if (armed || typeof document === "undefined") return;
    armed = true;
    const go = () => { unlock(); document.removeEventListener("pointerdown", go, true); document.removeEventListener("keydown", go, true); document.removeEventListener("touchend", go, true); };
    document.addEventListener("pointerdown", go, true);
    document.addEventListener("keydown", go, true);
    document.addEventListener("touchend", go, true);
  }
  arm();

  function play(name) {
    if (quiet || !SOUNDS[name] || !ctx || ctx.state !== "running") { if (ctx && ctx.state === "suspended" && !quiet) ctx.resume().catch(() => {}); return false; }
    try { voice(ctx, master, name, ctx.currentTime + 0.005, theme); return true; } catch (e) { return false; }
  }
  function setQuiet(q) {
    quiet = !!q;
    try { if (K.has("store")) K.require("store").set("audio.quiet", quiet); } catch (e) { /* 저장 실패는 무시 */ }
    K.bus.emit("audio:quiet", quiet);
  }
  function quietToggle() {
    const ui = K.require("ui");
    const t = ui.toggle({ label: "교실 조용히 (효과음 끄기)", checked: quiet, onChange: (v) => { setQuiet(v); } });
    K.bus.on("audio:quiet", (v) => { if (t.get() !== v) t.set(v); });
    return t;
  }

  /** 시험용: 소리를 실제로 그려서 크기를 잰다(소리가 비어 있거나 터지지 않았는지 확인) */
  async function render(name, th) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const sr = 44100;
    const c = new OAC(1, sr * 1.0, sr);
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.12;
    const m = c.createGain(); m.gain.value = volume * 0.6;
    m.connect(comp); comp.connect(c.destination);
    const dur = voice(c, m, name, 0.005, th || theme);
    const buf = await c.startRendering();
    const d = buf.getChannelData(0);
    let peak = 0, sum = 0, last = 0;
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; if (a > 0.003) last = i; }
    return { name, theme: th || theme, peak: +peak.toFixed(3), rms: +Math.sqrt(sum / d.length).toFixed(4), seconds: +(last / sr).toFixed(2), planned: dur };
  }

  return {
    names: NAMES, label: LABEL, play, unlock, supported: () => !!AC,
    setQuiet, isQuiet: () => quiet, quietToggle,
    setTheme: (t) => { theme = t === "app2" ? "app2" : "app1"; },
    setVolume: (v) => { volume = Math.max(0, Math.min(1, v)); if (master) master.gain.value = volume * 0.6; },
    state: () => (ctx ? ctx.state : "idle"), render
  };
});
