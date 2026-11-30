const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const zip = "D:\\mysql-dl\\mysql.zip";
const root = "D:\\mysql";
if (!fs.existsSync(root)) fs.mkdirSync(root, { recursive: true });

console.log("extracting…");
const ex = spawnSync("tar", ["-xf", zip, "-C", root], { timeout: 600000, windowsHide: true });
console.log("extract exit", ex.status, ex.stderr && String(ex.stderr).slice(0, 200));

// tar 解出来是 mysql-8.0.29-winx64 目录
const entries = fs.readdirSync(root);
console.log("root entries:", entries.join(" "));
const home = entries.find((e) => e.startsWith("mysql-")) || "";
const base = path.join(root, home);
console.log("base", base, "has mysqld:", fs.existsSync(path.join(base, "bin", "mysqld.exe")));

// my.ini
const ini = [
  "[mysqld]",
  "basedir=" + base.replace(/\\/g, "/"),
  "datadir=" + (root + "/data").replace(/\\/g, "/"),
  "port=3306",
  "character-set-server=utf8mb4",
  "collation-server=utf8mb4_unicode_ci",
  "max_connections=200",
  "innodb_buffer_pool_size=256M",
  "[client]",
  "port=3306",
  "default-character-set=utf8mb4",
  "",
].join("\n");
fs.writeFileSync(path.join(base, "my.ini"), ini);
console.log("wrote my.ini");
