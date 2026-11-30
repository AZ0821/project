/* ═══════════════════════════════════════════════════════
   字典操作引擎（1.12.162）
   - 纯 JS 对象操作，无外部依赖
   - 支持点路径嵌套 a.b.c
   ═══════════════════════════════════════════════════════ */

/** 解析输入为字典对象：JSON 文本 / 已有对象 / 空 */
function dictParse(input) {
  if (input == null) return {};
  if (typeof input === "object" && !Array.isArray(input)) return input;
  const t = String(input).trim();
  if (!t) return {};
  if (t.startsWith("{")) {
    try { return JSON.parse(t); } catch (_) { return {}; }
  }
  return {};
}

/** 字典→JSON 文本 */
function dictSerialize(dict, pretty) {
  return JSON.stringify(dict, null, pretty === true || pretty === "true" ? 2 : 0);
}

/** 点路径取值：dictGet({a:{b:{c:1}}}, "a.b.c") → 1 */
function dictGet(dict, path, defaultVal) {
  if (!dict || typeof dict !== "object") return defaultVal;
  const parts = String(path || "").split(".").filter(Boolean);
  if (!parts.length) return defaultVal;
  let cur = dict;
  for (const p of parts) {
    if (cur == null || typeof cur !== "object") return defaultVal;
    cur = cur[p];
  }
  return cur !== undefined ? cur : defaultVal;
}

/** 点路径设值（自动创建中间层）：dictSet({}, "a.b.c", 1) → {a:{b:{c:1}}} */
function dictSet(dict, path, value) {
  if (!dict || typeof dict !== "object") return {};
  const parts = String(path || "").split(".").filter(Boolean);
  if (!parts.length) return dict;
  let cur = dict;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] == null || typeof cur[p] !== "object") cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
  return dict;
}

/** 点路径删键 */
function dictDelete(dict, path) {
  if (!dict || typeof dict !== "object") return {};
  const parts = String(path || "").split(".").filter(Boolean);
  if (!parts.length) return dict;
  let cur = dict;
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur == null || typeof cur !== "object") return dict;
    cur = cur[parts[i]];
  }
  if (cur && typeof cur === "object") delete cur[parts[parts.length - 1]];
  return dict;
}

/** 判断键存在（点路径） */
function dictHas(dict, path) {
  if (!dict || typeof dict !== "object") return false;
  const parts = String(path || "").split(".").filter(Boolean);
  if (!parts.length) return false;
  let cur = dict;
  for (const p of parts) {
    if (cur == null || typeof cur !== "object" || !(p in cur)) return false;
    cur = cur[p];
  }
  return true;
}

/** 键数量 */
function dictSize(dict) {
  return dict && typeof dict === "object" ? Object.keys(dict).length : 0;
}

/** 所有键 */
function dictKeys(dict) {
  return dict && typeof dict === "object" ? Object.keys(dict) : [];
}

/** 所有值 */
function dictValues(dict) {
  return dict && typeof dict === "object" ? Object.values(dict) : [];
}

/** 键值对数组 */
function dictItems(dict) {
  return dict && typeof dict === "object"
    ? Object.entries(dict).map(([key, value]) => ({ key, value }))
    : [];
}

/** 合并多个字典（后者覆盖前者） */
function dictMerge(dicts) {
  const result = {};
  for (const d of dicts) {
    if (d && typeof d === "object" && !Array.isArray(d)) {
      Object.assign(result, d);
    }
  }
  return result;
}

/** 批量更新（JSON 对象） */
function dictUpdate(dict, pairs) {
  const p = dictParse(pairs);
  Object.assign(dict, p);
  return dict;
}

/** 列表转字典（keyField/valueField 指定字段名，或索引作键） */
function dictFromList(list, keyField, valueField) {
  const arr = Array.isArray(list) ? list : [];
  const result = {};
  for (const item of arr) {
    if (item == null) continue;
    if (typeof item === "object" && !Array.isArray(item)) {
      const k = keyField ? item[keyField] : item.key ?? item.id ?? item.name;
      const v = valueField ? item[valueField] : item.value ?? item.val;
      if (k != null) result[String(k)] = v;
    } else {
      result[String(item)] = item;
    }
  }
  return result;
}

/** 字典转列表（[{key,value}] 或纯值数组） */
function dictToList(dict, asPairs) {
  const items = dictItems(dict);
  return asPairs === true || asPairs === "true" ? items : items.map((x) => x.value);
}

/** 过滤字典（mode: key/value/both；condition: 文本包含/正则） */
function dictFilter(dict, mode, condition, isRegex) {
  const src = dict && typeof dict === "object" ? dict : {};
  const result = {};
  const cond = String(condition || "");
  if (!cond) return src;
  let re = null;
  if (isRegex === true || isRegex === "true") {
    try { re = new RegExp(cond); } catch (_) { return src; }
  }
  for (const [k, v] of Object.entries(src)) {
    const keyStr = String(k);
    const valStr = String(v);
    let hit = false;
    const m = String(mode || "both").toLowerCase();
    if (m === "key" || m === "both") {
      hit = re ? re.test(keyStr) : keyStr.includes(cond);
    }
    if (!hit && (m === "value" || m === "both")) {
      hit = re ? re.test(valStr) : valStr.includes(cond);
    }
    if (hit) result[k] = v;
  }
  return result;
}

/** 字典排序（sortBy: key/value；sortDir: asc/desc） */
function dictSort(dict, sortBy, sortDir) {
  const src = dict && typeof dict === "object" ? dict : {};
  const entries = Object.entries(src);
  const by = String(sortBy || "key").toLowerCase();
  const dir = String(sortDir || "asc").toLowerCase() === "desc" ? -1 : 1;
  entries.sort((a, b) => {
    const va = by === "value" ? a[1] : a[0];
    const vb = by === "value" ? b[1] : b[0];
    const sa = String(va);
    const sb = String(vb);
    return sa < sb ? -dir : sa > sb ? dir : 0;
  });
  return Object.fromEntries(entries);
}

module.exports = {
  dictParse, dictSerialize,
  dictGet, dictSet, dictDelete, dictHas,
  dictSize, dictKeys, dictValues, dictItems,
  dictMerge, dictUpdate,
  dictFromList, dictToList,
  dictFilter, dictSort,
};
