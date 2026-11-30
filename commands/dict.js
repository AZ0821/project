/* ═══ dict.* 命令模块（数据域）═══ */
"use strict";

function _varsGet(vars, key) {
  if (vars instanceof Map) return vars.get(key);
  return vars ? _varsGet(vars, key) : undefined;
}
function _varsSet(vars, key, value) {
  if (vars instanceof Map) vars.set(key, value);
  else if (vars) _varsSet(vars, key, value);
}
function _varsHas(vars, key) {
  if (vars instanceof Map) return vars.has(key);
  return vars && _varsHas(vars, key);
}

module.exports = {
  "dict.create": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const init = V("init", "");
      const dict = DictEngine.dictParse(init);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `创建字典（${DictEngine.dictSize(dict)} 个键）`, vars: { [varName]: dict } };
  },

  "dict.get": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const key = String(V("key", "") || "").trim();
      if (!key) return { ok: false, error: "key 为空：请指定键名" };
      const dv = V("default", "");
      const val = DictEngine.dictGet(dict, key, dv);
      const varName = String(V("var", "value") || "value");
      return { ok: true, detail: `${key} = ${JSON.stringify(val)}`, vars: { [varName]: val } };
  },

  "dict.set": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const key = String(V("key", "") || "").trim();
      if (!key) return { ok: false, error: "key 为空：请指定键名" };
      const val = V("value", "");
      DictEngine.dictSet(dict, key, val);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `设置 ${key} = ${JSON.stringify(val)}`, vars: { [varName]: dict } };
  },

  "dict.delete": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const key = String(V("key", "") || "").trim();
      if (!key) return { ok: false, error: "key 为空：请指定键名" };
      DictEngine.dictDelete(dict, key);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `已删除 ${key}`, vars: { [varName]: dict } };
  },

  "dict.has": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const key = String(V("key", "") || "").trim();
      if (!key) return { ok: false, error: "key 为空：请指定键名" };
      const exists = DictEngine.dictHas(dict, key);
      const varName = String(V("var", "exists") || "exists");
      return { ok: true, detail: `${key} ${exists ? "存在" : "不存在"}`, vars: { [varName]: exists } };
  },

  "dict.size": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const n = DictEngine.dictSize(dict);
      const varName = String(V("var", "size") || "size");
      return { ok: true, detail: `字典大小: ${n}`, vars: { [varName]: n } };
  },

  "dict.keys": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const keys = DictEngine.dictKeys(dict);
      const varName = String(V("var", "keys") || "keys");
      return { ok: true, detail: `${keys.length} 个键`, vars: { [varName]: keys } };
  },

  "dict.values": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const vals = DictEngine.dictValues(dict);
      const varName = String(V("var", "values") || "values");
      return { ok: true, detail: `${vals.length} 个值`, vars: { [varName]: vals } };
  },

  "dict.items": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const items = DictEngine.dictItems(dict);
      const varName = String(V("var", "items") || "items");
      return { ok: true, detail: `${items.length} 个键值对`, vars: { [varName]: items } };
  },

  "dict.merge": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const namesStr = String(V("dicts", "") || "").trim();
      const names = namesStr.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      if (!names.length) return { ok: false, error: "dicts 为空：请指定要合并的字典变量名" };
      const dicts = names.map((n) => DictEngine.dictParse(vars ? _varsGet(vars, n) : null));
      const merged = DictEngine.dictMerge(dicts);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `合并 ${names.length} 个字典（${DictEngine.dictSize(merged)} 个键）`, vars: { [varName]: merged } };
  },

  "dict.update": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const pairs = V("pairs", "");
      if (!pairs) return { ok: false, error: "pairs 为空：请指定要更新的键值（JSON 对象）" };
      DictEngine.dictUpdate(dict, pairs);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `批量更新（${DictEngine.dictSize(dict)} 个键）`, vars: { [varName]: dict } };
  },

  "dict.toJson": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const pretty = V("pretty", false) === true || V("pretty") === "true";
      const json = DictEngine.dictSerialize(dict, pretty);
      const varName = String(V("var", "json") || "json");
      return { ok: true, detail: `序列化 ${json.length} 字符`, vars: { [varName]: json } };
  },

  "dict.fromList": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const listRaw = vars ? _varsGet(vars, String(V("list", "list") || "list")) : null;
      const list = Array.isArray(listRaw) ? listRaw : DictEngine.dictParse(listRaw);
      const keyField = String(V("keyField", "") || "");
      const valueField = String(V("valueField", "") || "");
      const dict = DictEngine.dictFromList(Array.isArray(list) ? list : [], keyField, valueField);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `列表转字典（${DictEngine.dictSize(dict)} 个键）`, vars: { [varName]: dict } };
  },

  "dict.toList": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const asPairs = V("asPairs", true) === true || V("asPairs") === "true";
      const list = DictEngine.dictToList(dict, asPairs);
      const varName = String(V("var", "list") || "list");
      return { ok: true, detail: `字典转列表（${list.length} 项）`, vars: { [varName]: list } };
  },

  "dict.filter": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const mode = String(V("mode", "both") || "both");
      const condition = String(V("condition", "") || "").trim();
      if (!condition) return { ok: false, error: "condition 为空：请指定过滤条件" };
      const isRegex = V("isRegex", false) === true || V("isRegex") === "true";
      const result = DictEngine.dictFilter(dict, mode, condition, isRegex);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `过滤后 ${DictEngine.dictSize(result)} 个键`, vars: { [varName]: result } };
  },

  "dict.sort": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const sortBy = String(V("sortBy", "key") || "key");
      const sortDir = String(V("sortDir", "asc") || "asc");
      const result = DictEngine.dictSort(dict, sortBy, sortDir);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `按 ${sortBy} ${sortDir === "desc" ? "降序" : "升序"}排列`, vars: { [varName]: result } };
  },

  "dict.getNested": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const path = String(V("path", "") || "").trim();
      if (!path) return { ok: false, error: "path 为空：请指定点路径（如 a.b.c）" };
      const dv = V("default", "");
      const val = DictEngine.dictGet(dict, path, dv);
      const varName = String(V("var", "value") || "value");
      return { ok: true, detail: `${path} = ${JSON.stringify(val)}`, vars: { [varName]: val } };
  },

  "dict.setNested": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dict = DictEngine.dictParse(vars ? _varsGet(vars, String(V("dict", "dict") || "dict")) : null);
      const path = String(V("path", "") || "").trim();
      if (!path) return { ok: false, error: "path 为空：请指定点路径（如 a.b.c）" };
      const val = V("value", "");
      DictEngine.dictSet(dict, path, val);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `设置 ${path} = ${JSON.stringify(val)}`, vars: { [varName]: dict } };
  },

};
