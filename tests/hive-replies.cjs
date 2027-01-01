const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const ctx = vm.createContext({
  db: {metrics: {}, nodes: []},
  mediumBadge: () => "",
  stamp: String,
  esc: String
});
vm.runInContext(fs.readFileSync("custom_components/nexus_flow/www/diagnostics.js", "utf8"), ctx);
const node = {id:"client", health:{grade:"Warning"}, probe:{automatic:true, ts:800, last_reply:700, attempts:3}};
const html = ctx.pathEvidence(node);
assert.match(html, /Last reply · 700/);
assert.match(html, /3 attempts/);
assert.match(html, /Background check · 800/);
node.probe = {focused:true, automatic:true, ts:900, last_reply:900};
assert.match(ctx.pathEvidence(node), /Focus check · 900/);
node.health.grade = "Down";
assert.equal(ctx.assessed(node), "Down");
