/* ═══════════════════════════════════════════════════════
   CRX3 打包器（1.12.97 P2）：企业策略静默安装用
   - 密钥对存 userData/cyagent-bridge.pem（首次生成，此后扩展 ID 固定）
   - 扩展 ID = SHA256(SPKI DER) 前 16 字节 → a-p 32 字符
   - CRX3 = "Cr24" | u32le(3) | u32le(headerLen) | header(protobuf) | ZIP
   - 签名上下文："CRX3 SignedData\0" + u32le(len(signedData)) + signedData + ZIP
   - ZIP 手写 STORE（零依赖，免 PS Compress-Archive 路径分隔符坑）
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/* ── CRC32（ZIP 用）── */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/* ── STORE 型 ZIP（无压缩，Chrome 接受）── */
function zipStore(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(String(e.name).replace(/\\/g, "/"), "utf8");
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data), "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(0, 8); // method STORE
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0, 12); // date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    locals.push(local, data);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

/* ── protobuf（仅 bytes 字段，wire type 2）── */
function varint(n) {
  const out = [];
  let v = n;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v & 0x7f);
  return Buffer.from(out);
}
function pbBytes(fieldNum, buf) {
  return Buffer.concat([varint((fieldNum << 3) | 2), varint(buf.length), buf]);
}

/* ── 密钥对（固定扩展 ID 的根）── */
function ensureKeypair(pemPath) {
  try {
    if (fs.existsSync(pemPath)) {
      const pem = fs.readFileSync(pemPath, "utf8");
      const key = crypto.createPrivateKey(pem);
      return { privateKey: key, publicKey: crypto.createPublicKey(key), pem };
    }
  } catch (_) {}
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  fs.mkdirSync(path.dirname(pemPath), { recursive: true });
  fs.writeFileSync(pemPath, privateKey, "utf8");
  return {
    privateKey: crypto.createPrivateKey(privateKey),
    publicKey: crypto.createPublicKey({ key: publicKey, format: "der", type: "spki" }),
    pem: privateKey,
  };
}

function spkiOf(publicKey) {
  return publicKey.export({ type: "spki", format: "der" });
}
function deriveCrxId(publicKey) {
  return crypto.createHash("sha256").update(spkiOf(publicKey)).digest().subarray(0, 16);
}
/** crx_id 16 字节 → 扩展 ID（a-p 32 字符） */
function idFromCrxId(crxId) {
  let s = "";
  for (const b of crxId) {
    s += String.fromCharCode(97 + (b >> 4), 97 + (b & 0x0f));
  }
  return s;
}

/* ── 打包 CRX3 ── */
/**
 * @param {{extDir:string, pemPath:string, outPath:string, version?:string}} opts
 *   version 覆盖 manifest.version（升级下发用——每次递增浏览器才会更新）
 */
function packCrx(opts) {
  const extDir = String(opts.extDir || "");
  const entries = [];
  for (const f of ["manifest.json", "background.js"]) {
    const p = path.join(extDir, f);
    if (!fs.existsSync(p)) throw new Error("扩展文件缺失：" + f);
    let data = fs.readFileSync(p);
    if (f === "manifest.json" && opts.version) {
      const j = JSON.parse(data.toString("utf8"));
      j.version = String(opts.version);
      data = Buffer.from(JSON.stringify(j, null, 2), "utf8");
    }
    entries.push({ name: f, data });
  }
  const zip = zipStore(entries);
  const { privateKey, publicKey } = ensureKeypair(opts.pemPath);
  const spki = spkiOf(publicKey);
  const crxId = deriveCrxId(publicKey);
  const extId = idFromCrxId(crxId);
  // signed_data（SignedData{crx_id}）
  const signedData = pbBytes(1, crxId);
  const context = Buffer.from("CRX3 SignedData\0", "latin1");
  const sizeBuf = Buffer.alloc(4);
  sizeBuf.writeUInt32LE(signedData.length, 0);
  const toSign = Buffer.concat([context, sizeBuf, signedData, zip]);
  const signature = crypto.sign("sha256", toSign, privateKey);
  const proof = Buffer.concat([pbBytes(1, spki), pbBytes(2, signature)]);
  const header = Buffer.concat([
    pbBytes(2, proof), // sha256_with_rsa（AsymmetricKeyProof）
    pbBytes(10000, signedData), // signed_header_data（crx3.proto 字段号 10000，勿写 10001）
  ]);
  const head = Buffer.alloc(12);
  head.write("Cr24", 0, "latin1");
  head.writeUInt32LE(3, 4);
  head.writeUInt32LE(header.length, 8);
  const out = Buffer.concat([head, header, zip]);
  if (opts.outPath) {
    fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
    fs.writeFileSync(opts.outPath, out);
  }
  return { extId, crxIdHex: crxId.toString("hex"), bytes: out.length, outPath: opts.outPath || "" };
}

module.exports = { ensureKeypair, packCrx, deriveCrxId, idFromCrxId, spkiOf, zipStore };
