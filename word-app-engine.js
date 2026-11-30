/* ═══════════════════════════════════════════════════════
   Word/WPS 文字 应用引擎（COM 自动探测）
   - 优先 Word.Application，回退 KWPS.Application（WPS 文字）
   - 句柄表：doc 变量 → { progId, title, path, kind }
   - cscript/vbs 桥（E4 配方：UTF-16LE 写盘 + GBK 解码输出）
   ═══════════════════════════════════════════════════════ */
"use strict";

const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const docSessions = new Map(); // docName → { progId, title, path, kind }

function decodeCscript(buf) {
  if (!buf || !buf.length) return "";
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  try {
    return new TextDecoder("gbk").decode(b);
  } catch (_) {
    return b.toString("utf8");
  }
}

function runVbs(script, timeoutMs) {
  return new Promise((resolve) => {
    const tmp = path.join(os.tmpdir(), "cyagent-word-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6) + ".vbs");
    const body = "\uFEFF" + script;
    const buf = Buffer.alloc(2 + body.length * 2);
    buf.writeUInt16LE(0xfeff, 0);
    for (let i = 0; i < body.length; i++) buf.writeUInt16LE(body.charCodeAt(i), 2 + i * 2);
    fs.writeFileSync(tmp, buf);
    execFile(
      "cscript.exe",
      ["//nologo", tmp],
      { timeout: timeoutMs || 30000, windowsHide: true, encoding: "buffer" },
      (err, stdout, stderr) => {
        try {
          fs.unlinkSync(tmp);
        } catch (_) {}
        const out = decodeCscript(stdout);
        const line = (out.split(/\r?\n/).find((l) => /^(OK|FAIL)/.test(l.trim())) || "").trim();
        if (line) return resolve({ ok: true, out: line });
        if (err) return resolve({ ok: false, error: (decodeCscript(stderr) || err.message || "").trim().slice(0, 200) });
        resolve({ ok: true, out: out.trim() });
      }
    );
  });
}

/** 转义 VBS 字符串 */
function q(s) {
  return '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"';
}

/** 探测 ProgID 可用性（Type.GetTypeFromProgID，不 CreateObject 防 DCOM 挂） */
const probeCache = new Map();
async function probeProgId(progId) {
  const hit = probeCache.get(progId);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit;
  const r = await runVbs(`
    On Error Resume Next
    Dim t
    Set t = CreateObject("Scripting.Dictionary")
    ' Type.GetTypeFromProgID 用 WMI 注册表判断
    Dim sh, key, clsid
    Set sh = CreateObject("WScript.Shell")
    On Error Resume Next
    clsid = sh.RegRead("HKCR\\" & ${q(progId)} & "\\CLSID\\")
    If Err.Number = 0 And clsid <> "" Then
      WScript.Echo "OK"
    Else
      WScript.Echo "MISS"
    End If
  `, 10000);
  const available = r.ok && r.out === "OK";
  const res = { available, at: Date.now() };
  probeCache.set(progId, res);
  return res;
}

/** attach + 取 doc（按 title 定位文档句柄）——必须 GetObject 附着，CreateObject 会开新实例丢文档 */
function attachDoc(ent, body, opts) {
  const o = opts || {};
  return runVbs(`
    On Error Resume Next
    Dim app, doc
    Set app = GetObject(, ${q(ent.progId)})
    If Err.Number <> 0 Then
      Err.Clear
      Set app = CreateObject(${q(ent.progId)})
    End If
    If Err.Number <> 0 Then WScript.Echo "FAIL:NO_APP " & Err.Description: WScript.Quit
    ${o.withDoc === false ? "" : `
    Set doc = Nothing
    If ${q(ent.title)} <> "" Then
      For Each d In app.Documents
        If d.Name = ${q(ent.title)} Or d.FullName = ${q(ent.title)} Then Set doc = d: Exit For
      Next
    End If
    If doc Is Nothing Then
      If app.Documents.Count > 0 Then Set doc = app.ActiveDocument
    End If
    If doc Is Nothing Then WScript.Echo "FAIL:NO_DOC": WScript.Quit
    `}
    ${body}
  `, o.timeout || 30000);
}

/** 运行时真实试探 ProgID（CreateObject + 建空文档）——注册表探测会误判 .NET Interop 空壳 */
const runtimeProbe = new Map();
async function pickProgId() {
  for (const progId of ["KWPS.Application", "Word.Application"]) {
    const hit = runtimeProbe.get(progId);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) {
      if (hit.ok) return progId;
      continue;
    }
    const r = await runVbs(`
      On Error Resume Next
      Dim app
      Set app = CreateObject(${q(progId)})
      If Err.Number <> 0 Then WScript.Echo "FAIL": WScript.Quit
      Dim doc
      Set doc = app.Documents.Add
      If Err.Number <> 0 Then WScript.Echo "FAIL": WScript.Quit
      doc.Saved = True
      doc.Close False
      WScript.Echo "OK"
    `, 20000);
    const ok = r.ok && r.out === "OK";
    runtimeProbe.set(progId, { ok, at: Date.now() });
    if (ok) return progId;
  }
  return null;
}

