/* net/room.js — 온라인 방(room capability) 호스트·손님 세션 (01_plan 앱2 4.19, C3 권한 메모, NET_API.md)
 *
 * 모듈
 *   net.codec : 상태 ↔ 문자열 조각(JSON → deflate(가능하면) → base64 → 조각)
 *   net.lossy : room 감싸기 — 메시지 버림·중복·지연(순서 섞임) 모의. ?netdrop=30 주소 스위치
 *   net.room  : create("host"|"guest", opts) → 세션
 *   net       : 정면 묶음(onlineAvailable, create, makeCode, parseCode …)
 *
 * room 제약(runtime contract 0.2.x): emit data ≤ 4 KiB, presence(합친 객체) ≤ 4 KiB, emit+presence 합쳐 초당 약 40회,
 *   topic 기본 편집자 전용(act만 "interact"로 열어 둘 것), Viewer는 emit 불가(not_permitted), presence는 누구나.
 *   메시지는 유실·중복·순서 바뀜 가능, 아무것도 저장되지 않음. 받은 것은 모두 믿지 않음.
 *
 * 프로토콜(v1)
 *   topic "st"  (호스트) {rc, ep, ver, h, z, n, i, d}  — 상태 꾸러미 조각. 꾸러미 = {fmt:"ngf-net", ep, ver, s:상태, rec:[{ver,ev}], acks}
 *   topic "act" (손님)   {rc, cid, sn, pend:[{s, a}]} — presence pend와 같은 내용(빠른 길)
 *   topic "ping"(호스트) {rc, ep} — 처음 emit 권한 확인용
 *   presence 호스트 {r:"h", v, rc, ep, ver, h, n, z, ph, nm, cid, bt, eo, seats:[{k,n,c,p,on,pl}], acks:{cid:[sn,s,ver]}, rej:[[cid,s,why]], cfg, fb?}
 *   presence 손님   {r:"g", v, rc, cid, sn, nm, want, have:[ep,ver], need:{ep,ver,miss}|null, pend:[{s,a}]}
 *   - 손님은 msg.peer === 따르는 호스트 peer 일 때만 조각을 받고, 다 모이면 E.hash(s) === h 일 때만 받아들임.
 *   - (ep, ver)가 지금보다 클 때만 받아들임 → 늦게 온·중복 조각은 버려짐.
 *   - 호스트는 손님 행동을 그 peer가 앉은 좌석의 f로 덮어써서 E.apply. (cid, sn)별 처리 번호로 중복 무시.
 *   - 호스트가 emit 권한이 없으면 presence fb에 조각을 돌려 가며 실음.
 */
