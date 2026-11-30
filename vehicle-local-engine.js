/* ═══════════════════════════════════════════════════════
   车辆本地图像分析引擎 · vehicle-local-engine.js
   纯本地算法，无需大模型/联网
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");

/** 读取 PNG/JPG 为 RGBA 像素矩阵（借助 Electron nativeImage） */
function loadPixels(imagePath) {
  try {
    const { nativeImage } = require("electron");
    const img = nativeImage.createFromPath(imagePath);
    if (img.isEmpty()) return null;
    const size = img.getSize();
    const bitmap = img.toBitmap();
    return { width: size.width, height: size.height, data: bitmap };
  } catch (_) {}
  // 纯 JS PNG 解码（仅支持 8-bit RGBA PNG）
  try {
    const buf = fs.readFileSync(imagePath);
    if (buf[0] === 0x89 && buf[1] === 0x50) {
      let pos = 8, width = 0, height = 0;
      const idat = [];
      while (pos < buf.length) {
        const len = buf.readUInt32BE(pos); const type = buf.toString("ascii", pos + 4, pos + 8);
        if (type === "IHDR") { width = buf.readUInt32BE(pos + 8); height = buf.readUInt32BE(pos + 12); }
        if (type === "IDAT") idat.push(buf.slice(pos + 8, pos + 8 + len));
        if (type === "IEND") break;
        pos += 12 + len;
      }
      const zlib = require("zlib");
      const raw = zlib.inflateSync(Buffer.concat(idat));
      const bpp = 4, stride = width * bpp;
      const data = Buffer.alloc(width * height * bpp);
      let prev = Buffer.alloc(stride);
      for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const line = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        for (let x = 0; x < stride; x++) {
          const a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
          let v = line[x];
          if (filter === 1) v = (v + a) & 255;
          else if (filter === 2) v = (v + b) & 255;
          else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
          else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
          data[y * stride + x] = v;
        }
        prev = line;
      }
      return { width, height, data };
    }
  } catch (_) {}
  return null;
}

/** 灰度化 */
function toGray(px) {
  const { width, height, data } = px;
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    gray[i] = (data[o] * 299 + data[o + 1] * 587 + data[o + 2] * 114) / 1000;
  }
  return { width, height, data: gray };
}

/** Sobel 边缘检测 */
function sobelEdge(gray) {
  const { width, height, data } = gray;
  const edges = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx = -data[i - width - 1] - 2 * data[i - 1] - data[i + width - 1] + data[i - width + 1] + 2 * data[i + 1] + data[i + width + 1];
      const gy = -data[i - width - 1] - 2 * data[i - width] - data[i - width + 1] + data[i + width - 1] + 2 * data[i + width] + data[i + width + 1];
      edges[i] = Math.min(255, Math.sqrt(gx * gx + gy * gy));
    }
  }
  return { width, height, data: edges };
}

/** ── ① 车牌识别：OCR + 正则 ── */
async function recognizePlate(imagePath) {
  // 优先用本地 OCR 引擎（Windows OCR）
  try {
    const OcrLocal = require("./ocr-local-engine.js");
    const r = await OcrLocal.recognizePlate(imagePath);
    if (r.ok && r.plate) return { ok: true, plate: r.plate, engine: r.engine || "local-ocr", text: r.text };
    if (r.ok && r.text) {
      const m = String(r.text).match(/[A-HJ-NP-Z][A-HJ-NP-Z0-9]{5,6}/);
      if (m) return { ok: true, plate: m[0], engine: "local-ocr-loose", text: r.text };
    }
  } catch (_) {}
  // 降级到 OcrVendor（外部 API）
  const _plateRe = /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-HJ-NP-Z][A-HJ-NP-Z0-9]{4,5}[A-HJ-NP-Z0-9挂学警港澳]|苏[A-HJ-NP-Z][A-HJ-NP-Z0-9]{5}/;
  try {
    const OcrVendor = require("./ocr-vendor.js");
    const profiles = OcrVendor.listProfiles();
    const profName = profiles && profiles.length ? profiles[0].name : "";
    if (profName) {
      const r = await OcrVendor.runTask({ profile: profName, task: "basicGeneral", img: imagePath, timeout: 15000 });
      if (r && r.ok && r.text) {
        const m = String(r.text).match(_plateRe);
        if (m) return { ok: true, plate: m[0], engine: "ocr:" + profName };
      }
    }
  } catch (_) {}
  return { ok: false, plate: "", error: "OCR 未识别到车牌" };
}

