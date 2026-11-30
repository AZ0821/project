/* ═══════════════════════════════════════════════════════
   识别接口配置管理（百度OCR 预设 + 崇宇等自定义 API）
   列表 / 新建 / 编辑（鉴权 + 每任务端点与响应映射）/ 试测
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  function notify(msg, type) {
    if (typeof global.toast === "function") global.toast(msg, type || "warn");
    else console.warn("[ocr-api-manager]", msg);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const TASK_DEFS = [
    ["seal", "公章识别"],
    ["text", "通用文字识别"],
    ["table", "通用表格识别"],
    ["invoice", "发票识别"],
    ["card", "卡证识别"],
  ];
  const AUTH_TYPES = [
    ["none", "无鉴权"],
    ["header", "请求头（Header）"],
    ["bearer", "Bearer Token"],
    ["query", "URL 参数（Query）"],
    ["baidu-token", "百度 OAuth（apiKey/secretKey）"],
  ];
  const IMG_ENC = [
    ["base64", "base64（JSON）"],
    ["file", "文件上传（multipart）"],
    ["url", "路径/URL（JSON）"],
  ];
  const METHODS = ["POST", "GET"];

  function open(opts) {
    const fc = global.flowcraft;
    if (!fc || !fc.ocrApiList) {
      alert("当前环境不支持识别接口配置（需桌面版）");
      return;
    }
    const onChange = opts && opts.onChange;
    let root = document.getElementById("ocr-api-manager-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "ocr-api-manager-root";
      document.body.appendChild(root);
    }

    const st = {
      view: "list", // list | edit
      items: [],
      edit: null,
      testOut: null,
      testBusy: false,
    };

    function close() {
      root.innerHTML = "";
      root.style.display = "none";
      if (onChange) onChange();
    }

    async function load() {
      const r = await fc.ocrApiList();
      st.items = (r && r.ok && r.items) || [];
    }

    function shell(inner) {
      root.style.display = "block";
      root.innerHTML = `
        <div class="sw-mask"><div class="sw-panel ext-panel ocr-panel">
          <div class="sw-head">
            <div class="sw-title">⚙ 识别接口配置 <span class="sw-sub">百度OCR / 崇宇OCR 自定义 API</span></div>
            <button type="button" class="sw-x" data-x="close">✕</button>
          </div>
          <div class="sw-body ext-body">${inner}</div>
        </div></div>`;
    }

    function viewList() {
      return `
        <div class="sw-row">
          <button class="btn primary" data-x="new">＋ 新建自定义接口</button>
          <span class="sw-muted" style="margin-left:8px">配置存于 Documents/CYAgent识别接口/</span>
        </div>
        ${st.items.length === 0 ? `<div class="sw-muted">暂无配置</div>` : `
        <table class="sw-table">
          <thead><tr><th>名称</th><th>类型</th><th>BaseURL</th><th>已定义任务</th><th>凭据</th><th></th></tr></thead>
          <tbody>
            ${st.items.map((p, i) => `
              <tr>
                <td>${esc(p.name)}</td>
                <td>${p.kind === "baidu" ? "百度OCR" : "自定义"}</td>
                <td class="sw-muted">${esc(p.baseURL || "—")}</td>
                <td>${esc((p.taskNames || []).map((t) => (TASK_DEFS.find((d) => d[0] === t) || [t, t])[1]).join("、") || "—")}</td>
                <td>${p.hasKey ? "✓" : `<span class="sw-warn">未填</span>`}</td>
                <td>
                  <button class="btn sm" data-x="edit" data-i="${i}">编辑</button>
                  <button class="btn sm ghost" data-x="test" data-i="${i}">试测</button>
                  ${p.kind !== "baidu" ? `<button class="btn sm ghost" data-x="del" data-i="${i}">删除</button>` : ""}
                </td>
              </tr>`).join("")}
          </tbody>
        </table>`}
        ${st.testOut ? `<div class="${st.testOut.ok ? "sw-ok" : "sw-warn"}" style="margin-top:10px">${st.testOut.ok ? "✓" : "✗"} ${esc(st.testOut.detail || st.testOut.error || "")}${st.testOut.sample ? " · " + esc(JSON.stringify(st.testOut.sample)) : ""}</div>` : ""}`;
    }

    function taskRow(t, def) {
      return `
        <tr data-task="${t}">
          <td>${def[1]}<div class="sw-muted">${t}</div></td>
          <td><input data-t="path" value="${esc(def.path || "")}" placeholder="/ocr/${t}" /></td>
          <td><select data-t="method">${METHODS.map((m) => `<option ${def.method === m ? "selected" : ""}>${m}</option>`).join("")}</select></td>
          <td><input data-t="imgField" value="${esc(def.imgField || "image")}" /></td>
          <td><select data-t="imgEncoding">${IMG_ENC.map(([v, l]) => `<option value="${v}" ${(def.imgEncoding || "base64") === v ? "selected" : ""}>${l}</option>`).join("")}</select></td>
          <td><input data-t="respText" value="${esc(def.respText || "")}" placeholder="$.data.text" /></td>
          <td><input data-t="respFields" value="${esc(def.respFields || "")}" placeholder="$.data.fields" /></td>
          <td><input data-t="respRows" value="${esc(def.respRows || "")}" placeholder="$.data.table" /></td>
          <td><input data-t="extraParams" value="${esc(def.extraParams ? JSON.stringify(def.extraParams) : "")}" placeholder='{"k":"v"}' /></td>
        </tr>`;
    }

    function viewEdit() {
      const e = st.edit;
      const auth = e.auth || { type: "none" };
      const tasks = e.tasks || {};
      return `
        <div class="sw-row"><div class="sw-label">配置名称</div>
          <input id="oa-name" value="${esc(e.name || "")}" placeholder="如：崇宇-发票网关" ${e.kind === "baidu" ? "disabled" : ""} /></div>
        <div class="sw-row"><div class="sw-label">BaseURL</div>
          <input id="oa-base" value="${esc(e.baseURL || "")}" placeholder="https://your-gateway.com" /></div>
        <div class="ext-grid3">
          <div class="sw-row"><div class="sw-label">鉴权方式</div>
            <select id="oa-authtype">${AUTH_TYPES.map(([v, l]) => `<option value="${v}" ${auth.type === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="sw-row"><div class="sw-label">Key / apiKey</div>
            <input id="oa-authkey" value="${esc(auth.key || auth.apiKey || "")}" placeholder="Header名 / apiKey" /></div>
          <div class="sw-row"><div class="sw-label">Value / secretKey</div>
            <input id="oa-authval" value="${esc(auth.value || auth.secretKey || "")}" placeholder="凭据直接填这里" /></div>
        </div>
        <div class="sw-cf-sub">🧩 任务端点与响应映射（JSONPath，如 $.data.text / $.data.table[*]）</div>
        <div class="sw-table-wrap" style="overflow:auto">
        <table class="sw-table ocr-ttable">
          <thead><tr><th>任务</th><th>接口路径</th><th>方法</th><th>图片字段</th><th>图片编码</th><th>文字映射</th><th>字段映射</th><th>表格映射</th><th>附加参数(JSON)</th></tr></thead>
          <tbody>
            ${TASK_DEFS.map(([t, l]) => taskRow(t, tasks[t] || {})).join("")}
          </tbody>
        </table>
        </div>
        <div class="sw-muted" style="margin-top:6px">填了哪个任务的路径，命令里就能用哪个；公章/文字/表格/发票/卡证 五类可混搭不同第三方接口。</div>
        <div class="sw-row" style="margin-top:12px">
          <button class="btn" data-x="back">← 返回</button>
          <button class="btn" data-x="testedit">🔗 试测连通</button>
          <button class="btn primary" data-x="save" style="margin-left:auto">💾 保存配置</button>
        </div>
        ${st.testOut ? `<div class="${st.testOut.ok ? "sw-ok" : "sw-warn"}" style="margin-top:10px">${st.testOut.ok ? "✓" : "✗"} ${esc(st.testOut.detail || st.testOut.error || "")}</div>` : ""}`;
    }

    function collectEdit() {
      const e = st.edit;
      if (e.kind !== "baidu") {
        e.name = root.querySelector("#oa-name").value.trim();
      }
      e.baseURL = root.querySelector("#oa-base").value.trim();
      const at = root.querySelector("#oa-authtype").value;
      const ak = root.querySelector("#oa-authkey").value.trim();
      const av = root.querySelector("#oa-authval").value.trim();
      if (at === "baidu-token") e.auth = { type: at, apiKey: ak, secretKey: av };
      else e.auth = { type: at, key: ak, value: av };
      e.tasks = e.tasks || {};
      root.querySelectorAll(".ocr-ttable tbody tr").forEach((tr) => {
        const t = tr.dataset.task;
        const q = (k) => tr.querySelector(`[data-t="${k}"]`);
        const path = q("path").value.trim();
        if (!path) { delete e.tasks[t]; return; }
        let extra = {};
        const exRaw = q("extraParams").value.trim();
        if (exRaw) {
          try { extra = JSON.parse(exRaw); } catch (_) { extra = {}; }
        }
        e.tasks[t] = {
          path,
          method: q("method").value,
          imgField: q("imgField").value.trim() || "image",
          imgEncoding: q("imgEncoding").value,
          respText: q("respText").value.trim(),
          respFields: q("respFields").value.trim(),
          respRows: q("respRows").value.trim(),
          extraParams: extra,
        };
      });
    }

    function bind() {
      root.querySelectorAll("[data-x]").forEach((b) => {
        b.onclick = async () => {
          const x = b.dataset.x;
          if (x === "close") return close();
          if (x === "new") {
            st.edit = {
              name: "", kind: "custom", baseURL: "",
              auth: { type: "none", key: "", value: "" },
              tasks: {
                text: { path: "/ocr/text", method: "POST", imgField: "image", imgEncoding: "base64", respText: "$.data.text", respFields: "", respRows: "", extraParams: {} },
                seal: { path: "/ocr/seal", method: "POST", imgField: "image", imgEncoding: "base64", respText: "$.data.text", respFields: "$.data.fields", respRows: "", extraParams: {} },
                table: { path: "/ocr/table", method: "POST", imgField: "image", imgEncoding: "base64", respText: "", respFields: "", respRows: "$.data.table", extraParams: {} },
                invoice: { path: "/ocr/invoice", method: "POST", imgField: "image", imgEncoding: "base64", respText: "", respFields: "$.data.fields", respRows: "", extraParams: {} },
                card: { path: "/ocr/card", method: "POST", imgField: "image", imgEncoding: "base64", respText: "", respFields: "$.data.fields", respRows: "", extraParams: {} },
              },
            };
            st.testOut = null;
            st.view = "edit";
            return render();
          }
          if (x === "edit") {
            const m = st.items[Number(b.dataset.i)];
            const r = await fc.ocrApiRead({ name: m.name });
            st.edit = (r && r.ok && r.profile) || { name: m.name, kind: m.kind, baseURL: m.baseURL, auth: {}, tasks: {} };
            st.testOut = null;
            st.view = "edit";
            return render();
          }
          if (x === "del") {
            const m = st.items[Number(b.dataset.i)];
            if (!confirm(`删除识别接口配置「${m.name}」？`)) return;
            const r = await fc.ocrApiRemove({ name: m.name });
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
            const r = await fc.ocrApiSave(st.edit);
            if (!r || !r.ok) { notify((r && r.error) || "保存失败"); return; }
            notify(r.detail || "已保存", "ok");
            st.view = "list";
            await load();
            return render();
          }
          if (x === "test" || x === "testedit") {
            if (x === "testedit") collectEdit();
            const name = x === "test" ? st.items[Number(b.dataset.i)].name : st.edit.name;
            if (x === "testedit" && st.edit) {
              // 未保存的先保存再测
              if (!st.edit.name) { notify("请先填写配置名称"); return; }
              await fc.ocrApiSave(st.edit);
            }
            st.testBusy = true;
            st.testOut = { detail: "测试中…" };
            render();
            const r = await fc.ocrApiTest({ name });
            st.testBusy = false;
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

  global.OcrApiManager = { open };
})(typeof window !== "undefined" ? window : global);
