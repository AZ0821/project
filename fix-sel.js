const fs = require("fs");
let t = fs.readFileSync("D:/1234/desktop/test-path-pick.js", "utf8");
t = t.split("#propBody").join("#prop-body");
t = t.split("document.querySelector('#prop-body') || document.querySelector('.prop-body')").join("document.querySelector('#prop-body')");
fs.writeFileSync("D:/1234/desktop/test-path-pick.js", t);
console.log("patched");
