/* ═══════════════════════════════════════════════════════
   文件操作引擎（1.12.134）：通用文件/INI/CSV/zip/hash/watch
   - 通用：exists/mkdir/copyDir/zip/unzip/watch/hash/size/search/rename
   - INI：read/write/delete/list/readSection/merge
   - CSV：read/write/append/toExcel/fromExcel/filterRows/sort/header
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

// ───────── 通用文件 ─────────

function exists(p) {
  try { return { ok: true, exists: fs.existsSync(String(p)) }; } catch (e) { return { ok: false, error: e.message }; }
}

function mkdir(p) {
  try { fs.mkdirSync(String(p), { recursive: true }); return { ok: true, dir: p }; } catch (e) { return { ok: false, error: e.message }; }
}

function copyDir(src, dst) {
  try {
    fs.cpSync(String(src), String(dst), { recursive: true, force: true });
    return { ok: true, src, dst };
  } catch (e) { return { ok: false, error: e.message }; }
}

function rename(src, dst) {
  try { fs.renameSync(String(src), String(dst)); return { ok: true, src, dst }; } catch (e) { return { ok: false, error: e.message }; }
}

function sizeOf(p) {
  try {
    const st = fs.statSync(String(p));
    if (st.isDirectory()) {
      let total = 0, count = 0;
      const walk = (d) => {
        for (const f of fs.readdirSync(d, { withFileTypes: true })) {
          const fp = path.join(d, f.name);
          if (f.isDirectory()) walk(fp);
          else { try { total += fs.statSync(fp).size; count++; } catch (_) {} }
        }
      };
      walk(String(p));
      return { ok: true, totalBytes: total, fileCount: count, isDir: true };
    }
    return { ok: true, bytes: st.size, isDir: false };
  } catch (e) { return { ok: false, error: e.message }; }
}

function hash(p, algo) {
  try {
    const h = crypto.createHash(algo || "md5");
    h.update(fs.readFileSync(String(p)));
    return { ok: true, hash: h.digest("hex"), algo: algo || "md5" };
  } catch (e) { return { ok: false, error: e.message }; }
}

function search(dir, pattern) {
  try {
    const re = new RegExp(pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, "."), "i");
    const results = [];
    const walk = (d) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const fp = path.join(d, f.name);
        if (f.isDirectory()) walk(fp);
        else if (re.test(f.name)) results.push(fp);
      }
    };
    walk(String(dir));
    return { ok: true, files: results, count: results.length };
  } catch (e) { return { ok: false, error: e.message }; }
}

/** zip 打包 */
function zip(src, dst) {
  try {
    const { execFileSync } = require("child_process");
    const zipPath = String(dst);
    if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
    if (process.platform === "linux") {
      execFileSync("zip", ["-r", zipPath, "."], { cwd: String(src), timeout: 30000 });
    } else {
      execFileSync("powershell", ["-Command", "Compress-Archive -Path '" + String(src) + "\\*' -DestinationPath '" + zipPath + "' -Force"], { timeout: 30000 });
    }
    return { ok: true, path: zipPath, size: fs.existsSync(zipPath) ? fs.statSync(zipPath).size : 0 };
  } catch (e) { return { ok: false, error: e.message }; }
}

/** unzip 解压 */
function unzip(src, dst) {
  try {
    const { execFileSync } = require("child_process");
    const outDir = String(dst);
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
    if (process.platform === "linux") {
      execFileSync("unzip", ["-o", String(src), "-d", outDir], { timeout: 30000 });
    } else {
      execFileSync("powershell", ["-Command", "Expand-Archive -Path '" + String(src) + "' -DestinationPath '" + outDir + "' -Force"], { timeout: 30000 });
    }
    return { ok: true, path: outDir, files: fs.readdirSync(outDir).length };
  } catch (e) { return { ok: false, error: e.message }; }
}

/** 文件监听（返回停止函数） */
const watchSessions = new Map();
function watch(p, event, varName, callback) {
  try {
    const id = "watch-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
    const w = fs.watch(String(p), { recursive: true }, (ev, fn) => {
      if (event && event !== "all" && ev !== event) return;
      try { callback({ event: ev, file: fn, path: path.join(String(p), fn) }); } catch (_) {}
    });
    watchSessions.set(id, w);
    return { ok: true, watchId: id, path: p };
  } catch (e) { return { ok: false, error: e.message }; }
}
function unwatch(id) {
  try {
    const w = watchSessions.get(id);
    if (w) { w.close(); watchSessions.delete(id); }
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
}

// ───────── INI 文件 ─────────

function iniParse(text) {
  const result = {};
  let curSection = "";
  const lines = String(text || "").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(";") || trimmed.startsWith("#")) continue;
    const secMatch = trimmed.match(/^\[(.+)\]$/);
    if (secMatch) {
      curSection = secMatch[1];
      if (!result[curSection]) result[curSection] = {};
      continue;
    }
    const kv = trimmed.match(/^([^=]+)=(.*)$/);
    if (kv && curSection !== undefined) {
      if (!result[curSection]) result[curSection] = {};
      result[curSection][kv[1].trim()] = kv[2].trim();
    }
  }
  return result;
}

