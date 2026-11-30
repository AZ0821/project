/* ═══════════════════════════════════════════════════════
   自动识别元素拾取（取代模板假页）
   - 真实页面悬停高亮 / 点两下
   - 按命令类型自动选型（input / button / text…）
   - 产出 ElementRef，可选进入编辑器微调
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  /** 命令 → 元素类型偏好 */
  function kindForCommand(commandId) {
    const id = String(commandId || "");
    if (/input|type|upload|check|select|setInput/i.test(id)) return "input";
    if (/click|dblclick|rightClick|hover|submit/i.test(id)) return "button";
    if (/getText|getAttribute|exists|count|waitGone/i.test(id)) return "text";
    if (/screenshot|region/i.test(id)) return "region";
    return "generic";
  }

  /** 按类型给候选打分（自动匹配） */
  function scoreCandidates(desc, commandId) {
    const kind = kindForCommand(commandId);
    const a = desc.attrs || {};
    const tag = (desc.tag || "").toLowerCase();
    const text = desc.text || "";
    const list = [];

    const push = (kindName, value, score, label) => {
      if (value) list.push({ kind: kindName, value: String(value), score, label });
    };

    const isInput =
      tag === "input" || tag === "textarea" || tag === "select" ||
      /^(text|password|email|tel|search|url|number)$/i.test(a.type || "");
    const isBtn =
      tag === "button" || a.type === "submit" || a.role === "button" ||
      tag === "a" && /按钮|提交|登录|搜索|确定/i.test(text);

    if (kind === "input" || isInput) {
      push("id", a.id, 98, "ID");
      push("name", a.name, 95, "Name");
      if (a["data-testid"]) push("attr", `data-testid=${a["data-testid"]}`, 94, "TestId");
      if (a.placeholder) push("css", `${tag}[placeholder="${a.placeholder}"]`, 82, "Placeholder");
      push("css", desc.css, 78, "CSS");
      if (desc.xpath) push("xpath", desc.xpath, 60, "XPath");
    } else if (kind === "button" || isBtn) {
      if (a["data-testid"]) push("attr", `data-testid=${a["data-testid"]}`, 96, "TestId");
      push("id", a.id, 94, "ID");
      if (text && text.length <= 16) push("text", text, 90, "文本");
      push("css", desc.css, 80, "CSS");
      if (desc.xpath) push("xpath", desc.xpath, 58, "XPath");
    } else if (kind === "text") {
      if (text && text.length <= 20) push("text", text, 92, "唯一文本");
      push("id", a.id, 88, "ID");
      push("css", desc.css, 80, "CSS");
      if (desc.xpath) push("xpath", desc.xpath, 62, "XPath");
    } else {
      if (a["data-testid"]) push("attr", `data-testid=${a["data-testid"]}`, 93, "TestId");
      push("id", a.id, 90, "ID");
      push("css", desc.css, 82, "CSS");
      if (text && text.length <= 20) push("text", text, 70, "文本");
      if (desc.xpath) push("xpath", desc.xpath, 55, "XPath");
    }

    // 根节点（可点击）候选
    if (desc.rootCss && desc.rootCss !== desc.css) {
      push("css", desc.rootCss, 76, "可点击根");
    }

    // 去重
    const seen = new Set();
    return list
      .filter((x) => {
        const k = x.kind + "|" + x.value;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => b.score - a.score);
  }

  /** 自动构建 ElementRef */
  function autoBuild(desc, commandId) {
    const EM = global.ElementModel;
    const cands = scoreCandidates(desc, commandId);
    const ref = EM
      ? EM.createEmptyElementRef("web")
      : { __type: "element", strategies: [], attrs: {} };
    ref.tag = desc.tag || "";
    ref.attrs = { ...(desc.attrs || {}) };
    ref.text = desc.text || "";
    ref.bbox = desc.bbox || null;
    ref.name = (desc.attrs && (desc.attrs.id || desc.attrs.name)) || desc.text || desc.tag || "元素";
    ref.domain = "web";
    ref.kind = kindForCommand(commandId);

    if (EM) {
      ref.strategies = cands.map((c) => {
        const s = EM.createSelector(c.kind, c.value, c.score);
        s.label = c.label;
        return s;
      });
      ref.primary = ref.strategies[0] ? ref.strategies[0].id : "";
      EM.applyScoring(ref, commandId);
    } else {
      ref.strategies = cands;
    }
    return ref;
  }

  /** 兼容旧 element 对象输出（保留 strategies，便于 fallbacks / 编辑器） */
  function refToLegacy(ref) {
    const EM = global.ElementModel;
    const p = EM ? EM.primarySelector(ref) : ref.strategies[0];
    return {
      __type: "element",
      name: ref.name,
      tag: ref.tag,
      attrs: ref.attrs || {},
      text: (p && p.kind === "text" ? p.value : ref.text || ""),
      strategy: p ? p.kind : "css",
      value: p ? p.value : "",
      id: (p && p.kind === "id" ? p.value : (ref.attrs && ref.attrs.id) || ""),
      css: (p && p.kind === "css" ? p.value : "") || ((ref.strategies || []).find(x => x.kind === "css" && x.value) || {}).value || (ref.attrs && ref.attrs.id ? "#" + ref.attrs.id : ""),
      xpath: (p && p.kind === "xpath" ? p.value : "") || "",
      matchIndex: (p && p.matchIndex != null) ? p.matchIndex : ((ref.strategies || []).find(x => x.kind === "css" && x.matchIndex != null && x.matchIndex >= 0) || {}).matchIndex != null ? ((ref.strategies || []).find(x => x.kind === "css" && x.matchIndex != null && x.matchIndex >= 0) || {}).matchIndex : -1,
      bbox: ref.bbox || null,
      strategies: ref.strategies,
      primary: ref.primary,
      kind: ref.kind,
      // 编辑器自定义选择器一并保留
      selectors: (ref.strategies || []).map((s) => ({
        enabled: s.enabled !== false,
        strategy: s.kind,
        value: s.value,
        label: s.label || s.kind,
      })),
    };
  }

  /**
   * 打开拾取：优先真机，失败给出明确引导（不再用假模板）
   */
  function open(opts) {
    const onDone = opts && opts.onDone;
    const fallback = opts && opts.fallback;
    if (typeof fallback === "function") {
      // 由调用方决定是否进入编辑器；这里不弹假页
      const err = new Error("AUTO_PICK_REQUIRES_LIVE");
      err.code = "AUTO_PICK_REQUIRES_LIVE";
      throw err;
    }
    if (onDone) onDone(null);
  }

  global.AutoPicker = {
    kindForCommand,
    scoreCandidates,
    autoBuild,
    refToLegacy,
    open,
  };

  // 兼容：ElementPicker 仅保留描述/序列化工具，去掉假页面 open
  global.ElementPicker = global.ElementPicker || {};
  Object.assign(global.ElementPicker, {
    createEmptyElement: () => ({
      __type: "element",
      name: "",
      attrs: {},
      text: "",
      strategies: [],
    }),
    isEmptyElement: (el) => {
      if (!el) return true;
      if (el.strategies) return !el.strategies.some((s) => s.value);
      return !(el.value || el.css || el.xpath || el.id || el.bbox);
    },
    describeElement: (el) => {
      if (!el) return "未拾取元素";
      if (el.strategies && el.strategies.length) {
        const EM = global.ElementModel;
        return EM ? EM.describeRef(el) : el.name || "元素";
      }
      return el.name || el.value || el.css || "元素";
    },
    normalizeElement: (v) => {
      const EM = global.ElementModel;
      return EM ? EM.normalizeElementRef(v) : v;
    },
  });
})(window);
