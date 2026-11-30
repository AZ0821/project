/* ═══════════════════════════════════════════════════════
   CYAgent 执行器
   - 流程列表 / 手动执行 / 定时执行（天/周/月/固定日期/节假日）
   - 执行时自动录像（MediaRecorder）+ 录像列表回放
   ═══════════════════════════════════════════════════════ */
(function () {
  "use strict";

  const fc = window.flowcraft || {};
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const state = {
    tasks: [],
    schedules: [],
    groups: [],
    videos: [],
    holidays: [],
    ocrHistory: [],
    running: false,
    current: null,
    editingId: null,
    grpEditingId: null,
    lastRunOk: true,
  };

  /* ── 工具 ───────────────────────────────────────────── */
  function fmtTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return String(iso);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function fmtSize(n) {
    if (n == null) return "—";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / 1024 / 1024).toFixed(1) + " MB";
  }
  function fmtDuration(ms) {
    if (ms == null || isNaN(ms)) return "—";
    const s = Math.round(ms / 1000);
    if (s < 60) return s + "s";
    const m = Math.floor(s / 60), r = s % 60;
    if (m < 60) return m + "m" + String(r).padStart(2, "0") + "s";
    const h = Math.floor(m / 60);
    return h + "h" + String(m % 60).padStart(2, "0") + "m";
  }
  function uid(p) {
    return (p || "id") + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  /* ── 日志（1.12.88：持久化按日期/流程查看删除，不自动删除）── */
  const logBox = $("log-box");
  let logFirst = true;
  // 筛选态（date/flow 任一非空＝查档模式，实时日志只落档不混入视图）
  state.logFilter = { date: "", flow: "" };
  const logFilterActive = () => !!(state.logFilter.date || state.logFilter.flow);
  function log(line, level) {
    // 持久化（fire-and-forget）：按日 NDJSON 存档，保留期之外才自动删除
    const t0 = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const tstr = `${t0.getFullYear()}-${pad(t0.getMonth() + 1)}-${pad(t0.getDate())} ${pad(t0.getHours())}:${pad(t0.getMinutes())}:${pad(t0.getSeconds())}`;
    const disp = `[${tstr}]${state.logFlow ? "（" + state.logFlow + "）" : ""} ${line}`;
    try {
      if (fc && fc.runnerLogAppend) {
        fc.runnerLogAppend({
          ts: new Date().toISOString(),
          level: level || "",
          message: String(line || ""),
          flow: state.logFlow || "",
        });
      }
    } catch (e) {}
    if (!logBox || logFilterActive()) return;
    if (logFirst) {
      logBox.textContent = "";
      logFirst = false;
    }
    const div = document.createElement("div");
    if (level) div.className = "lv-" + level;
    div.textContent = disp;
    logBox.appendChild(div);
    logBox.scrollTop = logBox.scrollHeight;
  }
  function clearLog() {
    logFirst = true;
    if (logBox) logBox.textContent = "就绪。选择流程点「执行」，或等待定时触发。";
  }
  $("btn-clear-log") && ($("btn-clear-log").onclick = clearLog);
  // 查询/删除所选（按日期×流程，空=全部）
  async function loadLogArchive() {
    if (!logBox) return;
    const r = await fc.runnerLogList({ date: state.logFilter.date, flow: state.logFilter.flow });
    const items = (r && r.items) || [];
    logFirst = false;
    if (!items.length) {
      logBox.textContent = "（无匹配日志）";
      return;
    }
    logBox.textContent = "";
    for (const e of items) {
      const div = document.createElement("div");
      if (e.level) div.className = "lv-" + e.level;
      const t = String(e.ts || "").slice(0, 19).replace("T", " ");
      div.textContent = `[${t}]${e.flow ? "（" + e.flow + "）" : ""} ${e.message}`;
      logBox.appendChild(div);
    }
    logBox.scrollTop = logBox.scrollHeight;
    logFirst = false;
  }
  async function refreshLogFilters() {
    const meta = await fc.runnerLogMeta();
    const sel = $("log-flow");
    if (sel) {
      const cur = sel.value;
      sel.innerHTML = `<option value="">全部流程</option>` + ((meta && meta.flows) || []).map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join("");
      sel.value = cur;
    }
  }
  $("btn-log-refresh") && ($("btn-log-refresh").onclick = async () => {
    state.logFilter.date = $("log-date") ? $("log-date").value : "";
    state.logFilter.flow = $("log-flow") ? $("log-flow").value : "";
    await loadLogArchive();
  });
  $("log-date") && ($("log-date").onchange = () => $("btn-log-refresh") && $("btn-log-refresh").click());
  $("log-flow") && ($("log-flow").onchange = () => $("btn-log-refresh") && $("btn-log-refresh").click());
  $("btn-log-del") && ($("btn-log-del").onclick = async () => {
    const date = $("log-date") ? $("log-date").value : "";
    const flow = $("log-flow") ? $("log-flow").value : "";
    const scope = `${date || "全部日期"} × ${flow || "全部流程"}`;
    try { const _cr = await fc.dialogConfirm({ message: `删除所选运行日志（${scope}）？此操作不可恢复`, title: "确认" }); if (!_cr || !_cr.confirmed) return; } catch (_) { return; }
    const r = await fc.runnerLogDelete({ date, flow });
    log(`🗑 已删除日志 ${r && r.deleted != null ? r.deleted : 0} 条（${scope}）`, "warn");
    state.logFilter = { date, flow };
    await loadLogArchive();
    await refreshLogFilters();
  });
  // 日志保留期（1.12.89）：默认长期保存；设置后仅超期自动删
  async function loadLogPrefs() {
    try {
      const r = await fc.runnerLogPrefs({});
      const v = r && r.item ? Math.max(0, Number(r.item.retentionMonths) || 0) : 0;
      state.logRetention = v;
      const sel = $("log-retention");
      if (sel) sel.value = String(v);
    } catch (e) {}
  }
  $("log-retention") &&
    ($("log-retention").onchange = async (e) => {
      const v = Math.max(0, Number(e.target.value) || 0);
      const r = await fc.runnerLogPrefs({ retentionMonths: v });
      log(`🗑 日志保留期：${v === 0 ? "长期保存（不自动删除）" : "保留 " + v + " 个月"}${r && r.purged ? ` · 已清理 ${r.purged} 天超期日志` : ""}`, "warn");
      state.logRetention = v;
      await loadLogArchive();
      await refreshLogFilters();
    });

  /* ── 状态条 ─────────────────────────────────────────── */
  function setRunStatus(running, text) {
    state.running = running;
    const dot = $("status-dot");
    const t = $("status-text");
    if (dot) dot.className = "pulse" + (running ? " run" : "");
    if (t) t.textContent = text || (running ? "执行中…" : "空闲");
  }

  /* ── Tab 切换 ───────────────────────────────────────── */
  document.querySelectorAll("nav .nav-item").forEach((el) => {
    el.addEventListener("click", () => {
      document.querySelectorAll("nav .nav-item").forEach((x) => x.classList.remove("active"));
      el.classList.add("active");
      const tab = el.dataset.tab;
      document.querySelectorAll("section.panel").forEach((p) => p.classList.remove("show"));
      const panel = $("panel-" + tab);
      if (panel) panel.classList.add("show");
    });
  });

  /* ── 配色主题（与编辑器同款 6 套，独立持久化）── */
  const THEME_NAMES = { light: "浅色", default: "深色", dark: "黑色", red: "红色", blue: "蓝色", green: "绿色" };
  function applyTheme(name) {
    const t = THEME_NAMES[name] ? name : "default";
    document.documentElement.setAttribute("data-theme", t);
    try {
      localStorage.setItem("runner_theme", t);
    } catch (e) {}
    document.querySelectorAll("#theme-menu .theme-item").forEach((el) => {
      const cur = el.dataset.theme === t;
      const base = el.textContent.replace(/\s*（当前）\s*$/, "");
      el.textContent = cur ? base + "（当前）" : base;
    });
  }
  $("btn-theme") &&
    ($("btn-theme").onclick = (e) => {
      e.stopPropagation();
      $("theme-menu").classList.toggle("hidden");
    });
  document.querySelectorAll("#theme-menu .theme-item").forEach((el) => {
    el.onclick = () => {
      applyTheme(el.dataset.theme);
      $("theme-menu").classList.add("hidden");
    };
  });
  document.addEventListener("click", (e) => {
    const m = $("theme-menu");
    if (m && !m.classList.contains("hidden") && !e.target.closest(".theme-wrap")) m.classList.add("hidden");
  });
  (function initTheme() {
    let t = "default";
    try {
      t = localStorage.getItem("runner_theme") || "default";
    } catch (e) {}
    applyTheme(t);
  })();

  /* ── 任务清单（手工打开并发布，不自动扫编辑器）── */
  async function loadTasks() {
    const r = await fc.runnerTasks();
    state.tasks = (r && r.ok && r.items) || [];
    renderTasks();
  }
  function renderTasks() {
    const tb = $("task-tbody");
    const empty = $("task-empty");
    if (!tb) return;
    if (!state.tasks.length) {
      tb.innerHTML = "";
      if (empty) empty.style.display = "";
      return;
    }
    if (empty) empty.style.display = "none";
    tb.innerHTML = state.tasks
      .map(
        (f) => `<tr data-task-id="${esc(f.id)}" class="${f.__running ? "task-running" : ""}">
        <td><input type="checkbox" data-tsel="${esc(f.id)}" ${f.__sel ? "checked" : ""} /></td>
        <td><input type="checkbox" data-ten="${esc(f.id)}" ${f.enabled !== false ? "checked" : ""} /></td>
        <td><strong>${esc(f.name)}</strong></td>
        <td style="color:var(--text-muted)">${esc(f.file || "")}</td>
        <td style="color:var(--text-dim);max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(f.sourcePath || f.path)}">${esc(f.sourcePath || "—")}</td>
        <td style="color:var(--text-muted)">${fmtTime(f.mtime)}</td>
        <td>${f.blocks || 0}</td>
        <td class="task-status-cell">
          ${f.__running ? `<span class="task-spinner"></span><span class="task-status-text">执行中…</span>` : f.__lastOk === true ? `<span class="task-dot ok"></span>成功` : f.__lastOk === false ? `<span class="task-dot err"></span>失败` : `<span class="task-dot idle"></span>空闲`}
          <div class="task-progress-bar" style="width:${f.__progress || 0}%"></div>
        </td>
        <td class="row-actions">
          <button class="btn primary sm" data-run="${esc(f.id)}" ${f.__running ? "disabled" : ""}>▶ 执行</button>
          <button class="btn sm" data-sched="${esc(f.id)}">⏰ 定时</button>
          <button class="btn sm danger" data-del="${esc(f.id)}">移出清单</button>
        </td>
      </tr>`
      )
      .join("");
    tb.querySelectorAll("[data-tsel]").forEach((el) => {
      el.onchange = () => {
        const t = state.tasks.find((x) => x.id === el.dataset.tsel);
        if (t) t.__sel = el.checked;
        updateBatchInfo("task");
      };
    });
    tb.querySelectorAll("[data-ten]").forEach((el) => {
      el.onchange = async () => {
        const t = state.tasks.find((x) => x.id === el.dataset.ten);
        if (!t) return;
        t.enabled = el.checked;
        await fc.runnerSaveTasks({ items: state.tasks });
      };
    });
    tb.querySelectorAll("[data-run]").forEach((b) => {
      b.onclick = () => {
        const t = state.tasks.find((x) => x.id === b.dataset.run);
        if (t) runFlow(t.path, "manual");
      };
    });
    tb.querySelectorAll("[data-sched]").forEach((b) => {
      b.onclick = () => openSchedModal(null, b.dataset.sched);
    });
    tb.querySelectorAll("[data-del]").forEach((b) => {
      b.onclick = async () => {
        const t = state.tasks.find((x) => x.id === b.dataset.del);
        try {
          const r = await fc.dialogConfirm({ message: `从任务清单移出「${t ? t.name : ""}」？\n（任务库中的流程副本将一并删除）`, title: "移出清单" });
          if (!r || !r.confirmed) return; // 未确认 → 不删
        } catch (e) {
          log("⚠ 确认框打开失败，已取消删除：" + (e && e.message), "warn");
          return; // 确认框异常 → 不删
        }
        state.tasks = state.tasks.filter((x) => x.id !== b.dataset.del);
        await fc.runnerSaveTasks({ items: state.tasks });
        if (t && t.path) {
          const del = await fc.runnerRemoveTask({ path: t.path, deleteFile: true });
          if (del && !del.ok) log(`⚠ 文件删除: ${del.error || "未知"}`, "warn");
        }
        renderTasks();
        log(`🗑 任务「${t ? t.name : ""}」已移出清单`, "dim");
      };
    });
  }

  /* ── OCR 识别历史 ── */
  async function loadOcrHistory() {
    const r = await fc.ocrHistory();
    state.ocrHistory = (r && r.ok && r.items) || [];
    renderOcrHistory();
  }
  function renderOcrHistory() {
    const tb = $("ocr-tbody");
    const empty = $("ocr-empty");
    if (!tb) return;
    if (!state.ocrHistory.length) {
      tb.innerHTML = "";
      if (empty) empty.style.display = "";
      return;
    }
    if (empty) empty.style.display = "none";
    tb.innerHTML = state.ocrHistory
      .map((h) => {
        const txt = String(h.text || "").replace(/\s+/g, " ");
        return `<tr>
        <td style="color:var(--text-muted)">${fmtTime(h.time)}</td>
        <td><span class="tag ${h.source === "ocr.capture" ? "accent" : ""}">${esc(h.source || "ocr.image")}</span></td>
        <td style="color:var(--text-dim);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(h.image)}">${esc((h.image || "").split(/[\\/]/).pop())}</td>
        <td style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer" data-view="${esc(h.id)}" title="点击查看完整文字">${esc(txt.slice(0, 60))}</td>
        <td class="row-actions">
          <button class="btn sm" data-copy="${esc(h.id)}">📋 复制</button>
          <button class="btn sm danger" data-delocr="${esc(h.id)}">删除</button>
        </td>
      </tr>`;
      })
      .join("");
    tb.querySelectorAll("[data-view]").forEach((el) => {
      el.onclick = () => {
        const h = state.ocrHistory.find((x) => x.id === el.dataset.view);
        const wrap = $("ocr-preview-wrap");
        const pv = $("ocr-preview-text");
        if (h && wrap && pv) {
          pv.textContent = h.text || "（空）";
          wrap.style.display = "";
        }
      };
    });
    tb.querySelectorAll("[data-copy]").forEach((b) => {
      b.onclick = async () => {
        const h = state.ocrHistory.find((x) => x.id === b.dataset.copy);
        if (!h) return;
        try {
          await navigator.clipboard.writeText(h.text || "");
          log("📋 识别文字已复制", "ok");
        } catch (_) {
          log("复制失败", "warn");
        }
      };
    });
    tb.querySelectorAll("[data-delocr]").forEach((b) => {
      b.onclick = async () => {
        await fc.ocrHistoryDel({ id: b.dataset.delocr });
        loadOcrHistory();
      };
    });
  }
  $("btn-ocr-refresh") && ($("btn-ocr-refresh").onclick = loadOcrHistory);
  $("btn-ocr-clear") &&
    ($("btn-ocr-clear").onclick = async () => {
      try { const _cr = await fc.dialogConfirm({ message: "清空全部识别历史？", title: "确认" }); if (!_cr || !_cr.confirmed) return; } catch (_) { return; }
      await fc.ocrHistoryClear();
      loadOcrHistory();
      log("🗑 识别历史已清空", "dim");
    });

  /* ── 批量调度队列可视化 ── */
  const queue = {
    items: [],
    stop: false,
    active: false,
  };
  function renderQueue() {
    const panel = $("queue-panel");
    if (!panel) return;
    if (!queue.items.length || !queue.active) {
      panel.classList.add("hidden");
      return;
    }
    panel.classList.remove("hidden");
    const done = queue.items.filter((x) => x.status === "done" || x.status === "failed").length;
    const bar = $("queue-bar");
    if (bar) bar.style.width = Math.round((done / queue.items.length) * 100) + "%";
    const cnt = $("queue-count");
    if (cnt) cnt.textContent = `${done} / ${queue.items.length} 已完成`;
    const list = $("queue-list");
    if (list) {
      list.innerHTML = queue.items
        .map(
          (q) => `<div class="queue-item ${q.status}">
          <span class="q-status">${q.status === "running" ? "▶ 执行中" : q.status === "done" ? "✓ 完成" : q.status === "failed" ? "✗ 失败" : "○ 等待"}</span>
          <span class="q-name">${esc(q.name)}</span>
        </div>`
        )
        .join("");
    }
  }
  $("queue-stop") &&
    ($("queue-stop").onclick = () => {
      if (queue.active) {
        queue.stop = true;
        log("■ 用户停止批量队列", "warn");
      }
      // 挂起取消联动：中断当前执行 + 关闭挂起对话框（按取消处理）
      if (state.running) {
        try { if (window.RpaDebug) RpaDebug.stop(); } catch (e) {}
        log("■ 已中断当前执行（挂起对话框将按取消关闭）", "warn");
      }
      try {
        if (window.flowcraft && flowcraft.dialogCloseAll) flowcraft.dialogCloseAll();
      } catch (e) {}
    });
  function selectedTasks() {
    return state.tasks.filter((x) => x.__sel);
  }
  function selectedScheds() {
    return state.schedules.filter((x) => x.__sel);
  }
  function updateBatchInfo(which) {
    if (which === "task") {
      const el = $("task-batch-info");
      if (el) el.textContent = `已选 ${selectedTasks().length} / ${state.tasks.length}`;
    } else {
      const el = $("sched-batch-info");
      if (el) el.textContent = `已选 ${selectedScheds().length} / ${state.schedules.length}`;
    }
  }
  $("task-sel-all") &&
    ($("task-sel-all").onchange = (e) => {
      state.tasks.forEach((x) => (x.__sel = e.target.checked));
      renderTasks();
      updateBatchInfo("task");
    });
  $("task-head-sel") &&
    ($("task-head-sel").onchange = (e) => {
      state.tasks.forEach((x) => (x.__sel = e.target.checked));
      renderTasks();
      updateBatchInfo("task");
    });
  $("task-batch-run") &&
    ($("task-batch-run").onclick = async () => {
      const sel = selectedTasks().filter((x) => x.enabled !== false);
      if (!sel.length) {
        log("请勾选要执行的任务（需启用状态）", "warn");
        return;
      }
      if (state.running || queue.active) {
        log("已有流程在执行，批量执行排队不可用，请等待完成", "warn");
        return;
      }
      queue.items = sel.map((t) => ({ id: t.id, name: t.name, path: t.path, status: "pending" }));
      queue.stop = false;
      queue.active = true;
      renderQueue();
      log(`▶ 批量执行 ${sel.length} 个任务（队列）`, "step");
      for (const q of queue.items) {
        if (queue.stop) {
          q.status = "failed";
          renderQueue();
          continue;
        }
        q.status = "running";
        renderQueue();
        await runFlow(q.path, "batch:" + q.name);
        q.status = state.lastRunOk === false ? "failed" : "done";
        renderQueue();
      }
      queue.active = false;
      renderQueue();
      const doneN = queue.items.filter((x) => x.status === "done").length;
      const failN = queue.items.filter((x) => x.status === "failed").length;
      log(`✓ 批量队列结束：成功 ${doneN} · 失败 ${failN}`, failN ? "warn" : "ok");
    });
  $("task-batch-on") &&
    ($("task-batch-on").onclick = async () => {
      const sel = selectedTasks();
      if (!sel.length) return log("请勾选任务", "warn");
      sel.forEach((x) => (x.enabled = true));
      await fc.runnerSaveTasks({ items: state.tasks });
      renderTasks();
      log(`✓ 批量启用 ${sel.length} 个任务`, "ok");
    });
  $("task-batch-off") &&
    ($("task-batch-off").onclick = async () => {
      const sel = selectedTasks();
      if (!sel.length) return log("请勾选任务", "warn");
      sel.forEach((x) => (x.enabled = false));
      await fc.runnerSaveTasks({ items: state.tasks });
      renderTasks();
      log(`⏸ 批量停用 ${sel.length} 个任务`, "dim");
    });
  $("task-batch-del") &&
    ($("task-batch-del").onclick = async () => {
      const sel = selectedTasks();
      if (!sel.length) return log("请勾选任务", "warn");
      try { const _cr = await fc.dialogConfirm({ message: `从清单移出 ${sel.length} 个任务？（任务库副本一并删除）`, title: "确认" }); if (!_cr || !_cr.confirmed) return; } catch (_) { return; }
      const ids = new Set(sel.map((x) => x.id));
      state.tasks = state.tasks.filter((x) => !ids.has(x.id));
      await fc.runnerSaveTasks({ items: state.tasks });
      for (const t of sel) {
        if (t.path) await fc.runnerRemoveTask({ path: t.path, deleteFile: true });
      }
      renderTasks();
      log(`🗑 批量移出 ${sel.length} 个任务`, "dim");
    });

  $("sched-sel-all") &&
    ($("sched-sel-all").onchange = (e) => {
      state.schedules.forEach((x) => (x.__sel = e.target.checked));
      renderSchedules();
      updateBatchInfo("sched");
    });
  $("sched-head-sel") &&
    ($("sched-head-sel").onchange = (e) => {
      state.schedules.forEach((x) => (x.__sel = e.target.checked));
      renderSchedules();
      updateBatchInfo("sched");
    });
  $("sched-batch-on") &&
    ($("sched-batch-on").onclick = async () => {
      const sel = selectedScheds();
      if (!sel.length) return log("请勾选定时任务", "warn");
      sel.forEach((x) => (x.enabled = true));
      await fc.runnerSaveSchedules({ items: state.schedules, holidays: state.holidays });
      renderSchedules();
      log(`✓ 批量启用 ${sel.length} 个定时`, "ok");
    });
  $("sched-batch-off") &&
    ($("sched-batch-off").onclick = async () => {
      const sel = selectedScheds();
      if (!sel.length) return log("请勾选定时任务", "warn");
      sel.forEach((x) => (x.enabled = false));
      await fc.runnerSaveSchedules({ items: state.schedules, holidays: state.holidays });
      renderSchedules();
      log(`⏸ 批量停用 ${sel.length} 个定时`, "dim");
    });
  $("sched-batch-del") &&
    ($("sched-batch-del").onclick = async () => {
      const sel = selectedScheds();
      if (!sel.length) return log("请勾选定时任务", "warn");
      try { const _cr = await fc.dialogConfirm({ message: `删除 ${sel.length} 个定时任务？`, title: "确认" }); if (!_cr || !_cr.confirmed) return; } catch (_) { return; }
      const ids = new Set(sel.map((x) => x.id));
      state.schedules = state.schedules.filter((x) => !ids.has(x.id));
      await fc.runnerSaveSchedules({ items: state.schedules, holidays: state.holidays });
      renderSchedules();
      log(`🗑 批量删除 ${sel.length} 个定时`, "dim");
    });

  /** 手工打开流程文件 → 发布到任务清单 */
  $("btn-import") &&
    ($("btn-import").onclick = async () => {
      const r = await fc.runnerImportFlow({});
      if (!r || !r.ok) {
        if (r && !r.cancelled) log("导入失败：" + (r.error || "未知"), "err");
        return;
      }
      const item = {
        id: uid("task"),
        name: r.name,
        path: r.path,
        sourcePath: r.sourcePath,
        file: r.file,
        blocks: r.blocks,
        mtime: r.mtime,
        enabled: true,
      };
      // 同源文件已导入则更新，不重复
      const exist = state.tasks.findIndex((x) => x.sourcePath === r.sourcePath);
      if (exist >= 0) item.id = state.tasks[exist].id, state.tasks[exist] = item;
      else state.tasks.unshift(item);
      await fc.runnerSaveTasks({ items: state.tasks });
      renderTasks();
      log(`📂 已发布任务「${item.name}」（${item.file}）`, "ok");
    });

  /* ── 定时：描述/下次运行 ─────────────────────────────── */
  const WEEK_LABEL = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

  function describePlan(s) {
    const t = s.type;
    if (t === "interval") return `每 ${s.intervalMinutes || 5} 分钟`;
    if (t === "daily") return `每天 ${s.time || "09:00"}`;
    if (t === "weekly") {
      const days = (s.weekdays || []).slice().sort().map((d) => WEEK_LABEL[d] || d);
      return `${days.join("、") || "未选"} ${s.time || "09:00"}`;
    }
    if (t === "monthly") {
      const ds = (s.monthdays || []).map((d) => (d === "last" ? "月末" : d + "日"));
      return `每月 ${ds.join("、") || "未选"} ${s.time || "09:00"}`;
    }
    if (t === "datetime") {
      const n = (s.datetimes || []).length;
      return `精确时间 × ${n}`;
    }
    if (t === "fixed") {
      const n = (s.dates || []).length;
      return `固定日期 × ${n}`;
    }
    return t || "—";
  }

  function parseHolDates(list) {
    const out = new Set();
    for (const raw of list || []) {
      const s = String(raw).trim();
      if (!s) continue;
      const m = s.match(/^(\d{4}-\d{2}-\d{2})\s*[~～]\s*(\d{4}-\d{2}-\d{2})$/);
      if (m) {
        let d = new Date(m[1] + "T00:00:00");
        const end = new Date(m[2] + "T00:00:00");
        while (d <= end) {
          out.add(fmtDate(d));
          d = new Date(d.getTime() + 86400000);
        }
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        out.add(s);
      }
    }
    return out;
  }
  function fmtDate(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /** 计划是否在某天执行（节假日/周末过滤） */
  function runsOnDay(s, date) {
    const skipHol = s.skipHolidays !== false;
    const skipWk = !!s.skipWeekends;
    const key = fmtDate(date);
    if (skipWk && (date.getDay() === 0 || date.getDay() === 6)) return false;
    if (skipHol && state.holSet && state.holSet.has(key)) return false;
    if (s.type === "daily") return true;
    if (s.type === "weekly") return (s.weekdays || []).includes(date.getDay());
    if (s.type === "monthly") {
      const day = date.getDate();
      const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      return (s.monthdays || []).some((d) => (d === "last" ? day === last : Number(d) === day));
    }
    if (s.type === "fixed") {
      return (s.dates || []).some((x) => String(x).slice(0, 10) === key);
    }
    return false;
  }

  /** 下次运行时间 */
  function nextRunAt(s, from) {
    const now = from || new Date();
    const [hh, mm] = String(s.time || "09:00").split(":").map(Number);
    if (s.type === "interval") {
      // 按间隔：从上次运行起 +N 分钟（从未运行 → 立即）
      const n = Math.max(5, Number(s.intervalMinutes) || 5);
      const last = s.lastRun ? new Date(s.lastRun).getTime() : 0;
      return new Date(last ? last + n * 60000 : now.getTime());
    }
    if (s.type === "datetime") {
      // 精确到年月日时分：取最近一条未过时刻
      let best = null;
      for (const raw of s.datetimes || []) {
        const str = String(raw).trim();
        if (!str) continue;
        const d = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(str)
          ? new Date(str.replace(" ", "T"))
          : new Date(str);
        if (isNaN(d)) continue;
        if (d > now && (!best || d < best)) best = d;
      }
      return best;
    }
    if (s.type === "fixed") {
      let best = null;
      for (const raw of s.dates || []) {
        const str = String(raw).trim();
        if (!str) continue;
        let d;
        if (str.length > 10) {
          d = new Date(str.replace(" ", "T"));
          if (isNaN(d)) d = new Date(str.slice(0, 10) + "T" + (s.time || "09:00"));
        } else {
          d = new Date(str + "T" + (s.time || "09:00"));
        }
        if (isNaN(d)) continue;
        if (d > now && (!best || d < best)) best = d;
      }
      return best;
    }
    // 按天/周/月：向后最多扫 400 天
    for (let i = 0; i < 400; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh || 0, mm || 0, 0, 0);
      if (!runsOnDay(s, d)) continue;
      if (d > now) return d;
    }
    return null;
  }

  /** 今天是否该触发（时间已到且未跑过） */
  function dueNow(s, now) {
    if (!s.enabled) return false;
    if (s.type === "interval") {
      // 按间隔：到点即触发（15s tick 检查一次），key=计划时刻防重复；不限窗口，休眠补跑
      const n = Math.max(5, Number(s.intervalMinutes) || 5);
      const nr = nextRunAt(s, now);
      if (!nr) return false;
      if (now.getTime() < nr.getTime()) return false;
      const key = "iv:" + Math.floor(nr.getTime() / 60000);
      if (s.lastKey === key) return false;
      return key;
    }
    // missPolicy=catchUp：错过即补跑（回看 12 小时）；默认 skip：仅计划时刻起 120 秒窗口
    const catchUp = s.missPolicy === "catchUp";
    const lookback = catchUp ? 12 * 3600000 : 120000;
    const nr = nextRunAt(s, new Date(now.getTime() - lookback));
    if (!nr) return false;
    const diff = now.getTime() - nr.getTime();
    if (diff < 0 || diff > lookback) return false;
    // 同一天同一计划不重复
    const key = fmtDate(nr) + "T" + String(nr.getHours()).padStart(2, "0") + ":" + String(nr.getMinutes()).padStart(2, "0");
    if (s.lastKey === key) return false;
    return key;
  }

  /* ── 定时列表 ───────────────────────────────────────── */
  async function loadSchedules() {
    const r = await fc.runnerSchedules();
    state.schedules = (r && r.ok && r.items) || [];
    state.holidays = (r && r.holidays) || [];
    state.holSet = parseHolDates(state.holidays);
    renderSchedules();
  }
  function renderSchedules() {
    const tb = $("sched-tbody");
    const empty = $("sched-empty");
    if (!tb) return;
    if (!state.schedules.length) {
      tb.innerHTML = "";
      if (empty) empty.style.display = "";
      return;
    }
    if (empty) empty.style.display = "none";
    tb.innerHTML = state.schedules
      .map((s) => {
        const flowName = s.flowName || (state.tasks.find((f) => f.path === s.flowPath) || {}).name || "—";
        const nr = nextRunAt(s);
        return `<tr>
          <td><input type="checkbox" data-ssel="${esc(s.id)}" ${s.__sel ? "checked" : ""} /></td>
          <td><input type="checkbox" data-tog="${esc(s.id)}" ${s.enabled ? "checked" : ""} /></td>
          <td><strong>${esc(s.name)}</strong></td>
          <td>${esc(flowName)}</td>
          <td>${esc(describePlan(s))}${s.skipHolidays !== false ? ' <span class="tag">跳过节假日</span>' : ""}${s.skipWeekends ? ' <span class="tag">跳过周末</span>' : ""}${s.record !== false ? ' <span class="tag accent">录像</span>' : ""}</td>
          <td style="color:var(--text-muted)">${nr ? fmtTime(nr) : "—"}</td>
          <td style="color:var(--text-muted)">${s.lastRun ? fmtTime(s.lastRun) : "—"}</td>
          <td class="row-actions">
            <button class="btn sm" data-edit="${esc(s.id)}">编辑</button>
            <button class="btn primary sm" data-now="${esc(s.id)}">▶ 立即</button>
            <button class="btn sm danger" data-del="${esc(s.id)}">删除</button>
          </td>
        </tr>`;
      })
      .join("");
    tb.querySelectorAll("[data-ssel]").forEach((el) => {
      el.onchange = () => {
        const s = state.schedules.find((x) => x.id === el.dataset.ssel);
        if (s) s.__sel = el.checked;
        updateBatchInfo("sched");
      };
    });
    tb.querySelectorAll("[data-tog]").forEach((el) => {
      el.onchange = async () => {
        const s = state.schedules.find((x) => x.id === el.dataset.tog);
        if (!s) return;
        s.enabled = el.checked;
        await fc.runnerSaveSchedules({ items: state.schedules, holidays: state.holidays });
        renderSchedules();
      };
    });
    tb.querySelectorAll("[data-edit]").forEach((b) => {
      b.onclick = () => openSchedModal(state.schedules.find((x) => x.id === b.dataset.edit));
    });
    tb.querySelectorAll("[data-now]").forEach((b) => {
      b.onclick = () => {
        const s = state.schedules.find((x) => x.id === b.dataset.now);
        if (s) runFlow(s.flowPath, "schedule:" + s.name);
      };
    });
    tb.querySelectorAll("[data-del]").forEach((b) => {
      b.onclick = async () => {
        try { const _cr = await fc.dialogConfirm({ message: "删除该定时任务？", title: "确认" }); if (!_cr || !_cr.confirmed) return; } catch (_) { return; }
        state.schedules = state.schedules.filter((x) => x.id !== b.dataset.del);
        await fc.runnerSaveSchedules({ items: state.schedules, holidays: state.holidays });
        renderSchedules();
      };
    });
  }

  /* ── 定时编辑弹窗 ───────────────────────────────────── */
  function fillMonthDays() {
    const box = $("sch-monthdays");
    if (!box || box.dataset.filled) return;
    box.dataset.filled = "1";
    let html = "";
    for (let i = 1; i <= 31; i++) html += `<label data-m="${i}">${i}</label>`;
    html += `<label data-m="last">末</label>`;
    box.innerHTML = html;
    box.querySelectorAll("label").forEach((l) => {
      l.onclick = () => l.classList.toggle("on");
    });
  }
  function toggleSchedFields() {
    const t = $("sch-type").value;
    $("f-weekly").style.display = t === "weekly" ? "" : "none";
    $("f-monthly").style.display = t === "monthly" ? "" : "none";
    $("f-fixed").style.display = t === "fixed" ? "" : "none";
    $("f-datetime").style.display = t === "datetime" ? "" : "none";
    $("f-interval").style.display = t === "interval" ? "" : "none";
    $("sch-time").closest(".field").style.display = t === "fixed" || t === "datetime" || t === "interval" ? "none" : "";
  }
  $("sch-type") && ($("sch-type").onchange = toggleSchedFields);

  function openSchedModal(existing, taskId) {
    fillMonthDays();
    state.editingId = existing ? existing.id : null;
    $("sched-title").textContent = existing ? "编辑定时任务" : "新建定时任务";
    // 任务下拉（任务清单）
    const sel = $("sch-flow");
    sel.innerHTML = state.tasks
      .map((f) => `<option value="${esc(f.path)}">${esc(f.name)}</option>`)
      .join("");
    if (existing) {
      $("sch-name").value = existing.name || "";
      sel.value = existing.flowPath || "";
      $("sch-type").value = existing.type || "daily";
      $("sch-time").value = existing.time || "09:00";
      $("sch-interval").value = String(Math.max(5, Number(existing.intervalMinutes) || 30));
      $("sch-dates").value = (existing.dates || []).join("\n");
      $("sch-datetimes").value = (existing.datetimes || []).join("\n");
      $("sch-skip-hol-cb").checked = existing.skipHolidays !== false;
      $("sch-skip-wk-cb").checked = !!existing.skipWeekends;
      $("sch-record-cb").checked = existing.record !== false;
      $("sch-weekdays").querySelectorAll("label").forEach((l) => {
        l.classList.toggle("on", (existing.weekdays || []).includes(Number(l.dataset.d)));
      });
      $("sch-monthdays").querySelectorAll("label").forEach((l) => {
        const v = l.dataset.m === "last" ? "last" : Number(l.dataset.m);
        l.classList.toggle("on", (existing.monthdays || []).includes(v));
      });
    } else {
      $("sch-name").value = "";
      const t = taskId && state.tasks.find((x) => x.id === taskId);
      if (t) sel.value = t.path;
      $("sch-type").value = "daily";
      $("sch-time").value = "09:00";
      $("sch-interval").value = "30";
      $("sch-dates").value = "";
      $("sch-datetimes").value = "";
      $("sch-skip-hol-cb").checked = true;
      $("sch-skip-wk-cb").checked = false;
      $("sch-record-cb").checked = true;
      $("sch-weekdays").querySelectorAll("label").forEach((l) => l.classList.remove("on"));
      $("sch-monthdays").querySelectorAll("label").forEach((l) => l.classList.remove("on"));
    }
    toggleSchedFields();
    $("sched-mask").classList.add("show");
  }
  $("btn-add-sched") && ($("btn-add-sched").onclick = () => openSchedModal(null));
  $("sch-cancel") && ($("sch-cancel").onclick = () => $("sched-mask").classList.remove("show"));

  $("sch-save") &&
    ($("sch-save").onclick = async () => {
      const name = $("sch-name").value.trim() || "定时任务";
      const flowPath = $("sch-flow").value;
      const type = $("sch-type").value;
      const time = $("sch-time").value || "09:00";
      const weekdays = Array.from($("sch-weekdays").querySelectorAll("label.on")).map((l) => Number(l.dataset.d));
      const monthdays = Array.from($("sch-monthdays").querySelectorAll("label.on")).map((l) =>
        l.dataset.m === "last" ? "last" : Number(l.dataset.m)
      );
      const dates = $("sch-dates")
        .value.split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      const datetimes = $("sch-datetimes")
        .value.split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      const intervalMinutes = Math.max(5, parseInt($("sch-interval").value, 10) || 30);
      const flowName = (state.tasks.find((f) => f.path === flowPath) || {}).name || name;
      const rec = {
        id: state.editingId || uid("sch"),
        name,
        flowPath,
        flowName,
        type,
        time,
        intervalMinutes,
        weekdays,
        monthdays,
        dates,
        datetimes,
        skipHolidays: $("sch-skip-hol-cb").checked,
        skipWeekends: $("sch-skip-wk-cb").checked,
        record: $("sch-record-cb").checked,
        enabled: true,
      };
      if (state.editingId) {
        const i = state.schedules.findIndex((x) => x.id === state.editingId);
        const old = i >= 0 ? state.schedules[i] : null;
        if (old) {
          rec.enabled = old.enabled;
          rec.lastRun = old.lastRun;
          rec.lastKey = old.lastKey;
        }
        if (i >= 0) state.schedules[i] = rec;
        else state.schedules.push(rec);
      } else {
        state.schedules.push(rec);
      }
      await fc.runnerSaveSchedules({ items: state.schedules, holidays: state.holidays });
      $("sched-mask").classList.remove("show");
      renderSchedules();
      log(`⏰ 定时任务已保存：${name} · ${describePlan(rec)}`, "ok");
    });

  /* ── 节假日 ─────────────────────────────────────────── */
  $("btn-holidays") &&
    ($("btn-holidays").onclick = () => {
      $("hol-dates").value = (state.holidays || []).join("\n");
      $("hol-mask").classList.add("show");
    });
  $("hol-cancel") && ($("hol-cancel").onclick = () => $("hol-mask").classList.remove("show"));
  $("hol-save") &&
    ($("hol-save").onclick = async () => {
      state.holidays = $("hol-dates")
        .value.split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      state.holSet = parseHolDates(state.holidays);
      await fc.runnerSaveSchedules({ items: state.schedules, holidays: state.holidays });
      $("hol-mask").classList.remove("show");
      renderSchedules();
      log(`📅 节假日已保存（${state.holidays.length} 条）`, "ok");
    });

  /* ── 流程组（P1：编排 / 排序 / 手工执行）── */
  async function loadGroups() {
    const r = await fc.runnerGroups();
    state.groups = (r && r.ok && r.items) || [];
    renderGroups();
  }
  async function saveGroups() {
    // 执行历史不自动删除（1.12.88）：移除环形 20 条钳制
    await fc.runnerSaveGroups({ items: state.groups });
  }
  function renderGroups() {
    const tb = $("group-tbody");
    const empty = $("group-empty");
    if (!tb) return;
    if (!state.groups.length) {
      tb.innerHTML = "";
      if (empty) empty.style.display = "";
      return;
    }
    if (empty) empty.style.display = "none";
    tb.innerHTML = state.groups
      .map((g) => {
        const n = (g.items || []).filter((x) => x.enabled !== false).length;
        let trig = "手工";
        if (g.trigger === "schedule") {
          const plan = groupPlan(g);
          const nr = nextRunAt(plan);
          trig = `定时 ${esc(describePlan(plan))}${nr ? " · 下次 " + fmtTime(nr) : ""}`;
        }
        // 最近成功率/平均耗时（悬停提示）
        const hist = g.history || [];
        let statTip = "暂无执行记录";
        if (hist.length) {
          const okN = hist.filter((h) => h.result === "success").length;
          const durs = hist.map((h) => (h.start && h.end ? new Date(h.end) - new Date(h.start) : null)).filter((x) => x != null);
          const avg = durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : null;
          statTip = `最近 ${hist.length} 次 · 成功率 ${Math.round((okN / hist.length) * 100)}%` + (avg != null ? ` · 平均 ${fmtDuration(avg)}` : "");
        }
        return `<tr>
          <td><input type="checkbox" data-gten="${esc(g.id)}" ${g.enabled !== false ? "checked" : ""} /></td>
          <td><strong>${esc(g.name)}</strong></td>
          <td><span class="tag ${g.trigger === "schedule" ? "accent" : ""}">${trig}</span></td>
          <td>${n}/${(g.items || []).length}</td>
          <td>${g.onerror === "continue" ? "失败继续" : "失败停止"}${((g.retry && g.retry.times) || 0) > 0 ? ` · 重试${g.retry.times}次` : ""}${g.record === false ? ' <span class="tag">不录像</span>' : ""}</td>
          <td style="color:var(--text-muted)" title="${esc(statTip)}">${g.lastRun ? fmtTime(g.lastRun) + " · " + (g.lastResult || "") : "—"}</td>
          <td class="row-actions">
            <button class="btn primary sm" data-grun="${esc(g.id)}">▶ 执行</button>
            <button class="btn sm" data-ghist="${esc(g.id)}">📜 历史</button>
            <button class="btn sm" data-gedit="${esc(g.id)}">编辑</button>
            <button class="btn sm danger" data-gdel="${esc(g.id)}">删除</button>
          </td>
        </tr>`;
      })
      .join("");
    tb.querySelectorAll("[data-gten]").forEach((el) => {
      el.onchange = async () => {
        const g = state.groups.find((x) => x.id === el.dataset.gten);
        if (!g) return;
        g.enabled = el.checked;
        await saveGroups();
      };
    });
    tb.querySelectorAll("[data-grun]").forEach((b) => {
      b.onclick = () => runGroup(state.groups.find((x) => x.id === b.dataset.grun), { trigger: "manual" });
    });
    tb.querySelectorAll("[data-ghist]").forEach((b) => {
      b.onclick = () => openHistModal(state.groups.find((x) => x.id === b.dataset.ghist));
    });
    tb.querySelectorAll("[data-gedit]").forEach((b) => {
      b.onclick = () => openGroupModal(state.groups.find((x) => x.id === b.dataset.gedit));
    });
    tb.querySelectorAll("[data-gdel]").forEach((b) => {
      b.onclick = async () => {
        try { const _cr = await fc.dialogConfirm({ message: "删除该流程组？", title: "确认" }); if (!_cr || !_cr.confirmed) return; } catch (_) { return; }
        state.groups = state.groups.filter((x) => x.id !== b.dataset.gdel);
        await saveGroups();
        renderGroups();
      };
    });
  }

  /* 组内执行：按 items 顺序逐个跑；失败停止/继续；单流程可重试；录像按组覆盖；历史留痕 */
  async function runGroup(g, runOpts) {
    if (!g) return;
    const trigger = (runOpts && runOpts.trigger) || "manual";
    const late = !!(runOpts && runOpts.late);
    if (state.running || queue.active) {
      log("已有流程在执行，请等待完成", "warn");
      return;
    }
    const items = (g.items || []).filter((x) => x.enabled !== false);
    if (!items.length) {
      log(`流程组「${g.name}」没有可执行流程`, "warn");
      return;
    }
    const retryTimes = Math.max(0, Math.min(3, Number((g.retry && g.retry.times) || 0)) || 0);
    const retryInterval = Math.max(1, Math.min(60, Number((g.retry && g.retry.interval) || 3)) || 3);
    queue.items = items.map((t) => ({ id: t.taskId, name: t.name, path: t.path, onError: t.onError, status: "pending" }));
    queue.stop = false;
    queue.active = true;
    renderQueue();
    log(`▶ 执行流程组「${g.name}」（${items.length} 个流程${retryTimes ? ` · 失败重试 ${retryTimes} 次` : ""}）`, "step");
    // 组机器人：组首一次（子流程已抑制）
    try {
      if (fc.robotShow) fc.robotShow({ mood: "start", message: `开始执行 · ${g.name}`, detail: `${items.length} 个流程` });
    } catch (e) {}
    // 录像：组设置覆盖全局勾选，结束恢复
    const cb = $("chk-record");
    const prevRec = cb ? cb.checked : true;
    if (cb) cb.checked = g.record !== false;
    let failed = 0;
    const t0 = Date.now();
    const hist = {
      start: new Date(t0).toISOString(),
      end: "", trigger, late,
      total: items.length, failed: 0,
      result: "success", items: [],
    };
    let stopped = false;
    try {
      for (const q of queue.items) {
        if (queue.stop) {
          q.status = "failed";
          hist.items.push({ name: q.name, status: "skipped", ms: 0 });
          renderQueue();
          continue;
        }
        q.status = "running";
        renderQueue();
        const itemT0 = Date.now();
        let ok = false;
        let usedRetries = 0;
        let videoPath = "";
        for (let attempt = 0; attempt <= retryTimes; attempt++) {
          if (attempt > 0) {
            usedRetries = attempt;
            log(`↻ 「${q.name}」第 ${attempt}/${retryTimes} 次重试（${retryInterval}s 后）`, "warn");
            await sleep(retryInterval * 1000);
          }
          const rf = await runFlow(q.path, "group:" + g.name);
          if (rf && rf.videoPath) videoPath = rf.videoPath;
          ok = state.lastRunOk !== false;
          if (ok || queue.stop) break;
        }
        q.status = ok ? "done" : "failed";
        hist.items.push({ name: q.name, status: ok ? "done" : "failed", ms: Date.now() - itemT0, retries: usedRetries, video: videoPath });
        if (!ok) {
          failed++;
          if (retryTimes) log(`✗ 「${q.name}」重试 ${retryTimes} 次仍失败`, "err");
          // 逐流程错误策略（1.12.88）：inherit=组设置 / stop=失败停止 / continue=失败继续
          const pol = q.onError === "stop" ? "stop" : q.onError === "continue" ? "continue" : (g.onerror === "continue" ? "continue" : "stop");
          if (pol !== "continue") {
            log(`■ 流程组「${g.name}」失败停止（${q.name}）`, "err");
            for (const rest of queue.items) {
              if (rest.status === "pending") {
                rest.status = "failed";
                hist.items.push({ name: rest.name, status: "skipped", ms: 0 });
              }
            }
            stopped = true;
            break;
          } else {
            log(`⏭ 「${q.name}」失败继续（逐流程策略）`, "warn");
          }
        }
        renderQueue();
      }
    } finally {
      if (cb) cb.checked = prevRec;
      queue.active = false;
      renderQueue();
    }
    hist.end = new Date().toISOString();
    hist.failed = failed;
    hist.result = failed === 0 ? "success" : stopped ? "stopped" : "failed";
    // 执行历史不自动删除（1.12.88）：移除环形 20 条钳制
    g.history = [hist].concat(g.history || []);
    g.lastRun = new Date().toISOString();
    g.lastResult = failed ? `失败 ${failed}/${items.length}` : `成功 ${items.length}`;
    await saveGroups();
    renderGroups();
    log(`✓ 流程组「${g.name}」结束：${g.lastResult}`, failed ? "warn" : "ok");
    // 组机器人：组尾一次（成功欢快 / 失败苦笑）
    try {
      if (fc.robotShow) {
        fc.robotShow({
          mood: failed ? "wry" : "happy",
          message: `${failed ? "执行失败" : "执行成功"} · ${g.name}`,
          detail: g.lastResult,
        });
      }
    } catch (e) {}
  }

  /* 组编辑弹窗 */
  function renderGrpItems() {
    const box = $("grp-items");
    if (!box) return;
    const items = (state.__grpDraft && state.__grpDraft.items) || [];
    if (!items.length) {
      box.innerHTML = `<div class="empty">尚未添加流程。从上方下拉选择已发布任务点「＋ 添加」。</div>`;
      return;
    }
    box.innerHTML = items
      .map(
        (it, i) => `<div class="queue-item ${it.enabled !== false ? "" : "pending"}" draggable="true" data-gi="${i}" style="gap:8px">
          <span class="q-status" style="cursor:grab;flex:none">⠿</span>
          <span class="q-name" style="flex:1 1 auto;min-width:120px;display:flex;align-items:center;gap:6px"><input type="checkbox" data-gie="${i}" ${it.enabled !== false ? "checked" : ""} style="flex:none" /> <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.name || "(未命名流程)")}</span></span>
          <select data-gio="${i}" title="出错时策略（覆盖组设置）" style="flex:none;width:132px">
            <option value="inherit" ${!it.onError || it.onError === "inherit" ? "selected" : ""}>出错：继承组</option>
            <option value="stop" ${it.onError === "stop" ? "selected" : ""}>出错：失败停止</option>
            <option value="continue" ${it.onError === "continue" ? "selected" : ""}>出错：失败继续</option>
          </select>
          <button class="btn sm" data-giu="${i}" style="flex:none">↑</button>
          <button class="btn sm" data-gid="${i}" style="flex:none">↓</button>
          <button class="btn sm danger" data-gix="${i}" style="flex:none">✕</button>
        </div>`
      )
      .join("");
    box.querySelectorAll("[data-gie]").forEach((el) => {
      el.onchange = () => {
        state.__grpDraft.items[Number(el.dataset.gie)].enabled = el.checked;
      };
    });
    box.querySelectorAll("[data-gio]").forEach((el) => {
      el.onchange = () => {
        state.__grpDraft.items[Number(el.dataset.gio)].onError = el.value;
      };
    });
    box.querySelectorAll("[data-giu]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.giu);
        const arr = state.__grpDraft.items;
        if (i > 0) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
        renderGrpItems();
      };
    });
    box.querySelectorAll("[data-gid]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.gid);
        const arr = state.__grpDraft.items;
        if (i < arr.length - 1) [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
        renderGrpItems();
      };
    });
    box.querySelectorAll("[data-gix]").forEach((b) => {
      b.onclick = () => {
        state.__grpDraft.items.splice(Number(b.dataset.gix), 1);
        renderGrpItems();
      };
    });
    // 拖拽排序
    let dragIdx = -1;
    box.querySelectorAll("[data-gi]").forEach((el) => {
      el.addEventListener("dragstart", () => {
        dragIdx = Number(el.dataset.gi);
        el.classList.add("dragging");
      });
      el.addEventListener("dragend", () => el.classList.remove("dragging"));
      el.addEventListener("dragover", (e) => e.preventDefault());
      el.addEventListener("drop", (e) => {
        e.preventDefault();
        const to = Number(el.dataset.gi);
        const arr = state.__grpDraft.items;
        if (dragIdx >= 0 && dragIdx !== to) {
          const [m] = arr.splice(dragIdx, 1);
          arr.splice(to, 0, m);
          renderGrpItems();
        }
      });
    });
  }

  function openGroupModal(existing) {
    state.grpEditingId = existing ? existing.id : null;
    state.__grpDraft = existing
      ? JSON.parse(JSON.stringify(existing))
      : { id: uid("grp"), name: "", enabled: true, trigger: "manual", schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5], monthdays: [], intervalMinutes: 30, datetimes: [], dates: [], skipHolidays: true, skipWeekends: false, missPolicy: "skip" }, onerror: "stop", record: true, retry: { times: 0, interval: 3 }, items: [] };
    $("grp-title").textContent = existing ? "编辑流程组" : "新建流程组";
    $("grp-name").value = state.__grpDraft.name || "";
    $("grp-trigger").value = state.__grpDraft.trigger || "manual";
    $("grp-onerror").value = state.__grpDraft.onerror === "continue" ? "continue" : "stop";
    const sch = state.__grpDraft.schedule || {};
    fillGrpMonthDays();
    $("grp-sched-type").value = sch.type || "daily";
    $("grp-sched-time").value = sch.time || "09:00";
    $("grp-interval").value = sch.intervalMinutes || 30;
    $("grp-weekdays").querySelectorAll("label").forEach((l) => {
      l.classList.toggle("on", (sch.weekdays || [1, 2, 3, 4, 5]).indexOf(Number(l.dataset.d)) >= 0);
    });
    $("grp-monthdays").querySelectorAll("label").forEach((l) => {
      const v = l.dataset.m === "last" ? "last" : Number(l.dataset.m);
      l.classList.toggle("on", (sch.monthdays || []).map((x) => (x === "last" ? "last" : Number(x))).indexOf(v) >= 0);
    });
    $("grp-datetimes").value = (sch.datetimes || []).join("\n");
    $("grp-dates").value = (sch.dates || []).join("\n");
    $("grp-skip-hol").checked = sch.skipHolidays !== false;
    $("grp-skip-wk").checked = !!sch.skipWeekends;
    $("grp-miss-skip").checked = sch.missPolicy !== "catchUp";
    $("grp-miss-catch").checked = sch.missPolicy === "catchUp";
    $("grp-record").checked = (state.__grpDraft.record !== false);
    $("grp-retry-times").value = String(Math.max(0, Math.min(3, Number((state.__grpDraft.retry && state.__grpDraft.retry.times) || 0)) || 0));
    $("grp-retry-interval").value = String(Math.max(1, Math.min(60, Number((state.__grpDraft.retry && state.__grpDraft.retry.interval) || 3)) || 3));
    if (!Array.from($("grp-retry-interval").options).some((o) => o.value === $("grp-retry-interval").value)) $("grp-retry-interval").value = "3";
    $("grp-sched-box").style.display = state.__grpDraft.trigger === "schedule" ? "" : "none";
    toggleGrpFields();
    // 可添加任务下拉（已发布的）
    const sel = $("grp-add-sel");
    const used = new Set((state.__grpDraft.items || []).map((x) => x.taskId));
    sel.innerHTML =
      `<option value="">选择已发布任务…</option>` +
      state.tasks
        .filter((t) => t.enabled !== false && !used.has(t.id))
        .map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`)
        .join("");
    renderGrpItems();
    $("grp-mask").classList.add("show");
  }

  $("btn-add-group") && ($("btn-add-group").onclick = () => openGroupModal(null));
  function fillGrpMonthDays() {
    const box = $("grp-monthdays");
    if (!box || box.dataset.filled) return;
    box.dataset.filled = "1";
    let html = "";
    for (let i = 1; i <= 31; i++) html += `<label data-m="${i}">${i}</label>`;
    html += `<label data-m="last">末</label>`;
    box.innerHTML = html;
    box.querySelectorAll("label").forEach((l) => {
      l.onclick = () => l.classList.toggle("on");
    });
  }
  function toggleGrpFields() {
    const t = $("grp-sched-type").value;
    $("grp-f-time").style.display = t === "fixed" || t === "datetime" || t === "interval" ? "none" : "";
    $("grp-f-interval").style.display = t === "interval" ? "" : "none";
    $("grp-weekdays").style.display = t === "weekly" ? "" : "none";
    $("grp-monthdays").style.display = t === "monthly" ? "" : "none";
    $("grp-datetimes").style.display = t === "datetime" ? "" : "none";
    $("grp-dates").style.display = t === "fixed" ? "" : "none";
  }
  $("grp-sched-type") && ($("grp-sched-type").onchange = toggleGrpFields);
  $("grp-trigger") &&
    ($("grp-trigger").onchange = () => {
      $("grp-sched-box").style.display = $("grp-trigger").value === "schedule" ? "" : "none";
    });
  $("grp-weekdays") &&
    $("grp-weekdays").querySelectorAll("label").forEach((l) => {
      l.onclick = () => l.classList.toggle("on");
    });
  $("grp-add-btn") &&
    ($("grp-add-btn").onclick = () => {
      const sel = $("grp-add-sel");
      const t = state.tasks.find((x) => x.id === sel.value);
      if (!t) { if (typeof global.toast === "function") global.toast("请先选择已发布任务", "warn"); else console.warn("请先选择已发布任务"); return; }
      state.__grpDraft.items.push({ taskId: t.id, name: t.name, path: t.path, enabled: true });
      renderGrpItems();
      // 刷新下拉（排除已加）
      const used = new Set(state.__grpDraft.items.map((x) => x.taskId));
      sel.innerHTML =
        `<option value="">选择已发布任务…</option>` +
        state.tasks
          .filter((x) => x.enabled !== false && !used.has(x.id))
          .map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`)
          .join("");
    });
  $("grp-cancel") && ($("grp-cancel").onclick = () => $("grp-mask").classList.remove("show"));
  $("grp-save") &&
    ($("grp-save").onclick = async () => {
      const d = state.__grpDraft;
      d.name = $("grp-name").value.trim() || "未命名流程组";
      d.trigger = $("grp-trigger").value;
      d.onerror = $("grp-onerror").value;
      d.schedule = {
        type: $("grp-sched-type").value,
        time: $("grp-sched-time").value || "09:00",
        weekdays: Array.from($("grp-weekdays").querySelectorAll("label.on")).map((l) => Number(l.dataset.d)),
        monthdays: Array.from($("grp-monthdays").querySelectorAll("label.on")).map((l) => (l.dataset.m === "last" ? "last" : Number(l.dataset.m))),
        intervalMinutes: Math.max(5, Number($("grp-interval").value) || 30),
        datetimes: $("grp-datetimes").value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean),
        dates: $("grp-dates").value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean),
        skipHolidays: $("grp-skip-hol").checked,
        skipWeekends: $("grp-skip-wk").checked,
        missPolicy: $("grp-miss-catch").checked ? "catchUp" : "skip",
      };
      d.record = $("grp-record").checked;
      d.retry = {
        times: Math.max(0, Math.min(3, Number($("grp-retry-times").value) || 0)) || 0,
        interval: Math.max(1, Math.min(60, Number($("grp-retry-interval").value) || 3)) || 3,
      };
      if (!d.items.length) { if (typeof global.toast === "function") global.toast("请至少添加一个流程", "warn"); else console.warn("请至少添加一个流程"); return; }
      const i = state.groups.findIndex((x) => x.id === d.id);
      if (i >= 0) state.groups[i] = d;
      else state.groups.push(d);
      await saveGroups();
      $("grp-mask").classList.remove("show");
      renderGroups();
      log(`📦 流程组「${d.name}」已保存（${d.items.length} 个流程）`, "ok");
    });

  /* ── 执行历史弹窗（P3）── */
  let histGroupId = null;
  function renderHist() {
    const g = state.groups.find((x) => x.id === histGroupId);
    const box = $("hist-list");
    if (!box) return;
    $("hist-title").textContent = "执行历史 · " + ((g && g.name) || "");
    const hist = (g && g.history) || [];
    if (!hist.length) {
      box.innerHTML = `<div class="empty">暂无执行记录。执行一次流程组后此处留痕。</div>`;
      return;
    }
    const badge = (h) =>
      h.result === "success"
        ? `<span class="tag ok">成功</span>`
        : h.result === "stopped"
        ? `<span class="tag warn">中断</span>`
        : `<span class="tag err">失败 ${h.failed}/${h.total}</span>`;
    const itemIcon = (st) => (st === "done" ? "✓" : st === "failed" ? "✗" : "⏭");
    box.innerHTML = hist
      .map((h, i) => {
        const dur = h.start && h.end ? fmtDuration(new Date(h.end) - new Date(h.start)) : "—";
        const trig = h.trigger === "schedule" ? "定时" + (h.late ? "·补跑" : "") : "手工";
        return `<div class="queue-item" style="flex-direction:column;align-items:stretch;cursor:pointer" data-hi="${i}">
          <div style="display:flex;gap:8px;align-items:center">
            <span class="q-status">${h.items && h.items.some((x) => x.status === "skipped" || x.status === "failed") ? "▾" : "▸"}</span>
            <span class="q-name">${esc(fmtTime(h.start))} · ${trig} · ${dur}</span>
            ${badge(h)}
          </div>
          <div class="hist-detail" data-hd="${i}" style="display:none;margin-top:6px;padding-left:22px">
            ${(h.items || [])
              .map(
                (it) => `<div style="display:flex;gap:8px;font-size:12px;color:var(--text-muted);padding:2px 0">
                  <span style="color:${it.status === "done" ? "var(--ok)" : it.status === "failed" ? "var(--err)" : "var(--text-dim)"}">${itemIcon(it.status)}</span>
                  <span style="flex:1">${esc(it.name)}</span>
                  ${it.retries ? `<span class="tag">重试 ${it.retries} 次</span>` : ""}
                  ${it.video ? `<button class="btn sm" data-hv="${esc(it.video)}">📼 录像</button>` : ""}
                  <span>${it.ms ? fmtDuration(it.ms) : ""}</span>
                </div>`
              )
              .join("")}
          </div>
        </div>`;
      })
      .join("");
    box.querySelectorAll("[data-hi]").forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest("[data-hv]")) return;
        const d = el.querySelector(".hist-detail");
        const arrow = el.querySelector(".q-status");
        if (!d) return;
        const open = d.style.display !== "none";
        d.style.display = open ? "none" : "";
        if (arrow) arrow.textContent = open ? "▾" : "▸";
      };
    });
    // 录像关联：点 📼 直接在录像面板播放
    box.querySelectorAll("[data-hv]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const wrap = $("video-preview-wrap");
        const vid = $("video-preview");
        if (wrap && vid) {
          wrap.style.display = "";
          vid.src = "file:///" + b.dataset.hv.replace(/\\/g, "/");
          vid.play().catch(() => {});
          $("hist-mask").classList.remove("show");
          const tab = document.querySelector('nav .nav-item[data-tab="videos"]');
          if (tab) tab.click();
          setTimeout(() => wrap.scrollIntoView({ behavior: "smooth" }), 100);
        }
      };
    });
  }
  function openHistModal(g) {
    if (!g) return;
    histGroupId = g.id;
    renderHist();
    $("hist-mask").classList.add("show");
  }
  $("hist-close") && ($("hist-close").onclick = () => $("hist-mask").classList.remove("show"));
  $("hist-refresh") && ($("hist-refresh").onclick = () => renderHist());
  $("hist-csv") &&
    ($("hist-csv").onclick = async () => {
      const g = state.groups.find((x) => x.id === histGroupId);
      if (!g) return;
      const hist = g.history || [];
      if (!hist.length) { if (typeof global.toast === "function") global.toast("暂无执行记录可导出", "warn"); else console.warn("暂无执行记录可导出"); return; }
      // 表头 + 每条历史展开为「一条记录 = 一个流程行」
      const rows = [["开始时间", "结束时间", "触发", "补跑", "结果", "失败数", "总流程", "流程名", "流程状态", "耗时(秒)", "重试次数", "录像文件"]];
      for (const h of hist) {
        const start = h.start ? fmtTime(h.start) : "";
        const end = h.end ? fmtTime(h.end) : "";
        const trig = h.trigger === "schedule" ? "定时" : "手工";
        const late = h.late ? "是" : "否";
        const result = h.result === "success" ? "成功" : h.result === "stopped" ? "中断" : "失败";
        const items = h.items && h.items.length ? h.items : [{ name: "—", status: "—", ms: 0 }];
        for (const it of items) {
          rows.push([
            start, end, trig, late, result,
            String(h.failed != null ? h.failed : ""), String(h.total != null ? h.total : ""),
            it.name || "",
            it.status === "done" ? "成功" : it.status === "failed" ? "失败" : it.status === "skipped" ? "跳过" : "",
            it.ms ? String(Math.round(it.ms / 100) / 10) : "",
            String(it.retries || 0),
            it.video || "",
          ]);
        }
      }
      const csv = rows.map((r) => r.map((c) => {
        const s = String(c == null ? "" : c);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",")).join("\r\n");
      const r = await fc.runnerExportHistCsv({ name: g.name, csv });
      if (r && r.ok) log("📄 执行历史已导出：" + (r.path || ""), "ok");
      else log("导出失败：" + ((r && r.error) || "未知"), "err");
    });
  $("hist-clear") &&
    ($("hist-clear").onclick = async () => {
      const g = state.groups.find((x) => x.id === histGroupId);
      if (!g) return;
      try { const _cr = await fc.dialogConfirm({ message: "清空「" + g.name + "」的执行历史？", title: "确认" }); if (!_cr || !_cr.confirmed) return; } catch (_) { return; }
      g.history = [];
      await saveGroups();
      renderHist();
      renderGroups();
      log(`🗑 流程组「${g.name}」执行历史已清空`, "dim");
    });

  /* ── 录像列表 ───────────────────────────────────────── */
  async function loadVideos() {
    const r = await fc.runnerListVideos();
    state.videos = (r && r.ok && r.items) || [];
    renderVideos();
  }
  function renderVideos() {
    const tb = $("video-tbody");
    const empty = $("video-empty");
    if (!tb) return;
    if (!state.videos.length) {
      tb.innerHTML = "";
      if (empty) empty.style.display = "";
      return;
    }
    if (empty) empty.style.display = "none";
    tb.innerHTML = state.videos
      .map(
        (v) => `<tr>
        <td><input type="checkbox" data-vc="${esc(v.path)}" /></td>
        <td style="color:var(--text-muted)">${esc(v.file)}</td>
        <td><strong>${esc(v.flowName || "—")}</strong></td>
        <td style="color:var(--text-muted)">${fmtTime(v.mtime)}</td>
        <td>${fmtSize(v.size)}</td>
        <td><span class="tag ${v.trigger === "manual" ? "" : "accent"}">${esc(v.trigger || "manual")}</span></td>
        <td class="row-actions">
          <button class="btn primary sm" data-play="${esc(v.path)}">▶ 播放</button>
          <button class="btn sm danger" data-delv="${esc(v.path)}">删除</button>
        </td>
      </tr>`
      )
      .join("");
    tb.querySelectorAll("[data-play]").forEach((b) => {
      b.onclick = () => {
        const wrap = $("video-preview-wrap");
        const vid = $("video-preview");
        if (wrap && vid) {
          wrap.style.display = "";
          vid.src = "file:///" + b.dataset.play.replace(/\\/g, "/");
          vid.play().catch(() => {});
          wrap.scrollIntoView({ behavior: "smooth" });
        }
      };
    });
    tb.querySelectorAll("[data-delv]").forEach((b) => {
      b.onclick = async () => {
        try { const _cr = await fc.dialogConfirm({ message: "删除该录像？", title: "确认" }); if (!_cr || !_cr.confirmed) return; } catch (_) { return; }
        await fc.runnerDeleteVideo({ path: b.dataset.delv });
        loadVideos();
      };
    });
  }
  // 录像多选删除（1.12.88）
  $("btn-del-videos") &&
    ($("btn-del-videos").onclick = async () => {
      const paths = Array.from(document.querySelectorAll("[data-vc]:checked")).map((c) => c.dataset.vc);
      if (!paths.length) { if (typeof global.toast === "function") global.toast("请先勾选要删除的录像", "warn"); else console.warn("请先勾选要删除的录像"); return; }
      try { const _cr = await fc.dialogConfirm({ message: `删除选中的 ${paths.length} 个录像？此操作不可恢复`, title: "确认" }); if (!_cr || !_cr.confirmed) return; } catch (_) { return; }
      const r = await fc.runnerDeleteVideos({ paths });
      log(`🗑 已删除录像 ${r && r.deleted != null ? r.deleted : 0} 个`, "warn");
      loadVideos();
    });
  $("video-selall") &&
    ($("video-selall").onchange = (e) => {
      document.querySelectorAll("[data-vc]").forEach((c) => { c.checked = e.target.checked; });
    });
  $("btn-open-video-dir") &&
    ($("btn-open-video-dir").onclick = () => fc.runnerOpenVideoDir && fc.runnerOpenVideoDir());

  /* ── 屏幕录像（MediaRecorder）───────────────────────── */
  const recorder = {
    mr: null,
    chunks: [],
    stream: null,
    video: null,
    raf: 0,
    timer: 0,
  };
  // 录像质量设置（P2）：默认 1Mbps / 8fps / 1600×900 / vp8
  state.recCfg = { bitrate: 1000000, fps: 8, width: 1600, height: 900, codec: "vp8" };
  async function loadRecorderCfg() {
    try {
      const r = await fc.runnerRecorderGet();
      if (r && r.ok && r.item) state.recCfg = r.item;
    } catch (_) {}
  }
  function pickMime(codec) {
    const cands =
      codec === "h264"
        ? ["video/webm;codecs=h264", "video/mp4;codecs=avc1.42E01E", "video/webm;codecs=vp8"]
        : codec === "vp9"
        ? ["video/webm;codecs=vp9", "video/webm;codecs=vp8"]
        : ["video/webm;codecs=vp8"];
    for (const c of cands) {
      try {
        if (window.MediaRecorder && MediaRecorder.isTypeSupported(c)) return c;
      } catch (_) {}
    }
    return "video/webm;codecs=vp8";
  }
  $("btn-recorder-cfg") &&
    ($("btn-recorder-cfg").onclick = async () => {
      await loadRecorderCfg();
      const c = state.recCfg || {};
      const std = ["100000", "200000", "300000", "500000", "1000000", "2000000", "4000000"].indexOf(String(c.bitrate)) >= 0;
      $("rec-bitrate").value = std ? String(c.bitrate) : "custom";
      $("rec-bitrate-custom").style.display = std ? "none" : "";
      $("rec-bitrate-custom").value = std ? "" : String(c.bitrate || 1000000);
      $("rec-fps").value = String(c.fps || 8);
      $("rec-res").value = (c.width || 1600) + "x" + (c.height || 900);
      if (!Array.from($("rec-res").options).some((o) => o.value === $("rec-res").value)) $("rec-res").value = "1600x900";
      $("rec-codec").value = c.codec || "vp8";
      $("rec-mask").classList.add("show");
    });
  $("rec-bitrate") &&
    ($("rec-bitrate").onchange = () => {
      $("rec-bitrate-custom").style.display = $("rec-bitrate").value === "custom" ? "" : "none";
    });
  $("rec-cancel") && ($("rec-cancel").onclick = () => $("rec-mask").classList.remove("show"));
  $("rec-save") &&
    ($("rec-save").onclick = async () => {
      const bv = $("rec-bitrate").value;
      const bitrate = bv === "custom" ? Math.max(100000, Number($("rec-bitrate-custom").value) || 1000000) : Number(bv);
      const wh = String($("rec-res").value || "1600x900").split("x").map(Number);
      const r = await fc.runnerSaveRecorder({
        bitrate,
        fps: Number($("rec-fps").value) || 8,
        width: wh[0] || 1600,
        height: wh[1] || 900,
        codec: $("rec-codec").value,
      });
      if (r && r.ok && r.item) state.recCfg = r.item;
      $("rec-mask").classList.remove("show");
      log(`🎬 录像质量：${Math.round(bitrate / 1000)}kbps · ${state.recCfg.fps}fps · ${state.recCfg.width}×${state.recCfg.height} · ${state.recCfg.codec}`, "ok");
    });
  async function startRecording(flowName, trigger) {
    try {
      const src = await fc.runnerScreenSource();
      if (!src || !src.ok || !src.id) {
        log("录像未启动：" + ((src && src.error) || "无法获取屏幕源"), "warn");
        return null;
      }
      const cfg = state.recCfg || {};
      const fps = Math.max(1, Number(cfg.fps) || 8);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: "desktop",
            chromeMediaSourceId: src.id,
            maxWidth: Number(cfg.width) || 1600,
            maxHeight: Number(cfg.height) || 900,
            maxFrameRate: fps,
          },
        },
      });
      // 桌面源直接喂 MediaRecorder 常 0 帧 → 经 canvas 中转（rAF 绘制）
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await sleep(250);
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext("2d");
      const draw = () => {
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        } catch (_) {}
      };
      // rAF 在非前台窗口会被节流 → setInterval 双保险
      recorder.timer = setInterval(draw, 100);
      recorder.raf = requestAnimationFrame(function loop() {
        draw();
        recorder.raf = requestAnimationFrame(loop);
      });
      const cstream = canvas.captureStream(fps);
      const mimeType = pickMime(cfg.codec);
      const mr = new MediaRecorder(cstream, {
        mimeType,
        videoBitsPerSecond: Math.max(100000, Number(cfg.bitrate) || 1000000),
      });
      recorder.mr = mr;
      recorder.stream = stream;
      recorder.video = video;
      recorder.chunks = [];
      recorder.meta = { flowName, trigger };
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size) recorder.chunks.push(e.data);
      };
      mr.start(250);
      log(`🔴 开始录像（${Math.round((Number(cfg.bitrate) || 1000000) / 1000)}kbps · ${fps}fps · ${mimeType}）`, "dim");
      return mr;
    } catch (e) {
      log("录像未启动：" + (e && e.message), "warn");
      return null;
    }
  }
  async function stopRecording() {
    const mr = recorder.mr;
    if (!mr) return null;
    return new Promise((resolve) => {
      mr.onstop = async () => {
        try {
          cancelAnimationFrame(recorder.raf);
          clearInterval(recorder.timer);
        } catch (_) {}
        try {
          recorder.stream && recorder.stream.getTracks().forEach((t) => t.stop());
          recorder.video && recorder.video.pause && recorder.video.pause();
        } catch (_) {}
        const blob = new Blob(recorder.chunks, { type: "video/webm" });
        const meta = recorder.meta || {};
        recorder.mr = null;
        recorder.stream = null;
        recorder.video = null;
        recorder.chunks = [];
        if (!blob.size) {
          log("录像为空，已跳过保存", "warn");
          resolve(null);
          return;
        }
        const buf = await blob.arrayBuffer();
        const r = await fc.runnerSaveVideo({
          flowName: meta.flowName || "流程",
          trigger: meta.trigger || "manual",
          // Uint8Array 结构化克隆，避免大数组逐元素展开
          data: new Uint8Array(buf),
        });
        if (r && r.ok) {
          log("📼 录像已保存：" + (r.path || ""), "ok");
          loadVideos();
          resolve(r.path);
        } else {
          log("录像保存失败：" + ((r && r.error) || "未知"), "err");
          resolve(null);
        }
      };
      try {
        mr.stop();
      } catch (_) {
        resolve(null);
      }
    });
  }

  /* ── 执行流程 ───────────────────────────────────────── */
  async function runFlow(flowPath, trigger) {
    if (state.running) {
      log("已有流程在执行，请等待完成", "warn");
      return;
    }
    setRunStatus(true, "加载流程…");
    log("────────────────────────────");
    log(`▶ 加载流程：${flowPath}`, "step");
    const r = await fc.runnerLoadFlow({ path: flowPath });
    if (!r || !r.ok) {
      log("加载失败：" + ((r && r.error) || "未知"), "err");
      state.lastRunOk = false;
      setRunStatus(false);
      return;
    }
    const data = r.data;
    const flowName = r.name || "流程";
    state.logFlow = flowName; // 日志归档按流程标注
    log(`流程「${flowName}」已加载`, "ok");

    const doRecord = $("chk-record") ? $("chk-record").checked : true;
    let recording = false;
    if (doRecord) {
      // 必须先等录像就绪再执行，否则短流程跑完才开录 → 空录像
      recording = !!(await startRecording(flowName, trigger));
      if (recording) await sleep(400);
    }

    setRunStatus(true, `执行「${flowName}」…`);
    state.current = { flowName, trigger, start: Date.now() };

    // 任务卡片运行状态（1.12.170）
    const task = state.tasks.find((t) => t.path === flowPath);
    if (task) { task.__running = true; task.__progress = 0; renderTasks(); }

    try {
      if (!window.RpaDebug) throw new Error("RpaDebug 未就绪");
      const blocks = (data.main && data.main.blocks) || [];
      const edges = (data.main && data.main.edges) || [];
      const totalSteps = (function countSteps(list) {
        let n = 0;
        for (const b of list || []) {
          if (b.type === "activity" && b.activity && b.activity.steps) n += b.activity.steps.length;
          else n++;
        }
        return n;
      })(blocks);
      let doneSteps = 0;
      const done = await new Promise((resolve) => {
        const doneHandler = (info) => {
          RpaDebug.on("onDone", null);
          RpaDebug.on("onLog", null);
          RpaDebug.on("onCursor", null);
          resolve(info);
        };
        RpaDebug.on("onLog", (e) => {
          const map = { ok: "ok", error: "err", warn: "warn", step: "step", debug: "dim" };
          log((e && e.message) || "", map[e && e.level]);
        });
        RpaDebug.on("onCursor", () => {
          doneSteps++;
          if (task && totalSteps > 0) {
            task.__progress = Math.min(99, Math.round((doneSteps / totalSteps) * 100));
            const row = document.querySelector('[data-task-id="' + task.id + '"] .task-progress-bar');
            if (row) row.style.width = task.__progress + "%";
          }
        });
        RpaDebug.on("onDone", doneHandler);
        // 组内子流程不弹机器人（由 runGroup 在组首尾各弹一次，防轰炸）
        RpaDebug.runBlocks(blocks, edges, { name: flowName, robot: !String(trigger || "").startsWith("group:") });
      });
      // 失败语义（1.12.63）：onDone.reason 判成败——failed=异常终止，stopped=手动停止，completed=成功
      // （不再用 error 级日志误判：flow.try 捕获/重试中途失败也打 error 日志但流程可正常完成）
      state.lastRunOk = !!(done && done.reason === "completed");
      if (task) { task.__running = false; task.__lastOk = state.lastRunOk; task.__progress = 100; renderTasks(); }
      if (done && done.reason === "failed") {
        log(`✗ 流程「${flowName}」异常终止：${done.error || "步骤失败"}`, "err");
      } else if (done && done.reason === "stopped") {
        log(`■ 流程「${flowName}」已停止`, "warn");
      } else {
        log(`✓ 流程「${flowName}」执行完成`, "ok");
      }
    } catch (e) {
      state.lastRunOk = false;
      log("执行异常：" + (e && e.message), "err");
    }

    let videoPath = "";
    if (recording) {
      // 等首帧/收尾片到达，避免 0 字节
      for (let i = 0; i < 20 && recorder.chunks.length === 0; i++) await sleep(150);
      await sleep(200);
      videoPath = (await stopRecording()) || "";
    }
    setRunStatus(false);
    state.current = null;
    state.logFlow = "";
    return { ok: state.lastRunOk !== false, videoPath };
  }

  /* ── 定时调度 tick ──────────────────────────────────── */
  /** 组 → 计划对象（复用 dueNow/nextRunAt；P1 全类型透传） */
  function groupPlan(g) {
    const sch = g.schedule || {};
    return {
      enabled: g.enabled !== false && g.trigger === "schedule",
      type: sch.type || "daily",
      time: sch.time || "09:00",
      weekdays: sch.weekdays || [1, 2, 3, 4, 5],
      monthdays: sch.monthdays || [],
      intervalMinutes: sch.intervalMinutes || 30,
      datetimes: sch.datetimes || [],
      dates: sch.dates || [],
      skipHolidays: sch.skipHolidays !== false,
      skipWeekends: !!sch.skipWeekends,
      missPolicy: sch.missPolicy === "catchUp" ? "catchUp" : "skip",
      lastKey: g.planKey,
      lastRun: g.lastRun,
    };
  }
  async function scheduleTick() {
    if (state.running || queue.active) return;
    const now = new Date();
    for (const s of state.schedules) {
      const key = dueNow(s, now);
      if (!key) continue;
      s.lastKey = key;
      s.lastRun = now.toISOString();
      // 后台记 lastKey，避免同刻重复
      fc.runnerSaveSchedules({ items: state.schedules, holidays: state.holidays });
      log(`⏰ 定时触发「${s.name}」`, "step");
      // 该任务自身的录像设置
      const cb = $("chk-record");
      const prev = cb ? cb.checked : true;
      if (cb) cb.checked = s.record !== false;
      await runFlow(s.flowPath, "schedule:" + s.name);
      if (cb) cb.checked = prev;
      return; // 一次 tick 只跑一个，避免并发
    }
    // 流程组定时
    for (const g of state.groups) {
      if (g.trigger !== "schedule" || g.enabled === false) continue;
      const plan = groupPlan(g);
      const key = dueNow(plan, now);
      if (!key) continue;
      // 补跑标记：计划时刻已超 120s 窗口
      const late = (() => {
        const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(String(key));
        if (!m) return false;
        const t = new Date(m[1] + "T" + m[2] + ":" + m[3] + ":00").getTime();
        return now.getTime() - t > 120000;
      })();
      g.planKey = key;
      g.lastRun = now.toISOString();
      await saveGroups();
      log(`⏰ 定时触发流程组「${g.name}」${late ? "（补跑）" : ""}`, "step");
      await runGroup(g, { trigger: "schedule", late });
      return;
    }
  }
  setInterval(scheduleTick, 15000);

  /* ── 顶栏按钮 ───────────────────────────────────────── */
  $("btn-refresh") &&
    ($("btn-refresh").onclick = () => {
      loadTasks();
      loadGroups();
      loadSchedules();
      loadVideos();
      loadOcrHistory();
    });

  /* ── 启动 ───────────────────────────────────────────── */
  // 桌面端菜单「帮助 → 授权管理」/ 启动授权门
  if (window.flowcraft && typeof window.flowcraft.onShowLicense === "function") {
    window.flowcraft.onShowLicense(() => {
      if (window.LicenseUI) LicenseUI.open();
    });
  }

  /* ── 管理平台在线状态（Phase 8）── */
  function updateAgentStatus() {
    try {
      var el = document.getElementById("agent-online-status");
      if (!el) return;
      if (!fc || typeof fc.agentOnlineState !== "function") {
        el.textContent = "🔗 未连接";
        el.style.color = "var(--text-3)";
        el.title = "管理平台在线凭证状态（需桌面版）";
        return;
      }
      fc.agentOnlineState().then(function(r) {
        var st = r && r.state;
        if (!st || !st.active) {
          el.textContent = "🔗 未登录";
          el.style.color = "var(--text-3)";
          el.title = "管理平台在线凭证：未登录 · 点击配置";
        } else {
          el.textContent = "🔗 在线";
          el.style.color = "#3fb950";
          el.title = "席位: " + (st.config && st.config.seatId || "?") + "\n心跳: " + (st.lastHeartbeat ? String(st.lastHeartbeat).substring(11, 19) : "—") + "\n到期: " + (st.expireAt ? String(st.expireAt).substring(0, 10) : "永久") + "\n点击管理";
        }
      }).catch(function() {
        el.textContent = "🔗 未连接";
        el.style.color = "var(--text-3)";
      });
    } catch(e) {}
  }
  setInterval(updateAgentStatus, 30000);
  updateAgentStatus();
  try {
    var _agentEl = document.getElementById("agent-online-status");
    if (_agentEl) {
      _agentEl.addEventListener("click", function() {
        if (window.AgentConfigUI && AgentConfigUI.open) AgentConfigUI.open();
      });
    }
  } catch(e) {}

  (async function init() {
    try {
      const v = await fc.runnerVersion();
      if (v && v.ok && $("status-ver")) $("status-ver").textContent = "v" + v.version;
    } catch (_) {}
    await loadTasks();
    await loadGroups();
    await loadRecorderCfg();
    await loadSchedules();
    await loadVideos();
    await loadOcrHistory();
    await refreshLogFilters();
    await loadLogPrefs();
    // 保留期在启动时执行一次（默认「长期保存」＝不删；设置后仅超期自动删）
    try { await fc.runnerLogPurge(); } catch (e) {}
    // 入界面即展示归档日志（带日期时间/流程），启动不丢历史
    await loadLogArchive();
    log("CYAgent 执行器就绪 · 定时调度每 15 秒检查一次 · 任务需手工发布", "dim");
  })();
})();