K.define("net.codec", function (K) {
  "use strict";
  var busy = 0;
  var MAX_OUT = 2 * 1024 * 1024;   // 풀었을 때 상한(압축 폭탄 방지)

  function hasCS() { return typeof CompressionStream === "function" && typeof DecompressionStream === "function"; }
  function enc() { return new TextEncoder(); }
  function dec() { return new TextDecoder(); }

  function concat(parts, n) {
    var out = new Uint8Array(n), o = 0;
    for (var i = 0; i < parts.length; i++) { out.set(parts[i], o); o += parts[i].length; }
    return out;
  }
  function pipe(bytes, ts, limit) {
    var w = ts.writable.getWriter(), r = ts.readable.getReader();
    var wp = w.write(bytes).then(function () { return w.close(); }).catch(function () {});
    var parts = [], n = 0;
    function step() {
      return r.read().then(function (x) {
        if (x.done) return wp.then(function () { return concat(parts, n); });
        n += x.value.length;
        if (limit && n > limit) { try { r.cancel(); } catch (e) {} throw new Error("tooBig"); }
        parts.push(x.value);
        return step();
      });
    }
    return step();
  }
  function toB64(bytes) {
    var s = "", CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  function fromB64(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // obj → Promise<{z, text}>  z: "d"(deflate+base64) | "b"(base64 of UTF-8)
  function encode(obj, opt) {
    busy++;
    var json = JSON.stringify(obj), bytes = enc().encode(json);
    var p;
    if (hasCS() && !(opt && opt.plain)) {
      p = pipe(bytes, new CompressionStream("deflate")).then(function (z) { return { z: "d", text: toB64(z), raw: bytes.length }; })
        .catch(function () { return { z: "b", text: toB64(bytes), raw: bytes.length }; });
    } else p = Promise.resolve({ z: "b", text: toB64(bytes), raw: bytes.length });
    return p.then(function (r) { busy--; return r; }, function (e) { busy--; throw e; });
  }
  // (z, text) → Promise<obj>  (실패하면 reject)
  function decode(z, text) {
    busy++;
    var p;
    try {
      if (typeof text !== "string" || text.length > MAX_OUT) throw new Error("bad");
      var bytes = fromB64(text);
      if (z === "d") {
        if (!hasCS()) throw new Error("noInflate");
        p = pipe(bytes, new DecompressionStream("deflate"), MAX_OUT);
      } else if (z === "b") p = Promise.resolve(bytes);
      else throw new Error("badZ");
    } catch (e) { p = Promise.reject(e); }
    return p.then(function (b) { busy--; return JSON.parse(dec().decode(b)); }, function (e) { busy--; throw e; });
  }
  function split(text, size) {
    var out = [];
    for (var i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
    if (!out.length) out.push("");
    return out;
  }
  return { encode: encode, decode: decode, split: split, hasCompression: hasCS, busy: function () { return busy; } };
});

/* ---------- 유실 모의 ---------- */
K.define("net.lossy", function (K) {
  "use strict";
  // opts: {drop:0.3, dup:0.1, delay:[min,max], seed, clock}
  function wrap(room, opts) {
    if (!room) return room;
    opts = opts || {};
    var C = K.require("net.base").clock(opts.clock);
    var seed = (opts.seed || 12345) >>> 0;
    function rnd() { seed = (seed + 0x6D2B79F5) >>> 0; var t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
    var drop = opts.drop || 0, dup = opts.dup || 0, dl = opts.delay || [0, 0];
    var stats = { seen: 0, dropped: 0, duped: 0 };
    function deliver(fn, msg) {
      stats.seen++;
      if (rnd() < drop) { stats.dropped++; return; }
      var n = rnd() < dup ? 2 : 1;
      if (n === 2) stats.duped++;
      for (var k = 0; k < n; k++) {
        var d = dl[0] + rnd() * (dl[1] - dl[0]);
        if (d <= 0) fn(msg); else C.set(function () { fn(msg); }, d);
      }
    }
    function wrapRoom(r) {
      var w = Object.create(null);
      Object.keys(r).concat(["emit", "on", "presence", "peers", "onPeers", "connected", "onConnection", "leave", "name"]).forEach(function (k) {
        if (k in r && typeof r[k] === "function") w[k] = function () { return r[k].apply(r, arguments); };
      });
      if ("name" in r) w.name = r.name;
      w.on = function (topic, fn, onErr) { return r.on(topic, function (m) { if (m && m.sameTab) return fn(m); deliver(fn, m); }, onErr); };
      if (typeof r.join === "function") w.join = function (name) { return r.join(name).then(wrapRoom); };
      w.__lossy = stats;
      return w;
    }
    return wrapRoom(room);
  }
  return { wrap: wrap };
});

/* ---------- 온라인 세션 ---------- */
K.define("net.room", function (K) {
  "use strict";
  var B = K.require("net.base"), Z = K.require("net.codec");

  var V = 1;
  var T = {                 // ms
    minGap: 300,            // 상태 방송 최소 간격
    hostTick: 100, guestTick: 250,
    pump: 45,               // st 조각 emit 간격(초당 약 22)
    beat: 5000,             // 호스트 살아 있음 표시(presence bt)
    hostLost: 20000,        // 손님: 호스트가 이만큼 안 보이면 hostLost
    hostWait: 3000,         // 손님: 호스트가 peers에서 사라지고 이만큼 지나면 hostWaiting 띠
    seatGrace: 20000,       // 호스트: 손님이 끊긴 뒤 AI로 바꿀 때까지
    fullRe: 800,            // 뒤처진 손님에게 전체 다시 보내기 최소 간격
    chunkRe: 450,           // 같은 조각 다시 보내기 최소 간격
    needDelay: 450,         // 손님: 첫 조각 받고 이만큼 지나도 못 모으면 need
    fbRotate: 220,          // emit 못 하는 호스트: presence 조각 바꾸는 간격
    sendTimeout: 15000,
    actRe: 1200,            // 손님: 미처리 요청 다시 emit 간격
    codeCheck: 1500,        // 호스트: 같은 코드 방에 다른 호스트가 있는지 보는 시간
    notFound: 8000,         // 손님: 이만큼 호스트가 안 보이면 notFound 띠
    presenceGap: 80
  };
  var CHUNK = 3000;         // emit 조각(base64 글자) — 머리 포함 4 KiB 안
  var FB_PIECE = 900, FB_PIECES = 2;  // presence 조각: 900자 문자열 2개(문자열 하나 1 KiB 이하 유지)
  var MAX_PARTS = 400;
  var PEND_MAX = 10, PEND_BYTES = 2400;
  var REC_KEEP = 4, REC_EV = 60;

  function cmpVer(a, b) { return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]; }
  function isInt(v, lo, hi) { return typeof v === "number" && v === Math.floor(v) && v >= lo && v <= hi; }
  function isId(s, n) { return typeof s === "string" && s.length > 0 && s.length <= (n || 16) && /^[a-z0-9]+$/.test(s); }
  function randId(n) { var s = ""; while (s.length < n) s += Math.floor(Math.random() * 36).toString(36); return s; }

  function myCid(opts) {
    if (opts.cid) return opts.cid;
    var S = B.store(opts), c = null;
    try { c = S && S.get("ngf1.net.cid", null); } catch (e) {}
    if (!isId(c, 12)) { c = "c" + randId(9); try { if (S) S.set("ngf1.net.cid", c); } catch (e) {} }
    return c;
  }

  function create(role, opts) {
    opts = opts || {};
    if (role !== "host" && role !== "guest") throw new Error("net.room: role은 host 또는 guest예요");
    var NET = K.require("net");
    var E = B.engine(opts), C = B.clock(opts.clock), bus = B.emitter();
    var FO = B.factionOrder(E);
    var code = opts.code || (role === "host" ? NET.makeCode() : null);
    if (!code || !code.name) throw new Error("net.room: 방 코드가 필요해요");
    var autoCode = role === "host" && !opts.code;
    var cid = myCid(opts), sn = randId(6);
    var aiDelay = opts.aiDelay == null ? 700 : opts.aiDelay;

    var ses = {
      mode: role, role: role, state: null, ver: 0, ep: 0, seats: [], mySeat: -1, viewSeat: -1, hidden: false,
      status: { phase: "connecting", role: role, conn: false, code: code.code, codeName: code.name, emitOk: null, hostOk: role === "host", peers: 0, why: null, msg: "", cfg: null }
    };
    var base = null, room = null, lobbyMode = false, closed = false, myPeer = null;
    var unsubs = [], tickTimer = null, connectedAt = 0;
    var presLast = {}, presTimer = null, presDirty = false, presSentAt = 0;

    /* ===== 공통 ===== */
    function setStatus(p) {
      var s = Object.assign({}, ses.status, p);
      s.role = ses.role;
      if (s.why !== undefined) s.msg = s.why ? (NET.TEXT[s.why] || "") : "";
      var changed = Object.keys(s).some(function (k) { return s[k] !== ses.status[k]; });
      ses.status = s;
      if (changed) bus.emit("status", s);
    }
    function err(codeStr, msg) { bus.emit("error", { code: codeStr, msg: msg || NET.TEXT[codeStr] || codeStr }); }

    // presence: 매번 내 전체 객체를 보내고, 없어진 키는 null로 지움(합쳐진 결과가 4 KiB 넘지 않게)
    function presenceNow() {
      presTimer = null;
      if (!room || closed) return;
      var obj = ses.role === "host" ? hostPresence() : guestPresence();
      var patch = {}, k;
      for (k in presLast) if (!(k in obj)) patch[k] = null;
      for (k in obj) patch[k] = obj[k];
      presLast = obj; presDirty = false; presSentAt = C.now();
      var p;
      try { p = room.presence(patch); } catch (e) { p = Promise.reject(e); }
      Promise.resolve(p).catch(function (e) {
        var c = e && e.code;
        if (c === "invalid_argument") {
          // 너무 큼: fb·pend를 줄여 다시
          if (ses.role === "host" && H.fbOn) { H.fbBroken = true; setStatus({ why: "needEditor" }); err("needEditor"); }
          if (ses.role === "guest" && G.outbox.length > 1) G.pendCap = Math.max(1, Math.floor(G.pendCap / 2));
          presLast = {};
        } else if (c === "not_granted" || c === "revoked" || c === "capability_disabled" || c === "capability_removed") {
          terminal(c);
        }
      });
    }
    function presence() {
      presDirty = true;
      if (presTimer || !room) return;
      var wait = Math.max(0, presSentAt + T.presenceGap - C.now());
      presTimer = C.set(presenceNow, wait);
    }
    function terminal(c) {
      if (closed) return;
      setStatus({ phase: "error", conn: false, why: c === "not_granted" ? "noRoom" : "joinFailed" });
      err(c === "not_granted" ? "noRoom" : "joinFailed");
    }

    function onErr(e) {
      var c = e && e.code;
      if (c === "upstream_error" || c === "not_permitted" || c === "limit_reached") {
        // 이름 방을 잃음 → 다시 들어가기
        if (!closed && room && !lobbyMode) { teardown(false); C.set(function () { if (!closed) connect(); }, 1500); setStatus({ conn: false, why: "reconnecting" }); }
      } else if (c) terminal(c);
    }

    function teardown(leaveRoom) {
      unsubs.forEach(function (u) { try { u(); } catch (e) {} });
      unsubs = [];
      if (leaveRoom && room && room.leave && !lobbyMode) { try { room.leave(); } catch (e) {} }
      room = null; presLast = {};
    }

    function connect() {
      var gr = opts.room ? Promise.resolve(opts.room) : NET.getRoom();
      return gr.then(function (b) {
        if (closed) return;
        if (!b) { setStatus({ phase: "error", why: "noRoom" }); err("noRoom"); return; }
        var sim = opts.sim || NET.simFromQuery();
        if (sim) b = K.require("net.lossy").wrap(b, Object.assign({ clock: opts.clock }, sim));
        base = b;
        var jp;
        try { jp = typeof b.join === "function" ? b.join(code.name) : Promise.reject({ code: "not_permitted" }); } catch (e) { jp = Promise.reject(e); }
        return jp.then(function (r) { lobbyMode = false; return r; }, function (e) {
          var c = e && e.code;
          if (c === "not_permitted") { lobbyMode = true; return b; }     // 이름 방이 안 되면 공용 방 + rc 걸러 쓰기
          throw e;
        }).then(function (r) {
          if (closed) { if (r && r.leave && r !== b) r.leave(); return; }
          room = r;
          unsubs.push(room.on("st", onSt, onErr));
          unsubs.push(room.on("act", onAct, onErr));
          unsubs.push(room.on("ping", onPing, onErr));
          unsubs.push(room.onPeers(onPeers, onErr));
          if (typeof room.onConnection === "function") unsubs.push(room.onConnection(function (c) { setStatus({ conn: !!c, why: c ? (ses.status.why === "reconnecting" ? null : ses.status.why) : ses.status.why }); }, onErr));
          connectedAt = C.now();
          if (ses.role === "host") hostConnected(); else guestConnected();
          presence();
          if (!tickTimer) tickTimer = C.set(tick, ses.role === "host" ? T.hostTick : T.guestTick);
        });
      }).catch(function (e) {
        if (closed) return;
        setStatus({ phase: "error", why: "joinFailed" });
        err("joinFailed", e && e.message);
      });
    }

    function tick() {
      tickTimer = null;
      if (closed) return;
      try { if (ses.role === "host") hostTick(); else guestTick(); }
      catch (e) { if (typeof console !== "undefined") console.error("[net tick]", e); }
      if (!closed) tickTimer = C.set(tick, ses.role === "host" ? T.hostTick : T.guestTick);
    }

    function validPeer(p) { return p && p.kind !== "agent" && typeof p.peer === "string" && p.presence && typeof p.presence === "object"; }
    function peerList() { try { return (room && room.peers()) || []; } catch (e) { return []; } }
    function findMe(peers) { for (var i = 0; i < peers.length; i++) if (peers[i].sameTab) return peers[i].peer; return myPeer; }

    function hostPresenceOk(pr) {
      return pr && pr.r === "h" && pr.v === V && pr.rc === code.name && isInt(pr.ep, 0, 1e6) && isInt(pr.ver, 0, 1e9) && Array.isArray(pr.seats) && pr.seats.length >= 2 && pr.seats.length <= 4;
    }
    // 관리자 전용 topic(st·ping)을 보낸 peer = 플랫폼이 보낸 권한을 확인해 준 peer(편집자). presence만으로는 증명 안 됨.
    var PROVEN = Object.create(null);
    function rankBetter(a, b) {
      var pa = PROVEN[a.peer] ? 1 : 0, pb = PROVEN[b.peer] ? 1 : 0;
      if (pa !== pb) return pa > pb;
      return betterHost(a, b);
    }
    function onPing(msg) {
      if (!msg || msg.sameTab || msg.kind === "agent" || !msg.data || msg.data.rc !== code.name) return;
      if (!PROVEN[msg.peer]) { PROVEN[msg.peer] = 1; if (room) onPeers({ peers: peerList() }); }
    }
    function betterHost(a, b) {   // a가 b보다 우선이면 true (ep 큰 쪽, 같으면 peer 작은 쪽)
      if (a.presence.ep !== b.presence.ep) return a.presence.ep > b.presence.ep;
      return a.peer < b.peer;
    }

    /* ===================== 호스트 ===================== */
    var H = {
      plan: null, seatsInt: [], guests: Object.create(null), acks: Object.create(null), rej: [], rec: [],
      cur: null, sendQ: [], pumpTimer: null, bcTimer: null, lastBc: -1e9, encoding: false, needAgain: false,
      emitOk: null, fbOn: false, fbBroken: false, fbIdx: 0, fbAt: 0, fb: null, beat: 0, beatAt: 0,
      aiTimer: null, aiPaused: false, started: false, appliedBy: Object.create(null), turnAt: 0, turnKey: "", cfg: null, codeTries: 0, checkUntil: 0
    };

    function initHost(resumeSt, meta) {
      var plan = opts.seatPlan || ["host", "open", "open", "open"];
      var nSeats = resumeSt ? resumeSt.factions.length : plan.length;
      H.cfg = { gameMode: opts.gameMode || "standard", preset: opts.preset || "sabang", difficulty: opts.difficulty || "normal" };
      if (opts.lessonGoal) H.cfg.lessonGoal = opts.lessonGoal;   // 07 UX G3 수업 초점 목표
      if (opts.noLimit) H.cfg.noLimit = true;                     // 큰 판 "끝까지"(턴 제한 없음)
      H.seatsInt = [];
      for (var i = 0; i < nSeats; i++) {
        var pl = plan[i] || "ai", fac = (opts.seats && opts.seats[i] && opts.seats[i].faction) || FO[i];
        var s = { seat: i, faction: fac, plan: pl, cid: null, by: null, peer: null, name: "", online: false, goneAt: 0, everOwned: false, diff: opts.seats && opts.seats[i] && opts.seats[i].diff };
        if (pl === "host") { s.cid = cid; s.name = B.cleanName(opts.name, "선생님"); s.online = true; s.everOwned = true; }
        H.seatsInt.push(s);
      }
      if (resumeSt) {
        resumeSt.factions.forEach(function (F, i) {
          var s = H.seatsInt[i]; s.faction = F.id;
          var m = meta && meta.seats && meta.seats[i];
          if (m && m.plan === "host") { s.plan = "host"; s.cid = cid; s.name = B.cleanName(opts.name || F.name, "선생님"); s.online = true; }
          else if (m && isId(m.cid, 12)) { s.plan = "open"; s.cid = m.cid; s.by = typeof m.by === "string" ? m.by : null; s.name = B.cleanName(m.name || F.name); s.everOwned = true; s.goneAt = C.now(); }
          else s.plan = F.kind === "ai" ? (s.plan === "host" ? "ai" : s.plan) : s.plan;
        });
        if (meta && meta.acks) for (var c in meta.acks) if (isId(c, 12)) H.acks[c] = meta.acks[c];
      }
      if (meta && isInt(meta.ep, 0, 1e6)) ses.ep = meta.ep;
    }

    function hostConnected() {
      myPeer = findMe(peerList());
      H.checkUntil = C.now() + (autoCode || H.codeTries > 0 ? T.codeCheck : 0);
      // emit 권한 확인
      var p;
      try { p = room.emit("ping", { rc: code.name, ep: ses.ep }); } catch (e) { p = Promise.reject(e); }
      Promise.resolve(p).then(function () { if (H.emitOk === null) { H.emitOk = true; setStatus({ emitOk: true }); } }, function (e) {
        if (e && e.code === "not_permitted") toFallback();
        else if (H.emitOk === null) { H.emitOk = true; setStatus({ emitOk: true }); }
      });
      setStatus({ phase: H.started ? (ses.state && ses.state.phase === "over" ? "over" : "game") : "lobby", conn: room.connected ? !!room.connected() : true });
      refreshSeatsOut();
    }
    function toFallback() {
      if (H.emitOk === false) return;
      H.emitOk = false; H.fbOn = true; H.sendQ = [];
      setStatus({ emitOk: false, why: H.fbBroken ? "needEditor" : "fallback" });
      if (H.cur) presence();
    }

    function seatOut(s) {
      var kind;
      if (!H.started) kind = s.plan === "host" ? "human" : (s.plan === "ai" ? "ai" : (s.cid ? "remote" : "open"));
      else {
        var F = ses.state.factions[s.seat];
        kind = F.kind === "ai" ? "ai" : (s.plan === "host" ? "human" : "remote");
      }
      return { seat: s.seat, faction: s.faction, kind: kind, plan: s.plan, name: s.name || "", mine: s.plan === "host" && s.cid === cid,
               host: s.plan === "host", online: s.plan === "host" ? true : !!(s.peer && s.online), lost: !!(s.cid && !s.online && s.plan !== "host") };
    }
    function refreshSeatsOut() {
      ses.seats = H.seatsInt.map(seatOut);
      var hs = H.seatsInt.filter(function (s) { return s.plan === "host" && s.cid === cid; })[0];
      ses.mySeat = hs ? hs.seat : -1;
      ses.viewSeat = ses.mySeat;
      bus.emit("seats", ses.seats);
      presence();
    }

    function hostPresence() {
      var o = { r: "h", v: V, rc: code.name, ep: ses.ep, ver: ses.ver, ph: !H.started ? "lobby" : (ses.state.phase === "over" ? "over" : "game"),
                nm: B.cleanName(opts.name, "선생님"), cid: cid, bt: H.beat, eo: H.emitOk === false ? 0 : 1, cfg: H.cfg,
                seats: H.seatsInt.map(function (s) {
                  var so = seatOut(s);
                  return { k: so.kind, n: so.name, c: s.cid || null, p: s.peer || null, on: so.online ? 1 : 0, pl: s.plan };
                }) };
      if (closed) o.ph = "closed";
      if (H.cur) { o.h = H.cur.h; o.n = H.cur.parts.length; o.z = H.cur.z; }
      // acks: 지금 좌석 주인 + 최근 것 최대 10
      var a = {}, n = 0;
      H.seatsInt.forEach(function (s) { if (s.cid && H.acks[s.cid]) { a[s.cid] = H.acks[s.cid]; n++; } });
      Object.keys(H.acks).forEach(function (c) { if (!a[c] && n < 10) { a[c] = H.acks[c]; n++; } });
      o.acks = a;
      o.rej = H.rej.slice(-6);
      if (H.fbOn && H.fb) o.fb = H.fb;
      return o;
    }

    function guestPresenceOk(pr) {
      return pr && pr.r === "g" && pr.v === V && pr.rc === code.name && isId(pr.cid, 12) && isId(pr.sn, 8);
    }

    function hostOnPeers(ch) {
      var peers = ch.peers || [];
      myPeer = findMe(peers) || myPeer;
      var now = C.now(), present = Object.create(null), dirty = false;
      setStatus({ peers: peers.length });
      for (var i = 0; i < peers.length; i++) {
        var p = peers[i];
        if (!validPeer(p) || p.peer === myPeer) continue;
        var pr = p.presence;
        // 다른 호스트(코드 겹침·이어 하기 경쟁)
        if (hostPresenceOk(pr) && pr.ph !== "closed") {
          if (now < H.checkUntil && !H.started && autoCode) { H.collide = true; continue; }
          if (H.started && hostShouldYield(p)) { demote(p); return; }
          continue;
        }
        if (!guestPresenceOk(pr)) continue;
        present[p.peer] = 1;
        var g = H.guests[p.peer];
        if (!g) { g = H.guests[p.peer] = { peer: p.peer, first: now, by: p.by || null, guest: !!p.guest }; dirty = true; }
        g.cid = pr.cid; g.sn = pr.sn; g.name = B.cleanName(pr.nm, "손님");
        g.want = isInt(pr.want, -1, 3) ? pr.want : -1;
        g.have = Array.isArray(pr.have) && isInt(pr.have[0], 0, 1e6) && isInt(pr.have[1], 0, 1e9) ? [pr.have[0], pr.have[1]] : [-1, -1];
        g.need = pr.need && isInt(pr.need.ep, 0, 1e6) && isInt(pr.need.ver, 0, 1e9) && Array.isArray(pr.need.miss) && pr.need.miss.length <= 64 ? pr.need : null;
        if (Array.isArray(pr.pend)) ingest(p.peer, { cid: pr.cid, sn: pr.sn, pend: pr.pend });
      }
      for (var pk in H.guests) if (!present[pk]) { delete H.guests[pk]; dirty = true; }
      if (assignSeats() || dirty) refreshSeatsOut();
    }

    // 좌석 묶기(대기실·판 중 재접속)
    function assignSeats() {
      var now = C.now(), changed = false;
      var gl = Object.keys(H.guests).map(function (k) { return H.guests[k]; }).sort(function (a, b) { return a.first - b.first || (a.peer < b.peer ? -1 : 1); });
      // 1) 자리 주인이 떠났는지
      H.seatsInt.forEach(function (s) {
        if (s.plan === "host" || !s.peer) return;
        if (!H.guests[s.peer] || H.guests[s.peer].cid !== s.cid) {
          s.peer = null; s.online = false; s.goneAt = now; changed = true;
          if (!H.started) { s.cid = null; s.by = null; s.name = ""; }   // 대기실에서는 바로 비움
        }
      });
      gl.forEach(function (g) {
        var cur = H.seatsInt.filter(function (s) { return s.peer === g.peer; })[0];
        if (cur) {
          if (cur.name !== g.name) { cur.name = g.name; changed = true; }
          // 대기실: 자리 옮기기 / 관전으로
          if (!H.started && g.want !== cur.seat) {
            var t = g.want >= 0 ? H.seatsInt[g.want] : null;
            if (g.want === -1 || (t && t.plan === "open" && !t.cid)) {
              cur.peer = null; cur.cid = null; cur.by = null; cur.name = ""; cur.online = false; changed = true; cur = null;
            } else return;
          } else return;
        }
        // 2) 같은 cid(+by)의 자리 되찾기
        var re = H.seatsInt.filter(function (s) { return s.plan !== "host" && s.cid === g.cid && !s.peer && (!s.by || s.by === g.by); })[0];
        if (!re && g.want >= 0) {
          var t2 = H.seatsInt[g.want];
          var fresh = t2 && !t2.cid && !t2.peer && (
            (!H.started && t2.plan === "open") ||
            (H.started && opts.lateJoin !== false && !t2.everOwned && t2.plan !== "host"));
          if (fresh) re = t2;
        }
        if (!re) return;
        // 같은 cid가 이미 다른 peer로 앉아 있으면(두 탭) 건너뜀
        if (H.seatsInt.some(function (s) { return s.peer && s.cid === g.cid && s.peer !== g.peer; })) return;
        re.peer = g.peer; re.cid = g.cid; re.by = g.by || re.by; re.name = g.name; re.online = true; re.goneAt = 0; re.everOwned = true; changed = true;
        if (re.plan === "ai") re.plan = "open";
        if (H.started && ses.state.factions[re.seat].kind === "ai") hostApplySeat(re.seat, "remote", re.name);
      });
      return changed;
    }

    function hostApplySeat(seat, kind, name) {
      if (!ses.state) return;
      var a = { type: "seat", seat: seat, kind: kind };
      if (name) a.name = name;
      var r = E.apply(ses.state, a);
      if (r.ok) hostChanged(r.state, r.events, "seat", { seat: seat });
    }

    function ingest(peer, data) {
      if (!H.started || !ses.state || ses.state.phase === "over") return;
      var g = H.guests[peer];
      if (!g || g.cid !== data.cid || g.sn !== data.sn) return;       // presence가 먼저 와야 함
      var seat = H.seatsInt.filter(function (s) { return s.peer === peer && s.cid === data.cid; })[0];
      if (!seat) return;
      var list = Array.isArray(data.pend) ? data.pend.slice(0, PEND_MAX) : [];
      list = list.filter(function (e) { return e && isInt(e.s, 1, 1e9); }).sort(function (a, b) { return a.s - b.s; });
      if (!list.length) return;
      var ack = H.acks[data.cid];
      if (!ack || ack[0] !== data.sn) { ack = H.acks[data.cid] = [data.sn, list[0].s - 1, ses.ver]; }
      var did = false;
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (e.s <= ack[1]) continue;
        // pend는 늘 '아직 처리 안 된 요청'의 앞부분이라 번호가 비면 손님이 포기(시간 초과)한 것 → 건너뜀
        ack[1] = e.s; did = true;
        var a = B.cleanAction(e.a, seat.seat);
        var why = null;
        if (!a) why = "badAction";
        else if (ses.state.phase === "over") why = "gameOver";
        else {
          var r = E.apply(ses.state, a);
          if (r.ok) { H.appliedBy[peer] = (H.appliedBy[peer] || 0) + 1; hostChanged(r.state, r.events, "remote", { seat: seat.seat }); }
          else why = r.why || "rejected";
        }
        ack[2] = ses.ver;
        if (why) { H.rej.push([data.cid, e.s, String(why).slice(0, 24)]); if (H.rej.length > 12) H.rej.splice(0, H.rej.length - 12); }
      }
      if (did) presence();
    }

    function onAct(msg) {
      if (ses.role !== "host" || !msg || msg.sameTab || msg.kind === "agent") return;
      var d = msg.data;
      if (!d || d.rc !== code.name || !isId(d.cid, 12) || !isId(d.sn, 8) || !Array.isArray(d.pend)) return;
      ingest(msg.peer, d);
    }

    function hostChanged(nst, events, cause, extra) {
      ses.state = nst; ses.ver++;
      H.rec.push({ ver: ses.ver, ev: (events || []).slice(-REC_EV) });
      if (H.rec.length > REC_KEEP) H.rec.splice(0, H.rec.length - REC_KEEP);
      var d = { state: nst, events: events || [], cause: cause, ver: ses.ver };
      if (extra) for (var k in extra) d[k] = extra[k];
      if (cause === "seat" || cause === "start") refreshSeatsOut();
      bus.emit("state", d);
      setStatus({ phase: nst.phase === "over" ? "over" : "game" });
      scheduleBroadcast();
      scheduleAI();
      if (B.lastEndTurn(events) || cause === "ai" || cause === "start") hostSave();
    }

    function hostSave() {
      var key = opts.saveKey !== undefined ? opts.saveKey : B.SAVE_KEYS.host;
      if (!key) return;
      var meta = { mode: "host", code: code, ep: ses.ep, acks: H.acks,
                   seats: H.seatsInt.map(function (s) { return { plan: s.plan, cid: s.plan === "host" ? null : s.cid, by: s.by, name: s.name }; }) };
      var ok = B.save(E, ses.state, key, meta, opts);
      bus.emit("saved", { key: key, ok: ok });
    }

    /* --- 방송 --- */
    function scheduleBroadcast() {
      if (H.bcTimer || closed) return;
      if (H.encoding) { H.needAgain = true; return; }
      var wait = Math.max(0, H.lastBc + T.minGap - C.now());
      H.bcTimer = C.set(doBroadcast, wait);
    }
    function doBroadcast() {
      H.bcTimer = null;
      if (closed || !ses.state) return;
      var ver = ses.ver, ep = ses.ep, st = ses.state;
      var pkg = { fmt: "ngf-net", v: V, ep: ep, ver: ver, s: st, rec: H.rec.slice(), acks: H.acks };
      var h = E.hash(st);
      H.encoding = true; H.lastBc = C.now();
      Z.encode(pkg).then(function (r) {
        H.encoding = false;
        if (closed) return;
        if (ses.role !== "host") { H.needAgain = false; return; }          // 그사이 물러남 → 버림
        // 그사이 세대가 바뀌었으면(물러났다가 다시 이어 하기) 이 꾸러미는 버리고 새로 만듦
        if (ep === ses.ep && (!H.cur || cmpVer([ep, ver], [H.cur.ep, H.cur.ver]) > 0)) {
          H.cur = { ep: ep, ver: ver, h: h, z: r.z, text: r.text, parts: Z.split(r.text, CHUNK), sent: [], sentAt: C.now(), lastFull: C.now(), raw: r.raw };
          H.fbIdx = 0;
          if (H.emitOk !== false) queueAll(); else fbStep(true);
          presence();
        }
        if (H.needAgain || ses.ver !== ver || ses.ep !== ep) { H.needAgain = false; scheduleBroadcast(); }
      }, function () { H.encoding = false; H.needAgain = false; if (!closed && ses.role === "host") scheduleBroadcast(); });
    }
    function queueAll() {
      H.sendQ = [];
      for (var i = 0; i < H.cur.parts.length; i++) H.sendQ.push(i);
      H.cur.lastFull = C.now();
      pump();
    }
    function queueParts(list) {
      list.forEach(function (i) { if (H.sendQ.indexOf(i) < 0) H.sendQ.push(i); });
      pump();
    }
    function pump() {
      if (H.pumpTimer || closed || ses.role !== "host") return;
      if (!H.sendQ.length || !H.cur || H.emitOk === false) return;
      var i = H.sendQ.shift(), c = H.cur;
      if (i < c.parts.length) {
        c.sent[i] = C.now();
        var p;
        try { p = room.emit("st", { rc: code.name, ep: c.ep, ver: c.ver, h: c.h, z: c.z, n: c.parts.length, i: i, d: c.parts[i] }); }
        catch (e) { p = Promise.reject(e); }
        Promise.resolve(p).catch(function (e) { if (e && e.code === "not_permitted") toFallback(); });
      }
      H.pumpTimer = C.set(function () { H.pumpTimer = null; pump(); }, T.pump);
    }
    // emit 못 하는 호스트: presence fb에 조각(900자 × 2) 하나씩 돌려 싣기
    function fbStep(force) {
      if (!H.cur || H.fbBroken) return;
      var now = C.now();
      if (!force && now - H.fbAt < T.fbRotate) return;
      var lag = laggingGuests();
      if (!lag.length && !force) { if (H.fb) { H.fb = null; presence(); } return; }
      var size = FB_PIECE * FB_PIECES, n = Math.ceil(H.cur.text.length / size) || 1;
      // 뒤처진 손님들의 need가 있으면 그 조각들만 돌림
      var want = [];
      lag.forEach(function (g) {
        if (g.need && g.need.ep === H.cur.ep && g.need.ver === H.cur.ver && g.need.fb) g.need.miss.forEach(function (i) { if (isInt(i, 0, n - 1) && want.indexOf(i) < 0) want.push(i); });
        else for (var j = 0; j < n; j++) if (want.indexOf(j) < 0) want.push(j);
      });
      if (!want.length) for (var j2 = 0; j2 < n; j2++) want.push(j2);
      want.sort(function (a, b) { return a - b; });
      var idx = want[H.fbIdx % want.length]; H.fbIdx++;
      var seg = H.cur.text.slice(idx * size, (idx + 1) * size);
      H.fb = { ep: H.cur.ep, ver: H.cur.ver, h: H.cur.h, z: H.cur.z, n: n, i: idx, d: Z.split(seg, FB_PIECE) };
      H.fbAt = now;
      presence();
    }
    function laggingGuests() {
      var out = [];
      if (!H.cur) return out;
      for (var k in H.guests) {
        var g = H.guests[k];
        if (cmpVer(g.have || [-1, -1], [H.cur.ep, H.cur.ver]) < 0) out.push(g);
      }
      return out;
    }

    /* --- AI·차례 --- */
    function scheduleAI() {
      if (closed || H.aiPaused || H.aiTimer || !H.started || !ses.state) return;
      var s = ses.state;
      if (s.phase === "over" || s.factions[s.cur].kind !== "ai") return;
      H.aiTimer = C.set(runAI, aiDelay);
    }
    function runAI() {
      H.aiTimer = null;
      if (closed || H.aiPaused || ses.role !== "host") return;
      var s = ses.state;
      if (!s || s.phase === "over" || s.factions[s.cur].kind !== "ai") return;
      var seat = s.cur, out;
      try { out = E.ai.runTurn(s); }
      catch (e) { err("aiError", String(e && e.message || e)); return; }
      hostChanged(out.state, out.events, "ai", { actions: out.actions, seat: seat });
    }

    function hostTick() {
      var now = C.now();
      if (!room) return;
      // 코드 겹침(자동 코드일 때만): 다른 코드로 다시
      if (H.collide && !H.started) {
        H.collide = false;
        if (H.codeTries < 4) {
          H.codeTries++;
          teardown(true);
          code = NET.makeCode();
          setStatus({ code: code.code, codeName: code.name, why: null });
          connect();
          return;
        }
        setStatus({ why: "codeBusy" });
      }
      // 살아 있음 표시
      if (now - H.beatAt >= T.beat) {
        H.beat = (H.beat + 1) % 1000; H.beatAt = now; presence();
        if (H.emitOk) { try { Promise.resolve(room.emit("ping", { rc: code.name, ep: ses.ep })).catch(function () {}); } catch (e) {} }
      }
      if (H.started && ses.state) {
        // 끊긴 좌석 → AI
        H.seatsInt.forEach(function (s) {
          if (s.plan === "host" || !s.cid || s.online) return;
          if (s.goneAt && now - s.goneAt >= T.seatGrace && ses.state.factions[s.seat].kind !== "ai" && ses.state.phase !== "over") hostApplySeat(s.seat, "ai");
        });
        // 차례 제한
        var st = ses.state, key = st.turn + ":" + st.cur;
        if (key !== H.turnKey) { H.turnKey = key; H.turnAt = now; }
        if (opts.turnLimitSec > 0 && st.phase !== "over" && st.factions[st.cur].kind === "remote" && now - H.turnAt > opts.turnLimitSec * 1000) {
          var f = st.cur;
          if (st.phase === "choice") { var r0 = E.apply(st, { type: "eventChoice", f: f, choice: 1 }); if (r0.ok) hostChanged(r0.state, r0.events, "timeout", { seat: f }); }
          var r1 = E.apply(ses.state, { type: "endTurn", f: f });
          if (r1.ok) hostChanged(r1.state, r1.events, "timeout", { seat: f });
          H.turnAt = now;
        }
        scheduleAI();
      }
      // 뒤처진 손님에게 다시 보내기
      if (H.cur) {
        if (H.emitOk === false) fbStep(false);
        else {
          var lag = laggingGuests(), full = false, parts = [];
          lag.forEach(function (g) {
            if (g.need && g.need.ep === H.cur.ep && g.need.ver === H.cur.ver && g.need.miss.length && !g.need.fb) {
              g.need.miss.forEach(function (i) { if (isInt(i, 0, H.cur.parts.length - 1) && now - (H.cur.sent[i] || 0) > T.chunkRe && parts.indexOf(i) < 0) parts.push(i); });
            } else if (now - H.cur.lastFull > T.fullRe && now - H.cur.sentAt > T.fullRe) full = true;
          });
          if (full) queueAll(); else if (parts.length) queueParts(parts);
        }
      }
      if (presDirty && !presTimer) presence();
    }

    // 다른 호스트에게 물러날까? (NET_API 6장 '호스트 믿기 규칙')
    //  - 나는 편집자로 증명됨(emitOk true)·아직 모름(null): 상대도 증명됐고 순위(ep 큰 쪽, 같으면 peer 작은 쪽)가 앞설 때만
    //  - 나는 증명 못 함(emitOk false, 학생 기기의 이어 하기): 상대가 증명됐거나 순위가 앞서면
    //    (예전에는 '증명됐고 순위도 앞설 때'만 물러나서, 증명된 쪽 peer가 크면 증명된 호스트는 안 물러나고 나도 안 물러나 둘 다 호스트로 남았음)
    function hostShouldYield(p) {
      var better = betterHost(p, { peer: myPeer, presence: { ep: ses.ep } });
      if (H.emitOk === false) return !!PROVEN[p.peer] || better;
      return !!PROVEN[p.peer] && better;
    }

    function demote(other) {
      // 더 높은 세대의 호스트가 있음 → 손님으로
      if (H.aiTimer) { C.clear(H.aiTimer); H.aiTimer = null; }
      if (H.bcTimer) { C.clear(H.bcTimer); H.bcTimer = null; }
      if (H.pumpTimer) { C.clear(H.pumpTimer); H.pumpTimer = null; }
      H.sendQ = []; H.fb = null; H.cur = null; H.needAgain = false;
      ses.role = "guest";
      var mine = H.seatsInt.filter(function (s) { return s.plan === "host" && s.cid === cid; })[0];
      G.want = mine ? mine.seat : -1;
      // 내가 호스트로 잠깐 만든 상태는 버릴 갈래. 판 번호(ep, ver)는 새 호스트 것과 겹칠 수 있으므로(같은 ep로 동시 이어 하기)
      // 내 번호를 들고 있으면 새 호스트의 상태를 '오래된 것'으로 버리게 됨 → followHost가 비교를 새로 시작.
      followHost(other.peer, true);
      G.hostSeenAt = C.now();
      setStatus({ role: "guest", hostOk: true, why: null });
      presence();
    }

    /* ===================== 손님 ===================== */
    var G = {
      hostPeer: null, hostPr: null, hostSeenAt: 0, hostGoneAt: 0, have: [-1, -1], bufs: Object.create(null), decoding: Object.create(null),
      want: isInt(opts.want, -1, 3) ? opts.want : -1, name: B.cleanName(opts.name, "손님"), aseq: 0, outbox: [], waits: Object.create(null),
      pendCap: PEND_MAX, emitOk: null, lastActEmit: 0, need: null, lastHostAcks: null, everHost: false, startAt: 0
    };

    // 따를 호스트를 정하거나 바꿈.
    // 동시 이어 하기에서는 같은 ep의 호스트가 둘 생겨 (ep, ver)가 같아도 내용이 다른 갈래가 생긴다.
    // 그래서 판 번호 비교(have)는 '지금 따르는 호스트 안에서만' 뜻이 있다 → 호스트가 바뀌면 처음부터 다시 받고,
    // 옛 호스트에게서 모으던 조각·풀던 꾸러미는 버린다(accept가 b.peer로 한 번 더 거름).
    function followHost(peer, force) {
      if (!force && G.hostPeer === peer) return;
      var had = G.hostPeer !== null;
      G.hostPeer = peer; G.hostPr = null; G.hostGoneAt = 0;
      if (had || force) {
        G.have = [-1, -1]; G.bufs = Object.create(null); G.decoding = Object.create(null); G.need = null; G.lastHostAcks = null;
        // 옛 호스트가 처리했다고 알린 요청은 새 상태가 오면 끝냄(옛 갈래의 ver를 기다리면 시간 초과까지 묶임)
        for (var s in G.waits) if (G.waits[s].acked) G.waits[s].needVer = 0;
      }
    }

    function guestConnected() {
      myPeer = findMe(peerList());
      G.startAt = C.now();
      setStatus({ phase: ses.state ? (ses.state.phase === "over" ? "over" : "game") : "lobby", conn: room.connected ? !!room.connected() : true, hostOk: false });
    }

    function guestPresence() {
      var o = { r: "g", v: V, rc: code.name, cid: cid, sn: sn, nm: G.name, want: G.want, have: G.have, need: G.need || null };
      var pend = [], bytes = 0;
      for (var i = 0; i < G.outbox.length && pend.length < G.pendCap; i++) {
        var e = G.outbox[i], len = JSON.stringify(e).length;
        if (bytes + len > PEND_BYTES) break;
        pend.push(e); bytes += len;
      }
      o.pend = pend;
      return o;
    }

    function guestOnPeers(ch) {
      var peers = ch.peers || [], now = C.now();
      myPeer = findMe(peers) || myPeer;
      setStatus({ peers: peers.length });
      var cands = [], curHost = null;
      for (var i = 0; i < peers.length; i++) {
        var p = peers[i];
        if (!validPeer(p) || p.peer === myPeer || !hostPresenceOk(p.presence)) continue;
        if (p.peer === G.hostPeer) curHost = p;
        else if (p.presence.ph !== "closed") cands.push(p);
      }
      // 지금 따르는 호스트가 살아 있으면 그대로. 없거나 오래 조용하면 가장 나은 후보로.
      var curAlive = curHost && curHost.presence.ph !== "closed" && (now - (curHost.updatedAt || now)) < T.hostLost;
      if (cands.length) {
        var best = cands[0];
        for (var j = 1; j < cands.length; j++) if (rankBetter(cands[j], best)) best = cands[j];
        // 지금 호스트가 살아 있으면, 증명 안 된 호스트를 따르다가 증명된 호스트가 보일 때만 바꿈
        var sw = !curAlive ? (!curHost || rankBetter(best, curHost) || !PROVEN[curHost.peer]) : (PROVEN[best.peer] && !PROVEN[curHost.peer]);
        if (sw) { followHost(best.peer); curHost = best; }
      }
      if (curHost) {
        G.everHost = true;
        if (curHost.presence !== G.hostPr) { G.hostPr = curHost.presence; G.hostSeenAt = now; readHost(curHost.presence); }
        G.hostGoneAt = 0;
        if (curHost.presence.ph === "closed") { setStatus({ hostOk: false, why: "hostClosed", phase: ses.state && ses.state.phase !== "over" ? "hostLost" : "closed" }); }
        else if (ses.status.why === "hostWaiting" || ses.status.why === "hostLost" || ses.status.why === "notFound" || ses.status.phase === "hostLost") {
          setStatus({ hostOk: true, why: null, phase: phaseFromHost(curHost.presence) });
        } else setStatus({ hostOk: true });
      } else if (G.hostPeer && !G.hostGoneAt) G.hostGoneAt = now;
    }
    function phaseFromHost(pr) { return pr.ph === "lobby" ? "lobby" : (ses.state && ses.state.phase === "over") || pr.ph === "over" ? "over" : (ses.state ? "game" : "lobby"); }

    function readHost(pr) {
      // 좌석
      ses.seats = pr.seats.map(function (s, i) {
        s = s || {};
        var kind = ["human", "remote", "ai", "open"].indexOf(s.k) >= 0 ? s.k : "ai";
        return { seat: i, faction: (ses.state && ses.state.factions[i] && ses.state.factions[i].id) || FO[i], kind: kind, plan: typeof s.pl === "string" ? s.pl.slice(0, 6) : "",
                 name: B.cleanName(s.n || ""), mine: s.p === myPeer && s.c === cid, host: s.pl === "host", online: !!s.on, lost: kind !== "ai" && !s.on,
                 _c: isId(s.c, 12) ? s.c : null };
      });
      var ms = -1;
      ses.seats.forEach(function (s) { if (s.mine) ms = s.seat; });
      if (ms !== ses.mySeat) { ses.mySeat = ms; ses.viewSeat = ms; }
      var out = ses.seats.map(function (s) { var o = Object.assign({}, s); delete o._c; return o; }), sig = JSON.stringify(out);
      if (sig !== G.seatSig) { G.seatSig = sig; bus.emit("seats", out); }
      if (pr.cfg && typeof pr.cfg === "object") setStatus({ cfg: { gameMode: String(pr.cfg.gameMode || "").slice(0, 10), preset: String(pr.cfg.preset || "").slice(0, 10), difficulty: String(pr.cfg.difficulty || "").slice(0, 8), lessonGoal: String(pr.cfg.lessonGoal || "").slice(0, 10) || null, noLimit: pr.cfg.noLimit === true } });
      if (pr.ph === "lobby" && !ses.state) setStatus({ phase: "lobby" });
      setStatus({ emitOk: pr.eo !== 0 });
      // 처리 확인
      if (pr.acks && typeof pr.acks === "object") { G.lastHostAcks = pr.acks; readAck(pr.acks[cid], pr.rej); }
      // presence로 온 상태 조각
      if (pr.fb && typeof pr.fb === "object") takeChunk(pr.fb, true);
    }

    function readAck(a, rej) {
      if (!Array.isArray(a) || a[0] !== sn || !isInt(a[1], 0, 1e9)) return;
      var upto = a[1], atVer = isInt(a[2], 0, 1e9) ? a[2] : 0;
      var rmap = {};
      if (Array.isArray(rej)) rej.forEach(function (r) { if (Array.isArray(r) && r[0] === cid && isInt(r[1], 0, 1e9)) rmap[r[1]] = String(r[2] || "rejected").slice(0, 24); });
      var before = G.outbox.length;
      G.outbox = G.outbox.filter(function (e) { return e.s > upto; });
      for (var s in G.waits) {
        var w = G.waits[s];
        if (+s > upto || w.acked) continue;
        w.acked = true;
        if (rmap[s]) { finish(+s, { ok: false, why: rmap[s] }); bus.emit("reject", { why: rmap[s], action: w.type }); }
        else { w.needVer = atVer; maybeFinish(); }
      }
      if (before !== G.outbox.length) presence();
    }
    function maybeFinish() {
      for (var s in G.waits) { var w = G.waits[s]; if (w.acked && !w.done && ses.ver >= w.needVer) finish(+s, { ok: true }); }
    }
    function finish(s, res) {
      var w = G.waits[s];
      if (!w || w.done) return;
      w.done = true; if (w.timer) C.clear(w.timer);
      delete G.waits[s];
      w.resolve(res);
    }

    function onSt(msg) {
      if (!msg || msg.sameTab || msg.kind === "agent") return;
      if (msg.data && msg.data.rc === code.name && !PROVEN[msg.peer]) { PROVEN[msg.peer] = 1; if (room) onPeers({ peers: peerList() }); }
      if (ses.role !== "guest") return;
      if (!G.hostPeer || msg.peer !== G.hostPeer) return;
      takeChunk(msg.data, false);
    }

    function takeChunk(d, fromFb) {
      if (!d || typeof d !== "object") return;
      if (!fromFb && d.rc !== code.name) return;
      if (!isInt(d.ep, 0, 1e6) || !isInt(d.ver, 0, 1e9) || !isInt(d.n, 1, MAX_PARTS) || !isInt(d.i, 0, d.n - 1) || typeof d.h !== "string" || d.h.length > 16 || (d.z !== "d" && d.z !== "b")) return;
      var data = fromFb ? (Array.isArray(d.d) && d.d.length <= FB_PIECES && d.d.every(function (x) { return typeof x === "string" && x.length <= FB_PIECE; }) ? d.d.join("") : null) : d.d;
      if (typeof data !== "string" || data.length > CHUNK || !/^[A-Za-z0-9+/=]*$/.test(data)) return;
      if (cmpVer([d.ep, d.ver], G.have) <= 0) return;
      var key = G.hostPeer + ":" + d.ep + ":" + d.ver + (fromFb ? "f" : "e");
      var b = G.bufs[key];
      if (!b) {
        b = G.bufs[key] = { ep: d.ep, ver: d.ver, h: d.h, z: d.z, n: d.n, parts: new Array(d.n), got: 0, first: C.now(), fb: fromFb, peer: G.hostPeer };
        // 오래된 버퍼 정리(최근 4개)
        var keys = Object.keys(G.bufs).sort(function (x, y) { return cmpVer([G.bufs[y].ep, G.bufs[y].ver], [G.bufs[x].ep, G.bufs[x].ver]); });
        keys.slice(4).forEach(function (k) { delete G.bufs[k]; });
      }
      if (b.n !== d.n || b.h !== d.h || b.z !== d.z) return;      // 머리가 다르면 무시
      if (b.parts[d.i] === undefined) { b.parts[d.i] = data; b.got++; }
      if (b.got === b.n && !G.decoding[key]) assemble(key, b);
    }

    function assemble(key, b) {
      var dec = G.decoding;
      dec[key] = true;
      var text = b.parts.join("");
      Z.decode(b.z, text).then(function (pkg) {
        delete dec[key];
        if (G.bufs[key] === b) delete G.bufs[key];
        accept(pkg, b);
      }, function () {
        delete dec[key];
        if (G.bufs[key] === b) delete G.bufs[key];         // 깨진 꾸러미: 버리고 다시 받기
      });
    }

    function stateOk(s) {
      return s && typeof s === "object" && s.fmt === "ngf-state" && Array.isArray(s.factions) && s.factions.length >= 2 && s.factions.length <= 4 &&
             Array.isArray(s.owner) && Array.isArray(s.units) && isInt(s.cur, 0, s.factions.length - 1) && typeof s.phase === "string";
    }

    function accept(pkg, b) {
      if (ses.role !== "guest" || b.peer !== G.hostPeer) return;      // 그사이 호스트가 바뀌었으면 옛 갈래 상태는 버림
      if (!pkg || pkg.fmt !== "ngf-net" || pkg.ep !== b.ep || pkg.ver !== b.ver || !stateOk(pkg.s)) return;
      if (cmpVer([b.ep, b.ver], G.have) <= 0) return;
      var h;
      try { h = E.hash(pkg.s); } catch (e) { return; }
      if (h !== b.h) return;
      var prev = G.have;
      G.have = [b.ep, b.ver];
      ses.state = pkg.s; ses.ep = b.ep; ses.ver = b.ver;
      // 오래된 버퍼 버리기
      Object.keys(G.bufs).forEach(function (k) { if (cmpVer([G.bufs[k].ep, G.bufs[k].ver], G.have) <= 0) delete G.bufs[k]; });
      G.need = null;
      // 이벤트 모으기
      var events = [], gap = prev[0] !== b.ep;
      if (Array.isArray(pkg.rec)) {
        var recs = pkg.rec.filter(function (r) { return r && isInt(r.ver, 0, 1e9) && Array.isArray(r.ev) && r.ver > (gap ? -1 : prev[1]) && r.ver <= b.ver; });
        if (!gap && prev[1] >= 0 && (!recs.length || recs[0].ver > prev[1] + 1)) gap = true;
        recs.forEach(function (r) { r.ev.forEach(function (e) { if (e && typeof e === "object") events.push(e); }); });
      }
      if (prev[1] < 0) gap = true;
      // 좌석의 세력 이름 갱신
      ses.seats.forEach(function (s) { if (pkg.s.factions[s.seat]) s.faction = pkg.s.factions[s.seat].id; });
      if (pkg.acks && typeof pkg.acks === "object") readAck(pkg.acks[cid], (G.hostPr && G.hostPr.rej) || null);
      bus.emit("state", { state: pkg.s, events: events, cause: "sync", ver: b.ver, gap: gap });
      setStatus({ phase: pkg.s.phase === "over" ? "over" : (ses.status.phase === "hostLost" ? "hostLost" : "game") });
      maybeFinish();
      presence();
    }

    function guestTick() {
      var now = C.now();
      if (!room) return;
      // 모자란 조각 요청
      var best = null;
      for (var k in G.bufs) { var b = G.bufs[k]; if (cmpVer([b.ep, b.ver], G.have) > 0 && (!best || cmpVer([b.ep, b.ver], [best.ep, best.ver]) > 0)) best = b; }
      var need = null;
      if (best && now - best.first > T.needDelay) {
        var miss = [];
        for (var i = 0; i < best.n && miss.length < 64; i++) if (best.parts[i] === undefined) miss.push(i);
        need = { ep: best.ep, ver: best.ver, miss: miss };
        if (best.fb) need.fb = 1;
      }
      if (JSON.stringify(need) !== JSON.stringify(G.need)) { G.need = need; presence(); }
      // 미처리 요청 다시 emit
      if (G.outbox.length && G.emitOk !== false && now - G.lastActEmit > T.actRe) emitAct();
      // 호스트 살핌
      var pl = peerList(), hp = null;
      for (var j = 0; j < pl.length; j++) if (pl[j].peer === G.hostPeer) hp = pl[j];
      var connected = room.connected ? !!room.connected() : true;
      if (!connected) { if (G.hostGoneAt) G.hostGoneAt += T.guestTick; }   // 내가 끊긴 동안은 세지 않음
      else if (G.hostPeer) {
        var gone = !hp, silent = hp && now - (hp.updatedAt || now) >= T.hostLost;
        if (gone && !G.hostGoneAt) G.hostGoneAt = now;
        var lostFor = gone ? now - G.hostGoneAt : 0;
        if ((gone && lostFor >= T.hostLost) || silent) {
          if (ses.status.phase !== "hostLost") setStatus({ phase: ses.state && ses.state.phase !== "over" ? "hostLost" : "closed", hostOk: false, why: "hostLost" });
        } else if (gone && lostFor >= T.hostWait) {
          if (ses.status.why !== "hostWaiting" && ses.status.phase !== "hostLost") setStatus({ hostOk: false, why: "hostWaiting" });
        }
      } else if (!G.everHost && now - G.startAt > T.notFound && ses.status.why !== "notFound") setStatus({ why: "notFound" });
      if (presDirty && !presTimer) presence();
    }

    function emitAct() {
      if (!room || !G.outbox.length) return;
      G.lastActEmit = C.now();
      var pend = guestPresence().pend;
      var p;
      try { p = room.emit("act", { rc: code.name, cid: cid, sn: sn, pend: pend }); } catch (e) { p = Promise.reject(e); }
      Promise.resolve(p).then(function () { if (G.emitOk === null) G.emitOk = true; }, function (e) {
        if (e && e.code === "not_permitted") { G.emitOk = false; setStatus({ actVia: "presence" }); }
      });
    }

    function guestSend(a) {
      if (!ses.state || ses.state.phase === "over") return Promise.resolve({ ok: false, why: ses.state ? "gameOver" : "notReady" });
      if (ses.mySeat < 0) return Promise.resolve({ ok: false, why: "spectator" });
      if (G.have[1] < 0) return Promise.resolve({ ok: false, why: "notReady" });   // 호스트가 바뀐 직후: 새 호스트 상태를 기다림
      var act = B.cleanAction(a, ses.mySeat);
      if (!act) return Promise.resolve({ ok: false, why: "badAction" });
      var s = ++G.aseq, entry = { s: s, a: act };
      G.outbox.push(entry);
      return new Promise(function (resolve) {
        var w = G.waits[s] = { resolve: resolve, type: act.type, acked: false, done: false, needVer: 0 };
        w.timer = C.set(function () {
          w.timer = null;
          G.outbox = G.outbox.filter(function (e) { return e.s !== s; });
          finish(s, { ok: false, why: "timeout" });
          presence();
        }, T.sendTimeout);
        presence();
        if (G.emitOk !== false) emitAct();
      });
    }

    /* ===== 이어 하기(호스트 끊김) ===== */
    function takeOver() {
      if (ses.role !== "guest" || !ses.state || ses.state.phase === "over") return Promise.resolve({ ok: false, why: "notReady" });
      var hpr = G.hostPr;
      ses.role = "host";
      ses.ep = (ses.ep || 0) + 1;
      H.started = true; H.cur = null; H.rec = []; H.guests = Object.create(null); H.emitOk = null; H.fbOn = false; H.fb = null;
      H.cfg = (hpr && hpr.cfg) || { gameMode: "standard", preset: "sabang", difficulty: "normal" };
      H.acks = Object.create(null);
      if (G.lastHostAcks) for (var c in G.lastHostAcks) if (isId(c, 12) && Array.isArray(G.lastHostAcks[c])) H.acks[c] = G.lastHostAcks[c].slice(0, 3);
      var mine = ses.mySeat, now = C.now();
      H.seatsInt = ses.state.factions.map(function (F, i) {
        var so = ses.seats[i] || {};
        // 옛 호스트 좌석은 이미 hostLost(20초) 동안 안 보였으므로 유예를 다 쓴 것으로 봄 → 첫 hostTick에 AI.
        // 다른 손님 좌석은 아직 연결돼 있을 수 있으니 보통 유예(seatGrace)를 줌.
        var goneAt = so.host ? now - T.seatGrace : now;
        var s = { seat: i, faction: F.id, plan: "open", cid: so._c || null, by: null, peer: null, name: so.name || "", online: false, goneAt: goneAt, everOwned: !!so._c, diff: F.diff };
        if (F.kind === "ai" && !so._c) s.plan = so.plan === "ai" ? "ai" : "open";
        if (i === mine) { s.plan = "host"; s.cid = cid; s.name = G.name; s.online = true; }
        return s;
      });
      G.hostPeer = null; G.hostPr = null;
      hostOnPeers({ peers: peerList() });
      if (mine >= 0 && ses.state.factions[mine].kind !== "human") hostApplySeat(mine, "human", G.name);
      // 다른 손님들을 다시 보도록
      var p;
      try { p = room.emit("ping", { rc: code.name, ep: ses.ep }); } catch (e) { p = Promise.reject(e); }
      Promise.resolve(p).then(function () { H.emitOk = true; setStatus({ emitOk: true }); }, function (e) { if (e && e.code === "not_permitted") toFallback(); else H.emitOk = true; });
      setStatus({ phase: ses.state.phase === "over" ? "over" : "game", hostOk: true, why: null });
      refreshSeatsOut();
      hostChanged(ses.state, [], "seat", {});
      if (tickTimer) { C.clear(tickTimer); tickTimer = null; }
      tickTimer = C.set(tick, T.hostTick);
      return Promise.resolve({ ok: true });
    }

    /* ===== room 콜백 분기 ===== */
    function onPeers(ch) {
      if (closed || !ch) return;
      if (ses.role === "host") hostOnPeers(ch); else guestOnPeers(ch);
    }

    /* ===== 세션 메서드 ===== */
    ses.on = bus.on;
    ses.start = function () {
      if (ses.role !== "host" || H.started || closed) return;
      var resumed = H.resumeSt;
      var st;
      if (resumed) st = resumed;
      else {
        var seats = H.seatsInt.map(function (s) {
          var o = { faction: s.faction, kind: s.plan === "host" ? "human" : (s.cid && s.peer ? "remote" : "ai") };
          if (s.name && o.kind !== "ai") o.name = s.name;
          if (s.diff) o.diff = s.diff;
          return o;
        });
        var seed = opts.seed != null ? opts.seed : (Math.floor(Math.random() * 1e9) + 1);
        st = E.newGame({ seed: H.cfg.seed != null ? H.cfg.seed : seed, mode: H.cfg.gameMode, preset: H.cfg.preset, difficulty: H.cfg.difficulty, lessonGoal: H.cfg.lessonGoal || undefined, noLimit: H.cfg.noLimit || undefined, seats: seats });
      }
      H.started = true;
      ses.ep = (ses.ep || 0) + 1; ses.ver = 0;
      setStatus({ phase: "game" });
      hostChanged(st, [], "start", {});
      // 이어 하기: 지금 연결 안 된 손님 좌석은 기다렸다가 AI로(시간 지나면 hostTick이 처리)
    };
    ses.canAct = function () {
      var s = ses.state;
      if (!s || s.phase === "over" || closed) return false;
      if (ses.role === "guest" && (ses.status.phase === "hostLost" || G.have[1] < 0)) return false;   // 새 호스트의 상태를 아직 못 받음
      return ses.mySeat >= 0 && s.cur === ses.mySeat && s.factions[s.cur].kind !== "ai";
    };
    ses.send = function (a) {
      if (closed) return Promise.resolve({ ok: false, why: "notReady" });
      if (ses.role === "guest") return guestSend(a);
      if (!H.started || !ses.state) return Promise.resolve({ ok: false, why: "notReady" });
      if (ses.mySeat < 0) return Promise.resolve({ ok: false, why: "spectator" });
      if (!a || typeof a !== "object") return Promise.resolve({ ok: false, why: "badAction" });
      var act = Object.assign({}, a); act.f = ses.mySeat;
      if (act.type === "seat") return Promise.resolve({ ok: false, why: "badAction" });
      var r = E.apply(ses.state, act);
      if (!r.ok) { bus.emit("reject", { why: r.why, action: act.type }); return Promise.resolve({ ok: false, why: r.why }); }
      hostChanged(r.state, r.events, "local", { seat: ses.mySeat });
      return Promise.resolve({ ok: true });
    };
    ses.ready = function () {};
    ses.pauseAI = function (on) {
      H.aiPaused = !!on;
      if (H.aiPaused && H.aiTimer) { C.clear(H.aiTimer); H.aiTimer = null; }
      if (!H.aiPaused) scheduleAI();
    };
    ses.chooseSeat = function (i) {
      if (ses.role !== "guest") return;
      G.want = isInt(i, -1, 3) ? i : -1;
      presence();
    };
    ses.setName = function (n) {
      if (ses.role === "guest") { G.name = B.cleanName(n, "손님"); presence(); }
      else { opts.name = B.cleanName(n, "선생님"); H.seatsInt.forEach(function (s) { if (s.plan === "host") s.name = opts.name; }); refreshSeatsOut(); }
    };
    ses.configure = function (cfg) {
      if (ses.role !== "host" || H.started || !cfg) return;
      ["gameMode", "preset", "difficulty", "seed"].forEach(function (k) { if (cfg[k] != null) H.cfg[k] = cfg[k]; });
      if (cfg.lessonGoal !== undefined) { if (cfg.lessonGoal) H.cfg.lessonGoal = String(cfg.lessonGoal); else delete H.cfg.lessonGoal; }   // 07 UX G3(null·"" = 없음)
      if (cfg.noLimit !== undefined) { if (cfg.noLimit) H.cfg.noLimit = true; else delete H.cfg.noLimit; }   // 큰 판 "끝까지"
      if (Array.isArray(cfg.seatPlan)) cfg.seatPlan.forEach(function (p, i) { if (H.seatsInt[i]) H.seatsInt[i].plan = p; });
      refreshSeatsOut();
    };
    ses.assignSeat = function (seat, kind) {
      if (ses.role !== "host") return Promise.resolve({ ok: false, why: "notHost" });
      var s = H.seatsInt[seat];
      if (!s) return Promise.resolve({ ok: false, why: "badSeat" });
      if (kind === "ai" || kind === "open") {
        if (s.plan === "host") return Promise.resolve({ ok: false, why: "badSeat" });
        s.plan = kind; s.cid = null; s.by = null; s.peer = null; s.name = ""; s.online = false; s.everOwned = kind === "ai";
        if (H.started && ses.state.factions[seat].kind !== "ai") hostApplySeat(seat, "ai");
      } else if (kind === "host") {
        H.seatsInt.forEach(function (o) { if (o.plan === "host") { o.plan = "open"; o.cid = null; o.name = ""; } });
        s.plan = "host"; s.cid = cid; s.peer = myPeer; s.name = B.cleanName(opts.name, "선생님"); s.online = true;
        if (H.started) hostApplySeat(seat, "human", s.name);
      } else return Promise.resolve({ ok: false, why: "badKind" });
      refreshSeatsOut();
      return Promise.resolve({ ok: true });
    };
    ses.takeOver = takeOver;
    ses.leave = function () {
      if (closed) return Promise.resolve();
      var wasHost = ses.role === "host";
      var finishLeave = function () {
        closed = true;
        [tickTimer, H.aiTimer, H.bcTimer, H.pumpTimer, presTimer].forEach(function (t) { if (t) C.clear(t); });
        for (var s in G.waits) finish(+s, { ok: false, why: "closed" });
        teardown(true);
        setStatus({ phase: "closed", conn: false });
      };
      if (wasHost && room) {
        // 손님들에게 "방을 닫았어요" 알리고 잠깐 뒤 나감
        closed = true;
        var o = hostPresence(); o.ph = "closed";
        try { Promise.resolve(room.presence(o)).catch(function () {}); } catch (e) {}
        return new Promise(function (res) { C.set(function () { closed = false; finishLeave(); res(); }, 400); });
      }
      finishLeave();
      return Promise.resolve();
    };
    // 시험·진단용
    ses._debug = function () {
      return { role: ses.role, ep: ses.ep, ver: ses.ver, cid: cid, sn: sn, peer: myPeer, hostPeer: G.hostPeer, have: G.have, emitOk: ses.role === "host" ? H.emitOk : G.emitOk,
               fb: H.fbOn, outbox: G.outbox.length, curParts: H.cur ? H.cur.parts.length : 0, curBytes: H.cur ? H.cur.text.length : 0, raw: H.cur ? H.cur.raw : 0,
               acks: H.acks, appliedBy: H.appliedBy, proven: Object.keys(PROVEN), seatsInt: H.seatsInt.map(function (s) { return { seat: s.seat, plan: s.plan, cid: s.cid, peer: s.peer, online: s.online }; }), lobbyMode: lobbyMode };
    };

    // 준비
    if (role === "host") {
      var rs = B.resumeState(E, opts.resume);
      H.resumeSt = rs;
      initHost(rs, opts.resume && opts.resume.net);
      refreshSeatsOut();
    }
    // 첫 연결은 다음 틱에(리스너를 먼저 달 수 있게)
    C.set(function () { if (!closed) connect(); }, 0);
    return ses;
  }

  return { create: create, T: T };
});

/* ---------- 정면 묶음 ---------- */
K.define("net", function (K) {
  "use strict";
  var WORDS = ["바다", "하늘", "구름", "나무", "새싹", "노을", "별빛", "바람", "들꽃", "시내", "언덕", "모래",
               "단비", "파도", "호수", "강물", "솔잎", "단풍", "눈꽃", "보리", "참새", "다리", "고개", "마을"];
  var DIG = "23456789";
  var TEXT = {
    connecting: "방에 연결하고 있어요.",
    noRoom: "이 화면에서는 온라인 방을 쓸 수 없어요.",
    joinFailed: "방에 들어가지 못했어요. 잠시 뒤 다시 해 주세요.",
    reconnecting: "연결이 잠깐 끊겼어요. 다시 잇고 있어요.",
    fallback: "이 기기는 편집 권한이 없어 상태를 느리게 보내요. 선생님 기기에서 방을 만들면 더 빨라요.",
    needEditor: "방은 선생님 기기(편집 권한)에서 만들어 주세요.",
    hostWaiting: "방을 만든 기기의 신호를 기다리고 있어요.",
    hostLost: "호스트 연결이 끊겼어요. 이 기기에서 이어 할 수 있어요.",
    hostClosed: "방을 만든 사람이 방을 닫았어요.",
    notFound: "그 코드의 방이 아직 보이지 않아요. 코드를 다시 확인해 주세요.",
    codeBusy: "같은 코드의 방이 이미 있어요. 다른 코드로 만들어 주세요.",
    actPresence: "요청을 조금 느린 길로 보내고 있어요.",
    aiError: "컴퓨터 차례를 계산하다 문제가 생겼어요."
  };

  var roomP = null;
  function getRoom() {
    if (roomP) return roomP;
    roomP = new Promise(function (resolve) {
      var done = false;
      function fin(r) { if (!done) { done = true; resolve(r || null); } }
      try {
        var c = typeof window !== "undefined" ? window.claude : null;
        if (!c || typeof c.use !== "function") return fin(null);
        Promise.resolve(c.use("room")).then(fin, function () { fin(null); });
        setTimeout(function () { fin(null); }, 11000);
      } catch (e) { fin(null); }
    });
    return roomP;
  }
  function onlineAvailable() { return getRoom().then(function (r) { return !!r; }); }

  function makeCode() {
    var w = Math.floor(Math.random() * WORDS.length);
    var d = DIG[Math.floor(Math.random() * 8)] + DIG[Math.floor(Math.random() * 8)];
    return { code: WORDS[w] + " " + d, name: "ngf-" + (w < 10 ? "0" : "") + w + d };
  }
  function parseCode(text) {
    if (typeof text !== "string") return null;
    var t = text.replace(/\s+/g, "");
    var m = /^(.{2})([2-9]{2})$/.exec(t);
    if (!m) return null;
    var w = WORDS.indexOf(m[1]);
    if (w < 0) return null;
    return { code: WORDS[w] + " " + m[2], name: "ngf-" + (w < 10 ? "0" : "") + w + m[2] };
  }
  function simFromQuery() {
    try {
      if (K.query && K.query.has("netdrop")) {
        var p = Math.max(0, Math.min(90, +K.query.get("netdrop") || 30)) / 100;
        return { drop: p, dup: 0.1, delay: [20, 400] };
      }
    } catch (e) {}
    return null;
  }

  function create(mode, opts) {
    if (mode === "local" || mode === "hotseat") return K.require("net.local").create(mode, opts);
    if (mode === "host" || mode === "guest") return K.require("net.room").create(mode, opts);
    throw new Error("net.create: 모르는 mode " + mode);
  }

  return {
    create: create, onlineAvailable: onlineAvailable, getRoom: getRoom, makeCode: makeCode, parseCode: parseCode,
    codeWords: function () { return WORDS.slice(); }, lossy: function (r, o) { return K.require("net.lossy").wrap(r, o); },
    simFromQuery: simFromQuery, TEXT: TEXT, SAVE_KEYS: K.require("net.base").SAVE_KEYS,
    _setRoom: function (r) { roomP = Promise.resolve(r); }    // 시험용
  };
});
