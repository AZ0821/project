/* ═══════════════════════════════════════════════════════
   元素库 v2（1.12.185）
   - 拾取元素自动入库（去重）
   - 跨流程/跨会话持久化（localStorage）
   - 分组管理 / 导入导出 / 置顶 / 编辑 / 批量操作
   - 批量验证 / 自动归组
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  const STORE_KEY = "fc_element_lib";
  const GROUP_KEY = "fc_element_lib_groups";

  // ── 基础存储 ──
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || "[]"); }
    catch (_) { return []; }
  }
  function save(items) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(items)); }
    catch (_) {}
  }
  function loadGroups() {
    try {
      const g = JSON.parse(localStorage.getItem(GROUP_KEY) || "null");
      if (Array.isArray(g) && g.length) return g;
      // 默认分组
      return [
        { id: "g_general", name: "通用", color: "#4A90D9", icon: "🌐", createdAt: now() },
        { id: "g_form", name: "表单", color: "#67C23A", icon: "📋", createdAt: now() },
        { id: "g_table", name: "表格", color: "#E6A23C", icon: "📊", createdAt: now() },
        { id: "g_system", name: "系统", color: "#F56C6C", icon: "🔧", createdAt: now() },
        { id: "g_star", name: "收藏", color: "#FFD700", icon: "⭐", createdAt: now() },
      ];
    } catch (_) {
      return [];
    }
  }
  function saveGroups(groups) {
    try { localStorage.setItem(GROUP_KEY, JSON.stringify(groups)); }
    catch (_) {}
  }
  function now() { return new Date().toISOString().slice(0, 10); }

  // ── 去重 Key ──
  function makeKey(ref) {
    const s = JSON.stringify(ref || {});
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return "el_" + Math.abs(h).toString(36);
  }

  // ── 自动入库 ──
  /** 自动生成中文名称：基于标签/文本/属性推断 */
  function autoChineseName(ref) {
    if (!ref) return "未命名元素";
    // 已有显式中文名则用
    if (ref.name && /[一-鿿]/.test(ref.name)) return ref.name;
    
    // 标签映射
    var tagMap = {
      "button": "按钮", "input": "输入框", "a": "链接", "select": "下拉框",
      "textarea": "文本域", "img": "图片", "div": "区块", "span": "文本",
      "p": "段落", "h1": "标题", "h2": "标题", "h3": "标题", "h4": "标题",
      "li": "列表项", "td": "单元格", "th": "表头", "form": "表单",
      "label": "标签", "option": "选项", "tr": "表格行", "table": "表格",
      "iframe": "内嵌页", "video": "视频", "audio": "音频", "svg": "图标",
    };
    var tag = (ref.tag || ref.tagName || "").toLowerCase();
    var tagCn = tagMap[tag] || "元素";
    
    // 文本内容（截取前8字）
    var text = (ref.text || ref.value || ref.placeholder || "").trim();
    if (text.length > 8) text = text.substring(0, 8) + "…";
    
    // ID / class / name 属性
    var idAttr = ref.id || "";
    var nameAttr = ref.attrs && ref.attrs.name || "";
    var ariaLabel = ref.attrs && ref.attrs["aria-label"] || "";
    var title = ref.attrs && ref.attrs.title || "";
    
    // 优先取有意义的文本
    var label = text || ariaLabel || title || nameAttr;
    
    if (label) {
      return tagCn + ": " + label;
    }
    if (idAttr) {
      // 把 id 转成可读形式：login-btn → 登录按钮
      var idClean = idAttr.replace(/[-_]/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      return tagCn + ": " + idClean;
    }
    if (ref.css) {
      var cssShort = ref.css.length > 20 ? ref.css.substring(0, 20) + "…" : ref.css;
      return tagCn + ": " + cssShort;
    }
    return tagCn + ": 未命名";
  }

  function autoAdd(ref, meta) {
    if (!ref) return null;
    const items = load();
    const key = makeKey(ref);
    const existing = items.find((x) => x.key === key);
    if (existing) {
      existing.useCount = (existing.useCount || 0) + 1;
      existing.lastUsed = now();
      save(items);
      return existing;
    }
    const entry = {
      key,
      name: (meta && meta.name) || autoChineseName(ref),
      ref,
      source: (meta && meta.source) || "pick",
      flowName: (meta && meta.flowName) || "",
      url: (meta && meta.url) || "",
      groupId: (meta && meta.groupId) || "",
      pinned: false,
      notes: "",
      useCount: 1,
      lastUsed: now(),
      createdAt: now(),
    };
    items.unshift(entry);
    if (items.length > 500) items.length = 500;
    save(items);
    return entry;
  }

  function add(ref, name, meta) {
    return autoAdd(ref, Object.assign({}, meta, { name: name, source: "manual" }));
  }

  // ── 更新/删除 ──
  function update(key, patch) {
    const items = load();
    const idx = items.findIndex((x) => x.key === key);
    if (idx < 0) return null;
    Object.assign(items[idx], patch);
    save(items);
    return items[idx];
  }
  function remove(key) {
    const items = load();
    const idx = items.findIndex((x) => x.key === key);
    if (idx < 0) return false;
    items.splice(idx, 1);
    save(items);
    return true;
  }
  function removeBatch(keys) {
    const items = load();
    const set = new Set(keys);
    const kept = items.filter((x) => !set.has(x.key));
    save(kept);
    return items.length - kept.length;
  }
  function get(key) {
    return load().find((x) => x.key === key) || null;
  }

  // ── 置顶 ──
  function togglePin(key) {
    const items = load();
    const idx = items.findIndex((x) => x.key === key);
    if (idx < 0) return null;
    items[idx].pinned = !items[idx].pinned;
    save(items);
    return items[idx];
  }

  // ── 搜索 ──
  function search(query, filter) {
    const items = load();
    const q = String(query || "").trim().toLowerCase();
    let result = items;
    if (filter === "recent") {
      result = result.slice(0, 20);
    } else if (filter === "pinned") {
      result = result.filter((x) => x.pinned);
    } else if (filter === "common") {
      result = result.filter((x) => (x.useCount || 0) >= 3);
    } else if (filter && filter !== "all" && filter !== "") {
      // groupId filter
      if (filter.startsWith("g_")) {
        result = result.filter((x) => x.groupId === filter);
      } else {
        result = result.filter((x) => (x.url || "").includes(filter));
      }
    }
    if (q) {
      result = result.filter((x) =>
        (x.name || "").toLowerCase().includes(q) ||
        (x.notes || "").toLowerCase().includes(q) ||
        (x.url || "").toLowerCase().includes(q) ||
        JSON.stringify(x.ref || {}).toLowerCase().includes(q)
      );
    }
    return result;
  }

  function getDomains() {
    const items = load();
    const domains = new Set();
    for (const x of items) {
      try { domains.add(new URL(x.url || "").hostname); } catch (_) {}
    }
    return [...domains];
  }

  // ── 排序（置顶优先）──
  function sort(mode) {
    const items = load();
    if (mode === "name") items.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    else if (mode === "count") items.sort((a, b) => (b.useCount || 0) - (a.useCount || 0));
    else items.sort((a, b) => String(b.lastUsed || b.createdAt || "").localeCompare(String(a.lastUsed || a.createdAt || "")));
    // 置顶优先
    items.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    save(items);
  }

  // ── 分组 CRUD ──
  function addGroup(name, icon, color) {
    const groups = loadGroups();
    const id = "g_" + Date.now().toString(36);
    groups.push({ id, name: name || "未命名", icon: icon || "📁", color: color || "#4A90D9", createdAt: now() });
    saveGroups(groups);
    return groups[groups.length - 1];
  }
  function updateGroup(id, patch) {
    const groups = loadGroups();
    const g = groups.find((x) => x.id === id);
    if (!g) return null;
    Object.assign(g, patch);
    saveGroups(groups);
    return g;
  }
  function removeGroup(id) {
    let groups = loadGroups();
    groups = groups.filter((x) => x.id !== id);
    saveGroups(groups);
    // 该组元素归入未分组
    const items = load();
    items.forEach((x) => { if (x.groupId === id) x.groupId = ""; });
    save(items);
    return true;
  }
  function listGroups() {
    return loadGroups();
  }

  // ── 批量归组 ──
  function moveToGroup(keys, groupId) {
    const items = load();
    const set = new Set(keys);
    let moved = 0;
    items.forEach((x) => {
      if (set.has(x.key)) { x.groupId = groupId; moved++; }
    });
    save(items);
    return moved;
  }

  // ── 自动归组（按 URL 域名）──
  function autoGroupByDomain() {
    const items = load();
    const groups = loadGroups();
    let moved = 0;
    items.forEach((x) => {
      if (x.groupId) return;
      try {
        const host = new URL(x.url || "").hostname;
        let g = groups.find((gg) => gg.name === host);
        if (!g) {
          g = { id: "g_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: host, color: "#4A90D9", icon: "🌐", createdAt: now() };
          groups.push(g);
          saveGroups(groups);
        }
        x.groupId = g.id;
        moved++;
      } catch (_) {}
    });
    save(items);
    return moved;
  }

  // ── 导出 ──
  function exportLib(scope) {
    const items = load();
    const groups = loadGroups();
    let elements = items;
    if (scope && scope.groupId) elements = items.filter((x) => x.groupId === scope.groupId);
    if (scope && Array.isArray(scope.keys)) {
      const set = new Set(scope.keys);
      elements = items.filter((x) => set.has(x.key));
    }
    // 只导出相关分组
    const usedGroupIds = new Set(elements.map((x) => x.groupId).filter(Boolean));
    const exportGroups = groups.filter((g) => usedGroupIds.has(g.id));
    return {
      formatVersion: 1,
      app: "CYAgent",
      type: "element-library",
      exportedAt: new Date().toISOString(),
      groups: exportGroups,
      elements: elements,
    };
  }

  // ── 导入 ──
  // strategy: "skip" (跳过重复) | "overwrite" (覆盖同名) | "append" (全部追加)
  function importLib(data, strategy) {
    if (!data || data.type !== "element-library") return { ok: false, error: "无效的元素库文件" };
    if (data.formatVersion && data.formatVersion > 1) return { ok: false, error: "文件版本不兼容" };

    const items = load();
    const groups = loadGroups();
    const existingKeys = new Set(items.map((x) => x.key));

    // 导入分组（同名合并）
    const groupIdMap = {};
    (data.groups || []).forEach((g) => {
      const existing = groups.find((x) => x.name === g.name);
      if (existing) {
        groupIdMap[g.id] = existing.id;
      } else {
        const newId = "g_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        groups.push({ id: newId, name: g.name, icon: g.icon || "📁", color: g.color || "#4A90D9", createdAt: g.createdAt || now() });
        groupIdMap[g.id] = newId;
      }
    });
    saveGroups(groups);

    let imported = 0, skipped = 0, overwritten = 0;
    (data.elements || []).forEach((el) => {
      const key = el.key || makeKey(el.ref);
      const gid = groupIdMap[el.groupId] || el.groupId || "";

      if (existingKeys.has(key)) {
        if (strategy === "skip") { skipped++; return; }
        if (strategy === "overwrite") {
          const idx = items.findIndex((x) => x.key === key);
          if (idx >= 0) {
            items[idx] = Object.assign({}, el, { key: key, groupId: gid, useCount: (items[idx].useCount || 0) + (el.useCount || 0) });
            overwritten++;
          }
          return;
        }
        // append: 改 key 追加
        const newKey = key + "_" + Math.random().toString(36).slice(2, 5);
        items.push(Object.assign({}, el, { key: newKey, groupId: gid }));
        imported++;
        return;
      }

      items.push(Object.assign({}, el, { key: key, groupId: gid }));
      existingKeys.add(key);
      imported++;
    });

    save(items);
    return { ok: true, imported, skipped, overwritten, total: data.elements ? data.elements.length : 0 };
  }

  // ── 批量验证（模拟 — 检查选择器字段完整性）──
  function validateBatch() {
    const items = load();
    return items.map((x) => {
      const r = x.ref || {};
      const hasSelector = !!(r.css || r.xpath || r.id || r.ref);
      return {
        key: x.key,
        name: x.name,
        valid: hasSelector,
        reason: hasSelector ? "" : "缺少选择器",
      };
    });
  }

  // ── 清空/统计 ──
  function clear() {
    save([]);
  }
  function stats() {
    const items = load();
    const groups = loadGroups();
    return {
      total: items.length,
      groups: groups.length,
      domains: getDomains().length,
      pinned: items.filter((x) => x.pinned).length,
      totalUses: items.reduce((s, x) => s + (x.useCount || 0), 0),
    };
  }

  // ── 导出 API ──
  // ── 通配符匹配引擎（1.12.187）──
  function matchWildcard(pattern, value) {
    if (!pattern || pattern === "*") return true;
    if (!value) return false;
    // 将通配符转正则
    var re = String(pattern)
      .replace(/[.+^${}()|[\]\\]/g, "\\global.ElementLib = {")
      .replace(/\*/g, "[^]*")
      .replace(/\?/g, "[^]");
    try { return new RegExp("^" + re + "$").test(String(value)); }
    catch (_) { return false; }
  }

  // 从启用的特征列表生成 CSS 选择器
  function buildSelector(features) {
    if (!Array.isArray(features)) return "";
    var enabled = features.filter(function(f) { return f.enabled; });
    if (!enabled.length) return "";
    var tag = enabled.find(function(f) { return f.type === "tag"; });
    var id = enabled.find(function(f) { return f.type === "id"; });
    var classF = enabled.find(function(f) { return f.type === "class"; });
    var attrs = enabled.filter(function(f) { return f.type === "attr"; });

    var sel = "";
    if (tag && tag.value && tag.value !== "*") sel += tag.value;
    if (id && id.value && id.value.indexOf("*") < 0 && id.value.indexOf("?") < 0) sel += "#" + id.value;
    if (classF && classF.value && classF.value.indexOf("*") < 0 && classF.value.indexOf("?") < 0) sel += "." + classF.value.split(/\s+/).filter(Boolean).join(".");
    attrs.forEach(function(a) {
      if (!a.name || !a.value) return;
      if (a.value.indexOf("*") < 0 && a.value.indexOf("?") < 0) {
        sel += "[" + a.name + '="' + a.value + '"]';
      } else {
        sel += "[" + a.name + '*="' + a.value.replace(/[\*\?]/g, "").replace(/"/g, "") + '"]';
      }
    });
    return sel;
  }

  // 从 element ref 提取特征列表
  function extractFeatures(ref) {
    if (!ref || typeof ref !== "object") return [];
    var features = [];
    if (ref.tag || ref.tagName) features.push({ enabled: true, type: "tag", name: "tag-name", value: (ref.tag || ref.tagName || "").toLowerCase() });
    if (ref.id) features.push({ enabled: true, type: "id", name: "id", value: ref.id });
    if (ref.className || ref.class) features.push({ enabled: true, type: "class", name: "class", value: ref.className || ref.class });
    // data-* and other attributes
    ["name", "type", "placeholder", "href", "src", "alt", "title", "role", "aria-label"].forEach(function(attr) {
      if (ref[attr]) features.push({ enabled: false, type: "attr", name: attr, value: String(ref[attr]) });
    });
    // data-*
    if (typeof ref.dataset === "object") {
      Object.keys(ref.dataset).forEach(function(k) {
        features.push({ enabled: false, type: "attr", name: "data-" + k, value: String(ref.dataset[k]) });
      });
    }
    // Also check ref.attrs if present (from element picker)
    if (typeof ref.attrs === "object") {
      Object.keys(ref.attrs).forEach(function(k) {
        if (k === "class" || k === "id") return;
        features.push({ enabled: false, type: "attr", name: k, value: String(ref.attrs[k]) });
      });
    }
    return features;
  }

  global.ElementLib = {
    // 基础
    load, save, makeKey, autoAdd, add, update, remove, get, search, getDomains, clear, stats,
    // 别名
    autoCollect: autoAdd,
    list: () => load(),
    sort,
    // v2
    removeBatch,
    togglePin,
    addGroup, updateGroup, removeGroup, listGroups,
    moveToGroup, autoGroupByDomain,
    exportLib, importLib,
    validateBatch,
    matchWildcard, buildSelector, extractFeatures,
  };
})(window);
