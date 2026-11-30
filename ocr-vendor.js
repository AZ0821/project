/* ═══════════════════════════════════════════════════════
   图像识别接口引擎（OCR Vendor）
   - 百度OCR官方预设（token 鉴权）+ 自定义第三方接口（崇宇等）
   - 配置存 Documents/CYAgent识别接口/profiles.json
   - 统一输出契约：{ ok, text, lines[], fields{}, rows[][], regions[], raw, detail }
   - JSONPath 映射：$.a.b[0].c / $.a[*].b
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
const os = require("os");

const TASKS = ["seal", "text", "table", "invoice", "card"];

function profilesDir() {
  return path.join(os.homedir(), "Documents", "CYAgent识别接口");
}
function profilesFile() {
  return path.join(profilesDir(), "profiles.json");
}

function baiduPreset() {
  return {
    name: "百度OCR官方",
    kind: "baidu",
    baseURL: "https://aip.baidubce.com",
    auth: { type: "baidu-token", apiKey: "", secretKey: "" },
    tasks: {
      text: {
        path: "/rest/2.0/ocr/v1/general_basic",
        respText: "$.words_result[*].words",
        respLines: "$.words_result[*].words",
      },
      table: { path: "/rest/2.0/ocr/v1/form", respRows: "$.forms_result[*].body" },
      invoice: { path: "/rest/2.0/ocr/v1/vat_invoice", respFields: "$.words_result" },
      card: { path: "/rest/2.0/ocr/v1/idcard", respFields: "$.words_result", extraParams: { id_card_side: "front" } },
      seal: { path: "/rest/2.0/ocr/v1/seal", respRegions: "$.result[*]" },
    },
  };
}

function loadAll() {
  try {
    const raw = fs.readFileSync(profilesFile(), "utf8");
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}
function saveAll(list) {
  fs.mkdirSync(profilesDir(), { recursive: true });
  fs.writeFileSync(profilesFile(), JSON.stringify(list, null, 2), "utf8");
}
function ensurePreset() {
  const list = loadAll();
  if (!list.some((p) => p.kind === "baidu" || p.name === "百度OCR官方")) {
    list.unshift(baiduPreset());
    saveAll(list);
  }
  return list;
}

function listProfiles() {
  const list = ensurePreset();
  return list.map((p) => ({
    name: p.name,
    kind: p.kind || "custom",
    baseURL: p.baseURL || "",
    taskNames: Object.keys(p.tasks || {}),
    hasKey: !!(p.auth && (p.auth.apiKey || p.auth.value)),
  }));
}
function getProfile(name) {
  return ensurePreset().find((p) => p.name === name) || null;
}
function saveProfile(profile) {
  if (!profile || !profile.name) return { ok: false, error: "配置名称不能为空" };
  const list = ensurePreset();
  const i = list.findIndex((p) => p.name === profile.name);
  if (i >= 0) list[i] = profile;
  else list.push(profile);
  saveAll(list);
  return { ok: true, detail: `已保存识别接口配置「${profile.name}」` };
}
function removeProfile(name) {
  const list = ensurePreset().filter((p) => p.name !== name);
  saveAll(list);
  return { ok: true, detail: `已删除识别接口配置「${name}」` };
}

/* ── JSONPath：$.a.b[0].c / $.a[*].b ── */
function jsonPick(root, expr) {
  if (expr == null || expr === "") return undefined;
  let e = String(expr).trim();
  if (e.startsWith("$.")) e = e.slice(2);
  else if (e.startsWith("$")) e = e.slice(1);
  if (!e) return root;
  // 切分段：name / [n] / [*]
  const segs = [];
  const re = /([^.\[\]]+)|\[(\*|\d+)\]/g;
  let m;
  while ((m = re.exec(e))) {
    if (m[1] != null) segs.push(m[1]);
    else segs.push(m[2] === "*" ? "*" : Number(m[2]));
  }
  const walk = (cur, i) => {
    if (cur == null) return undefined;
    if (i >= segs.length) return cur;
    const s = segs[i];
    if (s === "*") {
      if (!Array.isArray(cur)) return undefined;
      return cur.map((x) => walk(x, i + 1)).filter((x) => x !== undefined);
    }
    return walk(cur[s], i + 1);
  };
  return walk(root, 0);
}