/** ── ② 车身颜色：K-Means 主色提取 ── */
function analyzeColor(imagePath) {
  const px = loadPixels(imagePath);
  if (!px) return { ok: false, color: "", error: "图片加载失败" };
  const { width, height, data } = px;
  // 取中央区域（车身通常居中）
  const cx = Math.floor(width * 0.3), cy = Math.floor(height * 0.3);
  const cw = Math.floor(width * 0.4), ch = Math.floor(height * 0.4);
  const pixels = [];
  for (let y = cy; y < cy + ch; y += 2) {
    for (let x = cx; x < cx + cw; x += 2) {
      const o = (y * width + x) * 4;
      pixels.push([data[o], data[o + 1], data[o + 2]]);
    }
  }
  if (!pixels.length) return { ok: false, color: "", error: "无有效像素" };
  // K-Means (k=3, 5 iterations)
  let centroids = [pixels[0], pixels[Math.floor(pixels.length / 2)], pixels[pixels.length - 1]];
  for (let iter = 0; iter < 5; iter++) {
    const clusters = [[], [], []];
    for (const p of pixels) {
      let minD = Infinity, minI = 0;
      for (let c = 0; c < 3; c++) {
        const d = (p[0] - centroids[c][0]) ** 2 + (p[1] - centroids[c][1]) ** 2 + (p[2] - centroids[c][2]) ** 2;
        if (d < minD) { minD = d; minI = c; }
      }
      clusters[minI].push(p);
    }
    for (let c = 0; c < 3; c++) {
      if (clusters[c].length) {
        centroids[c] = [0, 1, 2].map(j => Math.round(clusters[c].reduce((s, p) => s + p[j], 0) / clusters[c].length));
      }
    }
  }
  // 取最大簇的主色
  const clusters = [[], [], []];
  for (const p of pixels) {
    let minD = Infinity, minI = 0;
    for (let c = 0; c < 3; c++) {
      const d = (p[0] - centroids[c][0]) ** 2 + (p[1] - centroids[c][1]) ** 2 + (p[2] - centroids[c][2]) ** 2;
      if (d < minD) { minD = d; minI = c; }
    }
    clusters[minI].push(p);
  }
  let maxI = 0, maxN = 0;
  for (let c = 0; c < 3; c++) { if (clusters[c].length > maxN) { maxN = clusters[c].length; maxI = c; } }
  const [r, g, b] = centroids[maxI];
  return { ok: true, color: rgbToColorName(r, g, b), rgb: { r, g, b } };
}

/** RGB → 颜色名 */
function rgbToColorName(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), v = max / 255, s = max === 0 ? 0 : (max - min) / max;
  if (v < 0.25 || max < 50) return "黑色";
  if (v > 0.85 && s < 0.15) return "白色";
  if (s < 0.12) return v > 0.55 ? "银色" : "灰色";
  // HSV hue
  let h = 0;
  if (max === r) h = 60 * (((g - b) / (max - min)) % 6);
  else if (max === g) h = 60 * ((b - r) / (max - min) + 2);
  else h = 60 * ((r - g) / (max - min) + 4);
  if (h < 0) h += 360;
  if (h < 15 || h >= 345) return "红色";
  if (h < 45) return "橙色";
  if (h < 70) return "黄色";
  if (h < 160) return "绿色";
  if (h < 260) return "蓝色";
  if (h < 310) return "紫色";
  return "粉色";
}

/** ── ③ 是否全景：车体占比 + 宽高比 ── */
function detectPanoramic(imagePath) {
  const px = loadPixels(imagePath);
  if (!px) return { ok: false, isPanoramic: false, error: "图片加载失败" };
  const { width, height, data } = px;
  const ratio = width / height;
  // 天空检测：图片顶部是否有大片蓝/灰色天空（全景照特征）
  let skyPixels = 0, skyTotal = 0;
  for (let y = 0; y < height * 0.25; y += 3) {
    for (let x = 0; x < width; x += 3) {
      const o = (y * width + x) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      // 天空特征：蓝色通道高或整体亮度高
      if (b > r + 10 || (r + g + b) / 3 > 160) skyPixels++;
      skyTotal++;
    }
  }
  const skyRatio = skyTotal > 0 ? skyPixels / skyTotal : 0;
  // 车身中央密度：车身占中央区域的比例
  let bodyCount = 0, bodyTotal = 0;
  for (let y = Math.floor(height * 0.3); y < height * 0.8; y += 3) {
    for (let x = Math.floor(width * 0.15); x < width * 0.85; x += 3) {
      const o = (y * width + x) * 4;
      const bright = (data[o] + data[o + 1] + data[o + 2]) / 3;
      if (bright < 120) bodyCount++;
      bodyTotal++;
    }
  }
  const bodyRatio = bodyTotal > 0 ? bodyCount / bodyTotal : 0;
  // 天空占比 > 0.25 → 全景（含环境）
  const isPanoramic = skyRatio > 0.25 || ratio > 2.2;
  return { ok: true, isPanoramic, skyRatio: Math.round(skyRatio * 100) / 100, bodyRatio: Math.round(bodyRatio * 100) / 100, ratio: Math.round(ratio * 100) / 100 };

}