function iniStringify(obj) {
  let out = "";
  for (const [section, kv] of Object.entries(obj)) {
    if (section) out += `[${section}]\n`;
    for (const [k, v] of Object.entries(kv)) out += `${k}=${v}\n`;
    out += "\n";
  }
  return out;
}

function iniRead(p, section, key) {
  try {
    const data = iniParse(fs.readFileSync(String(p), "utf8"));
    if (!section && !key) return { ok: true, data };
    if (key) {
      const v = data[section] ? data[section][key] : undefined;
      if (v === undefined) return { ok: false, error: "key not found" };
      return { ok: true, value: v };
    }
    return { ok: true, section: data[section] || {} };
  } catch (e) { return { ok: false, error: e.message }; }
}

function iniWrite(p, section, key, value) {
  try {
    const data = fs.existsSync(String(p)) ? iniParse(fs.readFileSync(String(p), "utf8")) : {};
    if (!data[section]) data[section] = {};
    data[section][key] = String(value);
    fs.writeFileSync(String(p), iniStringify(data), "utf8");
    return { ok: true, section, key, value: String(value) };
  } catch (e) { return { ok: false, error: e.message }; }
}

function iniDelete(p, section, key) {
  try {
    const data = iniParse(fs.readFileSync(String(p), "utf8"));
    if (key) {
      if (data[section]) delete data[section][key];
    } else {
      delete data[section];
    }
    fs.writeFileSync(String(p), iniStringify(data), "utf8");
    return { ok: true, section, key: key || null };
  } catch (e) { return { ok: false, error: e.message }; }
}

function iniList(p) {
  try {
    const data = iniParse(fs.readFileSync(String(p), "utf8"));
    const sections = Object.keys(data);
    return { ok: true, sections, data };
  } catch (e) { return { ok: false, error: e.message }; }
}

function iniReadSection(p, section) {
  try {
    const data = iniParse(fs.readFileSync(String(p), "utf8"));
    return { ok: true, section, value: data[section] || {} };
  } catch (e) { return { ok: false, error: e.message }; }
}

function iniMerge(src, dst, override) {
  try {
    const srcData = iniParse(fs.readFileSync(String(src), "utf8"));
    const dstData = iniParse(fs.readFileSync(String(dst), "utf8"));
    for (const [sec, kv] of Object.entries(srcData)) {
      if (!dstData[sec]) dstData[sec] = {};
      for (const [k, v] of Object.entries(kv)) {
        if (override || dstData[sec][k] === undefined) dstData[sec][k] = v;
      }
    }
    fs.writeFileSync(String(dst), iniStringify(dstData), "utf8");
    return { ok: true, dst, merged: Object.keys(srcData).length };
  } catch (e) { return { ok: false, error: e.message }; }
}

// ───────── CSV 文件 ─────────

function csvParse(text, delimiter) {
  const sep = delimiter || ",";
  const lines = String(text || "").split(/\r?\n/).filter((l) => l.trim());
  return lines.map((line) => {
    const cells = [];
    let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === sep) { cells.push(cur); cur = ""; }
        else cur += ch;
      }
    }
    cells.push(cur);
    return cells;
  });
}

