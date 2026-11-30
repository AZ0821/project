/* ═══════════════════════════════════════════════════════
   扩展指令引擎（P1: Python / Node / PowerShell）
   - 扩展目录：Documents/CYAgent扩展/
   - 元数据 xxx.json + 脚本文件（.py/.js/.ps1）
   - 脚本协议：argv[1]=args.json{inputs,vars}；stdout 打印
     ::CYOUT::{"ok":true,"result":...,"vars":{...},"detail":"..."}
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn, execFile } = require("child_process");

let baseDir = "";
const LANGS = {
  python: { label: "Python", ext: "py", runtimes: ["python", "python3"] },
  node: { label: "Node.js", ext: "js", runtimes: ["node"] },
  powershell: { label: "PowerShell", ext: "ps1", runtimes: ["powershell"] },
};

function init(docsPath) {
  baseDir = path.join(String(docsPath || os.homedir()), "CYAgent扩展");
  try { fs.mkdirSync(baseDir, { recursive: true }); } catch (e) {}
  return baseDir;
}

function dir() {
  return baseDir;
}

function safeName(s) {
  return String(s || "ext").replace(/[^\w\u4e00-\u9fa5-]/g, "_").slice(0, 40);
}

function loadAll() {
  const out = [];
  if (!baseDir || !fs.existsSync(baseDir)) return out;
  for (const f of fs.readdirSync(baseDir)) {
    if (!f.toLowerCase().endsWith(".json")) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(baseDir, f), "utf8"));
      if (meta && meta.id && meta.entry) {
        meta.__file = f;
        meta.__hasScript = fs.existsSync(path.join(baseDir, meta.entry));
        out.push(meta);
      }
    } catch (e) {}
  }
  out.sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id), "zh"));
  return out;
}

function list() {
  return loadAll().map((m) => ({
    id: m.id, name: m.name, icon: m.icon, description: m.description,
    lang: m.lang, entry: m.entry, inputs: m.inputs || [],
    outputVar: m.outputVar, timeout: m.timeout,
    hasScript: m.__hasScript,
  }));
}

function get(id) {
  return loadAll().find((m) => m.id === id) || null;
}

function read(id) {
  const m = get(id);
  if (!m) return { ok: false, error: "未找到扩展: " + id };
  let code = "";
  try { code = fs.readFileSync(path.join(baseDir, m.entry), "utf8"); } catch (e) {}
  return { ok: true, meta: { ...m, hasScript: m.__hasScript }, code };
}

function save(payload) {
  const p = payload || {};
  const name = String(p.name || "").trim();
  const lang = String(p.lang || "python").toLowerCase();
  if (!name) return { ok: false, error: "组件名称不能为空" };
  if (!LANGS[lang]) return { ok: false, error: "P1 暂不支持语言: " + lang };
  const id = String(p.id || ("ext." + safeName(name))).replace(/\s+/g, "");
  const entry = safeName(id.replace(/^ext\./, "")) + "." + LANGS[lang].ext;
  const meta = {
    id,
    name,
    icon: p.icon || "🧩",
    description: String(p.description || "扩展组件"),
    lang,
    entry,
    inputs: Array.isArray(p.inputs) ? p.inputs.filter((x) => x && x.key).map((x) => ({
      key: String(x.key),
      label: String(x.label || x.key),
      type: ["text", "number", "bool", "file", "dir", "password"].includes(x.type) ? x.type : "text",
      default: x.default != null ? x.default : "",
      required: !!x.required,
      options: Array.isArray(x.options) ? x.options : undefined,
    })) : [],
    outputVar: String(p.outputVar || "result"),
    timeout: Math.max(3, Number(p.timeout) || 30),
    updatedAt: new Date().toISOString(),
  };
  try {
    // 清理同 id 旧脚本（语言/文件名可能变）
    const old = get(id);
    if (old && old.entry && old.entry !== entry) {
      try { fs.unlinkSync(path.join(baseDir, old.entry)); } catch (e) {}
    }
    const code = typeof p.code === "string" ? p.code : (p.code == null ? defaultTemplate(lang) : String(p.code));
    fs.writeFileSync(path.join(baseDir, entry), code, "utf8");
    fs.writeFileSync(path.join(baseDir, safeName(id) + ".json"), JSON.stringify(meta, null, 2), "utf8");
    return { ok: true, meta: { ...meta, hasScript: true } };
  } catch (e) {
    return { ok: false, error: "保存失败: " + (e && e.message) };
  }
}

function remove(id) {
  const m = get(id);
  if (!m) return { ok: false, error: "未找到扩展: " + id };
  try {
    if (m.entry) fs.unlinkSync(path.join(baseDir, m.entry));
    if (m.__file) fs.unlinkSync(path.join(baseDir, m.__file));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: "删除失败: " + (e && e.message) };
  }
}

function defaultTemplate(lang) {
  if (lang === "node") {
    return `// CYAgent 扩展组件 · Node.js
const fs = require("fs");
const cfg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const inputs = cfg.inputs || {};
const vars = cfg.vars || {};

// TODO: 自定义处理
const text = String(inputs.text ?? "");
const result = text.toUpperCase();

console.log("::CYOUT::" + JSON.stringify({
  ok: true,
  result: result,
  vars: { extOut: result },
  detail: "完成",
}));
`;
  }
  if (lang === "powershell") {
    return `# CYAgent 扩展组件 · PowerShell
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$cfg = Get-Content -Raw -Encoding UTF8 $args[0] | ConvertFrom-Json
$inputs = $cfg.inputs

# TODO: 自定义处理
$text = [string]$inputs.text
$result = $text.ToUpper()

$out = @{ ok = $true; result = $result; vars = @{ extOut = $result }; detail = "完成" }
Write-Output ("::CYOUT::" + ($out | ConvertTo-Json -Compress))
`;
  }
  return `# -*- coding: utf-8 -*-
# CYAgent 扩展组件 · Python
import json, sys

with open(sys.argv[1], encoding="utf-8") as f:
    cfg = json.load(f)
inputs = cfg.get("inputs", {})
vars_in = cfg.get("vars", {})

# TODO: 自定义处理
text = str(inputs.get("text", ""))
result = text.upper()

print("::CYOUT::" + json.dumps({
    "ok": True,
    "result": result,
    "vars": {"extOut": result},
    "detail": "完成",
}, ensure_ascii=False))
`;
}

/* ── 运行时探测 ── */
function probeOne(bin, args) {
  return new Promise((resolve) => {
    try {
      execFile(bin, args, { timeout: 5000, windowsHide: true }, (err, stdout, stderr) => {
        // 以退出码为准（node -v 输出 v24… 并不含 "node" 字样）
        const txt = String(stdout || "").trim() || String(stderr || "").trim();
        resolve(!err && txt ? txt.split("\n")[0].slice(0, 60) : null);
      });
    } catch (e) {
      resolve(null);
    }
  });
}

