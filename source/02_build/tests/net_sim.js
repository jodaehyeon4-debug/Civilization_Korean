/* tests/net_sim.js — 온라인 방·핫시트 모의 시험 (A2-6)
 *   node tests/net_sim.js [--report] [--rounds 20] [--seed 7] [--quick] [--sweep 30 --repeat 3]
 *   시나리오: 크기·코덱 / 4 local·hotseat / 1 호스트+손님3 / 5 손님 새 행동(07 UX: unitHold·researchGoal 받음, endAt 거절) / 2 presence 대체 / 3·3b 이어 하기
 *   --report 이면 tests/net_report.md 를 새로 쓴다.
 *   --sweep N 이면 시드 1..N을 --repeat 번씩 자식 프로세스로 돌려 통과 여부와 결정성(실행마다 출력이 같은지)을 본다.
 *   (NET_SWEEP_DUMP=폴더 를 주면 자식 출력을 지문별로 저장 — 다른 출력끼리 diff 할 때)
 *
 * 가짜 room(runtime contract 0.2.x 흉내): 이름 방(join), emit 4 KiB·presence 4 KiB 제한(넘으면 invalid_argument),
 *   topic 권한(st·ping = 편집자, act = interact) → not_permitted, 초당 40회 예산(넘는 emit 버림),
 *   emit 메시지 유실(30%)·중복(10%)·지연 20~400ms(순서 섞임)·조각 손상(2%), presence 지연 30~300ms(중간 값 건너뜀),
 *   onPeers 프레임(16ms) 묶음, 연결 끊김·재접속, 새로고침(새 peer, 같은 cid).
 * 가상 시계로 돌리고, 압축(CompressionStream)은 진짜로 돈다(끝날 때까지 실제 이벤트 루프를 기다림).
 *
 * 결정성(2026-12-07): 같은 시드는 실행마다 같은 결과여야 한다.
 *   - 가상 타이머 하나를 돌릴 때마다 실제 이벤트 루프를 비우고 압축·풀기가 끝날 때까지 기다린다(drain, 횟수 상한 없음).
 *     예전에는 타이머 4개마다만, 그것도 2000번까지만 기다려서, 실제 스레드에서 도는 CompressionStream이 언제 끝나느냐에 따라
 *     가상 시간 어디쯤에서 상태가 받아들여지는지가 실행마다 달랐다(실시간과 가상 시계 혼용).
 *   - vm 안의 Math.random은 시드 난수로 바꾼다(room.js의 cid·sn, 호스트 cid).
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const B = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
function arg(k, d) { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; }
const ROUNDS = +arg("rounds", 20), SEED = +arg("seed", 7), QUICK = args.includes("--quick");

/* ---------- 불러오기 ---------- */
function load() {
  const sMath = Object.create(Math); sMath.random = mkRnd(0x5eed ^ SEED);
  const ctx = { console, Math: sMath, JSON, Date, performance, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, btoa, atob, setTimeout, clearTimeout, Uint8Array };
  ctx.globalThis = ctx; ctx.window = undefined;
  vm.createContext(ctx);
  const ENGINE = ["rules", "state", "yields", "combat", "trade", "tech", "culture", "diplomacy", "events", "victory", "ux", "apply", "ai"];
  const files = ["shared/js/core.js", "shared/js/rng.js", "shared/js/store.js"].concat(ENGINE.map(n => "app2/js/engine/" + n + ".js"), ["app2/js/net/hotseat.js", "app2/js/net/room.js"]);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(B, f), "utf8"), ctx, { filename: f });
  const K = ctx.K;
  const rd = f => JSON.parse(fs.readFileSync(path.join(B, "data", f), "utf8"));
  const E = K.require("engine");
  E.init({ cities: rd("cities.json"), graph: rd("graph.json"), goods: rd("goods.json"), routes: rd("routes.json"), quiz: rd("concept_quiz.json") });
  return { K, E, net: K.require("net"), codec: K.require("net.codec"), RT: K.require("net.room").T };
}
const { K, E, net, codec, RT } = load();

/* ---------- 난수 ---------- */
function mkRnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---------- 가상 시계 ---------- */
function mkClock() {
  const q = []; let t = 0, n = 0;
  return {
    q,
    now: () => t,
    set(f, ms) { const id = ++n; q.push({ at: t + Math.max(0, +ms || 0), id, f }); return id; },
    clear(id) { const i = q.findIndex(x => x.id === id); if (i >= 0) q.splice(i, 1); },
    popNext() {
      if (!q.length) return null;
      let bi = 0; for (let i = 1; i < q.length; i++) if (q[i].at < q[bi].at || (q[i].at === q[bi].at && q[i].id < q[bi].id)) bi = i;
      const x = q.splice(bi, 1)[0]; t = Math.max(t, x.at); return x;
    },
    advance(ms) { t += ms; }
  };
}
const realTick = () => new Promise(r => setImmediate(r));
// 압축·풀기가 끝날 때까지 기다린다. 횟수 상한을 두면(예전 2000회) 기기가 바쁠 때 덜 끝난 채로 넘어가 실행마다 결과가 달라짐
// → 상한은 실제 시간 30초로 두고, 넘으면 조용히 넘어가지 말고 실패시킨다.
async function settle() {
  for (let i = 0; i < 3; i++) await realTick();
  const t0 = Date.now();
  while (codec.busy() > 0) { if (Date.now() - t0 > 30000) throw new Error("codec이 30초 동안 안 끝남"); await realTick(); }
  await realTick();
}
// 타이머 하나 뒤: 마이크로태스크를 비우고, 압축·풀기가 돌고 있으면 끝날 때까지(그 결과가 같은 가상 시각에 반영되게)
async function drain() { await realTick(); if (codec.busy() > 0) await settle(); }

/* ---------- 가짜 room ---------- */
const LEVEL = { viewer: 0, contributor: 1, editor: 2 };
function jsonBytes(v) { return Buffer.byteLength(JSON.stringify(v), "utf8"); }
function deepFreeze(o) { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; }
function rejectWith(code, message) { return Promise.reject({ code, message }); }

