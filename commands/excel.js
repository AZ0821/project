/* ═══ excel.* 命令模块（从 main.js 迁出）═══ */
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
const { _excelCall, _excelComApp } = require("./office-utils.js");
const ExcelEngine = require("../excel-engine.js").ExcelEngine || require("../excel-engine.js");
const ExcelAppEngine = require("../excel-app-engine.js").ExcelAppEngine || require("../excel-app-engine.js");
const { _cmpReportPath, runPsCount } = require("./utils.js");

module.exports = {
  "excel.open": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const pathStr = String(V("path", "") || "");
      const wbName = String(V("var", "wb") || "wb");
      const engine = String(V("engine", "文件引擎") || "文件引擎");
      // COM 引擎（WPS / Excel）→ 启动应用 + 打开文件
      if (engine === "WPS" || engine === "Excel") {
        const appName = wbName + "_app";
        try {
          const launchR = await ExcelAppEngine.launch(appName, engine === "WPS" ? "wps" : "excel");
          if (!launchR.ok) return { ok: false, error: "启动" + engine + "失败：" + (launchR.error || "未知错误") };
          const openR = await ExcelAppEngine.openApp(appName, pathStr);
          if (!openR.ok) return { ok: false, error: "打开文件失败：" + (openR.error || "未知错误") };
          return {
            ok: true,
            detail: `[${engine}] ${openR.name} → ${appName}（${pathStr || "空白"}）`,
            vars: { [wbName]: wbName, [wbName + "_app"]: appName, [wbName + "_engine"]: engine },
            created: false,
          };
        } catch (e) {
          return { ok: false, error: engine + " 引擎异常：" + (e && e.message || e) };
        }
      }
      // 文件引擎（默认）
      const r = await ExcelEngine.open(pathStr, wbName);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.created
          ? `已新建 ${pathStr || "空白工作簿"} → ${r.wb}（${r.sheets.join(", ")}）`
          : `已打开 ${pathStr || "新工作簿"} → ${r.wb}（${r.sheets.join(", ")}）`,
        vars: { [wbName]: r.wb, [wbName + "_sheets"]: r.sheets },
        created: !!r.created,
      };
    
  },

  "excel.read": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const cell = String(V("cell", "A1") || V("range", "A1") || "A1");
      const varName = String(V("var", "cellValue") || "cellValue");
      // COM 引擎自动路由（1.12.172）
      if (ExcelAppEngine.appGet && ExcelAppEngine.appGet(wb + "_app")) {
        const rr = await ExcelAppEngine.readApp(wb + "_app", sheet, cell);
        return rr.ok ? { ok: true, detail: `${sheet}!${cell} = ${rr.value}`, vars: { [varName]: rr.value } } : { ok: false, error: rr.error };
      }
      const r = await _excelCall("read", wb, sheet, cell);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${sheet}!${cell} → ${varName} = ${JSON.stringify(r.value).slice(0, 60)}`,
        vars: { [varName]: r.value },
      };
    
  },

  "excel.write": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const cell = String(V("cell", "A1") || "A1");
      // 值：支持 ${var} 展开（由 V 处理）
      const val = ins.value != null ? V("value", "") : V("values", "");
      // COM 引擎自动路由（1.12.172）：WPS/Excel 打开的走 ExcelAppEngine
      const _comApp = wb + "_app";
      const _comSess = (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(_comApp)) ? ExcelAppEngine.getSession(_comApp) : (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(wb) ? ExcelAppEngine.getSession(wb) : null);
      if (_comSess) {
        const wr = await ExcelAppEngine.writeApp(wb + "_app", sheet, cell, Array.isArray(val) ? JSON.stringify(val) : String(val));
        return wr.ok ? { ok: true, detail: `[${wb}] ${sheet}!${cell} = ${Array.isArray(val) ? "[数组]" : val}` } : { ok: false, error: wr.error };
      }
      // 数组变量直写（${list}）→ 自动按表格写入（列=对象键/元素序），不再落 [object Object]
      if (Array.isArray(val)) {
        const r2 = await _excelCall("writeRows", wb, sheet, val, cell, true, null);
        if (!r2.ok) return { ok: false, error: r2.error };
        return {
          ok: true,
          detail: `${r2.sheet}!${cell} ← 数组按表格写入 ${r2.rows} 行`,
          vars: { rowsWritten: r2.rows },
        };
      }
      const r = await _excelCall("write", wb, sheet, cell, val);
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.sheet}!${r.addr} ← ${String(val).slice(0, 40)}` };
    
  },

  "excel.appendRow": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      // COM 引擎自动路由（1.12.172）：追加行走 writeApp（找到末行后写入）
      if (ExcelAppEngine.appGet && ExcelAppEngine.appGet(wb + "_app")) {
        const vals = String(V("values", "") || "").split(/[,，]/).map((x) => x.trim());
        const usedR = await ExcelAppEngine.readApp(wb + "_app", sheet, "A1:A10000");
        let nextRow = 1;
        if (usedR.ok && usedR.value != null && String(usedR.value).length > 0) { nextRow = 2; }
        const cellStr = "A" + nextRow;
        const wr = await ExcelAppEngine.writeApp(wb + "_app", sheet, cellStr, vals.join(","));
        return wr.ok ? { ok: true, detail: `[${wb}] ${sheet} 追加行 ${cellStr}` } : { ok: false, error: wr.error };
      }
      // 数组变量 / CSV 串
      let values = ins.values;
      if (typeof values === "string" && vars && _varsHas(vars, values)) {
        values = _varsGet(vars, values);
      } else {
        values = V("values", "");
      }
      // 行对象数组（${list}）→ 逐行追加（避免整表被串成 [object Object] 一行）
      if (Array.isArray(values) && values.length && typeof values[0] === "object" && values[0] !== null && !Array.isArray(values[0])) {
        const keys = [];
        for (const o of values) {
          for (const k of Object.keys(o)) if (k !== "_idx" && !keys.includes(k)) keys.push(k);
        }
        let rowNum = 0;
        for (const o of values) {
          const rr = await _excelCall("appendRow", wb, sheet, keys.map((k) => (o[k] == null ? "" : o[k])));
          if (!rr.ok) return { ok: false, error: rr.error };
          rowNum = rr.rowNum;
        }
        return {
          ok: true,
          detail: `${sheet} 追加 ${values.length} 行 → 第${rowNum}行（表头请用「批量导出」）`,
          vars: { rowNum },
        };
      }
      const r = await _excelCall("appendRow", wb, sheet, values);
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.sheet} 第${r.rowNum}行 += ${r.count} 列`, vars: { rowNum: r.rowNum } };
    
  },

  "excel.writeRows": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const rowsVar = String(V("rowsVar", V("rows", "list")) || "list");
      let rows = vars ? _varsGet(vars, rowsVar) : null;
      if (!Array.isArray(rows)) {
        try { const parsed = JSON.parse(rowsVar); if (Array.isArray(parsed)) rows = parsed; } catch (_) {}
      }
      if (!Array.isArray(rows)) return { ok: false, error: `变量 ${rowsVar} 不是数组（请传数组变量名或 JSON 数组文本）` };
      const start = String(V("start", "A1") || "A1");
      const hasHeader = String(V("hasHeader", "true")) !== "false" && V("hasHeader") !== false;
      const headersStr = String(V("headers", "") || "");
      const headers = headersStr ? headersStr.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : null;
      // COM 引擎自动路由（与 excel.save 一致）
      const _wrApp = wb + "_app";
      const _wrSess = (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(_wrApp)) ? ExcelAppEngine.getSession(_wrApp) : null;
      if (_wrSess) {
        const cr = await ExcelAppEngine.writeRowsApp(_wrApp, sheet, rows, start, hasHeader, headers);
        if (!cr.ok) return { ok: false, error: cr.error };
        return { ok: true, detail: `[COM] ${cr.sheet} 写入 ${cr.rows} 行 → 第${cr.endRow}行`, vars: { rowsWritten: cr.rows } };
      }
      const r = await _excelCall("writeRows", wb, sheet, rows, start, hasHeader, headers);
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.sheet} 写入 ${r.rows} 行 → 第${r.endRow}行`, vars: { rowsWritten: r.rows } };
    
  },

  "excel.save": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const pathStr = String(V("path", "") || "");
      // COM 引擎自动路由（1.12.175）
      const _svApp = wb + "_app";
      const _svSess = (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(_svApp)) ? ExcelAppEngine.getSession(_svApp) : null;
      if (_svSess) {
        const sr = await ExcelAppEngine.saveApp(_svApp, pathStr);
        return sr.ok ? { ok: true, detail: `已保存 → ${pathStr || _svSess.path || ""}` } : { ok: false, error: sr.error };
      }
      const r = await _excelCall("save", wb, pathStr);
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `已保存 → ${r.path}` };
    
  },

  "excel.close": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const autoSave = V("autoSave", true) === true || V("autoSave", true) === "true";
      if (autoSave) {
        try { await _excelCall("save", wb, ""); } catch (_) {}
      }
      const r = await _excelCall("close", wb);
      return r.ok ? { ok: true, detail: `已关闭 ${wb}${autoSave ? "（已自动保存）" : ""}` } : { ok: false, error: r.error };
    
  },

  "excel.openApp": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const appName = String(V("app", "") || V("var", "") || "");
      const filePath = String(V("path", "") || "");
      const r = await ExcelAppEngine.openApp(appName, filePath);
      return r.ok
        ? { ok: true, detail: `应用内已打开 ${r.name}`, vars: { [appName || "xlapp"]: r.name } }
        : { ok: false, error: r.error };
    
  },

  "excel.readApp": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const appName = String(V("app", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const cell = String(V("cell", "A1") || "A1");
      const varName = String(V("var", "cellValue") || "cellValue");
      const r = await ExcelAppEngine.readApp(appName, sheet, cell);
      return r.ok
        ? { ok: true, detail: `${sheet}!${cell} → ${varName} = ${r.value}`, vars: { [varName]: r.value } }
        : { ok: false, error: r.error };
    
  },

  "excel.writeApp": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const appName = String(V("app", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const cell = String(V("cell", "A1") || "A1");
      const val = ins.value != null ? V("value", "") : V("values", "");
      const r = await ExcelAppEngine.writeApp(appName, sheet, cell, val);
      return r.ok
        ? { ok: true, detail: `${sheet}!${cell} ← ${String(val).slice(0, 40)}` }
        : { ok: false, error: r.error };
    
  },

  "excel.saveApp": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const appName = String(V("app", "") || "");
      const outPath = String(V("path", "") || "");
      const r = await ExcelAppEngine.saveApp(appName, outPath);
      return r.ok ? { ok: true, detail: `已保存 ${r.path || ""}` } : { ok: false, error: r.error };
    
  },

  "excel.closeApp": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const appName = String(V("app", "") || "");
      const autoSave = V("autoSave", true) === true || V("autoSave", true) === "true";
      const r = await ExcelAppEngine.closeApp(appName, autoSave);
      return r.ok ? { ok: true, detail: `已关闭应用${autoSave ? "（已自动保存）" : ""}` } : { ok: false, error: r.error };
    
  },

  "excel.readRange": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const addr = String(V("range", "") || V("addr", "") || V("cell", "A1:C10") || "A1:C10");
      const varName = String(V("var", "range") || "range");
      const r = await _excelCall("readRange", wb, sheet, addr);
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet}!${r.range} → ${varName} = ${r.rowCount}×${r.colCount}`,
          vars: { [varName]: r.rows },
          rowCount: r.rowCount, colCount: r.colCount,
        }
        : { ok: false, error: r.error };
    
  },

  "excel.writeRange": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const addr = String(V("range", "") || V("addr", "") || V("cell", "A1") || "A1");
      let rows = ins.rows;
      if (typeof rows === "string" && vars && _varsHas(vars, rows)) rows = _varsGet(vars, rows);
      if (typeof rows === "string") {
        const t = rows.trim();
        if (t.startsWith("[")) {
          try { rows = JSON.parse(t); } catch (_) { /* 保底 */ }
        } else {
          // "a,b; c,d" 分号分行、逗号分列
          rows = t.split(/[;；]/).map((line) => line.split(/[,，]/).map((s) => {
            const n = Number(s.trim());
            return s.trim() === "" ? "" : Number.isNaN(n) ? s.trim() : n;
          }));
        }
      }
      const r = await _excelCall("writeRange", wb, sheet, addr, rows);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${addr} ← ${r.rows}×${r.cols}（至 ${r.endAddr}）` }
        : { ok: false, error: r.error };
    
  },

  "excel.clear": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const addr = String(V("range", "") || V("addr", "") || V("cell", "") || "");
      const r = await _excelCall("clear", wb, sheet, addr);
      return r.ok ? { ok: true, detail: `已清空 ${r.sheet}!${r.addr}` } : { ok: false, error: r.error };
    
  },

  "excel.addSheet": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const name = String(V("name", "") || V("sheet", "") || "");
      const r = await _excelCall("addSheet", wb, name);
      return r.ok
        ? { ok: true, detail: `已新建工作表 ${r.sheet}`, vars: { _sheets: r.sheets } }
        : { ok: false, error: r.error };
    
  },

  "excel.renameSheet": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const oldName = String(V("name", "") || V("sheet", "") || "");
      const newName = String(V("newName", "") || "");
      const r = await _excelCall("renameSheet", wb, oldName, newName);
      return r.ok
        ? { ok: true, detail: `工作表 ${r.from} → ${r.to}`, vars: { _sheets: r.sheets } }
        : { ok: false, error: r.error };
    
  },

  "excel.deleteSheet": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const name = String(V("name", "") || V("sheet", "") || "");
      const r = await _excelCall("deleteSheet", wb, name);
      return r.ok
        ? { ok: true, detail: `已删除工作表 ${r.deleted}`, vars: { _sheets: r.sheets } }
        : { ok: false, error: r.error };
    
  },

  "excel.listSheets": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const varName = String(V("var", "sheets") || "sheets");
      const r = await _excelCall("listSheets", wb);
      return r.ok
        ? { ok: true, detail: `${varName} = ${r.sheets.join(", ")}`, vars: { [varName]: r.sheets } }
        : { ok: false, error: r.error };
    
  },

  "excel.find": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const conds = ins.conditions || ins.condition || ins.where || "";
      const varName = String(V("var", "found") || "found");
      const limit = Math.max(0, Number(V("limit", 0)) || 0);
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("find", wb, sheet, V("conditions", conds) || conds, { limit, maxRows: limit, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: r.count ? `${r.sheet} 命中 ${r.count} 行，首行 #${r.row}` : `${r.sheet} 无匹配`,
          vars: { [varName]: r.rows, [varName + "_row"]: r.row, [varName + "_count"]: r.count },
          count: r.count, row: r.row, first: r.first,
        }
        : { ok: false, error: r.error };
    
  },

  "excel.filterRows": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const conds = ins.conditions || ins.condition || ins.where || "";
      const varName = String(V("var", "rows") || "rows");
      const limit = Math.max(0, Number(V("limit", 0)) || 0);
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("filterRows", wb, sheet, V("conditions", conds) || conds, { limit, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet} 筛出 ${r.count} 行 → ${varName}`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count },
          count: r.count,
        }
        : { ok: false, error: r.error };
    
  },

  "excel.rowToVars": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const rowNum = Number(V("row", 0)) || 0;
      const prefix = String(V("prefix", "") || "");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("rowToVars", wb, sheet, rowNum, { prefix, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet} 第 ${r.row} 行 → ${r.count} 个变量`,
          vars: r.vars,
        }
        : { ok: false, error: r.error };
    
  },

  "excel.varsToRow": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      let values = ins.values != null ? ins.values : ins.row;
      if (typeof values === "string" && vars && _varsHas(vars, values)) values = _varsGet(vars, values);
      // 允许 values 省略 → 取 vars 中按 columns 指定的键
      const colSpec = V("columns", ins.columns || "") || "";
      if (values == null || values === "") {
        values = {};
      }
      const addr = String(V("addr", "") || V("cell", "") || "");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("varsToRow", wb, sheet, V("values", values) || values, { columns: colSpec, addr, headerRow });
      return r.ok
        ? { ok: true, detail: `${r.sheet} 第 ${r.row} 行 ← ${r.count} 列` }
        : { ok: false, error: r.error };
    
  },

  "excel.toCsv": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("addr", "") || "");
      const outPath = String(V("path", "") || "");
      const varName = String(V("var", "csv") || "csv");
      const r = await _excelCall("toCsv", wb, sheet, range, outPath);
      return r.ok
        ? {
          ok: true,
          detail: outPath ? `已导出 CSV → ${r.path}（${r.rows} 行）` : `${varName} = ${r.rows} 行 CSV`,
          vars: { [varName]: r.content },
          path: r.path || "", rows: r.rows,
        }
        : { ok: false, error: r.error };
    
  },

  "excel.fromCsv": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const src = V("source", ins.source != null ? ins.source : ins.text != null ? ins.text : ins.path) || "";
      const addr = String(V("addr", "") || V("cell", "A1") || "A1");
      const r = await _excelCall("fromCsv", wb, sheet, String(src), addr);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${addr} ← CSV ${r.rows}×${r.cols}` }
        : { ok: false, error: r.error };
    
  },

  "excel.style": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("addr", "") || V("cell", "A1") || "A1");
      const style = {
        bold: V("bold", false), italic: V("italic", false), underline: V("underline", false),
        size: V("size", ""), fontName: V("fontName", ""), color: V("color", ""),
        fill: V("fill", ""), hAlign: V("hAlign", ""), vAlign: V("vAlign", ""),
        wrap: V("wrap", false), border: V("border", false), numFmt: V("numFmt", ""),
        colWidth: V("colWidth", ""), freeze: V("freeze", ""),
      };
      const r = await _excelCall("style", wb, sheet, range, style);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${r.range} 已设样式${r.frozen ? `（冻结 ${r.frozen} 行）` : ""}` }
        : { ok: false, error: r.error };
    
  },

  "excel.merge": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("addr", "") || "");
      const center = String(V("center", "true")) !== "false" && V("center") !== false;
      const r = await _excelCall("merge", wb, sheet, range, center);
      return r.ok ? { ok: true, detail: `${r.sheet}!${r.range} 已合并` } : { ok: false, error: r.error };
    
  },

  "excel.unmerge": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("addr", "") || "");
      const r = await _excelCall("unmerge", wb, sheet, range);
      return r.ok ? { ok: true, detail: `${r.sheet}!${r.addr} 已取消合并` } : { ok: false, error: r.error };
    
  },

  "excel.dataValidation": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("cell", "") || V("addr", "A1") || "A1");
      const opts = {
        type: V("vtype", "list"), operator: V("operator", ""), formulae: V("formulae", ""),
        allowBlank: V("allowBlank", true),
        error: V("error", ""), errorTitle: V("errorTitle", ""), showErrorMessage: V("showErrorMessage", true),
        prompt: V("prompt", ""), promptTitle: V("promptTitle", ""), showInputMessage: V("showInputMessage", false),
      };
      const r = await _excelCall("dataValidation", wb, sheet, range, opts);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${r.range} 校验(${r.type})` }
        : { ok: false, error: r.error };
    
  },

  "excel.conditionalFormat": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("cell", "") || V("addr", "A1") || "A1");
      const opts = {
        type: V("ftype", "cellIs"), operator: V("operator", ""), value: V("value", ""),
        formulae: V("formulae", ""), text: V("text", ""), formula: V("formula", ""),
        rank: V("rank", 10), percent: V("percent", false), bottom: V("bottom", false),
        colors: V("colors", ""), color: V("color", ""), fill: V("fill", ""), bold: V("bold", false),
      };
      const r = await _excelCall("conditionalFormat", wb, sheet, range, opts);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${r.ref} 条件格式(${r.type})` }
        : { ok: false, error: r.error };
    
  },

  "excel.protect": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const password = String(V("password", "") || "");
      const opts = {
        selectLockedCells: V("selectLockedCells", true),
        selectUnlockedCells: V("selectUnlockedCells", true),
        formatCells: V("formatCells", false), formatColumns: V("formatColumns", false),
        formatRows: V("formatRows", false), insertRows: V("insertRows", false),
        insertColumns: V("insertColumns", false), deleteRows: V("deleteRows", false),
        deleteColumns: V("deleteColumns", false),
      };
      const r = await _excelCall("protect", wb, sheet, password, opts);
      return r.ok
        ? { ok: true, detail: `${r.sheet} 已保护${r.hasPassword ? "（含密码）" : ""}` }
        : { ok: false, error: r.error };
    
  },

  "excel.unprotect": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const r = await _excelCall("unprotect", wb, sheet);
      return r.ok ? { ok: true, detail: `${r.sheet} 已取消保护` } : { ok: false, error: r.error };
    
  },

  "excel.unlockRange": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("cell", "") || V("addr", "A1") || "A1");
      const r = await _excelCall("unlockRange", wb, sheet, range);
      return r.ok ? { ok: true, detail: `${r.sheet}!${r.range} 已解锁` } : { ok: false, error: r.error };
    
  },

  "excel.chart": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const appName = String(V("app", "") || V("var", "") || "xlapp");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("dataRange", "") || "A1:B4");
      const ctype = String(V("chartType", "") || V("type", "bar") || "bar");
      const title = String(V("title", "") || "");
      const anchor = String(V("anchor", "") || V("cell", "E2") || "E2");
      const r = await ExcelAppEngine.chart(appName, sheet, range, ctype, title, anchor);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${r.range} 插入${r.type}图表（锚定 ${r.anchor}）` }
        : { ok: false, error: r.error };
    
  },

  "excel.convert": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const src = String(V("src", "") || V("source", "") || "");
      const dst = String(V("dst", "") || V("target", "") || V("path", "") || "");
      const fmt = String(V("format", "") || "");
      const r = await ExcelAppEngine.convert(src, dst, fmt);
      return r.ok
        ? { ok: true, detail: `已转换 ${path.basename(src)} → ${path.basename(dst)}` }
        : { ok: false, error: r.error };
    
  },

  "excel.findReplace": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const find = String(V("find", "") || "");
      const replace = String(V("replace", "") || "");
      const opts = {
        regex: V("regex", false), matchCase: V("matchCase", false), wholeCell: V("wholeCell", false),
        range: String(V("range", "") || ""), limit: V("limit", 0),
      };
      const r = await _excelCall("findReplace", wb, sheet, find, replace, opts);
      return r.ok
        ? { ok: true, detail: `${r.sheet} 替换 ${r.count} 处`, count: r.count }
        : { ok: false, error: r.error };
    
  },

  "excel.sort": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || "");
      const byCol = String(V("by", "") || V("column", "") || "");
      const order = String(V("order", "asc") || "asc");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("sort", wb, sheet, range, byCol, order, { headerRow });
      return r.ok
        ? { ok: true, detail: `${r.sheet} 按 ${r.by} ${r.order} 排序 ${r.rows} 行` }
        : { ok: false, error: r.error };
    
  },

  "excel.dedupe": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || "");
      const byCols = String(V("by", "") || V("columns", "") || "");
      const keep = String(V("keep", "first") || "first");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("dedupe", wb, sheet, range, byCols, { keep, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet} 去重：保留 ${r.kept} 行，删除 ${r.removed} 行`,
          kept: r.kept, removed: r.removed,
        }
        : { ok: false, error: r.error };
    
  },

  "excel.aggregate": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const fn = String(V("fn", "sum") || "sum");
      const column = String(V("column", "") || V("col", "") || "B");
      const groupBy = String(V("groupBy", "") || "");
      const range = String(V("range", "") || "");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const varName = String(V("var", "result") || "result");
      const r = await _excelCall("aggregate", wb, sheet, { fn, column, groupBy, range, headerRow });
      if (!r.ok) return { ok: false, error: r.error };
      if (r.results) {
        // groupBy 结果
        const obj = {};
        for (const g of r.results) obj[g.key] = g.value;
        return {
          ok: true,
          detail: `${r.sheet} ${r.fn}(${r.column}) by ${r.groupBy} → ${r.count} 组`,
          vars: { [varName]: obj, [varName + "_groups"]: r.results },
          count: r.count,
        };
      }
      return {
        ok: true,
        detail: `${r.sheet} ${r.fn}(${r.column}) = ${r.result}`,
        vars: { [varName]: r.result },
        result: r.result,
      };
    
  },

  "excel.readRows": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || "");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const varName = String(V("var", "rows") || "rows");
      const r = await _excelCall("readRows", wb, sheet, { range, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet} → ${varName} = ${r.count} 行（列: ${r.headers.join(",")}）`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count },
          count: r.count,
          rows: r.rows,
        }
        : { ok: false, error: r.error };
    
  },

  "excel.fillTemplate": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const outPath = String(V("path", "") || "");
      const range = String(V("range", "") || "");
      // vars：整个变量表（resolveVars 展开占位）
      const r = await _excelCall("fillTemplate", wb, sheet, vars || {}, outPath, { range });
      return r.ok
        ? {
          ok: true,
          detail: r.path
            ? `${r.sheet} 填充 ${r.filled} 处 → ${r.path}`
            : `${r.sheet} 填充 ${r.filled} 处`,
          filled: r.filled, path: r.path,
        }
        : { ok: false, error: r.error };
    
  },

  "excel.killOffice": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      // 结束全部 Office/WPS 进程并清空 COM 会话（句柄随进程失效）
      const cleared = ExcelAppEngine.clearSessions().cleared || 0;
      const ps = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(wps|et|excel|wpscloudsvr|wpsprint|wpsoffice|ksolaunch)\\.exe$' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }";
      let killed = await runPsCount(ps);
      await sleep(800);
      // 二遍扫尾（守护/启动器可能拉起或延后退出）
      killed += await runPsCount(ps);
      return {
        ok: true,
        detail: `已清理 Office：进程 ${killed} 个，会话 ${cleared} 个`,
        killed, cleared,
      };
    
  },

  "excel.status": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const varName = String(V("var", "excelStatus") || "excelStatus");
      const books = ExcelEngine.list();
      const apps = ExcelAppEngine.listApps();
      return {
        ok: true,
        detail: `工作簿 ${books.length} 个 · 应用 ${apps.length} 个`,
        vars: {
          [varName + "_books"]: books,
          [varName + "_apps"]: apps,
          [varName + "_bookCount"]: books.length,
          [varName + "_appCount"]: apps.length,
        },
        bookCount: books.length,
        appCount: apps.length,
      };
    
  },

  "excel.insertRows": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const r = await _excelCall("insertRows", V("wb", ""), V("sheet", "Sheet1"), V("at", 1), V("count", 1));
      return r.ok ? { ok: true, detail: `${r.sheet} 第 ${r.at} 行起插入 ${r.count} 行` } : { ok: false, error: r.error };
    
  },

  "excel.deleteRows": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const r = await _excelCall("deleteRows", V("wb", ""), V("sheet", "Sheet1"), V("at", 1), V("count", 1));
      return r.ok ? { ok: true, detail: `${r.sheet} 第 ${r.at} 行起删除 ${r.count} 行` } : { ok: false, error: r.error };
    
  },

  "excel.insertCols": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const r = await _excelCall("insertCols", V("wb", ""), V("sheet", "Sheet1"), V("at", "A"), V("count", 1));
      return r.ok ? { ok: true, detail: `${r.sheet} 第 ${r.at} 列起插入 ${r.count} 列` } : { ok: false, error: r.error };
    
  },

  "excel.deleteCols": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const r = await _excelCall("deleteCols", V("wb", ""), V("sheet", "Sheet1"), V("at", "A"), V("count", 1));
      return r.ok ? { ok: true, detail: `${r.sheet} 第 ${r.at} 列起删除 ${r.count} 列` } : { ok: false, error: r.error };
    
  },

  "excel.copySheet": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const r = await _excelCall("copySheet", V("wb", ""), V("sheet", "Sheet1"), V("newName", "副本"));
      return r.ok ? { ok: true, detail: `${r.from} → ${r.to}（含样式）`, sheets: r.sheets } : { ok: false, error: r.error };
    
  },

  "excel.rowHeight": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const r = await _excelCall("rowHeight", V("wb", ""), V("sheet", "Sheet1"), V("range", "1"), V("height", 20));
      return r.ok ? { ok: true, detail: `${r.sheet} 行 ${r.rows} 高度 ${r.height}` } : { ok: false, error: r.error };
    
  },

  "excel.autoFilter": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const r = await _excelCall("autoFilter", V("wb", ""), V("sheet", "Sheet1"), V("range", ""));
      return r.ok
        ? { ok: true, detail: r.cleared ? `${r.sheet} 已清除筛选` : `${r.sheet} 筛选 ${r.from}:${r.to}` }
        : { ok: false, error: r.error };
    
  },

  "excel.readFormula": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const cell = String(V("cell", "A1") || "A1");
      const varName = String(V("var", "formula") || "formula");
      const r = await _excelCall("readFormula", V("wb", ""), V("sheet", "Sheet1"), cell);
      return r.ok
        ? {
          ok: true,
          detail: r.isFormula ? `${r.cell} = ${r.formula}` : `${r.cell} 非公式，值=${r.value}`,
          vars: { [varName]: r.formula || r.value, [varName + "_isFormula"]: r.isFormula, [varName + "_value"]: r.value },
        }
        : { ok: false, error: r.error };
    
  },

  "excel.calcNow": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const r = await ExcelAppEngine.calcNow(V("app", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    
  },

  "excel.toPdf": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const p = String(V("path", "") || "");
      const r = await ExcelAppEngine.toPdf(V("app", ""), p);
      return r.ok ? { ok: true, detail: `已导出 PDF：${r.path}`, path: r.path } : { ok: false, error: r.error };
    
  },

  "excel.addImage": async function (ins, ctx) {
    const { V, vars, bKey, fs, path, app, withRetry, sleep, resolveVars, resolveMessage, _wordComDoc, LlmEngine, WordAppEngine, PdfEngine } = ctx;

      const r = await _excelCall("addImage", V("wb", ""), V("sheet", "Sheet1"), V("path", ""), V("anchor", "B2"));
      return r.ok ? { ok: true, detail: `${r.sheet} ${r.anchor} 已插入图片` } : { ok: false, error: r.error };
    
  },

};