/** ── ④ 是否 45° 拍摄：对称性 + 透视线分析 ── */
function detect45Degree(imagePath) {
  const px = loadPixels(imagePath);
  if (!px) return { ok: false, is45Degree: false, error: "图片加载失败" };
  const { width, height } = px;
  const gray = toGray(px);
  // ① 左右对称性
  const mid = Math.floor(width / 2);
  let symDiff = 0, symCount = 0;
  for (let y = 0; y < height; y += 3) {
    for (let x = 0; x < mid; x += 3) {
      const l = gray.data[y * width + x];
      const r = gray.data[y * width + (width - 1 - x)];
      symDiff += Math.abs(l - r);
      symCount++;
    }
  }
  const symmetry = symCount > 0 ? 1 - (symDiff / symCount / 255) : 0.5;
  // ② 车体长宽比（边缘包围盒）
  const edges = sobelEdge(gray);
  let l = width, r = 0, t = height, b = 0, cnt = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      if (edges.data[y * width + x] > 60) {
        cnt++;
        if (x < l) l = x; if (x > r) r = x;
        if (y < t) t = y; if (y > b) b = y;
      }
    }
  }
  const bodyW = cnt > 0 ? (r - l) : width * 0.5;
  const bodyH = cnt > 0 ? (b - t) : height * 0.5;
  const bodyRatio = bodyH > 0 ? bodyW / bodyH : 2;
  // ③ 透线条收敛度（简化：水平边缘线的角度方差）
  const rowsWithEdges = [];
  for (let y = 0; y < height; y += 4) {
    let rowCnt = 0;
    for (let x = 0; x < width; x += 4) { if (edges.data[y * width + x] > 60) rowCnt++; }
    if (rowCnt > 3) rowsWithEdges.push(y);
  }
  // 判定评分
  const symScore = (symmetry > 0.15 && symmetry < 0.65) ? 0.35 : 0;
  const ratioScore = (bodyRatio > 1.1 && bodyRatio < 1.9) ? 0.35 : 0;
  const edgeScore = (cnt > 20) ? 0.15 : 0;
  const aspectScore = (width / height > 0.6 && width / height < 1.8) ? 0.15 : 0;
  const score = symScore + ratioScore + edgeScore + aspectScore;
  return {
    ok: true,
    is45Degree: score > 0.55,
    score: Math.round(score * 100) / 100,
    symmetry: Math.round(symmetry * 100) / 100,
    bodyRatio: Math.round(bodyRatio * 100) / 100,
    angle: symmetry > 0.7 ? 0 : symmetry < 0.25 ? 90 : 45,
  };
}

/** ── ⑤ 改装痕迹：边缘异常 + 色块不均匀 ── */
function detectModification(imagePath) {
  const px = loadPixels(imagePath);
  if (!px) return { ok: false, hasModification: false, error: "图片加载失败" };
  const { width, height, data } = px;
  const gray = toGray(px);
  const edges = sobelEdge(gray);
  // 检测异常密集边缘区域（改装通常产生额外边缘）
  const blockSize = 32;
  let anomalyBlocks = 0, totalBlocks = 0;
  for (let by = 0; by < height - blockSize; by += blockSize) {
    for (let bx = 0; bx < width - blockSize; bx += blockSize) {
      let edgeSum = 0;
      for (let y = by; y < by + blockSize; y++) {
        for (let x = bx; x < bx + blockSize; x++) {
          edgeSum += edges.data[y * width + x];
        }
      }
      const avgEdge = edgeSum / (blockSize * blockSize);
      totalBlocks++;
      if (avgEdge > 45) anomalyBlocks++;
    }
  }
  const anomalyRatio = totalBlocks > 0 ? anomalyBlocks / totalBlocks : 0;
  // 色彩不均匀检测（仅车身中央区域）
  const colorVar = detectColorVariance(data, width, height);
  // 提高阈值：只有明显异常才判定改装
  const hasModification = anomalyRatio > 0.5 && colorVar > 0.6;
  return { ok: true, hasModification, anomalyRatio: Math.round(anomalyRatio * 100) / 100, colorVariance: Math.round(colorVar * 100) / 100 };
}

