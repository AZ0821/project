/* ═══════════════════════════════════════════════════════
   PDF 引擎（PDF 六命令）
   - pdf.readText       提取文本（pdfjs-dist，ESM 动态 import）
   - pdf.merge          合并多个 PDF（pdf-lib）
   - pdf.split          拆分：每 N 页一个文件（pdf-lib）
   - pdf.extractPages   抽取指定页（pdf-lib）
   - pdf.toImages       页面转 PNG（pdfjs 渲染 + @napi-rs/canvas）
   - pdf.formFill       填写 AcroForm 表单域（pdf-lib）
   ═══════════════════════════════════════════════════════ */
"use strict";

const fs = require("fs");
const path = require("path");
const { PDFDocument } = require("pdf-lib");
const fontkit = require("@pdf-lib/fontkit");
const { createCanvas } = require("@napi-rs/canvas");

let _pdfjs = null;
async function getPdfjs() {
  if (_pdfjs) return _pdfjs;
  // Node 环境必须用 legacy 构建（主构建会抛 BaseException）
  _pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return _pdfjs;
}

/** getDocument 公共参数 */
function docParams(data) {
  const path = require("path");
  let stdFonts = undefined;
  try {
    const dir = path.dirname(require.resolve("pdfjs-dist/package.json"));
    stdFonts = path.join(dir, "standard_fonts") + "/";
  } catch (_) {}
  return { data, isEvalSupported: false, standardFontDataUrl: stdFonts };
}

/** 安全销毁 pdfjs 文档 */
function safeDestroy(doc) {
  try {
    if (doc && typeof doc.destroy === "function") doc.destroy();
  } catch (_) {}
}

/** 系统中文字体（表单 appearance 用；WinAnsi 编码不了汉字） */
const CJK_FONTS = [
  "C:/Windows/Fonts/simhei.ttf",
  "C:/Windows/Fonts/Deng.ttf",
  "C:/Windows/Fonts/msyh.ttf",
];
function findCjkFont() {
  for (const p of CJK_FONTS) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_) {}
  }
  return null;
}

