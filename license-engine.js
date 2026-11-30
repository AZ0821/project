/* ═══════════════════════════════════════════════════════
   CDKey 授权引擎（1.12.109 P1a）：生成/验签/机器码/发号注册表
   - Key 格式：CR-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX（编辑器）
              EX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX（执行器）
   - 字符集 23456789ABCDEFGHJKLMNPQRSTUVWXYZ（无 0/O/1/I，防误读）
   - 125bit 载荷布局：ver4 | product4 | flags4 | expMonths12 | machine32 | nonce24 | mac45
     · product：0=CR 编辑器 / 1=EX 执行器（两产品互不通用）
     · expMonths：自 2020-01 起的月数，0=永久
     · machine32：预绑定机器指纹（0=激活时绑定）
     · mac45：HMAC-SHA256 截断（诚实用户级防伪；上强度可换 Ed25519 授权文件签名）
   - 机器码：系统盘序列号（无则主板 MachineGuid）→ SHA256 → 显示 CYM-XXXX-XXXX-XXXX-XXXX
   - 发号注册表：Documents/CYAgent授权/keys-cr.json · keys-ex.json
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFile } = require("child_process");

// 32 字符 Base32：去 0/O/1/I（防误读）——须恰好 32 位以配 5bit 编码
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const KEY_CHARS = 25; // 5 组 × 5 位
const PRODUCT_CR = 0;
const PRODUCT_EX = 1;
const PRODUCT_PREFIX = { CR: "CR", EX: "EX" };
const PRODUCT_NAME = { CR: "流程编辑器", EX: "流程执行器" };
// 验签密钥（生成/验证共用；产品内嵌属诚实用户级，授权文件阶段换非对称签名）
const SECRET = crypto.createHash("sha256").update("CYAgent-lic-v1|CR-EX|2026").digest();

function prodCode(product) {
  return product === "EX" ? PRODUCT_EX : PRODUCT_CR;
}
function prodName(product) {
  return PRODUCT_NAME[product === "EX" ? "EX" : "CR"];
}

function encodeBits(big, chars) {
  let s = "";
  for (let i = chars - 1; i >= 0; i--) {
    const idx = Number((big >> BigInt(5 * i)) & 31n);
    s += ALPHABET[idx];
  }
  return s;
}
function decodeChars(str) {
  let big = 0n;
  for (const ch of String(str || "")) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("含非法字符：" + ch);
    big = (big << 5n) | BigInt(idx);
  }
  return big;
}

function mac45Of(payloadBig) {
  const payloadBytes = payloadBig.toString(16).padStart(20, "0");
  const h = crypto.createHmac("sha256", SECRET).update("CYA-LIC|" + payloadBytes).digest();
  return BigInt("0x" + h.toString("hex")) >> BigInt(256 - 45);
}

/** 有效期字符串 → {months, day}（自 2020-01；空/无效=永久 0） */
function expiryToParts(expiry) {
  if (!expiry) return { months: 0, day: 0 };
  const m = String(expiry).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return { months: 0, day: 0 };
  const months = (Number(m[1]) - 2020) * 12 + (Number(m[2]) - 1);
  const day = m[3] ? Number(m[3]) : 0; // 0 = 月末
  return { months: Math.max(0, Math.min(4095, months)), day: Math.max(0, Math.min(31, day)) };
}
function expiryToMonths(expiry) { return expiryToParts(expiry).months; }
function partsToExpiry(months, day) {
  if (!months && !day) return null; // 永久
  const y = 2020 + Math.floor(months / 12);
  const m = (months % 12) + 1;
  let d = day;
  if (!d) {
    // 无日 → 当月最后一天
    d = new Date(y, m, 0).getDate();
  }
  return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}
function monthsToExpiry(months) {
  if (!months) return null;
  return partsToExpiry(months, 0);
}

/** 机器显示码 → 32 位指纹（key 预绑定用）；空=激活时绑定 */
function machineFp32(displayCode) {
  const hex = String(displayCode || "").replace(/[^0-9a-fA-F]/g, "");
  if (hex.length < 8) return 0;
  return parseInt(hex.slice(0, 8), 16) >>> 0;
}

