/* ═══════════════════════════════════════════════════════
   浏览器扩展管理（1.12.118 简化版）：仅保留手工安装包模式
   - 状态灯：扩展桥连接态
   - 导出安装包：Chrome/Edge(.crx+.zip) · Firefox(.xpi) · Java 组件包
   - 安装指引：分步说明 + 常见问题
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  let pollTimer = null;

  function open(opts) {
    const fc = global.flowcraft;
    if (!fc || !fc.extPkgGuides) {
      alert("当前环境不支持浏览器扩展管理（需桌面版）");
      return;
    }
    const onChange = opts && opts.onChange;
    let root = document.getElementById("ext-install-manager-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "ext-install-manager-root";
      document.body.appendChild(root);
    }

    const st = {
      connected: false,
      busy: false,
      note: "",
      noteType: "ok",
      guides: {},
    };

    function close() {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      root.innerHTML = "";
      root.style.display = "none";
      if (onChange) onChange();
    }

    async function refresh() {
      try {
        const s = await fc.extStatus();
        st.connected = !!(s && (s.connected || s.ok && s.connected));
      } catch (_) {}
      try {
        const g = await fc.extPkgGuides();
        if (g && g.ok) st.guides = g.guides || {};
      } catch (_) {}
    }

    function statusDot() {
      return st.connected
        ? `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--ok,#3fb950);margin-right:6px"></span><b style="color:var(--ok,#3fb950)">扩展桥已连接</b>`
        : `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--err,#d94f4f);margin-right:6px"></span><b style="color:var(--err,#d94f4f)">未连接</b><span class="sw-muted" style="margin-left:8px">请先安装扩展并刷新网页</span>`;
    }

    function view() {
      return `
        <div class="sw-panel ext-panel" style="max-width:680px">
          <div class="sw-head">
            <div class="sw-title">🔌 浏览器扩展管理 <span class="sw-sub">「CYAgent 浏览器桥」手工安装</span></div>
            <button type="button" class="sw-x" data-x="close">✕</button>
          </div>
          <div class="sw-body ext-body">
            <div class="sw-row" style="margin-bottom:14px">
              ${statusDot()}
            </div>
            ${st.note ? `<div class="sw-row" style="margin-bottom:10px"><span style="color:${st.noteType === "ok" ? "var(--ok,#3fb950)" : "var(--err,#d94f4f)"};font-size:12px">${esc(st.note)}</span></div>` : ""}

            <div style="border:1px solid var(--border,#30363d);border-radius:10px;padding:14px 16px;margin-bottom:12px">
              <div style="font-size:12px;font-weight:700;margin-bottom:10px">① 导出安装包</div>
              <div class="sw-muted" style="font-size:11px;margin-bottom:10px">选择浏览器 → 选择保存目录 → 生成安装文件夹（含安装说明）</div>
              <div class="sw-row" style="margin:0">
                <button class="btn primary sm" data-x="export" data-kind="edge" ${st.busy ? "disabled" : ""}>Edge</button>
                <button class="btn primary sm" data-x="export" data-kind="chrome" ${st.busy ? "disabled" : ""}>Chrome</button>
                <button class="btn sm" data-x="export" data-kind="firefox" ${st.busy ? "disabled" : ""}>Firefox</button>
                <button class="btn sm" data-x="export" data-kind="java" ${st.busy ? "disabled" : ""}>Java 组件包</button>
              </div>
              <div class="sw-muted" style="font-size:11px;margin-top:8px">
                Chrome/Edge 导出 <b>.crx + .zip + 安装说明.txt</b>（解压 zip 后「加载已解压」或拖入 .crx）<br>
                Firefox 导出 <b>.xpi</b>（拖入 about:addons）· Java 导出 Access Bridge 组件包
              </div>
            </div>

            <div style="border:1px solid var(--border,#30363d);border-radius:10px;padding:14px 16px;margin-bottom:12px">
              <div style="font-size:12px;font-weight:700;margin-bottom:10px">② 安装指引</div>
              <div class="sw-row" style="margin:0">
                <button class="btn sm" data-x="guide" data-kind="edge">📖 Edge 安装说明</button>
                <button class="btn sm" data-x="guide" data-kind="chrome">📖 Chrome 安装说明</button>
                <button class="btn sm" data-x="guide" data-kind="firefox">📖 Firefox 安装说明</button>
                <button class="btn sm" data-x="openExtPage" data-kind="edge">🔧 打开 Edge 扩展页</button>
                <button class="btn sm" data-x="openExtPage" data-kind="chrome">🔧 打开 Chrome 扩展页</button>
              </div>
            </div>

            <div style="border:1px solid var(--border,#30363d);border-radius:10px;padding:14px 16px">
              <div style="font-size:12px;font-weight:700;margin-bottom:8px">③ 常见问题</div>
              <div class="sw-muted" style="font-size:11px;line-height:1.8">
                <b>「加载已解压」报「清单文件丢失或不可读取」？</b>——必须选<b>解压后的文件夹</b>（内含 manifest.json），不能选 .crx/.zip 文件。<br>
                <b>扩展已装但状态灯不亮？</b>——刷新目标网页后重试；确认扩展在扩展页中已启用。<br>
                <b>.crx 拖入被拦？</b>——Chrome 高版本禁止非商店 CRX 静装，请用 .zip 解压后「加载已解压」。
              </div>
            </div>
          </div>
        </div>`;
    }

    function render() {
      root.style.display = "block";
      root.innerHTML = `<div class="sw-mask">${view()}</div>`;
      root.querySelectorAll("[data-x]").forEach((el) => {
        el.onclick = async () => {
          const x = el.dataset.x;
          const kind = el.dataset.kind;
          if (x === "close") return close();
          if (x === "export") {
            st.busy = true;
            st.note = "正在导出安装包…";
            render();
            try {
              const r = await fc.extPkgExport({ kind });
              if (r && r.ok) {
                st.note = `已导出 → ${r.dir || ""}`;
                st.noteType = "ok";
              } else if (r && r.cancelled) {
                st.note = "";
              } else {
                st.note = "导出失败：" + ((r && r.error) || "未知错误");
                st.noteType = "err";
              }
            } catch (e) {
              st.note = "导出失败：" + String((e && e.message) || e);
              st.noteType = "err";
            }
            st.busy = false;
            render();
          } else if (x === "guide") {
            const g = st.guides[kind] || st.guides[kind === "edge" ? "chrome" : kind];
            if (g) {
              const w = window.open("", "_blank", "width=600,height=500");
              if (w) {
                w.document.title = `安装说明 · ${kind}`;
                w.document.body.style.cssText = "font:13px/1.7 system-ui,sans-serif;padding:24px;white-space:pre-wrap";
                w.document.body.textContent = typeof g === "string" ? g : JSON.stringify(g, null, 2);
              }
            } else {
              st.note = "无该浏览器安装说明";
              st.noteType = "err";
              render();
            }
          } else if (x === "openExtPage") {
            try { await fc.extOpenExtPage({ kind }); } catch (_) {}
          }
        };
      });
    }

    (async () => {
      await refresh();
      render();
      pollTimer = setInterval(async () => {
        await refresh();
        render();
      }, 5000);
    })();
  }

  global.ExtInstallManager = { open };
})(window);
