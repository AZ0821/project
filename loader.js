
const path = require('path');
const fs = require('fs');
// extraResources 的文件在 resources/ 目录
const realMain = path.join(process.resourcesPath, 'main.js');
if (fs.existsSync(realMain)) {
  require(realMain);
} else {
  // fallback: 直接 require（asar 内）
  require('./main.js');
}