/** 色彩方差（0-1，越大越不均匀） */
function detectColorVariance(data, width, height) {
  const samples = [];
  for (let y = Math.floor(height * 0.3); y < height * 0.7; y += 4) {
    for (let x = Math.floor(width * 0.2); x < width * 0.8; x += 4) {
      const o = (y * width + x) * 4;
      samples.push([data[o], data[o + 1], data[o + 2]]);
    }
  }
  if (samples.length < 3) return 0;
  const avg = [0, 1, 2].map(j => samples.reduce((s, p) => s + p[j], 0) / samples.length);
  const variance = samples.reduce((s, p) => s + (p[0] - avg[0]) ** 2 + (p[1] - avg[1]) ** 2 + (p[2] - avg[2]) ** 2, 0) / samples.length;
  return Math.min(1, variance / 15000);
}

/** ── ⑥ 损伤检测：划痕 + 凹陷纹理 ── */
function detectDamage(imagePath) {
  const px = loadPixels(imagePath);
  if (!px) return { ok: false, hasDamage: false, error: "图片加载失败" };
  const { width, height } = px;
  const gray = toGray(px);
  const edges = sobelEdge(gray);
  // 只分析车身中央区域（排除背景：天空/建筑/椅子等）
  const cx0 = Math.floor(width * 0.2), cx1 = Math.floor(width * 0.8);
  const cy0 = Math.floor(height * 0.3), cy1 = Math.floor(height * 0.85);
  let scratchCount = 0;
  const blockSize = 24;
  for (let by = cy0; by < cy1 - blockSize; by += blockSize) {
    for (let bx = cx0; bx < cx1 - blockSize; bx += blockSize) {
      let edgeSum = 0, maxEdge = 0;
      for (let y = by; y < by + blockSize; y++) {
        for (let x = bx; x < bx + blockSize; x++) {
          const e = edges.data[y * width + x];
          edgeSum += e;
          if (e > maxEdge) maxEdge = e;
        }
      }
      const avg = edgeSum / (blockSize * blockSize);
      if (maxEdge > 180 && avg < 25) scratchCount++;
    }
  }
  let dentCount = 0;
  for (let y = cy0 + blockSize; y < cy1 - blockSize; y += blockSize) {
    for (let x = cx0 + blockSize; x < cx1 - blockSize; x += blockSize) {
      const center = gray.data[y * width + x];
      const top = gray.data[(y - blockSize) * width + x];
      const bottom = gray.data[(y + blockSize) * width + x];
      const left = gray.data[y * width + (x - blockSize)];
      const right = gray.data[y * width + (x + blockSize)];
      const avg = (top + bottom + left + right) / 4;
      if (Math.abs(center - avg) > 70) dentCount++;
    }
  }
  // 大幅提高阈值：背景边缘不应该被识别为损伤
  // 车身反光会造成明暗突变，需要更高阈值
  const hasDamage = scratchCount > 20 || dentCount > 80;
  return { ok: true, hasDamage, scratchCount, dentCount, damageDesc: hasDamage ? `检测到 ${scratchCount} 处疑似划痕，${dentCount} 处疑似凹陷` : "" };
}

/** ── ⑦ 车标匹配（模板库） ── */
function matchBrand(imagePath) {
  // 本地模板匹配需要车标图库，先用简化轮廓分析
  const px = loadPixels(imagePath);
  if (!px) return { ok: false, brand: "", error: "图片加载失败" };
  // 尝试读取车标模板库
  const tplDir = path.join(__dirname, "vehicle-logos");
  if (!fs.existsSync(tplDir)) {
    return { ok: true, brand: "", error: "车标图库未配置（vehicle-logos 目录不存在）" };
  }
  // 简化：返回图库列表让用户确认
  const logos = fs.readdirSync(tplDir).filter(f => /\.(png|jpg)$/i.test(f));
  return { ok: true, brand: "", error: `图库含 ${logos.length} 个车标，需配置匹配算法` };
}

/** ── 综合分析（本地版全部 7 项） ── */
async function analyzeLocal(imagePath) {
  const [plate, color, pano, deg45, mod, damage] = await Promise.all([
    recognizePlate(imagePath),
    Promise.resolve(analyzeColor(imagePath)),
    Promise.resolve(detectPanoramic(imagePath)),
    Promise.resolve(detect45Degree(imagePath)),
    Promise.resolve(detectModification(imagePath)),
    Promise.resolve(detectDamage(imagePath)),
  ]);
  return {
    ok: true,
    plate: plate.plate || "",
    color: color.color || "",
    isPanoramic: !!pano.isPanoramic,
    is45Degree: !!deg45.is45Degree,
    hasModification: !!mod.hasModification,
    hasDamage: !!damage.hasDamage,
    damageDesc: damage.damageDesc || "",
  };
}

module.exports = {
  recognizePlate,
  analyzeColor,
  detectPanoramic,
  detect45Degree,
  detectModification,
  detectDamage,
  matchBrand,
  analyzeLocal,
};