const _runtimeCache = {};
async function findRuntime(lang) {
  if (_runtimeCache[lang] !== undefined) return _runtimeCache[lang];
  const spec = LANGS[lang];
  if (!spec) { _runtimeCache[lang] = null; return null; }
  for (const bin of spec.runtimes) {
    const v = await probeOne(bin, lang === "node" ? ["-v"] : lang === "python" ? ["--version"] : ["-NoProfile", "-Command", "$PSVersionTable.PSVersion.ToString()"]);
    if (v) {
      _runtimeCache[lang] = bin;
      return bin;
    }
  }
  // python MS Store 存根的兜底探测
  _runtimeCache[lang] = null;
  return null;
}

async function probe() {
  const out = {};
  for (const lang of Object.keys(LANGS)) {
    const bin = await findRuntime(lang);
    out[lang] = { ok: !!bin, bin: bin || "", label: LANGS[lang].label };
  }
  return out;
}

/* ── 输出解析 ── */
function parseCyout(stdout) {
  const lines = String(stdout || "").split(/\r?\n/);
  let found = null;
  for (const ln of lines) {
    const i = ln.indexOf("::CYOUT::");
    if (i < 0) continue;
    const raw = ln.slice(i + 9).trim();
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === "object") found = obj;
    } catch (e) {}
  }
  return found;
}