function mkHub(clock, rnd, cfg) {
  const rooms = new Map();
  const stats = { emits: 0, delivered: 0, dropped: 0, duped: 0, corrupted: 0, rateDrops: 0, permDenied: 0, sizeRejected: 0, presenceSets: 0, maxEmitBytes: 0, maxPresenceBytes: 0, maxPerSec: 0 };
  const TOPIC_LEVEL = { st: 2, ping: 2, act: 1 };
  let peerN = 0;
  function rid() { let s = ""; for (let i = 0; i < 16; i++) s += "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(rnd() * 36)]; return s; }
  function delay(a, b) { return a + rnd() * (b - a); }

  function newPage(o) {
    const P = { peer: (++peerN).toString(36) + rid().slice(0, 15), level: LEVEL[o.level || "editor"], by: o.by || null, guest: !!o.guest, online: true, members: new Map(), conn: [], rate: [], label: o.label || "" };
    function budget() {
      const now = clock.now(); P.rate = P.rate.filter(x => now - x < 1000); P.rate.push(now);
      stats.maxPerSec = Math.max(stats.maxPerSec, P.rate.length);
      return P.rate.length <= 40;
    }
    function roomApi(name) {
      if (!rooms.has(name)) rooms.set(name, { name, members: new Map() });
      const R = rooms.get(name);
      const M = { page: P, R, presence: {}, presObj: deepFreeze({}), presVer: 0, view: new Map(), listeners: {}, peerFns: [], snap: Object.freeze([]), dirty: { joined: new Set(), left: new Set(), updated: new Set() }, flushT: null, pendingTo: new Set(), cache: new Map(), joinedAt: clock.now(), left: false };
      function selfPeer() { return { peer: P.peer, by: P.by, isMe: true, sameTab: true, kind: "viewer", guest: P.guest, presence: M.presObj, updatedAt: M.selfAt || 0 }; }
      function markDirty(kind, peer) { M.dirty[kind].add(peer); if (!M.flushT) M.flushT = clock.set(flush, 16); }
      function flush() {
        M.flushT = null;
        if (M.left) return;
        const list = [], j = [], l = [], u = [];
        const sp = M.cache.get(P.peer);
        const me = sp && sp.presence === M.presObj ? sp : Object.freeze(selfPeer());
        M.cache.set(P.peer, me); list.push(me);
        for (const [pk, v] of M.view) {
          let c = M.cache.get(pk);
          if (!c || c.presence !== v.presence || c.updatedAt !== v.updatedAt) { c = Object.freeze({ peer: pk, by: v.by, isMe: false, sameTab: false, kind: "viewer", guest: v.guest, presence: v.presence, updatedAt: v.updatedAt }); M.cache.set(pk, c); }
          list.push(c);
        }
        for (const pk of M.dirty.joined) { const c = M.cache.get(pk); if (c && (pk === P.peer || M.view.has(pk))) j.push(c); }
        for (const pk of M.dirty.updated) { const c = M.cache.get(pk); if (c && !M.dirty.joined.has(pk) && (pk === P.peer || M.view.has(pk))) u.push(c); }
        for (const pk of M.dirty.left) if (!M.view.has(pk)) l.push({ peer: pk });
        M.dirty = { joined: new Set(), left: new Set(), updated: new Set() };
        M.snap = Object.freeze(list);
        const ch = { peers: M.snap, joined: j, left: l, updated: u };
        M.peerFns.slice().forEach(f => f(ch));
      }
      function deliverPresence(from, to) {   // from → to
        to.pendingTo.delete(from.page.peer);
        if (from.left || to.left || !from.page.online || !to.page.online) return;
        const had = to.view.get(from.page.peer);
        if (had && had.ver === from.presVer) return;
        to.view.set(from.page.peer, { presence: from.presObj, ver: from.presVer, updatedAt: clock.now(), by: from.page.by, guest: from.page.guest });
        to.markDirty(had ? "updated" : "joined", from.page.peer);
      }
      function sendPresenceTo(to) {
        if (to === M || to.pendingTo.has(P.peer)) return;
        to.pendingTo.add(P.peer);
        clock.set(() => deliverPresence(M, to), delay(cfg.p0, cfg.p1));
      }
      function removeFrom(to) {
        clock.set(() => { if (to.view.delete(P.peer)) to.markDirty("left", P.peer); }, delay(cfg.p0, cfg.p1));
      }
      M.markDirty = markDirty; M.sendPresenceTo = sendPresenceTo; M.removeFrom = removeFrom;
      M.resync = function () {   // 재접속: 모두에게 나를, 나에게 모두를
        for (const other of R.members.values()) if (other !== M && other.page.online) { sendPresenceTo(other); other.sendPresenceTo(M); }
        markDirty("updated", P.peer);
      };
      M.goneForOthers = function () { for (const other of R.members.values()) if (other !== M) removeFrom(other); };
      M.dropViewOf = function (peer) { if (M.view.delete(peer)) markDirty("left", peer); };
      const api = {
        name,
        emit(topic, data) {
          if (M.left) return rejectWith("invalid_argument", "left");
          if (typeof topic !== "string" || !/^[a-z][a-z0-9_.-]{0,47}$/.test(topic)) return rejectWith("invalid_argument", "topic");
          let bytes; try { bytes = jsonBytes(data === undefined ? null : data); } catch (e) { return rejectWith("invalid_argument", "json"); }
          if (bytes > 4096) { stats.sizeRejected++; return rejectWith("invalid_argument", "data over 4 KiB: " + bytes); }
          if ((TOPIC_LEVEL[topic] == null ? 2 : TOPIC_LEVEL[topic]) > P.level) { stats.permDenied++; return rejectWith("not_permitted", "topic " + topic); }
          if (!P.online) return Promise.resolve();
          if (!budget()) { stats.rateDrops++; return Promise.resolve(); }
          stats.emits++; stats.maxEmitBytes = Math.max(stats.maxEmitBytes, bytes);
          const base = JSON.parse(JSON.stringify(data === undefined ? null : data));
          for (const to of R.members.values()) {
            if (to.left || !to.page.online) continue;
            const self = to === M;
            const copies = self ? 1 : (rnd() < cfg.drop ? 0 : (rnd() < cfg.dup ? 2 : 1));
            if (!copies) { stats.dropped++; continue; }
            if (copies === 2) stats.duped++;
            for (let c = 0; c < copies; c++) {
              let d = JSON.parse(JSON.stringify(base));
              if (!self && topic === "st" && d && typeof d.d === "string" && d.d.length > 10 && rnd() < cfg.corrupt) {
                const k = Math.floor(rnd() * d.d.length); d.d = d.d.slice(0, k) + (d.d[k] === "A" ? "B" : "A") + d.d.slice(k + 1); stats.corrupted++;
              }
              const msg = deepFreeze({ topic, data: d, peer: P.peer, by: P.by, isMe: self, sameTab: self, kind: "viewer", guest: P.guest });
              clock.set(() => {
                if (to.left || !to.page.online) return;
                stats.delivered++;
                (to.listeners[topic] || []).slice().forEach(f => f(msg));
              }, self ? 2 : delay(cfg.d0, cfg.d1));
            }
          }
          return Promise.resolve();
        },
        on(topic, fn, onErr) { (M.listeners[topic] || (M.listeners[topic] = [])).push(fn); return () => { const a = M.listeners[topic]; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }; },
        presence(patch) {
          if (M.left) return rejectWith("invalid_argument", "left");
          const merged = Object.assign({}, M.presence);
          for (const k of Object.keys(patch)) { if (patch[k] === null) delete merged[k]; else merged[k] = patch[k]; }
          const bytes = jsonBytes(merged);
          if (bytes > 4096) { stats.sizeRejected++; return rejectWith("invalid_argument", "presence over 4 KiB: " + bytes); }
          stats.maxPresenceBytes = Math.max(stats.maxPresenceBytes, bytes);
          stats.presenceSets++; budget();
          M.presence = merged; M.presObj = deepFreeze(JSON.parse(JSON.stringify(merged))); M.presVer++; M.selfAt = clock.now();
          markDirty("updated", P.peer);
          if (P.online) for (const to of R.members.values()) if (to !== M) sendPresenceTo(to);
          return Promise.resolve();
        },
        peers() { return M.snap; },
        onPeers(fn) { M.peerFns.push(fn); markDirty("joined", P.peer); for (const pk of M.view.keys()) markDirty("joined", pk); return () => { const i = M.peerFns.indexOf(fn); if (i >= 0) M.peerFns.splice(i, 1); }; },
        connected() { return P.online; },
        onConnection(fn) { P.conn.push(fn); clock.set(() => fn(P.online), 1); return () => { const i = P.conn.indexOf(fn); if (i >= 0) P.conn.splice(i, 1); }; },
        leave() {
          if (M.left) return Promise.resolve();
          M.left = true; R.members.delete(P.peer); P.members.delete(name);
          for (const other of R.members.values()) other.dropViewOf && clock.set(() => other.dropViewOf(P.peer), delay(cfg.p0, cfg.p1));
          return Promise.resolve();
        }
      };
      R.members.set(P.peer, M); P.members.set(name, M);
      for (const other of R.members.values()) if (other !== M && other.page.online) { sendPresenceTo(other); other.sendPresenceTo(M); }
      return api;
    }
    const lobby = roomApi("");
    const ns = Object.assign({}, lobby, {
      join(name) {
        if (typeof name !== "string" || !/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(name)) return rejectWith("invalid_argument", "name");
        if (!P.online) return rejectWith("upstream_error", "offline");
        return new Promise(res => clock.set(() => res(roomApi(name)), 10));
      }
    });
    P.ns = Object.freeze(ns);
    P.setOnline = function (on) {
      if (P.online === on) return;
      P.online = on;
      P.conn.slice().forEach(f => f(on));
      for (const M of P.members.values()) { if (on) M.resync(); else M.goneForOthers(); }
    };
    P.close = function () { for (const M of Array.from(P.members.values())) { M.left = true; M.R.members.delete(P.peer); for (const other of M.R.members.values()) clock.set(() => other.dropViewOf(P.peer), delay(cfg.p0, cfg.p1)); } P.members.clear(); P.online = false; };
    return P;
  }
  return { newPage, stats, rooms };
}

/* ---------- 봇(사람 자리 대신 두기) ---------- */
const W = E.W();
function plan(st, f) {
  const s = E.clone(st); s.factions[f].kind = "ai";
  let out; try { out = E.ai.runTurn(s); } catch (e) { return [{ type: "endTurn" }]; }
  const acts = [];
  for (const a of out.actions) {
    if (a.f !== f) continue;
    const b = JSON.parse(JSON.stringify(a)); delete b.f;
    if (b.type === "quizAnswer" && b.auto) continue;
    if (b.type === "settle" && b.quiz && b.quiz.auto) { const ans = W.city[b.city] && W.city[b.city].quizAns; b.quiz = ans ? { qi: 0, choice: ans[0] } : undefined; if (!b.quiz) delete b.quiz; }
    acts.push(b);
  }
  if (!acts.length || acts[acts.length - 1].type !== "endTurn") acts.push({ type: "endTurn" });
  return acts;
}
function mkBot(ses, label, log) {
  const bot = { busy: false, sent: 0, ok: 0, rej: 0, timeouts: 0, lastKey: "", lastAt: -1e9, label, lat: [], okTypes: {} };
  bot.step = function (now) {
    if (bot.busy || !ses.canAct || !ses.canAct()) return;
    const st = ses.state, key = st.turn + ":" + st.cur + ":" + ses.ver;
    if (key === bot.lastKey && now - bot.lastAt < 4000) return;
    bot.lastKey = key; bot.lastAt = now; bot.busy = true;
    const acts = plan(st, ses.mySeat);
    (async () => {
      for (const a of acts) {
        if (!ses.canAct()) break;
        bot.sent++;
        const ts = bot.clock ? bot.clock.now() : 0;
        const r = await ses.send(a);
        if (bot.clock) bot.lat.push(bot.clock.now() - ts);
        if (r.ok) { bot.ok++; bot.okTypes[a.type] = (bot.okTypes[a.type] || 0) + 1; } else { bot.rej++; if (r.why === "timeout") bot.timeouts++; }
      }
      bot.busy = false;
    })();
  };
  return bot;
}

/* ---------- 실행 도우미 ---------- */
function hashOf(ses) { return ses.state ? E.hash(ses.state) : "-"; }
function mkWorld(seed, cfg) {
  const clock = mkClock(), rnd = mkRnd(seed);
  const hub = mkHub(clock, rnd, cfg);
  return { clock, rnd, hub, bots: [], tickers: [] };
}
async function run(w, until, maxMs, onStep) {
  const t0 = w.clock.now();
  let n = 0, lastBot = -1;
  while (w.clock.now() - t0 < maxMs) {
    if (until()) return true;
    const x = w.clock.popNext();
    if (!x) { w.clock.advance(50); }
    else { try { x.f(); } catch (e) { console.error("timer error", e); throw e; } }
    n++; await drain();
    const now = w.clock.now();
    if (now - lastBot >= 50) { lastBot = now; w.bots.forEach(b => b.step(now)); if (onStep) onStep(now); await settle(); }
  }
  return until();
}

const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail: detail || "" }); console.log((ok ? "  ok  " : "  XX  ") + name + (detail ? "  — " + detail : "")); }
const NET_CFG = { drop: +arg("drop", 0.3), dup: 0.1, d0: 20, d1: 400, p0: 30, p1: 300, corrupt: +arg("drop", 0.3) > 0 ? 0.02 : 0 };

