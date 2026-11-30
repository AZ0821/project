/* ═══════════════════════════════════════════════════════
   DB1 · 数据库连接可视化配置（按库种动态表单 + 测试连接）
   DbConnect.open({ values, onApply, onClose })
   ═══════════════════════════════════════════════════════ */
(function () {
  const TYPES = [
    { id: "mysql", label: "MySQL", port: 3306 },
    { id: "sqlserver", label: "SQL Server", port: 1433 },
    { id: "oracle", label: "Oracle", port: 1521 },
    { id: "postgresql", label: "PostgreSQL", port: 5432 },
    { id: "sqlite", label: "SQLite", port: 0 },
  ];

  let root = null;
  let state = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function fieldsFor(type) {
    const common = [];
    if (type === "sqlite") {
      return [
        { key: "file", label: "数据库文件", ph: "路径（不存在自动新建）", file: true },
        { key: "readOnly", label: "只读", bool: true },
      ];
    }
    common.push({ key: "host", label: "主机", ph: "localhost" });
    common.push({ key: "port", label: "端口", ph: "端口", num: true });
    if (type === "sqlserver") {
      common.push({ key: "instanceName", label: "实例名（可空）", ph: "SQLEXPRESS" });
      common.push({ key: "auth", label: "认证", select: ["sql", "windows"] });
    }
    if (type === "oracle") {
      common.push({ key: "mode", label: "连接方式", select: ["service", "sid"] });
      common.push({ key: "service", label: "服务名 / SID", ph: "orcl" });
    }
    common.push({ key: "user", label: "用户名", ph: "root" });
    common.push({ key: "password", label: "密码", ph: "密码", pw: true });
    if (type !== "oracle") {
      common.push({ key: "database", label: "数据库", ph: "库名" });
    }
    if (type === "postgresql") {
      common.push({ key: "schema", label: "Schema", ph: "public" });
      common.push({ key: "ssl", label: "SSL", bool: true });
    }
    if (type === "mysql") {
      common.push({ key: "charset", label: "字符集", ph: "utf8mb4" });
    }
    return common;
  }

  function render() {
    const t = state.dbType;
    const typeMeta = TYPES.find((x) => x.id === t) || TYPES[0];
    const rows = fieldsFor(t)
      .map((f) => {
        const v = state[f.key] != null ? state[f.key] : "";
        if (f.bool) {
          return `
            <div class="dbc-row">
              <label>${esc(f.label)}</label>
              <select data-k="${f.key}">
                <option value="false" ${!v || v === "false" ? "selected" : ""}>否</option>
                <option value="true" ${v === true || v === "true" ? "selected" : ""}>是</option>
              </select>
            </div>`;
        }
        if (f.select) {
          return `
            <div class="dbc-row">
              <label>${esc(f.label)}</label>
              <select data-k="${f.key}">
                ${f.select.map((o) => `<option value="${esc(o)}" ${String(v) === o ? "selected" : ""}>${esc(o)}</option>`).join("")}
              </select>
            </div>`;
        }
        const inp = f.pw
          ? `<input data-k="${f.key}" type="password" value="${esc(v)}" placeholder="${esc(f.ph)}" />`
          : f.num
            ? `<input data-k="${f.key}" type="number" value="${esc(v)}" placeholder="${esc(f.ph)}" />`
            : f.file
              ? `<div class="xl-wrap"><input class="xl-input" data-k="${f.key}" value="${esc(v)}" placeholder="${esc(f.ph)}" /><button type="button" class="btn sm" data-dbc-file="1" title="浏览选择文件">📂</button></div>`
              : `<input data-k="${f.key}" value="${esc(v)}" placeholder="${esc(f.ph)}" />`;
        return `
          <div class="dbc-row">
            <label>${esc(f.label)}</label>
            ${inp}
          </div>`;
      })
      .join("");
    root.querySelector(".dbc-body").innerHTML = `
      <div class="dbc-row">
        <label>数据库类型</label>
        <select data-k="dbType">
          ${TYPES.map((x) => `<option value="${x.id}" ${t === x.id ? "selected" : ""}>${x.label}</option>`).join("")}
        </select>
      </div>
      <div class="dbc-sep">${esc(typeLabel(t))} 连接参数</div>
      ${rows}
      <div class="dbc-test" data-dbc-msg="1"></div>
    `;
  }

  function typeLabel(id) {
    const x = TYPES.find((v) => v.id === id);
    return x ? x.label : id;
  }

  function collect() {
    const out = { dbType: state.dbType };
    root.querySelectorAll("[data-k]").forEach((el) => {
      const k = el.dataset.k;
      if (k === "dbType") return;
      out[k] = el.value;
    });
    return out;
  }

  async function doTest() {
    const msg = root.querySelector("[data-dbc-msg]");
    const cfg = collect();
    msg.className = "dbc-test busy";
    msg.textContent = "连接中…";
    try {
      const fc = window.flowcraft;
      const r = await fc.rpaExec("db.test", cfg, {});
      if (r && r.ok) {
        msg.className = "dbc-test ok";
        msg.textContent = "✓ 连接成功" + (r.version ? "（" + String(r.version).slice(0, 60) + "）" : "");
      } else {
        msg.className = "dbc-test err";
        msg.textContent = "✗ " + ((r && r.error) || "连接失败");
      }
    } catch (e) {
      msg.className = "dbc-test err";
      msg.textContent = "✗ " + ((e && e.message) || "连接失败");
    }
  }

  function open(opts) {
    close();
    state = Object.assign({ dbType: "mysql" }, opts && opts.values ? opts.values : {});
    if (state.dbType === "mysql" && !state.port) state.port = 3306;
    root = document.createElement("div");
    root.className = "dbc-mask";
    root.innerHTML = `
      <div class="dbc-panel">
        <div class="dbc-head">
          <span>🗄 数据库连接配置</span>
          <button type="button" class="btn sm ghost" data-dbc-close="1">✕</button>
        </div>
        <div class="dbc-body"></div>
        <div class="dbc-foot">
          <button type="button" class="btn sm" data-dbc-test="1">🔌 测试连接</button>
          <span style="flex:1"></span>
          <button type="button" class="btn sm" data-dbc-close="1">取消</button>
          <button type="button" class="btn sm primary" data-dbc-ok="1">✓ 确定</button>
        </div>
      </div>
    `;
    document.body.appendChild(root);
    render();

    root.addEventListener("change", (e) => {
      const el = e.target;
      if (!el.dataset || !el.dataset.k) return;
      const k = el.dataset.k;
      if (k === "dbType") {
        state.dbType = el.value;
        const d = TYPES.find((x) => x.id === el.value);
        if (d && d.port) state.port = d.port;
        render();
        return;
      }
      state[k] = el.value;
    });
    root.addEventListener("input", (e) => {
      const el = e.target;
      if (el.dataset && el.dataset.k) state[el.dataset.k] = el.value;
    });
    root.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.dbcClose != null) {
        close();
        return;
      }
      if (b.dataset.dbcTest != null) {
        await doTest();
        return;
      }
      if (b.dataset.dbcFile != null) {
        const fc = window.flowcraft;
        if (!fc || !fc.pickFile) return;
        const r = await fc.pickFile({
          mode: "open",
          title: "选择 SQLite 数据库文件",
          filters: [{ name: "数据库", extensions: ["db", "sqlite", "sqlite3"] }, { name: "所有文件", extensions: ["*"] }],
        });
        if (r && r.ok && r.path) {
          state.file = r.path;
          const inp = root.querySelector('[data-k="file"]');
          if (inp) inp.value = r.path;
        }
        return;
      }
      if (b.dataset.dbcOk != null) {
        const cfg = collect();
        const fn = opts && opts.onApply;
        close();
        if (typeof fn === "function") fn(cfg);
      }
    });
  }

  function close() {
    if (root && root.parentElement) root.parentElement.removeChild(root);
    root = null;
    state = null;
  }

  window.DbConnect = { open, close };
})();