/* ── 执行 ── */
async function run(id, inputs, vars) {
  const meta = get(id);
  if (!meta) return { ok: false, error: "未找到扩展: " + id };
  const entry = path.join(baseDir, meta.entry || "");
  if (!fs.existsSync(entry)) return { ok: false, error: "脚本文件不存在: " + meta.entry };
  const lang = String(meta.lang || "python").toLowerCase();
  const bin = await findRuntime(lang);
  if (!bin) {
    return { ok: false, error: `未检测到 ${LANGS[lang] ? LANGS[lang].label : lang} 运行时，请先安装并加入 PATH` };
  }

  const argsFile = path.join(os.tmpdir(), "cyext-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6) + ".json");
  try {
    fs.writeFileSync(argsFile, JSON.stringify({ inputs: inputs || {}, vars: vars || {} }, null, 2), "utf8");
  } catch (e) {
    return { ok: false, error: "参数文件写入失败: " + (e && e.message) };
  }

  let cmd, args;
  if (lang === "python") { cmd = bin; args = [entry, argsFile]; }
  else if (lang === "node") { cmd = bin; args = [entry, argsFile]; }
  else {
    // PS5.1 控制台输出默认 GBK，中文乱码——命令内先切 UTF8 再执行脚本
    cmd = bin;
    args = [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
      "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; & '" + entry.replace(/'/g, "''") + "' '" + argsFile.replace(/'/g, "''") + "'",
    ];
  }

  const timeoutMs = Math.max(3, Number(meta.timeout) || 30) * 1000;
  const t0 = Date.now();
  return await new Promise((resolve) => {
    let out = "", err = "";
    let child;
    try {
      child = spawn(cmd, args, { cwd: baseDir, windowsHide: true });
    } catch (e) {
      try { fs.unlinkSync(argsFile); } catch (_) {}
      return resolve({ ok: false, error: "启动失败: " + (e && e.message) });
    }
    let settled = false;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      try { fs.unlinkSync(argsFile); } catch (_) {}
      resolve(r);
    };
    const timer = setTimeout(() => {
      try {
        if (process.platform === "win32") {
          execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {});
        } else {
          child.kill("SIGKILL");
        }
      } catch (e) {}
      finish({ ok: false, error: `扩展执行超时（${meta.timeout || 30}s）`, stdout: out, stderr: err });
    }, timeoutMs);
    if (child.stdout) child.stdout.on("data", (d) => { out += d.toString("utf8"); });
    if (child.stderr) child.stderr.on("data", (d) => { err += d.toString("utf8"); });
    child.on("error", (e) => {
      clearTimeout(timer);
      finish({ ok: false, error: "运行时启动失败: " + (e && e.message), stdout: out, stderr: err });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const took = Date.now() - t0;
      const parsed = parseCyout(out);
      if (parsed) {
        return finish({
          ok: parsed.ok !== false,
          result: parsed.result,
          vars: parsed.vars && typeof parsed.vars === "object" ? parsed.vars : {},
          detail: parsed.detail || `${LANGS[lang] ? LANGS[lang].label : lang} 扩展完成（${took}ms）`,
          outputVar: meta.outputVar || "result",
          stdout: out, stderr: err,
          took,
        });
      }
      if (code === 0) {
        return finish({
          ok: true,
          result: out.replace(/::CYOUT::/g, "").trim(),
          vars: {},
          detail: `${LANGS[lang] ? LANGS[lang].label : lang} 扩展完成（${took}ms）`,
          outputVar: meta.outputVar || "result",
          stdout: out, stderr: err,
          took,
        });
      }
      finish({
        ok: false,
        error: (err || out || `退出码 ${code}`).trim().slice(0, 400),
        stdout: out, stderr: err, took,
      });
    });
  });
}

module.exports = { init, dir, list, get, read, save, remove, run, probe, defaultTemplate, LANGS };
