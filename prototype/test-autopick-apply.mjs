/* 回填链路回归：onPickResult 必须处理「当前」pending（不能闭包锁死第一次）
   覆盖用户反馈：自动拾取点了还是没回填 */
import fs from "fs";
import vm from "vm";

const code = fs.readFileSync("D:/1234/prototype/app.js", "utf8");

// 抽取 ensureLivePick 源码做独立单测
const m = code.match(/function ensureLivePick\(\)[\s\S]*?ensureLivePick\._inst = inst;\n    return inst;\n  \}/);
if (!m) {
  console.error("!! cannot extract ensureLivePick");
  process.exit(1);
}

const toasts = [];
const applied = [];
const sandbox = {
  console,
  window: {
    flowcraft: {
      startLivePick: async () => ({ ok: true, started: true, mode: "cdp-dom" }),
      onPickResult(cb) {
        sandbox.__pickCb = cb;
      },
    },
  },
  toast: (msg, kind) => toasts.push({ msg, kind }),
  Date,
  Promise,
  setTimeout,
  clearTimeout,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(m[0] + "\n;globalThis.__ensureLivePick = ensureLivePick;", sandbox);

const livePick = sandbox.__ensureLivePick();
let pass = 0, fail = 0;
const t = (n, c) => {
  console.log((c ? "OK " : "!! ") + n);
  c ? pass++ : fail++;
};

// 第一次拾取
livePick.start({
  key: "selector",
  mode: "pick",
  apply: (key, el) => applied.push({ round: 1, key, el }),
  fallback: () => applied.push({ round: 1, fallback: true }),
});
sandbox.__pickCb({ ok: true, element: { __type: "element", css: "#kw" } });
t("first pick applies", applied.length === 1 && applied[0].key === "selector");

// 第二次拾取（此前 bug：pending !== my 静默丢弃）
livePick.start({
  key: "selector",
  mode: "pick",
  apply: (key, el) => applied.push({ round: 2, key, el }),
  fallback: () => applied.push({ round: 2, fallback: true }),
});
sandbox.__pickCb({ ok: true, element: { __type: "element", id: "su" } });
t("second pick applies (was dropped)", applied.length === 2 && applied[1].round === 2 && applied[1].el.id === "su");

// 第三次：取消不应回填
livePick.start({
  key: "selector",
  apply: (key, el) => applied.push({ round: 3, key, el }),
  fallback: () => applied.push({ round: 3, fallback: true }),
});
sandbox.__pickCb({ cancelled: true });
t("cancel no apply", applied.length === 2);

// 第四次：失败走 fallback
livePick.start({
  key: "selector",
  apply: (key, el) => applied.push({ round: 4, key, el }),
  fallback: () => applied.push({ round: 4, fallback: true }),
});
sandbox.__pickCb({ ok: false, error: "boom" });
t("fail fallback", applied.some((x) => x.round === 4 && x.fallback));

// 无 pending 时忽略
const n = applied.length;
sandbox.__pickCb({ ok: true, element: {} });
t("ignore without pending", applied.length === n);

console.log("AUTOPICK_APPLY", pass, "pass", fail, "fail");
process.exit(fail ? 1 : 0);
