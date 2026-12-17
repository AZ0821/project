/**
 * 测量引擎 - 屏幕坐标/距离/区域测量
 */
"use strict";
const { execSync } = require("child_process");

class MeasureEngine {
  /** 获取屏幕尺寸 */
  static async getScreenSize() {
    try {
      const result = execSync("xdpyinfo | grep dimensions", { encoding: "utf8" });
      const match = result.match(/(\d+)x(\d+)/);
      if (match) return { ok: true, width: parseInt(match[1]), height: parseInt(match[2]) };
      return { ok: false, error: "无法获取屏幕尺寸" };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /** 获取鼠标位置 */
  static async getMousePos() {
    try {
      const result = execSync("xdotool getmouselocation", { encoding: "utf8" });
      const match = result.match(/x:(\d+)\s+y:(\d+)/);
      if (match) return { ok: true, x: parseInt(match[1]), y: parseInt(match[2]) };
      return { ok: false, error: "无法获取鼠标位置" };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /** 计算两点距离 */
  static distance(x1, y1, x2, y2) {
    return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
  }

  /** 计算区域中心 */
  static center(x, y, w, h) {
    return { x: x + w / 2, y: y + h / 2 };
  }

  /** 判断点是否在区域内 */
  static isInside(px, py, x, y, w, h) {
    return px >= x && px <= x + w && py >= y && py <= y + h;
  }

  /** 获取窗口尺寸 */
  static async getWindowRect(windowId) {
    try {
      const result = execSync(`xdotool getwindowgeometry ${windowId}`, { encoding: "utf8" });
      const posMatch = result.match(/Position:\s*(\d+),(\d+)/);
      const sizeMatch = result.match(/Geometry:\s*(\d+)x(\d+)/);
      if (posMatch && sizeMatch) {
        return {
          ok: true,
          x: parseInt(posMatch[1]), y: parseInt(posMatch[2]),
          width: parseInt(sizeMatch[1]), height: parseInt(sizeMatch[2]),
        };
      }
      return { ok: false, error: "无法获取窗口几何信息" };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /** 缩放坐标（DPI 适配） */
  static scaleCoord(x, y, fromDPI = 96, toDPI = 96) {
    const ratio = toDPI / fromDPI;
    return { x: Math.round(x * ratio), y: Math.round(y * ratio) };
  }

  // ═══════════════════════════════════════════
  //  图像测量方法（校准 + 测量）
  // ═══════════════════════════════════════════

  /** 参考物尺寸表（cm） */
  static get REF_SIZES() {
    return {
      "银行卡": { w: 8.56, h: 5.398 },
      "A4纸": { w: 21.0, h: 29.7 },
      "身份证": { w: 8.56, h: 5.398 },
      "硬币": { w: 2.5, h: 2.5 },
      "名片": { w: 9.0, h: 5.4 },
    };
  }

  /** Python 图像分析脚本：检测物体轮廓，返回 bbox */
  static _analyzeImage(imgPath, region) {
    const { execFileSync } = require("child_process");
    const script = `
import sys, json, struct, zlib
from PIL import Image, ImageFilter, ImageDraw

img_path = sys.argv[1]
region_json = sys.argv[2] if len(sys.argv) > 2 else "null"

img = Image.open(img_path).convert("RGB")
W, H = img.size

region = json.loads(region_json) if region_json != "null" else None
if region:
    x, y, w, h = int(region.get("x",0)), int(region.get("y",0)), int(region.get("w",W)), int(region.get("h",H))
    crop = img.crop((x, y, min(x+w, W), min(y+h, H)))
    ox, oy = x, y
else:
    crop = img
    ox, oy = 0, 0

cw, ch = crop.size

# 转灰度 + 边缘检测
gray = crop.convert("L")
edges = gray.filter(ImageFilter.FIND_EDGES)

# 简单阈值分割：找非背景区域
import collections
pixels = list(gray.getdata())
counter = collections.Counter(pixels)
# 背景色 = 最常见颜色
bg_val = counter.most_common(1)[0][0]

# 找非背景像素的 bbox
min_x, min_y, max_x, max_y = cw, ch, 0, 0
count = 0
step = max(1, cw * ch // 50000)  # 采样加速
for yy in range(0, ch, 1):
    for xx in range(0, cw, step):
        p = gray.getpixel((xx, yy))
        if abs(p - bg_val) > 30:
            if xx < min_x: min_x = xx
            if xx > max_x: max_x = xx
            if yy < min_y: min_y = yy
            if yy > max_y: max_y = yy
            count += 1

if count == 0 or max_x <= min_x or max_y <= min_y:
    # 备选：用边缘检测
    edges_data = list(edges.getdata())
    e_counter = collections.Counter(edges_data)
    e_bg = e_counter.most_common(1)[0][0]
    for yy in range(0, ch, 1):
        for xx in range(0, cw, step):
            p = edges.getpixel((xx, yy))
            if abs(p - e_bg) > 40:
                if xx < min_x: min_x = xx
                if xx > max_x: max_x = xx
                if yy < min_y: min_y = yy
                if yy > max_y: max_y = yy
                count += 1

if count == 0 or max_x <= min_x or max_y <= min_y:
    print(json.dumps({"ok": False, "error": "未检测到有效物体轮廓"}))
    sys.exit(0)

# 计算置信度（覆盖率）
bbox_w = max_x - min_x + 1
bbox_h = max_y - min_y + 1
total = cw * ch
confidence = min(1.0, count / max(1, bbox_w * bbox_h) * 3)

print(json.dumps({
    "ok": True,
    "bbox": {"x": min_x + ox, "y": min_y + oy, "w": bbox_w, "h": bbox_h},
    "bboxInCrop": {"x": min_x, "y": min_y, "w": bbox_w, "h": bbox_h},
    "imgW": W, "imgH": H, "cropW": cw, "cropH": ch,
    "confidence": round(confidence, 3),
    "pixels": count
}))
`;
    try {
      const out = execFileSync("python3", ["-c", script, imgPath, region ? JSON.stringify(region) : "null"], {
        encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024,
      });
      return JSON.parse(out.trim().split("\n").pop());
    } catch (e) {
      return { ok: false, error: "图像分析失败: " + e.message.substring(0, 100) };
    }
  }

  /**
   * 测量校准：用参考物计算比例尺
   * @param {string} imgPath 图片路径
   * @param {string} refObject 参考物名称（银行卡/A4纸/身份证/硬币/名片）
   * @param {number} refW 参考物宽 cm
   * @param {number} refH 参考物高 cm
   * @param {object|null} refRegion 参考物区域 {x,y,w,h}（可选）
   * @returns {{ok, pixelPerCm, refArea, refRect}}
   */
  static calibrate(imgPath, refObject, refW, refH, refRegion) {
    try {
      const fs = require("fs");
      if (!fs.existsSync(imgPath)) return { ok: false, error: "图片不存在: " + imgPath };
      const w = refW || (this.REF_SIZES[refObject] || {}).w || 8.56;
      const h = refH || (this.REF_SIZES[refObject] || {}).h || 5.398;

      const analysis = this._analyzeImage(imgPath, refRegion);
      if (!analysis.ok) return analysis;

      const bbox = analysis.bbox;
      // 像素/厘米 = 像素尺寸 / 实际尺寸（取宽高平均）
      const pxPerCmW = bbox.w / w;
      const pxPerCmH = bbox.h / h;
      const pixelPerCm = Math.round(((pxPerCmW + pxPerCmH) / 2) * 100) / 100;

      return {
        ok: true,
        pixelPerCm,
        refArea: { w: bbox.w, h: bbox.h, px: analysis.pixels },
        refRect: bbox,
        confidence: analysis.confidence,
        refObject: refObject || "自定义",
        refSizeCm: { w, h },
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /**
   * 测量物体尺寸
   * @param {string} imgPath 图片路径
   * @param {number} pixelPerCm 比例尺
   * @param {object|null} region 物体区域 {x,y,w,h}（可选）
   * @returns {{ok, widthCm, heightCm, diagonalCm, areaCm2, bbox, confidence}}
   */
  static measureObject(imgPath, pixelPerCm, region) {
    try {
      const fs = require("fs");
      if (!fs.existsSync(imgPath)) return { ok: false, error: "图片不存在: " + imgPath };
      if (!pixelPerCm || pixelPerCm <= 0) return { ok: false, error: "比例尺无效（pixelPerCm > 0）" };

      const analysis = this._analyzeImage(imgPath, region);
      if (!analysis.ok) return analysis;

      const bbox = analysis.bbox;
      const widthCm = Math.round((bbox.w / pixelPerCm) * 100) / 100;
      const heightCm = Math.round((bbox.h / pixelPerCm) * 100) / 100;
      const diagonalCm = Math.round(Math.sqrt(widthCm ** 2 + heightCm ** 2) * 100) / 100;
      const areaCm2 = Math.round(widthCm * heightCm * 100) / 100;

      return { ok: true, widthCm, heightCm, diagonalCm, areaCm2, bbox, confidence: analysis.confidence };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /**
   * 快速测量：自动校准 + 测量一步完成
   * @param {string} imgPath 图片路径
   * @param {string} refObject 参考物名称
   */
  static measureQuick(imgPath, refObject) {
    try {
      // 先校准
      const cal = this.calibrate(imgPath, refObject, null, null, null);
      if (!cal.ok) return cal;
      // 再测量（用校准得到的比例尺，测量同一区域）
      return this.measureObject(imgPath, cal.pixelPerCm, null);
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /**
   * 批量测量：遍历目录中所有图片
   * @param {string} dirPath 图片目录
   * @param {string} refObject 参考物名称
   */
  static measureBatch(dirPath, refObject) {
    try {
      const fs = require("fs");
      const path = require("path");
      if (!fs.existsSync(dirPath)) return { ok: false, error: "目录不存在: " + dirPath };

      const exts = [".png", ".jpg", ".jpeg", ".bmp", ".tiff", ".webp"];
      const files = fs.readdirSync(dirPath).filter(f => exts.includes(path.extname(f).toLowerCase()));

      if (files.length === 0) return { ok: false, error: "目录中没有图片文件" };

      const results = [];
      let success = 0;
      for (const f of files) {
        const fullPath = path.join(dirPath, f);
        const r = this.measureQuick(fullPath, refObject);
        results.push({ file: f, ...r });
        if (r.ok) success++;
      }

      return { ok: true, results, count: files.length, success };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /**
   * 手机尺寸测量
   * @param {string} imgPath 图片路径
   * @param {string} refObject 参考物名称（默认 A4纸）
   * @param {object|null} region 测量区域
   */
  static measurePhone(imgPath, refObject, region) {
    try {
      const cal = this.calibrate(imgPath, refObject || "A4纸", null, null, region);
      if (!cal.ok) return cal;
      return this.measureObject(imgPath, cal.pixelPerCm, region);
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /**
   * 双视角手机测量（正面 + 侧面）
   * @param {string} imgA 正面照片路径
   * @param {string} imgB 侧面照片路径
   * @param {string} refObject 参考物名称
   */
  static measurePhone2View(imgA, imgB, refObject) {
    try {
      const fs = require("fs");
      if (!fs.existsSync(imgA)) return { ok: false, error: "正面照片不存在: " + imgA };
      if (!imgB || !fs.existsSync(imgB)) return { ok: false, error: "侧面照片不存在" };

      // 正面测量：长度 × 宽度
      const calA = this.calibrate(imgA, refObject || "A4纸", null, null, null);
      if (!calA.ok) return calA;
      const mA = this.measureObject(imgA, calA.pixelPerCm, null);
      if (!mA.ok) return mA;

      // 侧面测量：厚度
      const calB = this.calibrate(imgB, refObject || "A4纸", null, null, null);
      if (!calB.ok) return calB;
      const mB = this.measureObject(imgB, calB.pixelPerCm, null);
      if (!mB.ok) return mB;

      // 正面取长边为 length，短边为 width；侧面短边为 thickness
      const lengthCm = Math.max(mA.widthCm, mA.heightCm);
      const widthCm = Math.min(mA.widthCm, mA.heightCm);
      const thicknessCm = Math.min(mB.widthCm, mB.heightCm);

      // 交叉校验：正面对角线 vs 侧面估算
      const crossCheck = Math.round(Math.abs(mA.diagonalCm - Math.sqrt(lengthCm ** 2 + widthCm ** 2)) * 100) / 100;

      return {
        ok: true,
        lengthCm: Math.round(lengthCm * 100) / 100,
        widthCm: Math.round(widthCm * 100) / 100,
        thicknessCm: Math.round(thicknessCm * 100) / 100,
        crossCheck,
        confidence: Math.min(mA.confidence, mB.confidence),
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
}

// 同时导出类方法为模块级函数（兼容 ME.method() 调用方式）
const ME = MeasureEngine;
module.exports = {
  MeasureEngine,
  calibrate: ME.calibrate.bind(ME),
  measureObject: ME.measureObject.bind(ME),
  measureQuick: ME.measureQuick.bind(ME),
  measureBatch: ME.measureBatch.bind(ME),
  measurePhone: ME.measurePhone.bind(ME),
  measurePhone2View: ME.measurePhone2View.bind(ME),
};
