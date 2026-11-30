const fs = require("fs");
const s = fs.readFileSync("excel-app-engine.js", "utf8");
console.log("attachOrNew", (s.match(/attachOrNew/g) || []).length);
console.log("attachOnly", (s.match(/attachOnly/g) || []).length);
// 列出使用处
for (const [name, re] of [["attachOrNew", /attachOrNew/g], ["attachOnly", /attachOnly/g]]) {
  let m;
  while ((m = re.exec(s))) {
    const line = s.slice(0, m.index).split("\n").length;
    console.log(" ", name, "L" + line);
  }
}
