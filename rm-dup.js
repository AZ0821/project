const fs = require("fs");
const p = "D:/1234/desktop/main.js";
const lines = fs.readFileSync(p, "utf8").split("\n");
// 删除第二个 jsFindEl（约 1067 到 1175）
const start = lines.findIndex((l, i) => i > 900 && l.includes("function jsFindEl"));
// 找第二个
const second = lines.findIndex((l, i) => i > start + 1 && l.includes("function jsFindEl"));
if (second < 0) {
  console.log("no second jsFindEl");
  process.exit(0);
}
// 向上删掉注释行
let s = second;
while (s > 0 && (lines[s - 1].startsWith("/**") || lines[s - 1].startsWith(" *") || lines[s - 1].trim() === "")) s--;
// 找函数结束：下一个顶层 function 或 /** 
let e = second;
while (e < lines.length - 1) {
  e++;
  if (/^\/\*\* |^function |^async function |^const |^ipcMain\./.test(lines[e])) break;
}
console.log("remove lines", s + 1, "-", e);
lines.splice(s, e - s);
fs.writeFileSync(p, lines.join("\n"));
console.log("done, total", lines.length);
