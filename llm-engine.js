/* ═══════════════════════════════════════════════════════
   大模型接口引擎（LLM Engine）
   - openai-compatible：OpenAI / DeepSeek / 通义 / Kimi / 智谱 / Ollama（/chat/completions）
   - custom：任意第三方接口（崇宇 OCR 同款 JSONPath 映射）
   - 配置存 Documents/CYAgent大模型/profiles.json
   - 统一输出契约：{ ok, text, json, usage, raw, detail }
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
const os = require("os");

function profilesDir() {
  return path.join(os.homedir(), "Documents", "CYAgent大模型");
}
function profilesFile() {
  return path.join(profilesDir(), "profiles.json");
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

function listProfiles() {
  return loadAll().map((p) => ({
    name: p.name,
    kind: p.kind || "openai-compatible",
    baseURL: p.baseURL || "",
    model: p.model || "",
    visionModel: p.visionModel || "",
    hasKey: !!((p.auth && (p.auth.apiKey || p.auth.value)) || p.apiKey),
    encrypted: !!((p.auth && (p.auth.apiKey && String(p.auth.apiKey).startsWith("ENC:"))) || (p.apiKey && String(p.apiKey).startsWith("ENC:"))),
  }));
}
function getProfile(name) {
  const p = loadAll().find((p) => p.name === name) || null;
  return p ? _decryptProfileKeys(p) : null;
}
/* ── API Key 加密存储（AES-256-CBC，机器绑定） ── */
const _crypto = require("crypto");
function _encKey() {
  const os = require("os");
  return _crypto.createHash("sha256").update("FC-LLM-" + os.hostname() + "-" + os.userInfo().username).digest();
}
function encryptKey(text) {
  if (!text || String(text).startsWith("ENC:")) return text;
  try {
    const iv = _crypto.randomBytes(16);
    const c = _crypto.createCipheriv("aes-256-cbc", _encKey(), iv);
    const enc = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
    return "ENC:" + Buffer.concat([iv, enc]).toString("base64");
  } catch (_) { return text; }
}
function decryptKey(text) {
  if (!text || !String(text).startsWith("ENC:")) return text;
  try {
    const buf = Buffer.from(String(text).slice(4), "base64");
    const iv = buf.slice(0, 16);
    const d = _crypto.createDecipheriv("aes-256-cbc", _encKey(), iv);
    return Buffer.concat([d.update(buf.slice(16)), d.final()]).toString("utf8");
  } catch (_) { return ""; }
}
function _encryptProfileKeys(profile) {
  const p = { ...profile };
  if (p.auth) {
    p.auth = { ...p.auth };
    if (p.auth.apiKey) p.auth.apiKey = encryptKey(p.auth.apiKey);
    if (p.auth.value) p.auth.value = encryptKey(p.auth.value);
    if (p.auth.token) p.auth.token = encryptKey(p.auth.token);
  }
  if (p.apiKey) p.apiKey = encryptKey(p.apiKey);
  return p;
}
function _decryptProfileKeys(profile) {
  if (!profile) return profile;
  const p = { ...profile };
  if (p.auth) {
    p.auth = { ...p.auth };
    if (p.auth.apiKey) p.auth.apiKey = decryptKey(p.auth.apiKey);
    if (p.auth.value) p.auth.value = decryptKey(p.auth.value);
    if (p.auth.token) p.auth.token = decryptKey(p.auth.token);
  }
  if (p.apiKey) p.apiKey = decryptKey(p.apiKey);
  return p;
}

function saveProfile(profile) {
  if (!profile || !profile.name) return { ok: false, error: "配置名称不能为空" };
  const list = loadAll();
  const enc = _encryptProfileKeys(profile);
  const i = list.findIndex((p) => p.name === profile.name);
  if (i >= 0) list[i] = enc;
  else list.push(enc);
  saveAll(list);
  return { ok: true, saved: 1, name: profile.name };
}
function removeProfile(name) {
  const list = loadAll();
  const next = list.filter((p) => p.name !== name);
  if (next.length === list.length) return { ok: false, error: "未找到配置" };
  saveAll(next);
  return { ok: true, removed: 1 };
}

