/* tests/harness.js — node에서 엔진을 불러오는 최소 환경(DOM 없음).
 *   const {E, K, data} = require("./harness")();
 * shared/js/core.js·rng.js + app2/js/engine/*.js 를 build.py와 같은 순서로 이어 붙여 실행한다. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const B = path.resolve(__dirname, "..");
const ENGINE = ["rules", "state", "yields", "combat", "trade", "tech", "culture", "diplomacy", "events", "victory", "ux", "apply", "ai"];
let cached = null;
module.exports = function load(opts) {
  opts = opts || {};
  if (cached && !opts.fresh) return cached;
  const ctx = { console, Math, JSON, Date, performance: globalThis.performance };
  ctx.globalThis = ctx; ctx.window = undefined;
  vm.createContext(ctx);
  const files = ["shared/js/core.js", "shared/js/rng.js"].concat(ENGINE.map(n => "app2/js/engine/" + n + ".js"));
  for (const f of files) {
    const p = path.join(B, f);
    if (!fs.existsSync(p)) continue;
    vm.runInContext(fs.readFileSync(p, "utf8"), ctx, { filename: f });
  }
  const K = ctx.K;
  const rd = f => JSON.parse(fs.readFileSync(path.join(B, "data", f), "utf8"));
  const data = { cities: rd("cities.json"), graph: rd("graph.json"), goods: rd("goods.json"), routes: rd("routes.json"), quiz: rd("concept_quiz.json") };
  const E = K.require("engine");
  E.init(data);
  cached = { E, K, data, B };
  return cached;
};
