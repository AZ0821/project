const fs = require("fs");
const p = "D:/1234/desktop/builder-runner.json";
const j = JSON.parse(fs.readFileSync(p, "utf8"));
delete j.version;
fs.writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
console.log("builder-runner.json version key removed;", "package.json version:", JSON.parse(fs.readFileSync("D:/1234/desktop/package.json", "utf8")).version);