function csvStringify(rows, delimiter) {
  const sep = delimiter || ",";
  return (rows || []).map((row) =>
    (Array.isArray(row) ? row : [row]).map((cell) => {
      const s = String(cell ?? "");
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(sep)
  ).join("\n") + "\n";
}

function csvRead(p, delimiter, hasHeader) {
  try {
    const text = fs.readFileSync(String(p), "utf8");
    const rows = csvParse(text, delimiter);
    if (hasHeader === false || hasHeader === "false") return { ok: true, rows, headers: [] };
    return { ok: true, headers: rows[0] || [], rows: rows.slice(1) };
  } catch (e) { return { ok: false, error: e.message }; }
}

function csvWrite(p, data, delimiter, hasHeader) {
  try {
    const rows = Array.isArray(data) ? data : JSON.parse(String(data));
    const text = csvStringify(rows, delimiter);
    fs.writeFileSync(String(p), text, "utf8");
    return { ok: true, path: p, rows: rows.length };
  } catch (e) { return { ok: false, error: e.message }; }
}

function csvAppend(p, row, delimiter) {
  try {
    const r = Array.isArray(row) ? row : JSON.parse(String(row));
    const line = csvStringify([r], delimiter).replace(/\r\n$/, "");
    fs.appendFileSync(String(p), line + "\r\n", "utf8");
    return { ok: true, path: p };
  } catch (e) { return { ok: false, error: e.message }; }
}

function csvHeader(p, delimiter) {
  try {
    const text = fs.readFileSync(String(p), "utf8");
    const rows = csvParse(text, delimiter);
    return { ok: true, headers: rows[0] || [] };
  } catch (e) { return { ok: false, error: e.message }; }
}

function csvFilterRows(input, predicate, delimiter) {
  try {
    let text;
    if (fs.existsSync(String(input))) {
      text = fs.readFileSync(String(input), "utf8");
    } else {
      text = String(input);
    }
    const parsed = csvParse(text, delimiter);
    const headers = parsed[0];
    const dataRows = parsed.slice(1);
    const objs = dataRows.map(row => {
      const o = {};
      headers.forEach((h, i) => o[h] = row[i] || "");
      return o;
    });
    // 支持回调函数或对象条件
    let filtered;
    if (typeof predicate === "function") {
      filtered = objs.filter(predicate);
    } else {
      const conds = Object.entries(predicate || {});
      filtered = objs.filter(o => conds.every(([k, v]) => {
        if (v && typeof v === "object") {
          if (v.$gt != null && !(parseFloat(o[k]) > parseFloat(v.$gt))) return false;
          if (v.$lt != null && !(parseFloat(o[k]) < parseFloat(v.$lt))) return false;
          if (v.$eq != null && String(o[k]) !== String(v.$eq)) return false;
          if (v.$ne != null && String(o[k]) === String(v.$ne)) return false;
          if (v.$contains != null && String(o[k]).indexOf(String(v.$contains)) < 0) return false;
          return true;
        }
        return String(o[k]) === String(v);
      }));
    }
    const outRows = [headers, ...filtered.map(o => headers.map(h => o[h] || ""))];
    return { ok: true, headers, rows: outRows.slice(1), count: filtered.length, csv: csvStringify(outRows, delimiter) };
  } catch (e) { return { ok: false, error: e.message }; }
}

function csvSort(p, column, order, delimiter) {
  try {
    const text = fs.readFileSync(String(p), "utf8");
    const rows = csvParse(text, delimiter);
    const headers = rows[0] || [];
    const data = rows.slice(1);
    const idx = /^\d+$/.test(String(column)) ? Number(column) : headers.indexOf(column);
    if (idx < 0) return { ok: false, error: "列不存在: " + column };
    const dir = order === "desc" ? -1 : 1;
    data.sort((a, b) => {
      const na = Number(a[idx]), nb = Number(b[idx]);
      if (!isNaN(na) && !isNaN(nb)) return (na - nb) * dir;
      return String(a[idx] || "").localeCompare(String(b[idx] || "")) * dir;
    });
    const out = [headers, ...data];
    fs.writeFileSync(String(p), csvStringify(out, delimiter), "utf8");
    return { ok: true, path: p, count: data.length };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function csvToExcel(csvPath, xlsxPath, delimiter) {
  try {
    const text = fs.readFileSync(String(csvPath), "utf8");
    const rows = csvParse(text, delimiter);
    const { ExcelEngine } = require("./excel-engine.js");
    const wbName = "csvwb_" + Date.now();
    const r = await ExcelEngine.open("", wbName);
    if (!r.ok) return { ok: false, error: r.error };
    const wr = await ExcelEngine.writeRows(wbName, "Sheet1", rows, "A1", true, null);
    if (!wr.ok) return { ok: false, error: wr.error };
    const sv = await ExcelEngine.save(wbName, xlsxPath);
    if (!sv.ok) return { ok: false, error: sv.error };
    await ExcelEngine.close(wbName);
    return { ok: true, path: xlsxPath, rows: rows.length };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function csvFromExcel(xlsxPath, csvPath, sheetName, delimiter) {
  try {
    const { ExcelEngine } = require("./excel-engine.js");
    const wbName = "csvwb_" + Date.now();
    const r = await ExcelEngine.open(xlsxPath, wbName);
    if (!r.ok) return { ok: false, error: r.error };
    const rr = await ExcelEngine.readRows(wbName, sheetName || "Sheet1");
    if (!rr.ok) return { ok: false, error: rr.error };
    let rows = rr.rows || [];
    // readRows 返回对象数组 [{col1:val,...}] → 转为数组数组
    if (rows.length > 0 && !Array.isArray(rows[0])) {
      const headers = Object.keys(rows[0]);
      rows = [headers, ...rows.map(o => headers.map(h => o[h] ?? ""))];
    }
    const text = csvStringify(rows, delimiter);
    const outPath = csvPath || String(xlsxPath).replace(/\.xlsx?$/i, ".csv");
    fs.writeFileSync(String(outPath), text, "utf8");
    await ExcelEngine.close(wbName);
    return { ok: true, path: outPath, rows: rows.length };
  } catch (e) { return { ok: false, error: e.message }; }
}

module.exports = {
  // 通用
  exists, mkdir, copyDir, rename, sizeOf, hash, search, zip, unzip, watch, unwatch,
  // INI
  iniParse, iniStringify, iniRead, iniWrite, iniDelete, iniList, iniReadSection, iniMerge,
  // CSV
  csvParse, csvStringify, csvRead, csvWrite, csvAppend, csvHeader,
  csvFilterRows, csvSort, csvToExcel, csvFromExcel,
};
