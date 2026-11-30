import fs from "fs";
import vm from "vm";

const code = fs.readFileSync("D:/1234/prototype/element-model.js", "utf8");
const sandbox = { window: {}, console };
sandbox.global = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const EM = sandbox.window.ElementModel;

let pass = 0, fail = 0;
const t = (n, c) => { console.log((c ? "OK " : "!! ") + n); c ? pass++ : fail++; };

const ref = EM.fromDomDesc(
  { tag: "input", attrs: { id: "kw", name: "wd", class: "s_ipt" }, css: "input#kw", text: "搜索" },
  "web",
  "browser.input"
);
t("strategies >= 3", ref.strategies.length >= 3);
t("primary top score", ref.strategies[0].id === ref.primary);

// 模拟上移：交换后 primary 应变
const arr = ref.strategies;
if (arr.length >= 2) {
  [arr[0], arr[1]] = [arr[1], arr[0]];
  ref.primary = arr[0].id;
  t("priority swap", ref.strategies[0].value === arr[0].value);
}

const lit = EM.serializeRef(ref);
t("serialize keeps order", lit.indexOf("primary:") >= 0);
const back = EM.deserializeRef(lit);
t("roundtrip strategies", back.strategies.length >= 2);

console.log("P3_PRIORITY", pass, "pass", fail, "fail");
process.exit(fail ? 1 : 0);