/* ===================================================================
 * 시나리오 1: 호스트(편집자, 0번 사람) + 손님 3(기여자·뷰어·기여자), 30% 유실, 20라운드
 *   - 대기실 좌석 다툼, 끊김(짧게·길게)·재접속(새로고침), 늦은 관전자, 가짜 호스트·가짜 손님
 * =================================================================== */
async function scenario1() {
  console.log("\n[1] 호스트 + 손님 3, 30% 유실, " + ROUNDS + "라운드");
  const w = mkWorld(SEED, NET_CFG);
  const code = net.parseCode("바다 37");
  const pH = w.hub.newPage({ level: "editor", label: "H" });
  const host = net.create("host", { room: pH.ns, clock: w.clock, code, name: "선생님", seatPlan: ["host", "open", "open", "open"], aiDelay: 60, seed: 4242, store: null });
  const hostStates = []; host.on("state", d => hostStates.push(d.cause));
  const mkGuest = (page, name, want, cid) => net.create("guest", { room: page.ns, clock: w.clock, code, name, want, cid, store: null });
  const pG1 = w.hub.newPage({ level: "contributor", label: "G1" }), pG2 = w.hub.newPage({ level: "viewer", label: "G2" }), pG3 = w.hub.newPage({ level: "contributor", label: "G3", guest: true });
  const g1 = mkGuest(pG1, "민지", 1, "cg1aaaaaa"), g2 = mkGuest(pG2, "<b>서준</b>​", 2, "cg2bbbbbb");
  const g1Status = []; g1.on("status", s => g1Status.push(s.phase + "/" + s.why));
  await run(w, () => host.seats[1].name && host.seats[2].name, 8000);
  let g3 = mkGuest(pG3, "하윤", 1, "cg3cccccc");     // 늦게 와서 1번을 원함(이미 민지가 앉음)
  await run(w, () => false, 2500);
  check("대기실: 먼저 고른 손님이 1번 좌석(겹치면 먼저 온 사람)", host.seats[1].name === "민지", JSON.stringify(host.seats.map(s => s.name)));
  check("대기실: 이름의 서식 문자 제거·12자", host.seats[2].name === "<b>서준</b>", JSON.stringify(host.seats[2].name));
  check("대기실: 늦게 1번을 원한 손님은 좌석 없음", g3.mySeat === -1 && host.seats[3].name === "", "g3.mySeat=" + g3.mySeat);
  g3.chooseSeat(3);
  await run(w, () => g3.mySeat === 3, 5000);
  check("대기실: 3번으로 옮겨 앉음", g3.mySeat === 3 && host.seats[3].name === "하윤");
  check("손님 화면 좌석 목록(mine)", g1.mySeat === 1 && g2.mySeat === 2 && g1.seats[1].mine && !g1.seats[2].mine);

  // 공격자: 가짜 호스트(기여자 — st를 못 보냄), 가짜 손님(민지의 cid를 흉내)
  const pX1 = w.hub.newPage({ level: "contributor", label: "X1" }), pX2 = w.hub.newPage({ level: "contributor", label: "X2" });
  let x1 = null, x2 = null;
  pX1.ns.join(code.name).then(r => { x1 = r; }); pX2.ns.join(code.name).then(r => { x2 = r; });
  await run(w, () => x1 && x2, 1000);
  host.start();
  const bG1 = mkBot(g1, "G1"), bG2 = mkBot(g2, "G2"); bG1.clock = bG2.clock = w.clock;
  w.bots.push(mkBot(host, "H"), bG1, bG2);
  let bot3 = mkBot(g3, "G3"); w.bots.push(bot3);
  const fakeSeats = [0, 1, 2, 3].map(i => ({ k: "remote", n: "가짜", c: null, p: null, on: 1, pl: "open" }));
  x1.presence({ r: "h", v: 1, rc: code.name, ep: 99, ver: 999, ph: "game", nm: "가짜", cid: "cfake", bt: 1, eo: 1, seats: fakeSeats, acks: {}, rej: [] });
  x1.emit("st", { rc: code.name, ep: 99, ver: 999, h: "0", z: "b", n: 1, i: 0, d: "AAAA" }).catch(() => {});
  let x2n = 0;
  const forge = () => {   // 민지의 cid로 endTurn 요청 위조 + act emit
    x2n++;
    const pend = [{ s: 1000 + x2n, a: { type: "endTurn" } }];
    x2.presence({ r: "g", v: 1, rc: code.name, cid: "cg1aaaaaa", sn: "zz" + (x2n % 10), nm: "민지", want: 1, have: [0, 0], need: null, pend });
    x2.emit("act", { rc: code.name, cid: "cg1aaaaaa", sn: "zz" + (x2n % 10), pend }).catch(() => {});
  };

  // 진행: 라운드별 사건
  let phase = 0, g3Reloaded = null, spectator = null, events = [];
  let seat3AiSeen = false, seat3BackSeen = false, g2blip = false;
  const roundOf = () => host.state ? host.state.turn : 0;
  host.on("state", d => { if (d.cause === "seat") events.push("t" + roundOf() + " seat " + JSON.stringify(host.state.factions.map(F => F.kind[0]))); });
  const ok = await run(w, () => host.state && (host.state.turn > ROUNDS || host.state.phase === "over"), 3600 * 1000, now => {
    const t = roundOf();
    if (t >= 2 && x2n < 400 && Math.floor(now / 700) % 3 === 0) forge();
    if (t === 3 && !g2blip) { g2blip = true; pG2.setOnline(false); w.clock.set(() => pG2.setOnline(true), 5000); events.push("t3 손님2 5초 끊김"); }
    if (t === 5 && phase === 0) {   // 손님3 길게 끊김(탭 닫힘)
      phase = 1; pG3.close(); g3.leave(); w.bots.splice(w.bots.indexOf(bot3), 1); events.push("t5 손님3 탭 닫힘");
    }
    if (phase === 1 && host.state.factions[3].kind === "ai") { seat3AiSeen = true; }
    if (phase === 1 && seat3AiSeen && t >= 8) {       // 새로고침해서 돌아옴(새 peer, 같은 cid)
      phase = 2; const p = w.hub.newPage({ level: "contributor", label: "G3b", guest: true });
      g3Reloaded = mkGuest(p, "하윤", 3, "cg3cccccc"); bot3 = mkBot(g3Reloaded, "G3b"); w.bots.push(bot3); events.push("t" + t + " 손님3 새로고침 접속");
    }
    if (phase === 2 && host.state.factions[3].kind === "remote") seat3BackSeen = true;
    if (t === 10 && !spectator) { const p = w.hub.newPage({ level: "viewer", label: "S" }); spectator = mkGuest(p, "구경", -1, "cspect000"); events.push("t10 관전자 접속"); }
  });
  check("20라운드 진행(또는 판 끝)", ok, "round " + roundOf() + " phase " + (host.state && host.state.phase) + " 가상 " + Math.round(w.clock.now() / 1000) + "초");
  // 조용해질 때까지
  w.bots.length = 0;
  await run(w, () => false, 8000);
  const hh = hashOf(host), guests = { g1, g2, g3: g3Reloaded, spectator };
  for (const k in guests) { const g = guests[k]; check("상태 해시 일치: " + k, g && hashOf(g) === hh && g.ver === host.ver, g ? hashOf(g) + " / host " + hh + " ver " + g.ver + "/" + host.ver : "없음"); }
  check("뷰어 손님(G2)은 act emit 거절 → presence pend로만 진행", g2._debug().emitOk === false && w.bots.length === 0, "emitOk=" + g2._debug().emitOk);
  const dbg = host._debug();
  const g2peer = g2._debug().peer, g1peer = g1._debug().peer;
  check("뷰어 손님 행동이 실제로 적용됨", (dbg.appliedBy[g2peer] || 0) > 20, "G2 적용 " + (dbg.appliedBy[g2peer] || 0) + "건, G1 " + (dbg.appliedBy[g1peer] || 0) + "건");
  check("가짜 손님(cid 흉내) 행동 0건 적용", !dbg.appliedBy[pX2.peer], "위조 시도 " + x2n + "회");
  check("가짜 호스트(ep 99, 증명 안 됨)를 아무도 따르지 않음", [g1, g2, g3Reloaded, spectator].every(g => g._debug().hostPeer === pH.peer), "관전자 hostPeer=" + (spectator && spectator._debug().hostPeer === pH.peer ? "진짜" : "가짜"));
  check("끊긴 좌석 → AI(20초 뒤)", seat3AiSeen);
  check("새로고침 손님이 같은 좌석을 되찾음(remote)", seat3BackSeen && g3Reloaded.mySeat === 3);
  check("짧은 끊김(5초)은 AI로 안 바뀜", !hostStatesSeatAiFor(events, 2), events.join(" | "));
  const ls = w.hub.stats;
  check("emit 4 KiB·presence 4 KiB 제한 안 넘음", ls.sizeRejected === 0 && ls.maxEmitBytes <= 4096 && ls.maxPresenceBytes <= 4096, "최대 emit " + ls.maxEmitBytes + "B, presence " + ls.maxPresenceBytes + "B");
  check("초당 40회 예산 안(페이지당 최대)", ls.rateDrops === 0, "최대 " + ls.maxPerSec + "회/초, 예산 초과로 버림 " + ls.rateDrops);
  const pct = (a, q) => { const b = a.slice().sort((x, y) => x - y); return b.length ? Math.round(b[Math.min(b.length - 1, Math.floor(q * b.length))]) : 0; };
  const lat = { g1: [pct(bG1.lat, 0.5), pct(bG1.lat, 0.9), pct(bG1.lat, 1)], g2: [pct(bG2.lat, 0.5), pct(bG2.lat, 0.9), pct(bG2.lat, 1)], to: bG1.timeouts + bG2.timeouts, rej: bG1.rej + bG2.rej, sent: bG1.sent + bG2.sent };
  console.log("   손님 행동 왕복(가상 ms) 중앙/90%/최대 — act emit 가능:", lat.g1.join("/"), " presence만:", lat.g2.join("/"), " 시간 초과", lat.to);
  check("손님 행동 시간 초과(15초) 0건", lat.to === 0, "보낸 " + lat.sent + ", 거절 " + lat.rej);
  // 2026-12-07 새 행동 merchantGoto(상인 자동 걷기): 손님이 보낸 것이 호스트에 적용되고, 상인의 목적지(u.goal)까지 상태 해시로 동기화
  const mg = (bG1.okTypes.merchantGoto || 0) + (bG2.okTypes.merchantGoto || 0);
  const guestRoutes = host.state.routes.filter(r => r.f === 1 || r.f === 2).length;
  check("손님 merchantGoto(상인 자동 걷기) 적용 + 상태 동기화", mg > 0 && hashOf(g1) === hh && hashOf(g2) === hh, "G1·G2 merchantGoto " + mg + "건 받아들여짐, 손님 좌석 무역로 " + guestRoutes + "개");
  return { name: "1", w, host, dbg, ls, events, lat, rounds: roundOf(), virt: w.clock.now(), g: { g1, g2, g3: g3Reloaded, spectator }, g1Status };
}
function hostStatesSeatAiFor(events, seat) {
  return events.some(e => { const m = /seat (\[.*\])/.exec(e); if (!m) return false; return JSON.parse(m[1])[seat] === "a"; });
}

