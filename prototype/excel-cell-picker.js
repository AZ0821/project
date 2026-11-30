/* ═══════════════════════════════════════════════════════
   E3 · Excel 单元格拾取器：表格预览 → 点格子填地址
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function colName(n) {
    let s = "";
    while (n > 0) {
      n--;
      s = String.fromCharCode(65 + (n % 26)) + s;
      n = Math.floor(n / 26);
    }
    return s;
  }

  /**
   * 打开单元格拾取
   * opts: { wb, sheet, onPick(addr), title }
   */
  function open(opts) {
    const o = opts || {};
    const onPick = o.onPick;
    const state = {
      wb: o.wb || "",
      sheet: o.sheet || "Sheet1",
      grid: null,
      origin: { row: 1, col: 1 },
      loading: true,
      err: "",
    };

    let root = document.getElementById("xl-cell-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "xl-cell-root";
      document.body.appendChild(root);
    }
    root.style.display = "block";

    const close = () => {
      root.style.display = "none";
      root.innerHTML = "";
    };

    async function load() {
      state.loading = true;
      state.err = "";
      render();
      try {
        if (!(window.flowcraft && flowcraft.excelPreview)) {
          state.err = "当前环境不支持表格预览";
          state.loading = false;
          render();
          return;
        }
        const r = await flowcraft.excelPreview({
          wb: state.wb,
          sheet: state.sheet,
          cell: colName(state.origin.col) + state.origin.row,
        });
        if (r && r.ok) {
          state.grid = r.grid || [];
          state.loading = false;
        } else {
          state.err = (r && r.error) || "预览失败";
          state.loading = false;
        }
      } catch (e) {
        state.err = e.message;
        state.loading = false;
      }
      render();
    }

    function render() {
      let body = "";
      if (state.loading) body = `<div class="muted" style="padding:24px">加载中…</div>`;
      else if (state.err) body = `<div class="sw-warn">${esc(state.err)}</div>`;
      else if (state.grid && state.grid.length) {
        const rows = state.grid
          .map((row, ri) => {
            const cells = row
              .map((v, ci) => {
                const addr = colName(state.origin.col + ci) + (state.origin.row + ri);
                return `<td data-addr="${addr}" title="${esc(addr)}">${esc(String(v ?? "").slice(0, 18))}</td>`;
              })
              .join("");
            return `<tr><th class="xl-rowh">${state.origin.row + ri}</th>${cells}</tr>`;
          })
          .join("");
        const head = `<tr><th class="xl-rowh"></th>${state.grid[0]
          .map((_, ci) => `<th>${colName(state.origin.col + ci)}</th>`)
          .join("")}</tr>`;
        body = `<table class="xl-grid">${head}${rows}</table>`;
      } else body = `<div class="muted" style="padding:24px">（空表）</div>`;

      root.innerHTML = `
        <div class="sw-mask">
          <div class="sw-panel">
            <div class="sw-head">
              <div class="sw-title">📍 从表中拾取单元格 <span class="sw-sub">${esc(state.wb || "当前")} · ${esc(state.sheet)}</span></div>
              <button type="button" class="sw-x" data-x="close">✕</button>
            </div>
            <div class="sw-body">
              <div class="sw-row">
                <div class="sw-label">工作表</div>
                <input data-x="sheet" value="${esc(state.sheet)}" style="width:140px" />
                <button type="button" class="btn sm" data-x="go">🔍 查看</button>
                <button type="button" class="btn sm ghost" data-x="prev">◀ 上一块</button>
                <button type="button" class="btn sm ghost" data-x="next">下一块 ▶</button>
              </div>
              ${body}
              <div class="muted" style="margin-top:8px;font-size:12px">点表格中的格子即填入单元格地址</div>
            </div>
            <div class="sw-foot">
              <button type="button" class="btn" data-x="close">取消</button>
            </div>
          </div>
        </div>`;
      bind();
    }

    function bind() {
      root.querySelectorAll("[data-x]").forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.x;
          if (k === "close") return close();
          if (k === "go") {
            state.sheet = (root.querySelector('[data-x="sheet"]') || {}).value || state.sheet;
            load();
            return;
          }
          if (k === "next") {
            state.origin = { row: state.origin.row + 3, col: state.origin.col };
            load();
            return;
          }
          if (k === "prev") {
            state.origin = { row: Math.max(1, state.origin.row - 3), col: state.origin.col };
            load();
            return;
          }
        };
      });
      root.querySelectorAll("[data-addr]").forEach((td) => {
        td.onclick = () => {
          const addr = td.dataset.addr;
          close();
          if (onPick) onPick(addr);
        };
      });
    }

    load();
  }

  global.ExcelCellPicker = { open, colName };
})(window);