/** 解析页码串："1,3,5-7" → [1,3,5,6,7]（1-based） */
function parsePages(s, maxPage) {
  const out = new Set();
  for (const part of String(s || "").split(/[,，;；]/)) {
    const p = part.trim();
    if (!p) continue;
    const m = p.match(/^(\d+)\s*[-–~]\s*(\d+)$/);
    if (m) {
      const a = Math.max(1, parseInt(m[1], 10));
      const b = Math.min(maxPage || 1e9, parseInt(m[2], 10));
      for (let i = a; i <= b; i++) out.add(i);
    } else if (/^\d+$/.test(p)) {
      const n = parseInt(p, 10);
      if (!maxPage || n <= maxPage) out.add(n);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** 解析附件/多路径参数 */
function splitPaths(s) {
  return String(s || "")
    .split(/[\r\n,;，；]+/)
    .map((x) => x.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

function assertFile(p, label) {
  const f = String(p || "").trim();
  if (!f) return { ok: false, error: (label || "文件") + "路径为空" };
  if (!fs.existsSync(f)) return { ok: false, error: (label || "文件") + "不存在: " + f };
  return { ok: true, path: f };
}

const PdfEngine = {
  /** 提取文本 */
  async readText(filePath, pages) {
    try {
      const chk = assertFile(filePath, "PDF");
      if (!chk.ok) return chk;
      const pdfjs = await getPdfjs();
      const data = new Uint8Array(fs.readFileSync(chk.path));
      const doc = await pdfjs.getDocument(docParams(data)).promise;
      const total = doc.numPages;
      const wanted = pages ? parsePages(pages, total) : Array.from({ length: total }, (_, i) => i + 1);
      const out = [];
      for (const n of wanted) {
        if (n < 1 || n > total) continue;
        const page = await doc.getPage(n);
        const tc = await page.getTextContent();
        const text = tc.items.map((it) => it.str).join("");
        out.push({ page: n, text });
      }
      safeDestroy(doc);
      return { ok: true, pages: out, pageCount: total, text: out.map((x) => x.text).join("\n") };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 合并多个 PDF */
  async merge(paths, outPath) {
    try {
      const list = Array.isArray(paths) ? paths : splitPaths(paths);
      if (list.length < 2) return { ok: false, error: "至少需要 2 个 PDF 文件" };
      const out = String(outPath || "").trim();
      if (!out) return { ok: false, error: "输出路径为空" };
      const merged = await PDFDocument.create();
      let pages = 0;
      for (const p of list) {
        const chk = assertFile(p, "PDF");
        if (!chk.ok) return chk;
        const src = await PDFDocument.load(fs.readFileSync(chk.path));
        const copied = await merged.copyPages(src, src.getPageIndices());
        copied.forEach((pg) => merged.addPage(pg));
        pages += copied.length;
      }
      const bytes = await merged.save();
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, bytes);
      return { ok: true, path: out, files: list.length, pages };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 拆分：每 N 页一个文件 */
  async split(filePath, outDir, every) {
    try {
      const chk = assertFile(filePath, "PDF");
      if (!chk.ok) return chk;
      const dir = String(outDir || "").trim();
      if (!dir) return { ok: false, error: "输出目录为空" };
      const n = Math.max(1, parseInt(every, 10) || 1);
      fs.mkdirSync(dir, { recursive: true });
      const src = await PDFDocument.load(fs.readFileSync(chk.path));
      const total = src.getPageCount();
      const base = path.basename(chk.path).replace(/\.pdf$/i, "");
      const files = [];
      for (let start = 0; start < total; start += n) {
        const doc = await PDFDocument.create();
        const idx = [];
        for (let i = start; i < Math.min(start + n, total); i++) idx.push(i);
        const copied = await doc.copyPages(src, idx);
        copied.forEach((pg) => doc.addPage(pg));
        const out = path.join(dir, `${base}_p${start + 1}-${start + idx.length}.pdf`);
        fs.writeFileSync(out, await doc.save());
        files.push({ path: out, from: start + 1, to: start + idx.length });
      }
      return { ok: true, files, count: files.length, pageCount: total };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 抽取指定页到新 PDF */
  async extractPages(filePath, pages, outPath) {
    try {
      const chk = assertFile(filePath, "PDF");
      if (!chk.ok) return chk;
      const out = String(outPath || "").trim();
      if (!out) return { ok: false, error: "输出路径为空" };
      const src = await PDFDocument.load(fs.readFileSync(chk.path));
      const total = src.getPageCount();
      const list = parsePages(pages, total);
      if (!list.length) return { ok: false, error: "页码无效: " + pages };
      const doc = await PDFDocument.create();
      const copied = await doc.copyPages(src, list.map((n) => n - 1));
      copied.forEach((pg) => doc.addPage(pg));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, await doc.save());
      return { ok: true, path: out, pages: list };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 页面转 PNG */
  async toImages(filePath, outDir, opts) {
    try {
      const chk = assertFile(filePath, "PDF");
      if (!chk.ok) return chk;
      const dir = String(outDir || "").trim();
      if (!dir) return { ok: false, error: "输出目录为空" };
      fs.mkdirSync(dir, { recursive: true });
      const o = opts || {};
      const scale = Math.max(0.2, Math.min(4, parseFloat(o.scale) || 2));
      const pdfjs = await getPdfjs();
      const data = new Uint8Array(fs.readFileSync(chk.path));
      const doc = await pdfjs.getDocument(docParams(data)).promise;
      const total = doc.numPages;
      const wanted = o.pages ? parsePages(o.pages, total) : Array.from({ length: total }, (_, i) => i + 1);
      const base = path.basename(chk.path).replace(/\.pdf$/i, "");
      const files = [];
      for (const n of wanted) {
        if (n < 1 || n > total) continue;
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const ctx = canvas.getContext("2d");
        await page.render({ canvasContext: ctx, viewport }).promise;
        const out = path.join(dir, `${base}_p${n}.png`);
        fs.writeFileSync(out, canvas.toBuffer("image/png"));
        files.push({ path: out, page: n });
      }
      safeDestroy(doc);
      return { ok: true, files, count: files.length, pageCount: total };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 填写 AcroForm 表单（data: {字段名: 值} 或 JSON 串） */
  async formFill(filePath, data, outPath) {
    try {
      const chk = assertFile(filePath, "PDF");
      if (!chk.ok) return chk;
      const out = String(outPath || "").trim();
      if (!out) return { ok: false, error: "输出路径为空" };
      let map = data;
      if (typeof map === "string") {
        try {
          map = JSON.parse(map);
        } catch (_) {
          return { ok: false, error: "表单数据不是合法 JSON" };
        }
      }
      if (!map || typeof map !== "object") return { ok: false, error: "表单数据为空" };
      const doc = await PDFDocument.load(fs.readFileSync(chk.path));
      // CJK：WinAnsi 编码不了汉字 → 嵌入系统中文字体做 appearance
      let cjk = null;
      const fontPath = findCjkFont();
      if (fontPath) {
        try {
          doc.registerFontkit(fontkit);
          cjk = await doc.embedFont(fs.readFileSync(fontPath));
        } catch (_) {
          cjk = null;
        }
      }
      const form = doc.getForm();
      const filled = [];
      for (const [name, val] of Object.entries(map)) {
        try {
          const f = form.getField(name);
          if (!f) continue;
          const cls = f.constructor.name;
          if (cls === "PDFDropdown" && typeof f.select === "function") {
            f.select(String(val));
          } else if (cls === "PDFCheckBox" && typeof f.check === "function") {
            if (val === true || val === "true" || val === 1 || val === "on") f.check();
            else f.uncheck();
          } else if (typeof f.setText === "function") {
            f.setText(String(val));
          }
          // 用 CJK 字体刷新外观（否则汉字 WinAnsi 抛错）
          if (cjk && typeof f.updateAppearances === "function") {
            try {
              f.updateAppearances(cjk);
            } catch (_) {}
          }
          filled.push(name);
        } catch (_) {}
      }
      if (!cjk) {
        try {
          form.updateFieldAppearances();
        } catch (_) {}
      }
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, await doc.save());
      return { ok: true, path: out, filled, count: filled.length };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 列出表单域（调试/向导用） */
  async listFields(filePath) {
    try {
      const chk = assertFile(filePath, "PDF");
      if (!chk.ok) return chk;
      const doc = await PDFDocument.load(fs.readFileSync(chk.path));
      const form = doc.getForm();
      const fields = form.getFields().map((f) => ({
        name: f.getName(),
        type: f.constructor.name,
      }));
      return { ok: true, fields, count: fields.length };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 图片合成 PDF（1.12.178）：多张图片 → 单个 PDF */
  async imagesToPdf(paths, out, opts) {
    try {
      const { PDFDocument } = require("pdf-lib");
      const fs2 = require("fs");
      const path2 = require("path");
      // 解析路径列表（逗号/换行分隔）
      const list = String(paths || "").split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
      if (!list.length) return { ok: false, error: "请指定图片路径（逗号分隔或换行分隔）" };
      const outPath = String(out || "").trim();
      if (!outPath) return { ok: false, error: "请指定输出 PDF 路径" };
      const pageWidth = Number(opts && opts.pageWidth) || 0;
      const pageHeight = Number(opts && opts.pageHeight) || 0;
      const fit = String(opts && opts.fit || "contain"); // contain=自适应 contain=等比缩放适配
      const pdf = await PDFDocument.create();
      let added = 0;
      for (const p of list) {
        if (!fs2.existsSync(p)) return { ok: false, error: "图片不存在: " + p };
        const ext = path2.extname(p).toLowerCase();
        let img;
        try {
          const buf = fs2.readFileSync(p);
          if (ext === ".png") img = await pdf.embedPng(buf);
          else if (ext === ".jpg" || ext === ".jpeg") img = await pdf.embedJpg(buf);
          else return { ok: false, error: "不支持的图片格式（仅 PNG/JPG）: " + ext };
        } catch (e) {
          return { ok: false, error: "图片加载失败: " + p + " (" + (e && e.message) + ")" };
        }
        // 页面尺寸：指定 > 图片原始 > A4
        let pw = pageWidth || img.width;
        let ph = pageHeight || img.height;
        if (fit === "a4") { pw = 595; ph = 842; } // A4 pt
        const page = pdf.addPage([pw, ph]);
        if (fit === "contain" || fit === "a4") {
          // 等比缩放适配
          const scale = Math.min(pw / img.width, ph / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
        } else {
          // stretch=拉伸填满
          page.drawImage(img, { x: 0, y: 0, width: pw, height: ph });
        }
        added++;
      }
      const outBuf = await pdf.save();
      const dir = path2.dirname(path2.resolve(outPath));
      if (!fs2.existsSync(dir)) fs2.mkdirSync(dir, { recursive: true });
      fs2.writeFileSync(outPath, outBuf);
      return { ok: true, path: outPath, count: added, size: outBuf.length };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },
};

async function pdfToImages(filePath, pageRange) {
  const outDir = require("path").join(require("os").tmpdir(), "pdf2md_" + Date.now());
  require("fs").mkdirSync(outDir, { recursive: true });
  let pages = pageRange;
  if (typeof pageRange === 'string' && pageRange.trim()) {
    // 解析页码范围 "1-5" 或 "1,3,5"
    const parts = pageRange.split(',');
    pages = [];
    for (const p of parts) {
      const m = p.trim().match(/^(\d+)-(\d+)$/);
      if (m) {
        for (let i = parseInt(m[1]); i <= parseInt(m[2]); i++) pages.push(i);
      } else {
        const n = parseInt(p.trim());
        if (!isNaN(n)) pages.push(n);
      }
    }
  }
  const r = await PdfEngine.toImages(filePath, outDir, { pages: pages || undefined });
  if (r && r.ok && r.files) return r.files.map(f => f.path);
  return [];
}

module.exports = { PdfEngine, pdfToImages };
