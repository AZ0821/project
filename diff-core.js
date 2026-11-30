/* ═══════════════════════════════════════════════════════
   文件比对引擎（diff-core）
   - diffLines / diffWords     行级 / 词级 LCS diff
   - diffPixels                像素比对（返回相似度 + 差异区域）
   - diffBlocks                格式化 blocks 对比（标题/表格/段落）
   - buildHtmlReport           全文双栏 HTML 报告（含格式保留）
   - parseStructuredBlocks     LLM 结构化输出 → blocks[]
   - ocrToBlocks               OCR lines → blocks[]（字号推断标题）
   ═══════════════════════════════════════════════════════ */
"use strict";

const fs = require("fs");
const path = require("path");

/* ── 行级 LCS diff ── */
function diffLines(aLines, bLines) {
  const n = aLines.length, m = bLines.length;
  // LCS DP（滚动数组优化空间）
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = aLines[i] === bLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  // 回溯
  const ops = []; // { type: 'equal'|'delete'|'insert'|'modify', a?:line, b?:line, aIdx, bIdx }
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (aLines[i] === bLines[j]) {
      ops.push({ type: "equal", a: aLines[i], b: bLines[j], aIdx: i, bIdx: j }); i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: "delete", a: aLines[i], aIdx: i }); i++;
    } else {
      ops.push({ type: "insert", b: bLines[j], bIdx: j }); j++;
    }
  }
  while (i < n) { ops.push({ type: "delete", a: aLines[i], aIdx: i }); i++; }
  while (j < m) { ops.push({ type: "insert", b: bLines[j], bIdx: j }); j++; }
  // 合并相邻 delete+insert → modify
  const merged = [];
  for (let k = 0; k < ops.length; k++) {
    if (ops[k].type === "delete" && k + 1 < ops.length && ops[k + 1].type === "insert") {
      merged.push({ type: "modify", a: ops[k].a, b: ops[k + 1].b, aIdx: ops[k].aIdx, bIdx: ops[k + 1].bIdx });
      k++;
    } else if (ops[k].type === "insert" && k + 1 < ops.length && ops[k + 1].type === "delete") {
      merged.push({ type: "modify", a: ops[k + 1].a, b: ops[k].b, aIdx: ops[k + 1].aIdx, bIdx: ops[k].bIdx });
      k++;
    } else {
      merged.push(ops[k]);
    }
  }
  return merged;
}

/* ── 词级 diff（单行内） ── */
function diffWords(aStr, bStr) {
  const aW = String(aStr).split(/(\s+)/).filter(Boolean);
  const bW = String(bStr).split(/(\s+)/).filter(Boolean);
  return diffLines(aW, bW);
}

/* ── 像素比对（读取 PNG/JPG Buffer，返回相似度） ── */
function diffPixels(bufA, bufB) {
  // 用 @napi-rs/canvas 解码像素
  try {
    const { createCanvas, loadImage } = require("@napi-rs/canvas");
    return (async () => {
      const [imgA, imgB] = await Promise.all([loadImage(bufA), loadImage(bufB)]);
      const w = Math.min(imgA.width, imgB.width), h = Math.min(imgA.height, imgB.height);
      const cA = createCanvas(w, h), cB = createCanvas(w, h);
      const gA = cA.getContext("2d"), gB = cB.getContext("2d");
      gA.drawImage(imgA, 0, 0, w, h); gB.drawImage(imgB, 0, 0, w, h);
      const dA = gA.getImageData(0, 0, w, h).data, dB = gB.getImageData(0, 0, w, h).data;
      let diffCount = 0;
      for (let i = 0; i < dA.length; i += 4) {
        const dr = Math.abs(dA[i] - dB[i]), dg = Math.abs(dA[i+1] - dB[i+1]), db = Math.abs(dA[i+2] - dB[i+2]);
        if (dr + dg + db > 30) diffCount++;
      }
      const total = w * h;
      return { ok: true, similarity: total ? Math.round((1 - diffCount / total) * 10000) / 100 : 0, diffRatio: total ? diffCount / total : 0, width: w, height: h };
    })();
  } catch (e) {
    return Promise.resolve({ ok: false, error: "像素比对失败: " + e.message });
  }
}

/* ── LLM 结构化输出 → blocks[] ── */
function parseStructuredBlocks(text) {
  try {
    // 尝试提取 JSON（兼容 markdown 代码块）
    let raw = String(text || "").trim();
    const m = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (m) raw = m[1].trim();
    if (!raw.startsWith("{") && !raw.startsWith("[")) {
      // 尝试找第一个 { 到最后一个 }
      const s = raw.indexOf("{"), e = raw.lastIndexOf("}");
      if (s >= 0 && e > s) raw = raw.slice(s, e + 1);
    }
    const obj = JSON.parse(raw);
    const blocks = Array.isArray(obj) ? obj : (obj.blocks || []);
    return { ok: true, blocks: blocks.map(normalizeBlock), text: obj.text || blocks.map(b => b.text || "").join("\n") };
  } catch (e) {
    return { ok: false, error: "结构化解析失败: " + e.message, blocks: [{ type: "paragraph", text: String(text || "") }], text: String(text || "") };
  }
}

function normalizeBlock(b) {
  return {
    type: String(b.type || "paragraph"),
    level: Number(b.level) || (b.type === "heading" ? 2 : 0),
    text: String(b.text || ""),
    rows: Array.isArray(b.rows) ? b.rows.map(r => Array.isArray(r) ? r.map(String) : [String(r)]) : null,
    bbox: Array.isArray(b.bbox) ? b.bbox : null,
    style: {
      bold: !!b.style?.bold,
      fontSize: b.style?.fontSize || "",
      align: b.style?.align || "left",
    },
  };
}

/* ── OCR lines → blocks[]（字号/位置推断标题层级） ── */
function ocrToBlocks(lines) {
  // lines: [{ text, bbox? }] 或 string[]
  const items = (lines || []).map((l, i) => {
    if (typeof l === "string") return { text: l, bbox: null, idx: i };
    return { text: String(l.text || l.words || ""), bbox: l.bbox || l.location || null, idx: i };
  }).filter(l => l.text.trim());
  // 粗略推断：短行 + 后续长行 → 标题；连续短行 → 列表
  const blocks = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const t = it.text.trim();
    const isShort = t.length < 25;
    const hasColonOrNum = /^[\d一二三四五六七八九十]+[、.．\s]/.test(t) || /^第[一二三四五六七八九十\d]+[章节]/.test(t);
    if (isShort && (hasColonOrNum || (i + 1 < items.length && items[i + 1].text.trim().length > 30))) {
      blocks.push({ type: "heading", level: hasColonOrNum ? 2 : 3, text: t, rows: null, bbox: it.bbox, style: { bold: true, fontSize: "大", align: "left" } });
    } else {
      blocks.push({ type: "paragraph", level: 0, text: t, rows: null, bbox: it.bbox, style: { bold: false, fontSize: "", align: "left" } });
    }
  }
  return { ok: true, blocks, text: blocks.map(b => b.text).join("\n") };
}

/* ── blocks 对比（结构化 diff） ── */
function diffBlocks(blocksA, blocksB) {
  const aTexts = (blocksA || []).map(b => b.text || (b.rows ? JSON.stringify(b.rows) : ""));
  const bTexts = (blocksB || []).map(b => b.text || (b.rows ? JSON.stringify(b.rows) : ""));
  const ops = diffLines(aTexts, bTexts);
  // 附上原始 block 数据
  return ops.map(op => ({
    ...op,
    blockA: op.aIdx != null ? blocksA[op.aIdx] : null,
    blockB: op.bIdx != null ? blocksB[op.bIdx] : null,
  }));
}

