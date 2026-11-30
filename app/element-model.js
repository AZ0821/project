/* ═══════════════════════════════════════════════════════
   P1 · 元素引用核心模型 ElementRef
   - 浏览器 / 桌面统一结构
   - 多策略选择器 + 稳定性评分
   - 序列化 / 反序列化（源码 DSL 兼容）
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  /** 选择器策略 */
  // { id, kind, value, score, enabled }

  function uid() {
    return "sel_" + Math.random().toString(36).slice(2, 8);
  }

  function createSelector(kind, value, score, enabled) {
    return {
      id: uid(),
      kind: kind || "css",
      value: value || "",
      score: score == null ? 50 : score,
      enabled: enabled !== false,
    };
  }

  function createEmptyElementRef(domain) {
    return {
      __type: "elementRef",
      domain: domain === "desktop" ? "desktop" : "web", // web | desktop
      name: "",
      tag: "",
      attrs: {},
      text: "",
      strategies: [],
      primary: "",
      match: "first",
      nth: 1,
      timeoutMs: 30000,
      bbox: null,
      pageHint: "",
    };
  }

  /** 从旧 element 对象 / 字符串 生成 ElementRef */
  function normalizeElementRef(raw, domain) {
    if (raw == null) return createEmptyElementRef(domain);
    if (typeof raw === "string") {
      const ref = createEmptyElementRef(domain);
      const s = raw.trim();
      const kind = s.startsWith("/") || s.startsWith("(") ? "xpath" : s.startsWith("#") || s.includes(".") ? "css" : "id";
      ref.strategies = [createSelector(kind, s, 70)];
      ref.primary = ref.strategies[0].id;
      ref.name = s.slice(0, 24);
      return ref;
    }
    if (raw.__type === "elementRef") {
      return {
        ...createEmptyElementRef(raw.domain || domain),
        ...raw,
        attrs: raw.attrs || {},
        strategies: (raw.strategies || []).map((s) => ({ ...createSelector(s.kind, s.value, s.score, s.enabled), ...s })),
      };
    }
    // 兼容旧 element { css, id, xpath, text, attrs, value, strategy }
    const ref = createEmptyElementRef(domain || (raw.tag || raw.css || raw.id ? "web" : "desktop"));
    ref.name = raw.name || raw.text || raw.tag || "";
    ref.tag = raw.tag || "";
    ref.attrs = raw.attrs || {};
    ref.text = raw.text || "";
    ref.bbox = raw.bbox || null;
    ref.nth = raw.nth || 1;
    ref.match = raw.match || "first";
    if (raw.timeout) ref.timeoutMs = Number(raw.timeout) * 1000;
    if (raw.timeoutMs) ref.timeoutMs = Number(raw.timeoutMs);
    ref.pageHint = raw.pickedFrom || raw.pageHint || "";

    const sels = [];
    const add = (kind, val, score) => {
      if (val) sels.push(createSelector(kind, String(val), score));
    };
    if (raw.id) add("id", raw.id, 96);
    if (raw.attrs && raw.attrs.name) add("name", raw.attrs.name, 90);
    if (raw.css) add("css", raw.css, 82);
    if (raw.xpath) add("xpath", raw.xpath, 62);
    if (raw.text) add("text", raw.text, 72);
    if (raw.value && !sels.some((x) => x.value === raw.value)) {
      add(raw.strategy || "css", raw.value, 80);
    }
    if (raw.selectors && Array.isArray(raw.selectors)) {
      for (const s of raw.selectors) {
        if (s && s.value) {
          sels.push(createSelector(s.kind || s.strategy || "css", s.value, s.score || 70, s.enabled));
        }
      }
    }
    // 去重
    const seen = new Set();
    ref.strategies = sels.filter((s) => {
      const k = s.kind + "|" + s.value;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    ref.primary = (raw.primary || (ref.strategies[0] && ref.strategies[0].id)) || "";
    return ref;
  }

  /** 识别元素类型（供策略打分） */
  function detectKind(ref) {
    const tag = (ref && ref.tag) || "";
    const a = (ref && ref.attrs) || {};
    const t = ((ref && ref.text) || "") + tag + (a.type || "");
    if (/input|textarea|select|file/i.test(tag) || /^(text|password|email|tel|search)$/i.test(a.type || "")) return "input";
    if (tag === "button" || a.type === "submit" || a.role === "button" || /button|submit|登录|搜索/i.test(t)) return "button";
    if (tag === "a" || a.href) return "link";
    if (/table|tr|td|li|grid/i.test(tag)) return "table";
    if (/^h[1-6]$/.test(tag) || tag === "p" || tag === "span") return "text";
    return "generic";
  }

  /** 按指令类型 / 元素类型 给策略打分 */
  function scoreFor(ref, commandId) {
    const kind = detectKind(ref);
    const cmd = String(commandId || "");
    const isClick = /click|dblclick|rightClick|hover|mouse\./i.test(cmd);
    const isText = /getText|getAttribute|exists|count/i.test(cmd);
    const isInput = /input|type|upload|check|select|setInput/i.test(cmd);
    const map = {};
    for (const s of ref.strategies || []) {
      let sc = s.score || 50;
      if (isInput && (s.kind === "id" || s.kind === "name")) sc += 8;
      if (isInput && s.kind === "css" && /input|textarea/i.test(ref.tag || "")) sc += 4;
      if (isClick && s.kind === "text") sc += 6;
      if (isClick && s.kind === "id") sc += 4;
      if (isText && s.kind === "text") sc += 10;
      if (isText && s.kind === "css") sc += 3;
      if (kind === "button" && s.kind === "text") sc += 5;
      if (kind === "input" && (s.kind === "name" || s.kind === "id")) sc += 6;
      if (s.kind === "xpath") sc -= 4;
      map[s.id] = Math.max(1, Math.min(100, sc));
    }
    return map;
  }

  /** 应用打分，重排策略并更新 primary */
  function applyScoring(ref, commandId) {
    if (!ref) return ref;
    const scores = scoreFor(ref, commandId);
    ref.strategies = (ref.strategies || []).map((s) => ({
      ...s,
      score: scores[s.id] != null ? scores[s.id] : s.score,
    }));
    ref.strategies.sort((a, b) => b.score - a.score);
    const top = ref.strategies.find((s) => s.enabled) || ref.strategies[0];
    ref.primary = top ? top.id : "";
    return ref;
  }

  /** 从 DOM 描述（拾取结果）构建 */
  function fromDomDesc(desc, domain, commandId) {
    const ref = createEmptyElementRef(domain || "web");
    if (!desc) return ref;
    ref.tag = (desc.tag || "").toLowerCase();
    ref.attrs = { ...(desc.attrs || {}) };
    ref.text = desc.text || "";
    ref.bbox = desc.bbox || null;
    ref.name = (desc.attrs && (desc.attrs.id || desc.attrs.name)) || desc.text || ref.tag || "元素";

    const sels = [];
    const a = desc.attrs || {};
    if (a.id) sels.push(createSelector("id", a.id, 98));
    if (a["data-testid"]) sels.push(createSelector("attr", `data-testid=${a["data-testid"]}`, 97));
    if (a["data-qa"]) sels.push(createSelector("attr", `data-qa=${a["data-qa"]}`, 97));
    if (a.name) sels.push(createSelector("name", a.name, 92));
    if (desc.css) sels.push(createSelector("css", desc.css, scoreCss(desc.css)));
    if (a.class && ref.tag) {
      const cls = String(a.class).trim().split(/\s+/).filter(Boolean).slice(0, 2);
      if (cls.length) {
        sels.push(
          createSelector("css", ref.tag + "." + cls.map(cssEscape).join("."), 78 - cls.length * 2)
        );
      }
    }
    if (desc.text && desc.text.length <= 24) sels.push(createSelector("text", desc.text, 70));
    if (desc.xpath) sels.push(createSelector("xpath", desc.xpath, 58));

    ref.strategies = sels.sort((x, y) => y.score - x.score);
    ref.primary = ref.strategies[0] ? ref.strategies[0].id : "";
    ref.kind = detectKind(ref);
    return applyScoring(ref, commandId);
  }

  function cssEscape(s) {
    return String(s).replace(/([:.#[]{}()])/g, "\\$1");
  }

  function scoreCss(css) {
    if (!css) return 50;
    // ★ 唯一属性优先
    if (css.includes("#")) return 92;
    if (/\[href=/.test(css)) return 90;
    if (/\[(name|placeholder|title)=/.test(css)) return 88;
    if (/\[data-/.test(css)) return 88;
    if (/\[aria-/.test(css)) return 86;
    const classes = (css.match(/\./g) || []).length;
    // ★ nth-child 降权（过宽选择器）
    const hasNth = /:nth-(child|of-type)/.test(css);
    if (hasNth && classes === 0) return 45;
    if (hasNth) return 55;
    // 纯 tag 选择器
    if (classes === 0 && !/[\[.#:]/.test(css.replace(/^[a-z]+/, ''))) return 50;
    if (classes <= 1) return 84;
    if (classes === 2) return 76;
    return 60 - Math.min(20, (classes - 2) * 5);
  }

  /** P1: 匹配数动态降权 */
  function adjustScoreByMatchCount(score, matchCount) {
    if (!matchCount || matchCount <= 1) return score;
    if (matchCount <= 5) return Math.min(score - 15, 85);
    if (matchCount <= 20) return Math.min(score - 30, 70);
    if (matchCount <= 50) return Math.min(score - 50, 50);
    return Math.min(score - 60, 30);
  }

  /** P2: 选择器自愈——生成容错备选 */
  function generateSelfHealing(css) {
    if (!css) return "";
    let healed = css;
    // hash class 容错: .css-1a2b3c → [class*="css-"]
    healed = healed.replace(/\.([a-zA-Z]+)-[a-zA-Z0-9]{4,}/g, '[class*="$1-"]');
    // URL 参数容错: [href="/p?x=1"] → [href*="/p"]
    healed = healed.replace(/\[href="([^"?]+)\?[^"]*"\]/g, '[href*="$1"]');
    healed = healed.replace(/\[src="([^"?]+)\?[^"]*"\]/g, '[src*="$1"]');
    // id 后缀容错: #user-form-123 → [id^="user-form-"]
    healed = healed.replace(/#([a-zA-Z]+-[a-zA-Z]+)-\d+$/g, '[id^="$1-"]');
    return healed;
  }

  /** 主选择器 */
  function primarySelector(ref) {
    if (!ref) return null;
    return (
      ref.strategies.find((s) => s.id === ref.primary) ||
      ref.strategies.find((s) => s.enabled) ||
      ref.strategies[0] ||
      null
    );
  }

  /** 启用中的回退策略（不含 primary） */
  function enabledFallbacks(ref) {
    const p = primarySelector(ref);
    return (ref.strategies || []).filter((s) => s.enabled && (!p || s.id !== p.id));
  }

  /** 汇总描述 */
  function describeRef(ref) {
    if (!ref || !ref.strategies || !ref.strategies.length) return "未拾取元素";
    const p = primarySelector(ref);
    const name = ref.name ? ref.name + " · " : "";
    return `${name}${p ? p.kind + ": " + p.value : "未拾取"}`;
  }

  function isEmptyRef(ref) {
    return !ref || !ref.strategies || !ref.strategies.some((s) => s.value);
  }

  /**
   * 序列化为 DSL：@element(... )
   * domain, name, tag, primary, fallbacks, nth, timeout
   */
  function serializeRef(ref) {
    if (isEmptyRef(ref)) return "@element()";
    const p = primarySelector(ref);
    const esc = (s) => String(s).replace(/"/g, '\\"');
    const parts = [];
    parts.push(`domain:"${ref.domain || "web"}"`);
    if (ref.name) parts.push(`name:"${esc(ref.name)}"`);
    if (ref.tag) parts.push(`tag:"${esc(ref.tag)}"`);
    if (p) {
      parts.push(`primary:${p.kind}:"${esc(p.value)}"`);
      parts.push(`score:${p.score}`);
    }
    const fbs = enabledFallbacks(ref)
      .map((s) => `${s.kind}:"${esc(s.value)}"`)
      .join(", ");
    if (fbs) parts.push(`fallbacks:[${fbs}]`);
    if (ref.text) parts.push(`text:"${esc(ref.text.slice(0, 40))}"`);
    parts.push(`match:"${ref.match || "first"}"`);
    parts.push(`nth:${ref.nth || 1}`);
    parts.push(`timeout:${Math.round((ref.timeoutMs || 30000) / 1000)}`);
    // 兼容旧字段
    if (p && p.kind === "id") parts.push(`id:"${esc(p.value)}"`);
    if (p && p.kind === "css") parts.push(`css:"${esc(p.value)}"`);
    if (p && p.kind === "xpath") parts.push(`xpath:"${esc(p.value)}"`);
    return `@element(${parts.join(", ")})`;
  }

  /** 反序列化 @element(...) */
  function deserializeRef(literal) {
    const ref = createEmptyElementRef("web");
    if (!literal || literal === "@element()") return ref;
    const inner = String(literal).replace(/^@element\(/, "").replace(/\)$/, "");
    // primary:css:"x" / fallbacks:[id:"a", css:"b"]
    const prim = inner.match(/primary:(\w+):"([^"]*)"/);
    const score = inner.match(/score:(\d+)/);
    const fbs = inner.match(/fallbacks:\[([^\]]*)\]/);
    const name = inner.match(/name:"([^"]*)"/);
    const tag = inner.match(/tag:"([^"]*)"/);
    const domain = inner.match(/domain:"([^"]*)"/);
    const text = inner.match(/text:"([^"]*)"/);
    const nth = inner.match(/nth:(\d+)/);
    const timeout = inner.match(/timeout:(\d+)/);
    const match = inner.match(/match:"([^"]*)"/);

    if (domain) ref.domain = domain[1];
    if (name) ref.name = name[1];
    if (tag) ref.tag = tag[1];
    if (text) ref.text = text[1];
    if (nth) ref.nth = Number(nth[1]);
    if (timeout) ref.timeoutMs = Number(timeout[1]) * 1000;
    if (match) ref.match = match[1];

    const sels = [];
    if (prim) {
      sels.push(createSelector(prim[1], prim[2], score ? Number(score[1]) : 85));
    }
    if (fbs) {
      const re = /(\w+):"([^"]*)"/g;
      let m;
      while ((m = re.exec(fbs[1]))) {
        sels.push(createSelector(m[1], m[2], 70));
      }
    }
    // 兼容旧 id/css/xpath 字段
    const legacy = ["id", "css", "xpath", "name", "text"];
    for (const k of legacy) {
      const m = inner.match(new RegExp(`${k}:"([^"]*)"`));
      if (m && m[1] && !sels.some((s) => s.value === m[1])) {
        sels.push(createSelector(k === "name" ? "name" : k, m[1], k === "id" ? 96 : 80));
      }
    }
    ref.strategies = sels;
    ref.primary = sels[0] ? sels[0].id : "";
    return ref;
  }

  /** 执行用选择器对象（jsFindEl 兼容） */
  function toExecSel(ref) {
    const p = primarySelector(ref) || {};
    return {
      id: p.kind === "id" ? p.value : ref.attrs && ref.attrs.id ? ref.attrs.id : "",
      css: p.kind === "css" ? p.value : "",
      xpath: p.kind === "xpath" ? p.value : "",
      text: p.kind === "text" ? p.value : ref.text || "",
      value: p.value || "",
      strategy: p.kind || "",
      tag: ref.tag || "",
      attrs: ref.attrs || {},
      fallbacks: enabledFallbacks(ref).map((s) => ({ kind: s.kind, value: s.value })),
    };
  }

  global.ElementModel = {
    createSelector,
    createEmptyElementRef,
    normalizeElementRef,
    fromDomDesc,
    detectKind,
    scoreFor, adjustScoreByMatchCount, generateSelfHealing,
    applyScoring,
    primarySelector,
    enabledFallbacks,
    describeRef,
    isEmptyRef,
    serializeRef,
    deserializeRef,
    toExecSel,
  };
})(window);
