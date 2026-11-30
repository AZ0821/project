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
const fs = require("fs");
const path = require("path");
const DictEngine = require("../dict-engine.js").DictEngine || require("../dict-engine.js");

module.exports = {
  "ini.read": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniRead(V("path", ""), V("section", ""), V("key", ""));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `=${JSON.stringify(r.value).slice(0, 60)}`, vars: { [String(V("var","iniValue"))]: r.value } };
  },

  "ini.write": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniWrite(V("path", ""), V("section", ""), V("key", ""), V("value", ""));
      return r.ok ? { ok: true, detail: `[${r.section}] ${r.key}=${r.value}` } : { ok: false, error: r.error };
  },

  "ini.delete": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniDelete(V("path", ""), V("section", ""), V("key", ""));
      return r.ok ? { ok: true, detail: `已删除 ${r.section}.${r.key || "(整节)"}` } : { ok: false, error: r.error };
  },

  "ini.list": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniList(V("path", ""));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.sections.length} 个节`, vars: { [String(V("var","iniData"))]: r.data, [String(V("var","iniData")) + "_sections"]: r.sections } };
  },

  "ini.readSection": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniReadSection(V("path", ""), V("section", ""));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `[${r.section}] ${Object.keys(r.value).length} 键`, vars: { [String(V("var","iniSection"))]: r.value } };
  },

  "ini.merge": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniMerge(V("src", ""), V("dst", ""), V("override", true));
      return r.ok ? { ok: true, detail: `合并 ${r.merged} 节` } : { ok: false, error: r.error };
    },

  "csv.read": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvRead(V("path", ""), V("delimiter", ","), V("hasHeader", true));
      if (!r.ok) return { ok: false, error: r.error };
      const varName = String(V("var", "csvData") || "csvData");
      return { ok: true, detail: `${r.rows.length} 行 × ${(r.headers[0] ? r.headers.length : (r.rows[0]||[]).length)} 列`, vars: { [varName]: r.rows, [varName + "_headers"]: r.headers } };
  },

  "csv.write": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const data = V("data", "[]");
      const arr = typeof data === "string" ? JSON.parse(data) : data;
      const r = FileEngine.csvWrite(V("path", ""), arr, V("delimiter", ","));
      return r.ok ? { ok: true, detail: `写入 ${r.rows} 行` } : { ok: false, error: r.error };
  },

  "csv.append": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const row = V("row", "");
      const r = FileEngine.csvAppend(V("path", ""), typeof row === "string" ? JSON.parse(row) : row, V("delimiter", ","));
      return r.ok ? { ok: true, detail: `已追加到 ${r.path}` } : { ok: false, error: r.error };
  },

  "csv.header": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvHeader(V("path", ""), V("delimiter", ","));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.headers.length} 列`, vars: { [String(V("var","csvHeaders"))]: r.headers } };
    },

  "csv.filterRows": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvFilterRows(V("path", ""), V("conditions", ""), V("delimiter", ","));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `筛选出 ${r.count} 行`, vars: { [String(V("var","csvFiltered"))]: r.rows, [String(V("var","csvFiltered")) + "_headers"]: r.headers, [String(V("var","csvFiltered")) + "_count"]: r.count } };
  },

  "csv.sort": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvSort(V("path", ""), V("column", "0"), V("order", "asc"), V("delimiter", ","));
      return r.ok ? { ok: true, detail: `排序完成 ${r.count} 行` } : { ok: false, error: r.error };
  },

  "csv.toExcel": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvToExcel(V("path", ""), V("output", ""), V("delimiter", ","));
      return r.ok ? { ok: true, detail: `转换 ${r.rows} 行 → ${r.path}` } : { ok: false, error: r.error };
  },

  "csv.fromExcel": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvFromExcel(V("path", ""), V("output", ""), V("sheet", "Sheet1"), V("delimiter", ","));
      return r.ok ? { ok: true, detail: `导出 ${r.rows} 行 → ${r.path}` } : { ok: false, error: r.error };
  },

  "data.assign": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(ins.var || ins.name || "");
      const val = V("value", "");
      if (!varName) return { ok: false, error: "变量名为空" };
      return { ok: true, detail: `${varName} = ${String(val).slice(0, 60)}`, vars: { [varName]: val } };
    },

  "data.json": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const op = String(V("op", "parse")).toLowerCase();
      const srcRaw = V("source", "");
      const pth = String(V("path", "") || "").trim();
      const varName = String(V("var", "data") || "data");
      if (op === "stringify") {
        const out = JSON.stringify(srcRaw ?? null);
        return { ok: true, detail: `stringify ${out.length} 字`, vars: { [varName]: out } };
      }
      let obj = srcRaw;
      if (typeof obj === "string") {
        try {
          obj = JSON.parse(obj);
        } catch (e) {
          return { ok: false, error: "JSON 解析失败: " + (e && e.message) };
        }
      }
      let val = obj;
      if (pth) {
        for (const k of pth.split(".")) {
          if (val == null) break;
          const m = k.match(/^(\w+)\[(\d+)\]$/);
          val = m ? (val[m[1]] || [])[parseInt(m[2], 10)] : val[k];
        }
      }
      return { ok: true, detail: `parse${pth ? " ." + pth : ""} → ${JSON.stringify(val).slice(0, 40)}`, vars: { [varName]: val } };
  },

  "data.regex": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const src = String(V("source", "") ?? "");
      const pat = String(V("pattern", "") || "");
      const op = String(V("op", "match")).toLowerCase();
      const varName = String(V("var", "match") || "match");
      if (!pat) return { ok: false, error: "正则表达式为空" };
      let re;
      try {
        const m = pat.match(/^\/(.*)\/([gimsuy]*)$/);
        re = m ? new RegExp(m[1], m[2] || "g") : new RegExp(pat, "g");
      } catch (e) {
        return { ok: false, error: "正则无效: " + (e && e.message) };
      }
      if (op === "test" || op === "match") {
        const all = [...src.matchAll(re)];
        const val = op === "test" ? all.length > 0 : all.length ? all.map((x) => (x[1] != null ? x[1] : x[0])) : [];
        return {
          ok: true,
          detail: `命中 ${all.length} 处`,
          vars: { [varName]: val, [varName + "_count"]: all.length },
        };
      }
      if (op === "replace") {
        const to = String(V("replace", "") ?? "");
        const out = src.replace(re, to);
        return { ok: true, detail: `替换 → ${out.slice(0, 40)}`, vars: { [varName]: out } };
      }
      return { ok: false, error: "未知操作: " + op };
    },

  "data.number": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const op = String(V("op", "round")).toLowerCase();
      const n = Number(V("value", 0)) || 0;
      const digits = Number(V("digits", 2)) || 0;
      const varName = String(V("var", "num") || "num");
      if (op === "round") return { ok: true, detail: n.toFixed(digits), vars: { [varName]: Number(n.toFixed(digits)) } };
      if (op === "ceil") return { ok: true, detail: String(Math.ceil(n)), vars: { [varName]: Math.ceil(n) } };
      if (op === "floor") return { ok: true, detail: String(Math.floor(n)), vars: { [varName]: Math.floor(n) } };
      if (op === "abs") return { ok: true, detail: String(Math.abs(n)), vars: { [varName]: Math.abs(n) } };
      if (op === "format") {
        const s = n.toLocaleString("zh-CN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
        return { ok: true, detail: s, vars: { [varName]: s } };
      }
      if (op === "random") {
        const min = Number(V("min", 0)) || 0;
        const max = Number(V("max", 100)) || 100;
        const v = Math.floor(Math.random() * (max - min + 1)) + min;
        return { ok: true, detail: String(v), vars: { [varName]: v } };
      }
      return { ok: false, error: "未知操作: " + op };
  },

  "var.set": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("name", "")).trim();
      const value = V("value", "");
      const scope = V("scope", "\u5757\u5185");
      const isGlobal = scope === "\u5168\u5C40" || scope === "global";
      if (!name) return { ok: false, error: "\u8BF7\u6307\u5B9A\u53D8\u91CF\u540D" };
      _varsGet(vars, name) = value;
      return { ok: true, detail: isGlobal ? "\u5DF2\u8BBE\u7F6E\u5168\u5C40\u53D8\u91CF " + name : "\u5DF2\u8BBE\u7F6E\u5757\u5185\u53D8\u91CF " + name };
  },

  "conv.csv": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const opC = String(V("op", "CSV转数组") || "CSV转数组");
      const srcC = V("source", "");
      const delim = { 逗号: ",", 制表符: "\t", 分号: ";", 竖线: "|" }[String(V("delimiter", "逗号") || "逗号")] || ",";
      const hasHeader = V("header", true) === true || V("header", true) === "true";
      const varName = String(V("var", "rows") || "rows");
      const parseCsv = (text) => {
        const rows = [];
        let cur = [], val = "", inQ = false;
        const s = String(text);
        for (let i = 0; i < s.length; i++) {
          const ch = s[i];
          if (inQ) {
            if (ch === '"') { if (s[i + 1] === '"') { val += '"'; i++; } else inQ = false; }
            else val += ch;
          } else if (ch === '"') inQ = true;
          else if (ch === delim) { cur.push(val); val = ""; }
          else if (ch === "\n" || ch === "\r") {
            if (ch === "\r" && s[i + 1] === "\n") i++;
            cur.push(val); val = "";
            rows.push(cur); cur = [];
          } else val += ch;
        }
        if (val !== "" || cur.length) { cur.push(val); rows.push(cur); }
        return rows.filter((r) => r.length > 1 || (r[0] || "").trim() !== "");
      };
      const toCsv = (arr, header) => {
        const esc = (v) => {
          const s2 = v == null ? "" : String(v);
          return /["\n\r,，]/.test(s2) || s2.includes(delim) ? '"' + s2.replace(/"/g, '""') + '"' : s2;
        };
        return arr.map((r) => (Array.isArray(r) ? r : Object.values(r)).map(esc).join(delim)).join("\r\n");
      };
      if (opC === "CSV转数组") {
        const textC = Array.isArray(srcC) ? srcC.map((r) => (Array.isArray(r) ? r : Object.values(r)).join(delim)).join("\r\n") : String(srcC ?? "");
        const rows = parseCsv(textC);
        let out = rows;
        if (hasHeader && rows.length) {
          const head = rows[0];
          out = rows.slice(1).map((r) => {
            const o = {};
            head.forEach((h, i) => { o[h || "col" + i] = r[i] != null ? r[i] : ""; });
            return o;
          });
        }
        return { ok: true, detail: `${out.length} 行`, vars: { [varName]: out, [varName + "_count"]: out.length } };
      }
      // 数组转CSV
      let arr = srcC;
      if (!Array.isArray(arr)) {
        try { arr = JSON.parse(String(srcC ?? "")); } catch (_) { return { ok: false, error: "来源不是数组（请传数组变量或 JSON 数组文本）" }; }
      }
      if (!Array.isArray(arr)) return { ok: false, error: "来源不是数组" };
      const csv = toCsv(arr, hasHeader);
      return { ok: true, detail: `${arr.length} 行 CSV`, vars: { [varName]: csv } };
  },

  "conv.jsonCsv": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const opC = String(V("op", "JSON转CSV") || "JSON转CSV");
      const srcC = V("source", "");
      const delim = { 逗号: ",", 制表符: "\t", 分号: ";", 竖线: "|" }[String(V("delimiter", "逗号") || "逗号")] || ",";
      const varName = String(V("var", "data") || "data");
      const parseCsv2 = (text) => {
        const rows = [];
        let cur = [], val = "", inQ = false;
        const s = String(text);
        for (let i = 0; i < s.length; i++) {
          const ch = s[i];
          if (inQ) {
            if (ch === '"') { if (s[i + 1] === '"') { val += '"'; i++; } else inQ = false; }
            else val += ch;
          } else if (ch === '"') inQ = true;
          else if (ch === delim) { cur.push(val); val = ""; }
          else if (ch === "\n" || ch === "\r") {
            if (ch === "\r" && s[i + 1] === "\n") i++;
            cur.push(val); val = "";
            rows.push(cur); cur = [];
          } else val += ch;
        }
        if (val !== "" || cur.length) { cur.push(val); rows.push(cur); }
        return rows.filter((r) => r.length > 1 || (r[0] || "").trim() !== "");
      };
      if (opC === "JSON转CSV") {
        let arr = srcC;
        if (!Array.isArray(arr)) {
          try { arr = JSON.parse(String(srcC ?? "")); } catch (_) { return { ok: false, error: "来源不是 JSON 数组" }; }
        }
        if (!Array.isArray(arr)) return { ok: false, error: "来源不是 JSON 数组" };
        const keys = [...new Set(arr.flatMap((o) => (o && typeof o === "object" ? Object.keys(o) : [])))];
        const esc = (v) => {
          const s2 = v == null ? "" : String(v);
          return /["\n\r]/.test(s2) || s2.includes(delim) ? '"' + s2.replace(/"/g, '""') + '"' : s2;
        };
        const lines = [keys.map(esc).join(delim)];
        for (const o of arr) lines.push(keys.map((k) => esc(o && typeof o === "object" ? o[k] : o)).join(delim));
        return { ok: true, detail: `${arr.length} 行 CSV`, vars: { [varName]: lines.join("\r\n") } };
      }
      // CSV转JSON
      const rows = parseCsv2(String(srcC ?? ""));
      if (!rows.length) return { ok: true, detail: "0 条", vars: { [varName]: [], [varName + "_count"]: 0 } };
      const head = rows[0];
      const out = rows.slice(1).map((r) => {
        const o = {};
        head.forEach((h, i) => { o[h || "col" + i] = r[i] != null ? r[i] : ""; });
        return o;
      });
      return { ok: true, detail: `${out.length} 条`, vars: { [varName]: out, [varName + "_count"]: out.length } };
  },

  "conv.xml": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const opC = String(V("op", "XML转JSON") || "XML转JSON");
      const srcC = String(V("source", "") ?? "");
      const varName = String(V("var", "data") || "data");
      // 轻量 XML→树（元素/属性/文本；无 DTD/命名空间处理）
      const xmlToTree = (xml) => {
        const s = xml.replace(/<\?[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "").trim();
        let i = 0;
        const parseNode = () => {
          while (i < s.length && /\s/.test(s[i])) i++;
          if (s[i] !== "<") return null;
          i++;
          let name = "";
          while (i < s.length && /[\w:.-]/.test(s[i])) name += s[i++];
          const node = { tag: name, attrs: {}, children: [], text: "" };
          while (i < s.length && s[i] !== ">") {
            while (i < s.length && /\s/.test(s[i])) i++;
            if (s[i] === "/" && s[i + 1] === ">") { i += 2; return node; }
            let an = "";
            while (i < s.length && /[\w:.-]/.test(s[i])) an += s[i++];
            while (i < s.length && /\s/.test(s[i])) i++;
            if (s[i] === "=") {
              i++;
              const q = s[i];
              if (q === '"' || q === "'") {
                i++;
                let av = "";
                while (i < s.length && s[i] !== q) av += s[i++];
                i++;
                node.attrs[an] = av;
              }
            }
          }
          i++; // '>'
          for (;;) {
            while (i < s.length && /\s/.test(s[i])) i++;
            if (i >= s.length) break;
            if (s[i] === "<" && s[i + 1] === "/") {
              i += 2;
              while (i < s.length && s[i] !== ">") i++;
              i++;
              break;
            }
            if (s[i] === "<") {
              const ch = parseNode();
              if (ch) node.children.push(ch);
            } else {
              let tx = "";
              while (i < s.length && s[i] !== "<") tx += s[i++];
              node.text += tx.trim();
            }
          }
          return node;
        };
        const root = parseNode();
        const toObj = (n) => {
          const o = {};
          for (const [k, v] of Object.entries(n.attrs)) o["@" + k] = v;
          if (!n.children.length) {
            if (n.text) o["#text"] = n.text;
            return Object.keys(o).length ? o : n.text || "";
          }
          for (const c of n.children) {
            const v = toObj(c);
            if (o[c.tag] === undefined) o[c.tag] = v;
            else if (Array.isArray(o[c.tag])) o[c.tag].push(v);
            else o[c.tag] = [o[c.tag], v];
          }
          if (n.text) o["#text"] = n.text;
          return o;
        };
        return root ? { [root.tag]: toObj(root) } : {};
      };
      const toXml = (obj, indent = "") => {
        let out = "";
        for (const [k, v] of Object.entries(obj)) {
          if (k.startsWith("@")) continue;
          if (Array.isArray(v)) { for (const it of v) out += toXml({ [k]: it }, indent); continue; }
          if (v && typeof v === "object") {
            const attrs = Object.entries(v).filter(([ak]) => ak.startsWith("@")).map(([ak, av]) => ` ${ak.slice(1)}="${String(av).replace(/"/g, "&quot;")}"`).join("");
            const inner = toXml(v, indent + "  ");
            const txt = v["#text"] != null ? String(v["#text"]) : "";
            out += `${indent}<${k}${attrs}>${inner ? "\n" + inner + "\n" + indent : ""}${inner ? "" : txt}</${k}>\n`;
          } else {
            out += `${indent}<${k}>${String(v == null ? "" : v)}</${k}>\n`;
          }
        }
        return out;
      };
      const pickPath = (obj, pth) => {
        let cur = obj;
        for (const seg of String(pth).split(".").filter(Boolean)) {
          const m = seg.match(/^(\w+)\[(\d+)\]$/);
          const key = m ? m[1] : seg;
          if (cur == null || typeof cur !== "object") return undefined;
          cur = cur[key];
          if (m) cur = Array.isArray(cur) ? cur[Number(m[2])] : undefined;
        }
        return cur;
      };
      if (opC === "XML转JSON") {
        const obj = xmlToTree(srcC);
        return { ok: true, detail: "XML→JSON", vars: { [varName]: obj, [varName + "_json"]: JSON.stringify(obj) } };
      }
      if (opC === "JSON转XML") {
        let obj = srcC;
        if (typeof obj !== "object" || obj == null) {
          try { obj = JSON.parse(srcC); } catch (_) { return { ok: false, error: "来源不是 JSON 对象" }; }
        }
        const xml = toXml(obj, "").trim();
        return { ok: true, detail: "JSON→XML", vars: { [varName]: xml } };
      }
      // XML取值
      const obj2 = xmlToTree(srcC);
      const val = pickPath(obj2, String(V("path", "") || ""));
      return { ok: true, detail: `取值 ${String(V("path", ""))}`, vars: { [varName]: val == null ? "" : val } };
    },

  "enc.hash": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const crypto = require("crypto");
      const alg = String(V("algorithm", "MD5") || "MD5").toLowerCase().replace("sha-", "sha");
      const srcH = String(V("source", "") ?? "");
      if (!srcH) return { ok: false, error: "source 为空：请填写要摘要的内容" };
      const h = crypto.createHash(alg).update(srcH, "utf8").digest("hex");
      return { ok: true, detail: h, vars: { [String(V("var", "hash") || "hash")]: h } };
  },

  "enc.encode": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const opE = String(V("op", "Base64编码") || "Base64编码");
      const srcE = String(V("source", "") ?? "");
      if (!srcE) return { ok: false, error: "source 为空：请填写内容" };
      const varName = String(V("var", "result") || "result");
      let out;
      if (opE === "Base64编码") out = Buffer.from(srcE, "utf8").toString("base64");
      else if (opE === "Base64解码") {
        try { out = Buffer.from(srcE, "base64").toString("utf8"); } catch (e) { return { ok: false, error: "Base64 解码失败" }; }
      } else if (opE === "URL编码") out = encodeURIComponent(srcE);
      else if (opE === "URL解码") {
        try { out = decodeURIComponent(srcE); } catch (e) { return { ok: false, error: "URL 解码失败" }; }
      } else if (opE === "HTML转义") out = srcE.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      else if (opE === "HTML反转义") out = srcE.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;?/g, "'").replace(/&amp;/g, "&");
      else return { ok: false, error: "未知操作: " + opE };
      return { ok: true, detail: `${opE} · ${String(out).length} 字符`, vars: { [varName]: out } };
  },

};
