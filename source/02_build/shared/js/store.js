/* store.js — safeStore: localStorage를 try/catch로만 (01_plan.md 0장, C2)
 *   var S = K.require("store")  (또는 K.safeStore)
 *   S.get(key, def)  → 저장된 값(JSON 해석) 또는 def
 *   S.set(key, val)  → true(기기에 저장) / false(메모리에만 — 이때 처음 한 번 K.bus.emit("store:fail", {key, error}))
 *   S.del(key)
 *   S.ok()           → localStorage가 쓸 수 있는지
 *   S.ns(prefix)     → 같은 API, 키 앞에 "prefix:"를 붙인 묶음
 */
K.define("store", function (K) {
  "use strict";
  var mem = Object.create(null);
  var failed = false;
  var ls = null;
  try {
    ls = window.localStorage;
    var t = "__k_probe";
    ls.setItem(t, "1");
    ls.removeItem(t);
  } catch (e) {
    ls = null;
  }

  function fail(key, err) {
    if (!failed) {
      failed = true;
      K.bus.emit("store:fail", { key: key, error: err ? String(err.message || err) : "unavailable" });
    }
  }

  function make(prefix) {
    var P = prefix ? prefix + ":" : "";
    return {
      get: function (key, def) {
        var k = P + key;
        if (k in mem) return JSON.parse(mem[k]);
        if (!ls) return def;
        try {
          var s = ls.getItem(k);
          if (s === null || s === undefined) return def;
          return JSON.parse(s);
        } catch (e) {
          return def;
        }
      },
      set: function (key, val) {
        var k = P + key;
        var s;
        try {
          s = JSON.stringify(val);
        } catch (e) {
          return false;
        }
        if (ls) {
          try {
            ls.setItem(k, s);
            delete mem[k];
            return true;
          } catch (e) {
            mem[k] = s;
            fail(k, e);
            return false;
          }
        }
        mem[k] = s;
        fail(k, null);
        return false;
      },
      del: function (key) {
        var k = P + key;
        delete mem[k];
        if (ls) {
          try {
            ls.removeItem(k);
          } catch (e) {}
        }
      },
      ok: function () {
        return !!ls && !failed;
      },
      ns: function (p) {
        return make(P + p);
      },
    };
  }
  return make("");
});
if (!Object.getOwnPropertyDescriptor(K, "safeStore")) {
  Object.defineProperty(K, "safeStore", {
    get: function () {
      return K.require("store");
    },
  });
}
