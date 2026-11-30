/* ═══════════════════════════════════════════════════════
   浏览器选择器（手工点选式绑定）
   - 列出可绑定标签（调试浏览器）：点选 → 回填绑定目标
   - 列出普通浏览器窗口（不可绑定）：标注 + 「用调试模式重开此页」引导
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

  /**
   * open({ onPick(target), onReopen(url) })
   * target = { port, tabId, title, url }
   */
  function open(opts) {
    const fc = global.flowcraft;
    if (!fc || !fc.browserListCandidates) {
      alert("当前环境不支持浏览器选择（需桌面版）");
      return;
    }
    const onPick = opts && opts.onPick;
    const onReopen = opts && opts.onReopen;
    let root = document.getElementById("browser-pick-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "browser-pick-root";
      document.body.appendChild(root);
    }

    const st = { data: { bindable: [], windows: [] }, q: "", loading: true };

    function close() {
      root.innerHTML = "";
      root.style.display = "none";
    }

    async function load() {
      st.loading = true;
      render();
      try {
        const r = await fc.browserListCandidates();
        if (r && r.ok) {
          st.data = { bindable: r.bindable || [], windows: r.windows || [] };
        }
      } catch (_) {}
      st.loading = false;
      render();
    }

    function shell(inner) {
      root.style.display = "block";
      root.innerHTML = `
        <div class="sw-mask"><div class="sw-panel ext-panel ocr-panel" style="max-width:640px">
          <div class="sw-head">
            <div class="sw-title">🖐 选择浏览器 <span class="sw-sub">点选要接管的浏览器/标签</span></div>
            <button type="button" class="sw-x" data-x="close">✕</button>
          </div>
          <div class="sw-body ext-body">${inner}</div>
        </div></div>`;
    }

    function rows() {
      const q = st.q.trim().toLowerCase();
      const b = (st.data.bindable || []).filter(
        (x) => !q || String(x.title || "").toLowerCase().includes(q) || String(x.url || "").toLowerCase().includes(q)
      );
      return b;
    }

    function viewList() {
      const b = rows();
      const winRows = (st.data.windows || []).filter((w) => !w.hasDebug);
      return `
        <div class="sw-row">
          <input id="bp-q" value="${esc(st.q)}" placeholder="搜索标题 / 网址过滤…" style="flex:1" />
          <button class="btn sm ghost" data-x="refresh">↻ 刷新</button>
        </div>
        ${st.loading ? `<div class="sw-muted">正在扫描本机浏览器…</div>` : `
        <div class="sw-cf-sub">可绑定（已开调试模式的浏览器 · ${b.length}）</div>
        ${b.length === 0 ? `<div class="sw-muted">未发现可绑定浏览器。请点击下方「如何启动」查看指引。</div>` : `
        <div style="display:flex;flex-direction:column;gap:6px;max-height:320px;overflow:auto">
          ${b.map((x, i) => `
            <div class="bp-row" data-x="pick" data-i="${i}" style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--border,#2a4058);border-radius:8px;cursor:pointer">
              <div style="font-size:18px">🌐</div>
              <div style="min-width:0;flex:1">
                <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.title)}</div>
                <div class="sw-muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px">${esc(x.url)}</div>
              </div>
              <div class="sw-muted" style="font-size:11px;flex:none">${esc(x.browser || "")}</div>
            </div>`).join("")}
        </div>`}
        ${winRows.length ? `
        <div class="sw-cf-sub" style="margin-top:12px">其它浏览器窗口（⚠ 未开调试模式 · 不可绑定 · ${winRows.length}）</div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:150px;overflow:auto">
          ${winRows.map((w) => `
            <div style="display:flex;align-items:center;gap:10px;padding:6px 10px;border:1px dashed var(--border,#2a4058);border-radius:8px">
              <div style="min-width:0;flex:1">
                <div class="sw-muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(w.browser)} · pid ${esc(w.pid)}${w.url ? " · " + esc(w.url) : ""}</div>
              </div>
              ${w.url ? `<button class="btn sm ghost" data-x="reopen" data-url="${esc(w.url)}">用调试模式重开此页</button>` : `<span class="sw-warn" style="font-size:11px">无法读取网址</span>`}
            </div>`).join("")}
        </div>` : ""}
        <div class="sw-cf-sub" style="margin-top:12px">如何启动可绑定浏览器</div>
        <div class="sw-muted" style="line-height:1.7">
          · 本工具「打开网页」开的浏览器可直接绑（无需设置）<br/>
          · 自己的 Chrome/Edge：先关闭所有窗口，再用命令行启动：
          <code style="user-select:all;font-size:11px">chrome.exe --remote-debugging-port=9222</code>
          <button class="btn sm ghost" data-x="copycmd">复制命令</button>
        </div>
        `}
        ${st.out ? `<div class="${st.out.ok ? "sw-ok" : "sw-warn"}" style="margin-top:10px">${esc(st.out.msg)}</div>` : ""}`;
    }

    function bind() {
      root.querySelectorAll("[data-x]").forEach((el) => {
        el.onclick = async (e) => {
          const x = el.dataset.x;
          if (x === "close") return close();
          if (x === "refresh") return load();
          if (x === "copycmd") {
            try {
              await navigator.clipboard.writeText('chrome.exe --remote-debugging-port=9222');
              st.out = { ok: true, msg: "启动命令已复制到剪贴板" };
            } catch (_) {
              st.out = { ok: false, msg: "复制失败，请手动记录：chrome.exe --remote-debugging-port=9222" };
            }
            return render();
          }
          if (x === "reopen") {
            const url = el.dataset.url || "";
            if (onReopen) onReopen(url);
            close();
            return;
          }
          if (x === "pick") {
            const list = rows();
            const t = list[Number(el.dataset.i)];
            if (!t) return;
            if (onPick) onPick({ port: t.port, tabId: t.tabId, title: t.title, url: t.url });
            close();
          }
        };
      });
      const q = root.querySelector("#bp-q");
      if (q) {
        q.oninput = () => {
          st.q = q.value;
          render();
          const q2 = root.querySelector("#bp-q");
          if (q2) { q2.focus(); q2.setSelectionRange(st.q.length, st.q.length); }
        };
      }
      // 行悬停反馈
      root.querySelectorAll(".bp-row").forEach((r) => {
        r.onmouseenter = () => { r.style.borderColor = "#22d3ee"; };
        r.onmouseleave = () => { r.style.borderColor = ""; };
      });
    }

    function render() {
      shell(viewList());
      bind();
    }

    load();
  }

  global.BrowserPickManager = { open };
})(typeof window !== "undefined" ? window : global);