/* ── 百度 token（缓存 30 天）── */
const tokenCache = { token: "", exp: 0, key: "" };
async function baiduToken(apiKey, secretKey) {
  const ck = apiKey + "|" + secretKey;
  if (tokenCache.token && tokenCache.key === ck && Date.now() < tokenCache.exp) return tokenCache.token;
  if (!apiKey || !secretKey) return null;
  const u = `https://aip.baidubce.com/oauth/2.0/token?grant_type=client_credentials&client_id=${encodeURIComponent(apiKey)}&client_secret=${encodeURIComponent(secretKey)}`;
  const r = await fetch(u, { method: "POST" });
  const j = await r.json().catch(() => null);
  if (!j || !j.access_token) return null;
  tokenCache.token = j.access_token;
  tokenCache.key = ck;
  tokenCache.exp = Date.now() + Math.max(60, Number(j.expires_in || 2592000) - 600) * 1000;
  return tokenCache.token;
}

function httpJson(url, opts, timeoutMs) {
  return new Promise((resolve) => {
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => {
      try { ctl && ctl.abort(); } catch (e) {}
    }, Math.max(3000, Number(timeoutMs) || 30000));
    fetch(url, Object.assign({}, opts, { signal: ctl ? ctl.signal : undefined }))
      .then(async (res) => {
        clearTimeout(timer);
        const text = await res.text().catch(() => "");
        let json = null;
        try { json = JSON.parse(text); } catch (e) {}
        resolve({ ok: res.ok, status: res.status, text, json });
      })
      .catch((e) => {
        clearTimeout(timer);
        resolve({ ok: false, status: 0, error: (e && e.message) || "请求失败" });
      });
  });
}

/* ── 结果归一化 ── */
function normText(v) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) {
    return v
      .map((x) => {
        if (x == null) return "";
        if (typeof x === "string") return x;
        return String(x.words ?? x.text ?? x.word ?? x.content ?? x.value ?? "");
      })
      .filter(Boolean)
      .join("\n");
  }
  if (typeof v === "object") return String(v.words ?? v.text ?? v.word ?? v.content ?? "");
  return String(v);
}
function normFields(v) {
  if (v == null) return {};
  if (!Array.isArray(v) && typeof v === "object") return v;
  const out = {};
  if (Array.isArray(v)) {
    for (const it of v) {
      if (it && typeof it === "object") {
        const k = String(it.key ?? it.name ?? it.field ?? it.label ?? "");
        const val = it.value ?? it.val ?? it.text ?? it.words ?? "";
        if (k) out[k] = val;
      }
    }
  }
  return out;
}
function normRows(v) {
  if (!Array.isArray(v)) return [];
  if (!v.length) return [];
  if (Array.isArray(v[0])) return v.map((r) => r.map((c) => (c == null ? "" : typeof c === "object" ? String(c.words ?? c.text ?? c.value ?? "") : String(c))));
  if (typeof v[0] === "object") {
    // 百度 form body：{row, col, words} 稀疏格 → 稠密表
    if (v[0].row != null && (v[0].col != null || v[0].column != null)) {
      let maxR = 0, maxC = 0;
      for (const c of v) {
        maxR = Math.max(maxR, Number(c.row || 0));
        maxC = Math.max(maxC, Number(c.col ?? c.column ?? 0));
      }
      const grid = Array.from({ length: maxR }, () => Array.from({ length: maxC }, () => ""));
      for (const c of v) {
        const r = Number(c.row || 0) - 1, col = Number(c.col ?? c.column ?? 0) - 1;
        if (r >= 0 && col >= 0) grid[r][col] = String(c.words ?? c.text ?? c.value ?? "");
      }
      return grid;
    }
    // 对象行 → 按键取表
    const keys = Object.keys(v[0]);
    return [keys].concat(v.map((o) => keys.map((k) => String(o[k] ?? ""))));
  }
  return [];
}
function normRegions(v) {
  if (!Array.isArray(v)) return [];
  return v
    .map((r) => {
      if (!r || typeof r !== "object") return null;
      const loc = r.location || r.rect || r;
      return {
        x: Number(loc.left ?? loc.x ?? 0),
        y: Number(loc.top ?? loc.y ?? 0),
        w: Number(loc.width ?? loc.w ?? 0),
        h: Number(loc.height ?? loc.h ?? 0),
        text: String(r.words ?? r.text ?? r.name ?? ""),
        score: Number(r.probability ?? r.score ?? 0),
      };
    })
    .filter(Boolean);
}

