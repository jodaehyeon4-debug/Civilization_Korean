/* tests/t.js — 아주 작은 단언 도우미 */
"use strict";
let pass = 0, fail = 0; const fails = [];
function ok(c, msg) { if (c) pass++; else { fail++; fails.push(msg); console.log("  X " + msg); } }
function eq(a, b, msg) { const s1 = JSON.stringify(a), s2 = JSON.stringify(b); ok(s1 === s2, msg + " (기대 " + s2 + ", 실제 " + s1 + ")"); }
function done(name) { console.log(`[${name}] 통과 ${pass} 실패 ${fail}`); if (fail) process.exitCode = 1; return { pass, fail, fails }; }
module.exports = { ok, eq, done };
