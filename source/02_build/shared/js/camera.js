/* camera.js — 지도 카메라 상태 + 손가락·마우스 조작 (01_plan.md C2, DESIGN.md 11장)
 * three 를 모른다(3D·2D 렌더러가 같이 씀).
 *
 *   var CAM = K.require("camera")
 *   var rig = CAM.createRig({bounds:{x0,x1,z0,z1}, onChange(view)})
 *     view = {x, z, zoom 0..1, tilt 25..65(도, 지평선 위 각), yaw -30..30(도)}
 *     rig.get() / rig.set(partialView, ms|null) → Promise    (ms null = 거리에 비례 500~800ms, 0 = 즉시)
 *     rig.panBy(dx, dz)  rig.zoomBy(dz)  rig.rotateBy(dyaw, dtilt)  rig.stop()
 *   CAM.attach(el, handlers) → detach()
 *     handlers: ground(px,py)→{x,z}|null, pan(dx,dz), zoomAt(factor, px, py), rotate(dyawDeg, dtiltDeg),
 *               tap(px,py), hover(px,py), key(e)
 *     한 손가락·왼쪽 끌기 = 이동, 휠·두 손가락 벌리기 = 확대, 두 손가락 돌리기·오른쪽 끌기 = 회전(가로)·기울기(세로).
 *     관성 없음.
 */
