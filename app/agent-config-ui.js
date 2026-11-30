/* ═══════════════════════════════════════════════════════
   管理平台配置 UI（Phase 7）
   - 配置 serverUrl / seatId / machineCode / heartbeatSec
   - 测试连接 / 登录 / 登出 / 查看在线状态
   - 状态栏「🔗」点击打开
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  let root = null;

  function close() {
    if (root) {
      root.innerHTML = "";
      root.style.display = "none";
    }
  }

  async function open() {
    const fc = global.flowcraft || window.flowcraft;
    if (!fc || !fc.agentGetConfig) {
      alert("当前环境不支持管理平台配置（需桌面版）");
      return;
    }
    if (!root) {
      root = document.createElement("div");
      root.id = "agent-config-root";
      document.body.appendChild(root);
    }

    let cfg = {};
    let state = {};
    let note = "";
    let noteType = "ok";

    try {
      const r = await fc.agentGetConfig();
      if (r && r.ok) cfg = r.config || {};
    } catch (_) {}
    try {
      const r = await fc.agentOnlineState();
      if (r && r.ok) state = r.state || {};
    } catch (_) {}

    function view() {
      const active = state && state.active;
      return `
        <div class="sw-mask"><div class="sw-panel" style="max-width:520px">
          <div class="sw-head">
            <div class="sw-title">🔗 管理平台配置 <span class="sw-sub">在线凭证 · 席位管理</span></div>
            <button class="sw-x" data-x="close">✕</button>
          </div>
          <div class="sw-body">
            <div class="sw-cf-sub">连接配置</div>
            <div class="sw-row"><div class="sw-label">服务地址</div>
              <input id="ac-url" value="${esc(cfg.serverUrl || "")}" placeholder="http://localhost:3800" /></div>
            <div class="sw-row"><div class="sw-label">席位 ID</div>
              <input id="ac-seat" type="number" value="${esc(cfg.seatId || "")}" placeholder="从管理端获取" /></div>
            <div class="sw-row"><div class="sw-label">机器码</div>
              <input id="ac-mc" value="${esc(cfg.machineCode || "")}" placeholder="CYM-XXXX-XXXX-XXXX-XXXX" /></div>
            <div class="sw-row"><div class="sw-label">心跳间隔(秒)</div>
              <input id="ac-hb" type="number" min="30" value="${esc(cfg.heartbeatSec || 60)}" /></div>
            <div class="sw-row"><div class="sw-label">自动登录</div>
              <select id="ac-auto">
                <option value="true" ${cfg.autoLogin !== false ? "selected" : ""}>是</option>
                <option value="false" ${cfg.autoLogin === false ? "selected" : ""}>否</option>
              </select></div>

            <div class="sw-cf-sub">当前状态</div>
            <div class="sw-row">
              <span style="color:${active ? "#3fb950" : "var(--text-3,#8b949e)"};font-weight:600">
                ${active ? "🔗 在线" : "🔗 未登录"}
              </span>
              <span class="sw-muted" style="margin-left:8px">
                ${active
                  ? `席位 ${esc(state.config && state.config.seatId || "?")} · 心跳 ${esc(String(state.lastHeartbeat || "").substring(11, 19) || "—")} · 到期 ${esc(String(state.expireAt || "").substring(0, 10) || "永久")}`
                  : "配置参数后点击「登录」"}
              </span>
            </div>

            ${note ? `<div class="sw-row"><span style="color:${noteType === "ok" ? "#3fb950" : "#d94f4f"};font-size:12px">${esc(note)}</span></div>` : ""}

            <div class="sw-row" style="margin-top:12px;gap:8px">
              <button class="btn sm" data-x="save">💾 保存配置</button>
              <button class="btn sm primary" data-x="login">${active ? "重新登录" : "🔗 登录"}</button>
              ${active ? `<button class="btn sm danger" data-x="logout">登出</button>` : ""}
              <span style="flex:1"></span>
              <button class="btn sm ghost" data-x="close">关闭</button>
            </div>
          </div>
        </div></div>`;
    }

    function collect() {
      return {
        serverUrl: (root.querySelector("#ac-url") || {}).value || "",
        seatId: Number((root.querySelector("#ac-seat") || {}).value) || 0,
        machineCode: ((root.querySelector("#ac-mc") || {}).value || "").trim(),
        heartbeatSec: Math.max(30, Number((root.querySelector("#ac-hb") || {}).value) || 60),
        autoLogin: (root.querySelector("#ac-auto") || {}).value !== "false",
      };
    }

    function render() {
      root.style.display = "block";
      root.innerHTML = view();
      root.querySelectorAll("[data-x]").forEach((el) => {
        el.onclick = async () => {
          const x = el.dataset.x;
          if (x === "close") return close();
          if (x === "save") {
            const cfgData = collect();
            const r = await fc.agentSaveConfig(cfgData);
            if (r && r.ok) {
              note = "配置已保存";
              noteType = "ok";
            } else {
              note = "保存失败：" + ((r && r.error) || "未知");
              noteType = "err";
            }
            render();
            return;
          }
          if (x === "login") {
            const cfgData = collect();
            await fc.agentSaveConfig(cfgData);
            note = "登录中…";
            noteType = "ok";
            render();
            const r = await fc.agentLogin({ seatId: cfgData.seatId, machineCode: cfgData.machineCode });
            if (r && r.ok) {
              note = "登录成功 · 在线凭证已签发";
              noteType = "ok";
            } else {
              note = "登录失败：" + ((r && r.error) || "未知");
              noteType = "err";
            }
            try { const s = await fc.agentOnlineState(); if (s && s.ok) state = s.state; } catch (_) {}
            render();
            return;
          }
          if (x === "logout") {
            const r = await fc.agentLogout();
            note = r && r.ok ? "已登出" : "登出失败";
            noteType = r && r.ok ? "ok" : "err";
            try { const s = await fc.agentOnlineState(); if (s && s.ok) state = s.state; } catch (_) {}
            render();
            return;
          }
        };
      });
    }

    render();
  }

  global.AgentConfigUI = { open, close };
})(window);
