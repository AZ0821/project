/* ddddocr 验证码识别引擎（asar 兼容版） */
const { execFileSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

/** 查找 Python 可执行文件 */
function findPython() {
  const candidates = [
    "python",
    "python3",
    "C:/Users/Ma/AppData/Local/Programs/Python/Python312/python.exe",
    "C:/Users/Ma/AppData/Local/Programs/Python/Python311/python.exe",
    "C:/Users/Ma/AppData/Local/Programs/Python/Python310/python.exe",
    "C:/Python312/python.exe",
    "C:/Python311/python.exe",
  ];
  for (const p of candidates) {
    try {
      execFileSync(p, ["--version"], { encoding: "utf8", timeout: 5000, windowsHide: true });
      return p;
    } catch (_) {}
  }
  return null;
}

/** 确保 ddddocr 脚本可执行（asar 内文件需复制到临时目录） */
function ensureScript() {
  const scriptName = "ddddocr-bridge.py";
  const tmpScript = path.join(os.tmpdir(), "cyagent-" + scriptName);
  
  // 如果临时脚本已存在，直接用
  if (fs.existsSync(tmpScript)) return tmpScript;
  
  // 从源目录复制（开发环境或 asar.unpacked）
  const candidates = [
    path.join(__dirname, scriptName),
    path.join(__dirname, "app.asar.unpacked", scriptName),
    path.join(__dirname.replace("app.asar", "app.asar.unpacked"), scriptName),
  ];
  
  for (const src of candidates) {
    try {
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, tmpScript);
        return tmpScript;
      }
    } catch (_) {}
  }
  
  return null;
}

/** ddddocr 识别 */
async function recognize(imagePath) {
  try {
    const scriptPath = ensureScript();
    if (!scriptPath) {
      return { ok: false, error: "ddddocr 脚本不存在" };
    }
    const python = findPython();
    if (!python) {
      return { ok: false, error: "Python 未安装或不在 PATH 中" };
    }
    console.log("[ddddocr-engine] 调用 Python:", python, scriptPath, imagePath);
    const result = execFileSync(python, [scriptPath, imagePath], {
      encoding: "utf8",
      timeout: 60000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    }).trim();
    
    const parsed = JSON.parse(result);
    console.log("[ddddocr-engine] 解析结果:", JSON.stringify(parsed));
    return parsed;
  } catch (e) {
    return { ok: false, error: "ddddocr 调用失败: " + (e && e.message || e) };
  }
}

module.exports = { recognize };