/* ── HTML 转义 ── */
function esc(s) {
  return String(s == null ? "" : s).replace(/[\uE000-\uF8FF\uF000-\uF0FF\u2500-\u25FF\u2600-\u26FF\u2700-\u27BF\u2B00-\u2BFF\u2400-\u243F\uFFFC\uFFFD]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/* ── 词级高亮（修改行内） ── */
function wordHighlight(aStr, bStr) {
  const ops = diffWords(aStr, bStr);
  let aHtml = "", bHtml = "";
  for (const op of ops) {
    if (op.type === "equal") { aHtml += esc(op.a); bHtml += esc(op.b); }
    else if (op.type === "delete") aHtml += `<del class="wd">${esc(op.a)}</del>`;
    else if (op.type === "insert") bHtml += `<ins class="wd">${esc(op.b)}</ins>`;
    else if (op.type === "modify") { aHtml += `<del class="wd">${esc(op.a)}</del>`; bHtml += `<ins class="wd">${esc(op.b)}</ins>`; }
  }
  return { aHtml, bHtml };
}

/* ── 渲染单个 block HTML ── */
function blockHtml(b) {
  if (!b) return '<div class="line placeholder"><span class="ln">──</span>（无对应内容）</div>';
  const t = esc(b.text || "");
  if (b.type === "table" && b.rows) {
    let html = '<table class="diff-table">';
    for (const row of b.rows) {
      html += "<tr>" + row.map(c => `<td>${esc(c)}</td>`).join("") + "</tr>";
    }
    return html + "</table>";
  }
  if (b.type === "heading") {
    const lv = Math.min(Math.max(b.level || 2, 1), 4);
    return `<div class="line heading h${lv}"><span class="ln">H${lv}</span>${t}</div>`;
  }
  return `<div class="line paragraph"><span class="ln"></span>${t}</div>`;
}


/* ── 文件属性提取（Word/PDF/图片） ── */
function extractFileMeta(filePath) {
  const fs2 = require("fs");
  const path2 = require("path");
  const os2 = require("os");
  const meta = {
    fileName: path2.basename(filePath || ""),
    fileType: "",
    fileLocation: "",
    fileSize: "",
    author: "",
    created: "",
    modified: "",
    modifiedBy: "",
    application: "",
    pages: "",
    words: "",
    dimensions: "",
    attributes: "",
    owner: "",
    computer: "",
  };
  // Windows 属性：计算机名 + 所有者 + 文件属性
  meta.computer = os2.hostname();
  try {
    const st = fs2.statSync(filePath);
    meta.fileSize = st.size > 1048576 ? (st.size / 1048576).toFixed(2) + " MB" : st.size > 1024 ? (st.size / 1024).toFixed(1) + " KB" : st.size + " B";
    meta.created = st.birthtime ? formatDate(st.birthtime) : "";
    meta.modified = st.mtime ? formatDate(st.mtime) : "";
    meta.fileLocation = path2.dirname(filePath || "");
    // 文件属性（R=只读 A=存档 H=隐藏 S=系统）
    const attrs = [];
    try {
      const { execSync } = require("child_process");
      const psOut = execSync(`powershell -NoProfile -Command "(Get-Item -LiteralPath '${filePath.replace(/'/g, "''")}').Attributes"`, { timeout: 5000 }).toString().trim();
      if (psOut) meta.attributes = psOut;
    } catch (_) {
      meta.attributes = st.mode & 0o200 ? "A" : "";
    }
    // 所有者
    try {
      const { execSync } = require("child_process");
      const ownerOut = execSync(`powershell -NoProfile -Command "(Get-Acl -LiteralPath '${filePath.replace(/'/g, "''")}').Owner"`, { timeout: 5000 }).toString().trim();
      if (ownerOut) meta.owner = ownerOut;
    } catch (_) {}
  } catch (_) {}
  const ext = (path2.extname(filePath || "") || "").toLowerCase();
  // 文件类型描述
  const typeMap = {
    ".docx": "Word 文档", ".doc": "Word 97-2003 文档", ".rtf": "RTF 文档",
    ".pdf": "PDF 文档",
    ".png": "PNG 图片", ".jpg": "JPEG 图片", ".jpeg": "JPEG 图片", ".gif": "GIF 图片",
    ".bmp": "BMP 图片", ".webp": "WebP 图片", ".tiff": "TIFF 图片", ".tif": "TIFF 图片",
    ".xlsx": "Excel 工作表", ".xls": "Excel 97-2003 工作表",
  };
  meta.fileType = typeMap[ext] || (ext ? ext.substring(1).toUpperCase() + " 文件" : "");
  try {
    if (ext === ".docx" || ext === ".doc") {
      const AdmZip = require("adm-zip");
      const zip = new AdmZip(filePath);
      const coreEntry = zip.getEntry("docProps/core.xml");
      if (coreEntry) {
        const core = coreEntry.getData().toString("utf8");
        const m1 = core.match(/<dc:creator>([^<]*)<\/dc:creator>/); if (m1) meta.author = m1[1];
        const m2 = core.match(/<dcterms:created[^>]*>([^<]*)<\/dcterms:created>/); if (m2) meta.created = m2[1].replace("T", " ").replace("Z", "");
        const m3 = core.match(/<dcterms:modified[^>]*>([^<]*)<\/dcterms:modified>/); if (m3) meta.modified = m3[1].replace("T", " ").replace("Z", "");
        const m4 = core.match(/<cp:lastModifiedBy>([^<]*)<\/cp:lastModifiedBy>/); if (m4) meta.modifiedBy = m4[1];
      }
      const appEntry = zip.getEntry("docProps/app.xml");
      if (appEntry) {
        const app = appEntry.getData().toString("utf8");
        const m5 = app.match(/<Application>([^<]*)<\/Application>/); if (m5) meta.application = m5[1];
      }
    } else if (ext === ".pdf") {
      try {
        const buf = fs2.readFileSync(filePath);
        const str = buf.toString("latin1");
        const a1 = str.match(/\/Author\s*\(([^)]*)\)/); if (a1) meta.author = a1[1];
        const a2 = str.match(/\/CreationDate\s*\(([^)]*)\)/); if (a2) meta.created = parsePdfDate(a2[1]);
        const a3 = str.match(/\/ModDate\s*\(([^)]*)\)/); if (a3) meta.modified = parsePdfDate(a3[1]);
        const a4 = str.match(/\/Producer\s*\(([^)]*)\)/); if (a4) meta.application = a4[1];
        const a5 = str.match(/\/Creator\s*\(([^)]*)\)/); if (a5 && !meta.application) meta.application = a5[1];
        const pageMatches = str.match(/\/Type\s*\/Page[^s]/g);
        if (pageMatches) meta.pages = String(pageMatches.length);
      } catch (_) {}
    } else if ([".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp", ".tiff", ".tif"].indexOf(ext) >= 0) {
      try {
        const buf = fs2.readFileSync(filePath);
        if (ext === ".png" && buf.length > 24) {
          meta.dimensions = buf.readUInt32BE(16) + "×" + buf.readUInt32BE(20);
        }
      } catch (_) {}
    }
  } catch (_) {}
  return meta;
}

