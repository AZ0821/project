/* ═══════════════════════════════════════════════════════
   CDKey 管理器 · 渲染层（独立桌面程序）
   双页签完全分开：编辑器 CDKey（CR）/ 执行器 CDKey（EX）
   生成 · 列表 · 作废 · 导出 CSV · 机器码
   ═══════════════════════════════════════════════════════ */
(function () {
  "use strict";

  const api = window.licAdmin;
  if (!api) {
    document.getElementById("la-body").innerHTML = "<div class='la-err'>当前环境不支持（需桌面版）</div>";
    return;
  }

  const st = {
    tab: "CR",
    rows: [],
    machine: "",
    busy: false,
    note: "",
    noteType: "ok",
    onlineList: [],
    gen: { count: 5, permanent: false, expiry: "", bound: false, machineDisplay: "" },
  };

  /** 读取管理平台配置（从 userData/agent-server.json 或 localStorage） */
  async function getAgentConfig() {
    try {
      if (api.agentGetConfig) {
        const r = await api.agentGetConfig();
        if (r && r.ok && r.config) return r.config;
      }
    } catch (_) {}
    try {
      const raw = localStorage.getItem("agent-server-config");
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { serverUrl: "", token: "" };
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  async function refresh() {
    try {
      const r = await api.list({ product: st.tab });
      st.rows = (r && r.rows) || [];
    } catch (e) {}
    try {
      const m = await api.machine();
      if (m && m.ok) {
        st.machine = m.display || "";
        if (!st.gen.machineDisplay) st.gen.machineDisplay = st.machine;
      }
    } catch (e) {}
  }

  function statusTag(s) {
    const map = {
      unused: ["未使用", "la-status-unused"],
      activated: ["已激活", "la-status-act"],
      revoked: ["已作废", "la-status-revoked"],
    };
    const it = map[s] || [s || "-", ""];
    return `<span class="${it[1]}">${it[0]}</span>`;
  }

  function view() {
    const isCR = st.tab === "CR";
    return `
      <div class="la-section">
        <div class="la-section-title">生成 ${isCR ? "编辑器（CR-）" : "执行器（EX-）"} 激活码</div>
        <div class="la-row">
          <label class="la-label">数量
            <input class="la-input" type="number" min="1" max="200" value="${esc(st.gen.count)}" data-g="count" style="width:80px" />
          </label>
          <label class="la-label" style="flex-direction:row;align-items:center;gap:6px">
            <input type="checkbox" data-g="permanent" ${st.gen.permanent ? "checked" : ""}/> 永久有效
          </label>
          <label class="la-label">有效期至
            <input class="la-input" type="date" value="${esc(st.gen.expiry)}" data-g="expiry" ${st.gen.permanent ? "disabled" : ""} style="width:170px;font-size:13px;padding:8px 12px;cursor:pointer" />
          </label>
          <label class="la-label" style="flex-direction:row;align-items:center;gap:6px">
            <input type="checkbox" data-g="bound" ${st.gen.bound ? "checked" : ""}/> 预绑定机器码
          </label>
          <input class="la-input" data-g="machineDisplay" value="${esc(st.gen.machineDisplay)}" placeholder="CYM-XXXX-XXXX-XXXX-XXXX" ${st.gen.bound ? "" : "disabled"} style="width:210px" title="预绑定：该激活码只能在对应机器激活；留空＝激活时绑定" />
          <button class="la-btn primary" data-x="gen" ${st.busy ? "disabled" : ""}>＋ 生成</button>
        </div>
        <div class="la-note">前缀规则：编辑器固定 CR- · 执行器固定 EX-（两产品互不通用）；字符集去 0/O/1/I 防误读</div>
        ${st.note ? `<div class="${st.noteType === "ok" ? "la-ok" : "la-err"}">${esc(st.note)}</div>` : ""}
      </div>
      <div class="la-section">
        <div class="la-section-title">🔗 在线凭证管理（Phase 9）</div>
        <div class="la-row" style="margin-bottom:6px">
          <button class="la-btn" data-x="refreshOnline">🔄 刷新</button>
          <button class="la-btn" data-x="kickAll">踢全部下线</button>
          <span class="la-note" style="margin-left:auto;margin-top:0">在线 ${st.onlineList ? st.onlineList.filter(function(x){return x.status===1}).length : 0} / 总 ${st.onlineList ? st.onlineList.length : 0}</span>
        </div>
        ${st.onlineList && st.onlineList.length ? `
        <div class="la-table-wrap">
          <table class="la-table">
            <thead><tr><th>ID</th><th>席位</th><th>机器码</th><th>状态</th><th>心跳</th><th></th></tr></thead>
            <tbody>
              ${st.onlineList.slice(0, 20).map(function(o) { return `
                <tr>
                  <td class="la-mono">${esc(o.id)}</td>
                  <td>${esc(o.seatId)}</td>
                  <td class="la-mono">${esc(String(o.machineCode || "").substring(0, 20))}</td>
                  <td>${o.status === 1 ? '<span style="color:#3fb950">在线</span>' : '<span style="color:#8b949e">离线</span>'}</td>
                  <td class="la-note" style="margin:0">${esc(String(o.lastHeartbeat || "").substring(11, 19) || "—")}</td>
                  <td>${o.status === 1 ? `<button class="la-btn danger" data-x="kickOne" data-id="${esc(o.id)}" style="padding:3px 10px;font-size:11px">踢下线</button>` : ""}</td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>` : `<div class="la-note">暂无在线凭证（需先配置管理平台连接）</div>`}
      <div class="la-section">
        <div class="la-row" style="margin-bottom:6px">
          <button class="la-btn" data-x="export">📄 导出 CSV</button>
          <button class="la-btn" data-x="copy">📋 复制本页 key</button>
          <button class="la-btn" data-x="openDir">📂 打开注册目录</button>
          <span class="la-note" style="margin-left:auto;margin-top:0">${isCR ? "编辑器" : "执行器"}已签发 ${st.rows.length} 枚</span>
        </div>
        <div class="la-table-wrap">
          ${st.rows.length === 0 ? `<div class="la-note">暂无签发记录</div>` : `
          <table class="la-table">
            <thead><tr><th style="width:230px">激活码</th><th>有效期</th><th>绑定</th><th>状态</th><th>创建</th><th></th></tr></thead>
            <tbody>
              ${st.rows.slice().reverse().map((r) => `
                <tr>
                  <td class="la-mono">${esc(r.key)}</td>
                  <td>${esc(r.expiry || "永久")}</td>
                  <td>${esc(r.machine || "激活时绑定")}</td>
                  <td>${statusTag(r.status)}</td>
                  <td class="la-note" style="margin:0">${esc(String(r.createdAt || "").slice(0, 10))}</td>
                  <td>${r.status === "revoked" ? "" : `<button class="la-btn danger" data-x="revoke" data-key="${esc(r.key)}" style="padding:3px 10px;font-size:11px">作废</button>`}</td>
                </tr>`).join("")}
            </tbody>
          </table>`}
        </div>
      </div>`;
  }

  function render() {
    const body = document.getElementById("la-body");
    body.innerHTML = view();
    document.getElementById("la-machine").textContent = "机器码：" + (st.machine || "读取中…");
    document.getElementById("la-count").textContent = `${st.tab === "CR" ? "编辑器" : "执行器"}已签发 ${st.rows.length} 枚`;

    body.querySelectorAll("[data-x]").forEach((el) => {
      el.onclick = async () => {
        const x = el.dataset.x;
        if (x === "gen") {
          const g = st.gen;
          if (!g.permanent && !g.expiry) {
            st.note = "请填写有效期或勾选「永久有效」";
            st.noteType = "err";
            render();
            return;
          }
          st.busy = true;
          st.note = "";
          render();
          try {
            const r = await api.gen({
              product: st.tab,
              count: Number(g.count) || 1,
              expiry: g.permanent ? null : g.expiry,
              bound: !!g.bound,
              machineDisplay: g.bound ? (g.machineDisplay || "") : "",
            });
            if (r && r.ok) {
              st.note = `已生成 ${r.rows.length} 枚 ${st.tab} 激活码`;
              st.noteType = "ok";
            } else {
              st.note = (r && r.error) || "生成失败";
              st.noteType = "err";
            }
          } catch (e) {
            st.note = e.message || String(e);
            st.noteType = "err";
          }
          st.busy = false;
          await refresh();
          render();
        } else if (x === "export") {
          try {
            const r = await api.exportCsv({ product: st.tab });
            if (r && r.ok) {
              st.note = `已导出 ${r.count} 条 → ${r.path || ""}`;
              st.noteType = "ok";
            } else {
              st.note = (r && r.error) || "导出失败";
              st.noteType = "err";
            }
          } catch (e) {
            st.note = e.message || String(e);
            st.noteType = "err";
          }
          render();
        } else if (x === "copy") {
          const keys = st.rows.map((r) => r.key).join("\n");
          if (keys && navigator.clipboard) {
            await navigator.clipboard.writeText(keys);
            st.note = `已复制 ${st.rows.length} 枚激活码到剪贴板`;
            st.noteType = "ok";
            render();
          }
        } else if (x === "openDir") {
          await api.openRegDir();
        } else if (x === "revoke") {
          const key = el.dataset.key;
          try {
            const r = await api.revoke({ product: st.tab, key });
            if (r && r.ok) {
              st.note = "已作废";
              st.noteType = "ok";
            } else {
              st.note = (r && r.error) || "作废失败";
              st.noteType = "err";
            }
          } catch (e) {
            st.note = e.message || String(e);
            st.noteType = "err";
          }
          await refresh();
          render();
        } else if (x === "refreshOnline") {
          try {
            const cfg = await getAgentConfig();
            if (!cfg || !cfg.serverUrl) { st.note = "请先在编辑器/执行器配置管理平台地址"; st.noteType = "err"; render(); return; }
            const r = await fetch(cfg.serverUrl.replace(/\/+$/, "") + "/api/online/list", {
              headers: { "Authorization": "Bearer " + (cfg.token || "") },
            });
            const j = await r.json();
            st.onlineList = (j && j.data && j.data.items) || [];
            st.note = `已刷新：${st.onlineList.filter(function(x){return x.status===1}).length} 在线`;
            st.noteType = "ok";
          } catch (e) {
            st.note = "刷新失败：" + (e.message || e);
            st.noteType = "err";
          }
          render();
        } else if (x === "kickOne") {
          const id = el.dataset.id;
          if (!confirm("踢下线该凭证？")) return;
          try {
            const cfg = await getAgentConfig();
            const r = await fetch(cfg.serverUrl.replace(/\/+$/, "") + "/api/online/kick/" + id, {
              method: "POST",
              headers: { "Authorization": "Bearer " + (cfg.token || "") },
            });
            const j = await r.json();
            st.note = j && j.code === 0 ? "已踢下线" : "踢下线失败";
            st.noteType = j && j.code === 0 ? "ok" : "err";
          } catch (e) {
            st.note = e.message || String(e);
            st.noteType = "err";
          }
          try {
            const cfg = await getAgentConfig();
            const r2 = await fetch(cfg.serverUrl.replace(/\/+$/, "") + "/api/online/list", {
              headers: { "Authorization": "Bearer " + (cfg.token || "") },
            });
            const j2 = await r2.json();
            st.onlineList = (j2 && j2.data && j2.data.items) || [];
          } catch (_) {}
          render();
        } else if (x === "kickAll") {
          if (!confirm("踢全部在线凭证下线？")) return;
          try {
            const cfg = await getAgentConfig();
            let kicked = 0;
            for (const o of (st.onlineList || []).filter(function(x){return x.status===1})) {
              const r = await fetch(cfg.serverUrl.replace(/\/+$/, "") + "/api/online/kick/" + o.id, {
                method: "POST",
                headers: { "Authorization": "Bearer " + (cfg.token || "") },
              });
              const j = await r.json();
              if (j && j.code === 0) kicked++;
            }
            st.note = `已踢 ${kicked} 条在线凭证`;
            st.noteType = "ok";
          } catch (e) {
            st.note = e.message || String(e);
            st.noteType = "err";
          }
          try {
            const cfg = await getAgentConfig();
            const r2 = await fetch(cfg.serverUrl.replace(/\/+$/, "") + "/api/online/list", {
              headers: { "Authorization": "Bearer " + (cfg.token || "") },
            });
            const j2 = await r2.json();
            st.onlineList = (j2 && j2.data && j2.data.items) || [];
          } catch (_) {}
          render();
        }
      };
    });

    body.querySelectorAll("[data-g]").forEach((el) => {
      el.onchange = () => {
        const g = el.dataset.g;
        if (g === "count") st.gen.count = Number(el.value) || 1;
        else if (g === "permanent") {
          st.gen.permanent = el.checked;
          render();
        } else if (g === "expiry") st.gen.expiry = el.value;
        else if (g === "bound") {
          st.gen.bound = el.checked;
          render();
        } else if (g === "machineDisplay") st.gen.machineDisplay = el.value;
      };
    });
  }

  // 页签切换
  document.querySelectorAll(".la-tab").forEach((tab) => {
    tab.onclick = () => {
      document.querySelectorAll(".la-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      st.tab = tab.dataset.tab === "EX" ? "EX" : "CR";
      st.note = "";
      refresh().then(render);
    };
  });

  // 初始加载
  refresh().then(render);
})();
