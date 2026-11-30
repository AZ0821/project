/* ═══════════════════════════════════════════════════════
   DB20 · SQL 运行面板（输入 SQL → 选连接 → 运行 → 结果网格）
   SqlRunner.open({ conn, conns, sql, onApply })
   ═══════════════════════════════════════════════════════ */
(function () {
  let root = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function renderResult(state) {
    const rows = state.rows || [];
    const cols = state.cols && state.cols.length ? state.cols : (rows.length ? Object.keys(rows[0]) : []);
    const tr = rows.slice(0, 200).map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c] == null ? "" : r[c])}</td>`).join("")}</tr>`).join("");
    return `
      <div class="sqh-sep">结果（${rows.length} 行${rows.length > 200 ? "，仅显示前 200" : ""}）</div>
      ${cols.length ? `
        <table class="dbb-table">
          <thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
          <tbody>${tr || `<tr><td colspan="${cols.length}">（空）</td></tr>`}</tbody>
        </table>` : `<div class="dbb-empty">（无结果）</div>`}
    `;
  }

  function open(opts) {
    close();
    const state = {
      conn: (opts && opts.conn) || "",
      conns: (opts && opts.conns) || [],
      sql: (opts && opts.sql) || "",
      rows: [], cols: [], info: "", err: "",
    };
    root = document.createElement("div");
    root.className = "sqh-mask";
    root.innerHTML = `
      <div class="sqr-panel">
        <div class="sqh-head">
          <span>▶ SQL 运行器</span>
          <button type="button" class="btn sm ghost" data-sqr-close="1">✕</button>
        </div>
        <div class="sqr-bar">
          <label>连接</label>
          <select data-sqr-conn="1">
            ${(state.conns.length ? state.conns : [{ name: state.conn || "（未连接）" }]).map((c) =>
              `<option value="${esc(c.name)}" ${c.name === state.conn ? "selected" : ""}>${esc(c.name)}${c.type ? " · " + esc(c.type) : ""}</option>`
            ).join("")}
          </select>
          <button type="button" class="btn sm primary" data-sqr-run="1">▶ 运行</button>
          <button type="button" class="btn sm" data-sqr-script="1">📜 跑脚本</button>
          <button type="button" class="btn sm" data-sqr-star="1">⭐ 收藏</button>
          <button type="button" class="btn sm ghost" data-sqr-use="1">↩ 回填SQL</button>
        </div>
        <textarea class="sqr-sql" data-sqr-sql="1" placeholder="输入 SQL（支持 \${变量}）">${esc(state.sql)}</textarea>
        <div class="sqr-msg" data-sqr-msg="1"></div>
        <div class="sqr-body" data-sqr-body="1">${renderResult(state)}</div>
        <div class="sqh-foot">
          <span style="flex:1"></span>
          <button type="button" class="btn sm" data-sqr-close="1">关闭</button>
        </div>
      </div>
    `;
    document.body.appendChild(root);

    root.addEventListener("change", (e) => {
      const el = e.target;
      if (el && el.dataset && el.dataset.sqrConn != null) state.conn = el.value;
      if (el && el.dataset && el.dataset.sqrSql != null) state.sql = el.value;
    });
    root.addEventListener("input", (e) => {
      const el = e.target;
      if (el && el.dataset && el.dataset.sqrSql != null) state.sql = el.value;
    });
    root.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const msg = root.querySelector("[data-sqr-msg]");
      const body = root.querySelector("[data-sqr-body]");
      const fc = window.flowcraft;
      if (b.dataset.sqrClose != null) return close();
      if (b.dataset.sqrRun != null || b.dataset.sqrScript != null) {
        const isScript = b.dataset.sqrScript != null;
        const sql = (root.querySelector("[data-sqr-sql]") || {}).value || state.sql || "";
        if (!sql.trim()) {
          if (msg) msg.textContent = "✗ 请输入 SQL";
          return;
        }
        if (!fc || !fc.rpaExec) {
          if (msg) msg.textContent = "✗ 桌面端不可用";
          return;
        }
        if (msg) msg.textContent = "执行中…";
        try {
          const r = await fc.rpaExec(isScript ? "db.runScript" : "db.query", isScript
            ? { conn: state.conn, source: sql, var: "qr" }
            : { conn: state.conn, sql, var: "qr" }, {});
          if (r && r.ok) {
            if (isScript) {
              state.rows = r.vars && r.vars.qr ? r.vars.qr : [];
              state.cols = state.rows.length ? Object.keys(state.rows[0]) : [];
              if (msg) msg.textContent = `✓ 脚本 ${r.vars && r.vars.qr_ok}/${r.vars && r.vars.qr_count} 条成功`;
            } else {
              state.rows = r.vars && r.vars.qr ? r.vars.qr : [];
              state.cols = r.vars && r.vars.qr_columns ? r.vars.qr_columns : [];
              if (msg) msg.textContent = `✓ ${state.rows.length} 行`;
            }
            if (body) body.innerHTML = renderResult(state);
          } else {
            if (msg) msg.textContent = "✗ " + ((r && r.error) || "执行失败");
          }
        } catch (err) {
          if (msg) msg.textContent = "✗ " + ((err && err.message) || "执行异常");
        }
        return;
      }
      if (b.dataset.sqrStar != null) {
        const sql = (root.querySelector("[data-sqr-sql]") || {}).value || state.sql || "";
        if (!sql.trim()) return;
        const name = prompt("收藏名称（可空）：", sql.trim().slice(0, 20));
        if (name === null) return;
        if (fc && fc.dbSqlStore) await fc.dbSqlStore({ action: "addFav", name, sql });
        if (msg) msg.textContent = "⭐ 已收藏";
        return;
      }
      if (b.dataset.sqrUse != null) {
        const sql = (root.querySelector("[data-sqr-sql]") || {}).value || state.sql || "";
        const fn = opts && opts.onApply;
        close();
        if (typeof fn === "function" && sql) fn(sql);
        return;
      }
    });
  }

  function close() {
    if (root && root.parentElement) root.parentElement.removeChild(root);
    root = null;
  }

  window.SqlRunner = { open, close };
})();
