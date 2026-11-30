/* ═══════════════════════════════════════════════════════
   DB9 · SQL 历史/收藏面板
   SqlHistory.open({ value, onApply, onFav })
   ═══════════════════════════════════════════════════════ */
(function () {
  let root = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function fmtTime(ts) {
    try {
      const d = new Date(ts);
      const p = (n) => String(n).padStart(2, "0");
      return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    } catch (_) {
      return "";
    }
  }

  async function load() {
    const fc = window.flowcraft;
    if (!fc || !fc.dbSqlStore) return { history: [], favs: [] };
    try {
      const r = await fc.dbSqlStore({});
      return { history: (r && r.history) || [], favs: (r && r.favs) || [] };
    } catch (_) {
      return { history: [], favs: [] };
    }
  }

  function render(data, currentSql) {
    const favs = data.favs || [];
    const hist = data.history || [];
    const row = (sql, meta, star) => `
      <div class="sqh-row" data-sqh-fill="${esc(sql)}">
        <div class="sqh-meta">${meta}${star ? `<button type="button" class="btn sm ghost" data-sqh-del="${esc(star)}" title="删除收藏">✕</button>` : ""}</div>
        <code class="sqh-sql">${esc(sql)}</code>
      </div>`;
    root.querySelector(".sqh-body").innerHTML = `
      <div class="sqh-sep">⭐ 收藏（${favs.length}）</div>
      ${favs.length
        ? favs.map((f) => row(f.sql, esc(f.name), f.name)).join("")
        : `<div class="sqh-empty">暂无收藏</div>`}
      <div class="sqh-sep">🕘 历史（${hist.length}）</div>
      ${hist.length
        ? hist.map((h) => row(h.sql, `${esc(h.action || "query")}${h.ok === false ? " · ✗" : ""} · ${fmtTime(h.at)}`, "")).join("")
        : `<div class="sqh-empty">暂无历史</div>`}
    `;
  }

  function open(opts) {
    close();
    const currentSql = (opts && opts.value) || "";
    root = document.createElement("div");
    root.className = "sqh-mask";
    root.innerHTML = `
      <div class="sqh-panel">
        <div class="sqh-head">
          <span>🕘 SQL 历史 / 收藏</span>
          <button type="button" class="btn sm ghost" data-sqh-close="1">✕</button>
        </div>
        <div class="sqh-bar">
          <button type="button" class="btn sm" data-sqh-star="1">⭐ 收藏当前SQL</button>
          <button type="button" class="btn sm ghost" data-sqh-clear="1">🧹 清空历史</button>
        </div>
        <div class="sqh-body"></div>
        <div class="sqh-foot">
          <span style="flex:1"></span>
          <button type="button" class="btn sm" data-sqh-close="1">关闭</button>
        </div>
      </div>
    `;
    document.body.appendChild(root);
    render({ history: [], favs: [] }, currentSql);
    load().then((d) => render(d, currentSql));

    root.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      const fillRow = e.target.closest("[data-sqh-fill]");
      const fc = window.flowcraft;
      if (b) {
        if (b.dataset.sqhClose != null) return close();
        if (b.dataset.sqhStar != null) {
          const sql = (opts && opts.value) || "";
          if (!sql.trim()) return;
          const name = prompt("收藏名称（可空）：", sql.trim().slice(0, 20));
          if (name === null) return;
          if (fc && fc.dbSqlStore) await fc.dbSqlStore({ action: "addFav", name, sql });
          render(await load(), currentSql);
          return;
        }
        if (b.dataset.sqhClear != null) {
          if (fc && fc.dbSqlStore) await fc.dbSqlStore({ action: "clearHistory" });
          render(await load(), currentSql);
          return;
        }
        if (b.dataset.sqhDel != null) {
          if (fc && fc.dbSqlStore) await fc.dbSqlStore({ action: "delFav", name: b.dataset.sqhDel });
          render(await load(), currentSql);
          return;
        }
      }
      if (fillRow) {
        const sql = fillRow.getAttribute("data-sqh-fill");
        const fn = opts && opts.onApply;
        close();
        if (typeof fn === "function") fn(sql);
      }
    });
  }

  function close() {
    if (root && root.parentElement) root.parentElement.removeChild(root);
    root = null;
  }

  window.SqlHistory = { open, close };
})();