/* ===================================================================
 * 시나리오 2: 호스트가 emit 권한 없음(뷰어) → presence fb로 상태 방송, 8라운드
 * =================================================================== */
async function scenario2() {
  console.log("\n[2] 호스트 emit 거절 → presence 대체 경로, 8라운드");
  const w = mkWorld(SEED + 1, NET_CFG);
  const code = net.parseCode("하늘 52");
  const pH = w.hub.newPage({ level: "viewer", label: "H" });
  const host = net.create("host", { room: pH.ns, clock: w.clock, code, name: "학생호스트", seatPlan: ["host", "open", "ai", "ai"], aiDelay: 60, seed: 99, store: null });
  const pG = w.hub.newPage({ level: "viewer", label: "G" });
  const g = net.create("guest", { room: pG.ns, clock: w.clock, code, name: "손님", want: 1, cid: "cgfb00001", store: null });
  const hs = []; host.on("status", s => hs.push(s.why));
  await run(w, () => host.seats[1].name === "손님", 10000);
  host.start();
  w.bots.push(mkBot(host, "H"), mkBot(g, "G"));
  const ok = await run(w, () => host.state && (host.state.turn > 8 || host.state.phase === "over"), 3600 * 1000);
  w.bots.length = 0;
  await run(w, () => false, 15000);
  check("8라운드 진행", ok, "round " + host.state.turn + ", 가상 " + Math.round(w.clock.now() / 1000) + "초");
  check("호스트 status: emitOk=false, why=fallback", host.status.emitOk === false && hs.includes("fallback"), "why 기록 " + JSON.stringify(Array.from(new Set(hs))));
  check("손님 상태 해시 일치(presence 조각만으로)", hashOf(g) === hashOf(host) && g.ver === host.ver, hashOf(g) + " / " + hashOf(host));
  check("presence 4 KiB 안", w.hub.stats.sizeRejected === 0, "최대 presence " + w.hub.stats.maxPresenceBytes + "B");
  return { name: "2", w, host, ls: w.hub.stats, rounds: host.state.turn, virt: w.clock.now() };
}

/* ===================================================================
 * 시나리오 5(07 UX, C-34): 손님의 새 행동 — unitHold·researchGoal은 호스트가 받아들이고 해시 일치, endAt(교사 마무리)은 거절.
 *   손님 쪽 cleanAction이 endAt을 먼저 막으므로(badAction), 한 번은 손님 쪽 검사를 건너뛰고 보내서 호스트 쪽 검사도 본다.
 *   호스트는 자기 차례가 아니어도 endAt을 보낼 수 있다(NET_API·ENGINE_API 13.8).
 * =================================================================== */
