import { pathToFileURL } from "url";

// 简易 DOM 不需要；在 Electron 里加载页面跑更稳，这里直接 vm 跑模型
import fs from "fs";
import vm from "vm";

const code = fs.readFileSync("D:/1234/prototype/element-model.js", "utf8");
const sandbox = { window: {}, console };
sandbox.global = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const EM = sandbox.window.ElementModel;

function assert(name, cond) {
  console.log((cond ? "OK " : "!! ") + name);
  return cond;
}

let pass = 0;
let fail = 0;
const t = (n, c) => (c ? pass++ : fail++, assert(n, c));

// 1. fromDomDesc
const ref = EM.fromDomDesc({
  tag: "button",
  attrs: { id: "submit", class: "btn-primary", type: "submit" },
  text: "登录",
  css: "#submit",
  xpath: "/html/body/button",
  bbox: { x: 1, y: 2, w: 3, h: 4 },
});
t("fromDomDesc has strategies", ref.strategies.length >= 4);
t("primary is highest score", EM.primarySelector(ref).kind === "id");
t("describe", EM.describeRef(ref).includes("submit"));

// 2. serialize / deserialize
const lit = EM.serializeRef(ref);
t("serialize has primary", lit.includes("primary:"));
t("serialize has fallbacks", lit.includes("fallbacks:"));
const back = EM.deserializeRef(lit);
t("deserialize name", back.name === "登录" || back.name === "submit");
t("deserialize strategies", back.strategies.length >= 2);
t("deserialize primary css/id", ["id", "css"].includes(EM.primarySelector(back).kind));

// 3. normalize legacy
const legacy = EM.normalizeElementRef({ css: "input#kw", id: "kw", name: "wd", text: "x", tag: "input" });
t("normalize legacy strategies", legacy.strategies.length >= 3);
t("normalize primary", EM.primarySelector(legacy).kind === "id");

// 4. toExecSel
const ex = EM.toExecSel(ref);
t("toExecSel id", ex.id === "submit");
t("toExecSel fallbacks", Array.isArray(ex.fallbacks) && ex.fallbacks.length >= 1);

// 5. empty
t("empty ref", EM.isEmptyRef(EM.createEmptyElementRef()));
t("string normalize", EM.normalizeElementRef("#kw").strategies.length === 1);

// 6. domain
t("domain web", ref.domain === "web");
t("domain desktop", EM.normalizeElementRef({ tag: "window" }, "desktop").domain === "desktop");

// 7. detectKind
t("kind input", EM.detectKind({ tag: "input", attrs: { type: "text" } }) === "input");
t("kind button", EM.detectKind({ tag: "button", text: "登录" }) === "button");
t("kind link", EM.detectKind({ tag: "a", attrs: { href: "#" } }) === "link");
t("kind text", EM.detectKind({ tag: "h3", text: "标题" }) === "text");

// 8. scoreFor / applyScoring
const scored = EM.applyScoring(
  EM.fromDomDesc({ tag: "input", attrs: { id: "kw", name: "wd" }, css: "input#kw" }, "web", "browser.input"),
  "browser.input"
);
const p1 = EM.primarySelector(scored);
t("input prefers id/name", p1.kind === "id" || p1.kind === "name");

const clicked = EM.applyScoring(
  EM.fromDomDesc({ tag: "button", attrs: { class: "btn" }, text: "搜索", css: "button.btn" }, "web", "browser.click"),
  "browser.click"
);
t("click prefers id/text", ["id", "text", "css"].includes(EM.primarySelector(clicked).kind));
t("kind stored", typeof clicked.kind === "string");

console.log("P1_MODEL", pass, "pass", fail, "fail");
process.exit(fail ? 1 : 0);
