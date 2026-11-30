const fs = require("fs");
const src = "C:/Users/18663/Desktop/智能体启动画面.jpg";
const dst = "D:/1234/prototype/splash-bg.jpg";
fs.copyFileSync(src, dst);
console.log("copied", dst, fs.statSync(dst).size, "bytes");
