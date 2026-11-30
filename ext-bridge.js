/* ═══════════════════════════════════════════════════════
   扩展桥（1.12.91 P1 / 1.12.101 多客户端路由）
   - 本地 WebSocket 服务（编辑器 9337 / 执行器 9336），浏览器扩展接入
   - 多客户端：Chrome/Edge/360/Firefox 扩展可同时在线——按标签归属转发，
     不再「最后连接者独占」（那会让请求打错浏览器）
   - 安全：有 Origin 的连接必须是 chrome-extension://（网页无法伪造）；
     无 Origin（Node 测试客户端）放行
   - 协议（JSON）：{id, t:"tabs"|"pick"|"eval"|"activate"|"close"|"ping", ...} → {id, ok, ...}
   ═══════════════════════════════════════════════════════ */
const { WebSocketServer } = require("ws");

const ExtBridge = {
  wss: null,
  port: 9337,
  clients: new Map(), // cid -> { ws, tabs }
  clientSeq: 0,
  pending: new Map(),
  seq: 0,
  heartbeat: null,

  connected() {
    for (const [, c] of this.clients) {
      if (c.ws && c.ws.readyState === 1) return true;
    }
    return false;
  },

  start(port) {
    if (this.wss) return true;
    const p = Number(port) || this.port;
    try {
      this.wss = new WebSocketServer({
        host: "127.0.0.1",
        port: p,
        // 1.12.206: reject at HTTP upgrade level (before WS handshake)
        verifyClient: (info) => {
          const origin = String((info && info.origin) || "");
          if (!origin) return true; // Node test client (no origin)
          return /^chrome-extension:\/\//i.test(origin);
        },
      });
      this.port = p;
    } catch (e) {
      this.wss = null;
      return false;
    }
    // 端口被占（如另一 CYAgent 进程）必须显式失败——静默死了扩展就永远连不上
    this.wss.on("error", (e) => {
      try { console.error("[ext-bridge] WS 监听失败 port=" + p + ": " + (e && e.message)); } catch (_) {}
      this.wss = null;
    });
    this.wss.on("connection", (ws, req) => {
      // 安全：浏览器页面的 WebSocket 必带 Origin（http/https）→ 拒；
      // 扩展的 Origin 是 chrome-extension:// → 收；Node 测试无 Origin → 收
      const origin = String((req.headers && req.headers.origin) || "");
      if (origin && !/^chrome-extension:\/\//i.test(origin)) {
        // 1.12.206: destroy socket immediately (ws.close is async — connection already accepted)
        try { ws._socket.destroy(); } catch (_) {}
        try { ws.terminate(); } catch (_) {}
        return;
      }
      const cid = ++this.clientSeq;
      this.clients.set(cid, { ws, tabs: [], stableId: "" });
      ws.on("message", (raw) => {
        let msg = null;
        try { msg = JSON.parse(String(raw)); } catch (_) { return; }
        // 稳定身份（1.12.105）：扩展自报持久 UUID——重连/重启后身份不变，会话归属不失效
        if (msg && msg.t === "hello" && msg.clientId) {
          const c = this.clients.get(cid);
          if (c) {
            c.stableId = String(msg.clientId);
            c.kind = String(msg.kind || ""); // 浏览器型号（edge/chrome/firefox）——前台认浏览器用
          }
          // 同稳定 ID 的幽灵连接去重（重连瞬间新旧并存）：只留当前这条
          for (const [oid, oc] of this.clients) {
            if (oid !== cid && oc.stableId === String(msg.clientId)) {
              this.clients.delete(oid);
              try { if (oc.ws) oc.ws.close(); } catch (_) {}
            }
          }
        }
        // 缓存该客户端的标签清单（供 tabId→client 路由）
        if (msg && Array.isArray(msg.tabs)) {
          const c = this.clients.get(cid);
          if (c) c.tabs = msg.tabs;
        }
        if (msg && msg.id != null && this.pending.has(msg.id)) {
          const e = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          e.resolve(msg);
        }
      });
      ws.on("close", () => {
        const c = this.clients.get(cid);
        if (c && c.ws === ws) this.clients.delete(cid);
      });
      ws.on("error", () => {});
    });
    // MV3 service worker 闲置约 30s 会被终止——心跳续命
    if (!this.heartbeat) {
      this.heartbeat = setInterval(() => {
        for (const [, c] of this.clients) {
          if (c.ws && c.ws.readyState === 1) {
            try { c.ws.send(JSON.stringify({ t: "ping" })); } catch (_) {}
          }
        }
      }, 20000);
    }
    return true;
  },

  stop() {
    for (const [, e] of this.pending) e.resolve({ ok: false, error: "扩展桥已断开" });
    this.pending.clear();
    for (const [, c] of this.clients) {
      try { if (c.ws) c.ws.close(); } catch (_) {}
    }
    this.clients.clear();
    try { if (this.wss) this.wss.close(); } catch (_) {}
    this.wss = null;
  },

  /** 在指定客户端连接上发请求 */
  requestOn(entry, msg, timeoutMs) {
    return new Promise((resolve) => {
      if (!entry || !entry.ws || entry.ws.readyState !== 1) {
        return resolve({ ok: false, error: "扩展未连接" });
      }
      const id = ++this.seq;
      const t = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, error: "扩展桥请求超时" });
      }, Math.max(1500, Number(timeoutMs) || 8000));
      this.pending.set(id, {
        resolve: (m) => { clearTimeout(t); resolve(m); },
      });
      try {
        entry.ws.send(JSON.stringify(Object.assign({ id }, msg)));
      } catch (e) {
        clearTimeout(t);
        this.pending.delete(id);
        resolve({ ok: false, error: String(e && e.message || e) });
      }
    });
  },

  /** 兼容旧调用：默认发给任一在线客户端 */
  request(msg, timeoutMs) {
    for (const [, c] of this.clients) {
      if (c.ws && c.ws.readyState === 1) return this.requestOn(c, msg, timeoutMs);
    }
    return Promise.resolve({ ok: false, error: "扩展未连接" });
  },

  /** 标签归属的客户端（tabId 在各客户端缓存里找；找不到退回任一在线） */
  clientForTab(tabId) {
    const want = String(tabId || "");
    // 精确匹配：找到拥有该标签的客户端
    for (const [, c] of this.clients) {
      if (c.ws && c.ws.readyState === 1 && (c.tabs || []).some((t) => String(t.tabId != null ? t.tabId : t.id) === want)) {
        return c;
      }
    }
    // 不回退到任意客户端
    return null;
  },

  /** 当前在线客户端身份列表（稳定 ID 优先，兼容旧扩展的连接 ID） */
  clientIds() {
    const out = [];
    for (const [cid, c] of this.clients) {
      if (c.ws && c.ws.readyState === 1) out.push(c.stableId || "conn-" + cid);
    }
    return out;
  },

  /** 已打开的窗口/标签清单（全部在线客户端合并；tabId 归一为 id 并带 clientId＝稳定身份） */
  async listTabs() {
    const entries = [];
    for (const [cid, c] of this.clients) {
      if (c.ws && c.ws.readyState === 1) entries.push([cid, c]);
    }
    if (!entries.length) return { ok: false, error: "扩展未连接", tabs: [] };
    const merged = [];
    await Promise.all(
      entries.map(async ([cid, c]) => {
        const r = await this.requestOn(c, { t: "tabs" }, 6000);
        if (r && r.ok && Array.isArray(r.tabs)) {
          c.tabs = r.tabs;
          const tag = c.stableId || "conn-" + cid; // 稳定身份（1.12.105）
          for (const t of r.tabs) {
            merged.push({
              id: String(t.tabId != null ? t.tabId : t.id != null ? t.id : ""),
              title: String(t.title || ""),
              url: String(t.url || ""),
              active: !!t.active,
              focused: !!t.focused,
              windowId: t.windowId,
              lastAccessed: Number(t.lastAccessed) || 0,
              clientId: tag,
              kind: c.kind || "",
            });
          }
        }
      })
    );
    return { ok: merged.length > 0, tabs: merged };
  },

  /** 在指定标签执行（clientId 可选；缺省按 tabId 归属路由） */
  evalTab(tabId, expression, timeoutMs, clientId) {
    let entry = null;
    if (clientId != null && this.clients.has(clientId)) entry = this.clients.get(clientId);
    if (!entry) entry = this.clientForTab(tabId);
    return this.requestOn(entry, { t: "eval", tabId: String(tabId || ""), expr: String(expression || ""), timeoutMs: timeoutMs || 8000 }, timeoutMs || 8000);
  },

  validateAllFrames(tabId, expression, timeoutMs, clientId) {
    let entry = null;
    if (clientId != null && this.clients.has(clientId)) entry = this.clients.get(clientId);
    if (!entry) entry = this.clientForTab(tabId);
    return this.requestOn(entry, { t: "validateAllFrames", tabId: String(tabId || ""), expression: String(expression || ""), timeoutMs: timeoutMs || 8000 }, timeoutMs || 8000);
  },

  /** 逐帧执行代码（跨域 iframe）：在每个 frame 中执行 expression，返回第一个非空结果 */
  framesEval(tabId, expression, timeoutMs, clientId) {
    let entry = null;
    if (clientId != null && this.clients.has(clientId)) entry = this.clients.get(clientId);
    if (!entry) entry = this.clientForTab(tabId);
    return this.requestOn(entry, { t: "framesEval", tabId: String(tabId || ""), expr: String(expression || ""), timeoutMs: timeoutMs || 8000 }, timeoutMs || 8000);
  },

  /** 在指定标签注入 DOM 拾取（script=WEB_PICK_SCRIPT；返回元素描述 JSON 或 {cancelled:true}） */
  pickTab(tabId, script, timeoutMs, clientId) {
    let entry = null;
    if (clientId != null && this.clients.has(clientId)) entry = this.clients.get(clientId);
    if (!entry) entry = this.clientForTab(tabId);
    return this.requestOn(entry, { t: "pick", tabId: String(tabId || ""), script: String(script || ""), timeoutMs: timeoutMs || 120000 }, timeoutMs || 120000);
  },

  /** 帧世界诊断（1.12.108）：该标签可操作帧数（含跨域） */
  debugFrames(tabId, clientId) {
    const entry = (clientId != null && this.clients.get(clientId)) || this.clientForTab(tabId);
    return this.requestOn(entry, { t: "debugFrames", tabId: String(tabId || "") }, 8000);
  },

  /** 真激活标签（switchTab） */
  activateTab(tabId, clientId) {
    const entry = (clientId != null && this.clients.get(clientId)) || this.clientForTab(tabId);
    return this.requestOn(entry, { t: "activate", tabId: String(tabId || "") }, 5000);
  },

  /** 关闭标签（closeTab） */
  closeTab(tabId, clientId) {
    const entry = (clientId != null && this.clients.get(clientId)) || this.clientForTab(tabId);
    return this.requestOn(entry, { t: "close", tabId: String(tabId || "") }, 5000);
  },

  /** 浏览器 UI 元素识别（扩展优先）：返回标签/地址栏/导航按钮 */
  async listBrowserUI(clientId) {
    const entries = [];
    if (clientId != null && this.clients.has(clientId)) {
      entries.push([clientId, this.clients.get(clientId)]);
    } else {
      for (const [cid, c] of this.clients) {
        if (c.ws && c.ws.readyState === 1) entries.push([cid, c]);
      }
    }
    if (!entries.length) return { ok: false, error: "扩展未连接", source: "extension" };
    // 取第一个响应成功的客户端
    for (const [cid, c] of entries) {
      const r = await this.requestOn(c, { t: "browserUI" }, 6000);
      if (r && r.ok) return r;
    }
    return { ok: false, error: "扩展 browserUI 请求失败", source: "extension" };
  },
};

module.exports = ExtBridge;