async function sendW(w, ses, a) {   // 가상 시계를 돌리며 send 결과를 기다림(await만 하면 시계가 안 가서 멈춤)
  let r = null; ses.send(a).then(x => { r = x; }, e => { r = { ok: false, why: "throw " + e }; });
  await run(w, () => r !== null, 30000);
  return r || { ok: false, why: "noReply" };
}
async function scenario5() {
  console.log("\n[5] 손님 새 행동: unitHold·researchGoal 받아들임, endAt 거절 (30% 유실)");
  const w = mkWorld(SEED + 3, NET_CFG);
  const code = net.parseCode("솔잎 64");
  const pH = w.hub.newPage({ level: "editor", label: "H" });
  const host = net.create("host", { room: pH.ns, clock: w.clock, code, name: "선생님", seatPlan: ["host", "open", "ai", "ai"], aiDelay: 60, seed: 5151, store: null });
  const pG = w.hub.newPage({ level: "contributor", label: "G" });
  const g = net.create("guest", { room: pG.ns, clock: w.clock, code, name: "도윤", want: 1, cid: "cgux00001", store: null });
  await run(w, () => host.seats[1].name === "도윤", 10000);
  host.start();
  const bH = mkBot(host, "H"); w.bots.push(bH);
  const myTurn = () => host.state && host.state.cur === 1 && g.canAct() && g.state && E.hash(g.state) === E.hash(host.state);
  const ready = await run(w, () => myTurn(), 600 * 1000);
  w.bots.length = 0;
  check("[5] 손님 차례가 옴", ready, "turn " + (host.state && host.state.turn) + " cur " + (host.state && host.state.cur));
  const st0 = host.state;
  const unit = st0.units.find(u => u.f === 1 && u.t !== "merchant");
  const tt = E.techTree(st0, 1);
  const far = tt.filter(t => t.state === "locked").sort((a, b) => b.id - a.id).find(t => t.id <= 12) || tt.filter(t => t.state === "locked")[0];
  // unitHold
  const r1 = await sendW(w, g, { type: "unitHold", unit: unit.id, hold: true });
  await run(w, () => g.state && E.hash(g.state) === E.hash(host.state), 20000);
  const hu = host.state.units.find(u => u.id === unit.id), gu = g.state.units.find(u => u.id === unit.id);
  check("[5] 손님 unitHold 받아들여짐 + 호스트·손님 u.hold", r1.ok && hu && hu.hold === 1 && gu && gu.hold === 1 && hashOf(g) === hashOf(host), JSON.stringify(r1) + " unit " + unit.id + " host hold " + (hu && hu.hold) + " guest hold " + (gu && gu.hold));
  // researchGoal
  const r2 = await sendW(w, g, { type: "researchGoal", tech: far.id });
  await run(w, () => g.state && E.hash(g.state) === E.hash(host.state), 20000);
  const plan = host.state.factions[1].rplan || [];
  check("[5] 손님 researchGoal 받아들여짐 + 연구 예약 길 동기화", r2.ok && plan.length > 0 && plan[plan.length - 1] === far.id && JSON.stringify(g.state.factions[1].rplan) === JSON.stringify(plan) && hashOf(g) === hashOf(host),
    JSON.stringify(r2) + " 목표 " + far.id + " 길 " + JSON.stringify(plan) + " 연구 " + host.state.factions[1].research);
  // endAt: 손님 쪽 검사에서 거절
  const lim = host.state.limits.turns, verBefore = host.ver;
  const r3 = await sendW(w, g, { type: "endAt", turn: host.state.turn });
  check("[5] 손님 endAt → 손님 쪽에서 거절(badAction), 판 길이 그대로", !r3.ok && r3.why === "badAction" && !host.state.endAt && host.state.limits.turns === lim, JSON.stringify(r3) + " limits " + host.state.limits.turns + "/" + lim);
  // endAt: 손님 쪽 검사를 건너뛰고(조작된 손님) 보내도 호스트가 거절
  const Bn = K.require("net.base"), orig = Bn.cleanAction;
  let bypass = 1;
  Bn.cleanAction = function (a, seat) {
    if (bypass && a && a.type === "endAt") { bypass = 0; const b = JSON.parse(JSON.stringify(a)); b.f = seat; return b; }
    return orig.apply(this, arguments);
  };
  let r4;
  try { r4 = await sendW(w, g, { type: "endAt", turn: host.state.turn }); } finally { Bn.cleanAction = orig; }
  await run(w, () => g.state && E.hash(g.state) === E.hash(host.state), 20000);
  check("[5] 조작된 손님 endAt → 호스트 cleanAction이 거절, endAt 없음·해시 일치", r4 && !r4.ok && !host.state.endAt && host.state.limits.turns === lim && hashOf(g) === hashOf(host),
    JSON.stringify(r4) + " endAt " + JSON.stringify(host.state.endAt || null) + " ver " + verBefore + "→" + host.ver);
  // 호스트는 자기 차례가 아니어도 endAt 가능 → 손님에게 동기화 → 취소
  const r5 = await sendW(w, host, { type: "endAt", turn: host.state.turn + 1 });
  await run(w, () => g.state && E.hash(g.state) === E.hash(host.state), 20000);
  const ea = host.state.endAt;
  check("[5] 호스트 endAt(손님 차례 중) 적용 + 손님 동기화", r5.ok && ea && ea.by === 0 && host.state.limits.turns === host.state.turn + 1 && g.state.endAt && g.state.limits.turns === host.state.limits.turns && hashOf(g) === hashOf(host),
    JSON.stringify(r5) + " endAt " + JSON.stringify(ea || null) + " cur " + host.state.cur);
  const r6 = await sendW(w, host, { type: "endAt", turn: lim });
  // 손님 차례 이어서: 손님 endTurn → 다음 라운드까지 진행, 손님 hold 부대는 그대로(전쟁 없음)
  const r7 = await sendW(w, g, { type: "endTurn" });
  w.bots.push(bH, mkBot(g, "G"));
  const t0 = host.state.turn;
  await run(w, () => host.state.turn >= t0 + 2 || host.state.phase === "over", 600 * 1000);
  w.bots.length = 0;
  await run(w, () => false, 8000);
  check("[5] 마무리 취소 뒤 판 길이 복원 · 2라운드 더 진행 · 해시 일치", r6.ok && r7.ok && !host.state.endAt && host.state.limits.turns === lim && hashOf(g) === hashOf(host) && g.ver === host.ver,
    "limits " + host.state.limits.turns + "/" + lim + " turn " + host.state.turn + " " + hashOf(g) + " / " + hashOf(host));
  return { name: "5", w, host, rounds: host.state.turn, virt: w.clock.now() };
}

/* ===================================================================
 * 시나리오 3: 호스트 탭이 갑자기 닫힘 → 손님 hostLost → 둘이 동시에 이어 하기 → 하나만 남고 계속
 *   기본: 가온(기여자)·나래(뷰어) — 둘 다 st를 못 보내는(증명 안 된) 호스트 → ep 같으면 peer 작은 쪽이 남음
 *   변형 3b: emit 유실 50% + 나래가 편집자 기기(증명된 호스트) + 이어 하기를 안 누르는 손님 다온(뷰어, 3번 좌석)
 *            → 증명된 나래가 남아야 하고(peer 순서와 무관), 가온·다온 모두 나래 상태로 수렴
 * =================================================================== */
async function scenario3(v) {
  v = v || {};
  const tag = v.tag || "";
  const cfg = v.drop != null ? Object.assign({}, NET_CFG, { drop: v.drop }) : NET_CFG;
  console.log("\n[3" + tag + "] 호스트 끊김 → 손님 이어 하기(동시 2명)" + (v.drop != null ? ", 유실 " + Math.round(v.drop * 100) + "%" : "") + (v.bystander ? ", 지켜보는 손님 1" : ""));
  const pre = tag ? "[3" + tag + "] " : "";
  const w = mkWorld(SEED + (v.seedOff || 2), cfg);
  const code = net.parseCode("구름 88");
  const pH = w.hub.newPage({ level: "editor", label: "H" });
  const host = net.create("host", { room: pH.ns, clock: w.clock, code, name: "선생님", seatPlan: ["host", "open", "open", v.bystander ? "open" : "ai"], aiDelay: 60, seed: 777, store: null });
  const pA = w.hub.newPage({ level: v.aLevel || "contributor", label: "A" }), pB = w.hub.newPage({ level: v.bLevel || "viewer", label: "B" });
  const a = net.create("guest", { room: pA.ns, clock: w.clock, code, name: "가온", want: 1, cid: "cga000001", store: null });
  const b = net.create("guest", { room: pB.ns, clock: w.clock, code, name: "나래", want: 2, cid: "cgb000001", store: null });
  let c = null, pC = null;
  if (v.bystander) { pC = w.hub.newPage({ level: "viewer", label: "C" }); c = net.create("guest", { room: pC.ns, clock: w.clock, code, name: "다온", want: 3, cid: "cgc000001", store: null }); }
  await run(w, () => host.seats[1].name && host.seats[2].name && (!c || host.seats[3].name), 10000);
  host.start();
  w.bots.push(mkBot(host, "H"), mkBot(a, "A"), mkBot(b, "B"));
  if (c) w.bots.push(mkBot(c, "C"));
  await run(w, () => host.state.turn >= 4, 3600 * 1000);
  pH.close(); host.leave(); w.bots.shift();
  const t0 = w.clock.now();
  const gs = c ? [a, b, c] : [a, b];
  await run(w, () => gs.every(g => g.status.phase === "hostLost"), 60000);
  const lostAfter = w.clock.now() - t0;
  check(pre + "호스트가 사라지고 약 20초 뒤 " + (c ? "세" : "두") + " 손님 모두 hostLost", gs.every(g => g.status.phase === "hostLost") && lostAfter >= RT.hostLost && lostAfter < RT.hostLost + 3000, Math.round(lostAfter / 100) / 10 + "초, why=" + a.status.why);
  check(pre + "hostLost 동안 손님 canAct() = false", gs.every(g => !g.canAct()));
  const before = "가온 ver " + a.ver + "·나래 ver " + b.ver;
  await a.takeOver(); await b.takeOver();
  const rB = b.role, rA = a.role;
  await run(w, () => (a.role === "host") !== (b.role === "host"), 20000);
  const newHost = a.role === "host" ? a : b, other = newHost === a ? b : a;
  const others = c ? [other, c] : [other];
  if (v.expectHost) {
    const want = v.expectHost === "B" ? b : a;
    check(pre + "동시 이어 하기 → 증명된(편집자) 기기만 호스트로 남음", (a.role === "host") !== (b.role === "host") && newHost === want,
      "가온=" + a.role + ", 나래=" + b.role + " (누른 직후 " + rA + "/" + rB + ", peer 순서 " + (pA.peer < pB.peer ? "가온<나래" : "나래<가온") + ")");
  } else {
    const small = pA.peer < pB.peer ? a : b;
    check(pre + "동시 이어 하기 → 호스트는 하나만 남음(ep 같으면 peer 작은 쪽)", (a.role === "host") !== (b.role === "host") && newHost === small,
      "가온=" + a.role + ", 나래=" + b.role + " (누른 직후 " + rA + "/" + rB + ", " + before + ")");
  }
  const turnAt = newHost.state.turn;
  await run(w, () => newHost.state.turn >= turnAt + 4 || newHost.state.phase === "over", 3600 * 1000);
  w.bots.length = 0;
  await run(w, () => false, 15000);
  check(pre + "이어 한 뒤 4라운드 더 진행", newHost.state.turn >= turnAt + 4 || newHost.state.phase === "over", "라운드 " + turnAt + " → " + newHost.state.turn + ", ep " + newHost.ep + ", 가상 " + Math.round(w.clock.now() / 1000) + "초");
  const hh = hashOf(newHost);
  check(pre + "남은 손님 상태 해시 = 새 호스트", others.every(g => hashOf(g) === hh && g.ver === newHost.ver && g.ep === newHost.ep), others.map(g => hashOf(g) + "@" + g.ep + "." + g.ver).join(", ") + " / " + hh + "@" + newHost.ep + "." + newHost.ver);
  check(pre + "옛 호스트 좌석(0번) → AI", newHost.state.factions[0].kind === "ai");
  check(pre + "새 호스트 좌석은 사람(human), 남은 손님 좌석은 remote", newHost.state.factions[newHost.mySeat].kind === "human" && others.every(g => g.mySeat > 0 && newHost.state.factions[g.mySeat].kind === "remote"), "새 호스트 " + newHost.mySeat + ", 손님 " + others.map(g => g.mySeat).join("·"));
  if (c) {
    const ap = newHost._debug().appliedBy;
    check(pre + "이어 한 뒤 남은 손님들의 행동도 새 호스트에 적용됨", others.every(g => (ap[g._debug().peer] || 0) > 0), others.map(g => (ap[g._debug().peer] || 0) + "건").join("·") + ", 유실 " + w.hub.stats.dropped + "/" + (w.hub.stats.delivered + w.hub.stats.dropped));
  }
  return { name: "3" + tag, w, rounds: newHost.state.turn, virt: w.clock.now() };
}

