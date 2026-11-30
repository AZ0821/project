/* ═══════════════════════════════════════════════════════
   AI 流程编排面板（1.12.122）
   - 模型选择/快捷新建（DeepSeek/OpenAI/通义/Kimi/智谱/小米MiMo/Ollama）
   - 自然语言 → LLM 生成步骤 → 流程图预览 → 勾选后纳入
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  let panelEl = null;
  let _renderTimer = null;

  /** 常见大模型预设（一键填好 baseURL；模型下拉可选可自定义） */
  const PRESETS = [
    {
      id: "deepseek", name: "DeepSeek", baseURL: "https://api.deepseek.com/v1",
      models: ["deepseek-chat", "deepseek-reasoner", "deepseek-coder"],
      hint: "api.deepseek.com 获取 Key",
    },
    {
      id: "openai", name: "OpenAI", baseURL: "https://api.openai.com/v1",
      models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1", "gpt-4.1-mini", "gpt-4.1-nano", "o4-mini"],
      hint: "platform.openai.com 获取 Key",
    },
    {
      id: "qwen", name: "通义千问", baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      models: ["qwen-turbo", "qwen-plus", "qwen-max", "qwen-long", "qwen3-32b", "qwen3-235b-a22b"],
      hint: "dashscope.aliyun.com 获取 Key",
    },
    {
      id: "kimi", name: "Kimi (Moonshot)", baseURL: "https://api.moonshot.cn/v1",
      models: ["moonshot-v1-8k", "moonshot-v1-32k", "moonshot-v1-128k", "kimi-latest", "moonshot-v1-auto"],
      hint: "platform.moonshot.cn 获取 Key",
    },
    {
      id: "glm", name: "智谱 GLM", baseURL: "https://open.bigmodel.cn/api/paas/v4",
      models: ["glm-4-flash", "glm-4-plus", "glm-4-air", "glm-4-airx", "glm-4-long", "glm-4-flashx"],
      hint: "open.bigmodel.cn 获取 Key",
    },
    {
      id: "mimo", name: "小米 MiMo", baseURL: "https://api.xiaomimimo.com/v1",
      models: ["mimo-v2.6-pro", "mimo-v2.6-flash", "mimo-v2.6-lite", "mimo-7b-rl", "mimo-7b-sft"],
      hint: "platform.xiaomimimo.com 获取 Key",
    },
    {
      id: "ollama", name: "Ollama (本地)", baseURL: "http://localhost:11434/v1",
      models: ["qwen2.5:7b", "qwen2.5:14b", "qwen2.5:32b", "deepseek-r1:7b", "llama3.2:latest", "mistral:7b"],
      hint: "本地部署无需 Key",
    },
  ];

  /** 命令图标映射（分类 → emoji） */
  function cmdIcon(s) {
    const id = String(s.commandId || "");
    if (id.startsWith("browser.")) return "🌐";
    if (id.startsWith("mouse.")) return "🖱";
    if (id.startsWith("keyboard.")) return "⌨";
    if (id.startsWith("excel.")) return "📊";
    if (id.startsWith("word.")) return "📝";
    if (id.startsWith("pdf.")) return "📄";
    if (id.startsWith("image.")) return "🖼";
    if (id.startsWith("sys.")) return "⚙";
    if (id.startsWith("file.")) return "📁";
    if (id.startsWith("db.")) return "🗄";
    if (id.startsWith("http.")) return "🔗";
    if (id.startsWith("llm.")) return "🤖";
    if (id.startsWith("data.")) return "📦";
    return "▶";
  }

  function close() {
    if (_renderTimer) { clearTimeout(_renderTimer); _renderTimer = null; }
    if (panelEl) {
      panelEl.remove();
      panelEl = null;
    }
  }

  function open(opts) {
    const fc = global.flowcraft;
    if (!fc || !fc.aiFlowGenerate) {
      alert("当前环境不支持 AI 编排（需桌面版）");
      return;
    }
    close();

    const onInsert = opts && opts.onInsert;
    const st = {
      input: "",
      busy: false,
      steps: [],
      raw: "",
      error: "",
      profiles: [],
      selectedProfile: "",
      showNew: false,
      newPreset: null,
      expanded: {}, // stepIdx → bool（展开参数）
      testResult: null, // { ok, text }
      testing: false,
      progress: [], // [{ stage, text, done }]
    };

    panelEl = document.createElement("div");
    panelEl.id = "ai-flow-panel";
    panelEl.style.cssText = `
      position:fixed;right:0;top:0;bottom:0;width:440px;z-index:2800;
      background:var(--bg-panel,#1c2128);border-left:1px solid var(--border,#30363d);
      display:flex;flex-direction:column;box-shadow:-8px 0 32px rgba(0,0,0,.35);
      font:12px/1.5 system-ui,sans-serif;color:var(--text,#e6edf3);
    `;
    document.body.appendChild(panelEl);

    /* ── 加载 profile 列表 ── */
    async function loadProfiles() {
      try {
        const r = await fc.llmApiList();
        if (r && r.ok && Array.isArray(r.items)) {
          st.profiles = r.items.map((x) => x.name || x);
          if (!st.selectedProfile && st.profiles.length) st.selectedProfile = st.profiles[0];
        }
      } catch (_) {}
    }

    /* ── 渲染 ── */
    function render() {
      if (!panelEl) return; // ⑤ 面板已关闭时防御（close 后异步回调仍可能触发）
      panelEl.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid var(--border,#30363d)">
          <div style="font-size:14px;font-weight:700">🤖 AI 流程编排</div>
          <button id="ai-flow-close" style="background:none;border:none;font-size:18px;cursor:pointer;color:var(--text-muted,#8b949e)">✕</button>
        </div>

        <!-- 模型选择行 -->
        <div style="display:flex;align-items:center;gap:8px;padding:10px 16px;border-bottom:1px solid var(--border,#30363d)">
          <span style="font-size:11px;color:var(--text-muted,#8b949e);white-space:nowrap">模型</span>
          <select id="ai-flow-profile" style="flex:1;background:var(--bg,#0f1419);color:var(--text,#e6edf3);border:1px solid var(--border,#30363d);border-radius:6px;padding:5px 8px;font-size:12px">
            ${st.profiles.length
              ? st.profiles.map((p) => `<option value="${esc(p)}" ${p === st.selectedProfile ? "selected" : ""}>${esc(p)}</option>`).join("")
              : `<option value="">（未配置模型接口）</option>`
            }
          </select>
          <button id="ai-flow-new" style="padding:5px 10px;background:var(--accent,#2f81f7);color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:11px;white-space:nowrap">＋ 新建</button>
          <button id="ai-flow-del" style="padding:5px 10px;background:var(--err,#d94f4f);color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:11px;white-space:nowrap" title="删除当前模型配置">🗑</button>
        </div>

        <!-- 新建模型弹层 -->
        ${st.showNew ? `
        <div style="padding:12px 16px;border-bottom:1px solid var(--border,#30363d);background:var(--bg,#0f1419)">
          <div style="font-size:11px;font-weight:700;margin-bottom:8px">选择模型预设</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">
            ${PRESETS.map((p) => `
              <button data-preset="${esc(p.id)}" style="padding:5px 12px;border-radius:6px;cursor:pointer;font-size:11px;border:1px solid ${st.newPreset && st.newPreset.id === p.id ? "var(--accent,#2f81f7)" : "var(--border,#30363d)"};background:${st.newPreset && st.newPreset.id === p.id ? "var(--accent,#2f81f7)" : "var(--bg-panel,#1c2128)"};color:${st.newPreset && st.newPreset.id === p.id ? "#fff" : "var(--text,#e6edf3)"}">${esc(p.name)}</button>
            `).join("")}
          </div>
          ${st.newPreset ? `
            <div style="font-size:11px;color:var(--text-muted,#8b949e);margin-bottom:6px">${esc(st.newPreset.hint)}</div>
            <div style="display:flex;flex-direction:column;gap:6px">
              <input id="ai-new-name" placeholder="配置名称（如 ${esc(st.newPreset.name)}）" value="${esc(st.newPreset.name)}" style="background:var(--bg-panel,#1c2128);color:var(--text,#e6edf3);border:1px solid var(--border,#30363d);border-radius:6px;padding:6px 10px;font-size:12px" />
              <input id="ai-new-key" placeholder="API Key（Ollama 可留空）" style="background:var(--bg-panel,#1c2128);color:var(--text,#e6edf3);border:1px solid var(--border,#30363d);border-radius:6px;padding:6px 10px;font-size:12px" />
              <input id="ai-new-url" placeholder="BaseURL" value="${esc(st.newPreset.baseURL)}" style="background:var(--bg-panel,#1c2128);color:var(--text,#e6edf3);border:1px solid var(--border,#30363d);border-radius:6px;padding:6px 10px;font-size:12px" />
              <select id="ai-new-model" style="background:var(--bg-panel,#1c2128);color:var(--text,#e6edf3);border:1px solid var(--border,#30363d);border-radius:6px;padding:6px 10px;font-size:12px">
                ${(st.newPreset.models || []).map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("")}
                <option value="__custom__">自定义…</option>
              </select>
              <input id="ai-new-model-custom" placeholder="输入自定义模型名" style="display:none;background:var(--bg-panel,#1c2128);color:var(--text,#e6edf3);border:1px solid var(--border,#30363d);border-radius:6px;padding:6px 10px;font-size:12px" />
              <div style="display:flex;gap:6px">
                <button id="ai-new-save" style="flex:1;padding:6px;background:var(--ok,#3fb950);color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px">保存并使用</button>
                <button id="ai-new-test" style="padding:6px 12px;background:var(--accent,#2f81f7);color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px">🔗 测试</button>
                <button id="ai-new-cancel" style="padding:6px 14px;background:var(--bg-panel,#1c2128);color:var(--text,#e6edf3);border:1px solid var(--border,#30363d);border-radius:6px;cursor:pointer;font-size:12px">取消</button>
              </div>
              ${st.testResult ? `<div style="margin-top:6px;padding:6px 10px;border-radius:6px;font-size:11px;background:${st.testResult.ok ? "rgba(63,185,80,.12)" : "rgba(248,81,73,.12)"};color:${st.testResult.ok ? "var(--ok,#3fb950)" : "var(--err,#d94f4f)"}">${st.testResult.ok ? "✅" : "❌"} ${esc(st.testResult.text)}</div>` : ""}
            </div>
          ` : `<div style="font-size:11px;color:var(--text-muted,#8b949e)">点击上方预设快速配置模型接口</div>`}
        </div>
        ` : ""}

        <!-- 对话/预览区 -->
        <div id="ai-flow-body" style="flex:1;overflow:auto;padding:12px 16px">
          ${st.error ? `<div style="color:var(--err,#d94f4f);font-size:12px;margin-bottom:10px;padding:8px;background:rgba(248,81,73,.1);border-radius:6px">${esc(st.error)}</div>` : ""}
          ${st.busy && st.progress.length ? `
            <div style="margin-bottom:12px;padding:10px 12px;border:1px solid var(--border,#30363d);border-radius:8px;background:var(--bg,#0f1419)">
              ${st.progress.map((p) => `
                <div style="display:flex;align-items:center;gap:8px;padding:3px 0">
                  <span style="font-size:12px;width:16px;text-align:center">${p.done ? "✅" : "⏳"}</span>
                  <span style="font-size:12px;color:${p.done ? "var(--ok,#3fb950)" : "var(--accent,#2f81f7)"}">${esc(p.text)}</span>
                </div>
              `).join("")}
            </div>
          ` : ""}

          ${st.steps.length ? `
            <div style="font-size:11px;font-weight:700;margin-bottom:10px;color:var(--text-muted,#8b949e)">生成流程预览（勾选后纳入）</div>
            ${st.steps.map((s, i) => `
              <div style="position:relative;padding-left:20px;margin-bottom:2px">
                <!-- 连接线 -->
                ${i < st.steps.length - 1 ? `<div style="position:absolute;left:7px;top:28px;bottom:-2px;width:2px;background:var(--border,#30363d)"></div>` : ""}
                <!-- 节点圆点 -->
                <div style="position:absolute;left:0;top:8px;width:16px;height:16px;border-radius:50%;background:${s.ok === false ? "var(--err,#d94f4f)" : "var(--accent,#2f81f7)"};color:#fff;font-size:9px;display:flex;align-items:center;justify-content:center;font-weight:700">${i + 1}</div>
                <!-- 步骤卡 -->
                <label style="display:block;padding:10px 12px;margin-bottom:8px;border:1px solid var(--border,#30363d);border-radius:8px;cursor:pointer;background:var(--bg,#0f1419);transition:border-color .15s">
                  <div style="display:flex;align-items:center;gap:6px">
        ${st.validateResults && st.validateResults.length ? `
          <div style="display:flex;gap:6px;margin-bottom:8px">
            <button id="ai-flow-export-report" style="padding:4px 10px;font-size:11px;background:var(--bg);border:1px solid var(--border);border-radius:4px;cursor:pointer">📥 导出报告</button>
          </div>
          <div style="margin:12px 0;padding:10px;background:var(--bg);border:1px solid var(--border);border-radius:8px">
            <div style="font-size:12px;font-weight:600;margin-bottom:8px">🔍 无头验证结果</div>
            ${st.validateResults.map(function(r) {
              var icon = r.status === "success" ? "✅" : r.status === "failed" ? "❌" : "⚠";
              return '<div style="display:flex;align-items:center;gap:6px;padding:4px 0;font-size:11px;border-bottom:1px solid var(--border)">' +
                '<span>' + icon + '</span>' +
                '<span style="flex:1;font-weight:500">' + (r.name || r.commandId) + '</span>' +
                (r.element ? '<span style="color:#3fb950;flex-shrink:0">📌元素已识别</span>' : '') +
                (r.screenshot ? '<img class="ai-thumb" src="' + r.screenshot + '" style="width:60px;height:36px;object-fit:cover;border-radius:4px;cursor:zoom-in;flex-shrink:0;transition:all .2s" title="点击放大" />' : '') +
                '</div>' +
                (r.error ? '<div style="padding:2px 0 4px 22px;font-size:10px;color:#f85149">⚠ ' + r.error + '</div>' : '') +
                (r.status === 'failed' ? '<div style="padding:2px 0 4px 22px;font-size:10px;color:var(--accent)">💡 建议: ' + _getFixSuggestion(r) + '</div>' : '') +
                (r.element ? '<div style="padding:2px 0 4px 22px;font-size:10px;color:var(--text-3)">📌 ' + (r.element.name || '') + ' · ' + (r.element.strategy || '') + ': ' + (r.element.value || '').substring(0, 30) + '</div>' : '');
            }).join("")}
          </div>
        ` : ""}
                    <input type="checkbox" data-step-idx="${i}" ${s.ok !== false ? "checked" : ""} style="margin:0" ${s.ok === false ? "disabled" : ""} />
                    <span style="font-size:14px">${cmdIcon(s)}</span>
                    <span style="font-weight:600;font-size:12px">${esc(s.name || s.commandId)}</span>
                    ${s.verified ? `<span style="font-size:10px;color:var(--ok,#3fb950);margin-left:auto">🎯 已识别元素</span>` : ""}
                    ${s.ok === false ? `<span style="font-size:10px;color:var(--err,#d94f4f);margin-left:auto">无效</span>` : ""}
                  </div>
                  ${s.comment ? `<div style="font-size:11px;color:var(--accent,#2f81f7);margin-top:4px">💬 ${esc(s.comment)}</div>` : ""}
                  <div style="margin-top:6px">
                    ${Object.entries(s.inputs || {}).slice(0, st.expanded[i] ? 20 : 3).map(([k, v]) => `
                      <div style="font-size:11px;color:var(--text-muted,#8b949e);padding:1px 0">
                        <span style="color:var(--text-dim,#6e7681)">${esc(k)}</span> = <span style="color:var(--text,#e6edf3)">${esc(String(v).slice(0, 50))}</span>
                      </div>
                    `).join("")}
                    ${Object.keys(s.inputs || {}).length > 3 ? `
                      <button data-expand="${i}" style="background:none;border:none;color:var(--accent,#2f81f7);cursor:pointer;font-size:10px;padding:2px 0">
                        ${st.expanded[i] ? "收起参数" : `展开全部参数（${Object.keys(s.inputs).length} 个）`}
                      </button>
                    ` : ""}
                  </div>
                  ${s.missing && s.missing.length ? `<div style="font-size:11px;color:var(--warn,#d29922);margin-top:4px">⚠ 缺参数: ${esc(s.missing.join(", "))}</div>` : ""}
                  ${s.error ? `<div style="font-size:11px;color:var(--err,#d94f4f);margin-top:4px">${esc(s.error)}</div>` : ""}
                </label>
              </div>
            `).join("")}
            <div style="display:flex;gap:8px;margin-top:12px">
              <button id="ai-flow-validate" style="padding:8px 14px;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:6px;cursor:pointer">▶ 无头验证</button>
              <button id="ai-flow-insert" style="flex:1;padding:8px;background:var(--accent,#2f81f7);color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:600">✅ 确认应用</button>
              <button id="ai-flow-retry" style="padding:8px 14px;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:6px;cursor:pointer">🔄 重新生成</button>
            </div>
          ` : `
            <div style="color:var(--text-muted,#8b949e);font-size:12px;line-height:1.8;padding:20px 0">
              <div style="font-size:20px;margin-bottom:8px">🤖</div>
              用自然语言描述你要自动化的流程，AI 会生成步骤供你预览和确认。<br><br>
              <b>示例：</b><br>
              ·「打开百度搜索 RPA 并截图保存」<br>
              ·「打开网页 https://example.com，把标题写入变量」<br>
              ·「点击登录按钮，输入用户名和密码」<br><br>
              <b>提示：</b>上方可选择/新建大模型接口
            </div>
          `}

          ${st.raw && !st.steps.length ? `
            <details style="margin-top:10px">
              <summary style="cursor:pointer;font-size:11px;color:var(--text-muted)">查看模型原始输出</summary>
              <pre style="font-size:11px;white-space:pre-wrap;background:var(--bg,#0f1419);padding:8px;border-radius:6px;max-height:200px;overflow:auto">${esc(st.raw)}</pre>
            </details>
          ` : ""}
        </div>

        <!-- 输入区 -->
        <div style="padding:12px 16px;border-top:1px solid var(--border,#30363d)">
          <div style="display:flex;gap:8px">
            <textarea id="ai-flow-input" rows="3" placeholder="描述要自动化的流程…" style="flex:1;background:var(--bg,#0f1419);color:var(--text,#e6edf3);border:1px solid var(--border,#30363d);border-radius:6px;padding:8px;font-size:12px;resize:none;font-family:inherit"></textarea>
            <button id="ai-flow-send" ${st.busy ? "disabled" : ""} style="padding:8px 16px;background:${st.busy ? "var(--border,#30363d)" : "var(--accent,#2f81f7)"};color:#fff;border:none;border-radius:6px;cursor:${st.busy ? "not-allowed" : "pointer"};font-size:12px;font-weight:600;align-self:flex-end">${st.busy ? "…" : "生成"}</button>
          </div>
        </div>
      `;
      bindEvents();
    }

    /* ── 事件绑定 ── */
    function bindEvents() {
      panelEl.querySelector("#ai-flow-close").onclick = close;

      // 模型选择
      const sel = panelEl.querySelector("#ai-flow-profile");
      if (sel) sel.onchange = () => { st.selectedProfile = sel.value; };

      // 新建模型
      const newBtn = panelEl.querySelector("#ai-flow-new");
      if (newBtn) newBtn.onclick = () => {
        st.showNew = !st.showNew;
        st.newPreset = null;
        render();
      };

      // 删除模型配置（1.12.125）
      const delBtn = panelEl.querySelector("#ai-flow-del");
      if (delBtn) delBtn.onclick = async () => {
        const name = st.selectedProfile;
        if (!name) return;
        if (!confirm(`删除模型配置「${name}」？`)) return;
        try {
          const r = await fc.llmApiRemove({ name });
          if (r && r.ok !== false) {
            await loadProfiles();
            st.selectedProfile = st.profiles[0] || "";
            render();
          } else {
            st.error = "删除失败: " + ((r && r.error) || "未知错误");
            render();
          }
        } catch (e) {
          st.error = "删除失败: " + String((e && e.message) || e);
          render();
        }
      };

      // 预设选择
      panelEl.querySelectorAll("[data-preset]").forEach((el) => {
        el.onclick = () => {
          st.newPreset = PRESETS.find((p) => p.id === el.dataset.preset) || null;
          render();
        };
      });

      // 模型下拉 → 自定义切换
      const modelSel = panelEl.querySelector("#ai-new-model");
      const modelCustom = panelEl.querySelector("#ai-new-model-custom");
      if (modelSel && modelCustom) {
        modelSel.onchange = () => {
          modelCustom.style.display = modelSel.value === "__custom__" ? "" : "none";
          if (modelSel.value === "__custom__") modelCustom.focus();
        };
      }

      // 保存新模型
      const saveBtn = panelEl.querySelector("#ai-new-save");
      if (saveBtn) saveBtn.onclick = async () => {
        if (!st.newPreset) return;
        const nameEl = panelEl.querySelector("#ai-new-name");
        const keyEl = panelEl.querySelector("#ai-new-key");
        const name = (nameEl.value || "").trim() || st.newPreset.name;
        const apiKey = (keyEl.value || "").trim();
        const baseURL = (panelEl.querySelector("#ai-new-url")?.value || "").trim() || st.newPreset.baseURL;
        const selVal = panelEl.querySelector("#ai-new-model")?.value || "";
        const customVal = (panelEl.querySelector("#ai-new-model-custom")?.value || "").trim();
        const model = selVal === "__custom__" ? (customVal || st.newPreset.models?.[0] || "") : (selVal || st.newPreset.models?.[0] || "");
        try {
          const r = await fc.llmApiSave({
            name,
            kind: "openai-compatible",
            baseURL,
            model,
            auth: { type: apiKey ? "bearer" : "none", key: "", apiKey, value: apiKey },
          });
          if (r && r.ok !== false) {
            st.showNew = false;
            st.newPreset = null;
            await loadProfiles();
            st.selectedProfile = name;
            render();
          } else {
            st.error = "保存失败: " + ((r && r.error) || "未知错误");
            render();
          }
        } catch (e) {
          st.error = "保存失败: " + String((e && e.message) || e);
          render();
        }
      };

      const cancelBtn = panelEl.querySelector("#ai-new-cancel");
      if (cancelBtn) cancelBtn.onclick = () => {
        st.showNew = false;
        st.newPreset = null;
        st.testResult = null;
        render();
      };

      // 测试连接（1.12.123）
      const testBtn = panelEl.querySelector("#ai-new-test");
      if (testBtn) testBtn.onclick = async () => {
        if (!st.newPreset) return;
        const nameEl = panelEl.querySelector("#ai-new-name");
        const keyEl = panelEl.querySelector("#ai-new-key");
        const name = (nameEl.value || "").trim() || st.newPreset.name;
        const apiKey = (keyEl.value || "").trim();
        const baseURL = (panelEl.querySelector("#ai-new-url")?.value || "").trim() || st.newPreset.baseURL;
        const selVal2 = panelEl.querySelector("#ai-new-model")?.value || "";
        const customVal2 = (panelEl.querySelector("#ai-new-model-custom")?.value || "").trim();
        const model = selVal2 === "__custom__" ? (customVal2 || st.newPreset.models?.[0] || "") : (selVal2 || st.newPreset.models?.[0] || "");
        st.testing = true;
        st.testResult = null;
        render();
        try {
          // 先保存（测试基于已保存 profile），再测试
          await fc.llmApiSave({
            name,
            kind: "openai-compatible",
            baseURL,
            model,
            auth: { type: apiKey ? "bearer" : "none", key: "", apiKey, value: apiKey },
          });
          const r = await fc.llmApiTest({ name });
          if (r && r.ok) {
            st.testResult = { ok: true, text: `连接成功 · 模型: ${model}` };
          } else {
            st.testResult = { ok: false, text: (r && r.error) || "连接失败" };
          }
        } catch (e) {
          st.testResult = { ok: false, text: String((e && e.message) || e) };
        }
        st.testing = false;
        render();
      };

      // 生成
      panelEl.querySelector("#ai-flow-send").onclick = doGenerate;
      panelEl.querySelector("#ai-flow-input").onkeydown = (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          doGenerate();
        }
      };

      // 纳入 / 重试 / 验证
      const insertBtn = panelEl.querySelector("#ai-flow-insert");
      if (insertBtn) insertBtn.onclick = doInsert;
      const retryBtn = panelEl.querySelector("#ai-flow-retry");
      if (retryBtn) retryBtn.onclick = doGenerate;
      const validateBtn = panelEl.querySelector("#ai-flow-validate");
      if (validateBtn) validateBtn.onclick = doValidate;
      const retryFailBtn = panelEl.querySelector("#ai-flow-retry-fail");
      if (retryFailBtn) retryFailBtn.onclick = doRetryFailed;
      const exportBtn = panelEl.querySelector("#ai-flow-export-report");
      if (exportBtn) exportBtn.onclick = function() {
        try {
          var report = { time: new Date().toISOString(), input: st.input, steps: (st.steps || []).map(function(x) { return { name: x.name, commandId: x.commandId, verified: x.verified }; }), results: st.validateResults || [] };
          var blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
          var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "ai-validate-report.json"; a.click();
        } catch (e) { st.error = "导出失败: " + e.message; render(); }
      };

      // 参数展开/收起
      panelEl.querySelectorAll("[data-expand]").forEach((el) => {
        el.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const idx = Number(el.dataset.expand);
          st.expanded[idx] = !st.expanded[idx];
          render();
        };
      });
    }

    /* ── 生成 ── */
    function setProgress(stage, text, done) {
      const existing = st.progress.find((p) => p.stage === stage);
      if (existing) { existing.done = done; existing.text = text; }
      else st.progress.push({ stage, text, done });
      // 批量渲染：合并 16ms 内的多次 setProgress，避免 innerHTML 风暴
      if (_renderTimer) return;
      _renderTimer = setTimeout(() => { _renderTimer = null; render(); }, 16);
    }

    async function doGenerate() {
      if (st.busy) return; // 并发防护：生成中禁止再次触发
      const inputEl = panelEl.querySelector("#ai-flow-input");
      const prompt = (inputEl.value || "").trim();
      if (!prompt) return;
      if (!st.selectedProfile) {
        st.error = "请先选择或新建模型接口";
        render();
        return;
      }
      st.input = prompt;
      st.busy = true;
      st.error = "";
      st.raw = "";
      st.progress = [];
      render();

      try {
        setProgress("connect", `正在连接 ${st.selectedProfile}…`, false);
        const cmdMap = new Map((global.COMMANDS || []).map((c) => [c.id, c]));
        let schemaBrief = "";
        const catMap = {};
        for (const c of global.COMMANDS || []) {
          if (!c || !c.id) continue;
          const cat = c.category || "other";
          if (!catMap[cat]) catMap[cat] = [];
          const required = (c.inputs || [])
            .filter((i) => i.required || (!i.default && i.type !== "bool" && i.type !== "number"))
            .map((i) => i.key)
            .join(",");
          catMap[cat].push(`${c.id} | ${c.name} | 必填:${required || "-"}`);
        }
        for (const [cat, items] of Object.entries(catMap)) {
          schemaBrief += `### ${cat}\n${items.slice(0, 15).join("\n")}\n`;
        }
        const optHint = "\n\u4F18\u5316\u89C4\u5219\uFF1A\n- \u8F93\u5165\u6846\u547D\u4EE4\u540E\u63A5\u70B9\u51FB\u5143\u7D20\u547D\u4EE4\u65F6\uFF0C\u4F18\u5148\u7528 keyboard.hotkey(Enter) \u66FF\u4EE3\u70B9\u51FB\uFF0C\u66F4\u7A33\u5B9A\n- \u4EC5\u5F53\u70B9\u51FB\u7684\u662F\u975E\u63D0\u4EA4\u6309\u94AE\u65F6\u624D\u7528\u70B9\u51FB\u547D\u4EE4";
        const r = await fc.aiFlowGenerate({ prompt: prompt + optHint, schemaBrief, profile: st.selectedProfile });        setProgress("connect", `已连接 ${st.selectedProfile}`, true);

        if (r && r.ok) {
          const validated = (r.steps || []).map((s) => {
            const cmd = cmdMap.get(s.commandId);
            if (!cmd) return { ...s, ok: false, error: "未知命令: " + s.commandId };
            return {
              ok: true,
              commandId: s.commandId,
              name: cmd.name,
              comment: s.comment || "",
              inputs: s.inputs || {},
              missing: [],
              verified: false,
            };
          });
          setProgress("parse", `已解析 ${validated.length} 个步骤`, true);
          st.raw = r.raw || "";
          st.expanded = {};

          // 无头元素获取（1.12.127）
          const needVerify = validated.some((s) =>
            s.ok && (s.inputs.selector || s.inputs.element || s.inputs.target)
          );
          const urlStep = validated.find((s) => s.commandId === "browser.open" && s.inputs.url);
          if (needVerify && urlStep && fc.aiVerifyElements) {
            setProgress("elements", "正在获取页面元素…", false);
            try {
              const vr = await fc.aiVerifyElements({
                url: urlStep.inputs.url,
                steps: validated.map((s) => ({
                  commandId: s.commandId,
                  target: s.inputs.target || s.inputs.selector || s.inputs.element || "",
                })),
              });
              if (vr && vr.ok && Array.isArray(vr.results)) {
                for (const hit of vr.results) {
                  const idx = hit.index;
                  if (idx >= 0 && validated[idx]) {
                    if (hit.found && hit.selector) {
                      validated[idx].inputs.selector = hit.selector;
                      validated[idx].verified = true;
                      if (hit.note) validated[idx].comment = (validated[idx].comment ? validated[idx].comment + " · " : "") + hit.note;
                    } else if (hit.note) {
                      validated[idx].comment = (validated[idx].comment ? validated[idx].comment + " · " : "") + hit.note;
                    }
                  }
                }
                const vc = vr.results.filter((x) => x.found).length;
                setProgress("elements", `元素获取完成 · ${vc}/${vr.results.length} 已验证`, true);
              } else {
                setProgress("elements", "元素获取跳过（无头浏览器不可用）", true);
              }
            } catch (_) {
              setProgress("elements", "元素获取失败（不影响生成）", true);
            }
          } else {
            setProgress("elements", "无需元素获取", true);
          }
          // 自动优化：输入框→点击 → 输入框→回车
          for (var _i = 0; _i < validated.length - 1; _i++) {
            if (validated[_i].commandId === "browser.input" && validated[_i + 1].commandId === "browser.click") {
              var _origClick = validated[_i + 1];
              validated[_i + 1] = {
                ok: true,
                commandId: "keyboard.hotkey",
                name: "按回车确认",
                comment: "自动优化：替代点击「" + (_origClick.name || "") + "」",
                inputs: { keys: "Enter", waitBefore: 300, waitAfter: 500 },
                verified: false,
                _autoOptimized: true,
                _origClick: _origClick,
              };
            }
          }
          setProgress("done", `完成 · ${validated.length} 个步骤`, true);
          st.steps = validated;
        } else {
          st.error = (r && r.error) || "生成失败";
          st.raw = (r && r.raw) || "";
          setProgress("done", "生成失败", true);
        }
      } catch (e) {
        st.error = String((e && e.message) || e);
        setProgress("done", "生成失败", true);
      } finally {
        st.busy = false; // ③ finally 确保异常路径也复位
      }
      render();
    }

    /* ── 无头验证（1.12.247 B阶段）── */
    async function doValidate() {
      if (st.busy) return;
      st.busy = true;
      st.validating = true;
      st.validateResults = [];
      st.error = "";
      render();

      try {
        var steps = st.steps.filter(function(x) { return x.ok; }).map(function(x) {
          return { id: "ai_" + Math.random().toString(36).slice(2, 8), commandId: x.commandId, name: x.name, inputs: x.inputs };
        });
        setProgress("validate", "正在无头验证 " + steps.length + " 个步骤…", false);

        if (global.AIValidator && AIValidator.validate) {
          var vr = await AIValidator.validate(steps, {
            onProgress: function(r) {
              st.validateResults.push(r);
              setProgress("validate", "验证中 " + st.validateResults.length + "/" + steps.length, false);
              render();
            }
          });
          st.validateResults = vr.results || [];
          var okCount = st.validateResults.filter(function(r) { return r.status === "success"; }).length;
          setProgress("validate", "验证完成 · " + okCount + "/" + steps.length + " 通过", true);

          // 自动填充识别到的元素
          if (vr.elements && vr.elements.length) {
            for (var i = 0; i < vr.elements.length; i++) {
              var e = vr.elements[i];
              if (e.stepIndex >= 0 && st.steps[e.stepIndex] && e.element) {
                st.steps[e.stepIndex].inputs.selector = e.element;
                st.steps[e.stepIndex].verified = true;
              }
            }
            setProgress("elements", "已自动填充 " + vr.elements.length + " 个元素", true);
          }
        } else {
          setProgress("validate", "验证引擎不可用（需桌面版）", true);
        }
      } catch (e) {
        st.error = "验证失败: " + String(e && e.message || e);
        setProgress("validate", "验证失败", true);
      }
      st.busy = false;
      st.validating = false;
      // E1: 验证报告持久化
      try {
        var _report = {
          time: Date.now(),
          input: st.input || "",
          results: st.validateResults || [],
          ok: (st.validateResults || []).every(function(r) { return r.status === "success"; }),
        };
        localStorage.setItem("ai_validate_report", JSON.stringify(_report));
        // F1: 历史记录（保留最近 10 条）
        try {
          var _hist = JSON.parse(localStorage.getItem("ai_validate_history") || "[]");
          _hist.unshift(_report);
          if (_hist.length > 10) _hist.length = 10;
          localStorage.setItem("ai_validate_history", JSON.stringify(_hist));
        } catch (_) {}
      } catch (_) {}
      // E2: 已验证元素自动入库
      try {
        if (global.ElementLib && Array.isArray(st.steps)) {
          st.steps.forEach(function(x) {
            if (x.verified && x.inputs && x.inputs.selector && typeof x.inputs.selector === "object" && x.inputs.selector.name) {
              try { ElementLib.autoAdd(x.inputs.selector, null, { name: x.inputs.selector.name, source: "ai-verify", url: "" }); } catch (_) {}
            }
          });
        }
      } catch (_) {}
      render();
      // 缩略图点击放大（D 阶段）
      try {
        panelEl.querySelectorAll(".ai-thumb").forEach(function(img) {
          img.onclick = function() {
            var expanded = this.style.width === "200px";
            this.style.width = expanded ? "60px" : "200px";
            this.style.height = expanded ? "36px" : "120px";
          };
        });
      } catch (_) {}
    }

    function _getFixSuggestion(r) {
      var err = (r.error || "").toLowerCase();
      if (err.includes("element not found") || err.includes("selector"))
        return "元素未找到，建议检查选择器或使用拾取工具重新识别";
      if (err.includes("timeout") || err.includes("timed out"))
        return "超时，建议增加等待时间或检查网络";
      if (err.includes("url") || err.includes("navigate") || err.includes("net::"))
        return "网址错误或无法访问，建议检查URL或网络连接";
      if (err.includes("permission") || err.includes("denied"))
        return "权限不足，建议检查浏览器权限设置";
      return "请检查命令参数或手动执行调试";
    }

    /* ── 重试失败步骤 ── */
    async function doRetryFailed() {
      if (st.busy) return;
      var failIdxs = [];
      st.validateResults.forEach(function(r, i) { if (r.status === "failed") failIdxs.push(i); });
      if (!failIdxs.length) return;
      st.busy = true;
      render();
      try {
        var failSteps = failIdxs.map(function(i) {
          return st.steps.filter(function(x) { return x.ok; })[i];
        }).filter(Boolean).map(function(x) {
          return { id: "retry_" + Math.random().toString(36).slice(2, 8), commandId: x.commandId, name: x.name, inputs: x.inputs };
        });
        if (global.AIValidator && failSteps.length) {
          var vr = await AIValidator.validate(failSteps, {});
          // 更新失败步骤的结果
          (vr.results || []).forEach(function(r) {
            var idx = failIdxs[r.index];
            if (idx != null && st.validateResults[idx]) {
              st.validateResults[idx] = r;
            }
          });
          var okCount = st.validateResults.filter(function(r) { return r.status === "success"; }).length;
          setProgress("validate", "重试完成 · " + okCount + "/" + st.validateResults.length + " 通过", true);
        }
      } catch (e) {
        st.error = "重试失败: " + e.message;
      }
      st.busy = false;
      render();
    }

    /* ── 纳入流程 ── */
    async function doInsert() {
      const checked = [];
      panelEl.querySelectorAll("[data-step-idx]").forEach((el) => {
        if (el.checked && !el.disabled) {
          checked.push(st.steps[Number(el.dataset.stepIdx)]);
        }
      });
      if (!checked.length) {
        st.error = "请至少勾选一个步骤";
        render();
        return;
      }
      // 确认弹窗（C 阶段）
      var verifiedCount = checked.filter(function(x) { return x.verified; }).length;
      var summary = "确认将 " + checked.length + " 个步骤纳入流程？\n\n";
      if (verifiedCount > 0) summary += "其中 " + verifiedCount + " 个已自动识别元素\n";
      checked.forEach(function(x, i) {
        summary += (i+1) + ". " + (x.name || x.commandId) + (x.verified ? " \u{1F4CC}" : "") + "\n";
      });
      if (!confirm(summary)) return;
      try {
        if (typeof onInsert === "function") {
          onInsert(checked);
        }
      } catch (e) {
        st.error = "纳入失败: " + String((e && e.message) || e);
        render();
        return;
      }
      close();
    }

    /* ── 启动 ── */
    (async () => {
      await loadProfiles();
      render();
    })();
  }

  global.AIFlow = { open, close };
})(window);