/* ── JSONPath（与 ocr-vendor 同款）── */
function jsonPick(root, expr) {
  if (expr == null || expr === "") return undefined;
  let e = String(expr).trim();
  if (e.startsWith("$.")) e = e.slice(2);
  else if (e.startsWith("$")) e = e.slice(1);
  if (!e) return root;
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

function httpJson(url, opts, timeoutMs) {
  return new Promise((resolve) => {
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => {
      try {
        ctl && ctl.abort();
      } catch (e) {}
    }, Math.max(5000, Number(timeoutMs) || 60000));
    fetch(url, Object.assign({}, opts, { signal: ctl ? ctl.signal : undefined }))
      .then(async (res) => {
        clearTimeout(timer);
        const text = await res.text().catch(() => "");
        let json = null;
        try {
          json = JSON.parse(text);
        } catch (e) {}
        resolve({ ok: res.ok, status: res.status, text, json });
      })
      .catch((e) => {
        clearTimeout(timer);
        resolve({ ok: false, status: 0, error: (e && e.message) || "请求失败" });
      });
  });
}

/** 鉴权头（openai-compatible：bearer；custom：none/header/bearer/query） */
function authHeaders(profile, url) {
  const auth = (profile && profile.auth) || {};
  const type = auth.type || "bearer";
  const key = auth.apiKey || auth.value || auth.token || (profile && profile.apiKey) || ""; // 兼容顶层 apiKey（1.12.123 修正）
  const hdrs = { "Content-Type": "application/json" };
  if (type === "bearer" && key) hdrs["Authorization"] = "Bearer " + key;
  else if (type === "header" && key) hdrs[auth.key || "Authorization"] = auth.value || key;
  return hdrs;
}
function authUrl(profile, url) {
  const auth = (profile && profile.auth) || {};
  const ak = auth.apiKey || auth.value || (profile && profile.apiKey) || "";
  if (auth.type === "query" && ak) {
    const k = auth.key || "api_key";
    return url + (url.includes("?") ? "&" : "?") + encodeURIComponent(k) + "=" + encodeURIComponent(ak);
  }
  return url;
}

function normText(v) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "object" && !Array.isArray(v) && v.content === "" && v.reasoning_content) return String(v.reasoning_content);
  if (Array.isArray(v)) return v.map(normText).filter(Boolean).join("\n");
  try {
    return JSON.stringify(v);
  } catch (e) {
    return String(v);
  }
}

/**
 * 对话调用（chat / extract / summarize 共用底层）
 * opts: { profile, prompt, system, model, temperature, maxTokens, timeoutMs, vision, image }
 * 返回 { ok, text, json, usage, raw, detail }
 */