function formatDate(d) {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  const h = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${y}-${mo}-${da} ${h}:${mi}`;
}

function parsePdfDate(s) {
  // D:20261027130255+08'00'
  const m = String(s || "").match(/D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
  return String(s || "").replace(/^D:/, "").replace(/T/, " ").replace(/Z/, "");
}

/* ── 全文三栏 HTML 报告 ── */
function buildHtmlReport(opts) {
  const {
    title = "文件比对报告",
    fileA = "文件 A", fileB = "文件 B",
    similarity = null,
    ops = [],
    blocksA = null, blocksB = null,
    aiSummary = "",
    meta = {},
    fileMetaA = null, fileMetaB = null,
    imageAUri = "", imageBUri = "", diffOverlayUri = "",
    diffRegions = [],
    diffSummary = "",
  } = opts;

  // 统计
  let equal = 0, deleted = 0, inserted = 0, modified = 0;
  for (const op of ops) {
    if (op.type === "equal") equal++;
    else if (op.type === "delete") deleted++;
    else if (op.type === "insert") inserted++;
    else if (op.type === "modify") modified++;
  }
  const totalA = equal + deleted + modified;
  const totalB = equal + inserted + modified;
  const diffCount = deleted + inserted + modified;
  // P4: 差异分类统计
  const _diffStats = typeof diffStatistics === "function" ? diffStatistics(ops) : null;

  // 三栏行
  let colA = "", colMid = "", colB = "";
  let lineA = 0, lineB = 0;
  for (const op of ops) {
    if (op.type === "equal") {
      lineA++; lineB++;
      const innerA = blocksA ? blockHtml(op.blockA || { type: "paragraph", text: op.a }) : `<span class="ln">${lineA}</span>${esc(op.a)}`;
      const innerB = blocksB ? blockHtml(op.blockB || { type: "paragraph", text: op.b }) : `<span class="ln">${lineB}</span>${esc(op.b)}`;
      colA += `<div class="line matched">${innerA}</div>`;
      colMid += '<div class="line matched"></div>';
      colB += `<div class="line matched">${innerB}</div>`;
    } else if (op.type === "delete") {
      lineA++;
      const innerA = blocksA ? blockHtml(op.blockA || { type: "paragraph", text: op.a }) : `<span class="ln">${lineA}</span>${esc(op.a)}`;
      colA += `<div class="line deleted">${innerA}</div>`;
      colMid += `<div class="line diff-note del">← 删除${esc(String(op.a || "").substring(0, 60))}${(op.a || "").length > 60 ? "…" : ""}</div>`;
      colB += '<div class="line placeholder"><span class="ln">──</span>（此处删除）</div>';
    } else if (op.type === "insert") {
      lineB++;
      const innerB = blocksB ? blockHtml(op.blockB || { type: "paragraph", text: op.b }) : `<span class="ln">${lineB}</span>${esc(op.b)}`;
      colA += '<div class="line placeholder"><span class="ln">──</span>（此处新增）</div>';
      colMid += `<div class="line diff-note ins">→ 新增${esc(String(op.b || "").substring(0, 60))}${(op.b || "").length > 60 ? "…" : ""}</div>`;
      colB += `<div class="line inserted">${innerB}</div>`;
    } else if (op.type === "modify") {
      lineA++; lineB++;
      const wh = wordHighlight(String(op.a || ""), String(op.b || ""));
      colA += `<div class="line modified"><span class="ln">${lineA}</span>${wh.aHtml}</div>`;
      colMid += `<div class="line diff-note mod">← 修改${esc(String(op.a || "").substring(0, 30))}</div>`;
      colB += `<div class="line modified"><span class="ln">${lineB}</span>${wh.bHtml}</div>`;
    }
  }

  // 文件属性对比表
  let metaTable = "";
  if (fileMetaA || fileMetaB) {
    const mA = fileMetaA || {}, mB = fileMetaB || {};
    const rows = [
      ["名称", mA.fileName || "", mB.fileName || ""],
      ["类型", mA.fileType || "", mB.fileType || ""],
      ["文件位置", mA.fileLocation || "", mB.fileLocation || ""],
      ["大小", mA.fileSize || "", mB.fileSize || ""],
      ["创建日期", mA.created || "", mB.created || ""],
      ["修改日期", mA.modified || "", mB.modified || ""],
      ["作者", mA.author || "", mB.author || ""],
      ["修改者", mA.modifiedBy || "", mB.modifiedBy || ""],
      ["生成工具", mA.application || "", mB.application || ""],
      ["属性", mA.attributes || "", mB.attributes || ""],
      ["所有者", mA.owner || "", mB.owner || ""],
      ["计算机", mA.computer || "", mB.computer || ""],
      ["页数/尺寸", mA.pages || mA.words || mA.dimensions || "", mB.pages || mB.words || mB.dimensions || ""],
    ];
    metaTable = `
    <div class="meta-section">
      <h2>📋 文件属性对比</h2>
      <table class="meta-table">
        <thead><tr><th>属性</th><th>📄 文件 A</th><th>📄 文件 B</th></tr></thead>
        <tbody>
          ${rows.map(([k, va, vb]) => `<tr><td>${esc(k)}</td><td class="${va !== vb ? 'meta-diff' : ''}">${esc(va)}</td><td class="${va !== vb ? 'meta-diff' : ''}">${esc(vb)}</td></tr>`).join("")}
        </tbody>
      </table>
    </div>`;
  }

  const simBadge = similarity != null
    ? `<div class="badge">📈 相似度 <b>${similarity}%</b></div>` : "";

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font: 13px/1.6 "Microsoft YaHei","Segoe UI",sans-serif; background: #f6f8fa; color: #24292f; }

/* 置顶导航栏 */
.topbar { position: sticky; top: 0; z-index: 100; background: #fff; border-bottom: 2px solid #d0d7de; padding: 10px 24px 8px; box-shadow: 0 2px 8px rgba(0,0,0,.06); }
.topbar h1 { font-size: 16px; margin-bottom: 4px; }
.file-info { display: flex; gap: 18px; font-size: 12px; color: #57606a; margin-bottom: 6px; flex-wrap: wrap; }
.file-info .fname { color: #24292f; font-weight: 500; }
.stat-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.stat-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 12px; border-radius: 4px; font-size: 12px; font-weight: 600; cursor: pointer; user-select: none; transition: opacity .15s; }
.stat-chip:hover { opacity: .8; }
.chip-eq { background: #dafbe1; color: #1a7f37; }
.chip-del { background: #ffebe9; color: #cf222e; }
.chip-ins { background: #ddf4ff; color: #0969da; }
.chip-mod { background: #fff8c5; color: #9a6700; }
.chip-total { background: #eef2ff; color: #4338ca; }
.sim-badge { background: #ddf4ff; color: #0969da; padding: 3px 12px; border-radius: 4px; font-size: 12px; font-weight: 600; }

/* 浮动导航 */
.nav-float { position: fixed; right: 16px; top: 50%; transform: translateY(-50%); z-index: 99; display: flex; flex-direction: column; gap: 6px; background: #fff; border: 1px solid #d0d7de; border-radius: 8px; padding: 8px; box-shadow: 0 2px 12px rgba(0,0,0,.1); }
.nav-float button { width: 36px; height: 36px; border: 1px solid #d0d7de; border-radius: 6px; background: #f6f8fa; cursor: pointer; font-size: 16px; display: flex; align-items: center; justify-content: center; transition: background .15s; }
.nav-float button:hover { background: #e8f0fe; }
.nav-count { text-align: center; font-size: 10px; color: #57606a; font-weight: 600; padding: 2px 0; }

/* 元数据表格 */
.meta-section { margin: 10px 24px 0; background: #fff; border: 1px solid #d0d7de; border-radius: 6px; padding: 10px 14px; }
.meta-section h2 { margin: 0 0 8px; font-size: 13px; }
.meta-table { border-collapse: collapse; width: 100%; }
.meta-table th, .meta-table td { border: 1px solid #e0e0e0; padding: 3px 8px; font-size: 11px; text-align: left; }
.meta-table th { background: #f6f8fa; font-weight: 600; }
.meta-table .meta-diff { background: #fff8c5; font-weight: 600; }

/* 差异概要 */
.diff-summary-section { margin: 10px 24px 0; background: #fff; border: 1px solid #d0d7de; border-radius: 6px; padding: 10px 14px; }
.diff-summary-section h2 { margin: 0 0 8px; font-size: 13px; }
.diff-summary-content { background: #f0f7ff; border-left: 3px solid #409eff; padding: 8px 12px; border-radius: 3px; font-size: 12px; line-height: 1.6; }

/* 图片区域 */
.img-section { margin: 10px 24px 0; background: #fff; border: 1px solid #d0d7de; border-radius: 6px; padding: 10px 14px; }
.img-section h2 { margin: 0 0 8px; font-size: 13px; }
.img-pair { display: flex; gap: 12px; margin-bottom: 12px; }
.img-box { flex: 1; text-align: center; }
.img-box img { max-width: 100%; max-height: 300px; border: 1px solid #e0e0e0; border-radius: 4px; object-fit: contain; }
.img-label { font-weight: 600; margin-bottom: 4px; font-size: 12px; }

/* 三栏比对 */
.diff-container { display: flex; margin: 10px 24px 20px; border: 1px solid #d0d7de; border-radius: 6px; overflow: hidden; background: #fff; }
.diff-col { flex: 1; min-width: 0; }
.diff-col.side-a { border-right: 1px solid #d0d7de; }
.diff-col.side-mid { border-right: 1px solid #d0d7de; background: #fafbfc; min-width: 80px; flex: 0 0 100px; }
.col-header { position: sticky; top: 52px; background: #f6f8fa; border-bottom: 1px solid #d0d7de; padding: 6px 10px; font-weight: 600; font-size: 12px; z-index: 1; }
.line { padding: 2px 8px; border-bottom: 1px solid #f0f0f0; min-height: 18px; font-size: 12px; line-height: 1.5; word-break: break-all; white-space: pre-wrap; }
.line .ln { display: inline-block; width: 28px; color: #8c959f; text-align: right; margin-right: 6px; font-size: 10px; user-select: none; }
.line.matched { background: #fff; }
.line.deleted { background: #ffebe9; border-left: 3px solid #cf222e; }
.line.inserted { background: #dafbe1; border-left: 3px solid #1a7f37; }
.line.modified { background: #fff8c5; border-left: 3px solid #9a6700; }
.line.placeholder { background: #f6f8fa; color: #8c959f; font-style: italic; font-size: 11px; }
.line.diff-note { font-size: 10px; color: #57606a; font-style: italic; padding: 2px 8px; }
.line.diff-note.del { background: #ffebe9; color: #cf222e; }
.line.diff-note.ins { background: #dafbe1; color: #1a7f37; }
.line.diff-note.mod { background: #fff8c5; color: #9a6700; }
.line.heading { font-weight: 700; background: #f0f7ff; }
.line.heading.h1 { font-size: 14px; }
.line.heading.h2 { font-size: 13px; }
.ln { display: inline-block; width: 28px; color: #8c959f; text-align: right; margin-right: 6px; font-size: 10px; user-select: none; }
del.wd { background: #ffcecb; text-decoration: line-through; padding: 1px 2px; border-radius: 2px; }
ins.wd { background: #abf2bc; text-decoration: none; padding: 1px 2px; border-radius: 2px; font-weight: 600; }
.diff-table { border-collapse: collapse; margin: 2px 0; width: 100%; }
.diff-table td { border: 1px solid #e0e0e0; padding: 2px 6px; font-size: 11px; }

/* AI 总结 */
.ai-summary { margin: 10px 24px 20px; background: #fff; border: 1px solid #d0d7de; border-radius: 6px; padding: 10px 14px; }
.ai-summary h2 { margin: 0 0 8px; font-size: 13px; }

/* 当前定位的差异 */
.row-flash { animation: flashAnim 1.5s; }
@keyframes flashAnim { 0% { outline: 3px solid #d97706; outline-offset: -3px; } 100% { outline: none; } }

.footer { text-align: center; color: #8c959f; padding: 12px; font-size: 11px; }
</style></head><body>

<!-- 置顶导航栏 -->
<div class="topbar">
<h1>📊 ${esc(title)}</h1>
<div class="file-info">
<span>文件A: <span class="fname">${esc(fileA)}</span></span>
<span>文件B: <span class="fname">${esc(fileB)}</span></span>
${simBadge}
${meta.time ? '<span>' + esc(meta.time) + '</span>' : ''}
</div>
<div class="stat-bar">
<div class="stat-chip chip-eq" onclick="jumpTo('matched')">✅ 相同 ${equal}</div>
<div class="stat-chip chip-del" onclick="jumpTo('deleted')">❌ 删除 ${deleted}</div>
<div class="stat-chip chip-ins" onclick="jumpTo('inserted')">➕ 新增 ${inserted}</div>
<div class="stat-chip chip-mod" onclick="jumpTo('modified')">✏️ 修改 ${modified}</div>
<div class="stat-chip chip-total">📊 差异合计 ${diffCount}</div>
${_diffStats ? '<div class="stat-chip chip-total">🔢 数值变更 ' + _diffStats.numericChanges + '</div><div class="stat-chip chip-total">📝 文字修改 ' + _diffStats.textChanges + '</div><div class="stat-chip chip-total">📋 段落重构 ' + _diffStats.structuralChanges + '</div>' : ''}
</div>
</div>

<!-- 浮动导航 -->
<div class="nav-float">
<button onclick="navDiff(-1)" title="上一处">⬆</button>
<div class="nav-count"><span id="navCur">0</span>/<span id="navTotal">${diffCount}</span></div>
<button onclick="navDiff(1)" title="下一处">⬇</button>
<button onclick="window.scrollTo({top:0,behavior:'smooth'})" title="回到顶部">🔝</button>
</div>

${metaTable}

${diffSummary ? '<div class="diff-summary-section"><h2>🔎 差异概要描述</h2>' + (_diffStats ? '<div style="margin-bottom:8px;font-size:12px;color:#57606a">差异分类：数值变更 ' + _diffStats.numericChanges + ' 处 · 文字修改 ' + _diffStats.textChanges + ' 处 · 段落重构 ' + _diffStats.structuralChanges + ' 处</div>' : '') + '<div class="diff-summary-content">' + diffSummary.split('\n').map(l => esc(l)).join('<br>') + '</div></div>' : ''}

${(imageAUri || imageBUri) ? '<div class="img-section"><h2>🖼️ 图片对比展示</h2><div class="img-pair"><div class="img-box"><div class="img-label">📄 图 A</div><img src="' + imageAUri + '" alt="图A" /></div><div class="img-box"><div class="img-label">📄 图 B</div><img src="' + imageBUri + '" alt="图B" /></div></div>' + (diffOverlayUri ? '<h2>📍 差异区域标注图</h2><div class="img-box" style="max-width:800px"><img src="' + diffOverlayUri + '" alt="差异标注" style="width:100%" /><div class="img-legend">🟥 红框=显著差异&nbsp;&nbsp;🟨 黄框=轻微差异</div></div>' : '') + '</div>' : ""}

<div class="diff-container">
<div class="diff-col side-a">
<div class="col-header">📄 文件 A — ${esc(fileA)}</div>
${colA}
</div>
<div class="diff-col side-mid">
<div class="col-header">📝 差异</div>
${colMid}
</div>
<div class="diff-col side-b">
<div class="col-header">📄 文件 B — ${esc(fileB)}</div>
${colB}
</div>
</div>

${aiSummary ? '<div class="ai-summary"><h2>🤖 AI 差异总结</h2><div>' + aiSummary.split("\n").map(l => esc(l)).join("<br>") + '</div></div>' : ""}

<div class="footer">CYAgent 文件比对报告 · ${esc(meta.time || "")}</div>

<script>
var diffEls = Array.from(document.querySelectorAll('.line.deleted, .line.inserted, .line.modified'));
var curDiff = 0;
document.getElementById('navTotal').textContent = diffEls.length;

function navDiff(dir) {
  if (!diffEls.length) return;
  curDiff = Math.max(0, Math.min(diffEls.length - 1, curDiff + dir));
  var el = diffEls[curDiff];
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('row-flash');
  void el.offsetWidth;
  el.classList.add('row-flash');
  document.getElementById('navCur').textContent = (curDiff + 1);
}

function jumpTo(type) {
  var sel = '.' + type;
  var el = document.querySelector(sel);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('row-flash');
    void el.offsetWidth;
    el.classList.add('row-flash');
  }
}

document.addEventListener('keydown', function(e) {
  if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); navDiff(1); }
  if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); navDiff(-1); }
});
</script>
</body></html>`;
}


