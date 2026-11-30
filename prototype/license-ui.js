/* ═══════════════════════════════════════════════════════
   授权管理（1.12.110）：编辑器/执行器仅注册 CDKey
   - 显示本机机器码（供发号方绑定）
   - 输入 CDKey 激活（CR→编辑器 / EX→执行器，互不通用）
   - 授权状态 / 到期
   发号在独立「CYAgent CDKey 管理器」桌面程序。
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  let root = null;

  function close() {
    if (root) {
      root.innerHTML = "";
      root.style.display = "none";
    }
  }

  async function open() {
    const fc = global.flowcraft;
    if (!fc || !fc.licMachine) {
      alert("当前环境不支持授权管理（需桌面版）");
      return;
    }
    if (!root) {
      root = document.createElement("div");
      root.id = "license-ui-root";
      document.body.appendChild(root);
    }

    const isRunner = /runner|执行器/i.test(location.href) || /runner/i.test(document.title || "");
    const productName = isRunner ? "流程执行器" : "流程编辑器";
    const prefix = isRunner ? "EX" : "CR";

    let machine = "";
    let status = null;
    let busy = false;
    let note = "";
    let noteType = "ok";
    let keyInput = "";

    async function refresh() {
      try {
        const m = await fc.licMachine();
        if (m && m.ok) machine = m.display || "";
      } catch (e) {}
      try {
        const s = await fc.licStatus();
        if (s && s.ok !== undefined) status = s;
      } catch (e) {}
    }

    function statusBadge() {
      if (!status) return `<span class="sw-muted">读取中…</span>`;
      if (status.ok && status.active) {
        const exp = status.expiry ? ` · 到期 ${esc(status.expiry)}` : " · 永久有效";
        return `<span style="color:var(--ok,#3fb950);font-weight:700">✓ 已激活</span><span class="sw-muted" style="margin-left:8px">${esc(status.productName || productName)}${exp}</span>`;
      }
      return `<span style="color:var(--err,#d94f4f);font-weight:700">✗ 未激活</span>`;
    }

    function view() {
      return `
        <div class="sw-panel ext-panel ocr-panel" style="max-width:520px">
          <div class="sw-head">
            <div class="sw-title">🔐 授权管理 <span class="sw-sub">${esc(productName)} · 注册 CDKey</span></div>
            <button type="button" class="sw-x" data-x="close">✕</button>
          </div>
          <div class="sw-body ext-body">
            <div class="sw-row" style="margin-bottom:12px">
              <span class="sw-muted" style="font-size:12px">本机机器码</span>
              <code style="font-family:Consolas,monospace;font-size:13px;background:var(--bg2,#161b22);padding:4px 10px;border-radius:6px;user-select:all">${esc(machine || "读取中…")}</code>
              <button class="btn sm" data-x="copyMachine">复制</button>
            </div>
            <div class="sw-muted" style="font-size:11px;margin-bottom:14px">请将机器码发送给发号方，获取对应 ${esc(prefix)}- 开头的激活码</div>
            <div class="sw-row" style="margin-bottom:12px">
              <input class="xl-input" data-x="keyInput" placeholder="${esc(prefix)}-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                value="${esc(keyInput)}" style="flex:1;font-family:Consolas,monospace;font-size:13px;letter-spacing:1px" />
              <button class="btn primary" data-x="activate" ${busy ? "disabled" : ""}>激活</button>
            </div>
            <div class="sw-row" style="margin-bottom:8px">
              ${statusBadge()}
            </div>
            ${note ? `<div class="sw-row" style="margin-bottom:8px"><span style="color:${noteType === "ok" ? "var(--ok,#3fb950)" : "var(--err,#d94f4f)"};font-size:12px">${esc(note)}</span></div>` : ""}
            <div class="sw-row" style="margin-top:14px;gap:8px">
              <button class="btn sm" data-x="refresh">刷新状态</button>
            </div>
            <div class="sw-muted" style="font-size:11px;margin-top:12px">激活码与产品绑定：${esc(prefix)}- 开头的激活码仅用于${esc(productName)}；请勿在其它产品中尝试</div>
          </div>
        </div>`;
    }

    function render() {
      root.style.display = "block";
      root.innerHTML = `<div class="sw-mask">${view()}</div>`;
      root.querySelectorAll("[data-x]").forEach((el) => {
        el.onclick = async () => {
          const x = el.dataset.x;
          if (x === "close") return close();
          if (x === "copyMachine") {
            if (machine && navigator.clipboard) {
              await navigator.clipboard.writeText(machine);
              note = "机器码已复制到剪贴板";
              noteType = "ok";
              render();
            }
            return;
          }
          if (x === "refresh") {
            await refresh();
            render();
            return;
          }
          if (x === "activate") {
            if (!keyInput.trim()) {
              note = "请输入激活码";
              noteType = "err";
              render();
              return;
            }
            busy = true;
            note = "";
            render();
            try {
              const r = await fc.licActivate({ key: keyInput.trim() });
              if (r && r.ok) {
                note = "激活成功！授权已生效";
                noteType = "ok";
                keyInput = "";
              } else {
                note = (r && r.error) || "激活失败";
                noteType = "err";
              }
            } catch (e) {
              note = e.message || String(e);
              noteType = "err";
            }
            busy = false;
            await refresh();
            render();
            return;
          }
        };
        if (el.dataset.x === "keyInput") {
          el.oninput = () => { keyInput = el.value; };
        }
      });
    }

    await refresh();
    render();
  }

  global.LicenseUI = { open, close };
})(window);