/* ===================================================================
 * 시나리오 4: local / hotseat
 * =================================================================== */
async function scenario4() {
  console.log("\n[4] 혼자 하기·한 기기 번갈아");
  const w = mkWorld(SEED + 3, NET_CFG);
  // local
  const loc = net.create("local", { clock: w.clock, seed: 31, aiDelay: 30, store: null, name: "민지" });
  const ls = []; loc.on("state", d => ls.push(d));
  loc.start();
  w.bots.push(mkBot(loc, "L"));
  const okL = await run(w, () => loc.state.turn > 10 || loc.state.phase === "over", 3600 * 1000);
  w.bots.length = 0;
  check("local: 사람1+AI3 10라운드", okL && loc.mySeat === 0, "round " + loc.state.turn + ", AI 차례 " + ls.filter(d => d.cause === "ai").length + "번");
  // 같은 시드 → 같은 첫 상태
  const init = E.newGame({ seed: 31, mode: "standard", preset: "sabang", difficulty: "normal", seats: [{ faction: "hyeonmu", kind: "human", name: "민지" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "ai" }, { faction: "jujak", kind: "ai" }] });
  check("local: 같은 시드 새 판의 첫 상태 = 세션 첫 상태", E.hash(init) === E.hash(ls[0].state));

  // hotseat: 사람 2 + AI 2
  const hot = net.create("hotseat", { clock: w.clock, seed: 32, aiDelay: 30, store: null,
    seats: [{ faction: "hyeonmu", kind: "human", name: "가람" }, { faction: "cheongryong", kind: "ai" }, { faction: "baekho", kind: "human", name: "나무" }, { faction: "jujak", kind: "ai" }] });
  const ho = []; hot.on("handoff", d => ho.push(d));
  hot.start();
  check("hotseat: 시작하면 첫 사람에게 넘김 화면(hidden)", hot.hidden && ho.length === 1 && ho[0].seat === 0 && ho[0].name === "가람");
  const r0 = await hot.send({ type: "endTurn" });
  check("hotseat: 넘김 화면 중 send 거절(hidden)", !r0.ok && r0.why === "hidden");
  hot.ready();
  check("hotseat: ready() → 보이고 내 좌석 0", !hot.hidden && hot.mySeat === 0 && hot.viewSeat === 0 && hot.canAct());
  const hotBot = mkBot(hot, "HS"); w.bots.push(hotBot);
  let readies = 0, hiddenSends = 0;
  const okH = await run(w, () => hot.state.turn > 6 || hot.state.phase === "over", 3600 * 1000, () => {
    if (hot.hidden) { // 넘김 화면: 가려진 동안 상태 확인 후 ready
      if (hot.canAct()) hiddenSends++;
      readies++; hot.ready();
    }
  });
  w.bots.length = 0;
  const seatsSeq = ho.map(d => d.seat).join("");
  check("hotseat: 6라운드, 사람이 바뀔 때마다 넘김 화면", okH && ho.length >= 10 && /^(02)+0?$/.test(seatsSeq), "넘김 " + ho.length + "번 순서 " + seatsSeq.slice(0, 16) + "…");
  check("hotseat: 넘김 화면 중 canAct() = false", hiddenSends === 0);
  // 사람 1명 + AI 3 hotseat → 넘김 화면 없음
  const hot1 = net.create("hotseat", { clock: w.clock, seed: 33, aiDelay: 30, store: null });
  const ho1 = []; hot1.on("handoff", d => ho1.push(d)); hot1.start();
  check("hotseat 사람 1명: 넘김 화면 없음", !hot1.hidden && ho1.length === 0 && hot1.canAct());
  hot1.leave(); hot.leave(); loc.leave();
  // 저장
  const memStore = (() => { const m = {}; return { get: (k, d) => k in m ? JSON.parse(m[k]) : d, set: (k, v) => { m[k] = JSON.stringify(v); return true; }, m }; })();
  const sv = net.create("local", { clock: w.clock, seed: 34, aiDelay: 30, store: memStore });
  sv.start(); await sv.send({ type: "endTurn" });
  await run(w, () => sv.state.cur === 0 && sv.state.turn === 2, 20000);
  const saved = memStore.m["ngf1.save.solo"];
  const re = saved && E.load(saved);
  check("local: 턴 끝마다 ngf1.save.solo 저장, E.load로 다시 열림", re && re.ok && E.hash(re.state) === E.hash(sv.state), saved ? Math.round(saved.length / 1024) + "KB" : "없음");
  const sv2 = net.create("local", { clock: w.clock, resume: re, aiDelay: 30, store: null });
  check("local: resume으로 이어 하기", E.hash(sv2.state) === E.hash(sv.state));
  sv.leave(); sv2.leave();
  return { name: "4" };
}

/* ===================================================================
 * 코덱·크기 측정 + 코드
 * =================================================================== */
