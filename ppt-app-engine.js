/* ═══════════════════════════════════════════════════════
   PPT/WPS 演示 应用引擎（COM 自动探测）
   - 优先 KWPP.Application（WPS 演示），回退 PowerPoint.Application
   - 句柄表：ppt 变量 → { progId, title, path, kind }
   - 复用 Word COM 配方：GetObject 附着 / SaveAs2 / cscript GBK 桥
   ═══════════════════════════════════════════════════════ */
"use strict";

const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const pptSessions = new Map(); // pptName → { progId, title, path, kind }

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
    const tmp = path.join(os.tmpdir(), "cyagent-ppt-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6) + ".vbs");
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

function q(s) {
  return '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"';
}

/** 运行时真实试探 ProgID（KWPP 优先；PowerPoint 可能是 Interop 空壳） */
const runtimeProbe = new Map();
async function pickProgId() {
  for (const progId of ["KWPP.Application", "PowerPoint.Application"]) {
    const hit = runtimeProbe.get(progId);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) {
      if (hit.ok) return progId;
      continue;
    }
    const r = await runVbs(`
      On Error Resume Next
      Dim app, pres
      Set app = CreateObject(${q(progId)})
      If Err.Number <> 0 Then WScript.Echo "FAIL": WScript.Quit
      Set pres = app.Presentations.Add
      If Err.Number <> 0 Then WScript.Echo "FAIL": WScript.Quit
      pres.Saved = True
      pres.Close
      WScript.Echo "OK"
    `, 20000);
    const ok = r.ok && r.out === "OK";
    runtimeProbe.set(progId, { ok, at: Date.now() });
    if (ok) return progId;
  }
  return null;
}

/** GetObject 附着（CreateObject 会开新实例丢演示文稿——Word 教训） */
function attachPres(ent, body, opts) {
  const o = opts || {};
  return runVbs(`
    On Error Resume Next
    Dim app, pres
    Set app = GetObject(, ${q(ent.progId)})
    If Err.Number <> 0 Then
      Err.Clear
      Set app = CreateObject(${q(ent.progId)})
    End If
    If Err.Number <> 0 Then WScript.Echo "FAIL:NO_APP " & Err.Description: WScript.Quit
    ${o.withPres === false ? "" : `
    Set pres = Nothing
    If ${q(ent.title)} <> "" Then
      For Each p In app.Presentations
        If p.Name = ${q(ent.title)} Or p.FullName = ${q(ent.title)} Then Set pres = p: Exit For
      Next
    End If
    If pres Is Nothing Then
      If app.Presentations.Count > 0 Then Set pres = app.Presentations(1)
    End If
    If pres Is Nothing Then WScript.Echo "FAIL:NO_PRES": WScript.Quit
    `}
    ${body}
  `, o.timeout || 30000);
}

