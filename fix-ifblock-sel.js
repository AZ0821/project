const fs = require("fs");
const p = "D:/1234/desktop/test-ifblock.js";
let s = fs.readFileSync(p, "utf8");
s = s.split("querySelector('.type-ifblock')").join("querySelector('.fnode.type-ifblock')");
s = s.split("querySelectorAll('.type-ifblock')").join("querySelectorAll('.fnode.type-ifblock')");
fs.writeFileSync(p, s);
console.log("FIXED", s.includes(".fnode.type-ifblock"));
