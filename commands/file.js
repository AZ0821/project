"use strict";
const fs = require("fs");
const path = require("path");
const FileEngine = require("../file-engine.js").FileEngine || require("../file-engine.js");

module.exports = {
  "file.readText": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const p = String(V("path", ""));
      const content = await fs.promises.readFile(p, "utf8");
      return { ok: true, detail: `读取 ${p}（${content.length} 字符）`, vars: { [V("var", "content")]: content } };
  },

  "file.writeText": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      let p = String(V("path", ""));
      const content = String(V("content", ""));
      if (p && !path.isAbsolute(p)) {
        p = path.join(app.getPath("documents") || app.getPath("userData"), p);
      }
      await fs.promises.writeFile(p, content, "utf8");
      return { ok: true, detail: `已写入 ${p}` };
    },

  "file.exists": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("../file-engine.js");
      const r = FileEngine.exists(V("path", ""));
      return r.ok ? { ok: true, detail: `exists=${r.exists}`, vars: { [String(V("var","exists"))]: r.exists } } : { ok: false, error: r.error };
  },

  "file.mkdir": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("../file-engine.js");
      const r = FileEngine.mkdir(V("path", ""));
      return r.ok ? { ok: true, detail: `已创建目录 ${r.dir}` } : { ok: false, error: r.error };
  },

  "file.rename": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("../file-engine.js");
      const r = FileEngine.rename(V("src", ""), V("dst", ""));
      return r.ok ? { ok: true, detail: `已重命名 ${r.src} → ${r.dst}` } : { ok: false, error: r.error };
  },

  "file.copyDir": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("../file-engine.js");
      const r = FileEngine.copyDir(V("src", ""), V("dst", ""));
      return r.ok ? { ok: true, detail: `已复制目录 ${r.src} → ${r.dst}` } : { ok: false, error: r.error };
  },

  "file.size": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("../file-engine.js");
      const r = FileEngine.sizeOf(V("path", ""));
      if (!r.ok) return { ok: false, error: r.error };
      const varName = String(V("var", "fileSize") || "fileSize");
      return { ok: true, detail: `${r.totalBytes ?? r.bytes} bytes`, vars: { [varName]: r.totalBytes ?? r.bytes } };
  },

  "file.hash": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("../file-engine.js");
      const r = FileEngine.hash(V("path", ""), V("algo", "md5"));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.algo}: ${r.hash}`, vars: { [String(V("var","fileHash"))]: r.hash } };
  },

  "file.search": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("../file-engine.js");
      const r = FileEngine.search(V("dir", ""), V("pattern", "*"));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `找到 ${r.count} 个文件`, vars: { [String(V("var","files"))]: r.files, [String(V("var","files")) + "_count"]: r.count } };
  },

  "file.zip": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("../file-engine.js");
      const r = FileEngine.zip(V("src", ""), V("dst", ""));
      return r.ok ? { ok: true, detail: `已打包 ${r.path}` } : { ok: false, error: r.error };
  },

  "file.unzip": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const FileEngine = require("../file-engine.js");
      const r = FileEngine.unzip(V("path", ""), V("dst", ""));
      return r.ok ? { ok: true, detail: `已解压到 ${r.path}` } : { ok: false, error: r.error };
    },

  "file.copy": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      await fs.promises.copyFile(String(V("src", "")), String(V("dst", "")));
      return { ok: true, detail: `已复制 ${V("src")} → ${V("dst")}` };
  },

  "file.delete": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      await fs.promises.rm(String(V("path", "")), {
        recursive: String(V("recursive", "false")) === "true",
        force: true,
      });
      return { ok: true, detail: `已删除 ${V("path")}` };
  },

  "file.move": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const src = String(V("src", "") || "");
      const dst = String(V("dst", "") || "");
      if (!src || !dst) return { ok: false, error: "源路径/目标路径不能为空" };
      try {
        await fs.promises.rename(src, dst);
      } catch (e) {
        // 跨盘符 rename 会失败 → 复制后删除
        if (e && (e.code === "EXDEV" || e.code === "EPERM")) {
          await fs.promises.copyFile(src, dst);
          await fs.promises.rm(src, { force: true });
        } else {
          return { ok: false, error: "移动失败: " + (e && e.message) };
        }
      }
      return { ok: true, detail: `已移动 ${src} → ${dst}` };
  },

  "file.list": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const dir = String(V("path", "") || "");
      const pattern = String(V("pattern", "*") || "*");
      const varName = String(V("var", "files") || "files");
      if (!dir) return { ok: false, error: "目录不能为空" };
      if (!fs.existsSync(dir)) return { ok: false, error: "目录不存在: " + dir };
      // 通配符 → 正则（* ?）
      const rx = new RegExp(
        "^" + pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$",
        "i"
      );
      const names = [];
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        if (rx.test(f.name)) {
          names.push({
            name: f.name,
            path: path.join(dir, f.name),
            isDir: f.isDirectory(),
            size: f.isDirectory() ? 0 : (fs.statSync(path.join(dir, f.name)).size || 0),
          });
        }
      }
      return {
        ok: true,
        detail: `${dir} 匹配 ${pattern} → ${names.length} 项`,
        vars: {
          [varName]: names,
          [varName + "_count"]: names.length,
          [varName + "_text"]: names.map((x) => x.name).join("\n"),
          [varName + "_paths"]: names.map((x) => x.path).join("\n"),
        },
      };
  },

};
