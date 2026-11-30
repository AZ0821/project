/* ═══ ppt.* 命令模块（文档域）═══ */
"use strict";
const fs = require("fs");
const path = require("path");
const PptAppEngine = require("../ppt-app-engine.js").PptAppEngine || require("../ppt-app-engine.js");

module.exports = {
  "ppt.create": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "ppt1") || "ppt1");
      const r = await PptAppEngine.create(varName, V("title", ""));
      return r.ok
        ? {
          ok: true,
          detail: `已新建演示文稿「${varName}」${r.title ? "（" + r.title + "）" : ""}`,
          vars: { [varName]: varName, [varName + "_title"]: r.title },
        }
        : { ok: false, error: r.error };
  },

  "ppt.open": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "ppt1") || "ppt1");
      const r = await PptAppEngine.open(varName, V("path", ""));
      return r.ok
        ? {
          ok: true,
          detail: `已打开 ${r.title} → ${varName}（${r.kind}）`,
          vars: { [varName]: varName, [varName + "_title"]: r.title, [varName + "_path"]: r.path },
        }
        : { ok: false, error: r.error };
  },

  "ppt.save": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.save(V("ppt", ""), V("path", ""));
      return r.ok ? { ok: true, detail: `已保存 ${r.path || "（原路径）"}` } : { ok: false, error: r.error };
  },

  "ppt.saveAs": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.saveAs(V("ppt", ""), V("path", ""), V("format", "pptx"));
      return r.ok ? { ok: true, detail: `已另存 ${r.format} → ${r.path}` } : { ok: false, error: r.error };
  },

  "ppt.close": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.close(V("ppt", ""), V("save", false));
      return r.ok ? { ok: true, detail: "演示文稿已关闭" } : { ok: false, error: r.error };
  },

  "ppt.addSlide": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.addSlide(V("ppt", ""), V("layout", 1), V("title", ""), V("content", ""));
      return r.ok ? { ok: true, detail: r.detail, index: r.index } : { ok: false, error: r.error };
  },

  "ppt.setText": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.setText(V("ppt", ""), V("slide", 1), V("title", ""), V("content", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "ppt.readText": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "pptText") || "pptText");
      const r = await PptAppEngine.readText(V("ppt", ""), V("slide", 0));
      return r.ok
        ? {
          ok: true,
          detail: `读取 ${r.title ? "标题" : "文本"}${r.content ? " + 内容" : ""}`,
          vars: { [varName]: r.text, [varName + "_title"]: r.title, [varName + "_content"]: r.content },
        }
        : { ok: false, error: r.error };
  },

  "ppt.insertImage": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.insertImage(V("ppt", ""), V("slide", 1), V("path", ""), V("left", 100), V("top", 100), V("width", 240), V("height", 180));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    },

  "ppt.addTable": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.addTable(V("ppt", ""), V("slide", 1), V("rows", 3), V("cols", 3), V("data", ""), V("left", 80), V("top", 120), V("width", 500), V("height", 240));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "ppt.addChart": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.addChart(V("ppt", ""), V("slide", 1), V("type", "column"), V("data", ""), V("left", 120), V("top", 120), V("width", 420), V("height", 280));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "ppt.addBullet": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.addBullet(V("ppt", ""), V("slide", 1), V("items", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "ppt.setLayout": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.setLayout(V("ppt", ""), V("slide", 1), V("layout", 2));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "ppt.applyDesign": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.applyDesign(V("ppt", ""), V("path", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "ppt.background": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.background(V("ppt", ""), V("slide", 1), V("rgb", 3368639));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "ppt.addTitle": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.addTitle(V("ppt", ""), V("title", ""), V("subtitle", ""));
      return r.ok ? { ok: true, detail: r.detail, index: r.index } : { ok: false, error: r.error };
    },

  "ppt.toPdf": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.toPdf(V("ppt", ""), V("path", ""));
      return r.ok ? { ok: true, detail: `已导出 PDF：${r.path}`, path: r.path } : { ok: false, error: r.error };
  },

  "ppt.convert": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.convert(V("ppt", ""), V("path", ""), V("format", "pptx"));
      return r.ok ? { ok: true, detail: `已转换为 ${r.format} → ${r.path}` } : { ok: false, error: r.error };
  },

  "ppt.exportImages": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "pptImages") || "pptImages");
      const r = await PptAppEngine.exportImages(V("ppt", ""), V("dir", ""), V("prefix", "slide"));
      return r.ok
        ? {
          ok: true,
          detail: r.detail,
          vars: { [varName]: r.files, [varName + "_count"]: r.count },
        }
        : { ok: false, error: r.error };
  },

  "ppt.slideshow": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.slideshow(V("ppt", ""), V("fromSlide", 1));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "ppt.slideshowStop": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await PptAppEngine.slideshowStop();
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "ppt.status": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "pptStatus") || "pptStatus");
      const ppts = PptAppEngine.listPpts();
      return {
        ok: true,
        detail: `会话 ${ppts.length} 个`,
        vars: { [varName]: ppts, [varName + "_count"]: ppts.length },
      };
    },

};