async function chat(opts) {
  const prof = typeof opts.profile === "object" && opts.profile ? opts.profile : getProfile(String(opts.profile || ""));
  if (!prof) return { ok: false, error: "未找到模型配置（请在「大模型→⚙ 模型接口」新建）" };
  const timeoutMs = Math.max(5000, Number(opts.timeoutMs) || 60000);
  const kind = prof.kind || "openai-compatible";
  const rawPrompt = String(opts.prompt || "");
  const system = String(opts.system || "").trim();

  if (kind === "custom") {
    const c = prof.custom || {};
    const tpl = (obj) => {
      const s = typeof obj === "string" ? obj : JSON.stringify(obj == null ? {} : obj);
      return s.replace(/\$\{(\w+)\}/g, (_, k) => {
        if (k === "prompt") return JSON.stringify(rawPrompt).slice(1, -1);
        if (k === "system") return JSON.stringify(system).slice(1, -1);
        if (k === "model") return String(opts.model || prof.model || "");
        return "";
      });
    };
    const url = authUrl(prof, String(prof.baseURL || "").replace(/\/+$/, "") + (c.path || c.chatPath || ""));
    let body;
    try {
      body = JSON.parse(tpl(c.body || { prompt: "${prompt}" }));
    } catch (e) {
      return { ok: false, error: "自定义请求体不是合法 JSON：" + e.message };
    }
    const r = await httpJson(
      url,
      {
        method: (c.method || "POST").toUpperCase(),
        headers: authHeaders(prof, url),
        body: (c.method || "POST").toUpperCase() === "GET" ? undefined : JSON.stringify(body),
      },
      timeoutMs
    );
    if (!r.ok) return { ok: false, error: `HTTP ${r.status || 0}：${(r.text || r.error || "").slice(0, 300)}` };
    const text = normText(r.json != null ? jsonPick(r.json, c.respText || "$") : r.text);
    return { ok: true, text, json: jsonPick(r.json, c.respJson || "$") != null ? jsonPick(r.json, c.respJson || "$") : r.json, raw: r.json || r.text, detail: `自定义接口 · ${prof.name}` };
  }

  // openai-compatible：POST /chat/completions
  const base = String(prof.baseURL || "").replace(/\/+$/, "");
  const url = authUrl(prof, base + "/chat/completions");
  const messages = [];
  if (system) messages.push({ role: "system", content: system });
  if (opts.vision && opts.image) {
    messages.push({
      role: "user",
      content: [
        { type: "text", text: rawPrompt },
        { type: "image_url", image_url: { url: opts.image } },
      ],
    });
  } else {
    messages.push({ role: "user", content: rawPrompt });
  }
  const body = {
    model: String(opts.model || (opts.vision && prof.visionModel ? prof.visionModel : prof.model) || ""),
    messages,
    max_tokens: Number(opts.maxTokens) || 32768,
    temperature: opts.temperature != null ? Number(opts.temperature) : prof.temperature != null ? Number(prof.temperature) : 0.7,
    max_tokens: opts.maxTokens != null ? Number(opts.maxTokens) : prof.maxTokens != null ? Number(prof.maxTokens) : 2048,
  };
  const r = await httpJson(url, { method: "POST", headers: authHeaders(prof, url), body: JSON.stringify(body) }, timeoutMs);
  if (!r.ok) return { ok: false, error: `HTTP ${r.status || 0}：${(r.text || r.error || "").slice(0, 300)}` };
  const j = r.json || {};
  const _msg = j.choices && j.choices[0] && j.choices[0].message;
  const text = normText((_msg && _msg.content) || (_msg && _msg.reasoning_content) || "");
  return {
    ok: !!text,
    text,
    json: j,
    usage: j.usage || null,
    raw: j,
    detail: `openai-compatible · ${prof.name} · ${body.model || "默认模型"}`,
  };
}

/** llm.chat */
async function runChat(opts) {
  return await chat(opts);
}

/** llm.extract：结构化抽取 → 对象/行数组 */
async function runExtract(opts) {
  const fields = String(opts.fields || "").trim();
  const format = opts.format === "array" ? "array" : "json";
  const sys = "你是结构化数据抽取器。只输出严格 JSON，不要解释、不要代码块围栏。";
  let prompt;
  if (format === "array") {
    prompt = `从下面文本中抽取字段「${fields}」，输出二维 JSON 数组（首行为表头），每行一条记录；无记录输出 []。\n字段用逗号分隔：${fields}\n\n文本：\n${String(opts.text || "")}`;
  } else {
    prompt = `从下面文本中抽取字段「${fields}」，输出 JSON 对象（键为字段名，值为字符串）；找不到的字段用空字符串。\n\n文本：\n${String(opts.text || "")}`;
  }
  const r = await chat(Object.assign({}, opts, { system: sys, prompt }));
  if (!r.ok) return r;
  let data = null;
  let raw = String(r.text || "").trim();
  raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try {
    data = JSON.parse(raw);
  } catch (e) {
    // 宽松：找首个 { 或 [
    const m = raw.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (m) {
      try {
        data = JSON.parse(m[1]);
      } catch (e2) {}
    }
  }
  if (data == null) return { ok: false, error: "模型未返回合法 JSON：" + raw.slice(0, 200) };
  return { ok: true, value: data, text: r.text, usage: r.usage, raw: r.raw, detail: `抽取 ${Array.isArray(data) ? data.length + " 行" : Object.keys(data).length + " 字段"}` };
}

/** llm.summarize：文本摘要 */
async function runSummarize(opts) {
  const lengthMap = { short: "3 句以内", medium: "约 100 字", long: "约 300 字" };
  const len = lengthMap[opts.length] || lengthMap.medium;
  const style = opts.style === "bullets" ? "要点列表（每条一行，前面加 · ）" : "连贯段落";
  const lang = opts.language ? `，输出语言：${opts.language}` : "";
  const prompt = `请对下面文本做摘要：${len}，${style}${lang}。只输出摘要本身。\n\n文本：\n${String(opts.text || "")}`;
  const r = await chat(Object.assign({}, opts, { prompt, system: "你是专业的文本摘要助手。" }));
  if (!r.ok) return r;
  return { ok: true, value: r.text, text: r.text, usage: r.usage, raw: r.raw, detail: `摘要 ${len}` };
}

