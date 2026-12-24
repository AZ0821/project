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
      envResults: {},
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
      // 环境自检：检测各浏览器扩展安装状态
      try {
        if (fc.extCheckStatus) {
          const cs = await fc.extCheckStatus();
          if (cs && cs.ok) st.envResults = cs.results || {};
        }
      } catch (_) {}
    }

    function statusDot() {
      return st.connected
        ? `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--ok,#3fb950);margin-right:6px"></span><b style="color:var(--ok,#3fb950)">扩展桥已连接</b>`
        : `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--err,#d94f4f);margin-right:6px"></span><b style="color:var(--err,#d94f4f)">未连接</b><span class="sw-muted" style="margin-left:8px">请先安装扩展并刷新网页</span>`;
    }

    function envCheckPanel() {
      var results = st.envResults || {};
      var keys = Object.keys(results);
      if (!keys.length) return "";
      var rows = keys.map(function(k) {
        var r = results[k];
        var dot = r.installed
          ? (r.extInstalled
              ? '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--ok,#3fb950);margin-right:6px"></span>'
              : '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--warn,#d29922);margin-right:6px"></span>')
          : '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--text-muted,#8b949e);margin-right:6px"></span>';
        var status = r.installed
          ? (r.extInstalled ? '<span style="color:var(--ok,#3fb950)">扩展已安装</span>' : '<span style="color:var(--warn,#d29922)">已安装 · 扩展未装</span>')
          : '<span style="color:var(--text-muted,#8b949e)">未安装</span>';
        var btn = r.installed && !r.extInstalled
          ? '<button class="btn sm" data-x="guide" data-kind="' + k + '" style="font-size:10px;padding:2px 6px">立即安装</button>'
          : '';
        return '<div style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:12px">'
          + dot + '<span style="min-width:120px">' + esc(r.name) + '</span>'
          + status + '<span style="flex:1"></span>' + btn + '</div>';
      }).join("");
      return '<div style="border:1px solid var(--border,#30363d);border-radius:10px;padding:14px 16px;margin-bottom:12px">'
        + '<div style="font-size:12px;font-weight:700;margin-bottom:10px">⓪ 环境自检</div>'
        + '<div class="sw-muted" style="font-size:11px;margin-bottom:8px">自动检测浏览器和扩展安装状态</div>'
        + rows + '</div>';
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
            ${envCheckPanel()}
            ${st.note ? `<div class="sw-row" style="margin-bottom:10px"><span style="color:${st.noteType === "ok" ? "var(--ok,#3fb950)" : "var(--err,#d94f4f)"};font-size:12px">${esc(st.note)}</span></div>` : ""}

            <div style="border:1px solid var(--border,#30363d);border-radius:10px;padding:14px 16px;margin-bottom:12px">
              <div style="font-size:12px;font-weight:700;margin-bottom:10px">① 导出安装包</div>
              <div class="sw-muted" style="font-size:11px;margin-bottom:10px">选择浏览器 → 选择保存目录 → 生成安装文件夹（含安装说明）</div>
              <div class="sw-row" style="margin:0">
                <button class="btn primary sm" data-x="export" data-kind="qax" ${st.busy ? "disabled" : ""}>🖥 奇安信</button>
                <button class="btn primary sm" data-x="export" data-kind="browser360" ${st.busy ? "disabled" : ""}>🖥 360安全浏览器</button>
                <button class="btn sm" data-x="export" data-kind="chromium" ${st.busy ? "disabled" : ""}>🌐 通用Chromium</button>
                <button class="btn sm" data-x="export" data-kind="firefox" ${st.busy ? "disabled" : ""}>🦊 Firefox</button>
                <button class="btn sm" data-x="export" data-kind="java" ${st.busy ? "disabled" : ""}>☕ Java 组件包</button>
              </div>
              <div class="sw-muted" style="font-size:11px;margin-top:8px">
                奇安信/360/通用Chromium 导出 <b>.crx + .zip + 安装说明.txt</b>（解压 zip 后「加载已解压」或拖入 .crx）<br>
                Firefox 导出 <b>.xpi</b>（拖入 about:addons）· Java 导出 Access Bridge 组件包
              </div>
            </div>

            <div style="border:1px solid var(--border,#30363d);border-radius:10px;padding:14px 16px;margin-bottom:12px">
              <div style="font-size:12px;font-weight:700;margin-bottom:10px">② 安装指引</div>
              <div class="sw-row" style="margin:0">
                <button class="btn sm" data-x="guide" data-kind="qax">📖 奇安信安装说明</button>
                <button class="btn sm" data-x="guide" data-kind="browser360">📖 360安装说明</button>
                <button class="btn sm" data-x="guide" data-kind="chromium">📖 通用Chromium说明</button>
                <button class="btn sm" data-x="guide" data-kind="firefox">📖 Firefox安装说明</button>
              </div>
              <div class="sw-row" style="margin:8px 0 0">
                <button class="btn sm" data-x="openExtPage" data-kind="qax">🔧 打开奇安信扩展页</button>
                <button class="btn sm" data-x="openExtPage" data-kind="browser360">🔧 打开360扩展页</button>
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
            const g = st.guides[kind] || st.guides[kind === "browser360" ? "browser360" : kind];
            if (g) {
              // 用应用内模态弹窗显示安装说明（Electron 下 window.open 被拦截）
              const text = Array.isArray(g) ? g.join("\n") : String(g);
              const mask = document.createElement("div");
              mask.style.cssText = "position:fixed;inset:0;z-index:6000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center";
              const box = document.createElement("div");
              box.style.cssText = "background:var(--bg-panel);border:1px solid var(--border);border-radius:10px;padding:18px 20px;min-width:360px;max-width:560px;max-height:70vh;overflow-y:auto;box-shadow:0 12px 40px rgba(0,0,0,.35)";
              box.innerHTML = '<div style="font-size:14px;font-weight:600;margin-bottom:10px">\ud83d\udcd6 安装说明 · ' + esc(kind) + '</div>'
                + '<div style="font-size:12px;line-height:1.8;white-space:pre-wrap;color:var(--text)">' + esc(text) + '</div>'
                + '<div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn" data-close="1">关闭</button></div>';
              mask.appendChild(box);
              document.body.appendChild(mask);
              box.querySelector("[data-close]").onclick = () => mask.remove();
              mask.onclick = (e) => { if (e.target === mask) mask.remove(); };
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
