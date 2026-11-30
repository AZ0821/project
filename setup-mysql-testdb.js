const { spawnSync } = require("child_process");
const mysql = "D:\\mysql\\mysql-8.0.29-winx64\\bin\\mysql.exe";
function sql(s) {
  const r = spawnSync(mysql, ["-uroot", "--default-character-set=utf8mb4", "-e", s], {
    encoding: "utf8", timeout: 30000, windowsHide: true,
  });
  console.log("SQL:", s.slice(0, 60), "=>", (r.status === 0 ? "OK" : "FAIL"), String(r.stdout || "").trim().slice(0, 120), String(r.stderr || "").trim().slice(0, 200));
}
sql("CREATE DATABASE IF NOT EXISTS cyagent_test DEFAULT CHARACTER SET utf8mb4");
sql("CREATE USER IF NOT EXISTS 'cyagent'@'localhost' IDENTIFIED BY 'cyagent123'");
sql("CREATE USER IF NOT EXISTS 'cyagent'@'%' IDENTIFIED BY 'cyagent123'");
sql("GRANT ALL PRIVILEGES ON cyagent_test.* TO 'cyagent'@'localhost'");
sql("GRANT ALL PRIVILEGES ON cyagent_test.* TO 'cyagent'@'%'");
sql("FLUSH PRIVILEGES");
sql("USE cyagent_test; CREATE TABLE IF NOT EXISTS demo (id INT PRIMARY KEY AUTO_INCREMENT, name VARCHAR(64), price DECIMAL(10,2)); INSERT INTO demo(name,price) VALUES ('华为',3999),('小米',2999); SELECT * FROM demo;");
