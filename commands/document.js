/* ═══ 文档域命令模块（与浏览器域完全隔离）═══
   word.* / pdf.* / compare.* / bid.* / tender.*
   禁止依赖浏览器扩展桥、CDP、浏览器会话
   ═══════════════════════════════════════════════════ */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawn, exec, execSync } = require("child_process");
const { WordEngine } = require("../word-engine.js");
const WordAppEngine = require("../word-app-engine.js").WordAppEngine || require("../word-app-engine.js");
const PdfEngine = require("../pdf-engine.js").PdfEngine || require("../pdf-engine.js");
const DiffCore = require("../diff-core.js");
const { extract: tenderExtract } = require("../tender-nlp-engine.js");
const LlmEngine = require("../llm-engine.js");
const { _cmpReportPath, buildTenderReport } = require("./utils.js");
const { readDocText } = require("./file-reader.js");

module.exports = {
  "bid.extractRequirements": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const filePath = String(V("filePath", "") || "").trim();
      if (!filePath) return { ok: false, error: "招标文件路径不能为空" };
      let text = "";
      const ext = filePath.toLowerCase().split(".").pop();
      if (ext === "pdf") {
        const r = await PdfEngine.readText(filePath);
        if (!r.ok) return { ok: false, error: "读取PDF失败: " + r.error };
        text = r.text || r.value || "";
      } else {
        const r = await WordEngine.readText(filePath);
        if (!r.ok) return { ok: false, error: "读取文件失败(" + filePath + "): " + r.error };
        text = r.text || "";
      }
      const varName = String(V("var", "requirements") || "requirements");
      const profile = String(V("profile", "") || "").trim();
      try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'BID-EXTRACT: profile=' + JSON.stringify(profile) + ' filePath=' + filePath + ' inputs=' + JSON.stringify(Object.keys(ins)) + '\\r\\n'); } catch(_e) {}
      let result = null;
      let engine = "本地NLP";
      try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'BID-PRE-LLM: profile=' + JSON.stringify(profile) + ' textLen=' + text.length + '\\r\\n'); } catch(_e) {}
      if (profile) {
        try {
          const prompt = "你是资深招投标专家。请从以下招标文件文本中提取所有要求条款，严格按以下11个分类归类：\n" +
            "1. 资格审查要求\n2. 废标/无效条款\n3. 评分办法/评标办法\n4. 非标/特殊要求\n5. 技术要求\n6. 商务要求\n7. 报价要求\n8. 投标文件编制要求\n9. 保证金/担保\n10. 合同/法律条款\n11. 开标/定标\n\n" +
            "对每条要求输出JSON数组，每项格式：\n" +
            "{\"category\":\"分类名\",\"page\":\"页码或序号\",\"summary\":\"分析整理的要求（20字内精炼概括）\",\"original\":\"招标文件原文（完整摘录）\",\"extra\":\"附加信息（废标项true/false、触发后果、权重分值等）\",\"confidence\":80}\n\n" +
            "每类还需输出总体要求摘要（200字内，用①②③编号列出要点）。\n" +
            "输出JSON格式：{\"summary\":{\"分类名\":\"总体要求摘要\"},\"items\":[...]}\n\n" +
            "只返回JSON，不要其他文字。招标文件内容：\n\n" + text.slice(0, 15000);
          const lr = await LlmEngine.runChat({ profile, message: prompt, model: String(V("model", "") || ""), timeoutMs: 180000 });
          try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'BID-LLM: ok=' + (lr && lr.ok) + ' valueLen=' + (lr && lr.value ? String(lr.value).length : 0) + ' error=' + (lr && lr.error || 'none') + ' valuePreview=' + String(lr && lr.value || '').slice(0, 300) + '\\r\\n'); } catch(_e) {}
          if (lr.ok && lr.value) {
            try {
              const jsonStr = String(lr.value).match(/\{[\s\S]*\}/);
              if (jsonStr) {
                const parsed = JSON.parse(jsonStr[0]);
                const items = parsed.items || parsed.requirements || [];
                if (Array.isArray(items) && items.length) {
                  const byCat = {};
                  for (const item of items) {
                    const cat = item.category || "技术要求";
                    byCat[cat] = (byCat[cat] || 0) + 1;
                  }
                  result = {
                    ok: true,
                    requirements: items.map((x) => ({
                      category: x.category || "技术要求",
                      text: x.summary || x.text || "",
                      original: x.original || x.text || "",
                      page: x.page || "",
                      extra: x.extra || "",
                      keywords: [],
                      confidence: x.confidence || 80,
                      entities: {},
                    })),
                    count: items.length,
                    byCategory: byCat,
                    catSummaries: parsed.summary || {},
                    summary: "大模型提取 " + items.length + " 条要求",
                  };
                  engine = "大模型语义提取";
                }
              }
            } catch (_pe) { try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'BID-LLM-PARSE-ERROR: ' + String(_pe) + '\\r\\n'); } catch(_e2) {} }
          }
        } catch (_le) { try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'BID-LLM-ERROR: ' + String(_le) + '\\r\\n'); } catch(_e2) {} }
      }
      if (!result) {
        result = nlpExtract(text, {});
        engine = "本地NLP";
      }
      let reportPath = String(V("reportPath", "") || "").trim();
      if (reportPath) {
        try {
          const dir = path.dirname(reportPath);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          if (!/\.html?$/i.test(reportPath)) reportPath += ".html";
          const html = buildTenderReport(result, filePath, engine);
          fs.writeFileSync(reportPath, html, "utf8");
        } catch (_e) {}
      }
      return {
        ok: true,
        detail: "[" + engine + "] " + result.summary + (reportPath ? " · 报告已生成" : ""),
        vars: {
          [varName]: JSON.stringify(result.requirements),
          [varName + "_count"]: result.count,
          [varName + "_byCategory"]: result.byCategory,
        },
        reportPath: reportPath || undefined,
      };
  },

  "tender.extractLocal": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const filePath = String(V("file", "") || "").trim();
      if (!filePath) return { ok: false, error: "文件路径不能为空" };
      let text = "";
      const ext = filePath.toLowerCase().split(".").pop();
      if (ext === "pdf") {
        const r = await PdfEngine.readText(filePath);
        if (!r.ok) return { ok: false, error: "读取PDF失败: " + r.error };
        text = r.text || r.value || "";
      } else {
        const r = await WordEngine.readText(filePath);
        if (!r.ok) return { ok: false, error: "读取文件失败(" + filePath + "): " + r.error };
        text = r.text || "";
      }
      const catsRaw = String(V("categories", "") || "").trim();
      const categories = catsRaw ? catsRaw.split(/[,，、;；]/).map((c) => c.trim()).filter(Boolean) : null;
      const minConf = Math.max(0, Math.min(100, Number(V("minConfidence", 30)) || 30));
      const varName = String(V("var", "tenderReqs") || "tenderReqs");
      const result = tenderExtract(text, { categories, minConfidence: minConf });
      // HTML 报告
      let reportPath = String(V("reportPath", "") || "").trim();
      if (reportPath) {
        try {
          // 自动创建目录
          const dir = path.dirname(reportPath);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          // 如果没有 .html 后缀，自动补全
          if (!/\.html?$/i.test(reportPath)) reportPath += ".html";
          const html = buildTenderReport(result, filePath);
          fs.writeFileSync(reportPath, html, "utf8");
        } catch (_e) {}
      }
      return {
        ok: true,
        detail: result.summary + (reportPath ? " · 报告已生成" : ""),
        vars: {
          [varName]: JSON.stringify(result.requirements),
          [varName + "_count"]: result.count,
          [varName + "_byCategory"]: result.byCategory,
        },
        reportPath: reportPath || undefined,
      };
  },

  "compare.word": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const fa = String(V("fileA", "") || "").trim();
      const fb = String(V("fileB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "fileA / fileB 不能为空" };
      const _readDoc = async (fp) => {
        const _w = _wordComDoc(fp);
        if (_w) { const r = await WordAppEngine.readText(_w); if (r.ok) return r; }
        // 策略1: mammoth 直接提取（.docx 快速路径）
        const r1 = await WordEngine.readText(fp);
        if (r1.ok) return r1;
        // 策略2: Word COM 转 PDF → PdfEngine 提取文本（.doc / 任意 Word 格式）
        try {
          const _tmpId = "__cmp_" + Date.now();
          const _tmpPdf = fp.replace(/\.[^.]+$/, "") + "_cmpTmp.pdf";
          const wr = await WordAppEngine.open(_tmpId, fp);
          if (wr && wr.ok !== false) {
            const pr = await WordAppEngine.toPdf(_tmpId, _tmpPdf);
            await WordAppEngine.close(_tmpId, false);
            if (pr && pr.ok && fs.existsSync(_tmpPdf)) {
              const rt = await PdfEngine.readText(_tmpPdf);
              try { fs.unlinkSync(_tmpPdf); } catch(_e) {}
              if (rt && rt.ok) return { ok: true, text: rt.text || rt.value || "", length: (rt.text || rt.value || "").length };
            }
          }
        } catch(_e) {}
        return r1;
      };
      const rA = await _readDoc(fa);
      const rB = await _readDoc(fb);
      if (!rA.ok) return { ok: false, error: "读取文件A失败(" + fa + "): " + rA.error };
      if (!rB.ok) return { ok: false, error: "读取文件B失败(" + fb + "): " + rB.error };
      const granularity = String(V("granularity", "逐行对比"));
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const fileMetaA = DiffCore.extractFileMeta(fa);
      const fileMetaB = DiffCore.extractFileMeta(fb);
      const diff = DiffCore.compareText({ textA: rA.text, textB: rB.text, granularity, fileA: fa, fileB: fb, reportPath, fileMetaA, fileMetaB });
      return {
        ok: true,
        detail: diff.summary + (diff.reportPath ? " · 报告已生成" : ""),
        vars: { [varName]: JSON.stringify({ similarity: diff.similarity, counts: diff.counts, summary: diff.summary, reportPath: diff.reportPath || "" }) },
        reportPath: diff.reportPath,
      };
  },

  "compare.image": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const fa = String(V("imageA", "") || "").trim();
      const fb = String(V("imageB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "imageA / imageB 不能为空" };
      const method = String(V("method", "像素比对"));
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const threshold = Number(V("threshold", 85)) || 85;
      const fileMetaA = DiffCoreImg.extractFileMeta(fa);
      const fileMetaB = DiffCoreImg.extractFileMeta(fb);
      let similarity = 0, aiSummary = "";
      if (method === "大模型视觉比对") {
        try {
          const profile = String(V("profile", "") || "");
          const prompt = `请对比以下两张图片的差异，用中文列出：1) 相似度百分比估算；2) 主要视觉差异（布局/内容/颜色/文字）。`;
          const _cmpTimeoutMs = Math.max(30000, Number(V("timeout", 10800)) * 1000);
      const lr = await LlmEngine.runImageQA({ profile, image: fa, question: prompt, timeout: _cmpTimeoutMs });
          if (lr.ok) { aiSummary = lr.text || ""; similarity = 50; }
        } catch (_) {}
        // 也做像素比对拿相似度
        try {
          const r = await DiffCoreImg.diffPixels(fs2.readFileSync(fa), fs2.readFileSync(fb));
          if (r.ok) similarity = r.similarity;
        } catch (_) {}
      } else {
        // 像素比对 / 结构比对（SSIM 简化为像素差）
        const r = await DiffCoreImg.diffPixels(fs2.readFileSync(fa), fs2.readFileSync(fb));
        if (!r.ok) return { ok: false, error: r.error };
        similarity = r.similarity;
      }
      const passed = similarity >= threshold;
      const report = reportPath ? DiffCoreImg.buildHtmlReport({ title: "图片比对报告", fileA: fa, fileB: fb, similarity, ops: [{ type: "equal", a: `相似度 ${similarity}%`, b: `相似度 ${similarity}%` }], aiSummary, meta: { time: new Date().toLocaleString("zh-CN") } }) : "";
      if (reportPath && report) {
        try { require("fs").mkdirSync(require("path").dirname(reportPath), { recursive: true }); require("fs").writeFileSync(reportPath, report, "utf8"); } catch (_) {}
      }
      return {
        ok: true,
        detail: `相似度 ${similarity}%（阈值 ${threshold}%）${passed ? "✅ 通过" : "❌ 不通过"}${aiSummary ? " + AI分析" : ""}`,
        vars: { [varName]: JSON.stringify({ similarity, threshold, passed, aiSummary, reportPath: reportPath || "" }) },
        reportPath: reportPath || undefined,
      };
  },

  "compare.pdfText": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const fa = String(V("fileA", "") || "").trim();
      const fb = String(V("fileB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "fileA / fileB 不能为空" };
      const pages = String(V("pages", "") || "");
      const rA = await PdfEngine.readText(fa, pages || undefined);
      const rB = await PdfEngine.readText(fb, pages || undefined);
      if (!rA.ok) return { ok: false, error: "读取PDF A失败: " + rA.error };
      if (!rB.ok) return { ok: false, error: "读取PDF B失败: " + rB.error };
      const granularity = String(V("granularity", "逐行对比"));
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const fileMetaA = DiffCore.extractFileMeta(fa);
      const fileMetaB = DiffCore.extractFileMeta(fb);
      const textA = rA.text || rA.value || "";
      const textB = rB.text || rB.value || "";
      const diff = DiffCore.compareText({ textA, textB, granularity, fileA: fa, fileB: fb, reportPath, fileMetaA, fileMetaB });
      return {
        ok: true,
        detail: diff.summary + (diff.reportPath ? " · 报告已生成" : ""),
        vars: { [varName]: JSON.stringify({ similarity: diff.similarity, counts: diff.counts, summary: diff.summary, reportPath: diff.reportPath || "" }) },
        reportPath: diff.reportPath,
      };
  },

  "compare.pdfImageOcr": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const fa = String(V("fileA", "") || "").trim();
      const fb = String(V("fileB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "fileA / fileB 不能为空" };
      const pages = String(V("pages", "") || "");
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const ocrProfile = String(V("ocrProfile", "百度OCR官方") || "百度OCR官方");
      const fileMetaA = DiffCorePdf.extractFileMeta(fa);
      const fileMetaB = DiffCorePdf.extractFileMeta(fb);
      let textA = "", textB = "";
      try {
        const tmpDir = path3.join(os3.tmpdir(), "cyagent-cmp-" + Date.now());
        fs3.mkdirSync(tmpDir, { recursive: true });
        const rA = await PdfEngine.toImages(fa, tmpDir + "/a", pages || undefined);
        const rB = await PdfEngine.toImages(fb, tmpDir + "/b", pages || undefined);
        const imgsA = (rA.files || rA.images || []).filter(Boolean);
        const imgsB = (rB.files || rB.images || []).filter(Boolean);
        const ocrAll = async (imgs) => {
          let out = [];
          for (const img of imgs) {
            const imgPath = typeof img === "string" ? img : (img && (img.path || img.file)) || "";
            if (!imgPath) continue;
            const _before = out.length;
            try {
              const _ocrTimeoutMs = Math.max(30000, Number(V("timeout", 10800)) * 1000);
              const r = await OcrVendor.runTask({ profile: ocrProfile, task: "text", image: imgPath, timeout: _ocrTimeoutMs });
              if (r.ok && r.lines) out.push(...r.lines.map(l => typeof l === "string" ? l : l.text || ""));
              else if (r.ok && r.text) out.push(r.text);
            } catch (_) {}
            // 本地 OCR 降级（单页失败时触发）
            if (out.length === _before) {
              try {
                const lr = await OcrLocal.recognize(imgPath, { lang: "zh" });
                if (lr.ok && lr.text) out.push(lr.text);
              } catch (_) {}
            }
          }
          return out.join("\n");
        };
        textA = await ocrAll(imgsA);
        textB = await ocrAll(imgsB);
        try { fs3.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
      } catch (e) {
        return { ok: false, error: "OCR识别失败: " + e.message };
      }
      const diff = DiffCorePdf.compareText({ textA, textB, granularity: "逐行对比", fileA: fa, fileB: fb, reportPath });
      return {
        ok: true,
        detail: `OCR识别 · 相似度 ${diff.similarity}% · ${diff.summary}${diff.reportPath ? " · 报告已生成" : ""}`,
        vars: { [varName]: JSON.stringify({ similarity: diff.similarity, method: "OCR识别", summary: diff.summary, reportPath: diff.reportPath || "" }) },
        reportPath: diff.reportPath,
      };
  },

  "compare.pdfImageLlm": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const fa = String(V("fileA", "") || "").trim();
      const fb = String(V("fileB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "fileA / fileB 不能为空" };
      const pages = String(V("pages", "") || "");
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const profile = String(V("profile", "") || "");
      const fileMetaA = DiffCorePdf.extractFileMeta(fa);
      const fileMetaB = DiffCorePdf.extractFileMeta(fb);
      let textA = "", textB = "", aiSummary = "";
      try {
        const tmpDir = path3.join(os3.tmpdir(), "cyagent-cmp-" + Date.now());
        fs3.mkdirSync(tmpDir, { recursive: true });
        const rA = await PdfEngine.toImages(fa, tmpDir + "/a", pages || "1");
        const rB = await PdfEngine.toImages(fb, tmpDir + "/b", pages || "1");
        const imgA = (rA.files || rA.images || [])[0] || "";
        const imgB = (rB.files || rB.images || [])[0] || "";
        const prompt = `请识别此页PDF的全部内容，用中文返回 JSON（含 blocks 数组，每块有 type/level/text）：{"blocks":[{"type":"heading|paragraph|table","level":1,"text":"内容","rows":[["a","b"]]}],"text":"全文纯文本"}`;
        const _llmTimeoutMs = Math.max(30000, Number(V("timeout", 10800)) * 1000);
        const lr = await LlmEngine.runImageQA({ profile, image: imgA, question: prompt, timeout: _llmTimeoutMs });
        if (lr.ok) {
          const parsed = DiffCorePdf.parseStructuredBlocks(lr.text || "");
          textA = parsed.text || "";
          aiSummary = parsed.text ? "" : (lr.text || "");
        }
        const lr2 = await LlmEngine.runImageQA({ profile, image: imgB, question: prompt, timeout: _llmTimeoutMs });
        if (lr2.ok) {
          const parsed2 = DiffCorePdf.parseStructuredBlocks(lr2.text || "");
          textB = parsed2.text || "";
        }
        try { fs3.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
      } catch (e) {
        return { ok: false, error: "大模型识别失败: " + e.message };
      }
      const diff = DiffCorePdf.compareText({ textA, textB, granularity: "逐行对比", fileA: fa, fileB: fb, reportPath });
      return {
        ok: true,
        detail: `大模型识别 · 相似度 ${diff.similarity}% · ${diff.summary}${diff.reportPath ? " · 报告已生成" : ""}`,
        vars: { [varName]: JSON.stringify({ similarity: diff.similarity, method: "大模型识别", summary: diff.summary, aiSummary, reportPath: diff.reportPath || "" }) },
        reportPath: diff.reportPath,
      };
  },

  "pdf.readText": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "pdfText") || "pdfText");
      const r = await PdfEngine.readText(V("path", ""), V("pages", ""));
      return r.ok
        ? {
          ok: true,
          detail: `${r.pageCount} 页 · 提取 ${r.pages.length} 页 · ${r.text.length} 字`,
          vars: { [varName]: r.text, [varName + "_pages"]: r.pages, [varName + "_pageCount"]: r.pageCount },
        }
        : { ok: false, error: r.error };
  },

  "pdf.merge": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PdfEngine.merge(V("paths", ""), V("out", ""));
      return r.ok
        ? { ok: true, detail: `合并 ${r.files} 个 PDF · ${r.pages} 页 → ${r.path}`, path: r.path }
        : { ok: false, error: r.error };
  },

  "pdf.split": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "pdfParts") || "pdfParts");
      const r = await PdfEngine.split(V("path", ""), V("dir", ""), V("every", 1));
      return r.ok
        ? {
          ok: true,
          detail: `拆成 ${r.count} 个文件（共 ${r.pageCount} 页）`,
          vars: { [varName]: r.files, [varName + "_count"]: r.count },
        }
        : { ok: false, error: r.error };
  },

  "pdf.extractPages": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PdfEngine.extractPages(V("path", ""), V("pages", ""), V("out", ""));
      return r.ok
        ? { ok: true, detail: `抽取页 ${r.pages.join(",")} → ${r.path}`, path: r.path }
        : { ok: false, error: r.error };
  },

  "pdf.toImages": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PdfEngine.toImages(V("path", ""), V("dir", ""), {
        pages: V("pages", ""),
        scale: V("scale", 2),
      });
      return r.ok
        ? { ok: true, detail: `生成 ${r.count} 张 PNG（${r.pageCount} 页中）`, files: r.files }
        : { ok: false, error: r.error };
  },

  "pdf.imagesToPdf": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      // 支持目录扫描：dir 字段自动收集图片
      const dirPath = String(V("dir", "") || "").trim();
      let pathsRaw = String(V("paths", "") || "").trim();
      if (dirPath && !pathsRaw) {
        try {
          const exts = [".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp"];
          fs.readdirSync(dirPath)
            .filter((f) => require("path").extname(f).toLowerCase().endsWith(".png") || require("path").extname(f).toLowerCase().includes("jp") || require("path").extname(f).toLowerCase().includes("bmp") || require("path").extname(f).toLowerCase().includes("gif") || require("path").extname(f).toLowerCase().includes("webp"))
            .sort()
            .map((f) => require("path").join(dirPath, f));
          pathsRaw = dirFiles.join(",");
        } catch (_) {}
      }
      const fitRaw = String(V("fit", "等比缩放") || "等比缩放");
      const fitMap = { "等比缩放": "contain", "拉伸填满": "stretch", "A4页面": "a4" };
      const r = await PdfEngine.imagesToPdf(pathsRaw, V("out", ""), {
        fit: fitMap[fitRaw] || fitRaw,
        pageWidth: Number(V("pageWidth", 0)) || 0,
        pageHeight: Number(V("pageHeight", 0)) || 0,
      });
      return r.ok
        ? { ok: true, detail: `${r.count} 张图片合成 PDF · ${(r.size / 1024).toFixed(0)}KB → ${r.path}`, path: r.path }
        : { ok: false, error: r.error };
  },

  "pdf.formFill": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PdfEngine.formFill(V("path", ""), V("data", "{}"), V("out", ""));
      return r.ok
        ? { ok: true, detail: `填写 ${r.count} 个表单域 → ${r.path}`, filled: r.filled, count: r.count, path: r.path }
        : { ok: false, error: r.error };
    },

    // ═══ S1 · 截图 / 剪贴板 / 窗口 ═══

  "compare.markdown": async function (ins, ctx) {
    const { V, vars, fs, path, app } = ctx;
    const { DiffCore } = require("../diff-core.js");
    const fa = String(V("fileA", "") || "").trim();
    const fb = String(V("fileB", "") || "").trim();
    if (!fa || !fb) return { ok: false, error: "fileA / fileB 不能为空" };
    const readMd = async (fp) => {
      const ext = fp.toLowerCase().split(".").pop();
      if (ext === "pdf") {
        const PdfEngine = require("../pdf-engine.js").PdfEngine || require("../pdf-engine.js");
        const r = await PdfEngine.readText(fp);
        return r.ok ? (r.text || r.value || "") : null;
      }
      try { return fs.readFileSync(fp, "utf8"); } catch(_e) { return null; }
    };
    const textA = await readMd(fa);
    const textB = await readMd(fb);
    if (textA == null) return { ok: false, error: "读取文件A失败: " + fa };
    if (textB == null) return { ok: false, error: "读取文件B失败: " + fb };
    const granularity = String(V("granularity", "逐行对比"));
    const reportPath = V("reportPath", "") || "";
    const varName = String(V("var", "compareResult") || "compareResult");
    const fileMetaA = DiffCore.extractFileMeta(fa);
    const fileMetaB = DiffCore.extractFileMeta(fb);
    const diff = DiffCore.compareText({ textA, textB, granularity, fileA: fa, fileB: fb, reportPath: reportPath || undefined, fileMetaA, fileMetaB });
    return {
      ok: true,
      detail: diff.summary + (diff.reportPath ? " · 报告已生成" : ""),
      vars: { [varName]: JSON.stringify({ similarity: diff.similarity, counts: diff.counts, summary: diff.summary, reportPath: diff.reportPath || "" }) },
      reportPath: diff.reportPath,
    };
  },

  "pdf.toMarkdown": async function (ins, ctx) {
    const { V, vars, fs, path, app } = ctx;
    const filePath = String(V("file", "") || "");
    const varName = String(V("var", "markdown") || "markdown");
    if (!filePath) return { ok: false, error: "文件路径不能为空" };
    const PdfEngine = require("../pdf-engine.js").PdfEngine || require("../pdf-engine.js");
    const r = await PdfEngine.readText(filePath);
    if (!r.ok) return { ok: false, error: r.error };
    const text = r.text || r.value || "";
    // 转 Markdown 格式
    const md = text.split(/\r?\n/).map(line => {
      const t = line.trim();
      if (!t) return "";
      if (/^第[一二三四五六七八九十百千\d]+[章节]/.test(t) || /^\d+[.、]\s/.test(t)) return "## " + t;
      return t;
    }).join("\n\n");
    // 可选输出到文件
    const outPath = String(V("outputPath", "") || "");
    if (outPath) {
      try {
        const outDir = path.dirname(outPath);
        if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(outPath, md, "utf8");
      } catch(_e) {}
    }
    return { ok: true, detail: md.length + " 字 Markdown", vars: { [varName]: md } };
  },
};