async function sizes() {
  console.log("\n[0] 상태 크기·코덱·방 코드");
  let st = E.newGame({ seed: 5 });
  const sz = [];
  for (let i = 0; i < 4 * 30 && st.phase !== "over"; i++) {
    st = E.ai.runTurn(st).state;
    if ((i + 1) % 40 === 0) {
      const pkg = { fmt: "ngf-net", v: 1, ep: 1, ver: i, s: st, rec: [], acks: {} };
      const enc = await codec.encode(pkg); const plain = await codec.encode(pkg, { plain: true });
      const back = await codec.decode(enc.z, enc.text);
      sz.push({ turn: st.turn, raw: enc.raw, deflB64: enc.text.length, plainB64: plain.text.length, parts: Math.ceil(enc.text.length / 3000), partsPlain: Math.ceil(plain.text.length / 3000), same: E.hash(back.s) === E.hash(st) });
    }
  }
  sz.forEach(s => console.log("   턴", s.turn, "원본", s.raw, "B, deflate+b64", s.deflB64, "자(", s.parts, "조각), 압축 없이", s.plainB64, "자(", s.partsPlain, "조각)"));
  check("코덱: deflate 왕복 후 해시 같음", sz.every(s => s.same));
  let bad = 0; try { await codec.decode("d", "AAAAAAAA"); } catch (e) { bad++; }
  try { await codec.decode("x", "AA"); } catch (e) { bad++; }
  check("코덱: 깨진 입력은 reject", bad === 2);
  const c = net.makeCode(), p = net.parseCode(c.code.replace(" ", ""));
  check("방 코드: makeCode ↔ parseCode, 이름 형식", p && p.name === c.name && /^ngf-\d{4}$/.test(c.name) && /^[a-z0-9][a-z0-9_.-]{0,47}$/.test(c.name), c.code + " → " + c.name);
  check("방 코드: 0/1 들어간 코드·모르는 낱말은 거절", !net.parseCode("바다 10") && !net.parseCode("우주 37") && !!net.parseCode(" 바다37 "));
  const B2 = K.require("net.base");
  check("행동 검사: 허용 안 된 종류·큰 값·이상한 키 거절, f 덮어씀",
    !B2.cleanAction({ type: "seat", seat: 1, kind: "ai" }, 0) && !B2.cleanAction({ type: "move", unit: "x".repeat(100) }, 0) && !B2.cleanAction({ type: "move", __proto__x: 1, ["constructor"]: 2 }, 0) &&
    B2.cleanAction({ type: "move", f: 3, unit: 5, to: 7 }, 1).f === 1 && !B2.cleanAction({ type: "settle", city: 1, quiz: { auto: true } }, 0).quiz.auto);
  return sz;
}

