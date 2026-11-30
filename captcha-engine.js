/* ═══════════════════════════════════════════════════════
   验证码识别引擎（内联版 - 无外部依赖）
   - ddddocr 直接内联，无需 require
   - 图像预处理
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const os = require("os");

/** 查找 Python */
function findPython() {
  const candidates = ["python", "python3", "C:/Users/Ma/AppData/Local/Programs/Python/Python312/python.exe"];
  for (const p of candidates) {
    try { execFileSync(p, ["--version"], { encoding: "utf8", timeout: 5000, windowsHide: true }); return p; } catch (_) {}
  }
  return null;
}

/** ddddocr 识别（内联） */
async function recognizeDdddocr(imagePath) {
  try {
    const scriptPath = path.join(os.tmpdir(), "cyagent-ddddocr-bridge.py");
    // 确保脚本存在
    if (!fs.existsSync(scriptPath)) {
      // 从源目录复制
      const srcs = [path.join(__dirname, "ddddocr-bridge.py"), path.join(__dirname.replace("app.asar", "app.asar.unpacked"), "ddddocr-bridge.py")];
      for (const src of srcs) {
        try { if (fs.existsSync(src)) { fs.copyFileSync(src, scriptPath); break; } } catch (_) {}
      }
    }
    const python = findPython();
    if (!python) return { ok: false, result: "", confidence: 0, error: "Python 未安装", raw: "Python not found" };
    const result = execFileSync(python, [scriptPath, imagePath], { encoding: "utf8", timeout: 60000, windowsHide: true, maxBuffer: 1024 * 1024 }).trim();
    return JSON.parse(result);
  } catch (e) {
    return { ok: false, result: "", confidence: 0, error: "ddddocr 失败: " + (e && e.message || e), raw: e.message };
  }
}

/** 多策略图像预处理 */
async function preprocessImage(imagePath) {
  const tmpDir = os.tmpdir();
  const pyFile = path.join(tmpDir, "captcha-pp.py");
  const outDir = path.join(tmpDir, "captcha-pp-" + Date.now());
  fs.mkdirSync(outDir, { recursive: true });
  const pyScript = `
import sys, os
from PIL import Image, ImageFilter, ImageOps, ImageEnhance
import numpy as np
img = Image.open(sys.argv[1])
outDir = sys.argv[2]
p1 = img.convert('L').filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
p1 = ImageEnhance.Contrast(ImageOps.autocontrast(p1, cutoff=5)).enhance(2.5)
p1 = p1.point(lambda x: 255 if x > 120 else 0)
p1.save(os.path.join(outDir, "p1.png"))
p2 = img.convert('L').filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.SHARPEN)
p2 = ImageEnhance.Contrast(p2).enhance(3.0).point(lambda x: 255 if x > 130 else 0)
p2.save(os.path.join(outDir, "p2.png"))
p3 = img.convert('L').resize((img.width*4, img.height*4), Image.LANCZOS)
arr = np.array(ImageOps.autocontrast(p3, cutoff=3))
p3 = Image.fromarray(((arr > arr.mean()*0.8)*255).astype('uint8'))
p3.save(os.path.join(outDir, "p3.png"))
print("OK")
`;
  try {
    fs.writeFileSync(pyFile, pyScript);
    for (const p of ["python", "C:/Users/Ma/AppData/Local/Programs/Python/Python312/python.exe"]) {
      try {
        execFileSync(p, [pyFile, imagePath, outDir], { encoding: "utf8", timeout: 30000, windowsHide: true });
        const files = fs.readdirSync(outDir).map(f => path.join(outDir, f));
        if (files.length > 0) return files;
      } catch (_) {}
    }
  } catch (_) {}
  return [imagePath];
}

/** ddddocr 识别（封装） */
async function solveByDdddocr(imagePath) {
  const stat = fs.existsSync(imagePath) ? fs.statSync(imagePath).size : 0;
  console.log("[captcha-engine] ddddocr 输入:", imagePath, stat, "bytes");
  const r = await recognizeDdddocr(imagePath);
  console.log("[captcha-engine] ddddocr 输出:", JSON.stringify(r));
  if (r && r.ok && r.result && r.result.length >= 1) {
    return { ok: true, result: r.result, confidence: r.confidence || 0.8, engine: "ddddocr", raw: r.result };
  }
  return { ok: false, result: (r && r.result) || "", confidence: 0, error: (r && r.error) || "识别为空", raw: JSON.stringify(r) };
}

/** 自动选引擎 */
async function solveAuto(imagePath) {
  try {
    const stat = fs.statSync(imagePath);
    console.log("[captcha-engine] image:", imagePath, "size:", stat.size, "bytes");
    if (stat.size < 200) {
      return { ok: true, result: "", confidence: 0, engine: "none", note: "截图为空白（" + stat.size + " bytes）", raw: "blank image" };
    }
  } catch(e) {
    return { ok: true, result: "", confidence: 0, engine: "none", note: "图片不存在", raw: e.message };
  }

  let bestResult = null;
  // 1. 原图识别
  try {
    const direct = await solveByDdddocr(imagePath);
    console.log("[captcha-engine] 原图识别:", JSON.stringify(direct));
    if (direct.ok && direct.result && direct.confidence >= 0.6) {
      return direct;
    }
    if (direct.ok && direct.result) bestResult = direct;
    if (!direct.ok) bestResult = { ...direct, raw: direct.raw || direct.error || "无输出" };
  } catch(e) {
    bestResult = { ok: false, result: "", confidence: 0, error: e.message, raw: "异常:" + e.message };
  }

  // 2. 预处理变体
  const variants = await preprocessImage(imagePath);
  console.log("[captcha-engine] 尝试", variants.length, "个变体");
  for (const variant of variants) {
    try {
      const dddd = await solveByDdddocr(variant);
      if (dddd.ok && dddd.result && dddd.confidence >= 0.5) {
        console.log("[captcha-engine] ✅ 变体识别:", dddd.result, "置信度:", dddd.confidence);
        return dddd;
      }
      if (dddd.ok && dddd.result && (!bestResult || dddd.confidence > bestResult.confidence)) bestResult = dddd;
    } catch(e) { console.log("[captcha-engine] 变体异常:", e.message); }
  }

  if (bestResult) {
    return { ...bestResult, note: "置信度较低，建议人工确认" };
  }
  return { ok: true, result: "", confidence: 0, engine: "ddddocr", note: "未能识别验证码内容，请人工输入", raw: "所有引擎返回空" };
}

/** 主入口 */
async function solve(opts) {
  const engine = String(opts.engine || "auto");
  const imagePath = typeof opts === "string" ? opts : String(opts.imagePath || "");
  if (!imagePath || !fs.existsSync(imagePath)) {
    return { ok: true, result: "", confidence: 0, engine: "none", note: "图片不存在: " + imagePath, raw: "file not found" };
  }
  return solveAuto(imagePath);
}

module.exports = { solve, solveAuto, solveByDdddocr, preprocessImage };