function readImgBase64(imgPath) {
  try {
    if (!imgPath || !fs.existsSync(imgPath)) return null;
    return fs.readFileSync(imgPath).toString("base64");
  } catch (_) {
    return null;
  }
}

/* ── 核心：执行识别任务 ── */
async function runTask(opts) {
  const o = opts || {};
  const profileName = String(o.profile || "").trim();
  const task = String(o.task || "text").trim();
  const imgPath = String(o.img || "").trim();
  const timeout = Math.max(5000, Number(o.timeout) || 30000);
  const extra = o.extra || {};

  const prof = getProfile(profileName);
  if (!prof) return { ok: false, error: `未找到识别接口配置「${profileName}」，请在「图像识别 → ⚙ 识别接口」中配置` };
  const tcfg = (prof.tasks || {})[task];
  if (!tcfg) return { ok: false, error: `配置「${profileName}」未定义任务「${task}」` };
  if (!tcfg.path) return { ok: false, error: `配置「${profileName}」任务「${task}」未填写接口路径` };

  const b64 = readImgBase64(imgPath);
  if (!b64) return { ok: false, error: `图片不存在或不可读：${imgPath}` };

  const isBaidu = prof.kind === "baidu";
  let url = String(prof.baseURL || "").replace(/\/+$/, "") + tcfg.path;
  const method = String(tcfg.method || "POST").toUpperCase();

  // ── 构造请求 ──
  let fetchOpts;
  if (isBaidu) {
    const auth = prof.auth || {};
    const token = await baiduToken(auth.apiKey || "", auth.secretKey || "");
    if (!token) return { ok: false, error: "百度OCR：请先在识别接口配置中填写 apiKey / secretKey" };
    url += (url.includes("?") ? "&" : "?") + "access_token=" + encodeURIComponent(token);
    const params = new URLSearchParams();
    params.set("image", b64);
    for (const [k, v] of Object.entries(Object.assign({}, tcfg.extraParams || {}, extra))) {
      if (v != null && v !== "") params.set(k, String(v));
    }
    fetchOpts = {
      method,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    };
  } else {
    const imgField = tcfg.imgField || "image";
    const enc = tcfg.imgEncoding || "base64";
    const headers = {};
    const auth = prof.auth || {};
    const atype = auth.type || "none";
    if (atype === "header" && auth.key) headers[auth.key] = auth.value || "";
    else if (atype === "bearer") headers["Authorization"] = "Bearer " + (auth.value || "");
    else if (atype === "query" && auth.key) url += (url.includes("?") ? "&" : "?") + encodeURIComponent(auth.key) + "=" + encodeURIComponent(auth.value || "");
    const bodyParams = Object.assign({}, tcfg.extraParams || {}, extra);
    if (enc === "url") {
      bodyParams[imgField] = imgPath;
      headers["Content-Type"] = "application/json; charset=utf-8";
      fetchOpts = { method, headers, body: JSON.stringify(bodyParams) };
    } else if (enc === "file") {
      const fd = new FormData();
      const buf = fs.readFileSync(imgPath);
      fd.append(imgField, new Blob([buf]), path.basename(imgPath) || "image.png");
      for (const [k, v] of Object.entries(bodyParams)) fd.append(k, String(v));
      fetchOpts = { method, headers, body: fd }; // multipart 自动带 boundary
    } else {
      bodyParams[imgField] = b64;
      headers["Content-Type"] = "application/json; charset=utf-8";
      fetchOpts = { method, headers, body: JSON.stringify(bodyParams) };
    }
  }

  const r = await httpJson(url, fetchOpts, timeout);
  if (!r.ok && r.error) return { ok: false, error: `识别请求失败：${r.error}` };
  const raw = r.json != null ? r.json : r.text;
  if (!r.ok) {
    const msg = (r.json && (r.json.error_msg || r.json.message || r.json.error)) || String(r.text || "").slice(0, 200);
    return { ok: false, error: `识别接口返回 HTTP ${r.status}：${msg}`, raw };
  }
  // 百度 errcode/ error_code
  const ec = r.json && (r.json.error_code ?? r.json.code);
  if (ec != null && Number(ec) !== 0 && r.json.error_msg !== undefined && !r.json.words_result && !r.json.result && !r.json.forms_result) {
    return { ok: false, error: `识别接口错误 ${ec}：${r.json.error_msg || r.json.message || "未知"}`, raw };
  }

  const text = normText(jsonPick(r.json, tcfg.respText) ?? r.json?.text ?? r.json?.result?.text);
  const lines = (() => {
    const lv = jsonPick(r.json, tcfg.respLines || tcfg.respText);
    if (!Array.isArray(lv)) return text ? text.split("\n") : [];
    return lv.map((x) => (typeof x === "string" ? x : String(x.words ?? x.text ?? x.word ?? x.content ?? ""))).filter(Boolean);
  })();
  const fields = normFields(jsonPick(r.json, tcfg.respFields));
  const rows = normRows(jsonPick(r.json, tcfg.respRows));
  const regions = normRegions(jsonPick(r.json, tcfg.respRegions));
  // fields 单层 JSON 化（baidu words_result 对象）
  if (!Object.keys(fields).length && r.json && typeof r.json === "object") {
    const wr = r.json.words_result;
    if (wr && !Array.isArray(wr) && typeof wr === "object") Object.assign(fields, wr);
  }

  return {
    ok: true,
    text,
    lines,
    fields,
    rows,
    regions,
    raw,
    detail: `识别成功（${profileName}/${task}）${text ? " · " + text.slice(0, 30) : rows.length ? " · " + rows.length + "行" : Object.keys(fields).length ? " · " + Object.keys(fields).length + "字段" : ""}`,
  };
}