/* ---------- 시드 훑기(자식 프로세스) ---------- */
function sweep(n, repeat) {
  const { spawn } = require("child_process"), os = require("os"), crypto = require("crypto");
  const jobs = [];
  for (let k = 0; k < repeat; k++) for (let s = 1; s <= n; s++) jobs.push(s);
  const out = {}; let next = 0;
  const par = Math.max(1, Math.min(8, (os.cpus() || []).length || 2));
  function one(seed) {
    return new Promise(res => {
      const p = spawn(process.execPath, [__filename, "--seed", String(seed)], { stdio: ["ignore", "pipe", "pipe"] });
      let t = "";
      p.stdout.on("data", d => { t += d; }); p.stderr.on("data", d => { t += d; });
      p.on("close", code => {
        const norm = t.replace(/실제 \d+초/g, "");           // 실제 걸린 시간만 빼고 전부 같아야 함
        if (process.env.NET_SWEEP_DUMP) { try { fs.writeFileSync(path.join(process.env.NET_SWEEP_DUMP, "s" + seed + "_" + crypto.createHash("sha1").update(norm).digest("hex").slice(0, 10) + ".txt"), t); } catch (e) {} }
        const fails = t.split("\n").filter(l => /^\s+XX\s/.test(l)).map(l => l.trim().replace(/^XX\s+/, "").split("  — ")[0]);
        const m = /\((\d+)개, 실제/.exec(t);
        res({ code, fails, total: m ? +m[1] : 0, fp: crypto.createHash("sha1").update(norm).digest("hex").slice(0, 10) });
      });
    });
  }
  async function worker() { while (next < jobs.length) { const s = jobs[next++]; const r = await one(s); (out[s] = out[s] || []).push(r); } }
  return Promise.all(Array.from({ length: par }, worker)).then(() => {
    const rows = [];
    for (let s = 1; s <= n; s++) {
      const rs = out[s] || [];
      const pass = rs.length === repeat && rs.every(r => r.code === 0 && !r.fails.length);
      const same = rs.length > 0 && rs.every(r => r.fp === rs[0].fp);
      rows.push({ seed: s, pass, same, total: rs[0] ? rs[0].total : 0, fp: rs.map(r => r.fp), fails: Array.from(new Set([].concat.apply([], rs.map(r => r.fails)))) });
    }
    return { n, repeat, rows };
  });
}

/* ---------- 보고서 ---------- */
function report(all, sz, sw) {
  const L = [];
  const pass = results.filter(r => r.ok).length;
  L.push("# net_report — 온라인 방·핫시트 모의 시험 (A2-6)", "");
  L.push("실행: `node tests/net_sim.js --report" + (sw ? " --sweep " + sw.n + " --repeat " + sw.repeat : "") + "` (아래 검사 항목은 시드 " + SEED + ", " + new Date().toISOString().slice(0, 10) + ")", "");
  L.push("결과: **" + pass + " / " + results.length + " 통과**", "");
  L.push("## 모의 조건", "- 가짜 room: runtime contract 0.2.x 규칙 흉내 — 이름 방, emit·presence 각 4 KiB(넘으면 `invalid_argument`), topic 권한(`st`·`ping` 편집자, `act` interact), 페이지당 초당 40회 예산, onPeers 16ms 묶음, presence는 늦게(30~300ms)·중간 값 건너뜀.",
    "- emit 메시지: **유실 30%**, 중복 10%, 지연 20~400ms(순서 뒤섞임), `st` 조각 글자 손상 2%.",
    "- 가상 시계(타이머 값은 실제와 같음: 호스트 끊김 20초, 좌석 유예 20초 등), 압축은 실제 CompressionStream(deflate).",
    "- 사람 좌석은 AI 계획을 사람 행동으로 바꿔 보내는 봇(자동 퀴즈 → 정답 번호로, 오늘의 탐구는 생략).", "");
  L.push("## 검사 항목", "| | 항목 | 값 |", "|---|---|---|");
  results.forEach(r => L.push("| " + (r.ok ? "통과" : "**실패**") + " | " + r.name + " | " + String(r.detail).replace(/\|/g, "/").slice(0, 220) + " |"));
  L.push("");
  const s1 = all.find(x => x && x.name === "1");
  if (s1) {
    const ls = s1.ls;
    L.push("## 시나리오 1 수치(호스트+손님 3, " + s1.rounds + "라운드, 가상 " + Math.round(s1.virt / 1000) + "초)",
      "- emit " + ls.emits + "회, 받은 쪽 전달 " + ls.delivered + ", 버림 " + ls.dropped + ", 중복 " + ls.duped + ", 손상 " + ls.corrupted + ", 권한 거절 " + ls.permDenied + "(뷰어 손님 act·가짜 호스트 st)",
      "- presence 설정 " + ls.presenceSets + "회, 최대 크기 " + ls.maxPresenceBytes + "B, 최대 emit " + ls.maxEmitBytes + "B, 페이지당 최대 " + ls.maxPerSec + "회/초(예산 40)",
      "- 호스트 마지막 꾸러미: 원본 " + s1.dbg.raw + "B → " + s1.dbg.curBytes + "자, " + s1.dbg.curParts + "조각",
      "- 행동 적용(peer별): " + JSON.stringify(Object.values(s1.dbg.appliedBy)),
      "- 손님 행동 왕복 시간(보냄 → 처리된 상태 도착, 가상 ms) 중앙/90%/최대: act emit 되는 손님 " + s1.lat.g1.join("/") + ", presence pend만 쓰는 뷰어 손님 " + s1.lat.g2.join("/") + " (봇 거절 " + s1.lat.rej + "건은 AI 계획이 사람 좌석에서 안 맞는 행동 — 정상)",
      "- 사건: " + s1.events.join(" · "), "");
  }
  const s3 = all.find(x => x && x.name === "3"), s3b = all.find(x => x && x.name === "3b");
  if (s3 || s3b) L.push("## 시나리오 3 수치(이어 하기)", (s3 ? "- 3: 손님 2(기여자·뷰어), 유실 30%, 마지막 라운드 " + s3.rounds + ", 가상 " + Math.round(s3.virt / 1000) + "초" : ""),
    (s3b ? "- 3b: 손님 3(기여자·편집자·뷰어), 유실 50%, 마지막 라운드 " + s3b.rounds + ", 가상 " + Math.round(s3b.virt / 1000) + "초, emit 버림 " + s3b.w.hub.stats.dropped + " / 전달 " + s3b.w.hub.stats.delivered : ""), "");
  L.push("## 2026-12-07 수정: 호스트가 닫힌 뒤 이어 하기에서 판이 멈추던 문제",
    "증상: 시나리오 3이 시드에 따라(그리고 같은 시드에서도 실행마다) `이어 한 뒤 4라운드 더 진행 — 라운드 3 → 3`, `남은 손님 상태 해시 ≠ 새 호스트`로 실패.",
    "",
    "원인 1 (판이 멈춤, room.js): 두 손님이 동시에 [이어 하기]를 누르면 둘 다 ep 2의 호스트가 되고, 각자 자기 상태로 ver를 올린다(갈래 둘). " +
    "ep가 같으면 peer가 작은 쪽이 남고 다른 쪽은 `demote`로 손님이 되는데, 이때 `G.have = [내 ep, 내 ver]`를 **내가 호스트로 만든 갈래의 번호**로 두었다. " +
    "남은 호스트가 이어 하기 직전 한 판 뒤처져 있었으면(가온 ver 28, 나래 ver 29) 새 호스트의 상태 (2, 30~31)은 물러난 손님에게 '이미 가진 판'으로 보여 전부 버려진다. " +
    "물러난 손님은 자기 갈래 상태에서 자기 차례가 아니라고 보고, 새 호스트는 그 손님 차례를 기다려 **둘 다 영원히 멈춤**. (ep, ver)는 한 호스트 안에서만 순서를 뜻하는데 호스트가 바뀌어도 그대로 비교한 것이 뿌리.",
    "원인 2 (둘 다 호스트로 남음, room.js): 물러나는 조건이 `(상대 증명됨 || 나 증명 안 됨) && 상대 순위가 앞섬`이라, 증명된(편집자) 기기의 peer가 더 크면 증명 안 된 호스트는 안 물러나고 증명된 호스트도 안 물러나 갈래 두 개가 계속됨(3b에서 드러남). NET_API의 '증명된 호스트는 증명 안 된 호스트에게 절대 물러나지 않는다'와 맞지 않았음.",
    "원인 3 (실행마다 결과가 다름, net_sim.js): 시험이 가상 타이머 4개마다만 실제 이벤트 루프를 기다렸고, 압축을 기다리는 고리에 횟수 상한(2000회)이 있어 기기가 바쁘면 덜 끝난 채 넘어갔다. 실제 스레드에서 도는 CompressionStream이 언제 끝나느냐에 따라 손님이 상태를 받아들이는 가상 시각이 달라진 것(실시간·가상 시계 혼용). 그래서 '이어 하기 직전 누가 한 판 뒤처졌나'가 실행마다 바뀌어 원인 1이 들쭉날쭉 드러났다. vm 안 Math.random(호스트 cid·손님 sn)도 시드와 무관했다.",
    "",
    "수정 (room.js만, NET_API 인터페이스 그대로):",
    "- `followHost(peer)`: 손님이 따르는 호스트가 바뀌면(물러남·후보 교체) `have`를 [-1,-1]로 새로 시작하고 모으던 조각·풀던 꾸러미를 버림. 조각 버퍼 열쇠에 호스트 peer를 넣고, 풀기가 끝났을 때 그사이 호스트가 바뀌었으면 `accept`가 버림. 옛 호스트가 처리 확인한 요청은 새 상태가 오면 끝냄.",
    "- 호스트가 바뀐 직후 새 호스트 상태를 받기 전까지 `canAct()` = false, `send` = `notReady`(옛 갈래 상태를 보고 두지 않게).",
    "- `hostShouldYield`: 나는 증명 안 됨 → 상대가 증명됐거나 순위가 앞서면 물러남. 나는 증명됨/모름 → 상대가 증명됐고 순위가 앞설 때만.",
    "- `demote`: 조각 보내기 타이머·현재 꾸러미 정리. 압축이 끝났을 때 그사이 물러났거나 세대(ep)가 바뀌었으면 그 꾸러미는 버리고(물러난 손님이 st를 보내지 않게) 호스트면 새로 만듦.",
    "- `takeOver`: 옛 호스트 좌석은 이미 hostLost 20초 동안 안 보였으므로 유예를 다 쓴 것으로 보고 바로 AI(예전에는 20초 더 기다려 그 좌석 차례면 판이 20초 멈춤). 다른 손님 좌석은 보통 유예.",
    "- 시험: 타이머마다 이벤트 루프를 비우고 압축이 끝날 때까지 기다림(drain, 횟수 상한 없음·실제 30초 넘으면 실패), vm 안 Math.random을 시드 난수로. 3번 돌려 출력(실제 걸린 초 빼고)이 같은지 `--sweep`으로 확인(`NET_SWEEP_DUMP=폴더`면 출력 저장). 3b 변형 추가.",
    "- 고치기 전 room.js + 새 시험: 시드 19·28·30에서 시나리오 3이 매번 같은 모양(`3c8d6135@2.31`)으로 실패, 3b는 30개 시드 모두 실패(둘 다 호스트로 남음). 고친 뒤 아래 표.", "");
  if (sw) {
    const okAll = sw.rows.every(r => r.pass), detAll = sw.rows.every(r => r.same);
    L.push("## 시드 1~" + sw.n + " × " + sw.repeat + "회", "`node tests/net_sim.js --sweep " + sw.n + " --repeat " + sw.repeat + "` — 시드마다 전체 시험(시나리오 0~4, 3b 포함)을 자식 프로세스로 돌림. 지문 = 출력(실제 걸린 초 제외)의 sha1 앞 10자.", "",
      "결과: **" + sw.rows.filter(r => r.pass).length + " / " + sw.n + " 시드 통과(각 " + sw.repeat + "회 모두)**, 결정성 " + (detAll ? "**모든 시드에서 " + sw.repeat + "회 출력 같음**" : "**다른 출력 있음**"), "",
      "| 시드 | 결과 | 검사 수 | " + sw.repeat + "회 같음 | 지문 | 실패 항목 |", "|---|---|---|---|---|---|");
    sw.rows.forEach(r => L.push("| " + r.seed + " | " + (r.pass ? "통과" : "**실패**") + " | " + r.total + " | " + (r.same ? "같음" : "**다름**") + " | " + Array.from(new Set(r.fp)).join(" ") + " | " + (r.fails.join("; ").replace(/\|/g, "/") || "") + " |"));
    L.push("");
    void okAll;
  }
  const s2 = all.find(x => x && x.name === "2");
  if (s2) L.push("## 시나리오 2 수치(presence 대체 경로)", "- " + s2.rounds + "라운드, 가상 " + Math.round(s2.virt / 1000) + "초, presence 설정 " + s2.ls.presenceSets + "회, 최대 presence " + s2.ls.maxPresenceBytes + "B", "");
  if (sz) {
    L.push("## 상태 크기(AI 4좌석 자동 진행)", "| 라운드 | JSON | deflate+base64 | 조각(3000자) | 압축 없이 base64 | 조각 |", "|---|---|---|---|---|---|");
    sz.forEach(s => L.push("| " + s.turn + " | " + s.raw + "B | " + s.deflB64 + "자 | " + s.parts + " | " + s.plainB64 + "자 | " + s.partsPlain + " |"));
    L.push("");
  }
  L.push("## 이 시험이 보증하지 못하는 것(실제 아티팩트에서 확인)",
    "- 실제 room의 권한 동작: 학생(Viewer/Contributor)이 `act` emit 시 `not_permitted`가 오는지, 선언 `{room:{topics:{act:\"interact\"}}}` 뒤 Contributor emit이 되는지.",
    "- 실제 메시지 지연·presence 전파 속도(특히 presence 대체 경로의 체감 속도, 30Hz 묶음).",
    "- `join(name)`이 `not_permitted`일 때 공용 방(rc 걸러 쓰기)으로 넘어가는 길.",
    "- 크롬북에서 CompressionStream('deflate') 지원(없으면 base64만 — 조각 수 약 3~4배).", "");
  fs.writeFileSync(path.join(__dirname, "net_report.md"), L.join("\n"));
  console.log("\n보고서: tests/net_report.md");
}

(async () => {
  const t0 = Date.now();
  const all = [];
  const sz = await sizes();
  all.push(await scenario4());
  all.push(await scenario1());
  all.push(await scenario5());
  if (!QUICK) {
    all.push(await scenario2()); all.push(await scenario3());
    all.push(await scenario3({ tag: "b", drop: 0.5, bLevel: "editor", bystander: true, expectHost: "B", seedOff: 5 }));
  }
  const bad = results.filter(r => !r.ok).length;
  console.log("\n" + (bad ? "실패 " + bad + "개" : "모두 통과") + " (" + results.length + "개, 실제 " + Math.round((Date.now() - t0) / 1000) + "초)");
  let sw = null, swBad = 0;
  if (args.includes("--sweep")) {
    const n = +arg("sweep", 30), rp = +arg("repeat", 3);
    console.log("\n[시드 훑기] 1~" + n + " × " + rp + "회 …");
    sw = await sweep(n, rp);
    sw.rows.forEach(r => console.log("  " + (r.pass && r.same ? "ok  " : "XX  ") + "시드 " + r.seed + " " + (r.pass ? "통과" : "실패") + " " + (r.same ? "같음" : "다름") + " " + Array.from(new Set(r.fp)).join(",") + (r.fails.length ? " — " + r.fails.join("; ") : "")));
    swBad = sw.rows.filter(r => !r.pass || !r.same).length;
    console.log("시드 훑기: " + (sw.n - swBad) + " / " + sw.n + " 시드 통과·결정적");
  }
  if (args.includes("--report")) report(all, sz, sw);
  process.exitCode = bad || swBad ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 2; });