/** llm.translate：文本翻译 */
async function runTranslate(opts) {
  const target = String(opts.targetLang || "中文").trim() || "中文";
  const prompt = `把下面文本翻译成${target}。只输出译文本身，不要解释。\n\n文本：\n${String(opts.text || "")}`;
  const r = await chat(Object.assign({}, opts, { prompt, system: "你是专业翻译引擎，忠实原文、语句自然。" }));
  if (!r.ok) return r;
  return { ok: true, value: r.text, text: r.text, usage: r.usage, raw: r.raw, detail: `翻译 → ${target}` };
}

/** llm.classify：文本分类 */
async function runClassify(opts) {
  const cats = String(opts.categories || "").trim();
  if (!cats) return { ok: false, error: "请填写候选类别（逗号分隔）" };
  const list = cats.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  const prompt = `把下面文本分类到给定类别之一。只输出类别名本身（必须原样取自候选列表），不要解释。\n候选类别：${list.join("、")}\n\n文本：\n${String(opts.text || "")}`;
  const r = await chat(Object.assign({}, opts, { prompt, system: "你是文本分类器。", temperature: 0 }));
  if (!r.ok) return r;
  let label = String(r.text || "").trim().replace(/^["'「『]|["'」』]$/g, "");
  // 归一：命中候选（含包含关系）；否则取首个
  const hit = list.find((c) => label === c) || list.find((c) => label.includes(c) || c.includes(label));
  label = hit || label;
  return { ok: true, value: label, text: r.text, usage: r.usage, raw: r.raw, detail: `分类 → ${label}` };
}

/** llm.write：按要求写作 */
async function runWrite(opts) {
  const parts = [];
  parts.push(`请按要求写作。${opts.length ? `篇幅：${opts.length}。` : ""}${opts.style ? `文风：${opts.style}。` : ""}只输出成文本身。\n`);
  parts.push(`写作要求：\n${String(opts.instruction || "")}`);
  if (opts.context) parts.push(`\n参考资料：\n${String(opts.context)}`);
  const r = await chat(Object.assign({}, opts, { prompt: parts.join("\n"), system: "你是专业写作助手，成文流畅、符合要求。" }));
  if (!r.ok) return r;
  return { ok: true, value: r.text, text: r.text, usage: r.usage, raw: r.raw, detail: `成文 ${String(opts.length || "")} ${String(opts.style || "")}`.trim() };
}

/** 图片文件 → data URL（供视觉模型内嵌） */
function imgToDataUrl(imgPath) {
  try {
    const buf = fs.readFileSync(String(imgPath));
    const ext = String(imgPath).toLowerCase().endsWith(".jpg") || String(imgPath).toLowerCase().endsWith(".jpeg") ? "jpeg" : "png";
    return { ok: true, data: `data:image/${ext};base64,` + buf.toString("base64") };
  } catch (e) {
    return { ok: false, error: "读取图片失败：" + (e && e.message) };
  }
}

/** llmv.imageQA：图片问答 */
async function runImageQA(opts) {
  const img = imgToDataUrl(opts.image);
  if (!img.ok) return img;
  const r = await chat(
    Object.assign({}, opts, {
      prompt: String(opts.question || ""),
      system: "你是看图助手，基于图片内容准确回答。",
      vision: true,
      image: img.data,
    })
  );
  if (!r.ok) return r;
  return { ok: true, value: r.text, text: r.text, usage: r.usage, raw: r.raw, detail: `图片问答 · ${String(opts.question || "").slice(0, 30)}` };
}

/** llmv.imageExtract：图片结构化抽取 */
async function runImageExtract(opts) {
  const fields = String(opts.fields || "").trim();
  if (!fields) return { ok: false, error: "请填写要抽取的字段名（逗号分隔）" };
  const img = imgToDataUrl(opts.image);
  if (!img.ok) return img;
  const format = opts.format === "array" ? "array" : "json";
  const sys = "你是图片结构化数据抽取器。只输出严格 JSON，不要解释、不要代码块围栏。";
  const prompt =
    format === "array"
      ? `从图片中抽取字段「${fields}」，输出二维 JSON 数组（首行为表头），每行一条记录；无记录输出 []。\n\n图片见附图。`
      : `从图片中抽取字段「${fields}」，输出 JSON 对象（键为字段名，值为字符串）；找不到的字段用空字符串。\n\n图片见附图。`;
  const r = await chat(Object.assign({}, opts, { prompt, system: sys, vision: true, image: img.data }));
  if (!r.ok) return r;
  let data = null;
  let raw = String(r.text || "").trim();
  raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try {
    data = JSON.parse(raw);
  } catch (e) {
    const m = raw.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (m) {
      try {
        data = JSON.parse(m[1]);
      } catch (e2) {}
    }
  }
  if (data == null) return { ok: false, error: "模型未返回合法 JSON：" + raw.slice(0, 200) };
  return {
    ok: true,
    value: data,
    text: r.text,
    usage: r.usage,
    raw: r.raw,
    detail: `图片抽取 ${Array.isArray(data) ? data.length + " 行" : Object.keys(data).length + " 字段"}`,
  };
}

/** 测试配置：发一句 ping */
async function testProfile(name) {
  const prof = getProfile(name);
  if (!prof) return { ok: false, error: "未找到配置" };
  const t0 = Date.now();
  const r = await chat({ profile: prof, prompt: "ping，回复 pong", system: "你是连通性探测助手，只回复 pong。", maxTokens: 256, timeoutMs: 30000 });
  if (!r.ok) return { ok: false, error: r.error, name };
  return {
    ok: true,
    name,
    detail: `${name} 连通正常（${Date.now() - t0}ms）· 回复：${String(r.text || "").slice(0, 40)}`,
    sample: String(r.text || "").slice(0, 60),
    usage: r.usage || null,
  };
}


/* ── 大模型库（统一管理，选择池） ── */
function libraryFile() {
  return path.join(profilesDir(), "library.json");
}
function loadLibrary() {
  try {
    const raw = fs.readFileSync(libraryFile(), "utf8");
    return JSON.parse(raw);
  } catch (_) { return []; }
}
function saveLibrary(list) {
  try {
    const dir = profilesDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(libraryFile(), JSON.stringify(list, null, 2), "utf8");
    return true;
  } catch (_) { return false; }
}
function addToLibrary(config) {
  if (!config || !config.name) return { ok: false, error: "配置名称为空" };
  const list = loadLibrary();
  const cfgKey = (config.auth && (config.auth.apiKey || config.auth.value || config.auth.token)) || "";
  const idx = list.findIndex((x) => x.name === config.name && x.baseURL === config.baseURL && ((x.auth && (x.auth.apiKey || x.auth.value || x.auth.token)) || "") === cfgKey);
  const entry = {
    name: config.name,
    kind: config.kind || "openai-compatible",
    baseURL: config.baseURL || "",
    model: config.model || "",
    visionModel: config.visionModel || "",
    auth: config.auth || {},
    tags: config.tags || [],
    source: config.source || "",
    lastUsed: new Date().toISOString(),
    useCount: idx >= 0 ? (list[idx].useCount || 0) + 1 : 1,
  };
  if (idx >= 0) list[idx] = { ...list[idx], ...entry };
  else list.push(entry);
  saveLibrary(list);
  return { ok: true, name: config.name };
}
function removeFromLibrary(name) {
  const list = loadLibrary();
  const idx = list.findIndex((x) => x.name === name);
  if (idx < 0) return { ok: false, error: "未找到" };
  list.splice(idx, 1);
  saveLibrary(list);
  return { ok: true, name };
}
function getLibraryEntry(name) {
  return loadLibrary().find((x) => x.name === name) || null;
}

module.exports = { loadLibrary, saveLibrary, addToLibrary, removeFromLibrary, getLibraryEntry,
  profilesDir,
  profilesFile,
  listProfiles,
  getProfile,
  saveProfile,
  removeProfile,
  chat,
  runChat,
  runExtract,
  runSummarize,
  runTranslate,
  runClassify,
  runWrite,
  runImageQA,
  runImageExtract,
  imgToDataUrl,
  testProfile,
  jsonPick,
};
