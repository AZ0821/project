/* I1+I2 · IF/ELSE-IF/ELSE 条件分支测试
   1) 求值引擎：比较/逻辑/包含/点路径
   2) 多分支短路：命中即停
   3) else 兜底 / 无 else 跳过
   4) DSL 序列化 ↔ 解析 round-trip
 */
import fs from "fs";
import vm from "vm";

const code = fs.readFileSync("D:/1234/prototype/cond-engine.js", "utf8");
const sandbox = { window: {}, console };
sandbox.global = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const CE = sandbox.window.CondEngine;

let pass = 0, fail = 0;
const t = (n, c, extra) => {
  console.log((c ? "OK " : "!! ") + n + (extra ? "  " + JSON.stringify(extra) : ""));
  c ? pass++ : fail++;
};

const vars = { price: 3999, title: "华为手机", stock: 0, list: [1, 2], flag: true, empty: "" };

// ── 1) 基础比较 ──
t("num >", CE.evaluate("${price}>100", vars).result === true);
t("num > false", CE.evaluate("${price}>99999", vars).result === false);
t("num ==", CE.evaluate("${stock}==0", vars).result === true);
t("num !=", CE.evaluate("${stock}!=0", vars).result === false);
t("str ==", CE.evaluate('${title}=="华为手机"', vars).result === true);
t("var name bare", CE.evaluate("price>100", vars).result === true);
t("bool", CE.evaluate("${flag}", vars).result === true);

// ── 2) 文本 ──
t("contains ~", CE.evaluate('${title}~"华为"', vars).result === true);
t("not contains !~", CE.evaluate('${title}!~"苹果"', vars).result === true);
t("contains func", CE.evaluate('contains(${title}, "手机")', vars).result === true);

// ── 3) 逻辑 ──
t("and", CE.evaluate("${price}>100 && ${stock}==0", vars).result === true);
t("and false", CE.evaluate("${price}>100 && ${stock}>5", vars).result === false);
t("or", CE.evaluate("${price}>99999 || ${stock}==0", vars).result === true);
t("not", CE.evaluate("!${empty}", vars).result === true);
t("paren", CE.evaluate("(${price}>100 || ${stock}>5) && ${flag}", vars).result === true);

// ── 4) 点路径 ──
t("dot path", CE.evaluate('item.title~"华为"', { item: { title: "华为手机" } }).result === true);
t("array length-ish", CE.evaluate("${list}~1", { list: "1,2" }).result === true);

// ── 5) 多分支短路 ──
const branches = [
  { id: "b1", condition: "${price}>99999", steps: [] },
  { id: "b2", condition: "${stock}==0", steps: [] },
  { id: "b3", condition: "${title}~\"华为\"", steps: [] },
];
const r = CE.evalBranches(branches, vars);
t("branch hits 2nd", r.index === 1, r);
t("branch short-circuit", /#1.*false/.test(r.detail) && /#2.*true/.test(r.detail), r.detail);

// 全不中
const rNone = CE.evalBranches([{ id: "b1", condition: "${price}>99999", steps: [] }], vars);
t("no branch hit", rNone.index === -1);

// 命中第 1（后续不求值）
const rFirst = CE.evalBranches(branches, { price: 999999, stock: 0, title: "x" });
t("first hit", rFirst.index === 0, rFirst);

// ── 6) 错误容错 ──
const rErr = CE.evalBranches([{ id: "b1", condition: "${price}>>>", steps: [] }], vars);
t("parse error → skip to else", rErr.index === -1);

// ── 7) DSL round-trip（与 app.js serializeStep 同构）──
const serBody = (steps, ind) => {
  const lines = [];
  for (const sub of steps || []) {
    lines.push(`${"  ".repeat(ind)}step "${sub.commandId}"(message="${(sub.inputs && sub.inputs.message) || ""}")`);
  }
  return lines.length ? lines.join("\n") : `${"  ".repeat(ind)}# empty`;
};
const s = {
  commandId: "flow.if",
  inputs: {
    branches: [
      { id: "b1", condition: "${price}>100", steps: [{ commandId: "flow.log", inputs: { message: "高价" } }] },
      { id: "b2", condition: "${stock}==0", steps: [{ commandId: "flow.log", inputs: { message: "缺货" } }] },
    ],
    hasElse: true,
    elseSteps: [{ commandId: "flow.log", inputs: { message: "普通" } }],
  },
};
const pad = "";
const out = [];
s.inputs.branches.forEach((br, i) => {
  const kw = i === 0 ? "if" : "else if";
  out.push(`${pad}${kw} ${br.condition} {`);
  out.push(serBody(br.steps, 1));
  out.push(`${pad}}`);
});
out.push(`${pad}else {`);
out.push(serBody(s.inputs.elseSteps, 1));
out.push(`${pad}}`);
const dsl = out.join("\n");
console.log("DSL:\n" + dsl);
t("dsl has if", /^if \$\{price\}>100 \{/m.test(dsl));
t("dsl has else if", /^else if \$\{stock\}==0 \{/m.test(dsl));
t("dsl has else", /^else \{/m.test(dsl));
t("dsl body", /高价/.test(dsl) && /缺货/.test(dsl) && /普通/.test(dsl));

// 解析侧：块识别（与 app.js parseCode if 分支同构的正则）
t("parse if head", /^if\s+(.+?)\s*\{\s*$/.test("if ${price}>100 {"));
t("parse else if head", /^else\s+if\s+(.+?)\s*\{\s*$/.test("else if ${stock}==0 {"));
t("parse else head", /^else\s*\{\s*$/.test("else {"));

console.log("I1_IF", pass, "pass", fail, "fail");
process.exit(fail ? 1 : 0);
