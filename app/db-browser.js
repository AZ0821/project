/* ═══════════════════════════════════════════════════════
   DB10 · 数据库表结构浏览器（表/字段/索引）
   DbBrowser.open({ conn, conns, mode, onPickTable, onSql })
   mode: "view" 纯浏览 | "table" 选表回填 | "sql" 生成 SELECT 回填
   ═══════════════════════════════════════════════════════ */
(function () {
  let root = null;
  let state = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  async function fetchSchema(conn, table) {
    const fc = window.flowcraft;
    if (!fc || !fc.dbSchema) return { ok: false, error: "桌面端未提供表结构接口" };
    try {
      return await fc.dbSchema({ conn, table: table || "" });
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  }

  async function fetchData() {
    const fc = window.flowcraft;
    if (!fc || !fc.dbTableData) return { ok: false, error: "桌面端未提供表数据接口" };
    try {
      return await fc.dbTableData({
        conn: state.conn,
        table: state.table,
        page: state.page,
        pageSize: state.pageSize,
        sortBy: state.sortBy,
        sortDir: state.sortDir,
        where: state.where || "",
      });
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  }

  function renderTables() {
    const tables = state.tables || [];
    return tables.map((t) => `
      <div class="dbb-trow ${state.table === t.name ? "active" : ""}" data-dbb-table="${esc(t.name)}">
        <span class="dbb-tname">▦ ${esc(t.name)}</span>
        <span class="dbb-tmeta">${t.engine ? esc(t.engine) : ""}${t.rowCount != null ? " · " + esc(String(t.rowCount)) + " 行" : ""}</span>
      </div>
    `).join("") || `<div class="dbb-empty">无表</div>`;
  }

  function renderDetail() {
    const cols = state.columns || [];
    const idxs = state.indexes || [];
    if (!state.table) return `<div class="dbb-empty">← 选择一张表查看结构</div>`;
    const tabBtns = `
      <div class="dbb-tabs">
        <button type="button" class="dbb-tab ${state.tab === "schema" ? "active" : ""}" data-dbb-tab="schema">🧬 结构</button>
        <button type="button" class="dbb-tab ${state.tab === "data" ? "active" : ""}" data-dbb-tab="data">📄 数据</button>
      </div>`;
    const head = `
      <div class="dbb-dhead">
        <b>${esc(state.table)}</b>
        ${state.mode === "table" ? `<button type="button" class="btn sm primary" data-dbb-usetable="1">✓ 选用此表</button>` : ""}
        ${state.mode === "sql" || state.mode === "view" ? `<button type="button" class="btn sm primary" data-dbb-gensql="1">⚡ 生成 SELECT</button>` : ""}
      </div>`;
    if (state.tab === "data") return head + tabBtns + renderData();
    const colRows = cols.map((c) => `
      <tr>
        <td>${esc(c.name)}</td>
        <td class="dbb-type">${esc(c.type)}</td>
        <td>${c.nullable ? "✓" : ""}</td>
        <td>${c.key ? `<b>${esc(c.key)}</b>` : ""}</td>
        <td>${esc(c.default == null ? "" : c.default)}</td>
        <td>${esc(c.comment || "")}</td>
      </tr>`).join("");
    const idxRows = idxs.map((x) => `
      <tr>
        <td>${esc(x.name)}</td>
        <td>${esc(x.column || "")}</td>
        <td>${x.unique ? "✓" : ""}</td>
        <td>${x.primary ? "🔑" : ""}</td>
      </tr>`).join("");
    return head + tabBtns + `
      <div class="dbb-sep">🧬 字段（${cols.length}）</div>
      <table class="dbb-table">
        <thead><tr><th>字段</th><th>类型</th><th>可空</th><th>键</th><th>默认</th><th>注释</th></tr></thead>
        <tbody>${colRows || `<tr><td colspan="6">无字段</td></tr>`}</tbody>
      </table>
      <div class="dbb-sep">🔑 索引（${idxs.length}）</div>
      <table class="dbb-table">
        <thead><tr><th>名称</th><th>列</th><th>唯一</th><th>主键</th></tr></thead>
        <tbody>${idxRows || `<tr><td colspan="4">无索引</td></tr>`}</tbody>
      </table>
    `;
  }

  function pkCol() {
    const cols = state.columns || [];
    return cols.find((c) => c.key === "PRI" || c.primary) || cols[0] || null;
  }

  /** 行 → WHERE 定位串（主键优先） */
  function rowWhere(row) {
    const pk = pkCol();
    if (!pk || row[pk.name] == null) return "";
    const v = row[pk.name];
    const lit = typeof v === "number" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
    return `${pk.name}=${lit}`;
  }

  function renderEditForm() {
    const ed = state.editing;
    if (!ed) return "";
    const cols = state.columns || [];
    const rows = cols.map((c) => `
      <div class="dbb-erow">
        <label>${esc(c.name)}${c.key === "PRI" ? " 🔑" : ""}</label>
        <input data-dbb-ev="${esc(c.name)}" value="${esc(ed.values[c.name] == null ? "" : ed.values[c.name])}" ${ed.mode === "update" && c.key === "PRI" ? "disabled" : ""} />
      </div>`).join("");
    return `
      <div class="dbb-eform">
        <div class="dbb-sep">${ed.mode === "insert" ? "➕ 新增行" : "🖊 修改行"}</div>
        ${rows}
        <div class="dbb-eact">
          <button type="button" class="btn sm primary" data-dbb-esave="1">✓ 保存</button>
          <button type="button" class="btn sm" data-dbb-ecancel="1">取消</button>
          ${ed.err ? `<span class="dbb-err">${esc(ed.err)}</span>` : ""}
        </div>
      </div>`;
  }

  function renderData() {
    const rows = state.dataRows || [];
    const cols = state.dataCols && state.dataCols.length
      ? state.dataCols
      : rows.length ? Object.keys(rows[0]) : [];
    const th = cols.map((c) => {
      const isSorted = state.sortBy === c;
      return `<th class="dbb-sort ${isSorted ? "active" : ""}" data-dbb-sort="${esc(c)}">${esc(c)} ${isSorted ? (state.sortDir === "desc" ? "▼" : "▲") : "↕"}</th>`;
    }).join("");
    const tr = rows.map((r, i) => `<tr>${cols.map((c) => `<td>${esc(r[c] == null ? "" : r[c])}</td>`).join("")}<td class="dbb-ops"><button type="button" class="btn sm" data-dbb-editrow="${i}" title="修改">✎</button><button type="button" class="btn sm ghost" data-dbb-delrow="${i}" title="删除">✕</button></td></tr>`).join("");
    const page = state.dataPage || 1;
    const pages = state.dataPages || 1;
    return `
      <div class="dbb-pager">
        <button type="button" class="btn sm" data-dbb-page="prev" ${page <= 1 ? "disabled" : ""}>← 上一页</button>
        <span class="dbb-pinfo">第 ${page} / ${pages} 页 · 共 ${state.dataTotal || 0} 行</span>
        <button type="button" class="btn sm" data-dbb-page="next" ${page >= pages ? "disabled" : ""}>下一页 →</button>
        <label>每页</label>
        <select data-dbb-psize="1">
          ${[10, 20, 50, 100].map((n) => `<option value="${n}" ${n === state.pageSize ? "selected" : ""}>${n}</option>`).join("")}
        </select>
        <button type="button" class="btn sm primary" data-dbb-addrow="1">➕ 新增行</button>
      </div>
      ${renderEditForm()}
      <table class="dbb-table">
        <thead><tr>${th || "<th>无数据</th>"}<th>操作</th></tr></thead>
        <tbody>${tr || `<tr><td colspan="${Math.max(cols.length + 1, 2)}">（空）</td></tr>`}</tbody>
      </table>
    `;
  }

  function render() {
    root.querySelector(".dbb-body").innerHTML = `
      <div class="dbb-cols">
        <div class="dbb-left">
          <div class="dbb-sep">🗂 表（${(state.tables || []).length}）</div>
          ${renderTables()}
        </div>
        <div class="dbb-right">${renderDetail()}</div>
      </div>
      <div class="dbb-msg" data-dbb-msg="1"></div>
    `;
  }

  async function selectTable(name) {
    state.table = name;
    state.page = 1;
    state.sortBy = "";
    state.sortDir = "asc";
    state.dataRows = [];
    render();
    const r = await fetchSchema(state.conn, name);
    if (r && r.ok) {
      state.columns = r.columns || [];
      state.indexes = r.indexes || [];
    } else {
      state.columns = [];
      state.indexes = [];
      const msg = root.querySelector("[data-dbb-msg]");
      if (msg) msg.textContent = "✗ " + ((r && r.error) || "读取结构失败");
    }
    render();
    if (state.tab === "data") await loadPage();
  }

  async function loadPage() {
    const msg = root.querySelector("[data-dbb-msg]");
    if (msg) msg.textContent = "加载数据…";
    const r = await fetchData();
    if (!root) return;
    if (r && r.ok) {
      state.dataRows = r.rows || [];
      state.dataCols = r.columns || [];
      state.dataTotal = r.total || 0;
      state.dataPages = r.pages || 1;
      state.dataPage = r.page || 1;
      if (msg) msg.textContent = "";
    } else {
      state.dataRows = [];
      if (msg) msg.textContent = "✗ " + ((r && r.error) || "读取数据失败");
    }
    render();
  }

  function genSelect() {
    const t = state.table;
    if (!t) return "";
    const cols = (state.columns || []).map((c) => c.name);
    const colSql = cols.length ? cols.map((c) => "`" + String(c).replace(/`/g, "``") + "`").join(", ") : "*";
    return `SELECT ${colSql} FROM \`${String(t).replace(/`/g, "``")}\` LIMIT 100`;
  }

  function open(opts) {
    close();
    state = {
      conn: (opts && opts.conn) || "",
      conns: (opts && opts.conns) || [],
      mode: (opts && opts.mode) || "view",
      tables: [], columns: [], indexes: [], table: (opts && opts.table) || "",
      tab: "schema", page: 1, pageSize: 20, sortBy: "", sortDir: "asc",
      dataRows: [], dataCols: [], dataTotal: 0, dataPages: 1, dataPage: 1,
      editing: null,
    };
    root = document.createElement("div");
    root.className = "dbb-mask";
    root.innerHTML = `
      <div class="dbb-panel">
        <div class="dbb-head">
          <span>🗂 数据库表结构</span>
          <button type="button" class="btn sm ghost" data-dbb-close="1">✕</button>
        </div>
        <div class="dbb-bar">
          <label>连接</label>
          <select data-dbb-conn="1">
            ${(state.conns.length ? state.conns : [{ name: state.conn }]).map((c) =>
              `<option value="${esc(c.name)}" ${c.name === state.conn ? "selected" : ""}>${esc(c.name)}${c.type ? " · " + esc(c.type) : ""}</option>`
            ).join("")}
          </select>
          <button type="button" class="btn sm" data-dbb-refresh="1">↻ 刷新</button>
        </div>
        <div class="dbb-body"></div>
        <div class="dbb-foot">
          <span style="flex:1"></span>
          <button type="button" class="btn sm" data-dbb-close="1">关闭</button>
        </div>
      </div>
    `;
    document.body.appendChild(root);
    render();
    refresh();

    root.addEventListener("change", async (e) => {
      const el = e.target;
      if (!el || !el.dataset) return;
      if (el.dataset.dbbConn != null) {
        state.conn = el.value;
        state.table = "";
        state.columns = [];
        state.indexes = [];
        state.dataRows = [];
        await refresh();
      }
      if (el.dataset.dbbPsize != null) {
        state.pageSize = Number(el.value) || 20;
        state.page = 1;
        await loadPage();
      }
    });
    root.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      const trow = e.target.closest("[data-dbb-table]");
      const sortTh = e.target.closest("[data-dbb-sort]");
      if (b) {
        if (b.dataset.dbbClose != null) return close();
        if (b.dataset.dbbRefresh != null) return refresh();
        if (b.dataset.dbbTab != null) {
          state.tab = b.dataset.dbbTab;
          render();
          if (state.tab === "data" && state.table) await loadPage();
          return;
        }
        if (b.dataset.dbbPage != null) {
          if (b.dataset.dbbPage === "prev") state.page = Math.max(1, (state.dataPage || 1) - 1);
          else state.page = Math.min(state.dataPages || 1, (state.dataPage || 1) + 1);
          await loadPage();
          return;
        }
        if (b.dataset.dbbAddrow != null) {
          const vals = {};
          (state.columns || []).forEach((c) => (vals[c.name] = ""));
          state.editing = { mode: "insert", values: vals, err: "" };
          render();
          return;
        }
        if (b.dataset.dbbEditrow != null) {
          const i = Number(b.dataset.dbbEditrow);
          const row = (state.dataRows || [])[i];
          if (row) {
            state.editing = { mode: "update", values: { ...row }, where: rowWhere(row), err: "" };
            render();
          }
          return;
        }
        if (b.dataset.dbbDelrow != null) {
          const i = Number(b.dataset.dbbDelrow);
          const row = (state.dataRows || [])[i];
          if (!row) return;
          const w = rowWhere(row);
          if (!w) return;
          if (!confirm(`确认删除该行？\n${w}`)) return;
          const fc = window.flowcraft;
          const r = fc && fc.dbEditRow ? await fc.dbEditRow({ action: "delete", conn: state.conn, table: state.table, where: w }) : { ok: false, error: "无编辑接口" };
          const msg = root.querySelector("[data-dbb-msg]");
          if (r && r.ok) {
            await loadPage();
            // render() 会重建 body 内的 msg 节点——必须重新查询
            const msg2 = root && root.querySelector("[data-dbb-msg]");
            if (msg2) msg2.textContent = `✓ 已删除 ${r.rows} 行`;
          } else if (msg) {
            msg.textContent = "✗ " + ((r && r.error) || "删除失败");
          }
          return;
        }
        if (b.dataset.dbbEcancel != null) {
          state.editing = null;
          render();
          return;
        }
        if (b.dataset.dbbEsave != null) {
          const ed = state.editing;
          if (!ed) return;
          // 收集表单值
          root.querySelectorAll("[data-dbb-ev]").forEach((el) => {
            ed.values[el.dataset.dbbEv] = el.value;
          });
          const fc = window.flowcraft;
          let r = null;
          if (ed.mode === "insert") {
            r = fc && fc.dbEditRow ? await fc.dbEditRow({ action: "insert", conn: state.conn, table: state.table, values: ed.values }) : { ok: false, error: "无编辑接口" };
          } else {
            const sets = {};
            Object.keys(ed.values).forEach((k) => {
              const pk = pkCol();
              if (pk && k === pk.name && pk.key === "PRI") return;
              sets[k] = ed.values[k];
            });
            r = fc && fc.dbEditRow ? await fc.dbEditRow({ action: "update", conn: state.conn, table: state.table, values: sets, where: ed.where }) : { ok: false, error: "无编辑接口" };
          }
          const msg = root.querySelector("[data-dbb-msg]");
          if (r && r.ok) {
            const okMsg = ed.mode === "insert" ? `✓ 已新增（id=${r.insertId != null ? r.insertId : "-"}）` : `✓ 已修改 ${r.rows} 行`;
            state.editing = null;
            await loadPage();
            // render() 会重建 body 内的 msg 节点——必须重新查询
            const msg2 = root && root.querySelector("[data-dbb-msg]");
            if (msg2) msg2.textContent = okMsg;
          } else {
            ed.err = (r && r.error) || "保存失败";
            render();
          }
          return;
        }
        if (b.dataset.dbbUsetable != null) {
          const fn = opts && opts.onPickTable;
          const t = state.table;
          close();
          if (typeof fn === "function" && t) fn(t);
          return;
        }
        if (b.dataset.dbbGensql != null) {
          const sql = genSelect();
          const fn = opts && opts.onSql;
          if (typeof fn === "function" && sql) {
            fn(sql);
            close();
          } else if (sql) {
            try { await navigator.clipboard.writeText(sql); } catch (_) {}
            const msg = root.querySelector("[data-dbb-msg]");
            if (msg) msg.textContent = "✓ SELECT 已复制到剪贴板";
          }
          return;
        }
      }
      if (sortTh) {
        const col = sortTh.getAttribute("data-dbb-sort");
        if (state.sortBy === col) {
          state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        } else {
          state.sortBy = col;
          state.sortDir = "asc";
        }
        state.page = 1;
        await loadPage();
        return;
      }
      if (trow) {
        await selectTable(trow.getAttribute("data-dbb-table"));
      }
    });

    async function refresh() {
      const msg = root.querySelector("[data-dbb-msg]");
      if (msg) msg.textContent = "加载中…";
      const r = await fetchSchema(state.conn, state.table);
      if (!root) return;
      if (r && r.ok) {
        state.tables = r.tables || [];
        if (state.table) {
          state.columns = r.columns || [];
          state.indexes = r.indexes || [];
        }
        if (msg) msg.textContent = "";
      } else if (msg) {
        msg.textContent = "✗ " + ((r && r.error) || "加载失败");
      }
      render();
    }
  }

  function close() {
    if (root && root.parentElement) root.parentElement.removeChild(root);
    root = null;
    state = null;
  }

  window.DbBrowser = { open, close };
})();
