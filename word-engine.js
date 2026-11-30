/* ═══════════════════════════════════════════════════════
   Word 文件引擎（纯 JS，免装 Office）
   - create          新建 docx（docx 库）
   - readText        提取全文（mammoth）
   - writeText       写全文（重建 docx）
   - templateFill    ${var} 模板填充（docx 库）
   - convert         docx→txt/html（mammoth）
   - exportImages    导出内嵌图片
   ═══════════════════════════════════════════════════════ */
"use strict";

const fs = require("fs");
const path = require("path");
const mammoth = require("mammoth");
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
} = require("docx");

function assertFile(p, label) {
  const f = String(p || "").trim();
  if (!f) return { ok: false, error: (label || "文件") + "路径为空" };
  if (!fs.existsSync(f)) return { ok: false, error: (label || "文件") + "不存在: " + f };
  return { ok: true, path: f };
}

/** 文本 → docx 段落数组（按换行分段） */
function textToParagraphs(text, opts) {
  const o = opts || {};
  const lines = String(text == null ? "" : text).split(/\r?\n/);
  return lines.map((line) => {
    const p = new Paragraph({
      children: [new TextRun({ text: line, bold: !!o.bold, size: o.size ? o.size * 2 : undefined })],
      alignment: o.align === "center" ? AlignmentType.CENTER : o.align === "right" ? AlignmentType.RIGHT : undefined,
    });
    return p;
  });
}

const WordEngine = {
  /** 新建空白 docx（可带初始文本） */
  async create(outPath, text) {
    try {
      const out = String(outPath || "").trim();
      if (!out) return { ok: false, error: "输出路径为空" };
      const doc = new Document({
        sections: [{ children: textToParagraphs(text || "") }],
      });
      const buf = await Packer.toBuffer(doc);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, buf);
      return { ok: true, path: out, size: buf.length };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 提取全文文本 */
  async readText(filePath) {
    try {
      const c = assertFile(filePath, "文档");
      if (!c.ok) return c;
      const r = await mammoth.extractRawText({ path: c.path });
      const text = r.value || "";
      return { ok: true, text, length: text.length, detail: `${text.length} 字` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 写全文（覆盖，按换行分段） */
  async writeText(filePath, text) {
    try {
      const c = assertFile(filePath, "文档");
      if (!c.ok) return c;
      const doc = new Document({
        sections: [{ children: textToParagraphs(text || "") }],
      });
      const buf = await Packer.toBuffer(doc);
      fs.writeFileSync(c.path, buf);
      return { ok: true, path: c.path, size: buf.length, detail: `已写入 ${String(text || "").length} 字` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 模板填充：替换 ${var} 占位（输出到新文件） */
  async templateFill(filePath, vars, outPath) {
    try {
      const c = assertFile(filePath, "模板");
      if (!c.ok) return c;
      const out = String(outPath || "").trim();
      if (!out) return { ok: false, error: "输出路径为空" };
      const map = typeof vars === "string" ? JSON.parse(vars) : vars || {};
      const r = await mammoth.extractRawText({ path: c.path });
      let text = r.value || "";
      let filled = 0;
      text = text.replace(/\$\{([^}]+)\}/g, (mm, name) => {
        const key = String(name).trim();
        if (map[key] !== undefined) {
          filled++;
          return String(map[key]);
        }
        return mm;
      });
      const doc = new Document({
        sections: [{ children: textToParagraphs(text) }],
      });
      const buf = await Packer.toBuffer(doc);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, buf);
      return { ok: true, path: out, filled, detail: `填充 ${filled} 处 → ${out}` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** docx → txt / html */
  async convert(filePath, outPath, format) {
    try {
      const c = assertFile(filePath, "文档");
      if (!c.ok) return c;
      const out = String(outPath || "").trim();
      if (!out) return { ok: false, error: "输出路径为空" };
      const fmt = String(format || "txt").toLowerCase();
      fs.mkdirSync(path.dirname(out), { recursive: true });
      if (fmt === "html") {
        const r = await mammoth.convertToHtml({ path: c.path });
        fs.writeFileSync(out, r.value || "", "utf8");
      } else {
        const r = await mammoth.extractRawText({ path: c.path });
        fs.writeFileSync(out, r.value || "", "utf8");
      }
      return { ok: true, path: out, format: fmt };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 导出内嵌图片（mammoth 会转 base64 img）——直接解 docx zip 提 image/ */
  async exportImages(filePath, outDir) {
    try {
      const c = assertFile(filePath, "文档");
      if (!c.ok) return c;
      const dir = String(outDir || "").trim();
      if (!dir) return { ok: false, error: "输出目录为空" };
      fs.mkdirSync(dir, { recursive: true });
      // docx = zip；用 mammoth 的 JSZip（依赖自带）
      let JSZip = null;
      try {
        JSZip = require("jszip");
      } catch (_) {
        try {
          JSZip = require("mammoth/lib/jszip");
        } catch (_) {
          return { ok: false, error: "jszip 不可用" };
        }
      }
      const zip = await JSZip.loadAsync(fs.readFileSync(c.path));
      const files = [];
      for (const name of Object.keys(zip.files)) {
        if (!/^word\/media\//i.test(name) || zip.files[name].dir) continue;
        const data = await zip.files[name].async("nodebuffer");
        const base = path.basename(name).replace(/[\\/:*?"<>|]/g, "_");
        const p = path.join(dir, base);
        fs.writeFileSync(p, data);
        files.push({ path: p, size: data.length });
      }
      return { ok: true, count: files.length, files };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },
};

module.exports = { WordEngine };
