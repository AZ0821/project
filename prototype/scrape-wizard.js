/* ═══════════════════════════════════════════════════════
   数据抓取向导（W1+W2）· 5 步引导式生成 scrape.list
   1 目标页面 → 2 列表容器 → 3 定义字段 → 4 加载方式 → 5 预览完成
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  const STEPS = [
    { id: 1, name: "目标页面", hint: "向导需要连上真实网页才能拾取与预览" },
    { id: 2, name: "列表容器", hint: "在任意一条记录上点两下，自动识别重复列表" },
    { id: 3, name: "定义字段", hint: "逐个添加字段并在目标页点两下元素" },
    { id: 4, name: "加载方式", hint: "数据多于一屏时选择翻页或无限滚动" },
    { id: 5, name: "预览完成", hint: "确认数据后写入流程" },
  ];

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function kindOf(elObj) {
    const tag = String((elObj && elObj.tag) || "").toLowerCase();
    const strategy = (elObj && elObj.strategy) || "";
    const text = String((elObj && elObj.text) || "").replace(/\s+/g, " ").trim();
    if (tag === "a" || strategy === "href" || (elObj && elObj.href)) {
      // 表格数据抓「可见文字」：长文本链接（标题/事项名）= text；短动作链接（详情/查看）才取 href
      if (text && text.length > 6) return "text";
      return "href";
    }
    if (tag === "img") return "src";
    if (tag === "input" || tag === "textarea" || tag === "select") return "value";
    return "text";
  }

  function nameOf(elObj, idx) {
    // 优先元素文本；纯标签名（td/a/div…）不配当列名
    const raw = String((elObj && (elObj.text || elObj.name)) || "").replace(/\s+/g, " ").trim();
    if (raw && !/^(td|th|tr|div|span|a|li|p|img|input|em|label)$/i.test(raw)) return raw.slice(0, 16);
    return "col" + (idx + 1);
  }

  /** 打开向导 */
  function open(opts) {
    const o = opts || {};
    const toast = o.toast || ((m) => console.log(m));
    const startPick = o.startPick; // (cb) => 启动拾取
    const inferContainer = o.inferContainer; // async (elObj) => container info
    const preview = o.preview; // async (payload) => preview result
    const pageInfo = o.pageInfo; // async () => { ok, title, url }
    const onDone = o.onDone;
    const onClose = o.onClose;

    const st = {
      step: 1,
      pageOk: false,
      pageTitle: "",
      pageUrl: "",
      container: null,
      containerCount: 0,
      sampleRows: [],
      autoColumns: [],
      inferErr: "",
      fields: [],
      loadMode: "none", // none | page | scroll
      maxPages: 3,
      nextPage: null,
      maxScrolls: 10,
      scrollContainer: null,
      targetCount: 0,
      varName: "list",
      previewRows: null,
      previewCount: 0,
      previewErr: "",
      busy: false,
      confirm: false,
    };

    // 初始回填（编辑场景）
    if (o.initial) {
      const ini = o.initial;
      st.container = ini.container || null;
      // 已保存过的容器视为已验证（否则步骤2门禁会卡住下一步）
      if (st.container) st.containerCount = 2;
      st.fields = Array.isArray(ini.fields) ? ini.fields.map((f) => ({ ...f })) : [];
      const mp = Number(ini.maxPages) || 1;
      const ms = Number(ini.maxScrolls) || 0;
      if (ms > 0) {
        st.loadMode = "scroll";
        st.maxScrolls = ms;
        st.scrollContainer = ini.scrollContainer || null;
        st.targetCount = Number(ini.targetCount) || 0;
      } else if (mp > 1) {
        st.loadMode = "page";
        st.maxPages = mp;
        st.nextPage = ini.nextPage || null;
      }
      st.varName = ini.var || "list";
    }

    // ── DOM ──
    let root = document.getElementById("scrape-wizard-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "scrape-wizard-root";
      document.body.appendChild(root);
    }
    root.style.display = "block";

    function close() {
      root.style.display = "none";
      root.innerHTML = "";
      if (onClose) onClose();
    }

    function canNext() {
      if (st.step === 1) return st.pageOk;
      if (st.step === 2) return !!st.container && st.containerCount >= 2;
      if (st.step === 3) return st.fields.some((f) => f.selector);
      if (st.step === 4) {
        if (st.loadMode === "page") return !!st.nextPage;
        return true;
      }
      return st.previewRows != null;
    }

    function nextDisabledWhy() {
      if (st.step === 1) return "未连接真实网页";
      if (st.step === 2) return st.container ? `仅识别到 ${st.containerCount} 条（需 ≥2）` : "未选择列表容器";
      if (st.step === 3) return "至少需要 1 个已拾取字段";
      if (st.step === 4 && st.loadMode === "page") return "未拾取下一页按钮";
      if (st.step === 5) return "请先抓取预览";
      return "";
    }

    // ── 渲染 ──
    function render() {
      const dots = STEPS.map(
        (s) =>
          `<span class="sw-dot ${s.id === st.step ? "on" : s.id < st.step ? "done" : ""}">${
            s.id < st.step ? "✓" : s.id
          }</span>`
      ).join(`<span class="sw-line"></span>`);

      let body = "";
      if (st.confirm) body = renderConfirm();
      else if (st.step === 1) body = renderStep1();
      else if (st.step === 2) body = renderStep2();
      else if (st.step === 3) body = renderStep3();
      else if (st.step === 4) body = renderStep4();
      else body = renderStep5();

      const cur = STEPS[st.step - 1];
      const footHtml = st.confirm
        ? `
              <button type="button" class="btn" data-act="finishBack">← 返回修改</button>
              <div class="sw-foot-right">
                <button type="button" class="btn primary" data-act="finishConfirm">✓ 确认写入流程</button>
              </div>`
        : `
              <button type="button" class="btn" data-act="prev" ${st.step === 1 ? "disabled" : ""}>← 上一步</button>
              <div class="sw-foot-right">
                <button type="button" class="btn ghost" data-act="manual" title="把当前配置写入流程并关闭向导，在属性面板手动改参数">✎ 手动微调</button>
                <button type="button" class="btn ghost" data-act="close">退出</button>
                ${
                  st.step === 5
                    ? `<button type="button" class="btn primary" data-act="finish">${
                        st.previewRows == null ? "✓ 写入流程（未预览）" : "✓ 写入流程"
                      }</button>`
                    : `<button type="button" class="btn primary" data-act="next" ${canNext() ? "" : "disabled"}>下一步 →${
                        canNext() ? "" : "（" + esc(nextDisabledWhy()) + "）"
                      }</button>`
                }
              </div>`;
      root.innerHTML = `
        <div class="sw-mask">
          <div class="sw-panel">
            <div class="sw-head">
              <div class="sw-title">🧙 数据抓取向导 <span class="sw-sub">${
                st.confirm
                  ? "写入效果预览 · 确认后写入流程"
                  : `第 ${st.step} 步 / 共 ${STEPS.length} 步 · ${esc(cur.name)}`
              }</span></div>
              <button type="button" class="sw-x" data-act="close">✕</button>
            </div>
            <div class="sw-steps">${dots}</div>
            <div class="sw-body">${body}</div>
            <div class="sw-hint">💡 ${esc(st.confirm ? "确认将写入的配置与数据样例，点「确认写入流程」完成" : cur.hint)}</div>
            <div class="sw-foot">${footHtml}</div>
          </div>
        </div>`;
      bind();
    }

    function renderConfirm() {
      const fields = st.fields.filter((f) => f.selector);
      const contDesc = st.container
        ? st.container.css || st.container.value || st.container.xpath || st.container.id || "已选择"
        : "（未选择）";
      const loadDesc =
        st.loadMode === "page"
          ? `翻页加载 · 最多 ${st.maxPages} 页`
          : st.loadMode === "scroll"
            ? `无限滚动 · ${st.maxScrolls} 次${st.targetCount ? " · 目标 " + st.targetCount + " 条" : ""}`
            : "不加载更多（单屏）";
      const fieldRows = fields
        .map(
          (f, i) =>
            `<tr><td>${i + 1}</td><td>${esc(f.name)}</td><td>${esc(f.kind || "text")}</td><td>${esc(
              f.selector.css || f.selector.value || f.selector.xpath || f.selector.id || "—"
            )}</td></tr>`
        )
        .join("");
      let dataBlock = "";
      if (st.previewRows && st.previewRows.length) {
        const names = fields.map((f) => f.name);
        const head = names.map((n) => `<th>${esc(n)}</th>`).join("");
        const body = st.previewRows
          .map((r) => `<tr>${names.map((n) => `<td>${esc(String(r[n] ?? "").slice(0, 36))}</td>`).join("")}</tr>`)
          .join("");
        dataBlock = `
          <div class="sw-cf-sub">📊 数据样例（抓取预览前 ${st.previewRows.length} 条${st.previewCount ? " / 共 " + st.previewCount + " 条" : ""}）</div>
          <div class="sw-table-wrap"><table class="sw-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
      } else {
        dataBlock = `
          <div class="sw-cf-sub">📊 数据样例</div>
          <div class="sw-row">
            <span class="sw-muted">${st.previewErr ? "⚠ " + esc(st.previewErr) : "尚未抓取预览，可先抓取看效果再写入"}</span>
            <button type="button" class="btn" data-act="doPreview" ${st.busy ? "disabled" : ""}>${
              st.busy ? "抓取中…" : "▶ 抓取预览"
            }</button>
          </div>`;
      }
      return `
        <div class="sw-cf-title">将写入以下「列表抓取」配置</div>
        <div class="sw-cf-grid">
          <div class="sw-cf-item"><span class="sw-cf-k">输出变量</span><span class="sw-cf-v">${esc(st.varName || "list")}</span></div>
          <div class="sw-cf-item"><span class="sw-cf-k">列表容器</span><span class="sw-cf-v">${esc(contDesc)}</span></div>
          <div class="sw-cf-item"><span class="sw-cf-k">字段数</span><span class="sw-cf-v">${fields.length} 个</span></div>
          <div class="sw-cf-item"><span class="sw-cf-k">加载方式</span><span class="sw-cf-v">${esc(loadDesc)}</span></div>
        </div>
        <div class="sw-cf-sub">📋 字段明细</div>
        <div class="sw-table-wrap"><table class="sw-table">
          <thead><tr><th>#</th><th>列名</th><th>类型</th><th>选择器</th></tr></thead>
          <tbody>${fieldRows || `<tr><td colspan="4" class="sw-muted">（无字段）</td></tr>`}</tbody>
        </table></div>
        ${dataBlock}`;
    }

    function renderStep1() {
      return `
        <div class="sw-row">
          <div class="sw-label">目标网页</div>
          <div class="sw-page ${
            st.pageOk ? "ok" : ""
          }">${st.pageOk ? "✓ " + esc(st.pageTitle) + `<div class="sw-url">${esc(st.pageUrl)}</div>` : "尚未连接"}</div>
        </div>
        <div class="sw-row" style="margin-bottom:8px">
          <span style="font-size:12px;font-weight:600">🌐 浏览器</span>
          <select id="sw-browser-type" style="width:80px">
            <option value="chrome">Chrome</option>
            <option value="edge">Edge</option>
            <option value="firefox">Firefox</option>
            <option value="360">360</option>
          </select>
          <select id="sw-browser-sel" style="flex:1">
            <option value="">手动选择会话</option>
          </select>
          <button type="button" class="btn sm" id="sw-browser-refresh">🔄</button>
        </div>
        <div class="sw-row" style="margin-bottom:8px">
          <button type="button" class="btn sm primary" id="sw-browser-bind" style="flex:1">◎ 手工拾取窗口</button>
          <span class="sw-muted" id="sw-browser-hint">点拾取后切换到目标浏览器</span>
        </div>
        <div class="sw-row">
          <button type="button" class="btn primary" data-act="check">检测连接</button>
          <span class="sw-muted">请先在流程中执行「打开网页」，或用浏览器打开目标页</span>
        </div>`;
    }

    function renderStep2() {
      // 识别后展示表格数据（前 3 条记录的单元格，表头=识别到的列名）
      let sampleHtml = "";
      if (st.sampleRows && st.sampleRows.length) {
        const maxCols = st.sampleRows.reduce((m, r) => Math.max(m, r.length), 0);
        const head = Array.from({ length: maxCols }, (_, i) => {
          const col = (st.autoColumns && st.autoColumns[i]) || null;
          return `<th>${esc(col && col.name ? col.name : "列" + (i + 1))}</th>`;
        }).join("");
        const body = st.sampleRows
          .map(
            (r) =>
              `<tr>${Array.from({ length: maxCols }, (_, i) => `<td>${esc(String(r[i] ?? ""))}</td>`).join("")}</tr>`
          )
          .join("");
        const colCount = (st.autoColumns && st.autoColumns.length) || maxCols;
        sampleHtml = `
          <div class="sw-cf-sub">📊 识别到的数据（前 ${st.sampleRows.length} 条 · 共 ${colCount} 列，已自动生成字段）</div>
          <div class="sw-table-wrap"><table class="sw-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
      }
      return `
        <div class="sw-row">
          <div class="sw-label">列表容器</div>
          <div class="sw-el ${st.container ? "ok" : ""}">
            ${
              st.container
                ? `✓ ${esc(st.container.css || st.container.value || st.container.name || "已选择")} · 识别 <b>${st.containerCount}</b> 条`
                : "未选择"
            }
          </div>
        </div>
        <div class="sw-row">
          <button type="button" class="btn primary" data-act="pickContainer">◎ 在页面点两下任意一条记录</button>
          <button type="button" class="btn" data-act="clearContainer">清空</button>
        </div>
        ${
          st.containerCount >= 2
            ? `<div class="sw-ok">✓ 已识别 ${st.containerCount} 条重复记录</div>${
                st.inferErr ? `<div class="sw-warn">⚠ ${esc(st.inferErr)}</div>` : ""
              }${sampleHtml}`
            : st.container
              ? `<div class="sw-warn">⚠ 条数不足 2，可能是容器选错，请重新点选</div>`
              : ""
        }`;
    }

    function renderStep3() {
      const rows = st.fields
        .map(
          (f, i) => `
        <tr>
          <td><input class="sw-fname" data-fname="${i}" value="${esc(f.name)}" /></td>
          <td>
            <select data-fkind="${i}">
              ${["text", "href", "src", "html", "value", "attr"]
                .map((k) => `<option ${f.kind === k ? "selected" : ""}>${k}</option>`)
                .join("")}
            </select>
          </td>
          <td class="sw-fel ${f.selector ? "" : "empty"}">${
            f.selector
              ? esc((f.selector.name || f.selector.text || f.selector.css || "元素").slice(0, 24))
              : "未拾取"
          }</td>
          <td>
            <button type="button" class="btn sm primary" data-fpick="${i}">${f.selector ? "重选" : "◎ 拾取"}</button>
            <button type="button" class="btn sm ghost" data-fdel="${i}">删</button>
          </td>
        </tr>`
        )
        .join("");
      return `
        <table class="sw-ftable">
          <thead><tr><th>字段名</th><th>取值</th><th>元素</th><th>操作</th></tr></thead>
          <tbody>${rows || `<tr><td colspan="4" class="sw-muted">还没有字段</td></tr>`}</tbody>
        </table>
        <div class="sw-row">
          <button type="button" class="btn primary" data-act="addField">+ 添加字段</button>
          <span class="sw-muted">已识别 ${st.fields.filter((f) => f.selector).length} 个字段</span>
        </div>`;
    }

    function renderStep4() {
      const modeBtn = (id, label, desc) =>
        `<button type="button" class="sw-mode ${st.loadMode === id ? "on" : ""}" data-mode="${id}">
          <b>${label}</b><span>${desc}</span>
        </button>`;
      let extra = "";
      if (st.loadMode === "page") {
        extra = `
          <div class="sw-row">
            <div class="sw-label">下一页按钮</div>
            <div class="sw-el ${st.nextPage ? "ok" : ""}">${
              st.nextPage ? "✓ " + esc(st.nextPage.css || st.nextPage.value || st.nextPage.name || "已选择") : "未选择"
            }</div>
            <button type="button" class="btn primary" data-act="pickNext">◎ 拾取</button>
          </div>
          <div class="sw-row">
            <div class="sw-label">最大页数</div>
            <input type="number" min="1" max="100" data-k="maxPages" value="${st.maxPages}" />
          </div>`;
      } else if (st.loadMode === "scroll") {
        extra = `
          <div class="sw-row">
            <div class="sw-label">滚动容器(空=页面)</div>
            <div class="sw-el ${st.scrollContainer ? "ok" : ""}">${
              st.scrollContainer
                ? "✓ " + esc(st.scrollContainer.css || st.scrollContainer.value || "已选择")
                : "页面级滚动"
            }</div>
            <button type="button" class="btn" data-act="pickScroll">◎ 拾取</button>
            <button type="button" class="btn ghost" data-act="clearScroll">清空</button>
          </div>
          <div class="sw-row">
            <div class="sw-label">滚动加载次数</div>
            <input type="number" min="1" max="100" data-k="maxScrolls" value="${st.maxScrolls}" />
            <div class="sw-label" style="margin-left:12px">目标条数(0=不限)</div>
            <input type="number" min="0" max="10000" data-k="targetCount" value="${st.targetCount}" />
          </div>`;
      }
      return `
        <div class="sw-modes">
          ${modeBtn("none", "不加载更多", "一屏内就能抓全")}
          ${modeBtn("page", "翻页加载", "点「下一页」逐页累计")}
          ${modeBtn("scroll", "无限滚动", "滚动加载，边滚边抓")}
        </div>
        ${extra}`;
    }

    function renderStep5() {
      const names = st.fields.filter((f) => f.selector).map((f) => f.name);
      let table = "";
      if (st.previewRows && st.previewRows.length) {
        const head = names.map((n) => `<th>${esc(n)}</th>`).join("");
        const body = st.previewRows
          .map((r) => `<tr>${names.map((n) => `<td>${esc(String(r[n] ?? "").slice(0, 36))}</td>`).join("")}</tr>`)
          .join("");
        table = `<div class="sw-table-wrap"><table class="sw-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
      }
      return `
        <div class="sw-row">
          <button type="button" class="btn primary" data-act="doPreview" ${st.busy ? "disabled" : ""}>${
            st.busy ? "抓取中…" : "▶ 抓取预览"
          }</button>
          <div class="sw-label" style="margin-left:12px">变量名</div>
          <input data-k="varName" value="${esc(st.varName)}" style="width:120px" />
        </div>
        ${
          st.previewErr
            ? `<div class="sw-warn">⚠ ${esc(st.previewErr)}</div>`
            : st.previewRows
              ? `<div class="sw-ok">✓ 抓到 ${st.previewCount} 条（预览前 ${st.previewRows.length} 条）</div>`
              : ""
        }
        ${table}`;
    }

    // ── 事件 ──
    function bind() {
      root.querySelectorAll("[data-act]").forEach((b) => {
        b.onclick = () => act(b.dataset.act);
      });
      root.querySelectorAll("[data-mode]").forEach((b) => {
        b.onclick = () => {
          st.loadMode = b.dataset.mode;
          render();
        };
      });
      root.querySelectorAll("[data-fname]").forEach((inp) => {
        inp.onchange = () => {
          const i = Number(inp.dataset.fname);
          if (st.fields[i]) st.fields[i].name = inp.value.trim() || "col" + (i + 1);
        };
      });
      root.querySelectorAll("[data-fkind]").forEach((sel) => {
        sel.onchange = () => {
          const i = Number(sel.dataset.fkind);
          if (st.fields[i]) st.fields[i].kind = sel.value;
        };
      });
      root.querySelectorAll("[data-fpick]").forEach((b) => {
        b.onclick = () => pickField(Number(b.dataset.fpick));
      });
      root.querySelectorAll("[data-fdel]").forEach((b) => {
        b.onclick = () => {
          st.fields.splice(Number(b.dataset.fdel), 1);
          render();
        };
      });
      root.querySelectorAll("[data-k]").forEach((inp) => {
        inp.onchange = () => {
          const k = inp.dataset.k;
          st[k] = inp.type === "number" ? Math.max(0, Number(inp.value) || 0) : inp.value.trim();
          if (k === "varName" && !st.varName) st.varName = "list";
          if (st.step === 5) render();
        };
      });
    }

    async function act(name) {
      if (name === "close") return close();
      if (name === "prev") {
        st.step = Math.max(1, st.step - 1);
        return render();
      }
      if (name === "next") {
        if (!canNext()) return;
        st.step = Math.min(STEPS.length, st.step + 1);
        return render();
      }
      if (name === "check") return checkPage();
      if (name === "pickContainer") return pickContainer();
      if (name === "clearContainer") {
        st.container = null;
        st.containerCount = 0;
        st.sampleRows = [];
        st.autoColumns = [];
        st.inferErr = "";
        return render();
      }
      if (name === "addField") {
        st.fields.push({ name: "col" + (st.fields.length + 1), kind: "text", attr: "", regex: "", selector: null });
        return render();
      }
      if (name === "pickNext") return pickNext();
      if (name === "pickScroll") return pickScroll();
      if (name === "clearScroll") {
        st.scrollContainer = null;
        return render();
      }
      if (name === "doPreview") return doPreview();
      if (name === "finish") return finish();
      if (name === "finishBack") {
        st.confirm = false;
        return render();
      }
      if (name === "finishConfirm") return doWrite();
      if (name === "manual") return manual();
    }

    /** 手动微调：把当前配置（含未完成项）写入流程，关闭向导后可在属性面板继续改 */
    function manual() {
      const hasAny = st.container || st.fields.some((f) => f.selector);
      if (!hasAny) {
        // 空配置也允许：直接关，用户在面板从头填
        close();
        if (onDone) onDone(buildInputs({ keepEmpty: true }), { manual: true });
        return;
      }
      close();
      if (onDone) onDone(buildInputs({ keepEmpty: true }), { manual: true });
    }

    // ── 步骤动作 ──
    async function checkPage() {
      if (!pageInfo) {
        st.pageOk = true;
        st.pageTitle = "本地模式";
        return render();
      }
      st.busy = true;
      render();
      try {
        const r = await pageInfo();
        if (r && r.ok) {
          st.pageOk = true;
          st.pageTitle = r.title || r.url || "已连接";
          st.pageUrl = r.url || "";
        } else {
          st.pageOk = false;
          toast((r && r.error) || "未连接真实网页，请先打开网页", "warn");
        }
      } catch (e) {
        st.pageOk = false;
        toast("检测失败: " + e.message, "err");
      }
      st.busy = false;
      render();
    }

    function pickContainer() {
      doPick(async (elObj) => {
        st.container = elObj;
        st.containerCount = 0;
        render();
        if (inferContainer) {
          try {
            const r = await inferContainer(elObj);
            const v = (r && r.value) || null;
            const hasData = !!v && ((v.count || 0) > 0 || (v.sampleRows && v.sampleRows.length) > 0 || (v.autoColumns && v.autoColumns.length) > 0);
            if (r && r.ok && v && (!v.error || hasData)) {
              st.container = {
                __type: "element",
                name: "列表容器",
                strategy: "css",
                value: v.containerCss,
                css: v.containerCss,
                tag: v.containerTag || "div",
                attrs: {},
                text: "",
                strategies: [
                  { id: "wz1", kind: "css", value: v.containerCss, score: 80, enabled: true },
                ],
                primary: "wz1",
              };
              st.containerCount = v.count || 0;
              st.sampleRows = Array.isArray(v.sampleRows) ? v.sampleRows : [];
              st.autoColumns = Array.isArray(v.autoColumns) ? v.autoColumns : [];
              st.inferErr = v.error || "";
              // 自动出字段：表格识别到列 → 直接预填（用户可改；已拾取的不覆盖）
              if (st.autoColumns.length && !st.fields.some((f) => f.selector)) {
                st.fields = st.autoColumns.map((c, i) => ({
                  name: c.name || "col" + (i + 1),
                  kind: c.kind || "text",
                  attr: "",
                  regex: "",
                  selector: {
                    __type: "element",
                    tag: c.tag || "td",
                    css: c.css || "",
                    xpath: "",
                    text: "",
                    value: c.css || "",
                  },
                }));
              }
            } else {
              st.containerCount = 2;
              st.sampleRows = [];
              st.autoColumns = [];
              const errMsg = (v && v.error) || (r && r.error) || "";
              st.inferErr = errMsg || "识别失败（数据预览不可用）";
              if (errMsg && toast) toast("识别失败：" + errMsg, "warn");
            }
          } catch (e2) {
            st.containerCount = 2;
            st.inferErr = "识别异常（数据预览不可用）";
          }
        } else {
          st.containerCount = 2;
        }
        render();
      });
    }

    function pickField(idx) {
      doPick((elObj) => {
        const f = st.fields[idx];
        if (!f) return;
        f.selector = elObj;
        f.kind = kindOf(elObj);
        if (!f.name || /^col\d+$/.test(f.name)) f.name = nameOf(elObj, idx);
        render();
      });
    }

    function pickNext() {
      doPick((elObj) => {
        st.nextPage = elObj;
        render();
      });
    }

    function pickScroll() {
      doPick((elObj) => {
        st.scrollContainer = elObj;
        render();
      });
    }

    function doPick(cb) {
      if (!startPick) {
        toast("当前环境不支持拾取", "warn");
        return;
      }
      toast("请在目标页点两下元素 · Esc 取消", "ok");
      startPick((elObj) => {
        if (elObj) cb(elObj);
      });
    }

    async function doPreview() {
      if (!preview) {
        st.previewRows = [];
        st.previewCount = 0;
        return render();
      }
      st.busy = true;
      st.previewErr = "";
      render();
      try {
        const r = await preview({
          container: st.container,
          fields: st.fields.filter((f) => f.selector),
          limit: 0,
          sample: 5,
        });
        if (r && r.ok) {
          st.previewRows = r.rows || [];
          st.previewCount = r.count != null ? r.count : st.previewRows.length;
          if (!st.previewRows.length) st.previewErr = "抓到 0 条，请检查容器/字段选择器";
        } else {
          st.previewRows = null;
          st.previewErr = (r && r.error) || "抓取失败";
        }
      } catch (e) {
        st.previewRows = null;
        st.previewErr = e.message || "预览异常";
      }
      st.busy = false;
      render();
    }

    function buildInputs(opts) {
      const keepEmpty = !!(opts && opts.keepEmpty);
      return {
        browser: (document.getElementById("sw-browser-sel") || {}).value || (document.getElementById("scrape-browser-sel") || {}).value || "",
        container: st.container,
        fields: keepEmpty ? st.fields.slice() : st.fields.filter((f) => f.selector),
        limit: 0,
        maxPages: st.loadMode === "page" ? Math.max(1, st.maxPages) : 1,
        nextPage: st.loadMode === "page" ? st.nextPage : null,
        maxScrolls: st.loadMode === "scroll" ? Math.max(1, st.maxScrolls) : 0,
        scrollContainer: st.loadMode === "scroll" ? st.scrollContainer : null,
        targetCount: st.loadMode === "scroll" ? st.targetCount : 0,
        var: st.varName || "list",
        retries: 2,
        retryInterval: 1000,
        waitBefore: 500,
        waitAfter: st.loadMode === "scroll" ? 800 : 800,
        timeout: 30000,
      };
    }

    function finish() {
      // 写入门槛＝容器＋字段（预览仅是确认辅助，不作为硬门槛——否则按钮看似可点却无反馈）
      if (!st.container) {
        toast("请先在第 2 步选择列表容器", "warn");
        return;
      }
      if (!st.fields.some((f) => f.selector)) {
        toast("请先在第 3 步拾取至少 1 个字段", "warn");
        return;
      }
      // 效果预览：先进确认层（配置摘要 + 数据样例），确认后写入
      st.confirm = true;
      render();
    }

    /** 确认层「确认写入」→ 真正写入 */
    function doWrite() {
      const inputs = buildInputs({ keepEmpty: false });
      close();
      if (onDone) onDone(inputs);
    }

    // 初始化
    render();
    if (pageInfo) {
      pageInfo()
        .then((r) => {
          if (r && r.ok) {
            st.pageOk = true;
            st.pageTitle = r.title || r.url || "已连接";
            st.pageUrl = r.url || "";
            render();
          }
    // ── 🌐 向导浏览器手工选择 ──
    (function() {
      const typeSel = document.getElementById("sw-browser-type");
      const sessSel = document.getElementById("sw-browser-sel");
      const refreshBtn = document.getElementById("sw-browser-refresh");
      const bindBtn = document.getElementById("sw-browser-bind");
      const hint = document.getElementById("sw-browser-hint");
      if (!sessSel) return;

      async function refreshList() {
        try {
          const sessions = await window.flowcraft.browserListSessions();
          const items = (sessions && sessions.items) || (Array.isArray(sessions) ? sessions : []);
          const curVal = sessSel.value;
          sessSel.innerHTML = '<option value="">手动选择会话</option>';
          items.forEach(function(s) {
            const opt = document.createElement("option");
            opt.value = s.key || s.id || "";
            opt.textContent = (s.browser || "chrome") + " - " + (s.url || "").substring(0, 30);
            sessSel.appendChild(opt);
          });
          if (curVal) sessSel.value = curVal;
          if (hint) hint.textContent = items.length ? items.length + " 个会话" : "暂无会话";
        } catch(e) {
          if (hint) hint.textContent = "获取失败";
        }
      }

      if (refreshBtn) refreshBtn.onclick = refreshList;

      if (bindBtn) bindBtn.onclick = async function() {
        const browserType = typeSel ? typeSel.value : "chrome";
        if (hint) hint.textContent = "窗口将最小化，请点击目标浏览器窗口...";
        bindBtn.disabled = true;
        try {
          await window.flowcraft.winMinimize();
          await new Promise(r => setTimeout(r, 5000));
          await window.flowcraft.winRestore();
          var r = await window.flowcraft.rpaExec("browser.bind", {
            browser: browserType,
            var: "wizBrowser"
          });
          if (r && r.ok) {
            if (hint) hint.textContent = "✅ 已拾取";
            await refreshList();
            var k = r.vars && r.vars.wizBrowser;
            if (k) sessSel.value = k;
          } else {
            if (hint) hint.textContent = "❌ " + (r && r.error || "未检测到浏览器");
          }
        } catch(e) {
          if (hint) hint.textContent = "❌ " + e.message;
          try { await window.flowcraft.winRestore(); } catch(_) {}
        }
        bindBtn.disabled = false;
        bindBtn.textContent = "◎ 手工拾取窗口";
      };

      if (hint) hint.textContent = "点🔄刷新或拾取窗口";
    })();
        })
        .catch(() => {});
    }
  }

  global.ScrapeWizard = { open, STEPS, kindOf, nameOf };
})(window);
