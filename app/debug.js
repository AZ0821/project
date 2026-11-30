/* ═══════════════════════════════════════════════════════
   RPA 调试引擎（原型级模拟执行）
   - 业务处理：按步执行、断点、单步
   - 主流程：块级推进，进入业务处理可单步
   ═══════════════════════════════════════════════════════ */

(function (global) {
  "use strict";

  /** @type {"idle"|"running"|"paused"|"stopping"} */
  let status = "idle";

  const state = {
    /** 业务处理断点 stepId 集合 */
    stepBp: new Set(),
    /** 主流程断点 blockId 集合 */
    blockBp: new Set(),
    /** 当前暂停位置 */
    cursor: null,
    /** 执行队列（steps 或 blocks） */
    queue: [],
    queueKind: null, // "steps" | "blocks"
    index: 0,
    /** 运行代际，用于 abort */
    runId: 0,
    /** 终止标志（retry 用尽 onFail=stop / 步骤异常） */
    abortRun: false,
    /** 终止原因（空=正常结束/sys.stop success；非空=异常终止） */
    abortError: "",
    /** 单步模式 */
    stepMode: null, // null | "over"
    /** 运行时变量 */
    vars: new Map(),
    /** 嵌套栈：主流程进入业务处理时保存现场 */
    callStack: [],
    /** 回调 */
    handlers: {
      onLog: null,
      onCursor: null,
      onStatus: null,
      onDone: null,
      onVars: null,
    },
  };

  function emit(name, payload) {
    const fn = state.handlers[name];
    if (typeof fn === "function") fn(payload);
  }

  function log(level, message, meta) {
    // 自动附加步骤编号（方便查找问题）
    const stepNo = (state.queue && state.index != null && state.index < state.queue.length) ? state.index + 1 : null;
    const m = meta ? { ...meta, ...(stepNo ? { stepNo } : {}) } : (stepNo ? { stepNo } : null);
    emit("onLog", {
      t: Date.now(),
      level,
      message,
      meta: m,
    });
  }

  function setStatus(s, detail) {
    status = s;
    emit("onStatus", { status: s, detail: detail || "" });
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // 执行节奏：normal 可感知，turbo 几乎无延迟（连续跑）
  const SPEED = {
    turbo: { cmd: 8, block: 12, gap: 4 },
    normal: { cmd: 60, block: 50, gap: 40 },
    slow: { cmd: 180, block: 120, gap: 100 },
  };
  let speed = "normal";
  function setSpeed(s) {
    if (SPEED[s]) speed = s;
  }
  function pace(key) {
    return SPEED[speed][key] ?? 30;
  }

  function findCmd(id) {
    if (global.COMMAND_MAP && global.COMMAND_MAP.get) return global.COMMAND_MAP.get(id);
    return (global.COMMANDS || []).find((c) => c.id === id);
  }

  // ── 模拟执行一条命令 ─────────────────────────────────
  function setVar(name, value) {
    if (!name) return;
    try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'setVar: ' + name + '=' + JSON.stringify(value) + '\r\n'); } catch(_e) {}
    state.vars.set(String(name), value);
    emit("onVars", getVars());
  }

  function getVars() {
    return Array.from(state.vars.entries()).map(([k, v]) => ({
      name: k,
      value: v,
      type: typeof v === "number" ? "Number" : typeof v === "boolean" ? "Boolean" : "String",
    }));
  }

  function simulateCommand(step, ctx) {
    const cmd = findCmd(step.commandId);
    const name = cmd ? cmd.name : step.commandId;
    const inputs = step.inputs || {};

    // 少量命令的拟真输出 + 变量
    if (step.commandId === "sys.delay") {
      return { name, detail: `等待 ${inputs.seconds}s（已压缩为短暂停）` };
    }
    if (step.commandId === "flow.log") {
      return {
        name,
        detail: `${inputs.level || "info"}: ${inputs.message || ""}`,
        level: inputs.level || "info",
      };
    }
    if (step.commandId === "data.assign") {
      let val = inputs.value;
      if (typeof val === "string" && /^-?\d+(\.\d+)?$/.test(val)) val = Number(val);
      setVar(inputs.var, val);
      return { name, detail: `${inputs.var} = ${inputs.value}` };
    }
    if (step.commandId === "data.regex") {
      const fake = "4200.50";
      setVar(inputs.var, fake);
      return { name, detail: `/${inputs.pattern}/ → ${inputs.var}="${fake}"` };
    }
    if (step.commandId === "excel.appendRow") {
      return { name, detail: `${inputs.sheet} += ${inputs.values}` };
    }
    if (step.commandId === "excel.read") {
      const fake = "cell-value";
      setVar(inputs.var, fake);
      return { name, detail: `${inputs.sheet}!${inputs.range} → ${inputs.var}` };
    }
    if (step.commandId === "browser.getText" || step.commandId === "ui.getText") {
      const fake = "text-content";
      setVar(inputs.var, fake);
      return { name, detail: `→ ${inputs.var}="${fake}"` };
    }
    if (step.commandId === "file.list") {
      setVar(inputs.var, ["a.txt", "b.txt"]);
      return { name, detail: `→ ${inputs.var} (2 项)` };
    }
    if (step.commandId === "flow.if") {
      const CE = global.CondEngine;
      const branches = Array.isArray(inputs.branches) ? inputs.branches : [];
      // 兼容旧单条件
      if (!branches.length && inputs.condition) {
        branches.push({ id: "br1", condition: inputs.condition, steps: inputs.thenSteps || [] });
      }
      const vars = state.vars;
      try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'VARS: isMap=' + (vars instanceof Map) + ' size=' + (vars && vars.size) + ' cc=' + (vars && vars.get ? vars.get('captcha_confidence') : 'N/A') + ' type=' + typeof (vars && vars.get ? vars.get('captcha_confidence') : 'N/A') + ' keys=' + (vars && vars.keys ? Array.from(vars.keys()).join(',') : Object.keys(vars||{}).join(',')) + '\r\n'); } catch(_e) {}
      if (!CE) {
        return { name, detail: `条件「${(branches[0] && branches[0].condition) || inputs.condition || "true"}」→ True`, branch: "true" };
      }
      try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'evalBranches vars: captcha_confidence=' + String(vars ? vars['captcha_confidence'] : 'NO_VARS') + ' type=' + typeof (vars ? vars['captcha_confidence'] : 'undefined') + ' keys=' + Object.keys(vars||{}).join(',') + '\r\n'); } catch(_e) {}
      const r = CE.evalBranches(branches, vars);
      return {
        name,
        detail: r.index >= 0
          ? `${r.label} 命中 · ${r.detail}`
          : `全部不中 → ${inputs.hasElse ? "ELSE" : "跳过"} · ${r.detail}`,
        branch: r.index >= 0 ? "true" : inputs.hasElse ? "else" : "skip",
      };
    }

    if (step.commandId === "browser.click" || step.commandId === "mouse.click" || step.commandId === "browser.dblclick") {
      return { name, detail: "点击元素" };
    }
    const brief = Object.entries(inputs)
      .slice(0, 3)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ");
    return { name, detail: brief || "执行完成" };
  }

  // ── 断点 ─────────────────────────────────────────────
  function toggleStepBp(stepId) {
    if (state.stepBp.has(stepId)) {
      state.stepBp.delete(stepId);
      log("debug", `移除断点`, { stepId });
      return false;
    }
    state.stepBp.add(stepId);
    log("debug", `设置断点`, { stepId });
    return true;
  }

  function toggleBlockBp(blockId) {
    if (state.blockBp.has(blockId)) {
      state.blockBp.delete(blockId);
      return false;
    }
    state.blockBp.add(blockId);
    return true;
  }

  function hasStepBp(stepId) {
    return state.stepBp.has(stepId);
  }

  function hasBlockBp(blockId) {
    return state.blockBp.has(blockId);
  }

  function clearAllBp() {
    state.stepBp.clear();
    state.blockBp.clear();
    log("debug", "已清除全部断点");
  }

  // ── 主流程执行计划（按连线简化为深度优先） ───────────
  function buildBlockPlan(blocks, edges) {
    if (!blocks.length) return [];
    const start = blocks.find((b) => b.type === "start") || blocks[0];
    const byId = new Map(blocks.map((b) => [b.id, b]));
    const out = new Map();
    for (const e of edges) {
      if (!out.has(e.from)) out.set(e.from, []);
      out.get(e.from).push(e);
    }
    const plan = [];
    const seen = new Set();
    const visit = (id, depth) => {
      if (!id || seen.has(id) || depth > 50) return;
      seen.add(id);
      const b = byId.get(id);
      if (!b) return;
      plan.push(b);
      const outs = out.get(id) || [];
      // 优先 true/body，再 false/done/out
      const order = { out: 0, true: 1, body: 1, false: 2, done: 2 };
      const sorted = [...outs].sort(
        (a, c) => (order[a.fromPort] ?? 3) - (order[c.fromPort] ?? 3)
      );
      for (const e of sorted) visit(e.to, depth + 1);
    };
    visit(start.id, 0);
    // 补齐未连通的块（避免丢）
    for (const b of blocks) if (!seen.has(b.id)) plan.push(b);
    return plan;
  }

  // ── 运行期窗口自动隐藏/还原（编辑器/执行器共用）──
  // hold：启动时最小化；release：完成/停止/断点暂停时还原（引用计数防重复）
  function winHold() {
    try {
      if (global.flowcraft && typeof global.flowcraft.winHold === "function") global.flowcraft.winHold();
    } catch (e) {}
  }
  function winRelease() {
    try {
      if (global.flowcraft && typeof global.flowcraft.winRelease === "function") global.flowcraft.winRelease();
    } catch (e) {}
  }

  // ── 执行机器人提示（流程开始/结束伴随；robot_notify=0 关 / 默认开）──
  function robotNotifyOn() {
    try {
      const v = localStorage.getItem("robot_notify");
      if (v != null) return v !== "0";
      const raw = localStorage.getItem("fc_prefs");
      if (raw) {
        const p = JSON.parse(raw) || {};
        return p.robotNotify !== false;
      }
      return true;
    } catch (e) {
      return true;
    }
  }
  /** runSteps/runBlocks 的 opts.robot：false=本次运行不弹机器人（组内子流程抑制） */
  let robotSuppressed = false;
  /** 本次运行扫到显式无头 browser.open → 三提示全不弹（方案 B 条件②） */
  let robotSilentRun = false;
  /** 递归扫描步骤树：存在 browser.open(headless=是/true/yes) 即静默 */
  function scanHeadlessOpen(items) {
    for (const s of items || []) {
      if (!s) continue;
      if (s.commandId === "browser.open") {
        const h = String((s.inputs && s.inputs.headless) || "").trim().toLowerCase();
        if (h === "是" || h === "yes" || h === "true") return true;
      }
      const ins = s.inputs || {};
      for (const k of ["bodySteps", "catchSteps", "elseSteps", "thenSteps", "steps"]) {
        if (Array.isArray(ins[k]) && scanHeadlessOpen(ins[k])) return true;
      }
      if (Array.isArray(ins.branches)) {
        for (const br of ins.branches) {
          if (br && Array.isArray(br.steps) && scanHeadlessOpen(br.steps)) return true;
        }
      }
      if (s.activity && Array.isArray(s.activity.steps) && scanHeadlessOpen(s.activity.steps)) return true;
      if (s.ifBody) {
        for (const slot of ["then", "else"]) {
          if (s.ifBody[slot] && Array.isArray(s.ifBody[slot].steps) && scanHeadlessOpen(s.ifBody[slot].steps)) return true;
        }
      }
    }
    return false;
  }
  function robotShow(mood, message, detail) {
    if (robotSuppressed) return;
    if (!robotNotifyOn()) return;
    try {
      if (global.flowcraft && typeof global.flowcraft.robotShow === "function") {
        global.flowcraft.robotShow({
          mood,
          message: message || "",
          detail: detail || "",
          silent: robotSilentRun,
        });
      }
    } catch (e) {}
  }

  // ── 运行控制 ─────────────────────────────────────────
  /**
   * 运行业务处理 steps
   * opts: { name, steps }
   */
  function runSteps(steps, opts = {}) {
    if (status === "running" || status === "paused") {
      log("warn", "已有调试会话在进行");
      return;
    }
    const list = (steps || []).filter((s) => s.enabled !== false);
    if (!list.length) {
      log("warn", "没有可执行步骤");
      emit("onDone", { reason: "completed", empty: true });
      return;
    }
    state.runId++;
    state.abortRun = false;
    state.abortError = "";
    state.queue = list;
    state.queueKind = "steps";
    state.index = 0;
    state.callStack = [];
    state.vars.clear();
    state.activityName = opts.name || "业务处理";
    log("info", `▶ 开始调试「${state.activityName}」 · ${list.length} 步`, {
      runId: state.runId,
    });
    emit("onVars", getVars());
    setStatus("running", "正在执行");
    robotSuppressed = opts.robot === false;
    robotSilentRun = scanHeadlessOpen(list);
    // 连续执行自动隐藏窗口（单步/断点调试不隐藏，否则看不见调试栏）
    state.winHeld = false;
    if (!opts.stepFirst) {
      winHold();
      state.winHeld = true;
      robotShow("start", `开始执行 · ${state.activityName}`, `${list.length} 个步骤`);
    }
    if (opts.stepFirst) {
      pauseAt(state.queue[0], 0, "单步启动");
      return;
    }
    pump(state.runId, "start");
  }

  function runBlocks(blocks, edges, opts = {}) {
    if (status === "running" || status === "paused") {
      log("warn", "已有调试会话在进行");
      return;
    }
    const plan = buildBlockPlan(blocks, edges);
    if (!plan.length) {
      log("warn", "主流程为空");
      emit("onDone", { reason: "completed", empty: true });
      return;
    }
    state.runId++;
    state.abortRun = false;
    state.abortError = "";
    state.queue = plan;
    state.queueKind = "blocks";
    state.index = 0;
    state.callStack = [];
    state.vars.clear();
    state.activityName = opts.name || "主流程";
    log("info", `▶ 开始调试主流程 · ${plan.length} 个块`, { runId: state.runId });
    emit("onVars", getVars());
    setStatus("running", "正在执行");
    robotSuppressed = opts.robot === false;
    // 无头静默：扫主流程块（activity 内 steps 也递归）+ 全队列
    robotSilentRun = scanHeadlessOpen(plan) ||
      scanHeadlessOpen([].concat(...plan.map((b) => (b && b.activity && b.activity.steps) || [])));
    state.winHeld = false;
    if (!opts.stepFirst) {
      winHold();
      state.winHeld = true;
      robotShow("start", `开始执行 · ${state.activityName}`, `${plan.length} 个块`);
    }
    if (opts.stepFirst) {
      pauseAt(state.queue[0], 0, "单步启动");
      return;
    }
    pump(state.runId, "start");
  }

  /**
   * mode:
   *  "start"  从当前位置跑（遇断点/结束停）
   *  "cont"   从暂停点继续（先执行暂停项，再跑到下个断点）
   *  "step"   执行暂停项，停在下一项
   */
  async function pump(runId, mode) {
    // 先处理“暂停项上的操作”
    if (mode === "cont" || mode === "step") {
      if (state.index < state.queue.length) {
        const r = await executeItem(state.queue[state.index], state.queueKind, runId);
        if (state.runId !== runId) return;
        // 顶层步骤异常 → 终止流程（用户拍板：每一步异常终止；__handled 除外）
        if (r && r.__failed && !r.__handled && !state.abortRun) {
          state.abortRun = true;
          state.abortError = r.error || r.detail || "执行失败";
        }
        if (state.abortRun) {
          finish();
          return;
        }
        state.index++;
      }
      if (mode === "step") {
        await pauseIfNext(runId, "单步");
        return;
      }
    }

    // 自由执行，遇断点停
    while (state.runId === runId) {
      if (state.index >= state.queue.length) {
        if (tryReturnFromNested()) continue;
        finish();
        return;
      }
      const item = state.queue[state.index];
      const hit =
        state.queueKind === "steps" ? state.stepBp.has(item.id) : state.blockBp.has(item.id);
      if (hit) {
        pauseAt(item, state.index, "命中断点");
        return;
      }
      const r = await executeItem(item, state.queueKind, runId);
      if (state.runId !== runId) return;
      // 顶层步骤异常 → 终止流程
      if (r && r.__failed && !r.__handled && !state.abortRun) {
        state.abortRun = true;
        state.abortError = r.error || r.detail || "执行失败";
      }
      if (state.abortRun) {
        finish();
        return;
      }
      state.index++;
      await sleep(pace("gap"));
    }
  }

  async function pauseIfNext(runId, reason) {
    if (state.runId !== runId) return;
    if (state.index >= state.queue.length) {
      if (tryReturnFromNested()) {
        // 回到主流程后停在下一块
        if (state.index >= state.queue.length) {
          finish();
          return;
        }
        pauseAt(state.queue[state.index], state.index, "返回主流程");
        return;
      }
      finish();
      return;
    }
    pauseAt(state.queue[state.index], state.index, reason);
  }

  function pauseAt(item, index, reason) {
    state.cursor = {
      kind: state.queueKind,
      id: item.id,
      index,
      item,
    };
    const desc = describe(item);
    // 先更新 status，再发 cursor，保证 UI 渲染时能读到 paused
    setStatus("paused", `${reason} · ${desc}`);
    emit("onCursor", state.cursor);
    if (reason === "命中断点") {
      log("debug", `⏸ 命中断点 · ${desc}`, { id: item.id });
    } else {
      log("debug", `⏸ ${reason} · 即将执行 ${desc}`, { id: item.id });
    }
  }

  /**
   * 结束收尾（分型 onDone.reason）
   * - completed：正常跑完 / sys.stop(success)
   * - failed：步骤异常终止（state.abortError）
   * - stopped：手动停止（stop() 直发，不经此函数）
   */
  function finish() {
    state.cursor = null;
    emit("onCursor", null);
    // 1.12.209: 流程结束自动断开所有数据库连接（防连接泄漏）
    try {
      if (window.flowcraft && window.flowcraft.dbDisconnectAll) {
        window.flowcraft.dbDisconnectAll();
      }
    } catch (e) {}
    const failed = !!state.abortError;
    if (failed) {
      setStatus("idle", "执行失败");
      log("error", `✗ 流程终止：${state.abortError}`);
      robotShow("wry", `执行失败 · ${state.activityName || ""}`, state.abortError);
    } else {
      setStatus("idle", "执行完成");
      log("ok", `✓ 调试完成 · 共 ${state.queue.length} 项`);
      robotShow("happy", `执行成功 · ${state.activityName || ""}`, `共 ${state.queue.length} 项`);
    }
    if (state.winHeld) { state.winHeld = false; winRelease(); }
    emit("onDone", failed
      ? { reason: "failed", error: state.abortError }
      : { reason: "completed" });
  }

  function continueRun() {
    if (status !== "paused") return false;
    log("info", "▶ 继续运行");
    setStatus("running", "继续");
    if (resumeNested("cont")) return true;
    pump(state.runId, "cont");
    return true;
  }

  function stepOver() {
    if (status !== "paused") return false;
    log("debug", "→ 单步执行");
    setStatus("running", "单步");
    if (resumeNested("step")) return true;
    pump(state.runId, "step");
    return true;
  }

  /**
   * 单步进入：若当前在业务处理块上，则进入其内部步骤队列
   * 否则等价 stepOver
   */
  function stepInto() {
    if (status !== "paused" || !state.cursor) return stepOver();

    const item = state.cursor.item;
    const isActivity =
      state.queueKind === "blocks" && item && item.type === "activity";

    if (isActivity) {
      const inner = (item.activity?.steps || []).filter((s) => s.enabled !== false);
      if (!inner.length) {
        log("warn", `业务处理「${item.props?.name || item.id}」无步骤`);
        return stepOver();
      }
      // 保存现场
      state.callStack.push({
        queue: state.queue,
        queueKind: state.queueKind,
        index: state.index + 1, // 返回后从下一块继续
        activityName: state.activityName,
      });
      state.queue = inner;
      state.queueKind = "steps";
      state.index = 0;
      state.activityName = item.props?.name || "业务处理";
      log("info", `⤿ 进入业务处理「${state.activityName}」 · ${inner.length} 步`);
      pauseAt(inner[0], 0, "单步进入");
      return true;
    }

    // 步骤队列末尾时尝试返回
    if (state.queueKind === "steps" && state.index >= state.queue.length - 1) {
      // 先执行当前，再 pop
    }
    return stepOver();
  }

  /** 步骤跑完后若在嵌套中则弹栈 */
  function tryReturnFromNested() {
    if (!state.callStack.length) return false;
    const frame = state.callStack.pop();
    state.queue = frame.queue;
    state.queueKind = frame.queueKind;
    state.index = frame.index;
    state.activityName = frame.activityName;
    log("info", `⤾ 返回主流程 · 剩余 ${Math.max(0, state.queue.length - state.index)} 块`);
    return true;
  }

  /**
   * 容器内步骤执行（与顶层一致）：
   * - 同一 executeItem 真实执行路径
   * - 断点/单步在容器内同样生效（promise 暂停，继续时恢复）
   */
  let nestedResume = null;
  let nestedStepPending = false;

  function pauseNestedAndWait(item, reason) {
    state.cursor = { kind: "steps", id: item.id, index: -1, item };
    setStatus("paused", `${reason} · ${describe(item)}`);
    emit("onCursor", state.cursor);
    log("debug", `⏸ ${reason} · ${describe(item)}`, { id: item.id });
    return new Promise((resolve) => {
      nestedResume = resolve;
    });
  }

  /** 继续/单步/停止时唤醒容器内暂停 */
  function resumeNested(mode) {
    if (!nestedResume) return false;
    const r = nestedResume;
    nestedResume = null;
    if (mode === "step") nestedStepPending = true;
    r(mode);
    return true;
  }

  /**
   * 容器体执行（与顶层一致）：断点/单步生效；返回 { broke, failed }
   * - broke：break 信号（最近循环消费）
   * - failed：体内有未处置失败（容错重试判定）
   * - opts.failFast：尝试执行体语义（flow.try/flow.retry）——失败只终止本次尝试
   * - 失败处置：__handled（retry 用尽 continue/兜底成功）只记录继续；
   *   未处置失败终止本段，且非尝试体时终止整个流程（abortRun）
   */
  async function execBodySteps(body, runId, opts) {
    let failed = false;
    let err = "";
    for (const s of body) {
      if (state.runId !== runId || state.abortRun) return { broke: false, failed, error: err };
      const hitBp = state.stepBp.has(s.id);
      if (hitBp || nestedStepPending) {
        nestedStepPending = false;
        const mode = await pauseNestedAndWait(s, hitBp ? "命中断点" : "单步");
        if (state.runId !== runId || mode === "stop") return { broke: false, failed, error: err };
      }
      const r = await executeItem(s, "steps", runId, opts);
      if (state.runId !== runId) return { broke: false, failed, error: err };
      // flow.break 信号：由最近的循环容器消费（与顶层一致——顶层 break 仅记日志）
      if (r && r.__break) return { broke: true, failed, error: err };
      // flow.continue 信号：跳过本次循环剩余步骤，继续下次
      if (r && r.__continue) continue;
      if (r && r.__failed) {
        if (r.__handled) continue; // 已处置（容错重试 continue/兜底）：记录后继续
        failed = true;
        err = r.error || r.detail || "执行失败";
        // 非尝试执行体（flow.try/flow.retry）：步骤异常 → 终止整个流程
        if (!(opts && opts.failFast)) {
          state.abortRun = true;
          state.abortError = err;
        }
        return { broke: false, failed, error: err };
      }
    }
    return { broke: false, failed, error: err };
  }

  function stop() {
    // 挂起取消联动：无论是否在跑，停止请求都先解挂对话框（幂等）
    try {
      if (global.flowcraft && typeof global.flowcraft.dialogCloseAll === "function") {
        global.flowcraft.dialogCloseAll();
      }
    } catch (e) {}
    if (status === "idle") return false;
    state.runId++;
    state.queue = [];
    state.cursor = null;
    state.callStack = [];
    state.abortError = "";
    nestedStepPending = false;
    resumeNested("stop");
    if (state.winHeld) { state.winHeld = false; winRelease(); }
    setStatus("idle", "已停止");
    emit("onCursor", null);
    log("warn", "■ 调试已停止");
    robotShow("stopped", `已停止 · ${state.activityName || ""}`, "手动终止");
    emit("onDone", { reason: "stopped" });
    return true;
  }

  async function executeItem(item, kind, runId, opts) {
    if (kind === "steps") {
      if (item.enabled === false) {
        log("debug", `⏭ 跳过已禁用步骤`, { id: item.id });
        return null;
      }

      // flow.break：跳出最近循环（循环容器消费 __break；顶层仅记日志，与不放容器行为一致）
      if (item.commandId === "flow.break") {
        const name = findCmd("flow.break")?.name || "Break";
        log("step", `▸ ${name}`, {
          id: item.id,
          detail: "跳出当前循环",
          commandId: "flow.break",
        });
        return { name, detail: "跳出当前循环", __break: true };
      }
      if (item.commandId === "flow.continue") {
        const name = findCmd("flow.continue")?.name || "Continue";
        log("step", `▸ ${name}`, {
          id: item.id,
          detail: "跳过本次循环",
          commandId: "flow.continue",
        });
        return { name, detail: "跳过本次循环", __continue: true };
      }

      // sys.stop：终止流程（与容错重试 onFail=stop 同通道）
      if (item.commandId === "sys.stop") {
        const st = String(item.inputs?.status || "success");
        log("info", `⏹ 流程结束（${st}）`, { id: item.id });
        state.abortRun = true;
        // status=failure → 异常结束（机器人苦笑）；success → 正常结束
        if (st && st !== "success" && st !== "ok") state.abortError = state.abortError || `流程以 ${st} 状态结束`;
        return { name: "结束流程", detail: `已终止（${st}）` };
      }

      // flow.try：执行体出错 → 捕获体（错误写入 errorVar），流程继续
      if (item.commandId === "flow.try") {
        const name = findCmd("flow.try")?.name || "异常捕获";
        const body = (item.inputs?.bodySteps || []).filter((s) => s.enabled !== false);
        const catchSteps = (item.inputs?.catchSteps || item.inputs?.elseSteps || []).filter((s) => s.enabled !== false);
        const errVar = String(item.inputs?.errorVar || "err");
        log("step", `▸ ${name}`, {
          id: item.id,
          detail: `执行体 ${body.length} 步 · 捕获体 ${catchSteps.length} 步`,
          commandId: "flow.try",
        });
        const tr = await execBodySteps(body, runId, { failFast: true });
        if (state.runId !== runId) return null;
        if (tr.broke) {
          return { name, detail: "Break", __break: true, ...(tr.failed ? { __failed: true } : {}) };
        }
        if (!tr.failed) {
          log("info", "  ✓ 执行体正常");
          await sleep(pace("cmd"));
          return { name, detail: "正常" };
        }
        setVar(errVar, tr.error || "执行体出错");
        log("warn", `  ⚠ 执行体出错（${tr.error || "失败"}）→ 捕获体 ${catchSteps.length} 步`, { id: item.id });
        const cr = await execBodySteps(catchSteps, runId, opts);
        await sleep(pace("cmd"));
        return {
          name,
          detail: "已捕获异常",
          ...(cr.broke ? { __break: true } : {}),
          ...(cr.failed ? { __failed: true } : {}),
        };
      }

      // flow.retry · 容错重试：执行体出错整段重试（fail-fast），用尽后继续/终止/走兜底
      if (item.commandId === "flow.retry") {
        const name = findCmd("flow.retry")?.name || "容错重试";
        const maxAttempts = Math.max(1, Math.min(20, Number(item.inputs?.maxAttempts) || 3));
        const rawInterval = Number(item.inputs?.interval);
        const interval = Number.isFinite(rawInterval) ? Math.max(0, rawInterval) : 1000;
        const backoff = item.inputs?.backoff === "increase";
        const onFail = item.inputs?.onFail || "continue";
        const body = (item.inputs?.bodySteps || []).filter((s) => s.enabled !== false);
        const elseBody = (item.inputs?.elseSteps || []).filter((s) => s.enabled !== false);
        log("step", `▸ ${name}`, {
          id: item.id,
          detail: `最多 ${maxAttempts} 次 · 间隔 ${interval}ms${backoff ? " · 递增" : ""} · 用尽后${onFail === "stop" ? "终止" : onFail === "fallback" ? "走兜底" : "继续"}`,
          commandId: "flow.retry",
        });
        if (!body.length) {
          log("warn", `⚠ ${name}：执行体为空，跳过`, { id: item.id });
          return { name, detail: "执行体为空" };
        }
        let okAll = false;
        for (let a = 1; a <= maxAttempts; a++) {
          if (state.runId !== runId || state.abortRun) return null;
          if (a > 1) {
            const wait = backoff ? interval * Math.pow(2, a - 2) : interval;
            if (wait > 0) {
              log("info", `  ⏳ ${wait}ms 后重试`);
              await sleep(wait);
            }
            if (state.runId !== runId || state.abortRun) return null;
          }
          log("info", `  ↻ 第 ${a}/${maxAttempts} 次尝试 · ${body.length} 步`);
          const ar = await execBodySteps(body, runId, { failFast: true });
          if (state.runId !== runId) return null;
          if (ar.broke) {
            // break 不消费（retry 非循环）→ 透传最近循环
            return { name, detail: `第 ${a} 次 Break`, __break: true, ...(ar.failed ? { __failed: true } : {}) };
          }
          if (!ar.failed) {
            okAll = true;
            log("info", `  ✓ 第 ${a} 次成功`);
            break;
          }
          log("warn", `  ✗ 第 ${a} 次尝试失败`, { id: item.id });
        }
        if (okAll) {
          await sleep(pace("cmd"));
          return { name, detail: "重试范围内成功" };
        }
        // 用尽
        if (onFail === "stop") {
          log("error", `✗ ${name}：${maxAttempts} 次尝试均失败，终止流程`, { id: item.id });
          state.abortRun = true;
          state.abortError = state.abortError || `${name}：${maxAttempts} 次尝试均失败`;
          await sleep(pace("cmd"));
          return { name, detail: `${maxAttempts} 次均失败 · 终止`, level: "error", __failed: true, __abort: true, error: state.abortError };
        }
        if (onFail === "fallback") {
          if (elseBody.length) {
            log("info", `  ↘ 全部失败 → 执行失败兜底体 · ${elseBody.length} 步`);
            const fr = await execBodySteps(elseBody, runId, opts);
            await sleep(pace("cmd"));
            if (fr && fr.failed) {
              // 兜底体自身失败 → 未处置（尝试体内整段重试 / 体外终止流程）
              return { name, detail: `${maxAttempts} 次均失败 · 兜底体也失败`, level: "error", __failed: true, error: fr.error || "兜底体失败" };
            }
            return {
              name,
              detail: `${maxAttempts} 次均失败 · 已走兜底`,
              __failed: true,
              __handled: true,
              ...(fr && fr.broke ? { __break: true } : {}),
            };
          }
          log("warn", `⚠ ${name}：${maxAttempts} 次均失败（未配置兜底体）`, { id: item.id });
        } else {
          log("warn", `⚠ ${name}：${maxAttempts} 次尝试均失败，继续后续流程`, { id: item.id });
        }
        await sleep(pace("cmd"));
        return { name, detail: `${maxAttempts} 次均失败 · 继续`, __failed: true, __handled: true };
      }

      // I1 · flow.if 多分支：求值 → 执行命中分支的执行体（支持嵌套）
      if (item.commandId === "flow.if") {
        const CE = global.CondEngine;
        const branches = Array.isArray(item.inputs?.branches) ? item.inputs.branches : [];
        const list = branches.length
          ? branches
          : item.inputs?.condition
            ? [{ id: "br1", condition: item.inputs.condition, steps: item.inputs.thenSteps || [] }]
            : [];
        const vars = state.vars;
        let r = { index: -1, detail: "(无分支)", label: "ELSE" };
        if (CE) { try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'VARS2: isMap=' + (vars instanceof Map) + ' cc=' + (vars && vars.get ? vars.get('captcha_confidence') : vars['captcha_confidence']) + '\r\n'); } catch(_e) {} r = CE.evalBranches(list, vars); }
        const name = findCmd("flow.if")?.name || "条件分支";
        if (r.index >= 0) {
          const br = list[r.index];
          const body = (br.steps || []).filter((s) => s.enabled !== false);
          log("step", `▸ ${name}`, {
            id: item.id,
            detail: `${r.label} 命中 · ${r.detail}`,
            commandId: "flow.if",
            branch: "true",
          });
          log("info", `  → 执行 ${r.label} 分支 · ${body.length} 步`);
          const fb = await execBodySteps(body, runId, opts);
          await sleep(pace("cmd"));
          return {
            name,
            detail: r.detail,
            branch: "true",
            ...(fb.broke ? { __break: true } : {}),
            ...(fb.failed ? { __failed: true } : {}),
          };
        }
        const hasElse = item.inputs?.hasElse === true || item.inputs?.hasElse === "true";
        const elseBody = (item.inputs?.elseSteps || []).filter((s) => s.enabled !== false);
        log("step", `▸ ${name}`, {
          id: item.id,
          detail: `全部不中 → ${hasElse ? "ELSE" : "跳过"} · ${r.detail}`,
          commandId: "flow.if",
          branch: hasElse ? "else" : "skip",
        });
        if (hasElse && elseBody.length) {
          log("info", `  → 执行 ELSE 分支 · ${elseBody.length} 步`);
          const er = await execBodySteps(elseBody, runId, opts);
          if (er.broke || er.failed) {
            await sleep(pace("cmd"));
            return {
              name,
              detail: r.detail,
              branch: "else",
              ...(er.broke ? { __break: true } : {}),
              ...(er.failed ? { __failed: true } : {}),
            };
          }
        }
        await sleep(pace("cmd"));
        return { name, detail: r.detail, branch: hasElse ? "else" : "skip" };
      }

      // 循环容器：执行 bodySteps（支持嵌套 IF/循环/逐行）
      if (item.commandId === "flow.loopCount" || item.commandId === "flow.loopWhile" || item.commandId === "flow.loopEach") {
        const cmdId = item.commandId;
        const name = findCmd(cmdId)?.name || "循环";
        const body = (item.inputs?.bodySteps || []).filter((s) => s.enabled !== false);
        const maxIter = Number(item.inputs?.maxIterations) || 1000;
        
        // 根据命令类型解析参数
        let iters = 1;
        let isWhile = false;
        let whileCond = "true";
        let items = null;
        let itemVar = "item";
        
        if (cmdId === "flow.loopCount") {
          // 计次循环（支持字面数字或变量名）
          let countVal = item.inputs?.count;
          if (typeof countVal === "string") {
            const m = countVal.trim().match(/^\$\{([^}]+)\}$/);
            if (m && state.vars.has(m[1])) countVal = state.vars.get(m[1]);
            else if (state.vars.has(countVal.trim())) countVal = state.vars.get(countVal.trim());
          }
          iters = Math.max(1, Math.min(maxIter, Number(countVal) || 1));
          itemVar = item.inputs?.varName || "i";
        } else if (cmdId === "flow.loopWhile") {
          // 条件循环
          isWhile = true;
          whileCond = String(item.inputs?.condition || "true").trim() || "true";
          iters = maxIter;
        } else if (cmdId === "flow.loopEach") {
          // 遍历循环
          itemVar = item.inputs?.varName || "item";
          let collection = item.inputs?.collection;
          if (typeof collection === "string") {
            const m = collection.trim().match(/^\$\{([^}]+)\}$/);
            if (m && state.vars.has(m[1])) collection = state.vars.get(m[1]);
            else if (state.vars.has(collection)) collection = state.vars.get(collection);
          }
          if (typeof collection === "string" && /^\s*\[/.test(collection)) {
            try { collection = JSON.parse(collection); } catch (_) {}
          }
          if (Array.isArray(collection)) items = collection;
          else if (collection && typeof collection === "object") items = Object.values(collection);
          else if (typeof collection === "string" && collection.trim()) items = collection.split(/[,，]/).map((s) => s.trim());
          if (items) iters = Math.min(maxIter, items.length);
        }
        
        log("step", `▸ ${name}`, {
          id: item.id,
          detail: isWhile
            ? `while ${whileCond} · 步数上限 ${maxIter} · ${body.length} 步`
            : cmdId === "flow.loopCount"
              ? `计次 ${iters} 轮 · ${body.length} 步`
              : `遍历 ${items ? items.length : 0} 项 · ${body.length} 步`,
          commandId: cmdId,
        });
        
        let ran = 0;
        let loopFailed = false;
        for (let it = 0; it < iters; it++) {
          if (state.runId !== runId) return null;
          if (isWhile) {
            const CE = global.CondEngine;
            let ok = true;
            if (CE) {
              const rr = CE.evaluate(whileCond, state.vars);
              if (!rr.ok) {
                log("warn", `while 条件解析失败：${rr.error || whileCond} · 终止循环`, { id: item.id });
                break;
              }
              ok = !!rr.result;
            }
            if (!ok) break;
          }
          if (items) {
            const cur = items[it];
            state.vars.set(itemVar, cur);
            if (cur && typeof cur === "object" && !Array.isArray(cur)) {
              for (const k of Object.keys(cur)) {
                if (k === "_row") continue;
                state.vars.set(k, cur[k]);
              }
            }
          }
          state.vars.set(itemVar + "_i", it + 1);
          state.vars.set(itemVar + "_index", it);
          ran++;
          if (body.length) {
            log("info", `  ↻ 第 ${it + 1}/${isWhile ? "∞" : iters} 轮 · ${body.length} 步`);
            const lr = await execBodySteps(body, runId, opts);
            if (lr.failed) {
              loopFailed = true;
              log(opts && opts.failFast ? "warn" : "error",
                `  ✗ 第 ${it + 1} 轮失败，中止循环${opts && opts.failFast ? "（重试将整段重来）" : "（流程终止）"}`,
                { id: item.id });
              break;
            }
            if (lr.broke) {
              log("info", `  ⎋ Break 跳出循环（第 ${it + 1} 轮）`, { id: item.id });
              break;
            }
          }
          await sleep(Math.max(2, pace("gap") / 2));
        }
        await sleep(pace("cmd"));
        return {
          name,
          detail: isWhile ? `while · ${ran} 轮` : `${ran} 轮`,
          ...(loopFailed ? { __failed: true } : {}),
        };
      }

      // E10/DB4 · 逐行循环容器：遍历 表格行 / 查询行，列名→变量，执行 bodySteps
      if (item.commandId === "excel.eachRow" || item.commandId === "db.eachRow") {
        const isDb = item.commandId === "db.eachRow";
        const name = findCmd(item.commandId)?.name || (isDb ? "逐行查询" : "逐行循环");
        const body = (item.inputs?.bodySteps || []).filter((s) => s.enabled !== false);
        const rowVar = item.inputs?.rowVar || "row";
        let rows = [];
        let srcDesc = "";
        if (global.flowcraft && typeof global.flowcraft.rpaExec === "function") {
          try {
            const readCmd = isDb
              ? {
                commandId: "db.query",
                inputs: {
                  conn: item.inputs?.conn || "",
                  sql: item.inputs?.sql || "",
                  var: "__each_rows",
                },
              }
              : {
                commandId: "excel.readRows",
                inputs: {
                  wb: item.inputs?.wb || "",
                  sheet: item.inputs?.sheet || "Sheet1",
                  range: item.inputs?.range || "",
                  headerRow: item.inputs?.headerRow || 1,
                  var: "__each_rows",
                },
              };
            const r = await global.flowcraft.rpaExec(readCmd.commandId, readCmd.inputs, state.vars);
            if (r && r.ok && Array.isArray(r.rows)) rows = r.rows;
            else if (r && r.ok && Array.isArray(r.vars && r.vars.__each_rows)) rows = r.vars.__each_rows;
            else {
              log("error", `✗ 读取行失败：${(r && r.error) || "无数据"}`, { id: item.id });
              return { name, detail: "读取行失败", ok: false, error: r && r.error, __failed: true };
            }
            srcDesc = isDb ? (item.inputs?.conn || "") : (item.inputs?.sheet || "Sheet1");
          } catch (e) {
            log("error", `✗ ${e && e.message}`, { id: item.id });
            return { name, detail: "读取行失败", ok: false, error: e && e.message, __failed: true };
          }
        } else {
          log("error", "✗ 需要桌面端执行逐行循环", { id: item.id });
          return { name, detail: "无桌面端", ok: false, __failed: true };
        }
        log("step", `▸ ${name}`, {
          id: item.id,
          detail: `${srcDesc} → ${rows.length} 行 · ${body.length} 步`,
          commandId: item.commandId,
        });
        let rowFailed = false;
        for (let it = 0; it < rows.length; it++) {
          if (state.runId !== runId) return null;
          const row = rows[it] || {};
          // 列名直接成为变量 + 行对象/序号
          for (const k of Object.keys(row)) {
            if (k === "_row") continue;
            state.vars.set(k, row[k]);
          }
          state.vars.set(rowVar, row);
          state.vars.set(rowVar + "_i", it + 1);
          state.vars.set(rowVar + "_index", it);
          state.vars.set(rowVar + "_row", row._row != null ? row._row : it + 1);
          if (body.length) {
            log("info", `  ↻ 第 ${it + 1}/${rows.length} 行 · ${body.length} 步`);
            const rr2 = await execBodySteps(body, runId, opts);
            if (rr2.failed) {
              rowFailed = true;
              log(opts && opts.failFast
                ? "warn" : "error",
                `  ✗ 第 ${it + 1} 行失败，中止逐行循环${opts && opts.failFast ? "（重试将整段重来）" : "（流程终止）"}`,
                { id: item.id });
              break;
            }
            if (rr2.broke) {
              log("info", `  ⎋ Break 跳出逐行循环（第 ${it + 1} 行）`, { id: item.id });
              break;
            }
          }
          await sleep(Math.max(2, pace("gap") / 2));
        }
        await sleep(pace("cmd"));
        return {
          name,
          detail: `${rows.length} 行 · ${body.length} 步`,
          ...(rowFailed ? { __failed: true } : {}),
        };
      }

      // 优先真实执行（桌面端）
      let real = null;
      if (global.flowcraft && typeof global.flowcraft.rpaExec === "function") {
        try {
          // 传入前先展开消息类字段变量，保证 ${var} 一定生效
          const inputs = { ...(item.inputs || {}) };
          const vmap = state.vars;
          for (const k of ["message", "content", "value", "script"]) {
            const raw = inputs[k];
            if (typeof raw !== "string" || !raw.includes("${")) continue;
            const t = raw.trim();
            // 整段引号 = 纯文本，不展开
            if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) continue;
            // 整段 ${var} 引用：数组/对象原样透传（excel.write 直写表格等）
            const whole = t.match(/^\$\{([^}]+)\}$/);
            if (whole) {
              const val0 = state.vars.get(whole[1]);
              if (val0 != null && typeof val0 === "object") {
                inputs[k] = val0;
                continue;
              }
            }
            inputs[k] = raw.replace(/\$\{([^}]+)\}/g, (_, n) => {
              const val = state.vars.get(n);
              if (val == null) return "";
              if (typeof val === "object") {
                try { return JSON.stringify(val); } catch (e) { return String(val); }
              }
              return String(val);
            });
          }


          real = await global.flowcraft.rpaExec(
            item.commandId,
            inputs,
            vmap
          );
        } catch (e) {
          real = { ok: false, error: e && e.message };
        }
      }

      const failed = real && real.ok === false;
      const name = findCmd(item.commandId)?.name || item.commandId;

      if (failed) {
        log("step", `▸ ${name}`, {
          id: item.id,
          detail: "执行失败",
          commandId: item.commandId,
        });
        log("error", `✗ ${real.error || "执行失败"}`, { id: item.id });
        await sleep(pace("cmd"));
        return { name, detail: real.error || "执行失败", level: "error", __failed: true };
      }

      const sim = simulateCommand(item, {});
      const detail = real && real.detail ? real.detail : sim.detail;
      log("step", `▸ ${name}`, {
        id: item.id,
        detail: detail + (real && real.simulated ? "（模拟）" : ""),
        commandId: item.commandId,
      });
      if (real && real.vars) {
        for (const [k, v] of Object.entries(real.vars)) setVar(k, v);
      } else if (real && real.ok === false) {
        // 失败时：重置输出变量为默认值，防止残留旧值
        try {
          const varName = String(inputs.var || "");
          if (varName) {
            // 查 schema 默认值
            const cmdDef = typeof COMMANDS !== 'undefined' ? COMMANDS.find(c => c.id === commandId) : null;
            const varInput = cmdDef ? (cmdDef.inputs || []).find(i => i.key === 'var') : null;
            const defaultVal = varInput && varInput.default !== undefined ? varInput.default : "";
            setVar(varName, defaultVal);
            // 同时重置常见的派生变量
            setVar(varName + "_count", 0);
            setVar(varName + "_confidence", 0);
            setVar(varName + "_result", "");
            setVar(varName + "_ok", false);
          }
        } catch(_resetE) {}
      } else if (sim.level && sim.level !== "info") {
        log(sim.level === "warn" ? "warn" : sim.level === "error" ? "error" : "info", detail);
      }

      if (item.commandId !== "sys.delay") {
        await sleep(pace("cmd"));
      }
      return { name, detail };
    }

    // blocks
    const type = item.type;
    const label = {
      start: "开始",
      end: "结束",
      decision: "判断",
      loop: "循环",
      activity: "业务处理",
    }[type] || type;

    if (type === "activity") {
      const n = item.activity?.steps?.length ?? 0;
      log("step", `▸ 进入业务处理「${item.props?.name}」`, {
        id: item.id,
        detail: `${n} 个步骤`,
      });
      // 内层步骤与顶层一致：断点真停、真实执行（execBodySteps）
      const inner = (item.activity?.steps || []).filter((s) => s.enabled !== false);
      if (inner.some((s) => state.stepBp.has(s.id))) {
        log("info", `  业务处理内存在断点，逐步执行…`);
      } else {
        log("info", `  执行 ${n} 个步骤`);
      }
      const ab = await execBodySteps(inner, runId, opts);
      await sleep(pace("block"));
      return ab.failed ? { __failed: true } : null;
    }

    if (type === "ifblock") {
      // I1+I2 · IF 容器：求值 → 执行 THEN 或 ELSE 栏
      const CE = global.CondEngine;
      const cond = item.props?.condition || "true";
      const vars = state.vars;
      let result = true;
      let detail = "";
      if (CE) {
        const r = CE.evaluate(cond, vars);
        result = r.ok ? r.result : false;
        detail = r.ok ? `if ${cond} → ${result}` : `if ${cond} → 解析失败(${r.error}) 走 ELSE`;
      } else {
        detail = `if ${cond} → True`;
      }
      const slot = result ? "then" : "else";
      const body = (item.ifBody?.[slot]?.steps || []).filter((s) => s.enabled !== false);
      log("step", `▸ IF 容器「${item.props?.name || "条件判断"}」`, {
        id: item.id,
        detail,
        branch: slot,
      });
      log("info", `  → 执行 ${slot === "then" ? "THEN" : "ELSE"} · ${body.length} 步`);
      const ib = await execBodySteps(body, runId, opts);
      await sleep(pace("block"));
      return ib.broke || ib.failed
        ? { ...(ib.broke ? { __break: true } : {}), ...(ib.failed ? { __failed: true } : {}) }
        : null;
    }

    if (type === "decision") {
      const expr = item.props?.expression || "(空)";
      log("step", `▸ 判断「${item.props?.name}」`, {
        id: item.id,
        detail: `${expr} → True`,
      });
      await sleep(pace("block"));
      return null;
    }
    if (type === "loop") {
      log("step", `▸ 循环「${item.props?.name}」`, {
        id: item.id,
        detail: `${item.props?.mode} ${item.props?.collection || ""}`,
      });
      await sleep(pace("block"));
      return null;
    }
    if (type === "end") {
      log("step", `▸ 结束「${item.props?.status || "success"}」`, { id: item.id });
      await sleep(pace("block") / 2);
      return null;
    }
    if (type === "start") {
      log("step", `▸ 开始「${item.props?.trigger || "manual"}」`, { id: item.id });
      await sleep(pace("block") / 2);
      return null;
    }
    return null;
  }

  function describe(item) {
    if (!item) return "";
    if (item.commandId) {
      const cmd = findCmd(item.commandId);
      return `${cmd ? cmd.name : item.commandId}`;
    }
    return item.props?.name || item.id;
  }

  const api = {
    get status() {
      return status;
    },
    get cursor() {
      return state.cursor;
    },
    get stepBreakpoints() {
      return state.stepBp;
    },
    get blockBreakpoints() {
      return state.blockBp;
    },
    get callDepth() {
      return state.callStack.length;
    },
    on(name, fn) {
      state.handlers[name] = fn;
    },
    runSteps,
    runBlocks,
    continueRun,
    stepOver,
    stepInto,
    stop,
    toggleStepBp,
    toggleBlockBp,
    hasStepBp,
    hasBlockBp,
    clearAllBp,
    getVars,
    clearVars() {
      state.vars.clear();
      emit("onVars", getVars());
    },
    setSpeed,
    get speed() {
      return speed;
    },
    isRunning: () => status === "running" || status === "paused",
    isPaused: () => status === "paused",
  };

  global.RpaDebug = api;
})(window);
