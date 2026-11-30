/* ═══════════════════════════════════════════════════════
   管理平台客户端（Phase 5 + Phase 24 WebSocket）：
   - 登录/心跳/登出/踢下线（HTTP API）
   - WebSocket 实时通道（/ws）：踢下线/通知推送
   - 本地配置存 userData/agent-server.json
   - 心跳定时器（默认 60 秒）+ WS 断线自动重连
   - 与 license-engine 协同（本机激活码 + 在线凭证双保险）
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");

let configPath = null;
let config = null;
let heartbeatTimer = null;
let ws = null;
let wsReconnectTimer = null;
let onlineState = { token: null, onlineId: null, expireAt: null, lastHeartbeat: null, serverUrl: "" };
let eventHandlers = {};

function init(userDataDir) {
  configPath = path.join(userDataDir || require("os").tmpdir(), "agent-server.json");
  try {
    config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (_) {
    config = { serverUrl: "", seatId: 0, machineCode: "", heartbeatSec: 60, autoLogin: true };
  }
  return config;
}

function getConfig() {
  return config || { serverUrl: "", seatId: 0, machineCode: "", heartbeatSec: 60, autoLogin: true };
}

function saveConfig(patch) {
  config = Object.assign(getConfig(), patch || {});
  try {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");
  } catch (_) {}
  return config;
}

/** HTTP 请求（Node 18+ fetch） */
async function api(method, path, body, token) {
  const base = String(getConfig().serverUrl || "").replace(/\/+$/, "");
  if (!base) return { ok: false, error: "管理平台地址未配置" };
  try {
    const opts = {
      method,
      headers: { "Content-Type": "application/json" },
    };
    if (token) opts.headers["Authorization"] = "Bearer " + token;
    if (body) opts.body = JSON.stringify(body);
    const r = await fetch(base + path, opts);
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { ok: r.ok, status: r.status, body: json || text };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/** 在线登录（签发 token + 启动心跳） */
async function login(opts) {
  const cfg = getConfig();
  const seatId = Number((opts && opts.seatId) || cfg.seatId);
  const machineCode = String((opts && opts.machineCode) || cfg.machineCode || "").trim();
  if (!seatId) return { ok: false, error: "请配置席位 ID" };
  if (!machineCode) return { ok: false, error: "请配置机器码" };
  const r = await api("POST", "/api/online/login", { seatId, machineCode });
  if (!r.ok || !r.body || !r.body.data) {
    return { ok: false, error: (r.body && r.body.message) || r.error || "登录失败" };
  }
  const d = r.body.data;
  onlineState = {
    token: d.token,
    onlineId: d.onlineId,
    expireAt: d.expireAt,
    lastHeartbeat: new Date().toISOString(),
    serverUrl: cfg.serverUrl,
  };
  startHeartbeat();
  connectWS();
  return { ok: true, onlineId: d.onlineId, expireAt: d.expireAt, product: d.product };
}

/** 心跳 */
async function heartbeat() {
  if (!onlineState.token) return { ok: false, error: "未登录" };
  const r = await api("POST", "/api/online/heartbeat", { token: onlineState.token });
  if (r.ok && r.body && r.body.data) {
    onlineState.lastHeartbeat = r.body.data.lastHeartbeat || new Date().toISOString();
    return { ok: true, lastHeartbeat: onlineState.lastHeartbeat };
  }
  // 心跳失败 → 尝试重新登录
  onlineState.token = null;
  return { ok: false, error: (r.body && r.body.message) || "心跳失败" };
}

/** 登出（自助下线） */
async function logout() {
  stopHeartbeat();
  disconnectWS();
  if (!onlineState.token) return { ok: true, loggedOut: false };
  const r = await api("POST", "/api/online/logout", { token: onlineState.token });
  onlineState.token = null;
  onlineState.onlineId = null;
  return { ok: true, loggedOut: !!(r.body && r.body.data && r.body.data.loggedOut) };
}

/** 启动心跳定时器 */
function startHeartbeat() {
  stopHeartbeat();
  const sec = Math.max(30, Number(getConfig().heartbeatSec) || 60);
  heartbeatTimer = setInterval(async () => {
    const r = await heartbeat();
    if (!r.ok) {
      // 心跳失败 → 自动重登
      const cfg = getConfig();
      if (cfg.autoLogin && cfg.seatId && cfg.machineCode) {
        await login();
      }
    }
  }, sec * 1000);
  return { ok: true, intervalSec: sec };
}

/** 停止心跳 */
function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

/** 注册事件回调（on('kick'/'notification'/'wsOpen'/'wsClose', fn)） */
function on(event, fn) {
  if (!eventHandlers[event]) eventHandlers[event] = [];
  eventHandlers[event].push(fn);
  return () => { eventHandlers[event] = (eventHandlers[event] || []).filter((h) => h !== fn); };
}

function _emit(event, data) {
  for (const fn of eventHandlers[event] || []) {
    try { fn(data); } catch (_) {}
  }
}

/** WebSocket 连接（Phase 24） */
function connectWS() {
  if (!onlineState.token) return;
  const base = String(getConfig().serverUrl || "").replace(/\/+$/, "");
  if (!base) return;

  // 已连接则跳过
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;

  const wsUrl = base.replace(/^http/, "ws") + "/ws?token=" + encodeURIComponent(onlineState.token);
  try {
    const WebSocket = require("ws");
    ws = new WebSocket(wsUrl);

    ws.on("open", () => {
      _emit("wsOpen", { connected: true });
      ws.send(JSON.stringify({ type: "subscribe", channels: ["system", "online", "notification", "alert"] }));
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "online.kick" && msg.payload?.onlineId === onlineState.onlineId) {
          // 被踢下线
          onlineState.token = null;
          stopHeartbeat();
          _emit("kick", msg.payload);
        } else if (msg.type === "notification.new") {
          _emit("notification", msg.payload);
        } else if (msg.type === "pong") {
          // keepalive 响应
        } else {
          _emit("wsMessage", msg);
        }
      } catch (_) {}
    });

    ws.on("close", () => {
      ws = null;
      _emit("wsClose", { connected: false });
      // 自动重连（3 秒后）
      if (onlineState.token && !wsReconnectTimer) {
        wsReconnectTimer = setTimeout(() => {
          wsReconnectTimer = null;
          connectWS();
        }, 3000);
      }
    });

    ws.on("error", () => {
      try { ws.close(); } catch (_) {}
    });
  } catch (_) {
    // ws 模块不可用时静默降级为纯 HTTP 轮询
    _emit("wsClose", { connected: false, reason: "ws-unavailable" });
  }
}