/* ── 接口试测（1×1 PNG 探测连通性）── */
async function testProfile(name, task) {
  const prof = getProfile(name);
  if (!prof) return { ok: false, error: `未找到配置「${name}」` };
  const t = task || Object.keys(prof.tasks || {})[0];
  if (!t) return { ok: false, error: "配置没有任何任务" };
  // 1×1 红色 PNG
  const tiny = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
  );
  const tmp = path.join(os.tmpdir(), "cyagent-ocr-probe.png");
  try { fs.writeFileSync(tmp, tiny); } catch (e) {
    return { ok: false, error: "无法写临时图片：" + e.message };
  }
  try {
    const r = await runTask({ profile: name, task: t, img: tmp, timeout: 15000 });
    return {
      ok: r.ok,
      error: r.error,
      detail: r.ok ? `接口连通（${name}/${t}）HTTP 成功` : r.error,
      sample: r.ok ? { text: String(r.text || "").slice(0, 80), fields: Object.keys(r.fields || {}).slice(0, 5), rows: (r.rows || []).length } : null,
    };
  } finally {
    try { fs.unlinkSync(tmp); } catch (e) {}
  }
}

/** 图片 OCR → Markdown */
async function ocrImageToMarkdown(imgPath, opts) {
  const o = opts || {};
  // 大模型 OCR
  if (o.engine !== "windows" && o.profile) {
    try {
      const LLM = require("./llm-engine.js");
      const prompt = o.formatStyle === "纯文本"
        ? "请识别图片中的文字，只输出纯文本内容，不要格式。"
        : o.formatStyle === "保留表格"
          ? "请识别图片中的文字，保留表格格式（Markdown 表格），其他内容输出纯文本。"
          : "请识别图片中的文字，保留文档结构（标题用#，列表用-，表格用Markdown表格，加粗用**）。输出Markdown格式。";
      const r = await LLM.visionOCR(imgPath, { profile: o.profile, model: o.model, prompt, language: o.language });
      const rawText = r && r.text ? r.text : (typeof r === 'string' ? r : "");
      return ocrToMarkdown(rawText, o.formatStyle);
    } catch (e) {
      console.error("大模型 OCR 失败:", e.message);
    }
  }
  // Windows OCR 兜底
  try {
    const OcrEngine = require("./ocr-local-engine.js");
    const r = await OcrEngine.recognize(imgPath, { language: o.language });
    const rawText = r && r.text ? r.text : "";
    return ocrToMarkdown(rawText, o.formatStyle);
  } catch (e) {
    return "";
  }
}

