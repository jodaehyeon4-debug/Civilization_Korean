/* tests/run_all.js — 단위 테스트 전부(node tests/run_all.js) */
"use strict";
const { execFileSync } = require("child_process"), path = require("path"), fs = require("fs");
let bad = 0;
for (const f of fs.readdirSync(__dirname).filter(f => /^unit_.*\.js$/.test(f)).sort()) {
  try { process.stdout.write(execFileSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8" }).split("\n").filter(l => /^\[|  X/.test(l)).join("\n") + "\n"); }
  catch (e) { bad++; process.stdout.write((e.stdout || "") + (e.stderr || "") + "\n"); }
}
console.log(bad ? `실패한 파일 ${bad}` : "단위 테스트 모두 통과");
process.exitCode = bad ? 1 : 0;
