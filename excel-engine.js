/* ═══════════════════════════════════════════════════════
   E1 · Excel 文件引擎（exceljs，.xlsx 兼容 WPS / MS Office）
   句柄表：wb 变量 → { book, path, dirty }
   ═══════════════════════════════════════════════════════ */
const ExcelJS = require("exceljs");
const fs = require("fs");
const path = require("path");

const excelBooks = new Map(); // wbName → { book, path, dirty }
let excelSeq = 1;

/** 显式句柄校验（1.12.132 P0）：空值报错，不静默降级默认 */
function wbGet(name) {
  const keys = [...excelBooks.keys()];
  if (!name) {
    if (!keys.length) throw new Error("没有已打开的工作簿，请先用 excel.open 打开");
    if (keys.length === 1) return excelBooks.get(keys[0]); // 只有一个工作簿时自动选中
    throw new Error("请显式指定工作簿变量 wb（当前：" + keys.join(", ") + "）");
  }
  const ent = excelBooks.get(name);
  if (ent) return ent;
  // 名字未找到 → 只有一个工作簿时兜底
  if (keys.length === 1) return excelBooks.get(keys[0]);
  return null;
}

function sheetGet(book, sheetName) {
  if (!book) return null;
  if (!sheetName) {
    const names = book.worksheets.map((w) => w.name);
    if (names.length === 1) return book.worksheets[0]; // 单表簿允许默认
    throw new Error("请显式指定工作表名 sheet（当前：" + names.join(", ") + "）");
  }
  return book.getWorksheet(sheetName) || null;
}

function ensureSheet(book, sheetName) {
  const name = sheetName && sheetName !== "Sheet1" ? sheetName : "Sheet1";
  let ws = book.getWorksheet(name);
  if (!ws) ws = book.addWorksheet(name);
  return ws;
}

