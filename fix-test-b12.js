const fs = require("fs");
let s = fs.readFileSync("D:/1234/desktop/test-b12.js", "utf8");
s = s.replace(/r\.r\.vars\.(\w+)/g, (m, k) => `gv(r, ${JSON.stringify(k)})`);
fs.writeFileSync("D:/1234/desktop/test-b12.js", s);
console.log("done");
