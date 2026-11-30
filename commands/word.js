/* ═══ word.* 命令模块（文档域，与浏览器域完全隔离）═══ */
"use strict";
const fs = require("fs");
const path = require("path");
const { WordEngine } = require("../word-engine.js");
const WordAppEngine = require("../word-app-engine.js").WordAppEngine || require("../word-app-engine.js");
const { readDocText } = require("./file-reader.js");
const { _cmpReportPath } = require("./utils.js");

module.exports = {
  "word.create": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const varName = String(V("var", "doc1") || "doc1");
      const outPath = String(V("path", "") || "");
      const r = await WordAppEngine.create(varName, V("text", ""));
      // 文件引擎落一份（双保险：即使 COM 不可用也可先建）
      if (r.ok && outPath) {
        await WordEngine.create(outPath, V("text", ""));
      }
      return r.ok
        ? {
          ok: true,
          detail: `已新建文档「${varName}」${outPath ? " → " + outPath : ""}`,
          vars: { [varName]: varName, [varName + "_title"]: r.title },
        }
        : { ok: false, error: r.error };
  },

  "word.open": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const varName = String(V("var", "doc1") || "doc1");
      const r = await WordAppEngine.open(varName, V("path", ""));
      return r.ok
        ? {
          ok: true,
          detail: `已打开 ${r.title} → ${varName}（${r.kind}）`,
          vars: { [varName]: varName, [varName + "_title"]: r.title, [varName + "_path"]: r.path },
        }
        : { ok: false, error: r.error };
  },

  "word.save": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.save(V("doc", ""), V("path", ""));
      return r.ok ? { ok: true, detail: `已保存 ${r.path || "（原路径）"}` } : { ok: false, error: r.error };
  },

  "word.saveAs": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.saveAs(V("doc", ""), V("path", ""), V("format", "docx"));
      return r.ok ? { ok: true, detail: `已另存 ${r.format} → ${r.path}` } : { ok: false, error: r.error };
  },

  "word.close": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.close(V("doc", ""), V("save", false));
      return r.ok ? { ok: true, detail: "文档已关闭" } : { ok: false, error: r.error };
  },

  "word.readText": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const varName = String(V("var", "docText") || "docText");
      const _docName = String(V("doc", "") || "");
      let _wd = null;
      // 三层兜底找 COM 会话
      if (_docName) {
        if (typeof _wordComDoc === "function") { try { _wd = _wordComDoc(_docName); } catch(_e) {} }
        if (!_wd && typeof WordAppEngine !== "undefined" && WordAppEngine.hasSession && WordAppEngine.hasSession(_docName)) _wd = _docName;
        if (!_wd) { try { const _WA = require("../word-app-engine.js").WordAppEngine || require("../word-app-engine.js"); if (_WA.hasSession && _WA.hasSession(_docName)) _wd = _docName; } catch(_e) {} }
      }
      const _p = String(V("path", "") || "");
      const _isDoc = /\.doc$/i.test(_p) && !/\.docx$/i.test(_p);
      let r;
      if (_wd) {
        r = await WordAppEngine.readText(_wd);
      } else if (_docName && !_p) {
        // doc 参数存在但找不到会话 → 直接尝试用 docName 调用
        try { r = await WordAppEngine.readText(_docName); } catch(_e) { r = { ok: false, error: "文档会话未找到: " + _docName }; }
      } else if (_isDoc) {
        // .doc 旧格式 → 自动用 COM 引擎（word.open 建 DOC 会话）
        const _tmpWb = "_wdoc_" + Date.now();
        try {
          const _openR = await WordAppEngine.open(_tmpWb, _p, "wps");
          if (_openR && _openR.ok) {
            r = await WordAppEngine.readText(_tmpWb);
            try { await WordAppEngine.close(_tmpWb); } catch(_e) {}
          } else {
            r = { ok: false, error: (_openR && _openR.error) || "COM 打开失败" };
          }
        } catch(_ce) {
          r = { ok: false, error: "COM 引擎异常: " + ((_ce && _ce.message) || _ce) };
        }
      } else {
        r = await WordEngine.readText(_p);
      }
      return r.ok
        ? {
          ok: true,
          detail: `提取 ${r.detail}`,
          vars: { [varName]: r.text, [varName + "_length"]: r.length },
        }
        : { ok: false, error: r.error };
  },

  "word.writeText": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const _wd2 = _wordComDoc(V("doc", ""));
      const r = await (_wd2 ? WordAppEngine.writeText(_wd2) : WordEngine.writeText(V("path", ""), V("text", "")));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.appendText": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.appendText(V("doc", ""), V("text", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    },

  "word.findReplace": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.findReplace(V("doc", ""), V("find", ""), V("replace", ""), {
        matchCase: V("matchCase", false),
        wholeWord: V("wholeWord", false),
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.find": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const varName = String(V("var", "found") || "found");
      const r = await WordAppEngine.find(V("doc", ""), V("what", ""), {});
      return r.ok
        ? { ok: true, detail: r.detail, vars: { [varName]: r.count, [varName + "_count"]: r.count } }
        : { ok: false, error: r.error };
  },

  "word.insertParagraph": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.insertParagraph(V("doc", ""), V("text", ""), V("position", "end"));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.format": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.format(V("doc", ""), {
        bold: V("bold", false), italic: V("italic", false), underline: V("underline", false),
        size: V("size", 0), fontName: V("fontName", ""), color: V("color", 0),
        align: V("align", ""), lineSpacing: V("lineSpacing", 0),
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.setStyle": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.setStyle(V("doc", ""), V("styleName", "正文"));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.insertImage": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.insertImage(V("doc", ""), V("path", ""), V("width", 0), V("height", 0));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.insertTable": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.insertTable(V("doc", ""), V("rows", 3), V("cols", 3), V("headers", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.templateFill": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordEngine.templateFill(V("path", ""), vars || {}, V("out", ""));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    },

  "word.pageBreak": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.pageBreak(V("doc", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.headerFooter": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.headerFooter(V("doc", ""), V("header", null), V("footer", null));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.pageNumber": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.pageNumber(V("doc", ""), V("position", 1));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.wordCount": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const varName = String(V("var", "docStat") || "docStat");
      const r = await WordAppEngine.wordCount(V("doc", ""));
      return r.ok
        ? {
          ok: true,
          detail: r.detail,
          vars: {
            [varName]: r.detail,
            [varName + "_chars"]: r.chars,
            [varName + "_words"]: r.words,
            [varName + "_paragraphs"]: r.paragraphs,
            [varName + "_pages"]: r.pages,
          },
        }
        : { ok: false, error: r.error };
  },

  "word.toPdf": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.toPdf(V("doc", ""), V("path", ""));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
  },

  "word.convert": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordEngine.convert(V("src", ""), V("dst", ""), V("format", "txt"));
      return r.ok ? { ok: true, detail: `已转换为 ${r.format} → ${r.path}` } : { ok: false, error: r.error };
  },

  "word.tableOfContents": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.tableOfContents(V("doc", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "word.protect": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.protect(V("doc", ""), V("password", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    },

  "word.launch": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const varName = String(V("var", "wordapp1") || "wordapp1");
      const r = await WordAppEngine.launch(varName, V("prefer", "auto"));
      return r.ok
        ? { ok: true, detail: `已启动 ${r.app}（${r.kind}）`, vars: { [varName]: varName } }
        : { ok: false, error: r.error };
  },

  "word.openApp": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.openApp(V("app", ""), V("path", ""));
      return r.ok ? { ok: true, detail: `已打开 ${r.title}` } : { ok: false, error: r.error };
  },

  "word.killOffice": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.killOffice();
      return { ok: true, detail: `已清理 Word/WPS：${r.detail}` };
  },

  "word.status": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const varName = String(V("var", "wordStatus") || "wordStatus");
      const docs = WordAppEngine.listDocs();
      return {
        ok: true,
        detail: `会话 ${docs.length} 个`,
        vars: { [varName]: docs, [varName + "_count"]: docs.length },
      };
  },

  "word.exportImages": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      let _expPath = String(V("path", "") || "");
      const _expDoc = String(V("doc", "") || "");
      if (!_expPath && _expDoc) {
        const _WA2 = require("../word-app-engine.js").WordAppEngine || require("../word-app-engine.js");
        const _sess = _WA2.getSession ? _WA2.getSession(_expDoc) : null;
        if (_sess && _sess.path) _expPath = _sess.path;
        if (!_expPath && _WA2.hasSession && _WA2.hasSession(_expDoc)) {
          // 从 COM 会话获取路径
          try { const _ent = _WA2.getSession(_expDoc); if (_ent) _expPath = _ent.path || _ent.filePath || ""; } catch(_e) {}
        }
      }
      if (!_expPath) return { ok: false, error: "请指定文档路径或已打开的文档" };
      const r = await WordEngine.exportImages(_expPath, V("dir", ""));
      return r.ok
        ? { ok: true, detail: `导出图片 ${r.count} 张`, count: r.count, files: r.files }
        : { ok: false, error: r.error };
  },

  "word.merge": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep, _wordComDoc, WordAppEngine, WordEngine, LlmEngine } = ctx;
    
      const r = await WordAppEngine.merge(V("doc", ""), V("paths", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    },


  // ═══ 选区与光标 ═══
  "word.select": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const r = await WordAppEngine.select(doc, range);
    return r.ok ? { ok: true, detail: "已选中 " + range } : { ok: false, error: r.error };
  },

  "word.cursorTo": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const position = String(V("position", "end") || "end");
    const r = await WordAppEngine.cursorTo(doc, position);
    return r.ok ? { ok: true, detail: "光标已定位到 " + position } : { ok: false, error: r.error };
  },

  "word.getSelection": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const varName = String(V("var", "selection") || "selection");
    const r = await WordAppEngine.getSelection(doc);
    return r.ok ? { ok: true, detail: "选中 " + (r.text || "").length + " 字", vars: { [varName]: r.text || "" } } : { ok: false, error: r.error };
  },

  "word.deleteSelection": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const r = await WordAppEngine.deleteSelection(doc);
    return r.ok ? { ok: true, detail: "已删除选中内容" } : { ok: false, error: r.error };
  },

  // ═══ 格式排版扩展 ═══
  "word.setFont": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const r = await WordAppEngine.format(doc, range, {
      font: V("font", ""),
      size: V("size", 0),
      bold: V("bold", false) === true || V("bold") === "true",
      italic: V("italic", false) === true || V("italic") === "true",
      underline: V("underline", false) === true || V("underline") === "true",
    });
    return r.ok ? { ok: true, detail: "字体已设置" } : { ok: false, error: r.error };
  },

  "word.setColor": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const color = String(V("color", "#000000") || "#000000");
    const r = await WordAppEngine.setColor(doc, range, color);
    return r.ok ? { ok: true, detail: "颜色已设置 " + color } : { ok: false, error: r.error };
  },

  "word.setAlignment": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const align = String(V("align", "left") || "left");
    const r = await WordAppEngine.format(doc, range, { align: align });
    return r.ok ? { ok: true, detail: "对齐方式: " + align } : { ok: false, error: r.error };
  },

  "word.setSpacing": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const r = await WordAppEngine.setSpacing(doc, range, {
      lineSpacing: V("lineSpacing", 0),
      spaceBefore: V("spaceBefore", 0),
      spaceAfter: V("spaceAfter", 0),
    });
    return r.ok ? { ok: true, detail: "间距已设置" } : { ok: false, error: r.error };
  },

  "word.setIndent": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const r = await WordAppEngine.setIndent(doc, range, {
      firstLine: V("firstLine", 0),
      left: V("left", 0),
      right: V("right", 0),
    });
    return r.ok ? { ok: true, detail: "缩进已设置" } : { ok: false, error: r.error };
  },

  "word.setBorder": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const r = await WordAppEngine.setBorder(doc, range, {
      border: V("border", "all"),
      color: V("color", "#000000"),
      width: V("width", 1),
    });
    return r.ok ? { ok: true, detail: "边框已设置" } : { ok: false, error: r.error };
  },

  "word.setHighlight": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const color = String(V("color", "yellow") || "yellow");
    const r = await WordAppEngine.setHighlight(doc, range, color);
    return r.ok ? { ok: true, detail: "高亮已设置" } : { ok: false, error: r.error };
  },

  "word.clearFormat": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const r = await WordAppEngine.clearFormat(doc, range);
    return r.ok ? { ok: true, detail: "格式已清除" } : { ok: false, error: r.error };
  },

  // ═══ 表格操作扩展 ═══
  "word.tableCell": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const table = V("table", 0);
    const row = V("row", 0);
    const col = V("col", 0);
    const value = V("value", null);
    const varName = String(V("var", "cellValue") || "cellValue");
    if (value !== null && value !== undefined && value !== "") {
      const r = await WordAppEngine.tableCell(doc, table, row, col, value);
      return r.ok ? { ok: true, detail: "单元格已写入" } : { ok: false, error: r.error };
    }
    const r = await WordAppEngine.tableCellRead(doc, table, row, col);
    return r.ok ? { ok: true, detail: "读取: " + (r.value || "").slice(0, 30), vars: { [varName]: r.value || "" } } : { ok: false, error: r.error };
  },

  "word.tableRow": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const table = V("table", 0);
    const row = V("row", 0);
    const action = String(V("action", "insert") || "insert");
    const r = await WordAppEngine.tableRow(doc, table, row, action);
    return r.ok ? { ok: true, detail: "行已" + (action === "delete" ? "删除" : "插入") } : { ok: false, error: r.error };
  },

  "word.tableCol": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const table = V("table", 0);
    const col = V("col", 0);
    const action = String(V("action", "insert") || "insert");
    const r = await WordAppEngine.tableCol(doc, table, col, action);
    return r.ok ? { ok: true, detail: "列已" + (action === "delete" ? "删除" : "插入") } : { ok: false, error: r.error };
  },

  "word.tableMergeCells": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const table = V("table", 0);
    const r = await WordAppEngine.tableMergeCells(doc, table, {
      startRow: V("startRow", 0),
      startCol: V("startCol", 0),
      endRow: V("endRow", 0),
      endCol: V("endCol", 0),
    });
    return r.ok ? { ok: true, detail: "单元格已合并" } : { ok: false, error: r.error };
  },

  // ═══ 页面设置 ═══
  "word.pageSetup": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const r = await WordAppEngine.pageSetup(doc, {
      size: V("size", "A4"),
      orientation: V("orientation", "portrait"),
      marginTop: V("marginTop", 72),
      marginRight: V("marginRight", 72),
      marginBottom: V("marginBottom", 72),
      marginLeft: V("marginLeft", 72),
    });
    return r.ok ? { ok: true, detail: "页面设置完成" } : { ok: false, error: r.error };
  },

  "word.watermark": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const r = await WordAppEngine.watermark(doc, {
      text: V("text", ""),
      color: V("color", "#C0C0C0"),
      rotation: V("rotation", 45),
    });
    return r.ok ? { ok: true, detail: "水印已添加" } : { ok: false, error: r.error };
  },

  "word.pageCount": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const varName = String(V("var", "pageCount") || "pageCount");
    const r = await WordAppEngine.pageCount(doc);
    return r.ok ? { ok: true, detail: r.count + " 页", vars: { [varName]: r.count } } : { ok: false, error: r.error };
  },

  // ═══ 高级查找 ═══
  "word.findRegex": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const pattern = String(V("pattern", "") || "");
    const replace = String(V("replace", "") || "");
    const flags = String(V("flags", "g") || "g");
    const varName = String(V("var", "regexResult") || "regexResult");
    const r = await WordAppEngine.findRegex(doc, pattern, replace, flags);
    return r.ok ? { ok: true, detail: "替换 " + (r.count || 0) + " 处", vars: { [varName]: r.count || 0 } } : { ok: false, error: r.error };
  },

  "word.findAll": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const search = String(V("search", "") || "");
    const varName = String(V("var", "findResults") || "findResults");
    const r = await WordAppEngine.findAll(doc, search);
    return r.ok ? { ok: true, detail: "找到 " + (r.results || []).length + " 处", vars: { [varName]: r.results || [] } } : { ok: false, error: r.error };
  },

  // ═══ 批注与修订 ═══
  "word.addComment": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const range = String(V("range", "") || "");
    const r = await WordAppEngine.addComment(doc, range, {
      author: V("author", "CYAgent"),
      text: V("text", ""),
    });
    return r.ok ? { ok: true, detail: "批注已添加" } : { ok: false, error: r.error };
  },

  "word.getComments": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const varName = String(V("var", "comments") || "comments");
    const r = await WordAppEngine.getComments(doc);
    return r.ok ? { ok: true, detail: (r.comments || []).length + " 条批注", vars: { [varName]: r.comments || [] } } : { ok: false, error: r.error };
  },

  // ═══ 文档属性 ═══
  "word.setProperties": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const r = await WordAppEngine.setProperties(doc, {
      title: V("title", ""),
      author: V("author", ""),
      subject: V("subject", ""),
      keywords: V("keywords", ""),
    });
    return r.ok ? { ok: true, detail: "文档属性已设置" } : { ok: false, error: r.error };
  },

  "word.getProperties": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    const doc = String(V("doc", "") || "");
    const varName = String(V("var", "docProperties") || "docProperties");
    const r = await WordAppEngine.getProperties(doc);
    return r.ok ? { ok: true, detail: "属性已读取", vars: { [varName]: r.properties || {} } } : { ok: false, error: r.error };
  },
};
