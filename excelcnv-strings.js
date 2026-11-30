const fs = require("fs");
const exe = "C:\\Program Files\\Microsoft Office\\root\\Office16\\excelcnv.exe";
const buf = fs.readFileSync(exe);
const text = buf.toString("utf16le");
const re = /(?:^|\x00)(-[a-zA-Z][a-zA-Z0-9]{0,7})(?=\x00|")/g;
const flags = new Set();
let m;
while ((m = re.exec(text))) flags.add(m[1]);
console.log([...flags].sort().join(" "));

// 找 in_path 附近的所有串
const i = text.indexOf("out_path");
console.log("\nNEAR_USAGE:");
const seg = text.slice(Math.max(0, i - 2000), i + 2000);
const strs = seg.match(/[\x20-\x7e]{6,120}/g) || [];
for (const s of strs) console.log(" ", s);
