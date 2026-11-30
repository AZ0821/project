const fs = require("fs");
const p = "D:/1234/prototype/commands.js";
let t = fs.readFileSync(p, "utf8");
const ids = ["ocr.image", "ocr.capture", "screen.info", "image.crop", "image.compare", "image.findTemplate",
  "image.resize", "image.rotate", "image.flip", "image.grayscale", "image.threshold", "image.brightness",
  "image.addText", "image.merge", "image.trim", "image.pixelColor"];
let n = 0;
for (const id of ids) {
  const re = new RegExp('(id: "' + id.replace(/\./g, "\\.") + '",\\s*\\n\\s*name: "[^"]*",\\s*\\n\\s*)category: "sys"', "g");
  const before = t;
  t = t.replace(re, '$1category: "image"');
  if (t !== before) n++;
}
fs.writeFileSync(p, t);
console.log("changed " + n + "/" + ids.length);
