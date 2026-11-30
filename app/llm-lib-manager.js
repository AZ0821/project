/* 大模型库管理器 v2.0 — 多选/编辑/预置/去重 */
"use strict";
const LlmLibManager = {
  selected: new Set(),

  open() {
    const old = document.getElementById("llm-lib-modal");
    if (old) old.remove();
    const modal = document.createElement("div");
    modal.id = "llm-lib-modal";
    modal.className = "modal";
    modal.innerHTML = `
      <div class="modal-box" style="width:640px;max-height:85vh;display:flex;flex-direction:column">
        <div class="modal-title" style="display:flex;align-items:center;gap:8px">
          🧠 大模型库
          <span style="flex:1"></span>
          <button class="btn sm" id="lib-close">✕</button>
        </div>
        <div class="modal-body" style="flex:1;overflow-y:auto">
          <div style="display:flex;gap:5px;margin-bottom:8px;flex-wrap:wrap">
            <input id="lib-search" placeholder="搜索名称/URL/标签…" style="flex:1;min-width:150px;padding:5px 8px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:12px" />
            <button class="btn sm" id="lib-add">+ 新入库</button>
            <button class="btn sm" id="lib-export">📤 导出</button>
            <button class="btn sm" id="lib-import">📥 导入</button>
            <button class="btn sm danger" id="lib-batch-del">🗑 批量删除</button>
          </div>
          <div id="lib-list"></div>
          <div style="border-top:1px solid var(--border);margin-top:10px;padding-top:8px">
            <div style="font-size:11px;font-weight:700;color:var(--text-muted);margin-bottom:6px">快捷预置</div>
            <div style="display:flex;flex-wrap:wrap;gap:4px">
              <button class="btn sm" onclick="LlmLibManager.preset('deepseek')">+ DeepSeek</button>
              <button class="btn sm" onclick="LlmLibManager.preset('openai')">+ OpenAI</button>
              <button class="btn sm" onclick="LlmLibManager.preset('qwen')">+ 通义千问</button>
              <button class="btn sm" onclick="LlmLibManager.preset('kimi')">+ Kimi</button>
              <button class="btn sm" onclick="LlmLibManager.preset('glm')">+ 智谱 GLM</button>
              <button class="btn sm" onclick="LlmLibManager.preset('mimo')">+ 小米 MiMo</button>
              <button class="btn sm" onclick="LlmLibManager.preset('ollama')">+ Ollama</button>
            </div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    this.selected.clear();
    this.renderList();
    document.getElementById("lib-close").onclick = () => modal.remove();
    document.getElementById("lib-search").oninput = () => this.renderList();
    document.getElementById("lib-add").onclick = () => this.showForm();
    document.getElementById("lib-export").onclick = () => window.flowcraft?.llmLibExport?.().then((r) => { if (r?.ok) alert("已导出"); });
    document.getElementById("lib-import").onclick = () => window.flowcraft?.llmLibImport?.().then((r) => { if (r?.ok) { this.renderList(); alert("已导入"); } });
    document.getElementById("lib-batch-del").onclick = () => this.batchDelete();
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });
  },

  async renderList() {
    const listEl = document.getElementById("lib-list");
    if (!listEl) return;
    const r = await window.flowcraft?.llmLibList?.();
    let items = (r && r.ok && r.items) || [];
    const q = (document.getElementById("lib-search")?.value || "").toLowerCase();
    if (q) items = items.filter((x) => ((x.name||"")+(x.baseURL||"")+(x.model||"")+((x.tags||[]).join(" "))).toLowerCase().includes(q));

    if (!items.length) {
      listEl.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted)">暂无模型配置</div>';
      return;
    }
    let html = "";
    for (const item of items) {
      const checked = this.selected.has(item.name + "|" + (item.auth?.apiKey || "")) ? "checked" : "";
      const keyShort = item.auth?.apiKey ? String(item.auth.apiKey).substring(0, 12) + "…" : "无";
      html += `<div style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;margin-bottom:4px;background:var(--bg)">
        <input type="checkbox" class="lib-cb" data-key="${item.name}|${item.auth?.apiKey || ""}" ${checked} style="width:15px;height:15px;cursor:pointer" />
        <div style="flex:1;min-width:0">
          <div style="font-size:12px;font-weight:600">${item.name || "?"} <span class="muted" style="font-size:10px">${item.model || ""}</span></div>
          <div style="font-size:10px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${item.baseURL || ""}  KEY:${keyShort}</div>
          <div style="font-size:9px;color:var(--text-dim);margin-top:2px">${(item.tags||[]).map((t) => `<span style="background:rgba(255,255,255,0.05);padding:1px 4px;border-radius:3px;margin-right:3px">${t}</span>`).join("")} 使用${item.useCount||0}次</div>
        </div>
        <button class="btn sm" onclick="LlmLibManager.showForm('${(item.name||"").replace(/'/g,"\\'")}','${(item.auth?.apiKey||"").replace(/'/g,"\\'")}')">✏</button>
        <button class="btn sm" onclick="LlmLibManager.useInConfig('${(item.name||"").replace(/'/g,"\\'")}','${(item.auth?.apiKey||"").replace(/'/g,"\\'")}')">📋</button>
        <button class="btn sm" onclick="LlmLibManager.remove('${(item.name||"").replace(/'/g,"\\'")}','${(item.auth?.apiKey||"").replace(/'/g,"\\'")}')">🗑</button>
      </div>`;
    }
    listEl.innerHTML = html;
    listEl.querySelectorAll(".lib-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) this.selected.add(cb.dataset.key);
        else this.selected.delete(cb.dataset.key);
      });
    });
  },

  showForm(editName, editKey) {
    const modal = document.getElementById("llm-lib-modal");
    if (!modal) return;
    // 移除旧表单
    const oldForm = document.getElementById("lib-form");
    if (oldForm) oldForm.remove();

    let item = { name: "", baseURL: "", model: "", auth: { apiKey: "" }, tags: [] };
    if (editName) {
      // 加载已有配置
      window.flowcraft?.llmLibList?.().then((r) => {
        const found = ((r && r.items) || []).find((x) => x.name === editName && (x.auth?.apiKey || "") === (editKey || ""));
        if (found) {
          item = found;
          fillForm();
        }
      });
    }

    const formEl = document.createElement("div");
    formEl.id = "lib-form";
    formEl.style.cssText = "border:1px solid var(--border);border-radius:6px;padding:12px;margin-bottom:8px;background:var(--bg-panel)";
    formEl.innerHTML = `
      <div style="font-size:12px;font-weight:700;margin-bottom:8px">${editName ? "编辑配置" : "新入库配置"}</div>
      <div style="display:flex;gap:6px;margin-bottom:4px"><span style="width:55px;font-size:11px">名称</span><input id="libf-name" style="flex:1;padding:4px 6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:11px" /></div>
      <div style="display:flex;gap:6px;margin-bottom:4px"><span style="width:55px;font-size:11px">BaseURL</span><input id="libf-url" style="flex:1;padding:4px 6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:11px" /></div>
      <div style="display:flex;gap:6px;margin-bottom:4px"><span style="width:55px;font-size:11px">模型</span><input id="libf-model" style="flex:1;padding:4px 6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:11px" /></div>
      <div style="display:flex;gap:6px;margin-bottom:4px"><span style="width:55px;font-size:11px">API Key</span><input id="libf-key" type="password" style="flex:1;padding:4px 6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:11px" /></div>
      <div style="display:flex;gap:6px;margin-bottom:8px"><span style="width:55px;font-size:11px">标签</span><input id="libf-tags" placeholder="逗号分隔" style="flex:1;padding:4px 6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:11px" /></div>
      <button class="btn sm" id="libf-test" style="margin-right:auto">🔌 测试连接</button>
          <button class="btn sm primary" id="libf-save">${editName ? "保存修改" : "保存入库"}</button>`;
    const listEl = document.getElementById("lib-list");
    listEl.parentNode.insertBefore(formEl, listEl);

    function fillForm() {
      document.getElementById("libf-name").value = item.name || "";
      document.getElementById("libf-url").value = item.baseURL || "";
      document.getElementById("libf-model").value = item.model || "";
      document.getElementById("libf-key").value = item.auth?.apiKey || "";
      document.getElementById("libf-tags").value = (item.tags || []).join(",");
    }
    fillForm();

    document.getElementById("libf-save").onclick = async () => {
      const config = {
        name: document.getElementById("libf-name").value.trim(),
        baseURL: document.getElementById("libf-url").value.trim(),
        model: document.getElementById("libf-model").value.trim(),
        auth: { type: "bearer", apiKey: document.getElementById("libf-key").value.trim() },
        tags: document.getElementById("libf-tags").value.split(",").map((x) => x.trim()).filter(Boolean),
      };
      if (!config.name) { alert("请输入名称"); return; }
      const r = await window.flowcraft?.llmLibAdd?.(config);
      if (r?.ok) {
        formEl.remove();
        this.renderList();
        alert(editName ? "已修改" : "已入库");
      } else {
        alert("失败: " + (r?.error || ""));
      }
    };
    document.getElementById("libf-test").onclick = async () => {
      const btn = document.getElementById("libf-test");
      btn.textContent = "测试中…";
      btn.disabled = true;
      try {
        const config = {
          name: document.getElementById("libf-name").value.trim(),
          baseURL: document.getElementById("libf-url").value.trim(),
          model: document.getElementById("libf-model").value.trim(),
          auth: { type: "bearer", apiKey: document.getElementById("libf-key").value.trim() },
        };
        const r = await window.flowcraft?.llmLibTest?.(config);
        if (r?.ok) alert("✅ " + (r.detail || "连接成功"));
        else alert("❌ 连接失败: " + (r?.error || "未知错误"));
      } catch (e) {
        alert("❌ 测试异常: " + e.message);
      }
      btn.textContent = "🔌 测试连接";
      btn.disabled = false;
    };
  },

  preset(type) {
    const presets = {
      deepseek: { name: "DeepSeek", baseURL: "https://api.deepseek.com/v1", model: "deepseek-chat", tags: ["通用"] },
      openai: { name: "OpenAI", baseURL: "https://api.openai.com/v1", model: "gpt-4o-mini", tags: ["通用"] },
      qwen: { name: "通义千问", baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus", tags: ["通用"] },
      kimi: { name: "Kimi", baseURL: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k", tags: ["通用"] },
      glm: { name: "智谱 GLM", baseURL: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash", tags: ["通用"] },
      mimo: { name: "小米 MiMo", baseURL: "https://api.xiaomimimo.com/v1", model: "mimo-v2.6-pro", tags: ["通用", "推理"] },
      ollama: { name: "Ollama", baseURL: "http://localhost:11434/v1", model: "qwen2.5:7b", tags: ["本地"] },
    };
    const p = presets[type];
    if (!p) return;
    this.showForm();
    setTimeout(() => {
      document.getElementById("libf-name").value = p.name;
      document.getElementById("libf-url").value = p.baseURL;
      document.getElementById("libf-model").value = p.model;
      document.getElementById("libf-tags").value = p.tags.join(",");
      document.getElementById("libf-key").focus();
    }, 50);
  },

  async remove(name, key) {
    if (!confirm("从库中删除该配置？\n不影响已使用该配置的组件。")) return;
    await window.flowcraft?.llmLibRemove?.(name);
    this.renderList();
  },

  async batchDelete() {
    if (!this.selected.size) { alert("请先勾选要删除的配置"); return; }
    if (!confirm("批量删除 " + this.selected.size + " 个配置？\n不影响已使用这些配置的组件。")) return;
    for (const key of this.selected) {
      const name = key.split("|")[0];
      await window.flowcraft?.llmLibRemove?.(name);
    }
    this.selected.clear();
    this.renderList();
    alert("已批量删除");
  },

  async useInConfig(name, key) {
    const r = await window.flowcraft?.llmLibList?.();
    const item = ((r && r.items) || []).find((x) => x.name === name && (x.auth?.apiKey || "") === (key || ""));
    if (!item) { alert("未找到"); return; }
    await window.flowcraft?.llmApiSave?.({
      name: item.name,
      kind: item.kind || "openai-compatible",
      baseURL: item.baseURL,
      model: item.model,
      visionModel: item.visionModel || "",
      auth: item.auth || {},
    });
    item.useCount = (item.useCount || 0) + 1;
    item.lastUsed = new Date().toISOString();
    await window.flowcraft?.llmLibAdd?.(item);
    alert("已选择: " + item.name);
    document.getElementById("llm-lib-modal")?.remove();
    if (typeof renderPropPanel === "function") renderPropPanel();
  },
};
window.LlmLibManager = LlmLibManager;
