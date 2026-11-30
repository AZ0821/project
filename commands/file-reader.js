/* ═══ Word/PDF 文件读取工具（COM→PDF→文本提取）═══ */
"use strict";

/**
 * 读取 Word/PDF 文件文本
 * - .docx → mammoth 快速提取
 * - .doc/.pdf → COM→PDF→PdfEngine（必要时）
 * 依赖通过 ctx 传入: { fs, WordEngine, WordAppEngine, PdfEngine }
 */
async function readDocText(fp, ctx) {
  const { fs, WordEngine, WordAppEngine, PdfEngine } = ctx;
  const isDocx = /\.docx$/.test(fp);
  
  // .docx → mammoth 快速提取
  if (isDocx && WordEngine) {
    try {
      const r = await WordEngine.readText(fp);
      if (r.ok) return r;
    } catch (_e) {}
  }
  
  // PDF → PdfEngine 直接提取
  if (/\.pdf$/i.test(fp) && PdfEngine) {
    try {
      const r = await PdfEngine.readText(fp);
      if (r.ok) return { ok: true, text: r.text || r.value || "", length: (r.text || r.value || "").length };
    } catch (_e) {}
  }
  
  // Word COM → PDF → 文本提取（.doc 兜底）
  if (WordAppEngine) {
    try {
      const _tmpId = "__rd_" + Date.now();
      const _tmpPdf = fp.replace(/\.[^.]+$/, "") + "_rdTmp.pdf";
      const wr = await WordAppEngine.open(_tmpId, fp);
      if (wr && wr.ok !== false) {
        const pr = await WordAppEngine.toPdf(_tmpId, _tmpPdf);
        await WordAppEngine.close(_tmpId, false);
        if (pr && pr.ok && fs.existsSync(_tmpPdf) && PdfEngine) {
          const rt = await PdfEngine.readText(_tmpPdf);
          try { fs.unlinkSync(_tmpPdf); } catch (_e) {}
          if (rt && rt.ok) return { ok: true, text: rt.text || rt.value || "", length: (rt.text || rt.value || "").length };
        }
      }
    } catch (_e) {}
  }
  
  // 最后兜底：mammoth（即使 .doc 也试一次）
  if (WordEngine) {
    try {
      const r = await WordEngine.readText(fp);
      return r;
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  }
  
  return { ok: false, error: "无法读取文件: " + fp };
}

module.exports = { readDocText };
