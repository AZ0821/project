import fs from "fs";
import vm from "vm";

const code =
  fs.readFileSync("D:/1234/prototype/element-model.js", "utf8") +
  "\n" +
  fs.readFileSync("D:/1234/prototype/element-picker.js", "utf8");
const sandbox = { window: {}, console, document: { createElement: () => ({ style: {}, appendChild() {} }) }, localStorage: { getItem: () => null, setItem() {} } };
sandbox.global = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const AP = sandbox.window.AutoPicker;

let pass = 0, fail = 0;
const t = (n, c) => { console.log((c ? "OK " : "!! ") + n); c ? pass++ : fail++; };

t("kind input", AP.kindForCommand("browser.input") === "input");
t("kind button", AP.kindForCommand("browser.click") === "button");
t("kind text", AP.kindForCommand("browser.getText") === "text");

const inDesc = { tag: "input", attrs: { id: "kw", name: "wd", placeholder: "搜索" }, css: "input#kw" };
const inRef = AP.autoBuild(inDesc, "browser.input");
t("input primary id/name", ["id", "name"].includes(sandbox.window.ElementModel.primarySelector(inRef).kind));

const btnDesc = { tag: "button", attrs: { id: "su" }, text: "百度一下", css: "#su" };
const btnRef = AP.autoBuild(btnDesc, "browser.click");
t("button primary id/text", ["id", "text"].includes(sandbox.window.ElementModel.primarySelector(btnRef).kind));

const textDesc = { tag: "h3", text: "标题文字", css: "h3.t" };
const textRef = AP.autoBuild(textDesc, "browser.getText");
t("text primary text/css", ["text", "css", "id"].includes(sandbox.window.ElementModel.primarySelector(textRef).kind));

const legacy = AP.refToLegacy(inRef);
t("legacy has value", !!(legacy.value || legacy.css || legacy.id));
t("legacy strategies", Array.isArray(legacy.strategies) && legacy.strategies.length >= 2);

console.log("AUTO_PICK", pass, "pass", fail, "fail");
process.exit(fail ? 1 : 0);
