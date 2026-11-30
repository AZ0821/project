/* ═══════════════════════════════════════════════════════
   CDKey 管理（1.12.109 P1a）：发号端界面
   - 双页签完全分开：编辑器 CDKey（CR）/ 执行器 CDKey（EX）
   - 生成（数量/有效期/绑定方式）· 列表 · 作废 · 导出 CSV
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

  let pollTimer = null;

  function open(opts) {
    const fc = global.flowcraft;
    const standalone = !!(opts && opts.standalone);
    if (!standalone && (!fc || !fc.licGen)) {
      alert("当前环境不支持 CDKey 管理（需桌面版）");
      return;
    }
    const onChange = opts && opts.onChange;
    let root = document.getElementById((opts && opts.rootId) || "key-admin-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "key-admin-root";
      document.body.appendChild(root);
    }

    const st = {
      tab: "CR", // CR | EX
      rows: [],
      machine: "",
      busy: false,
      note: "",
      gen: { count: 5, permanent: false, expiry: "", bound: false, machineDisplay: "" },
    };

    function close() {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      root.innerHTML = "";
      root.style.display = "none";
      if (onChange) onChange();
    }

    async function refresh() {
      try {
        const r = await fc.licList({ product: st.tab });
        st.rows = (r && r.rows) || [];
      } catch (e) {}
      // 机器码 PS 慢调用不阻塞列表渲染
      fc.licMachine().then((m) => {
        if (m && m.ok) {
          st.machine = m.display || "";
          if (!st.gen.machineDisplay) st.gen.machineDisplay = st.machine;
        }
      }).catch(() => {});
    }

    function shell(inner) {
      root.style.display = "block";
      const panel = `<div class="sw-panel ext-panel ocr-panel" style="max-width:760px">
          <div class="sw-head">
            <div class="sw-title">🔑 CDKey 管理 <span class="sw-sub">发号 · 绑定 · 作废</span></div>
            ${standalone ? "" : `<button type="button" class="sw-x" data-x="close">✕</button>`}
          </div>
          <div class="sw-body ext-body">${inner}</div>
        </div>`;
      root.innerHTML = standalone ? panel : `<div class="sw-mask">${panel}</div>`;
    }

    function statusTag(s) {
      const map = { unused: ["未使用", "var(--ok,#3fb950)"], activated: ["已激活", "var(--accent,#2f81f7)"], revoked: ["已作废", "var(--err,#d94f4f)"] };
      const it = map[s] || [s || "-", "var(--text-muted)"];
      return `<span style="color:${it[1]};font-weight:600">${it[0]}</span>`;
    }

    function view() {
      const isCR = st.tab === "CR";
      return `
        <div class="sw-row" style="margin-bottom:8px">
          <button class="btn ${isCR ? "primary" : ""} sm" data-x="tab" data-tab="CR">编辑器 CDKey（CR）</button>
          <button class="btn ${!isCR ? "primary" : ""} sm" data-x="tab" data-tab="EX">执行器 CDKey（EX）</button>
          <span class="sw-muted" style="margin-left:auto;font-size:11px">本机机器码：${esc(st.machine || "读取中…")}</span>
        </div>
        ${st.note ? `<div class="sw-row" style="margin-bottom:8px"><span style="color:var(--accent,#2f81f7);font-size:12px">${esc(st.note)}</span></div>` : ""}
        <div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-bottom:10px">
          <div style="font-size:12px;font-weight:700;margin-bottom:8px">生成 ${isCR ? "编辑器（CR-）" : "执行器（EX-）"} 激活码</div>
          <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
            <label style="font-size:11px">数量
              <input class="xl-input" type="number" min="1" max="200" value="${esc(st.gen.count)}" data-g="count" style="width:80px" />
            </label>
            <label style="font-size:11px"><input type="checkbox" data-g="permanent" ${st.gen.permanent ? "checked" : ""}/> 永久有效</label>
            <label style="font-size:11px">有效期至
              <input class="xl-input" type="date" value="${esc(st.gen.expiry)}" data-g="expiry" ${st.gen.permanent ? "disabled" : ""} style="width:150px" />
            </label>
            <label style="font-size:11px"><input type="checkbox" data-g="bound" ${st.gen.bound ? "checked" : ""}/> 预绑定机器码</label>
            <input class="xl-input" data-g="machineDisplay" value="${esc(st.gen.machineDisplay)}" placeholder="CYM-XXXX-XXXX-XXXX-XXXX" ${st.gen.bound ? "" : "disabled"} style="width:210px" title="预绑定：该激活码只能在对应机器激活；留空＝激活时绑定" />
            <button class="btn primary" data-x="gen" ${st.busy ? "disabled" : ""}>＋ 生成</button>
          </div>
          <div class="sw-muted" style="font-size:11px;margin-top:6px">前缀规则：编辑器固定 CR- · 执行器固定 EX-（两产品互不通用）；字符集去 0/O/1/I 防误读</div>
        </div>
        <div class="sw-row" style="margin-bottom:6px">
          <button class="btn sm" data-x="export">📄 导出 CSV</button>
          <button class="btn sm" data-x="copy">📋 复制本页 key</button>
          <span class="sw-muted" style="margin-left:auto;font-size:11px">${isCR ? "编辑器" : "执行器"}已签发 ${st.rows.length} 枚</span>
        </div>
        <div style="max-height:340px;overflow:auto">
          ${st.rows.length === 0 ? `<div class="sw-muted">暂无签发记录</div>` : `
          <table class="sw-table">
            <thead><tr><th style="width:230px">激活码</th><th>有效期</th><th>绑定</th><th>状态</th><th>创建</th><th></th></tr></thead>
            <tbody>
              ${st.rows.slice().reverse().map((r, ri) => `
                <tr>
                  <td style="font-family:Consolas,monospace;font-size:11px">${esc(r.key)}</td>
                  <td>${esc(r.expiry || "永久")}</td>
                  <td>${esc(r.machine || "激活时绑定")}</td>
                  <td>${statusTag(r.status)}</td>
                  <td class="sw-muted">${esc(String(r.createdAt || "").slice(0, 10))}</td>
                  <td>${r.status === "revoked" ? "" : `<button class="btn sm danger" data-x="revoke" data-key="${esc(r.key)}">作废</button>`}</td>
                </tr>`).join("")}
            </tbody>
          </table>`}
        </div>`;
    }

    function render() {
      shell(view());
      root.querySelectorAll("[data-x]").forEach((el) => {
        el.onclick = async () => {
          const x = el.dataset.x;
          if (x === "close") return close();
          if (x === "tab") {
            st.tab = el.dataset.tab === "EX" ? "EX" : "CR";
            st.note = "";
            await refresh();
            render();
            return;
          }
          if (x === "gen") {
            const g = st.gen;
            const product = st.tab;
            if (!g.permanent && !g.expiry) {
              st.note = "请填写有效期或勾选「永久有效」";
              render();
              return;
            }
            if (g.bound && !g.machineDisplay) {
              st.note = "预绑定需填写机器码（可从上方复制）";
              render();
              return;
            }
            st.busy = true;
            render();
            try {
              const r = await fc.licGen({
                product,
                count: g.count,
                expiry: g.permanent ? null : g.expiry,
                bound: !!g.bound,
                machineDisplay: g.bound ? g.machineDisplay : "",
              });
              if (r && r.ok) {
                st.note = `✓ 已生成 ${r.rows.length} 枚 ${product === "EX" ? "执行器（EX-）" : "编辑器（CR-）"} 激活码`;
              } else {
                st.note = "生成失败：" + ((r && r.error) || "未知");
              }
            } catch (e) {
              st.note = "生成失败：" + String((e && e.message) || e);
            }
            st.busy = false;
            await refresh();
            render();
            return;
          }
          if (x === "export") {
            try {
              const r = await fc.licExport({ product: st.tab });
              st.note = r && r.ok ? `✓ 已导出 ${r.count} 条：${r.file}` : (r && r.cancelled) ? "已取消" : ("导出失败：" + ((r && r.error) || ""));
            } catch (e) {
              st.note = "导出失败：" + String((e && e.message) || e);
            }
            render();
            return;
          }
          if (x === "copy") {
            try {
              const keys = st.rows.map((r) => r.key).join("\n");
              if (navigator.clipboard) await navigator.clipboard.writeText(keys);
              st.note = `✓ 已复制 ${st.rows.length} 枚激活码`;
            } catch (e) {
              st.note = "复制失败";
            }
            render();
            return;
          }
          if (x === "revoke") {
            const key = el.dataset.key;
            if (!confirm("作废该激活码？作废后不可恢复。")) return;
            try {
              const r = await fc.licRevoke({ product: st.tab, key });
              st.note = r && r.ok ? "✓ 已作废" : ("作废失败：" + ((r && r.error) || ""));
            } catch (e) {
              st.note = "作废失败";
            }
            await refresh();
            render();
            return;
          }
        };
      });
      root.querySelectorAll("[data-g]").forEach((el) => {
        el.onchange = () => {
          const k = el.dataset.g;
          st.gen[k] = el.type === "checkbox" ? el.checked : el.value;
          if (k === "count") st.gen.count = Math.max(1, Math.min(200, Number(el.value) || 1));
          if (k === "permanent" || k === "bound") render();
        };
      });
    }

    (async () => {
      await refresh();
      render();
    })();
  }

  global.KeyAdmin = { open };
})(window);
