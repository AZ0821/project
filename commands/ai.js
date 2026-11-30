"use strict";

function _varsGet(vars, key) {
  if (vars instanceof Map) return vars.get(key);
  return vars ? _varsGet(vars, key) : undefined;
}
function _varsSet(vars, key, value) {
  if (vars instanceof Map) vars.set(key, value);
  else if (vars) _varsSet(vars, key, value);
}
function _varsHas(vars, key) {
  if (vars instanceof Map) return vars.has(key);
  return vars && _varsHas(vars, key);
}
const fs = require("fs");
const path = require("path");
const LlmEngine = require("../llm-engine.js");
const ImgMatch = require("../imgmatch-engine.js").ImgMatch || require("../imgmatch-engine.js");
const OcrVendor = require("../ocr-vendor.js");
const MeasureEngine = require("../measure-engine.js").MeasureEngine || require("../measure-engine.js");

module.exports = {
  "img.clickOffset": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "偏移点击完成" };
  },

  "img.dragTo": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "拖拽到图像完成" };
  },

  "baiduocr.text": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "baiduocr.table": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "baiduocr.invoice": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "baiduocr.card": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "baiduocr.seal": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const task = commandId.split(".")[1]; // text/table/invoice/card/seal
      let img = String(V("img", "") || "");
      const region = String(V("region", "") || "").trim();
      const varName = String(V("var", "ocrResult") || "ocrResult");
      // 识别区域：x,y,w,h → 先裁剪到临时图
      if (region && /^\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+$/.test(region) && img) {
        const [x, y, w, h] = region.split(",").map((n) => Number(n.trim()));
        const tmp = require("os").tmpdir() + "/cyagent-ocr-region-" + Date.now() + ".png";
        const cr = await ImageEngine.crop(img, tmp, { x, y, w, h });
        if (!cr || !cr.ok) return { ok: false, error: "识别区域裁剪失败：" + ((cr && cr.error) || "未知") };
        img = tmp;
      }
      const profile = String(V("profile", "") || (commandId.startsWith("baiduocr.") ? "百度OCR官方" : ""));
      const extra = {};
      if (task === "card" && V("side")) extra.id_card_side = String(V("side"));
      if (task === "card" && V("kind")) extra.kind = String(V("kind"));
      if (V("lang")) extra.language_type = String(V("lang"));
      const r = await withRetry(() => OcrVendor.runTask({
        profile, task, img, extra,
        timeout: Math.max(5000, Number(V("timeout", 30000)) || 30000),
      }), 1, 0);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: {
          [varName]: {
            text: r.text, lines: r.lines, fields: r.fields,
            rows: r.rows, regions: r.regions, raw: r.raw,
          },
          [varName + ".text"]: r.text,
          [varName + ".rows"]: r.rows,
          [varName + ".fields"]: r.fields,
        },
      };
    },

  "baiduocr.snap": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const task = String(V("task", "text") || "text");
      const region = String(V("region", "") || "").trim();
      const varName = String(V("var", "ocrResult") || "ocrResult");
      const shotPath = require("os").tmpdir() + "/cyagent-ocr-snap-" + Date.now() + ".png";
      let shotOpts = {};
      if (region && /^\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+$/.test(region)) {
        const [x, y, w, h] = region.split(",").map((n) => Number(n.trim()));
        shotOpts = { x, y, w, h };
      }
      const shot = await SysEngine.screenshot(shotPath, shotOpts);
      if (!shot.ok) return { ok: false, error: "截图失败：" + shot.error };
      const profile = String(V("profile", "") || (commandId.startsWith("baiduocr.") ? "百度OCR官方" : ""));
      const r = await withRetry(() => OcrVendor.runTask({
        profile, task, img: shot.path,
        timeout: Math.max(5000, Number(V("timeout", 30000)) || 30000),
      }), 1, 0);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: {
          [varName]: { text: r.text, lines: r.lines, fields: r.fields, rows: r.rows, regions: r.regions, raw: r.raw },
          [varName + ".text"]: r.text,
          [varName + ".rows"]: r.rows,
          [varName + ".fields"]: r.fields,
        },
      };
    },

  "cyocr.image": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "cyocr.pdf": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const isPdfCmd = commandId === "cyocr.pdf";
      const apiUrl = String(V("apiUrl", "") || "").trim();
      if (!apiUrl) return { ok: false, error: "apiUrl 为空：请填写完整 API 地址" };
      const authType = String(V("authType", "Token") || "Token").trim();
      const authKey = String(V("authKey", "") ?? "").trim();
      const authPrefix = String(V("authPrefix", "Bearer") || "Bearer").trim();
      const authHeader = String(V("authHeader", "") || "").trim();
      if (authType !== "不认证" && !authKey) return { ok: false, error: "凭据为空：请填写 token/APIKEY（或认证方式选「不认证」）" };
      const csrfToken = String(V("csrfToken", "") ?? "").trim();
      const headers = {};
      headers["accept"] = "application/json"; // 对齐参考代码
      if (authType === "Token") {
        const prefix = authPrefix === "不加前缀" ? "" : (authPrefix || "Bearer") + " ";
        headers[authHeader || "Authorization"] = authHeader ? authKey : prefix + authKey;
      } else if (authType === "APIKEY") headers[authHeader || "X-API-Key"] = authKey;
      // CSRF Token：参考代码始终发送（Django SessionAuthentication 需要）
      if (csrfToken) headers["X-CSRFTOKEN"] = csrfToken;
      const field = String(V("field", isPdfCmd ? "pdf" : "image") || (isPdfCmd ? "pdf" : "image"));
      const mimeType = String(V("mimeType", "image/png") || "image/png");
      const respPath = String(V("respText", "") || "").trim();
      const timeoutSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const timeoutMs = timeoutSec * 1000;
      const varName = String(V("var", isPdfCmd ? "mdPath" : "ocrResult") || (isPdfCmd ? "mdPath" : "ocrResult"));
      const srcPath = String(V(isPdfCmd ? "pdf" : "img", "") || "").trim();
      if (!srcPath) return { ok: false, error: isPdfCmd ? "pdf 为空：请填写输入 PDF 路径" : "img 为空：请填写图片路径" };
      if (!fs.existsSync(srcPath)) return { ok: false, error: "文件不存在: " + srcPath };
      const ext = (require("path").extname(srcPath) || "").toLowerCase();
      if (isPdfCmd) {
        if (ext !== ".pdf") return { ok: false, error: "输入文件不是 PDF: " + srcPath };
      } else {
        const okExt = new Set([".jpg", ".jpeg", ".png", ".bmp", ".gif", ".webp", ".tif", ".tiff"]);
        if (!okExt.has(ext)) return { ok: false, error: "不支持的图片格式（支持 jpg/jpeg/png/bmp/gif/webp/tif/tiff）: " + (ext || "无扩展名") };
      }
      // 响应文本提取：JSONPath-lite（a.b[0].c）→ 自动探测常见字段
      const pickLite = (obj, pth) => {
        let cur = obj;
        for (const seg of String(pth).split(".").filter(Boolean)) {
          const m2 = seg.match(/^(\w+)\[(\d+)\]$/);
          const key = m2 ? m2[1] : seg;
          if (cur == null || typeof cur !== "object") return undefined;
          cur = cur[key];
          if (m2) cur = Array.isArray(cur) ? cur[Number(m2[2])] : undefined;
        }
        return cur;
      };
      const autoText = (json, textBody) => {
        if (typeof json === "string") return json;
        if (json && typeof json === "object") {
          // words_result 数组（崇宇/百度 OCR 标准格式）：拼接每行 words
          if (Array.isArray(json.words_result)) {
            return json.words_result.map((w) => (w && typeof w === "object" ? String(w.words ?? "") : String(w ?? ""))).filter(Boolean).join("\n");
          }
          for (const k of ["text", "result", "content", "markdown", "md", "message"]) {
            const v = json[k];
            if (typeof v === "string" && v) return v;
          }
          const d = json.data;
          if (typeof d === "string" && d) return d;
          if (d && typeof d === "object") {
            if (Array.isArray(d.words_result)) {
              return d.words_result.map((w) => (w && typeof w === "object" ? String(w.words ?? "") : String(w ?? ""))).filter(Boolean).join("\n");
            }
            for (const k of ["text", "content", "markdown", "result"]) {
              if (typeof d[k] === "string" && d[k]) return d[k];
            }
          }
        }
        return String(textBody || "");
      };
      try {
        const fd = new FormData();
        const fbuf = fs.readFileSync(srcPath);
        fd.append(field, new Blob([new Uint8Array(fbuf)], { type: isPdfCmd ? "application/pdf" : mimeType }), require("path").basename(srcPath));
        const url = apiUrl;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        const t0 = Date.now();
        const resp = await fetch(url, { method: "POST", headers, body: fd, signal: ctrl.signal });
        const elapsed = Date.now() - t0;
        clearTimeout(timer);
        const textBody = await resp.text();
        // 后台调用完整信息（1.12.136）
        const hdrs = {};
        try { resp.headers.forEach((v, k) => { hdrs[k] = v; }); } catch (_) {}
        const safeHeaders = {};
        for (const [k, v] of Object.entries(headers)) {
          safeHeaders[k] = /key|token|auth/i.test(k) ? "***" : String(v).slice(0, 50);
        }
        const callInfo = {
          request: { method: "POST", url, headers: safeHeaders, contentType: "multipart/form-data", fileSize: fbuf.length, fieldName: field, mimeType: isPdfCmd ? "application/pdf" : mimeType, authType, authHeaderName: authHeader || (authType === "APIKEY" ? "X-API-Key" : "Authorization"), authKeyLen: authKey.length, hasCsrf: !!csrfToken },
          response: { status: resp.status, statusText: resp.statusText, headers: hdrs, bodyLength: textBody.length, elapsedMs: elapsed },
          raw: textBody.slice(0, 2000),
        };
        if (!resp.ok) return { ok: false, error: `识别接口返回 HTTP ${resp.status}：${textBody.slice(0, 200)}`, callInfo };
        let json = null;
        try { json = JSON.parse(textBody); } catch (_) {}
        const raw = json != null ? json : textBody;
        let outText = "";
        if (respPath) {
          const picked = pickLite(json != null ? json : textBody, respPath);
          outText = picked == null ? "" : (typeof picked === "string" ? picked : JSON.stringify(picked));
        } else {
          outText = autoText(json, textBody);
        }
        if (isPdfCmd) {
          let outPath = String(V("out", "") || "").trim();
          if (!outPath) outPath = srcPath.replace(/\.pdf$/i, "") + ".md";
          try { fs.mkdirSync(require("path").dirname(outPath), { recursive: true }); } catch (_) {}
          fs.writeFileSync(outPath, outText, "utf8");
          return {
            ok: true,
            detail: `PDF→Markdown ${outPath}（${outText.length} 字符 · ${elapsed}ms · HTTP ${resp.status}）`,
            vars: { [varName]: outPath, [varName + "_length"]: outText.length, [varName + "_raw"]: raw },
            callInfo,
          };
        }
        return {
          ok: true,
          detail: `识别成功 · ${String(outText).slice(0, 30)}（${elapsed}ms · HTTP ${resp.status}）`,
          vars: (() => {
            // words_result 结构化输出（崇宇/百度 OCR 标准格式）
            const wr = (json && (Array.isArray(json.words_result) ? json.words_result : Array.isArray(json.data?.words_result) ? json.data.words_result : null));
            const base = { [varName]: outText, [varName + "_length"]: String(outText).length, [varName + "_raw"]: raw };
            if (wr) {
              base[varName + "_count"] = json.words_result_num ?? json.data?.words_result_num ?? wr.length;
              base[varName + "_words"] = wr.map((w) => (w && typeof w === "object" ? String(w.words ?? "") : String(w ?? "")));
              base[varName + "_locations"] = wr.map((w) => (w && typeof w === "object" && w.location ? w.location : null));
            }
            return base;
          })(),
          callInfo,
        };
      } catch (e) {
        // fetch 失败（网络不通/超时）也返回请求诊断
        const errMsg = (e && e.message) || String(e);
        const isAbort = /abort/i.test(errMsg) || e?.name === "AbortError";
        const safeH = {};
        try { for (const [k, v] of Object.entries(headers)) { safeH[k] = /key|token|auth/i.test(k) ? "***" : String(v).slice(0, 50); } } catch (_) {}
        return { ok: false, error: isAbort ? `识别超时（${timeoutSec}秒）：请增大超时秒数或检查网络/服务` : "识别请求失败: " + errMsg, callInfo: { request: { method: "POST", headers: safeH, authType, authHeaderName: authHeader || (authType === "APIKEY" ? "X-API-Key" : "Authorization"), authKeyLen: authKey.length, hasCsrf: !!csrfToken }, error: errMsg } };
      }
    },

  "llm.chat": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const prompt = resolveMessage(ins.prompt, vars);
      if (!prompt.trim()) return { ok: false, error: "提问内容为空" };
      const system = ins.system ? resolveMessage(ins.system, vars) : "";
      const varName = String(V("var", "llmAnswer") || "llmAnswer");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runChat({
        profile, prompt, system,
        model: String(V("model", "") || ""),
        temperature: Number(V("temperature", -1)) >= 0 ? Number(V("temperature")) : undefined,
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
        vars: { [varName]: r.text },
        value: r.text,
        usage: r.usage || null,
      };
  },

  "llm.extract": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const text = resolveMessage(ins.text, vars);
      if (!text.trim()) return { ok: false, error: "源文本为空" };
      const fields = String(V("fields", "") || "");
      if (!fields.trim()) return { ok: false, error: "请填写要抽取的字段名（逗号分隔）" };
      const varName = String(V("var", "llmData") || "llmData");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runExtract({
        profile, text, fields,
        format: String(V("format", "json") || "json"),
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: { [varName]: r.value, [varName + ".rows"]: Array.isArray(r.value) ? r.value : null },
        value: r.value,
        usage: r.usage || null,
      };
  },

  "llm.summarize": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const text = resolveMessage(ins.text, vars);
      if (!text.trim()) return { ok: false, error: "源文本为空" };
      const varName = String(V("var", "llmSummary") || "llmSummary");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runSummarize({
        profile, text,
        length: String(V("length", "medium") || "medium"),
        style: String(V("style", "paragraph") || "paragraph"),
        language: String(V("language", "") || ""),
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
        vars: { [varName]: r.text },
        value: r.text,
        usage: r.usage || null,
      };
  },

  "llm.translate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const text = resolveMessage(ins.text, vars);
      if (!text.trim()) return { ok: false, error: "源文本为空" };
      const varName = String(V("var", "llmTranslation") || "llmTranslation");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runTranslate({
        profile, text,
        targetLang: String(V("targetLang", "中文") || "中文"),
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
        vars: { [varName]: r.text },
        value: r.text,
        usage: r.usage || null,
      };
  },

  "llm.classify": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const text = resolveMessage(ins.text, vars);
      if (!text.trim()) return { ok: false, error: "源文本为空" };
      const categories = String(V("categories", "") || "");
      if (!categories.trim()) return { ok: false, error: "请填写候选类别（逗号分隔）" };
      const varName = String(V("var", "llmLabel") || "llmLabel");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runClassify({
        profile, text, categories,
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: { [varName]: r.value },
        value: r.value,
        usage: r.usage || null,
      };
  },

  "llm.write": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const instruction = resolveMessage(ins.instruction, vars);
      if (!instruction.trim()) return { ok: false, error: "写作要求为空" };
      const context = ins.context ? resolveMessage(ins.context, vars) : "";
      const varName = String(V("var", "llmDraft") || "llmDraft");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runWrite({
        profile, instruction, context,
        length: String(V("length", "") || ""),
        style: String(V("style", "") || ""),
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
        vars: { [varName]: r.text },
        value: r.text,
        usage: r.usage || null,
      };
    },

  "llmv.imageQA": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "llmv.imageExtract": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      // 图片：空路径=自动截图（与 *.snap 同思路）
      let img = String(V("image", "") || "");
      if (!img) {
        const shotPath = require("os").tmpdir() + "/cyagent-llmv-snap-" + Date.now() + ".png";
        const shot = await SysEngine.screenshot(shotPath, {});
        if (!shot.ok) return { ok: false, error: "截图失败：" + shot.error };
        img = shot.path;
      }
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const model = String(V("model", "") || "");
      if (commandId === "llmv.imageQA") {
        const question = resolveMessage(ins.question, vars);
        if (!question.trim()) return { ok: false, error: "问题内容为空" };
        const varName = String(V("var", "llmAnswer") || "llmAnswer");
        const r = await LlmEngine.runImageQA({
          profile, image: img, question, model,
          timeoutMs: Math.max(30000, sec * 1000 + 5000),
        });
        if (!r.ok) return { ok: false, error: r.error };
        return {
          ok: true,
          detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
          vars: { [varName]: r.text },
          value: r.text,
          usage: r.usage || null,
        };
      }
      const fields = String(V("fields", "") || "");
      if (!fields.trim()) return { ok: false, error: "请填写要抽取的字段名（逗号分隔）" };
      const varName = String(V("var", "llmData") || "llmData");
      const r = await LlmEngine.runImageExtract({
        profile, image: img, fields,
        format: String(V("format", "json") || "json"),
        model,
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: { [varName]: r.value, [varName + ".rows"]: Array.isArray(r.value) ? r.value : null },
        value: r.value,
        usage: r.usage || null,
      };
    },

  "measure.calibrate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const MeasureEngine = require("./measure-engine.js");
      const imgPath = String(V("image", "") || "");
      if (!imgPath) return { ok: false, error: "请指定图片路径" };
      const refObject = String(V("refObject", "银行卡") || "银行卡");
      const refW = Number(V("refWidth", 8.56)) || 8.56;
      const refH = Number(V("refHeight", 5.398)) || 5.398;
      const varName = String(V("var", "pixelPerCm") || "pixelPerCm");
      const rX = V("regionX", "") === "" ? 0 : Number(V("regionX"));
      const rY = V("regionY", "") === "" ? 0 : Number(V("regionY"));
      const rW = V("regionW", "") === "" ? 0 : Number(V("regionW"));
      const rH = V("regionH", "") === "" ? 0 : Number(V("regionH"));
      const refRegion = rW > 0 && rH > 0 ? { x: rX, y: rY, w: rW, h: rH } : null;
      const r = MeasureEngine.calibrate(imgPath, refObject, refW, refH, refRegion);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: "校准完成 · 比例尺 " + r.pixelPerCm + " 像素/厘米",
        vars: {
          [varName]: r.pixelPerCm,
          [varName + "_area"]: r.refArea,
          [varName + "_rect"]: r.refRect,
        },
      };
  },

  "measure.object": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const MeasureEngine = require("./measure-engine.js");
      const imgPath2 = String(V("image", "") || "");
      if (!imgPath2) return { ok: false, error: "请指定图片路径" };
      const calibVar = String(V("calibVar", "pixelPerCm") || "pixelPerCm");
      const pixelPerCm = Number(V("pixelPerCm", 0)) || Number(vars && _varsGet(vars, calibVar)) || 0;
      if (!pixelPerCm) return { ok: false, error: "比例尺未设置（请先执行测量校准）" };
      const rx = V("regionX", "") === "" ? 0 : Number(V("regionX"));
      const ry = V("regionY", "") === "" ? 0 : Number(V("regionY"));
      const rw = V("regionW", "") === "" ? 0 : Number(V("regionW"));
      const rh = V("regionH", "") === "" ? 0 : Number(V("regionH"));
      const region = rw > 0 && rh > 0 ? { x: rx, y: ry, w: rw, h: rh } : null;
      const varPrefix = String(V("var", "measure") || "measure");
      const r2 = MeasureEngine.measureObject(imgPath2, pixelPerCm, region);
      if (!r2.ok) return { ok: false, error: r2.error };
      return {
        ok: true,
        detail: "测量完成 · " + r2.widthCm + "cm × " + r2.heightCm + "cm",
        vars: {
          [varPrefix + "_width"]: r2.widthCm,
          [varPrefix + "_height"]: r2.heightCm,
          [varPrefix + "_diagonal"]: r2.diagonalCm,
          [varPrefix + "_area"]: r2.areaCm2,
          [varPrefix + "_bbox"]: r2.bbox,
          [varPrefix + "_confidence"]: r2.confidence,
        },
      };
  },

  "measure.quick": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const ME = require("./measure-engine.js");
      const img = String(V("image", "") || "");
      if (!img) return { ok: false, error: "请指定图片路径" };
      const refObj = String(V("refObject", "银行卡") || "银行卡");
      const varP = String(V("var", "measure") || "measure");
      const r = ME.measureQuick(img, refObj);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: "快速测量 · " + r.widthCm + "cm × " + r.heightCm + "cm",
        vars: {
          [varP + "_width"]: r.widthCm,
          [varP + "_height"]: r.heightCm,
          [varP + "_diagonal"]: r.diagonalCm,
          [varP + "_area"]: r.areaCm2,
          [varP + "_bbox"]: r.bbox,
          [varP + "_confidence"]: r.confidence,
        },
      };
  },

  "measure.batch": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const ME = require("./measure-engine.js");
      const dir = String(V("imageDir", "") || "");
      if (!dir) return { ok: false, error: "请指定图片目录" };
      const refObj2 = String(V("refObject", "银行卡") || "银行卡");
      const varB = String(V("var", "batchResults") || "batchResults");
      const r2 = ME.measureBatch(dir, refObj2);
      if (!r2.ok) return { ok: false, error: r2.error };
      return {
        ok: true,
        detail: "批量测量 · " + r2.success + "/" + r2.count + " 张成功",
        vars: {
          [varB]: r2.results,
          [varB + "_count"]: r2.count,
          [varB + "_success"]: r2.success,
        },
      };
  },

  "measure.phone": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      timeoutMs = 3600000; // 1 hour for measurement
      const ME = require("./measure-engine.js");
      const img = String(V("image", "") || "");
      if (!img) return { ok: false, error: "请指定图片路径" };
      const refObj = String(V("refObject", "A4纸") || "A4纸");
      const varP = String(V("var", "phone") || "phone");
      const _rx = V("regionX","") === "" ? 0 : Number(V("regionX")); const _ry = V("regionY","") === "" ? 0 : Number(V("regionY")); const _rw = V("regionW","") === "" ? 0 : Number(V("regionW")); const _rh = V("regionH","") === "" ? 0 : Number(V("regionH")); const _region = _rw > 0 && _rh > 0 ? { x: _rx, y: _ry, w: _rw, h: _rh } : null; const r = ME.measurePhone(img, refObj, _region);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: "手机测量 · " + r.widthCm + "cm × " + r.heightCm + "cm",
        vars: {
          [varP + "_width"]: r.widthCm,
          [varP + "_height"]: r.heightCm,
          [varP + "_diagonal"]: r.diagonalCm,
          [varP + "_area"]: r.areaCm2,
          [varP + "_bbox"]: r.bbox,
          [varP + "_confidence"]: r.confidence,
        },
      };
  },

  "measure.phone2view": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      timeoutMs = 3600000;
      const ME = require("./measure-engine.js");
      const imgA = String(V("imageA", "") || "");
      const imgB = String(V("imageB", "") || "");
      if (!imgA) return { ok: false, error: "请指定正面照片路径" };
      const refObj = String(V("refObject", "A4纸") || "A4纸");
      const varP = String(V("var", "phone") || "phone");
      const r = ME.measurePhone2View(imgA, imgB, refObj);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: "双视角测量 · " + r.lengthCm + "×" + r.widthCm + "×" + r.thicknessCm + "cm",
        vars: {
          [varP + "_length"]: r.lengthCm,
          [varP + "_width"]: r.widthCm,
          [varP + "_thickness"]: r.thicknessCm,
          [varP + "_crossCheck"]: r.crossCheck,
          [varP + "_confidence"]: r.confidence,
        },
      };
    },

  "img.find": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "img.findAll": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "img.exists": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "img.click": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "img.move": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "img.wait": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const tpl = String(V("image", "") || "");
      if (!tpl) return { ok: false, error: "请指定模板图路径" };
      const threshold = Math.min(1, Math.max(0, Number(V("threshold", 0.85)) || 0.85));
      const tolerance = Math.max(0, Math.min(255, Number(V("tolerance", 0)) || 0));
      // 缩放范围："0.8-1.2" 或单值 "1.5"
      let scaleMin = 1, scaleMax = 1;
      const scaleRaw = String(V("scale", "") || "").trim();
      if (scaleRaw) {
        const parts2 = scaleRaw.split(/[-~～]/).map((x) => Number(x.trim())).filter((x) => !isNaN(x) && x > 0);
        if (parts2.length === 2) { scaleMin = Math.min(parts2[0], parts2[1]); scaleMax = Math.max(parts2[0], parts2[1]); }
        else if (parts2.length === 1) { scaleMin = scaleMax = parts2[0]; }
      }
      let region = null;
      const regionRaw = String(V("region", "") || "").trim();
      if (regionRaw && /^\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+$/.test(regionRaw)) {
        const [x, y, w, h] = regionRaw.split(",").map((n) => Number(n.trim()));
        region = { x, y, w, h };
      }
      // 截图 → 匹配（每次尝试重新截图）
      const matchOpts = { threshold, region, tolerance, scaleMin, scaleMax };
      const shotAndFind = async () => {
        const shotPath = require("os").tmpdir() + "/cyagent-imgmatch-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6) + ".png";
        const shot = await SysEngine.screenshot(shotPath, {});
        if (!shot.ok) return { ok: false, error: "截图失败：" + shot.error };
        return await ImgMatch.findMatch(shot.path, tpl, matchOpts);
      };
      const shotAndFindAll = async () => {
        const shotPath = require("os").tmpdir() + "/cyagent-imgmatch-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6) + ".png";
        const shot = await SysEngine.screenshot(shotPath, {});
        if (!shot.ok) return { ok: false, error: "截图失败：" + shot.error };
        return await ImgMatch.findAllMatch(shot.path, tpl, Object.assign({}, matchOpts, { max: Math.max(1, Number(V("max", 20)) || 20) }));
      };

      // ── img.findAll：全部匹配（NMS 去重数组）──
      if (commandId === "img.findAll") {
        const varName = String(V("var", "imgList") || "imgList");
        const r2 = await shotAndFindAll();
        if (!r2.ok) return { ok: false, error: r2.error };
        const rows = r2.matches.map((m) => ({ x: m.x, y: m.y, w: m.w, h: m.h, cx: m.cx, cy: m.cy, confidence: m.confidence }));
        return {
          ok: true,
          detail: `找到 ${rows.length} 处匹配`,
          vars: { [varName]: rows, [varName + "_count"]: rows.length },
        };
      }

      // ── img.wait：轮询出现/消失，超时走取消语义 ──
      if (commandId === "img.wait") {
        const mode = String(V("state", "appear") || "appear");
        const sec = Math.max(1, Number(V("timeout", 30)) || 30);
        const varName = String(V("var", "imgFound") || "imgFound");
        const t0 = Date.now();
        const budget = sec * 1000;
        for (;;) {
          const f = await shotAndFind();
          if (!f.ok) return { ok: false, error: f.error };
          const done = mode === "disappear" ? !f.found : f.found;
          if (done) {
            return {
              ok: true,
              detail: mode === "disappear" ? `图像已消失（${f.detail}）` : `图像已出现（${f.detail}）`,
              vars: { [varName]: true, [varName + ".pos"]: f.found ? { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence } : null },
            };
          }
          if (Date.now() - t0 >= budget) {
            return {
              ok: true,
              detail: `等待图像${mode === "disappear" ? "消失" : "出现"}超时，按取消处理`,
              vars: { [varName]: false },
              timedOut: true,
              cancelled: true,
            };
          }
          await sleep(400);
        }
      }

      // ── img.find / img.exists：单次 ──
      if (commandId === "img.find" || commandId === "img.exists") {
        const varName = String(V("var", commandId === "img.exists" ? "imgExists" : "imgPos") || "imgPos");
        const f = await shotAndFind();
        if (!f.ok) return { ok: false, error: f.error };
        if (commandId === "img.exists") {
          return {
            ok: true,
            detail: `图像${f.found ? "存在" : "不存在"}（${f.detail}）`,
            vars: { [varName]: !!f.found },
            value: !!f.found,
          };
        }
        if (!f.found) return { ok: false, error: `未找到图像（相似度 ${Math.round(f.confidence * 100)}% < 阈值 ${Math.round(threshold * 100)}%）` };
        return {
          ok: true,
          detail: `找到图像 ${f.detail}`,
          vars: {
            [varName]: { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence },
            [varName + ".x"]: f.x, [varName + ".y"]: f.y,
          },
          value: { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence },
        };
      }

      // ── img.click / img.move：重试查找 → 高亮 → 动作 ──
      const retries = Math.max(0, Math.min(10, Number(V("retries", 3)) || 0));
      const doHighlight = V("highlight", true) === true || V("highlight", true) === "true";
      const sec2 = Math.max(5, Number(V("timeout", 30)) || 30);
      const deadline = Date.now() + sec2 * 1000;
      let f = null;
      for (let attempt = 0; attempt <= retries; attempt++) {
        f = await shotAndFind();
        if (f.ok && f.found) break;
        if (attempt < retries && Date.now() < deadline) await sleep(300);
      }
      if (!f || !f.ok) return { ok: false, error: (f && f.error) || "查找失败" };
      if (!f.found) {
        return { ok: false, error: `未找到图像（相似度 ${Math.round(f.confidence * 100)}% < 阈值 ${Math.round(threshold * 100)}%），已重试 ${retries} 次` };
      }
      const ox = Number(V("offsetX", 0)) || 0;
      const oy = Number(V("offsetY", 0)) || 0;
      const px = f.cx + ox, py = f.cy + oy;
      // 点击/悬停前高亮命中位置（调试友好）
      if (doHighlight) {
        await ImgMatch.highlight(f.x, f.y, f.width, f.height, commandId === "img.click" ? 600 : 500, { BrowserWindow, screen });
      }
      if (commandId === "img.click") {
        const button = String(V("button", "left") || "left");
        const clickCount = Math.max(1, Number(V("clickCount", 1)) || 1);
        const cr = await DeskEngine.mouseClick(px, py, button, clickCount, 80);
        if (!cr.ok) return { ok: false, error: cr.error };
        return {
          ok: true,
          detail: `点击图像（${f.detail} → ${button} ×${clickCount} @(${px},${py})）`,
          vars: { imgPos: { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence } },
        };
      }
      const mr = await DeskEngine.mouseMove(px, py, false);
      if (!mr.ok) return { ok: false, error: mr.error };
      return {
        ok: true,
        detail: `悬停到图像（${f.detail} → (${px},${py})）`,
        vars: { imgPos: { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence } },
      };
    },

  "ocr.image": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "ocrText") || "ocrText");
      const r = await ImageEngine.ocr(V("path", ""), V("lang", ""));
      if (r.ok) {
        await OcrHistory.add({ image: V("path", ""), text: r.text, lang: V("lang", ""), source: "ocr.image" });
      }
      return r.ok
        ? { ok: true, detail: `识别 ${r.detail}`, vars: { [varName]: r.text, [varName + "_length"]: r.text.length } }
        : { ok: false, error: r.error };
  },

  "ocr.capture": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      // 截图识别联动：截图 → 立即 OCR
      const varName = String(V("var", "ocrText") || "ocrText");
      const outPath = String(V("path", "") || "").trim();
      const shotPath = outPath || path.join(app.getPath("temp"), "fc-ocr-" + Date.now() + ".png");
      const shot = await SysEngine.screenshot(shotPath, {
        x: V("x", 0), y: V("y", 0), w: V("w", 0), h: V("h", 0),
      });
      if (!shot.ok) return { ok: false, error: "截图失败: " + shot.error };
      const r = await ImageEngine.ocr(shot.path, V("lang", ""));
      if (!r.ok) return { ok: false, error: "识别失败: " + r.error };
      await OcrHistory.add({ image: shot.path, text: r.text, lang: V("lang", ""), source: "ocr.capture" });
      return {
        ok: true,
        detail: `截图(${shot.region}) → 识别 ${r.detail}`,
        vars: { [varName]: r.text, [varName + "_length"]: r.text.length, [varName + "_image"]: shot.path },
        path: shot.path,
      };
  },

};
