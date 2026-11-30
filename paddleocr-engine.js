/* PaddleOCR 验证码识别引擎 */
const { execFileSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

/** 查找 Python */
function findPython() {
  const candidates = [
    "python",
    "python3",
    "C:/Users/Ma/AppData/Local/Programs/Python/Python312/python.exe",
  ];
  for (const p of candidates) {
    try {
      execFileSync(p, ["--version"], { encoding: "utf8", timeout: 5000, windowsHide: true });
      return p;
    } catch (_) {}
  }
  return null;
}

/** 确保脚本可执行（asar 兼容） */
function ensureScript() {
  const scriptName = "paddleocr-bridge.py";
  const tmpScript = path.join(os.tmpdir(), "cyagent-" + scriptName);
  if (fs.existsSync(tmpScript)) return tmpScript;
  const candidates = [
    path.join(__dirname, scriptName),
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

/** PaddleOCR 识别 */
async function recognize(imagePath) {
  try {
    const scriptPath = ensureScript();
    if (!scriptPath) return { ok: false, result: "", confidence: 0, error: "PaddleOCR 脚本不存在" };
    const python = findPython();
    if (!python) return { ok: false, result: "", confidence: 0, error: "Python 未安装" };
    
    const result = execFileSync(python, [scriptPath, imagePath], {
      encoding: "utf8",
      timeout: 60000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    }).trim();
    
    return JSON.parse(result);
  } catch (e) {
    return { ok: false, result: "", confidence: 0, error: "PaddleOCR 调用失败: " + (e && e.message || e) };
  }
}

module.exports = { recognize };