const WordAppEngine = {
  /* ── 启动应用 ── */
  async launch(appName, prefer) {
    const name = appName || "wordapp1";
    // prefer 强制指定时优先；auto 用运行时试探（KWPS 优先，Word 空壳会被自动跳过）
    let order = ["KWPS.Application", "Word.Application"];
    if (prefer === "word") order = ["Word.Application", "KWPS.Application"];
    if (prefer === "wps") order = ["KWPS.Application", "Word.Application"];
    for (const progId of order) {
      const r = await runVbs(`
        On Error Resume Next
        Dim app
        Set app = CreateObject(${q(progId)})
        If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Description: WScript.Quit
        app.Visible = True
        WScript.Echo "OK"
      `, 20000);
      if (r.ok && r.out === "OK") {
        runtimeProbe.set(progId, { ok: true, at: Date.now() });
        if (!docSessions.has("__app_" + name)) docSessions.set("__app_" + name, { progId, kind: progId.indexOf("KWPS") >= 0 ? "wps" : "word" });
        return { ok: true, name, app: progId, kind: progId.indexOf("KWPS") >= 0 ? "wps" : "word" };
      }
      runtimeProbe.set(progId, { ok: false, at: Date.now() });
    }
    return { ok: false, error: "未检测到 WPS 文字或 MS Word（KWPS.Application / Word.Application）" };
  },

  /** 应用内打开文档 */
  async open(docName, filePath, visible) {
    const name = String(docName || "doc1").trim() || "doc1";
    const p = String(filePath || "").trim();
    if (!p) return { ok: false, error: "文档路径为空" };
    if (!fs.existsSync(p)) return { ok: false, error: "文档不存在: " + p };
    const vis = visible === false ? "False" : "True";
    const progId = (await pickProgId()) || "KWPS.Application";
    const r = await runVbs(`
      On Error Resume Next
      Dim app, doc
      Set app = GetObject(, ${q(progId)})
      If Err.Number <> 0 Then
        Err.Clear
        Set app = CreateObject(${q(progId)})
      End If
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_APP": WScript.Quit
      Set doc = app.Documents.Open(${q(p)})
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description: WScript.Quit
      app.Visible = ${vis}
      WScript.Echo "OK:" & doc.Name
    `, 30000);
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    const title = String(r.out).slice(3);
    docSessions.set(name, { progId, title, path: p, kind: progId.indexOf("KWPS") >= 0 ? "wps" : "word" });
    return { ok: true, name, title, path: p, kind: progId.indexOf("KWPS") >= 0 ? "wps" : "word" };
  },

  /** 新建文档（COM） */
  async create(docName, text) {
    const name = String(docName || "doc1").trim() || "doc1";
    const progId = (await pickProgId()) || "KWPS.Application";
    const t = String(text || "").replace(/"/g, '""');
    const r = await runVbs(`
      On Error Resume Next
      Dim app, doc
      Set app = GetObject(, ${q(progId)})
      If Err.Number <> 0 Then
        Err.Clear
        Set app = CreateObject(${q(progId)})
      End If
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_APP": WScript.Quit
      Set doc = app.Documents.Add
      If ${JSON.stringify(String(text || ""))} <> "" Then doc.Content.Text = "${t}"
      app.Visible = True
      WScript.Echo "OK:" & doc.Name
    `, 30000);
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    const title = String(r.out).slice(3);
    docSessions.set(name, { progId, title, path: "", kind: progId.indexOf("KWPS") >= 0 ? "wps" : "word" });
    return { ok: true, name, title, kind: docSessions.get(name).kind };
  },

  /** 保存（空路径=原路径；同路径用 doc.Save 防 WPS 覆盖框挂死） */
  async save(docName, outPath) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const p = String(outPath || "").trim();
    const samePath = p && ent.ent.path && path.resolve(p) === path.resolve(ent.ent.path);
    const saveCmd = p && !samePath ? `doc.SaveAs2 ${q(p)}` : `doc.Save`;
    const r = await attachDoc(ent.ent, `
      ${saveCmd}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    if (p) ent.ent.path = p;
    return { ok: true, path: ent.ent.path || "" };
  },

  /** 另存（format: docx/doc/pdf/txt） */
  async saveAs(docName, outPath, format) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const p = String(outPath || "").trim();
    if (!p) return { ok: false, error: "另存路径为空" };
    // wdFormat* 常量：docx=16, doc=0, pdf=17, txt=2, html=8
    const fmtMap = { docx: 16, doc: 0, pdf: 17, txt: 2, text: 2, html: 8, htm: 8 };
    const fmt = fmtMap[String(format || "").toLowerCase()] != null ? fmtMap[String(format || "").toLowerCase()] : undefined;
    const saveCmd = fmt == null ? `doc.SaveAs2 ${q(p)}` : `doc.SaveAs2 ${q(p)}, ${fmt}`;
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      ${saveCmd}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 60000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    ent.ent.path = p;
    return { ok: true, path: p, format: format || "" };
  },

  /** 关闭 */
  async close(docName, save) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      ${save ? "doc.Save" : "doc.Saved = True"}
      doc.Close False
      WScript.Echo "OK"
    `, { timeout: 15000 });
    docSessions.delete(ent.name);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true };
  },

  /** 读全文 */
  async readText(docName) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const r = await attachDoc(ent.ent, `
      Dim t
      t = doc.Content.Text
      ' 去掉 Chr(13)/Chr(7) 尾巴
      If Right(t, 1) = Chr(13) Or Right(t, 1) = Chr(7) Then t = Left(t, Len(t) - 1)
      WScript.Echo "OK:" & t
    `, { timeout: 30000 });
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    const text = String(r.out).slice(3);
    return { ok: true, text, length: text.length, detail: `${text.length} 字` };
  },

  /** 写全文（覆盖） */
  async writeText(docName, text) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const t = String(text == null ? "" : text).replace(/"/g, '""');
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      doc.Content.Text = "${t}"
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `已写入 ${String(text || "").length} 字` };
  },

  /** 追加段落（WPS 的 Range.Text= 会吞 vbCr → 用 Content.InsertAfter） */
  async appendText(docName, text) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const t = String(text == null ? "" : text).replace(/"/g, '""');
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      doc.Content.InsertAfter vbCr & "${t}"
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `已追加 ${String(text || "").length} 字` };
  },

  /* ── W2 · 查找替换与格式 ── */

  /** 查找替换（wholeWord/matchCase/replaceAll） */
  async findReplace(docName, find, replace, opts) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const o = opts || {};
    const f = String(find == null ? "" : find).replace(/"/g, '""');
    const rep = String(replace == null ? "" : replace).replace(/"/g, '""');
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      Dim fnd
      Set fnd = doc.Content.Find
      fnd.ClearFormatting
      fnd.Replacement.ClearFormatting
      fnd.Text = "${f}"
      fnd.Replacement.Text = "${rep}"
      fnd.Forward = True
      fnd.Wrap = 1 ' wdFindContinue
      fnd.Format = False
      fnd.MatchCase = ${o.matchCase ? "True" : "False"}
      fnd.MatchWholeWord = ${o.wholeWord ? "True" : "False"}
      fnd.Execute ,,,,,,,,,,2 ' wdReplaceAll
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `已替换「${find}」→「${replace}」` };
  },

  /** 查找次数 */
  async find(docName, what, opts) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const o = opts || {};
    const f = String(what == null ? "" : what).replace(/"/g, '""');
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      Dim fnd, n, rng
      Set rng = doc.Content
      n = 0
      Do
        Set fnd = rng.Find
        fnd.ClearFormatting
        fnd.Text = "${f}"
        fnd.Forward = True
        fnd.Wrap = 0 ' wdFindStop
        fnd.MatchCase = ${o.matchCase ? "True" : "False"}
        fnd.MatchWholeWord = ${o.wholeWord ? "True" : "False"}
        If fnd.Execute Then
          n = n + 1
          rng.Start = rng.End
          rng.End = doc.Content.End
        Else
          Exit Do
        End If
      Loop
      WScript.Echo "OK:" & n
    `, { timeout: 30000 });
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    const count = parseInt(String(r.out).slice(3), 10) || 0;
    return { ok: true, count, detail: `找到 ${count} 处` };
  },

  /** 指定位置插段落（position: start/end/N） */
  async insertParagraph(docName, text, position) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const t = String(text == null ? "" : text).replace(/"/g, '""');
    const pos = String(position || "end").trim();
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      Dim rng, p
      p = ${q(pos)}
      If p = "start" Then
        Set rng = doc.Range(0, 0)
        rng.InsertBefore "${t}" & vbCr
      ElseIf IsNumeric(p) Then
        Set rng = doc.Range(CLng(p), CLng(p))
        rng.InsertBefore "${t}" & vbCr
      Else
        doc.Content.InsertAfter vbCr & "${t}"
      End If
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `已插入段落` };
  },

  /** 格式（bold/italic/size/color/fontName/align） */
  async format(docName, opts) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const o = opts || {};
    // wdAlignParagraph: 0=left 1=center 2=right 3=justify
    const alignMap = { left: 0, center: 1, right: 2, justify: 3 };
    const align = alignMap[String(o.align || "").toLowerCase()];
    const body = `
      On Error Resume Next
      Dim rng
      Set rng = doc.Content
      ${o.bold != null ? `rng.Font.Bold = ${o.bold ? "True" : "False"}` : ""}
      ${o.italic != null ? `rng.Font.Italic = ${o.italic ? "True" : "False"}` : ""}
      ${o.underline != null ? `rng.Font.Underline = ${o.underline ? "True" : "False"}` : ""}
      ${o.size ? `rng.Font.Size = ${Number(o.size) || 12}` : ""}
      ${o.fontName ? `rng.Font.Name = ${q(o.fontName)}` : ""}
      ${o.color ? `rng.Font.Color = CLng(${Number(o.color) || 0})` : ""}
      ${align != null ? `rng.ParagraphFormat.Alignment = ${align}` : ""}
      ${o.lineSpacing ? `rng.ParagraphFormat.LineSpacing = ${Number(o.lineSpacing) || 12}` : ""}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `;
    const r = await attachDoc(ent.ent, body, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: "格式已应用" };
  },

  /** 应用样式（标题1-3/正文/引用） */
  async setStyle(docName, styleName) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const styleMap = {
      标题1: -2, 标题2: -3, 标题3: -4, Heading1: -2, Heading2: -3, Heading3: -4,
      正文: -1, Normal: -1, 引用: -207, Quote: -207,
    };
    const sn = String(styleName || "正文").trim();
    const code = styleMap[sn] != null ? styleMap[sn] : null;
    const body = code != null
      ? `doc.Content.Style = doc.Styles(${code})`
      : `doc.Content.Style = doc.Styles(${q(sn)})`;
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      ${body}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `样式「${styleName}」已应用` };
  },

  /** 插图片 */
  async insertImage(docName, imgPath, width, height) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const p = String(imgPath || "").trim();
    if (!p || !fs.existsSync(p)) return { ok: false, error: "图片不存在: " + p };
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      Dim rng, shp
      Set rng = doc.Content
      rng.Collapse 0
      Set shp = doc.InlineShapes.AddPicture(${q(p)}, False, True, rng)
      ${w ? `shp.Width = ${w}` : ""}
      ${h ? `shp.Height = ${h}` : ""}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: "图片已插入" };
  },

  /** 插表格（rows x cols，可带表头） */
  async insertTable(docName, rows, cols, headers) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const rn = Math.max(1, Number(rows) || 1);
    const cn = Math.max(1, Number(cols) || 1);
    const hd = String(headers || "").replace(/"/g, '""');
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      Dim rng, tbl
      Set rng = doc.Content
      rng.Collapse 0
      Set tbl = doc.Tables.Add(rng, ${rn}, ${cn})
      ${hd ? `
      Dim arr, i
      arr = Split("${hd}", ",")
      For i = 0 To UBound(arr)
        If i + 1 <= ${cn} Then tbl.Cell(1, i + 1).Range.Text = Trim(arr(i))
      Next
      ` : ""}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `插入 ${rn}×${cn} 表格` };
  },

  /* ── W3 · 结构与转换 ── */

  async pageBreak(docName) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      Dim rng
      Set rng = doc.Content
      rng.Collapse 0
      rng.InsertBreak 7 ' wdPageBreak
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `, { timeout: 15000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: "已插入分页符" };
  },

  async headerFooter(docName, header, footer) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const h = String(header == null ? "" : header).replace(/"/g, '""');
    const f = String(footer == null ? "" : footer).replace(/"/g, '""');
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      Dim sec
      For Each sec In doc.Sections
        ${header != null ? `sec.Headers(1).Range.Text = "${h}"` : ""}
        ${footer != null ? `sec.Footers(1).Range.Text = "${f}"` : ""}
      Next
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: "页眉/页脚已设置" };
  },

  async pageNumber(docName, position) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    // 1=页脚居中（默认）
    const pos = Number(position) || 1;
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      Dim sec
      For Each sec In doc.Sections
        sec.Footers(${pos}).PageNumbers.Add 1, True
      Next
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: "页码已插入" };
  },

  async wordCount(docName) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const r = await attachDoc(ent.ent, `
      WScript.Echo "OK:" & doc.ComputeStatistics(3) & "|" & doc.ComputeStatistics(0) & "|" & doc.ComputeStatistics(4) & "|" & doc.ComputeStatistics(2)
    `, { timeout: 30000 });
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    // 3=字符数 0=字数 4=段落数 2=页数
    const [chars, words, paragraphs, pages] = String(r.out).slice(3).split("|").map((x) => parseInt(x, 10) || 0);
    return { ok: true, chars, words, paragraphs, pages, detail: `${chars} 字符 · ${words} 词 · ${paragraphs} 段 · ${pages} 页` };
  },

  /** 导出 PDF（WPS 用 SaveAs2,17；MS Word 用 ExportAsFixedFormat，双法回退） */
  async toPdf(docName, outPath) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const p = String(outPath || "").trim();
    if (!p) return { ok: false, error: "PDF 输出路径为空" };
    let r = await attachDoc(ent.ent, `
      On Error Resume Next
      doc.SaveAs2 ${q(p)}, 17
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 60000 });
    if (!r.ok || r.out !== "OK") {
      r = await attachDoc(ent.ent, `
        On Error Resume Next
        doc.ExportAsFixedFormat ${q(p)}, 0
        If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
      `, { timeout: 60000 });
    }
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, path: p, detail: `已导出 PDF：${p}` };
  },

  async tableOfContents(docName) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      Dim rng
      Set rng = doc.Content
      rng.Collapse 1 ' wdCollapseStart
      doc.TablesOfContents.Add rng, True, 1, 3
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: "目录已生成" };
  },

  async protect(docName, password) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const pw = String(password == null ? "" : password).replace(/"/g, '""');
    const r = await attachDoc(ent.ent, `
      On Error Resume Next
      doc.Protect 2, True, "${pw}" ' wdAllowOnlyReading
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: "文档已保护（只读）" };
  },

  /** 合并：把多个文件插入本文末 */
  async merge(docName, paths) {
    const ent = this.resolveDoc(docName);
    if (!ent.ok) return ent;
    const list = Array.isArray(paths)
      ? paths
      : String(paths || "").split(/[\r\n,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!list.length) return { ok: false, error: "没有可合并的文件" };
    for (const p of list) {
      if (!fs.existsSync(p)) return { ok: false, error: "文件不存在: " + p };
    }
    let inserted = 0;
    for (const p of list) {
      const r = await attachDoc(ent.ent, `
        On Error Resume Next
        Dim rng
        Set rng = doc.Content
        rng.Collapse 0
        rng.InsertFile ${q(p)}
        If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
      `, { timeout: 60000 });
      if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
      inserted++;
    }
    return { ok: true, count: inserted, detail: `已合并 ${inserted} 个文件` };
  },

  /* ── W4 · 运维 ── */


  /** 模板填充（变量占位符替换） */
  async templateFill(docName, mapping) {
    const ent = docGet(docName);
    if (!ent) return { ok: false, error: "请先用 word.open 打开文档" };
    const replaces = Object.entries(mapping || {}).map(([k, v]) =>
      `.Content.Find.Execute FindText::"${k.replace(/"/g,'""')}", ReplaceWith::"${String(v==null?"":v).replace(/"/g,'""')}", Replace:=2`
    ).join("\n      ");
    const r = await runVbs(`
      Dim doc
      Set doc = app.Documents("${String(ent.name||"").replace(/"/g,'""')}")
      If doc Is Nothing Then WScript.Echo "FAIL:NO_DOC": WScript.Quit
      ${replaces}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `, 20000);
    return r.ok && r.out === "OK" ? { ok: true, count: Object.keys(mapping||{}).length } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 格式转换 */
  async convert(docName, outPath, format) {
    const ent = docGet(docName);
    if (!ent) return { ok: false, error: "请先用 word.open 打开文档" };
    const fmtMap = { "pdf": 17, "txt": 2, "html": 8, "docx": 12, "doc": 0 };
    const fmt = fmtMap[String(format||"pdf").toLowerCase()] || 17;
    const p = String(outPath||"").replace(/\\/g, "\\\\");
    const r = await runVbs(`
      Dim doc
      Set doc = app.Documents("${String(ent.name||"").replace(/"/g,'""')}")
      If doc Is Nothing Then WScript.Echo "FAIL:NO_DOC": WScript.Quit
      doc.SaveAs2 "${p}", ${fmt}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `, 30000);
    return r.ok && r.out === "OK" ? { ok: true, path: outPath } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 导出内嵌图片 */
  async exportImages(docName, outDir) {
    const ent = docGet(docName);
    if (!ent) return { ok: false, error: "请先用 word.open 打开文档" };
    const dir = String(outDir||"").replace(/\\/g, "\\\\");
    const r = await runVbs(`
      Dim doc, i, shape, count
      Set doc = app.Documents("${String(ent.name||"").replace(/"/g,'""')}")
      If doc Is Nothing Then WScript.Echo "FAIL:NO_DOC": WScript.Quit
      count = 0
      For i = 1 To doc.InlineShapes.Count
        Set shape = doc.InlineShapes(i)
        If shape.Type = 3 Then
          On Error Resume Next
          shape.SaveAsPicture "${dir}" & "\\" & "img_" & i & ".png"
          If Err.Number = 0 Then count = count + 1
          Err.Clear
          On Error GoTo 0
        End If
      Next
      WScript.Echo "OK:" & count
    `, 30000);
    if (!r.ok || !String(r.out||"").startsWith("OK:")) return { ok: false, error: (r&&r.out)||r.error };
    return { ok: true, count: parseInt(String(r.out).substring(3)) || 0 };
  },
  /** 应用内打开（app 句柄） */
  async openApp(appName, filePath) {
    const key = "__app_" + (appName || "wordapp1");
    const appEnt = docSessions.get(key);
    const p = String(filePath || "").trim();
    if (!p) return { ok: false, error: "文档路径为空" };
    if (!fs.existsSync(p)) return { ok: false, error: "文档不存在: " + p };
    const progId = appEnt ? appEnt.progId : (await pickProgId()) || "KWPS.Application";
    const r = await runVbs(`
      On Error Resume Next
      Dim app, doc
      Set app = GetObject(, ${q(progId)})
      If Err.Number <> 0 Then
        Err.Clear
        Set app = CreateObject(${q(progId)})
      End If
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_APP": WScript.Quit
      Set doc = app.Documents.Open(${q(p)})
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description: WScript.Quit
      app.Visible = True
      WScript.Echo "OK:" & doc.Name
    `, 30000);
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, title: String(r.out).slice(3), path: p };
  },

  /** 杀 Office/WPS 全家并清句柄 */
  async killOffice() {
    const cleared = docSessions.size;
    docSessions.clear();
    const { spawnSync } = require("child_process");
    let killed = 0;
    try {
      const r = spawnSync("powershell.exe", [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(wps|et|excel|word|wpscloudsvr|wpsprint|wpsoffice|ksolaunch)\\.exe$' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }",
      ], { timeout: 15000, windowsHide: true, encoding: "utf8" });
      killed = ((r && r.stdout) || "").split(/\r?\n/).filter((x) => /^\d+$/.test(x.trim())).length;
    } catch (_) {}
    return { ok: true, killed, cleared, detail: `进程 ${killed} 个 · 会话 ${cleared} 个` };
  },

  listDocs() {
    const out = [];
    for (const [k, v] of docSessions.entries()) {
      if (k.startsWith("__app_")) {
        out.push({ name: k.slice(6), kind: v.kind, progId: v.progId, type: "app" });
      } else {
        out.push({ name: k, kind: v.kind, progId: v.progId, title: v.title, path: v.path, type: "doc" });
      }
    }
    return out;
  },

  hasSession(docName) {
    return docSessions.has(String(docName || "").trim());
  },

  resolveDoc(docName) {
    const keys = [...docSessions.keys()].filter((k) => !k.startsWith("__app_"));
    const name = String(docName || "").trim();
    if (!name) {
      return {
        ok: false,
        error: keys.length
          ? `请显式指定文档变量（当前：${keys.join(", ")}）`
          : "未打开文档：请先执行「📝 打开文档 / 新建文档」",
      };
    }
    const ent = docSessions.get(name);
    if (!ent || name.startsWith("__app_")) {
      return {
        ok: false,
        error: keys.length
          ? `文档「${name}」未打开：请检查「打开/新建文档」的变量名是否为 ${name}（当前：${keys.join(", ")}）`
          : `文档「${name}」未打开：请先执行「📝 打开文档」并将变量名设为 ${name}`,
      };
    }
    return { ok: true, name, ent };
  },

  clearSessions() {
    const n = docSessions.size;
    docSessions.clear();
    return { ok: true, cleared: n };
  },
};

module.exports = { WordAppEngine };
