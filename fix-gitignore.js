const fs = require("fs");
const add = `
# 部署目录（deploy-apps.js 生成，免解包直启）
apps/

# 测试输出/截图
desktop/_*/
desktop/splash-check*.png

# 过程脚本与一次性工具（probe/grep/diag/bump 等）
desktop/probe-*.js
desktop/grep-*.js
desktop/fix-mem-*.js
desktop/bump-*.js
desktop/copy-release-*.js
desktop/diag-*.js
desktop/start-*.js
desktop/list-*.js
desktop/analyze-*.js
desktop/find-*.js
desktop/measure-*.js
desktop/check-*.js
desktop/map-rpaexec*.js
desktop/wait-mysql.js
desktop/kill-apps.js
desktop/copy-splash-bg.js
desktop/write-*-ps1.js
desktop/fix-builder-version.js
desktop/dl-mysql*.js
desktop/setup-mysql*.js
desktop/init-mysql.js
desktop/find-mysql-zip.js
desktop/launch-runner.js
desktop/dump-mirror.js
desktop/show-resolve.js

# 外部工具包（大文件/弃用）
tools/
`;
fs.appendFileSync("D:/1234/.gitignore", add, "utf8");
console.log("gitignore updated");