K.define("camera", function (K) {
  "use strict";
  var TILT_MIN = 25, TILT_MAX = 65, TILT_DEF = 50, YAW_MAX = 30;

  function ease(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function createRig(cfg) {
    var b = cfg.bounds;
    var v = { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, zoom: 0, tilt: TILT_DEF, yaw: 0 };
    var anim = null;
    function clampV(o) {
      o.x = K.clamp(o.x, b.x0, b.x1);
      o.z = K.clamp(o.z, b.z0, b.z1);
      o.zoom = K.clamp(o.zoom, 0, 1);
      o.tilt = K.clamp(o.tilt, TILT_MIN, TILT_MAX);
      o.yaw = K.clamp(o.yaw, -YAW_MAX, YAW_MAX);
      return o;
    }
    function changed() {
      if (cfg.onChange) cfg.onChange(v);
    }
    function stop() {
      if (anim) {
        cancelAnimationFrame(anim.raf);
        if (anim.res) anim.res();
        anim = null;
      }
    }
    var rig = {
      get: function () {
        return { x: v.x, z: v.z, zoom: v.zoom, tilt: v.tilt, yaw: v.yaw };
      },
      set: function (p, ms) {
        stop();
        var to = clampV({
          x: p.x === undefined ? v.x : p.x,
          z: p.z === undefined ? v.z : p.z,
          zoom: p.zoom === undefined ? v.zoom : p.zoom,
          tilt: p.tilt === undefined ? v.tilt : p.tilt,
          yaw: p.yaw === undefined ? v.yaw : p.yaw,
        });
        var from = rig.get();
        var dist = Math.hypot(to.x - from.x, to.z - from.z) + Math.abs(to.zoom - from.zoom) * 60;
        if (ms === null || ms === undefined) ms = K.clamp(500 + dist * 3, 500, 800);
        if (K.reducedMotion()) ms = 0;
        if (!ms) {
          v = to;
          changed();
          return Promise.resolve();
        }
        return new Promise(function (res) {
          var t0 = K.now();
          anim = { res: res, raf: 0 };
          function step() {
            var t = K.clamp((K.now() - t0) / ms, 0, 1);
            var e = ease(t);
            v = {
              x: K.lerp(from.x, to.x, e), z: K.lerp(from.z, to.z, e), zoom: K.lerp(from.zoom, to.zoom, e),
              tilt: K.lerp(from.tilt, to.tilt, e), yaw: K.lerp(from.yaw, to.yaw, e),
            };
            changed();
            if (t < 1) anim.raf = requestAnimationFrame(step);
            else {
              anim = null;
              res();
            }
          }
          anim.raf = requestAnimationFrame(step);
        });
      },
      panBy: function (dx, dz) {
        stop();
        v.x += dx;
        v.z += dz;
        clampV(v);
        changed();
      },
      zoomBy: function (dz) {
        stop();
        v.zoom += dz;
        clampV(v);
        changed();
      },
      rotateBy: function (dyaw, dtilt) {
        stop();
        v.yaw += dyaw || 0;
        v.tilt += dtilt || 0;
        clampV(v);
        changed();
      },
      stop: stop,
      limits: { TILT_MIN: TILT_MIN, TILT_MAX: TILT_MAX, YAW_MAX: YAW_MAX },
    };
    return rig;
  }

  function attach(el, h) {
    var pts = new Map();
    var start = null; // 탭 판정
    var mode = null; // "pan" | "rot" | "two"
    var last = null;
    var two = null;
    var TAP_PX = 8, TAP_MS = 600;

    function pos(e) {
      var r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function down(e) {
      if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 2) return;
      try {
        el.setPointerCapture(e.pointerId);
      } catch (x) {}
      var p = pos(e);
      pts.set(e.pointerId, p);
      if (pts.size === 1) {
        start = { x: p.x, y: p.y, t: K.now(), moved: false };
        mode = e.pointerType === "mouse" && (e.button === 2 || e.ctrlKey || e.shiftKey) ? "rot" : "pan";
        last = p;
      } else if (pts.size === 2) {
        start = null;
        mode = "two";
        two = twoState();
      }
      e.preventDefault();
    }
    function twoState() {
      var a = Array.from(pts.values());
      return {
        d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y),
        ang: Math.atan2(a[1].y - a[0].y, a[1].x - a[0].x),
        mx: (a[0].x + a[1].x) / 2,
        my: (a[0].y + a[1].y) / 2,
      };
    }
    function groundPan(p0, p1) {
      var g0 = h.ground(p0.x, p0.y), g1 = h.ground(p1.x, p1.y);
      if (g0 && g1) h.pan(g0.x - g1.x, g0.z - g1.z);
    }
    function move(e) {
      var p = pos(e);
      if (!pts.has(e.pointerId)) {
        if (e.pointerType === "mouse" && h.hover) h.hover(p.x, p.y);
        return;
      }
      pts.set(e.pointerId, p);
      if (start && Math.hypot(p.x - start.x, p.y - start.y) > TAP_PX) start.moved = true;
      if (mode === "pan" && pts.size === 1) {
        if (start && !start.moved) return;
        groundPan(last, p);
        last = p;
      } else if (mode === "rot" && pts.size === 1) {
        h.rotate((p.x - last.x) * 0.25, -(p.y - last.y) * 0.25);
        last = p;
      } else if (mode === "two" && pts.size === 2) {
        var s = twoState();
        if (two.d > 0 && s.d > 0) h.zoomAt(s.d / two.d, s.mx, s.my);
        var da = ((s.ang - two.ang) * 180) / Math.PI;
        if (da > 180) da -= 360;
        if (da < -180) da += 360;
        if (Math.abs(da) > 0.05) h.rotate(-da, 0);
        groundPan({ x: two.mx, y: two.my }, { x: s.mx, y: s.my });
        two = s;
      }
      e.preventDefault();
    }
    function up(e) {
      if (!pts.has(e.pointerId)) return;
      var p = pos(e);
      pts.delete(e.pointerId);
      try {
        el.releasePointerCapture(e.pointerId);
      } catch (x) {}
      if (pts.size === 0) {
        if (start && !start.moved && K.now() - start.t < TAP_MS && mode !== "rot" && e.type === "pointerup") h.tap(p.x, p.y);
        start = null;
        mode = null;
      } else if (pts.size === 1) {
        // 두 손가락 → 한 손가락: 이어서 이동
        mode = "pan";
        last = Array.from(pts.values())[0];
        start = null;
      }
    }
    function wheel(e) {
      e.preventDefault();
      var p = pos(e);
      var dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      h.zoomAt(Math.exp(-dy * 0.0015), p.x, p.y);
    }
    function ctx(e) {
      e.preventDefault();
    }
    function key(e) {
      if (h.key) h.key(e);
    }
    function leave() {
      if (h.hover) h.hover(-1, -1);
    }
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("contextmenu", ctx);
    el.addEventListener("keydown", key);
    return function () {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("contextmenu", ctx);
      el.removeEventListener("keydown", key);
    };
  }

  // 확대 배수 → zoom(0..1) 변화량. dist = maxD·(minD/maxD)^zoom 이므로 factor 배 가까워지면 Δzoom = ln(factor)/ln(maxD/minD)
  function zoomDelta(factor, minD, maxD) {
    return Math.log(factor) / Math.log(maxD / minD);
  }

  return { createRig: createRig, attach: attach, zoomDelta: zoomDelta, TILT_DEF: TILT_DEF };
});
