/* ═══════════════════════════════════════════════════════
   E3 · Excel fx 公式构建器：函数库 + 参数 → =SUM(A1:A10)
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  const FUNCS = [
    { fn: "SUM", label: "求和 SUM", args: ["区域"], sample: "SUM(A1:A10)" },
    { fn: "AVERAGE", label: "平均 AVERAGE", args: ["区域"], sample: "AVERAGE(A1:A10)" },
    { fn: "COUNT", label: "计数 COUNT", args: ["区域"], sample: "COUNT(A1:A10)" },
    { fn: "MAX", label: "最大 MAX", args: ["区域"], sample: "MAX(A1:A10)" },
    { fn: "MIN", label: "最小 MIN", args: ["区域"], sample: "MIN(A1:A10)" },
    { fn: "IF", label: "条件 IF", args: ["条件", "真值", "假值"], sample: "IF(A1>100,\"高\",\"低\")" },
    { fn: "VLOOKUP", label: "垂直查找 VLOOKUP", args: ["查找值", "区域", "列号"], sample: "VLOOKUP(A1,B:D,2,0)" },
    { fn: "CONCATENATE", label: "拼接 CONCAT", args: ["值1", "值2"], sample: "CONCATENATE(A1,B1)" },
    { fn: "LEFT", label: "左截取 LEFT", args: ["文本", "位数"], sample: "LEFT(A1,3)" },
    { fn: "RIGHT", label: "右截取 RIGHT", args: ["文本", "位数"], sample: "RIGHT(A1,3)" },
    { fn: "ROUND", label: "四舍五入 ROUND", args: ["数值", "位数"], sample: "ROUND(A1,2)" },
    { fn: "TODAY", label: "今天 TODAY", args: [], sample: "TODAY()" },
    { fn: "LEN", label: "长度 LEN", args: ["文本"], sample: "LEN(A1)" },
    { fn: "TRIM", label: "去空格 TRIM", args: ["文本"], sample: "TRIM(A1)" },
    { fn: "SUBTOTAL", label: "小计 SUBTOTAL", args: ["函数号", "区域"], sample: "SUBTOTAL(9,A1:A10)" },
  ];

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * 打开公式构建器
   * opts: { value, onApply(expr), title }
   */
  function open(opts) {
    const o = opts || {};
    const onApply = o.onApply;
    const st = {
      fn: "SUM",
      args: {},
      raw: String(o.value || ""),
    };

    let root = document.getElementById("xl-fx-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "xl-fx-root";
      document.body.appendChild(root);
    }
    root.style.display = "block";

    const close = () => {
      root.style.display = "none";
      root.innerHTML = "";
    };

    function buildExpr() {
      const f = FUNCS.find((x) => x.fn === st.fn) || FUNCS[0];
      const parts = f.args.map((a, i) => {
        const v = st.args[i] != null ? String(st.args[i]).trim() : "";
        // 数字/区域/引用原样；文本加引号
        if (!v) return '""';
        if (/^-?\d+(\.\d+)?$/.test(v)) return v;
        if (/^[A-Z]+\d+(:[A-Z]+\d+)?$/i.test(v)) return v;
        if (/^".*"$/.test(v)) return v;
        return `"${v.replace(/"/g, '""')}"`;
      });
      return `=${f.fn}(${parts.join(",")})`;
    }

    function render() {
      const f = FUNCS.find((x) => x.fn === st.fn) || FUNCS[0];
      const expr = buildExpr();
      root.innerHTML = `
        <div class="sw-mask">
          <div class="sw-panel">
            <div class="sw-head">
              <div class="sw-title">ƒ 公式构建器 <span class="sw-sub">${esc(o.title || "")}</span></div>
              <button type="button" class="sw-x" data-x="close">✕</button>
            </div>
            <div class="sw-body">
              <div class="sw-row">
                <div class="sw-label">函数</div>
                <select data-x="fn" style="width:220px">
                  ${FUNCS.map((x) => `<option value="${x.fn}" ${x.fn === st.fn ? "selected" : ""}>${esc(x.label)}</option>`).join("")}
                </select>
                <span class="muted" style="font-size:12px">示例: ${esc(f.sample)}</span>
              </div>
              ${f.args
                .map(
                  (a, i) => `
                <div class="sw-row">
                  <div class="sw-label">${esc(a)}</div>
                  <input data-arg="${i}" value="${esc(st.args[i] != null ? st.args[i] : "")}" placeholder="如 A1:A10 / 数值 / 文本" style="flex:1" />
                </div>`
                )
                .join("")}
              <div class="sw-preview" style="margin:12px 0;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-soft)">
                <div class="fxc-label">表达式预览</div>
                <code class="fxc-expr">${esc(expr)}</code>
              </div>
              <details class="fxc-adv">
                <summary>高级：直接编辑公式</summary>
                <textarea data-x="raw" rows="3" style="width:100%;margin-top:6px">${esc(st.raw)}</textarea>
              </details>
            </div>
            <div class="sw-foot">
              <button type="button" class="btn" data-x="close">取消</button>
              <button type="button" class="btn primary" data-x="apply">应用公式</button>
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
          if (k === "apply") {
            const rawEl = root.querySelector('[data-x="raw"]');
            const rawVal = rawEl ? rawEl.value.trim() : "";
            const expr = rawVal && rawVal !== String(o.value || "").trim() ? rawVal : buildExpr();
            close();
            if (onApply) onApply(expr);
          }
        };
      });
      const fnSel = root.querySelector('[data-x="fn"]');
      if (fnSel) {
        fnSel.onchange = () => {
          st.fn = fnSel.value;
          st.args = {};
          render();
        };
      }
      root.querySelectorAll("[data-arg]").forEach((inp) => {
        inp.oninput = () => {
          st.args[inp.dataset.arg] = inp.value;
          const code = root.querySelector(".fxc-expr");
          if (code) code.textContent = buildExpr();
        };
      });
    }

    render();
  }

  global.ExcelFormulaBuilder = { open, FUNCS };
})(window);
