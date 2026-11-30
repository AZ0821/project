/* ═══════════════════════════════════════════════
   命令注册表 — 解耦 main.js 的 500+ case 单体 switch
   每个命令模块导出 handlers 对象 { "cmd.id": handlerFn }
   handlerFn(ins, ctx) → result
   ctx = { V, vars, bKey, fs, path, app, ... }
   ═══════════════════════════════════════════════ */
"use strict";

const registry = new Map();

/** 注册一批命令 handler */
function register(handlers) {
  for (const [id, fn] of Object.entries(handlers)) {
    if (registry.has(id)) {
      console.warn("[CommandRegistry] 覆盖已有命令: " + id);
    }
    registry.set(id, fn);
  }
}

/** 查找命令 handler */
function get(commandId) {
  return registry.get(commandId) || null;
}

/** 列出所有已注册命令 */
function list() {
  return [...registry.keys()];
}

/** 统计 */
function stats() {
  return { registered: registry.size };
}

/* ── 错误边界包装器 ── */
/**
 * 包装 handler，统一错误处理：
 * - 不再静默吞错
 * - 返回 { ok: false, error } 格式
 * - 记录到 diag.txt 便于排查
 */
function wrapHandler(commandId, handler) {
  return async function (ins, ctx) {
    try {
      return await handler(ins, ctx);
    } catch (e) {
      const errMsg = (e && e.message) || String(e);
      try {
        const fs = require("fs");
        fs.appendFileSync("D:\\1234\\diag.txt",
          "CMD-ERROR: [" + commandId + "] " + errMsg + "\r\n");
      } catch (_) {}
      return { ok: false, error: "[" + commandId + "] " + errMsg };
    }
  };
}

/** 注册并自动包装错误边界 */
function registerSafe(handlers) {
  for (const [id, fn] of Object.entries(handlers)) {
    register({ [id]: wrapHandler(id, fn) });
  }
}

module.exports = { register, registerSafe, get, list, stats, wrapHandler };
