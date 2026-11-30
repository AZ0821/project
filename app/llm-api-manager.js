/* ═══════════════════════════════════════════════════════
   模型接口配置管理（大模型 Profile）
   列表 / 新建 / 编辑（openai-compatible + custom JSONPath）/ 试测
   配置存 Documents/CYAgent大模型/profiles.json
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  function notify(msg, type) {
    if (typeof global.toast === "function") global.toast(msg, type || "warn");
    else console.warn("[llm-api-manager]", msg);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const KINDS = [
    ["openai-compatible", "OpenAI 兼容（OpenAI/DeepSeek/通义/Kimi/Ollama）"],
    ["custom", "自定义接口（JSONPath 映射）"],
  ];
  const AUTH_TYPES = [
    ["bearer", "Bearer Token（推荐）"],
    ["header", "请求头（Header）"],
    ["query", "URL 参数（Query）"],
    ["none", "无鉴权"],
  ];
  const METHODS = ["POST", "GET"];

  function open(opts) {
    const fc = global.flowcraft;
    if (!fc || !fc.llmApiList) {
      alert("当前环境不支持模型接口配置（需桌面版）");
      return;
    }
    const onChange = opts && opts.onChange;
    let root = document.getElementById("llm-api-manager-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "llm-api-manager-root";
      document.body.appendChild(root);
    }

    const st = {
      view: "list",
      items: [],
      edit: null,
      testOut: null,
    };

    function close() {
      root.innerHTML = "";
      root.style.display = "none";
      if (onChange) onChange();
    }

    async function load() {
      const r = await fc.llmApiList();
      st.items = (r && r.ok && r.items) || [];
    }

    function shell(inner) {
      root.style.display = "block";
      root.innerHTML = `
        <div class="sw-mask"><div class="sw-panel ext-panel ocr-panel">
          <div class="sw-head">
            <div class="sw-title">⚙ 模型接口配置 <span class="sw-sub">OpenAI 兼容 / 自定义 JSONPath</span></div>
            <button type="button" class="sw-x" data-x="close">✕</button>
          </div>
          <div class="sw-body ext-body">${inner}</div>
        </div></div>`;
    }

    function viewList() {
      return `
        <div class="sw-row">
          <button class="btn primary" data-x="new">＋ 新建模型接口</button>
          <span class="sw-muted" style="margin-left:8px">配置存于 Documents/CYAgent大模型/</span>
        </div>
        ${st.items.length === 0 ? `<div class="sw-muted">暂无配置</div>` : `
        <table class="sw-table">
          <thead><tr><th>名称</th><th>类型</th><th>BaseURL</th><th>模型</th><th>视觉模型</th><th>凭据</th><th></th></tr></thead>
          <tbody>
            ${st.items.map((p, i) => `
              <tr>
                <td>${esc(p.name)}</td>
                <td>${p.kind === "custom" ? "自定义" : "OpenAI 兼容"}</td>
                <td class="sw-muted">${esc(p.baseURL || "—")}</td>
                <td>${esc(p.model || "—")}</td>
                <td>${esc(p.visionModel || "—")}</td>
                <td>${p.hasKey ? "✓" : `<span class="sw-warn">未填</span>`}</td>
                <td>
                  <button class="btn sm" data-x="edit" data-i="${i}">编辑</button>
                  <button class="btn sm ghost" data-x="test" data-i="${i}">试测</button>
                  <button class="btn sm ghost" data-x="del" data-i="${i}">删除</button>
                </td>
              </tr>`).join("")}
          </tbody>
        </table>`}
        ${st.testOut ? `<div class="${st.testOut.ok ? "sw-ok" : "sw-warn"}" style="margin-top:10px">${st.testOut.ok ? "✓" : "✗"} ${esc(st.testOut.detail || st.testOut.error || "")}${st.testOut.sample ? " · " + esc(String(st.testOut.sample)) : ""}</div>` : ""}`;
    }

    function viewEdit() {
      const e = st.edit;
      const auth = e.auth || { type: "bearer" };
      const c = e.custom || {};
      const isCustom = e.kind === "custom";
      return `
        <div class="ext-grid3">
          <div class="sw-row"><div class="sw-label">配置名称</div>
            <input id="oa-name" value="${esc(e.name || "")}" placeholder="如：DeepSeek" /></div>
          <div class="sw-row"><div class="sw-label">接口类型</div>
            <select id="oa-kind">${KINDS.map(([v, l]) => `<option value="${v}" ${e.kind === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="sw-row"><div class="sw-label">BaseURL</div>
            <input id="oa-base" value="${esc(e.baseURL || "")}" placeholder="https://api.deepseek.com/v1" /></div>
        </div>
        <div class="ext-grid3">
          <div class="sw-row"><div class="sw-label">文本模型</div>
            <input id="oa-model" value="${esc(e.model || "")}" placeholder="deepseek-chat / llama3" /></div>
          <div class="sw-row"><div class="sw-label">视觉模型（可空）</div>
            <input id="oa-vmodel" value="${esc(e.visionModel || "")}" placeholder="qwen-vl-plus" /></div>
          <div class="sw-row"><div class="sw-label">默认温度</div>
            <input id="oa-temp" type="number" step="0.1" min="0" max="2" value="${e.temperature != null ? esc(e.temperature) : "0.7"}" /></div>
        </div>
        <div class="ext-grid3">
          <div class="sw-row"><div class="sw-label">鉴权方式</div>
            <select id="oa-authtype">${AUTH_TYPES.map(([v, l]) => `<option value="${v}" ${auth.type === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="sw-row"><div class="sw-label">Key（Header/Query 名）</div>
            <input id="oa-authkey" value="${esc(auth.key || "")}" placeholder="Authorization" /></div>
          <div class="sw-row"><div class="sw-label">apiKey / 凭据</div>
            <input id="oa-authval" value="${esc(auth.apiKey || auth.value || auth.token || "")}" placeholder="sk-…（直接填这里）" /></div>
        </div>
        <div class="sw-cf-sub">🧩 自定义接口映射（仅「自定义」类型生效；\${prompt} \${system} \${model} 占位）</div>
        <div class="ext-grid3">
          <div class="sw-row"><div class="sw-label">接口路径</div>
            <input id="oa-cpath" value="${esc(c.path || "")}" placeholder="/v1/chat" /></div>
          <div class="sw-row"><div class="sw-label">方法</div>
            <select id="oa-cmethod">${METHODS.map((m) => `<option ${c.method === m ? "selected" : ""}>${m}</option>`).join("")}</select></div>
          <div class="sw-row"><div class="sw-label">文本映射（JSONPath）</div>
            <input id="oa-cresptext" value="${esc(c.respText || "")}" placeholder="$.data.answer" /></div>
        </div>
        <div class="sw-row"><div class="sw-label">请求体（JSON）</div>
          <textarea id="oa-cbody" rows="4" placeholder='{"prompt":"${prompt}","system":"${system}"}'>${esc(c.body ? (typeof c.body === "string" ? c.body : JSON.stringify(c.body, null, 2)) : "")}</textarea></div>
        <div class="sw-row"><div class="sw-label">结构映射（JSONPath，可空）</div>
          <input id="oa-crespjson" value="${esc(c.respJson || "")}" placeholder="$.data" /></div>
        <div class="sw-row" style="margin-top:12px">
          <button class="btn" data-x="back">← 返回</button>
          <button class="btn" data-x="testedit">🔗 试测连通</button>
          <button class="btn primary" data-x="save" style="margin-left:auto">💾 保存配置</button>
        </div>
        ${st.testOut ? `<div class="${st.testOut.ok ? "sw-ok" : "sw-warn"}" style="margin-top:10px">${st.testOut.ok ? "✓" : "✗"} ${esc(st.testOut.detail || st.testOut.error || "")}</div>` : ""}`;
    }

    function collectEdit() {
      const e = st.edit;
      e.name = root.querySelector("#oa-name").value.trim();
      e.kind = root.querySelector("#oa-kind").value;
      e.baseURL = root.querySelector("#oa-base").value.trim();
      e.model = root.querySelector("#oa-model").value.trim();
      e.visionModel = root.querySelector("#oa-vmodel").value.trim();
      e.temperature = Number(root.querySelector("#oa-temp").value);
      const at = root.querySelector("#oa-authtype").value;
      const ak = root.querySelector("#oa-authkey").value.trim();
      const av = root.querySelector("#oa-authval").value.trim();
      e.auth = { type: at, key: ak, apiKey: av, value: av };
      const bodyRaw = root.querySelector("#oa-cbody").value.trim();
      let body = { prompt: "${prompt}" };
      if (bodyRaw) {
        try {
          body = JSON.parse(bodyRaw);
        } catch (_) {}
      }
      e.custom = {
        path: root.querySelector("#oa-cpath").value.trim(),
        method: root.querySelector("#oa-cmethod").value,
        body,
        respText: root.querySelector("#oa-cresptext").value.trim(),
        respJson: root.querySelector("#oa-crespjson").value.trim(),
      };
    }

    function bind() {
      root.querySelectorAll("[data-x]").forEach((b) => {
        b.onclick = async () => {
          const x = b.dataset.x;
          if (x === "close") return close();
          if (x === "new") {
            st.edit = {
              name: "",
              kind: "openai-compatible",
              baseURL: "https://api.deepseek.com/v1",
              model: "deepseek-chat",
              visionModel: "",
              temperature: 0.7,
              maxTokens: 2048,
              auth: { type: "bearer", key: "", apiKey: "", value: "" },
              custom: { path: "/chat", method: "POST", body: { prompt: "${prompt}" }, respText: "$.data.answer", respJson: "$.data" },
            };
            st.testOut = null;
            st.view = "edit";
            return render();
          }
          if (x === "edit") {
            const m = st.items[Number(b.dataset.i)];
            const r = await fc.llmApiRead({ name: m.name });
            st.edit = (r && r.ok && r.profile) || { name: m.name, kind: m.kind, baseURL: m.baseURL, auth: {}, custom: {} };
            st.testOut = null;
            st.view = "edit";
            return render();
          }
          if (x === "del") {
            const m = st.items[Number(b.dataset.i)];
            if (!confirm(`删除模型接口配置「${m.name}」？`)) return;
            const r = await fc.llmApiRemove({ name: m.name });
            if (!r || !r.ok) { notify((r && r.error) || "删除失败"); return; }
            await load();
            return render();
          }
          if (x === "back") {
            st.view = "list";
            st.testOut = null;
            await load();
            return render();
          }
          if (x === "save") {
            collectEdit();
            if (!st.edit.name) { notify("请填写配置名称"); return; }
            const r = await fc.llmApiSave(st.edit);
            if (!r || !r.ok) { notify((r && r.error) || "保存失败"); return; }
            notify(r.detail || "已保存", "ok");
            st.view = "list";
            await load();
            return render();
          }
          if (x === "test" || x === "testedit") {
            if (x === "testedit") collectEdit();
            const name = x === "test" ? st.items[Number(b.dataset.i)].name : st.edit.name;
            if (x === "testedit") {
              if (!st.edit.name) { notify("请先填写配置名称"); return; }
              await fc.llmApiSave(st.edit);
            }
            st.testOut = { detail: "测试中…" };
            render();
            const r = await fc.llmApiTest({ name });
            st.testOut = r || { ok: false, error: "测试失败" };
            return render();
          }
        };
      });
    }

    function render() {
      shell(st.view === "edit" ? viewEdit() : viewList());
      bind();
    }

    (async () => {
      await load();
      render();
    })();
  }

  global.LlmApiManager = { open };
})(typeof window !== "undefined" ? window : global);
