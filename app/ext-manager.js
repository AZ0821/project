/* ═══════════════════════════════════════════════════════
   扩展组件管理界面（P1）
   列表 / 新建 / 编辑（代码） / 试运行
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  /** 非阻塞提示（替代 alert()，避免 Electron 焦点锁死） */
  function notify(msg, type) {
    if (typeof global.toast === "function") global.toast(msg, type || "warn");
    else console.warn("[ext-manager]", msg);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const LANG_OPTS = [
    ["python", "Python (.py)"],
    ["node", "Node.js (.js)"],
    ["powershell", "PowerShell (.ps1)"],
  ];
  const TYPE_OPTS = ["text", "number", "bool", "file", "dir", "password"];

  function open(opts) {
    const fc = global.flowcraft;
    if (!fc || !fc.extList) {
      alert("当前环境不支持扩展组件（需桌面版）");
      return;
    }
    const onChange = opts && opts.onChange;
    let root = document.getElementById("ext-manager-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "ext-manager-root";
      document.body.appendChild(root);
    }

    const st = {
      view: "list", // list | edit | run
      items: [],
      probe: null,
      dir: "",
      edit: null, // { id?, name, icon, description, lang, inputs, outputVar, timeout, code }
      runMeta: null,
      runInputs: {},
      runOut: null,
      runBusy: false,
    };
    let codeCtl = null;

    function close() {
      if (codeCtl) { try { codeCtl.dispose(); } catch (e) {} codeCtl = null; }
      root.innerHTML = "";
      root.style.display = "none";
      if (onChange) onChange();
    }

    async function load() {
      const r = await fc.extList();
      st.items = (r && r.ok && r.items) || [];
      st.dir = (r && r.dir) || "";
      const p = await fc.extProbe().catch(() => null);
      st.probe = (p && p.ok) ? p : null;
    }

    /* ── 代码编辑器（Monaco 可用则用，否则 textarea 兜底）── */
    function mountCode(container, value, lang) {
      if (codeCtl) { try { codeCtl.dispose(); } catch (e) {} codeCtl = null; }
      const monacoLang = lang === "node" ? "javascript" : lang === "python" ? "python" : "powershell";
      if (global.monaco && global.monaco.editor) {
        try {
          const ed = global.monaco.editor.create(container, {
            value: value || "",
            language: monacoLang,
            minimap: { enabled: false },
            fontSize: 13,
            automaticLayout: true,
            scrollBeyondLastLine: false,
          });
          codeCtl = { getValue: () => ed.getValue(), dispose: () => ed.dispose() };
          return;
        } catch (e) {}
      }
      container.innerHTML = `<textarea class="ext-code-ta" spellcheck="false"></textarea>`;
      const ta = container.querySelector("textarea");
      ta.value = value || "";
      codeCtl = { getValue: () => ta.value, dispose: () => {} };
    }

    /* ── 渲染 ── */
    function render() {
      root.style.display = "block";
      let body = "";
      if (st.view === "list") body = viewList();
      else if (st.view === "edit") body = viewEdit();
      else if (st.view === "run") body = viewRun();
      root.innerHTML = `<div class="sw-mask"><div class="sw-panel ext-panel">
        <div class="sw-head">
          <div class="sw-title">🧩 扩展组件 <span class="sw-sub">${st.view === "list" ? "自定义指令 · Python / Node / PowerShell" : st.view === "edit" ? (st.edit && st.edit.id ? "编辑组件" : "新建组件") : "试运行"}</span></div>
          <button type="button" class="sw-x" data-x="close">✕</button>
        </div>
        <div class="sw-body ext-body">${body}</div>
      </div></div>`;
      bind();
      if (st.view === "edit") {
        const host = root.querySelector("#ext-code");
        if (host && codeCtl === null) mountCode(host, (st.edit && st.edit.code) || "", (st.edit && st.edit.lang) || "python");
      }
    }

    function viewList() {
      const missing = st.probe
        ? Object.values(st.probe).filter((v) => v && v.ok === false).map((v) => v.label)
        : [];
      const warn = missing.length
        ? `<div class="sw-warn">⚠ 未检测到运行时：${esc(missing.join("、"))}（安装后加入 PATH 即可运行对应扩展）</div>`
        : "";
      const rows = st.items.length
        ? st.items.map((m, i) => `
          <div class="ext-row" data-i="${i}">
            <div class="ext-ic">${esc(m.icon || "🧩")}</div>
            <div class="ext-mid">
              <div class="ext-name">${esc(m.name)}${m.hasScript ? "" : ` <span class="sw-warn" style="margin:0">缺脚本</span>`}</div>
              <div class="ext-meta"><span class="ext-badge">${esc(m.lang)}</span> ${esc(m.description || "")} · 参数 ${(m.inputs || []).length} 个 · 输出 ${esc(m.outputVar || "result")}</div>
            </div>
            <div class="ext-acts">
              <button class="btn sm" data-x="edit" data-i="${i}">编辑</button>
              <button class="btn sm primary" data-x="run" data-i="${i}">试运行</button>
              <button class="btn sm danger" data-x="del" data-i="${i}">删除</button>
            </div>
          </div>`).join("")
        : `<div class="muted" style="padding:26px;text-align:center">还没有扩展组件<br><br>点「＋ 新建组件」用 Python / Node / PowerShell 写你的第一条指令</div>`;
      return `
        ${warn}
        <div class="sw-row">
          <button type="button" class="btn primary" data-x="new">＋ 新建组件</button>
          <span class="sw-muted" style="margin-left:8px">扩展目录：${esc(st.dir || "Documents/CYAgent扩展")}</span>
        </div>
        ${rows}`;
    }

    function viewEdit() {
      const e = st.edit || {};
      const inputs = e.inputs || [];
      return `
        <div class="ext-grid2">
          <div class="sw-row"><div class="sw-label">名称</div>
            <input id="ex-name" value="${esc(e.name || "")}" placeholder="如：生成清单" /></div>
          <div class="sw-row"><div class="sw-label">图标</div>
            <input id="ex-icon" value="${esc(e.icon || "🧩")}" style="width:80px" /></div>
        </div>
        <div class="sw-row"><div class="sw-label">说明</div>
          <input id="ex-desc" value="${esc(e.description || "")}" placeholder="组件用途简述" /></div>
        <div class="ext-grid3">
          <div class="sw-row"><div class="sw-label">语言</div>
            <select id="ex-lang">${LANG_OPTS.map(([v, l]) => `<option value="${v}" ${e.lang === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="sw-row"><div class="sw-label">输出变量</div>
            <input id="ex-out" value="${esc(e.outputVar || "result")}" /></div>
          <div class="sw-row"><div class="sw-label">超时(秒)</div>
            <input id="ex-timeout" type="number" min="3" value="${esc(e.timeout || 30)}" /></div>
        </div>
        <div class="sw-cf-sub">📋 参数表（脚本通过 args.json 的 inputs 读取）</div>
        <table class="sw-table ext-ptable">
          <thead><tr><th>key</th><th>标签</th><th>类型</th><th>默认值</th><th>必填</th><th></th></tr></thead>
          <tbody id="ex-params">
            ${inputs.map((p, i) => `
              <tr data-pi="${i}">
                <td><input data-p="key" value="${esc(p.key || "")}" /></td>
                <td><input data-p="label" value="${esc(p.label || "")}" /></td>
                <td><select data-p="type">${TYPE_OPTS.map((t) => `<option ${p.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></td>
                <td><input data-p="default" value="${esc(p.default != null ? p.default : "")}" /></td>
                <td><input type="checkbox" data-p="required" ${p.required ? "checked" : ""} /></td>
                <td><button class="btn sm ghost" data-x="pdel" data-pi="${i}">删</button></td>
              </tr>`).join("")}
          </tbody>
        </table>
        <div class="sw-row"><button class="btn sm" data-x="padd">＋ 添加参数</button></div>
        <div class="sw-cf-sub">💻 代码（保存后即生效；stdout 打印 ::CYOUT::JSON 输出结果）</div>
        <div id="ext-code" class="ext-code"></div>
        <div class="sw-row" style="margin-top:12px">
          <button class="btn" data-x="back">← 返回</button>
          <button class="btn" data-x="testhere">▶ 试运行</button>
          <button class="btn primary" data-x="save" style="margin-left:auto">💾 保存组件</button>
        </div>`;
    }

    function viewRun() {
      const m = st.runMeta || {};
      const inputs = m.inputs || [];
      const out = st.runOut;
      return `
        <div class="sw-row"><div class="sw-label">组件</div>
          <div class="sw-el ok">✓ ${esc(m.name || "")} <span class="ext-badge">${esc(m.lang || "")}</span></div></div>
        ${inputs.length ? `<div class="sw-cf-sub">📥 参数</div>` : `<div class="sw-muted">该组件没有参数</div>`}
        ${inputs.map((p, i) => `
          <div class="sw-row"><div class="sw-label">${esc(p.label || p.key)}</div>
            ${p.type === "bool"
              ? `<select data-rk="${esc(p.key)}"><option value="true">true</option><option value="false">false</option></select>`
              : `<input data-rk="${esc(p.key)}" value="${esc(st.runInputs[p.key] != null ? st.runInputs[p.key] : (p.default != null ? p.default : ""))}" />`}
          </div>`).join("")}
        <div class="sw-row" style="margin-top:10px">
          <button class="btn" data-x="backedit">← 返回编辑</button>
          <button class="btn primary" data-x="dorun" ${st.runBusy ? "disabled" : ""}>${st.runBusy ? "运行中…" : "▶ 运行"}</button>
        </div>
        ${out ? `
          <div class="sw-cf-sub">📤 输出</div>
          <div class="${out.ok ? "sw-ok" : "sw-warn"}">${out.ok ? "✓" : "✗"} ${esc(out.detail || out.error || "")}${out.took != null ? "（" + out.took + "ms）" : ""}</div>
          ${out.result !== undefined ? `<div class="ext-out"><b>result → ${esc(m.outputVar || "result")}:</b> ${esc(typeof out.result === "object" ? JSON.stringify(out.result) : out.result)}</div>` : ""}
          ${out.vars && Object.keys(out.vars).length ? `<div class="ext-out"><b>vars:</b> ${esc(JSON.stringify(out.vars))}</div>` : ""}
          ${out.stdout ? `<div class="ext-out"><b>stdout:</b><pre>${esc(String(out.stdout).slice(0, 2000))}</pre></div>` : ""}
          ${out.stderr ? `<div class="ext-out"><b>stderr:</b><pre>${esc(String(out.stderr).slice(0, 1000))}</pre></div>` : ""}
        ` : ""}`;
    }

    /* ── 事件 ── */
    function collectEdit() {
      const e = st.edit;
      e.name = root.querySelector("#ex-name").value.trim();
      e.icon = root.querySelector("#ex-icon").value.trim() || "🧩";
      e.description = root.querySelector("#ex-desc").value.trim();
      e.lang = root.querySelector("#ex-lang").value;
      e.outputVar = root.querySelector("#ex-out").value.trim() || "result";
      e.timeout = Math.max(3, Number(root.querySelector("#ex-timeout").value) || 30);
      e.inputs = Array.from(root.querySelectorAll("#ex-params tr")).map((tr) => {
        const q = (k) => tr.querySelector(`[data-p="${k}"]`);
        return {
          key: (q("key").value || "").trim(),
          label: (q("label").value || "").trim(),
          type: q("type").value,
          default: (q("default").value || "").trim(),
          required: q("required").checked,
        };
      }).filter((p) => p.key);
      if (codeCtl) e.code = codeCtl.getValue();
    }

    function bind() {
      root.querySelectorAll("[data-x]").forEach((b) => {
        b.onclick = async () => {
          const x = b.dataset.x;
          if (x === "close") return close();
          if (x === "new") {
            st.edit = {
              name: "", icon: "🧩", description: "", lang: "python",
              inputs: [{ key: "text", label: "文本", type: "text", default: "", required: true }],
              outputVar: "result", timeout: 30, code: "",
            };
            st.edit.code = ""; // 保存时由引擎填模板
            codeCtl = null;
            st.view = "edit";
            return render();
          }
          if (x === "edit") {
            const m = st.items[Number(b.dataset.i)];
            const r = await fc.extRead({ id: m.id });
            st.edit = {
              id: m.id, name: m.name, icon: m.icon || "🧩", description: m.description || "",
              lang: m.lang || "python", inputs: m.inputs || [], outputVar: m.outputVar || "result",
              timeout: m.timeout || 30, code: (r && r.ok && r.code) || "",
            };
            codeCtl = null;
            st.view = "edit";
            return render();
          }
          if (x === "del") {
            const m = st.items[Number(b.dataset.i)];
            if (!confirm(`删除扩展组件「${m.name}」？（脚本文件一并删除）`)) return;
            const r = await fc.extRemove({ id: m.id });
            if (!r || !r.ok) { notify((r && r.error) || "删除失败"); return; }
            await load();
            render();
            return;
          }
          if (x === "run") {
            const m = st.items[Number(b.dataset.i)];
            const r = await fc.extRead({ id: m.id });
            st.runMeta = { ...m, code: (r && r.ok && r.code) || "" };
            st.runInputs = {};
            st.runOut = null;
            st.view = "run";
            codeCtl = null;
            return render();
          }
          if (x === "back") {
            if (codeCtl) { try { codeCtl.dispose(); } catch (e) {} codeCtl = null; }
            await load();
            st.view = "list";
            return render();
          }
          if (x === "padd") {
            collectEdit();
            st.edit.inputs.push({ key: "p" + (st.edit.inputs.length + 1), label: "", type: "text", default: "", required: false });
            codeCtl = null;
            return render();
          }
          if (x === "pdel") {
            collectEdit();
            st.edit.inputs.splice(Number(b.dataset.pi), 1);
            codeCtl = null;
            return render();
          }
          if (x === "save") {
            collectEdit();
            if (!st.edit.name) { notify("请填写组件名称"); return; }
            const r = await fc.extSave(st.edit);
            if (!r || !r.ok) { notify((r && r.error) || "保存失败"); return; }
            st.edit.id = r.meta.id;
            notify("已保存：" + r.meta.name, "ok");
            await load();
            st.view = "list";
            if (codeCtl) { try { codeCtl.dispose(); } catch (e) {} codeCtl = null; }
            return render();
          }
          if (x === "testhere") {
            collectEdit();
            // 未保存也可试运行：先保存草稿
            const r = await fc.extSave(st.edit);
            if (!r || !r.ok) { notify((r && r.error) || "保存失败（试运行需先落盘）"); return; }
            st.edit.id = r.meta.id;
            st.runMeta = { ...r.meta };
            st.runInputs = {};
            st.runOut = null;
            st.view = "run";
            if (codeCtl) { try { codeCtl.dispose(); } catch (e) {} codeCtl = null; }
            return render();
          }
          if (x === "backedit") {
            const m = st.runMeta;
            const r = await fc.extRead({ id: m.id });
            st.edit = {
              id: m.id, name: m.name, icon: m.icon || "🧩", description: m.description || "",
              lang: m.lang || "python", inputs: m.inputs || [], outputVar: m.outputVar || "result",
              timeout: m.timeout || 30, code: (r && r.ok && r.code) || "",
            };
            codeCtl = null;
            st.view = "edit";
            return render();
          }
          if (x === "dorun") {
            const m = st.runMeta;
            const inputs = {};
            root.querySelectorAll("[data-rk]").forEach((el) => {
              inputs[el.dataset.rk] = el.type === "checkbox" ? el.checked : el.value;
            });
            st.runInputs = inputs;
            st.runBusy = true;
            render();
            const r = await fc.extRun({ id: m.id, inputs, vars: {} }).catch((e) => ({ ok: false, error: String(e) }));
            st.runBusy = false;
            st.runOut = r || { ok: false, error: "无返回" };
            return render();
          }
        };
      });
    }

    render();
    load().then(render).catch(() => {});
  }

  global.ExtManager = { open };
})(window);