/** A1 → {row, col}；A1:C3 → {r1,c1,r2,c2} */
function parseAddr(addr) {
  const s = String(addr || "A1").trim();
  const m = s.match(/^([A-Z]+)(\d+)$/i);
  if (m) {
    let col = 0;
    for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
    return { row: Number(m[2]), col };
  }
  const r = s.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
  if (r) {
    const p = (a) => {
      let col = 0;
      for (const ch of a.toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
      return col;
    };
    return { row: Number(r[2]), col: p(r[1]), row2: Number(r[4]), col2: p(r[3]) };
  }
  return { row: 1, col: 1 };
}

function cellVal(cell) {
  if (!cell) return null;
  const v = cell.value;
  if (v == null) return null;
  if (typeof v === "object") {
    if (v.richText) return v.richText.map((t) => t.text).join("");
    if (v.result !== undefined) return v.result;
    if (v.text !== undefined) return v.text;
    if (v.error) return null;
  }
  return v;
}

function colToName(col) {
  let n = Number(col) || 1;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s || "A";
}

function coerce(v) {
  if (v == null) return "";
  return typeof v === "object" ? JSON.stringify(v) : v;
}

function matchVal(v, op, target) {
  const s = v == null ? "" : String(v);
  const t = target == null ? "" : String(target);
  const sn = Number(s), tn = Number(t);
  const num = (x) => x !== "" && !Number.isNaN(x);
  switch (op) {
    case "==": case "=":
      return s === t || (num(sn) && num(tn) && sn === tn);
    case "!=": case "<>":
      return !(s === t || (num(sn) && num(tn) && sn === tn));
    case ">": return num(sn) && num(tn) ? sn > tn : s > t;
    case ">=": return num(sn) && num(tn) ? sn >= tn : s >= t;
    case "<": return num(sn) && num(tn) ? sn < tn : s < t;
    case "<=": return num(sn) && num(tn) ? sn <= tn : s <= t;
    case "~": return s.indexOf(t) >= 0;
    case "!~": return s.indexOf(t) < 0;
    case "empty": return s === "";
    case "notempty": return s !== "";
    default: return s === t;
  }
}

/** 列定位：A/B/C、1/2/3、或表头列名 */
function resolveCol(ws, col, headerRow) {
  const s = String(col == null ? "" : col).trim();
  if (!s) return 1;
  if (/^\d+$/.test(s)) return Number(s);
  const m = s.match(/^([A-Z]+)$/i);
  if (m) {
    let n = 0;
    for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n;
  }
  // 表头列名匹配
  const hr = headerRow || 1;
  const maxC = Math.max(ws.columnCount || 20, 20);
  for (let c = 1; c <= maxC; c++) {
    const h = cellVal(ws.getCell(hr, c));
    if (h != null && String(h).trim() === s) return c;
  }
  return 1;
}

/** 表头行 → [{col, name}] */
function headerCols(ws, headerRow) {
  const hr = headerRow || 1;
  const out = [];
  const maxC = Math.max(ws.columnCount || 20, 20);
  for (let c = 1; c <= maxC; c++) {
    const h = cellVal(ws.getCell(hr, c));
    if (h != null && String(h).trim() !== "") out.push({ col: c, name: String(h).trim() });
  }
  return out;
}

function parseConditions(conds) {
  if (!conds) return [];
  let list = conds;
  if (typeof conds === "string") {
    // "列名=值 && 列名2~关键字" 或 JSON
    const t = conds.trim();
    if (t.startsWith("[")) {
      try { list = JSON.parse(t); } catch (_) { list = []; }
    } else {
      list = t.split(/&&/).map((s) => {
        const m = s.trim().match(/^(.+?)\s*(>=|<=|<>|!=|==|=|~|!~|>|<)\s*(.*)$/);
        if (!m) return null;
        return { col: m[1].trim(), op: m[2] === "=" ? "==" : m[2] === "<>" ? "!=" : m[2], value: m[3].trim() };
      }).filter(Boolean);
    }
  }
  if (!Array.isArray(list)) return [];
  return list.map((c) => ({
    col: c.col != null ? c.col : c.column != null ? c.column : c.key != null ? c.key : "A",
    op: c.op || c.operator || "==",
    value: c.value != null ? c.value : c.v != null ? c.v : "",
  }));
}

/** 实际有数据的末行（ws.rowCount 会被 clear/物化的空行撑大） */
function lastDataRow(ws, headerRow) {
  const start = (headerRow || 1) + 1;
  let last = headerRow || 1;
  const maxR = ws.rowCount || 0;
  for (let r = start; r <= maxR; r++) {
    const maxC = ws.columnCount || 20;
    for (let c = 1; c <= maxC; c++) {
      const v = cellVal(ws.getCell(r, c));
      if (v != null && String(v) !== "") {
        last = r;
        break;
      }
    }
  }
  return last;
}

const ExcelEngine = {
  /** 打开或新建（路径不存在 = 新建该文件） */
  async open(pathStr, wbName) {
    const name = wbName || "wb" + excelSeq++;
    const book = new ExcelJS.Workbook();
    let p = pathStr ? String(pathStr) : "";
    let created = false;
    if (p) {
      if (fs.existsSync(p)) {
        try {
          await book.xlsx.readFile(p);
        } catch (e) {
          return { ok: false, error: "打开失败: " + (e && e.message) };
        }
      } else {
        // 不存在 → 新建工作簿并绑定该路径（首次保存即写此文件）
        book.addWorksheet("Sheet1");
        created = true;
        // 确保父目录存在
        try {
          const dir = path.dirname(p);
          if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        } catch (_) {}
      }
    } else {
      book.addWorksheet("Sheet1");
    }
    excelBooks.set(name, { book, path: p, dirty: created });
    const sheets = book.worksheets.map((w) => w.name);
    return { ok: true, wb: name, path: p, sheets, created };
  },

  /** 解析工作簿句柄（显性传参：必须指定 wb，不设隐式"当前"兜底） */
  resolveBook(wbName) {
    const keys = [...excelBooks.keys()];
    const name = String(wbName || "").trim();
    if (!name) {
      // 单工作簿时自动选中（消除"请显式指定"误报）
      if (keys.length === 1) return { ok: true, wb: keys[0] };
      return {
        ok: false,
        error: keys.length
          ? `请显式指定工作簿变量（当前：${keys.join(", ")}）`
          : "未打开工作簿：请先执行「📗 打开工作簿」",
      };
    }
    // 名字未找到 → 单工作簿兜底
    if (!excelBooks.has(name) && keys.length === 1) return { ok: true, wb: keys[0] };
    const ent = excelBooks.get(name);
    if (!ent) {
      return {
        ok: false,
        error: keys.length
          ? `工作簿「${name}」未打开 [调试: books=${excelBooks.size}, keys=${keys.join(",")}]：请检查「打开工作簿」的变量名是否为 ${name}（当前：${keys.join(", ")}）`
          : `工作簿「${name}」未找到：请检查「打开工作簿」的变量名参数是否为 ${name}（应填变量名如 wb1，而非文件名）`,
      };
    }
    return { ok: true, name, ent };
  },

  /** 读单元格/区域 */
  async read(wbName, sheetName, addr) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const a = parseAddr(addr);
    if (a.row2) {
      const rows = [];
      for (let r = a.row; r <= a.row2; r++) {
        const row = [];
        for (let c = a.col; c <= a.col2; c++) row.push(cellVal(ws.getCell(r, c)));
        rows.push(row);
      }
      return { ok: true, value: rows };
    }
    return { ok: true, value: cellVal(ws.getCell(a.row, a.col)) };
  },

  /** 写单元格（= 开头当公式） */
  async write(wbName, sheetName, addr, value) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = ensureSheet(ent.book, sheetName);
    const a = parseAddr(addr);
    const cell = ws.getCell(a.row, a.col);
    const v = value == null ? "" : value;
    if (typeof v === "string" && v.startsWith("=")) cell.value = { formula: v.slice(1) };
    else cell.value = v;
    ent.dirty = true;
    return { ok: true, sheet: ws.name, addr, value: v };
  },

  /** 追加一行（自动找末行） */
  async appendRow(wbName, sheetName, values) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = ensureSheet(ent.book, sheetName);
    const list = Array.isArray(values) ? values : String(values).split(/[,，]/).map((s) => {
      const t = s.trim();
      const n = Number(t);
      return t === "" ? null : Number.isNaN(n) ? t : n;
    });
    ws.addRow(list.map((v) => (v == null ? "" : v)));
    ent.dirty = true;
    return { ok: true, sheet: ws.name, rowNum: ws.rowCount, count: list.length };
  },

  /** 批量写（可选表头） */
  async writeRows(wbName, sheetName, rows, startAddr, hasHeader, headers) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = ensureSheet(ent.book, sheetName);
    const list = Array.isArray(rows) ? rows : [];
    const a = parseAddr(startAddr || "A1");
    let r = a.row;
    const cols = headers && headers.length ? headers : (list[0] && typeof list[0] === "object" && !Array.isArray(list[0]) ? Object.keys(list[0]).filter((k) => k !== "_idx") : []);
    if (hasHeader !== false && cols.length) {
      cols.forEach((h, i) => {
        ws.getCell(r, a.col + i).value = h;
      });
      r++;
    }
    for (const row of list) {
      if (Array.isArray(row)) {
        row.forEach((v, i) => {
          ws.getCell(r, a.col + i).value = v == null ? "" : v;
        });
      } else if (row && typeof row === "object") {
        cols.forEach((h, i) => {
          ws.getCell(r, a.col + i).value = row[h] == null ? "" : row[h];
        });
      } else {
        ws.getCell(r, a.col).value = row == null ? "" : row;
      }
      r++;
    }
    ent.dirty = true;
    return { ok: true, sheet: ws.name, rows: list.length, endRow: r - 1 };
  },

  /** 保存 */
  async save(wbName, pathStr) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const out = pathStr ? String(pathStr) : ent.path;
    if (!out) return { ok: false, error: "未指定保存路径（首次请用另存）" };
    try {
      await ent.book.xlsx.writeFile(out);
      ent.path = out;
      ent.dirty = false;
      return { ok: true, path: out };
    } catch (e) {
      return { ok: false, error: "保存失败（文件可能被 Office/WPS 占用）: " + (e && e.message) };
    }
  },

  /** 关闭 */
  close(wbName) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开" };
    excelBooks.delete(wbName);
    return { ok: true };
  },

  /** 列表（UI 下拉用） */
  list() {
    return [...excelBooks.entries()].map(([k, v]) => ({
      wb: k,
      path: v.path,
      dirty: v.dirty,
      sheets: v.book.worksheets.map((w) => w.name),
    }));
  },

  /** 预览 3×3 */
  async preview(wbName, sheetName, addr) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "未打开" };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "无此表" };
    const a = parseAddr(addr);
    const r0 = Math.max(1, a.row - 1);
    const c0 = Math.max(1, a.col - 1);
    const grid = [];
    for (let r = r0; r < r0 + 3; r++) {
      const row = [];
      for (let c = c0; c < c0 + 3; c++) row.push(cellVal(ws.getCell(r, c)));
      grid.push(row);
    }
    return { ok: true, grid, cell: cellVal(ws.getCell(a.row, a.col)), sheet: ws.name };
  },

  /* ═══════════════ E5 · 数据操作与变量桥 ═══════════════ */

  /** 读区域 → 二维数组 + 尺寸 */
  async readRange(wbName, sheetName, addr) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const a = parseAddr(addr);
    const r1 = a.row, c1 = a.col;
    const r2 = a.row2 || a.row, c2 = a.col2 || a.col;
    const rows = [];
    for (let r = r1; r <= r2; r++) {
      const row = [];
      for (let c = c1; c <= c2; c++) row.push(cellVal(ws.getCell(r, c)));
      rows.push(row);
    }
    return { ok: true, sheet: ws.name, range: `${colToName(c1)}${r1}:${colToName(c2)}${r2}`, rows, rowCount: rows.length, colCount: c2 - c1 + 1 };
  },

  /** 写区域（二维数组，左上角 addr；= 开头当公式） */
  async writeRange(wbName, sheetName, addr, rows) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = ensureSheet(ent.book, sheetName);
    let list = rows;
    if (typeof rows === "string") {
      try { list = JSON.parse(rows); } catch (_) { list = []; }
    }
    if (!Array.isArray(list)) return { ok: false, error: "rows 须为二维数组" };
    const a = parseAddr(addr);
    let r = a.row, cmax = 0;
    for (const row of list) {
      const arr = Array.isArray(row) ? row : [row];
      arr.forEach((v, i) => {
        const cell = ws.getCell(r, a.col + i);
        const val = v == null ? "" : v;
        if (typeof val === "string" && val.startsWith("=")) cell.value = { formula: val.slice(1) };
        else cell.value = val;
      });
      cmax = Math.max(cmax, arr.length);
      r++;
    }
    ent.dirty = true;
    return {
      ok: true, sheet: ws.name, addr,
      rows: list.length, cols: cmax,
      endAddr: `${colToName(a.col + Math.max(cmax - 1, 0))}${r - 1}`,
    };
  },

  /** 清空区域（不删表） */
  async clear(wbName, sheetName, addr) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const a = parseAddr(addr);
    const r2 = a.row2 || a.row, c2 = a.col2 || a.col;
    for (let r = a.row; r <= r2; r++) {
      for (let c = a.col; c <= c2; c++) ws.getCell(r, c).value = null;
    }
    ent.dirty = true;
    return { ok: true, sheet: ws.name, addr: `${colToName(a.col)}${a.row}:${colToName(c2)}${r2}` };
  },

  /** XL-P1a · 插入行（at 1-based，count 行） */
  async insertRows(wbName, sheetName, at, count) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const n = Math.max(1, parseInt(count, 10) || 1);
    const r = Math.max(1, parseInt(at, 10) || 1);
    ws.spliceRows(r, 0, ...Array.from({ length: n }, () => [null]));
    ent.dirty = true;
    return { ok: true, sheet: ws.name, at: r, count: n };
  },

  /** XL-P1a · 删除行 */
  async deleteRows(wbName, sheetName, at, count) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const n = Math.max(1, parseInt(count, 10) || 1);
    const r = Math.max(1, parseInt(at, 10) || 1);
    ws.spliceRows(r, n);
    ent.dirty = true;
    return { ok: true, sheet: ws.name, at: r, count: n };
  },

  /** XL-P1a · 插入列（at 1-based 列号或字母，count 列） */
  async insertCols(wbName, sheetName, at, count) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const n = Math.max(1, parseInt(count, 10) || 1);
    const c = /^\d+$/.test(String(at).trim()) ? parseInt(at, 10) : parseAddr(String(at || "A1").trim().replace(/[^A-Za-z0-9:]/g, "") + "1").col || 1;
    ws.spliceColumns(c, 0, ...Array.from({ length: n }, () => []));
    ent.dirty = true;
    return { ok: true, sheet: ws.name, at: c, count: n };
  },

  /** XL-P1a · 删除列 */
  async deleteCols(wbName, sheetName, at, count) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const n = Math.max(1, parseInt(count, 10) || 1);
    const c = /^\d+$/.test(String(at).trim()) ? parseInt(at, 10) : parseAddr(String(at || "A1").trim().replace(/[^A-Za-z0-9:]/g, "") + "1").col || 1;
    ws.spliceColumns(c, n);
    ent.dirty = true;
    return { ok: true, sheet: ws.name, at: c, count: n };
  },

  /** XL-P1a · 复制工作表（含数据/样式/合并/列宽/行高） */
  async copySheet(wbName, sheetName, newName) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const n = String(newName || "").trim();
    if (!n) return { ok: false, error: "新表名为空" };
    if (ent.book.getWorksheet(n)) return { ok: false, error: "工作表已存在: " + n };
    const dst = ent.book.addWorksheet(n);
    // 单元格（值+公式+样式）
    ws.eachRow({ includeEmpty: true }, (row, rNum) => {
      row.eachCell({ includeEmpty: true }, (cell, cNum) => {
        const d = dst.getCell(rNum, cNum);
        d.value = cell.formula ? { formula: cell.formula, result: cell.result } : cell.value;
        if (cell.style) d.style = JSON.parse(JSON.stringify(cell.style));
      });
      if (row.height != null) dst.getRow(rNum).height = row.height;
    });
    // 列宽
    ws.columns.forEach((col, i) => {
      if (col && col.width != null) dst.getColumn(i + 1).width = col.width;
    });
    // 合并
    for (const rng of Object.keys(ws._merges || {})) {
      try {
        const m = ws._merges[rng];
        if (m && m.top != null) dst.mergeCells(m.top, m.left, m.bottom, m.right);
      } catch (_) {}
    }
    ent.dirty = true;
    return { ok: true, from: ws.name, to: n, sheets: ent.book.worksheets.map((w) => w.name) };
  },

  /** XL-P1a · 行高（range 形如 "3" 或 "2:5"，height 磅） */
  async rowHeight(wbName, sheetName, range, height) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const h = parseFloat(height);
    if (!isFinite(h) || h <= 0) return { ok: false, error: "行高无效: " + height };
    const s = String(range || "").trim();
    let r1 = 1, r2 = ws.rowCount || 1;
    const m = s.match(/^(\d+)(?:\s*[:：]\s*(\d+))?$/);
    if (m) {
      r1 = parseInt(m[1], 10);
      r2 = m[2] ? parseInt(m[2], 10) : r1;
    } else if (s) {
      return { ok: false, error: "行范围无效（示例：3 或 2:5）: " + s };
    }
    for (let r = r1; r <= r2; r++) ws.getRow(r).height = h;
    ent.dirty = true;
    return { ok: true, sheet: ws.name, rows: `${r1}:${r2}`, height: h };
  },

  /** XL-P1b · 自动筛选（落表上下拉） */
  async autoFilter(wbName, sheetName, range) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const s = String(range || "").trim();
    if (!s) {
      ws.autoFilter = undefined;
      ent.dirty = true;
      return { ok: true, sheet: ws.name, cleared: true };
    }
    const m = s.match(/^[A-Za-z]+\d+(?:\s*[:：]\s*[A-Za-z]+\d+)?$/);
    if (!m) return { ok: false, error: "筛选区域无效（示例 A1:D20）: " + s };
    const [f, t] = s.split(/[:：]/);
    ws.autoFilter = { from: f.trim(), to: (t || f).trim() };
    ent.dirty = true;
    return { ok: true, sheet: ws.name, from: f.trim(), to: (t || f).trim() };
  },

  /** XL-P1b · 读公式（非公式单元格返回原值） */
  async readFormula(wbName, sheetName, addr) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const cell = ws.getCell(String(addr || "A1").trim());
    const f = cell.formula;
    return {
      ok: true,
      sheet: ws.name,
      cell: String(addr || "A1").trim(),
      formula: f ? "=" + f : "",
      isFormula: !!f,
      value: f ? cell.result : cell.value,
    };
  },

  /** XL-P1b · 插入图片（path 图片文件，anchor "B2"） */
  async addImage(wbName, sheetName, path, anchor) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const fs = require("fs");
    const p = String(path || "").trim();
    if (!p || !fs.existsSync(p)) return { ok: false, error: "图片文件不存在: " + p };
    const ext = (p.split(".").pop() || "png").toLowerCase();
    const extMap = { png: "png", jpg: "jpeg", jpeg: "jpeg", gif: "gif" };
    const imageId = ent.book.addImage({ filename: p, extension: extMap[ext] || "png" });
    const a = String(anchor || "A1").trim().toUpperCase();
    const cm = /^([A-Z]+)(\d+)$/.exec(a);
    if (!cm) return { ok: false, error: "锚点无效（示例 B2）: " + anchor };
    const colIdx = parseAddr(cm[1] + "1").col;
    const rowIdx = parseInt(cm[2], 10);
    ws.addImage(imageId, {
      tl: { col: colIdx - 1, row: rowIdx - 1 },
      ext: { width: 120, height: 60 },
    });
    ent.dirty = true;
    return { ok: true, sheet: ws.name, anchor: a, imageId };
  },

  /** 工作表：新建 */
  async addSheet(wbName, name) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const n = String(name || "").trim();
    if (!n) return { ok: false, error: "工作表名为空" };
    if (ent.book.getWorksheet(n)) return { ok: false, error: "工作表已存在: " + n };
    ent.book.addWorksheet(n);
    ent.dirty = true;
    return { ok: true, sheet: n, sheets: ent.book.worksheets.map((w) => w.name) };
  },

  /** 工作表：重命名 */
  async renameSheet(wbName, oldName, newName) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, oldName);
    if (!ws) return { ok: false, error: "工作表不存在: " + oldName };
    const n = String(newName || "").trim();
    if (!n) return { ok: false, error: "新名称为空" };
    if (ent.book.getWorksheet(n) && ws.name !== n) return { ok: false, error: "工作表已存在: " + n };
    const old = ws.name;
    ws.name = n;
    ent.dirty = true;
    return { ok: true, from: old, to: n, sheets: ent.book.worksheets.map((w) => w.name) };
  },

  /** 工作表：删除 */
  async deleteSheet(wbName, name) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, name);
    if (!ws) return { ok: false, error: "工作表不存在: " + name };
    if (ent.book.worksheets.length <= 1) return { ok: false, error: "至少保留一张工作表" };
    ent.book.removeWorksheet(ws.id);
    ent.dirty = true;
    return { ok: true, deleted: name, sheets: ent.book.worksheets.map((w) => w.name) };
  },

  /** 工作表：列表 */
  listSheets(wbName) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    return { ok: true, sheets: ent.book.worksheets.map((w) => w.name) };
  },

  /** 查找：条件匹配行 → rows（行号+单元格） */
  async find(wbName, sheetName, conditions, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    const headerRow = Number(o.headerRow) || 1;
    const startRow = Number(o.startRow) || headerRow + 1;
    const maxRows = Number(o.maxRows) || 0;
    const all = o.all !== false && o.all !== "false";
    const conds = parseConditions(conditions);
    if (!conds.length) return { ok: false, error: "未指定查找条件" };
    const cols = headerCols(ws, headerRow);
    const endRow = ws.rowCount || startRow;
    const hits = [];
    for (let r = startRow; r <= endRow; r++) {
      if (conds.every((c) => {
        const ci = resolveCol(ws, c.col, headerRow);
        return matchVal(cellVal(ws.getCell(r, ci)), c.op, c.value);
      })) {
        const cells = cols.map((h) => ({ name: h.name, col: h.col, value: cellVal(ws.getCell(r, h.col)) }));
        // 无表头时退回 A.. 列
        const list = cols.length ? cells : Array.from({ length: 10 }, (_, i) => ({
          name: colToName(i + 1), col: i + 1, value: cellVal(ws.getCell(r, i + 1)),
        }));
        hits.push({ row: r, cells: list });
        if (!all) break;
        if (maxRows > 0 && hits.length >= maxRows) break;
      }
    }
    return {
      ok: true, sheet: ws.name, count: hits.length,
      first: hits[0] || null, rows: hits,
      row: hits[0] ? hits[0].row : 0,
    };
  },

  /** 筛选多行（条件 AND；limit 0=不限） */
  async filterRows(wbName, sheetName, conditions, opts) {
    const o = opts || {};
    return this.find(wbName, sheetName, conditions, { ...o, all: true, maxRows: Number(o.limit) || 0 });
  },

  /** 行 → 变量（表头作变量名；prefix 可选） */
  async rowToVars(wbName, sheetName, rowNum, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    const headerRow = Number(o.headerRow) || 1;
    let r = rowNum != null ? Number(rowNum) : 0;
    if (!r || Number.isNaN(r)) r = headerRow + 1;
    const cols = headerCols(ws, headerRow);
    const prefix = String(o.prefix || "");
    const vars = {};
    const use = cols.length ? cols : Array.from({ length: 10 }, (_, i) => ({
      name: colToName(i + 1), col: i + 1,
    }));
    for (const h of use) {
      const v = cellVal(ws.getCell(r, h.col));
      vars[prefix + h.name] = v;
    }
    return { ok: true, sheet: ws.name, row: r, vars, count: use.length };
  },

  /** 变量 → 行（columns=表头名列表；addr 省略则追加；values 也可为数组） */
  async varsToRow(wbName, sheetName, values, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = ensureSheet(ent.book, sheetName);
    const o = opts || {};
    let obj = values;
    if (typeof values === "string") {
      try { obj = JSON.parse(values); } catch (_) { obj = {}; }
    }
    // 列顺序：显式 columns → 表头 → 对象键
    let cols = o.columns;
    if (typeof cols === "string") {
      try { cols = JSON.parse(cols); } catch (_) {
        cols = cols.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      }
    }
    const headerRow = Number(o.headerRow) || 1;
    const hdrs = headerCols(ws, headerRow);
    if (!Array.isArray(cols) || !cols.length) {
      cols = hdrs.length ? hdrs.map((h) => h.name) : (obj && typeof obj === "object" && !Array.isArray(obj) ? Object.keys(obj) : []);
    }
    // 写入位置
    const addr = o.addr || o.cell || "";
    let r;
    if (addr) {
      r = parseAddr(addr).row;
    } else {
      // 按实际有数据末行追加（clear 会物化空行撑大 rowCount）
      r = lastDataRow(ws, headerRow) + 1;
      if (r <= headerRow) r = headerRow + 1;
    }
    const arr = Array.isArray(obj)
      ? obj
      : cols.map((c) => (obj && obj[c] != null ? obj[c] : ""));
    arr.forEach((v, i) => {
      const val = v == null ? "" : v;
      const cell = ws.getCell(r, (addr ? parseAddr(addr).col : 1) + i);
      if (typeof val === "string" && val.startsWith("=")) cell.value = { formula: val.slice(1) };
      else cell.value = val;
    });
    ent.dirty = true;
    return { ok: true, sheet: ws.name, row: r, cols: cols.length, count: arr.length };
  },

  /* ═══════════════ E6 · 报表输出与格式 ═══════════════ */

  /** 导出 CSV（UTF-8 BOM，Excel/WPS 直开） */
  async toCsv(wbName, sheetName, addr, outPath) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const a = parseAddr(addr);
    const r1 = a.row2 ? a.row : 1;
    const c1 = a.row2 ? a.col : 1;
    const r2 = a.row2 || ws.rowCount || 1;
    const c2 = a.col2 || ws.columnCount || 1;
    const esc = (v) => {
      const s = v == null ? "" : String(v);
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [];
    for (let r = r1; r <= r2; r++) {
      const cols = [];
      for (let c = c1; c <= c2; c++) cols.push(esc(cellVal(ws.getCell(r, c))));
      lines.push(cols.join(","));
    }
    const csv = "\uFEFF" + lines.join("\r\n");
    if (outPath) {
      try {
        fs.writeFileSync(String(outPath), csv, "utf8");
        return { ok: true, path: String(outPath), rows: lines.length, cols: c2 - c1 + 1, content: csv };
      } catch (e) {
        return { ok: false, error: "写入 CSV 失败: " + (e && e.message) };
      }
    }
    return { ok: true, rows: lines.length, cols: c2 - c1 + 1, content: csv };
  },

  /** 导入 CSV（UTF-8/BOM/GBK 容错；文本或路径） */
  async fromCsv(wbName, sheetName, source, addr, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = ensureSheet(ent.book, sheetName);
    const o = opts || {};
    let text = "";
    let src = source;
    if (src && fs.existsSync(String(src)) && fs.statSync(String(src)).isFile()) {
      const buf = fs.readFileSync(String(src));
      if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) text = buf.slice(3).toString("utf8");
      else {
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
        catch (_) { text = new TextDecoder("gbk").decode(buf); }
      }
    } else {
      text = String(src == null ? "" : src);
    }
    text = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    // CSV 行解析（引号包裹；仅字段首的 " 才进引号模式，字段中裸 " 视为字面）
    const rows = [];
    let row = [], cur = "", inQ = false, atFieldStart = true;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += ch;
      } else if (ch === '"' && atFieldStart) inQ = true;
      else if (ch === "," || ch === "，") { row.push(cur); cur = ""; atFieldStart = true; }
      else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; atFieldStart = true; }
      else {
        cur += ch;
        if (ch !== " " && ch !== "\t") atFieldStart = false;
      }
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    const a = parseAddr(addr || "A1");
    let r = a.row;
    for (const line of rows) {
      line.forEach((v, i) => {
        const t = v.trim();
        const n = Number(t);
        const val = t === "" ? "" : (!Number.isNaN(n) && t !== "" ? n : v);
        ws.getCell(r, a.col + i).value = val;
      });
      r++;
    }
    ent.dirty = true;
    return { ok: true, sheet: ws.name, rows: rows.length, cols: rows[0] ? rows[0].length : 0, endRow: r - 1 };
  },

  /** 样式：字体/填充/对齐/边框/列宽/冻结（range 或 headerRow 整行） */
  async style(wbName, sheetName, addr, style) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const s = style || {};
    const a = parseAddr(addr);
    const r1 = a.row, c1 = a.col;
    const r2 = a.row2 || r1, c2 = a.col2 || c1;
    const toArgb = (c) => {
      if (!c) return null;
      const t = String(c).trim();
      if (/^[0-9A-F]{8}$/i.test(t)) return t.toUpperCase();
      if (/^[0-9A-F]{6}$/i.test(t)) return "FF" + t.toUpperCase();
      const named = {
        黑: "FF000000", 白: "FFFFFFFF", 红: "FFFF0000", 绿: "FF00B050",
        蓝: "FF0070C0", 黄: "FFFFC000", 橙: "FFFF6600", 灰: "FF808080",
        black: "FF000000", white: "FFFFFFFF", red: "FFFF0000", green: "FF00B050",
        blue: "FF0070C0", yellow: "FFFFC000", orange: "FFFF6600", gray: "FF808080", grey: "FF808080",
      };
      return named[t] || named[t.toLowerCase()] || null;
    };
    const font = {};
    if (s.bold != null) font.bold = s.bold === true || s.bold === "true";
    if (s.italic != null) font.italic = s.italic === true || s.italic === "true";
    if (s.underline != null) font.underline = s.underline === true || s.underline === "true" ? {} : false;
    if (s.size != null) font.size = Number(s.size) || 11;
    if (s.fontName || s.name) font.name = String(s.fontName || s.name);
    const fc = toArgb(s.color);
    if (fc) font.color = { argb: fc };
    const fill = toArgb(s.fill || s.bgColor || s.bg);
    const align = {};
    if (s.hAlign) align.horizontal = String(s.hAlign);
    if (s.vAlign) align.vertical = String(s.vAlign);
    if (s.wrap != null) align.wrapText = s.wrap === true || s.wrap === "true";
    const border = (s.border === true || s.border === "true") ? {
      top: { style: "thin" }, left: { style: "thin" },
      bottom: { style: "thin" }, right: { style: "thin" },
    } : null;
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = ws.getCell(r, c);
        if (Object.keys(font).length) cell.font = { ...(cell.font || {}), ...font };
        if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        if (Object.keys(align).length) cell.alignment = { ...(cell.alignment || {}), ...align };
        if (border) cell.border = border;
        if (s.numFmt) cell.numFmt = String(s.numFmt);
      }
    }
    // 列宽：对 range 覆盖的列生效
    if (s.colWidth != null && !Number.isNaN(Number(s.colWidth))) {
      for (let c = c1; c <= c2; c++) ws.getColumn(c).width = Number(s.colWidth);
    }
    // 冻结：freeze=行数（如 1 = 冻结首行）
    const fz = s.freeze != null && s.freeze !== "" ? Number(s.freeze) : null;
    if (fz != null && !Number.isNaN(fz) && fz > 0) {
      ws.views = [{ state: "frozen", ySplit: fz }];
    }
    ent.dirty = true;
    return {
      ok: true, sheet: ws.name,
      range: `${colToName(c1)}${r1}:${colToName(c2)}${r2}`,
      frozen: fz || 0,
    };
  },

  /** 合并单元格 */
  async merge(wbName, sheetName, addr, center) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const a = parseAddr(addr);
    const r1 = a.row, c1 = a.col;
    const r2 = a.row2 || r1, c2 = a.col2 || c1;
    if (r1 === r2 && c1 === c2) return { ok: false, error: "区域须跨越多单元格" };
    try {
      ws.mergeCells(r1, c1, r2, c2);
    } catch (e) {
      return { ok: false, error: "合并失败: " + (e && e.message) };
    }
    if (center !== false && center !== "false") {
      ws.getCell(r1, c1).alignment = { horizontal: "center", vertical: "middle" };
    }
    ent.dirty = true;
    return { ok: true, sheet: ws.name, range: `${colToName(c1)}${r1}:${colToName(c2)}${r2}` };
  },

  /** 取消合并 */
  async unmerge(wbName, sheetName, addr) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    try {
      ws.unMergeCells(String(addr || "A1"));
    } catch (e) {
      return { ok: false, error: "取消合并失败: " + (e && e.message) };
    }
    ent.dirty = true;
    return { ok: true, sheet: ws.name, addr };
  },

  /* ═══════════════ E7 · 数据校验 / 条件格式 / 保护 ═══════════════ */

  /** 数据校验：下拉列表 / 数字范围 / 日期 / 文本长度 */
  async dataValidation(wbName, sheetName, addr, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    // 校验类型大小写不敏感（textLength/textlength）
    const typeMap = {
      list: "list", whole: "whole", decimal: "decimal", date: "date",
      textlength: "textLength", text_length: "textLength", custom: "custom",
    };
    const type = typeMap[String(o.type || "list").toLowerCase()] || "";
    if (!type) return { ok: false, error: "不支持的校验类型: " + o.type };
    const allowed = ["list", "whole", "decimal", "date", "textLength", "custom"];
    if (!allowed.includes(type)) return { ok: false, error: "不支持的校验类型: " + type };
    // formulae：数组或逗号/JSON 串
    let formulae = o.formulae;
    if (typeof formulae === "string") {
      const t = formulae.trim();
      if (t.startsWith("[")) {
        try { formulae = JSON.parse(t); } catch (_) { formulae = [t]; }
      } else {
        // list 类型："A,B,C" → '"A,B,C"'；区间 "1,100" → [1,100]
        if (type === "list") formulae = ['"' + t.replace(/"/g, '""') + '"'];
        else formulae = t.split(/[,，]/).map((s) => {
          const n = Number(s.trim());
          return s.trim() === "" || Number.isNaN(n) ? s.trim() : n;
        });
      }
    }
    if (!Array.isArray(formulae)) formulae = [formulae];
    if (type === "list" && formulae.length === 1 && typeof formulae[0] === "string") {
      const s = formulae[0];
      // 已是 "…" 或 区域引用/公式 → 保留；裸列表 → 包引号
      if (!/^"/.test(s) && !/^[A-Z$]/i.test(s) && !s.startsWith("=")) formulae = ['"' + s + '"'];
    }
    const op = String(o.operator || o.op || (type === "list" ? "" : "between"));
    const mapOp = {
      "=": "equal", "==": "equal", "≠": "notEqual", "!=": "notEqual",
      ">": "greaterThan", ">=": "greaterThanOrEqual",
      "<": "lessThan", "<=": "lessThanOrEqual",
      "介于": "between", "之间": "between",
    };
    const operator = mapOp[op] || op;
    const dv = {
      type,
      allowBlank: o.allowBlank != null ? o.allowBlank === true || o.allowBlank === "true" : true,
      formulae,
    };
    if (type !== "list") {
      dv.operator = operator || "between";
      if (type === "date") dv.formulae = formulae.map((v) => (v instanceof Date ? v : /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(String(v)) : v));
    }
    if (o.error || o.errorTitle || o.showErrorMessage != null) {
      dv.showErrorMessage = o.showErrorMessage != null ? o.showErrorMessage === true || o.showErrorMessage === "true" : true;
      if (o.errorTitle) dv.errorTitle = String(o.errorTitle);
      if (o.error) dv.error = String(o.error);
      if (o.errorStyle) dv.errorStyle = String(o.errorStyle);
    }
    if (o.prompt || o.promptTitle || o.showInputMessage != null) {
      dv.showInputMessage = o.showInputMessage != null ? o.showInputMessage === true || o.showInputMessage === "true" : true;
      if (o.promptTitle) dv.promptTitle = String(o.promptTitle);
      if (o.prompt) dv.prompt = String(o.prompt);
    }
    const a = parseAddr(addr);
    const r2 = a.row2 || a.row, c2 = a.col2 || a.col;
    for (let r = a.row; r <= r2; r++) {
      for (let c = a.col; c <= c2; c++) ws.getCell(r, c).dataValidation = dv;
    }
    ent.dirty = true;
    return {
      ok: true, sheet: ws.name,
      range: `${colToName(a.col)}${a.row}:${colToName(c2)}${r2}`,
      type, formulae: dv.formulae,
    };
  },

  /** 条件格式：cellIs / containsText / top10 / colorScale / expression */
  async conditionalFormat(wbName, sheetName, addr, rule) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = rule || {};
    const typeMap = {
      cellis: "cellIs", cell_is: "cellIs",
      containstext: "containsText", contains_text: "containsText",
      top10: "top10", top: "top10",
      colorscale: "colorScale", color_scale: "colorScale",
      expression: "expression", expr: "expression",
    };
    const type = typeMap[String(o.type || "cellIs").toLowerCase()] || "";
    const toArgb = (c) => {
      if (!c) return null;
      const t = String(c).trim();
      if (/^[0-9A-F]{8}$/i.test(t)) return t.toUpperCase();
      if (/^[0-9A-F]{6}$/i.test(t)) return "FF" + t.toUpperCase();
      const named = {
        黑: "FF000000", 白: "FFFFFFFF", 红: "FFFF0000", 绿: "FF00B050",
        蓝: "FF0070C0", 黄: "FFFFC000", 橙: "FFFF6600", 灰: "FF808080",
        black: "FF000000", white: "FFFFFFFF", red: "FFFF0000", green: "FF00B050",
        blue: "FF0070C0", yellow: "FFFFC000", orange: "FFFF6600", gray: "FF808080", grey: "FF808080",
      };
      return named[t] || named[t.toLowerCase()] || null;
    };
    const style = {};
    const font = {};
    const fc = toArgb(o.color);
    if (fc) font.color = { argb: fc };
    if (o.bold != null) font.bold = o.bold === true || o.bold === "true";
    const fill = toArgb(o.fill || o.bgColor);
    if (Object.keys(font).length) style.font = font;
    if (fill) style.fill = { type: "pattern", pattern: "solid", bgColor: { argb: fill } };

    const r = { type: "", style };
    const mapOp = {
      "=": "equal", "==": "equal", "≠": "notEqual", "!=": "notEqual",
      ">": "greaterThan", ">=": "greaterThanOrEqual",
      "<": "lessThan", "<=": "lessThanOrEqual",
      "介于": "between", "之间": "between",
    };
    const op = mapOp[o.operator || o.op] || o.operator || o.op;

    if (type === "cellIs") {
      r.type = "cellIs";
      r.operator = op || "greaterThan";
      let f = o.formulae != null ? o.formulae : o.value != null ? o.value : o.values;
      if (typeof f === "string") {
        const t = f.trim();
        if (t.startsWith("[")) {
          try { f = JSON.parse(t); } catch (_) { f = [t]; }
        } else f = t.split(/[,，]/).map((s) => {
          const n = Number(s.trim());
          return s.trim() === "" || Number.isNaN(n) ? s.trim() : n;
        });
      }
      if (!Array.isArray(f)) f = [f];
      r.formulae = f.map((v) => (typeof v === "number" ? String(v) : String(v)));
    } else if (type === "containsText") {
      r.type = "containsText";
      r.text = String(o.text || o.value || "");
      r.operator = "containsText";
    } else if (type === "top10") {
      r.type = "top10";
      if (o.rank != null) r.rank = Number(o.rank) || 10;
      if (o.percent != null) r.percent = o.percent === true || o.percent === "true";
      if (o.bottom != null) r.bottom = o.bottom === true || o.bottom === "true";
    } else if (type === "colorScale") {
      r.type = "colorScale";
      // cfvo 3 点：min/mid/max
      const colors = (o.colors || o.fill || "FF63BE7B,FFFFEB84,FFF8696B").split(/[,，]/).map((s) => toArgb(s.trim()) || s.trim());
      r.cfvo = [{ type: "min" }, { type: "percentile", value: 50 }, { type: "max" }];
      r.color = colors.slice(0, 3).map((c) => ({ argb: c }));
    } else if (type === "expression") {
      r.type = "expression";
      r.formulae = [String(o.formula || o.value || "")];
    } else {
      return { ok: false, error: "不支持的条件格式类型: " + o.type };
    }

    const ref = String(addr || "A1");
    try {
      ws.addConditionalFormatting({ ref, rules: [r] });
    } catch (e) {
      return { ok: false, error: "条件格式失败: " + (e && e.message) };
    }
    ent.dirty = true;
    return { ok: true, sheet: ws.name, ref, type: r.type };
  },

  /** 保护工作表（密码可选） */
  async protect(wbName, sheetName, password, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    const options = {
      selectLockedCells: o.selectLockedCells != null ? o.selectLockedCells !== false : true,
      selectUnlockedCells: o.selectUnlockedCells != null ? o.selectUnlockedCells !== false : true,
      formatCells: o.formatCells === true || o.formatCells === "true",
      formatColumns: o.formatColumns === true || o.formatColumns === "true",
      formatRows: o.formatRows === true || o.formatRows === "true",
      insertRows: o.insertRows === true || o.insertRows === "true",
      insertColumns: o.insertColumns === true || o.insertColumns === "true",
      deleteRows: o.deleteRows === true || o.deleteRows === "true",
      deleteColumns: o.deleteColumns === true || o.deleteColumns === "true",
    };
    try {
      await ws.protect(String(password || ""), options);
    } catch (e) {
      return { ok: false, error: "保护失败: " + (e && e.message) };
    }
    ent.dirty = true;
    return { ok: true, sheet: ws.name, protected: true, hasPassword: !!password };
  },

  /** 取消保护 */
  async unprotect(wbName, sheetName) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    try {
      ws.unprotect();
    } catch (e) {
      return { ok: false, error: "取消保护失败: " + (e && e.message) };
    }
    ent.dirty = true;
    return { ok: true, sheet: ws.name, protected: false };
  },

  /** 解锁区域（配合 protect：默认全锁，解锁=可编辑） */
  async unlockRange(wbName, sheetName, addr) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const a = parseAddr(addr);
    const r2 = a.row2 || a.row, c2 = a.col2 || a.col;
    for (let r = a.row; r <= r2; r++) {
      for (let c = a.col; c <= c2; c++) {
        ws.getCell(r, c).protection = { locked: false };
      }
    }
    ent.dirty = true;
    return { ok: true, sheet: ws.name, range: `${colToName(a.col)}${a.row}:${colToName(c2)}${r2}` };
  },

  /* ═══════════════ E9 · 查找替换 / 排序 / 去重 / 汇总 ═══════════════ */

  /** 查找替换（支持正则、整格匹配、区分大小写） */
  async findReplace(wbName, sheetName, find, replace, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    const q = String(find == null ? "" : find);
    if (!q) return { ok: false, error: "查找内容为空" };
    const rep = String(replace == null ? "" : replace);
    const useRegex = o.regex === true || o.regex === "true";
    const matchCase = o.matchCase === true || o.matchCase === "true";
    const wholeCell = o.wholeCell === true || o.wholeCell === "true";
    let re = null;
    if (useRegex) {
      try {
        re = new RegExp(q, matchCase ? "g" : "gi");
      } catch (e) {
        return { ok: false, error: "正则无效: " + (e && e.message) };
      }
    }
    const a = parseAddr(o.range || "");
    const hasRange = !!(o.range && (a.row2 || a.col2));
    const r1 = hasRange ? a.row : 1;
    const c1 = hasRange ? a.col : 1;
    const r2 = hasRange ? (a.row2 || a.row) : (ws.rowCount || 1);
    const c2 = hasRange ? (a.col2 || a.col) : (ws.columnCount || 1);
    let count = 0;
    const hits = [];
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = ws.getCell(r, c);
        const v = cellVal(cell);
        if (v == null) continue;
        const s = String(v);
        let changed = false;
        let out = s;
        if (re) {
          re.lastIndex = 0;
          if (re.test(s)) {
            re.lastIndex = 0;
            out = s.replace(re, rep);
            changed = out !== s;
          }
        } else if (wholeCell) {
          const eq = matchCase ? s === q : s.toLowerCase() === q.toLowerCase();
          if (eq) { out = rep; changed = true; }
        } else {
          if (matchCase) {
            if (s.indexOf(q) >= 0) { out = s.split(q).join(rep); changed = out !== s; }
          } else {
            const re2 = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
            if (re2.test(s)) { out = s.replace(re2, rep); changed = out !== s; }
          }
        }
        if (changed) {
          // 数字结果自动转数
          const n = Number(out);
          cell.value = out === "" ? "" : (out.trim() !== "" && !Number.isNaN(n) && /^-?\d+(\.\d+)?$/.test(out.trim()) ? n : out);
          count++;
          hits.push({ row: r, col: c, addr: `${colToName(c)}${r}`, value: out });
          if (o.limit && count >= Number(o.limit)) break;
        }
      }
      if (o.limit && count >= Number(o.limit)) break;
    }
    if (count) ent.dirty = true;
    return { ok: true, sheet: ws.name, count, replaced: count, hits: hits.slice(0, 50) };
  },

  /** 行排序（按列；asc/desc；稳定） */
  async sort(wbName, sheetName, range, byCol, order, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    const headerRow = Number(o.headerRow) || 1;
    const a = parseAddr(range);
    const hasRange = !!(range && (a.row2 || a.col2));
    const r1 = hasRange ? a.row : headerRow + 1;
    const c1 = hasRange ? a.col : 1;
    const r2 = hasRange ? (a.row2 || a.row) : (ws.rowCount || headerRow + 1);
    const c2 = hasRange ? (a.col2 || a.col) : (ws.columnCount || 1);
    const sortCol = resolveCol(ws, byCol != null && byCol !== "" ? byCol : c1, headerRow);
    const desc = String(order || o.order || "asc").toLowerCase().startsWith("desc") || order === "desc" || order === "降序";
    // 抽取行（含单元格对象）
    const rows = [];
    for (let r = r1; r <= r2; r++) {
      const cells = [];
      for (let c = c1; c <= c2; c++) {
        const cell = ws.getCell(r, c);
        cells.push({ cell, value: cellVal(cell), formula: cell.value && typeof cell.value === "object" && cell.value.formula ? cell.value : null });
      }
      rows.push({ rowNum: r, cells });
    }
    // 稳定排序
    rows.forEach((x, i) => (x._i = i));
    const keyOf = (x) => {
      const idx = sortCol - c1;
      const cell = x.cells[idx] || x.cells[0];
      const v = cell ? cell.value : null;
      return v;
    };
    rows.sort((x, y) => {
      const a1 = keyOf(x), b1 = keyOf(y);
      const aN = Number(a1), bN = Number(b1);
      let cmp;
      if (a1 == null && b1 == null) cmp = 0;
      else if (a1 == null) cmp = -1;
      else if (b1 == null) cmp = 1;
      else if (!Number.isNaN(aN) && !Number.isNaN(bN) && String(a1).trim() !== "" && String(b1).trim() !== "") cmp = aN - bN;
      else cmp = String(a1).localeCompare(String(b1), "zh");
      if (cmp === 0) return x._i - y._i;
      return desc ? -cmp : cmp;
    });
    // 写回（保留公式/样式：改 value）
    rows.forEach((x, i) => {
      const target = r1 + i;
      x.cells.forEach((cd, j) => {
        const cell = ws.getCell(target, c1 + j);
        if (cd.formula) cell.value = cd.formula;
        else cell.value = cd.value == null ? null : cd.value;
      });
    });
    ent.dirty = true;
    return {
      ok: true, sheet: ws.name,
      rows: rows.length,
      range: `${colToName(c1)}${r1}:${colToName(c2)}${r2}`,
      by: colToName(sortCol), order: desc ? "desc" : "asc",
    };
  },

  /** 行去重（按全部列或指定列；keep=first|last） */
  async dedupe(wbName, sheetName, range, byCols, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    const headerRow = Number(o.headerRow) || 1;
    const a = parseAddr(range);
    const hasRange = !!(range && (a.row2 || a.col2));
    const r1 = hasRange ? a.row : headerRow + 1;
    const c1 = hasRange ? a.col : 1;
    const r2 = hasRange ? (a.row2 || a.row) : (ws.rowCount || headerRow + 1);
    const c2 = hasRange ? (a.col2 || a.col) : (ws.columnCount || 1);
    // 去重列
    let cols = null;
    if (byCols) {
      cols = String(byCols).split(/[,，]/).map((s) => s.trim()).filter(Boolean).map((s) => resolveCol(ws, s, headerRow));
      if (!cols.length) cols = null;
    }
    const keyOf = (r) => {
      const cs = cols || Array.from({ length: c2 - c1 + 1 }, (_, i) => c1 + i);
      return JSON.stringify(cs.map((c) => {
        const v = cellVal(ws.getCell(r, c));
        return v == null ? "" : String(v);
      }));
    };
    const seen = new Map(); // key → row index kept
    const keepRows = [];
    const removed = [];
    for (let r = r1; r <= r2; r++) {
      const k = keyOf(r);
      if (!seen.has(k)) {
        seen.set(k, r);
        keepRows.push(r);
      } else {
        if (String(o.keep || "first").toLowerCase() === "last") {
          // 用 last：替换先前保留的
          const prev = seen.get(k);
          const idx = keepRows.indexOf(prev);
          if (idx >= 0) keepRows[idx] = r;
          seen.set(k, r);
          removed.push(prev);
        } else {
          removed.push(r);
        }
      }
    }
    if (removed.length) {
      // 重写保留行，清空尾部
      const data = keepRows.map((r) => {
        const arr = [];
        for (let c = c1; c <= c2; c++) {
          const cell = ws.getCell(r, c);
          arr.push({ value: cellVal(cell), formula: cell.value && typeof cell.value === "object" && cell.value.formula ? cell.value : null });
        }
        return arr;
      });
      data.forEach((arr, i) => {
        const target = r1 + i;
        arr.forEach((cd, j) => {
          const cell = ws.getCell(target, c1 + j);
          if (cd.formula) cell.value = cd.formula;
          else cell.value = cd.value == null ? null : cd.value;
        });
      });
      for (let r = r1 + data.length; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) ws.getCell(r, c).value = null;
      }
      ent.dirty = true;
    }
    return {
      ok: true, sheet: ws.name,
      kept: keepRows.length, removed: removed.length,
      range: `${colToName(c1)}${r1}:${colToName(c2)}${r2}`,
    };
  },

  /** 汇总统计（sum/avg/count/min/max；可按列 groupBy） */
  async aggregate(wbName, sheetName, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    const headerRow = Number(o.headerRow) || 1;
    const fn = String(o.fn || o.func || "sum").toLowerCase();
    const allowed = ["sum", "avg", "average", "count", "min", "max"];
    if (!allowed.includes(fn)) return { ok: false, error: "不支持的统计: " + fn };
    const valCol = resolveCol(ws, o.column || o.col || "B", headerRow);
    const groupCol = o.groupBy ? resolveCol(ws, o.groupBy, headerRow) : 0;
    const a = parseAddr(o.range || "");
    const hasRange = !!(o.range && (a.row2 || a.col2));
    const r1 = hasRange ? a.row : headerRow + 1;
    const r2 = hasRange ? (a.row2 || a.row) : (ws.rowCount || headerRow + 1);
    const stat = (nums) => {
      if (!nums.length) return fn === "count" ? 0 : null;
      switch (fn) {
        case "sum": return nums.reduce((s, n) => s + n, 0);
        case "avg": case "average": return nums.reduce((s, n) => s + n, 0) / nums.length;
        case "count": return nums.length;
        case "min": return Math.min(...nums);
        case "max": return Math.max(...nums);
        default: return null;
      }
    };
    if (!groupCol) {
      const nums = [];
      for (let r = r1; r <= r2; r++) {
        const v = cellVal(ws.getCell(r, valCol));
        const n = Number(v);
        if (v != null && String(v).trim() !== "" && !Number.isNaN(n)) nums.push(n);
      }
      const result = fn === "count" ? (() => {
        let c = 0;
        for (let r = r1; r <= r2; r++) {
          const v = cellVal(ws.getCell(r, valCol));
          if (v != null && String(v).trim() !== "") c++;
        }
        return c;
      })() : stat(nums);
      return {
        ok: true, sheet: ws.name, fn,
        column: colToName(valCol), result, count: nums.length,
      };
    }
    // groupBy
    const groups = new Map();
    for (let r = r1; r <= r2; r++) {
      const g = cellVal(ws.getCell(r, groupCol));
      const key = g == null ? "" : String(g);
      const v = cellVal(ws.getCell(r, valCol));
      const n = Number(v);
      if (!groups.has(key)) groups.set(key, []);
      if (fn === "count") {
        if (v != null && String(v).trim() !== "") groups.get(key).push(1);
      } else if (v != null && String(v).trim() !== "" && !Number.isNaN(n)) {
        groups.get(key).push(n);
      }
    }
    const results = [];
    for (const [k, nums] of groups) {
      results.push({ key: k, value: stat(nums), count: nums.length });
    }
    return {
      ok: true, sheet: ws.name, fn,
      column: colToName(valCol), groupBy: colToName(groupCol),
      results, count: results.length,
    };
  },

  /* ═══════════════ E10 · 行驱动 / 模板填充 ═══════════════ */

  /** 读表为行对象数组（表头作键）→ 供 flow.loop / excel.eachRow 使用 */
  async readRows(wbName, sheetName, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    const headerRow = Number(o.headerRow) || 1;
    const a = parseAddr(o.range || "");
    const hasRange = !!(o.range && (a.row2 || a.col2));
    const r1 = hasRange ? a.row : headerRow + 1;
    const c1 = hasRange ? a.col : 1;
    const r2 = hasRange ? (a.row2 || a.row) : lastDataRow(ws, headerRow);
    const c2 = hasRange ? (a.col2 || a.col) : (ws.columnCount || 1);
    const hdrs = headerCols(ws, headerRow);
    const use = hdrs.length ? hdrs : Array.from({ length: c2 - c1 + 1 }, (_, i) => ({
      name: colToName(c1 + i), col: c1 + i,
    }));
    const rows = [];
    for (let r = r1; r <= r2; r++) {
      // 跳过空行
      let has = false;
      const row = { _row: r };
      for (const h of use) {
        const v = cellVal(ws.getCell(r, h.col));
        row[h.name] = v;
        if (v != null && String(v) !== "") has = true;
      }
      if (has) rows.push(row);
    }
    return { ok: true, sheet: ws.name, rows, count: rows.length, headers: use.map((h) => h.name) };
  },

  /** 模板填充：把单元格中的 ${var} 占位替换为值，可另存 */
  async fillTemplate(wbName, sheetName, vars, outPath, opts) {
    const ent = wbGet(wbName);
    if (!ent) return { ok: false, error: "工作簿未打开: " + wbName };
    const ws = sheetGet(ent.book, sheetName);
    if (!ws) return { ok: false, error: "工作表不存在: " + (sheetName || "Sheet1") };
    const o = opts || {};
    let map = vars;
    if (typeof vars === "string") {
      try { map = JSON.parse(vars); } catch (_) { map = {}; }
    }
    if (!map || typeof map !== "object" || Array.isArray(map)) map = {};
    const a = parseAddr(o.range || "");
    const hasRange = !!(o.range && (a.row2 || a.col2));
    const r1 = hasRange ? a.row : 1;
    const c1 = hasRange ? a.col : 1;
    const r2 = hasRange ? (a.row2 || a.row) : (ws.rowCount || 1);
    const c2 = hasRange ? (a.col2 || a.col) : (ws.columnCount || 1);
    let count = 0;
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = ws.getCell(r, c);
        const v = cellVal(cell);
        if (v == null || typeof v !== "string") continue;
        if (v.indexOf("${") < 0) continue;
        const out = v.replace(/\$\{([^}]+)\}/g, (_, n) => {
          const key = n.trim();
          const val = map[key] != null ? map[key] : map[key.replace(/^_/, "")];
          return val == null ? "" : String(val);
        });
        if (out !== v) {
          const n = Number(out);
          cell.value = out === "" ? "" : (/^-?\d+(\.\d+)?$/.test(out.trim()) && !Number.isNaN(n) ? n : out);
          count++;
        }
      }
    }
    ent.dirty = true;
    if (outPath) {
      const sv = await this.save(wbName, String(outPath));
      if (!sv.ok) return sv;
      return { ok: true, sheet: ws.name, filled: count, path: String(outPath) };
    }
    return { ok: true, sheet: ws.name, filled: count, path: ent.path || "" };
  },
};

module.exports = { ExcelEngine };
