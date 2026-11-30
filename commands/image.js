"use strict";
const fs = require("fs");
const path = require("path");
const ImageEngine = require("../image-engine.js").ImageEngine || require("../image-engine.js");

module.exports = {
  "image.crop": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.crop(V("src", ""), V("out", ""), {
        x: V("x", 0), y: V("y", 0), w: V("w", 0), h: V("h", 0),
      });
      return r.ok
        ? { ok: true, detail: `裁剪 ${r.w}x${r.h} → ${r.path}`, path: r.path }
        : { ok: false, error: r.error };
  },

  "image.compare": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "similarity") || "similarity");
      const srcA = String(V("srcA", "") || "").trim();
      const srcB = String(V("srcB", "") || "").trim();
      const r = await ImageEngine.compare(srcA, srcB);
      if (!r.ok) return { ok: false, error: r.error };
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), srcA, srcB);
      let reportResult = "";
      try {
        const DiffCoreImg = require("./diff-core.js");
        const fs4 = require("fs");
        const fileMetaA = DiffCoreImg.extractFileMeta(srcA);
        const fileMetaB = DiffCoreImg.extractFileMeta(srcB);
        const bufA = fs4.readFileSync(srcA);
        const bufB = fs4.readFileSync(srcB);
        // 16×16 网格差异分析
        const diffAnalysis = await DiffCoreImg.analyzeImageDiff(bufA, bufB, 16);
        const diffRegions = diffAnalysis.ok ? diffAnalysis.regions : [];
        // 像素颜色差异分析
        const colorDiff = await DiffCoreImg.analyzeColorDiff(bufA, bufB);
        // 主色调
        const colorsA = await DiffCoreImg.extractDominantColors(bufA, 3);
        const colorsB = await DiffCoreImg.extractDominantColors(bufB, 3);
        // 差异概要文本（像素层）
        let diffSummary = "";
        diffSummary += `📊 整体相似度: ${r.similarity}%\n`;
        diffSummary += `🎨 颜色差异: ${colorDiff.ok ? (colorDiff.diffPercent + "% 像素颜色不同") : "分析失败"}\n`;
        if (colorDiff.ok && colorDiff.colorShiftDesc) diffSummary += `   ${colorDiff.colorShiftDesc}\n`;
        diffSummary += `🌈 图A主色调: ${colorsA.map(c => c.hex + "(" + c.pct + "%)").join(" ")}\n`;
        diffSummary += `🌈 图B主色调: ${colorsB.map(c => c.hex + "(" + c.pct + "%)").join(" ")}\n`;
        diffSummary += `📍 差异区域: ${diffRegions.length} 个（16×16网格）\n`;
        if (diffRegions.length > 0) {
          const major = diffRegions.filter(x => x.diffRatio > 50).length;
          diffSummary += `   其中显著差异 ${major} 个，轻微差异 ${diffRegions.length - major} 个\n`;
        }
        // AI 差异描述（可选）
        const profile = String(V("profile", "") || "").trim();
        if (profile) {
          try {
            const prompt = `请对比以下两张图片，用中文简洁描述差异，重点关注：1)颜色差异（色调/明暗）；2)人物数量和特征差异；3)重点物品/对象的数量、位置、大小差异；4)整体布局差异。请分点列出。`;
            const lr = await LlmEngine.runImageQA({ profile, image: srcA, question: prompt, timeout: 60000 });
            if (lr.ok && lr.text) {
              diffSummary += `\n🤖 AI 差异描述:\n${lr.text}`;
            }
          } catch (_) {}
        }
        // 生成差异标注图
        const overlayBuf = await DiffCoreImg.buildDiffOverlay(bufA, bufB, diffRegions);
        const html = DiffCoreImg.buildHtmlReport({
          title: "图片相似度对比分析报告",
          fileA: srcA, fileB: srcB,
          similarity: r.similarity,
          ops: [],
          fileMetaA, fileMetaB,
          imageAUri: DiffCoreImg.imageToDataUri(bufA),
          imageBUri: DiffCoreImg.imageToDataUri(bufB),
          diffOverlayUri: overlayBuf ? DiffCoreImg.imageToDataUri(overlayBuf) : "",
          diffRegions,
          diffSummary,
          meta: { time: new Date().toLocaleString("zh-CN") },
        });
        require("fs").mkdirSync(require("path").dirname(reportPath), { recursive: true });
        require("fs").writeFileSync(reportPath, html, "utf8");
        reportResult = ` · 报告已生成（${diffRegions.length} 个差异区域）`;
      } catch (_) {}
      return {
        ok: true,
        detail: `相似度 ${r.similarity}%${reportResult}`,
        vars: { [varName]: r.similarity },
        reportPath: reportPath || undefined,
      };
  },

  "image.findTemplate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "found") || "found");
      const r = await ImageEngine.findTemplate(V("src", ""), V("tpl", ""), { threshold: V("threshold", 85) });
      return r.ok
        ? {
          ok: true,
          detail: r.found ? `找到 ${r.detail}` : `未达阈值（最佳 ${r.detail}）`,
          vars: { [varName]: r.found, [varName + "_x"]: r.x, [varName + "_y"]: r.y, [varName + "_score"]: r.score },
        }
        : { ok: false, error: r.error };
    },

  "image.resize": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.resize(V("src", ""), V("out", ""), V("width", 0), V("height", 0), V("keepRatio", true));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
  },

  "image.rotate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.rotate(V("src", ""), V("out", ""), V("degrees", 90));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
  },

  "image.flip": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.flip(V("src", ""), V("out", ""), V("direction", "h"));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
  },

  "image.grayscale": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.grayscale(V("src", ""), V("out", ""));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
  },

  "image.threshold": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.threshold(V("src", ""), V("out", ""), V("level", 128));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
  },

  "image.brightness": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.brightness(V("src", ""), V("out", ""), V("brightness", 0), V("contrast", 0));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
  },

  "image.addText": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.addText(V("src", ""), V("out", ""), V("text", ""), {
        x: V("x", 20), y: V("y", 0), size: V("size", 28), color: V("color", "#ff0000"), opacity: V("opacity", 1),
      });
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
  },

  "image.merge": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.merge(V("paths", ""), V("out", ""), V("direction", "h"), V("gap", 0));
      return r.ok ? { ok: true, detail: r.detail, path: r.path, count: r.count } : { ok: false, error: r.error };
  },

  "image.trim": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImageEngine.trim(V("src", ""), V("out", ""), V("tolerance", 10));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
  },

  "image.pixelColor": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "pixel") || "pixel");
      const r = await ImageEngine.pixelColor(V("src", ""), V("x", 0), V("y", 0));
      return r.ok
        ? {
          ok: true,
          detail: r.detail,
          vars: { [varName]: r.hex, [varName + "_r"]: r.r, [varName + "_g"]: r.g, [varName + "_b"]: r.b },
        }
        : { ok: false, error: r.error };
    },

};