/** 断开 WebSocket */
function disconnectWS() {
  if (wsReconnectTimer) {
    clearTimeout(wsReconnectTimer);
    wsReconnectTimer = null;
  }
  if (ws) {
    try { ws.close(1000, "client logout"); } catch (_) {}
    ws = null;
  }
}

/** WebSocket 发送（如需主动推送） */
function wsSend(data) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(data));
    return true;
  }
  return false;
}

/** WS 心跳 keepalive（防代理超时断连） */
function startWSKeepalive() {
  return setInterval(() => {
    wsSend({ type: "ping" });
  }, 25000);
}

/** 获取在线状态 */
function getOnlineState() {
  return {
    ...onlineState,
    active: !!onlineState.token,
    heartbeatActive: !!heartbeatTimer,
    wsConnected: !!(ws && ws.readyState === 1),
    config: { serverUrl: getConfig().serverUrl, seatId: getConfig().seatId },
  };
}

/** 查询远程在线列表（管理端） */
async function listOnline() {
  return await api("GET", "/api/online/list", null, null);
}

module.exports = {
  init, getConfig, saveConfig,
  login, heartbeat, logout,
  startHeartbeat, stopHeartbeat,
  getOnlineState, listOnline, api,
  on, connectWS, disconnectWS, wsSend,
};