const PptAppEngine = {
  /* ── 启动应用 ── */
  async launch(appName, prefer) {
    const name = appName || "pptapp1";
    let order = ["KWPP.Application", "PowerPoint.Application"];
    if (prefer === "powerpoint") order = ["PowerPoint.Application", "KWPP.Application"];
    if (prefer === "wps") order = ["KWPP.Application", "PowerPoint.Application"];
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
        pptSessions.set("__app_" + name, { progId, kind: progId.indexOf("KWPP") >= 0 ? "wps" : "powerpoint" });
        return { ok: true, name, app: progId, kind: progId.indexOf("KWPP") >= 0 ? "wps" : "powerpoint" };
      }
      runtimeProbe.set(progId, { ok: false, at: Date.now() });
    }
    return { ok: false, error: "未检测到 WPS 演示或 MS PowerPoint（KWPP.Application / PowerPoint.Application）" };
  },

  /** 新建演示文稿 */
  async create(pptName, title) {
    const name = String(pptName || "ppt1").trim() || "ppt1";
    const progId = (await pickProgId()) || "KWPP.Application";
    const t = String(title || "").replace(/"/g, '""');
    const r = await runVbs(`
      On Error Resume Next
      Dim app, pres
      Set app = GetObject(, ${q(progId)})
      If Err.Number <> 0 Then
        Err.Clear
        Set app = CreateObject(${q(progId)})
      End If
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_APP": WScript.Quit
      Set pres = app.Presentations.Add
      If Err.Number <> 0 Then WScript.Echo "FAIL:ADD " & Err.Description: WScript.Quit
      app.Visible = True
      ${t ? `
      If pres.Slides.Count = 0 Then pres.Slides.Add 1, 1
      On Error Resume Next
      pres.Slides(1).Shapes.Title.TextFrame.TextRange.Text = "${t}"
      ` : ""}
      WScript.Echo "OK:" & pres.Name
    `, 30000);
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    const title1 = String(r.out).slice(3);
    pptSessions.set(name, { progId, title: title1, path: "", kind: progId.indexOf("KWPP") >= 0 ? "wps" : "powerpoint" });
    return { ok: true, name, title: title1, kind: pptSessions.get(name).kind };
  },

  /** 打开演示文稿 */
  async open(pptName, filePath) {
    const name = String(pptName || "ppt1").trim() || "ppt1";
    const p = String(filePath || "").trim();
    if (!p) return { ok: false, error: "演示文稿路径为空" };
    if (!fs.existsSync(p)) return { ok: false, error: "文件不存在: " + p };
    const progId = (await pickProgId()) || "KWPP.Application";
    const r = await runVbs(`
      On Error Resume Next
      Dim app, pres
      Set app = GetObject(, ${q(progId)})
      If Err.Number <> 0 Then
        Err.Clear
        Set app = CreateObject(${q(progId)})
      End If
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_APP": WScript.Quit
      Set pres = app.Presentations.Open(${q(p)})
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description: WScript.Quit
      app.Visible = True
      WScript.Echo "OK:" & pres.Name
    `, 30000);
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    const title = String(r.out).slice(3);
    pptSessions.set(name, { progId, title, path: p, kind: progId.indexOf("KWPP") >= 0 ? "wps" : "powerpoint" });
    return { ok: true, name, title, path: p, kind: pptSessions.get(name).kind };
  },

  /** 保存（空路径=原路径；同路径用 pres.Save 防覆盖框） */
  async save(pptName, outPath) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const p = String(outPath || "").trim();
    const samePath = p && ent.ent.path && path.resolve(p) === path.resolve(ent.ent.path);
    const saveCmd = p && !samePath ? `pres.SaveAs ${q(p)}` : `pres.Save`;
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      ${saveCmd}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    if (p) ent.ent.path = p;
    return { ok: true, path: ent.ent.path || "" };
  },

  /** 另存为（pptx/ppt/pdf） */
  async saveAs(pptName, outPath, format) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const p = String(outPath || "").trim();
    if (!p) return { ok: false, error: "另存路径为空" };
    // ppSaveAsFileType: pptx=24, ppt=1, pdf=32, xps=33
    const fmtMap = { pptx: 24, ppt: 1, pdf: 32, xps: 33 };
    const fmt = fmtMap[String(format || "").toLowerCase()];
    const saveCmd = fmt == null ? `pres.SaveAs ${q(p)}` : `pres.SaveAs ${q(p)}, ${fmt}`;
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      ${saveCmd}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 60000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    ent.ent.path = p;
    return { ok: true, path: p, format: format || "" };
  },

  /** 关闭 */
  async close(pptName, save) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      ${save ? "pres.Save" : "pres.Saved = True"}
      pres.Close
      WScript.Echo "OK"
    `, { timeout: 15000 });
    pptSessions.delete(ent.name);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true };
  },

  /* ── P1 · 内容 ── */

  /** 加幻灯片（layout: 1=标题 2=标题内容 7=空白 …ppSlideLayout） */
  async addSlide(pptName, layout, title, content) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const lay = Number(layout) || 1;
    const t = String(title == null ? "" : title).replace(/"/g, '""');
    const c = String(content == null ? "" : content).replace(/"/g, '""');
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim sld, idx
      idx = pres.Slides.Count + 1
      Set sld = pres.Slides.Add(idx, ${lay})
      If Err.Number <> 0 Then WScript.Echo "FAIL:ADD " & Err.Description: WScript.Quit
      ${t ? `On Error Resume Next
      sld.Shapes.Title.TextFrame.TextRange.Text = "${t}"` : ""}
      ${c ? `
      On Error Resume Next
      If sld.Shapes.Placeholders.Count >= 2 Then
        sld.Shapes.Placeholders(2).TextFrame.TextRange.Text = "${c}"
      End If` : ""}
      WScript.Echo "OK:" & idx
    `, { timeout: 30000 });
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, index: parseInt(String(r.out).slice(3), 10), detail: `已添加第 ${String(r.out).slice(3)} 页幻灯片` };
  },

  /** 设置指定页文本（slide=页码，title/content） */
  async setText(pptName, slide, title, content) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const idx = Number(slide) || 1;
    const t = String(title == null ? "" : title).replace(/"/g, '""');
    const c = String(content == null ? "" : content).replace(/"/g, '""');
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim sld
      If ${idx} > pres.Slides.Count Or ${idx} < 1 Then WScript.Echo "FAIL:页码无效": WScript.Quit
      Set sld = pres.Slides(${idx})
      ${t ? `sld.Shapes.Title.TextFrame.TextRange.Text = "${t}"` : ""}
      ${c ? `If sld.Shapes.Placeholders.Count >= 2 Then
        sld.Shapes.Placeholders(2).TextFrame.TextRange.Text = "${c}"
      End If` : ""}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `第 ${idx} 页文本已设置` };
  },

  /** 读指定页文本（title|content） */
  async readText(pptName, slide) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const idx = Number(slide) || 0;
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim sld, ttl, bod
      ttl = ""
      bod = ""
      ${idx > 0 ? `
      If ${idx} > pres.Slides.Count Then WScript.Echo "FAIL:页码无效": WScript.Quit
      Set sld = pres.Slides(${idx})
      If sld.Shapes.HasTitle Then ttl = sld.Shapes.Title.TextFrame.TextRange.Text
      If sld.Shapes.Placeholders.Count >= 2 Then bod = sld.Shapes.Placeholders(2).TextFrame.TextRange.Text
      ` : `
      Dim i
      For i = 1 To pres.Slides.Count
        Set sld = pres.Slides(i)
        If sld.Shapes.HasTitle Then ttl = ttl & sld.Shapes.Title.TextFrame.TextRange.Text & vbCr
      Next
      `}
      WScript.Echo "OK:" & ttl & "|" & bod
    `, { timeout: 30000 });
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    const parts = String(r.out).slice(3).split("|");
    return {
      ok: true,
      title: parts[0] || "",
      content: parts.slice(1).join("|") || "",
      text: (parts[0] || "") + "\n" + (parts.slice(1).join("|") || ""),
    };
  },

  /** 插图片到指定页 */
  async insertImage(pptName, slide, imgPath, left, top, width, height) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const p = String(imgPath || "").trim();
    if (!p || !fs.existsSync(p)) return { ok: false, error: "图片不存在: " + p };
    const idx = Number(slide) || 1;
    const l = Number(left) || 100;
    const t = Number(top) || 100;
    const w = Number(width) || 240;
    const h = Number(height) || 180;
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim sld
      If ${idx} > pres.Slides.Count Or ${idx} < 1 Then WScript.Echo "FAIL:页码无效": WScript.Quit
      Set sld = pres.Slides(${idx})
      sld.Shapes.AddPicture ${q(p)}, False, True, ${l}, ${t}, ${w}, ${h}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `第 ${idx} 页已插入图片 ${w}×${h}` };
  },

  /* ── P2 · 版式（表格/图表/项目符号/设计模板/背景）── */

  /** 插表格（rows×cols，data 为「a,b,c;…」分号分行） */
  async addTable(pptName, slide, rows, cols, data, left, top, width, height) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const idx = Number(slide) || 1;
    const rn = Math.max(1, Number(rows) || 2);
    const cn = Math.max(1, Number(cols) || 2);
    const l = Number(left) || 80;
    const t = Number(top) || 120;
    const w = Number(width) || 500;
    const h = Number(height) || 240;
    const raw = String(data == null ? "" : data).replace(/"/g, '""');
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim sld, tbl, r, c, lines, cells, n
      If ${idx} > pres.Slides.Count Or ${idx} < 1 Then WScript.Echo "FAIL:页码无效": WScript.Quit
      Set sld = pres.Slides(${idx})
      Set tbl = sld.Shapes.AddTable(${rn}, ${cn}, ${l}, ${t}, ${w}, ${h})
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description: WScript.Quit
      If "${raw}" <> "" Then
        lines = Split("${raw}", ";")
        For r = 0 To UBound(lines)
          If r + 1 <= ${rn} Then
            cells = Split(lines(r), ",")
            For c = 0 To UBound(cells)
              If c + 1 <= ${cn} Then
                tbl.Table.Cell(r + 1, c + 1).Shape.TextFrame.TextRange.Text = Trim(cells(c))
              End If
            Next
          End If
        Next
      End If
      WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `第 ${idx} 页已插入 ${rn}×${cn} 表格` };
  },

  /** 插图表（type: column/line/pie/bar/area/doughnut；data 为「a,1;b,2」标签,值 分号分行） */
  async addChart(pptName, slide, type, data, left, top, width, height) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const idx = Number(slide) || 1;
    // xlChartType: column=51 line=65 pie=5 bar=57 area=78 doughnut=-4120
    const typeMap = { column: 51, line: 65, pie: 5, bar: 57, area: 78, doughnut: -4120 };
    const ct = typeMap[String(type || "column").toLowerCase()] || 51;
    const l = Number(left) || 120;
    const t = Number(top) || 120;
    const w = Number(width) || 420;
    const h = Number(height) || 280;
    const raw = String(data == null ? "" : data).replace(/"/g, '""');
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim sld, shp, ch, ws, lines, pair, i, n
      If ${idx} > pres.Slides.Count Or ${idx} < 1 Then WScript.Echo "FAIL:页码无效": WScript.Quit
      Set sld = pres.Slides(${idx})
      Set shp = sld.Shapes.AddChart(${ct}, ${l}, ${t}, ${w}, ${h})
      If Err.Number <> 0 Then WScript.Echo "FAIL:CHART " & Err.Number & " " & Err.Description: WScript.Quit
      Set ch = shp.Chart
      ' 填充数据：标签,值;标签,值
      If "${raw}" <> "" Then
        On Error Resume Next
        ch.ChartData.Activate
        Set ws = ch.ChartData.Workbook.Worksheets(1)
        ws.Cells.Clear
        ws.Cells(1, 1).Value = "类别"
        ws.Cells(1, 2).Value = "值"
        lines = Split("${raw}", ";")
        n = 2
        For i = 0 To UBound(lines)
          pair = Split(lines(i), ",")
          If UBound(pair) >= 1 Then
            ws.Cells(n, 1).Value = Trim(pair(0))
            ws.Cells(n, 2).Value = CDbl(Trim(pair(1)))
            n = n + 1
          End If
        Next
        ch.SetSourceData ws.Range(ws.Cells(1, 1), ws.Cells(n - 1, 2))
        ch.Refresh
      End If
      WScript.Echo "OK"
    `, { timeout: 60000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `第 ${idx} 页已插入${type}图表` };
  },

  /** 项目符号列表（items 用分号/换行分隔） */
  async addBullet(pptName, slide, items) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const idx = Number(slide) || 1;
    const raw = String(items == null ? "" : items).replace(/"/g, '""');
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim sld, shp, txt, lines, i, out
      If ${idx} > pres.Slides.Count Or ${idx} < 1 Then WScript.Echo "FAIL:页码无效": WScript.Quit
      Set sld = pres.Slides(${idx})
      lines = Split(Replace("${raw}", ";", vbCr), vbCr)
      out = ""
      For i = 0 To UBound(lines)
        If Trim(lines(i)) <> "" Then out = out & Trim(lines(i)) & vbCr
      Next
      If sld.Shapes.Placeholders.Count >= 2 Then
        Set shp = sld.Shapes.Placeholders(2)
      Else
        Set shp = sld.Shapes.AddTextbox(1, 80, 120, 500, 300)
      End If
      shp.TextFrame.TextRange.Text = out
      shp.TextFrame.TextRange.ParagraphFormat.Bullet.Visible = True
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `第 ${idx} 页已插入项目符号列表` };
  },

  /** 改版式（1=标题 2=标题内容 7=空白 …ppSlideLayout） */
  async setLayout(pptName, slide, layout) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const idx = Number(slide) || 1;
    const lay = Number(layout) || 1;
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      If ${idx} > pres.Slides.Count Or ${idx} < 1 Then WScript.Echo "FAIL:页码无效": WScript.Quit
      pres.Slides(${idx}).Layout = ${lay}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `第 ${idx} 页版式已设为 ${lay}` };
  },

  /** 应用设计模板（.potx/.pptx 模板文件） */
  async applyDesign(pptName, templatePath) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const p = String(templatePath || "").trim();
    if (!p || !fs.existsSync(p)) return { ok: false, error: "模板文件不存在: " + p };
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      pres.ApplyTemplate ${q(p)}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: "设计模板已应用" };
  },

  /** 背景色（RGB 十进制，如 0x3366FF=3368639） */
  async background(pptName, slide, rgb) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const idx = Number(slide) || 1;
    const color = Number(rgb) || 0;
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim sld
      If ${idx} > pres.Slides.Count Or ${idx} < 1 Then WScript.Echo "FAIL:页码无效": WScript.Quit
      Set sld = pres.Slides(${idx})
      sld.FollowMasterBackground = False
      sld.Background.Fill.Solid
      sld.Background.Fill.ForeColor.RGB = ${color}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `第 ${idx} 页背景色已设置` };
  },

  /** 标题页（layout 1：大标题+副标题） */
  async addTitle(pptName, title, subtitle) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const t = String(title == null ? "" : title).replace(/"/g, '""');
    const st = String(subtitle == null ? "" : subtitle).replace(/"/g, '""');
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim sld, idx
      idx = pres.Slides.Count + 1
      Set sld = pres.Slides.Add(idx, 1)
      If Err.Number <> 0 Then WScript.Echo "FAIL:ADD " & Err.Description: WScript.Quit
      On Error Resume Next
      sld.Shapes.Title.TextFrame.TextRange.Text = "${t}"
      If sld.Shapes.Placeholders.Count >= 2 Then
        sld.Shapes.Placeholders(2).TextFrame.TextRange.Text = "${st}"
      End If
      WScript.Echo "OK:" & idx
    `, { timeout: 30000 });
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, index: parseInt(String(r.out).slice(3), 10), detail: `已添加标题页（第 ${String(r.out).slice(3)} 页）` };
  },

  /* ── P3 · 导出与放映 ── */

  /** 导出 PDF */
  async toPdf(pptName, outPath) {
    return this.saveAs(pptName, outPath, "pdf");
  },

  /** 格式转换（pptx↔ppt/pdf） */
  async convert(pptName, outPath, format) {
    return this.saveAs(pptName, outPath, format);
  },

  /** 导出每页为 PNG 图片 */
  async exportImages(pptName, outDir, prefix) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const dir = String(outDir || "").trim();
    if (!dir) return { ok: false, error: "输出目录为空" };
    fs.mkdirSync(dir, { recursive: true });
    const pre = String(prefix || "slide").replace(/[\\/:*?"<>|]/g, "_");
    const dirEsc = String(dir).replace(/"/g, '""');
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim i, p, n
      n = 0
      For i = 1 To pres.Slides.Count
        p = "${dirEsc}" & "\\" & "${pre}" & "_" & i & ".png"
        pres.Slides(i).Export p, "PNG"
        If Err.Number = 0 Then n = n + 1
        Err.Clear
      Next
      WScript.Echo "OK:" & n
    `, { timeout: 60000 });
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    const count = parseInt(String(r.out).slice(3), 10) || 0;
    // 收集生成的文件
    const files = [];
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.startsWith(pre + "_") && /\.png$/i.test(f)) {
          const p = path.join(dir, f);
          files.push({ path: p, size: fs.statSync(p).size });
        }
      }
    } catch (_) {}
    return { ok: true, count, files, detail: `已导出 ${count} 页 PNG` };
  },

  /** 开始放映 */
  async slideshow(pptName, fromSlide) {
    const ent = this.resolvePpt(pptName);
    if (!ent.ok) return ent;
    const from = Number(fromSlide) || 1;
    const r = await attachPres(ent.ent, `
      On Error Resume Next
      Dim ss
      Set ss = pres.SlideShowSettings
      ss.StartingSlide = ${from}
      ss.EndingSlide = pres.Slides.Count
      ss.Run
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, { timeout: 30000 });
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: `放映中（从第 ${from} 页）` };
  },

  /** 停止放映 */
  async slideshowStop() {
    const r = await runVbs(`
      On Error Resume Next
      Dim app, w
      Set app = GetObject(, "KWPP.Application")
      If Err.Number <> 0 Then Err.Clear: Set app = GetObject(, "PowerPoint.Application")
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_APP": WScript.Quit
      If app.SlideShowWindows.Count > 0 Then
        app.SlideShowWindows(1).View.Exit
        WScript.Echo "OK"
      Else
        WScript.Echo "OK:NONE"
      End If
    `, 15000);
    if (!r.ok || !String(r.out).startsWith("OK")) return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: String(r.out).slice(3) === "NONE" ? "无进行中的放映" : "放映已停止" };
  },

  /* ── 运维 ── */

  async killOffice() {
    const cleared = pptSessions.size;
    pptSessions.clear();
    const { spawnSync } = require("child_process");
    let killed = 0;
    try {
      const r = spawnSync("powershell.exe", [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(wps|wpp|et|excel|word|powerpnt|wpscloudsvr|wpsprint|wpsoffice|ksolaunch)\\.exe$' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }",
      ], { timeout: 15000, windowsHide: true, encoding: "utf8" });
      killed = ((r && r.stdout) || "").split(/\r?\n/).filter((x) => /^\d+$/.test(x.trim())).length;
    } catch (_) {}
    return { ok: true, killed, cleared, detail: `进程 ${killed} 个 · 会话 ${cleared} 个` };
  },

  listPpts() {
    const out = [];
    for (const [k, v] of pptSessions.entries()) {
      if (k.startsWith("__app_")) {
        out.push({ name: k.slice(6), kind: v.kind, progId: v.progId, type: "app" });
      } else {
        out.push({ name: k, kind: v.kind, progId: v.progId, title: v.title, path: v.path, type: "ppt" });
      }
    }
    return out;
  },

  resolvePpt(pptName) {
    const keys = [...pptSessions.keys()].filter((k) => !k.startsWith("__app_"));
    const name = String(pptName || "").trim();
    if (!name) {
      return {
        ok: false,
        error: keys.length
          ? `请显式指定演示文稿变量（当前：${keys.join(", ")}）`
          : "未打开演示文稿：请先执行「📽 新建/打开演示文稿」",
      };
    }
    const ent = pptSessions.get(name);
    if (!ent || name.startsWith("__app_")) {
      return {
        ok: false,
        error: keys.length
          ? `演示文稿「${name}」未打开：请检查「打开/新建演示文稿」的变量名是否为 ${name}（当前：${keys.join(", ")}）`
          : `演示文稿「${name}」未打开：请先执行「📽 打开演示文稿」并将变量名设为 ${name}`,
      };
    }
    return { ok: true, name, ent };
  },

  clearSessions() {
    const n = pptSessions.size;
    pptSessions.clear();
    return { ok: true, cleared: n };
  },
};

module.exports = { PptAppEngine };