/** 生成一枚 CDKey */
function genKey(product, opts = {}) {
  const prod = prodCode(product);
  const flags = opts.bound ? 1 : 0;
  const exp = expiryToParts(opts.expiry);
  const m32 = opts.bound ? machineFp32(opts.machineDisplay) : 0;
  const nonce = crypto.randomBytes(3).readUIntBE(0, 3) & 0x7ffff; // 19bit
  let payload = 0n;
  payload = (payload << 4n) | 1n;               // ver
  payload = (payload << 4n) | BigInt(prod);      // product
  payload = (payload << 4n) | BigInt(flags);     // flags
  payload = (payload << 12n) | BigInt(exp.months); // expMonths
  payload = (payload << 5n) | BigInt(exp.day);     // expDay (1.12.114)
  payload = (payload << 32n) | BigInt(m32);      // machine
  payload = (payload << 19n) | BigInt(nonce);    // nonce  → 80bit
  const mac = mac45Of(payload);
  const full = (payload << 45n) | mac;           // 125bit
  const body = encodeBits(full, KEY_CHARS);
  const groups = body.match(/.{1,5}/g).join("-");
  return { key: PRODUCT_PREFIX[product === "EX" ? "EX" : "CR"] + "-" + groups, product: product === "EX" ? "EX" : "CR" };
}

/** 验签解码：expectedProduct='CR'|'EX'（空=不限） */
function verifyKey(key, expectedProduct) {
  const raw = String(key || "").trim().toUpperCase().replace(/\s+/g, "");
  const m = raw.match(/^(CR|EX)-([23456789ABCDEFGHJKLMNPQRSTUVWXYZ-]+)$/);
  if (!m) return { ok: false, error: "格式不正确（应为 CR-/EX- 开头的 5 组激活码）" };
  const prefix = m[1];
  const body = m[2].replace(/-/g, "");
  if (body.length !== KEY_CHARS) return { ok: false, error: "长度不正确（应为 25 位）" };
  if (expectedProduct && prefix !== expectedProduct) {
    return {
      ok: false,
      wrongProduct: true,
      product: prefix,
      error: `此激活码为${prodName(prefix)}授权，请到${prodName(prefix)}中激活`,
    };
  }
  let full;
  try {
    full = decodeChars(body);
  } catch (e) {
    return { ok: false, error: e.message };
  }
  const payload = full >> 45n;
  const mac = full & ((1n << 45n) - 1n);
  if (mac45Of(payload) !== mac) return { ok: false, error: "校验失败（激活码被篡改或无效）" };
  const ver = Number((payload >> 76n) & 15n);
  if (ver !== 1) return { ok: false, error: "版本不支持（ver=" + ver + "）" };
  const prod = Number((payload >> 72n) & 15n) === PRODUCT_EX ? "EX" : "CR";
  const flags = Number((payload >> 68n) & 15n);
  const expM = Number((payload >> 56n) & 4095n);
  const expD = Number((payload >> 51n) & 31n);
  const m32 = Number((payload >> 19n) & 0xffffffffn) >>> 0;
  return {
    ok: true,
    product: prod,
    productName: prodName(prod),
    bound: !!(flags & 1),
    expiry: partsToExpiry(expM, expD),
    machine32: m32,
    prefix,
  };
}

/* ── 机器码 ── */
function runPs(script) {
  return new Promise((resolve) => {
    const f = path.join(os.tmpdir(), "cyagent-lic-" + Date.now() + ".ps1");
    try { fs.writeFileSync(f, "\uFEFF" + script, "utf8"); } catch (e) { return resolve(""); }
    execFile("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", f], { timeout: 15000 }, (err, stdout) => {
      try { fs.unlinkSync(f); } catch (_) {}
      resolve(String(stdout || "").trim());
    });
  });
}

async function machineInfo() {
  // 系统盘序列号 → 回退 MachineGuid
  let raw = await runPs(
    "$d = Get-CimInstance Win32_DiskDrive | Where-Object { $_.MediaType -like '*Fixed*' } | Sort-Object Index | Select-Object -First 1\n" +
    "if ($d -and $d.SerialNumber) { $d.SerialNumber } else { (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography' -Name MachineGuid).MachineGuid }"
  );
  raw = String(raw || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!raw) raw = "UNKNOWN-" + os.hostname().toUpperCase();
  const hash = crypto.createHash("sha256").update(raw).digest();
  const hex = hash.subarray(0, 8).toString("hex").toUpperCase();
  const display = "CYM-" + hex.slice(0, 4) + "-" + hex.slice(4, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16);
  return { raw, display, fp32: hash.readUInt32BE(0) >>> 0 };
}