/** OCR 文本 → Markdown 后处理 */
function ocrToMarkdown(text, formatStyle) {
  if (!text) return "";
  let md = text;
  
  // 1. 去除单字符间空格（OCR 伪影）
  // 中文/数字/字母间的单空格合并（连续执行 3 次处理连续空格）
  for (let i = 0; i < 3; i++) {
    md = md.replace(/([\u4e00-\u9fff\w，。、；：！？（）【】《》])\s+([\u4e00-\u9fff\w，。、；：！？（）【】《》])/g, "$1$2");
  }
  
  // 2. 行分隔：多规则分段
  // 句号/叹号/问号后换行
  md = md.replace(/([。！？])\s*/g, "$1\n");
  // 冒号后换行（标题/表头场景）
  md = md.replace(/([：:])\s*/g, "$1\n");
  // 数字+点/顿号前换行（列表项）
  md = md.replace(/(\s)(\d+[、.．]\s*\S)/g, "$1\n$2");
  // 中文顿号+数字前换行
  md = md.replace(/(\s)([一二三四五六七八九十]+[、.．]\s*\S)/g, "$1\n$2");
  // --- 前后换行（页分隔）
  md = md.replace(/\s*---\s*/g, "\n---\n");
  
  // 3. 按行处理
  const lines = md.split('\n').map(l => l.trim()).filter(Boolean);
  const formatted = [];
  
  for (const line of lines) {
    // 一级标题：数字+顿号+短文本
    if (/^[一二三四五六七八九十]+\s*[、.．]/.test(line) && line.length < 30) {
      formatted.push('# ' + line);
    }
    // 二级标题：数字+点+文本
    else if (/^\d+\s*[、.．]/.test(line) && line.length < 50) {
      formatted.push('## ' + line);
    }
    // 表格行：多个连续空格分隔
    else if (/\S+\s{3,}\S+\s{3,}\S+/.test(line)) {
      const cells = line.split(/\s{3,}/).map(c => c.trim()).filter(Boolean);
      if (cells.length >= 2) {
        formatted.push('| ' + cells.join(' | ') + ' |');
      } else {
        formatted.push(line);
      }
    }
    // 列表项
    else if (/^[•·○●◆■]/.test(line) || /^[-*]\s/.test(line)) {
      formatted.push('- ' + line.replace(/^[•·○●◆■]\s*|[-*]\s*/, ''));
    }
    // 普通段落
    else {
      formatted.push(line);
    }
  }
  
  // 4. 表格格式化
  let result = '';
  let inTable = false;
  for (let i = 0; i < formatted.length; i++) {
    const line = formatted[i];
    if (line.startsWith('|')) {
      if (!inTable) { result += '\n'; inTable = true; }
      result += line + '\n';
      if (i + 1 < formatted.length && formatted[i + 1].startsWith('|') && !result.includes('|---')) {
        const cols = line.split('|').length - 2;
        if (cols > 0) result += '|' + ' --- |'.repeat(cols) + '\n';
      }
    } else {
      if (inTable) { result += '\n'; inTable = false; }
      result += line + '\n';
    }
  }
  
  // 5. 纯文本模式
  if (formatStyle === "纯文本") {
    result = result.replace(/^#+ /gm, '').replace(/\*\*/g, '').replace(/\|/g, ' ').replace(/^\|\s*-+\s*\|$/gm, '');
  }
  
  return result.trim();
}

module.exports = { ocrImageToMarkdown, ocrToMarkdown,
  TASKS,
  listProfiles,
  getProfile,
  saveProfile,
  removeProfile,
  runTask,
  testProfile,
  jsonPick,
  normText,
  normFields,
  normRows,
  normRegions,
};
