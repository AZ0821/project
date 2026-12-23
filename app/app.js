/* ═══════════════════════════════════════════════════════
   CYAgent流程编辑器 · 两层架构原型交互逻辑
   ═══════════════════════════════════════════════════════ */

(function () {
  "use strict";
  var openElLibPicker; // 1.12.222: forward declare
  Object.defineProperty(window, "openElLibPicker", {
    get: function() { return openElLibPicker; },
    set: function(v) { openElLibPicker = v; },
    configurable: true
  });
      


  const global = window;

  // ─────────────────────────────────────────────────────
  // 状态
  // ─────────────────────────────────────────────────────
  const state = {
    layer: "main", // main | editor
    histTab: "recent", // recent | version
    histQuery: "",
    globals: {}, // 1.12.190: 全局变量 { name: { value, type, desc } }
    fnLib: [], // 1.12.192: 函数块定义 [{ id, name, desc, inputs, outputs, steps }] [{ id, name, desc, params, returns, steps }]
    main: {
      blocks: [],
      edges: [],
      selectedId: null,
      selectedEdgeId: null,
      nextId: 1,
    },
    editor: {
      activityId: null, // 当前编辑的业务处理块 id
      activityName: "",
      steps: [], // AST body
      selectedStepId: null,
      multiSel: new Set(), // 1.12.128 Ctrl/Shift 多选
      mode: "visual", // visual | code
      codeText: "",
      codeError: null,
      rev: 0,
      nextStepId: 1,
      collapsedCats: {},
    },
  };

  // ─────────────────────────────────────────────────────
  // DOM
  // ─────────────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const dom = {
    layerMain: $("#layer-main"),
    layerEditor: $("#layer-editor"),
    flowInfoBar: $("#flow-info-bar"),
      flowManageBar: $("#flow-manage-bar"),
      topbarActions: $("#topbar-actions"),
    mainNodes: $("#main-nodes"),
    mainEdges: $("#main-edges"),
    mainEmpty: $("#main-empty"),
    mainPropsBody: $("#main-props-body"),
    cmdList: $("#cmd-list"),
    cmdSearch: $("#cmd-search"),
    stepList: $("#step-list"),
    visualEmpty: $("#visual-empty"),
    visualCanvas: $("#visual-canvas"),
    codeCanvas: $("#code-canvas"),
    monacoContainer: $("#monaco-container"),
    monacoLoading: $("#monaco-loading"),
    codeStatusText: $("#code-status-text"),
    codeStatusDot: $("#code-status-dot"),
    propBody: $("#prop-body"),
    activityName: $("#activity-name"),
    modeToggle: $("#mode-toggle"),
    statusLeft: $("#status-left"),
    statusRight: $("#status-sync"),
    toastWrap: $("#toast-wrap"),
    // debug
    debugBar: $("#debug-bar"),
    debugBadge: $("#debug-badge"),
    debugMid: $("#debug-mid"),
    debugStats: $("#debug-stats"),
    logList: $("#log-list"),
    logBadge: $("#log-badge"),
    logBody: $("#log-body"),
    mainLogList: $("#main-log-list"),
    mainLogBadge: $("#main-log-badge"),
    mainLogBody: $("#main-log-body"),
  };

  // ─────────────────────────────────────────────────────
  // 工具
  // ─────────────────────────────────────────────────────
  function uid(prefix) {
    return prefix + "_" + (prefix === "b" ? state.main.nextId++ : state.editor.nextStepId++);
  }

  function toast(msg, type = "ok") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    dom.toastWrap.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }
  // 暴露到全局供 ext-manager / llm-api-manager / ocr-api-manager 等使用
  window.toast = toast;

  /** 非阻塞 inline 输入对话框（替代 prompt()，避免 Electron 焦点锁死） */
  window.showInlinePrompt = function(title, defaultValue, cb) {
    var old = document.getElementById("_inline-prompt");
    if (old) { old.remove(); return; }
    var dlg = document.createElement("div");
    dlg.id = "_inline-prompt";
    dlg.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--bg-panel,#fff);border:1px solid var(--border,#ccc);border-radius:8px;padding:16px 20px;z-index:10000;box-shadow:0 4px 24px rgba(0,0,0,.25);min-width:320px";
    dlg.innerHTML = '<div style="font-size:14px;font-weight:600;margin-bottom:10px" id="_ip-title"></div><input id="_ip-input" style="width:100%;padding:6px 10px;border:1px solid var(--border,#ccc);border-radius:4px;font-size:13px;box-sizing:border-box" /><div style="margin-top:12px;display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" id="_ip-cancel" style="padding:4px 14px">取消</button><button class="btn primary" id="_ip-ok" style="padding:4px 14px">确定</button></div>';
    dlg.querySelector("#_ip-title").textContent = title || "请输入：";
    document.body.appendChild(dlg);
    var inp = dlg.querySelector("#_ip-input");
    inp.value = defaultValue || "";
    inp.focus(); inp.select();
    var close = function() { dlg.remove(); };
    dlg.querySelector("#_ip-cancel").onclick = function() { close(); cb(null); };
    dlg.querySelector("#_ip-ok").onclick = function() { var v = inp.value; close(); cb(v); };
    inp.onkeydown = function(e) {
      if (e.key === "Enter") { var v = inp.value; close(); cb(v); }
      if (e.key === "Escape") { close(); cb(null); }
    };
  };

  function setStatus(left, right) {
    if (left != null) dom.statusLeft.textContent = left;
    if (right != null) dom.statusRight.textContent = right;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // 纯文本路径参数判定：给「手输路径」字段挂可选 📂 选择器（非 file/dir 类型）
  function isTextPathParam(p, cmdId) {
    const k = String(p.key || "");
    // 同名非路径参数排除：JSON取值路径/邮箱文件夹/表名/前缀/属性名/输出变量
    if (/^(var|pattern|prefix|attr|folder|dest|srcTable|dstTable|errorVar|outputVar|varName|condition|regex|repl|table|sheet|cell|col|row|field|op|mode|kind|format|encoding|delimiter|lang|timeout|retries|wait|delay|url|selector|text|message|subject|host|port|user|pass|sql|conn|db|wb|doc|ppt|app|list|value|name|id|key|expr|script|code|result|item|index|count|from|to|date|time|start|end|step|dirMode)$/.test(k)) return false;
    if (cmdId === "data.json" && k === "path") return false;
    if (cmdId === "data.csv" && (k === "path" || k === "delimiter")) return false;
    // 命令级排除：source 字段是纯文本/日期而非文件路径（1.12.155）
    const NON_PATH_SOURCE = new Set([
      "data.string", "data.regex", "data.list", "data.json",
      "datetime.format", "datetime.add", "datetime.diff", "datetime.parts",
      "datetime.compare", "datetime.timestamp", "datetime.workday", "datetime.timezone",
      "datetime.lunar", "datetime.duration", "datetime.set", "datetime.week", "datetime.holiday",
    ]);
    if (k === "source" && NON_PATH_SOURCE.has(cmdId)) return false;
    // 键名直判
    if (/^(path|src|dst|out|file|dir|tpl|paths|attachments|savePath|imgPath|tplPath|source|fileList|dirPath|filePath|srcPath|dstPath|outPath|pdfPath|docPath|xlsxPath|csvPath|dbFile|img|image|picture|template|srcFile|dstFile|outFile|outDir|saveDir|srcDir|dstDir)$/.test(k)) return true;
    // 标签兜底（中文标签含路径/文件/目录/附件）
    const lab = String(p.label || "");
    if (/(文件路径|保存路径|源路径|目标路径|输出路径|目录路径|附件|图片|模板|文件|路径)/.test(lab) && !/(变量|文件名匹配|前缀|属性|文件夹$|表名|取值路径)/.test(lab)) return true;
    return false;
  }

  // 枚举类文本参数的建议下拉（datalist）——仍可手输 / ${变量}
  const TEXT_ENUM_SUGGESTIONS = {
    browserType: ["qax", "360", "chrome", "edge", "firefox"],
    position: ["end", "start"],
    frame: ["main"],
    attr: ["text", "href", "src", "value", "class", "id", "title", "alt", "placeholder", "innerHTML"],
    lang: ["zh-Hans-CN", "zh-CN", "en-US", "en-GB", "ja-JP", "ko-KR"],
    color: ["red", "blue", "green", "orange", "yellow", "black", "white", "gray", "#ff0000", "#00ff00", "#0000ff"],
    fill: ["red", "blue", "green", "orange", "yellow", "black", "white", "gray", "#ffff00", "#ff0000"],
    numFmt: ["General", "0.00", "#,##0", "#,##0.00", "0%", "yyyy-mm-dd", "yyyy-mm-dd hh:mm:ss", "¥#,##0.00"],
    fontName: ["宋体", "黑体", "微软雅黑", "楷体", "仿宋", "Arial", "Calibri", "Times New Roman"],
    format: ["YYYY-MM-DD HH:mm:ss", "YYYY-MM-DD", "HH:mm:ss", "YYYY/MM/DD", "YYYY年MM月DD日", "YYYY-MM-DD HH:mm:ss.SSS"],
    delimiter: [",", ";", "\\t", "|"],
    fromTz: ["Asia/Shanghai", "Asia/Tokyo", "Asia/Hong_Kong", "Asia/Singapore", "UTC", "America/New_York", "America/Los_Angeles", "Europe/London", "Europe/Paris", "Australia/Sydney"],
    toTz: ["Asia/Shanghai", "Asia/Tokyo", "Asia/Hong_Kong", "Asia/Singapore", "UTC", "America/New_York", "America/Los_Angeles", "Europe/London", "Europe/Paris", "Australia/Sydney"],
  };
  function textEnumSuggestions(p) {
    if (p.type !== "text" && p.type != null) return null;
    const list = TEXT_ENUM_SUGGESTIONS[p.key];
    return Array.isArray(list) && list.length ? list : null;
  }

  // ─────────────────────────────────────────────────────
  // 变量注册表（设计时静态生成）：命令放入流程即登记输出变量，
  // 后续命令可经「{$} 变量菜单」引用；命名撞名自动去重。
  // ─────────────────────────────────────────────────────
  const CONTAINER_IDS = new Set(["flow.loopCount", "flow.loopWhile", "flow.loopEach", "excel.eachRow", "db.eachRow"]);

  /** 全流程步骤产出（按执行顺序，含嵌套容器） */
  function collectFlowVars() {
    const items = [];
    const outputsOf = (s) => {
      const cmd = findCommand(s.commandId);
      const names = [];
      const srcName = (cmd && cmd.name) || s.commandId || "";
      const hasVar = cmd && (cmd.inputs || []).some((p) => p.key === "var");
      const main = hasVar && s.inputs && s.inputs.var != null ? String(s.inputs.var).trim() : "";
      if (main) {
        names.push({ name: main, derived: false, parent: null, src: srcName, stepId: s.id });
        for (const suf of (typeof derivedVarsOf === "function" ? derivedVarsOf(s.commandId) : [])) {
          names.push({ name: main + suf, derived: true, parent: main, src: srcName, stepId: s.id });
        }
      }
      if (CONTAINER_IDS.has(s.commandId)) {
        const iv = String((s.inputs && (s.inputs.itemVar || s.inputs.rowVar)) || "").trim();
        if (iv) {
          names.push({ name: iv, derived: false, parent: null, src: srcName, stepId: s.id, local: true });
          names.push({ name: iv + "_i", derived: true, parent: iv, src: srcName, stepId: s.id, local: true });
          names.push({ name: iv + "_index", derived: true, parent: iv, src: srcName, stepId: s.id, local: true });
          if (s.commandId !== "flow.loopCount" && s.commandId !== "flow.loopWhile" && s.commandId !== "flow.loopEach") names.push({ name: iv + "_row", derived: true, parent: iv, src: srcName, stepId: s.id, local: true });
        }
      }
      return names;
    };
    let order = 0;
    const walk = (list, scope, localTo) => {
      for (const s of list || []) {
        if (!s || s.enabled === false) continue;
        for (const n of outputsOf(s)) {
          items.push(Object.assign({}, n, { scope, localTo: n.local ? s.id : localTo, order: order++ }));
        }
        const ins = s.inputs || {};
        const isLoop = CONTAINER_IDS.has(s.commandId);
        if (Array.isArray(ins.bodySteps)) walk(ins.bodySteps, isLoop ? "loop" : scope, isLoop ? s.id : localTo);
        if (Array.isArray(ins.elseSteps)) walk(ins.elseSteps, scope === "loop" ? "loop" : "branch", localTo);
        for (const br of ins.branches || []) if (br && Array.isArray(br.steps)) walk(br.steps, scope === "loop" ? "loop" : "branch", localTo);
      }
    };
    for (const b of state.main.blocks || []) {
      if (b.type === "activity" && b.activity && Array.isArray(b.activity.steps)) walk(b.activity.steps, "flow", null);
      else if (b.type === "ifblock" && b.props) {
        walk(b.props.thenSteps, "branch", null);
        walk(b.props.elseSteps, "branch", null);
      }
    }
    if (state.layer === "editor" && Array.isArray(state.editor.steps)) walk(state.editor.steps, "flow", null);
    // 全局/块内变量插到最前（不受步骤位置限制，任何步骤都可见）
    const _gv = getGlobalVars();
    const _gvItems = Object.keys(_gv).map(function(k) {
      return { name: k, derived: false, parent: null, src: "全局变量", stepId: "__global__", scope: "global", order: -2 };
    });
    const _bv = getBlockVars();
    const _bvItems = Object.keys(_bv).map(function(k) {
      return { name: k, derived: false, parent: null, src: "块内变量", stepId: "__local__", scope: "local", order: -1 };
    });
    items.unshift(..._bvItems, ..._gvItems);
    const seen = new Set();
    return items.filter((it) => {
      const k = it.name + "|" + it.stepId;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  /** 当前步骤所在循环容器 id（无则 null） */
  function enclosingLoopOf(stepId) {
    let found = null;
    const walk = (list, enc) => {
      for (const s of list || []) {
        if (!s) continue;
        if (s.id === stepId) { found = enc; return true; }
        const ins = s.inputs || {};
        const isLoop = CONTAINER_IDS.has(s.commandId);
        if (Array.isArray(ins.bodySteps) && walk(ins.bodySteps, isLoop ? s.id : enc)) return true;
        if (Array.isArray(ins.elseSteps) && walk(ins.elseSteps, enc)) return true;
        for (const br of ins.branches || []) if (br && walk(br.steps, enc)) return true;
      }
      return false;
    };
    for (const b of state.main.blocks || []) {
      if (b.type === "activity" && b.activity) { if (walk(b.activity.steps, null)) break; }
      else if (b.type === "ifblock" && b.props) {
        if (walk(b.props.thenSteps, null) || walk(b.props.elseSteps, null)) break;
      }
    }
    return found;
  }

  /** 当前步骤之前可见的变量（时序：只看更早步骤；循环项变量仅循环体内可见） */
  function visibleVarsFor(stepId) {
    const items = collectFlowVars();
    const idx = items.findIndex((it) => it.stepId === stepId);
    const before = idx < 0 ? items : items.slice(0, idx);
    const enc = enclosingLoopOf(stepId);
    return before.filter((it) => !it.localTo || it.localTo === enc);
  }

  /** 输出变量撞名自动去重（dt → dt2 → dt3） */
  function dedupeVarName(base) {
    const name = String(base || "").trim() || "var";
    const used = new Set(collectFlowVars().map((v) => v.name));
    if (!used.has(name)) return name;
    for (let i = 2; i < 200; i++) if (!used.has(name + i)) return name + i;
    return name + "_" + Date.now();
  }

  /** 插入命令时的输入构建（预填句柄 + 输出变量撞名去重） */
  function buildStepInputs(cmd) {
    const inputs = linkExcelHandles(cmd, buildCommandInputs(cmd));
    const varP = (cmd.inputs || []).find((p) => p.key === "var");
    if (varP && inputs.var != null && String(inputs.var).trim()) {
      inputs.var = dedupeVarName(String(inputs.var).trim());
    }
    return inputs;
  }

  // 测试钩子：变量注册表外部可断言
  global.__fcVars = {
    collect: () => collectFlowVars(),
    visible: (stepId) => visibleVarsFor(stepId),
    dedupe: (base) => dedupeVarName(base),
  };

  /** {$} 变量菜单按钮（文本/多行参数通用） */
  function varPickBtn(p) {
    var gvKeys = Object.keys(state.globals || {});
    var opts = '<option value="">\ud83c\udf10 \u53d8\u91cf</option>';
    for (var gi = 0; gi < gvKeys.length; gi++) {
      opts += '<option value="' + escapeHtml(gvKeys[gi]) + '">' + escapeHtml(gvKeys[gi]) + '</option>';
    }
    return '<select class="xl-sel" data-var-sel="' + p.key + '" style="width:72px;font-size:10px;padding:2px" title="\u9009\u62e9\u5168\u5c40\u53d8\u91cf\u63d2\u5165">' + opts + '</select><button type="button" class="btn sm" data-var-pick="' + p.key + '" title="\u63d2\u5165\u53d8\u91cf\u5f15\u7528\uff08\u5f53\u524d\u6b65\u9aa4\u4e4b\u524d\u4ea7\u751f\u7684\uff09">{$}</button>';
  }

  /** 往输入框光标处插入变量名 */
  function insertVarRef(inputEl, name) {
    if (!inputEl) return;
    const token = name;
    const s = inputEl.selectionStart != null ? inputEl.selectionStart : inputEl.value.length;
    const e = inputEl.selectionEnd != null ? inputEl.selectionEnd : s;
    inputEl.value = inputEl.value.slice(0, s) + token + inputEl.value.slice(e);
    inputEl.dispatchEvent(new Event("input", { bubbles: true }));
    inputEl.focus();
    try { inputEl.setSelectionRange(s + token.length, s + token.length); } catch (_) {}
  }

  // 变量菜单（主变量折叠展开派生项）；点击名称插入，点箭头展开/收起
  let varMenuEl = null;
  let varMenuForInput = null;
  function closeVarMenu() {
    if (varMenuEl) { try { varMenuEl.remove(); } catch (_) {} }
    varMenuEl = null;
    varMenuForInput = null;
  }
  function openVarMenu(anchorBtn, inputEl, stepId) {
    closeVarMenu();
    const vars = visibleVarsFor(stepId);
    varMenuForInput = inputEl;
    const el = document.createElement("div");
    el.className = "var-menu";
    if (!vars.length) {
      el.innerHTML = `<div class="var-menu-empty">前面的命令还没有输出变量</div>`;
    } else {
      const roots = vars.filter((v) => !v.derived);
      el.innerHTML = roots.map((v) => {
        const kids = vars.filter((k) => k.derived && k.parent === v.name);
        const scopeTag = v.scope === "branch" ? ` <span class="var-tag warn">分支内</span>` : v.scope === "loop" ? ` <span class="var-tag">循环内</span>` : "";
        return `
        <div class="var-menu-root" data-vn="${escapeHtml(v.name)}">
          <span class="var-menu-arrow" data-var-toggle="1">${kids.length ? "▸" : ""}</span>
          <span class="var-menu-name">${escapeHtml(v.name)}</span>${scopeTag}
          <span class="var-menu-src" title="${escapeHtml(v.src)}">${escapeHtml(v.src)}</span>
        </div>
        ${kids.length ? `<div class="var-menu-kids" hidden>${kids.map((k) => `
          <div class="var-menu-item derived" data-vn="${escapeHtml(k.name)}" title="${escapeHtml(k.src)}">${escapeHtml(k.name)}</div>`).join("")}</div>` : ""}`;
      }).join("");
    }
    document.body.appendChild(el);
    const r = anchorBtn.getBoundingClientRect();
    el.style.left = Math.min(window.innerWidth - 280, r.left) + "px";
    el.style.top = Math.min(window.innerHeight - 320, r.bottom + 6) + "px";
    varMenuEl = el;
    el.addEventListener("click", (e) => {
      const toggle = e.target.closest("[data-var-toggle]");
      const row = e.target.closest("[data-vn]");
      if (toggle && row) {
        const kids = row.nextElementSibling;
        if (kids && kids.classList.contains("var-menu-kids")) {
          kids.hidden = !kids.hidden;
          toggle.textContent = kids.hidden ? "▸" : "▾";
        }
        e.stopPropagation();
        return;
      }
      if (row && row.dataset.vn) {
        insertVarRef(varMenuForInput, row.dataset.vn);
        closeVarMenu();
      }
    });
    setTimeout(() => {
      const onDoc = (e) => {
        if (varMenuEl && !varMenuEl.contains(e.target) && e.target !== anchorBtn) {
          closeVarMenu();
          document.removeEventListener("mousedown", onDoc, true);
        }
      };
      document.addEventListener("mousedown", onDoc, true);
    }, 0);
  }

  /** 属性面板引用校验提示：变量名 ← 来源 / ⚠ 未找到（仅提示不拦截） */
  function renderRefHints(stepId) {
    const body = dom.propBody;
    if (!body) return;
    body.querySelectorAll(".var-ref-hint").forEach((n) => n.remove());
    const all = collectFlowVars();
    const vis = visibleVarsFor(stepId);
    const selfOut = all.filter((v) => v.stepId === stepId).map((v) => v.name);
    body.querySelectorAll("[data-pkey]").forEach((inp) => {
      if (inp.tagName !== "INPUT" && inp.tagName !== "TEXTAREA") return;
      const raw = String(inp.value || "");
      const _allNames = [...new Set([...selfOut, ...vis.map(v=>v.name)])];
      const refs = [];
      for (const m of raw.matchAll(/\$\{([^}]+)\}/g)) refs.push(m[1].trim());
      for (const _w of raw.match(/[a-zA-Z_\u4e00-\u9fff][\w\u4e00-\u9fff]*/g) || []) { if (_allNames.includes(_w) && !refs.includes(_w)) refs.push(_w); }
      if (!refs.length) return;
      const row = inp.closest(".form-row") || inp.parentElement;
      const hint = document.createElement("div");
      hint.className = "var-ref-hint";
      hint.innerHTML = refs.map((r) => {
        if (selfOut.includes(r)) return `<span class="ok">🟢 ${escapeHtml(r)} ← 本步输出</span>`;
        const hit = vis.find((v) => v.name === r);
        return hit
          ? `<span class="ok" title="${escapeHtml(hit.src)}">🔗 ${escapeHtml(r)} ← ${escapeHtml(hit.src)}</span>`
          : `<span class="bad">⚠ 未找到变量 ${escapeHtml(r)}（前面没有命令产生它）</span>`;
      }).join(" · ");
      if (row && row.parentElement) row.parentElement.insertBefore(hint, row.nextSibling);
    });
  }

  /** 变量面板「流程变量（设计时）」区 */
  // 1.12.190: 变量作用域系统
  function getGlobalVars() {
    return state.globals || {};
  }
  function getBlockVars() {
    var block = state.editor.activityId ? findBlock(state.editor.activityId) : null;
    return (block && block.localVars) || {};
  }
  function setGlobalVar(name, value, type, desc) {
    if (!name) return false;
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) { toast("变量名仅允许字母/数字/下划线，且不能以数字开头", "warn"); return false; }
    if (!state.globals) state.globals = {};
    var now = Date.now();
    var prev = state.globals[name];
    state.globals[name] = {
      value: value, type: type || "any", desc: desc || "",
      scope: "global",
      source: prev ? prev.source : "manual",
      createdAt: prev ? prev.createdAt : now,
      updatedAt: now,
    };
    return true;
  }
  function setBlockVar(name, value, type, desc) {
    if (!name) return false;
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) { toast("变量名仅允许字母/数字/下划线，且不能以数字开头", "warn"); return false; }
    var block = state.editor.activityId ? findBlock(state.editor.activityId) : null;
    if (!block) return false;
    if (!block.localVars) block.localVars = {};
    // R4: 块内不允许与全局同名
    var gv = getGlobalVars();
    if (name in gv && !(name in block.localVars)) {
      if (!confirm("全局已存在变量「" + name + "」，块内将覆盖全局（同名）。继续？")) return false;
    }
    var now = Date.now();
    var prev = block.localVars[name];
    block.localVars[name] = {
      value: value, type: type || "any", desc: desc || "",
      scope: "local",
      source: prev ? prev.source : "manual",
      createdAt: prev ? prev.createdAt : now,
      updatedAt: now,
    };
    return true;
  }
  function resolveVarScope(name, subParams) {
    if (subParams && name in subParams) return { scope: "param", value: subParams[name] };
    var bv = getBlockVars();
    if (name in bv) return { scope: "local", value: bv[name].value };
    var gv = getGlobalVars();
    if (name in gv) return { scope: "global", value: gv[name].value };
    return null;
  }
  function writeOutputScoped(name, value, scope) {
    if (scope === "global") {
      setGlobalVar(name, value);
    } else {
      setBlockVar(name, value);
    }
  }

  // 1.12.192: fnblock binding panel HTML
  // 1.12.197: global handlers for fnblock params/returns (inline onclick)
  
  function fnBindingHtml(block) {
    var params = (block.props.params || []);
    var returns = (block.props.returns || []);
    var html = '<div class="form-section">📌 入参定义</div>';
    params.forEach(function(pa, i) {
      html += '<div style="display:flex;gap:4px;align-items:center;margin-bottom:3px;font-size:11px">' +
        '<input data-fp-name="' + i + '" value="' + (pa.name || '').replace(/"/g, '&quot;') + '" placeholder="参数名" style="flex:1;min-width:0;padding:3px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px;font-family:monospace" />' +
        '<select data-fp-type="' + i + '" style="width:70px;padding:3px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px">' +
          ['string','number','boolean','json','any'].map(function(t) { return '<option' + (pa.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
        '</select>' +
        '<input data-fp-def="' + i + '" value="' + (pa.default || '').replace(/"/g, '&quot;') + '" placeholder="默认" style="flex:1;min-width:0;padding:3px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px" />' +
        '<button data-fp-del="' + i + '" style="width:22px;height:22px;border:none;background:none;cursor:pointer;font-size:11px;flex-shrink:0">🗑</button>' +
      '</div>';
    });
    html += '<button class="btn sm ghost" id="fp-add-param" style="width:100%;font-size:11px;margin-bottom:8px">＋ 添加入参</button>';
    html += '<div class="form-section">📌 出参定义</div>';
    returns.forEach(function(ra, i) {
      html += '<div style="display:flex;gap:4px;align-items:center;margin-bottom:3px;font-size:11px">' +
        '<input data-fr-name="' + i + '" value="' + (ra.name || '').replace(/"/g, '&quot;') + '" placeholder="返回名" style="flex:1;min-width:0;padding:3px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px;font-family:monospace" />' +
        '<select data-fr-type="' + i + '" style="width:70px;padding:3px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px">' +
          ['string','number','boolean','json','any'].map(function(t) { return '<option' + (ra.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
        '</select>' +
        '<button data-fr-del="' + i + '" style="width:22px;height:22px;border:none;background:none;cursor:pointer;font-size:11px;flex-shrink:0">🗑</button>' +
      '</div>';
    });
    html += '<button class="btn sm ghost" id="fp-add-ret" style="width:100%;font-size:11px;margin-bottom:8px">＋ 添加出参</button>';
    return html;
  }

// 1.12.192: 函数块（Function Block）系统
  function getFnLib() {
    return state.fnLib || [];
  }
  function getFnById(fnId) {
    return getFnLib().find(function(f) { return f.id === fnId; }) || null;
  }
  function createFnDef(name, desc, inputs, outputs) {
    var fn = {
      id: "fn_" + Date.now().toString(36),
      name: name || "未命名函数块",
      desc: desc || "",
      inputs: inputs || [],
      outputs: outputs || [],
      steps: [],
    };
    if (!state.fnLib) state.fnLib = [];
    state.fnLib.push(fn);
    return fn;
  }
  function updateFnDef(fnId, patch) {
    var fn = getFnById(fnId);
    if (!fn) return null;
    Object.assign(fn, patch);
    return fn;
  }
  function deleteFnDef(fnId) {
    if (!state.fnLib) return false;
    state.fnLib = state.fnLib.filter(function(f) { return f.id !== fnId; });
    return true;
  }

  // ── 契约编辑器 ──
  var _fnEditState = { fnId: null, inputs: [], outputs: [] };
  function openFnEditor(fnId, onSaved) {
    var modal = document.getElementById("fn-editor");
    if (!modal) return;
    var existing = fnId ? getFnById(fnId) : null;
    _fnEditState.fnId = fnId || null;
    _fnEditState.inputs = existing ? JSON.parse(JSON.stringify(existing.inputs || [])) : [];
    _fnEditState.outputs = existing ? JSON.parse(JSON.stringify(existing.outputs || [])) : [];

    var nameInp = document.getElementById("fn-name");
    var descInp = document.getElementById("fn-desc");
    if (nameInp) nameInp.value = existing ? existing.name : "";
    if (descInp) descInp.value = existing ? (existing.desc || "") : "";

    renderFnPorts();
    // 绑定按钮
    var addInp = document.getElementById("fn-add-input");
    if (addInp) addInp.onclick = function() {
      _fnEditState.inputs.push({ id: "p_" + Date.now().toString(36), name: "input" + (_fnEditState.inputs.length + 1), type: "string", required: true, default: "", desc: "" });
      renderFnPorts();
    };
    var addOut = document.getElementById("fn-add-output");
    if (addOut) addOut.onclick = function() {
      _fnEditState.outputs.push({ id: "p_" + Date.now().toString(36), name: "result" + (_fnEditState.outputs.length + 1), type: "string", desc: "" });
      renderFnPorts();
    };
    // 保存
    function doSave() {
      var nm = (nameInp && nameInp.value.trim()) || "未命名函数块";
      var ds = (descInp && descInp.value) || "";
      if (_fnEditState.fnId) {
        updateFnDef(_fnEditState.fnId, { name: nm, desc: ds, inputs: _fnEditState.inputs, outputs: _fnEditState.outputs });
      } else {
        createFnDef(nm, ds, _fnEditState.inputs, _fnEditState.outputs);
      }
      renderFnLibList();
      return nm;
    }
    var saveBtn = document.getElementById("fn-save");
    if (saveBtn) saveBtn.onclick = function() {
      doSave();
      modal.classList.add("hidden");
      toast("函数块定义已保存", "ok");
    };
    var saveEditBtn = document.getElementById("fn-save-edit");
    if (saveEditBtn) saveEditBtn.onclick = function() {
      doSave();
      modal.classList.add("hidden");
      toast("函数块定义已保存，请在画布上双击函数块编辑步骤", "ok");
    };
    var cancelBtn = document.getElementById("fn-cancel");
    if (cancelBtn) cancelBtn.onclick = function() { modal.classList.add("hidden"); };
    var closeBtn = document.getElementById("fn-editor-close");
    if (closeBtn) { closeBtn.onclick = null; closeBtn.addEventListener("click", function() { modal.classList.add("hidden"); }); }

    modal.classList.remove("hidden");
  }

  function renderFnPorts() {
    // 输入端口
    var inList = document.getElementById("fn-inputs-list");
    if (inList) {
      inList.innerHTML = _fnEditState.inputs.map(function(f, i) {
        return '<div style="display:flex;align-items:center;gap:4px;padding:3px 8px;border-bottom:1px solid var(--border);font-size:11px">' +
          '<select data-fn-in-type="' + i + '" style="width:60px;padding:2px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:10px">' +
            ["string","number","boolean","json","any"].map(function(t) { return '<option' + (f.type === t ? " selected" : "") + ">" + t + "</option>"; }).join("") +
          "</select>" +
          '<input data-fn-in-name="' + i + '" value="' + (f.name || "").replace(/"/g, "&quot;") + '" style="flex:1;min-width:0;padding:2px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px;font-family:monospace" />' +
          '<select data-fn-in-req="' + i + '" style="width:50px;padding:2px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:10px">' +
            '<option' + (f.required ? ' selected' : '') + '>必填</option><option' + (!f.required ? ' selected' : '') + '>选填</option>' +
          "</select>" +
          '<input data-fn-in-def="' + i + '" value="' + (f.default || "").replace(/"/g, "&quot;") + '" placeholder="默认" style="flex:1;min-width:0;padding:2px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px" />' +
          '<button data-fn-in-del="' + i + '" style="width:22px;height:22px;border:none;background:none;cursor:pointer;font-size:11px;flex-shrink:0">🗑</button>' +
        "</div>";
      }).join("");
      inList.querySelectorAll("[data-fn-in-name]").forEach(function(inp) {
        inp.onchange = function() { _fnEditState.inputs[Number(inp.getAttribute("data-fn-in-name"))].name = inp.value.trim(); };
      });
      inList.querySelectorAll("[data-fn-in-type]").forEach(function(sel) {
        sel.onchange = function() { _fnEditState.inputs[Number(sel.getAttribute("data-fn-in-type"))].type = sel.value; };
      });
      inList.querySelectorAll("[data-fn-in-req]").forEach(function(sel) {
        sel.onchange = function() { _fnEditState.inputs[Number(sel.getAttribute("data-fn-in-req"))].required = sel.value === "必填"; };
      });
      inList.querySelectorAll("[data-fn-in-def]").forEach(function(inp) {
        inp.onchange = function() { _fnEditState.inputs[Number(inp.getAttribute("data-fn-in-def"))].default = inp.value; };
      });
      inList.querySelectorAll("[data-fn-in-del]").forEach(function(btn) {
        btn.onclick = function() { _fnEditState.inputs.splice(Number(btn.getAttribute("data-fn-in-del")), 1); renderFnPorts(); };
      });
    }
    // 输出端口
    var outList = document.getElementById("fn-outputs-list");
    if (outList) {
      outList.innerHTML = _fnEditState.outputs.map(function(f, i) {
        return '<div style="display:flex;align-items:center;gap:4px;padding:3px 8px;border-bottom:1px solid var(--border);font-size:11px">' +
          '<select data-fn-out-type="' + i + '" style="width:60px;padding:2px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:10px">' +
            ["string","number","boolean","json","any"].map(function(t) { return '<option' + (f.type === t ? " selected" : "") + ">" + t + "</option>"; }).join("") +
          "</select>" +
          '<input data-fn-out-name="' + i + '" value="' + (f.name || "").replace(/"/g, "&quot;") + '" style="flex:1;min-width:0;padding:2px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px;font-family:monospace" />' +
          '<input data-fn-out-desc="' + i + '" value="' + (f.desc || "").replace(/"/g, "&quot;") + '" placeholder="描述" style="flex:1;min-width:0;padding:2px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px" />' +
          '<button data-fn-out-del="' + i + '" style="width:22px;height:22px;border:none;background:none;cursor:pointer;font-size:11px;flex-shrink:0">🗑</button>' +
        "</div>";
      }).join("");
      outList.querySelectorAll("[data-fn-out-name]").forEach(function(inp) {
        inp.onchange = function() { _fnEditState.outputs[Number(inp.getAttribute("data-fn-out-name"))].name = inp.value.trim(); };
      });
      outList.querySelectorAll("[data-fn-out-type]").forEach(function(sel) {
        sel.onchange = function() { _fnEditState.outputs[Number(sel.getAttribute("data-fn-out-type"))].type = sel.value; };
      });
      outList.querySelectorAll("[data-fn-out-desc]").forEach(function(inp) {
        inp.onchange = function() { _fnEditState.outputs[Number(inp.getAttribute("data-fn-out-desc"))].desc = inp.value; };
      });
      outList.querySelectorAll("[data-fn-out-del]").forEach(function(btn) {
        btn.onclick = function() { _fnEditState.outputs.splice(Number(btn.getAttribute("data-fn-out-del")), 1); renderFnPorts(); };
      });
    }
  }

  // ── 函数块库列表（块库侧）──
  function renderFnLibList() {
    var el = document.getElementById("fn-lib-list");
    if (!el) return;
    var fns = getFnLib();
    if (!fns.length) {
      el.innerHTML = '<div class="muted" style="padding:8px;text-align:center;font-size:11px">暂无函数块，点「＋ 新建」创建</div>';
      return;
    }
    el.innerHTML = fns.map(function(fn) {
      return '<div class="fn-lib-item" data-fn-drag="' + fn.id + '" style="display:flex;align-items:center;gap:4px;padding:4px 6px;border:1px solid var(--border);border-radius:6px;margin-bottom:4px;cursor:grab;font-size:11px">' +
        '<span>📌</span>' +
        '<div style="flex:1;min-width:0">' +
          '<div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + fn.name + '</div>' +
          '<div class="muted" style="font-size:10px">In:' + fn.inputs.length + ' Out:' + fn.outputs.length + ' · ' + fn.steps.length + ' 步</div>' +
        "</div>" +
        '<button class="btn sm ghost" data-fn-edit="' + fn.id + '" style="padding:2px 4px;font-size:10px" title="编辑定义">✏️</button>' +
        '<button class="btn sm ghost" data-fn-del="' + fn.id + '" style="padding:2px 4px;font-size:10px" title="删除">🗑</button>' +
      "</div>";
    }).join("");
    // 编辑/删除
    el.querySelectorAll("[data-fn-edit]").forEach(function(btn) {
      btn.addEventListener("click", function(ev) {
        ev.stopPropagation();
        openFnEditor(btn.getAttribute("data-fn-edit"));
      });
    });
    el.querySelectorAll("[data-fn-del]").forEach(function(btn) {
      btn.addEventListener("click", function(ev) {
        ev.stopPropagation();
        var fid = btn.getAttribute("data-fn-del");
        var fn = getFnById(fid);
        if (!confirm("确认删除函数块「" + ((fn && fn.name) || fid) + "」？")) return;
        deleteFnDef(fid);
        renderFnLibList();
        toast("已删除函数块", "ok");
      });
    });
  }

  function renderFlowVars() {
    const el = document.querySelector("#var-static");
    if (!el) return;
    const gv = getGlobalVars();
    const bv = getBlockVars();
    const gvKeys = Object.keys(gv);
    const bvKeys = Object.keys(bv);
    const blockName = state.editor.activityName || "当前块";

    let html = "";

    // 全局变量
    html += '<div style="margin-bottom:8px"><div style="font-size:11px;font-weight:700;color:var(--accent);margin-bottom:4px">🌐 全局变量 <span class="muted">(' + gvKeys.length + ')</span></div>';
    if (!gvKeys.length) {
      html += '<div class="muted" style="padding:4px 0;font-size:11px">无全局变量</div>';
    } else {
      gvKeys.forEach(function(k) {
        var v = gv[k];
        html += '<div class="var-item static" style="display:flex;align-items:center;gap:4px;padding:3px 6px;border-bottom:1px solid var(--border)">' +
          '<span style="color:#3fb950;font-size:14px;flex-shrink:0">\u25CF</span>' +
          (state.layer === 'editor' ? '<span style="flex-shrink:0;font-size:10px;opacity:.5" title="全局变量请在第一层编辑">🔒</span>' : '') +
          '<span style="font-size:11px;font-weight:600;flex:1;cursor:pointer;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" data-var-insert="' + k + '" title="点击插入引用">' + k + '</span>' +
          '<span class="muted" style="font-size:10px;flex-shrink:0">' + (v.type || "any") + '</span>' +
          (state.layer !== 'editor' ? '<button class="btn sm ghost" data-var-edit-global="' + k + '" style="padding:1px 4px;font-size:10px" title="编辑">✏️</button>' +
          '<button class="btn sm ghost" data-var-del-global="' + k + '" style="padding:1px 4px;font-size:10px" title="删除">🗑</button>' : '<button class="btn sm ghost" data-var-insert="' + k + '" style="padding:1px 4px;font-size:10px" title="引用">📋</button>') +
        '</div>';
      });
    }
    html += '</div>';

    // 块内变量
    html += '<div style="margin-bottom:8px"><div style="font-size:11px;font-weight:700;color:var(--text-2);margin-bottom:4px">📦 块内变量（' + escapeHtml(blockName) + '）<span class="muted">(' + bvKeys.length + ')</span></div>';
    if (!bvKeys.length) {
      html += '<div class="muted" style="padding:4px 0;font-size:11px">命令输出变量即时出现在这里</div>';
    } else {
      bvKeys.forEach(function(k) {
        var v = bv[k];
        html += '<div class="var-item static" style="display:flex;align-items:center;gap:4px;padding:3px 6px;border-bottom:1px solid var(--border)">' +
          '<span style="color:#58a6ff;font-size:14px;flex-shrink:0">\u25CF</span>' +
          '<span style="font-size:11px;font-weight:600;flex:1;cursor:pointer;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" data-var-insert="' + k + '" title="点击插入引用">' + k + '</span>' +
          '<span class="muted" style="font-size:10px;flex-shrink:0">' + (v.type || "any") + '</span>' +
          '<button class="btn sm ghost" data-var-promote="' + k + '" style="padding:1px 4px;font-size:10px" title="提升为全局">🌐</button>' +
          '<button class="btn sm ghost" data-var-edit-local="' + k + '" style="padding:1px 4px;font-size:10px" title="编辑">✏️</button>' +
          '<button class="btn sm ghost" data-var-del-local="' + k + '" style="padding:1px 4px;font-size:10px" title="删除">🗑</button>' +
        '</div>';
      });
    }
    html += '</div>';

    // 命令输出变量（从 collectFlowVars 收集的步骤输出）
    try {
      var flowVars = typeof collectFlowVars === 'function' ? collectFlowVars() : [];
      var _seen = {};
      var outVars = flowVars.filter(function(v) {
        if (!v || v.derived) return false;
        if (v.scope === 'global' || v.scope === 'local') return false;
        if (_seen[v.name]) return false;
        _seen[v.name] = true;
        return true;
      });
      if (outVars.length) {
        html += '<div style="margin-bottom:8px"><div style="font-size:11px;font-weight:700;color:var(--text-2);margin-bottom:4px">📤 命令输出变量 <span class="muted">(' + outVars.length + ')</span></div>';
        outVars.forEach(function(v) {
          html += '<div class="var-item static" style="display:flex;align-items:center;gap:4px;padding:3px 6px;border-bottom:1px solid var(--border)">' +
            '<span style="color:#d29922;font-size:14px;flex-shrink:0">\u25CF</span>' +
            '<span style="font-size:11px;font-weight:600;flex:1;cursor:pointer;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" data-var-insert="' + v.name + '" title="点击插入引用">' + v.name + '</span>' +
            '<span class="muted" style="font-size:10px;flex-shrink:0" title="' + (v.src||'') + '">' + (v.src || '') + '</span>' +
          '</div>';
        });
        html += '</div>';
      }
    } catch(_) {}

    // 新建变量按钮
    html += '<button class="btn sm ghost" id="var-add-btn" style="width:100%;font-size:11px">＋ 新建变量</button>';

    el.innerHTML = html;

    // 插入引用
    el.querySelectorAll("[data-var-insert]").forEach(function(b) {
      b.style.cursor = "pointer";
      b.addEventListener("click", function() {
        var target = document.activeElement;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) insertVarRef(target, b.getAttribute("data-var-insert"));
        else toast("请先点选一个参数输入框再插入", "warn");
      });
    });

    // 全局变量编辑/删除
    el.querySelectorAll("[data-var-edit-global]").forEach(function(btn) {
      btn.addEventListener("click", function() {
        var k = btn.getAttribute("data-var-edit-global");
        var v = getGlobalVars()[k];
        if (!v) return;
        showInputDialog("全局变量 " + k + " 的值", v.value || "", function(newVal) {
          if (newVal === null) return;
          setGlobalVar(k, newVal, v.type, v.desc);
          renderFlowVars();
        });
      });
    });
    el.querySelectorAll("[data-var-del-global]").forEach(function(btn) {
      btn.addEventListener("click", function() {
        var k = btn.getAttribute("data-var-del-global");
        if (!confirm("确认删除全局变量「" + k + "」？")) return;
        delete state.globals[k];
        renderFlowVars();
      });
    });

    // 块内变量编辑/删除/提升
    el.querySelectorAll("[data-var-edit-local]").forEach(function(btn) {
      btn.addEventListener("click", function() {
        var k = btn.getAttribute("data-var-edit-local");
        var v = getBlockVars()[k];
        if (!v) return;
        var newVal0 = v.value || "";
        showInlinePrompt("块内变量 " + k + " 的值：", newVal0, function(newVal) {
          if (newVal === null) return;
          setBlockVar(k, newVal, v.type, v.desc);
          renderFlowVars();
        });
      });
    });
    el.querySelectorAll("[data-var-del-local]").forEach(function(btn) {
      btn.addEventListener("click", function() {
        var k = btn.getAttribute("data-var-del-local");
        if (!confirm("确认删除块内变量「" + k + "」？")) return;
        var block = state.editor.activityId ? findBlock(state.editor.activityId) : null;
        if (block && block.localVars) delete block.localVars[k];
        renderFlowVars();
      });
    });
    el.querySelectorAll("[data-var-promote]").forEach(function(btn) {
      btn.addEventListener("click", function() {
        var k = btn.getAttribute("data-var-promote");
        var v = getBlockVars()[k];
        if (!v) return;
        setGlobalVar(k, v.value, v.type, v.desc);
        var block = state.editor.activityId ? findBlock(state.editor.activityId) : null;
        if (block && block.localVars) delete block.localVars[k];
        renderFlowVars();
        toast("已提升「" + k + "」为全局变量", "ok");
      });
    });

    // 新建变量
    var addBtn = document.getElementById("var-add-btn");
    if (addBtn) addBtn.onclick = function() {
      // 内联添加行
      var container = addBtn.parentElement;
      if (!container) return;
      var row = document.createElement("div");
      row.style.cssText = "display:flex;gap:4px;align-items:center;margin-bottom:3px;font-size:11px;margin-top:8px";
      row.innerHTML = '<span style="color:#58a6ff;flex-shrink:0">＋</span>' +
        '<input class="_new-var-name" placeholder="变量名" style="flex:1;min-width:0;padding:3px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px" />' +
        '<select class="_new-var-type" style="width:70px;padding:3px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px">' +
          ['string','number','boolean','json','any'].map(function(t) { return '<option' + (t === 'any' ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
        '</select>' +
        '<input class="_new-var-val" placeholder="值" style="flex:1;min-width:0;padding:3px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px" />' +
        '<button type="button" class="btn sm primary" style="padding:2px 5px;font-size:10px" title="添加">＋</button>';
      container.insertBefore(row, addBtn);
      var nameInp = row.querySelector("._new-var-name");
      if (nameInp) nameInp.focus();
      row.querySelector("button").onclick = function() {
        var name = row.querySelector("._new-var-name").value.trim();
        var type = row.querySelector("._new-var-type").value;
        var val = row.querySelector("._new-var-val").value;
        if (!name) { toast("请输入变量名", "warn"); return; }
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) { toast("变量名格式不正确", "warn"); return; }
        setBlockVar(name, val, type, "手动创建");
        renderFlowVars();
        toast("已添加块内变量「" + name + "」", "ok");
      };
    };
  }

  // ─────────────────────────────────────────────────────
  // 第一层 · 主流程
  // ─────────────────────────────────────────────────────
  const BLOCK_META = {
    start: { label: "开始", icon: "◉", color: "var(--c-start)" },
    ifblock: { label: "IF 容器", icon: "◆", color: "var(--c-decision)" },
    decision: { label: "判断", icon: "◇", color: "var(--c-decision)" },
    loop: { label: "循环", icon: "⟲", color: "var(--c-loop)" },
    activity: { label: "业务处理", icon: "▣", color: "var(--c-activity)" },
    fnblock: { label: "函数块", icon: "📌", color: "var(--c-activity)" },
    end: { label: "结束", icon: "◎", color: "var(--c-end)" },
  };

  function createBlock(type, x, y, props = {}) {
    const id = uid("b");
    // 自动命名：活动块/函数块递增去重（1.12.240）
    let defaultName = (BLOCK_META[type] && BLOCK_META[type].label) || type;
    if (type === "activity" || type === "fnblock") {
      const existing = state.main.blocks
        .filter(b => b && b.type === type && b.props && b.props.name)
        .map(b => b.props.name);
      let seq = 1;
      while (existing.indexOf(defaultName + " " + seq) >= 0) seq++;
      defaultName = defaultName + " " + seq;
    }
    const block = {
      id,
      type,
      x,
      y,
      localVars: {}, // 1.12.190: 块内变量
      props: Object.assign(
        {
          name: props.name || defaultName,
        },
        defaultProps(type),
        props
      ),
    };
    if (type === "activity") {
      block.activityId = "act_" + id;
      block.activity = {
        name: props.name || defaultName,
        steps: [],
      };
    }
    if (type === "fnblock") {
      block.activityId = "act_" + id;
      block.activity = {
        name: props.name || "函数块",
        steps: [],
      };
      if (!block.props.fnId) block.props.fnId = "";
      if (!block.props.bindings) block.props.bindings = { inputs: {}, outputs: {} };
    }
    if (type === "ifblock") {
      // I1+I2 重构 · 主流程 IF 容器：默认 if {} else {}
      block.ifBody = {
        then: { name: "THEN", steps: [] },
        else: { name: "ELSE", steps: [] },
      };
    }
    state.main.blocks.push(block);
    return block;
  }

  function defaultProps(type) {
    switch (type) {
      case "start":
        return { trigger: "manual", inputs: "" };
      case "end":
        return { status: "success", message: "" };
      case "ifblock":
        return { condition: "true" };
      case "decision":
        return { expression: "", branches: "true|false" };
      case "loop":
        return { mode: "forEach", collection: "", itemVar: "item", maxIterations: 1000 };
      case "activity":
        return { timeout: 86400000, onError: "retry", retry: 3 };
      default:
        return {};
    }
  }

  function findBlock(id) {
    return state.main.blocks.find((b) => b.id === id) || null;
  }

  /** RPA 指令面板（Layer1 侧栏，拖入 IF 容器） */
  function renderPaletteCmds() {
    const host = $("#palette-cmds");
    if (!host) return;
    host.innerHTML = COMMANDS.map(
      (c) => `
      <div class="pcmd" draggable="true" data-cmd="${c.id}" title="${escapeHtml(c.description || "")}">
        <span class="pcmd-icon">${c.icon}</span>
        <span class="pcmd-name">${escapeHtml(c.name)}</span>
      </div>`
    ).join("");
    host.querySelectorAll(".pcmd").forEach((item) => {
      item.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/command", item.dataset.cmd);
        e.dataTransfer.effectAllowed = "copy";
      });
    });
  }

  function renderMainCanvas() {
    dom.mainNodes.innerHTML = "";
    const showEmpty = state.main.blocks.length === 0;
    dom.mainEmpty.classList.toggle("hidden", !showEmpty);

    for (const b of state.main.blocks) {
      const meta = BLOCK_META[b.type];
      const el = document.createElement("div");
      const hasBp = global.RpaDebug && RpaDebug.hasBlockBp(b.id);
      const cursor = global.RpaDebug && RpaDebug.cursor;
      const isCurrent = cursor && cursor.kind === "blocks" && cursor.id === b.id;
      el.className =
        `fnode type-${b.type}` +
        (state.main.selectedId === b.id ? " selected" : "") +
        (hasBp ? " block-bp" : "") +
        (isCurrent ? " dbg-current" : "");
      el.style.left = b.x + "px";
      el.style.top = b.y + "px";

      el.dataset.id = b.id;


      let sub = "";
      if (b.type === "activity") {
        const n = b.activity?.steps?.length ?? 0;
        sub = `<div class="n-sub">${escapeHtml(b.props.name)} · ${n} 个步骤</div><div class="n-badge">双击编辑</div>`;
      } else if (b.type === "ifblock") {
        // I1+I2 重构 · IF 容器：条件 + THEN/ELSE 两栏（可拖入自动化指令）
        const thenSteps = b.ifBody?.then?.steps || [];
        const elseSteps = b.ifBody?.else?.steps || [];
        sub = `
          <div class="n-cond">if ${escapeHtml(b.props.condition || "true")} <span class="n-fx" data-if-fx="${b.id}" title="条件构建器">⚙</span></div>
          <div class="n-bodies">
            <div class="n-body n-body-then" data-if-body="then" data-if-id="${b.id}" title="拖入自动化指令 · 双击编辑">
              <div class="n-body-label">THEN</div>
              <div class="n-body-steps">${thenSteps.length ? thenSteps.map((s) => `<span class="n-chip">${escapeHtml(findCommand(s.commandId)?.name || s.commandId)}</span>`).join("") : `<span class="n-empty">拖入指令</span>`}</div>
            </div>
            <div class="n-body n-body-else" data-if-body="else" data-if-id="${b.id}" title="拖入自动化指令 · 双击编辑">
              <div class="n-body-label">ELSE</div>
              <div class="n-body-steps">${elseSteps.length ? elseSteps.map((s) => `<span class="n-chip">${escapeHtml(findCommand(s.commandId)?.name || s.commandId)}</span>`).join("") : `<span class="n-empty">拖入指令</span>`}</div>
            </div>
          </div>`;
      } else if (b.type === "decision") {
        sub = `<div class="n-sub">${escapeHtml(b.props.expression || "未设置条件")}</div>`;
      } else if (b.type === "loop") {
        sub = `<div class="n-sub">${escapeHtml(b.props.mode)} · ${escapeHtml(b.props.collection || "…")}</div>`;
      } else if (b.type === "start") {
        sub = `<div class="n-sub">触发：${escapeHtml(b.props.trigger)}</div>`;
      } else if (b.type === "end") {
        sub = `<div class="n-sub">${escapeHtml(b.props.status)}</div>`;
      }

      el.innerHTML = `
        <div class="bp-flag" data-block-bp="${b.id}" title="断点"></div>
        <div class="n-title">
          <div class="n-icon">${meta.icon}</div>
          <span>${escapeHtml(meta.label)}${b.type === "activity" ? " · " + escapeHtml(b.props.name) : ""}</span>
        </div>
        ${sub}
      `;

      // ports
      if (b.type !== "start") {
        el.appendChild(makePort("in", b.id));
      }
      if (b.type === "ifblock") {
        // IF 容器单入单出（分支在容器内）
        el.appendChild(makePort("out", b.id, "out"));
      } else if (b.type === "decision") {
        el.appendChild(makePort("out-true", b.id, "true"));
        el.appendChild(makePort("out-false", b.id, "false"));
        const lb = document.createElement("div");
        lb.className = "port-label";
        lb.innerHTML = "真<br>假";
        lb.style.cssText = "right:-28px;top:30%;text-align:center;line-height:1.6;font-size:9px;color:var(--text-dim)";
        el.appendChild(lb);
      } else if (b.type === "loop") {
        el.appendChild(makePort("out-body", b.id, "body"));
        el.appendChild(makePort("out-done", b.id, "done"));
      } else if (b.type !== "end") {
        el.appendChild(makePort("out", b.id, "out"));
      }


      el.addEventListener("mousedown", (e) => {
        if (e.target.closest("[data-block-bp]")) return;
        // 嵌套块（IF 内 Layer-1 宏块）：不拦截，让委托处理器处理
        onNodeMouseDown(e, b);
      });
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const bpEl = e.target.closest("[data-block-bp]");
        if (bpEl) {
          if (global.RpaDebug) RpaDebug.toggleBlockBp(bpEl.dataset.blockBp);
          renderMainCanvas();
          updateDebugStats();
          return;
        }
        selectBlock(b.id);
      });
      el.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        if (b.type === "activity" || b.type === "fnblock") {
          enterEditor(b.id);
        } else if (b.type === "ifblock") {
          // 双击 THEN/ELSE 栏 → 进入该分支步骤编辑
          const bodyEl = e.target.closest("[data-if-body]");
          const slot = bodyEl ? bodyEl.dataset.ifBody : "then";
          enterIfBodyEditor(b.id, slot);
        } else {
          selectBlock(b.id);
          toast("非业务处理块：在右侧编辑属性", "warn");
        }
      });

      // I1+I2 · IF 容器：THEN/ELSE 拖放 RPA 指令
      if (b.type === "ifblock") {
        el.querySelectorAll("[data-if-body]").forEach((zone) => {
          zone.addEventListener("dragover", (e) => {
            if (e.dataTransfer.types.includes("text/command")) {
              e.preventDefault();
              e.stopPropagation();
              zone.classList.add("if-drop");
            }
          });
          zone.addEventListener("dragleave", () => zone.classList.remove("if-drop"));
          zone.addEventListener("drop", (e) => {
            e.preventDefault();
            e.stopPropagation();
            zone.classList.remove("if-drop");
            const cmdId = e.dataTransfer.getData("text/command");
            if (!cmdId) return;
            const slot = zone.dataset.ifBody;
            addStepToIfBody(b.id, slot, cmdId);
          });
        });
        el.querySelectorAll("[data-if-fx]").forEach((fx) => {
          fx.onclick = (e) => {
            e.stopPropagation();
            openIfCondBuilder(b);
          };
        });
      }

      dom.mainNodes.appendChild(el);
    }

    renderEdges();
  }

  function makePort(cls, blockId, portId) {
    const p = document.createElement("div");
    p.className = `port ${cls}`;
    p.dataset.block = blockId;
    p.dataset.port = portId || cls;
    p.addEventListener("mousedown", (e) => startEdgeDrag(e, blockId, p.dataset.port));
    return p;
  }

  function renderEdges() {
    const svg = dom.mainEdges;
    svg.innerHTML = "";
    // marker
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    defs.innerHTML = `
      <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-dim)"/>
      </marker>
      <marker id="arrow-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--accent)"/>
      </marker>
    `;
    svg.appendChild(defs);

    for (const e of state.main.edges) {
      const from = findBlock(e.from);
      const to = findBlock(e.to);
      if (!from || !to) continue;

      const p1 = portPos(from, e.fromPort);
      const p2 = portPos(to, e.toPort || "in");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", bezier(p1, p2));
      path.setAttribute("marker-end", state.main.selectedEdgeId === e.id ? "url(#arrow-sel)" : "url(#arrow)");
      if (state.main.selectedEdgeId === e.id) path.classList.add("selected");
      path.dataset.id = e.id;
      path.style.pointerEvents = "stroke";
      path.addEventListener("click", (ev) => {
        ev.stopPropagation();
        state.main.selectedEdgeId = e.id;
        state.main.selectedId = null;
        renderMainCanvas();
        renderMainProps();
      });
      path.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        state.main.selectedEdgeId = e.id;
        state.main.selectedId = null;
        renderMainCanvas();
        renderMainProps();
        const existing = document.getElementById("edge-ctx-menu");
        if (existing) existing.remove();
        const menu = document.createElement("div");
        menu.id = "edge-ctx-menu";
        menu.style.cssText = "position:fixed;z-index:10000;background:#2a2a2a;border:1px solid #555;border-radius:6px;padding:4px 0;min-width:120px;box-shadow:0 4px 12px rgba(0,0,0,.4);";
        const item = document.createElement("div");
        item.textContent = "🗑 删除连线";
        item.style.cssText = "padding:8px 16px;cursor:pointer;color:#eee;font-size:13px;";
        item.onmouseenter = () => item.style.background = "#c0392b";
        item.onmouseleave = () => item.style.background = "transparent";
        item.onmousedown = (me) => {
          me.preventDefault();
          pushMainUndo("删除连线");
          state.main.edges = state.main.edges.filter((x) => x.id !== e.id);
          state.main.selectedEdgeId = null;
          renderMainCanvas();
          renderMainProps();
          toast("已删除连线");
          menu.remove();
        };
        menu.appendChild(item);
        document.body.appendChild(menu);
        menu.style.left = ev.clientX + "px";
        menu.style.top = ev.clientY + "px";
        const closeMenu = () => { menu.remove(); document.removeEventListener("mousedown", closeMenu); document.removeEventListener("keydown", escClose); };
        const escClose = (ke) => { if (ke.key === "Escape") closeMenu(); };
        setTimeout(() => {
          document.addEventListener("mousedown", closeMenu);
          document.addEventListener("keydown", escClose);
        }, 50);
      });
      svg.appendChild(path);

      // branch label
      if (e.fromPort === "true" || e.fromPort === "false") {
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
        t.setAttribute("x", mx + 6);
        t.setAttribute("y", my - 6);
        t.textContent = e.fromPort === "true" ? "True" : "False";
        svg.appendChild(t);
      } else if (e.fromPort === "body" || e.fromPort === "done") {
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
        t.setAttribute("x", mx + 6);
        t.setAttribute("y", my - 6);
        t.textContent = e.fromPort === "body" ? "循环体" : "结束";
        svg.appendChild(t);
      }
    }
  }

  function portPos(block, portId) {
    const el = dom.mainNodes.querySelector(`[data-id="${block.id}"]`);
    const w = el ? el.offsetWidth : 160;
    const h = el ? el.offsetHeight : 70;
    if (portId === "in") return { x: block.x, y: block.y + h / 2 };
    if (portId === "out-true" || portId === "out-body") return { x: block.x + w, y: block.y + h * 0.28 };
    if (portId === "out-false" || portId === "out-done") return { x: block.x + w, y: block.y + h * 0.72 };
    return { x: block.x + w, y: block.y + h / 2 };
  }

  function bezier(p1, p2) {
    const dx = Math.max(40, Math.abs(p2.x - p1.x) * 0.45);
    return `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`;
  }

  function selectBlock(id) {
    const changed = state.main.selectedId !== id || state.main.selectedEdgeId;
    state.main.selectedId = id;
    state.main.selectedEdgeId = null;
    if (changed) {
      // 仅切换选中类，避免 mousedown 阶段重建 DOM 打断双击
      dom.mainNodes.querySelectorAll(".fnode").forEach((el) => {
        el.classList.toggle("selected", el.dataset.id === id);
      });
    }
    renderMainProps();
  }

  
  // 自定义输入弹窗（1.12.246：替代 prompt，确保在任何环境可用）
  function showConfirm(msg, callback) {
    var mask = document.createElement("div");
    mask.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center";
    var box = document.createElement("div");
    box.style.cssText = "background:var(--bg-panel);border:1px solid var(--border);border-radius:10px;padding:20px;min-width:300px;max-width:420px";
    box.innerHTML = '<div style="font-size:13px;line-height:1.6;margin-bottom:16px">' + msg + '</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button class="btn sm ghost" id="_confirm-no">取消</button>' +
      '<button class="btn sm primary" id="_confirm-yes">确认</button></div>';
    mask.appendChild(box);
    document.body.appendChild(mask);
    function close(val) { mask.remove(); callback(val); }
    var yesBtn = document.getElementById("_confirm-yes");
    var noBtn = document.getElementById("_confirm-no");
    if (yesBtn) yesBtn.onclick = function() { close(true); };
    if (noBtn) noBtn.onclick = function() { close(false); };
    mask.onclick = function(e) { if (e.target === mask) close(false); };
  }

  // 同步 confirm 替代：Electron 原生 confirm 被阻塞，用 IPC 同步对话框
  if (typeof window !== 'undefined' && window.flowcraft && window.flowcraft.confirmSync) {
    window.confirm = function(msg) {
      try {
        return window.flowcraft.confirmSync(msg);
      } catch (e) {
        return false;
      }
    };
  }

  function showInputDialog(title, defaultVal, callback) {
    var mask = document.createElement("div");
    mask.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center";
    var box = document.createElement("div");
    box.style.cssText = "background:var(--bg-panel);border:1px solid var(--border);border-radius:10px;padding:20px;min-width:320px";
    box.innerHTML = '<div style="font-size:14px;font-weight:600;margin-bottom:12px">' + title + '</div>' +
      '<input id="_dlg-input" value="' + (defaultVal || "").replace(/"/g, "&quot;") + '" style="width:100%;padding:6px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);margin-bottom:14px" />' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button class="btn sm ghost" id="_dlg-cancel">取消</button>' +
      '<button class="btn sm primary" id="_dlg-ok">确定</button></div>';
    mask.appendChild(box);
    document.body.appendChild(mask);
    var input = document.getElementById("_dlg-input");
    if (input) { input.focus(); input.select(); }
    function close(val) { mask.remove(); callback(val); }
    var okBtn = document.getElementById("_dlg-ok");
    var cancelBtn = document.getElementById("_dlg-cancel");
    if (okBtn) okBtn.onclick = function() { close(input ? input.value : ""); };
    if (cancelBtn) cancelBtn.onclick = function() { close(null); };
    if (input) input.onkeydown = function(e) {
      if (e.key === "Enter") close(input.value);
      if (e.key === "Escape") close(null);
    };
    mask.onclick = function(e) { if (e.target === mask) close(null); };
  }
  function renderMainVars() {
    var el = document.getElementById("main-vars-content");
    if (!el) return;
    var gv = getGlobalVars();
    var gvKeys = Object.keys(gv);

    var html = "";

    // ── 全局变量（行内编辑）──
    html += '<div class="form-section">🌐 全局变量</div>';
    if (!gvKeys.length) {
      html += '<div class="muted" style="padding:4px 0;font-size:11px">无全局变量</div>';
    } else {
      gvKeys.forEach(function(k, i) {
        var v = gv[k];
        html += '<div style="display:flex;gap:4px;align-items:center;margin-bottom:3px;font-size:11px">' +
          '<span style="color:#3fb950;flex-shrink:0">●</span>' +
          '<input data-gv-name="' + i + '" value="' + (k || '').replace(/"/g, '&quot;') + '" placeholder="变量名" style="flex:1;min-width:0;padding:3px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px" />' +
          '<select data-gv-type="' + i + '" style="width:70px;padding:3px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px">' +
            ['string','number','boolean','json','any'].map(function(t) { return '<option' + ((v.type||'any') === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
          '</select>' +
          '<input data-gv-val="' + i + '" value="' + String(v.value != null ? v.value : '').replace(/"/g, '&quot;') + '" placeholder="值" style="flex:1;min-width:0;padding:3px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px" />' +
          '<button type="button" class="btn sm ghost" data-gv-save="' + i + '" title="保存修改" style="padding:2px 5px;font-size:10px">✓</button>' +
          '<button type="button" class="btn sm ghost" data-gv-del="' + i + '" title="删除" style="padding:2px 5px;font-size:10px;color:#f85149">✕</button>' +
        '</div>';
      });
    }
    // 新建：直接插入空行（与编辑同样式，不用弹窗）
    html += '<div style="display:flex;gap:4px;align-items:center;margin-bottom:3px;font-size:11px;margin-top:8px">' +
      '<span style="color:#3fb950;flex-shrink:0">＋</span>' +
      '<input id="gv-new-name" placeholder="变量名" style="flex:1;min-width:0;padding:3px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px" />' +
      '<select id="gv-new-type" style="width:70px;padding:3px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px">' +
        ['string','number','boolean','json','any'].map(function(t) { return '<option' + (t === 'any' ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
      '</select>' +
      '<input id="gv-new-val" placeholder="值" style="flex:1;min-width:0;padding:3px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px" />' +
      '<button type="button" class="btn sm primary" id="gv-new-save" title="添加" style="padding:2px 5px;font-size:10px">＋</button>' +
    '</div>';

    el.innerHTML = html;

    // ── 事件绑定 ──
    // 新建：内联添加
    var newSave = document.getElementById("gv-new-save");
    if (newSave) newSave.onclick = function() {
      var nameEl = document.getElementById("gv-new-name");
      var typeEl = document.getElementById("gv-new-type");
      var valEl = document.getElementById("gv-new-val");
      var name = nameEl ? nameEl.value.trim() : "";
      if (!name) { toast("请输入变量名", "warn"); return; }
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) { toast("变量名格式不正确", "warn"); return; }
      if (name in gv) { toast("变量「" + name + "」已存在", "warn"); return; }
      setGlobalVar(name, valEl ? valEl.value : "", typeEl ? typeEl.value : "any", "手动创建");
      renderMainVars();
      toast("已添加全局变量「" + name + "」", "ok");
    };

    // 保存修改
    el.querySelectorAll("[data-gv-save]").forEach(function(btn) {
      btn.onclick = function() {
        var idx = btn.getAttribute("data-gv-save");
        var oldName = gvKeys[idx];
        var nameInput = el.querySelector("[data-gv-name='" + idx + "']");
        var typeInput = el.querySelector("[data-gv-type='" + idx + "']");
        var valInput = el.querySelector("[data-gv-val='" + idx + "']");
        var newName = nameInput ? nameInput.value.trim() : oldName;
        if (!newName || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(newName)) { toast("变量名格式不正确", "warn"); return; }
        showConfirm("确认修改全局变量「" + oldName + "」？", function(ok) {
          if (!ok) return;
          var v = gv[oldName];
          if (newName !== oldName) delete state.globals[oldName];
          setGlobalVar(newName, valInput ? valInput.value : (v && v.value), typeInput ? typeInput.value : (v && v.type), (v && v.desc) || "手动修改");
          renderMainVars();
          toast("已修改全局变量", "ok");
        });
      };
    });

    // 删除（带确认）
    el.querySelectorAll("[data-gv-del]").forEach(function(btn) {
      btn.onclick = function() {
        var idx = btn.getAttribute("data-gv-del");
        var name = gvKeys[idx];
        showConfirm("确认删除全局变量「" + name + "」？", function(ok) {
          if (!ok) return;
          delete state.globals[name];
          renderMainVars();
          toast("已删除", "ok");
        });
      };
    });
  }

  function renderMainProps() {
    const id = state.main.selectedId;
    const block = id ? findBlock(id) : null;
    const edgeId = state.main.selectedEdgeId;

    if (edgeId) {
      const edge = state.main.edges.find((e) => e.id === edgeId);
      dom.mainPropsBody.innerHTML = `
        <div class="form-section">连线</div>
        <div class="muted">从 ${escapeHtml(edge.from)}:${escapeHtml(edge.fromPort)} → ${escapeHtml(edge.to)}</div>
        <button class="btn danger" id="btn-del-edge" style="margin-top:12px;width:100%">删除连线</button>
      `;
      $("#btn-del-edge").onclick = () => {
      pushMainUndo("删除连线");
      pushMainUndo("删除连线");
        state.main.edges = state.main.edges.filter((e) => e.id !== edgeId);
        state.main.selectedEdgeId = null;
        renderMainCanvas();
        renderMainProps();
        toast("已删除连线");
      };
      return;
    }

    if (!block) {
      dom.mainPropsBody.innerHTML = `<div class="muted">选中画布中的块以编辑属性</div>
        <div class="form-section">工程信息</div>
        <div class="muted" style="line-height:1.8">
          块数量：${state.main.blocks.length}<br>
          连线数量：${state.main.edges.length}<br>
          业务处理：${state.main.blocks.filter((b) => b.type === "activity").length}
        </div>`;
      return;
    }

    const meta = BLOCK_META[block.type];
    let fields = `
      <div class="form-section">${meta.label} · ${escapeHtml(block.id)}</div>
      <div class="form-row">
        <label>名称</label>
        <input id="prop-name" value="${escapeHtml(block.props.name)}" />
      </div>
    `;

    if (block.type === "start") {
      fields += `
        <div class="form-row">
          <label>触发方式</label>
          <select id="prop-trigger">
            ${["manual", "schedule", "hotkey", "watch"].map((v) => `<option ${block.props.trigger === v ? "selected" : ""}>${v}</option>`).join("")}
          </select>
        </div>
      `;
    } else if (block.type === "end") {
      fields += `
        <div class="form-row">
          <label>结束状态</label>
          <select id="prop-status">
            ${["success", "fail", "cancel"].map((v) => `<option ${block.props.status === v ? "selected" : ""}>${v}</option>`).join("")}
          </select>
        </div>
        <div class="form-row"><label>结束消息</label><input id="prop-message" value="${escapeHtml(block.props.message || "")}" /></div>
      `;
    } else if (block.type === "ifblock") {
      // I1+I2 重构 · IF 容器属性：条件 + THEN/ELSE 两栏
      const thenN = block.ifBody?.then?.steps?.length ?? 0;
      const elseN = block.ifBody?.else?.steps?.length ?? 0;
      fields += `
        <div class="form-row">
          <label>IF 条件</label>
          <div style="display:flex;gap:6px;align-items:flex-start">
            <textarea id="prop-condition" placeholder="例如：\price > 100" style="flex:1">${escapeHtml(block.props.condition || "")}</textarea>
            <button type="button" class="btn sm" id="prop-fx-if" title="条件构建器">⚙</button>
          </div>
        </div>
        <div class="form-section">执行体</div>
        <div class="muted" style="font-size:12px">在画布上把自动化指令拖入 THEN / ELSE 栏，或点下方进入编辑</div>
        <div class="form-row">
          <label>THEN（条件为真）</label>
          <div style="display:flex;gap:6px;align-items:center;flex:1">
            <span class="muted">${thenN} 步</span>
            <button type="button" class="btn sm" id="prop-edit-then" style="margin-left:auto">编辑 THEN</button>
          </div>
        </div>
        <div class="form-row">
          <label>ELSE（否则）</label>
          <div style="display:flex;gap:6px;align-items:center;flex:1">
            <span class="muted">${elseN} 步</span>
            <button type="button" class="btn sm" id="prop-edit-else" style="margin-left:auto">编辑 ELSE</button>
          </div>
        </div>
      `;
    } else if (block.type === "decision") {
      // I3 · 块级多分支：branches + else
      const brs = Array.isArray(block.props.branches) ? block.props.branches : [];
      const hasElse = block.props.hasElse === true;
      fields += `
        <div class="form-row">
          <label>条件表达式</label>
          <div style="display:flex;gap:6px;align-items:flex-start">
            <textarea id="prop-expression" placeholder="例如：amount > 0" style="flex:1">${escapeHtml(block.props.expression || "")}</textarea>
            <button type="button" class="btn sm" id="prop-fx-block" title="条件构建器">⚙</button>
          </div>
        </div>
        <div class="form-section">分支端口</div>
        <div class="muted" style="font-size:12px">True / False 双端口按条件走向；多分支见「条件分支」命令</div>
        <div class="form-row">
          <label>附加分支</label>
          <div id="prop-block-brs" style="width:100%">
            ${brs.map((b, i) => `
              <div style="display:flex;gap:6px;margin:4px 0">
                <input data-block-br="${i}" value="${escapeHtml(b.condition || "")}" placeholder="ELSE IF 条件" style="flex:1"/>
                <button type="button" class="btn sm ghost" data-block-br-del="${i}">✕</button>
              </div>
            `).join("")}
            <button type="button" class="btn sm" id="prop-block-br-add">+ 添加 Else If</button>
          </div>
        </div>
        <div class="form-row">
          <label>ELSE 兜底</label>
          <label style="display:flex;gap:6px;align-items:center">
            <input type="checkbox" id="prop-block-haselse" ${hasElse ? "checked" : ""}/>
            以上都不满足时走 False 端口
          </label>
        </div>
      `;
    } else if (block.type === "loop") {
      fields += `
        <div class="form-row">
          <label>循环类型</label>
          <select id="prop-mode">
            ${["for", "forEach", "while", "doWhile"].map((v) => `<option ${block.props.mode === v ? "selected" : ""}>${v}</option>`).join("")}
          </select>
        </div>
        <div class="form-row"><label>集合 / 次数 / 条件</label><input id="prop-collection" value="${escapeHtml(block.props.collection || "")}" /></div>
        <div class="form-row"><label>当前项变量</label><input id="prop-itemVar" value="${escapeHtml(block.props.itemVar || "")}" /></div>
        <div class="form-row"><label>最大次数保护</label><input id="prop-max" type="number" value="${block.props.maxIterations || 1000}" /></div>
      `;
    } else if (block.type === "activity" || block.type === "fnblock") {
      fields += `
        <div class="form-row">
          <label>超时 (秒)</label>
          <input id="prop-timeout" type="number" value="${Math.round((block.props.timeout || 86400000) / 1000)}" />
        </div>
        <div class="form-row">
          <label>失败策略</label>
          <select id="prop-onError">
            ${["retry", "skip", "terminate", "goError"].map((v) => `<option ${block.props.onError === v ? "selected" : ""}>${v}</option>`).join("")}
          </select>
        </div>
        <div class="form-row">
          <label>重试次数</label>
          <input id="prop-retry" type="number" value="${block.props.retry}" />
        </div>
        ${block.type === "fnblock" ? fnBindingHtml(block) : ""}
        <div class="form-section">内部步骤</div>
        <div class="muted">共 ${block.activity?.steps?.length ?? 0} 个步骤</div>
        <button class="btn primary" id="btn-enter-editor" style="margin-top:12px;width:100%">双击进入 / 打开编辑器</button>
        <button class="btn danger" id="btn-del-block" style="margin-top:8px;width:100%">删除此块</button>
      `;
    }

    if (block.type !== "activity" && block.type !== "fnblock") {
      fields += `<button class="btn danger" id="btn-del-block" style="margin-top:16px;width:100%">删除此块</button>`;
    }

    // 全局变量区（1.12.244：第一层定义全局变量）
    // 全局变量已移至「变量」Tab（renderMainVars）';

    dom.mainPropsBody.innerHTML = fields;
    

  // 全局变量事件已移至 renderMainVars


    const bind = (sel, key, isNum) => {
      const el = $(sel);
      if (!el) return;
      el.addEventListener("input", () => {
        block.props[key] = isNum ? Number(el.value) : el.value;
        if (key === "name") {
          if (block.activity) block.activity.name = el.value;
          renderMainCanvas();
        }
        setStatus("已修改主流程属性");
      });
      el.addEventListener("change", () => {
        block.props[key] = isNum ? Number(el.value) : el.value;
        if (key === "name" && block.activity) block.activity.name = el.value;
        renderMainCanvas();
      });
    };
    bind("#prop-name", "name");
    bind("#prop-trigger", "trigger");
    bind("#prop-status", "status");
    bind("#prop-message", "message");
    bind("#prop-expression", "expression");
    bind("#prop-condition", "condition");
    bind("#prop-mode", "mode");
    bind("#prop-collection", "collection");
    bind("#prop-itemVar", "itemVar");
    bind("#prop-max", "maxIterations", true);
    (function(){ var el = document.querySelector("#prop-timeout"); if(el) { el.addEventListener("change", function(){ block.props.timeout = Math.max(1, Number(el.value) || 86400) * 1000; }); } })();
    bind("#prop-onError", "onError");
    bind("#prop-retry", "retry", true);

    const btnDel = $("#btn-del-block");
    if (btnDel) btnDel.onclick = () => deleteBlock(block.id);
    const btnEnter = $("#btn-enter-editor");
    if (btnEnter) btnEnter.onclick = () => enterEditor(block.id);

    // I3 · 块级 fx 条件构建器
    const btnFx = $("#prop-fx-block");
    if (btnFx) {
      btnFx.onclick = () => {
        if (global.CondBuilder) {
          CondBuilder.open({
            title: "判断块条件",
            expr: block.props.expression || "",
            vars: global.RpaDebug ? RpaDebug.getVars().reduce((a, v) => ({ ...a, [v.name]: v.value }), {}) : {},
            onApply: (expr) => {
              block.props.expression = expr;
              renderMainProps();
              renderMainCanvas();
              toast("已应用条件", "ok");
            },
          });
        }
      };
    }

    // 1.12.191: fnblock params/returns editing
    if (block.type === "fnblock") {
        // 1.12.198: direct getElementById binding after innerHTML (CSP-safe)
        var _fpAdd = document.getElementById("fp-add-param");
        if (_fpAdd) _fpAdd.onclick = function() {
          if (!block.props.params) block.props.params = [];
          block.props.params.push({ name: "param" + (block.props.params.length + 1), type: "string", default: "" });
          renderMainProps();
          markDirty();
        };
        var _fpAddRet = document.getElementById("fp-add-ret");
        if (_fpAddRet) _fpAddRet.onclick = function() {
          if (!block.props.returns) block.props.returns = [];
          block.props.returns.push({ name: "result" + (block.props.returns.length + 1), type: "any" });
          renderMainProps();
          markDirty();
        };
        // 删除入参
        dom.mainPropsBody.querySelectorAll("[data-fp-del]").forEach(function(btn) {
          btn.onclick = function() {
            if (!confirm("确认删除入参？")) return;
            var i = Number(btn.getAttribute("data-fp-del"));
            if (block.props.params) block.props.params.splice(i, 1);
            renderMainProps();
            markDirty();
          };
        });
        // 删除出参
        dom.mainPropsBody.querySelectorAll("[data-fr-del]").forEach(function(btn) {
          btn.onclick = function() {
            if (!confirm("确认删除出参？")) return;
            var i = Number(btn.getAttribute("data-fr-del"));
            if (block.props.returns) block.props.returns.splice(i, 1);
            renderMainProps();
            markDirty();
          };
        });
        // 修改入参/出参
        if (dom.mainPropsBody) dom.mainPropsBody.addEventListener("change", function(ev) {
          var t = ev.target;
          if (!t || !t.getAttribute) return;
          var a;
          a = t.getAttribute("data-fp-name");
          if (a !== null && block.props.params && block.props.params[Number(a)]) { block.props.params[Number(a)].name = t.value.trim(); markDirty(); return; }
          a = t.getAttribute("data-fp-type");
          if (a !== null && block.props.params && block.props.params[Number(a)]) { block.props.params[Number(a)].type = t.value; markDirty(); return; }
          a = t.getAttribute("data-fp-def");
          if (a !== null && block.props.params && block.props.params[Number(a)]) { block.props.params[Number(a)].default = t.value; markDirty(); return; }
          a = t.getAttribute("data-fr-name");
          if (a !== null && block.props.returns && block.props.returns[Number(a)]) { block.props.returns[Number(a)].name = t.value.trim(); markDirty(); return; }
          a = t.getAttribute("data-fr-type");
          if (a !== null && block.props.returns && block.props.returns[Number(a)]) { block.props.returns[Number(a)].type = t.value; markDirty(); return; }
        });
      }
      if (block.type === "subproc") {
      (function() {
        var c1 = document.getElementById("subproc-params-list");
        if (c1) {
          c1.querySelectorAll("[data-sp-param-name]").forEach(function(inp) {
            inp.addEventListener("change", function() {
              var i = Number(inp.getAttribute("data-sp-param-name"));
              if (block.props.params && block.props.params[i]) { block.props.params[i].name = inp.value.trim(); markDirty(); }
            });
          });
          c1.querySelectorAll("[data-sp-param-type]").forEach(function(sel) {
            sel.addEventListener("change", function() {
              var i = Number(sel.getAttribute("data-sp-param-type"));
              if (block.props.params && block.props.params[i]) { block.props.params[i].type = sel.value; markDirty(); }
            });
          });
          c1.querySelectorAll("[data-sp-param-del]").forEach(function(btn) {
            btn.addEventListener("click", function() {
              var i = Number(btn.getAttribute("data-sp-param-del"));
              if (!confirm("确认删除入参？")) return;
              if (block.props.params) block.props.params.splice(i, 1);
              renderMainProps(); markDirty();
            });
          });
          var ap = document.getElementById("sp-add-param");
          if (ap) ap.addEventListener("click", function() {
            if (!block.props.params) block.props.params = [];
            block.props.params.push({ name: "param" + (block.props.params.length + 1), type: "string" });
            renderMainProps(); markDirty();
          });
        }
        var c2 = document.getElementById("subproc-returns-list");
        if (c2) {
          c2.querySelectorAll("[data-sp-ret-name]").forEach(function(inp) {
            inp.addEventListener("change", function() {
              var i = Number(inp.getAttribute("data-sp-ret-name"));
              if (block.props.returns && block.props.returns[i]) { block.props.returns[i].name = inp.value.trim(); markDirty(); }
            });
          });
          c2.querySelectorAll("[data-sp-ret-type]").forEach(function(sel) {
            sel.addEventListener("change", function() {
              var i = Number(sel.getAttribute("data-sp-ret-type"));
              if (block.props.returns && block.props.returns[i]) { block.props.returns[i].type = sel.value; markDirty(); }
            });
          });
          c2.querySelectorAll("[data-sp-ret-del]").forEach(function(btn) {
            btn.addEventListener("click", function() {
              var i = Number(btn.getAttribute("data-sp-ret-del"));
              if (!confirm("确认删除出参？")) return;
              if (block.props.returns) block.props.returns.splice(i, 1);
              renderMainProps(); markDirty();
            });
          });
          var ar = document.getElementById("sp-add-ret");
          if (ar) ar.addEventListener("click", function() {
            if (!block.props.returns) block.props.returns = [];
            block.props.returns.push({ name: "result" + (block.props.returns.length + 1), type: "any" });
            renderMainProps(); markDirty();
          });
        }
      })();
    }
    // I1+I2 · IF 容器条件构建器
    const btnFxIf = $("#prop-fx-if");
    if (btnFxIf) {
      btnFxIf.onclick = () => openIfCondBuilder(block);
    }
    $("#prop-edit-then")?.addEventListener("click", () => enterIfBodyEditor(block.id, "then"));
    $("#prop-edit-else")?.addEventListener("click", () => enterIfBodyEditor(block.id, "else"));
    // 块级 ELSE IF 分支
    $("#prop-block-br-add")?.addEventListener("click", () => {
      if (!Array.isArray(block.props.branches)) block.props.branches = [];
      block.props.branches.push({ id: "bb" + Date.now().toString(36), condition: "" });
      renderMainProps();
      renderMainCanvas();
    });
    document.querySelectorAll("[data-block-br-del]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.blockBrDel);
        if (Array.isArray(block.props.branches)) block.props.branches.splice(i, 1);
        renderMainProps();
        renderMainCanvas();
      };
    });
    document.querySelectorAll("[data-block-br]").forEach((inp) => {
      inp.onchange = () => {
        const i = Number(inp.dataset.blockBr);
        if (block.props.branches && block.props.branches[i]) {
          block.props.branches[i].condition = inp.value.trim();
          renderMainCanvas();
        }
      };
    });
    $("#prop-block-haselse")?.addEventListener("change", (e) => {
      block.props.hasElse = e.target.checked;
      renderMainCanvas();
    });
  }

  function deleteBlock(id) {
    if (global.RpaDebug && RpaDebug.isRunning()) {
      toast("调试进行中，无法删除块", "warn");
      return;
    }
    const b = findBlock(id);
    if (!b) return;
    const label = (BLOCK_META[b.type] && BLOCK_META[b.type].label) || b.type;
    const name = b.props && b.props.name ? b.props.name : label;
    const stepCount = b.activity && b.activity.steps ? b.activity.steps.length : 0;
    const detail = stepCount > 0 ? "（含 " + stepCount + " 个步骤）" : "";
    // 第一次确认
    if (!confirm("确定删除「" + name + "」" + detail + "？")) return;
    // 第二次确认
    if (!confirm("⚠️ 再次确认：删除后可通过 Ctrl+Z 撤销，但关联连线也将删除。\n确定继续？")) return;
    pushMainUndo("删除块：" + name);
    state.main.blocks = state.main.blocks.filter((x) => x.id !== id);
    state.main.edges = state.main.edges.filter((e) => e.from !== id && e.to !== id);
    if (state.main.selectedId === id) state.main.selectedId = null;
    renderMainCanvas();
    renderMainProps();
    toast("已删除「" + name + "」", "ok");
  }

  // ── 节点拖拽 ──
  let dragCtx = null;
  function onNodeMouseDown(e, block) {
    if (e.target.classList.contains("port")) return;
    e.preventDefault();
    e.stopPropagation();
    selectBlock(block.id);
    dragCtx = {
      id: block.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: block.x,
      origY: block.y,
    };
    const el = dom.mainNodes.querySelector(`[data-id="${block.id}"]`);
    if (el) el.classList.add("dragging");
    window.addEventListener("mousemove", onNodeDrag);
    window.addEventListener("mouseup", onNodeDragEnd);
  }
  function onNodeDrag(e) {
    if (!dragCtx) return;
    const b = findBlock(dragCtx.id);
    if (!b) return;
    const dx = e.clientX - dragCtx.startX;
    const dy = e.clientY - dragCtx.startY;
    b.x = dragCtx.origX + dx;
    b.y = dragCtx.origY + dy;
    const el = dom.mainNodes.querySelector(`[data-id="${b.id}"]`);
    if (el) {
      // transform 合成层更顺滑
      el.style.transform = `translate(${dx}px, ${dy}px)`;
    }
    renderEdges();
  }
  function onNodeDragEnd() {
    if (dragCtx) {
      const _dragBlk = findBlock(dragCtx.id);
      if (_dragBlk && (_dragBlk.x !== dragCtx.origX || _dragBlk.y !== dragCtx.origY)) {
        pushMainUndo("移动块");
      }
      const el = dom.mainNodes.querySelector(`[data-id="${dragCtx.id}"]`);
      const b = findBlock(dragCtx.id);
      if (el) {
        el.classList.remove("dragging");
        el.style.transform = "";
        if (b) {
          el.style.left = b.x + "px";
          el.style.top = b.y + "px";
        }
      }
    }
    dragCtx = null;
    window.removeEventListener("mousemove", onNodeDrag);
    window.removeEventListener("mouseup", onNodeDragEnd);
  }

  // ── 连线 ──
  let edgeDrag = null;
  function startEdgeDrag(e, blockId, port) {
    e.preventDefault();
    e.stopPropagation();
    edgeDrag = { from: blockId, fromPort: port, x: e.clientX, y: e.clientY };
    window.addEventListener("mousemove", onEdgeDrag);
    window.addEventListener("mouseup", onEdgeDragEnd);
  }
  function onEdgeDrag(e) {
    // 画临时线：简化——仅改变状态
    edgeDrag.x = e.clientX;
    edgeDrag.y = e.clientY;
  }
  function onEdgeDragEnd(e) {
    window.removeEventListener("mousemove", onEdgeDrag);
    window.removeEventListener("mouseup", onEdgeDragEnd);
    if (!edgeDrag) return;

    const target = document.elementFromPoint(e.clientX, e.clientY);
    const nodeEl = target?.closest?.(".fnode");
    const portEl = target?.closest?.(".port");

    if (nodeEl && portEl) {
      const toId = nodeEl.dataset.id;
      const toPort = portEl.dataset.port;
      if (toId !== edgeDrag.from && (toPort === "in" || portEl.classList.contains("in"))) {
        // 唯一性：同一 fromPort 只保留一条
        state.main.edges = state.main.edges.filter(
          (ed) => !(ed.from === edgeDrag.from && ed.fromPort === edgeDrag.fromPort)
        );
        const edge = {
          id: "e_" + Date.now(),
          from: edgeDrag.from,
          fromPort: edgeDrag.fromPort,
          to: toId,
          toPort: "in",
        };
      pushMainUndo("创建连线");
        state.main.edges.push(edge);
        renderMainCanvas();
        toast("已连接");
      }
    }
    edgeDrag = null;
  }

  // ── 画布放置新块 ──
  function initMainPalette() {
    $$(".block-chip").forEach((chip) => {
      chip.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", chip.dataset.type);
        e.dataTransfer.effectAllowed = "copy";
      });
    });

    // RPA 指令面板（拖入 IF 容器 THEN/ELSE 栏）
    renderPaletteCmds();

    const wrap = $("#main-canvas-wrap");
    wrap.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    });
    wrap.addEventListener("drop", (e) => {
      e.preventDefault();
      const type = e.dataTransfer.getData("text/plain");
      if (!BLOCK_META[type]) return;
      const rect = wrap.getBoundingClientRect();
      const x = e.clientX - rect.left - 70;
      const y = e.clientY - rect.top - 30;
      // 开始/结束唯一性
      if (type === "start" && state.main.blocks.some((b) => b.type === "start")) {
        toast("开始块只能有一个", "warn");
        return;
      }
      pushMainUndo("添加块：" + (BLOCK_META[type] && BLOCK_META[type].label || type));
      const b = createBlock(type, Math.max(10, x), Math.max(10, y));
      if (type === "activity") {
        b.props.name = "业务处理 " + state.main.blocks.filter((x) => x.type === "activity").length;
        b.activity.name = b.props.name;
      }
      renderMainCanvas();
      selectBlock(b.id);
      toast(`已添加「${BLOCK_META[type].label}」`);
    });

    wrap.addEventListener("click", (e) => {
      if (e.target === wrap || e.target.classList.contains("edge-layer")) {
        state.main.selectedId = null;
        state.main.selectedEdgeId = null;
        renderMainCanvas();
        renderMainProps();
      }
    });
  }

  // ── 示例流程 ──
  // ═══ 功能2：示例流程（面板下半部分）═══
  const EXAMPLE_FLOWS = [
    {
      name: "网页数据采集",
      desc: "打开网页 → 提取数据 → 保存到 Excel",
      build: (state, createBlock) => {
        const s = createBlock("start", 60, 200, { name: "开始", trigger: "manual" });
        const a1 = createBlock("activity", 280, 200, { name: "打开网页" });
        const a2 = createBlock("activity", 500, 200, { name: "提取数据" });
        const a3 = createBlock("activity", 720, 200, { name: "保存 Excel" });
        const e = createBlock("end", 940, 200, { name: "结束", status: "success" });
        state.main.edges = [
          { id: "e1", from: s.id, to: a1.id },
          { id: "e2", from: a1.id, to: a2.id },
          { id: "e3", from: a2.id, to: a3.id },
          { id: "e4", from: a3.id, to: e.id },
        ];
        return "网页数据采集";
      },
    },
    {
      name: "Excel 报表生成",
      desc: "读取数据 → 处理 → 生成报表",
      build: (state, createBlock) => {
        const s = createBlock("start", 60, 200, { name: "开始", trigger: "manual" });
        const a1 = createBlock("activity", 280, 200, { name: "读取数据" });
        const l = createBlock("loop", 500, 200, { name: "逐行处理", mode: "forEach", collection: "data.rows", itemVar: "row" });
        const a2 = createBlock("activity", 720, 200, { name: "生成报表" });
        const e = createBlock("end", 940, 200, { name: "结束", status: "success" });
        state.main.edges = [
          { id: "e1", from: s.id, to: a1.id },
          { id: "e2", from: a1.id, to: l.id },
          { id: "e3", from: l.id, to: a2.id },
          { id: "e4", from: a2.id, to: e.id },
        ];
        return "Excel 报表生成";
      },
    },
    {
      name: "邮件自动发送",
      desc: "准备内容 → 发送邮件",
      build: (state, createBlock) => {
        const s = createBlock("start", 60, 200, { name: "开始", trigger: "manual" });
        const a1 = createBlock("activity", 280, 200, { name: "准备内容" });
        const a2 = createBlock("activity", 500, 200, { name: "发送邮件" });
        const e = createBlock("end", 720, 200, { name: "结束", status: "success" });
        state.main.edges = [
          { id: "e1", from: s.id, to: a1.id },
          { id: "e2", from: a1.id, to: a2.id },
          { id: "e3", from: a2.id, to: e.id },
        ];
        return "邮件自动发送";
      },
    },
    {
      name: "文件批量处理",
      desc: "遍历文件夹 → 逐个处理",
      build: (state, createBlock) => {
        const s = createBlock("start", 60, 200, { name: "开始", trigger: "manual" });
        const l = createBlock("loop", 280, 200, { name: "遍历文件", mode: "forEach", collection: "files", itemVar: "file" });
        const a = createBlock("activity", 500, 200, { name: "处理文件" });
        const e = createBlock("end", 720, 200, { name: "结束", status: "success" });
        state.main.edges = [
          { id: "e1", from: s.id, to: l.id },
          { id: "e2", from: l.id, to: a.id },
          { id: "e3", from: a.id, to: e.id },
        ];
        return "文件批量处理";
      },
    },
    {
      name: "定时任务调度",
      desc: "定时触发 → 执行任务",
      build: (state, createBlock) => {
        const s = createBlock("start", 60, 200, { name: "开始", trigger: "schedule" });
        const d = createBlock("decision", 280, 200, { name: "条件判断", expression: "true" });
        const a = createBlock("activity", 500, 200, { name: "执行任务" });
        const e = createBlock("end", 720, 200, { name: "结束", status: "success" });
        state.main.edges = [
          { id: "e1", from: s.id, to: d.id },
          { id: "e2", from: d.id, to: a.id },
          { id: "e3", from: a.id, to: e.id },
        ];
        return "定时任务调度";
      },
    },
    {
      name: "条件分支处理",
      desc: "判断条件 → 分别处理",
      build: (state, createBlock) => {
        const s = createBlock("start", 60, 200, { name: "开始", trigger: "manual" });
        const d = createBlock("decision", 280, 200, { name: "条件判断", expression: "value > 0" });
        const a1 = createBlock("activity", 500, 100, { name: "条件成立" });
        const a2 = createBlock("activity", 500, 300, { name: "条件不成立" });
        const e = createBlock("end", 720, 200, { name: "结束", status: "success" });
        state.main.edges = [
          { id: "e1", from: s.id, to: d.id },
          { id: "e2", from: d.id, to: a1.id },
          { id: "e3", from: d.id, to: a2.id },
          { id: "e4", from: a1.id, to: e.id },
          { id: "e5", from: a2.id, to: e.id },
        ];
        return "条件分支处理";
      },
    },
  ];

  function renderExampleFlows() {
    const container = document.getElementById("example-flows-list");
    if (!container) return;
    let html = "";
    for (let i = 0; i < EXAMPLE_FLOWS.length; i++) {
      const f = EXAMPLE_FLOWS[i];
      html += `<div class="block-chip" data-example-idx="${i}" style="cursor:pointer;border:1px solid var(--border,#ddd);border-radius:6px;padding:6px 10px;margin:3px 0;background:var(--bg,#fafafa)" title="${f.desc}">
        <div style="font-size:12px;font-weight:500">📋 ${f.name}</div>
        <div style="font-size:10px;color:var(--text-muted,#888);margin-top:2px">${f.desc}</div>
      </div>`;
    }
    container.innerHTML = html;
    container.querySelectorAll("[data-example-idx]").forEach(el => {
      el.addEventListener("click", () => {
        const idx = parseInt(el.dataset.exampleIdx);
        const f = EXAMPLE_FLOWS[idx];
        if (f && f.build) {
          const name = f.build(state, createBlock);
          flowName = name;
          flowDirty = true;
          renderAll();
          toast(`已加载示例流程「${name}」`, "ok");
          setStatus(`示例流程 · ${name}`);
        }
      });
    });
  }

  function loadTemplate() {
    state.main.blocks = [];
    state.main.edges = [];
    state.main.selectedId = null;
    state.globals = {}; // 变量初始化：新建/加载模板时清除全局变量

    const s = createBlock("start", 60, 200, { name: "开始", trigger: "manual" });
    const d = createBlock("decision", 260, 190, { name: "金额校验", expression: "invoice.amount > 0" });
    const a = createBlock("activity", 500, 80, { name: "解析发票" });
    const l = createBlock("loop", 500, 280, {
      name: "逐行处理",
      mode: "forEach",
      collection: "invoice.lines",
      itemVar: "line",
    });
    const e = createBlock("end", 760, 190, { name: "结束", status: "success" });

    // 预置业务处理步骤（含元素拾取示例）
    a.activity.name = "解析发票";
    const elBtn = global.ElementPicker
      ? {
          ...ElementPicker.createEmptyElement(),
          name: "登录按钮",
          strategy: "id",
          value: "submit",
          id: "submit",
          css: "#submit",
          tag: "button",
          attrs: { id: "submit", type: "submit", class: "btn-primary" },
          text: "登 录",
          timeout: 5,
          match: "first",
        }
      : null;
    const elInput = global.ElementPicker
      ? {
          ...ElementPicker.createEmptyElement(),
          name: "用户名输入框",
          strategy: "css",
          value: "input#username",
          css: "input#username",
          id: "username",
          tag: "input",
          attrs: { id: "username", name: "username", type: "text", placeholder: "请输入用户名" },
          timeout: 5,
        }
      : null;
    a.activity.steps = [
      makeStep("browser.open", { url: "https://www.baidu.com", browser: "default", var: "browser1" }),
      makeStep("browser.input", { selector: elInput, value: "demo_user", clear: true }),
      makeStep("browser.click", { selector: elBtn, wait: 5 }),
      makeStep("sys.delay", { seconds: 1 }),
      makeStep("browser.getText", {
        selector: {
          ...(global.ElementPicker ? ElementPicker.createEmptyElement() : {}),
          __type: "element",
          name: "页面标题",
          strategy: "css",
          value: "#su",
          css: "#su",
          id: "su",
          tag: "input",
        },
        var: "result",
      }),
      makeStep("data.assign", { var: "amount", value: "128.00" }),
      makeStep("flow.log", { level: "info", message: "解析完成" }),
    ];

    state.main.edges = [
      { id: "e1", from: s.id, fromPort: "out", to: d.id, toPort: "in" },
      { id: "e2", from: d.id, fromPort: "true", to: a.id, toPort: "in" },
      { id: "e3", from: d.id, fromPort: "false", to: l.id, toPort: "in" },
      { id: "e4", from: a.id, fromPort: "out", to: l.id, toPort: "in" },
      { id: "e5", from: l.id, fromPort: "done", to: e.id, toPort: "in" },
    ];

    renderMainCanvas();
    renderMainProps();
    flowHasSaveTarget = true;
    toast("已加载示例流程，双击「业务处理」块进入第二层");
  }

  /** 真实测试：百度搜索并保存结果 */
  function loadBaiduDemo() {
    state.main.blocks = [];
    state.main.edges = [];
    state.main.selectedId = null;

    const s = createBlock("start", 60, 220, { name: "开始", trigger: "manual" });
    const a = createBlock("activity", 280, 160, { name: "百度搜索下载" });
    const e = createBlock("end", 560, 220, { name: "结束", status: "success" });

    const elKw = global.ElementPicker
      ? {
          ...ElementPicker.createEmptyElement(),
          name: "搜索框",
          strategy: "id",
          value: "kw",
          id: "kw",
          css: "#kw",
          tag: "input",
          attrs: { id: "kw", name: "wd", type: "text" },
        }
      : null;
    const elSu = global.ElementPicker
      ? {
          ...ElementPicker.createEmptyElement(),
          name: "百度一下",
          strategy: "id",
          value: "su",
          id: "su",
          css: "#su",
          tag: "input",
          attrs: { id: "su", type: "submit", value: "百度一下" },
        }
      : null;
    const elRes = global.ElementPicker
      ? {
          ...ElementPicker.createEmptyElement(),
          name: "搜索结果",
          strategy: "css",
          value: "#content_left",
          css: "#content_left",
          tag: "div",
          attrs: { id: "content_left" },
        }
      : null;

    a.activity.name = "百度搜索下载";
    a.activity.steps = [
      makeStep("browser.open", {
        url: "https://www.baidu.com",
        browser: "default",
        var: "browser1",
        waitBefore: 500,
        waitAfter: 1500,
      }),
      makeStep("browser.input", {
        selector: elKw,
        value: "自动化流程",
        clear: true,
        browser: "browser1",
        waitBefore: 500,
        waitAfter: 300,
      }),
      makeStep("browser.click", {
        selector: elSu,
        browser: "browser1",
        waitBefore: 300,
        waitAfter: 2500,
      }),
      makeStep("browser.wait", {
        selector: elRes,
        state: "visible",
        timeout: 10,
        browser: "browser1",
        waitBefore: 200,
        waitAfter: 300,
      }),
      makeStep("browser.getText", {
        selector: {
          ...(global.ElementPicker ? ElementPicker.createEmptyElement() : {}),
          __type: "element",
          name: "第一条结果",
          strategy: "css",
          value: "#content_left h3, h3.c-title, h3.cosc-title, .c-title a, h3",
          css: "#content_left h3, h3.c-title, h3.cosc-title, .c-title a, h3",
          tag: "h3",
        },
        var: "firstTitle",
        browser: "browser1",
        waitBefore: 300,
        waitAfter: 300,
      }),
      makeStep("browser.eval", {
        browser: "browser1",
        var: "searchResults",
        script:
          "return Array.from(document.querySelectorAll('#content_left .result, #content_left .c-container')).slice(0,10).map(function(el,i){ var t=el.querySelector('h3,.c-title'); var a=el.querySelector('a'); return (i+1)+'. '+(t?t.innerText.trim():(el.innerText||'').slice(0,60))+(a && a.href ? ' | '+a.href : ''); }).join('\\n')",
        waitBefore: 300,
        waitAfter: 300,
      }),
      makeStep("file.writeText", {
        path: "baidu-search-results.txt",
        content: "标题: ${firstTitle}\n\n${searchResults}",
      }),
      makeStep("flow.log", {
        level: "info",
        message: "已保存百度搜索结果到 baidu-search-results.txt",
      }),
    ];

    state.main.edges = [
      { id: "e1", from: s.id, fromPort: "out", to: a.id, toPort: "in" },
      { id: "e2", from: a.id, fromPort: "out", to: e.id, toPort: "in" },
    ];

    renderMainCanvas();
    renderMainProps();
    toast("已加载「百度搜索下载」测试流程，双击进入后 F5 运行");
  }

  /** E-link · 新建 excel./db. 步骤时预填变量名（可见链路）
   *  DB 多连接场景：仅当流程里**只有一个** db.connect 时才自动预填 conn，多连接改为手动绑定 */
  function linkExcelHandles(cmd, inputs) {
    if (!cmd || !inputs || !cmd.id) return inputs;
    const isExcel = cmd.id.startsWith("excel.");
    const isDb = cmd.id.startsWith("db.");
    const isWord = cmd.id.startsWith("word.");
    const isPpt = cmd.id.startsWith("ppt.");
    if (!isExcel && !isDb && !isWord && !isPpt) return inputs;
    let lastOpen = null, lastLaunch = null, lastDb = null, lastDoc = null, lastPpt = null;
    const dbVars = new Set();
    const openVars = new Set();
    const launchVars = new Set();
    const docVars = new Set();
    const pptVars = new Set();
    const walk = (list) => {
      for (const s of list || []) {
        if (s.commandId === "excel.open" && s.inputs?.var) {
          const isCom = s.inputs.engine === "WPS" || s.inputs.engine === "Excel";
          if (isCom) {
            lastLaunch = String(s.inputs.var);
            launchVars.add(lastLaunch);
          } else {
            lastOpen = String(s.inputs.var);
            openVars.add(lastOpen);
          }
        }
        if (s.commandId === "db.connect" && s.inputs?.var) {
          lastDb = String(s.inputs.var);
          dbVars.add(lastDb);
        }
        if ((s.commandId === "word.open" || s.commandId === "word.create") && s.inputs?.var) {
          lastDoc = String(s.inputs.var);
          docVars.add(lastDoc);
        }
        if ((s.commandId === "ppt.open" || s.commandId === "ppt.create") && s.inputs?.var) {
          lastPpt = String(s.inputs.var);
          pptVars.add(lastPpt);
        }
        if (Array.isArray(s.inputs?.bodySteps)) walk(s.inputs.bodySteps);
        if (Array.isArray(s.inputs?.elseSteps)) walk(s.inputs.elseSteps);
        for (const b of s.inputs?.branches || []) walk(b.steps);
      }
    };
    walk(state.editor.steps);
    // Excel：打开/启动后自动预填最近一个（多簿也预填，可下拉手工改绑）
    if ("wb" in inputs && lastOpen) inputs.wb = lastOpen;
    if ("app" in inputs && lastLaunch) inputs.app = lastLaunch;
    // Word：文档句柄预填最近一个
    if ("doc" in inputs && lastDoc) inputs.doc = lastDoc;
    // PPT：演示文稿句柄预填最近一个
    if ("ppt" in inputs && lastPpt) inputs.ppt = lastPpt;
    // DB：唯一连接才自动预填 ${var}；多连接留空由用户手动选择
    if ("conn" in inputs && lastDb && dbVars.size === 1) inputs.conn = "${" + lastDb + "}";
    return inputs;
  }

  /** 收集流程中的句柄来源变量（kind: open/launch/connect/doc/ppt） */
  function collectHandleVars(kind) {
    const out = [];
    const wantMap = {
      open: "excel.open",
      launch: "excel.open",
      connect: "db.connect",
      doc: null, // word.open + word.create 双来源
      ppt: null, // ppt.open + ppt.create 双来源
    };
    const want = wantMap[kind];
    const match = (cmdId) =>
      kind === "doc" ? cmdId === "word.open" || cmdId === "word.create"
        : kind === "ppt" ? cmdId === "ppt.open" || cmdId === "ppt.create"
        : cmdId === want;
    const walk = (list) => {
      for (const s of list || []) {
        if (match(s.commandId) && s.inputs?.var) {
          const v = String(s.inputs.var).trim();
          if (v && out.indexOf(v) < 0) out.push(v);
        }
        if (Array.isArray(s.inputs?.bodySteps)) walk(s.inputs.bodySteps);
        if (Array.isArray(s.inputs?.elseSteps)) walk(s.inputs.elseSteps);
        for (const b of s.inputs?.branches || []) walk(b.steps);
      }
    };
    walk(state.editor.steps);
    return out;
  }

  /** DB 归属提示（conn=${name} → 指向的 db.connect） */
  function dbOwnerHintHtml(connVal) {
    const v = String(connVal ?? "");
    const ref = v.match(/^\$\{([^}]+)\}$/);
    const name = ref ? ref[1] : v.trim();
    if (!name) return `<div class="xl-hint">⚙ 请选择要绑定的连接（多个连接时手动指定）</div>`;
    const found = collectHandleVars("connect").indexOf(name) >= 0;
    if (ref || v.trim()) {
      return found
        ? `<div class="xl-hint ok">🔗 归属：创建数据库连接「${escapeHtml(name)}」</div>`
        : `<div class="xl-hint warn">⚠ 未找到「创建数据库连接」的变量 ${escapeHtml(name)}</div>`;
    }
    return "";
  }

  /** Excel wb/app 归属提示（kind: open|launch）+ Word doc + PPT ppt */
  function xlOwnerHintHtml(kind, val) {
    const v = String(val ?? "").trim();
    const label = kind === "open" ? "打开工作簿" : kind === "doc" ? "打开/新建文档" : kind === "ppt" ? "打开/新建演示文稿" : "启动Excel/WPS";
    if (!v) return `<div class="xl-hint">⚙ 请选择要绑定的${kind === "open" ? "工作簿" : kind === "doc" ? "文档" : kind === "ppt" ? "演示文稿" : "应用"}（多个时手动指定）</div>`;
    const name = v.match(/^\$\{([^}]+)\}$/) ? v.match(/^\$\{([^}]+)\}$/)[1] : v;
    const found = collectHandleVars(kind).indexOf(name) >= 0;
    return found
      ? `<div class="xl-hint ok">🔗 归属：${label}「${escapeHtml(name)}」</div>`
      : `<div class="xl-hint warn">⚠ 未找到「${label}」的变量 ${escapeHtml(name)}</div>`;
  }

  function makeStep(commandId, inputs) {
    const cmd = findCommand(commandId);
    const merged = { ...buildCommandInputs(cmd), ...(inputs || {}) };
    // 输出变量撞名自动去重（显式传 var 时尊重调用方）
    const varP = (cmd && (cmd.inputs || []).find((p) => p.key === "var")) || null;
    if (varP && merged.var != null && String(merged.var).trim() && !(inputs && inputs.var != null)) {
      merged.var = dedupeVarName(String(merged.var).trim());
    }
    return {
      id: "s_" + Math.random().toString(36).slice(2, 8),
      commandId,
      enabled: true,
      inputs: linkExcelHandles(cmd, merged),
    };
  }

  // ─────────────────────────────────────────────────────
  // 第二层 · 业务处理编辑器
  // ─────────────────────────────────────────────────────
  /** 第二层（业务处理/IF 分支编辑）隐藏顶部文件工具栏——调试/运行保留 */
  function updateTopbarForLayer() {
    const hide = state.layer === "editor";
    document.querySelectorAll(".topbar-hideable").forEach((el) => {
      el.classList.toggle("hidden", hide);
    });
  }

  function enterEditor(blockId) {
    const block = findBlock(blockId);
    if (!block || (block.type !== "activity" && block.type !== "fnblock")) return;

    state.layer = "editor";
    state.editor.activityId = blockId;
    state.editor.activityName = block.props.name || block.activity.name;
    state.editor._enteredName = state.editor.activityName;
    state.editor.steps = block.activity.steps || [];
    state.editor.selectedStepId = null;
    state.editor.multiSel = new Set(); // 1.12.128 多选
    state.editor.mode = "visual";
    state.editor.rev++;
    state.editor.codeError = null;
    const ser = serializeStepsWithMap(state.editor.steps);
    state.editor.codeText = ser.text;
    state.editor.stepLineMap = ser.map;

    dom.layerMain.classList.add("hidden");
    dom.layerEditor.classList.remove("hidden");
    // 1.12.218: show second-layer elements, hide first-layer
    // debug-bar merged into topbar-layer2
    var _tbL2 = $("#topbar-layer2"); if (_tbL2) _tbL2.classList.remove("hidden");
    var _tba = $("#topbar-actions"); if (_tba) _tba.classList.add("hidden");
    var _hdr = document.querySelector("header.topbar"); if (_hdr) _hdr.classList.add("hidden");
    var _tbL2 = $("#topbar-layer2"); if (_tbL2) _tbL2.classList.remove("hidden");
    if (dom.flowManageBar) dom.flowManageBar.classList.remove("hidden");
    if (dom.debugMid) dom.debugMid.classList.remove("hidden");
    if (dom.debugRight) dom.debugRight.classList.remove("hidden");
    var _rSel = $("#btn-run-selected"); if (_rSel) _rSel.classList.remove("hidden");
    var _dbgBadge = $("#debug-badge"); if (_dbgBadge) _dbgBadge.classList.remove("hidden");
    var _dbgStatus = $("#debug-status-text"); if (_dbgStatus) _dbgStatus.classList.remove("hidden");
    if (dom.topbarActions) dom.topbarActions.classList.add("hidden");
    // btn-run/btn-debug stay visible in debug-bar in debug-bar for second layer
    updateTopbarForLayer();
    renderBreadcrumb();
    renderEditor();
    syncMonacoBreakpoints();
    updateDebugStats();
    updateRunSelectedBtn();
    setStatus("业务处理编辑器 · " + state.editor.activityName);
  }

  /** I1+I2 · 进入 IF 容器分支（THEN/ELSE）步骤编辑 */
  function enterIfBodyEditor(blockId, slot) {
    const block = findBlock(blockId);
    if (!block || block.type !== "ifblock") return;
    if (!block.ifBody) block.ifBody = { then: { name: "THEN", steps: [] }, else: { name: "ELSE", steps: [] } };
    const body = block.ifBody[slot] || block.ifBody.then;

    state.layer = "editor";
    state.editor.activityId = blockId;
    state.editor.ifSlot = slot; // 标记编辑的是 IF 分支
    state.editor.activityName = (slot === "else" ? "ELSE" : "THEN") + " · " + (block.props.name || "条件判断");
    state.editor.steps = body.steps || [];
    state.editor.selectedStepId = null;
    state.editor.multiSel = new Set(); // 1.12.128 多选
    state.editor.mode = "visual";
    state.editor.rev++;
    state.editor.codeError = null;
    const ser = serializeStepsWithMap(state.editor.steps);
    state.editor.codeText = ser.text;
    state.editor.stepLineMap = ser.map;

    dom.layerMain.classList.add("hidden");
    dom.layerEditor.classList.remove("hidden");
    updateTopbarForLayer();
    renderBreadcrumb();
    renderEditor();
    syncMonacoBreakpoints();
    updateDebugStats();
    updateRunSelectedBtn();
    setStatus("IF 分支编辑 · " + state.editor.activityName);
  }

  /** IF 容器分支添加命令 */
  function addStepToIfBody(blockId, slot, cmdId) {
    const block = findBlock(blockId);
    if (!block || block.type !== "ifblock") return;
    const cmd = findCommand(cmdId);
    if (!cmd) return;
    if (!block.ifBody) block.ifBody = { then: { name: "THEN", steps: [] }, else: { name: "ELSE", steps: [] } };
    if (!block.ifBody[slot]) block.ifBody[slot] = { name: slot === "else" ? "ELSE" : "THEN", steps: [] };
    const step = {
      id: "s_" + Math.random().toString(36).slice(2, 8),
      commandId: cmdId,
      enabled: true,
      inputs: buildStepInputs(cmd),
    };
    block.ifBody[slot].steps.push(step);
    markDirty();
    scheduleAutoSave();
    renderMainCanvas();
    toast(`已加入 ${slot === "else" ? "ELSE" : "THEN"}：${cmd.name}`, "ok");
  }

  /** IF 条件构建器 */
  function openIfCondBuilder(block) {
    if (!global.CondBuilder) return;
    CondBuilder.open({
      title: "IF 条件",
      expr: block.props.condition || "true",
      vars: global.RpaDebug ? RpaDebug.getVars().reduce((a, v) => ({ ...a, [v.name]: v.value }), {}) : {},
      onApply: (expr) => {
        block.props.condition = expr || "true";
        markDirty();
        scheduleAutoSave();
        renderMainCanvas();
        renderMainProps();
        toast("已应用 IF 条件", "ok");
      },
    });
  }

  function leaveEditor() {
    // 写回主流程
    const block = findBlock(state.editor.activityId);
    if (block && state.editor.ifSlot && block.ifBody) {
      // IF 分支写回
      const body = block.ifBody[state.editor.ifSlot];
      if (body) body.steps = state.editor.steps;
    } else if (block && block.activity) {
      block.activity.steps = state.editor.steps;
      // 只在编辑器内改名时才写回（1.12.242：防止覆盖第一层改名）
      if (state.editor._enteredName !== state.editor.activityName) {
        block.activity.name = state.editor.activityName;
        block.props.name = state.editor.activityName;
      }
    }
    state.editor.ifSlot = null;
    state.layer = "main";
    dom.layerEditor.classList.add("hidden");
    dom.layerMain.classList.remove("hidden");
    // 1.12.218: hide second-layer, show first-layer
    // debug-bar merged into topbar-layer2
    var _tbL2b = $("#topbar-layer2"); if (_tbL2b) _tbL2b.classList.add("hidden");
    var _tab = $("#topbar-actions"); if (_tab) _tab.classList.remove("hidden");
    var _hdr2 = document.querySelector("header.topbar"); if (_hdr2) _hdr2.classList.remove("hidden");
    var _tbL2b = $("#topbar-layer2"); if (_tbL2b) _tbL2b.classList.add("hidden");
    if (dom.flowManageBar) dom.flowManageBar.classList.add("hidden");
    if (dom.debugMid) dom.debugMid.classList.add("hidden");
    if (dom.debugRight) dom.debugRight.classList.add("hidden");
    var _rSel2 = $("#btn-run-selected"); if (_rSel2) _rSel2.classList.add("hidden");
    var _dbgB2 = $("#debug-badge"); if (_dbgB2) _dbgB2.classList.add("hidden");
    var _dbgS2 = $("#debug-status-text"); if (_dbgS2) _dbgS2.classList.add("hidden");
    if (dom.topbarActions) dom.topbarActions.classList.remove("hidden");
    // btn-run/btn-debug always visible
    updateTopbarForLayer();
    renderBreadcrumb();
    renderMainCanvas();
    renderMainProps();
    setStatus("主流程画布");
  }

  function renderBreadcrumb() {
    const dirtyMark = flowDirty ? " *" : "";
    const nameHtml = `${escapeHtml(flowName)}${dirtyMark}`;
    const fileHint = flowFilePath
      ? `<span class="crumb-sep">·</span><span class="muted" style="font-size:11px">${escapeHtml(flowFilePath.slice(-36))}</span>`
      : `<span class="crumb-sep">·</span><span class="muted" style="font-size:11px">未绑定文件</span>`;
    if (!dom.flowInfoBar) return;
    if (state.layer === "main") {
      dom.flowInfoBar.innerHTML = `<span class="crumb active" data-nav="main">主流程</span><span class="crumb-sep">·</span><span class="muted" style="font-size:12px;font-weight:600">${nameHtml}</span>${fileHint}`;
    } else {
      dom.flowInfoBar.innerHTML = `
        <span class="crumb" data-nav="main">主流程</span>
        <span class="crumb-sep">/</span>
        <span class="crumb active">${escapeHtml(state.editor.activityName)}</span>
        <span class="crumb-sep">·</span>
        <span class="muted" style="font-size:12px;font-weight:600">${nameHtml}</span>${fileHint}
      `;
    }
    dom.flowInfoBar.querySelectorAll('[data-nav="main"]').forEach((el) => {
      el.onclick = () => {
        if (state.layer === "editor") leaveEditor();
      };
    });
  }

  function renderEditor() {
    dom.activityName.textContent = state.editor.activityName;
    renderCmdLib();
    renderVisual();
    if (state.editor.mode === "code") {
      renderCode();
    }
    renderPropPanel();
    updateModeUI();
  }

  function updateModeUI() {
    $$(".mode-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === state.editor.mode);
    });
    dom.visualCanvas.classList.toggle("hidden", state.editor.mode !== "visual");
    dom.codeCanvas.classList.toggle("hidden", state.editor.mode !== "code");
  }

  // ── 命令库 ──
  // 组过滤：office/excel+db+mail+pdf；net/browser+mail+ui；auto/mouse+ui+browser；sys/sys+file+data+flow
  const CMD_GROUPS = {
    all: null,
    auto: ["mouse", "ui", "browser", "flow", "imgmatch"],
    office: ["excel", "word", "ppt", "db", "mail", "pdf", "wecom", "dingtalk"],
    net: ["browser", "mail", "ui", "http"],
    sys: ["sys", "file", "data", "datetime", "conv", "enc"],
    vision: ["baiduocr", "cyocr", "image"],
    vehicle: ["vehicle"],
    llm: ["llm", "llmv"],
    bid: ["bid"],
    ext: ["ext"],
  };
  // 命令条目 HTML（分类/子组共用）
  function cmdItemHtml(c, cat) {
    return `
              <div class="cmd-item ${cat.cls}" draggable="true" data-cmd="${c.id}" title="${escapeHtml(c.description)}">
                <div class="ci-icon">${c.icon}</div>
                <div style="min-width:0;flex:1">
                  <div class="ci-name">${escapeHtml(c.name)}${c.engine === "app" ? `<span class="engine-badge" title="应用引擎（COM）· 需先「启动Excel/WPS」">WPS/COM</span>` : c.id && c.id.startsWith("excel.") ? `<span class="engine-badge file" title="文件引擎（无需安装 Office）">文件</span>` : c.id && c.id.startsWith("db.") ? `<span class="engine-badge db" title="数据库命令 · 需先「创建数据库连接」">DB</span>` : ""}</div>
                  <div class="ci-desc">${escapeHtml(c.description)}</div>
                </div>
              </div>`;
  }

  function renderCmdLib() {
    const q = (dom.cmdSearch.value || "").trim().toLowerCase();
    const g = state.editor.cmdGroup || "all";
    const allow = CMD_GROUPS[g] || null;
    let html = "";
    for (const cat of COMMAND_CATEGORIES) {
      if (allow && !allow.includes(cat.id)) continue;
      const items = COMMANDS.filter(
        (c) =>
          c.category === cat.id &&
          (!q || c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) || c.description.toLowerCase().includes(q))
      );
      if (q && items.length === 0) continue;
      const collapsed = state.editor.collapsedCats[cat.id] && !q;
      // 系统分类：9 个子层级分节渲染
      let bodyHtml = "";
      if (["sys", "browser", "excel", "word", "db", "document"].includes(cat.id) && typeof COMMAND_SUBGROUPS !== "undefined") {
        const groups = COMMAND_SUBGROUPS.map((g) => ({
          g,
          items: items.filter((c) => g.ids.indexOf(c.id) >= 0),
        }));
        // 未分组兜底
        const listed = new Set();
        COMMAND_SUBGROUPS.forEach((g) => g.ids.forEach((id) => listed.add(id)));
        const rest = items.filter((c) => !listed.has(c.id));
        const subIcon = (s) => (state.editor.collapsedCats["sub:" + s] ? "▸" : "▼");
        bodyHtml = groups
          .filter((x) => x.items.length)
          .map((x) => {
            const subCollapsed = !q && !!state.editor.collapsedCats["sub:" + x.g.id];
            return `
            <div class="cmd-sub">
              <div class="cmd-sub-header ${subCollapsed ? "collapsed" : ""}" data-sub="${x.g.id}">
                <span class="arrow">${subIcon(x.g.id)}</span>
                <span>${x.g.icon}</span>
                <span>${x.g.name}</span>
                <span style="margin-left:auto;opacity:.5">${x.items.length}</span>
              </div>
              <div class="cmd-sub-body ${subCollapsed ? "collapsed" : ""}">
                ${x.items.map((c) => cmdItemHtml(c, cat)).join("")}
              </div>
            </div>`;
          })
          .join("") +
          (rest.length
            ? `<div class="cmd-sub"><div class="cmd-sub-header"><span class="arrow">▼</span><span>…</span><span>其他</span><span style="margin-left:auto;opacity:.5">${rest.length}</span></div><div class="cmd-sub-body">${rest.map((c) => cmdItemHtml(c, cat)).join("")}</div></div>`
            : "");
      } else {
        bodyHtml = items.map((c) => cmdItemHtml(c, cat)).join("");
      }
      html += `
        <div class="cmd-cat">
          <div class="cmd-cat-header ${collapsed ? "collapsed" : ""}" data-cat="${cat.id}">
            <span class="arrow">▼</span>
            <span>${cat.icon}</span>
            <span>${cat.name}</span>
            <span style="margin-left:auto;opacity:.5">${items.length}</span>
          </div>
          <div class="cmd-cat-body ${collapsed ? "collapsed" : ""}">
            ${bodyHtml}
          </div>
        </div>
      `;
    }
    if (!html) html = `<div class="muted" style="padding:20px;text-align:center">无匹配命令</div>`;
    dom.cmdList.innerHTML = html;

    // events
    dom.cmdList.querySelectorAll(".cmd-cat-header").forEach((h) => {
      h.onclick = () => {
        const id = h.dataset.cat;
        state.editor.collapsedCats[id] = !state.editor.collapsedCats[id];
        renderCmdLib();
      };
    });
    dom.cmdList.querySelectorAll(".cmd-sub-header[data-sub]").forEach((h) => {
      h.onclick = () => {
        const id = "sub:" + h.dataset.sub;
        state.editor.collapsedCats[id] = !state.editor.collapsedCats[id];
        renderCmdLib();
      };
    });
    dom.cmdList.querySelectorAll(".cmd-item").forEach((item) => {
      item.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/command", item.dataset.cmd);
        e.dataTransfer.effectAllowed = "copy";
      });
      item.addEventListener("dblclick", () => {
        insertCommand(item.dataset.cmd);
      });
    });

    // 右键菜单：全部展开 / 全部折叠（1.12.152，1.12.154 修引用）
    if (!dom.cmdList.__ctxMenuBound) {
      dom.cmdList.__ctxMenuBound = true;
      const menu = document.createElement("div");
      menu.id = "cmd-ctx-menu";
      menu.style.cssText = `display:none;position:fixed;z-index:9000;background:var(--bg-panel,#1c2128);border:1px solid var(--border,#30363d);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.4);padding:4px 0;min-width:140px;font:12px/1.5 system-ui,sans-serif;color:var(--text,#e6edf3)`;
      menu.innerHTML = `
        <div class="ctx-item" data-ctx="expandAll" style="padding:6px 16px;cursor:pointer;border-radius:4px">📂 全部展开</div>
        <div class="ctx-item" data-ctx="collapseAll" style="padding:6px 16px;cursor:pointer;border-radius:4px">📁 全部折叠</div>`;
      document.body.appendChild(menu);
      const closeMenu = () => { menu.style.display = "none"; };
      if (dom.cmdList) dom.cmdList.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        menu.style.display = "block";
        menu.style.left = Math.min(e.clientX, window.innerWidth - 160) + "px";
        menu.style.top = Math.min(e.clientY, window.innerHeight - 80) + "px";
      });
      // 用 mousedown 而非 click——避免 document.click 先关菜单
      menu.addEventListener("mousedown", (e) => {
        const item = e.target.closest("[data-ctx]");
        if (!item) return;
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
        const act = item.dataset.ctx;
        if (act === "expandAll") {
          state.editor.collapsedCats = {};
          renderCmdLib();
        } else if (act === "collapseAll") {
          const all = {};
          for (const c of COMMAND_CATEGORIES) all[c.id] = true;
          if (typeof COMMAND_SUBGROUPS !== "undefined") for (const g of COMMAND_SUBGROUPS) all["sub:" + g.id] = true;
          state.editor.collapsedCats = all;
          renderCmdLib();
        }
      });
      document.addEventListener("click", closeMenu);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
    }
  }

  window.insertCommand = function(commandId, atIndex) {
    const cmd = findCommand(commandId);
    if (!cmd) return;
    if (global.RpaDebug && RpaDebug.isRunning()) {
      toast("调试进行中，无法插入命令", "warn");
      return;
    }

    // 源代码模式：在光标处插入等价 DSL 片段，保持代码编辑上下文
    if (state.editor.mode === "code" && global.RpaMonaco && RpaMonaco.isReady()) {
      const snippet = serializeStep(
        {
          commandId,
          enabled: true,
          inputs: buildStepInputs(cmd),
        },
        0
      );
      RpaMonaco.insertSnippet(snippet);
      toast(`已插入「${cmd.name}」到源代码`);
      return;
    }

    if (!beginAstMutation()) return;

    const step = {
      id: "s_" + Math.random().toString(36).slice(2, 8),
      commandId,
      enabled: true,
      inputs: buildStepInputs(cmd),
    };
    if (atIndex == null || atIndex >= state.editor.steps.length) {
      state.editor.steps.push(step);
    } else {
      state.editor.steps.splice(atIndex, 0, step);
    }
    state.editor.selectedStepId = step.id;
    syncAstToCode();
    renderVisual();
    renderPropPanel();
    switchRightTab("props"); // 自动切到属性 tab（1.12.152）
    toast(`已插入「${cmd.name}」`);
    // 列表抓取：插入后自动弹出向导（W1+W2 入口）
    if (commandId === "scrape.list") {
      requestAnimationFrame(() => {
        const wiz = dom.propBody.querySelector("[data-sf-wizard]");
        if (wiz) wiz.click();
      });
    }
  }

  // ── 可视化步骤 ──
  function renderVisual() {
    const steps = state.editor.steps;
    dom.visualEmpty.classList.toggle("hidden", steps.length > 0);

    if (steps.length === 0) {
      dom.stepList.innerHTML = "";
      return;
    }

    // 简化：平铺展示，if/loop 用嵌套样式
    let html = "";
    let i = 0;
    while (i < steps.length) {
      const s = steps[i];
      const cmd = findCommand(s.commandId);
      const cat = COMMAND_CATEGORIES.find((c) => c.id === cmd?.category);
      const selected = state.editor.selectedStepId === s.id;

      // I1+I2 重构 · IF 容器（Layer2）：THEN/ELSE 两栏可拖入指令
      if (s.commandId === "flow.if") {
        html += ifBoxHtml(s, i + 1);
        i++;
        continue;
      }

      // 循环容器（Layer2）：循环体内可嵌套 IF/循环/指令；excel.eachRow / db.eachRow 同为行驱动容器
      if (s.commandId === "flow.loopCount" || s.commandId === "flow.loopWhile" || s.commandId === "flow.loopEach" || s.commandId === "excel.eachRow" || s.commandId === "db.eachRow") {
        html += loopBoxHtml(s, i + 1);
        i++;
        continue;
      }

      // 容错重试容器（Layer2）：执行体 + 失败兜底体
      if (s.commandId === "flow.retry") {
        html += retryBoxHtml(s, i + 1);
        i++;
        continue;
      }

      // 异常捕获容器（Layer2）：执行体 + 异常捕获体
      if (s.commandId === "flow.try") {
        html += tryBoxHtml(s, i + 1);
        i++;
        continue;
      }

      html += stepHtml(s, cmd, cat, i + 1, selected);
      i++;
    }
    // 批量操作栏（1.12.130）：多选 ≥2 时显示
    const ms = state.editor.multiSel;
    const msCount = ms ? ms.size : 0;
    let batchBar = "";
    if (msCount >= 2) {
      batchBar = `<div class="batch-bar">
        <span class="batch-info">已选中 <b>${msCount}</b> 步</span>
        <button class="batch-btn" data-batch="enable" title="批量启用">● 启用</button>
        <button class="batch-btn" data-batch="disable" title="批量禁用">○ 禁用</button>
        <button class="batch-btn" data-batch="copy" title="批量复制到末尾">⧉ 复制</button>
        <button class="batch-btn danger" data-batch="delete" title="批量删除">✕ 删除</button>
      </div>`;
    }
    dom.stepList.innerHTML = batchBar + html;

    // events（1.12.128）：Ctrl+Click 多选 / Shift+Click 范围选
    let lastClickedIdx = -1;
    dom.stepList.querySelectorAll(".step-item").forEach((el, idx) => {
      const id = el.dataset.id;
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-bp]") || e.target.closest("[data-act]")) return;
        e.stopPropagation();
        // 多选状态
        if (!state.editor.multiSel) state.editor.multiSel = new Set();
        const ms = state.editor.multiSel;
        if (e.ctrlKey || e.metaKey) {
          // Ctrl+Click：切换选中
          if (ms.has(id)) ms.delete(id); else ms.add(id);
          state.editor.selectedStepId = id;
          lastClickedIdx = idx;
        } else if (e.shiftKey && lastClickedIdx >= 0) {
          // Shift+Click：范围选
          const lo = Math.min(lastClickedIdx, idx);
          const hi = Math.max(lastClickedIdx, idx);
          const all = [...dom.stepList.querySelectorAll(".step-item")];
          for (let i = lo; i <= hi; i++) {
            if (all[i]) ms.add(all[i].dataset.id);
          }
          state.editor.selectedStepId = id;
        } else {
          // 普通 Click：单选（清空多选）
          ms.clear();
          state.editor.selectedStepId = id;
          lastClickedIdx = idx;
        }
        renderVisual();
        renderPropPanel();
        updateRunSelectedBtn();
      });
      // IF 容器内步骤也支持拖动（拖出/重排）
      el.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/step", id);
        el.classList.add("dragging");
      });
      el.addEventListener("dragend", () => {
        el.classList.remove("dragging");
        dom.stepList.querySelectorAll(".step-item").forEach((x) => x.classList.remove("drop-before", "drop-after"));
      });
      el.addEventListener("dragover", (e) => {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height / 2;
        el.classList.toggle("drop-before", before);
        el.classList.toggle("drop-after", !before);
      });
      el.addEventListener("dragleave", () => {
        el.classList.remove("drop-before", "drop-after");
      });
el.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove("drop-before", "drop-after");
        const rect = el.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height / 2;

        const cmdId = e.dataTransfer.getData("text/command");
        const stepId = e.dataTransfer.getData("text/step");

        // 容器内步骤：路由到 insertCommandIntoIf / moveStepIntoIf
        const zone = el.closest("[data-if-drop]");
        if (zone) {
          const ifId = zone.dataset.ifId;
          const slot = zone.dataset.ifDrop;
          const items = [...zone.querySelectorAll(":scope > .step-item, :scope > .ifb-box, :scope > .loopb-box, :scope > .retryb-box, :scope > .tryb-box")];
          const pos = items.indexOf(el);
          const idx = pos < 0 ? (before ? 0 : items.length) : (before ? pos : pos + 1);
          if (cmdId) {
            insertCommandIntoIf(ifId, slot, cmdId, idx);
          } else if (stepId && stepId !== id) {
            moveStepIntoIf(ifId, slot, stepId, idx);
          }
          return;
        }

        // 顶层步骤
        const targetIdx = state.editor.steps.findIndex((s) => s.id === id);
        if (cmdId) {
          insertCommand(cmdId, before ? targetIdx : targetIdx + 1);
        } else if (stepId && stepId !== id) {
          if (!beginAstMutation()) return;
          let moved = null;
          const fromIdx = state.editor.steps.findIndex((s) => s.id === stepId);
          if (fromIdx >= 0) {
            moved = state.editor.steps.splice(fromIdx, 1)[0];
          } else {
            for (const s of state.editor.steps) {
              const h = findIfStepHolder(s, stepId);
              if (h) {
                const i2 = h.list.findIndex((x) => x.id === stepId);
                moved = h.list.splice(i2, 1)[0];
                break;
              }
            }
          }
          if (!moved) return;
          let toIdx = state.editor.steps.findIndex((s) => s.id === id);
          if (toIdx < 0) toIdx = state.editor.steps.length;
          if (!before) toIdx += 1;
          state.editor.steps.splice(toIdx, 0, moved);
          syncAstToCode();
          renderVisual();
        }
      });
    });

    // IF 内嵌套步骤：可拖动（拖出/换分支）
    dom.stepList.querySelectorAll(".ifb-box .step-item").forEach((el) => {
      const id = el.dataset.id;
      el.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/step", id);
        el.classList.add("dragging");
        e.stopPropagation();
      });
      el.addEventListener("dragend", () => {
        el.classList.remove("dragging");
        dom.stepList.querySelectorAll(".step-item").forEach((x) => x.classList.remove("drop-before", "drop-after"));
      });
    });

    dom.stepList.querySelectorAll("[data-bp]").forEach((dot) => {
      dot.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = dot.dataset.bp;
        if (global.RpaDebug) RpaDebug.toggleStepBp(id);
        renderVisual();
        updateDebugStats();
        syncMonacoBreakpoints();
      });
    });

    // ── I1+I2 · IF 容器事件（第二层）──
    // 所有容器类型（IF/循环/重试/异常）：click 选中自身，阻止冒泡到外层容器
    dom.stepList.querySelectorAll(".ifb-box, .loopb-box, .retryb-box, .tryb-box").forEach((box) => {
      const boxId = box.dataset.id;
      box.addEventListener("click", (e) => {
        if (e.target.closest("[data-bp]") || e.target.closest("[data-act]") || e.target.closest("input") || e.target.closest("[data-if-drop] .step-item") || e.target.closest(".step-item")) return;
        e.stopPropagation();
        state.editor.selectedStepId = boxId;
        renderVisual();
        renderPropPanel();
      });
    });

    dom.stepList.querySelectorAll(".ifb-box").forEach((box) => {
      const ifId = box.dataset.id;
      box.addEventListener("click", (e) => {
        if (e.target.closest("[data-bp]") || e.target.closest("[data-act]") || e.target.closest("input") || e.target.closest("[data-if-drop] .step-item") || e.target.closest(".step-item")) return;
        // 嵌套容器（loop/IF/retry/try 在 IF 内）：不处理，让嵌套容器自己的 handler 处理
        if (e.target.closest(".ifb-box") !== box) return;
        e.stopPropagation();
        state.editor.selectedStepId = ifId;
        renderVisual();
        renderPropPanel();
      });
    });
    // 整个分支栏都是命中区（不只是内层 ifb-drop），并支持在已有步骤间定位插入
    dom.stepList.querySelectorAll("[data-if-drop]").forEach((zone) => {
      const clearMarks = () => {
        zone.querySelectorAll(".step-item").forEach((x) => x.classList.remove("drop-before", "drop-after"));
        zone.classList.remove("if-drop");
      };
      const locateIdx = (clientY) => {
        const items = [...zone.querySelectorAll(":scope > .step-item")];
        for (let i = 0; i < items.length; i++) {
          const r = items[i].getBoundingClientRect();
          if (clientY < r.top + r.height / 2) return i;
        }
        return items.length;
      };
      const markAt = (clientY) => {
        zone.querySelectorAll(".step-item").forEach((x) => x.classList.remove("drop-before", "drop-after"));
        const items = [...zone.querySelectorAll(":scope > .step-item")];
        const idx = locateIdx(clientY);
        if (idx < items.length) items[idx].classList.add("drop-before");
        else if (items.length) items[items.length - 1].classList.add("drop-after");
      };
      zone.addEventListener("dragover", (e) => {
        if (e.dataTransfer.types.includes("text/command") || e.dataTransfer.types.includes("text/step")) {
          e.preventDefault();
          e.stopPropagation();
          zone.classList.add("if-drop");
          markAt(e.clientY);
        }
      });
      zone.addEventListener("dragleave", (e) => {
        // 仅当真正离开栏时清除（栏内子元素间移动会触发 dragleave）
        if (!zone.contains(e.relatedTarget)) clearMarks();
      });
      zone.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        clearMarks();
        const slot = zone.dataset.ifDrop; // "b0"/"b1"… 或 "else"
        const ifId2 = zone.dataset.ifId;
        const cmdId = e.dataTransfer.getData("text/command");
        const stepId = e.dataTransfer.getData("text/step");
        const idx = locateIdx(e.clientY);
        if (cmdId) {
          insertCommandIntoIf(ifId2, slot, cmdId, idx);
        } else if (stepId) {
          moveStepIntoIf(ifId2, slot, stepId, idx);
        }
      });
    });
    // IF 分支栏的空态提示也可放（扩大命中区）
    dom.stepList.querySelectorAll(".ifb-branch").forEach((branch) => {
      branch.addEventListener("dragover", (e) => {
        if (e.target.closest("[data-if-drop]")) return;
        if (e.dataTransfer.types.includes("text/command") || e.dataTransfer.types.includes("text/step")) {
          e.preventDefault();
          e.stopPropagation();
          branch.classList.add("if-drop");
        }
      });
      branch.addEventListener("dragleave", (e) => {
        if (!branch.contains(e.relatedTarget)) branch.classList.remove("if-drop");
      });
      branch.addEventListener("drop", (e) => {
        if (e.target.closest("[data-if-drop]")) return;
        e.preventDefault();
        e.stopPropagation();
        branch.classList.remove("if-drop");
        const zone = branch.querySelector("[data-if-drop]");
        if (!zone) return;
        const cmdId = e.dataTransfer.getData("text/command");
        const stepId = e.dataTransfer.getData("text/step");
        const items = [...zone.querySelectorAll(":scope > .step-item")];
        const idx = items.length;
        if (cmdId) insertCommandIntoIf(zone.dataset.ifId, zone.dataset.ifDrop, cmdId, idx);
        else if (stepId) moveStepIntoIf(zone.dataset.ifId, zone.dataset.ifDrop, stepId, idx);
      });
    });
    // 拖拽到列表边缘自动滚屏
    dom.stepList.onscroll = null;
    if (dom.stepList) dom.stepList.addEventListener("dragover", (e) => {
      const r = dom.stepList.getBoundingClientRect();
      const edge = 48;
      if (e.clientY < r.top + edge) dom.stepList.scrollTop -= 12;
      else if (e.clientY > r.bottom - edge) dom.stepList.scrollTop += 12;
    });
    // 嵌套步骤拖出容器 → 空白区追加末尾（1.12.145）
    if (dom.stepList) dom.stepList.addEventListener("drop", (e) => {
      const stepId = e.dataTransfer.getData("text/step");
      if (!stepId) return;
      e.preventDefault();
      e.stopPropagation();
      if (!beginAstMutation()) return;
      let moved = null;
      const fromIdx = state.editor.steps.findIndex((s) => s.id === stepId);
      if (fromIdx >= 0) {
        moved = state.editor.steps.splice(fromIdx, 1)[0];
      } else {
        for (const s of state.editor.steps) {
          const h = findIfStepHolder(s, stepId);
          if (h) {
            const i2 = h.list.findIndex((x) => x.id === stepId);
            moved = h.list.splice(i2, 1)[0];
            break;
          }
        }
      }
      if (!moved) return;
      state.editor.steps.push(moved);
      syncAstToCode();
      renderVisual();
      toast("已移出到末尾", "ok");
    });
    dom.stepList.querySelectorAll("[data-if-cond]").forEach((inp) => {
      inp.onchange = () => {
        if (!beginAstMutation({ allowDebug: true })) return;
        const ifStep = findStepDeep(inp.dataset.ifId, null, true);
        if (!ifStep) return;
        const bi = Number(inp.dataset.ifCond);
        const branches = ifStep.inputs?.branches;
        if (branches && branches[bi]) {
          branches[bi].condition = inp.value.trim();
          // 兼容旧字段
          if (bi === 0) ifStep.inputs.condition = branches[bi].condition;
        }
        syncAstToCode();
        renderVisual();
      };
    });
    dom.stepList.querySelectorAll("[data-if-haselse]").forEach((cb) => {
      cb.onchange = () => {
        if (!beginAstMutation({ allowDebug: true })) return;
        const ifStep = findStepDeep(cb.dataset.ifHaselse, null, true);
        if (!ifStep) return;
        ifStep.inputs.hasElse = cb.checked;
        if (cb.checked && !Array.isArray(ifStep.inputs.elseSteps)) ifStep.inputs.elseSteps = [];
        syncAstToCode();
        renderVisual();
      };
    });
    dom.stepList.querySelectorAll("[data-if-fx]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const ifStep = findStepDeep(btn.dataset.ifFx, null, true);
        if (!ifStep || !global.CondBuilder) return;
        const branches = ifStep.inputs?.branches || [];
        CondBuilder.open({
          title: "IF 条件",
          expr: (branches[0] && branches[0].condition) || ifStep.inputs?.condition || "",
          vars: currentVarMap(),
          onApply: (expr) => {
            if (!beginAstMutation({ allowDebug: true })) return;
            const fresh = findStepDeep(btn.dataset.ifFx, null, true);
            if (!fresh) return;
            if (!Array.isArray(fresh.inputs.branches) || !fresh.inputs.branches.length) {
              fresh.inputs.branches = [{ id: "br1", condition: "", steps: fresh.inputs.thenSteps || [] }];
            }
            fresh.inputs.branches[0].condition = expr;
            fresh.inputs.condition = expr;
            syncAstToCode();
            renderVisual();
            toast("已应用 IF 条件", "ok");
          },
        });
      };
    });
    dom.stepList.querySelectorAll("[data-if-addelseif]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        if (!beginAstMutation({ allowDebug: true })) return;
        const ifStep = findStepDeep(btn.dataset.ifAddelseif, null, true);
        if (!ifStep) return;
        if (!Array.isArray(ifStep.inputs.branches) || !ifStep.inputs.branches.length) {
          ifStep.inputs.branches = [{ id: "br1", condition: ifStep.inputs.condition || "", steps: ifStep.inputs.thenSteps || [] }];
        }
        ifStep.inputs.branches.push({ id: "br" + Date.now().toString(36), condition: "", steps: [] });
        syncAstToCode();
        renderVisual();
      };
    });
    dom.stepList.querySelectorAll("[data-if-delbranch]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        if (!beginAstMutation({ allowDebug: true })) return;
        const ifStep = findStepDeep(btn.dataset.ifId, null, true);
        if (!ifStep) return;
        const bi = Number(btn.dataset.ifDelbranch);
        if (ifStep.inputs?.branches?.[bi]) {
          ifStep.inputs.branches.splice(bi, 1);
          syncAstToCode();
          renderVisual();
        }
      };
    });
    // IF 容器自身删除（✕ 在 head 上，不在 step-item 内）
    dom.stepList.querySelectorAll(".ifb-head [data-act='del']").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        // 容器删除确认（1.12.145）
        showConfirm("确认删除容器及其内所有步骤？", function(ok) {
          if (!ok) return;
          if (!beginAstMutation({ allowDebug: true })) return;
          const box = btn.closest(".ifb-box");
          const ifId = box && box.dataset.id;
          if (ifId) removeStepDeep(ifId, null, true);
          state.editor.selectedStepId = null;
          syncAstToCode();
          renderVisual();
          renderPropPanel();
        });
      };
    });





















    // 容器 head 启用/禁用（1.12.163）
    dom.stepList.querySelectorAll(".ifb-head [data-act='toggle']").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        if (!beginAstMutation({ allowDebug: true })) return;
        const box = btn.closest(".ifb-box");
        const ifId = box && box.dataset.id;
        const cur = ifId ? findStepDeep(ifId, null, true) : null;
        if (cur) {
          cur.enabled = cur.enabled === false;
          syncAstToCode();
          renderVisual();
          renderPropPanel();
        }
      };
    });
    // 容器 head 复制（1.12.163）
    dom.stepList.querySelectorAll(".ifb-head [data-act='dup']").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        if (!beginAstMutation({ allowDebug: true })) return;
        const box = btn.closest(".ifb-box");
        const ifId = box && box.dataset.id;
        const cur = ifId ? findStepDeep(ifId, null, true) : null;
        if (cur) {
          const copy = JSON.parse(JSON.stringify(cur));
          regenStepIdsDeep(copy);
          const topIdx = state.editor.steps.findIndex((s) => s.id === ifId);
          if (topIdx >= 0) state.editor.steps.splice(topIdx + 1, 0, copy);
          syncAstToCode();
          renderVisual();
          renderPropPanel();
          toast("已复制容器", "ok");
        }
      };
    });
    // 容器 head 从此步运行（1.12.163）
    dom.stepList.querySelectorAll(".ifb-head [data-act='runfrom']").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        if (RpaDebug.isRunning()) { toast("调试进行中", "warn"); return; }
        const box = btn.closest(".ifb-box");
        const ifId = box && box.dataset.id;
        const topIdx = ifId ? state.editor.steps.findIndex((s) => s.id === ifId) : -1;
        if (topIdx >= 0) {
          const sub = state.editor.steps.slice(topIdx);
          switchRightTab("log");
          RpaDebug.runSteps(sub, { name: state.editor.activityName + "（从容器）" });
          updateDebugBar();
        }
      };
    });

    // 当前调试行滚动到可视区
    const cur = dom.stepList.querySelector(".dbg-current");
    if (cur) {
      cur.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }

    dom.stepList.querySelectorAll("[data-act]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const itemEl = btn.closest(".step-item");
        if (!itemEl) return; // 容器 head 上的按钮由各自处理器处理
        const ifBox = btn.closest(".ifb-box");
        const id = itemEl.dataset.id;
        const act = btn.dataset.act;

        // 嵌套步骤（IF 分支内）：在分支数组里找
        if (ifBox && itemEl.classList.contains("step-nested")) {
          const ifId = ifBox.dataset.id;
          const ifStep = findStepDeep(ifId, null, true);
          if (!ifStep) return;
          const holder = findIfStepHolder(ifStep, id);
          if (!holder) return;
          const idx = holder.list.findIndex((s) => s.id === id);
          if (idx < 0) return;
          if (!beginAstMutation()) return;
          if (act === "del") {
            // 容器删除确认（1.12.145）
            const isCtn = /^(flow\.(if|loop|retry|try)|excel\.eachRow|db\.eachRow)$/.test(holder.list[idx].commandId || "");
            if (isCtn && !confirm("确认删除容器及其内所有步骤？")) return;
            holder.list.splice(idx, 1);
            if (state.editor.selectedStepId === id) state.editor.selectedStepId = null;
          } else if (act === "dup") {
            const copy = JSON.parse(JSON.stringify(holder.list[idx]));
            regenStepIdsDeep(copy);
            holder.list.splice(idx + 1, 0, copy);
          } else if (act === "toggle") {
            // 与顶层一致：enabled===false → true，其余（含默认 undefined）→ false
            holder.list[idx].enabled = holder.list[idx].enabled === false;
          }
          syncAstToCode();
          renderVisual();
          renderPropPanel();
          return;
        }

        const idx = state.editor.steps.findIndex((s) => s.id === id);
        if (idx < 0) return;
        if (act === "runfrom") {
          // 从此步运行（1.12.123）：传子集给 runSteps
          if (RpaDebug.isRunning()) { toast("调试进行中", "warn"); return; }
          const sub = state.editor.steps.slice(idx);
          switchRightTab("log");
          RpaDebug.runSteps(sub, { name: state.editor.activityName + "（从第 " + (idx + 1) + " 步）" });
          updateDebugBar();
          return;
        }
        if (act === "del") {
          // 容器删除确认（1.12.145）
          const isCtn = /^(flow\.(if|loop|retry|try)|excel\.eachRow|db\.eachRow)$/.test(state.editor.steps[idx].commandId || "");
          if (isCtn && !confirm("确认删除容器及其内所有步骤？")) return;
          if (!beginAstMutation()) return;
          state.editor.steps.splice(idx, 1);
          if (state.editor.selectedStepId === id) state.editor.selectedStepId = null;
        } else if (act === "dup") {
          if (!beginAstMutation()) return;
          const copy = JSON.parse(JSON.stringify(state.editor.steps[idx]));
          regenStepIdsDeep(copy);
          state.editor.steps.splice(idx + 1, 0, copy);
        } else if (act === "toggle") {
          if (!beginAstMutation()) return;
          // 与容器内一致：enabled===false → true，其余（含默认 undefined）→ false
          state.editor.steps[idx].enabled = state.editor.steps[idx].enabled === false;
        }
        syncAstToCode();
        renderVisual();
        renderPropPanel();
      });
    });

    // 批量操作（1.12.130）：启用/禁用/复制/删除
    dom.stepList.querySelectorAll("[data-batch]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const act = btn.dataset.batch;
        const ms = state.editor.multiSel;
        if (!ms || ms.size < 2) return;
        const ids = [...ms];
        if (act === "enable") {
          if (!beginAstMutation()) return;
          state.editor.steps.forEach((s) => { if (ms.has(s.id)) s.enabled = true; });
          syncAstToCode(); renderVisual(); renderPropPanel();
          toast(`已启用 ${ids.length} 个步骤`, "ok");
        } else if (act === "disable") {
          if (!beginAstMutation()) return;
          state.editor.steps.forEach((s) => { if (ms.has(s.id)) s.enabled = false; });
          syncAstToCode(); renderVisual(); renderPropPanel();
          toast(`已禁用 ${ids.length} 个步骤`, "ok");
        } else if (act === "copy") {
          if (!beginAstMutation()) return;
          const copies = [];
          ids.forEach((id) => {
            const idx = state.editor.steps.findIndex((s) => s.id === id);
            if (idx < 0) return;
            const copy = JSON.parse(JSON.stringify(state.editor.steps[idx]));
            regenStepIdsDeep(copy);
            copies.push(copy);
          });
          state.editor.steps.push(...copies);
          syncAstToCode(); renderVisual(); renderPropPanel();
          toast(`已复制 ${copies.length} 个步骤到末尾`, "ok");
        } else if (act === "delete") {
          if (!confirm(`确认删除 ${ids.length} 个步骤？`)) return;
          if (!beginAstMutation()) return;
          state.editor.steps = state.editor.steps.filter((s) => !ms.has(s.id));
          state.editor.selectedStepId = null;
          ms.clear();
          syncAstToCode(); renderVisual(); renderPropPanel();
          toast(`已删除 ${ids.length} 个步骤`, "ok");
        }
        updateRunSelectedBtn();
      });
    });
  }

  function stepHtml(s, cmd, cat, num, selected, nested) {
    const hasBp = global.RpaDebug && RpaDebug.hasStepBp(s.id);
    const cursor = global.RpaDebug && RpaDebug.cursor;
    const isCurrent = cursor && cursor.kind === "steps" && cursor.id === s.id;
    const inMulti = state.editor.multiSel && state.editor.multiSel.has(s.id);
    return `
      <div class="step-item ${selected ? "selected" : ""} ${inMulti ? "multi-sel" : ""} ${s.enabled === false ? "disabled" : ""} ${hasBp ? "bp" : ""} ${isCurrent ? "dbg-current" : ""} ${nested ? "step-nested" : ""}"
           data-id="${s.id}" tabindex="0" draggable="true">
        <div class="bp-dot" data-bp="${s.id}" title="断点 (点击切换)"></div>
        <div class="step-num">${num}</div>
        <div class="step-icon ${cat?.cls || ""}" style="background:var(--bg);border:1px solid var(--border)">${cmd?.icon || "?"}</div>
        <div class="step-main">
          <div class="step-name">${escapeHtml(cmd?.name || s.commandId)}${cmd?.engine === "app" ? `<span class="engine-badge" title="应用引擎（COM）">WPS/COM</span>` : s.commandId && s.commandId.startsWith("db.") ? `<span class="engine-badge db" title="数据库命令">DB</span>` : ""}</div>
          <div class="step-sum">${escapeHtml(summarizeStep(s))}</div>
        </div>
        <div class="step-actions">
          <button data-act="runfrom" title="从此步运行">▶</button>
          <button data-act="toggle" title="启用/禁用">${s.enabled === false ? "○" : "●"}</button>
          <button data-act="dup" title="复制">⧉</button>
          <button data-act="del" title="删除">✕</button>
        </div>
      </div>
    `;
  }

  /** 在 IF/循环 分支树里找嵌套步骤所在数组（含嵌套容器） */
  function findIfStepHolder(ifStep, stepId) {
    const branches = Array.isArray(ifStep.inputs?.branches) ? ifStep.inputs.branches : [];
    for (const br of branches) {
      const list = br.steps || [];
      if (list.some((s) => s.id === stepId)) return { list, slot: br.id };
      for (const s of list) {
        const h = findIfStepHolder(s, stepId);
        if (h) return h;
      }
    }
    const els = ifStep.inputs?.elseSteps || [];
    if (els.some((s) => s.id === stepId)) return { list: els, slot: "else" };
    for (const s of els) {
      const h = findIfStepHolder(s, stepId);
      if (h) return h;
    }
    // 循环体
    const body = ifStep.inputs?.bodySteps || [];
    if (body.some((s) => s.id === stepId)) return { list: body, slot: "body" };
    for (const s of body) {
      const h = findIfStepHolder(s, stepId);
      if (h) return h;
    }
    return null;
  }

  /** 取容器分支的步骤数组（slot: b0/b1… / else / body）；ifStep 可为 IF / 循环 / 逐行 */
  function ifSlotList(ifStep, slot) {
    // 循环/逐行/容错重试/异常捕获容器：body
    if ((ifStep.commandId === "flow.loopCount" || ifStep.commandId === "flow.loopWhile" || ifStep.commandId === "flow.loopEach" || ifStep.commandId === "excel.eachRow" || ifStep.commandId === "db.eachRow" || ifStep.commandId === "flow.retry" || ifStep.commandId === "flow.try") && slot === "body") {
      if (!Array.isArray(ifStep.inputs.bodySteps)) ifStep.inputs.bodySteps = [];
      return ifStep.inputs.bodySteps;
    }
    if (slot === "else") {
      // flow.try 的 else 槽 = 异常捕获体（存 elseSteps，深遍历助手通用）
      if (!Array.isArray(ifStep.inputs.elseSteps)) ifStep.inputs.elseSteps = [];
      return ifStep.inputs.elseSteps;
    }
    const bi = Number(String(slot).replace(/^b/, ""));
    if (!Array.isArray(ifStep.inputs.branches) || !ifStep.inputs.branches.length) {
      ifStep.inputs.branches = [{ id: "br1", condition: ifStep.inputs.condition || "", steps: ifStep.inputs.thenSteps || [] }];
    }
    const br = ifStep.inputs.branches[bi] || ifStep.inputs.branches[0];
    if (!Array.isArray(br.steps)) br.steps = [];
    return br.steps;
  }

  /** 拖指令进容器分支（IF 的 b0/else 或 循环的 body） */
  function insertCommandIntoIf(ifId, slot, cmdId, idx) {
    const cmd = findCommand(cmdId);
    if (!cmd) return;
    if (!beginAstMutation({ allowDebug: true })) return;
    const ifStep = findStepDeep(ifId, null, true);
    if (!ifStep || (ifStep.commandId !== "flow.if" && ifStep.commandId !== "flow.loopCount" && ifStep.commandId !== "flow.loopWhile" && ifStep.commandId !== "flow.loopEach" && ifStep.commandId !== "excel.eachRow" && ifStep.commandId !== "db.eachRow" && ifStep.commandId !== "flow.retry" && ifStep.commandId !== "flow.try")) return;
    const list = ifSlotList(ifStep, slot);
    const step = {
      id: "s_" + Math.random().toString(36).slice(2, 8),
      commandId: cmdId,
      enabled: true,
      inputs: buildStepInputs(cmd),
    };
    const at = idx == null ? list.length : Math.max(0, Math.min(idx, list.length));
    list.splice(at, 0, step);
    syncAstToCode();
    renderVisual();
    renderPropPanel();
    switchRightTab("props"); // 自动切到属性 tab（1.12.152）
    const zoneName = ifStep.commandId === "flow.if" ? "IF 分支" : ifStep.commandId === "flow.retry" ? (slot === "else" ? "失败兜底" : "重试执行体") : ifStep.commandId === "flow.try" ? (slot === "else" ? "异常捕获体" : "执行体") : "循环体";
    toast(`已加入${zoneName}：${cmd.name}`, "ok");
  }

  /** 拖已有步骤进容器分支 */
  function moveStepIntoIf(ifId, slot, stepId, idx) {
    if (stepId === ifId) return;
    if (!beginAstMutation({ allowDebug: true })) return;
    const ifStep = findStepDeep(ifId, null, true);
    if (!ifStep) return;
    // 从任意位置移除（顶层或嵌套容器）
    let moved = null;
    const topIdx = state.editor.steps.findIndex((s) => s.id === stepId);
    if (topIdx >= 0) {
      moved = state.editor.steps.splice(topIdx, 1)[0];
    } else {
      for (const s of state.editor.steps) {
        const h = findIfStepHolder(s, stepId);
        if (h) {
          const i2 = h.list.findIndex((x) => x.id === stepId);
          moved = h.list.splice(i2, 1)[0];
          break;
        }
      }
    }
    if (!moved) return;
    const list = ifSlotList(ifStep, slot);
    const at = idx == null ? list.length : Math.max(0, Math.min(idx, list.length));
    list.splice(at, 0, moved);
    syncAstToCode();
    renderVisual();
    toast("已移动到容器内", "ok");
  }

  /**
   * 循环容器（第二层步骤列表内）
   * 循环体内可嵌套 IF / 循环 / RPA 指令，使用方式与 IF 容器一致
   */
  function loopBoxHtml(s, num) {
    const body = Array.isArray(s.inputs?.bodySteps) ? s.inputs.bodySteps : [];
    const cmdId = s.commandId;
    const isEach = cmdId === "excel.eachRow";
    const isDbEach = cmdId === "db.eachRow";
    const nestedHtml = (list) =>
      (list || [])
        .map((ns, k) => {
          const nnum = num + "." + (k + 1);
          if (ns.commandId === "flow.if") return ifBoxHtml(ns, nnum);
          if (ns.commandId === "flow.loopCount" || ns.commandId === "flow.loopWhile" || ns.commandId === "flow.loopEach" || ns.commandId === "excel.eachRow" || ns.commandId === "db.eachRow") return loopBoxHtml(ns, nnum);
          if (ns.commandId === "flow.retry") return retryBoxHtml(ns, nnum);
          if (ns.commandId === "flow.try") return tryBoxHtml(ns, nnum);
          const ncmd = findCommand(ns.commandId);
          const ncat = COMMAND_CATEGORIES.find((c) => c.id === ncmd?.category);
          return stepHtml(ns, ncmd, ncat, nnum, state.editor.selectedStepId === ns.id, true);
        })
        .join("");
    const title = isEach
      ? `逐行循环 · ${escapeHtml(s.inputs?.sheet || "Sheet1")}`
      : isDbEach
        ? `逐行查询 · ${escapeHtml(s.inputs?.conn || "conn")}`
        : cmdId === "flow.loopCount"
          ? `计次循环 · ${escapeHtml(String(s.inputs?.count || 5))}次`
          : cmdId === "flow.loopWhile"
            ? `条件循环 · while`
            : `遍历循环`;
    const sum = isEach
      ? `${escapeHtml(s.inputs?.wb || "当前簿")}/${escapeHtml(s.inputs?.sheet || "Sheet1")} → ${escapeHtml(s.inputs?.rowVar || "row")}`
      : isDbEach
        ? `${escapeHtml(String(s.inputs?.sql || "SELECT …").slice(0, 40))} → ${escapeHtml(s.inputs?.rowVar || "row")}`
        : cmdId === "flow.loopCount"
          ? `${escapeHtml(String(s.inputs?.count || 5))} 次 · 计数变量 ${escapeHtml(s.inputs?.varName || "i")}`
          : cmdId === "flow.loopWhile"
            ? `条件: ${escapeHtml(String(s.inputs?.condition || "true").slice(0, 40))} · 上限 ${escapeHtml(String(s.inputs?.maxIterations || 1000))}`
            : `${escapeHtml(s.inputs?.collection || "未设置列表")} → ${escapeHtml(s.inputs?.varName || "item")}`;
    const icon = isEach || isDbEach ? "🔁" : "⟲";
    return `
      <div class="ifb-box loopb-box ${state.editor.selectedStepId === s.id ? "selected" : ""}" data-id="${s.id}">
        <div class="ifb-head">
          <div class="bp-dot" data-bp="${s.id}" title="断点"></div>
          <div class="step-num">${num}</div>
          <div class="step-icon" style="background:var(--bg);border:1px solid var(--border)">${icon}</div>
          <div class="step-main">
            <div class="step-name">${title}</div>
            <div class="step-sum">${sum}</div>
          </div>
          <div class="step-actions">
            <button data-act="runfrom" title="从此步运行">▶</button>
            <button data-act="toggle" title="启用/禁用">${s.enabled === false ? "○" : "●"}</button>
            <button data-act="dup" title="复制">⧉</button>
            <button data-act="del" title="删除">✕</button>
          </div>
        </div>
        <div class="ifb-branch">
          <div class="ifb-label"><span class="ifb-kw">循环体</span>
            <span class="ifb-eval">${body.length} 步</span>
          </div>
          <div class="ifb-drop" data-if-drop="body" data-if-id="${s.id}" title="拖入自动化指令 / IF / 循环">
            ${body.length ? nestedHtml(body) : `<div class="ifb-empty">拖入自动化指令 / IF / 循环到此</div>`}
          </div>
        </div>
      </div>
    `;
  }

  /**
   * 容错重试容器（Layer2）：执行体出错整段重试 + 失败兜底体
   * 与 IF/循环同构：可嵌套、可断点、属性面板可编辑
   */
  function retryBoxHtml(s, num) {
    const body = Array.isArray(s.inputs?.bodySteps) ? s.inputs.bodySteps : [];
    const elseSteps = Array.isArray(s.inputs?.elseSteps) ? s.inputs.elseSteps : [];
    const onFail = s.inputs?.onFail || "continue";
    const nestedHtml = (list) =>
      (list || [])
        .map((ns, k) => {
          const nnum = num + "." + (k + 1);
          if (ns.commandId === "flow.if") return ifBoxHtml(ns, nnum);
          if (ns.commandId === "flow.loopCount" || ns.commandId === "flow.loopWhile" || ns.commandId === "flow.loopEach" || ns.commandId === "excel.eachRow" || ns.commandId === "db.eachRow") return loopBoxHtml(ns, nnum);
          if (ns.commandId === "flow.retry") return retryBoxHtml(ns, nnum);
          if (ns.commandId === "flow.try") return tryBoxHtml(ns, nnum);
          const ncmd = findCommand(ns.commandId);
          const ncat = COMMAND_CATEGORIES.find((c) => c.id === ncmd?.category);
          return stepHtml(ns, ncmd, ncat, nnum, state.editor.selectedStepId === ns.id, true);
        })
        .join("");
    const sum = `间隔 ${s.inputs?.interval ?? 1000}ms${s.inputs?.backoff === "increase" ? " · 递增" : ""} · 用尽后${onFail === "stop" ? "终止流程" : onFail === "fallback" ? "走兜底" : "继续流程"}`;
    return `
      <div class="ifb-box loopb-box retry-box ${state.editor.selectedStepId === s.id ? "selected" : ""}" data-id="${s.id}">
        <div class="ifb-head">
          <div class="bp-dot" data-bp="${s.id}" title="断点"></div>
          <div class="step-num">${num}</div>
          <div class="step-icon" style="background:var(--bg);border:1px solid var(--border)">↻</div>
          <div class="step-main">
            <div class="step-name">容错重试 · ${s.inputs?.maxAttempts ?? 3} 次</div>
            <div class="step-sum">${sum}</div>
          </div>
          <div class="step-actions">
            <button data-act="runfrom" title="从此步运行">▶</button>
            <button data-act="toggle" title="启用/禁用">${s.enabled === false ? "○" : "●"}</button>
            <button data-act="dup" title="复制">⧉</button>
            <button data-act="del" title="删除">✕</button>
          </div>
        </div>
        <div class="ifb-branch">
          <div class="ifb-label"><span class="ifb-kw">执行体</span>
            <span class="ifb-eval">${body.length} 步 · 出错整段重来</span>
          </div>
          <div class="ifb-drop" data-if-drop="body" data-if-id="${s.id}" title="拖入要容错的自动化指令">
            ${body.length ? nestedHtml(body) : `<div class="ifb-empty">拖入自动化指令 / IF / 循环到此</div>`}
          </div>
        </div>
        <div class="ifb-branch">
          <div class="ifb-label"><span class="ifb-kw">失败兜底</span>
            <span class="ifb-eval">${elseSteps.length} 步 · 重试用尽才走</span>
          </div>
          <div class="ifb-drop" data-if-drop="else" data-if-id="${s.id}" title="拖入重试用尽后的兜底指令">
            ${elseSteps.length ? nestedHtml(elseSteps) : `<div class="ifb-empty">拖入兜底指令（可选）</div>`}
          </div>
        </div>
      </div>
    `;
  }

  /**
   * 异常捕获容器（Layer2）：执行体 + 异常捕获体
   * 执行体出错 → 捕获体运行（错误写入 errorVar），流程继续
   */
  function tryBoxHtml(s, num) {
    const body = Array.isArray(s.inputs?.bodySteps) ? s.inputs.bodySteps : [];
    const catchSteps = Array.isArray(s.inputs?.catchSteps)
      ? s.inputs.catchSteps
      : (Array.isArray(s.inputs?.elseSteps) ? s.inputs.elseSteps : []);
    const nestedHtml = (list) =>
      (list || [])
        .map((ns, k) => {
          const nnum = num + "." + (k + 1);
          if (ns.commandId === "flow.if") return ifBoxHtml(ns, nnum);
          if (ns.commandId === "flow.loopCount" || ns.commandId === "flow.loopWhile" || ns.commandId === "flow.loopEach" || ns.commandId === "excel.eachRow" || ns.commandId === "db.eachRow") return loopBoxHtml(ns, nnum);
          if (ns.commandId === "flow.retry") return retryBoxHtml(ns, nnum);
          if (ns.commandId === "flow.try") return tryBoxHtml(ns, nnum);
          const ncmd = findCommand(ns.commandId);
          const ncat = COMMAND_CATEGORIES.find((c) => c.id === ncmd?.category);
          return stepHtml(ns, ncmd, ncat, nnum, state.editor.selectedStepId === ns.id, true);
        })
        .join("");
    return `
      <div class="ifb-box loopb-box try-box ${state.editor.selectedStepId === s.id ? "selected" : ""}" data-id="${s.id}">
        <div class="ifb-head">
          <div class="bp-dot" data-bp="${s.id}" title="断点"></div>
          <div class="step-num">${num}</div>
          <div class="step-icon" style="background:var(--bg);border:1px solid var(--border)">🛡</div>
          <div class="step-main">
            <div class="step-name">异常捕获 · ${escapeHtml(s.inputs?.errorVar || "err")}</div>
            <div class="step-sum">执行体 ${body.length} 步 · 捕获体 ${catchSteps.length} 步 · 出错不中断流程</div>
          </div>
          <div class="step-actions">
            <button data-act="runfrom" title="从此步运行">▶</button>
            <button data-act="toggle" title="启用/禁用">${s.enabled === false ? "○" : "●"}</button>
            <button data-act="dup" title="复制">⧉</button>
            <button data-act="del" title="删除">✕</button>
          </div>
        </div>
        <div class="ifb-branch">
          <div class="ifb-label"><span class="ifb-kw">执行体</span>
            <span class="ifb-eval">${body.length} 步 · 出错转捕获体</span>
          </div>
          <div class="ifb-drop" data-if-drop="body" data-if-id="${s.id}" title="拖入受保护的自动化指令">
            ${body.length ? nestedHtml(body) : `<div class="ifb-empty">拖入自动化指令 / IF / 循环到此</div>`}
          </div>
        </div>
        <div class="ifb-branch">
          <div class="ifb-label"><span class="ifb-kw">异常捕获</span>
            <span class="ifb-eval">${catchSteps.length} 步 · 错误写入 ${escapeHtml(s.inputs?.errorVar || "err")}</span>
          </div>
          <div class="ifb-drop" data-if-drop="else" data-if-id="${s.id}" title="拖入出错后的处理指令">
            ${catchSteps.length ? nestedHtml(catchSteps) : `<div class="ifb-empty">拖入出错处理指令（可选）</div>`}
          </div>
        </div>
      </div>
    `;
  }

  /**
   * I1+I2 重构 · IF 容器（第二层步骤列表内）
   * 默认 if 条件 {} else {}；THEN/ELSE 两栏可拖入自动化指令
   */
  function ifBoxHtml(s, num) {
    // 兼容旧单条件 → 视为单分支
    let branches = Array.isArray(s.inputs?.branches) && s.inputs.branches.length
      ? s.inputs.branches
      : [{ id: "br1", condition: s.inputs?.condition || "", steps: s.inputs?.thenSteps || [] }];
    const hasElse = s.inputs?.hasElse === true;
    const elseSteps = Array.isArray(s.inputs?.elseSteps) ? s.inputs.elseSteps : [];
    const CE = global.CondEngine;
    const vars = currentVarMap();
    const evalBadge = (cond) => {
      const c = String(cond || "").trim();
      if (!c) return `<span class="ifb-eval">未设条件</span>`;
      if (!CE) return "";
      const r = CE.evaluate(c, vars);
      return r.ok
        ? `<span class="ifb-eval ${r.result ? "ok" : ""}">${r.result ? "✓ 真" : "✗ 假"}</span>`
        : `<span class="ifb-eval warn">⚠ ${escapeHtml(r.error || "解析失败")}</span>`;
    };
    const bodyHtml = (steps, slot) => {
      const list = steps || [];
      return `
        <div class="ifb-drop" data-if-drop="${slot}" data-if-id="${s.id}" title="拖入自动化指令">
          ${list.length
            ? list.map((ns, k) => {
                const nnum = num + "." + (k + 1);
                // 嵌套 IF / 循环 / 逐行：仍是容器（使用方式不变）
                if (ns.commandId === "flow.if") {
                  return ifBoxHtml(ns, nnum);
                }
                if (ns.commandId === "flow.loopCount" || ns.commandId === "flow.loopWhile" || ns.commandId === "flow.loopEach" || ns.commandId === "excel.eachRow" || ns.commandId === "db.eachRow") {
                  return loopBoxHtml(ns, nnum);
                }
                if (ns.commandId === "flow.retry") {
                  return retryBoxHtml(ns, nnum);
                }
                if (ns.commandId === "flow.try") {
                  return tryBoxHtml(ns, nnum);
                }
                const ncmd = findCommand(ns.commandId);
                const ncat = COMMAND_CATEGORIES.find((c) => c.id === ncmd?.category);
                return stepHtml(ns, ncmd, ncat, nnum, state.editor.selectedStepId === ns.id, true);
              }).join("")
            : `<div class="ifb-empty">拖入自动化指令到此</div>`}
        </div>`;
    };
    return `
      <div class="ifb-box ${state.editor.selectedStepId === s.id ? "selected" : ""}" data-id="${s.id}">
        <div class="ifb-head">
          <div class="bp-dot" data-bp="${s.id}" title="断点"></div>
          <div class="step-num">${num}</div>
          <div class="step-icon" style="background:var(--bg);border:1px solid var(--border)">◆</div>
          <div class="step-main">
            <div class="step-name">IF 条件判断</div>
            <div class="step-sum">${escapeHtml((branches[0] && branches[0].condition) || "未设置条件")}</div>
          </div>
          <div class="step-actions">
            <button data-act="runfrom" title="从此步运行">▶</button>
            <button data-act="toggle" title="启用/禁用">${s.enabled === false ? "○" : "●"}</button>
            <button data-act="dup" title="复制">⧉</button>
            <button data-if-fx="${s.id}" title="条件构建器">⚙</button>
            <button data-if-addelseif="${s.id}" title="添加 ELSE IF">+ELSE IF</button>
            <button data-act="del" title="删除">✕</button>
          </div>
        </div>
        ${branches.map((br, bi) => `
          <div class="ifb-branch">
            <div class="ifb-label">
              <span class="ifb-kw">${bi === 0 ? "IF" : "ELSE IF"}</span>
              <input class="ifb-cond" data-if-cond="${bi}" data-if-id="${s.id}" value="${escapeHtml(br.condition || "")}" placeholder="条件，如 \price>100" />
              ${evalBadge(br.condition)}
              ${bi > 0 ? `<button class="ifb-mini" data-if-delbranch="${bi}" data-if-id="${s.id}" title="删除分支">✕</button>` : ""}
            </div>
            ${bodyHtml(br.steps, "b" + bi)}
          </div>
        `).join("")}
        <div class="ifb-else-toggle">
          <label class="ifb-check">
            <input type="checkbox" data-if-haselse="${s.id}" ${hasElse ? "checked" : ""} />
            ELSE（以上条件都不满足时）
          </label>
          ${evalBadge(branches.map((b) => b.condition).filter(Boolean).join(" || "))}
        </div>
        ${hasElse ? `
          <div class="ifb-branch ifb-else">
            <div class="ifb-label"><span class="ifb-kw">ELSE</span></div>
            ${bodyHtml(elseSteps, "else")}
          </div>
        ` : ""}
      </div>
    `;
  }

  /** 指令 → 元素类型提示 */
  function pickKindOf(commandId) {
    const id = String(commandId || "");
    if (/input|type|upload|check|select/i.test(id)) return "input";
    if (/click|dblclick|rightClick/i.test(id)) return "button";
    if (/getText|getAttribute|exists|count/i.test(id)) return "text";
    if (/screenshot|region/i.test(id)) return "region";
    return "generic";
  }

  /** 编辑器预览 HTML（贴近真实页面，便于对照） */
  function previewHtmlForElement(el) {
    const e = el && el.__type === "element" ? el : null;
    const tag = (e && e.tag) || "div";
    const id = (e && e.id) || "";
    const cls = (e && e.attrs && e.attrs.class) || "";
    const text = (e && (e.text || e.name)) || tag;
    const isInput = /input|textarea|select/i.test(tag);
    const strategy = e?.strategy || "";
    const value = e?.value || e?.css || e?.xpath || e?.id || "";
    return `
      <div class="demo-page" style="font-family:system-ui,sans-serif">
        <div class="demo-bar">元素预览 · ${escapeHtml(text).slice(0, 30)}</div>
        <div style="max-width:520px;margin:0 auto;padding:24px">
          <div style="margin-bottom:16px">
            <div style="font-size:11px;color:var(--text-muted,#8b949e);margin-bottom:4px">选择器</div>
            <div style="font-size:12px;font-family:monospace;background:var(--bg,#0f1419);border:1px solid var(--border,#30363d);border-radius:6px;padding:8px 10px;word-break:break-all;color:var(--text,#e6edf3)">${escapeHtml(strategy)}: ${escapeHtml(String(value).slice(0, 120))}</div>
          </div>
          <div style="margin-bottom:16px">
            <div style="font-size:11px;color:var(--text-muted,#8b949e);margin-bottom:4px">元素结构</div>
            <div style="border:1px solid var(--border,#30363d);border-radius:8px;padding:12px 14px;background:var(--bg,#0f1419)">
              ${isInput
                ? `<${tag} class="ee-target ${escapeHtml(cls)}" ${id ? `id="${escapeHtml(id)}"` : ""} style="width:100%;border:none;outline:none;font-size:15px;background:transparent;color:var(--text,#e6edf3)" value="${escapeHtml(text)}" readonly />`
                : `<${tag} class="ee-target ${escapeHtml(cls)}" ${id ? `id="${escapeHtml(id)}"` : ""} style="display:inline-block;padding:8px 16px;border-radius:6px;background:var(--bg-panel,#1c2128);color:var(--text,#e6edf3);font-size:15px">${escapeHtml(text)}</${tag}>`}
            </div>
          </div>
          <div style="font-size:11px;color:var(--text-muted,#8b949e)">蓝框高亮元素 · 可对照修改右侧属性</div>
        </div>
      </div>`;
  }

  // ── 流程持久化（F1+F2 文件化） ────────────────────
  const STORAGE_KEY = "flowcraft_current"; // 兼容旧数据（仅迁移用）
  const HIST_KEY = "flowcraft_history"; // 兼容旧数据（仅迁移用）
  const RECENT_KEY = "fc_recent";
  const DRAFT_KEY = "fc_draft";
  const PREF_KEY = "fc_prefs";
  let flowName = "未命名流程";

  /** 主界面显示与流程名称保持一致（活动块名/第二层标题随流程名） */
  function updateFlowInfoDisplay() {
    try {
      var nameEl = document.getElementById("flow-display-name");
      var pathEl = document.getElementById("flow-display-path");
      if (nameEl) nameEl.textContent = flowName || "未命名流程";
      if (pathEl) pathEl.textContent = flowFilePath || "未保存";
    try { document.title = "CYAgent流程编辑器 - " + (flowName || "未命名流程") + (flowFilePath ? " · " + flowFilePath : ""); } catch (e) {}
    } catch (e) {}
  }

  function syncActivityNameToFlow(name) {
    const n = String(name || "").trim();
    if (!n) return;
    for (const b of state.main.blocks) {
      if (b && b.type === "activity") {
        if (b.props) b.props.name = n;
        if (b.activity) b.activity.name = n;
      }
    }
    state.editor.activityName = n;
    if (dom.activityName) dom.activityName.textContent = n;
    renderMainCanvas();
  }
  let flowFilePath = null; // 绑定的 .cya.json 路径
  let autoSaveTimer = null;
  /** 是否已有保存位置（新建/已保存/已加载 = true；未保存 = false） */
  let flowHasSaveTarget = true;
  /** 脏标记：有未保存修改 */
  let flowDirty = false;

  function markDirty() {
    flowDirty = true;
    renderBreadcrumb();
  }

  function clearDirty() {
    flowDirty = false;
    renderBreadcrumb();
  }

  function getPrefs() {
    try {
      return JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function setPrefs(patch) {
    try {
      const p = { ...getPrefs(), ...patch };
      localStorage.setItem(PREF_KEY, JSON.stringify(p));
    } catch (_) {}
  }

  function getRecent() {
    try {
      return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    } catch {
      return [];
    }
  }

  function recentPush(item) {
    try {
      let list = getRecent().filter((x) => x.path !== item.path);
      list.unshift(item);
      if (list.length > 20) list.length = 20;
      localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function recentDel(path) {
    try {
      const list = getRecent().filter((x) => x.path !== path);
      localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function serializeProject() {
    const block = state.layer === "editor" ? findBlock(state.editor.activityId) : null;
    if (block && block.activity) {
      block.activity.steps = state.editor.steps;
      block.activity.name = state.editor.activityName;
    }
    return {
      version: "2.0",
      name: flowName,
      savedAt: new Date().toISOString(),
      globals: state.globals || {},
      main: {
        blocks: state.main.blocks,
        edges: state.main.edges,
      },
    };
  }

  function loadProject(data) {
    if (!data || !data.main) return;
    state.main.blocks = data.main.blocks || [];
    state.main.edges = data.main.edges || [];
    state.main.selectedId = null;
    // 变量初始化（1.12.247）：全局变量生命周期 = 流程文件，从文件加载或清除
    state.globals = data.globals || {};
    // 空名兜底（1.12.240）：活动块/函数块无名时自动命名，不覆盖已有名
    const nameCounters = {};
    for (const b of state.main.blocks) {
      if (b && (b.type === "activity" || b.type === "fnblock")) {
        const base = (b.type === "activity") ? "业务处理" : "函数块";
        if (!b.props) b.props = {};
        if (!b.props.name) {
          nameCounters[base] = (nameCounters[base] || 0) + 1;
          b.props.name = base + " " + nameCounters[base];
        }
        if (b.activity && !b.activity.name) b.activity.name = b.props.name;
      }
    }
    // 关键：恢复后推进 id 计数器 + 修复重复 id（findBlock 命中错块 → 回填/属性面板全错）
    const seenId = new Set();
    for (const b of state.main.blocks) {
      if (!b.id || seenId.has(b.id)) {
        b.id = uid("b");
      }
      seenId.add(b.id);
    }
    let maxId = 0;
    for (const b of state.main.blocks) {
      const m = /^b_(\d+)$/.exec(String(b.id || ""));
      if (m) maxId = Math.max(maxId, Number(m[1]));
    }
    state.main.nextId = Math.max(state.main.nextId || 1, maxId + 1);
    let maxStep = 0;
    const scanSteps = (steps) => {
      for (const s of steps || []) {
        const m = /^s_(\d+)$/.exec(String(s.id || ""));
        if (m) maxStep = Math.max(maxStep, Number(m[1]));
        // 嵌套：IF 分支 / 业务处理体
        if (s.inputs?.branches) {
          for (const br of s.inputs.branches) scanSteps(br.steps);
        }
        scanSteps(s.inputs?.elseSteps);
      }
    };
    for (const b of state.main.blocks) {
      scanSteps(b.activity?.steps);
      scanSteps(b.ifBody?.then?.steps);
      scanSteps(b.ifBody?.else?.steps);
    }
    state.editor.nextStepId = Math.max(1, maxStep + 1);
    state.layer = "main";
    dom.layerEditor.classList.add("hidden");
    dom.layerMain.classList.remove("hidden");
    updateTopbarForLayer();
    flowName = data.name || "未命名流程";
    flowHasSaveTarget = true; // 已保存/已加载 → 之后保存不再询问
    // 块名独立，不同步流程名
    clearDirty();
    renderBreadcrumb();
    renderMainCanvas();
    renderMainProps();
    renderMainVars();
    renderFlowVars();
  }

  /** 写草稿（自动保存用，不碰文件） */
  function saveDraft() {
    try {
      const data = serializeProject();
      data.__draft = true;
      data.filePath = flowFilePath;
      localStorage.setItem(DRAFT_KEY, JSON.stringify(data));
    } catch (_) {}
  }

  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch (_) {}
  }

  /**
   * 保存流程
   * - 已绑定文件 → 直接写文件
   * - 未绑定 → 另存为
   * - silent：自动保存场景只写草稿
   */
  async function saveCurrent(silent, opts = {}) {
    // 自动保存：只写草稿，不写文件
    if (silent && !opts.forceFile) {
      saveDraft();
      return true;
    }
    try {
      // 未绑定路径 → 直接进保存框定名（去掉中间裸 prompt）
      const data = serializeProject();
      if (flowFilePath && !opts.as) {
        const r = window.flowcraft && flowcraft.flowSave
          ? await flowcraft.flowSave({ path: flowFilePath, data })
          : { ok: false, error: "当前环境不支持文件保存" };
        if (!r || !r.ok) {
          // 文件可能被删/无权限 → 转另存为
          const asOk = await saveAsDialog(data);
          return asOk;
        }
        // 覆盖保存也要进「最近」列表（否则重新保存后列表不更新）
        recentPush({ path: flowFilePath, name: flowName, savedAt: new Date().toISOString(), blocks: (data.main && data.main.blocks || []).length });
        saveRecentToNative(flowName, flowFilePath);
        finishSave(data);
        return true;
      }
      return await saveAsDialog(data);
    } catch (e) {
      if (!silent) toast("保存失败: " + e.message, "err");
      return false;
    }
  }

  async function saveAsDialog(data, opts2) {
    const asCopy = !!(opts2 && opts2.copy);
    const r = window.flowcraft && flowcraft.flowSaveAs
      ? await flowcraft.flowSaveAs({ data, defaultName: flowName })
      : null;
    if (!r || !r.ok) {
      if (r && r.cancelled) return false;
      // 无桌面版：退回 localStorage
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        flowHasSaveTarget = true;
        clearDirty();
        toast("已保存（本地）· " + flowName, "ok");
        return true;
      } catch (e) {
        toast("保存失败: " + ((r && r.error) || e.message), "err");
        return false;
      }
    }
    if (asCopy) {
      // 副本：只写文件，不改绑当前流程
      toast("副本已保存 · " + (r.name || r.path), "ok");
      renderHistory();
      return true;
    }
    flowFilePath = r.path;
    if (r.name) flowName = r.name;
    // 不再同步块名 — 流程名与业务处理块名各自独立
    // 名称同步后重写文件（保证文件内块名与流程名一致）
    try {
      const data2 = serializeProject();
      if (window.flowcraft && flowcraft.flowSave) {
        await flowcraft.flowSave({ path: flowFilePath, data: data2 });
      }
      data = data2;
    } catch (_) {}
    setPrefs({ lastPath: flowFilePath });
    recentPush({ path: r.path, name: flowName, savedAt: new Date().toISOString(), blocks: (data.main && data.main.blocks || []).length });
    saveRecentToNative(flowName, r.path);
    finishSave(data);
    return true;
  }

  function finishSave(data) {
    flowHasSaveTarget = true;
    clearDirty();
    clearDraft();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); // 兼容副本
    } catch (_) {}
    toast("已保存 · " + flowName, "ok");
    setStatus("已保存 · " + flowName);
    renderHistory();
    renderBreadcrumb();
    updateFlowInfoDisplay();
  }

  /** 另存为新文件（默认改绑；可选保存副本不改绑） */
  async function saveAsNew() {
    const mode = await showChoice("另存为", "选择保存方式：\n· 另存为：保存并改绑当前流程到新文件\n· 保存副本：只写一份新文件，当前流程路径不变", [
      { label: "另存为", value: "as", primary: true },
      { label: "保存副本", value: "copy" },
      { label: "取消", value: "cancel" },
    ]);
    if (mode !== "as" && mode !== "copy") return;
    const data = serializeProject();
    return await saveAsDialog(data, { copy: mode === "copy" });
  }

  /** 保存为命名版本（快照，不改当前绑定） */
  function saveVersion() {
    showInlinePrompt("版本名称：", flowName + " v" + (getVersionsFromStorage().length + 1), async function(name) {
      if (!name) return;
      const data = serializeProject();
      if (window.flowcraft && flowcraft.flowSnapshot) {
        const r = await flowcraft.flowSnapshot({ name, data });
        if (r && r.ok) {
          toast("已保存版本「" + name + "」", "ok");
          renderHistory();
          return;
        }
        toast("版本保存失败: " + (r && r.error), "err");
        return;
      }
      try {
        const list = JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
        list.unshift({ ...data, name });
        if (list.length > 30) list.length = 30;
        localStorage.setItem(HIST_KEY, JSON.stringify(list));
        renderHistory();
        toast("已保存版本「" + name + "」（本地）", "ok");
      } catch (e) {
        toast("版本保存失败: " + e.message, "err");
      }
    });
  }

  function getVersionsFromStorage() {
    try {
      return JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
    } catch {
      return [];
    }
  }

  async function getVersions() {
    if (window.flowcraft && flowcraft.flowListVersions) {
      const r = await flowcraft.flowListVersions();
      if (r && r.ok && Array.isArray(r.items)) return r.items;
    }
    // 本地兜底
    return getVersionsFromStorage().map((h, i) => ({
      path: null,
      localIdx: i,
      name: h.name || "版本" + (i + 1),
      mtime: h.savedAt || "",
      blocks: (h.main && h.main.blocks && h.main.blocks.length) || 0,
      data: h,
    }));
  }

  /** 打开流程（路径或对话框） */
  async function openFlow(p) {
    if (flowDirty && !confirm("当前流程有未保存修改，打开将丢弃，继续？")) return false;
    const r = window.flowcraft && flowcraft.flowOpen
      ? await flowcraft.flowOpen(p ? { path: p } : {})
      : null;
    if (r && r.ok && r.data) {
      flowFilePath = r.path || null;
      loadProject(r.data);
      if (r.name) flowName = r.name;
      // 块名独立，不同步流程名
      if (flowFilePath) {
        setPrefs({ lastPath: flowFilePath });
        recentPush({ path: flowFilePath, name: flowName, savedAt: new Date().toISOString() });
      }
      renderBreadcrumb();
      updateFlowInfoDisplay();
      renderHistory();
      // 记录最近打开（原生菜单 + localStorage）
      try { recentPush({ name: flowName, path: p || "", ts: Date.now() }); saveRecentToNative(flowName, p); } catch (_) {}
      toast("已打开「" + flowName + "」", "ok");
      setStatus("已打开 · " + flowName);
      return true;
    }
    if (r && r.cancelled) return false;
    if (r && r.error) {
      // 文件打不开 → 尝试最近缓存
      const rec = getRecent().find((x) => x.path === p);
      toast("打开失败: " + r.error, "err");
      return false;
    }
    // 无桌面版：从 localStorage 读
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && saved.main) {
        loadProject(saved);
        return true;
      }
    } catch (_) {}
    toast("打开失败", "err");
    return false;
  }

  /** 从版本项加载（不改绑路径，载入后需另存固化） */
  async function loadVersion(item) {
    if (flowDirty) {
      const v = await showChoice("加载版本", "当前流程有未保存修改，如何处理？", [
        { label: "保存并加载", value: "save", primary: true },
        { label: "直接加载", value: "discard" },
        { label: "取消", value: "cancel" },
      ]);
      if (v !== "save" && v !== "discard") return;
      if (v === "save") {
        const okSave = await saveCurrent(false);
        if (!okSave) return;
      }
    }
    if (item && item.data) {
      loadProject(item.data);
      flowName = item.name || flowName;
      // 块名独立，不同步流程名
      flowFilePath = null; // 版本快照不改绑文件
      markDirty();
      renderBreadcrumb();
      toast("版本「" + flowName + "」已载入（未绑定文件），另存可固化", "ok");
      setStatus("版本已载入 · " + flowName + "（未绑定）");
      return;
    }
    if (item && item.path) {
      // 文件型版本：读文件载入但不改绑
      try {
        const r = window.flowcraft && flowcraft.flowOpen
          ? await flowcraft.flowOpen({ path: item.path })
          : null;
        if (r && r.ok && r.data) {
          loadProject(r.data);
          flowName = item.name || r.name || flowName;
          // 块名独立，不同步流程名
          flowFilePath = null;
          markDirty();
          renderBreadcrumb();
          toast("版本「" + flowName + "」已载入（未绑定文件），另存可固化", "ok");
          setStatus("版本已载入 · " + flowName + "（未绑定）");
          return;
        }
      } catch (_) {}
      toast("版本加载失败", "err");
      return;
    }
    // 本地数组兜底
    const list = getVersionsFromStorage();
    const idx = item && item.localIdx != null ? item.localIdx : -1;
    if (idx >= 0 && list[idx]) {
      loadProject(list[idx]);
      flowName = list[idx].name || flowName;
      // 块名独立，不同步流程名
      flowFilePath = null;
      markDirty();
      renderBreadcrumb();
      toast("版本「" + flowName + "」已载入（未绑定文件），另存可固化", "ok");
    }
  }

  /** 删除版本文件 */
  async function deleteVersion(item) {
    if (!item) return;
    if (!confirm("删除版本「" + (item.name || "") + "」？")) return;
    if (item.path && window.flowcraft && flowcraft.flowDelete) {
      const r = await flowcraft.flowDelete({ path: item.path });
      if (r && r.ok) {
        toast("已删除", "ok");
        renderHistory();
        return;
      }
      toast("删除失败: " + (r && r.error), "err");
      return;
    }
    try {
      const list = getVersionsFromStorage();
      if (item.localIdx != null && list[item.localIdx]) {
        list.splice(item.localIdx, 1);
        localStorage.setItem(HIST_KEY, JSON.stringify(list));
        renderHistory();
        toast("已删除", "ok");
      }
    } catch (e) {
      toast("删除失败: " + e.message, "err");
    }
  }

  async function getHistory() {
    return await getVersions();
  }

  /** 旧 saveAsHistory 兼容入口 */
  async function saveAsHistory() {
    return await saveVersion();
  }

  function renderHistory() {
    renderHistoryAsync();
  }

  /** 相对时间（悬停绝对时间用 title） */
  function relTime(iso) {
    if (!iso) return "—";
    const t = new Date(iso).getTime();
    if (isNaN(t)) return String(iso).replace("T", " ").slice(0, 16);
    const d = Date.now() - t;
    if (d < 60000) return "刚刚";
    if (d < 3600000) return Math.floor(d / 60000) + " 分钟前";
    if (d < 86400000) return Math.floor(d / 3600000) + " 小时前";
    if (d < 7 * 86400000) return Math.floor(d / 86400000) + " 天前";
    return String(iso).replace("T", " ").slice(0, 16);
  }

  async function renderHistoryAsync() {
    const host = $("#hist-list");
    if (!host) return;
    const [versions, recent] = await Promise.all([getVersions(), Promise.resolve(getRecent())]);
    const tab = state.histTab || "recent";
    const q = (state.histQuery || "").trim().toLowerCase();
    const hit = (s) => !q || String(s || "").toLowerCase().includes(q);

    let body = "";
    let recentFiltered = recent;
    let verFiltered = versions;
    if (tab === "recent") {
      recentFiltered = recent.filter((r) => hit(r.name) || hit(r.path));
      const list = recentFiltered;
      if (!list.length) {
        body = `<div class="muted" style="padding:16px;text-align:center;font-size:12px">${q ? "无匹配记录" : "暂无最近流程"}<br><br>${q ? "" : "打开或保存流程后会出现在这里"}</div>`;
      } else {
        body = list
          .map(
            (r, i) => `
          <div class="hist-item ${flowFilePath && r.path === flowFilePath ? "active" : ""}" data-recent="${i}" title="${escapeHtml(r.path || "")}">
            <div class="h-name">${flowFilePath && r.path === flowFilePath ? '<span class="tag accent" style="margin-right:4px">当前</span>' : ""}${escapeHtml(r.name || "流程" + (i + 1))}</div>
            <div class="h-meta" title="${escapeHtml(String(r.savedAt || ""))}">${relTime(r.savedAt)}${r.blocks != null ? " · " + r.blocks + " 块" : ""}</div>
            <div class="h-meta">${escapeHtml((r.path || "").slice(-40))}</div>
            <div class="h-actions">
              <button class="btn sm h-load" data-recent-load="${i}">打开</button>
              <button class="btn sm ghost" data-recent-del="${i}">移除</button>
            </div>
          </div>`
          )
          .join("");
      }
    } else {
      verFiltered = versions.filter((v) => hit(v.name) || hit(v.path) || hit(v.file));
      const list = verFiltered;
      if (!list.length) {
        body = `<div class="muted" style="padding:16px;text-align:center;font-size:12px">${q ? "无匹配记录" : "暂无版本"}<br><br>${q ? "" : "点「保存版本」创建可回溯存档"}</div>`;
      } else {
        body = list
          .map(
            (v, i) => `
          <div class="hist-item" data-ver="${i}" title="${escapeHtml(v.path || "")}">
            <div class="h-name">${escapeHtml(v.name || "版本" + (i + 1))}</div>
            <div class="h-meta" title="${escapeHtml(String(v.mtime || ""))}">${relTime(v.mtime)} · ${v.blocks || 0} 块</div>
            <div class="h-meta">${escapeHtml((v.file || v.path || "").slice(-40))}</div>
            <div class="h-actions">
              <button class="btn sm h-load" data-ver-load="${i}">加载</button>
              <button class="btn sm ghost" data-ver-del="${i}">删除</button>
            </div>
          </div>`
          )
          .join("");
      }
    }
    host.innerHTML = body;

    // 绑定（注意：搜索过滤后索引对应过滤列表）
    host.querySelectorAll("[data-recent-load]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const item = recentFiltered[Number(b.dataset.recentLoad)];
        if (item) openFlow(item.path);
      };
    });
    host.querySelectorAll("[data-recent-del]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const item = recentFiltered[Number(b.dataset.recentDel)];
        if (item) {
          recentDel(item.path);
          renderHistory();
        }
      };
    });
    host.querySelectorAll("[data-ver-load]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        loadVersion(verFiltered[Number(b.dataset.verLoad)]);
      };
    });
    host.querySelectorAll("[data-ver-del]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        deleteVersion(verFiltered[Number(b.dataset.verDel)]);
      };
    });
  }

  /** 通用多按钮选择框（Promise）：buttons=[{label,value,primary}]，返回 value / null=取消 */
  function showChoice(title, message, buttons) {
    return new Promise((resolve) => {
      const mask = document.createElement("div");
      mask.style.cssText = "position:fixed;inset:0;z-index:6000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center";
      const box = document.createElement("div");
      box.style.cssText = "background:var(--bg-panel);border:1px solid var(--border);border-radius:10px;padding:18px 20px;min-width:320px;max-width:480px;box-shadow:0 12px 40px rgba(0,0,0,.35)";
      box.innerHTML = `
        <div style="font-size:14px;font-weight:600;margin-bottom:8px">${escapeHtml(title || "确认")}</div>
        <div style="font-size:12px;color:var(--text-muted);white-space:pre-wrap;line-height:1.6;margin-bottom:14px">${escapeHtml(message || "")}</div>
        <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
          ${(buttons || []).map((b, i) => `<button class="btn ${b.primary ? "primary" : ""}" data-choice="${i}" style="min-width:72px">${escapeHtml(b.label)}</button>`).join("")}
        </div>`;
      mask.appendChild(box);
      document.body.appendChild(mask);
      const done = (v) => {
        mask.remove();
        resolve(v);
      };
      box.querySelectorAll("[data-choice]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const b = buttons[Number(btn.dataset.choice)];
          done(b ? b.value : null);
        };
      });
    });
  }

  /** ── 扩展桥（1.12.91）：免重启绑定/拾取 ── */
  /** 清单式点选扩展标签 → Promise（选中返回 tab 对象，取消返回 null） */
  function showExtTabList(tabs) {
    return new Promise((resolve) => {
      const mask = document.createElement("div");
      mask.style.cssText = "position:fixed;inset:0;z-index:6000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center";
      const box = document.createElement("div");
      box.style.cssText = "background:var(--bg-panel);border:1px solid var(--border);border-radius:10px;padding:16px 18px;min-width:380px;max-width:520px;max-height:70vh;display:flex;flex-direction:column;box-shadow:0 12px 40px rgba(0,0,0,.35)";
      box.innerHTML = `
        <div style="font-size:14px;font-weight:600;margin-bottom:4px">选择要绑定的浏览器标签</div>
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:10px">来自已安装的「CYAgent 浏览器桥」扩展 · 免重启直接绑定</div>
        <div style="overflow:auto;flex:1;min-height:80px">
          ${(tabs || []).map((t, i) => `
            <div data-ext-tab="${i}" style="display:flex;gap:10px;align-items:center;padding:9px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;cursor:pointer">
              <div style="width:26px;height:26px;border-radius:6px;background:var(--accent,#2f81f7);color:#fff;display:flex;align-items:center;justify-content:center;font-size:12px;flex:none">${i + 1}</div>
              <div style="min-width:0">
                <div style="font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:380px">${escapeHtml(String(t.title || "(无标题)").slice(0, 40))}</div>
                <div style="font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:380px">${escapeHtml(String(t.url || "").slice(0, 60))}</div>
              </div>
            </div>`).join("")}
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">
          <button class="btn" data-ext-cancel style="min-width:72px">取消</button>
        </div>`;
      mask.appendChild(box);
      document.body.appendChild(mask);
      const done = (v) => {
        mask.remove();
        resolve(v);
      };
      box.querySelectorAll("[data-ext-tab]").forEach((row) => {
        row.onclick = () => {
          const t = (tabs || [])[Number(row.dataset.extTab)];
          done(t || null);
        };
      });
      const cbtn = box.querySelector("[data-ext-cancel]");
      if (cbtn) cbtn.onclick = () => done(null);
    });
  }

  /** 扩展安装指引（1.12.96 起统一进「浏览器扩展管理」界面） */
  async function showExtInstallGuide() {
    if (global.ExtInstallManager) {
      ExtInstallManager.open({});
      return "panel";
    }
    const fc = global.flowcraft || window.flowcraft;
    const v = await showChoice("安装「CYAgent 浏览器桥」扩展",
      "免重启绑定/拾取需要浏览器扩展配合（主流自动化工具的标准做法）。\n\n" +
      "安装步骤：\n" +
      "1. 点下方「打开扩展管理」→ 导出安装包\n" +
      "2. 浏览器打开 chrome://extensions（Edge 为 edge://extensions）\n" +
      "3. 打开右上角「开发者模式」\n" +
      "4. 解压安装包 → 点「加载已解压的扩展程序」，选解压后的文件夹\n" +
      "5. 保持浏览器开着，回到 CYAgent 即可免重启绑定", [
        { label: "打开扩展管理", value: "guide", primary: true },
        { label: "关闭", value: "close" },
      ]);
    if (v === "guide") {
      if (window.ExtInstallManager) window.ExtInstallManager.open({});
    }
    return v;
  }

  /** 扩展标签直绑（免重启）：有扩展+有标签 → 清单点选 → browser.bind(ext) → cb(varName)。
   *  onTarget 可选：回填「绑定目标」字段时传，收 {ext,tabId,title,url}。返回 true=已处理 */
  async function tryExtTabBind(defaultVar, cb, onTarget, browserType, tabText) {
    const fc = global.flowcraft || window.flowcraft;
    if (!fc || typeof fc.extListTabs !== "function") return false;
    let connected = false;
    let tabs = [];
    try {
      const st = await fc.extStatus();
      connected = !!(st && st.connected);
      if (connected) {
        const r = await fc.extListTabs();
        // 过滤内置页（chrome://, edge://, about:, chrome-extension:// 等）
        tabs = (r && r.tabs) || [];
        tabs = tabs.filter((t) => /^(https?|file):/i.test(String(t.url || "")));
      }
    } catch (e) {}
    if (!connected) {
      // 1.12.100：已装未连（SW 休眠/桥刚启动）≠ 未装——文案分流，勿再推安装
      let installed = false;
      try {
        // 1.12.118: ext:persistStatus removed - use extBrowsers
        const br = await fc.extBrowsers();
        installed = !!(br && br.ok && (br.items || []).some((x) => x.installed));
      } catch (e) {}
      if (installed) {
        const g = await showChoice("扩展已安装，尚未连接",
          "「CYAgent 浏览器桥」已在浏览器中安装，当前未连上 CYAgent。\n\n处理（通常几秒～30 秒自动连上）：\n· 保持浏览器打开，稍候重点「重新检测」\n· CYAgent 刚启动时，扩展会自动重连\n· 扩展页确认「CYAgent 浏览器桥」开关为开\n\n无需重装扩展。", [
            { label: "重新检测", value: "retry", primary: true },
            { label: "继续用重启绑定", value: "skip" },
            { label: "取消", value: "cancel" },
          ]);
        if (g === "retry") return await tryExtTabBind(defaultVar, cb, onTarget);
        return false;
      }
      // 扩展未装/未连 → 给安装指引（取消则落回重启兜底路径）
      const g = await showChoice("未连接到浏览器扩展",
        "免重启绑定需要「CYAgent 浏览器桥」扩展。\n\n可查看安装指引（约 1 分钟），或继续用「重启并绑定」。", [
          { label: "查看安装指引", value: "guide" },
          { label: "继续用重启绑定", value: "skip" },
          { label: "取消", value: "cancel" },
        ]);
      if (g === "guide") await showExtInstallGuide();
      return false; // 无论装否，本次落回旧路径（重启兜底）
    }
    if (!tabs.length) {
      toast("扩展已连接，但没有可绑定的标签页（请在浏览器里打开目标网页）", "warn");
      return true; // 已处理：不要落回重启
    }
    // 按浏览器类型过滤
    const brType = String(browserType || "").toLowerCase();
    if (brType) {
      const typed = tabs.filter((t) => String(t.kind || t.browser || "").toLowerCase().includes(brType));
      if (typed.length) tabs = typed;
    }
    // 按标签页文字过滤（tabText 有值时直接匹配，不弹列表）
    const txt = String(tabText || "").trim();
    if (txt) {
      const matched = tabs.find((t) => String(t.title || "").toLowerCase().includes(txt.toLowerCase()));
      if (matched) {
        // 直接绑定匹配到的标签（无感）
        const varName = String(defaultVar || "browser1");
        const bindPayload = matched.port
          ? { port: matched.port, tabId: String(matched.id || ""), title: matched.title || "", url: matched.url || "" }
          : { ext: true, tabId: String(matched.id || ""), title: matched.title || "", url: matched.url || "" };
        const rr = await fc.rpaExec("browser.bind", {
          var: varName,
          browser: JSON.stringify(bindPayload),
        });
        if (rr && rr.ok !== false) {
          toast(`已绑定标签「${String(matched.title || txt).slice(0, 20)}」→ ${varName}（免重启）`, "ok");
          if (typeof onTarget === "function") {
            try { onTarget({ ext: true, tabId: String(matched.id || ""), title: matched.title || "", url: matched.url || "" }); } catch (e) {}
          }
          cb(varName);
          return true;
        }
      }
      // 未匹配到 → 弹列表让用户选
    }
    // 无可用网页标签 → 先尝试 CDP 兜底扫描（多浏览器场景）
    if (!tabs.length && browserType && fc.browserListTabsByType) {
      try {
        const cdpR = await fc.browserListTabsByType({ browserType });
        const cdpTabs = (cdpR && cdpR.items) || [];
        if (cdpTabs.length) {
          // CDP 标签 → 扩展桥格式（ext:false, port:xxx）
          tabs = cdpTabs.map((t) => ({ id: t.id, title: t.title, url: t.url, port: t.port, kind: t.kind }));
          toast(`CDP 扫描到 ${tabs.length} 个标签`, "ok");
        }
      } catch (_) {}
    }
    // 仍无可用网页标签 → 明确报错，不弹空列表
    if (!tabs.length) {
      toast("没有可绑定的网页标签（chrome:// 等内置页已过滤）——请先打开目标网页", "warn");
      return true;
    }
    const picked = await showExtTabList(tabs);
    if (!picked) return true; // 用户取消
    const varName = String(defaultVar || "browser1");
    // 区分来源：扩展桥（ext:true）vs CDP（port:xxx）
    const bindPayload = picked.port
      ? { port: picked.port, tabId: String(picked.id || ""), title: picked.title || "", url: picked.url || "" }
      : { ext: true, tabId: String(picked.id || ""), title: picked.title || "", url: picked.url || "" };
    const rr = await fc.rpaExec("browser.bind", {
      var: varName,
      browser: JSON.stringify(bindPayload),
    });
    if (!rr || rr.ok === false) {
      toast((rr && rr.error) || "绑定失败", "err");
      return true;
    }
    toast(`已绑定标签「${String(picked.title || varName).slice(0, 18)}」→ ${varName}`, "ok");
    if (typeof onTarget === "function") {
      try {
        onTarget({ ext: true, tabId: String(picked.id || ""), title: picked.title || "", url: picked.url || "" });
      } catch (e) {
        toast("绑定目标回填失败：" + String((e && e.message) || e), "err");
      }
    }
    cb(varName);
    return true;
  }

  /** 一键直绑（1.12.105）：前台浏览器当前/最近网页标签——零提示；失败返回 null（调用方落旧路径） */
  async function bindAutoOnce(varName, browserType) {
    const fc = global.flowcraft || window.flowcraft;
    if (!fc || typeof fc.browserBindAuto !== "function") return null;
    try {
      const r = await fc.browserBindAuto({ var: String(varName || "browser1"), browserType: browserType || "" });
      if (r && r.ok) {
        const tabInfo = r.tabCount ? `（${r.tabCount} 个标签可选）` : "";
        toast(`已绑定浏览器${tabInfo} · ${r.detail || ""}`, "ok");
        return r;
      }
      if (r && r.error) toast(r.error, "warn");
      return null;
    } catch (e) {
      return null;
    }
  }

  /** 窗口拾取认浏览器（1.12.90）：needRestart 时确认重启绑定 → cb(varName) */
  function pickBrowserThen(defaultVar, cb) {
    const fc = global.flowcraft || window.flowcraft;
    if (!fc || typeof fc.startLivePick !== "function") {
      toast("当前环境不支持浏览器拾取（需桌面版）", "warn");
      return;
    }
    const varName = String(defaultVar || "browser1");
    ensureLivePick().start({
      mode: "browserWin",
      commandId: "",
      apply: () => {},
      onBrowserWin: async (res) => {
        if (res && res.bound) {
          const key = String(res.bound.key || varName);
          toast(`已绑定「${String(res.bound.title || key).slice(0, 20)}」→ ${key}`, "ok");
          cb(key);
          return;
        }
        if (res && res.needRestart) {
          const w = res.winInfo || {};
          const hasExt = await (async () => {
            try {
              const st = await fc.extStatus();
              return !!(st && st.connected);
            } catch (e) {
              return false;
            }
          })();
          // 1.12.238 零提示直通：自动绑定（ext优先→restart兜底）
          try {
            if (await tryExtTabBind(varName, cb)) return;
          } catch (e) {}
          // 无感自动重启绑定
          toast("正在重启浏览器调试模式（登录态保留）…", "warn");
          {
            const rr = await fc.browserRestartBind({ pid: w.pid, title: w.title, url: w.url, exe: w.exe || "", kind: w.kind || "" });
            if (rr && rr.ok) {
              toast("已用调试模式重启并绑定（" + varName + "）", "ok");
              cb(varName);
            } else {
              toast((rr && rr.error) || "重启绑定失败", "err");
            }
            return;
          }
        }
      },
      fallback: () => {
            cancelPickGuard(); toast("绑定取消或未找到可用浏览器", "warn"); },
    });
  }

  /** 未绑定时自动认浏览器：扩展标签直绑优先（免重启）→ 单窗口免点选直接确认重启；多窗口弹窗口拾取 */
  function autoPickBrowserThen(defaultVar, cb, browserType, tabText) {
    const fc = global.flowcraft || window.flowcraft;
    (async () => {
      // 1.12.105 一键直绑（零提示）：认前台浏览器当前/最近网页标签；失败落回旧路径
      try {
        const r = await bindAutoOnce(defaultVar, browserType);
        if (r) {
          cb(String(defaultVar || "browser1"));
          return;
        }
      } catch (e) {}
      // 兜底：扩展桥有标签 → 清单式点选直绑（取消/未装落回旧路径）
      try {
        if (await tryExtTabBind(defaultVar, cb, null, browserType, tabText)) return;
      } catch (e) {}
      let wins = [];
      try {
        const r = await fc.browserListWindows();
        wins = (r && r.items) || [];
      } catch (e) {}
      const real = (wins || []).filter((w) => Number(w.w) > 40 && Number(w.h) > 40);
      if (!real.length) {
        toast("未发现已打开的浏览器窗口（Chrome/Edge）", "warn");
        return;
      }
      if (real.length === 1) {
        const w = real[0];
        if (Number(w.port) > 0) {
          cb(String(defaultVar || "browser1")); // 已有调试端口（race：刚开调试）→ 直接拾
          return;
        }
        const hasExt = await (async () => {
          try {
            const st = await fc.extStatus();
            return !!(st && st.connected);
          } catch (e) {
            return false;
          }
        })();
        // 1.12.241 零提示直通：自动绑定+拾取（ext优先→restart兜底）
        try {
          if (await tryExtTabBind(defaultVar, cb)) return;
        } catch (e) {}
        // 无感自动重启绑定（不用 confirm 阻塞）
        toast("正在重启浏览器调试模式（登录态保留）…", "warn");
        {
          const rr = await fc.browserRestartBind({ pid: w.pid, title: w.title, url: w.url, exe: w.exe || "", kind: w.kind || "" });
          if (rr && rr.ok) {
            toast("已用调试模式重启并绑定，开始拾取", "ok");
            cb(String(defaultVar || "browser1"));
          } else {
            toast((rr && rr.error) || "重启绑定失败", "err");
          }
          return;
        }
      }
      // 多窗口歧义 → 窗口拾取认一个
      toast("请选择要拾取的浏览器窗口", "ok");
      pickBrowserThen(defaultVar, cb);
    })();
  }

  /** 最小模板：开始 → 业务处理 → 结束 */
  function loadMinimalTemplate() {
    state.main.blocks = [];
    state.main.edges = [];
    state.main.selectedId = null;
    const s = createBlock("start", 80, 200, { name: "开始", trigger: "manual" });
    const a = createBlock("activity", 300, 160, { name: "业务处理" });
    const e = createBlock("end", 540, 200, { name: "结束", status: "success" });
    state.main.edges = [
      { id: uid("e"), from: s.id, fromPort: "out", to: a.id, toPort: "in" },
      { id: uid("e"), from: a.id, fromPort: "out", to: e.id, toPort: "in" },
    ];
    renderMainCanvas();
    renderMainProps();
  }

  // ═══ 功能1：最近打开文件菜单（原生菜单）═══
  function initRecentFlowsMenu() {
    // 监听原生菜单事件
    if (window.flowcraft && flowcraft.onMenuNewFlow) {
      flowcraft.onMenuNewFlow(() => newFlow());
      flowcraft.onMenuOpenFlow(() => openFlow(null));
      flowcraft.onMenuSaveFlow(() => saveCurrent(false));
      flowcraft.onMenuSaveAs(() => { const data = serializeProject(); saveAsDialog(data); });
      flowcraft.onOpenRecentFile((item) => {
        if (item && item.path) openFlow(item.path);
      });
    }
  }
  function saveRecentToNative(name, filePath) {
    try {
      if (window.flowcraft && flowcraft.saveRecentFlow) {
        flowcraft.saveRecentFlow({ name: name || "未命名流程", path: filePath || "", ts: Date.now() });
      }
    } catch (_) {}
  }

  function newFlow() {
    (async () => {
      // 空流程无未保存修改时直接新建（不弹确认框）
      if (state.main.blocks.length && flowDirty) {
        const v = await showChoice("新建流程", "当前流程有未保存修改，如何处理？", [
          { label: "保存并新建", value: "save", primary: true },
          { label: "直接新建", value: "discard" },
          { label: "取消", value: "cancel" },
        ]);
        if (v !== "save" && v !== "discard") return;
        if (v === "save") {
          const okSave = await saveCurrent(false);
          if (!okSave) return;
        }
      }
      state.main.blocks = [];
      state.main.edges = [];
      state.main.selectedId = null;
      // 变量初始化（1.12.247）：全局/块内变量生命周期 = 单个流程文件，新建时全部清除
      state.globals = {};
      flowName = "未命名流程";
      flowFilePath = null;
      flowHasSaveTarget = true; // 新建后保存不问名称，直接进保存框
      clearDirty();
      loadMinimalTemplate();
      flowName = "未命名流程";
      // 块名独立，不同步流程名
      clearDraft();
      toast("已新建流程", "ok");
      renderBreadcrumb();
      renderMainVars();
      renderFlowVars();
    })();
  }

  /** 自动保存（变更后 800ms）→ 只写草稿 */
  function scheduleAutoSave() {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      markDirty();
      saveDraft();
    }, 800);
  }

  function applyTheme(name) {
    document.documentElement.setAttribute("data-theme", name || "default");
    try {
      localStorage.setItem("flowcraft_theme", name || "default");
    } catch (_) {}
  }

  // ── 消息预览（与运行时语义一致） ──
  function previewMessage(raw, vars) {
    if (raw == null) return "";
    let s = String(raw);
    const t = s.trim();
    if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
      return t.slice(1, -1).replace(/\\"/g, '"');
    }
    const get = (k) => (vars && vars[k] != null ? String(vars[k]) : `{${k}}`);
    s = s
      .replace(/\\\$\{/g, "\u0000L1\u0000{")
      .replace(/\$\{([^}]+)\}/g, (_, k) => get(k.trim()))
      .replace(/\$([A-Za-z_]\w*)/g, (_, k) => get(k))
      .replace(/\{([A-Za-z_]\w*)\}/g, (_, k) => get(k))
      .replace(/%([A-Za-z_]\w*)%/g, (_, k) => get(k))
      .replace(/\u0000L1\u0000\{/g, "${");
    return s;
  }

  /** 运行时变量表 */
  function currentVarMap() {
    const m = {};
    try {
      if (global.RpaDebug && RpaDebug.getVars) {
        for (const v of RpaDebug.getVars()) m[v.name] = v.value;
      }
    } catch (_) {}
    return m;
  }

  // ── 源代码序列化 / 解析（简化 DSL）──
  function serializeSteps(steps) {
    return serializeStepsWithMap(steps).text;
  }

  function serializeStepsWithMap(steps) {
    const lines = [];
    const map = {}; // stepId -> 1-based line number
    lines.push(`# 业务处理：${state.editor.activityName}`);
    lines.push(`# 由可视化 AST 生成 · 可编辑后同步回画布`);
    lines.push(``);
    for (const s of steps) {
      if (s.enabled === false) lines.push(`# disabled`);
      // map 贯穿嵌套体：容器内步骤同样记录行号（源码断点/跳行一致）
      lines.push(serializeStep(s, 0, map, lines.length));
    }
    return { text: lines.join("\n") + "\n", map };
  }

  function serializeStep(s, indent, map, baseLine) {
    baseLine = baseLine || 0;
    if (map) map[s.id] = baseLine + 1;
    const pad = "  ".repeat(indent);
    const cmd = findCommand(s.commandId);
    const args = (cmd?.inputs || [])
      .map((p) => {
        const v = s.inputs?.[p.key];
        if (p.type === "element") {
          const EM = global.ElementModel;
          const EP = global.ElementPicker;
          const el = EM
            ? EM.normalizeElementRef(v)
            : EP?.normalizeElement(v);
          if ((EM && EM.isEmptyRef(el)) || (!EM && EP?.isEmptyElement(el))) {
            return `${p.key}=@element()`;
          }
          if (EM) return `${p.key}=${EM.serializeRef(el)}`;
          // 兜底旧格式
          const strat = el.strategy || "css";
          const val = String(el.value || "").replace(/"/g, '\\"');
          const name = String(el.name || "").replace(/"/g, '\\"');
          return `${p.key}=@element(${strat}:"${val}", name:"${name}"${el.css ? `, css:"${String(el.css).replace(/"/g, '\\"')}"` : ""})`;
        }
        if (p.type === "scrapeFields") {
          // 字段表 → JSON（含 @element 选择器）
          const EM = global.ElementModel;
          const arr = Array.isArray(v) ? v : [];
          const slim = arr.map((f) => ({
            name: String(f.name || "col"),
            kind: String(f.kind || "text"),
            attr: String(f.attr || ""),
            regex: String(f.regex || ""),
            selector: f.selector
              ? EM
                ? EM.serializeRef(EM.normalizeElementRef(f.selector))
                : "@element()"
              : "@element()",
          }));
          return `${p.key}=${JSON.stringify(JSON.stringify(slim))}`;
        }
        if (v === undefined || v === null) {
          return `${p.key}=${p.type === "number" ? String(p.default ?? 0) : p.type === "bool" ? "false" : `""`}`;
        }
        if (p.type === "number" || p.type === "bool") {
          return `${p.key}=${String(v)}`;
        }
        // 字符串：JSON 编码，保留用户是否加引号（引号=纯文本）
        return `${p.key}=${JSON.stringify(String(v))}`;
      })
      .join(", ");

    if (s.commandId === "flow.if") {
      // I1+I2 · if / else if / else 多分支 DSL
      const branches = Array.isArray(s.inputs?.branches) ? s.inputs.branches : [];
      const hasElse = s.inputs?.hasElse === true || s.inputs?.hasElse === "true";
      const elseSteps = Array.isArray(s.inputs?.elseSteps) ? s.inputs.elseSteps : [];
      // startLine：体首行 1-based 行号（容器内步骤 map 记录与顶层一致）
      const serBody = (steps, ind, startLine) => {
        const lines = [];
        let ln = startLine;
        for (const sub of steps || []) {
          if (sub.enabled === false) { lines.push(`${"  ".repeat(ind)}# disabled`); ln++; }
          const subText = serializeStep(sub, ind, map, ln - 1);
          lines.push(subText);
          ln += subText.split("\n").length;
        }
        return lines.length ? lines.join("\n") : `${"  ".repeat(ind)}# empty`;
      };
      const out = [];
      let cur = baseLine;
      const push = (t) => { out.push(t); cur += t.split("\n").length; };
      if (!branches.length) {
        // 兼容旧单条件
        push(`${pad}if ${s.inputs?.condition || "true"} {`);
        push(serBody(s.inputs?.thenSteps || [], (indent || 0) + 1, cur + 1));
        push(`${pad}}`);
      } else {
        branches.forEach((br, i) => {
          const kw = i === 0 ? "if" : "else if";
          push(`${pad}${kw} ${br.condition || "true"} {`);
          push(serBody(br.steps, (indent || 0) + 1, cur + 1));
          push(`${pad}}`);
        });
        if (hasElse) {
          push(`${pad}else {`);
          push(serBody(elseSteps, (indent || 0) + 1, cur + 1));
          push(`${pad}}`);
        }
      }
      return out.join("\n");
    }
    if (s.commandId === "flow.loopCount" || s.commandId === "flow.loopWhile" || s.commandId === "flow.loopEach" || s.commandId === "excel.eachRow" || s.commandId === "db.eachRow") {
      // 循环/逐行容器：循环体内嵌套步骤序列化
      const serBody = (steps, ind, startLine) => {
        const lines = [];
        let ln = startLine;
        for (const sub of steps || []) {
          if (sub.enabled === false) { lines.push(`${"  ".repeat(ind)}# disabled`); ln++; }
          const subText = serializeStep(sub, ind, map, ln - 1);
          lines.push(subText);
          ln += subText.split("\n").length;
        }
        return lines.length ? lines.join("\n") : `${"  ".repeat(ind)}# empty`;
      };
      const bodySteps = Array.isArray(s.inputs?.bodySteps) ? s.inputs.bodySteps : [];
      if (s.commandId === "excel.eachRow") {
        return [
          `${pad}eachRow wb="${s.inputs?.wb || ""}" sheet="${s.inputs?.sheet || "Sheet1"}" as ${s.inputs?.rowVar || "row"} {`,
          serBody(bodySteps, (indent || 0) + 1, baseLine + 2),
          `${pad}}`,
        ].join("\n");
      }
      if (s.commandId === "db.eachRow") {
        return [
          `${pad}eachDbRow conn="${s.inputs?.conn || ""}" as ${s.inputs?.rowVar || "row"} {`,
          serBody(bodySteps, (indent || 0) + 1, baseLine + 2),
          `${pad}}`,
        ].join("\n");
      }
      return [
        `${pad}loop ${s.inputs?.mode || "forEach"} ${s.inputs?.collection || "[]"} as ${s.inputs?.itemVar || "item"} {`,
        serBody(bodySteps, (indent || 0) + 1, baseLine + 2),
        `${pad}}`,
      ].join("\n");
    }
    if (s.commandId === "flow.retry") {
      // 容错重试容器：执行体 + 可选失败兜底体（catch）
      const serBody = (steps, ind, startLine) => {
        const lines = [];
        let ln = startLine;
        for (const sub of steps || []) {
          if (sub.enabled === false) { lines.push(`${"  ".repeat(ind)}# disabled`); ln++; }
          const subText = serializeStep(sub, ind, map, ln - 1);
          lines.push(subText);
          ln += subText.split("\n").length;
        }
        return lines.length ? lines.join("\n") : `${"  ".repeat(ind)}# empty`;
      };
      const bodySteps = Array.isArray(s.inputs?.bodySteps) ? s.inputs.bodySteps : [];
      const elseSteps = Array.isArray(s.inputs?.elseSteps) ? s.inputs.elseSteps : [];
      const out = [];
      let cur = baseLine;
      const push = (t) => { out.push(t); cur += t.split("\n").length; };
      push(`${pad}retry ${s.inputs?.maxAttempts ?? 3} every=${s.inputs?.interval ?? 1000} backoff=${s.inputs?.backoff || "fixed"} onFail=${s.inputs?.onFail || "continue"} {`);
      push(serBody(bodySteps, (indent || 0) + 1, cur + 1));
      push(`${pad}}`);
      if (elseSteps.length) {
        push(`${pad}catch {`);
        push(serBody(elseSteps, (indent || 0) + 1, cur + 1));
        push(`${pad}}`);
      }
      return out.join("\n");
    }
    if (s.commandId === "flow.try") {
      // 异常捕获容器：try { 执行体 } catch err { 捕获体 }
      const serBody = (steps, ind, startLine) => {
        const lines = [];
        let ln = startLine;
        for (const sub of steps || []) {
          if (sub.enabled === false) { lines.push(`${"  ".repeat(ind)}# disabled`); ln++; }
          const subText = serializeStep(sub, ind, map, ln - 1);
          lines.push(subText);
          ln += subText.split("\n").length;
        }
        return lines.length ? lines.join("\n") : `${"  ".repeat(ind)}# empty`;
      };
      const bodySteps = Array.isArray(s.inputs?.bodySteps) ? s.inputs.bodySteps : [];
      const catchSteps = Array.isArray(s.inputs?.catchSteps) && s.inputs.catchSteps.length
        ? s.inputs.catchSteps
        : (Array.isArray(s.inputs?.elseSteps) ? s.inputs.elseSteps : []);
      const out = [];
      let cur = baseLine;
      const push = (t) => { out.push(t); cur += t.split("\n").length; };
      push(`${pad}try {`);
      push(serBody(bodySteps, (indent || 0) + 1, cur + 1));
      push(`${pad}}`);
      push(`${pad}catch ${s.inputs?.errorVar || "err"} {`);
      push(serBody(catchSteps, (indent || 0) + 1, cur + 1));
      push(`${pad}}`);
      return out.join("\n");
    }
    if (s.commandId === "flow.break") return `${pad}break`;
    if (s.commandId === "flow.continue") return `${pad}continue`;
    return `${pad}step "${s.commandId}"(${args})`;
  }

  /** 解析 @element(... ) → ElementRef（优先新模型） */
  function parseElementLiteral(raw) {
    const EM = global.ElementModel;
    if (EM) {
      try {
        return EM.deserializeRef(raw);
      } catch (_) {}
    }
    const EP = global.ElementPicker;
    const inner = raw.slice("@element(".length, -1).trim();
    const el = EP ? EP.createEmptyElement() : { __type: "element" };
    if (!inner) return el;
    const re = /(\w+)\s*:\s*("(?:[^"\\]|\\.)*"|[^,]+)/g;
    let m;
    while ((m = re.exec(inner))) {
      const k = m[1];
      let v = m[2].trim();
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1).replace(/\\"/g, '"');
      else if (!isNaN(Number(v)) && v !== "") v = Number(v);
      if (k === "strategy" || k === "name" || k === "match" || k === "timeout") el[k] = v;
      else if (k === "value") el.value = v;
      else if (k === "css") el.css = v;
      else if (k === "id") el.id = v;
      else if (k === "xpath") el.xpath = v;
      else if (k === "text") el.text = v;
      else if (k === "bbox" && typeof v === "string") {
        const [x, y, w, h] = v.split(",").map(Number);
        if (![x, y, w, h].some(isNaN)) el.bbox = { x, y, w, h };
      }
    }
    if (el.value && !el.css && !el.xpath && !el.id) {
      if (el.strategy === "id") el.id = el.value;
      else if (el.strategy === "xpath") el.xpath = el.value;
      else el.css = el.value;
    }
    el.__type = "element";
    return el;
  }

  /** 解析嵌套步骤块（if 分支体等）：逐行 parseCode 同构 */
  function parseStepBlock(bodyLines) {
    if (!bodyLines || !bodyLines.length) return [];
    try {
      const r = parseCode(bodyLines.join("\n") + "\n");
      return r.steps || [];
    } catch (_) {
      return [];
    }
  }

  function parseCode(text) {
    // 极简解析：识别 step "cmd"(k=v, ...) 行 → AST
    const steps = [];
    const lines = text.split("\n");
    const errors = [];

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;

      // step "cmd.id"(a=b, c="d")
      const m = line.match(/^step\s+"([^"]+)"\s*\((.*)\)\s*$/);
      if (m) {
        const commandId = m[1];
        const cmd = findCommand(commandId);
        if (!cmd) {
          errors.push({ line: i + 1, msg: `未知命令: ${commandId}` });
          continue;
        }
        const inputs = buildCommandInputs(cmd);
        const argStr = m[2];
        // parse key=value pairs (value may be @element(...) or "str" or number)
        const re = /(\w+)\s*=\s*(@element\((?:[^()]|\([^()]*\))*\)|"(?:[^"\\]|\\.)*"|[^,]+)/g;
        let am;
        while ((am = re.exec(argStr))) {
          const key = am[1];
          let raw = am[2].trim();
          let val;
          if (raw.startsWith("@element(") && raw.endsWith(")")) {
            val = parseElementLiteral(raw);
          } else if (raw.startsWith('"')) {
            try {
              val = JSON.parse(raw);
            } catch {
              val = raw.slice(1, -1).replace(/\\"/g, '"');
            }
          } else if (raw === "true" || raw === "false") {
            val = raw === "true";
          } else if (!isNaN(Number(raw)) && raw !== "") {
            val = Number(raw);
          } else {
            val = raw;
          }
          if (inputs.hasOwnProperty(key)) inputs[key] = val;
          // 字段表：JSON 字符串 → 数组（selector 反序列化）
          if (key === "fields" && typeof val === "string" && val.trim().startsWith("[")) {
            try {
              const arr = JSON.parse(val);
              if (Array.isArray(arr)) {
                inputs.fields = arr.map((f) => ({
                  name: String(f.name || "col"),
                  kind: String(f.kind || "text"),
                  attr: String(f.attr || ""),
                  regex: String(f.regex || ""),
                  selector: parseElementLiteral(f.selector || "@element()"),
                }));
              }
            } catch (_) {}
          }
        }
        steps.push({
          id: "s_" + Math.random().toString(36).slice(2, 8),
          commandId,
          enabled: !raw.startsWith("# disabled") && !/^#/.test(raw),
          inputs,
        });
        continue;
      }

      // I1+I2 · if / else if / else 块（花括号配对）
      const ifM = line.match(/^if\s+(.+?)\s*\{\s*$/);
      const elseIfM = line.match(/^else\s+if\s+(.+?)\s*\{\s*$/);
      if (ifM || elseIfM) {
        // 收集整个 if 链：if → else if* → else?
        const branches = [];
        let hasElse = false;
        let elseSteps = [];
        let curCond = ifM ? ifM[1] : elseIfM[1];
        let curBody = [];
        let depth = 1;
        let j = i + 1;
        const bodyStack = [];
        for (; j < lines.length && depth > 0; j++) {
          const l2 = lines[j];
          const trimmed = l2.trim();
          if (!trimmed || trimmed.startsWith("#")) continue;
          // 块内嵌套的 if/loop/try 也计深度
          if (/^(if|else\s+if|loop|retry|catch|try)\b.*\{\s*$/.test(trimmed)) {
            depth++;
            curBody.push(l2);
            continue;
          }
          if (trimmed === "}" || /^\}\s*$/.test(trimmed)) {
            depth--;
            if (depth === 0) {
              // 本分支结束，看是否接 else if / else
              // 找下一行非注释
              let k = j + 1;
              while (k < lines.length && (!lines[k].trim() || lines[k].trim().startsWith("#"))) k++;
              const nextLine = k < lines.length ? lines[k].trim() : "";
              const eim = nextLine.match(/^else\s+if\s+(.+?)\s*\{\s*$/);
              const em = nextLine.match(/^else\s*\{\s*$/);
              branches.push({ id: "br" + (branches.length + 1), condition: curCond, steps: parseStepBlock(curBody) });
              curBody = [];
              if (eim) {
                curCond = eim[1];
                depth = 1;
                j = k; // for 循环再 +1
                continue;
              }
              if (em) {
                hasElse = true;
                depth = 1;
                j = k;
                // 收集 else 体
                const elseBody = [];
                for (let m = j + 1; m < lines.length && depth > 0; m++) {
                  const l3 = lines[m];
                  const t3 = l3.trim();
                  if (!t3 || t3.startsWith("#")) continue;
                  if (/^(if|else\s+if|loop|retry|catch|try)\b.*\{\s*$/.test(t3)) {
                    depth++;
                    elseBody.push(l3);
                    continue;
                  }
                  if (t3 === "}") {
                    depth--;
                    if (depth === 0) {
                      j = m;
                      break;
                    }
                    elseBody.push(l3);
                    continue;
                  }
                  elseBody.push(l3);
                }
                elseSteps = parseStepBlock(elseBody);
                break;
              }
              break;
            }
            curBody.push(l2);
            continue;
          }
          curBody.push(l2);
        }
        steps.push({
          id: "s_" + Math.random().toString(36).slice(2, 8),
          commandId: "flow.if",
          enabled: true,
          inputs: {
            ...buildCommandInputs(findCommand("flow.if")),
            branches,
            hasElse,
            elseSteps,
            // 兼容旧字段
            condition: (branches[0] && branches[0].condition) || "",
          },
        });
        i = j;
        continue;
      }

      // loop mode ... { bodySteps } / eachRow ... / eachDbRow ...
      const loopM = line.match(/^loop\s+(\w+)\s+(.+?)\s+as\s+(\w+)\s*\{\s*$/);
      const eachM = line.match(/^eachRow\s+(?:wb="([^"]*)"\s+)?(?:sheet="([^"]*)"\s+)?as\s+(\w+)\s*\{\s*$/);
      const eachDbM = line.match(/^eachDbRow\s+(?:conn="([^"]*)"\s+)?as\s+(\w+)\s*\{\s*$/);
      if (loopM || eachM || eachDbM) {
        // 收集循环体（花括号配对，支持嵌套）
        const bodyLines = [];
        let depth = 1;
        let j = i + 1;
        for (; j < lines.length && depth > 0; j++) {
          const l2 = lines[j];
          const trimmed = l2.trim();
          if (!trimmed || trimmed.startsWith("#")) continue;
          if (/^(if|else\s+if|loop|eachRow|eachDbRow|retry|catch|try)\b.*\{\s*$/.test(trimmed)) {
            depth++;
            bodyLines.push(l2);
            continue;
          }
          if (trimmed === "}" || /^\}\s*$/.test(trimmed)) {
            depth--;
            if (depth === 0) break;
            bodyLines.push(l2);
            continue;
          }
          bodyLines.push(l2);
        }
        if (eachDbM) {
          steps.push({
            id: "s_" + Math.random().toString(36).slice(2, 8),
            commandId: "db.eachRow",
            enabled: true,
            inputs: {
              ...buildCommandInputs(findCommand("db.eachRow")),
              conn: eachDbM[1] || "",
              rowVar: eachDbM[2] || "row",
              bodySteps: parseStepBlock(bodyLines),
            },
          });
        } else if (eachM) {
          steps.push({
            id: "s_" + Math.random().toString(36).slice(2, 8),
            commandId: "excel.eachRow",
            enabled: true,
            inputs: {
              ...buildCommandInputs(findCommand("excel.eachRow")),
              wb: eachM[1] || "",
              sheet: eachM[2] || "Sheet1",
              rowVar: eachM[3] || "row",
              bodySteps: parseStepBlock(bodyLines),
            },
          });
        } else {
          steps.push({
            id: "s_" + Math.random().toString(36).slice(2, 8),
            commandId: "flow.loopEach",
            enabled: true,
            inputs: {
              ...buildCommandInputs(findCommand("flow.loopEach")),
              mode: loopM[1],
              collection: loopM[2],
              itemVar: loopM[3],
              bodySteps: parseStepBlock(bodyLines),
            },
          });
        }
        i = j;
        continue;
      }

      // retry N every=ms backoff=... onFail=... { body } [catch { fallback }]
      const retryM = line.match(/^retry\s+(\d+)(?:\s+every=(\d+))?(?:\s+backoff=(\w+))?(?:\s+onFail=(\w+))?\s*\{\s*$/);
      if (retryM) {
        const bodyLines = [];
        let depth = 1;
        let j = i + 1;
        for (; j < lines.length && depth > 0; j++) {
          const l2 = lines[j];
          const trimmed = l2.trim();
          if (!trimmed || trimmed.startsWith("#")) continue;
          if (/^(if|else\s+if|loop|eachRow|eachDbRow|retry|catch|try)\b.*\{\s*$/.test(trimmed)) {
            depth++;
            bodyLines.push(l2);
            continue;
          }
          if (trimmed === "}" || /^\}\s*$/.test(trimmed)) {
            depth--;
            if (depth === 0) break;
            bodyLines.push(l2);
            continue;
          }
          bodyLines.push(l2);
        }
        // 可选 catch { 失败兜底体 }
        let elseSteps = [];
        let k = j + 1;
        while (k < lines.length && (!lines[k].trim() || lines[k].trim().startsWith("#"))) k++;
        const catchLine = k < lines.length ? lines[k].trim() : "";
        if (/^catch\s*\{\s*$/.test(catchLine)) {
          const elseBody = [];
          depth = 1;
          let m = k + 1;
          for (; m < lines.length && depth > 0; m++) {
            const l3 = lines[m];
            const t3 = l3.trim();
            if (!t3 || t3.startsWith("#")) continue;
            if (/^(if|else\s+if|loop|eachRow|eachDbRow|retry|catch|try)\b.*\{\s*$/.test(t3)) {
              depth++;
              elseBody.push(l3);
              continue;
            }
            if (t3 === "}" || /^\}\s*$/.test(t3)) {
              depth--;
              if (depth === 0) break;
              elseBody.push(l3);
              continue;
            }
            elseBody.push(l3);
          }
          elseSteps = parseStepBlock(elseBody);
          j = m;
        }
        steps.push({
          id: "s_" + Math.random().toString(36).slice(2, 8),
          commandId: "flow.retry",
          enabled: true,
          inputs: {
            ...buildCommandInputs(findCommand("flow.retry")),
            maxAttempts: Number(retryM[1]) || 3,
            interval: retryM[2] != null ? Number(retryM[2]) : 1000,
            backoff: retryM[3] || "fixed",
            onFail: retryM[4] || "continue",
            bodySteps: parseStepBlock(bodyLines),
            elseSteps,
          },
        });
        i = j;
        continue;
      }

      // try { body } / catch err { else }（异常捕获容器）
      const tryM = line.match(/^try\s*\{\s*$/);
      if (tryM) {
        const bodyLines = [];
        let depth = 1;
        let j = i + 1;
        for (; j < lines.length && depth > 0; j++) {
          const l2 = lines[j];
          const trimmed = l2.trim();
          if (!trimmed || trimmed.startsWith("#")) continue;
          if (/^(if|else\s+if|loop|eachRow|eachDbRow|retry|catch|try)\b.*\{\s*$/.test(trimmed)) {
            depth++;
            bodyLines.push(l2);
            continue;
          }
          if (trimmed === "}" || /^\}\s*$/.test(trimmed)) {
            depth--;
            if (depth === 0) break;
            bodyLines.push(l2);
            continue;
          }
          bodyLines.push(l2);
        }
        // 可选 catch [err] { 捕获体 }
        let elseSteps = [];
        let errorVar = "err";
        let k = j + 1;
        while (k < lines.length && (!lines[k].trim() || lines[k].trim().startsWith("#"))) k++;
        const catchLine = k < lines.length ? lines[k].trim() : "";
        const cm = catchLine.match(/^catch\s*(\w+)?\s*\{\s*$/);
        if (cm) {
          errorVar = cm[1] || "err";
          const elseBody = [];
          depth = 1;
          let m2 = k + 1;
          for (; m2 < lines.length && depth > 0; m2++) {
            const l3 = lines[m2];
            const t3 = l3.trim();
            if (!t3 || t3.startsWith("#")) continue;
            if (/^(if|else\s+if|loop|eachRow|eachDbRow|retry|catch|try)\b.*\{\s*$/.test(t3)) {
              depth++;
              elseBody.push(l3);
              continue;
            }
            if (t3 === "}" || /^\}\s*$/.test(t3)) {
              depth--;
              if (depth === 0) break;
              elseBody.push(l3);
              continue;
            }
            elseBody.push(l3);
          }
          elseSteps = parseStepBlock(elseBody);
          j = m2;
        }
        steps.push({
          id: "s_" + Math.random().toString(36).slice(2, 8),
          commandId: "flow.try",
          enabled: true,
          inputs: {
            ...buildCommandInputs(findCommand("flow.try")),
            bodySteps: parseStepBlock(bodyLines),
            elseSteps,
            errorVar,
          },
        });
        i = j;
        continue;
      }

      if (line === "break") {
        steps.push({
          id: "s_" + Math.random().toString(36).slice(2, 8),
          commandId: "flow.break",
          enabled: true,
          inputs: {},
        });
        continue;
      }

      // 忽略括号/注释体
      if (/^[}\])]/.test(line) || /^(then body|body|handle|disabled)/.test(line)) continue;

      errors.push({ line: i + 1, msg: `无法解析: ${line.slice(0, 40)}` });
    }

    return { steps, errors };
  }

  /** 源码重解析后按序号保留断点 */
  function remapStepBp(oldSteps, newSteps) {
    if (!global.RpaDebug || !oldSteps?.length || !newSteps?.length) return;
    const set = RpaDebug.stepBreakpoints;
    if (!set || !set.size) return;
    const oldBp = new Set(set);
    const next = new Set();
    const walkPair = (os, ns) => {
      (os || []).forEach((s, i) => {
        if (!ns[i]) return;
        if (oldBp.has(s.id)) next.add(ns[i].id);
        // 嵌套容器体同步映射（否则源码重解析后嵌套断点丢失）
        const oBr = s.inputs?.branches, nBr = ns[i].inputs?.branches;
        if (Array.isArray(oBr) && Array.isArray(nBr)) {
          for (let b = 0; b < Math.min(oBr.length, nBr.length); b++) walkPair(oBr[b]?.steps, nBr[b]?.steps);
        }
        walkPair(s.inputs?.elseSteps, ns[i].inputs?.elseSteps);
        walkPair(s.inputs?.bodySteps, ns[i].inputs?.bodySteps);
      });
    };
    walkPair(oldSteps, newSteps);
    set.clear();
    next.forEach((id) => set.add(id));
  }

  function syncAstToCode() {
    const { text, map } = serializeStepsWithMap(state.editor.steps);
    state.editor.codeText = text;
    state.editor.stepLineMap = map;
    state.editor.codeError = null;
    state.editor.rev++;
    if (state.editor.mode === "code") renderCode();
    syncMonacoBreakpoints();
    scheduleAutoSave();
    setStatus(null, `AST · rev ${state.editor.rev} · ${state.editor.steps.length} 步`);
  }

  function renderCode() {
    const text = state.editor.codeText;
    if (global.RpaMonaco && RpaMonaco.isReady()) {
      RpaMonaco.setValue(text, true);
      RpaMonaco.clearMarkers();
    }
    setCodeStatus(state.editor.codeError, "已与可视化同步 · rev " + state.editor.rev);
  }

  function setCodeStatus(err, okMsg) {
    if (!dom.codeStatusDot) return;
    dom.codeStatusDot.classList.remove("ok", "warn", "err");
    if (err) {
      dom.codeStatusDot.classList.add("err");
      dom.codeStatusText.textContent = err;
    } else {
      dom.codeStatusDot.classList.add("ok");
      dom.codeStatusText.textContent = okMsg;
    }
  }

  function setCodeMarkers(errors) {
    if (global.RpaMonaco && RpaMonaco.isReady()) {
      RpaMonaco.setMarkers(errors || []);
    }
  }

  let codeDebounce = null;
  function onCodeInput(text) {
    state.editor.codeText = text;

    clearTimeout(codeDebounce);
    codeDebounce = setTimeout(() => {
      const { steps, errors } = parseCode(text);
      if (errors.length > 0) {
        state.editor.codeError = `源代码有 ${errors.length} 处问题 · 可视化保持最后有效状态`;
        state.editor.codeErrorLines = errors.map((e) => e.line);
        setCodeMarkers(errors);
        setCodeStatus(state.editor.codeError, null);
        setStatus("源代码解析失败", "AST · rev " + state.editor.rev);
      } else {
        remapStepBp(state.editor.steps, steps);
        remapStepIds(state.editor.steps, steps);
        state.editor.steps = steps;
        const ser = serializeStepsWithMap(steps);
        state.editor.stepLineMap = ser.map;
        state.editor.codeError = null;
        state.editor.codeErrorLines = null;
        setCodeMarkers([]);
        state.editor.rev++;
        setStatus("源代码已同步到 AST", `AST · rev ${state.editor.rev} · ${steps.length} 步`);
        renderVisual();
        renderPropPanel();
        setCodeStatus(null, "已与可视化同步 · rev " + state.editor.rev);
        syncMonacoBreakpoints();
      }
    }, 350);
  }

  /** 真机拾取单例：只绑定一次 IPC，状态放在闭包里 */
  function ensureLivePick() {
    if (ensureLivePick._inst) return ensureLivePick._inst;
    let pending = null; // { key, mode, apply, fallback, startedAt }
    let bound = false;

    const clearPending = () => {
      pending = null;
    };

    const inst = {
      get pending() {
        return pending;
      },
      start(opts) {
        console.warn("[pickui] livePick.start", (new Error().stack || "").split("\n").slice(1, 8).join(" | "));
        const fc = window.flowcraft;
        if (!fc || typeof fc.startLivePick !== "function") {
          toast("当前环境不支持真机拾取，请使用桌面版", "warn");
          if (opts.fallback) opts.fallback();
          return;
        }

        // 已有进行中：取消旧的再启动新的
        if (pending) {
          toast("重新开始拾取…", "warn");
          clearPending();
        }

        pending = {
          key: opts.key,
          mode: opts.mode,
          apply: opts.apply,
          fallback: opts.fallback,
          onBrowserWin: opts.onBrowserWin,
          onNeedBrowser: opts.onNeedBrowser,
          browserKey: opts.browserKey,
          startedAt: Date.now(),
        };
        const my = pending;

        if (!bound) {
          bound = true;
          // 只绑定一次；处理「当前」pending，不能闭包锁死第一次的 my
          // （否则第二次起拾取结果被 pending !== my 静默丢弃 → 点了不回填）
          // 浏览器 UI 拾取：展示选择面板（Phase 310）
          fc.onPickBrowserUI((data) => {
            if (!data || !data.elements || !data.elements.length) return;
            // 创建选择面板
            const panel = document.createElement("div");
            panel.id = "_bui-pick-panel";
            panel.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--bg-panel,#fff);border:1px solid var(--border,#ccc);border-radius:12px;padding:20px;z-index:10001;box-shadow:0 8px 32px rgba(0,0,0,.3);min-width:360px;max-width:480px;max-height:70vh;overflow-y:auto";
            let html = '<div style="font-size:15px;font-weight:600;margin-bottom:12px">🖐 拾取浏览器 UI 元素</div>';
            html += '<div style="font-size:12px;color:var(--text-muted,#888);margin-bottom:12px">' + (data.detail || "选择要拾取的元素") + '</div>';
            for (let i = 0; i < data.elements.length; i++) {
              const e = data.elements[i];
              const icon = e.kind === "tab" ? "📑" : e.kind === "urlBar" ? "🔗" : e.kind === "back" ? "←" : e.kind === "forward" ? "→" : e.kind === "reload" ? "🔄" : e.kind === "newTab" ? "➕" : e.kind === "bookmark" ? "⭐" : "☰";
              html += '<button class="btn" data-bui-idx="' + i + '" style="display:flex;align-items:center;gap:8px;width:100%;padding:8px 12px;margin:4px 0;border:1px solid var(--border,#ddd);border-radius:6px;cursor:pointer;background:var(--bg,#fafafa);text-align:left">' +
                '<span style="font-size:16px">' + icon + '</span>' +
                '<div><div style="font-weight:500">' + (e.name || e.kind) + '</div>' +
                (e.value ? '<div style="font-size:11px;color:var(--text-muted,#888);max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + e.value + '</div>' : '') +
                '</div></button>';
            }
            html += '<div style="margin-top:12px;display:flex;gap:8px;justify-content:flex-end">' +
              '<button class="btn ghost" id="_bui-cancel" style="padding:6px 16px">取消</button></div>';
            panel.innerHTML = html;
            document.body.appendChild(panel);
            // 点击选择
            panel.querySelectorAll("[data-bui-idx]").forEach((btn) => {
              btn.onclick = () => {
                const idx = parseInt(btn.dataset.buiIdx);
                const el = data.elements[idx];
                panel.remove();
                fc.sendPickBrowserUI({ ok: true, element: el });
              };
            });
            panel.querySelector("#_bui-cancel").onclick = () => {
              panel.remove();
              fc.sendPickBrowserUI({ ok: false, cancelled: true });
            };
          });

          fc.onPickResult((res) => {
            const cur = pending;
            if (!cur) return;
            // async 中间态（1s 预算返回）：不清 pending，等真正结果
            if (res && res.async && res.started && !res.element && !res.error && !res.cancelled) {
              pickLog && pickLog("pick async intermediate, waiting for result");
              return;
            }
            clearPending();
            if (!res) {
              if (cur.fallback) cur.fallback();
              return;
            }
            if (res.cancelled) {
              toast("已取消拾取", "warn");
              return;
            }
            // 浏览器 UI 拾取结果
            if (res.ok && res.element && res.element.kind) {
              cur.apply(cur.key, res.element);
              return;
            }
            // 窗口级拾取浏览器结果（绑定 / 需重启）
            if (res.bound || res.needRestart) {
              if (cur.onBrowserWin) { cur.onBrowserWin(res); return; }
              if (cur.fallback) cur.fallback();
              return;
            }
            // 1.12.91：pick:start 1s 预算外补发的失败态 → 自动认浏览器续拾取（否则「像没反应」）
            if (res.needTemplate || res.needAttach) {
              if (cur.onNeedBrowser) { cur.onNeedBrowser(res); return; }
              toast(res.error || "未连接到可拾取的浏览器", "warn");
              if (cur.fallback) cur.fallback();
              return;
            }
            if (res.ok && res.element) {
              // 1.12.180：拾取成功自动入元素库（去重）
              try {
                if (window.ElementLib && typeof window.ElementLib.autoCollect === "function") {
                  var _meta = {
                    source: "拾取",
                    url: (res && (res.url || (res.element && res.element.pageUrl))) || ""
                  };
                  // 截取元素区域截图
                  var _bbox = res.element && res.element.bbox;
                  if (_bbox && window.flowcraft && window.flowcraft.captureElement) {
                    window.flowcraft.captureElement({ bbox: _bbox }).then(function(cr) {
                      if (cr && cr.ok && cr.dataUrl) {
                        var _entry = window.ElementLib.autoCollect(res.element, _meta);
                        if (_entry) window.ElementLib.update(_entry.key, { screenshot: cr.dataUrl });
                      } else {
                        window.ElementLib.autoCollect(res.element, _meta);
                      }
                    }).catch(function() {
                      window.ElementLib.autoCollect(res.element, _meta);
                    });
                  } else {
                    window.ElementLib.autoCollect(res.element, _meta);
                  }
                }
              } catch (e) { /* 入库失败不阻断拾取 */ }
              // 必须用发起时的 key，不能用 res.key
              cur.apply(cur.key, res.element);
              return;
            }
            toast(res.error || "真机拾取失败，请重试或用 ✎ 编辑手写选择器", "warn");
            if (cur.fallback) cur.fallback();
          });
        }

        // 最小化编辑器露出真实浏览器
        if (typeof hideMainForPick === "function") hideMainForPick();
        toast(opts.mode === "browserWin" ? "正在进入浏览器拾取…（点击要绑定的浏览器窗口 · Esc 取消）" : "正在进入自动拾取…（悬停高亮 · 点两下确认 · Esc 取消）", "ok");
        Promise.resolve(fc.startLivePick(Object.assign({ prefer: "web" }, opts.mode === "browserWin" ? { mode: "browserWin" } : {}, opts.browserKey ? { browserKey: opts.browserKey } : {})))
          .then((r) => {
            // async 中间态（1s 预算返回）：不恢复窗口，等真正结果
            if (r && r.async && r.started && !r.error && !r.element) {
              return;
            }
            // 浏览器 UI 拾取：面板已在编辑器内显示，不恢复窗口
            if (r && r.mode === "browserUI" && r.ok) {
              toast("请在面板中选择浏览器 UI 元素", "ok");
              return;
            }
            if (typeof restoreMainWindow === "function") restoreMainWindow();
            if (pending !== my) return;
            if (r && r.needTemplate) {
              clearPending();
              // 1.12.90：未连接到可拾取浏览器 → 自动认浏览器后继续拾取（未绑定也能直接拾）
              if (my.onNeedBrowser) { my.onNeedBrowser(r); return; }
              toast(r.error || "未连接到可拾取的浏览器", "warn");
              if (my.fallback) my.fallback();
              return;
            }
            if (r && r.error) {
              clearPending();
              toast(r.error, "err");
              if (my.fallback) my.fallback();
              return;
            }
            if (r && r.ok && r.started === true && !r.mode) {
              clearPending();
              toast("拾取未启动，请确认已打开目标网页", "warn");
              if (my.fallback) my.fallback();
            }
          })
          .catch((e) => {
            console.error("startLivePick", e);
            if (pending !== my) return;
            clearPending();
            toast("真机拾取启动失败：" + (e && e.message), "err");
            if (my.fallback) my.fallback();
          });
      },
      cancel() {
        clearPending();
      },
    };
    ensureLivePick._inst = inst;
    return inst;
  }

  /**
   * 在源代码模式下对 AST 做变更前：
   * 先把 Monaco 当前文本解析回 AST，避免程序化回写覆盖用户未同步的编辑。
   * opts.allowDebug: 参数/元素类修改在调试中也允许
   * 返回 true 表示可以继续修改；false 表示应阻止。
   */
  // ═══ 撤销/恢复历史栈（1.12.133）═══
  const undoStack = [];
  const redoStack = [];
  const UNDO_MAX = 100;
  // ═══ 步骤剪贴板（1.12.145）═══
  let stepClipboard = null;

  // ═══ Layer-1 独立撤销/恢复（主画布：块/连线）═══
  const mainUndoStack = [];
  const mainRedoStack = [];
  const MAIN_UNDO_MAX = 100;

  function pushMainUndo(label) {
    try {
      const snap = JSON.stringify({
        blocks: state.main.blocks,
        edges: state.main.edges,
        selectedId: state.main.selectedId,
        selectedEdgeId: state.main.selectedEdgeId,
      });
      mainUndoStack.push({ label: label || "操作", snap });
      if (mainUndoStack.length > MAIN_UNDO_MAX) mainUndoStack.shift();
      mainRedoStack.length = 0;
    } catch (_) {}
  }

  function undoMain() {
    if (!mainUndoStack.length) { toast("没有可撤销的操作", "warn"); return; }
    const entry = mainUndoStack.pop();
    try {
      mainRedoStack.push({
        label: entry.label,
        snap: JSON.stringify({
          blocks: state.main.blocks,
          edges: state.main.edges,
          selectedId: state.main.selectedId,
          selectedEdgeId: state.main.selectedEdgeId,
        }),
      });
      const data = JSON.parse(entry.snap);
      state.main.blocks = data.blocks || [];
      state.main.edges = data.edges || [];
      state.main.selectedId = data.selectedId || null;
      state.main.selectedEdgeId = data.selectedEdgeId || null;
      renderMainCanvas();
      renderMainProps();
      toast("已撤销：" + entry.label, "ok");
    } catch (_) {}
  }

  function redoMain() {
    if (!mainRedoStack.length) { toast("没有可恢复的操作", "warn"); return; }
    const entry = mainRedoStack.pop();
    try {
      mainUndoStack.push({
        label: entry.label,
        snap: JSON.stringify({
          blocks: state.main.blocks,
          edges: state.main.edges,
          selectedId: state.main.selectedId,
          selectedEdgeId: state.main.selectedEdgeId,
        }),
      });
      const data = JSON.parse(entry.snap);
      state.main.blocks = data.blocks || [];
      state.main.edges = data.edges || [];
      state.main.selectedId = data.selectedId || null;
      state.main.selectedEdgeId = data.selectedEdgeId || null;
      renderMainCanvas();
      renderMainProps();
      toast("已恢复：" + entry.label, "ok");
    } catch (_) {}
  }

  function pushUndo(label) {
    try {
      const snapshot = JSON.stringify({
        steps: state.editor.steps,
        mainBlocks: state.main.blocks,
        mainEdges: state.main.edges,
        mainSelectedId: state.main.selectedId,
        mainSelectedEdgeId: state.main.selectedEdgeId,
        layer: state.layer,
      });
      undoStack.push({ label: label || "操作", snapshot });
      if (undoStack.length > UNDO_MAX) undoStack.shift();
      redoStack.length = 0; // 新操作清空 redo
      updateUndoRedoBtn();
    } catch (_) {}
  }

  function undo() {
    if (!undoStack.length) { toast("没有可撤销的操作", "warn"); return; }
    const entry = undoStack.pop();
    // 当前状态压入 redo
    try {
      redoStack.push({
        label: entry.label,
        snapshot: JSON.stringify({
          steps: state.editor.steps,
          mainBlocks: state.main.blocks,
          layer: state.layer,
        }),
      });
      const data = JSON.parse(entry.snapshot);
      state.editor.steps = data.steps || [];
      state.main.blocks = data.mainBlocks || state.main.blocks;
      if (data.mainEdges) state.main.edges = data.mainEdges;
      state.main.selectedId = data.mainSelectedId || null;
      state.main.selectedEdgeId = data.mainSelectedEdgeId || null;
      syncAstToCode();
      renderVisual();
      renderPropPanel();
      renderMainCanvas();
      renderMainProps();
      toast(`已撤销：${entry.label}`, "ok");
    } catch (_) {}
    updateUndoRedoBtn();
  }

  function redo() {
    if (!redoStack.length) { toast("没有可恢复的操作", "warn"); return; }
    const entry = redoStack.pop();
    try {
      undoStack.push({
        label: entry.label,
        snapshot: JSON.stringify({
          steps: state.editor.steps,
          mainBlocks: state.main.blocks,
          layer: state.layer,
        }),
      });
      const data = JSON.parse(entry.snapshot);
      state.editor.steps = data.steps || [];
      state.main.blocks = data.mainBlocks || state.main.blocks;
      if (data.mainEdges) state.main.edges = data.mainEdges;
      state.main.selectedId = data.mainSelectedId || null;
      state.main.selectedEdgeId = data.mainSelectedEdgeId || null;
      syncAstToCode();
      renderVisual();
      renderPropPanel();
      renderMainCanvas();
      renderMainProps();
      toast(`已恢复：${entry.label}`, "ok");
    } catch (_) {}
    updateUndoRedoBtn();
  }

  function updateUndoRedoBtn() {
    const uBtn = document.getElementById("btn-undo");
    const rBtn = document.getElementById("btn-redo");
    if (uBtn) { uBtn.disabled = !undoStack.length; uBtn.title = undoStack.length ? `撤销：${undoStack[undoStack.length-1].label} (Ctrl+Z)` : "撤销 (Ctrl+Z)"; }
    if (rBtn) { rBtn.disabled = !redoStack.length; rBtn.title = redoStack.length ? `恢复：${redoStack[redoStack.length-1].label} (Ctrl+Y)` : "恢复 (Ctrl+Y)"; }
  }

  function beginAstMutation(opts = {}) {
    if (global.RpaDebug && RpaDebug.isRunning() && !opts.allowDebug) {
      toast("调试进行中，结构编辑已锁定", "warn");
      return false;
    }
    pushUndo(opts.label || "结构修改"); // 1.12.133 撤销快照
    if (state.editor.mode !== "code") return true;
    const text = global.RpaMonaco && RpaMonaco.isReady() ? RpaMonaco.getValue() : state.editor.codeText;
    const { steps, errors } = parseCode(text);
    if (errors.length > 0) {
      toast("源代码有误，请先修复后再改参数", "err");
      return false;
    }
    // 按序号保留步骤 id，避免断点 / 回调闭包失效
    remapStepIds(state.editor.steps, steps);
    state.editor.steps = steps;
    return true;
  }

  /** 重解析后按序号保留 step.id（含 IF 分支 / 循环体 嵌套） */
  function remapStepIds(oldSteps, newSteps) {
    if (!oldSteps?.length || !newSteps?.length) return;
    const n = Math.min(oldSteps.length, newSteps.length);
    for (let i = 0; i < n; i++) {
      if (oldSteps[i]?.id) newSteps[i].id = oldSteps[i].id;
      // 嵌套：IF 分支体
      const oldBr = oldSteps[i]?.inputs?.branches;
      const newBr = newSteps[i]?.inputs?.branches;
      if (Array.isArray(oldBr) && Array.isArray(newBr)) {
        for (let b = 0; b < Math.min(oldBr.length, newBr.length); b++) {
          remapStepIds(oldBr[b]?.steps, newBr[b]?.steps);
        }
      }
      remapStepIds(oldSteps[i]?.inputs?.elseSteps, newSteps[i]?.inputs?.elseSteps);
      // 嵌套：循环体
      remapStepIds(oldSteps[i]?.inputs?.bodySteps, newSteps[i]?.inputs?.bodySteps);
    }
  }

  /** 递归查找步骤（含 IF 分支 / elseSteps / 循环体 内嵌套步骤） */
  function findStepDeep(stepId, list, _top) {
    // 仅顶层默认 steps；嵌套列表不存在时不递归（否则 undefined 会回落到顶层导致死循环）
    const arr = list != null ? list : _top ? state.editor.steps : [];
    for (const s of arr || []) {
      if (s.id === stepId) return s;
      const brs = s.inputs?.branches;
      if (Array.isArray(brs)) {
        for (const br of brs) {
          if (!Array.isArray(br?.steps)) continue;
          const hit = findStepDeep(stepId, br.steps, false);
          if (hit) return hit;
        }
      }
      if (Array.isArray(s.inputs?.elseSteps)) {
        const hit = findStepDeep(stepId, s.inputs.elseSteps, false);
        if (hit) return hit;
      }
      if (Array.isArray(s.inputs?.bodySteps)) {
        const hit = findStepDeep(stepId, s.inputs.bodySteps, false);
        if (hit) return hit;
      }
    }
    return null;
  }

  /** 复制步骤时递归重生 id（否则容器副本与原件的嵌套步骤 id 撞车） */
  function regenStepIdsDeep(step) {
    if (!step) return;
    step.id = "s_" + Math.random().toString(36).slice(2, 8);
    const brs = step.inputs?.branches;
    if (Array.isArray(brs)) {
      for (const br of brs) {
        for (const s of br.steps || []) regenStepIdsDeep(s);
      }
    }
    for (const s of step.inputs?.elseSteps || []) regenStepIdsDeep(s);
    for (const s of step.inputs?.bodySteps || []) regenStepIdsDeep(s);
  }

  /** 递归删除步骤；返回是否删除 */
  function removeStepDeep(stepId, list, _top) {
    const arr = list != null ? list : _top ? state.editor.steps : [];
    for (let i = 0; i < (arr || []).length; i++) {
      const s = arr[i];
      if (s.id === stepId) {
        arr.splice(i, 1);
        return true;
      }
      const brs = s.inputs?.branches;
      if (Array.isArray(brs)) {
        for (const br of brs) {
          if (!Array.isArray(br?.steps)) continue;
          if (removeStepDeep(stepId, br.steps, false)) return true;
        }
      }
      if (Array.isArray(s.inputs?.elseSteps)) {
        if (removeStepDeep(stepId, s.inputs.elseSteps, false)) return true;
      }
      if (Array.isArray(s.inputs?.bodySteps)) {
        if (removeStepDeep(stepId, s.inputs.bodySteps, false)) return true;
      }
    }
    return false;
  }

  /** 按 id 或下标安全取步骤（递归，IF 内步骤也能取到） */
  function findStepSafe(stepId, fallbackIndex) {
    const s = findStepDeep(stepId, null, true);
    if (s) return s;
    if (fallbackIndex != null && fallbackIndex >= 0 && state.editor.steps[fallbackIndex]) {
      return state.editor.steps[fallbackIndex];
    }
    return null;
  }

  // ── 属性面板 ──
  function renderPropPanel() {
    const id = state.editor.selectedStepId;
    // 递归查找：IF 分支内嵌套步骤也能出属性面板（与容器外一致）
    const step = findStepDeep(id, null, true);

    if (!step) {
      dom.propBody.innerHTML = `
        <div class="form-section">业务处理</div>
        <div class="form-row">
          <label>名称</label>
          <input id="ep-name" value="${escapeHtml(state.editor.activityName)}" />
        </div>
        <div class="form-row">
          <label>步骤数</label>
          <input value="${state.editor.steps.length}" disabled />
        </div>
        <div class="form-section">输入 / 输出参数</div>
        <div class="muted" style="line-height:1.8">
          输入：invoice_path : String<br>
          输出：parsed_data : Dictionary
        </div>
        <div class="form-section">同步</div>
        <div class="muted">当前模式：${state.editor.mode === "visual" ? "可视化" : "源代码"} · rev ${state.editor.rev}</div>
      `;
      const nameEl = $("#ep-name");
      if (nameEl) {
        nameEl.oninput = () => {
          state.editor.activityName = nameEl.value;
          dom.activityName.textContent = nameEl.value;
          renderBreadcrumb();
        };
      }
      return;
    }

    const cmd = findCommand(step.commandId);
    const cat = COMMAND_CATEGORIES.find((c) => c.id === cmd?.category);
    let html = `
      <div class="form-section">${cat?.name || ""} · ${escapeHtml(cmd?.name || step.commandId)}</div>
      <div class="muted" style="margin-bottom:12px">${escapeHtml(cmd?.description || "")}</div>
      <div class="form-row">
        <label>命令 ID</label>
        <input value="${escapeHtml(step.commandId)}" disabled />
      </div>
      <div class="form-row">
        <label>启用</label>
        <select id="p-enabled">
          <option value="true" ${step.enabled !== false ? "selected" : ""}>启用</option>
          <option value="false" ${step.enabled === false ? "selected" : ""}>禁用</option>
        </select>
      </div>
    `;

    /** 自动生成输入框填写说明（按字段 key/label 模式） */
    /** label 带默认值：如「执行前等待(ms) 默认500」 */
    function fieldLabel(p) {
      if (p.type === "number" && p.default !== undefined && p.default !== null && p.default !== "") {
        return `${p.label} 默认${p.default}`;
      }
      return p.label;
    }
    function fieldHint(p) {
      if (p.hint) return p.hint; // 手动指定优先
      const k = String(p.key || "").toLowerCase();
      const lab = String(p.label || "");
      // var/outputVar
      if (/^(var|outputvar|varname)$/.test(k)) return "💡 变量名：后续命令用 变量名 直接引用";
      // url
      if (k === "url") return '💡 网址：变量名直接引用，& 拼接；"..." = 纯文本';
      // text/content/message
      if (/^(text|content|message|msg)$/.test(k)) return '💡 文本：变量名直接引用，& 拼接；"..." = 纯文本';
      // selector/element/target
      if (/^(selector|target|element|container|nextpage|scrollcontainer)$/.test(k)) return "💡 点「◎ 自动拾取」在网页上点选元素";
      // browser
      if (k === "browser") return "💡 浏览器变量名（如 browser1）";
      // path/file/dir
      if (/(path|file|dir|folder|src|dst|out|img|image|template)/.test(k) && p.type !== "number") return "💡 文件路径：可手输或点 📂 选择；支持通配符 *.xlsx ?ab";
      // tabText
      if (k === "tabtext") return "💡 标签页标题中的文字（如「订单管理」「百度」）";
      // sql
      if (k === "sql" || k === "sqls") return '💡 SQL：变量名直接引用，& 拼接；"..." = 纯文本';
      // timeout/wait/delay（根据 label 判断单位：ms=毫秒，秒=秒）
      if (/(timeout|wait|delay|interval|sec|seconds)/.test(k) && p.type === "number") {
        const lab2 = String(p.label || "");
        if (lab2.includes("毫秒") || lab2.includes("ms")) return "💡 时间（毫秒），默认 " + (p.default ?? 500);
        return "💡 时间（秒），默认 " + (p.default ?? 30);
      }
      // name/id/key
      if (/^(name|id|key|varname|outputvar)$/.test(k)) return "💡 名称标识（字母/数字/下划线）";
      // password
      if (p.type === "password") return "💡 密码：内容不写入日志";
      // conditions
      if (k === "conditions") return '💡 过滤条件：如 [{col:名称,op:==,value:值}] 或 "col=val && col2~关键词"';
      // code/script
      if (/(code|script|expr|expression)$/.test(k)) return '💡 代码/表达式：支持变量名引用、& 拼接';
      // retry
      if (/retry/.test(k) && p.type === "number") return "💡 重试次数";
      // generic hint based on label
      if (lab && p.type === "text") return "💡 " + lab + "：支持变量名引用、& 拼接；双引号 \"...\" = 纯文本不展开";
      return null;
    }

    for (const p of (cmd?.inputs || []).filter(Boolean)) {
      const val = step.inputs?.[p.key];
      if (p.type === "element") {
        const EP = global.ElementPicker;
        const elObj = EP?.normalizeElement(val);
        const empty = EP?.isEmptyElement(elObj);
        const desc = empty ? "未拾取元素" : EP.describeElement(elObj);
        const strat = elObj?.strategy || "";
        const extras = [];
        if (elObj?.kind) extras.push("类型:" + elObj.kind);
        if (elObj?.match && elObj.match !== "first") extras.push("匹配:" + elObj.match);
        if (elObj?.nth > 1) extras.push("nth=" + elObj.nth);
        if (elObj?.frame) extras.push("frame:" + elObj.frame);
        if (elObj?.bbox) extras.push(`区域 ${elObj.bbox.w}×${elObj.bbox.h}`);
        if (elObj?.custom?.length) extras.push("自定义×" + elObj.custom.filter((c) => c.enabled !== false).length);
        const attrChips = Object.entries(elObj?.attrs || {})
          .slice(0, 8)
          .map(([k, val]) => `<span class="el-attr">${escapeHtml(k)}="${escapeHtml(String(val).slice(0, 24))}"</span>`)
          .join("");
        const isTpl =
          /忘记密码|username|password|ShopDemo/i.test(
            [elObj?.text, elObj?.name, elObj?.css, elObj?.xpath, elObj?.value].join(" ")
          );
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <div class="el-field ${empty ? "empty" : ""}" data-el-field="${p.key}">
              <div class="el-field-head">
                <span class="el-badge ${empty ? "" : "ok"}">${empty ? "未拾取" : escapeHtml(strat)}</span>
                <span class="el-name">${escapeHtml(elObj?.name || "")}</span>
              </div>
              <div class="el-desc" title="${escapeHtml(elObj?.value || elObj?.css || "")}">${escapeHtml(desc)}</div>
              ${isTpl ? `<div class="el-warn">⚠ 该元素疑似来自示例数据，请在真实目标网页点「◎ 自动拾取」重新选取</div>` : ""}
              ${attrChips ? `<div class="el-attrs">${attrChips}</div>` : ""}
              ${extras.length ? `<div class="el-extras">${extras.map((e) => `<span>${escapeHtml(e)}</span>`).join("")}</div>` : ""}
              <div class="el-field-actions">
                <select class="btn sm" data-el-pickmode title="拾取模式（全局生效）" style="padding:2px 4px;font-size:11px">
                  <option value="dblclick">🖱️ 双击</option>
                  <option value="coord">📍 坐标</option>
                  <option value="selector">🔍 选择器</option>
                  <option value="browse">📋 浏览</option>
                </select>
                <select class="btn sm" data-el-browsel title="拾取浏览器（点击切换）" style="padding:2px 4px;font-size:11px">
                  <option value="auto">🖥 自动</option>
                  <option value="qax">🖥 奇安信</option>
                  <option value="360">🖥 360</option>
                </select>
                <button type="button" class="btn sm primary" data-el-pick="${p.key}">${empty ? "◎ 自动拾取" : "重新拾取"}</button>
                <button type="button" class="btn sm" data-el-edit="${p.key}" ${empty ? "disabled" : ""}>✎ 编辑</button>
                <button type="button" class="btn sm" data-el-validate="${p.key}" ${empty ? "disabled" : ""}>✓ 校验</button>
                <button type="button" class="btn sm ghost" data-el-clear="${p.key}" ${empty ? "disabled" : ""}>清空</button>
                <button type="button" class="btn sm ghost" data-el-lib-pick="${p.key}" title="从元素库选择已有元素">📚 元素库</button>
              </div>
              <div class="el-auto-hint">自动按命令类型匹配最佳策略</div>
              <div class="el-validate" data-el-vbox="${p.key}"></div>
              <div class="el-shot" data-el-shot="${p.key}"></div>
            </div>
          </div>`;
        continue;
      }
      if (p.key === "value" && step.commandId === "excel.write") {
        // E3 · 值/公式：消息字段 + fx 公式构建器（须在 message 分支前）
        const raw = String(val ?? "");
        const previewText = previewMessage(raw, currentVarMap());
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}</label>
            <div class="xl-wrap">
              <textarea data-pkey="${p.key}" data-msg="1" placeholder="值或公式（= 开头为公式）">${escapeHtml(raw)}</textarea>
              ${varPickBtn(p)}
              <button type="button" class="btn sm" data-xl-fx="1" title="公式构建器">ƒ</button>
            </div>
            <div class="msg-preview" data-msg-preview="${p.key}">预览 → ${escapeHtml(previewText)}</div>
          </div>`;
        continue;
      }
      if ((p.key === "sql" || p.key === "sqls") && step.commandId && step.commandId.startsWith("db.")) {
        // DB9/DB10/DB20 · SQL 字段：消息 + 🕘 历史 + 🗂 表结构 + ▶ 运行器（须在 message 分支前）
        const raw = String(val ?? "");
        const previewText = previewMessage(raw, currentVarMap());
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}</label>
            <div class="xl-wrap">
              <textarea data-pkey="${p.key}" data-msg="1" placeholder="SQL（支持变量名）">${escapeHtml(raw)}</textarea>
              ${varPickBtn(p)}
              <button type="button" class="btn sm" data-sqh-open="${p.key}" title="SQL 历史 / 收藏">🕘</button>
              <button type="button" class="btn sm" data-db-browse="1" data-dbb-mode="sql" data-dbb-target="${p.key}" title="浏览表结构 / 生成 SELECT">🗂</button>
              <button type="button" class="btn sm primary" data-sqr-open="${p.key}" title="SQL 运行器">▶</button>
            </div>
            <div class="msg-preview" data-msg-preview="${p.key}">预览 → ${escapeHtml(previewText)}</div>
          </div>`;
        continue;
      }
      if (p.type === "message") {
        const raw = String(val ?? "");
        const previewText = previewMessage(raw, currentVarMap());
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <textarea data-pkey="${p.key}" data-msg="1" placeholder="例：标题=firstTitle 或 纯文本用双引号">${escapeHtml(raw)}</textarea>
            <div class="msg-hint">
              变量：<select data-msg-var="${p.key}"><option value="">插入变量…</option></select>
            </div>
            <div class="msg-preview" data-msg-preview="${p.key}">预览 → ${escapeHtml(previewText)}</div>
          </div>`;
        continue;
      }
      if (p.type === "scrapeFields") {
        const fields = Array.isArray(val) ? val : [];
        const EP = global.ElementPicker;
        html += `
          <div class="form-row" style="margin-bottom:8px">
            <label>🌐 抓取浏览器（手工选择）</label>
            <div style="display:flex;gap:6px;align-items:center">
              <select id="scrape-browser-type" style="width:90px" title="浏览器类型">
                <option value="chrome">Chrome</option>
                <option value="edge">Edge</option>
                <option value="firefox">Firefox</option>
                <option value="360">360</option>
                <option value="qax">奇安信</option>
              </select>
              <select id="scrape-browser-sel" style="flex:1" title="浏览器会话（手动选择）">
                <option value="">手动选择会话</option>
              </select>
              <button type="button" class="btn sm" id="scrape-browser-refresh" title="刷新会话列表">🔄</button>
            </div>
            <div style="display:flex;gap:6px;margin-top:4px">
              <button type="button" class="btn sm primary" id="scrape-browser-bind" title="点击后切换到目标浏览器窗口，3秒内自动识别" style="flex:1">◎ 手工拾取窗口</button>
            </div>
            <div class="xl-hint" id="scrape-browser-hint" style="margin-top:4px;font-size:10px">点「手工拾取窗口」后切换到目标浏览器，3秒内自动识别</div>
          </div>
            <label>${escapeHtml(p.label)}</label>
            <div class="sf-wrap" data-sf-wrap="${p.key}">
              ${fields.map((f, i) => {
                const elObj = f.selector ? EP?.normalizeElement(f.selector) : null;
                const empty = !elObj || EP?.isEmptyElement(elObj);
                const desc = empty ? "未拾取" : EP.describeElement(elObj);
                return `
                <div class="sf-row" data-sf-i="${i}">
                  <div class="sf-row-head">
                    <input class="sf-name" data-sf-name="${i}" value="${escapeHtml(f.name || "")}" placeholder="字段名" />
                    <select class="sf-kind" data-sf-kind="${i}">
                      ${["text", "href", "src", "html", "value", "attr"].map((k) => `<option ${f.kind === k ? "selected" : ""}>${k}</option>`).join("")}
                    </select>
                    <button type="button" class="btn sm ghost" data-sf-del="${i}" title="删除字段">✕</button>
                  </div>
                  ${f.kind === "attr" ? `<input class="sf-attr" data-sf-attr="${i}" value="${escapeHtml(f.attr || "")}" placeholder="属性名，如 data-sku" />` : ""}
                  <div class="sf-el ${empty ? "empty" : ""}">
                    <span class="el-badge ${empty ? "" : "ok"}">${empty ? "未拾取" : "el"}</span>
                    <span class="sf-el-desc">${escapeHtml(desc)}</span>
                    <button type="button" class="btn sm primary" data-sf-pick="${i}">◎ 拾取</button>
                    <button type="button" class="btn sm ghost" data-sf-clear="${i}" ${empty ? "disabled" : ""}>清空</button>
                  </div>
                  <input class="sf-regex" data-sf-regex="${i}" value="${escapeHtml(f.regex || "")}" placeholder="正则提取（可选，取捕获组1）" />
                </div>`;
              }).join("")}
              <div class="sf-actions">
                <button type="button" class="btn sm" data-sf-add="${p.key}">+ 添加字段</button>
                <button type="button" class="btn sm primary" data-sf-preview="${p.key}">▶ 抓取预览</button>
                <button type="button" class="btn sm" data-sf-wizard="1">🧙 向导</button>
              </div>
              <div class="sf-preview" data-sf-pbox="${p.key}"></div>
            </div>
          </div>`;
        continue;
      }
      if (p.type === "ifBranches") {
        // I2 · IF / ELSE IF / ELSE 分支卡片
        const branches = Array.isArray(val) ? val : [];
        const hasElse = step.inputs?.hasElse === true || step.inputs?.hasElse === "true";
        const elseSteps = Array.isArray(step.inputs?.elseSteps) ? step.inputs.elseSteps : [];
        const CE = global.CondEngine;
        const vars = currentVarMap();
        const condPreview = (cond) => {
          if (!CE) return "";
          const r = CE.evaluate(cond, vars);
          return r.ok
            ? `<span class="ifc-eval ${r.result ? "ok" : ""}">${r.result ? "✓ 真" : "✗ 假"}</span>`
            : `<span class="ifc-eval warn">⚠ ${escapeHtml(r.error || "解析失败")}</span>`;
        };
        const bodySummary = (steps, label) => {
          const n = (steps || []).length;
          return `<div class="ifc-body-hint">${label} · ${n} 步${n ? "：" + escapeHtml((steps[0] && findCommand(steps[0].commandId)?.name) || "") : ""}</div>`;
        };
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}</label>
            <div class="ifc-wrap">
              ${branches.map((br, i) => `
                <div class="ifc-card" data-ifc="${i}">
                  <div class="ifc-head">
                    <span class="ifc-kw">${i === 0 ? "IF" : "ELSE IF"}</span>
                    <input class="ifc-cond" data-ifc-cond="${i}" value="${escapeHtml(br.condition || "")}" placeholder="条件，如 \price>100" />
                    <button type="button" class="btn sm" data-ifc-fx="${i}" title="条件构建器">⚙</button>
                    <button type="button" class="btn sm ghost" data-ifc-up="${i}" ${i === 0 ? "disabled" : ""}>↑</button>
                    <button type="button" class="btn sm ghost" data-ifc-down="${i}" ${i === branches.length - 1 ? "disabled" : ""}>↓</button>
                    <button type="button" class="btn sm ghost" data-ifc-del="${i}" title="删除分支">✕</button>
                  </div>
                  <div class="ifc-eval-row">${condPreview(br.condition)}</div>
                  ${bodySummary(br.steps, "执行体")}
                  <div class="ifc-body-actions">
                    <button type="button" class="btn sm" data-ifc-addstep="${i}">+ 添加步骤</button>
                  </div>
                </div>
              `).join("")}
              ${branches.length === 0 ? `<div class="muted" style="padding:8px">还没有分支，点下方添加 IF</div>` : ""}
              <div class="ifc-actions">
                <button type="button" class="btn sm primary" data-ifc-add="${p.key}">${branches.length ? "+ 添加 Else If" : "+ 添加 IF"}</button>
              </div>

              <div class="ifc-else-toggle">
                <label class="ifc-check">
                  <input type="checkbox" data-ifc-haselse="1" ${hasElse ? "checked" : ""} />
                  启用 ELSE（以上条件都不满足时执行）
                </label>
              </div>
              ${hasElse ? `
                <div class="ifc-card ifc-else">
                  <div class="ifc-head"><span class="ifc-kw">ELSE</span></div>
                  ${bodySummary(elseSteps, "执行体")}
                  <div class="ifc-body-actions">
                    <button type="button" class="btn sm" data-ifc-addstep="else">+ 添加步骤</button>
                  </div>
                </div>
              ` : ""}
            </div>
          </div>`;
        continue;
      }
      if (p.type === "wbSelect") {
        // E2 · 工作簿下拉（下拉+可手输；流程内 open 变量 ∪ 运行中簿）
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <div class="xl-wrap">
              <select class="xl-sel" data-pkey="${p.key}" data-wb-sel="1"></select>
              <input class="xl-input" data-pkey="${p.key}" data-wb-edit="1" value="${escapeHtml(val ?? "")}" placeholder="工作簿变量名（如 mywb）" />
            </div>
            ${xlOwnerHintHtml("open", val)}
          </div>`;
        continue;
      }
      if (p.type === "docSelect") {
        // W · Word 文档下拉（流程内 open/create 变量）
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <div class="xl-wrap">
              <select class="xl-sel" data-pkey="${p.key}" data-doc-sel="1"></select>
              <input class="xl-input" data-pkey="${p.key}" data-doc-edit="1" value="${escapeHtml(val ?? "")}" placeholder="文档变量名（如 doc1）" />
            </div>
            ${xlOwnerHintHtml("doc", val)}
          </div>`;
        continue;
      }
      if (p.type === "pptSelect") {
        // P · PPT 演示文稿下拉（流程内 open/create 变量）
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <div class="xl-wrap">
              <select class="xl-sel" data-pkey="${p.key}" data-ppt-sel="1"></select>
              <input class="xl-input" data-pkey="${p.key}" data-ppt-edit="1" value="${escapeHtml(val ?? "")}" placeholder="演示文稿变量名（如 ppt1）" />
            </div>
            ${xlOwnerHintHtml("ppt", val)}
          </div>`;
        continue;
      }
      if (p.type === "sheetSelect") {
        // E2 · 工作表下拉（默认 Sheet1）
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}</label>
            <div class="xl-wrap">
              <select class="xl-sel" data-pkey="${p.key}" data-sheet-sel="1"></select>
              <input class="xl-input" data-pkey="${p.key}" data-sheet-edit="1" value="${escapeHtml(val ?? "Sheet1")}" placeholder="Sheet1" />
            </div>
          </div>`;
        continue;
      }
      if (p.type === "appSelect") {
        // E-link · 应用变量下拉（流程内 launch 变量 ∪ 运行中会话）
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}</label>
            <div class="xl-wrap">
              <select class="xl-sel" data-pkey="${p.key}" data-app-sel="1"></select>
              <input class="xl-input" data-pkey="${p.key}" data-app-edit="1" value="${escapeHtml(val ?? "xlapp")}" placeholder="应用变量名（如 xlapp）" />
            </div>
            ${xlOwnerHintHtml("launch", val)}
          </div>`;
        continue;
      }
      if (p.type === "llmProfile") {
        // LLM · 模型接口配置（与 AI 编排一致：下拉 + 预设快捷新建 + 📝 管理）
        html += `
          <div class="form-row">
            <label>${escapeHtml(fieldLabel(p))}${p.required ? " *" : ""}</label>
            <div class="xl-wrap">
              <select class="xl-sel" data-pkey="${p.key}" data-llm-sel="1">
                <option value="">（选择模型接口配置）</option>
              </select>
              <button type="button" class="btn sm" data-llm-new="1" title="快速新建模型（预设）">＋</button>
              <button type="button" class="btn sm" data-llm-manage="1" title="打开模型接口配置管理器">📝</button>
          <button type="button" class="btn sm" data-llm-lib="1" title="大模型库管理">🌐 库</button>
            </div>
            ${fieldHint(p) && p.type !== "number" ? `<div class="sw-muted" style="font-size:11px;margin:-2px 0 4px 0;line-height:1.5">${escapeHtml(fieldHint(p))}</div>` : ""}
          </div>
          <div class="llm-preset-panel" data-llm-preset-panel="${p.key}" style="display:none;margin:4px 0 8px 0;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-panel)">
            <div style="font-size:11px;font-weight:700;margin-bottom:8px">选择模型预设</div>
            <div class="llm-preset-grid" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">
              ${[
                ["deepseek","DeepSeek","https://api.deepseek.com/v1",["deepseek-chat","deepseek-reasoner","deepseek-coder"]],
                ["openai","OpenAI","https://api.openai.com/v1",["gpt-4o-mini","gpt-4o","gpt-4.1","gpt-4.1-mini","gpt-4.1-nano","o4-mini"]],
                ["qwen","通义千问","https://dashscope.aliyuncs.com/compatible-mode/v1",["qwen-turbo","qwen-plus","qwen-max","qwen-long","qwen3-32b","qwen3-235b-a22b"]],
                ["kimi","Kimi (Moonshot)","https://api.moonshot.cn/v1",["moonshot-v1-8k","moonshot-v1-32k","moonshot-v1-128k","kimi-latest","moonshot-v1-auto"]],
                ["glm","智谱 GLM","https://open.bigmodel.cn/api/paas/v4",["glm-4-flash","glm-4-plus","glm-4-air","glm-4-airx","glm-4-long","glm-4-flashx"]],
                ["mimo","小米 MiMo","https://api.xiaomimimo.com/v1",["mimo-v2.6-pro","mimo-v2.6-flash","mimo-v2.6-lite","mimo-7b-rl","mimo-7b-sft"]],
                ["ollama","Ollama (本地)","http://localhost:11434/v1",["qwen2.5:7b","qwen2.5:14b","qwen2.5:32b","deepseek-r1:7b","llama3.2:latest","mistral:7b"]],
              ].map(([id,name,url,models]) => `<button type="button" class="btn sm" data-preset-id="${id}" data-preset-name="${name}" data-preset-url="${url}" data-preset-models="${models.join(",")}" style="font-size:11px;padding:4px 10px">${name}</button>`).join("")}
            </div>
            <div class="llm-preset-form" style="display:none">
              <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px">
                <span style="font-size:11px;width:60px">Base URL</span>
                <input class="xl-input llm-preset-url" placeholder="API 地址（可修改）" style="flex:1;font-size:11px" />
              </div>
              <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px">
                <span style="font-size:11px;width:60px">模型</span>
                <select class="xl-sel llm-preset-model-sel" style="flex:1"></select>
                <input class="xl-input llm-preset-model-custom" placeholder="自定义模型名" style="display:none;flex:1;font-size:11px" />
              </div>
              <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px">
                <span style="font-size:11px;width:60px">API Key</span>
                <input class="xl-input llm-preset-key" type="password" placeholder="输入 API Key" style="flex:1;font-size:11px" />
              </div>
              <div style="display:flex;gap:6px;margin-top:8px">
                <button type="button" class="btn sm llm-preset-save" style="font-size:11px;padding:4px 12px;background:#409eff;color:#fff;border:none">保存配置</button>
                <button type="button" class="btn sm llm-preset-test" style="font-size:11px;padding:4px 12px">测试</button>
                <button type="button" class="btn sm llm-preset-cancel" style="font-size:11px;padding:4px 12px">取消</button>
              </div>
              <div class="llm-preset-msg" style="font-size:11px;margin-top:6px;color:var(--text-muted)"></div>
            </div>
          </div>`;
        continue;
      }
      if (p.type === "dbSelect") {
        // DB · 连接变量下拉（引用 db.connect 输出变量 ${name}）
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <div class="xl-wrap">
              <select class="xl-sel" data-pkey="${p.key}" data-db-sel="1"></select>
              <input class="xl-input" data-pkey="${p.key}" data-db-edit="1" value="${escapeHtml(val ?? "")}" placeholder="连接变量引用（如 db1）" />
            </div>
            ${dbOwnerHintHtml(val)}
          </div>`;
        continue;
      }
      if (step.commandId === "db.connect" && p.key === "var") {
        // DB1 · 连接变量名 +「⚙ 连接配置」可视化入口
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <div class="xl-wrap">
              <input class="xl-input" data-pkey="${p.key}" value="${escapeHtml(val ?? "db1")}" placeholder="连接变量名（如 db1）" />
              <button type="button" class="btn sm" data-db-cfg="1" title="可视化连接配置">⚙ 连接配置</button>
              <button type="button" class="btn sm" data-db-browse="1" title="浏览表结构">🗂</button>
            </div>
          </div>`;
        continue;
      }
      if (p.key === "table" && step.commandId && (step.commandId === "db.listColumns" || step.commandId === "db.listIndexes")) {
        // DB10 · 表名字段带 🗂 浏览器
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <div class="xl-wrap">
              <input class="xl-input" data-pkey="${p.key}" value="${escapeHtml(val ?? "")}" placeholder="表名" />
              <button type="button" class="btn sm" data-db-browse="1" data-dbb-mode="table" data-dbb-target="${p.key}" title="浏览表结构并选用">🗂</button>
            </div>
          </div>`;
        continue;
      }
      if (p.key === "cell" && step.commandId && String(step.commandId).startsWith("excel.")) {
        // E3 · 单元格字段带「从表中拾取」
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}</label>
            <div class="xl-wrap">
              <input class="xl-input" data-pkey="${p.key}" value="${escapeHtml(val ?? "A1")}" placeholder="A1 或 A1:D10" />
              <button type="button" class="btn sm" data-xl-pick="${p.key}" title="从表中拾取单元格">📍</button>
            </div>
          </div>`;
        continue;
      }
      if (p.type === "browser") {
        // 绑定状态：显示绑定结果 + 自动绑定/手动拾取按钮（无重复下拉）
        let desc = "未绑定";
        let boundOk = false;
        try {
          const j = typeof val === "object" && val ? val : (val ? JSON.parse(val) : null);
          if (j && (j.title != null || j.port || j.ext)) {
            desc = j.ext
              ? `✅ 扩展桥 · ${String(j.title || j.url || "").slice(0, 40)}`
              : `✅ CDP ${j.port || ""} · ${String(j.title || j.url || "").slice(0, 36)}`;
            boundOk = true;
          }
        } catch (_) {}
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}</label>
            <div class="xl-wrap" style="align-items:center">
              <span class="el-badge ${boundOk ? "ok" : ""}" style="flex:1;font-size:11px;padding:4px 8px">${escapeHtml(desc)}</span>
              <button type="button" class="btn sm primary" data-br-auto="${p.key}" title="按浏览器类型自动绑定">🔗 绑定</button>
              <button type="button" class="btn sm" data-br-pick="${p.key}" title="手动拾取浏览器窗口">🖐</button>
              <button type="button" class="btn sm ghost" data-br-clear="${p.key}" title="清除绑定">✕</button>
            </div>
          </div>`;
        continue;
      }
      if (p.type === "file") {
        // 文件路径字段：📂 浏览对话框（open=选文件 / save=另存）
        const fMode = p.fileMode === "save" ? "save" : p.fileMode === "dir" ? "dir" : "open";
        // 图片文件 + 测量命令 → 📷 预览识别按钮

        // 按命令族推断文件类型过滤器（PDF/图片/Excel/DB），不再一律 Excel
        const cmdId = step && step.commandId ? step.commandId : "";
        const isImgFile = (cmdId && (cmdId.startsWith("measure.") || cmdId.startsWith("image.") || cmdId === "ocr.image")) && p.key === "image";
        let fkind = "any";
        if (p.fileFilter) fkind = p.fileFilter; // schema 显式指定过滤器优先
        else if (cmdId.startsWith("pdf.")) fkind = "pdf";
        else if (cmdId.startsWith("image.") || cmdId === "ocr.image" || cmdId === "ocr.capture" || cmdId === "sys.screenshot") fkind = "image";
        else if (cmdId === "excel.toPdf") fkind = "pdf";
        else if (cmdId.startsWith("word.")) fkind = "word";
        else if (cmdId.startsWith("ppt.")) fkind = "ppt";
        else if (cmdId.startsWith("excel.")) fkind = "excel";
        else if (cmdId.startsWith("db.")) fkind = "db";
        else if (cmdId.startsWith("mail.")) fkind = "any";
        else if (cmdId.startsWith("img.")) fkind = "image";
        else if (cmdId === "cyocr.image") fkind = "image";
        else if (cmdId === "cyocr.pdf") fkind = "pdf";
        // 图像模板字段（img.* 的 image）：额外挂 📷 屏幕框选取模板
        const isTplField = p.key === "image" && (cmdId.startsWith("img.") || fkind === "image");
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <div class="xl-wrap">
              <input class="xl-input" data-pkey="${p.key}" value="${escapeHtml(val ?? "")}" placeholder="${fMode === "save" ? "保存路径（可手输）" : fMode === "dir" ? "目录路径（可手输）" : "文件路径（可手输）"}" />
              ${isTplField ? `<button type="button" class="btn sm" data-tpl-pick="${p.key}" title="屏幕框选取模板（拖框或双击选区域）">📷</button>` : ""}
              ${isImgFile ? `<button type="button" class="btn sm" data-img-preview="${p.key}" title="预览图片并识别">📷</button>` : ""}
              <button type="button" class="btn sm" data-file-pick="${p.key}" data-file-mode="${fMode}" data-fkind="${fkind}" title="${fMode === "save" ? "选择保存位置" : fMode === "dir" ? "选择目录" : "浏览选择文件"}">📂</button>
            </div>
          </div>`;
        continue;
      }
      if (p.key === "value" && step.commandId === "excel.write") {
        // E3 · 值/公式：消息字段 + fx 公式构建器
        const raw = String(val ?? "");
        const previewText = previewMessage(raw, currentVarMap());
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}</label>
            <div class="xl-wrap">
              <textarea data-pkey="${p.key}" data-msg="1" placeholder="值或公式（= 开头为公式）">${escapeHtml(raw)}</textarea>
              <button type="button" class="btn sm" data-xl-fx="1" title="公式构建器">ƒ</button>
            </div>
            <div class="msg-preview" data-msg-preview="${p.key}">预览 → ${escapeHtml(previewText)}</div>
          </div>`;
        continue;
      }
      if (p.type === "hotkey") {
        const hk = String(val ?? p.default ?? "Ctrl+C");
        const isCustom = hk === "__custom__" || (!(p.options || []).includes(hk) && hk !== "__custom__");
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <select data-pkey="${p.key}" data-hotkey-select="1">
              ${(p.options || []).map((o) => {
                const label = o === "__custom__" ? "自定义…" : o;
                return `<option value="${escapeHtml(o)}" ${hk === o ? "selected" : ""}>${escapeHtml(label)}</option>`;
              }).join("")}
              ${hk && !(p.options || []).includes(hk) ? `<option value="${escapeHtml(hk)}" selected>${escapeHtml(hk)}</option>` : ""}
            </select>
            <input data-pkey="${p.key}" data-hotkey-custom="1" class="hotkey-custom ${isCustom ? "" : "hidden"}"
                   placeholder="例如 Ctrl+Shift+P" value="${isCustom && hk !== "__custom__" ? escapeHtml(hk) : ""}" />
          </div>`;
        continue;
      }
      if (p.type === "enum") {
        // 下拉选项：值不在列表时保留自定义值，避免静默丢值
        const opts = Array.isArray(p.options) ? p.options.slice() : [];
        const valStr = val == null ? "" : String(val);
        if (valStr && !opts.includes(valStr)) opts.unshift(valStr);
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}${p.required ? " *" : ""}</label>
            <select data-pkey="${p.key}">
              ${opts.map((o) => `<option ${valStr === o ? "selected" : ""}>${escapeHtml(o)}</option>`).join("")}
            </select>
          </div>`;
      } else if (p.type === "bool") {
        html += `
          <div class="form-row">
            <label>${escapeHtml(p.label)}</label>
            <select data-pkey="${p.key}">
              <option value="true" ${val === true || val === "true" ? "selected" : ""}>是</option>
              <option value="false" ${val === false || val === "false" ? "selected" : ""}>否</option>
            </select>
          </div>`;
      } else if (p.type === "textarea") {
        html += `
          <div class="form-row">
            <label>${escapeHtml(fieldLabel(p))}${p.required ? " *" : ""}</label>
            ${fieldHint(p) && p.type !== "number" ? `<div class="sw-muted" style="font-size:11px;margin:-2px 0 4px 0;line-height:1.5">${escapeHtml(fieldHint(p))}</div>` : ""}
            <div class="xl-wrap">
              <textarea data-pkey="${p.key}">${escapeHtml(val ?? "")}</textarea>
              ${varPickBtn(p)}
            </div>
          </div>`;
            } else if (p.type === "fnblock") {
        var fnBlocks = state.main.blocks.filter(function(b) { return b.type === "fnblock"; });
        var fnOpts = '<option value="">（选择函数块）</option>';
        for (var fi = 0; fi < fnBlocks.length; fi++) {
          fnOpts += '<option value="' + escapeHtml(fnBlocks[fi].id) + '"' + (val === fnBlocks[fi].id ? ' selected' : '') + '>' + escapeHtml(fnBlocks[fi].props && fnBlocks[fi].props.name || fnBlocks[fi].type) + '</option>';
        }
        html += '<div class="form-row"><label>' + escapeHtml(fieldLabel(p)) + (p.required ? ' *' : '') + '</label><select class="xl-sel" data-pkey="' + p.key + '">' + fnOpts + '</select></div>';
        continue;
      } else if (p.type === "globalVar") {
        var gvKeys = Object.keys(state.globals || {});
        var gvOpts = '<option value="">（选择全局变量）</option>';
        for (var gi = 0; gi < gvKeys.length; gi++) {
          gvOpts += '<option value="' + escapeHtml(gvKeys[gi]) + '"' + (val === gvKeys[gi] ? ' selected' : '') + '>' + escapeHtml(gvKeys[gi]) + '</option>';
        }
        html += '<div class="form-row"><label>' + escapeHtml(fieldLabel(p)) + (p.required ? ' *' : '') + '</label><select class="xl-sel" data-pkey="' + p.key + '">' + gvOpts + '</select></div>';
        continue;
      } else {
        const isPathText = p.type !== "number" && isTextPathParam(p, step && step.commandId);
        if (isPathText) {
          // 纯文本路径参数：可选 📂 选择按钮（仍可手输 / ${变量}）
          const multi = /^(paths|attachments)$/.test(p.key);
          const fMode = p.key === "dst" || p.key === "out" || /保存|另存|输出/.test(p.label || "") ? "save"
            : /目录/.test(p.label || "") ? "dir" : "open";
          const cmdId = step && step.commandId ? String(step.commandId) : "";
          let fkind = "any";
          if (p.fileFilter) fkind = p.fileFilter; // schema 显式指定过滤器优先
          else if (cmdId.startsWith("pdf.")) fkind = "pdf";
          else if (cmdId.startsWith("image.") || cmdId === "ocr.image") fkind = "image";
          else if (cmdId.startsWith("word.")) fkind = "word";
          else if (cmdId.startsWith("ppt.")) fkind = "ppt";
          else if (cmdId.startsWith("excel.")) fkind = "excel";
          else if (cmdId.startsWith("db.")) fkind = "db";
          else if (cmdId === "cyocr.image") fkind = "image";
          else if (cmdId === "cyocr.pdf") fkind = "pdf";
          html += `
          <div class="form-row">
            <label>${escapeHtml(fieldLabel(p))}${p.required ? " *" : ""}</label>
            ${fieldHint(p) && p.type !== "number" ? `<div class="sw-muted" style="font-size:11px;margin:-2px 0 4px 0;line-height:1.5">${escapeHtml(fieldHint(p))}</div>` : ""}
            <div class="xl-wrap">
              <input data-pkey="${p.key}" type="text" value="${escapeHtml(val ?? "")}" placeholder="${multi ? "多个路径用逗号分隔（可手输/选文件追加）" : "路径（可手输）"}" />
              ${varPickBtn(p)}
              <button type="button" class="btn sm" data-file-pick="${p.key}" data-file-mode="${fMode}" data-fkind="${fkind}"${multi ? ' data-file-multi="1"' : ""} title="${multi ? "选择文件并追加到列表" : fMode === "save" ? "选择保存位置" : fMode === "dir" ? "选择目录" : "浏览选择文件"}">📂</button>
            </div>
          </div>`;
        } else {
          const sug = textEnumSuggestions(p);
          const listId = sug ? `data-enum-sug="${p.key}"` : "";
          // 「浏览器变量」字段（1.12.90）：已绑定会话下拉 + 🖐 窗口拾取绑定
          const isBrowserField = p.key === "browser" && p.type === "text";
          html += `
          <div class="form-row">
            <label>${escapeHtml(fieldLabel(p))}${p.required ? " *" : ""}</label>
            ${fieldHint(p) && p.type !== "number" ? `<div class="sw-muted" style="font-size:11px;margin:-2px 0 4px 0;line-height:1.5">${escapeHtml(fieldHint(p))}</div>` : ""}
            <div class="xl-wrap"${sug ? ` data-enum-wrap="${p.key}"` : ""}>
              <input data-pkey="${p.key}" type="${p.type === "number" ? "number" : p.type === "password" ? "password" : "text"}" value="${escapeHtml(val ?? "")}"${isBrowserField ? ` list="br-sug-${p.key}"` : sug ? ` list="enum-sug-${p.key}"` : ""} placeholder="${isBrowserField ? "浏览器变量名（如 browser1）" : ""}" />
              ${isBrowserField ? `<button type="button" class="btn sm" data-br-quick="${p.key}" title="窗口拾取绑定浏览器（自动回填）">🖐</button>` : ""}
              
              ${p.type !== "number" ? varPickBtn(p) : ""}
              ${sug ? `<button type="button" class="btn sm" data-enum-pick="${p.key}" title="从常用值中选择">▾</button>` : ""}
            </div>
            ${isBrowserField ? `<datalist id="br-sug-${p.key}"></datalist>` : ""}
            ${sug && !isBrowserField ? `<datalist id="enum-sug-${p.key}">${sug.map((o) => `<option value="${escapeHtml(o)}">`).join("")}</datalist>` : ""}
          </div>`;
        }
      }
    }

    // 图像识别 · 识别结果预览（跑一次真实接口，结果就地展示）
    const isVisionCmd = step && step.commandId && (/^baiduocr\./.test(String(step.commandId)) || step.commandId === "cyocr.image");
    if (isVisionCmd) {
      const hasImg = !!(step.inputs && step.inputs.img);
      const snapCmd = /\.snap$/.test(String(step.commandId));
      html += `
        <div class="form-row" style="margin-top:14px">
          <button class="btn" id="ocr-preview-btn" style="width:100%">👁 识别结果预览${snapCmd ? "（将截图）" : hasImg ? "" : "（需先填图片）"}</button>
          <div id="ocr-preview-box" class="xl-hint" style="margin-top:8px;white-space:pre-wrap;max-height:100%;overflow:auto"></div>
        </div>`;
    }

    // 图片合成PDF · 预览排序（1.12.179）
    const isImg2Pdf = step && step.commandId === "pdf.imagesToPdf";
    if (isImg2Pdf) {
      const dirVal = String(step.inputs?.dir || "").trim();
      const pathsVal = String(step.inputs?.paths || "").trim();
      html += `
        <div class="form-row" style="margin-top:14px">
          <button class="btn sm" id="img2pdf-dir-btn" title="选择图片目录">📁 选择目录</button>
          <button class="btn sm" id="img2pdf-files-btn" title="选择多张图片">🖼 选择图片</button>
          
          <button class="btn" id="img2pdf-preview-btn" style="width:100%">🖼 预览图片并排序${dirVal || pathsVal ? "" : "（需先选目录或填路径）"}</button>
          <div id="img2pdf-preview-box" style="margin-top:8px"></div>
        </div>`;
    }

    // 对话框 · 预览（就地弹一次真实对话框，验证文案与变量展开）
    const isDialogCmd = step && step.commandId && /^(sys\.msg|sys\.confirm|sys\.input|sys\.password|sys\.choose|sys\.notify|sys\.progress|sys\.closeDialog|sys\.pickFile|sys\.pickDir)$/.test(String(step.commandId));
    if (isDialogCmd) {
      html += `
        <div class="form-row" style="margin-top:14px">
          <button class="btn" id="dlg-preview-btn" style="width:100%">👁 预览对话框</button>
          <div id="dlg-preview-box" class="xl-hint" style="margin-top:8px;white-space:pre-wrap"></div>
        </div>`;
    }

    // 输出属性展示（问题2修复）：显示命令的输出变量信息
    const isExtCmd = cmd?.engine === "ext";
    const outKey = isExtCmd ? "outputVar" : "var";
    const outVar = step.inputs?.[outKey] || step.inputs?.var || step.inputs?.outputVar || (cmd?.outputVar) || "";
    const outType = isExtCmd ? "扩展输出" : (cmd?.id || "").startsWith("db.") ? "查询结果" : (cmd?.id || "").startsWith("excel.") ? "表格数据" : "结果";
    html += `
      <div class="form-section" style="margin-top:14px">输出属性</div>
      <div class="form-row">
        <label>输出变量</label>
        <div class="xl-wrap">
          <input data-pkey="${outKey}" type="text" value="${escapeHtml(outVar)}" placeholder="结果保存到变量（如 result）" />
          ${varPickBtn({ key: outKey, label: "输出变量" })}
        </div>
      </div>
      <div class="form-row">
        <label>输出类型</label>
        <input value="${escapeHtml(outType)}" disabled />
        <div class="form-row">
          <label>输出变量说明</label>
          <div class="xl-wrap" style="font-size:11px;color:var(--text-2);line-height:1.6">
            <div><code>${outVar}</code> — 识别结果</div>
            <div><code>${outVar}_confidencePercent</code> — 置信度百分比</div>
            <div><code>${outVar}_confidence</code> — 置信度(0-1)</div>
            <div><code>${outVar}_engine</code> — 使用引擎</div>
          </div>
        </div>
      </div>
    `;

    html += `
      <button class="btn danger" id="p-del" style="margin-top:16px;width:100%">删除此步骤</button>
    `;
    dom.propBody.innerHTML = html;

    // ── 变量：{$} 菜单 + 引用校验提示 + 静态面板刷新 ──
    (function () {
      // 注意：stepIndexAtRender 在本函数后部才声明（TDZ）——此处只能用 step.id
      const curId = step.id;
      renderRefHints(curId);
      renderFlowVars();
      if (dom.propBody) dom.propBody.addEventListener("focusin", (e) => {
        const t = e.target;
        if (t && t.dataset && t.dataset.pkey) {
          dom.propBody.querySelectorAll(".var-menu-target").forEach((n) => n.classList.remove("var-menu-target"));
          t.classList.add("var-menu-target");
        }
      });
      if (dom.propBody) dom.propBody.addEventListener("input", (e) => {
        const t = e.target;
        if (t && t.dataset && t.dataset.pkey) renderRefHints(curId);
      });
      dom.propBody.querySelectorAll("[data-var-pick]").forEach((btn) => {
        btn.onclick = () => {
          const key = btn.dataset.varPick;
          const inp = dom.propBody.querySelector(`[data-pkey="${key}"]`);
          openVarMenu(btn, inp, curId);
        };
        // 大模型库管理
        dom.propBody.querySelectorAll("[data-llm-lib]").forEach((btn) => {
          btn.onclick = () => {
            if (typeof LlmLibManager !== "undefined" && LlmLibManager.open) {
              LlmLibManager.open();
            } else {
              toast("大模型库管理器未加载", "warn");
            }
          };
        });
      }
      );
      // 「浏览器变量」下拉：已绑定会话
      (async () => {
        try {
          const fcb = global.flowcraft || window.flowcraft;
          if (!fcb || !fcb.browserListSessions) return;
          const r = await fcb.browserListSessions();
          const items = (r && r.items) || [];
          dom.propBody.querySelectorAll('datalist[id^="br-sug-"]').forEach((dl) => {
            dl.innerHTML = items
              .map((s) => `<option value="${escapeHtml(s.key)}">${escapeHtml(String(s.url || "").slice(0, 60))}</option>`)
              .join("");
          });

      
        } catch (e) {}
      })();

      // \u5168\u5c40\u53d8\u91cf\u4e0b\u62c9\uff1a\u9009\u62e9\u540e\u63d2\u5165\u5230\u5bf9\u5e94\u8f93\u5165\u6846
      (function() {
        var btn1 = document.getElementById("dbg-dropdown-btn");
        var menu1 = document.getElementById("dbg-dropdown-menu");
        if (btn1 && menu1) {
          btn1.onclick = function(e) { e.stopPropagation(); menu1.style.display = menu1.style.display === "none" ? "block" : "none"; };
        }
        var btn2 = document.getElementById("dbg-dropdown-btn2");
        var menu2 = document.getElementById("dbg-dropdown-menu2");
        if (btn2 && menu2) {
          btn2.onclick = function(e) { e.stopPropagation(); menu2.style.display = menu2.style.display === "none" ? "block" : "none"; };
          menu2.querySelectorAll("[data-dbg-cmd]").forEach(function(btn) {
            btn.onclick = function() {
              var cmd = btn.getAttribute("data-dbg-cmd");
              menu2.style.display = "none";
              var targetId = cmd === "clear-bp" ? "dbg-clear-bp" : "dbg-" + cmd;
              var b = document.getElementById(targetId);
              if (b) b.click();
            };
          });
        }
        document.addEventListener("click", function() {
          if (menu1) menu1.style.display = "none";
          if (menu2) menu2.style.display = "none";
        });
      })();
      // 调试控制下拉框
      (function() {
        var btn1 = document.getElementById("dbg-dropdown-btn");
        var menu1 = document.getElementById("dbg-dropdown-menu");
        if (btn1 && menu1) {
          btn1.onclick = function(e) { e.stopPropagation(); menu1.style.display = menu1.style.display === "none" ? "block" : "none"; };
        }
        var btn2 = document.getElementById("dbg-dropdown-btn2");
        var menu2 = document.getElementById("dbg-dropdown-menu2");
        if (btn2 && menu2) {
          btn2.onclick = function(e) { e.stopPropagation(); menu2.style.display = menu2.style.display === "none" ? "block" : "none"; };
          menu2.querySelectorAll("[data-dbg-cmd]").forEach(function(btn) {
            btn.onclick = function() {
              var cmd = btn.getAttribute("data-dbg-cmd");
              menu2.style.display = "none";
              var targetId = cmd === "clear-bp" ? "dbg-clear-bp" : "dbg-" + cmd;
              var b = document.getElementById(targetId);
              if (b) b.click();
            };
          });
        }
        document.addEventListener("click", function() {
          if (menu1) menu1.style.display = "none";
          if (menu2) menu2.style.display = "none";
        });
      })();
      dom.propBody.querySelectorAll("[data-var-sel]").forEach(function(sel) {
        sel.onchange = function() {
          var k = sel.getAttribute("data-var-sel");
          var v = sel.value;
          if (!v) return;
          var inp = dom.propBody.querySelector("[data-pkey=\"" + k + "\"]");
          if (inp) {
            var cur = inp.value || "";
            inp.value = cur + (cur && !cur.endsWith(" ") ? " " : "") + v;
            inp.dispatchEvent(new Event("input", { bubbles: true }));
          }
          sel.value = "";
        };
      });
      // 🖐 窗口拾取绑定浏览器（自动回填）
      
      
    dom.propBody.querySelectorAll("[data-br-quick]").forEach((btn) => {
        btn.onclick = () => {
      const _typeSel = document.querySelector("[data-pkey='" + btn.dataset.brQuick + "-type']");
      const _bType = _typeSel ? _typeSel.value : "";
          const key = btn.dataset.brQuick;
          const cur = findStepSafe(step.id, stepIndexAtRender);
          if (!cur) return;
          if (!beginAstMutation()) return;
          const defaultVar = String((cur.inputs && cur.inputs[key]) || "browser1");
          // 1.12.105 一键直绑（零提示）：失败落回窗口点选
          bindAutoOnce(defaultVar).then((r) => {
            if (r) {
              const c2 = findStepSafe(step.id, stepIndexAtRender);
              if (!c2) return;
              c2.inputs[key] = String(defaultVar || "browser1");
              syncAstToCode();
              renderPropPanel();
              markDirty();
              return;
            }
            pickBrowserThen(defaultVar, (varName) => {
              const c2 = findStepSafe(step.id, stepIndexAtRender);
              if (!c2) return;
              c2.inputs[key] = varName;
            syncAstToCode();
            renderPropPanel();
            markDirty();
            toast(`浏览器变量已设为 ${varName}`, "ok");
            });
          }).catch(() => {});
        };
      });
    })();

    if (isDialogCmd) {
      const pvBtn = dom.propBody.querySelector("#dlg-preview-btn");
      const pvBox = dom.propBody.querySelector("#dlg-preview-box");
      if (pvBtn) pvBtn.onclick = async () => {
        const fc = global.flowcraft || window.flowcraft;
        if (!fc || !fc.rpaExec) { if (pvBox) pvBox.textContent = "当前环境不支持预览（需桌面版）"; return; }
        const cur = findStepSafe(step.id, stepIndexAtRender);
        const ins = (cur && cur.inputs) || step.inputs || {};
        if (pvBox) pvBox.textContent = "弹窗中…（请在对话框中操作）";
        pvBtn.disabled = true;
        try {
          const r = await fc.rpaExec(String(step.commandId), Object.assign({}, ins), currentVarMap() || {});
          let varLine = "";
          if (r && r.vars) {
            const isPwd = String(step.commandId) === "sys.password";
            varLine = "\n" + Object.entries(r.vars).map(([k, v]) => k + " = " + (isPwd ? (v ? '"***"' : '""') : JSON.stringify(v))).join("\n");
          }
          if (pvBox) pvBox.textContent = (r && r.ok ? "✓ " : "✗ ") + ((r && (r.detail || r.error)) || "完成") + varLine;
        } catch (e) {
          if (pvBox) pvBox.textContent = "✗ " + String(e && e.message || e);
        } finally {
          pvBtn.disabled = false;
        }
      };
    }

    if (isVisionCmd) {
      // profile 字段：动态填可选接口配置（datalist）
      (async () => {
        const inp = dom.propBody.querySelector('[data-pkey="profile"]');
        if (!inp) return;
        const fc = global.flowcraft || window.flowcraft;
        if (!fc || !fc.ocrApiList) return;
        try {
          const r = await fc.ocrApiList();
          const names = ((r && r.items) || []).map((p) => p.name).filter(Boolean);
          if (!names.length) return;
          let dl = dom.propBody.querySelector("#ocr-profile-sug");
          if (!dl) {
            dl = document.createElement("datalist");
            dl.id = "ocr-profile-sug";
            dom.propBody.appendChild(dl);
          }
          dl.innerHTML = names.map((n) => `<option value="${escapeHtml(n)}">`).join("");
          inp.setAttribute("list", "ocr-profile-sug");
        } catch (_) {}
      })();
    }
    if (isVisionCmd) {
      const pvBtn = dom.propBody.querySelector("#ocr-preview-btn");
      const pvBox = dom.propBody.querySelector("#ocr-preview-box");
      if (pvBtn) pvBtn.onclick = async () => {
        const fc = global.flowcraft || window.flowcraft;
        if (!fc || !fc.ocrApiPreview) { if (pvBox) pvBox.textContent = "当前环境不支持预览（需桌面版）"; return; }
        const cur = findStepSafe(step.id, stepIndexAtRender);
        const ins = (cur && cur.inputs) || step.inputs || {};
        const img = String(ins.img || "");
        if (!img && !/\.snap$/.test(String(step.commandId))) {
          if (pvBox) pvBox.textContent = "请先填写图片路径";
          return;
        }
        if (pvBox) pvBox.textContent = "识别中…";
        pvBtn.disabled = true;
        try {
          let task = String(ins.task || "");
          if (!task) {
            const m = String(step.commandId).match(/\.([a-z]+)$/);
            task = m ? m[1] : "text";
          }
          const r = await fc.ocrApiPreview({ profile: ins.profile, task, img, timeout: 30000 });
          if (!r || !r.ok) {
            if (pvBox) pvBox.textContent = "✗ " + ((r && r.error) || "识别失败");
          } else {
            const parts = [];
            if (r.text) parts.push("【文字】\n" + r.text);
            if (r.fields && Object.keys(r.fields).length) parts.push("【字段】\n" + Object.entries(r.fields).map(([k, v]) => k + ": " + (typeof v === "object" ? JSON.stringify(v) : v)).join("\n"));
            if (r.rows && r.rows.length) parts.push("【表格】\n" + r.rows.map((row) => row.join(" | ")).join("\n"));
            if (r.regions && r.regions.length) parts.push("【区域】\n" + r.regions.map((g) => `(${g.x},${g.y},${g.w},${g.h}) ${g.text || ""}`).join("\n"));
            if (pvBox) pvBox.textContent = "✓ " + (r.detail || "识别成功") + (parts.length ? "\n\n" + parts.join("\n\n") : "\n（无内容）");
          }
        } catch (e) {
          if (pvBox) pvBox.textContent = "✗ " + String(e && e.message || e);
        } finally {
          pvBtn.disabled = false;
        }
      };
    }

    // 图片合成PDF · 预览排序事件（1.12.179）
    if (isImg2Pdf) {
      // 1.12.180: browse directory / multi-select images
      const dirBtn = dom.propBody.querySelector("#img2pdf-dir-btn");
      if (dirBtn) dirBtn.onclick = async () => {
        const fc = window.flowcraft || window.api;
        if (!fc || typeof fc.pickFile !== "function") { toast("桌面端未提供文件对话框", "warn"); return; }
        const r = await fc.pickFile({ mode: "dir", title: "选择图片目录" });
        if (r && r.path) {
          const cur = findStepSafe(step.id, stepIndexAtRender);
          if (cur) {
            cur.inputs = Object.assign({}, cur.inputs, { dir: r.path });
            renderPropPanel();
            markDirty();
          }
        }
      };
      const filesBtn = dom.propBody.querySelector("#img2pdf-files-btn");
      if (filesBtn) filesBtn.onclick = async () => {
        const fc2 = window.flowcraft || window.api;
        if (!fc2 || typeof fc2.pickFile !== "function") { toast("桌面端未提供文件对话框", "warn"); return; }
        const r = await fc2.pickFile({ mode: "multi", title: "选择图片（可多选）", filters: [{ name: "图片", extensions: ["jpg", "jpeg", "png", "bmp", "gif", "webp", "tiff"] }] });
        if (r && r.paths && r.paths.length) {
          const cur = findStepSafe(step.id, stepIndexAtRender);
          if (cur) {
            cur.inputs = Object.assign({}, cur.inputs, { paths: r.paths.join("\n") });
            renderPropPanel();
            markDirty();
          }
        }
      };
      const pvBtn = dom.propBody.querySelector("#img2pdf-preview-btn");
      const pvBox = dom.propBody.querySelector("#img2pdf-preview-box");
      if (pvBtn) pvBtn.onclick = () => {
        const cur = findStepSafe(step.id, stepIndexAtRender);
        const ins = (cur && cur.inputs) || step.inputs || {};
        const dirVal = String(ins.dir || "").trim();
        const pathsVal = String(ins.paths || "").trim();
        // 收集图片列表：dir 优先扫描，paths 补充
        let imgList = [];
        if (dirVal && window.flowcraft && flowcraft.listDirImages) {
          // 桌面版：扫描目录
          flowcraft.listDirImages(dirVal).then((r) => {
            if (r && r.ok) imgList = r.files.map((f) => f.path);
            renderImg2PdfPreview(imgList, ins, cur);
          });
        } else {
          imgList = pathsVal.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
          renderImg2PdfPreview(imgList, ins, cur);
        }
      };
    }

    function renderImg2PdfPreview(imgList, ins, cur) {
      const pvBox = dom.propBody.querySelector("#img2pdf-preview-box");
      if (!pvBox) return;
      if (!imgList.length) {
        pvBox.innerHTML = '<div class="xl-hint">未找到图片（请选目录或填路径）</div>';
        return;
      }
      pvBox.innerHTML = '<div style="font-size:11px;color:var(--text-muted);margin-bottom:6px">拖拽缩略图调整顺序（' + imgList.length + ' 张）</div>' +
        '<div id="img2pdf-grid" style="display:flex;flex-wrap:wrap;gap:6px">' +
        imgList.map((p, i) => `
          <div class="img2pdf-thumb" draggable="true" data-idx="${i}" style="position:relative;cursor:grab;border:2px solid var(--border);border-radius:6px;overflow:hidden;width:80px;height:60px">
            <img src="${(window.flowcraft && window.flowcraft.pathToFileUrl) ? window.flowcraft.pathToFileUrl(p) : 'file:///' + p.replace(/\\/g, '/')}" style="width:100%;height:100%;object-fit:cover" onerror="this.parentElement.style.opacity='0.3'" />
            <div style="position:absolute;top:2px;left:2px;background:rgba(0,0,0,0.7);color:#fff;font-size:10px;padding:1px 4px;border-radius:3px">${i + 1}</div>
          </div>`).join("") +
        '</div>';
      // 拖拽排序
      const grid = pvBox.querySelector("#img2pdf-grid");
      let dragIdx = null;
      grid.querySelectorAll(".img2pdf-thumb").forEach((el) => {
        el.addEventListener("dragstart", (e) => { dragIdx = Number(el.dataset.idx); e.dataTransfer.effectAllowed = "move"; });
        el.addEventListener("dragover", (e) => { e.preventDefault(); el.style.borderColor = "var(--accent)"; });
        el.addEventListener("dragleave", () => { el.style.borderColor = "var(--border)"; });
        el.addEventListener("drop", (e) => {
          e.preventDefault();
          el.style.borderColor = "var(--border)";
          const dropIdx = Number(el.dataset.idx);
          if (dragIdx === null || dragIdx === dropIdx) return;
          // 移动数组
          const moved = imgList.splice(dragIdx, 1)[0];
          imgList.splice(dropIdx, 0, moved);
          // 更新 paths 字段
          const pathsEl = dom.propBody.querySelector('[data-pkey="paths"]');
          if (pathsEl) {
            pathsEl.value = imgList.join("\n");
            pathsEl.dispatchEvent(new Event("input", { bubbles: true }));
          }
          // 重新渲染
          renderImg2PdfPreview(imgList, ins, cur);
        });
      });
    }

    const stepIndexAtRender = state.editor.steps.findIndex((s) => s.id === step.id);

    $("#p-enabled").onchange = (e) => {
      if (!beginAstMutation({ allowDebug: true })) {
        e.target.value = step.enabled === false ? "false" : "true";
        return;
      }
      const cur = findStepSafe(step.id, stepIndexAtRender);
      if (!cur) return;
      cur.enabled = e.target.value === "true";
      syncAstToCode();
      renderVisual();
    };
    dom.propBody.querySelectorAll("[data-pkey]").forEach((el) => {
      let _debounceTimer = null;
      const apply = () => {
        if (!beginAstMutation({ allowDebug: true })) return;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        const key = el.dataset.pkey;
        const meta = cmd?.inputs?.find((x) => x.key === key);
        let v = el.value;
        if (meta?.type === "number") v = Number(v);
        if (meta?.type === "bool") v = v === "true" || v === true;
        cur.inputs[key] = v;
        // 防抖重绘：避免每次按键都 renderVisual 导致输入框失焦
        clearTimeout(_debounceTimer);
        _debounceTimer = setTimeout(() => {
          syncAstToCode();
          renderVisual();
        }, 150);
      };
      el.addEventListener("input", apply);
      el.addEventListener("change", apply);
    });

        // ── 📷 图片预览识别按钮 ──
    dom.propBody.querySelectorAll("[data-img-preview]").forEach((btn) => {
      btn.onclick = async () => {
        const key = btn.dataset.imgPreview;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        const imgPath = String(cur.inputs && cur.inputs[key] || "");
        if (!imgPath) { toast("请先选择图片文件", "warn"); return; }
        if (!window.ImageIdentifyDialog) { toast("图片识别模块未加载", "err"); return; }
        const result = await window.ImageIdentifyDialog.create(imgPath, {
          mode: cur.inputs.detectMode === "手动框选" ? "region" : "color",
        });
        if (result && cur.inputs) {
          cur.inputs.regionX = result.x;
          cur.inputs.regionY = result.y;
          cur.inputs.regionW = result.w;
          cur.inputs.regionH = result.h;
          syncAstToCode();
          renderVisual();
          renderPropPanel();
          toast("区域已写入: " + result.x + "," + result.y + " " + result.w + "×" + result.h, "ok");
        }
      };
    });

    // ── E3 · 从表中拾取单元格 / fx 公式构建器 ──
    dom.propBody.querySelectorAll("[data-xl-pick]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.xlPick;
        const wbVal = (dom.propBody.querySelector("[data-wb-edit]") || {}).value || "";
        const sheetVal = (dom.propBody.querySelector("[data-sheet-edit]") || {}).value || "Sheet1";
        const inp = dom.propBody.querySelector(`[data-pkey="${key}"]`);
        if (!global.ExcelCellPicker) return;
        ExcelCellPicker.open({
          wb: wbVal,
          sheet: sheetVal,
          title: cmd?.name || "",
          onPick: (addr) => {
            if (!inp) return;
            inp.value = addr;
            inp.dispatchEvent(new Event("change", { bubbles: true }));
            toast(`已选单元格 ${addr}`, "ok");
          },
        });
      };
    });
    dom.propBody.querySelectorAll("[data-xl-fx]").forEach((btn) => {
      btn.onclick = () => {
        const ta = dom.propBody.querySelector('[data-pkey="value"]');
        if (!global.ExcelFormulaBuilder) return;
        ExcelFormulaBuilder.open({
          value: ta ? ta.value : "",
          title: cmd?.name || "",
          onApply: (expr) => {
            if (!ta) return;
            ta.value = expr;
            ta.dispatchEvent(new Event("change", { bubbles: true }));
            toast("已应用公式", "ok");
          },
        });
      };
    });
    // ── DB10 · 🗂 表结构浏览器 ──
    dom.propBody.querySelectorAll("[data-db-browse]").forEach((btn) => {
      btn.onclick = async () => {
        if (!global.DbBrowser) {
          toast("表结构组件未加载", "warn");
          return;
        }
        const mode = btn.dataset.dbbMode || "view";
        const targetKey = btn.dataset.dbbTarget || "";
        // 目标元素在打开时捕获（面板可能重渲染，避免事后 query 扑空）
        const targetEl = targetKey ? dom.propBody.querySelector(`[data-pkey="${targetKey}"]`) : null;
        // 当前 conn：db.connect 步骤用自身 var；其他步骤用 conn 字段
        let conn = "";
        if (step.commandId === "db.connect") {
          const v = dom.propBody.querySelector('[data-pkey="var"]');
          conn = v ? v.value : "";
        } else {
          const c = dom.propBody.querySelector('[data-db-edit]') || dom.propBody.querySelector('[data-pkey="conn"]');
          conn = c ? c.value : "";
        }
        // 已创建连接列表
        let conns = [];
        try {
          if (window.flowcraft && flowcraft.dbList) {
            const r = await flowcraft.dbList();
            if (r && r.ok) conns = r.conns || [];
          }
        } catch (_) {}
        DbBrowser.open({
          conn,
          conns,
          mode,
          table: targetEl ? targetEl.value : "",
          onPickTable: (name) => {
            if (targetEl) {
              targetEl.value = name;
              targetEl.dispatchEvent(new Event("change", { bubbles: true }));
              toast(`已选表 ${name}`, "ok");
            }
          },
          onSql: (sql) => {
            if (targetEl) {
              targetEl.value = sql;
              targetEl.dispatchEvent(new Event("input", { bubbles: true }));
              targetEl.dispatchEvent(new Event("change", { bubbles: true }));
              toast("已生成 SELECT", "ok");
            }
          },
        });
      };
    });
    // ── DB20 · ▶ SQL 运行面板 ──
    dom.propBody.querySelectorAll("[data-sqr-open]").forEach((btn) => {
      btn.onclick = async () => {
        const key = btn.dataset.sqrOpen;
        const ta = dom.propBody.querySelector(`[data-pkey="${key}"]`);
        if (!global.SqlRunner) {
          toast("SQL 运行器未加载", "warn");
          return;
        }
        let conn = "";
        if (step.commandId === "db.connect") {
          const v = dom.propBody.querySelector('[data-pkey="var"]');
          conn = v ? v.value : "";
        } else {
          const c = dom.propBody.querySelector('[data-db-edit]') || dom.propBody.querySelector('[data-pkey="conn"]');
          conn = c ? c.value : "";
        }
        let conns = [];
        try {
          if (window.flowcraft && flowcraft.dbList) {
            const r = await flowcraft.dbList();
            if (r && r.ok) conns = r.conns || [];
          }
        } catch (_) {}
        SqlRunner.open({
          conn,
          conns,
          sql: ta ? ta.value : "",
          onApply: (sql) => {
            if (!ta) return;
            ta.value = sql;
            ta.dispatchEvent(new Event("input", { bubbles: true }));
            ta.dispatchEvent(new Event("change", { bubbles: true }));
            toast("已回填 SQL", "ok");
          },
        });
      };
    });
    // ── DB9 · SQL 历史/收藏面板 ──
    dom.propBody.querySelectorAll("[data-sqh-open]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.sqhOpen;
        const ta = dom.propBody.querySelector(`[data-pkey="${key}"]`);
        if (!global.SqlHistory) {
          toast("SQL 历史组件未加载", "warn");
          return;
        }
        SqlHistory.open({
          value: ta ? ta.value : "",
          onApply: (sql) => {
            if (!ta) return;
            ta.value = sql;
            ta.dispatchEvent(new Event("input", { bubbles: true }));
            ta.dispatchEvent(new Event("change", { bubbles: true }));
            toast("已填入 SQL", "ok");
          },
        });
      };
    });
    // ── DB ·「⚙ 连接配置」可视化弹窗 ──
    const dbCfgBtn = dom.propBody.querySelector("[data-db-cfg]");
    if (dbCfgBtn) {
      dbCfgBtn.onclick = () => {
        if (!global.DbConnect) {
          toast("连接配置组件未加载", "warn");
          return;
        }
        const values = {};
        dom.propBody.querySelectorAll("[data-pkey]").forEach((el) => {
          values[el.dataset.pkey] = el.value;
        });
        DbConnect.open({
          values,
          onApply: (cfg) => {
            if (!beginAstMutation({ allowDebug: true })) return;
            const cur = findStepSafe(step.id, stepIndexAtRender);
            if (!cur) return;
            for (const [k, v] of Object.entries(cfg)) {
              if (v == null) continue;
              cur.inputs[k] = k === "port" ? Number(v) || 0 : v;
              const el = dom.propBody.querySelector(`[data-pkey="${k}"]`);
              if (el) {
                el.value = v;
              }
            }
            syncAstToCode();
            renderVisual();
            toast("连接配置已回填", "ok");
          },
        });
      };
    }
    // ── 枚举建议下拉：▾ 按钮聚焦输入框唤起 datalist ──
    dom.propBody.querySelectorAll("[data-enum-pick]").forEach((btn) => {
      btn.onclick = () => {
        const inp = dom.propBody.querySelector(`[data-pkey="${btn.dataset.enumPick}"]`);
        if (inp) { inp.focus(); inp.click(); }
      };
    });

    // ── 扩展桥连接状态灯（1.12.94 P2）：绑定目标处一眼看出免重启通道是否可用 ──
    (function () {
      const fc = global.flowcraft || window.flowcraft;
      const paint = async () => {
        const badges = dom.propBody.querySelectorAll("[data-ext-conn]");
        if (!badges.length) return;
        let on = false;
        let installed = false;
        try {
          if (fc && typeof fc.extStatus === "function") {
            const st = await fc.extStatus();
            on = !!(st && st.connected);
          }
          if (!on && fc && typeof fc.extBrowsers === "function") {
            try {
              const br = await fc.extBrowsers();
              installed = !!(br && br.ok && (br.items || []).some((x) => x.installed));
            } catch (_) {}
          }
        } catch (e) {}
        badges.forEach((b) => {
          b.dataset.extInstalled = installed ? "1" : "0";
          if (on) {
            b.textContent = "🔌 扩展桥：已连接（免重启可用）";
            b.style.color = "var(--ok, #3fb950)";
            b.style.cursor = "default";
            b.onclick = null;
            b.title = "免重启绑定/拾取/录制通道可用";
          } else if (b.dataset.extInstalled === "1") {
            b.textContent = "🔌 扩展桥：已安装未连接（自动重连中…）";
            b.style.color = "var(--warn, #d29922)";
            b.style.cursor = "pointer";
            b.title = "扩展已在浏览器安装但未连桥——保持浏览器打开，30 秒内自动连上；点此查看详情";
            b.onclick = () => {
              showExtInstallGuide();
            };
          } else {
            b.textContent = "🔌 扩展桥：未连接 · 点此安装（免重启绑定）";
            b.style.color = "var(--warn, #d29922)";
            b.style.cursor = "pointer";
            b.title = "安装「CYAgent 浏览器桥」扩展后可免重启绑定已打开的浏览器";
            b.onclick = () => {
              showExtInstallGuide();
            };
          }
        });
      };
      paint();
      // 轻量轮询：面板还在（状态灯未被重绘掉）就继续报断线/恢复
      const timer = setInterval(() => {
        if (!dom.propBody || !dom.propBody.querySelector("[data-ext-conn]")) {
          clearInterval(timer);
          return;
        }
        paint();
      }, 15000);
    })();

    // ── 绑定目标：🔗 按浏览器类型自动绑定 ──
    dom.propBody.querySelectorAll("[data-br-auto]").forEach((btn) => {
      btn.onclick = async () => {
        const key = btn.dataset.brAuto;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) { toast("步骤已变化，请重新选中", "err"); return; }
        const brType = String((cur.inputs && cur.inputs.browserType) || "qax");
        const varName = String((cur.inputs && cur.inputs.var) || "browser1");
        const fc = global.flowcraft || window.flowcraft;
        if (!fc || typeof fc.browserBindAuto !== "function") {
          toast("当前环境不支持自动绑定（需桌面版）", "warn");
          return;
        }
        toast("正在绑定 " + brType + " ...", "warn");
        try {
          const r = await fc.browserBindAuto({ var: varName, browserType: brType });
          if (r && r.ok) {
            const c2 = findStepSafe(step.id, stepIndexAtRender);
            if (!c2) return;
            c2.inputs[key] = JSON.stringify(
              r.ext
                ? { ext: true, tabId: r.tabId, title: r.title, url: r.url }
                : { port: r.port, tabId: r.tabId, title: r.title, url: r.url }
            );
            syncAstToCode();
            renderPropPanel();
            toast("已绑定：" + (r.title || brType), "ok");
          } else {
            toast("绑定失败：" + (r && r.error || "未找到 " + brType + " 浏览器"), "err");
          }
        } catch (e) {
          toast("绑定失败：" + e.message, "err");
        }
      };
    });

    // ── 绑定目标：🖐 窗口级拾取浏览器（像拾取元素：悬停高亮点选）──
    dom.propBody.querySelectorAll("[data-br-pick]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.brPick;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) {
          toast("步骤已变化，请重新选中后再绑定", "err");
          return;
        }
        if (!beginAstMutation()) return;
        const fc = global.flowcraft || window.flowcraft;
        if (!fc || typeof fc.startLivePick !== "function") {
          toast("当前环境不支持浏览器拾取（需桌面版）", "warn");
          return;
        }
        const varName = String((cur.inputs && cur.inputs.var) || "browser1");
        // 1.12.105 一键直绑（零提示）：失败才落回窗口点选
        const finishAuto = (r) => {
          const c2 = findStepSafe(step.id, stepIndexAtRender);
          if (!c2) return;
          c2.inputs[key] = JSON.stringify(
            r.ext
              ? { ext: true, tabId: r.tabId, title: r.title, url: r.url }
              : { port: r.port, tabId: r.tabId, title: r.title, url: r.url }
          );
          syncAstToCode();
          renderPropPanel();
          markDirty();
        };
        const runWinPick = () => {
          livePick.start({
          key,
          mode: "browserWin",
          commandId: cur.commandId,
          apply: () => {},
          onBrowserWin: async (res) => {
            const c2 = findStepSafe(step.id, stepIndexAtRender);
            if (res.needRestart) {
              // 未开调试端口：扩展绑定（免重启）优先，或「用调试模式重启并绑定」
              const w = res.winInfo || {};
              const hasExt = await (async () => {
                try {
                  const st = await fc.extStatus();
                  return !!(st && st.connected);
                } catch (e) {
                  return false;
                }
              })();
              // 1.12.238 零提示直通：自动绑定（ext优先→restart兜底）
              try {
                if (await tryExtTabBind(varName, () => {}, (j) => {
                  const c3 = findStepSafe(step.id, stepIndexAtRender);
                  if (!c3) { toast("绑定目标未回填（步骤已变化，请重新选中）", "warn"); return; }
                  c3.inputs[key] = JSON.stringify(j);
                  syncAstToCode();
                  renderPropPanel();
                  markDirty();
                })) return;
              } catch (e) {}
              // 无感自动重启绑定
              toast("正在重启浏览器调试模式（登录态保留）…", "warn");
              {
                const rr = await fc.browserRestartBind({ pid: w.pid, title: w.title, url: w.url, exe: w.exe || "", kind: w.kind || "" });
                if (rr && rr.ok) {
                  toast("已用调试模式重启并绑定", "ok");
                  const c3 = findStepSafe(step.id, stepIndexAtRender);
                  if (c3) {
                    c3.inputs[key] = JSON.stringify({ port: rr.bound.port, tabId: null, title: rr.bound.title, url: rr.bound.url || "" });
                    syncAstToCode();
                    renderPropPanel();
                    markDirty();
                  }
                } else {
                  toast((rr && rr.error) || "重启绑定失败", "err");
                }
                return;
              }
            }
            if (res.bound && c2) {
              c2.inputs[key] = JSON.stringify({ port: res.bound.port, tabId: res.bound.tabId, title: res.bound.title, url: res.bound.url });
              syncAstToCode();
              renderPropPanel();
              markDirty();
              toast(`已绑定「${String(res.bound.title || "").slice(0, 16)}」`, "ok");
            }
          },
          fallback: () => {
            toast("拾取浏览器失败，请重试或用「☰ 列表绑定」", "warn");
          },
          });
        };
        bindAutoOnce(varName).then((r) => {
          if (r) finishAuto(r);
          else runWinPick();
        }).catch(() => runWinPick());
      };
    });
    dom.propBody.querySelectorAll("[data-br-clear]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.brClear;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        if (!beginAstMutation()) return;
        cur.inputs[key] = null;
        syncAstToCode();
        renderPropPanel();
        markDirty();
      };
    });
    // ☰ 列表绑定（备用入口）
    dom.propBody.querySelectorAll("[data-br-list]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.brList;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        if (!beginAstMutation()) return;
        if (!global.BrowserPickManager) {
          toast("当前环境不支持浏览器选择（需桌面版）", "warn");
          return;
        }
        BrowserPickManager.open({
          onPick: (t) => {
            const c2 = findStepSafe(step.id, stepIndexAtRender);
            if (!c2) return;
            c2.inputs[key] = JSON.stringify(t);
            syncAstToCode();
            renderPropPanel();
            markDirty();
            toast(`已绑定「${String(t.title || "").slice(0, 16)}」`, "ok");
          },
          onReopen: async (url) => {
            const fc = global.flowcraft || window.flowcraft;
            try {
              await fc.rpaExec("browser.open", { url, headless: "否", var: "browser1" }, {});
              toast("已用调试模式启动，启动后请再点「🖐 拾取浏览器」绑定", "ok");
            } catch (e) {
              toast("启动失败：" + (e && e.message), "err");
            }
          },
        });
      };
    });

    // ── 文件路径字段：📂 浏览对话框 ──
    dom.propBody.querySelectorAll("[data-tpl-pick]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.tplPick;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        const fc = global.flowcraft || window.flowcraft;
        if (!fc || !fc.captureTemplate) {
          toast("当前环境不支持模板拾取（需桌面版）", "warn");
          return;
        }
        if (!beginAstMutation({ allowDebug: true })) return;
        livePick.start({
          key,
          mode: "screen",
          commandId: cur.commandId,
          apply: async (k, el) => {
            const bbox = el && el.bbox;
            if (!bbox) { toast("未框选到区域", "warn"); return; }
            const r = await fc.captureTemplate(bbox);
            if (!r || !r.ok) { toast((r && r.error) || "模板截取失败", "err"); return; }
            const c2 = findStepSafe(step.id, stepIndexAtRender);
            if (!c2) return;
            c2.inputs[k] = r.path;
            syncAstToCode();
            renderPropPanel();
            markDirty();
            toast(`模板已保存：${r.path}`, "ok");
          },
          fallback: () => toast("模板拾取取消", "warn"),
        });
      };
    });
    dom.propBody.querySelectorAll("[data-file-pick]").forEach((btn) => {
      btn.onclick = async () => {
        const key = btn.dataset.filePick;
        const mode = btn.dataset.fileMode === "save" ? "save" : btn.dataset.fileMode === "dir" ? "dir" : "open";
        const fkind = btn.dataset.fkind || "any";
        const inp = dom.propBody.querySelector(`[data-pkey="${key}"]`);
        const fc = global.flowcraft || window.flowcraft;
        if (!fc || typeof fc.pickFile !== "function") {
          toast("桌面端未提供文件对话框", "warn");
          return;
        }
        // 按文件类型给过滤器（PDF/图片/Excel/DB）
        const F = {
          pdf: [
            { name: "PDF 文件", extensions: ["pdf"] },
            { name: "所有文件", extensions: ["*"] },
          ],
          word: [
            { name: "Word 文件", extensions: ["docx", "doc", "rtf"] },
            { name: "所有文件", extensions: ["*"] },
          ],
          ppt: [
            { name: "PPT 文件", extensions: ["pptx", "ppt"] },
            { name: "所有文件", extensions: ["*"] },
          ],
          image: [
            { name: "图片文件", extensions: ["png", "jpg", "jpeg", "gif", "bmp", "webp", "tiff", "tif", "svg", "ico"] },
            { name: "所有文件", extensions: ["*"] },
          ],
          excel: [
            { name: "Excel 文件", extensions: ["xlsx", "xls", "csv", "xlsb"] },
            { name: "所有文件", extensions: ["*"] },
          ],
          db: [
            { name: "数据库文件", extensions: ["db", "sqlite", "sqlite3"] },
            { name: "所有文件", extensions: ["*"] },
          ],
          any: [{ name: "所有文件", extensions: ["*"] }],
          html: [
            { name: "HTML 文件", extensions: ["html", "htm"] },
            { name: "所有文件", extensions: ["*"] },
          ],
        };
        const titles = {
          pdf: mode === "save" ? "保存 PDF" : "选择 PDF 文件",
          word: mode === "save" ? "保存 Word 文档" : "选择 Word 文件",
          ppt: mode === "save" ? "保存演示文稿" : "选择 PPT 文件",
          image: mode === "save" ? "保存图片" : "选择图片文件",
          excel: mode === "save" ? "保存 Excel" : "选择 Excel 文件",
          db: "选择数据库文件",
          any: mode === "save" ? "选择保存位置" : mode === "dir" ? "选择目录" : "选择文件",
        };
        const r = await fc.pickFile({
          mode,
          title: titles[fkind] || titles.any,
          defaultPath: (inp && inp.value) || "",
          filters: F[fkind] || F.any,
        });
        if (!r || !r.ok || !r.path) return;
        if (inp) {
          if (btn.dataset.fileMulti === "1") {
            // 多路径字段（逗号分隔）：追加而非覆盖
            const cur = String(inp.value || "").trim();
            inp.value = cur ? cur.replace(/[,\s]+$/, "") + "," + r.path : r.path;
          } else {
            inp.value = r.path;
          }
          inp.dispatchEvent(new Event("change", { bubbles: true }));
          toast(mode === "save" ? `保存位置：${r.path}` : `已选文件 ${r.path}`, "ok");
        }
      };
    });

    // ── E2 · Excel wb/sheet 下拉填充（默认 Sheet1 / 当前）──
    (async () => {
      let books = [];
      try {
        if (window.flowcraft && flowcraft.excelList) {
          const r = await flowcraft.excelList();
          if (r && r.ok) books = r.books || [];
        }
      } catch (_) {}
      // wb 下拉（流程内 open 变量 ∪ 运行中簿）
      dom.propBody.querySelectorAll("[data-wb-sel]").forEach((sel) => {
        const key = sel.dataset.pkey;
        const edit = dom.propBody.querySelector(`[data-pkey="${key}"][data-wb-edit]`);
        const cur = edit ? edit.value : "";
        const flowVars = collectHandleVars("open");
        const opts = [`<option value="">（选择工作簿）</option>`];
        for (const v of flowVars) {
          opts.push(`<option value="${escapeHtml(v)}" ${cur === v ? "selected" : ""}>${escapeHtml(v)} · 打开步骤</option>`);
        }
        for (const b of books) {
          if (flowVars.indexOf(b.wb) >= 0) continue;
          opts.push(`<option value="${escapeHtml(b.wb)}" ${cur === b.wb ? "selected" : ""}>${escapeHtml(b.wb)} · ${b.sheets.length}表</option>`);
        }
        opts.push(`<option value="__new__">＋ 新建工作簿</option>`);
        sel.innerHTML = opts.join("");
        sel.onchange = () => {
          const ed = dom.propBody.querySelector(`[data-pkey="${key}"][data-wb-edit]`);
          const v = sel.value === "__new__" ? "wb" + (books.length + 1) : sel.value;
          if (ed && v) {
            ed.value = v;
            // 显式保存到 step.inputs
            try {
              const curWb = findStepSafe(step.id, stepIndexAtRender);
              if (curWb && curWb.inputs) {
                curWb.inputs[key] = v;
                syncAstToCode();
                renderVisual();
              }
            } catch (_) {}
            ed.dispatchEvent(new Event("change", { bubbles: true }));
          }
          // 联动刷新 sheet 下拉
          const wbEnt = books.find((b) => b.wb === v);
          const sheets = wbEnt ? wbEnt.sheets : ["Sheet1"];
          dom.propBody.querySelectorAll("[data-sheet-sel]").forEach((ss) => {
            const skey = ss.dataset.pkey;
            const sedit = dom.propBody.querySelector(`[data-pkey="${skey}"][data-sheet-edit]`);
            ss.innerHTML = sheets
              .map((n) => `<option value="${escapeHtml(n)}" ${n === "Sheet1" ? "selected" : ""}>${escapeHtml(n)}</option>`)
              .join("");
            if (sedit) {
              sedit.value = sheets.includes("Sheet1") ? "Sheet1" : sheets[0] || "Sheet1";
              // 显式保存 sheet 到 step.inputs
              try {
                const curSh = findStepSafe(step.id, stepIndexAtRender);
                if (curSh && curSh.inputs) {
                  curSh.inputs[skey] = sedit.value;
                  syncAstToCode();
                }
              } catch (_) {}
              sedit.dispatchEvent(new Event("change", { bubbles: true }));
            }
          });
        };
      });
      // sheet 下拉
      dom.propBody.querySelectorAll("[data-sheet-sel]").forEach((sel) => {
        const key = sel.dataset.pkey;
        const edit = dom.propBody.querySelector(`[data-sheet-edit="${key}"]`);
        const cur = (edit && edit.value) || "Sheet1";
        // 用第一个 wb 的 sheets（或当前值）
        const sheets = books.length ? books[0].sheets : ["Sheet1"];
        const all = Array.from(new Set([...sheets, cur, "Sheet1"])).filter(Boolean);
        sel.innerHTML = all
          .map((n) => `<option value="${escapeHtml(n)}" ${n === cur ? "selected" : ""}>${escapeHtml(n)}</option>`)
          .join("");
        sel.onchange = () => {
          if (edit) {
            edit.value = sel.value;
            // 显式保存到 step.inputs
            try {
              const cur2 = findStepSafe(step.id, stepIndexAtRender);
              if (cur2 && cur2.inputs) {
                cur2.inputs[key] = sel.value;
                syncAstToCode();
                renderVisual();
              }
            } catch (_) {}
            edit.dispatchEvent(new Event("change", { bubbles: true }));
          }
        };
      });

      // app 下拉：已启动的 Excel/WPS 应用会话
      let apps = [];
      try {
        if (window.flowcraft && flowcraft.excelAppList) {
          const r = await flowcraft.excelAppList();
          if (r && r.ok) apps = r.apps || [];
        }
      } catch (_) {}
      dom.propBody.querySelectorAll("[data-app-sel]").forEach((sel) => {
        const key = sel.dataset.pkey;
        const edit = dom.propBody.querySelector(`[data-pkey="${key}"][data-app-edit]`);
        const cur = edit ? edit.value : "";
        const flowVars = collectHandleVars("launch");
        const opts = [`<option value="">（选择应用）</option>`];
        for (const v of flowVars) {
          opts.push(`<option value="${escapeHtml(v)}" ${cur === v ? "selected" : ""}>${escapeHtml(v)} · 启动步骤</option>`);
        }
        for (const a of apps) {
          if (flowVars.indexOf(a.name) >= 0) continue;
          opts.push(`<option value="${escapeHtml(a.name)}" ${cur === a.name ? "selected" : ""}>${escapeHtml(a.name)} · ${a.kind === "wps" ? "WPS" : "Excel"}</option>`);
        }
        if (cur && opts.indexOf(`value="${escapeHtml(cur)}"`) < 0) {
          opts.push(`<option value="${escapeHtml(cur)}" selected>${escapeHtml(cur)}</option>`);
        }
        sel.innerHTML = opts.join("");
        sel.onchange = () => {
          const ed = dom.propBody.querySelector(`[data-pkey="${key}"][data-app-edit]`);
          if (ed && sel.value !== "") {
            ed.value = sel.value;
            // 显式保存到 step.inputs
            try {
              const curP = findStepSafe(step.id, stepIndexAtRender);
              if (curP && curP.inputs) {
                curP.inputs[key] = ed.value;
                syncAstToCode();
              }
            } catch (_) {}
            ed.dispatchEvent(new Event("change", { bubbles: true }));
          }
        };
      });

      // db 下拉：已创建的数据库连接
      let conns = [];
      try {
        if (window.flowcraft && flowcraft.dbList) {
          const r = await flowcraft.dbList();
          if (r && r.ok) conns = r.conns || [];
        }
      } catch (_) {}
      dom.propBody.querySelectorAll("[data-db-sel]").forEach((sel) => {
        const key = sel.dataset.pkey;
        const edit = dom.propBody.querySelector(`[data-pkey="${key}"][data-db-edit]`);
        const cur = edit ? edit.value : "";
        // 手动绑定：列出流程内全部 db.connect（连接步骤）+ 运行中会话
        const flowVars = collectHandleVars("connect");
        const liveNames = conns.map((c) => c.name);
        const opts = [`<option value="">（选择绑定的连接）</option>`];
        for (const v of flowVars) {
          const refVal = "${" + v + "}";
          opts.push(`<option value="${escapeHtml(refVal)}" ${cur === refVal ? "selected" : ""}>${escapeHtml(v)} · 连接步骤</option>`);
        }
        for (const c of conns) {
          if (flowVars.indexOf(c.name) >= 0) continue;
          const refVal = "${" + c.name + "}";
          opts.push(`<option value="${escapeHtml(refVal)}" ${cur === refVal ? "selected" : ""}>${escapeHtml(c.name)} · ${escapeHtml(c.type || "运行中")}</option>`);
        }
        if (cur && opts.indexOf(`value="${escapeHtml(cur)}"`) < 0) {
          opts.push(`<option value="${escapeHtml(cur)}" selected>${escapeHtml(cur)}</option>`);
        }
        sel.innerHTML = opts.join("");
        sel.onchange = () => {
          // 事件时现查（面板可能已重绘，捕获的旧节点会失效）
          const ed = dom.propBody.querySelector(`[data-pkey="${key}"][data-db-edit]`);
          if (ed && sel.value !== "") {
            ed.value = sel.value;
            // 显式保存到 step.inputs
            try {
              const curP = findStepSafe(step.id, stepIndexAtRender);
              if (curP && curP.inputs) {
                curP.inputs[key] = ed.value;
                syncAstToCode();
              }
            } catch (_) {}
            ed.dispatchEvent(new Event("change", { bubbles: true }));
          }
        };
      });
      // doc 下拉：流程内 word.open/create 变量
      dom.propBody.querySelectorAll("[data-doc-sel]").forEach((sel) => {
        const key = sel.dataset.pkey;
        const edit = dom.propBody.querySelector(`[data-pkey="${key}"][data-doc-edit]`);
        const cur = edit ? edit.value : "";
        const flowVars = collectHandleVars("doc");
        const opts = [`<option value="">（选择文档）</option>`];
        for (const v of flowVars) {
          opts.push(`<option value="${escapeHtml(v)}" ${cur === v ? "selected" : ""}>${escapeHtml(v)} · 文档步骤</option>`);
        }
        if (cur && opts.indexOf(`value="${escapeHtml(cur)}"`) < 0) {
          opts.push(`<option value="${escapeHtml(cur)}" selected>${escapeHtml(cur)}</option>`);
        }
        sel.innerHTML = opts.join("");
        sel.onchange = () => {
          const ed = dom.propBody.querySelector(`[data-pkey="${key}"][data-doc-edit]`);
          if (ed && sel.value !== "") {
            ed.value = sel.value;
            // 显式保存到 step.inputs
            try {
              const curP = findStepSafe(step.id, stepIndexAtRender);
              if (curP && curP.inputs) {
                curP.inputs[key] = ed.value;
                syncAstToCode();
              }
            } catch (_) {}
            ed.dispatchEvent(new Event("change", { bubbles: true }));
          }
        };
      });
      // ppt 下拉：流程内 ppt.open/create 变量
      dom.propBody.querySelectorAll("[data-ppt-sel]").forEach((sel) => {
        const key = sel.dataset.pkey;
        const edit = dom.propBody.querySelector(`[data-pkey="${key}"][data-ppt-edit]`);
        const cur = edit ? edit.value : "";
        const flowVars = collectHandleVars("ppt");
        const opts = [`<option value="">（选择演示文稿）</option>`];
        for (const v of flowVars) {
          opts.push(`<option value="${escapeHtml(v)}" ${cur === v ? "selected" : ""}>${escapeHtml(v)} · 演示步骤</option>`);
        }
        if (cur && opts.indexOf(`value="${escapeHtml(cur)}"`) < 0) {
          opts.push(`<option value="${escapeHtml(cur)}" selected>${escapeHtml(cur)}</option>`);
        }
        sel.innerHTML = opts.join("");
        sel.onchange = () => {
          const ed = dom.propBody.querySelector(`[data-pkey="${key}"][data-ppt-edit]`);
          if (ed && sel.value !== "") {
            ed.value = sel.value;
            // 显式保存到 step.inputs
            try {
              const curP = findStepSafe(step.id, stepIndexAtRender);
              if (curP && curP.inputs) {
                curP.inputs[key] = ed.value;
                syncAstToCode();
              }
            } catch (_) {}
            ed.dispatchEvent(new Event("change", { bubbles: true }));
          }
        };
      });
      // llmProfile 下拉：已保存的模型接口配置（Documents/CYAgent大模型/profiles.json）
      {
        let llmProfiles = [];
        try {
          if (window.flowcraft && flowcraft.llmApiList) {
            const r = await flowcraft.llmApiList();
            if (r && r.ok) llmProfiles = r.items || r.profiles || r.list || [];
          }
        } catch (_) {}
        dom.propBody.querySelectorAll("[data-llm-sel]").forEach((sel) => {
          const key = sel.dataset.pkey;
          const step = state.editor.selectedSteps?.[0] || state.editor.steps[state.editor.selected];
          const cur = step?.inputs?.[key] ?? "";
          const opts = ['<option value="">（选择模型接口配置）</option>'];
          // 大模型库中的模型
          try {
            const libList = await (window.flowcraft?.llmApiList ? Promise.resolve({ok:true, items: []}) : Promise.resolve({ok:false}));
            // 直接从 profiles.json 加载（库）
            const libFile = require("path").join(require("os").homedir(), "Documents", "CYAgent大模型", "library.json");
            let libModels = [];
            try { libModels = JSON.parse(require("fs").readFileSync(libFile, "utf8")); } catch(_) {}
            for (const lm of libModels) {
              const name = lm.name || "";
              if (!name) continue;
              opts.push('<option value="' + escapeHtml(name) + '" data-lib="1" ' + (cur === name ? "selected" : "") + '>' + escapeHtml(name) + ' (' + (lm.model || "") + ') [' + (lm.useCount || 0) + '次]</option>');
            }
          } catch(_) {}
          // 传统 profiles（兼容）
          for (const p of llmProfiles) {
            const name = p.name || p.profile || "";
            if (!name) continue;
            opts.push('<option value="' + escapeHtml(name) + '" ' + (cur === name ? "selected" : "") + '>' + escapeHtml(name) + '</option>');
          }
          if (cur && !opts.some(o => o.includes('value="' + escapeHtml(cur) + '"'))) {
            opts.push('<option value="' + escapeHtml(cur) + '" selected>' + escapeHtml(cur) + '（未保存）</option>');
          }
          for (const p of llmProfiles) {
            const name = p.name || p.profile || "";
            if (!name) continue;
            opts.push(`<option value="${escapeHtml(name)}" ${cur === name ? "selected" : ""}>${escapeHtml(name)}</option>`);
          }
          if (cur && !llmProfiles.some(p => (p.name || p.profile) === cur)) {
            opts.push(`<option value="${escapeHtml(cur)}" selected>${escapeHtml(cur)}（未保存）</option>`);
          }
          sel.innerHTML = opts.join("");
          sel.onchange = () => {
            if (sel.value !== "" && window.flowcraft && flowcraft.setStepInput) {
              flowcraft.setStepInput(key, sel.value);
            }
          };
        });
        // 📝 管理按钮：打开模型接口配置管理器
        dom.propBody.querySelectorAll("[data-llm-manage]").forEach((btn) => {
          btn.onclick = () => {
            if (typeof LlmApiManager !== "undefined" && LlmApiManager.open) {
              LlmApiManager.open({ onChange: () => { renderPropPanel(); } });
            } else {
              toast("模型接口配置管理器未加载", "err");
            }
          };
        });
        // ＋ 预设快捷新建（与 AI 编排一致）
        dom.propBody.querySelectorAll("[data-llm-new]").forEach((btn) => {
          btn.onclick = () => {
            const panel = btn.closest(".form-row")?.nextElementSibling;
            if (panel && panel.classList.contains("llm-preset-panel")) {
              panel.style.display = panel.style.display === "none" ? "block" : "none";
            }
          };
        });
        dom.propBody.querySelectorAll(".llm-preset-panel").forEach((panel) => {
          const form = panel.querySelector(".llm-preset-form");
          const msg = panel.querySelector(".llm-preset-msg");
          let curPreset = null;
          // 预设按钮点击
          panel.querySelectorAll("[data-preset-id]").forEach((pb) => {
            pb.onclick = () => {
              curPreset = {
                id: pb.dataset.presetId,
                name: pb.dataset.presetName,
                baseURL: pb.dataset.presetUrl,
                models: pb.dataset.presetModels.split(","),
              };
              form.style.display = "block";
              panel.querySelector(".llm-preset-url").value = curPreset.baseURL;
              const sel = panel.querySelector(".llm-preset-model-sel");
              const custom = panel.querySelector(".llm-preset-model-custom");
              sel.innerHTML = curPreset.models.map(m => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("") + `<option value="__custom__">自定义...</option>`;
              custom.style.display = "none";
              sel.onchange = () => {
                custom.style.display = sel.value === "__custom__" ? "block" : "none";
                if (sel.value === "__custom__") custom.focus();
              };
              // 加载已保存的配置（API Key / BaseURL / 模型）
              (async () => {
                try {
                  const r = await flowcraft.llmApiRead({ name: curPreset.name });
                  if (r && r.ok && r.profile) {
                    const p = r.profile;
                    const auth = p.auth || {};
                    const savedKey = auth.apiKey || auth.value || auth.token || p.apiKey || "";
                    if (savedKey) panel.querySelector(".llm-preset-key").value = savedKey;
                    if (p.baseURL) panel.querySelector(".llm-preset-url").value = p.baseURL;
                    if (p.model) {
                      const opts = Array.from(sel.options).map(o => o.value);
                      if (opts.includes(p.model)) { sel.value = p.model; }
                      else {
                        sel.value = "__custom__";
                        custom.value = p.model;
                        custom.style.display = "block";
                      }
                    }
                    if (msg) msg.textContent = `${curPreset.name} · 已加载保存的配置`;
                    return;
                  }
                } catch (_) {}
                if (msg) msg.textContent = `${curPreset.name} · Base URL 可修改`;
              })();
              if (msg) msg.textContent = `${curPreset.name} · Base URL 可修改`;
            };
          });
          // 保存
          const saveBtn = panel.querySelector(".llm-preset-save");
          if (saveBtn) saveBtn.onclick = async () => {
            if (!curPreset) return;
            const sel = panel.querySelector(".llm-preset-model-sel");
            const custom = panel.querySelector(".llm-preset-model-custom");
            const key = panel.querySelector(".llm-preset-key").value.trim();
            const baseURL = panel.querySelector(".llm-preset-url").value.trim() || curPreset.baseURL;
            const model = sel.value === "__custom__" ? (custom.value.trim() || curPreset.models[0]) : sel.value;
            if (!key && curPreset.id !== "ollama") {
              if (msg) msg.textContent = "⚠ 请输入 API Key";
              return;
            }
            if (!baseURL) {
              if (msg) msg.textContent = "⚠ 请输入 Base URL";
              return;
            }
            try {
              const r = await flowcraft.llmApiSave({
                name: curPreset.name,
                kind: "openai-compatible",
                baseURL,
                auth: { type: "bearer", apiKey: key },
                model,
              });
              if (r && r.ok) {
                if (msg) msg.textContent = `✅ ${curPreset.name} 配置已保存`;
                renderPropPanel();
              } else {
                if (msg) msg.textContent = `❌ 保存失败: ${r?.error || ""}`;
              }
            } catch (e) {
              if (msg) msg.textContent = `❌ ${e.message}`;
            }
          };
          // 测试
          const testBtn = panel.querySelector(".llm-preset-test");
          if (testBtn) testBtn.onclick = async () => {
            if (!curPreset) return;
            const sel = panel.querySelector(".llm-preset-model-sel");
            const custom = panel.querySelector(".llm-preset-model-custom");
            const key = panel.querySelector(".llm-preset-key").value.trim();
            const baseURL = panel.querySelector(".llm-preset-url").value.trim() || curPreset.baseURL;
            const model = sel.value === "__custom__" ? (custom.value.trim() || curPreset.models[0]) : sel.value;
            if (msg) msg.textContent = "测试中...";
            try {
              await flowcraft.llmApiSave({ name: curPreset.name, kind: "openai-compatible", baseURL, auth: { type: "bearer", token: key }, model });
              const r = await flowcraft.llmApiTest({ name: curPreset.name });
              if (r && r.ok) {
                if (msg) msg.textContent = `✅ 连接成功 · 模型: ${model}`;
              } else {
                if (msg) msg.textContent = `❌ 测试失败: ${r?.error || ""}`;
              }
            } catch (e) {
              if (msg) msg.textContent = `❌ ${e.message}`;
            }
          };
          // 取消
          const cancelBtn = panel.querySelector(".llm-preset-cancel");
          if (cancelBtn) cancelBtn.onclick = () => {
            form.style.display = "none";
            curPreset = null;
            if (msg) msg.textContent = "";
          };
        });
      }
      // 归属提示实时刷新（propBody 级委托，重绘后仍生效）——wb/app/conn/doc 通用
      if (!dom.propBody.__dbHintBound) {
        dom.propBody.__dbHintBound = true;
        const hintFor = (el) => {
          if (el.dataset.dbEdit != null) return dbOwnerHintHtml(el.value);
          if (el.dataset.wbEdit != null) return xlOwnerHintHtml("open", el.value);
          if (el.dataset.appEdit != null) return xlOwnerHintHtml("launch", el.value);
          if (el.dataset.docEdit != null) return xlOwnerHintHtml("doc", el.value);
          if (el.dataset.pptEdit != null) return xlOwnerHintHtml("ppt", el.value);
          return "";
        };
        const refreshHint = (el) => {
          try {
            const row = el.closest(".form-row");
            if (!row) return;
            const old = row.querySelector(".xl-hint");
            const html = hintFor(el);
            if (old) {
              if (html) old.outerHTML = html;
              else old.remove();
            } else if (html) {
              row.insertAdjacentHTML("beforeend", html);
            }
          } catch (_) {}
        };
        const isHintEl = (e) => e.target && e.target.dataset &&
          (e.target.dataset.dbEdit != null || e.target.dataset.wbEdit != null || e.target.dataset.appEdit != null || e.target.dataset.docEdit != null || e.target.dataset.pptEdit != null);
        if (dom.propBody) dom.propBody.addEventListener("input", (e) => { if (isHintEl(e)) refreshHint(e.target); });
        if (dom.propBody) dom.propBody.addEventListener("change", (e) => { if (isHintEl(e)) refreshHint(e.target); });
      }
    })();

    // 消息字段：变量下拉 + 实时预览
    dom.propBody.querySelectorAll("[data-msg]").forEach((ta) => {
      const key = ta.dataset.pkey;
      const preview = dom.propBody.querySelector(`[data-msg-preview="${key}"]`);
      const sel = dom.propBody.querySelector(`[data-msg-var="${key}"]`);
      const updatePreview = () => {
        if (!preview) return;
        preview.textContent = "预览 → " + previewMessage(ta.value, currentVarMap());
      };
      ta.addEventListener("input", updatePreview);
      updatePreview();
      if (sel) {
        // 设计时静态注册表为主（时序可见），运行时已有的额外变量补充
        const cur2 = findStepSafe(step.id, stepIndexAtRender);
        const curId2 = (cur2 && cur2.id) || step.id;
        const staticNames = visibleVarsFor(curId2).map((v) => v.name);
        const runtimeNames = Object.keys(currentVarMap() || {});
        const names = [...new Set([...staticNames, ...runtimeNames])];
        sel.innerHTML =
          `<option value="">插入变量…</option>` +
          names.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join("");
        sel.addEventListener("change", () => {
          const name = sel.value;
          if (!name) return;
          const insert = name;
          const pos = ta.selectionStart ?? ta.value.length;
          ta.value = ta.value.slice(0, pos) + insert + ta.value.slice(pos);
          ta.dispatchEvent(new Event("input", { bubbles: true }));
          sel.value = "";
        });
      }
    });
    dom.propBody.querySelectorAll("[data-hotkey-select]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const key = sel.dataset.pkey;
        const wrap = sel.parentElement;
        const custom = wrap.querySelector("[data-hotkey-custom]");
        if (sel.value === "__custom__") {
          if (custom) {
            custom.classList.remove("hidden");
            custom.value = "";
            custom.focus();
          }
        } else {
          if (custom) {
            custom.classList.add("hidden");
            custom.value = sel.value;
          }
          if (!beginAstMutation({ allowDebug: true })) return;
          const cur = findStepSafe(step.id, stepIndexAtRender);
          if (cur) {
            cur.inputs[key] = sel.value;
            syncAstToCode();
            renderVisual();
          }
        }
      });
    });
    dom.propBody.querySelectorAll("[data-hotkey-custom]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const key = inp.dataset.pkey;
        if (!beginAstMutation({ allowDebug: true })) return;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (cur) {
          cur.inputs[key] = inp.value;
          syncAstToCode();
          renderVisual();
        }
      });
    });

    // 元素拾取 / 编辑 / 清空
    const applyElement = (key, elObj) => {
      if (!key) {
        toast("内部错误：元素字段 key 丢失", "err");
        console.error("applyElement missing key", elObj);
        return false;
      }
      if (!beginAstMutation({ allowDebug: true })) {
        toast("写入失败：请先修复源代码", "err");
        return false;
      }
      const fresh = findStepSafe(step.id, stepIndexAtRender);
      if (!fresh) {
        toast("步骤已变化，请重新选中后再拾取", "err");
        return false;
      }
      const clean = JSON.parse(JSON.stringify(elObj || {}));
      clean.__type = "element";
      if (!clean.value) clean.value = clean.css || clean.xpath || clean.id || "";
      if (!clean.value && clean.bbox) {
        clean.strategy = clean.strategy || "offset";
        clean.value = clean.bbox.x + "," + clean.bbox.y + "," + clean.bbox.w + "," + clean.bbox.h;
      }
      // P2：按指令类型重评分
      const EM = global.ElementModel;
      if (EM) {
        try {
          const ref = EM.applyScoring(EM.normalizeElementRef(clean), fresh.commandId);
          clean.__type = "element";
          clean.kind = ref.kind;
          clean.strategies = ref.strategies;
          clean.primary = ref.primary;
          const p = EM.primarySelector(ref);
          if (p) {
            clean.strategy = p.kind;
            clean.value = p.value;
            if (p.kind === "id") clean.id = p.value;
            if (p.kind === "css") clean.css = p.value;
            if (p.kind === "xpath") clean.xpath = p.value;
            if (p.kind === "text") clean.text = p.value;
          }
          if (!clean.name && ref.name) clean.name = ref.name;
        } catch (_) {}
      }
      if (global.ElementPicker && ElementPicker.isEmptyElement(clean) && !clean.bbox) {
        toast("拾取结果为空，请重试", "err");
        return false;
      }
      fresh.inputs = fresh.inputs || {};
      fresh.inputs[key] = clean;
      state.editor.selectedStepId = fresh.id;
      syncAstToCode();
      renderVisual();
      renderPropPanel();
      const field = dom.propBody.querySelector(`[data-el-field="${key}"]`);
      if (field && global.ElementPicker) {
        const dEl = field.querySelector(".el-desc");
        const nEl = field.querySelector(".el-name");
        const bEl = field.querySelector(".el-badge");
        if (dEl) dEl.textContent = ElementPicker.describeElement(clean);
        if (nEl) nEl.textContent = clean.name || "";
        if (bEl) {
          bEl.textContent = clean.strategy || "el";
          bEl.classList.add("ok");
        }
        field.classList.remove("empty");
        // 刷新属性芯片
        let attrsEl = field.querySelector(".el-attrs");
        const chips = Object.entries(clean.attrs || {})
          .slice(0, 8)
          .map(([k, val]) => `<span class="el-attr">${escapeHtml(k)}="${escapeHtml(String(val).slice(0, 24))}"</span>`)
          .join("");
        if (!attrsEl) {
          attrsEl = document.createElement("div");
          attrsEl.className = "el-attrs";
          const descNode = field.querySelector(".el-desc");
          if (descNode && descNode.nextSibling) field.insertBefore(attrsEl, descNode.nextSibling);
          else field.appendChild(attrsEl);
        }
        attrsEl.innerHTML = chips;
      }
      toast("元素选择器已应用", "ok");
      return true;
    };

    // ── 真机拾取（全局单例，避免重复绑定 / 状态丢失）──
    const livePick = ensureLivePick();

    const openEditor = (key, mode) => {
      const EE = global.ElementEditor;
      const cur = findStepSafe(step.id, stepIndexAtRender);
      if (!EE || !cur) return;
      EE.open({
        commandId: cur.commandId,
        kind: global.AutoPicker ? AutoPicker.kindForCommand(cur.commandId) : "generic",
        element: cur.inputs[key],
        pageHtml: previewHtmlForElement(cur.inputs[key]),
        onDone: (elObj) => {
          let payload = elObj;
          if (global.AutoPicker && elObj) {
            try {
              payload = AutoPicker.refToLegacy(
                AutoPicker.autoBuild(elObj, cur.commandId)
              );
            } catch (_) {}
          }
          applyElement(key, payload);
        },
        onRepick: () => openPicker(key, "pick"),
      });
    };

    /** 自动识别后回填（按命令类型打分） */
    const applyAuto = (key, elObj) => {
      const cur = findStepSafe(step.id, stepIndexAtRender);
      let payload = elObj;
      if (global.AutoPicker && elObj) {
        try {
          payload = AutoPicker.refToLegacy(
            AutoPicker.autoBuild(elObj, cur ? cur.commandId : "")
          );
        } catch (_) {}
      }
      return applyElement(key, payload);
    };


    // ===== 拾取保护机制（防抖+互斥锁+超时+状态提示）=====
    if (typeof window._pickGuard === "undefined") {
      window._pickGuard = { active: false, timer: null, lastClick: 0, indicator: null };
    }
    const pickGuard = window._pickGuard;
    function showPickIndicator(msg) {
      try {
        if (!pickGuard.indicator) {
          const div = document.createElement("div");
          div.id = "pick-guard-indicator";
          div.style.cssText = "position:fixed;top:12px;right:12px;z-index:99999;background:#e67e22;color:#fff;padding:10px 18px;border-radius:8px;font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,.3);display:flex;align-items:center;gap:8px;";
          div.innerHTML = '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#fff;animation:pickBlink 1s infinite;"></span><span id="pick-guard-msg">' + msg + '</span><button id="pick-guard-cancel" style="margin-left:8px;background:#c0392b;color:#fff;border:none;border-radius:4px;padding:3px 10px;cursor:pointer;font-size:12px;">取消拾取</button>';
          document.body.appendChild(div);
          if (!document.getElementById("pick-guard-style")) {
            const st = document.createElement("style");
            st.id = "pick-guard-style";
            st.textContent = "@keyframes pickBlink{0%,100%{opacity:1}50%{opacity:.3}}";
            document.head.appendChild(st);
          }
          pickGuard.indicator = div;
          const btn = div.querySelector("#pick-guard-cancel");
          if (btn) btn.onclick = () => { try { window._cancelPick && window._cancelPick(); } catch(e){} hidePickIndicator(); };
        }
        const msgEl = pickGuard.indicator.querySelector("#pick-guard-msg");
        if (msgEl) msgEl.textContent = msg;
        pickGuard.indicator.style.display = "flex";
      } catch (e) {}
    }
    function hidePickIndicator() {
      try {
        if (pickGuard.indicator) { pickGuard.indicator.style.display = "none"; }
      } catch (e) {}
    }
    function cancelPickGuard() {
      pickGuard.active = false;
      if (pickGuard.timer) { clearTimeout(pickGuard.timer); pickGuard.timer = null; }
      hidePickIndicator();
    }
    window._cancelPick = cancelPickGuard;

// ===== 浏览器拾取偏好（奇安信/360/自动，跨会话记忆）=====
const BR_PICK_KEY = "cyagent_br_pick_pref";
const BR_PICK_PORTS = { "qax": 9223, "360": 9224, "auto": 0 };
window._getBrPickPref = function() {
  try { return localStorage.getItem(BR_PICK_KEY) || "auto"; } catch(_) { return "auto"; }
};
window._setBrPickPref = function(v) {
  try { localStorage.setItem(BR_PICK_KEY, v); } catch(_){}
};

    // ===== 拾取模式偏好（双击/坐标/选择器/浏览，跨会话记忆）=====
    const PICK_MODE_KEY = "fc_pick_mode";
    const PICK_MODES = {
      dblclick: "🖱️ 双击拾取",
      coord: "📍 坐标拾取",
      selector: "🔍 选择器拾取",
      browse: "📋 浏览元素",
    };
    function getPickMode() {
      try {
        const m = localStorage.getItem(PICK_MODE_KEY);
        return PICK_MODES[m] ? m : "dblclick";
      } catch (_) { return "dblclick"; }
    }
    function setPickMode(m) {
      try { if (PICK_MODES[m]) localStorage.setItem(PICK_MODE_KEY, m); } catch (_) {}
    }

    const openPicker = (key, mode) => {
      // --- 拾取保护：防抖 + 互斥锁 ---
      const nowTs = Date.now();
      if (nowTs - pickGuard.lastClick < 600) {
        toast("点击过快，请稍候...", "warn");
        return;
      }
      pickGuard.lastClick = nowTs;
      if (pickGuard.active) {
        toast("拾取进行中，请勿重复点击（可点右上角取消）", "warn");
        showPickIndicator("拾取进行中... 请勿重复点击");
        return;
      }
      const cur = findStepSafe(step.id, stepIndexAtRender);
      if (!cur) {
        toast("找不到步骤，请重新选中后再拾取", "err");
        return;
      }
      if (mode === "edit") {
        openEditor(key, "edit");
        return;
      }
      const fc = window.flowcraft;
      if (!fc || typeof fc.startLivePick !== "function") {
        toast("请使用桌面版进行真实网页自动拾取", "warn");
        return;
      }
      // ═══ CDP 可视化拾取（奇安信/Chrome/Edge/360）═══
      if (fc.cdpPickAt && fc.cdpDiscover) {
        openDblclickPickDirect(key, cur, applyAuto);
        return;
      }
      // 拾取键：字段空 → 默认 browser1（主进程命中后隐式绑定该键，拾取/执行/回填一致）
      const startPickWith = (bk) => {
        const usedKey = String(bk || "browser1");
        livePick.start({
          key,
          mode,
          commandId: cur.commandId,
          browserKey: usedKey,
          apply: async (k, el) => {
            // 自动回填「浏览器变量」：在哪个浏览器上拾的，执行就用哪个
            try {
              const c2 = findStepSafe(step.id, stepIndexAtRender);
              if (c2 && c2.inputs && "browser" in c2.inputs && String(c2.inputs.browser || "") !== usedKey) {
                c2.inputs.browser = usedKey;
                syncAstToCode();
                markDirty();
                toast(`浏览器变量已设为 ${usedKey}（拾取/执行同一浏览器）`, "ok");
              }
            } catch (e) {}
            await applyAuto(k, el);
            cancelPickGuard();
            try { renderPropPanel(); } catch (e) {}
          },
          fallback: () => {
            toast("自动拾取失败，请重试或用 ✎ 编辑手写选择器", "warn");
          },
          onNeedBrowser: () => {
            // 未绑定/不可达 → 自动认浏览器后继续拾取（读取步骤的 browserType + tabText）
            const bType = String((cur.inputs && cur.inputs.browserType) || "qax");
            const tText = String((cur.inputs && cur.inputs.tabText) || "");
            autoPickBrowserThen("", (newBk) => startPickWith(newBk), bType, tText); // 无感拾取
          },
        });
      };
      // --- 启动拾取：上锁 + 状态提示 + 超时保护 ---
      pickGuard.active = true;
      showPickIndicator("拾取中... 请在网页上点击目标元素");
      pickGuard.timer = setTimeout(() => {
        if (pickGuard.active) {
          cancelPickGuard();
          toast("拾取超时（30秒），已自动取消", "warn");
        }
      }, 30000);
      if (getPickMode() === "dblclick") {
        toast("双击拾取需 CDP 浏览器（--remote-debugging-port=9223），已回退为自动拾取", "warn");
      }
      startPickWith(""); // 无感拾取：自动检测前台浏览器
    };

    const openTemplatePicker = (key, mode) => openEditor(key, mode);

    /** ═══ CDP 可视化点选面板（奇安信/Chrome/Edge） ═══ */
    // ═══ 直接双击拾取（跳过 CDP 面板）═══
    async function openDblclickPickDirect(key, cur, applyFn) {
      const fc = window.flowcraft;
      let picked = false;
      let timer = null;
      let hoverPick = null;
      
      // 清理函数（取消按钮和内部逻辑共用）
      const cleanup = () => {
        if (timer) { clearTimeout(timer); timer = null; }
        if (hoverPick && hoverPick.stop) { try { hoverPick.stop(); } catch(_){} hoverPick = null; }
        try { fc.cdpEvaluate('window.__lastDblClick = null'); } catch(_){}
        try { fc.cdpEvaluate("if(window.__qaxHighlightDiv){document.body.removeChild(window.__qaxHighlightDiv);window.__qaxHighlightDiv=null;} if(window.__qaxMouseHandler){document.removeEventListener('mousemove',window.__qaxMouseHandler,true);window.__qaxMouseHandler=null;} if(window.__qaxDblHandler){document.removeEventListener('dblclick',window.__qaxDblHandler,true);window.__qaxDblHandler=null;} if(window.__qaxClickBlocker){document.removeEventListener('click',window.__qaxClickBlocker,true);window.__qaxClickBlocker=null;} if(window.__qaxMouseDownBlocker){document.removeEventListener('mousedown',window.__qaxMouseDownBlocker,true);window.__qaxMouseDownBlocker=null;}"); } catch(_){}
        try { fc.cdpDisconnect(); } catch(_){}
        // 恢复编辑器窗口
        try { if (fc.winRestore) fc.winRestore(); } catch(_){}
        cancelPickGuard();
      };
      
      // 注册取消回调
      window._cancelPick = cleanup;
      
      toast("🖱️ 双击拾取模式已启动", "ok");
      showPickIndicator("双击拾取中... 在浏览器页面悬停+双击目标元素");
      pickGuard.active = true;
      
      // 最小化编辑器窗口，让用户直接面对浏览器
      try { if (fc.winMinimize) fc.winMinimize(); } catch(_){}
      
      try {
        // 1. 发现并连接浏览器（优先用选中的浏览器）
        const brPref = window._getBrPickPref ? window._getBrPickPref() : "auto";
        const BR_PORTS = { "qax": 9223, "360": 9224 };
        const preferredPort = BR_PORTS[brPref] || 0;
        let d = null;
        if (preferredPort) {
          // 指定浏览器：直接用该端口连接
          d = { ok: true, port: preferredPort };
        } else {
          // 自动模式：扫描发现
          d = await fc.cdpDiscover();
        }
        if (!d || !d.ok) {
          toast("未发现 CDP 浏览器，请用 --remote-debugging-port=9223/9224 启动", "err");
          cleanup();
          return;
        }
        const conn = await fc.cdpConnect({ port: d.port, tabIndex: 0 });
        if (!conn || !conn.ok) {
          toast("连接浏览器失败", "err");
          cleanup();
          return;
        }
        
        // 1.5 最大化浏览器窗口并弹出到前台（通过主进程 IPC 调 wmctrl）
        try {
          await fc.cdpEvaluate("window.focus();");
          const titleR = await fc.cdpEvaluate('(function(){ return document.title || ""; })()');
          const bTitle = (titleR && titleR.value) || "";
          if (bTitle && fc.wmctrlInvoke) {
            // wmctrl -r 子串匹配窗口标题 → 最大化 + 前台
            await fc.wmctrlInvoke([
              'wmctrl -r ' + JSON.stringify(bTitle) + ' -b add,maximized_vert,maximized_horz',
              'wmctrl -a ' + JSON.stringify(bTitle),
            ]);
          }
        } catch(_){}
        
        // 2. 注入高亮框 + 双击检测脚本（每次重新注入，确保高亮框存在）
        await fc.cdpEvaluate(`(function(){
          // 清理旧的
          if(window.__qaxHighlightDiv){ try{document.body.removeChild(window.__qaxHighlightDiv);}catch(_){} }
          window.__lastDblClick = null;
          window.__qaxPickPos = null;
          
          // 创建高亮框 div
          if(!document.body) return 'no-body';
          var hl = document.createElement('div');
          hl.id = '__qaxHighlightDiv';
          hl.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #2f81f7;background:rgba(47,129,247,0.15);border-radius:2px;box-shadow:0 0 8px rgba(47,129,247,0.4);display:none;';
          document.body.appendChild(hl);
          window.__qaxHighlightDiv = hl;
          
          // 先移除旧监听器（避免 if 守卫导致不注册）
          if(window.__qaxMouseHandler){document.removeEventListener('mousemove',window.__qaxMouseHandler,true);}
          if(window.__qaxDblHandler){document.removeEventListener('dblclick',window.__qaxDblHandler,true);}
          if(window.__qaxClickBlocker){document.removeEventListener('click',window.__qaxClickBlocker,true);}
          if(window.__qaxMouseDownBlocker){document.removeEventListener('mousedown',window.__qaxMouseDownBlocker,true);}
          
          // 鼠标移动 → 高亮元素（用捕获阶段）
          window.__qaxMouseHandler = function(e) {
            window.__qaxPickPos = {x:e.clientX, y:e.clientY};
            var el = document.elementFromPoint(e.clientX, e.clientY);
            if (el && window.__qaxHighlightDiv) {
              var r = el.getBoundingClientRect();
              window.__qaxHighlightDiv.style.display = 'block';
              window.__qaxHighlightDiv.style.left = (r.left-2)+'px';
              window.__qaxHighlightDiv.style.top = (r.top-2)+'px';
              window.__qaxHighlightDiv.style.width = (r.width+4)+'px';
              window.__qaxHighlightDiv.style.height = (r.height+4)+'px';
            }
          };
          document.addEventListener('mousemove', window.__qaxMouseHandler, true);
          
          // 双击 → 记录位置 + 阻止跳转
          window.__qaxDblHandler = function(e) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            window.__lastDblClick = {x:e.clientX, y:e.clientY, ts:Date.now()};
          };
          document.addEventListener('dblclick', window.__qaxDblHandler, true);
          
          // 拾取模式下阻止 click 默认行为（防止链接跳转/按钮触发）
          window.__qaxClickBlocker = function(e) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
          };
          document.addEventListener('click', window.__qaxClickBlocker, true);
          
          // 同时阻止 mousedown 的默认行为（防止 a 标签跳转）
          window.__qaxMouseDownBlocker = function(e) {
            e.preventDefault();
            e.stopPropagation();
          };
          document.addEventListener('mousedown', window.__qaxMouseDownBlocker, true);
          
          return 'injected';
        })()`).catch(function(){});
        
        // 3. 事件驱动等待双击（awaitPromise 零延迟，替代 200ms 轮询）
        const waitDblClick = async () => {
          if (picked) { cleanup(); return; }
          try {
            const r = await fc.cdpEvaluate(`new Promise(function(resolve) {
              if (window.__lastDblClick) { resolve(JSON.stringify(window.__lastDblClick)); return; }
              var _orig = window.__qaxDblHandler;
              window.__qaxDblHandler = function(e) {
                if (_orig) _orig(e);
                window.__lastDblClick = {x:e.clientX, y:e.clientY, ts:Date.now()};
                resolve(JSON.stringify(window.__lastDblClick));
              };
              document.removeEventListener('dblclick', _orig, true);
              document.addEventListener('dblclick', window.__qaxDblHandler, true);
              // 30秒超时
              setTimeout(function(){ resolve('timeout'); }, 30000);
            })`);
            if (r && r.ok && r.value && r.value !== 'timeout' && r.value !== 'null') {
              const pos = typeof r.value === 'string' ? JSON.parse(r.value) : r.value;
              if (pos && pos.x != null) {
                picked = true;
                showPickIndicator("双击拾取中... 正在拾取元素");
                const pickR = await fc.cdpPickAt(pos.x, pos.y);
                if (pickR && pickR.ok) {
                  const elObj = {
                    __type: "element",
                    tag: pickR.tag,
                    id: pickR.id || "",
                    name: pickR.name || "",
                    css: pickR.selector || "",
                    strategy: pickR.id ? "id" : "css",
                    value: pickR.id ? pickR.id : (pickR.selector || ""),
                    text: pickR.text || "",
                    attrs: pickR.attributes || {},
                    bbox: pickR.boxModel ? { x: pickR.boxModel.content?.[0]||0, y: pickR.boxModel.content?.[1]||0, w: pickR.boxModel.width||0, h: pickR.boxModel.height||0 } : (pickR.rect || {}),
                  };
                  cleanup();
                  // 自动保存到元素库（绑定列表）
                  try {
                    if (window.ElementLib && typeof window.ElementLib.autoCollect === "function") {
                      var _meta = {
                        source: "双击拾取",
                        name: (pickR.id || pickR.selector || pickR.tag),
                        url: (conn && conn.tab && conn.tab.url) || "",
                      };
                      window.ElementLib.autoCollect(elObj, _meta);
                    }
                  } catch(_e) {}
                  await applyFn(key, elObj);
                  toast("✅ 双击拾取成功: <" + pickR.tag + "> " + (pickR.id || pickR.selector || ""), "ok");
                  try { renderPropPanel(); } catch(e) {}
                } else {
                  cleanup();
                  toast("拾取失败，请重试", "err");
                }
                return;
              }
            }
          } catch(e) {}
        };
        
        waitDblClick();
      } catch(e) {
        cleanup();
        toast("双击拾取失败: " + e.message, "err");
      }
    }

    async function openCdpPickPanel(key, cur, applyFn) {
      const fc = window.flowcraft;
      // 创建面板
      let panel = document.getElementById("_cdp-pick-panel");
      if (panel) panel.remove();
      panel = document.createElement("div");
      panel.id = "_cdp-pick-panel";
      panel.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--bg-panel,#1c2128);border:1px solid var(--border,#30363d);border-radius:12px;padding:0;z-index:10002;box-shadow:0 12px 48px rgba(0,0,0,.5);width:520px;max-height:80vh;display:flex;flex-direction:column;font-family:system-ui,sans-serif";
      
      panel.innerHTML = `
        <div style="padding:16px 20px;border-bottom:1px solid var(--border,#30363d);display:flex;align-items:center;justify-content:space-between">
          <div style="font-size:15px;font-weight:600;color:var(--text,#e6edf3)">🌐 CDP 元素拾取</div>
          <button id="_cdp-close" style="background:none;border:none;color:var(--text-muted,#888);font-size:18px;cursor:pointer;padding:4px 8px">✕</button>
        </div>
        <div id="_cdp-status" style="padding:12px 20px;font-size:12px;color:var(--text-muted,#8b949e);border-bottom:1px solid var(--border,#30363d)">
          正在检测浏览器…
        </div>
        <div id="_cdp-body" style="flex:1;overflow-y:auto;padding:16px 20px;min-height:200px">
          <div style="text-align:center;padding:40px 0;color:var(--text-muted,#8b949e)">加载中…</div>
        </div>
        <div id="_cdp-footer" style="padding:12px 20px;border-top:1px solid var(--border,#30363d);display:flex;gap:8px;justify-content:flex-end">
          <button class="btn ghost" id="_cdp-cancel" style="padding:6px 16px">取消</button>
        </div>
      `;
      document.body.appendChild(panel);

      const $status = panel.querySelector("#_cdp-status");
      const $body = panel.querySelector("#_cdp-body");
      const $footer = panel.querySelector("#_cdp-footer");

      // 关闭
      const closePanel = () => {
        try { panel._dblCleanup && panel._dblCleanup(); } catch(_){}
        try { fc.cdpDisconnect(); } catch(_){}
        panel.remove();
      };
      panel.querySelector("#_cdp-close").onclick = closePanel;
      panel.querySelector("#_cdp-cancel").onclick = closePanel;

      try {
        // 1. 发现浏览器
        $status.textContent = "🔍 正在检测 CDP 浏览器…";
        const discovered = await fc.cdpDiscover();
        if (!discovered || !discovered.ok) {
          $status.innerHTML = '<span style="color:#f85149">❌ 未发现 CDP 浏览器</span><br><span style="font-size:11px">请用 --remote-debugging-port=9223 启动浏览器</span>';
          return;
        }
        $status.innerHTML = '✅ 已发现: <b>' + discovered.Browser + '</b> (端口 ' + discovered.port + ')';

        // 2. 列出标签页
        $body.innerHTML = '<div style="color:var(--text-muted,#8b949e);font-size:12px;margin-bottom:8px">📑 选择要拾取的标签页：</div>';
        const tabsResult = await fc.cdpListTabs(discovered.port);
        const tabs = (tabsResult && tabsResult.tabs) || [];
        if (tabs.length === 0) {
          $body.innerHTML += '<div style="color:#f85149;font-size:12px">无可用标签页</div>';
          return;
        }

        const tabList = document.createElement("div");
        tabList.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-bottom:16px";
        tabs.forEach((t, i) => {
          const btn = document.createElement("button");
          btn.className = "btn";
          btn.style.cssText = "display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;border:1px solid var(--border,#30363d);border-radius:8px;cursor:pointer;background:var(--bg-soft,#161b22);text-align:left;color:var(--text,#e6edf3)";
          btn.innerHTML = '<span style="font-size:16px">📑</span><div style="flex:1;min-width:0"><div style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + (t.title||"未命名").substring(0,40) + '</div><div style="font-size:11px;color:var(--text-muted,#8b949e);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + (t.url||"").substring(0,50) + '</div></div>';
          btn.onclick = () => onTabSelected(i);
          tabList.appendChild(btn);
        });
        $body.appendChild(tabList);

        // 3. 选择标签页后 → 元素拾取
        async function onTabSelected(tabIndex) {
          $body.innerHTML = '<div style="text-align:center;padding:30px 0;color:var(--text-muted,#8b949e)">连接中…</div>';
          $status.textContent = "🔗 正在连接标签页…";
          
          const conn = await fc.cdpConnect({ port: discovered.port, tabIndex });
          if (!conn || !conn.ok) {
            $status.innerHTML = '<span style="color:#f85149">❌ 连接失败: ' + ((conn&&conn.error)||"未知") + '</span>';
            return;
          }
          $status.innerHTML = '✅ 已连接: <b>' + (conn.tab && conn.tab.title || "") + '</b>';

          // 显示拾取模式
          $body.innerHTML = `
            <div style="margin-bottom:12px">
              <div style="font-size:13px;font-weight:500;color:var(--text,#e6edf3);margin-bottom:8px">🎯 拾取模式</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn primary" id="_cdp-mode-dblclick" style="padding:8px 16px;font-size:12px">🖱️ 双击拾取</button>
                <button class="btn" id="_cdp-mode-coord" style="padding:8px 16px;font-size:12px">📍 坐标拾取</button>
                <button class="btn" id="_cdp-mode-selector" style="padding:8px 16px;font-size:12px">🔍 选择器拾取</button>
                <button class="btn" id="_cdp-mode-browse" style="padding:8px 16px;font-size:12px">📋 浏览元素</button>
              </div>
            </div>
            <div id="_cdp-pick-area" style="margin-top:12px"></div>
          `;

          const $pickArea = panel.querySelector("#_cdp-pick-area");

          // 模式按钮高亮
          const setActiveModeBtn = (id) => {
            ["dblclick","coord","selector","browse"].forEach((k) => {
              const b = panel.querySelector("#_cdp-mode-" + k);
              if (b) b.classList.toggle("primary", k === id);
            });
          };

          // 双击拾取（默认模式）
          const enterDblMode = () => {
            setActiveModeBtn("dblclick");
            $pickArea.innerHTML = `
              <div style="background:var(--bg-soft,#161b22);border:1px solid var(--border,#30363d);border-radius:8px;padding:16px">
                <div style="font-size:13px;color:var(--text,#e6edf3);margin-bottom:10px">
                  <b>🖱️ 双击拾取模式</b><br>
                  <span style="font-size:11px;color:var(--text-muted,#8b949e)">在浏览器页面上<b>悬停</b>元素自动高亮，<b>双击</b>确认拾取</span>
                </div>
                <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px">
                  <button class="btn primary" id="_cdp-start-hover" style="padding:8px 16px;font-size:12px">🎯 开始拾取</button>
                  <button class="btn ghost" id="_cdp-stop-hover" style="padding:8px 12px;font-size:12px" disabled>⏹ 停止</button>
                </div>
                <div id="_cdp-hover-status" style="font-size:11px;color:var(--text-muted,#8b949e);margin-bottom:8px">点击「开始拾取」后切换到浏览器页面操作</div>
                <div id="_cdp-pick-result" style="margin-top:12px"></div>
              </div>
            `;
            
            let hoverPick = null;
            let dblClickTimer = null;
            panel._dblCleanup = () => {
              if (dblClickTimer) { clearTimeout(dblClickTimer); dblClickTimer = null; }
              if (hoverPick && hoverPick.stop) { try { hoverPick.stop(); } catch(_){} hoverPick = null; }
              try { fc.cdpEvaluate('window.__lastDblClick = null'); } catch(_){} 
            };
            const $startBtn = panel.querySelector("#_cdp-start-hover");
            const $stopBtn = panel.querySelector("#_cdp-stop-hover");
            const $hoverStatus = panel.querySelector("#_cdp-hover-status");
            const $result = panel.querySelector("#_cdp-pick-result");
            
            $startBtn.onclick = () => {
              $startBtn.disabled = true;
              $stopBtn.disabled = false;
              $hoverStatus.innerHTML = '<span style="color:#2f81f7">🔄 拾取中… 请在浏览器页面上悬停目标元素，双击确认</span>';
              $result.innerHTML = '';
              
              try {
                hoverPick = fc.cdpStartHoverPick(function(info) {
                  // 实时显示当前悬停的元素信息
                  $hoverStatus.innerHTML = '<span style="color:#7ee787">🎯 当前元素: &lt;' + info.tag + '&gt; ' + (info.id ? 'id=' + info.id : '') + ' ' + (info.selector || '').substring(0, 40) + '</span>';
                });
              } catch(e) {
                $hoverStatus.innerHTML = '<span style="color:#f85149">❌ 启动失败: ' + e.message + '</span>';
              }
            };
            
            $stopBtn.onclick = () => {
              if (hoverPick && hoverPick.stop) hoverPick.stop();
              $startBtn.disabled = false;
              $stopBtn.disabled = true;
              $hoverStatus.innerHTML = '<span style="color:var(--text-muted,#8b949e)">已停止拾取</span>';
            };
            
            // 监听双击事件（通过 CDP 注入到页面）
            const checkDblClick = async () => {
              if ($startBtn.disabled) {
                try {
                  const r = await fc.cdpEvaluate('window.__lastDblClick || null');
                  if (r && r.ok && r.value) {
                    // 双击发生了，执行拾取
                    const pos = typeof r.value === 'string' ? JSON.parse(r.value) : r.value;
                    if (pos && pos.x != null) {
                      $hoverStatus.innerHTML = '<span style="color:#2f81f7">🔄 拾取中…</span>';
                      const pickR = await fc.cdpPickAt(pos.x, pos.y);
                      if (pickR && pickR.ok) {
                        renderPickResult(pickR, $result);
                        $hoverStatus.innerHTML = '<span style="color:#7ee787">✅ 拾取成功</span>';
                        // 清除双击标记
                        fc.cdpEvaluate('window.__lastDblClick = null').catch(()=>{});
                        if (hoverPick && hoverPick.stop) hoverPick.stop();
                        $startBtn.disabled = false;
                        $stopBtn.disabled = true;
                      } else {
                        $hoverStatus.innerHTML = '<span style="color:#f85149">❌ 拾取失败</span>';
                      }
                      return;
                    }
                  }
                } catch(e) {}
                dblClickTimer = setTimeout(checkDblClick, 200);
              }
            };
            checkDblClick();
          };
          panel.querySelector("#_cdp-mode-dblclick").onclick = () => { setPickMode("dblclick"); enterDblMode(); };

          // 坐标拾取
          const enterCoordMode = () => {
            setActiveModeBtn("coord");
            try { panel._dblCleanup && panel._dblCleanup(); } catch(_){}
            $pickArea.innerHTML = `
              <div style="background:var(--bg-soft,#161b22);border:1px solid var(--border,#30363d);border-radius:8px;padding:16px">
                <div style="font-size:12px;color:var(--text-muted,#8b949e);margin-bottom:10px">在浏览器页面上点击目标元素，然后点击「拾取」</div>
                <div style="display:flex;gap:8px;align-items:center">
                  <input id="_cdp-coord-x" type="number" placeholder="X" style="width:80px;padding:6px 8px;border:1px solid var(--border,#30363d);border-radius:6px;background:var(--bg,#0f1419);color:var(--text,#e6edf3);font-size:12px">
                  <input id="_cdp-coord-y" type="number" placeholder="Y" style="width:80px;padding:6px 8px;border:1px solid var(--border,#30363d);border-radius:6px;background:var(--bg,#0f1419);color:var(--text,#e6edf3);font-size:12px">
                  <button class="btn primary" id="_cdp-do-pick" style="padding:6px 16px;font-size:12px">🎯 拾取</button>
                </div>
                <div id="_cdp-pick-result" style="margin-top:12px"></div>
              </div>
            `;
            panel.querySelector("#_cdp-do-pick").onclick = async () => {
              const x = parseInt(panel.querySelector("#_cdp-coord-x").value) || 0;
              const y = parseInt(panel.querySelector("#_cdp-coord-y").value) || 0;
              const $result = panel.querySelector("#_cdp-pick-result");
              $result.innerHTML = '<div style="color:var(--text-muted,#8b949e);font-size:12px">拾取中…</div>';
              const r = await fc.cdpPickAt(x, y);
              if (r && r.ok) {
                renderPickResult(r, $result);
              } else {
                $result.innerHTML = '<div style="color:#f85149;font-size:12px">' + ((r&&r.error)||"拾取失败") + '</div>';
              }
            };
          };
          panel.querySelector("#_cdp-mode-coord").onclick = () => { setPickMode("coord"); enterCoordMode(); };

          // 选择器拾取
          const enterSelectorMode = () => {
            setActiveModeBtn("selector");
            try { panel._dblCleanup && panel._dblCleanup(); } catch(_){}
            $pickArea.innerHTML = `
              <div style="background:var(--bg-soft,#161b22);border:1px solid var(--border,#30363d);border-radius:8px;padding:16px">
                <div style="font-size:12px;color:var(--text-muted,#8b949e);margin-bottom:10px">输入 CSS 选择器定位元素</div>
                <div style="display:flex;gap:8px">
                  <input id="_cdp-selector-input" type="text" placeholder="例如: #kw, input[name=wd], .search-btn" style="flex:1;padding:6px 10px;border:1px solid var(--border,#30363d);border-radius:6px;background:var(--bg,#0f1419);color:var(--text,#e6edf3);font-size:12px">
                  <button class="btn primary" id="_cdp-do-selector" style="padding:6px 16px;font-size:12px">🔍 拾取</button>
                </div>
                <div id="_cdp-pick-result" style="margin-top:12px"></div>
              </div>
            `;
            panel.querySelector("#_cdp-do-selector").onclick = async () => {
              const sel = panel.querySelector("#_cdp-selector-input").value.trim();
              if (!sel) return;
              const $result = panel.querySelector("#_cdp-pick-result");
              $result.innerHTML = '<div style="color:var(--text-muted,#8b949e);font-size:12px">拾取中…</div>';
              const r = await fc.cdpPickBySelector(sel);
              if (r && r.ok) {
                renderPickResult(r, $result);
              } else {
                $result.innerHTML = '<div style="color:#f85149;font-size:12px">' + ((r&&r.error)||"拾取失败") + '</div>';
              }
            };
          };
          panel.querySelector("#_cdp-mode-selector").onclick = () => { setPickMode("selector"); enterSelectorMode(); };

          // 浏览元素
          const enterBrowseMode = async () => {
            setActiveModeBtn("browse");
            try { panel._dblCleanup && panel._dblCleanup(); } catch(_){}
            $pickArea.innerHTML = '<div style="color:var(--text-muted,#8b949e);font-size:12px">加载中…</div>';
            const r = await fc.cdpPickAll();
            if (!r || !r.ok) {
              $pickArea.innerHTML = '<div style="color:#f85149;font-size:12px">' + ((r&&r.error)||"加载失败") + '</div>';
              return;
            }
            const els = r.elements || [];
            let html = '<div style="font-size:12px;color:var(--text-muted,#8b949e);margin-bottom:8px">📋 可交互元素 (' + els.length + ' 个)：</div>';
            html += '<div style="max-height:300px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">';
            els.slice(0, 30).forEach((el, i) => {
              html += '<button class="btn" data-cdp-idx="' + i + '" style="display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;border:1px solid var(--border,#30363d);border-radius:6px;cursor:pointer;background:var(--bg-soft,#161b22);text-align:left;color:var(--text,#e6edf3);font-size:12px">' +
                '<code style="color:#79c0ff;font-size:11px;min-width:50px">&lt;' + el.tag + '&gt;</code>' +
                '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + (el.text || el.id || el.name || "-") + '</span>' +
                '<span style="color:var(--text-muted,#8b949e);font-size:10px">(' + el.rect.x + ',' + el.rect.y + ')</span></button>';
            });
            html += '</div><div id="_cdp-pick-result" style="margin-top:12px"></div>';
            $pickArea.innerHTML = html;
            $pickArea.querySelectorAll("[data-cdp-idx]").forEach((btn) => {
              btn.onclick = async () => {
                const idx = parseInt(btn.dataset.cdpIdx);
                const el = els[idx];
                const $result = $pickArea.querySelector("#_cdp-pick-result");
                const r2 = await fc.cdpPickAt(el.rect.x + el.rect.width/2, el.rect.y + el.rect.height/2);
                if (r2 && r2.ok) {
                  renderPickResult(r2, $result);
                } else {
                  $result.innerHTML = '<div style="color:#f85149;font-size:12px">拾取失败</div>';
                }
              };
            });
          };
          panel.querySelector("#_cdp-mode-browse").onclick = () => { setPickMode("browse"); enterBrowseMode(); };

          // 自动进入已记住的拾取模式（跳过手动选择）
          const modeMap = { dblclick: enterDblMode, coord: enterCoordMode, selector: enterSelectorMode, browse: enterBrowseMode };
          (modeMap[getPickMode()] || enterDblMode)();
        }

        // 渲染拾取结果
        function renderPickResult(r, container) {
          const rect = r.boxModel ? { w: r.boxModel.width, h: r.boxModel.height } : (r.rect || {});
          container.innerHTML = `
            <div style="background:var(--bg,#0f1419);border:1px solid var(--border,#30363d);border-radius:8px;padding:14px">
              <div style="font-size:13px;font-weight:600;color:var(--text,#e6edf3);margin-bottom:10px">✅ 拾取成功</div>
              <div style="display:grid;grid-template-columns:80px 1fr;gap:6px;font-size:12px">
                <span style="color:var(--text-muted,#8b949e)">标签</span><code style="color:#79c0ff">&lt;${r.tag}&gt;</code>
                <span style="color:var(--text-muted,#8b949e)">ID</span><code style="color:#7ee787">${r.id || "-"}</code>
                <span style="color:var(--text-muted,#8b949e)">Name</span><code style="color:#7ee787">${r.name || "-"}</code>
                <span style="color:var(--text-muted,#8b949e)">选择器</span><code style="color:#d2a8ff;font-size:11px;word-break:break-all">${r.selector || "-"}</code>
                <span style="color:var(--text-muted,#8b949e)">尺寸</span><span style="color:var(--text,#e6edf3)">${rect.w||0} × ${rect.h||0}</span>
                <span style="color:var(--text-muted,#8b949e)">文本</span><span style="color:var(--text,#e6edf3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${(r.text||"-").substring(0,40)}</span>
              </div>
              <div style="margin-top:12px;display:flex;gap:8px">
                <button class="btn primary" id="_cdp-confirm" style="padding:6px 16px;font-size:12px">✅ 确认使用</button>
                <button class="btn ghost" id="_cdp-repick" style="padding:6px 12px;font-size:12px">🔄 重新拾取</button>
              </div>
            </div>
          `;
          container.querySelector("#_cdp-confirm").onclick = () => {
            // 转为 ElementRef 格式
            const elObj = {
              __type: "element",
              tag: r.tag,
              id: r.id || "",
              name: r.name || "",
              css: r.selector || "",
              strategy: r.id ? "id" : "css",
              value: r.id ? r.id : (r.selector || ""),
              text: r.text || "",
              attrs: r.attributes || {},
              bbox: r.boxModel ? { x: r.boxModel.content?.[0]||0, y: r.boxModel.content?.[1]||0, w: r.boxModel.width||0, h: r.boxModel.height||0 } : (r.rect || {}),
            };
            closePanel();
            if (typeof applyFn === "function") applyFn(key, elObj);
            toast("✅ 元素已拾取: <" + r.tag + "> " + (r.id || r.selector || ""), "ok");
          };
          container.querySelector("#_cdp-repick").onclick = () => {
            container.innerHTML = "";
          };
        }

      } catch (e) {
        $status.innerHTML = '<span style="color:#f85149">❌ 错误: ' + (e.message || e) + '</span>';
      }
    }

    // 1.12.180: element library to draft format
function elLibToDraft(entry) {
  var r = (entry && entry.ref) || entry || {};
  return {
    mode: r.css ? "css" : r.xpath ? "xpath" : "ref",
    css: r.css || "",
    xpath: r.xpath || "",
    ref: r.ref || r.id || "",
    match: r.match || "first",
    nth: r.nth || 1,
    frame: r.frame || "",
    shadow: !!r.shadow,
    by: r.css ? "css" : r.xpath ? "xpath" : "ref",
    selector: r.css || r.xpath || r.ref || r.id || ""
  };
}

// 1.12.180: open element library picker
// 1.12.186: 显示元素预览
// 1.12.189: lightbox


  
    dom.propBody.querySelectorAll("[data-el-lib-pick]").forEach((btn) => {
    btn.onclick = () => {
    const key = btn.getAttribute("data-el-lib-pick");
    (window.openElLibPicker || function(){})(key, (el) => {
    var elObj = (el && el.ref) || el || {};
    applyElement(key, elObj);
    renderPropPanel();
    markDirty();
    toast("已从元素库选择：" + ((el && el.name) || key), "ok");
    });
    };
    });

    dom.propBody.querySelectorAll("[data-el-pick]").forEach((btn) => {
      btn.onclick = () => openPicker(btn.dataset.elPick, "pick");
    });
    dom.propBody.querySelectorAll("[data-el-pickmode]").forEach((sel) => {
      sel.value = getPickMode();
      sel.onchange = () => {
        setPickMode(sel.value);
        dom.propBody.querySelectorAll("[data-el-pickmode]").forEach((s) => { s.value = sel.value; });
        toast("拾取模式：" + PICK_MODES[sel.value], "ok");
      };
    });
    dom.propBody.querySelectorAll("[data-el-browsel]").forEach((sel) => {
      sel.value = (window._getBrPickPref ? window._getBrPickPref() : "auto");
      sel.onchange = () => {
        if (window._setBrPickPref) window._setBrPickPref(sel.value);
        dom.propBody.querySelectorAll("[data-el-browsel]").forEach((s) => { s.value = sel.value; });
        const names = { auto: "自动", qax: "奇安信", "360": "360安全浏览器" };
        toast("拾取浏览器：" + (names[sel.value] || sel.value), "ok");
      };
    });
    dom.propBody.querySelectorAll("[data-el-edit]").forEach((btn) => {
      btn.onclick = () => openEditor(btn.dataset.elEdit, "edit");
    });
    dom.propBody.querySelectorAll("[data-el-validate]").forEach((btn) => {
      btn.onclick = async () => {
        const key = btn.dataset.elValidate;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        const box = dom.propBody.querySelector(`[data-el-vbox="${key}"]`);
        const shot = dom.propBody.querySelector(`[data-el-shot="${key}"]`);
        if (!cur || !window.flowcraft || !flowcraft.validateElement) {
          if (box) box.innerHTML = `<div class="el-warn">当前环境不支持在线校验</div>`;
          return;
        }
        const sel = cur.inputs[key];
        if (box) box.innerHTML = `<div class="muted">校验中…</div>`;
        try {
          const r = await flowcraft.validateElement({
            selector: sel,
            browserKey: String((cur.inputs && cur.inputs.browser) || ""),
            screenshot: true,
          });
          if (!r || !r.ok) {
            if (box) {
              box.innerHTML = `<div class="el-warn">⚠ ${(r && r.error) || "校验失败"} — 请重新拾取</div>`;
            }
            return;
          }
          const n = r.matched || 0;
          const okCls = r.valid ? "" : "warn";
          if (box) {
            box.innerHTML = r.valid
              ? `<div class="el-ok">✓ 匹配 ${n} 个元素${r.page ? " @ " + esc(String(r.page).slice(0, 40)) : ""}</div>`
              : `<div class="el-warn">⚠ 选择器已失效（匹配 0）— 请重新拾取或修改策略</div>`;
          }
          if (shot && r.screenshot) {
            shot.innerHTML = `<div class="el-shot-cap">元素预览</div><img src="${r.screenshot}" class="el-shot-img" alt="preview"/>`;
          } else if (shot && r.bbox) {
            shot.innerHTML = `<div class="el-shot-cap">bbox ${r.bbox.x},${r.bbox.y},${r.bbox.w}×${r.bbox.h}</div>`;
          }
        } catch (e) {
          if (box) box.innerHTML = `<div class="el-warn">校验异常: ${esc(e.message)}</div>`;
        }
      };
    });
    dom.propBody.querySelectorAll("[data-el-clear]").forEach((btn) => {
      btn.onclick = () => {
        if (!beginAstMutation({ allowDebug: true })) return;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        cur.inputs[btn.dataset.elClear] = null;
        syncAstToCode();
        renderVisual();
        renderPropPanel();
      };
    });

    // ── I2 · if/else-if/else 分支编辑 ──
    const ifMutate = (fn) => {
      if (!beginAstMutation({ allowDebug: true })) return null;
      const cur = findStepSafe(step.id, stepIndexAtRender);
      if (!cur) return null;
      const branches = Array.isArray(cur.inputs.branches) ? cur.inputs.branches : [];
      fn(branches, cur);
      cur.inputs.branches = branches;
      syncAstToCode();
      renderPropPanel();
      return cur;
    };

    dom.propBody.querySelectorAll("[data-ifc-add]").forEach((btn) => {
      btn.onclick = () => {
        ifMutate((branches) => {
          branches.push({
            id: "br" + (branches.length + 1) + "_" + Date.now().toString(36),
            condition: "",
            steps: [],
          });
        });
      };
    });
    dom.propBody.querySelectorAll("[data-ifc-del]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.ifcDel);
        ifMutate((branches) => {
          if (branches[i]) branches.splice(i, 1);
        });
      };
    });
    dom.propBody.querySelectorAll("[data-ifc-up]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.ifcUp);
        ifMutate((branches) => {
          if (i > 0 && branches[i]) {
            const t = branches[i - 1];
            branches[i - 1] = branches[i];
            branches[i] = t;
          }
        });
      };
    });
    dom.propBody.querySelectorAll("[data-ifc-down]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.ifcDown);
        ifMutate((branches) => {
          if (i < branches.length - 1 && branches[i]) {
            const t = branches[i + 1];
            branches[i + 1] = branches[i];
            branches[i] = t;
          }
        });
      };
    });
    dom.propBody.querySelectorAll("[data-ifc-cond]").forEach((inp) => {
      inp.onchange = () => {
        const i = Number(inp.dataset.ifcCond);
        ifMutate((branches) => {
          if (branches[i]) branches[i].condition = inp.value.trim();
        });
      };
    });
    dom.propBody.querySelectorAll("[data-ifc-fx]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.ifcFx);
        const cur = findStepSafe(step.id, stepIndexAtRender);
        const br = cur && cur.inputs?.branches && cur.inputs.branches[i];
        if (!br || !global.CondBuilder) return;
        CondBuilder.open({
          title: (i === 0 ? "IF" : "ELSE IF") + " 条件",
          expr: br.condition || "",
          vars: currentVarMap(),
          onApply: (expr) => {
            ifMutate((branches) => {
              if (branches[i]) branches[i].condition = expr;
            });
            toast("已应用条件", "ok");
          },
        });
      };
    });
    dom.propBody.querySelectorAll("[data-ifc-haselse]").forEach((cb) => {
      cb.onchange = () => {
        if (!beginAstMutation({ allowDebug: true })) return;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        cur.inputs.hasElse = cb.checked;
        if (cb.checked && !Array.isArray(cur.inputs.elseSteps)) cur.inputs.elseSteps = [];
        syncAstToCode();
        renderPropPanel();
      };
    });
    dom.propBody.querySelectorAll("[data-ifc-addstep]").forEach((btn) => {
      btn.onclick = () => {
        const which = btn.dataset.ifcAddstep;
        if (!beginAstMutation({ allowDebug: true })) return;
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        // 默认插入写日志步骤作为执行体示例
        const mkStep = () => ({
          id: "s_" + Math.random().toString(36).slice(2, 8),
          commandId: "flow.log",
          enabled: true,
          inputs: { ...buildCommandInputs(findCommand("flow.log")), level: "info", message: "分支执行" },
        });
        if (which === "else") {
          if (!Array.isArray(cur.inputs.elseSteps)) cur.inputs.elseSteps = [];
          cur.inputs.elseSteps.push(mkStep());
          cur.inputs.hasElse = true;
        } else {
          const i = Number(which);
          const br = (cur.inputs.branches || [])[i];
          if (br) {
            if (!Array.isArray(br.steps)) br.steps = [];
            br.steps.push(mkStep());
          }
        }
        syncAstToCode();
        renderPropPanel();
        toast("已添加分支步骤（可在源码模式细化）", "ok");
      };
    });

    // ── scrape.list 字段编辑 ──
    const sfMutate = (fn) => {
      if (!beginAstMutation({ allowDebug: true })) return null;
      const cur = findStepSafe(step.id, stepIndexAtRender);
      if (!cur) return null;
      const fields = Array.isArray(cur.inputs.fields) ? cur.inputs.fields : [];
      fn(fields, cur);
      cur.inputs.fields = fields;
      syncAstToCode();
      renderPropPanel();
      return cur;
    };

    dom.propBody.querySelectorAll("[data-sf-add]").forEach((btn) => {
      btn.onclick = () => {
        sfMutate((fields) => {
          fields.push({
            name: "col" + (fields.length + 1),
            kind: "text",
            attr: "",
            regex: "",
            selector: null,
          });
        });
      };
    });
    dom.propBody.querySelectorAll("[data-sf-del]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.sfDel);
        sfMutate((fields) => {
          if (fields[i]) fields.splice(i, 1);
        });
      };
    });
    dom.propBody.querySelectorAll("[data-sf-name]").forEach((inp) => {
      inp.onchange = () => {
        const i = Number(inp.dataset.sfName);
        sfMutate((fields) => {
          if (fields[i]) fields[i].name = inp.value.trim() || "col" + (i + 1);
        });
      };
    });
    dom.propBody.querySelectorAll("[data-sf-kind]").forEach((sel) => {
      sel.onchange = () => {
        const i = Number(sel.dataset.sfKind);
        sfMutate((fields) => {
          if (fields[i]) fields[i].kind = sel.value;
        });
      };
    });
    dom.propBody.querySelectorAll("[data-sf-attr]").forEach((inp) => {
      inp.onchange = () => {
        const i = Number(inp.dataset.sfAttr);
        sfMutate((fields) => {
          if (fields[i]) fields[i].attr = inp.value.trim();
        });
      };
    });
    dom.propBody.querySelectorAll("[data-sf-regex]").forEach((inp) => {
      inp.onchange = () => {
        const i = Number(inp.dataset.sfRegex);
        sfMutate((fields) => {
          if (fields[i]) fields[i].regex = inp.value.trim();
        });
      };
    });
    dom.propBody.querySelectorAll("[data-sf-clear]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.sfClear);
        sfMutate((fields) => {
          if (fields[i]) fields[i].selector = null;
        });
      };
    });
    dom.propBody.querySelectorAll("[data-sf-pick]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.sfPick);
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        const fc = window.flowcraft;
        if (!fc || typeof fc.startLivePick !== "function") {
          toast("请使用桌面版进行真实网页自动拾取", "warn");
          return;
        }
        livePick.start({
          key: "fields[" + i + "]",
          mode: "pick",
          commandId: "scrape.field",
          browserKey: String((cur.inputs && cur.inputs.browser) || ""),
          apply: (key, elObj) => {
            const idx = Number(String(key).match(/\[(\d+)\]/)?.[1] ?? i);
            sfMutate((fields) => {
              if (!fields[idx]) fields[idx] = { name: "col" + (idx + 1), kind: "text", attr: "", regex: "", selector: null };
              fields[idx].selector = elObj;
              // 智能推断 kind（表格数据取可见文字：长文本链接=text，短动作链接=href）
              const tag = String(elObj.tag || "").toLowerCase();
              const strategy = elObj.strategy || "";
              const elText = String(elObj.text || "").replace(/\s+/g, " ").trim();
              if (tag === "a" || strategy === "href" || elObj.href) {
                fields[idx].kind = elText && elText.length > 6 ? "text" : "href";
              } else if (tag === "img") fields[idx].kind = "src";
              else if (tag === "input" || tag === "textarea" || tag === "select") fields[idx].kind = "value";
              else fields[idx].kind = "text";
              if (!fields[idx].name || /^col\d+$/.test(fields[idx].name)) {
                // 优先元素文本；纯标签名不当列名
                const raw = String(elObj.text || elObj.name || "").replace(/\s+/g, " ").trim();
                fields[idx].name =
                  raw && !/^(td|th|tr|div|span|a|li|p|img|input|em|label)$/i.test(raw)
                    ? raw.slice(0, 16)
                    : "col" + (idx + 1);
              }
            });
            // 首个字段拾取后自动推断容器
            if (idx === 0 && cur.inputs.container == null) {
              inferContainerFor(cur, elObj);
            }
          },
          fallback: () => toast("拾取失败，请重试", "warn"),
        });
      };
    });

    /** 打开数据抓取向导（W1+W2） */
    function openScrapeWizard(step, stepIndexAtRender) {
      const SW = global.ScrapeWizard;
      if (!SW) {
        toast("向导未加载", "err");
        return;
      }
      const fc = window.flowcraft;
      const cur = step ? findStepSafe(step.id, stepIndexAtRender) : null;
      SW.open({
        toast,
        initial: cur && cur.inputs ? cur.inputs : null,
        browserKey: String((cur && cur.inputs && cur.inputs.browser) || ""),
        startPick: (cb) => {
          livePick.start({
            key: "wizard",
            mode: "pick",
            commandId: "scrape.wizard",
            browserKey: (document.getElementById("sw-browser-sel") || {}).value || String((cur && cur.inputs && cur.inputs.browser) || ""),
            apply: (_k, elObj) => cb(elObj),
            fallback: () => {
              toast("拾取失败，请重试", "warn");
              cb(null);
            },
          });
        },
        inferContainer: (elObj) =>
          fc && fc.scrapeInfer ? fc.scrapeInfer({ selector: elObj }) : Promise.resolve(null),
        preview: (payload) => {
          const wizardBrowser = (document.getElementById("sw-browser-sel") || {}).value || String((cur && cur.inputs && cur.inputs.browser) || "");
          const mergedPayload = Object.assign({}, payload, wizardBrowser ? { browser: wizardBrowser } : {});
          return fc && fc.scrapePreview ? fc.scrapePreview(mergedPayload) : Promise.resolve({ ok: false, error: "当前环境不支持预览" });
        },
        pageInfo: () => (fc && fc.pageInfo ? fc.pageInfo() : Promise.resolve({ ok: true, title: "本地模式", url: "" })),
        onDone: (inputs, meta) => {
          const manual = !!(meta && meta.manual);
          if (cur) {
            if (!beginAstMutation({ allowDebug: true })) return;
            const fresh = findStepSafe(step.id, stepIndexAtRender);
            if (!fresh) {
              toast("步骤已变化，请重新打开向导写入", "warn");
              return;
            }
            fresh.inputs = { ...fresh.inputs, ...inputs };
            syncAstToCode();
            renderVisual();
            renderPropPanel();
            toast(
              manual ? "已写入配置，可在下方属性面板手动微调参数" : "已写入「列表抓取」配置",
              "ok"
            );
            // 手动微调：滚动到属性面板便于继续改
            if (manual && dom.propBody) {
              dom.propBody.scrollIntoView({ block: "nearest" });
            }
          } else {
            // 新建：插入 scrape.list 并写入配置
            insertCommandWithData("scrape.list", inputs);
            if (manual) toast("已插入「列表抓取」，可在右侧属性面板手动微调参数", "ok");
          }
        },
      });
    }

    /** 插入命令并直接写入输入（向导生成） */
    function insertCommandWithData(commandId, inputs) {
      const cmd = findCommand(commandId);
      if (!cmd) return;
      if (global.RpaDebug && RpaDebug.isRunning()) {
        toast("调试进行中，无法插入命令", "warn");
        return;
      }
      if (!beginAstMutation()) return;
      const step = {
        id: "s_" + Math.random().toString(36).slice(2, 8),
        commandId,
        enabled: true,
        inputs: { ...buildStepInputs(cmd), ...(inputs || {}) },
      };
      state.editor.steps.push(step);
      state.editor.selectedStepId = step.id;
      syncAstToCode();
      renderVisual();
      renderPropPanel();
      toast(`已插入「${cmd.name}」`);
    }

    /** 用字段元素推断列表容器 */
    async function inferContainerFor(cur, elObj) {
      if (!window.flowcraft || !flowcraft.scrapeInfer) return;
      try {
        const r = await flowcraft.scrapeInfer({ selector: elObj });
        if (r && r.ok && r.value && r.value.containerCss) {
          if (!beginAstMutation({ allowDebug: true })) return;
          const fresh = findStepSafe(step.id, stepIndexAtRender);
          if (!fresh) return;
          fresh.inputs.container = {
            __type: "element",
            name: "列表容器",
            strategy: "css",
            value: r.value.containerCss,
            css: r.value.containerCss,
            tag: r.value.containerTag || "div",
            text: "",
            attrs: {},
            strategies: [{ id: "inf1", kind: "css", value: r.value.containerCss, score: 80, enabled: true }],
            primary: "inf1",
          };
          syncAstToCode();
          renderPropPanel();
          toast(`已推断列表容器 ${r.value.containerCss}（约 ${r.value.count} 项）`, "ok");
        }
      } catch (_) {}
    }

    // ── 数据抓取向导（W1+W2）──
    dom.propBody.querySelectorAll("[data-sf-wizard]").forEach((btn) => {
      btn.onclick = () => openScrapeWizard(step, stepIndexAtRender);
    });

    dom.propBody.querySelectorAll("[data-sf-preview]").forEach((btn) => {
      btn.onclick = async () => {
        const box = dom.propBody.querySelector(`[data-sf-pbox="${btn.dataset.sfPreview}"]`);
        const cur = findStepSafe(step.id, stepIndexAtRender);
        if (!cur) return;
        if (!window.flowcraft || !flowcraft.scrapePreview) {
          if (box) box.innerHTML = `<div class="el-warn">当前环境不支持抓取预览</div>`;
          return;
        }
        const fields = Array.isArray(cur.inputs.fields) ? cur.inputs.fields : [];
        if (!fields.some((f) => f.selector)) {
          if (box) box.innerHTML = `<div class="el-warn">请先拾取至少一个字段</div>`;
          return;
        }
        if (box) box.innerHTML = `<div class="muted">抓取中…</div>`;
        try {
          const r = await flowcraft.scrapePreview({
            container: cur.inputs.container,
            fields,
            limit: cur.inputs.limit || 0,
            sample: 5,
            browser: (document.getElementById("scrape-browser-sel") || {}).value || undefined,
          });
          if (!r || !r.ok) {
            if (box) box.innerHTML = `<div class="el-warn">⚠ ${(r && r.error) || "抓取失败"}</div>`;
            return;
          }
          const names = r.fields || fields.map((f) => f.name);
          const rows = r.rows || [];
          if (!rows.length) {
            if (box) box.innerHTML = `<div class="el-warn">抓到 0 条，请检查容器/字段选择器</div>`;
            return;
          }
          const head = names.map((n) => `<th>${escapeHtml(n)}</th>`).join("");
          const body = rows
            .map((row) => `<tr>${names.map((n) => `<td>${escapeHtml(String(row[n] ?? "").slice(0, 40))}</td>`).join("")}</tr>`)
            .join("");
          if (box) {
            box.innerHTML = `
              <div class="el-ok">✓ 抓到 ${r.count} 条（预览前 ${rows.length} 条）</div>
              <div class="sf-table-wrap"><table class="sf-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
          }
        } catch (e) {
          if (box) box.innerHTML = `<div class="el-warn">预览异常: ${escapeHtml(e.message)}</div>`;
        }
      };
    });

    // ── 🌐 抓取浏览器手工选择（纯手动模式）──
    (function() {
      const typeSel = document.getElementById("scrape-browser-type");
      const sessSel = document.getElementById("scrape-browser-sel");
      const refreshBtn = document.getElementById("scrape-browser-refresh");
      const bindBtn = document.getElementById("scrape-browser-bind");
      const hint = document.getElementById("scrape-browser-hint");
      if (!sessSel) return;

      async function refreshBrowserList() {
        try {
          const sessions = await window.flowcraft.browserListSessions();
          const items = (sessions && sessions.items) || (sessions && sessions.sessions) || (Array.isArray(sessions) ? sessions : []);
          const curVal = sessSel.value;
          sessSel.innerHTML = '<option value="">手动选择会话</option>';
          items.forEach(function(s) {
            const key = s.key || s.id || "";
            const browser = (s.browser || "chrome").toLowerCase();
            const url = (s.url || "").substring(0, 35);
            const opt = document.createElement("option");
            opt.value = key;
            opt.textContent = browser + " - " + url;
            sessSel.appendChild(opt);
          });
          if (curVal) sessSel.value = curVal;
          if (hint) hint.textContent = items.length ? (items.length + " 个会话，请手动选择") : "暂无会话，请先打开网页后点刷新";
        } catch(e) {
          if (hint) hint.textContent = "获取失败: " + e.message;
        }
      }

      if (refreshBtn) refreshBtn.onclick = refreshBrowserList;

      if (bindBtn) bindBtn.onclick = async function() {
        const browserType = typeSel ? typeSel.value : "chrome";
        if (hint) hint.textContent = "窗口将最小化，请点击目标浏览器窗口...";
        bindBtn.disabled = true;
        try {
          // 1. 最小化编辑器窗口
          await window.flowcraft.winMinimize();
          // 2. 等待用户切换到目标窗口（5秒）
          await new Promise(r => setTimeout(r, 5000));
          // 3. 恢复编辑器窗口
          await window.flowcraft.winRestore();
          // 4. 检测当前活动窗口并绑定
          var r = await window.flowcraft.rpaExec("browser.bind", {
            browser: browserType,
            var: "manualBrowser"
          });
          if (r && r.ok) {
            if (hint) hint.textContent = "✅ 已拾取: " + (r.detail || browserType);
            await refreshBrowserList();
            var k = r.vars && r.vars.manualBrowser;
            if (k) sessSel.value = k;
          } else {
            if (hint) hint.textContent = "❌ " + (r && r.error || "未检测到浏览器窗口，请重试");
          }
        } catch(e) {
          if (hint) hint.textContent = "❌ " + e.message;
          try { await window.flowcraft.winRestore(); } catch(_) {}
        }
        bindBtn.disabled = false;
        bindBtn.textContent = "◎ 手工拾取窗口";
      };

      // 初始：不自动扫描，等用户手动操作
      if (hint) hint.textContent = "请点击🔄刷新，或点「手工拾取窗口」绑定浏览器";
    })();

    $("#p-del").onclick = () => {
      if (!beginAstMutation()) return;
      // 递归删除（顶层或 IF 分支内）
      removeStepDeep(step.id, null, true);
      state.editor.selectedStepId = null;
      syncAstToCode();
      renderVisual();
      renderPropPanel();
    };
  }

  // ─────────────────────────────────────────────────────
  // 调试 / 运行日志
  // ─────────────────────────────────────────────────────
  const runLog = {
    items: [],
    level: "all",
    query: "",
    autoscroll: true,
  };

  function nowTime() {
    const d = new Date();
    return (
      String(d.getHours()).padStart(2, "0") +
      ":" +
      String(d.getMinutes()).padStart(2, "0") +
      ":" +
      String(d.getSeconds()).padStart(2, "0") +
      "." +
      String(d.getMilliseconds()).padStart(3, "0")
    );
  }

  function appendLog(entry) {
    runLog.items.push({ ...entry, tstr: entry.tstr || nowTime() });
    // 保留最近 2000 条
    if (runLog.items.length > 2000) runLog.items.splice(0, runLog.items.length - 2000);
    scheduleLogRender();
    updateLogBadge();
  }

  let logRaf = 0;
  function scheduleLogRender() {
    if (logRaf) return;
    logRaf = requestAnimationFrame(() => {
      logRaf = 0;
      renderLog();
    });
  }

  function clearLog() {
    runLog.items = [];
    renderLog();
    updateLogBadge();
  }

  function updateLogBadge() {
    const n = runLog.items.length;
    if (dom.logBadge) dom.logBadge.textContent = String(n);
    if (dom.mainLogBadge) dom.mainLogBadge.textContent = String(n);
  }

  function filterLogs() {
    const q = (runLog.query || "").trim().toLowerCase();
    return runLog.items.filter((x) => {
      if (runLog.level !== "all" && x.level !== runLog.level) return false;
      if (q) {
        const hay = (x.message + " " + (x.meta?.detail || "")).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderLog() {
    const filtered = filterLogs();
    // 只渲染尾部 300 条，保证长日志不卡
    const slice = filtered.slice(-300);
    const html = slice
      .map(
        (x) => `
      <div class="log-item level-${escapeHtml(x.level)}" data-step-id="${escapeHtml((x.meta && x.meta.id) || "")}">
        <span class="lt">${escapeHtml(x.tstr)}</span>
        <span class="lv">${escapeHtml(x.level)}</span>
        ${x.meta && x.meta.stepNo ? `<span class="ln">#${x.meta.stepNo}</span>` : ""}
        <span class="lm">${escapeHtml(x.message)}${x.meta && x.meta.detail ? ` <span class="muted">· ${escapeHtml(x.meta.detail)}</span>` : ""}</span>
      </div>`
      )
      .join("");
    const more =
      filtered.length > slice.length
        ? `<div class="muted" style="padding:6px;text-align:center">… 共 ${filtered.length} 条，仅显示最近 300</div>`
        : "";
    const empty = `<div class="muted" style="padding:12px;text-align:center">${runLog.items.length ? "无匹配日志" : "暂无日志"}</div>`;
    const content = html ? more + html : empty;
    if (dom.logList && !dom.logBody?.classList.contains("hidden")) {
      dom.logList.innerHTML = content;
      if (runLog.autoscroll) dom.logList.scrollTop = dom.logList.scrollHeight;
    } else if (dom.logList) {
      dom.logList.innerHTML = content;
    }
    if (dom.mainLogList && !dom.mainLogBody?.classList.contains("hidden")) {
      dom.mainLogList.innerHTML = content;
      if (runLog.autoscroll) dom.mainLogList.scrollTop = dom.mainLogList.scrollHeight;
    } else if (dom.mainLogList) {
      dom.mainLogList.innerHTML = content;
    }
  }

  function renderVars() {
    renderFlowVars();
    const el = $("#var-list");
    if (!el) return;
    const q = ($("#vars-filter")?.value || "").trim().toLowerCase();
    const vars = (global.RpaDebug ? RpaDebug.getVars() : []).filter(
      (v) => !q || v.name.toLowerCase().includes(q) || String(v.value).toLowerCase().includes(q)
    );
    if (!vars.length) {
      el.innerHTML = `<div class="muted" style="padding:12px;text-align:center">调试运行后显示变量</div>`;
      return;
    }
    el.innerHTML = vars
      .map((v) => {
        let val = v.value;
        if (Array.isArray(val)) val = `[${val.length} 项] ${val.slice(0, 3).join(", ")}`;
        if (val && typeof val === "object") val = JSON.stringify(val);
        return `
        <div class="var-item">
          <div class="var-name" title="${escapeHtml(v.name)}">${escapeHtml(v.name)}</div>
          <div class="var-val" title="${escapeHtml(val)}">${escapeHtml(val)}</div>
          <div class="var-type">${escapeHtml(v.type)}</div>
        </div>`;
      })
      .join("");
  }

  function switchRightTab(tab) {
    const isEditor = state.layer === "editor";
    const tabs = isEditor ? $("#right-tabs") : $("#main-right-tabs");
    if (!tabs) return;
    tabs.querySelectorAll(".panel-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    const panels = {
      props: [$("#prop-body"), $("#vars-body"), $("#log-body")],
      vars: [$("#prop-body"), $("#vars-body"), $("#log-body")],
      log: [$("#prop-body"), $("#vars-body"), $("#log-body")],
      "main-props": [$("#main-props-body"), $("#main-vars-body"), $("#main-log-body")],
      "main-vars": [$("#main-props-body"), $("#main-vars-body"), $("#main-log-body")],
      "main-log": [$("#main-props-body"), $("#main-vars-body"), $("#main-log-body")],
    };
    const list = panels[tab];
    if (!list) return;
    if (tab === "props" || tab === "main-props") {
      list.forEach((p, i) => p && p.classList.toggle("hidden", i !== 0));
    } else if (tab === "vars" || tab === "main-vars") {
      list.forEach((p, i) => p && p.classList.toggle("hidden", i !== 1));
      if (tab === "main-vars") renderMainVars();
    } else {
      // log
      if (tab === "log") {
        list.forEach((p, i) => p && p.classList.toggle("hidden", i !== 2));
      } else {
        list.forEach((p, i) => p && p.classList.toggle("hidden", i !== 2));
      }
    }
    if (tab === "vars") renderVars();
    if (tab === "log" || tab === "main-log") renderLog();
  }

  function updateDebugStats() {
    if (!dom.debugStats) return;
    const bpCount = global.RpaDebug
      ? RpaDebug.stepBreakpoints.size + RpaDebug.blockBreakpoints.size
      : 0;
    const cursor = global.RpaDebug ? RpaDebug.cursor : null;
    let pos = "—";
    if (cursor) pos = `${(cursor.index ?? 0) + 1}/${state.editor.steps.length || "?"}`;
    else if (state.editor.steps.length) pos = `0/${state.editor.steps.length}`;
    dom.debugStats.textContent = `BP ${bpCount} · ${pos}`;
  }

  /** 更新「运行选中」按钮文案（1.12.128 多选步数） */
  function updateRunSelectedBtn() {
    const btn = document.getElementById("btn-run-selected");
    if (!btn) return;
    const ms = state.editor.multiSel;
    const n = ms ? ms.size : 0;
    if (n > 1) {
      btn.textContent = `▶ 运行选中 ${n} 步`;
      btn.title = `运行选中的 ${n} 个步骤`;
    } else {
      btn.textContent = "▶ 运行选中";
      btn.title = "运行选中步骤（可视化）或选中代码（源代码）";
    }
  }

  function updateDebugBar() {
    if (!global.RpaDebug) return;
    const st = RpaDebug.status;
    // debug-bar merged into topbar-layer2
    dom.debugBadge.textContent = st === "running" ? "RUN" : st === "paused" ? "PAUSED" : "IDLE";
    dom.debugBadge.className = "debug-badge " + st;

    const running = st === "running" || st === "paused";
    const paused = st === "paused";
    const bCont = $("#dbg-continue");
    const bStep = $("#dbg-step");
    const bInto = $("#dbg-into");
    const bStop = $("#dbg-stop");
    if (bCont) bCont.disabled = !paused;
    // 空闲时也可「单步启动」
    if (bStep) bStep.disabled = st === "running";
    if (bInto) {
      const onActivity =
        paused &&
        RpaDebug.cursor?.kind === "blocks" &&
        RpaDebug.cursor?.item?.type === "activity";
      bInto.disabled = !onActivity;
    }
    if (bStop) bStop.disabled = !running;

    const cursor = RpaDebug.cursor;
    const depth = RpaDebug.callDepth || 0;
    const depthTag = depth > 0 ? ` · 嵌套${depth}` : "";
    var statusEl = document.getElementById("debug-status-text");
    if (cursor && cursor.item) {
      const name =
        cursor.item.commandId ||
        cursor.item.props?.name ||
        cursor.item.id;
      if (statusEl) statusEl.textContent =
        st === "paused"
          ? `⏸ ${cursor.kind === "steps" ? "步骤" : "块"} · ${name}${depthTag}`
          : "正在执行…";
    } else {
      if (statusEl) statusEl.textContent =
        st === "running" ? "正在执行…" : "就绪 · 点击步骤左侧圆点设置断点";
    }
    updateDebugStats();
    if (st === "paused" || st === "running") renderVars();
  }

  function onDebugCursor(cursor) {
    // 高亮当前行
    if (cursor && cursor.kind === "steps" && state.editor.mode === "code") {
      const line = state.editor.stepLineMap?.[cursor.id];
      if (line && global.RpaMonaco && RpaMonaco.isReady()) {
        RpaMonaco.revealLine(line);
      }
    }
    // 增量高亮，避免整表重绘
    applyDebugHighlight();
    updateDebugBar();
    // 暂停时优先看变量，运行中看日志
    if (cursor) {
      const isEditor = state.layer === "editor";
      if (isEditor) switchRightTab("vars");
      else switchRightTab("main-log");
    }
  }

  /** 只切换调试相关 class，不重建 DOM */
  function applyDebugHighlight() {
    const cursor = global.RpaDebug ? RpaDebug.cursor : null;
    const stepId = cursor && cursor.kind === "steps" ? cursor.id : null;
    const blockId = cursor && cursor.kind === "blocks" ? cursor.id : null;

    dom.stepList.querySelectorAll(".step-item").forEach((el) => {
      const id = el.dataset.id;
      el.classList.toggle("dbg-current", id === stepId);
    });
    const cur = stepId ? dom.stepList.querySelector(`[data-id="${stepId}"]`) : null;
    if (cur) cur.scrollIntoView({ block: "nearest", behavior: "smooth" });

    dom.mainNodes.querySelectorAll(".fnode").forEach((el) => {
      const id = el.dataset.id;
      el.classList.toggle("dbg-current", id === blockId);
    });
    const curB = blockId ? dom.mainNodes.querySelector(`[data-id="${blockId}"]`) : null;
    if (curB) curB.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function bindDebugEvents() {
    if (!global.RpaDebug) return;

    RpaDebug.on("onLog", (entry) => {
      appendLog(entry);
    });
    RpaDebug.on("onCursor", (cursor) => onDebugCursor(cursor));
    RpaDebug.on("onStatus", () => updateDebugBar());
    RpaDebug.on("onVars", () => renderVars());
    RpaDebug.on("onDone", () => {
      updateDebugBar();
      if (state.layer === "editor") renderVisual();
      else renderMainCanvas();
      renderVars();
    });

    // 工具条
    const bCont = $("#dbg-continue");
    const bStep = $("#dbg-step");
    const bInto = $("#dbg-into");
    const bStop = $("#dbg-stop");
    const bClear = $("#dbg-clear-bp");
    if (bCont) bCont.onclick = () => RpaDebug.continueRun();
    if (bStep) {
      bStep.onclick = () => {
        if (RpaDebug.status === "paused") RpaDebug.stepOver();
        else if (!RpaDebug.isRunning()) startDebug({ stepFirst: true });
      };
    }
    if (bInto) {
      bInto.onclick = () => {
        if (RpaDebug.status === "paused") RpaDebug.stepInto();
      };
    }
    if (bStop) bStop.onclick = () => RpaDebug.stop();
    if (bClear) {
      bClear.onclick = () => {
        RpaDebug.clearAllBp();
        renderVisual();
        renderMainCanvas();
        syncMonacoBreakpoints();
        updateDebugStats();
      };
    }
    const bSpeed = $("#dbg-speed");
    if (bSpeed && global.RpaDebug) {
      RpaDebug.setSpeed(bSpeed.value);
      bSpeed.onchange = () => {
        RpaDebug.setSpeed(bSpeed.value);
        toast("执行速度：" + bSpeed.options[bSpeed.selectedIndex].text, "ok");
      };
    }

    // 帮助
    const openHelp = () => {
      const m = $("#help-modal");
      if (m) m.classList.remove("hidden");
    };
    const closeHelp = () => {
      const m = $("#help-modal");
      if (m) m.classList.add("hidden");
    };
    // btn-help removed (1.12.206) - help in menu
    const bHelpClose = $("#help-close");
    if (bHelpClose) bHelpClose.onclick = closeHelp;
    // 桌面端菜单「帮助 → 快捷键」
    if (window.flowcraft && typeof window.flowcraft.onShowHelp === "function") {
      window.flowcraft.onShowHelp(() => openHelp());
    }
    // 桌面端菜单「视图 → 浏览器扩展管理」
    if (window.flowcraft && typeof window.flowcraft.onShowExtManager === "function") {
      window.flowcraft.onShowExtManager(() => {
        if (window.ExtInstallManager) window.ExtInstallManager.open({});
      });
    }
    // 桌面端菜单「帮助 → 授权管理」
    if (window.flowcraft && typeof window.flowcraft.onShowLicense === "function") {
      window.flowcraft.onShowLicense(() => {
        if (global.LicenseUI) LicenseUI.open();
      });
    }
    // 退出确认（1.12.119）：未保存先问，确认后才真关
    if (window.flowcraft && typeof window.flowcraft.onBeforeClose === "function") {
      window.flowcraft.onBeforeClose(async () => {
        const fc = window.flowcraft;
        if (flowDirty) {
          const v = await showChoice("未保存的修改", "当前流程有未保存修改，退出前是否保存？", [
            { label: "保存并退出", value: "save", primary: true },
            { label: "不保存退出", value: "discard" },
            { label: "取消", value: "cancel" },
          ]);
          if (v === "cancel") return;
          if (v === "save") {
            const ok = await saveCurrent(false);
            if (!ok) return; // 保存失败 → 不退出
          }
          if (fc && fc.confirmClose) fc.confirmClose();
        } else {
          const v = await showChoice("确认退出", "确定要退出 CYAgent 流程编辑器吗？", [
            { label: "确认退出", value: "quit", primary: true },
            { label: "取消", value: "cancel" },
          ]);
          if (v === "quit" && fc && fc.confirmClose) fc.confirmClose();
        }
      });
    }
    const helpModal = $("#help-modal");
    if (helpModal) {
      helpModal.addEventListener("click", (e) => {
        if (e.target === helpModal) closeHelp();
      });
    }

    // 日志面板
    const bindLogUi = (querySel, levelSel, clearSel, scrollSel) => {
      const q = $(querySel);
      const f = $(levelSel);
      const c = $(clearSel);
      const s = $(scrollSel);
      if (q) {
        q.oninput = () => {
          runLog.query = q.value;
          renderLog();
        };
      }
      if (f) {
        f.onchange = () => {
          runLog.level = f.value;
          renderLog();
        };
      }
      if (c) c.onclick = clearLog;
      if (s) {
        s.onclick = () => {
          runLog.autoscroll = !runLog.autoscroll;
          s.classList.toggle("log-autoscroll-on", runLog.autoscroll);
          if (runLog.autoscroll) renderLog();
        };
        s.classList.toggle("log-autoscroll-on", runLog.autoscroll);
      }
    };
    bindLogUi("#log-filter", "#log-level", "#log-clear", "#log-autoscroll");
    bindLogUi("#main-log-filter", "#main-log-level", "#main-log-clear", "#main-log-autoscroll");

    // 变量筛选
    const vf = $("#vars-filter");
    if (vf) vf.oninput = () => renderVars();
    const vc = $("#vars-clear");
    if (vc) vc.onclick = () => {
      if (global.RpaDebug) RpaDebug.clearVars();
      renderVars();
    };

    // 属性 / 变量 / 日志 tab
    const bindTabs = (tabSel) => {
      const wrap = $(tabSel);
      if (!wrap) return;
      wrap.querySelectorAll(".panel-tab").forEach((btn) => {
        btn.addEventListener("click", () => {
          switchRightTab(btn.dataset.tab);
        });
      });
    };
    bindTabs("#right-tabs");
    bindTabs("#main-right-tabs");

    // 日志点击跳到步骤
    const jumpFromLog = (e) => {
      const item = e.target.closest(".log-item");
      if (!item) return;
      const id = item.dataset.stepId;
      if (!id) return;
      // 递归查找（IF 分支内步骤也能跳转）
      if (findStepDeep(id, null, true)) {
        state.editor.selectedStepId = id;
        if (state.layer === "editor") {
          renderVisual();
          renderPropPanel();
          if (state.editor.mode === "code") {
            const line = state.editor.stepLineMap?.[id];
            if (line) RpaMonaco.revealLine(line);
          }
        }
      }
    };
    if (dom.logList) if (dom.logList) dom.logList.addEventListener("click", jumpFromLog);
    if (dom.mainLogList) if (dom.mainLogList) dom.mainLogList.addEventListener("click", jumpFromLog);
    updateDebugBar(); // 初始化按钮状态（否则 HTML 初始 disabled 不会更新）
  }

  /** 启动调试：当前上下文（业务处理 / 主流程） */
  function startDebug(opts = {}) {
    if (!global.RpaDebug) return;
    if (RpaDebug.isRunning()) {
      if (opts.stepFirst) {
        RpaDebug.stepOver();
      } else {
        RpaDebug.continueRun();
      }
      return;
    }
    // 切到日志
    switchRightTab(state.layer === "editor" ? "log" : "main-log");

    if (state.layer === "editor") {
      // 若在源码模式，先同步
      if (state.editor.mode === "code") {
        const text = global.RpaMonaco && RpaMonaco.isReady() ? RpaMonaco.getValue() : state.editor.codeText;
        const { steps, errors } = parseCode(text);
        if (errors.length) {
          toast("源代码有误，无法调试", "err");
          return;
        }
        state.editor.steps = steps;
        const ser = serializeStepsWithMap(steps);
        state.editor.stepLineMap = ser.map;
      }
      RpaDebug.runSteps(state.editor.steps, {
        name: state.editor.activityName,
        stepFirst: !!opts.stepFirst,
      });
    } else {
      RpaDebug.runBlocks(state.main.blocks, state.main.edges, {
        name: "主流程",
        stepFirst: !!opts.stepFirst,
      });
    }
    updateDebugBar();
  }

  /** Monaco 断点与可视化断点同步 */
  function syncMonacoBreakpoints() {
    if (!global.RpaMonaco || !RpaMonaco.isReady()) return;
    const map = state.editor.stepLineMap || {};
    const lines = [];
    for (const id of RpaDebug.stepBreakpoints) {
      const ln = map[id];
      if (ln) lines.push(ln);
    }
    RpaMonaco.setBreakpoints(lines);
    // 当前行
    const cursor = RpaDebug.cursor;
    const curLine =
      cursor && cursor.kind === "steps" ? map[cursor.id] || 0 : 0;
    RpaMonaco.setDebugLine(curLine);
  }

  // ─────────────────────────────────────────────────────
  // 模式切换
  // ─────────────────────────────────────────────────────
  function switchMode(mode) {
    if (mode === state.editor.mode) return;

    if (mode === "code") {
      // AST → code
      const ser = serializeStepsWithMap(state.editor.steps);
      state.editor.codeText = ser.text;
      state.editor.stepLineMap = ser.map;
      state.editor.codeError = null;
      state.editor.mode = "code";
      updateModeUI();
      // Monaco 懒加载：未就绪则加载完成后再绘制（首次切码）
      const paint = () => {
        if (state.editor.mode !== "code") return;
        renderCode();
        setCodeMarkers([]);
        syncMonacoBreakpoints();
        if (global.RpaMonaco && RpaMonaco.isReady()) {
          // 切换显示后刷新布局
          requestAnimationFrame(() => RpaMonaco.layout() || RpaMonaco.focus());
        }
        setStatus("已切换到源代码模式（Monaco）");
      };
      if (global.RpaMonaco && RpaMonaco.isReady()) paint();
      else initMonacoBridge().then(paint).catch(paint);
    } else {
      // code → AST（强制同步）
      const text = global.RpaMonaco && RpaMonaco.isReady() ? RpaMonaco.getValue() : state.editor.codeText;
      if (state.editor.codeError) {
        if (!confirm("源代码存在问题，仍切换到可视化（保留最后一次有效 AST）？")) return;
      } else {
        const { steps, errors } = parseCode(text);
        if (errors.length) {
          toast("源代码有误，无法完整同步", "err");
          return;
        }
        // 保留步骤 id（含 IF 嵌套），否则断点/选中/引用失效
        remapStepIds(state.editor.steps, steps);
        state.editor.steps = steps;
        const ser = serializeStepsWithMap(steps);
        state.editor.stepLineMap = ser.map;
        state.editor.rev++;
      }
      state.editor.mode = "visual";
      updateModeUI();
      renderVisual();
      renderPropPanel();
      syncMonacoBreakpoints();
      setStatus("已切换到可视化模式");
    }
    renderPropPanel();
  }

  // ─────────────────────────────────────────────────────
  // 校验 / 保存 / 运行
  // ─────────────────────────────────────────────────────
  function saveProject() {
    const block = state.layer === "editor" ? findBlock(state.editor.activityId) : null;
    if (block && block.activity) {
      block.activity.steps = state.editor.steps;
      if (state.editor._enteredName !== state.editor.activityName) {
        block.activity.name = state.editor.activityName;
        block.props.name = state.editor.activityName;
      }
    }
    const data = {
      version: "1.0",
      savedAt: new Date().toISOString(),
      main: {
        blocks: state.main.blocks,
        edges: state.main.edges,
      },
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "flowcraft-project.json";
    a.click();
    URL.revokeObjectURL(a.href);
    toast("工程已导出为 JSON");
  }

  /** 流程执行前环境自检（实在智能模式）：检测浏览器扩展，缺失时引导安装 */
  async function preRunEnvCheck() {
    try {
      const fc = window.flowcraft;
      if (!fc || !fc.extCheckStatus) return true;
      const r = await fc.extCheckStatus();
      if (!r || !r.ok) return true;
      const missing = Object.entries(r.results || {}).filter(([, v]) => v.installed && !v.extInstalled);
      if (missing.length === 0) return true;
      const names = missing.map(([, v]) => v.name).join("、");
      const choice = await showChoice("缺少浏览器扩展",
        `检测到 ${names} 未安装「CYAgent 浏览器桥」扩展。\n\n` +
        "「自动拾取/浏览器操作」功能需要此扩展。\n\n" +
        "是否现在安装？（约 1 分钟）",
        [
          { label: "立即安装", value: "install", primary: true },
          { label: "跳过，继续执行", value: "skip" },
          { label: "取消执行", value: "cancel" },
        ]);
      if (choice === "install") { if (window.ExtInstallManager) window.ExtInstallManager.open({}); return false; }
      return choice === "skip";
    } catch (_) { return true; }
  }

  async function runFlow() {
    // 环境自检：浏览器扩展缺失时引导安装
    const canRun = await preRunEnvCheck();
    if (!canRun) return;
    // 快速模拟运行（不进断点）——清空临时断点对比；直接跑调试引擎无断点版本
    if (global.RpaDebug && RpaDebug.isRunning()) {
      RpaDebug.stop();
    }
    startDebug();
  }

  // ─────────────────────────────────────────────────────
  // 全局事件
  // ─────────────────────────────────────────────────────
  function bindGlobal() {
    $("#btn-template") && ($("#btn-template").onclick = loadTemplate);
    // 1.12.192: 函数块（params/returns 直接在块属性面板定义）
    $("#btn-baidu") && ($("#btn-baidu").onclick = loadBaiduDemo);
    $("#btn-new").onclick = newFlow;
    $("#btn-ext-mgr") && ($("#btn-ext-mgr").onclick = () => {
      if (global.ExtManager) ExtManager.open({ onChange: () => { loadExtCommands(); } });
    });
    $("#btn-save").onclick = () => saveCurrent(false);
    $("#btn-save-as").onclick = saveAsNew;
    // ✏️ 改名（问题3）：非阻塞 inline 对话框，避免 prompt() 锁焦点
    $("#btn-rename") && ($("#btn-rename").onclick = function() {
      // 若已有弹窗则关闭
      const old = document.getElementById("_rename-dlg");
      if (old) { old.remove(); return; }
      const dlg = document.createElement("div");
      dlg.id = "_rename-dlg";
      dlg.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--panel,#fff);border:1px solid var(--border,#ccc);border-radius:8px;padding:16px 20px;z-index:10000;box-shadow:0 4px 24px rgba(0,0,0,.25);min-width:320px";
      dlg.innerHTML = `
        <div style="font-size:14px;font-weight:600;margin-bottom:10px">重命名流程</div>
        <input id="_rename-input" value="${escapeHtml(flowName || "未命名流程")}" style="width:100%;padding:6px 10px;border:1px solid var(--border,#ccc);border-radius:4px;font-size:13px;box-sizing:border-box" />
        <div style="margin-top:12px;display:flex;gap:8px;justify-content:flex-end">
          <button class="btn ghost" id="_rename-cancel" style="padding:4px 14px">取消</button>
          <button class="btn primary" id="_rename-ok" style="padding:4px 14px">确定</button>
        </div>`;
      document.body.appendChild(dlg);
      const inp = document.getElementById("_rename-input");
      inp.focus(); inp.select();
      const close = () => { dlg.remove(); };
      document.getElementById("_rename-cancel").onclick = close;
      document.getElementById("_rename-ok").onclick = function() {
        const clean = String(inp.value || "").trim().replace(/[\\/:*?"<>|]/g, "_");
        if (!clean) { toast("名称不能为空", "warn"); inp.focus(); return; }
        close();
        flowName = clean;
        updateFlowInfoDisplay();
        renderBreadcrumb();
        // 若已绑定文件则重命名磁盘文件
        if (flowFilePath && window.flowcraft && flowcraft.flowRename) {
          flowcraft.flowRename({ path: flowFilePath, newName: clean }).then((r) => {
            if (r && r.ok) {
              flowFilePath = r.path;
              updateFlowInfoDisplay();
              toast("已改名 · " + clean, "ok");
            } else {
              toast("已改名（文件重命名失败：" + (r && r.error || "未知") + "）", "warn");
            }
          }).catch(() => { toast("已改名 · " + clean, "ok"); });
        } else {
          toast("已改名 · " + clean, "ok");
        }
        markDirty();
      };
      inp.onkeydown = function(e) {
        if (e.key === "Enter") document.getElementById("_rename-ok").click();
        if (e.key === "Escape") close();
      };
    });
    // 📦 发布（问题4：.cyy 格式）
    $("#btn-publish") && ($("#btn-publish").onclick = async function() {
      try {
        const data = serializeProject();
        if (window.flowcraft && flowcraft.flowPublish) {
          const r = await flowcraft.flowPublish({ data, defaultName: flowName });
          if (r && r.ok) {
            toast("已发布 · " + (r.name || r.path), "ok");
          } else if (r && r.cancelled) {
            // 用户取消
          } else {
            toast("发布失败: " + (r && r.error || "未知错误"), "err");
          }
        } else {
          // 无桌面版：下载 .cyy 文件
          const blob = new Blob([JSON.stringify({ manifest: { name: flowName, version: "1.0", createdAt: new Date().toISOString() }, flow: data }, null, 2)], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = (flowName || "flow") + ".cyy";
          a.click();
          toast("已下载 .cyy 文件", "ok");
        }
      } catch (e) {
        toast("发布失败: " + e.message, "err");
      }
    });
    // 导出图片（1.12.184）
    updateFlowInfoDisplay();
    var _elLibBtn = $("#btn-el-lib");
    if (_elLibBtn) _elLibBtn.onclick = function() {
      if (typeof openElLibPicker === "function") {
        openElLibPicker("", function() {});

      } else {
        var _modal = document.getElementById("el-lib-modal");
        if (_modal) _modal.classList.remove("hidden");
      }
    };
        // 大模型库按钮
    var _llmLibBtn = document.getElementById("btn-llm-lib");
    if (_llmLibBtn) _llmLibBtn.onclick = function() {
      if (typeof LlmLibManager !== "undefined" && LlmLibManager.open) LlmLibManager.open();
      else toast("大模型库管理器未加载", "warn");
    };
    var _expBtn = $("#btn-export-img");
    if (_expBtn) _expBtn.onclick = async () => {
      try {
        const fc = window.flowcraft;
        if (!fc || typeof fc.exportImage !== "function") {
          toast("桌面端不支持图片导出", "warn");
          return;
        }
        // 尝试获取画布区域的裁剪坐标
        let clip = null;
        const canvasWrap = document.getElementById("main-canvas-wrap") || document.getElementById("visual-canvas");
        if (canvasWrap) {
          const rect = canvasWrap.getBoundingClientRect();
          clip = {
            x: Math.max(0, Math.round(rect.left)),
            y: Math.max(0, Math.round(rect.top)),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
        }
        const name = (typeof flowName === "string" && flowName) ? flowName + ".png" : "flow-image.png";
        const r = await fc.exportImage({ clip, defaultName: name, title: "导出流程图片" });
        if (r && r.ok) {
          toast("已导出图片：" + r.path, "ok");
        } else if (r && r.cancelled) {
          toast("已取消导出", "warn");
        } else {
          toast("导出失败：" + ((r && r.error) || "未知错误"), "err");
        }
      } catch (e) {
        toast("导出异常：" + e.message, "err");
      }
    };
    // 第二层保存按钮（1.12.119）：常驻不随 topbar-hideable 隐藏
    (function(){ var _b = $("#btn-save-layer2"); if (_b) _b.onclick = () => saveCurrent(false);})();
    // 撤销/恢复按钮（1.12.133）
    const undoBtn = $("#btn-undo");
    const redoBtn = $("#btn-redo");
    if (undoBtn) undoBtn.onclick = () => undo();
    if (redoBtn) redoBtn.onclick = () => redo();
    // AI 流程编排（1.12.121）：对话式生成步骤 → 确认后纳入
    const _aiFlowBtn = $("#btn-ai-flow");
    if (_aiFlowBtn) _aiFlowBtn.onclick = () => {
      if (global.AIFlow) AIFlow.open({
        onInsert(steps) {
          if (!steps || !steps.length) return;
          for (const s of steps) {
            const cmd = (global.COMMANDS || []).find((c) => c.id === s.commandId);
            if (!cmd) continue;
            const step = {
              id: "s_" + Math.random().toString(36).slice(2, 8),
              commandId: s.commandId,
              enabled: true,
              inputs: { ...buildStepInputs(cmd), ...(s.inputs || {}) },
            };
            state.editor.steps.push(step);
          }
          state.editor.rev++;
          syncAstToCode();
          renderVisual();
          renderPropPanel();
          toast(`已纳入 ${steps.length} 个步骤`, "ok");
        },
      });
    };
    // 帮助文档（1.12.171）
    // 帮助文档已移至顶部「帮助」菜单（1.12.200）
    $("#btn-open")?.addEventListener("click", () => openFlow(null));
    var _histBtn = $("#btn-hist");
    if (_histBtn) _histBtn.onclick = () => {
      // 主流程时高亮历史栏；编辑器时返回主流程
      if (state.layer === "editor") leaveEditor();
      renderHistory();
      toast("流程库在左侧：最近 / 版本", "ok");
    };
    // 双 Tab 切换
    $("#hist-panel")?.querySelectorAll("[data-tab]").forEach((b) => {
      b.onclick = () => {
        state.histTab = b.dataset.tab;
        $("#hist-panel").querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("active", x.dataset.tab === state.histTab));
        renderHistory();
      };
    });
    $("#hist-refresh")?.addEventListener("click", renderHistory);
    $("#hist-save-as")?.addEventListener("click", saveVersion);
    $("#hist-search")?.addEventListener("input", (e) => {
      state.histQuery = e.target.value || "";
      renderHistory();
    });
    $("#btn-browser-cfg") && ($("#btn-browser-cfg").onclick = async () => {
      const fc = window.flowcraft;
      let cur = false;
      try {
        const r = fc && fc.browserPrefsGet ? await fc.browserPrefsGet() : null;
        cur = !!(r && r.item && r.item.headless);
      } catch (_) {}
      const v = await showChoice("浏览器设置", `全局无头模式（默认有界面）：\n当前：${cur ? "无头" : "有界面"}\n· 「打开网页」的无头模式=跟随全局时按此启动\n· 已开浏览器不受影响，仅对之后的打开生效\n· 无头下无法拾取元素（请以有界面模式调试）`, [
        { label: "有界面（默认）", value: "off", primary: !cur },
        { label: "无头模式", value: "on", primary: cur },
        { label: "取消", value: "cancel" },
      ]);
      if (v !== "on" && v !== "off") return;
      try {
        if (fc && fc.browserPrefsSave) await fc.browserPrefsSave({ headless: v === "on" });
        toast(v === "on" ? "全局无头已开启（新打开生效）" : "全局已恢复有界面", "ok");
      } catch (e) {
        toast("设置失败: " + e.message, "err");
      }
    });
    $("#hist-close")?.addEventListener("click", () => {
      $("#hist-drawer")?.classList.add("hidden");
    });
    $("#btn-robot") && ($("#btn-robot").onclick = () => {
      const cur = localStorage.getItem("robot_notify") !== "0";
      localStorage.setItem("robot_notify", cur ? "0" : "1");
      toast(cur ? "执行机器人提示已关闭" : "执行机器人提示已开启", "ok");
      const b = $("#btn-robot");
      if (b) b.style.opacity = cur ? "0.55" : "1";
    });
    // 初始化按钮态（机器人提示开关）
    {
      const b = $("#btn-robot");
      if (b) b.style.opacity = localStorage.getItem("robot_notify") === "0" ? "0.55" : "1";
    }
    $("#btn-theme").onclick = () => {
      const m = $("#theme-menu");
      if (!m) return;
      const show = m.classList.contains("hidden");
      m.classList.toggle("hidden", !show);
    };
    $$("#theme-menu .theme-item").forEach((el) => {
      el.onclick = () => {
        applyTheme(el.dataset.theme);
        $("#theme-menu").classList.add("hidden");
        toast("已切换配色", "ok");
      };
    });

    // 变更自动保存
    const _origRenderMain = renderMainCanvas;
    renderMainCanvas = function () {
      _origRenderMain();
      scheduleAutoSave();
    };
    $("#btn-run").onclick = runFlow;
    $("#btn-debug").onclick = startDebug;
    // 运行选中（1.12.123）：可视化=选中步 / 源代码=选中行对应步
    $("#btn-run-selected").onclick = () => {
      if (!global.RpaDebug) return;
      if (RpaDebug.isRunning()) { toast("调试进行中", "warn"); return; }
      if (state.layer !== "editor") return;
      let stepsToRun = [];
      if (state.editor.mode === "code") {
        // 源代码模式：解析选中行对应 step
        const text = global.RpaMonaco && RpaMonaco.isReady() ? RpaMonaco.getValue() : state.editor.codeText;
        const { steps, errors } = parseCode(text);
        if (errors.length) { toast("源代码有误", "err"); return; }
        state.editor.steps = steps;
        const ser = serializeStepsWithMap(steps);
        state.editor.stepLineMap = ser.map;
        // 取 Monaco 选中行范围内的 steps
        const sel = global.RpaMonaco && RpaMonaco.getSelection ? RpaMonaco.getSelection() : null;
        if (sel && sel.startLine != null && sel.endLine != null) {
          stepsToRun = steps.filter((s) => {
            const ln = ser.map[s.id];
            return ln != null && ln >= sel.startLine && ln <= sel.endLine;
          });
        }
        if (!stepsToRun.length) {
          // 无选区 → 光标所在行的那一步
          const cur = global.RpaMonaco && RpaMonaco.getCursorLine ? RpaMonaco.getCursorLine() : null;
          if (cur != null) {
            const hit = steps.find((s) => ser.map[s.id] === cur);
            if (hit) stepsToRun = [hit];
          }
        }
      } else {
        // 可视化模式：优先多选集，否则单选
        const ms = state.editor.multiSel;
        if (ms && ms.size > 0) {
          stepsToRun = state.editor.steps.filter((s) => ms.has(s.id));
        } else {
          const selId = state.editor.selectedStepId;
          if (selId) {
            const hit = state.editor.steps.find((s) => s.id === selId);
            if (hit) stepsToRun = [hit];
          }
        }
      }
      if (!stepsToRun.length) {
        toast("请先选中步骤（点击步骤行）或选中代码行", "warn");
        return;
      }
      switchRightTab("log");
      RpaDebug.runSteps(stepsToRun, {
        name: state.editor.activityName + "（运行选中 " + stepsToRun.length + " 步）",
      });
      updateDebugBar();
    };
    (function(){ var _b = $("#btn-back"); if (_b) _b.onclick = leaveEditor;})();

    // debug-bar merged into topbar-layer2 — no separate bar to show
    bindDebugEvents();

    // 空状态提示已移除（用户不需要）

    if (dom.modeToggle) dom.modeToggle.addEventListener("click", (e) => {
      const btn = e.target.closest(".mode-btn");
      if (btn) switchMode(btn.dataset.mode);
    });

    // 录制网页操作 → 插入步骤
    const btnRec = $("#_btnRec_removed");
    const btnRecStop = $("#_btnRecStop_removed");
    if (btnRec) {
      if (btnRec) btnRec.onclick = async () => {
        if (!window.flowcraft || !flowcraft.recStart) {
          toast("当前环境不支持录制", "warn");
          return;
        }
        const r = await flowcraft.recStart({ browserKey: "" });
        if (r && r.ok) {
          btnRec.disabled = true;
          if (btnRecStop) btnRecStop.disabled = false;
          toast("已开始录制：在网页上操作，完成后点「停止」", "ok");
          setStatus("录制中… 在网页上点击/输入");
        } else {
          toast((r && r.error) || "录制启动失败", "err");
        }
      };
    }
    if (btnRecStop) {
      if (btnRecStop) btnRecStop.onclick = async () => {
        if (!window.flowcraft || !flowcraft.recStop) return;
        const r = await flowcraft.recStop({ browserKey: "" });
        if (btnRec) btnRec.disabled = false;
        btnRecStop.disabled = true;
        if (!r || !r.ok) {
          toast((r && r.error) || "停止录制失败", "err");
          return;
        }
        const list = r.steps || [];
        if (!list.length) {
          toast("未录到操作", "warn");
          return;
        }
        if (!beginAstMutation({ allowDebug: true })) return;
        for (const s of list) {
          const cmd = findCommand(s.commandId);
          state.editor.steps.push({
            id: "s_" + Math.random().toString(36).slice(2, 8),
            commandId: s.commandId,
            enabled: true,
            inputs: { ...buildCommandInputs(cmd), ...s.inputs },
          });
        }
        syncAstToCode();
        renderVisual();
        toast(`已录制 ${list.length} 步并插入流程`, "ok");
        setStatus(`录制完成 · +${list.length} 步`);
      };
    }

    // 双击名称编辑
    (function(){var _a=$("#activity-name");return _a?_a:document.createElement("div")})().addEventListener("dblclick", () => {
      const input = $("#activity-name-input");
      input.value = state.editor.activityName;
      $("#activity-name").classList.add("hidden");
      input.classList.remove("hidden");
      input.focus();
      input.select();
    });
    (function(){var _a=$("#activity-name-input");if(_a)_a.addEventListener("blur", (e) => {
      state.editor.activityName = e.target.value || state.editor.activityName;
      (function(){var _a=$("#activity-name-input");if(_a)_a.classList.add("hidden");})();
      $("#activity-name").classList.remove("hidden");
      renderEditor();
      renderBreadcrumb();
    });})();
    (function(){var _a=$("#activity-name-input");if(_a)_a.addEventListener("keydown", (e) => {
      if (e.key === "Enter") e.target.blur();
    });})();

    if (dom.cmdSearch) dom.cmdSearch.addEventListener("input", () => {
      state.editor.cmdCursor = -1;
      renderCmdLib();
    });
    // 分类下拉框：触发隐藏.cg按钮保持兼容
    (function() {
      var sel = document.getElementById("cmd-group-sel");
      if (sel) sel.onchange = function() {
        var target = document.querySelector("#cmd-groups .cg[data-g='" + sel.value + "']");
        if (target) target.click();
      };
    })();
    document.querySelectorAll("#cmd-groups .cg").forEach((el) => {
      el.addEventListener("click", () => {
        document.querySelectorAll("#cmd-groups .cg").forEach((x) => x.classList.remove("active"));
        el.classList.add("active");
        state.editor.cmdGroup = el.dataset.g;
        renderCmdLib();
        const vbar = document.querySelector("#vision-cfg-bar");
        if (vbar) vbar.classList.toggle("hidden", el.dataset.g !== "vision");
        const lbar = document.querySelector("#llm-cfg-bar");
        if (lbar) lbar.classList.toggle("hidden", el.dataset.g !== "llm");
      });
    });
    // 图像识别页签顶部：识别接口配置入口
    const vbar = document.querySelector("#vision-cfg-bar");
    if (vbar) vbar.classList.toggle("hidden", (state.editor.cmdGroup || "all") !== "vision");
    const ocrApiBtn = document.querySelector("#btn-ocr-api");
    if (ocrApiBtn) ocrApiBtn.onclick = () => {
      if (global.OcrApiManager) OcrApiManager.open({});
    };


    // 浏览器扩展管理入口（命令面板顶栏常驻）
    const extInstBtn = document.querySelector("#btn-ext-install");
    if (extInstBtn) extInstBtn.onclick = () => {
      if (window.ExtInstallManager) window.ExtInstallManager.open({});
    };
    // 大模型页签顶部：模型接口配置入口
    const lbar = document.querySelector("#llm-cfg-bar");
    if (lbar) lbar.classList.toggle("hidden", (state.editor.cmdGroup || "all") !== "llm");
    const llmApiBtn = document.querySelector("#btn-llm-api");
    if (llmApiBtn) llmApiBtn.onclick = () => {
      if (global.LlmApiManager) LlmApiManager.open({});
    };
    // ── 命令面板快捷键 ──
    // Ctrl+K 聚焦搜索；↑↓ 在结果中移动；Enter 插入；Esc 清空；Alt+1..5 切换分组
    document.addEventListener("keydown", (e) => {
      const inField = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || "");
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        dom.cmdSearch.focus();
        dom.cmdSearch.select();
        toast("命令搜索：↑↓ 选择 · Enter 插入 · Esc 清空", "ok");
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.shiftKey && /^[1-5]$/.test(e.key)) {
        const tabs = document.querySelectorAll("#cmd-groups .cg");
        const idx = Number(e.key) - 1;
        if (tabs[idx]) {
          e.preventDefault();
          tabs[idx].click();
          toast("命令分组：" + tabs[idx].textContent, "ok");
        }
        return;
      }
      // 搜索框内导航
      if (document.activeElement === dom.cmdSearch) {
        const items = Array.from(dom.cmdList.querySelectorAll(".cmd-item"));
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          if (!items.length) return;
          let cur = state.editor.cmdCursor == null ? -1 : state.editor.cmdCursor;
          cur += e.key === "ArrowDown" ? 1 : -1;
          if (cur < 0) cur = items.length - 1;
          if (cur >= items.length) cur = 0;
          state.editor.cmdCursor = cur;
          items.forEach((x) => x.classList.remove("cursor"));
          const el = items[cur];
          el.classList.add("cursor");
          el.scrollIntoView({ block: "nearest" });
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          const cur = state.editor.cmdCursor;
          if (cur != null && items[cur]) {
            insertCommand(items[cur].dataset.cmd);
          } else if (items.length === 1) {
            insertCommand(items[0].dataset.cmd);
          }
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          dom.cmdSearch.value = "";
          state.editor.cmdCursor = -1;
          renderCmdLib();
          dom.cmdSearch.blur();
          return;
        }
      }
    });

    // 可视化画布接受命令拖放
    if (dom.visualCanvas) dom.visualCanvas.addEventListener("dragover", (e) => {
      if (e.dataTransfer.types.includes("text/command")) {
        e.preventDefault();
        dom.visualEmpty.classList.add("drop-target");
      }
    });
    if (dom.visualCanvas) dom.visualCanvas.addEventListener("dragleave", () => {
      dom.visualEmpty.classList.remove("drop-target");
    });
    if (dom.visualCanvas) dom.visualCanvas.addEventListener("drop", (e) => {
      dom.visualEmpty.classList.remove("drop-target");
      const cmdId = e.dataTransfer.getData("text/command");
      if (cmdId) {
        e.preventDefault();
        insertCommand(cmdId);
      }
    });

    /** 判断焦点是否在步骤编辑面板内（visual-canvas 或 code-canvas） */
    function isInStepEditor(el) {
      if (!el || !el.closest) return false;
      return !!(el.closest("#visual-canvas") || el.closest("#code-canvas"));
    }

    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.key === "s") {
        e.preventDefault();
        saveCurrent(false);
      }
      // Ctrl+Z 撤销 / Ctrl+Y 恢复（1.12.133）
      if (e.ctrlKey && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        if (state.layer === "main" && typeof undoMain === "function") undoMain();
        else if (typeof undo === "function") undo();
      }
      if ((e.ctrlKey && (e.key === "y" || e.key === "Y")) || (e.ctrlKey && e.shiftKey && (e.key === "z" || e.key === "Z"))) {
        e.preventDefault();
        if (state.layer === "main" && typeof redoMain === "function") redoMain();
        else if (typeof redo === "function") redo();
      }
      // Ctrl+C / Ctrl+V 复制粘贴步骤（1.12.145 · 作用域：非属性面板）
      // 属性面板/输入框 → 正常文本复制粘贴；其他区域（步骤列表等）→ 复制/粘贴步骤
      if (e.ctrlKey && (e.key === "c" || e.key === "C") && !e.shiftKey && state.layer === "editor") {
        const tgt = e.target;
        if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable)) return;
        if (tgt && tgt.closest && tgt.closest(".prop-panel")) return;
        const ids = state.editor.multiSel && state.editor.multiSel.size > 0
          ? [...state.editor.multiSel]
          : state.editor.selectedStepId ? [state.editor.selectedStepId] : [];
        if (ids.length) {
          e.preventDefault();
          stepClipboard = ids.map((id) => {
            const s = findStepDeep(id, null, true);
            return s ? JSON.parse(JSON.stringify(s)) : null;
          }).filter(Boolean);
          toast(`已复制 ${stepClipboard.length} 个步骤（Ctrl+V 粘贴）`, "ok");
        }
      }
      if (e.ctrlKey && (e.key === "v" || e.key === "V") && !e.shiftKey && state.layer === "editor") {
        const tgt = e.target;
        if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable)) return;
        if (tgt && tgt.closest && tgt.closest(".prop-panel")) return;
        if (!stepClipboard || !stepClipboard.length) { toast("剪贴板为空（先 Ctrl+C 复制步骤）", "warn"); return; }
        e.preventDefault();
        if (!beginAstMutation()) return;
        const inserts = stepClipboard.map((s) => {
          const c = JSON.parse(JSON.stringify(s));
          regenStepIdsDeep(c);
          return c;
        });
        // 插入选中步骤前；无选中则末尾
        const selId = state.editor.selectedStepId;
        if (selId) {
          const idx = state.editor.steps.findIndex((s) => s.id === selId);
          if (idx >= 0) state.editor.steps.splice(idx, 0, ...inserts);
          else state.editor.steps.push(...inserts);
        } else {
          state.editor.steps.push(...inserts);
        }
        syncAstToCode();
        renderVisual();
        renderPropPanel();
        toast(`已粘贴 ${inserts.length} 个步骤`, "ok");
      }
      // F5 继续/启动调试
      if (e.key === "F5" && !e.shiftKey) {
        e.preventDefault();
        if (global.RpaDebug && RpaDebug.status === "paused") {
          RpaDebug.continueRun();
        } else {
          startDebug();
        }
      }
      // Shift+F5 停止
      if (e.key === "F5" && e.shiftKey) {
        e.preventDefault();
        if (global.RpaDebug) RpaDebug.stop();
      }
      // F10 单步
      if (e.key === "F10") {
        e.preventDefault();
        if (global.RpaDebug && RpaDebug.status === "paused") RpaDebug.stepOver();
        else if (global.RpaDebug && !RpaDebug.isRunning()) startDebug({ stepFirst: true });
      }
      // F11 单步进入
      if (e.key === "F11") {
        e.preventDefault();
        if (global.RpaDebug && RpaDebug.status === "paused") RpaDebug.stepInto();
      }
      // F7 切换可视化/源代码
      if (e.key === "F7" && state.layer === "editor") {
        e.preventDefault();
        switchMode(state.editor.mode === "visual" ? "code" : "visual");
      }
      if (e.key === "Delete" && state.layer === "main") {
        if (state.main.selectedEdgeId) {
          pushMainUndo("删除连线");
          state.main.edges = state.main.edges.filter((x) => x.id !== state.main.selectedEdgeId);
          state.main.selectedEdgeId = null;
          renderMainCanvas();
          renderMainProps();
          toast("已删除连线");
        } else if (state.main.selectedId) {
          deleteBlock(state.main.selectedId);
        }
      }
      // ? 帮助
      if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
        const m = $("#help-modal");
        if (m && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          m.classList.toggle("hidden");
        }
      }
      if (e.key === "Escape") {
        const m = $("#help-modal");
        if (m) m.classList.add("hidden");
        // 1.12.128：Esc 清除多选
        if (state.editor.multiSel && state.editor.multiSel.size) {
          state.editor.multiSel.clear();
          if (state.layer === "editor") {
            renderVisual();
            updateRunSelectedBtn();
          }
        }
      }
    });

    // 窗口尺寸变化时刷新 Monaco 布局
    let resizeRaf = 0;
    window.addEventListener("resize", () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        if (global.RpaMonaco && RpaMonaco.isReady()) RpaMonaco.layout();
      });
    });

    // ── 三栏拉伸分隔条（1.12.150）──
    (function initGutters() {
      const grid = document.getElementById("editor-grid");
      const gL = document.getElementById("gutter-left");
      const gR = document.getElementById("gutter-right");
      if (!grid || !gL || !gR) return;
      // 恢复持久化宽度
      try {
        const saved = JSON.parse(localStorage.getItem("fc_panel_widths") || "null");
        if (saved) {
          if (saved.left) grid.style.setProperty("--panel-left-w", saved.left + "px");
          if (saved.right) grid.style.setProperty("--panel-right-w", saved.right + "px");
        }
      } catch (_) {}
      const DEF_L = 240, DEF_R = 300, MIN_L = 150, MAX_L = 500, MIN_R = 200, MAX_R = 600;
      function makeDraggable(gutter, side) {
        let dragging = false;
        if (gutter) gutter.addEventListener("mousedown", (e) => {
          e.preventDefault();
          dragging = true;
          gutter.classList.add("active");
          document.body.style.cursor = "col-resize";
          document.body.style.userSelect = "none";
        });
        document.addEventListener("mousemove", (e) => {
          if (!dragging) return;
          const rect = grid.getBoundingClientRect();
          if (side === "left") {
            const w = Math.max(MIN_L, Math.min(MAX_L, e.clientX - rect.left));
            grid.style.setProperty("--panel-left-w", w + "px");
          } else {
            const w = Math.max(MIN_R, Math.min(MAX_R, rect.right - e.clientX));
            grid.style.setProperty("--panel-right-w", w + "px");
          }
        });
        document.addEventListener("mouseup", () => {
          if (!dragging) return;
          dragging = false;
          gutter.classList.remove("active");
          document.body.style.cursor = "";
          document.body.style.userSelect = "";
          // 持久化
          try {
            const cs = getComputedStyle(grid);
            const lv = parseInt(cs.getPropertyValue("--panel-left-w")) || DEF_L;
            const rv = parseInt(cs.getPropertyValue("--panel-right-w")) || DEF_R;
            localStorage.setItem("fc_panel_widths", JSON.stringify({ left: lv, right: rv }));
          } catch (_) {}
        });
        if (gutter) gutter.addEventListener("dblclick", () => {
          grid.style.setProperty("--panel-left-w", DEF_L + "px");
          grid.style.setProperty("--panel-right-w", DEF_R + "px");
          try { localStorage.removeItem("fc_panel_widths"); } catch (_) {}
        });
      }
      makeDraggable(gL, "left");
      makeDraggable(gR, "right");
    })();

    // ── 主画布三栏分隔条 + 缩放（1.12.168）──
    (function initMainGrid() {
      const grid = document.getElementById("main-grid");
      const gL = document.getElementById("main-gutter-left");
      const gR = document.getElementById("main-gutter-right");
      if (!grid || !gL || !gR) return;
      try {
        const saved = JSON.parse(localStorage.getItem("fc_main_panel_widths") || "null");
        if (saved) {
          if (saved.left) grid.style.setProperty("--main-left-w", saved.left + "px");
          if (saved.right) grid.style.setProperty("--main-right-w", saved.right + "px");
        }
      } catch (_) {}
      const DEF_L = 180, DEF_R = 280, MIN_L = 120, MAX_L = 400, MIN_R = 200, MAX_R = 500;
      function makeDraggable(gutter, side) {
        let dragging = false;
        if (gutter) gutter.addEventListener("mousedown", (e) => {
          e.preventDefault();
          dragging = true;
          gutter.classList.add("active");
          document.body.style.cursor = "col-resize";
          document.body.style.userSelect = "none";
        });
        document.addEventListener("mousemove", (e) => {
          if (!dragging) return;
          const rect = grid.getBoundingClientRect();
          if (side === "left") {
            const w = Math.max(MIN_L, Math.min(MAX_L, e.clientX - rect.left));
            grid.style.setProperty("--main-left-w", w + "px");
          } else {
            const w = Math.max(MIN_R, Math.min(MAX_R, rect.right - e.clientX));
            grid.style.setProperty("--main-right-w", w + "px");
          }
        });
        document.addEventListener("mouseup", () => {
          if (!dragging) return;
          dragging = false;
          gutter.classList.remove("active");
          document.body.style.cursor = "";
          document.body.style.userSelect = "";
          try {
            const cs = getComputedStyle(grid);
            const lv = parseInt(cs.getPropertyValue("--main-left-w")) || DEF_L;
            const rv = parseInt(cs.getPropertyValue("--main-right-w")) || DEF_R;
            localStorage.setItem("fc_main_panel_widths", JSON.stringify({ left: lv, right: rv }));
          } catch (_) {}
        });
        if (gutter) gutter.addEventListener("dblclick", () => {
          grid.style.setProperty("--main-left-w", DEF_L + "px");
          grid.style.setProperty("--main-right-w", DEF_R + "px");
          try { localStorage.removeItem("fc_main_panel_widths"); } catch (_) {}
        });
      }
      makeDraggable(gL, "left");
      makeDraggable(gR, "right");

      // ── 画布 Ctrl+滚轮缩放 ──
      const wrap = document.getElementById("main-canvas-wrap");
      const edgeLayer = document.getElementById("main-edges");
      const nodeLayer = document.getElementById("main-nodes");
      const zoomIndicator = document.getElementById("canvas-zoom-indicator");
      if (!wrap || !edgeLayer || !nodeLayer) return;
      let scale = 1;
      const applyScale = () => {
        const t = "scale(" + scale + ")";
        edgeLayer.style.transform = t;
        nodeLayer.style.transform = t;
        if (zoomIndicator) {
          zoomIndicator.textContent = Math.round(scale * 100) + "%";
          zoomIndicator.style.opacity = "1";
          clearTimeout(applyScale._t);
          applyScale._t = setTimeout(() => { if (zoomIndicator) zoomIndicator.style.opacity = "0.3"; }, 2000);
        }
      };
      edgeLayer.style.transformOrigin = "0 0";
      nodeLayer.style.transformOrigin = "0 0";
      wrap.addEventListener("wheel", (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        const old = scale;
        const delta = e.deltaY > 0 ? 0.9 : 1.1;
        scale = Math.max(0.5, Math.min(3, scale * delta));
        const ratio = scale / old;
        const mx = e.clientX - wrap.getBoundingClientRect().left;
        const my = e.clientY - wrap.getBoundingClientRect().top;
        edgeLayer.style.transformOrigin = (mx - mx * ratio) / scale + "px " + (my - my * ratio) / scale + "px";
        nodeLayer.style.transformOrigin = (mx - mx * ratio) / scale + "px " + (my - my * ratio) / scale + "px";
        applyScale();
      }, { passive: false });
    })();
  }

  // ─────────────────────────────────────────────────────
  // 启动
  // ─────────────────────────────────────────────────────
  let _monacoInitP = null;
  async function initMonacoBridge() {
    if (_monacoInitP) return _monacoInitP;
    _monacoInitP = (async () => {
      if (!global.RpaMonaco || !dom.monacoContainer) return;
      try {
        await RpaMonaco.init({
          container: dom.monacoContainer,
          vsPath: "./monaco/vs",
          value: state.editor.codeText || "# 自动化 DSL\n",
          getCommands: () => COMMANDS,
        });
        RpaMonaco.onDidChange(onCodeInput);
        // glyph margin 点击 → 切换断点
        RpaMonaco.onGlyphClick((line) => {
          const map = state.editor.stepLineMap || {};
          let stepId = null;
          for (const [id, ln] of Object.entries(map)) {
            if (ln === line) {
              stepId = id;
              break;
            }
          }
          if (!stepId) return;
          RpaDebug.toggleStepBp(stepId);
          syncMonacoBreakpoints();
          if (state.layer === "editor") renderVisual();
          updateDebugStats();
        });
        // 若已有 AST 文本，写入编辑器
        if (state.editor.codeText) {
          RpaMonaco.setValue(state.editor.codeText, false);
        }
      syncMonacoBreakpoints();
      if (dom.monacoLoading) dom.monacoLoading.classList.add("done");
      setStatus("Monaco 已就绪 · F7 切换源代码模式");
    } catch (err) {
      console.error(err);
      if (dom.monacoLoading) {
        dom.monacoLoading.innerHTML =
          '<div class="muted" style="padding:20px;text-align:center">Monaco 加载失败：' +
          escapeHtml(err.message || err) +
          "<br>请用本地服务器打开或检查 monaco/vs 目录</div>";
      }
      toast("Monaco 加载失败", "err");
    }
    })();
    return _monacoInitP;
  }

  async function init() {
    // 主题
    try {
      const th = localStorage.getItem("flowcraft_theme");
      if (th) document.documentElement.setAttribute("data-theme", th);
    } catch (_) {}

    initMainPalette();

    // ── 功能3：默认新建模板流程 ──
    try {
      if (!state.main.blocks.length && !flowDirty) {
        loadMinimalTemplate();
        flowName = "未命名流程";
        flowDirty = false;
        renderBreadcrumb();
        renderMainVars();
        renderFlowVars();
        setStatus("就绪 · 拖入块或加载示例流程");
      }
    } catch (e) { console.error("[INIT-1] default flow error:", e.message); }

    // ── 功能1：最近打开文件菜单 ──
    initRecentFlowsMenu();

    var _bsf = $("#btn-save-flow"); if (_bsf) _bsf.onclick = function() { saveCurrent(false); };
  var _buf = $("#btn-undo-flow"); if (_buf) _buf.onclick = function() { if (typeof undo === "function") undo(); };
  var _bul1 = $("#btn-undo-l1"); if (_bul1) _bul1.onclick = function() { if (typeof undoMain === "function") undoMain(); };
  var _brl1 = $("#btn-redo-l1"); if (_brl1) _brl1.onclick = function() { if (typeof redoMain === "function") redoMain(); };
  var _brf = $("#btn-redo-flow"); if (_brf) _brf.onclick = function() { if (typeof redo === "function") redo(); };
  var _br2 = $("#btn-run-2"); if (_br2) _br2.onclick = function() { var _br = $("#btn-run"); if (_br) _br.click(); };
  var _bd2 = $("#btn-debug-2"); if (_bd2) _bd2.onclick = function() { var _bd = $("#btn-debug"); if (_bd) _bd.click(); };
  // 绑定/拾取时最小化编辑器（1.12.241 恢复 1.12.82 功能）
  var _pickHideTimer = null;
  function hideMainForPick() {
    try {
      if (_pickHideTimer) { clearTimeout(_pickHideTimer); _pickHideTimer = null; }
      var _win = global.flowcraft && flowcraft.getCurrentWindow ? flowcraft.getCurrentWindow() : null;
      if (!_win && global.remote) _win = remote.getCurrentWindow();
      if (_win && !_win.isDestroyed()) _win.minimize();
    } catch (e) {}
  }
  function restoreMainWindow() {
    try {
      if (_pickHideTimer) { clearTimeout(_pickHideTimer); _pickHideTimer = null; }
      // 延迟 80ms 恢复，防止迟到的 minimize 定时器
      _pickHideTimer = setTimeout(function() {
        var _win = global.flowcraft && flowcraft.getCurrentWindow ? flowcraft.getCurrentWindow() : null;
        if (!_win && global.remote) _win = remote.getCurrentWindow();
        if (_win && !_win.isDestroyed()) { _win.restore(); _win.focus(); }
        _pickHideTimer = null;
      }, 80);
    } catch (e) {}
  }
  global.hideMainForPick = hideMainForPick;
  global.restoreMainWindow = restoreMainWindow;
  // 浏览器绑定状态指示（1.12.238）
  (function() {
    var _bbs = document.getElementById("browser-bind-status");
    if (!_bbs) return;
    function updateBindStatus() {
      try {
        var fc = global.flowcraft || window.flowcraft;
        if (!fc || typeof fc.browserListSessions !== "function") {
          _bbs.textContent = "\uD83C\uDF10 \u672A\u7ED1\u5B9A";
          _bbs.style.color = "var(--text-3)";
          return;
        }
        fc.browserListSessions().then(function(r) {
          var sessions = (r && r.items) || [];
          if (!sessions.length) {
            _bbs.textContent = "\uD83C\uDF10 \u672A\u7ED1\u5B9A";
            _bbs.style.color = "var(--text-3)";
            return;
          }
          if (sessions.length === 1) {
            var s = sessions[0];
            _bbs.textContent = "\uD83C\uDF10 " + (s.title || s.key || "browser1").substring(0, 20);
            _bbs.style.color = "#3fb950";
            _bbs.title = "已绑定：" + (s.title || s.key) + " · 点击管理";
          } else {
            _bbs.textContent = "\uD83C\uDF10 " + sessions.length + " \u4E2A\u6D4F\u89C8\u5668";
            _bbs.style.color = "#3fb950";
            _bbs.title = sessions.map(function(s) { return s.title || s.key; }).join("\n") + " · 点击管理";
          }
        }).catch(function() {
          _bbs.textContent = "\uD83C\uDF10 \u672A\u7ED1\u5B9A";
          _bbs.style.color = "var(--text-3)";
        });
      } catch(e) {}
    }

    /** 管理平台在线凭证状态（Phase 6） */
    function updateAgentStatus() {
      try {
        var el = document.getElementById("agent-online-status");
        if (!el) return;
        var fc = global.flowcraft || window.flowcraft;
        if (!fc || typeof fc.agentOnlineState !== "function") {
          el.textContent = "\uD83D\uDD17 \u672A\u8FDE\u63A5";
          el.style.color = "var(--text-3)";
          el.title = "管理平台在线凭证状态（需桌面版）";
          return;
        }
        fc.agentOnlineState().then(function(r) {
          var st = r && r.state;
          if (!st || !st.active) {
            el.textContent = "\uD83D\uDD17 \u672A\u767B\u5F55";
            el.style.color = "var(--text-3)";
            el.title = "管理平台在线凭证：未登录 · 点击配置";
          } else {
            el.textContent = "\uD83D\uDD17 \u5728\u7EBF";
            el.style.color = "#3fb950";
            var info = "管理平台在线凭证\n";
            info += "席位: " + (st.config && st.config.seatId || "?") + "\n";
            info += "心跳: " + (st.lastHeartbeat ? String(st.lastHeartbeat).substring(11, 19) : "—") + "\n";
            info += "到期: " + (st.expireAt ? String(st.expireAt).substring(0, 10) : "永久") + "\n";
            info += "点击管理";
            el.title = info;
          }
        }).catch(function() {
          el.textContent = "\uD83D\uDD17 \u672A\u8FDE\u63A5";
          el.style.color = "var(--text-3)";
        });
      } catch(e) {}
    }
    _bbs.onclick = function() {
      var fc = global.flowcraft || window.flowcraft;
      if (!fc || typeof fc.browserListSessions !== "function") {
        toast("当前环境不支持浏览器绑定（需桌面版）", "warn");
        return;
      }
      fc.browserListSessions().then(function(r) {
        var sessions = (r && r.items) || [];
        var lines = sessions.length
          ? sessions.map(function(s, i) { return (i+1) + ". " + (s.title || s.key || "browser") + " (" + (s.url || "").substring(0, 30) + ")"; }).join("\n")
          : "当前无绑定浏览器";
        if (confirm("已绑定浏览器：\n\n" + lines + "\n\n解绑全部？")) {
          sessions.forEach(function(s) {
            if (fc.browserUnbind) fc.browserUnbind({ key: s.key });
          });
          setTimeout(updateBindStatus, 500);
          toast("已解绑全部浏览器", "ok");
        }
      }).catch(function() {});
    };
    // 每 10 秒刷新状态
    setInterval(updateBindStatus, 10000);
    updateBindStatus();
    // 管理平台在线状态（Phase 6）
    if (typeof updateAgentStatus === "function") {
      setInterval(updateAgentStatus, 30000);
      updateAgentStatus();
    }
    // 状态栏点击打开管理平台配置（Phase 7）
    try {
      var _agentEl = document.getElementById("agent-online-status");
      if (_agentEl) {
        _agentEl.addEventListener("click", function() {
          if (global.AgentConfigUI && AgentConfigUI.open) AgentConfigUI.open();
        });
      }
    } catch(e) {}
    // 暴露给外部调用（绑定成功后刷新）
    global.updateBrowserBindStatus = updateBindStatus;
    global.updateAgentOnlineStatus = updateAgentStatus;
    // 绑定成功后自动刷新状态指示
    var _origToast = typeof toast === "function" ? toast : null;
    if (_origToast) {
      window.toast = function(msg, type) {
        _origToast(msg, type);
        if (type === "ok" && msg && (msg.indexOf("已绑定") >= 0 || msg.indexOf("已用调试") >= 0)) {
          updateBindStatus();
        }
      };
    }
  })();
  try { bindGlobal(); } catch(e) { console.error("bindGlobal error:", e); }
    renderMainCanvas();
    renderMainProps();
    setStatus("就绪 · 拖入块或加载示例流程");

    // 旧数据迁移（v1 localStorage → v2 文件 + 最近）
    migrateLegacyData();

    // 恢复：草稿优先（未保存修改），直接载入画布并标记脏
    // 1.12.240 启动始终打开新流程（不恢复历史）
    // 功能3：默认新建带基础块的流程（开始→业务处理→结束）
    try {
      loadMinimalTemplate();
      flowName = "未命名流程";
      flowDirty = false;
      clearDraft();
      setStatus("就绪 · 新建流程");
    } catch(e) {
      console.error("[INIT] loadMinimalTemplate error:", e.message, e.stack);
      setStatus("就绪");
    }
    
    renderHistory();
    renderBreadcrumb();
    // 扩展指令：并入命令库（「扩展」分组）
    loadExtCommands();
    // Monaco 懒加载：启动不阻塞（启动画面更快收起），空闲预热；首次切源代码时保证就绪
    const warmMonaco = () => { initMonacoBridge().catch(() => {}); };
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(warmMonaco, { timeout: 3000 });
    else setTimeout(warmMonaco, 1200);
  }

  /** 扩展组件元数据 → 命令库条目 */
  function extMetaToCmd(meta) {
    if (!meta || !meta.id) return null;
    return {
      id: meta.id,
      name: meta.name || meta.id,
      category: "ext",
      icon: meta.icon || "🧩",
      description: meta.description || "扩展组件（自定义脚本）",
      engine: "ext",
      outputVar: meta.outputVar || "result",
      timeout: meta.timeout,
      inputs: (meta.inputs || []).map((p) => ({
        key: p.key,
        label: p.label || p.key,
        type: p.type || "text",
        default: p.default,
        options: p.options,
        required: !!p.required,
      })),
    };
  }

  /** 读取扩展组件并入 COMMANDS（可重复调用，保存/删除后刷新） */
  async function loadExtCommands() {
    const fc = window.flowcraft;
    if (!fc || !fc.extList) return;
    try {
      const r = await fc.extList();
      const items = (r && r.ok && r.items) || [];
      let changed = false;
      for (const it of items) {
        const cmd = extMetaToCmd(it);
        if (!cmd) continue;
        const idx = COMMANDS.findIndex((c) => c.id === cmd.id);
        if (idx >= 0) {
          if (JSON.stringify(COMMANDS[idx]) !== JSON.stringify(cmd)) { COMMANDS[idx] = cmd; changed = true; }
        } else {
          COMMANDS.push(cmd);
          changed = true;
        }
        COMMAND_MAP.set(cmd.id, cmd);
      }
      // 仅当命令确实变更且属性面板无未保存输入时才重绘，避免销毁正在编辑的输入框
      if (changed && typeof renderCmdLib === "function") {
        const hasDirtyInput = dom.propBody && dom.propBody.querySelector("[data-pkey]:focus");
        if (!hasDirtyInput) renderCmdLib();
      }
    } catch (_) {}
  }

  /** v1 localStorage 数据迁移 → 最近列表 */
  function migrateLegacyData() {
    try {
      const prefs = getPrefs();
      if (prefs.migrated) return;
      const hist = JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
      if (Array.isArray(hist) && hist.length) {
        // 旧历史 → 命名版本（localStorage 兜底列表）
        const list = hist.slice(0, 30);
        localStorage.setItem(HIST_KEY, JSON.stringify(list));
      }
      setPrefs({ migrated: true });
    } catch (_) {}
  }

  // ── 元素库 picker（1.12.232：提取到 IIFE 顶层统一入口）──
openElLibPicker = function openElLibPicker(fieldKey, onPick) {
  window.openElLibPicker = openElLibPicker;
  var root = document.getElementById("el-lib-modal");
  var listBox = document.getElementById("el-lib-list");
  var searchInp = document.getElementById("el-lib-search");
  var cnt = document.getElementById("el-lib-count");
  var statsEl = document.getElementById("el-lib-stats");
  var emptyEl = document.getElementById("el-lib-empty");
  if (!root || !listBox) return;

  var selected = null;
  var checkedSet = new Set();
  var currentGroupFilter = ""; // "" = all
  var pinnedOnly = false;
  var commonOnly = false;

  function getFiltered() {
    var kw = ((searchInp && searchInp.value) || "").trim().toLowerCase();
    var list = (window.ElementLib && window.ElementLib.list) ? window.ElementLib.list() : [];
    // 分组筛选
    if (currentGroupFilter) {
      list = list.filter(function(e) { return e.groupId === currentGroupFilter; });
    }
    // 置顶/常用筛选
    if (pinnedOnly) list = list.filter(function(e) { return e.pinned; });
    if (commonOnly) list = list.filter(function(e) { return (e.useCount || 0) >= 3; });
    // 搜索
    if (kw) {
      list = list.filter(function(e) {
        return (e.name || "").toLowerCase().indexOf(kw) >= 0 ||
          (e.notes || "").toLowerCase().indexOf(kw) >= 0 ||
          (e.url || "").toLowerCase().indexOf(kw) >= 0 ||
          JSON.stringify(e.ref || {}).toLowerCase().indexOf(kw) >= 0;
      });
    }
    // 置顶优先
    list.sort(function(a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0); });
    return list;
  }

  function renderGroups() {
    var gEl = document.getElementById("el-lib-groups");
    if (!gEl) return;
    var groups = (window.ElementLib && window.ElementLib.listGroups) ? window.ElementLib.listGroups() : [];
    var allItems = (window.ElementLib && window.ElementLib.list) ? window.ElementLib.list() : [];
    var html = '<button class="btn sm ' + (!currentGroupFilter ? "primary" : "ghost") + '" data-gid="">全部 ' + allItems.length + '</button>';
    groups.forEach(function(g) {
      var count = allItems.filter(function(x) { return x.groupId === g.id; }).length;
      var active = currentGroupFilter === g.id;
      html += '<button class="btn sm ' + (active ? "primary" : "ghost") + '" data-gid="' + g.id + '" title="' + g.name + '">' + (g.icon || "📁") + ' ' + g.name + ' ' + count + '</button>';
    });
    html += '<button class="btn sm ghost" id="el-lib-add-group" title="新建分组" style="border-style:dashed">＋ 分组</button>';
    gEl.innerHTML = html;
    gEl.querySelectorAll("[data-gid]").forEach(function(btn) {
      btn.onclick = function() {
        currentGroupFilter = btn.getAttribute("data-gid") || "";
        renderGroups();
        renderList();
      };
    });
    var addGroupBtn = document.getElementById("el-lib-add-group");
    if (addGroupBtn) addGroupBtn.onclick = function() {
      showInlinePrompt("分组名称：", "", function(name) {
        if (!name || !name.trim()) return;
        if (window.ElementLib && window.ElementLib.addGroup) {
          window.ElementLib.addGroup(name.trim(), "📁", "#4A90D9");
          renderGroups();
          renderList();
          toast("已创建分组「" + name.trim() + "」", "ok");
        }
      });
    };
  }

  function renderList() {
    var list = getFiltered();
    if (statsEl && window.ElementLib && window.ElementLib.stats) {
      var st = window.ElementLib.stats();
      statsEl.textContent = st.total + " 元素 · " + st.groups + " 分组 · " + st.pinned + " 置顶";
    }
    if (cnt) cnt.textContent = list.length + " 个";
    if (!list.length) {
      listBox.innerHTML = "";
      if (emptyEl) emptyEl.style.display = "block";
      selected = null;
      return;
    }
    if (emptyEl) emptyEl.style.display = "none";

    listBox.innerHTML = list.map(function(e) {
      var r = (e.ref && typeof e.ref === "object") ? e.ref : {};
      var sel = r.css || r.xpath || r.id || "-";
      var selShort = sel.length > 60 ? sel.substring(0, 60) + "…" : sel;
      var isSel = selected && selected.key === e.key;
      var isChecked = checkedSet.has(e.key);
      return '<div class="el-lib-item' + (isSel ? " selected" : "") + '" data-elk="' + e.key + '" style="cursor:pointer;padding:6px 8px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:8px' + (e.pinned ? ";background:rgba(255,215,0,0.06)" : "") + '">' +
        '<input type="checkbox" data-elk-check="' + e.key + '"' + (isChecked ? " checked" : "") + ' style="flex-shrink:0" />' +
        '<div style="flex:1;min-width:0">' +
          '<div style="font-size:12px;font-weight:600;display:flex;align-items:center;gap:4px">' +
            (e.pinned ? '⭐' : '') +
            (e.notes ? '<span style="font-size:11px;color:var(--accent);background:rgba(64,158,255,0.1);padding:1px 5px;border-radius:4px;flex-shrink:0">' + (e.notes.length > 12 ? e.notes.substring(0, 12) + '…' : e.notes) + '</span>' : '') +
            '<span>' + (e.name || e.key) + '</span>' +
            '<span style="font-size:10px;color:var(--text-3)">' + (e.useCount || 0) + '次</span>' +
          '</div>' +
          '<div style="font-size:10px;color:var(--text-3);font-family:monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + sel.replace(/"/g, "&quot;") + '">' + selShort + '</div>' +
          '<div style="font-size:10px;color:var(--text-3)">' + (e.url || "-") + ' · ' + (e.lastUsed || "") + (e.notes ? ' · 📝' : '') + '</div>' +
        '</div>' +
        '<div style="display:flex;gap:2px;flex-shrink:0">' +
          '<button class="btn sm ghost" data-el-pin="' + e.key + '" title="置顶/取消置顶" style="padding:2px 5px;font-size:11px">' + (e.pinned ? '📌' : '📍') + '</button>' +
          '<button class="btn sm ghost" data-el-edit-attr="' + e.key + '" title="编辑" style="padding:2px 5px;font-size:11px">✏️</button>' +
          '<button class="btn sm ghost" data-el-del-one="' + e.key + '" title="删除" style="padding:2px 5px;font-size:11px">🗑</button>' +
        '</div>' +
      '</div>';
    }).join("");

    // 绑定行事件
    listBox.querySelectorAll("[data-elk]").forEach(function(item) {
      item.addEventListener("click", function(ev) {
        if (ev.target.tagName === "BUTTON" || ev.target.tagName === "INPUT") return;
        var elk = item.getAttribute("data-elk");
        selected = (window.ElementLib && window.ElementLib.get) ? window.ElementLib.get(elk) : null;
        listBox.querySelectorAll(".el-lib-item").forEach(function(x) { x.classList.remove("selected"); });
        item.classList.add("selected");
        // 显示预览
        showPreview(selected);
        // 编辑/删除按钮
        (function() {
          var _pa = document.getElementById("el-lib-preview-actions");
          if (_pa) {
            _pa.innerHTML = '<div style="display:flex;gap:8px;margin-top:10px">' +
              '<button class="btn sm primary" data-pv-act="edit" style="flex:1">✏ 编辑元素</button>' +
              '<button class="btn sm" data-pv-act="delete" style="flex:1;color:#f85149;border-color:#f85149">🗑 删除元素</button>' +
              '</div>';
            var _eb = _pa.querySelector("[data-pv-act='edit']");
            if (_eb) _eb.onclick = function() { if (typeof openEditDialog === "function") openEditDialog(elk); };
            var _db = _pa.querySelector("[data-pv-act='delete']");
            if (_db) _db.onclick = function() {
              if (!confirm("确认删除？")) return;
              if (window.ElementLib && window.ElementLib.remove) {
                window.ElementLib.remove(elk);
                showPreview(null);
                renderList();
                renderGroups();
                toast("已删除", "ok");
              }
            };
          }
        })();
        // 编辑/删除按钮
        (function() {
          var _pa = document.getElementById("el-lib-preview-actions");
          if (_pa) {
            _pa.innerHTML = '<div style="display:flex;gap:8px;margin-top:10px">' +
              '<button class="btn sm primary" data-pv-act="edit" style="flex:1">✏ 编辑元素</button>' +
              '<button class="btn sm" data-pv-act="delete" style="flex:1;color:#f85149;border-color:#f85149">🗑 删除元素</button>' +
              '</div>';
            var _eb = _pa.querySelector("[data-pv-act='edit']");
            if (_eb) _eb.onclick = function() { if (typeof openEditDialog === "function") openEditDialog(elk); };
            var _db = _pa.querySelector("[data-pv-act='delete']");
            if (_db) _db.onclick = function() {
              if (!confirm("确认删除？")) return;
              if (window.ElementLib && window.ElementLib.remove) {
                window.ElementLib.remove(elk);
                showPreview(null);
                renderList();
                renderGroups();
                toast("已删除", "ok");
              }
            };
          }
        })();
      });
      item.addEventListener("dblclick", function(ev) {
        if (ev.target.tagName === "BUTTON" || ev.target.tagName === "INPUT") return;
        var elk = item.getAttribute("data-elk");
        var el = (window.ElementLib && window.ElementLib.get) ? window.ElementLib.get(elk) : null;
        if (el) { root.classList.add("hidden"); onPick(el); }
      });
    });

    // checkbox 多选
    listBox.querySelectorAll("[data-elk-check]").forEach(function(cb) {
      cb.addEventListener("change", function() {
        var k = cb.getAttribute("data-elk-check");
        if (cb.checked) checkedSet.add(k); else checkedSet.delete(k);
      });
    });

    // 置顶
    listBox.querySelectorAll("[data-el-pin]").forEach(function(btn) {
      btn.addEventListener("click", function(ev) {
        ev.stopPropagation();
        var k = btn.getAttribute("data-el-pin");
        if (window.ElementLib && window.ElementLib.togglePin) window.ElementLib.togglePin(k);
        renderList();
      });
    });

    // 编辑
    listBox.querySelectorAll("[data-el-edit-attr]").forEach(function(btn) {
      btn.addEventListener("click", function(ev) {
        ev.stopPropagation();
        openEditDialog(btn.getAttribute("data-el-edit-attr"));
      });
    });

    // 单个删除
    listBox.querySelectorAll("[data-el-del-one]").forEach(function(btn) {
      btn.addEventListener("click", function(ev) {
        ev.stopPropagation();
        var k = btn.getAttribute("data-el-del-one");
        var _el = (window.ElementLib && window.ElementLib.get) ? window.ElementLib.get(k) : null;
        var _name = (_el && _el.name) || k;
        if (!confirm("确认删除元素「" + _name + "」？")) return;
        if (window.ElementLib && window.ElementLib.remove) window.ElementLib.remove(k);
        if (selected && selected.key === k) { selected = null; showPreview(null); }
        checkedSet.delete(k);
        renderList();
        renderGroups();
        toast("已删除", "ok");
      });
    });
  }

  // ── 排序按钮 ──
  root.querySelectorAll("[data-el-lib-sort]").forEach(function(btn) {
    btn.onclick = function() {
      if (window.ElementLib && window.ElementLib.sort) window.ElementLib.sort(btn.getAttribute("data-el-lib-sort"));
      renderList();
    };
  });

  // ── 筛选按钮 ──
  var pinFilterBtn = root.querySelector("#el-lib-filter-pinned");
  if (pinFilterBtn) pinFilterBtn.onclick = function() {
    pinnedOnly = !pinnedOnly;
    pinFilterBtn.classList.toggle("primary", pinnedOnly);
    renderList();
  };
  var commonFilterBtn = root.querySelector("#el-lib-filter-common");
  if (commonFilterBtn) commonFilterBtn.onclick = function() {
    commonOnly = !commonOnly;
    commonFilterBtn.classList.toggle("primary", commonOnly);
    renderList();
  };

  // ── 全选/取消 ──
  var selAllBtn = root.querySelector("#el-lib-select-all");
  if (selAllBtn) selAllBtn.onclick = function() {
    getFiltered().forEach(function(e) { checkedSet.add(e.key); });
    renderList();
  };
  var selNoneBtn = root.querySelector("#el-lib-select-none");
  if (selNoneBtn) selNoneBtn.onclick = function() {
    checkedSet.clear();
    renderList();
  };

  // ── 批量删除 ──
  var batchDelBtn = root.querySelector("#el-lib-batch-delete");
  if (batchDelBtn) batchDelBtn.onclick = function() {
    if (!checkedSet.size) { toast("请先勾选元素", "warn"); return; }
    if (!confirm("确认删除 " + checkedSet.size + " 个元素？")) return;
    if (window.ElementLib && window.ElementLib.removeBatch) window.ElementLib.removeBatch([...checkedSet]);
    checkedSet.clear();
    renderList();
    renderGroups();
    toast("已批量删除", "ok");
  };

  // ── 批量归组 ──
  var batchGroupBtn = root.querySelector("#el-lib-batch-group");
  if (batchGroupBtn) batchGroupBtn.onclick = function() {
    if (!checkedSet.size) { toast("请先勾选元素", "warn"); return; }
    var picker = document.getElementById("el-lib-group-picker");
    var pickerBody = document.getElementById("el-lib-group-picker-body");
    if (!picker || !pickerBody) return;
    var groups = (window.ElementLib && window.ElementLib.listGroups) ? window.ElementLib.listGroups() : [];
    pickerBody.innerHTML = groups.map(function(g) {
      return '<button class="btn sm ghost" data-move-gid="' + g.id + '" style="width:100%;margin:2px 0;text-align:left">' + (g.icon || "📁") + ' ' + g.name + '</button>';
    }).join("") + '<button class="btn sm ghost" data-move-gid="" style="width:100%;margin:2px 0;text-align:left">移除分组</button>';
    picker.classList.remove("hidden");
    pickerBody.querySelectorAll("[data-move-gid]").forEach(function(b) {
      b.onclick = function() {
        var gid = b.getAttribute("data-move-gid") || "";
        if (window.ElementLib && window.ElementLib.moveToGroup) window.ElementLib.moveToGroup([...checkedSet], gid);
        picker.classList.add("hidden");
        checkedSet.clear();
        renderList();
        renderGroups();
        toast("已归组", "ok");
      };
    });
  };

  // ── 验证 ──
  var validateBtn = root.querySelector("#el-lib-validate");
  if (validateBtn) validateBtn.onclick = function() {
    if (!window.ElementLib || !window.ElementLib.validateBatch) { toast("验证功能不可用", "warn"); return; }
    var results = window.ElementLib.validateBatch();
    var invalid = results.filter(function(r) { return !r.valid; });
    if (invalid.length === 0) {
      toast("全部 " + results.length + " 个元素验证通过 ✓", "ok");
    } else {
      toast(invalid.length + " 个元素缺少选择器", "warn");
      console.warn("Invalid elements:", invalid);
    }
  };

  // ── 自动归组 ──
  var autoGroupBtn = root.querySelector("#el-lib-auto-group");
  if (autoGroupBtn) autoGroupBtn.onclick = function() {
    if (!window.ElementLib || !window.ElementLib.autoGroupByDomain) { toast("自动归组不可用", "warn"); return; }
    var moved = window.ElementLib.autoGroupByDomain();
    renderGroups();
    renderList();
    toast("已按域名自动归组 " + moved + " 个元素", "ok");
  };

  // ── 导出 ──
  var exportBtn = root.querySelector("#el-lib-export");
  if (exportBtn) exportBtn.onclick = function() {
    if (!window.ElementLib || !window.ElementLib.exportLib) return;
    var scope = {};
    if (checkedSet.size > 0) {
      scope.keys = [...checkedSet];
    } else if (currentGroupFilter) {
      scope.groupId = currentGroupFilter;
    }
    var data = window.ElementLib.exportLib(scope);
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "cyagent-elements-" + new Date().toISOString().slice(0, 10) + ".cyel";
    a.click();
    URL.revokeObjectURL(a.href);
    toast("已导出 " + data.elements.length + " 个元素", "ok");
  };

  // ── 导入 ──
  var importBtn = root.querySelector("#el-lib-import");
  if (importBtn) importBtn.onclick = function() {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".cyel,.json";
    inp.onchange = function() {
      if (!inp.files || !inp.files[0]) return;
      var reader = new FileReader();
      reader.onload = function() {
        try {
          var data = JSON.parse(reader.result);
          if (!data || data.type !== "element-library") {
            toast("无效的元素库文件", "err");
            return;
          }
          showInlinePrompt("导入 " + (data.elements ? data.elements.length : 0) + " 个元素，冲突策略(skip/overwrite/append):", "skip", function(strategy) {
            if (!strategy) return;
            strategy = strategy.trim().toLowerCase();
            if (strategy !== "skip" && strategy !== "overwrite" && strategy !== "append") {
              toast("无效策略", "warn");
              return;
            }
            var result = window.ElementLib.importLib(data, strategy);
            if (result.ok) {
              renderGroups();
              renderList();
              toast("导入成功：" + result.imported + " 新增、" + result.overwritten + " 覆盖、" + result.skipped + " 跳过", "ok");
            } else {
              toast("导入失败：" + result.error, "err");
            }
          });
        } catch (e) {
          toast("解析失败：" + e.message, "err");
        }
      };
      reader.readAsText(inp.files[0]);
    };
    inp.click();
  };

  // ── 确认/取消 ──
  var okBtn = root.querySelector("[data-el-lib-ok]");
  if (okBtn) okBtn.onclick = function() {
    if (!selected) { toast("请先选择一个元素", "warn"); return; }
    root.classList.add("hidden");
    onPick(selected);
  };
  function _closeLib() { root.classList.add("hidden"); }
  var cancelBtn = root.querySelector("[data-el-lib-cancel]");
  if (cancelBtn) cancelBtn.onclick = _closeLib;
  var closeBtnX = document.getElementById("el-lib-close");
  if (closeBtnX) { closeBtnX.onclick = function() { var _m = document.getElementById("el-lib-modal"); if (_m) _m.classList.add("hidden"); }; }
  if (searchInp) searchInp.oninput = renderList;

  selected = null;
  checkedSet.clear();
  pinnedOnly = false;
  commonOnly = false;
  currentGroupFilter = "";
  renderGroups();
  renderList();
  root.classList.remove("hidden");
}

  // ── 元素库辅助函数（1.12.232：提到 IIFE 顶层）──
function openImageLightbox(src) {
  if (!src) return;
  var overlay = document.createElement("div");
  overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.85);display:flex;align-items:center;justify-content:center;cursor:zoom-out";
  var img = document.createElement("img");
  img.src = src;
  img.style.cssText = "max-width:95vw;max-height:92vh;object-fit:contain;border-radius:4px";
  overlay.appendChild(img);
  function closeLB() {
    document.removeEventListener("keydown", escH);
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }
  function escH(e) { if (e.key === "Escape") closeLB(); }
  overlay.addEventListener("click", closeLB);
  document.addEventListener("keydown", escH);
  document.body.appendChild(overlay);
}

function showPreview(el) {
  var placeholder = document.getElementById("el-lib-preview-placeholder");
  var detail = document.getElementById("el-lib-preview-detail");
  if (!placeholder || !detail) return;
  if (!el) {
    placeholder.style.display = "block";
    detail.style.display = "none";
    return;
  }
  placeholder.style.display = "none";
  detail.style.display = "block";

  var nameEl = document.getElementById("el-lib-preview-name");
  var tagEl = document.getElementById("el-lib-preview-tag");
  var shotEl = document.getElementById("el-lib-preview-screenshot");
  var bodyEl = document.getElementById("el-lib-preview-body");
  if (nameEl) nameEl.textContent = el.name || el.key;
  if (tagEl) tagEl.textContent = el.notes || el.source || "元素";
  if (shotEl) {
    if (el.screenshot) {
      shotEl.innerHTML = '<img src="' + el.screenshot + '" style="width:100%;height:auto;max-height:100%;object-fit:contain;cursor:zoom-in;image-rendering:high-quality" data-lb />';var lbI=shotEl.querySelector('[data-lb]');if(lbI)lbI.addEventListener('click',function(){openImageLightbox(el.screenshot);});
    } else {
      shotEl.innerHTML = '<span class="muted" style="font-size:11px">暂无截图</span>';
    }
  }
  if (bodyEl) {
    var r = (el.ref && typeof el.ref === "object") ? el.ref : {};
    var lines = [];
    if (r.css) lines.push("CSS: " + r.css);
    if (r.xpath) lines.push("XPath: " + r.xpath);
    if (r.id) lines.push("ID: " + r.id);
    if (el.url) lines.push("URL: " + el.url);
    if (el.notes) lines.push("备注: " + el.notes);
    lines.push("使用: " + (el.useCount || 0) + " 次 · 创建: " + (el.createdAt || "-") + " · 最后: " + (el.lastUsed || "-"));
    bodyEl.innerHTML = lines.map(function(l) {
      return '<div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + l.replace(/"/g, "&quot;") + '">' + l + '</div>';
    }).join("");
    // 操作按钮
    var actionEl = document.getElementById("el-lib-preview-actions");
    if (actionEl) {
      actionEl.innerHTML = '<div style="display:flex;gap:8px;margin-top:10px">' +
        '<button class="btn sm primary" id="el-lib-pv-edit" style="flex:1">✏ 编辑元素</button>' +
        '<button class="btn sm" id="el-lib-pv-delete" style="flex:1;color:#f85149;border-color:#f85149">🗑 删除元素</button>' +
        '</div>';
      var _pvEditBtn = document.getElementById("el-lib-pv-edit");
      if (_pvEditBtn) _pvEditBtn.onclick = function() { if (el && el.key) openEditDialog(el.key); };
      var _pvDelBtn = document.getElementById("el-lib-pv-delete");
      if (_pvDelBtn) _pvDelBtn.onclick = function() {
        if (!el || !el.key) return;
        if (!confirm("确认删除元素「" + (el.name || el.key) + "」？")) return;
        if (window.ElementLib && window.ElementLib.remove) {
          window.ElementLib.remove(el.key);
          showPreview(null);
          if (typeof renderList === "function") renderList();
          if (typeof renderGroups === "function") renderGroups();
          toast("已删除", "ok");
        }
      };
    }
  }
  var pvEditBtn = document.getElementById("el-lib-preview-edit");
  if (pvEditBtn) {
    pvEditBtn.onclick = function() {
      if (el && el.key) openEditDialog(el.key);
    };
  }
}

  window.showPreview = showPreview;
  window.openImageLightbox = openImageLightbox;

  // ── 元素库全局辅助函数（1.12.232）──
  function openImageLightbox(src) {
    if (!src) return;
    var overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.85);display:flex;align-items:center;justify-content:center;cursor:zoom-out";
    var img = document.createElement("img");
    img.src = src;
    img.style.cssText = "max-width:95vw;max-height:92vh;object-fit:contain;border-radius:4px";
    overlay.appendChild(img);
    function closeLB() {
      document.removeEventListener("keydown", escH);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }
    function escH(e) { if (e.key === "Escape") closeLB(); }
    overlay.addEventListener("click", closeLB);
    document.addEventListener("keydown", escH);
    document.body.appendChild(overlay);
  }



  // ── 元素编辑弹窗（1.12.234：提到 IIFE 顶层统一入口）──
  function openEditDialog(key) {
    var el = (window.ElementLib && window.ElementLib.get) ? window.ElementLib.get(key) : null;
    if (!el) return;
    var modal = document.getElementById("el-lib-edit");
    if (!modal) return;
    var r = (el.ref && typeof el.ref === "object") ? el.ref : {};

  var tabPvBtn = document.getElementById("el-edit-tab-preview");
  var tabFtBtn = document.getElementById("el-edit-tab-features");
  var panelPv = document.getElementById("el-edit-panel-preview");
  var panelFt = document.getElementById("el-edit-panel-features");
  function switchTab(which) {
    if (which === "preview") {
      if (panelPv) panelPv.style.display = "block";
      if (panelFt) panelFt.style.display = "none";
      if (tabPvBtn) { tabPvBtn.style.borderBottom = "2px solid var(--accent)"; tabPvBtn.style.fontWeight = "700"; tabPvBtn.classList.remove("ghost"); }
      if (tabFtBtn) { tabFtBtn.style.borderBottom = "none"; tabFtBtn.style.fontWeight = "400"; tabFtBtn.classList.add("ghost"); }
    } else {
      if (panelPv) panelPv.style.display = "none";
      if (panelFt) panelFt.style.display = "block";
      if (tabPvBtn) { tabPvBtn.style.borderBottom = "none"; tabPvBtn.style.fontWeight = "400"; tabPvBtn.classList.add("ghost"); }
      if (tabFtBtn) { tabFtBtn.style.borderBottom = "2px solid var(--accent)"; tabFtBtn.style.fontWeight = "700"; tabFtBtn.classList.remove("ghost"); }
    }
  }
  if (tabPvBtn) tabPvBtn.onclick = function() { switchTab("preview"); };
  if (tabFtBtn) tabFtBtn.onclick = function() { switchTab("features"); };
  switchTab("preview"); // 默认显示预览

  // 截图预览
  var shotEl = document.getElementById("el-edit-screenshot");
  if (shotEl) {
    if (el.screenshot) {
shotEl.innerHTML = '<img src="' + el.screenshot + '" style="max-width:100%;max-height:100%;object-fit:contain;cursor:zoom-in;image-rendering:high-quality" data-edit-lb />';var editLb=shotEl.querySelector('[data-edit-lb]');if(editLb)editLb.addEventListener('click',function(){openImageLightbox(el.screenshot);});
    } else {
      shotEl.innerHTML = '<span class="muted" style="font-size:11px">暂无截图</span>';
    }
  }

  // 文本预览
  var namePv = document.getElementById("el-edit-preview-name");
  var infoPv = document.getElementById("el-edit-preview-info");
  if (namePv) namePv.textContent = el.name || el.key;
  if (infoPv) {
    var infoLines = [];
    if (r.css) infoLines.push("CSS: " + r.css);
    if (r.xpath) infoLines.push("XPath: " + r.xpath);
    if (r.id) infoLines.push("ID: " + r.id);
    if (el.url) infoLines.push("URL: " + el.url);
    infoLines.push("使用 " + (el.useCount || 0) + " 次 · 创建 " + (el.createdAt || "-"));
    infoPv.innerHTML = infoLines.map(function(l) { return '<div>' + l + '</div>'; }).join("");
  }

  // 表单字段
  var nameInp = document.getElementById("el-edit-name");
  var notesInp = document.getElementById("el-edit-notes");
  if (nameInp) nameInp.value = el.name || "";
  if (notesInp) notesInp.value = el.notes || "";

  // 特征列表
  var features = r.features || (window.ElementLib && window.ElementLib.extractFeatures ? window.ElementLib.extractFeatures(r) : []);
  if (!features.length && (r.css || r.xpath)) {
    features = [{ enabled: true, type: "tag", name: "tag-name", value: "*" }];
    if (r.id) features.push({ enabled: true, type: "id", name: "id", value: r.id });
    if (r.css) features.push({ enabled: true, type: "attr", name: "selector", value: r.css });
  }

  function renderFeatures() {
    var container = document.getElementById("el-edit-features");
    if (!container) return;
    container.innerHTML = features.map(function(f, idx) {
      var typeColors = { tag: "#4A90D9", id: "#67C23A", class: "#E6A23C", attr: "#909399" };
      var color = typeColors[f.type] || "#909399";
      return '<div style="display:flex;align-items:center;gap:6px;padding:3px 8px;border-bottom:1px solid var(--border);font-size:11px">' +
        '<input type="checkbox" data-feat-enable="' + idx + '"' + (f.enabled ? " checked" : "") + ' style="flex-shrink:0" />' +
        '<span style="width:50px;flex-shrink:0"><span style="padding:1px 5px;border-radius:4px;background:' + color + ';color:#fff;font-size:10px">' + f.type + '</span></span>' +
        '<input data-feat-name="' + idx + '" value="' + (f.name || "").replace(/"/g, "&quot;") + '" style="flex:1;min-width:0;padding:2px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px;font-family:monospace" />' +
        '<input data-feat-value="' + idx + '" value="' + (f.value || "").replace(/"/g, "&quot;") + '" style="flex:2;min-width:0;padding:2px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px;font-family:monospace" />' +
        '<button data-feat-del="' + idx + '" style="width:22px;height:22px;border:none;background:none;cursor:pointer;font-size:11px;flex-shrink:0">🗑</button>' +
      '</div>';
    }).join("");
    container.querySelectorAll("[data-feat-enable]").forEach(function(cb) {
      cb.onchange = function() {
        features[Number(cb.getAttribute("data-feat-enable"))].enabled = cb.checked;
        updateFilterResult();
      };
    });
    container.querySelectorAll("[data-feat-name]").forEach(function(inp) {
      inp.onchange = function() {
        features[Number(inp.getAttribute("data-feat-name"))].name = inp.value.trim();
        updateFilterResult();
      };
    });
    container.querySelectorAll("[data-feat-value]").forEach(function(inp) {
      inp.oninput = function() {
        features[Number(inp.getAttribute("data-feat-value"))].value = inp.value;
        updateFilterResult();
      };
    });
    container.querySelectorAll("[data-feat-del]").forEach(function(btn) {
      btn.onclick = function() {
        features.splice(Number(btn.getAttribute("data-feat-del")), 1);
        renderFeatures();
      };
    });
    updateFilterResult();
  }

  function updateFilterResult() {
    var resultEl = document.getElementById("el-edit-filter-result");
    if (!resultEl) return;
    var enabled = features.filter(function(f) { return f.enabled && f.value; });
    if (!enabled.length) {
      resultEl.innerHTML = '<span class="muted">未启用任何特征</span>';
      return;
    }
    var sel = window.ElementLib && window.ElementLib.buildSelector ? window.ElementLib.buildSelector(features) : "";
    var matchInfo = enabled.map(function(f) {
      var wc = (f.value.indexOf("*") >= 0 || f.value.indexOf("?") >= 0);
      return f.name + "=" + f.value + (wc ? " [通配]" : " [精确]");
    }).join("  ");
    resultEl.innerHTML = '<div style="font-weight:600;color:var(--accent)">' + sel + '</div>' +
      '<div class="muted" style="margin-top:2px">' + matchInfo + '</div>' +
      '<div class="muted" style="margin-top:2px">启用 ' + enabled.length + ' 个特征</div>';
  }

  var addBtn = document.getElementById("el-edit-add-feature");
  if (addBtn) addBtn.onclick = function() {
    features.push({ enabled: true, type: "attr", name: "", value: "" });
    renderFeatures();
  };

  var whBtn = document.getElementById("el-edit-wildcard-help");
  var whDetail = document.getElementById("el-edit-wildcard-detail");
  if (whBtn && whDetail) {
    whBtn.onclick = function() {
      whDetail.style.display = whDetail.style.display === "none" ? "block" : "none";
    };
    whDetail.style.display = "none";
  }

  // 保存
  var saveBtn = document.getElementById("el-edit-save");
  if (saveBtn) saveBtn.onclick = function() {
    var patch = {};
    if (nameInp && nameInp.value.trim()) patch.name = nameInp.value.trim();
    if (notesInp) patch.notes = notesInp.value;
    var newRef = Object.assign({}, r);
    newRef.features = features;
    if (window.ElementLib && window.ElementLib.buildSelector) {
      var css = window.ElementLib.buildSelector(features);
      if (css) newRef.css = css;
    }
    patch.ref = newRef;
    if (window.ElementLib && window.ElementLib.update) window.ElementLib.update(key, patch);
    modal.classList.add("hidden");
    if (typeof renderList === "function") renderList();
    if (typeof renderGroups === "function") renderGroups();
    showPreview(window.ElementLib.get(key));
    toast("已保存修改", "ok");
  };

  // 取消 / ✕（用 addEventListener 避免覆盖）
  function closeEdit() { modal.classList.add("hidden"); }
  var cancelBtn = document.getElementById("el-edit-cancel");
  if (cancelBtn) { cancelBtn.onclick = null; cancelBtn.addEventListener("click", closeEdit); }
  var closeBtn = document.getElementById("el-lib-edit-close");
  if (closeBtn) { closeBtn.onclick = null; closeBtn.addEventListener("click", closeEdit); }

  renderFeatures();
  modal.classList.remove("hidden");
}

  init();

  // 1.12.222: ensure openElLibPicker is globally accessible
  window.openElLibPicker = openElLibPicker;
  // 测试接口（仅开发环境）
  if (typeof window !== "undefined") {
    window.__test = {
      state, createBlock, findBlock, deleteBlock, pushUndo, undo, redo,
      undoStack, redoStack, renderMainCanvas, renderMainProps, renderEdges,
    };
  }
})();
