/* ═══════════════════════════════════════════════════════
   DB5 · 流程内敏感信息加密（AES-256-GCM，本机密钥文件）
   - seal("pwd")  → "enc:v1:<iv>:<tag>:<data>"
   - unseal(text) → 明文（非 enc: 前缀原样返回）
   - sealAst / unsealAst：递归处理 db.connect 等 steps 的 password
   密钥存 userData/db-secrets.key（首次运行生成）。
   防的是流程文件随手外泄；本机同用户可解，属可接受边界。
   ═══════════════════════════════════════════════════════ */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PREFIX = "enc:v1:";
let keyFile = null;
let cachedKey = null;

function init(userDataDir) {
  try {
    keyFile = path.join(userDataDir || require("os").tmpdir(), "db-secrets.key");
  } catch (_) {
    keyFile = path.join(require("os").tmpdir(), "db-secrets.key");
  }
  cachedKey = null;
}

function getKey() {
  if (cachedKey) return cachedKey;
  const f = keyFile || path.join(require("os").tmpdir(), "db-secrets.key");
  try {
    if (fs.existsSync(f)) {
      const buf = fs.readFileSync(f);
      if (buf.length >= 32) {
        cachedKey = buf.slice(0, 32);
        return cachedKey;
      }
    }
  } catch (_) {}
  const key = crypto.randomBytes(32);
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, key);
  } catch (_) {}
  cachedKey = key;
  return key;
}

function seal(text) {
  const s = String(text == null ? "" : text);
  if (!s || s.startsWith(PREFIX)) return s;
  try {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
    const enc = Buffer.concat([c.update(s, "utf8"), c.final()]);
    const tag = c.getAuthTag();
    return PREFIX + [iv, tag, enc].map((b) => b.toString("base64")).join(":");
  } catch (_) {
    return s;
  }
}

function unseal(text) {
  const s = String(text == null ? "" : text);
  if (!s.startsWith(PREFIX)) return s;
  try {
    const parts = s.slice(PREFIX.length).split(":");
    if (parts.length < 3) return s;
    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const data = Buffer.from(parts.slice(2).join(":"), "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", getKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  } catch (_) {
    return s;
  }
}

/** 递归遍历 steps：对 db.connect 的 password 封/解（mode: seal|unseal） */
function walkAst(node, mode) {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) {
    node.forEach((x) => walkAst(x, mode));
    return node;
  }
  if (node.commandId === "db.connect" && node.inputs && typeof node.inputs === "object") {
    const pw = node.inputs.password;
    if (typeof pw === "string" && pw) {
      node.inputs.password = mode === "seal" ? seal(pw) : unseal(pw);
    }
  }
  for (const k of Object.keys(node)) {
    if (k === "inputs" || typeof node[k] === "object") walkAst(node[k], mode);
  }
  return node;
}

/** 深拷贝并封/解（不改原对象） */
function processAst(data, mode) {
  try {
    const copy = JSON.parse(JSON.stringify(data == null ? {} : data));
    return walkAst(copy, mode);
  } catch (_) {
    return data;
  }
}

function sealAst(data) { return processAst(data, "seal"); }
function unsealAst(data) { return processAst(data, "unseal"); }

module.exports = { init, seal, unseal, sealAst, unsealAst };