/* ══════ 四阶段混合比对（2026-02 设计）══════
   阶段1: 段落级预处理（归一化 + 分类）
   阶段2: 多级匹配（精确哈希 → 模糊编辑距离 → LCS 兜底）
   阶段3: 结构对齐（标题锚点分章节）
   阶段4: 聚焦报告
   ═══════════════════════════════════════════ */

/** 阶段1: 文本 → 段落数组（归一化 + 分类） */
function preprocessParagraphs(text) {
  const raw = String(text || "").split(/\r?\n/);
  const paras = [];
  let buf = [];
  const flush = () => {
    const joined = buf.join("\n").replace(/[\uE000-\uF8FF\uF000-\uF0FF\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim();
    buf = [];
    if (!joined) return;
    const isHeading = /^(第[一二三四五六七八九十百千]+[章节条款]|\d+[.、]|（[一二三四五六七八九十]+）|[一二三四五六七八九十]+、|附[录件]|#{1,6}\s)/.test(joined);
    paras.push({ text: joined, isHeading, hash: hashStr(joined) });
  };
  for (const line of raw) {
    const trimmed = line.trim();
    if (!trimmed) { flush(); continue; }
    buf.push(trimmed);
  }
  flush();
  return paras;
}

/** 简单字符串哈希（用于精确匹配） */

/** P1: 结构化解析 — 识别章节层级 */
function parseStructure(paras) {
  const sections = [];
  let current = { level: 0, title: "(开头)", paras: [] };
  for (const p of paras) {
    const hMatch = p.text.match(/^(第[一二三四五六七八九十百千]+[章节条款]|\d+(\.\d+)*[.、\s]|（[一二三四五六七八九十]+）|[一二三四五六七八九十]+、|附[录件]|#{1,6}\s)/);
    if (hMatch && p.text.length < 80) {
      if (current.paras.length > 0) sections.push(current);
      const level = hMatch[0].replace(/[^#\d]/g, '').length || 1;
      current = { level: Math.min(level, 6), title: p.text.trim(), paras: [] };
    } else {
      current.paras.push(p);
    }
  }
  if (current.paras.length > 0) sections.push(current);
  return sections;
}

/** P1: 章节对齐 — 按标题相似度配对 */
function alignSections(sectionsA, sectionsB) {
  const pairs = [];
  const usedB = new Set();
  for (const secA of sectionsA) {
    let bestJ = -1, bestScore = 0;
    for (let j = 0; j < sectionsB.length; j++) {
      if (usedB.has(j)) continue;
      const secB = sectionsB[j];
      // 标题相似度
      const titleSim = editDistance(secA.title, secB.title) / Math.max(secA.title.length, secB.title.length, 1);
      const score = 1 - titleSim;
      if (score > bestScore) { bestScore = score; bestJ = j; }
    }
    if (bestJ >= 0 && bestScore > 0.5) {
      usedB.add(bestJ);
      pairs.push({ a: secA, b: sectionsB[bestJ], matchScore: bestScore });
    } else {
      pairs.push({ a: secA, b: null, matchScore: 0 });
    }
  }
  for (let j = 0; j < sectionsB.length; j++) {
    if (!usedB.has(j)) pairs.push({ a: null, b: sectionsB[j], matchScore: 0 });
  }
  return pairs;
}

/** P2: 归一化哈希 — 忽略空白/换行差异 */
function normalizedHash(text) {
  return hashStr(String(text || "").replace(/[^\w\u4e00-\u9fff]+/g, "").toLowerCase());
}

/** P2: TF-IDF 余弦相似度 */
function tfIdfSimilarity(textA, textB) {
  const wordsA = String(textA || "").split(/[^\w\u4e00-\u9fff]+/).filter(w => w.length > 0);
  const wordsB = String(textB || "").split(/[^\w\u4e00-\u9fff]+/).filter(w => w.length > 0);
  if (!wordsA.length && !wordsB.length) return 1;
  if (!wordsA.length || !wordsB.length) return 0;
  
  // 构建词频
  const tfA = {}, tfB = {};
  for (const w of wordsA) tfA[w] = (tfA[w] || 0) + 1;
  for (const w of wordsB) tfB[w] = (tfB[w] || 0) + 1;
  
  // 所有词
  const allWords = new Set([...Object.keys(tfA), ...Object.keys(tfB)]);
  
  // TF-IDF 向量（简化的 IDF：总词数/出现词数）
  const totalWords = wordsA.length + wordsB.length;
  let dotProduct = 0, normA = 0, normB = 0;
  for (const w of allWords) {
    const idf = Math.log(totalWords / (1 + ((tfA[w] ? 1 : 0) + (tfB[w] ? 1 : 0))));
    const wA = (tfA[w] || 0) * idf;
    const wB = (tfB[w] || 0) * idf;
    dotProduct += wA * wB;
    normA += wA * wA;
    normB += wB * wB;
  }
  
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? Math.round((dotProduct / denom) * 100) / 100 : 0;
}

/** P3: Patience Diff — 唯一行匹配 + 递归 */
function patienceDiff(linesA, linesB) {
  const ops = [];
  const setA = new Set(linesA), setB = new Set(linesB);
  
  // 找唯一匹配行（在两边都只出现一次的行）
  const uniqueA = [], uniqueB = [];
  for (let i = 0; i < linesA.length; i++) {
    let count = 0;
    for (let j = 0; j < linesA.length; j++) if (linesA[i] === linesA[j]) count++;
    if (count === 1) uniqueA.push(i);
  }
  for (let i = 0; i < linesB.length; i++) {
    let count = 0;
    for (let j = 0; j < linesB.length; j++) if (linesB[i] === linesB[j]) count++;
    if (count === 1) uniqueB.push(i);
  }
  
  // 用唯一匹配行做锚点
  const anchors = [];
  for (const ia of uniqueA) {
    const ib = uniqueB.indexOf(ia);
    if (ib >= 0) anchors.push({ a: ia, b: ib });
  }
  
  // 基于锚点分段比较
  let ia = 0, ib = 0;
  for (const anchor of [...anchors, { a: linesA.length, b: linesB.length }]) {
    while (ia < anchor.a && ib < anchor.b) {
      ops.push({ type: linesA[ia] === linesB[ib] ? "equal" : "modify", a: linesA[ia], b: linesB[ib] });
      ia++; ib++;
    }
    while (ia < anchor.a) { ops.push({ type: "delete", a: linesA[ia] }); ia++; }
    while (ib < anchor.b) { ops.push({ type: "insert", b: linesB[ib] }); ib++; }
    if (anchor.a < linesA.length && anchor.b < linesB.length) {
      ops.push({ type: "equal", a: linesA[anchor.a], b: linesB[anchor.b] });
      ia = anchor.a + 1;
      ib = anchor.b + 1;
    }
  }
  
  return ops;
}

/** P3: 差异分类 */
function classifyDiff(a, b) {
  const strA = String(a || ""), strB = String(b || "");
  const numA = strA.match(/\d+(\.\d+)?/g) || [];
  const numB = strB.match(/\d+(\.\d+)?/g) || [];
  
  if (numA.length > 0 && numB.length > 0) {
    const numChanged = numA.some((n, i) => n !== numB[i]);
    if (numChanged && strA.replace(/\d+(\.\d+)?/g, "") === strB.replace(/\d+(\.\d+)?/g, "")) {
      return "数值变更";
    }
  }
  
  const lenDiff = Math.abs(strA.length - strB.length) / Math.max(strA.length, strB.length, 1);
  if (lenDiff > 0.5) return "段落重构";
  
  return "文字修改";
}

/** P4: 差异统计 */
function diffStatistics(ops) {
  const stats = {
    total: ops.length,
    equal: 0, deleted: 0, inserted: 0, modified: 0,
    numericChanges: 0, textChanges: 0, structuralChanges: 0,
  };
  for (const op of ops) {
    if (op.type === "equal") stats.equal++;
    else if (op.type === "delete") stats.deleted++;
    else if (op.type === "insert") stats.inserted++;
    else if (op.type === "modify") {
      stats.modified++;
      const cls = classifyDiff(op.a, op.b);
      if (cls === "数值变更") stats.numericChanges++;
      else if (cls === "段落重构") stats.structuralChanges++;
      else stats.textChanges++;
    }
  }
  return stats;
}
function hashStr(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return h;
}

/** Levenshtein 编辑距离（用于模糊匹配） */
function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const m = a.length, n = b.length;
  let prev = new Int32Array(n + 1);
  let cur = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = a[i-1] === b[j-1] ? prev[j-1] : Math.min(prev[j], cur[j-1], prev[j-1]) + 1;
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

/** 阶段2: 多级匹配 — 精确 → 模糊 → LCS */
function hybridDiff(parasA, parasB) {
  const n = parasA.length, m = parasB.length;
  const ops = [];

  // L1: 精确匹配 — 用哈希找完全相同的段落
  // L2: 模糊匹配 — 编辑距离 < 15% 判为 modify
  // L3: LCS — 剩余段落做 LCS diff

  // 标记匹配状态
  const matchA = new Array(n).fill(-1); // A[i] 对应 B 中的索引
  const matchB = new Array(m).fill(-1);

  // L1 精确匹配（贪心，从上到下）
  const hashB = new Map(); // hash → [indices]
  for (let j = 0; j < m; j++) {
    const h = normalizedHash(parasB[j].text);
    if (!hashB.has(h)) hashB.set(h, []);
    hashB.get(h).push(j);
  }
  for (let i = 0; i < n; i++) {
    const candidates = hashB.get(normalizedHash(parasA[i].text));
    if (candidates) {
      for (const j of candidates) {
        if (matchB[j] === -1) { matchA[i] = j; matchB[j] = i; break; }
      }
    }
  }

  // L2 模糊匹配（对未匹配的，找编辑距离 < 15% 的最近项）
  const FUZZY_THRESHOLD = 0.25;
  for (let i = 0; i < n; i++) {
    if (matchA[i] !== -1) continue;
    const lenA = parasA[i].text.length;
    if (lenA < 5) continue; // 太短的段落不做模糊匹配
    let bestJ = -1, bestDist = Infinity;
    for (let j = 0; j < m; j++) {
      if (matchB[j] !== -1) continue;
      const lenB = parasB[j].text.length;
      if (Math.abs(lenA - lenB) / Math.max(lenA, lenB) > FUZZY_THRESHOLD) continue;
      const _nA = parasA[i].text.replace(/[^\w\u4e00-\u9fff]+/g, "").toLowerCase();
          const _nB = parasB[j].text.replace(/[^\w\u4e00-\u9fff]+/g, "").toLowerCase();
          const d = editDistance(_nA, _nB);
      const ratio = d / Math.max(_nA.length, _nB.length, 1);
      if (ratio < 0.5 && d < bestDist) { bestDist = d; bestJ = j; }
    }
    if (bestJ !== -1) { matchA[i] = bestJ; matchB[bestJ] = i; }
  }

  // L3: 对剩余未匹配段落做 LCS（只用哈希相等判断）
  const remA = [], remB = [];
  for (let i = 0; i < n; i++) if (matchA[i] === -1) remA.push(i);
  for (let j = 0; j < m; j++) if (matchB[j] === -1) remB.push(j);

  // 对剩余序列做 LCS（用哈希比较）
  const rn = remA.length, rm = remB.length;
  if (rn > 0 && rm > 0) {
    const dp = Array.from({ length: rn + 1 }, () => new Int32Array(rm + 1));
    for (let i = rn - 1; i >= 0; i--)
      for (let j = rm - 1; j >= 0; j--)
        dp[i][j] = parasA[remA[i]].hash === parasB[remB[j]].hash ? dp[i+1][j+1] + 1 : Math.max(dp[i+1][j], dp[i][j+1]);
    let i = 0, j = 0;
    while (i < rn && j < rm) {
      if (parasA[remA[i]].hash === parasB[remB[j]].hash) {
        matchA[remA[i]] = remB[j]; matchB[remB[j]] = remA[i];
        i++; j++;
      } else if (dp[i+1][j] >= dp[i][j+1]) { i++; }
      else { j++; }
    }
  }

  // 生成 ops（按段落顺序输出）
  // modify: matchA[i]=j 但文本不完全相同
  // equal: matchA[i]=j 且文本完全相同
  // delete: matchA[i]=-1
  // insert: matchB[j]=-1（在输出时按位置插入）
  let bi = 0;
  for (let i = 0; i < n; i++) {
    const j = matchA[i];
    if (j !== -1) {
      // 先输出 B 中 i 之前未匹配的 insert
      while (bi < j) {
        if (matchB[bi] === -1) ops.push({ type: "insert", b: parasB[bi].text, bIdx: bi });
        bi++;
      }
      if (parasA[i].hash === parasB[j].hash) {
        ops.push({ type: "equal", a: parasA[i].text, b: parasB[j].text, aIdx: i, bIdx: j });
      } else {
        ops.push({ type: "modify", a: parasA[i].text, b: parasB[j].text, aIdx: i, bIdx: j });
      }
      bi = j + 1;
    } else {
      ops.push({ type: "delete", a: parasA[i].text, aIdx: i });
    }
  }
  // B 尾部剩余 insert
  while (bi < m) {
    if (matchB[bi] === -1) ops.push({ type: "insert", b: parasB[bi].text, bIdx: bi });
    bi++;
  }

  return ops;
}

/** 阶段3: 结构对齐 — 标题锚点分章节 */
function alignByHeadings(parasA, parasB, opsAtoB) {
  // 用标题段落作为锚点，将文档分成章节
  // 各章节独立比对（后续可扩展）
  // 当前版本：直接返回 ops（章节对齐在 Phase 4 报告中体现）
  return opsAtoB;
}


/** 合并相邻 delete+insert → modify */
function mergeAdjacentDelIns(ops) {
  const merged = [];
  for (let k = 0; k < ops.length; k++) {
    if (ops[k].type === "delete" && k + 1 < ops.length && ops[k + 1].type === "insert") {
      // 检查是否真的是修改（相似度 > 30%）还是独立的删除+新增
      const sim = tfIdfSimilarity(ops[k].a || "", ops[k + 1].b || "");
      const editRatio = editDistance(String(ops[k].a || ""), String(ops[k + 1].b || "")) / Math.max(String(ops[k].a || "").length, String(ops[k + 1].b || "").length, 1);
      if (sim > 0.7 && editRatio < 0.3) {
        merged.push({ type: "modify", a: ops[k].a, b: ops[k + 1].b, aIdx: ops[k].aIdx, bIdx: ops[k + 1].bIdx });
      } else {
        merged.push(ops[k]);
        merged.push(ops[k + 1]);
      }
      k++;
    } else if (ops[k].type === "insert" && k + 1 < ops.length && ops[k + 1].type === "delete") {
      const sim = tfIdfSimilarity(ops[k + 1].a || "", ops[k].b || "");
      const editRatio = editDistance(String(ops[k + 1].a || ""), String(ops[k].b || "")) / Math.max(String(ops[k + 1].a || "").length, String(ops[k].b || "").length, 1);
      if (sim > 0.3 || editRatio < 0.7) {
        merged.push({ type: "modify", a: ops[k + 1].a, b: ops[k].b, aIdx: ops[k + 1].aIdx, bIdx: ops[k].bIdx });
      } else {
        merged.push(ops[k + 1]);
        merged.push(ops[k]);
      }
      k++;
    } else {
      merged.push(ops[k]);
    }
  }
  return merged;
}

/* ── 统一比对入口 ── */
function compareText({ textA, textB, granularity = "逐行对比", fileA, fileB, aiSummary = "", reportPath = "", fileMetaA = null, fileMetaB = null }) {
  // 归一化全文（去多余空白/特殊字符），再按行拆分
  const clean = (t) => String(t || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/[\uE000-\uF8FF\uF000-\uF0FF\u2500-\u25FF\u2600-\u26FF\u2700-\u27BF\u2B00-\u2BFF\u2400-\u243F\uFFFC\uFFFD\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  const textAClean = clean(textA);
  const textBClean = clean(textB);
  
  const linesA = textAClean.split("\n").map(l => l.trim()).filter(l => l.length > 0);
  const linesB = textBClean.split("\n").map(l => l.trim()).filter(l => l.length > 0);

  // 归一化：去空白/标点，仅保留文字和数字
  const norm = (t) => t.replace(/[^\w\u4e00-\u9fff]+/g, "").toLowerCase();
  const normA = linesA.map(norm);
  const normB = linesB.map(norm);

  // 用 diffLines 做行级 LCS 对齐（成熟可靠）
  const rawOps = diffLines(normA, normB);
  
  // 用原文替换归一化文本
  const ops = rawOps.map(op => {
    if (op.type === "equal" || op.type === "modify") {
      return { ...op, a: linesA[op.aIdx] || op.a, b: linesB[op.bIdx] || op.b };
    } else if (op.type === "delete") {
      return { ...op, a: linesA[op.aIdx] || op.a };
    } else {
      return { ...op, b: linesB[op.bIdx] || op.b };
    }
  });

  // 统计
  let equal = 0, deleted = 0, inserted = 0, modified = 0;
  for (const op of ops) {
    if (op.type === "equal") equal++;
    else if (op.type === "delete") deleted++;
    else if (op.type === "insert") inserted++;
    else modified++;
  }
  const total = equal + deleted + inserted + modified;

  // 相似度：基于归一化全文的编辑距离
  const fullA = normA.join("");
  const fullB = normB.join("");
  let similarity;
  if (!fullA && !fullB) similarity = 100;
  else if (!fullA || !fullB) similarity = 0;
  else {
    const maxLen = Math.max(fullA.length, fullB.length);
    const dist = editDistance(fullA.substring(0, 50000), fullB.substring(0, 50000));
    similarity = Math.max(0, Math.min(100, Math.round((1 - dist / maxLen) * 10000) / 100));
  }

  const result = {
    ok: true,
    similarity,
    counts: { equal, deleted, inserted, modified },
    ops,
    summary: `共 ${total} 行，相同 ${equal} 行，删除 ${deleted} 行，新增 ${inserted} 行，修改 ${modified} 行`,
  };

  if (reportPath) {
    const html = buildHtmlReport({
      title: "文件比对报告",
      fileA: fileA || "文件 A",
      fileB: fileB || "文件 B",
      similarity,
      ops,
      aiSummary,
      fileMetaA, fileMetaB,
      meta: { time: new Date().toLocaleString("zh-CN") },
    });
    try {
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, html, "utf8");
      result.reportPath = reportPath;
    } catch (e) {
      result.reportError = e.message;
    }
  }
  return result;
}


function compareBlocks({ blocksA, blocksB, fileA, fileB, aiSummary = "", reportPath = "", similarity = null, fileMetaA = null, fileMetaB = null }) {
  const ops = diffBlocks(blocksA, blocksB);
  let equal = 0, deleted = 0, inserted = 0, modified = 0;
  for (const op of ops) {
    if (op.type === "equal") equal++;
    else if (op.type === "delete") deleted++;
    else if (op.type === "insert") inserted++;
    else modified++;
  }
  const total = equal + deleted + inserted + modified;
  const sim = similarity != null ? similarity : (total ? Math.round((equal / total) * 10000) / 100 : 100);

  const result = {
    ok: true,
    similarity: sim,
    counts: { equal, deleted, inserted, modified },
    ops,
    summary: `共 ${total} 块，相同 ${equal} 块，删除 ${deleted} 块，新增 ${inserted} 块，修改 ${modified} 块`,
  };

  if (reportPath) {
    const html = buildHtmlReport({
      title: "文件比对报告（含格式）",
      fileA: fileA || "文件 A",
      fileB: fileB || "文件 B",
      similarity: sim,
      ops,
      blocksA, blocksB,
      aiSummary,
      fileMetaA, fileMetaB,
      meta: { time: new Date().toLocaleString("zh-CN") },
    });
    try {
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, html, "utf8");
      result.reportPath = reportPath;
    } catch (e) {
      result.reportError = e.message;
    }
  }
  return result;
}

/* ── 图片差异分析（16×16 网格） ── */
async function analyzeImageDiff(bufA, bufB, gridN = 16) {
  try {
    const { createCanvas, loadImage } = require("@napi-rs/canvas");
    const [imgA, imgB] = await Promise.all([loadImage(bufA), loadImage(bufB)]);
    const w = Math.min(imgA.width, imgB.width), h = Math.min(imgA.height, imgB.height);
    const cA = createCanvas(w, h), cB = createCanvas(w, h);
    const gA = cA.getContext("2d"), gB = cB.getContext("2d");
    gA.drawImage(imgA, 0, 0, w, h); gB.drawImage(imgB, 0, 0, w, h);
    const dA = gA.getImageData(0, 0, w, h).data, dB = gB.getImageData(0, 0, w, h).data;

    const cellW = Math.ceil(w / gridN), cellH = Math.ceil(h / gridN);
    const regions = [];
    let totalDiffPixels = 0;

    for (let gy = 0; gy < gridN; gy++) {
      for (let gx = 0; gx < gridN; gx++) {
        const x0 = gx * cellW, y0 = gy * cellH;
        const x1 = Math.min(x0 + cellW, w), y1 = Math.min(y0 + cellH, h);
        let diffCount = 0, total = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const idx = (y * w + x) * 4;
            const dr = Math.abs(dA[idx] - dB[idx]), dg = Math.abs(dA[idx+1] - dB[idx+1]), db = Math.abs(dA[idx+2] - dB[idx+2]);
            if (dr + dg + db > 30) diffCount++;
            total++;
          }
        }
        totalDiffPixels += diffCount;
        const ratio = total ? diffCount / total : 0;
        if (ratio > 0.15) {
          // 推断差异类型
          let type = "内容变化";
          if (ratio > 0.85) type = "全新区域";
          else if (ratio > 0.5) type = "显著差异";
          // 检测是否纯颜色变化（差异像素颜色一致偏移）
          let isColorShift = true;
          if (diffCount > 0) {
            for (let y = y0; y < y1 && isColorShift; y += 3) {
              for (let x = x0; x < x1; x += 3) {
                const idx = (y * w + x) * 4;
                const dr = dA[idx] - dB[idx], dg = dA[idx+1] - dB[idx+1], db = dA[idx+2] - dB[idx+2];
                if (Math.abs(dr) + Math.abs(dg) + Math.abs(db) > 30 && (Math.abs(dr - dg) > 40 || Math.abs(dg - db) > 40)) {
                  isColorShift = false; break;
                }
              }
            }
            if (isColorShift && ratio > 0.6) type = "颜色变化";
          }
          regions.push({
            x: x0, y: y0, w: x1 - x0, h: y1 - y0,
            diffRatio: Math.round(ratio * 10000) / 100,
            type,
            grid: `行${gy + 1}列${gx + 1}`,
          });
        }
      }
    }
    // 按差异度降序
    regions.sort((a, b) => b.diffRatio - a.diffRatio);
    const totalPixels = w * h;
    const similarity = totalPixels ? Math.round((1 - totalDiffPixels / totalPixels) * 10000) / 100 : 100;
    return { ok: true, similarity, width: w, height: h, regions, gridN };
  } catch (e) {
    return { ok: false, error: "图片差异分析失败: " + e.message, regions: [] };
  }
}

/* ── 生成差异标注图（红框=显著差异 黄框=轻微差异） ── */
async function buildDiffOverlay(bufA, bufB, regions) {
  try {
    const { createCanvas, loadImage } = require("@napi-rs/canvas");
    const [imgA, imgB] = await Promise.all([loadImage(bufA), loadImage(bufB)]);
    const w = Math.min(imgA.width, imgB.width), h = Math.min(imgA.height, imgB.height);
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    // 底图：左右并排缩小，或叠加显示
    ctx.drawImage(imgA, 0, 0, w, h);
    // 半透明叠加图B（差异区域可见）
    ctx.globalAlpha = 0.4;
    ctx.drawImage(imgB, 0, 0, w, h);
    ctx.globalAlpha = 1.0;
    // 标注差异区域
    for (const r of (regions || [])) {
      const isMajor = r.diffRatio > 50;
      ctx.strokeStyle = isMajor ? "rgba(220,38,38,0.9)" : "rgba(234,179,8,0.9)";
      ctx.lineWidth = Math.max(2, Math.floor(w / 300));
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      // 半透明填充
      ctx.fillStyle = isMajor ? "rgba(220,38,38,0.15)" : "rgba(234,179,8,0.15)";
      ctx.fillRect(r.x, r.y, r.w, r.h);
      // 标号
      ctx.fillStyle = isMajor ? "#dc2626" : "#a16207";
      ctx.font = `bold ${Math.max(12, Math.floor(w / 60))}px sans-serif`;
      ctx.fillText(`#${regions.indexOf(r) + 1}`, r.x + 4, r.y + 18);
    }
    return canvas.toBuffer("image/png");
  } catch (e) {
    return null;
  }
}

/* ── 图片转 base64 data URI ── */
function imageToDataUri(buf, mime = "image/png") {
  if (!buf) return "";
  return `data:${mime};base64,${Buffer.from(buf).toString("base64")}`;
}

/* ── 提取图片主色调（像素采样） ── */
async function extractDominantColors(buf, sampleN = 5) {
  try {
    const { createCanvas, loadImage } = require("@napi-rs/canvas");
    const img = await loadImage(buf);
    const w = img.width, h = img.height;
    const canvas = createCanvas(Math.min(w, 200), Math.min(h, 200));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    // 量化到 4 个通道段做颜色桶
    const buckets = {};
    for (let i = 0; i < d.length; i += 16) { // 采样
      const r = d[i], g = d[i+1], b = d[i+2];
      const key = `${r >> 5},${g >> 5},${b >> 5}`;
      if (!buckets[key]) buckets[key] = { r: 0, g: 0, b: 0, count: 0 };
      buckets[key].r += r; buckets[key].g += g; buckets[key].b += b; buckets[key].count++;
    }
    const sorted = Object.values(buckets).sort((a, b) => b.count - a.count).slice(0, sampleN);
    const total = sorted.reduce((s, c) => s + c.count, 0) || 1;
    return sorted.map(c => ({
      hex: "#" + [c.r/c.count, c.g/c.count, c.b/c.count].map(v => Math.round(v).toString(16).padStart(2, "0")).join(""),
      pct: Math.round(c.count / total * 100),
    }));
  } catch (_) {
    return [];
  }
}

/* ── 像素级颜色差异概要（无需 LLM） ── */
async function analyzeColorDiff(bufA, bufB) {
  try {
    const { createCanvas, loadImage } = require("@napi-rs/canvas");
    const [imgA, imgB] = await Promise.all([loadImage(bufA), loadImage(bufB)]);
    const w = Math.min(imgA.width, imgB.width), h = Math.min(imgA.height, imgB.height);
    const cA = createCanvas(w, h), cB = createCanvas(w, h);
    const gA = cA.getContext("2d"), gB = cB.getContext("2d");
    gA.drawImage(imgA, 0, 0, w, h); gB.drawImage(imgB, 0, 0, w, h);
    const dA = gA.getImageData(0, 0, w, h).data, dB = gB.getImageData(0, 0, w, h).data;
    // 累计颜色偏移
    let rSum = 0, gSum = 0, bSum = 0, diffPix = 0, total = w * h;
    for (let i = 0; i < dA.length; i += 4) {
      const dr = dA[i] - dB[i], dg = dA[i+1] - dB[i+1], db = dA[i+2] - dB[i+2];
      if (Math.abs(dr) + Math.abs(dg) + Math.abs(db) > 30) {
        rSum += dr; gSum += dg; bSum += db; diffPix++;
      }
    }
    const avgR = diffPix ? Math.round(rSum / diffPix) : 0;
    const avgG = diffPix ? Math.round(gSum / diffPix) : 0;
    const avgB = diffPix ? Math.round(bSum / diffPix) : 0;
    // 颜色偏向描述
    let colorShiftDesc = "";
    if (Math.abs(avgR) > 10 || Math.abs(avgG) > 10 || Math.abs(avgB) > 10) {
      const parts = [];
      if (avgR > 10) parts.push("偏红"); else if (avgR < -10) parts.push("偏蓝/绿");
      if (avgG > 10) parts.push("偏绿"); else if (avgG < -10) parts.push("偏红/蓝");
      if (avgB > 10) parts.push("偏蓝"); else if (avgB < -10) parts.push("偏红/黄");
      colorShiftDesc = `图B相对图A整体${parts.join("、")}（RGB偏移 ${avgR > 0 ? "+" : ""}${avgR}, ${avgG > 0 ? "+" : ""}${avgG}, ${avgB > 0 ? "+" : ""}${avgB}）`;
    }
    return {
      ok: true,
      diffPixels: diffPix,
      diffPercent: Math.round(diffPix / total * 10000) / 100,
      avgShift: { r: avgR, g: avgG, b: avgB },
      colorShiftDesc,
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

module.exports = {
  extractFileMeta,
  analyzeImageDiff,
  buildDiffOverlay,
  imageToDataUri,
  extractDominantColors,
  analyzeColorDiff,
  diffLines,
  diffWords,
  diffPixels,
  diffBlocks,
  parseStructuredBlocks,
  ocrToBlocks,
  buildHtmlReport,
  compareText,
  preprocessParagraphs,
  hybridDiff,
  editDistance,
  compareBlocks,
};
