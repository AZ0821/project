/* ═══ 浏览器域状态容器（阶段2：状态隔离）═══
   封装 browserSessions / lastBrowserKey / pickSession / pickOverlay
   通过 ctx.browserState 传引用给命令模块，修改互相可见
   ═══════════════════════════════════════════════ */
"use strict";

class BrowserState {
  constructor() {
    this.sessions = new Map();   // 原 browserSessions
    this.lastKey = "";           // 原 lastBrowserKey
    this.pickSession = null;     // 原 pickSession
    this.pickOverlay = null;     // 原 pickOverlay
  }
  getSession(key) { return this.sessions.get(String(key)); }
  setSession(key, val) { this.sessions.set(String(key), val); }
  deleteSession(key) { this.sessions.delete(String(key)); }
  hasSession(key) { return this.sessions.has(String(key)); }
  get sessionCount() { return this.sessions.size; }
}

module.exports = { BrowserState };
