/* ═══════════════════════════════════════════════════════
   I3 · fx 可视化条件构建器
   行式编辑：左值 | 运算符 | 右值 → 生成表达式字符串
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  const OPS = [
    { v: ">", label: "大于" },
    { v: ">=", label: "大于等于" },
    { v: "<", label: "小于" },
    { v: "<=", label: "小于等于" },
    { v: "==", label: "等于" },
    { v: "!=", label: "不等于" },
    { v: "~", label: "包含" },
    { v: "!~", label: "不包含" },
  ];

  const TYPES = [
    { v: "var", label: "变量" },
    { v: "str", label: "文本" },
    { v: "num", label: "数字" },
    { v: "bool", label: "真假" },
  ];

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /** 解析现有表达式 → 行（尽力而为；复杂表达式保留在高级区） */
  function parseExprToRows(expr) {
    const rows = [];
    const s = String(expr || "").trim();
    if (!s) return rows;
    // 括号/取反/OR = 复杂，交给高级区
    if (/[()!]/.test(s) || /\|\|/.test(s)) return null;
    // 只拆简单 && 连接的比较
    const parts = s.split(/\s*&&\s*/).filter(Boolean);
    for (const p of parts) {
      const m = p.match(/^\s*([^<>=!~&|]+?)\s*(>=|<=|==|!=|!~|~|>|<)\s*([^<>=!~&|]+?)\s*$/);
      if (!m) return null; // 复杂表达式 → 不解析
      const l = m[1].trim();
      const op = m[2];
      const r = m[3].trim();
      rows.push({ left: sideFromText(l), op, right: sideFromText(r) });
    }
    return rows;
  }

  function sideFromText(t) {
    const s = String(t).trim();
    if (/^\$\{[^}]+\}$/.test(s)) return { type: "var", value: s.slice(2, -1) };
    if (/^[A-Za-z_\u4e00-\u9fa5][\w.\u4e00-\u9fa5]*$/.test(s)) return { type: "var", value: s };
    if (/^-?\d+(\.\d+)?$/.test(s)) return { type: "num", value: s };
    if (/^".*"$/.test(s) || /^'.*'$/.test(s)) return { type: "str", value: s.slice(1, -1) };
    if (s === "true" || s === "false") return { type: "bool", value: s };
    return { type: "str", value: s };
  }

  function sideToExpr(side) {
    if (!side) return '""';
    if (side.type === "var") return "${" + String(side.value || "").trim() + "}";
    if (side.type === "num") return String(Number(side.value) || 0);
    if (side.type === "bool") return side.value === "true" || side.value === true ? "true" : "false";
    return JSON.stringify(String(side.value ?? ""));
  }

  function rowsToExpr(rows, mode, not) {
    const sep = mode === "any" ? " || " : " && ";
    const body = (rows || [])
      .map((r) => `${sideToExpr(r.left)} ${r.op} ${sideToExpr(r.right)}`)
      .join(sep);
    const expr = body || "true";
    return not ? `!(${expr})` : expr;
  }

  /**
   * 打开构建器
   * opts: { expr, vars, onApply(expr), title }
   */
  function open(opts) {
    const o = opts || {};
    const onApply = o.onApply;
    const vars = o.vars || {};
    const varNames = Object.keys(vars);

    // 初始行
    let rows = parseExprToRows(o.expr || "");
    let complex = false;
    if (!rows) {
      complex = true;
      rows = [{ left: { type: "var", value: "" }, op: "==", right: { type: "str", value: "" } }];
    }
    if (!rows.length) {
      rows = [{ left: { type: "var", value: "" }, op: "==", right: { type: "str", value: "" } }];
    }
    let mode = "all";
    let not = false;
    if (o.expr && /\|\|/.test(o.expr) && !/&&/.test(o.expr)) mode = "any";
    if (o.expr && /^\!\(/.test(o.expr)) not = true;

    let root = document.getElementById("fx-cond-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "fx-cond-root";
      document.body.appendChild(root);
    }
    root.style.display = "block";

    const close = () => {
      root.style.display = "none";
      root.innerHTML = "";
    };

    function render() {
      const expr = rowsToExpr(rows, mode, not);
      let evalHtml = "";
      if (global.CondEngine) {
        const r = global.CondEngine.evaluate(expr, vars);
        evalHtml = r.ok
          ? `<span class="fxc-eval ${r.result ? "ok" : ""}">${r.result ? "✓ 条件为真" : "✗ 条件为假"}</span>`
          : `<span class="fxc-eval warn">⚠ ${esc(r.error || "解析失败")}</span>`;
      }

      root.innerHTML = `
        <div class="fxc-mask">
          <div class="fxc-panel">
            <div class="fxc-head">
              <div class="fxc-title">⚙ 条件构建器 ${o.title ? `<span class="fxc-sub">${esc(o.title)}</span>` : ""}</div>
              <button type="button" class="sw-x" data-fx="close">✕</button>
            </div>
            <div class="fxc-body">
              <div class="fxc-modes">
                <label><input type="radio" name="fxc-mode" value="all" ${mode === "all" ? "checked" : ""}/> 全部满足 (AND)</label>
                <label><input type="radio" name="fxc-mode" value="any" ${mode === "any" ? "checked" : ""}/> 任一满足 (OR)</label>
                <label class="fxc-not"><input type="checkbox" data-fx="not" ${not ? "checked" : ""}/> 整体取反</label>
              </div>
              ${complex ? `<div class="fxc-warn">现有表达式较复杂，未完全解析；可在「高级」中直接编辑</div>` : ""}
              <div class="fxc-rows">
                ${rows.map((r, i) => `
                  <div class="fxc-row">
                    <select data-fxl="${i}">
                      ${TYPES.map((t) => `<option value="${t.v}" ${r.left.type === t.v ? "selected" : ""}>${t.label}</option>`).join("")}
                    </select>
                    <input data-fxl-val="${i}" value="${esc(r.left.value)}" placeholder="${r.left.type === "var" ? "变量名" : "值"}" list="fxc-vars"/>
                    <select data-fxop="${i}">
                      ${OPS.map((t) => `<option value="${t.v}" ${r.op === t.v ? "selected" : ""}>${t.label}</option>`).join("")}
                    </select>
                    <select data-fxr="${i}">
                      ${TYPES.map((t) => `<option value="${t.v}" ${r.right.type === t.v ? "selected" : ""}>${t.label}</option>`).join("")}
                    </select>
                    <input data-fxr-val="${i}" value="${esc(r.right.value)}" placeholder="值" list="fxc-vars"/>
                    <button type="button" class="btn sm ghost" data-fx-del="${i}">✕</button>
                  </div>
                `).join("")}
              </div>
              <datalist id="fxc-vars">${varNames.map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>
              <div class="fxc-actions">
                <button type="button" class="btn sm" data-fx="addrule">+ 添加条件</button>
              </div>
              <div class="fxc-preview">
                <div class="fxc-label">表达式预览</div>
                <code class="fxc-expr">${esc(expr)}</code>
                <div class="fxc-eval-row">${evalHtml}</div>
              </div>
              <details class="fxc-adv">
                <summary>高级：直接编辑表达式</summary>
                <textarea data-fx="raw" rows="3">${esc(o.expr || "")}</textarea>
                <div class="muted" style="font-size:12px;margin-top:4px">支持 \${var}、&gt; &lt; == != ~ 包含、&amp;&amp; || ! 括号、contains() 等</div>
              </details>
            </div>
            <div class="fxc-foot">
              <button type="button" class="btn" data-fx="close">取消</button>
              <button type="button" class="btn primary" data-fx="apply">应用条件</button>
            </div>
          </div>
        </div>`;
      bind();
    }

    function bind() {
      root.querySelectorAll("[data-fx]").forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.fx;
          if (k === "close") return close();
          if (k === "addrule") {
            rows.push({ left: { type: "var", value: "" }, op: "==", right: { type: "str", value: "" } });
            render();
            return;
          }
          if (k === "apply") {
            const raw = root.querySelector('[data-fx="raw"]');
            const rawVal = raw && raw.value.trim();
            // 有行数据时以行为准；高级区改动过则用高级区
            const built = rowsToExpr(rows, mode, not);
            const use = rawVal && rawVal !== String(o.expr || "").trim() && complex ? rawVal : built || rawVal;
            close();
            if (onApply) onApply(use || "true");
            return;
          }
        };
      });
      root.querySelector('[data-fx="not"]')?.addEventListener("change", (e) => {
        not = e.target.checked;
        render();
      });
      root.querySelectorAll('input[name="fxc-mode"]').forEach((r) => {
        r.onchange = () => {
          mode = r.value;
          render();
        };
      });
      root.querySelectorAll("[data-fx-del]").forEach((b) => {
        b.onclick = () => {
          rows.splice(Number(b.dataset.fxDel), 1);
          if (!rows.length) rows.push({ left: { type: "var", value: "" }, op: "==", right: { type: "str", value: "" } });
          render();
        };
      });
      const syncSide = (selName, valName, key) => {
        root.querySelectorAll(`[data-${selName}]`).forEach((s) => {
          s.onchange = () => {
            const i = Number(s.getAttribute(`data-${selName}`));
            if (rows[i]) rows[i][key].type = s.value;
            render();
          };
        });
        root.querySelectorAll(`[data-${valName}]`).forEach((s) => {
          s.onchange = () => {
            const i = Number(s.getAttribute(`data-${valName}`));
            if (rows[i]) rows[i][key].value = s.value;
            render();
          };
        });
      };
      syncSide("fxl", "fxl-val", "left");
      syncSide("fxr", "fxr-val", "right");
      root.querySelectorAll("[data-fxop]").forEach((s) => {
        s.onchange = () => {
          const i = Number(s.getAttribute("data-fxop"));
          if (rows[i]) rows[i].op = s.value;
          render();
        };
      });
    }

    render();
  }

  global.CondBuilder = { open, rowsToExpr, parseExprToRows };
})(window);