/* ── 发号注册表 ── */
function regFile(product) {
  const dir = path.join(os.homedir(), "Documents", "CYAgent授权");
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  return path.join(dir, product === "EX" ? "keys-ex.json" : "keys-cr.json");
}
function readReg(product) {
  try {
    const arr = JSON.parse(fs.readFileSync(regFile(product), "utf8"));
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}
function writeReg(product, rows) {
  fs.writeFileSync(regFile(product), JSON.stringify(rows, null, 2), "utf8");
}
function saveKeys(product, newRows) {
  const rows = readReg(product).concat(newRows);
  writeReg(product, rows);
  return rows;
}
function revokeKey(product, key) {
  const rows = readReg(product);
  const hit = rows.find((r) => r.key === key);
  if (!hit) return { ok: false, error: "未找到该激活码" };
  hit.status = "revoked";
  hit.revokedAt = new Date().toISOString();
  writeReg(product, rows);
  return { ok: true };
}

/** 批量生成并入册 */
function genBatch(product, opts = {}) {
  const count = Math.max(1, Math.min(200, Number(opts.count) || 1));
  const rows = [];
  for (let i = 0; i < count; i++) {
    const g = genKey(product, {
      expiry: opts.expiry || null,
      bound: !!opts.bound,
      machineDisplay: opts.machineDisplay || "",
    });
    rows.push({
      key: g.key,
      product: g.product,
      createdAt: new Date().toISOString(),
      expiry: opts.expiry || null,
      machine: opts.bound ? String(opts.machineDisplay || "") : "",
      status: "unused",
    });
  }
  saveKeys(product === "EX" ? "EX" : "CR", rows);
  return { ok: true, rows };
}

function listKeys(product) {
  return { ok: true, rows: readReg(product === "EX" ? "EX" : "CR") };
}

function exportCsv(product) {
  const rows = readReg(product === "EX" ? "EX" : "CR");
  const head = "激活码,产品,创建时间,有效期,绑定机器码,状态";
  const body = rows.map((r) =>
    [r.key, r.product, r.created || r.createdAt, r.expiry || "永久", r.machine || "激活时绑定", r.status].join(",")
  );
  return { ok: true, csv: [head].concat(body).join("\r\n") + "\r\n", count: rows.length };
}

/* ── 激活/注册（编辑器/执行器侧）── */
function actFile(product) {
  const dir = path.join(os.homedir(), "Documents", "CYAgent授权");
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  return path.join(dir, product === "EX" ? "lic-act-ex.json" : "lic-act-cr.json");
}
function readAct(product) {
  try {
    return JSON.parse(fs.readFileSync(actFile(product), "utf8"));
  } catch (_) {
    return null;
  }
}
function writeAct(product, obj) {
  fs.writeFileSync(actFile(product), JSON.stringify(obj, null, 2), "utf8");
}

/** 激活 CDKey（product = 本产品期望前缀） */
async function activate(product, key) {
  const v = verifyKey(key, product);
  if (!v.ok) return v;
  const now = Date.now();
  if (v.expiry) {
    const parts = v.expiry.split("-").map(Number);
    const end = parts.length >= 3
      ? new Date(parts[0], parts[1] - 1, parts[2]).getTime() + 86400000 - 1
      : new Date(parts[0], parts[1], 0).getTime();
    if (now > end) return { ok: false, error: "激活码已过期（" + v.expiry + "）" };
  }
  const info = await machineInfo();
  const myFp = info.fp32;
  if (v.bound && v.machine32 !== 0 && v.machine32 !== myFp) {
    return { ok: false, error: "此激活码已绑定其它机器，无法在本机激活" };
  }
  const rec = {
    key: String(key || "").trim().toUpperCase().replace(/\s+/g, ""),
    product: v.product,
    productName: v.productName,
    bound: v.bound,
    expiry: v.expiry,
    machine: info.display,
    machineFp: myFp,
    activatedAt: new Date().toISOString(),
  };
  writeAct(product, rec);
  return { ok: true, ...rec };
}

/** 到期串归一到 YYYY-MM-DD（两段式补当月最后一天） */
function normalizeExpiry(s) {
  if (!s) return s;
  const m = String(s).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) return s;
  const y = Number(m[1]), mo = Number(m[2]);
  const d = m[3] ? Number(m[3]) : new Date(y, mo, 0).getDate();
  return y + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

/** 查询激活状态 */
async function licenseStatus(product) {
  const rec = readAct(product);
  if (!rec) return { ok: true, active: false };
  const exp = normalizeExpiry(rec.expiry);
  if (exp) {
    const parts = exp.split("-").map(Number);
    const end = new Date(parts[0], parts[1] - 1, parts[2]).getTime() + 86400000 - 1;
    if (Date.now() > end) {
      return { ok: true, active: false, expired: true, expiry: exp };
    }
  }
  return {
    ok: true,
    active: true,
    product: rec.product,
    productName: rec.productName,
    expiry: exp || null,
    machine: rec.machine,
    activatedAt: rec.activatedAt,
  };
}

/** 反激活（解除本机绑定） */
function deactivate(product) {
  try {
    if (fs.existsSync(actFile(product))) fs.unlinkSync(actFile(product));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

module.exports = {
  ALPHABET, KEY_CHARS, PRODUCT_PREFIX, PRODUCT_NAME,
  genKey, verifyKey, genBatch, listKeys, revokeKey, exportCsv,
  machineInfo, machineFp32, expiryToMonths, monthsToExpiry, expiryToParts, partsToExpiry,
  activate, licenseStatus, deactivate,
};
