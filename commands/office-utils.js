"use strict";
const ExcelEngine = require("../excel-engine.js").ExcelEngine || require("../excel-engine.js");
const ExcelAppEngine = require("../excel-app-engine.js").ExcelAppEngine || require("../excel-app-engine.js");

async function _excelCall(method, wb, ...args) {
  try {
    const _app = _excelComApp(wb);
    const appMethod = method + "App";
    if (_app && typeof ExcelAppEngine[appMethod] === "function") {
      return await ExcelAppEngine[appMethod](_app, ...args);
    }
    return await ExcelEngine[method](wb, ...args);
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) || "Excel 操作失败" };
  }
}

function _excelComApp(wb) {
  const _app = String(wb || "") + "_app";
  return (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(_app)) ? _app : null;
}
/* ── Word COM 路由辅助 ── */

/* ── Excel 统一调用：自动路由 COM/文件引擎 ── */

module.exports = { _excelCall, _excelComApp };
