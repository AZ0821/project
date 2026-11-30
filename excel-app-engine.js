/* ═══════════════════════════════════════════════════════
   E4 · Excel/WPS 应用引擎（COM 自动探测）
   - 优先 Excel.Application，回退 KET.Application（WPS 表格）
   - 句柄表：app 变量 → { app, wb, kind }
   - 用 child_process 跑 cscript/vbs 避免 Electron COM 限制
   ═══════════════════════════════════════════════════════ */
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const appSessions = new Map(); // appName → { app: progId, wb, path, kind }

/** 列字母→数字（A=1, B=2, ... AA=27） */
function colToNum(col) {
  let n = 0;
  for (const ch of String(col).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
/** 数字→列字母（1=A, 2=B, 27=AA） */
function numToCol(n) {
  let s = "";
  while (n > 0) { n--; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); }
  return s;
}

/** cscript stdout 按 ANSI(GBK/936) 输出——必须 GBK 解码，否则中文读回乱码 */
function decodeCscript(buf) {
  if (!buf || !buf.length) return "";
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  try { return new TextDecoder("gbk").decode(b); } catch (_) {
    try { return new TextDecoder("gb2312").decode(b); } catch (_) {
      return b.toString("utf8");
    }
  }
}

function runVbs(script, timeoutMs) {
  return new Promise((resolve) => {
    const tmp = path.join(os.tmpdir(), "cyagent-com-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6) + ".vbs");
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
        try { fs.unlinkSync(tmp); } catch (_) {}
        const out = decodeCscript(stdout);
        const line = (out.split(/\r?\n/).find((l) => /^(OK|FAIL)/.test(l.trim())) || "").trim();
        if (line) return resolve({ ok: true, out: line });
        if (err) return resolve({ ok: false, error: (decodeCscript(stderr) || err.message || "").trim().slice(0, 200) });
        resolve({ ok: true, out: out.trim() });
      }
    );
    // P1-4：超时 kill 后回调不触发 → 兜底清理
    setTimeout(() => { try { fs.unlinkSync(tmp); } catch (_) {} }, (timeoutMs || 30000) + 5000);
  });
}

/** 探测缓存：progId → { available, at }。
 *  不用 CreateObject 做首选探测——未装的 Excel.Application 会 DCOM 空等；
 *  也不用 VBS RegRead 读 HKCR——WPS 是 32 位 COM（LocalServer32 在 WOW6432Node），64 位视图读不到。
 *  改走 reg.exe 查 ProgID→CLSID→LocalServer32/InprocServer32，且要求真实文件存在。
 *  Excel 本机只有 .NET Interop 空壳（Assembly=、无真实 EXE）→ 判不可用。 */
const probeCache = new Map();
const PROBE_TTL = 5 * 60 * 1000;
const { spawnSync } = require("child_process");

function regQuery(key) {
  try {
    const r = spawnSync("reg", ["query", key], { encoding: "utf8", timeout: 5000, windowsHide: true });
    return (r && r.stdout) || "";
  } catch (_) {
    return "";
  }
}

function regClsid(progId) {
  const roots = [
    `HKLM\\SOFTWARE\\Classes\\${progId}\\CLSID`,
    `HKCU\\SOFTWARE\\Classes\\${progId}\\CLSID`,
    `HKLM\\SOFTWARE\\Classes\\WOW6432Node\\${progId}\\CLSID`,
    `HKCU\\SOFTWARE\\Classes\\WOW6432Node\\${progId}\\CLSID`,
  ];
  for (const k of roots) {
    const m = regQuery(k).match(/\{[0-9A-Fa-f-]{36}\}/);
    if (m) return m[0];
  }
  return "";
}

function regServerExe(clsid) {
  const roots = [
    `HKLM\\SOFTWARE\\Classes\\WOW6432Node\\CLSID\\${clsid}\\LocalServer32`,
    `HKLM\\SOFTWARE\\Classes\\CLSID\\${clsid}\\LocalServer32`,
    `HKCU\\SOFTWARE\\Classes\\CLSID\\${clsid}\\LocalServer32`,
    `HKLM\\SOFTWARE\\Classes\\WOW6432Node\\CLSID\\${clsid}\\InprocServer32`,
    `HKLM\\SOFTWARE\\Classes\\CLSID\\${clsid}\\InprocServer32`,
    `HKCU\\SOFTWARE\\Classes\\CLSID\\${clsid}\\InprocServer32`,
  ];
  for (const k of roots) {
    const out = regQuery(k);
    if (!out) continue;
    // .NET Interop 空壳只有 Assembly=，没有真实 server 文件
    if (/Assembly\s+REG_SZ/i.test(out) && !/^\s*\(Default\)\s+REG_SZ\s+\S+\.(exe|dll)/im.test(out)) continue;
    const m = out.match(/REG_SZ\s+(.+)$/m);
    if (!m) continue;
    const raw = m[1].trim();
    const q = raw.match(/"([^"]+)"/);
    const exe = q ? q[1] : (raw.match(/(\S+\.(exe|dll))/i) || [])[1] || raw.split(/\s+/)[0];
    if (!exe || !/\.(exe|dll)$/i.test(exe)) continue;
    // 文件存在 → 可用
    if (fs.existsSync(exe)) return exe;
    // WPS 升级后 LocalServer32 常残留旧版本路径：在同一产品根下搜同名 exe
    const sib = findSiblingExe(exe);
    if (sib) return sib;
    // LocalServer32 有 .exe 路径但文件不在 → 视为不可用（Excel 只剩 excelcnv 的情况）
    if (/LocalServer32/i.test(k)) continue;
    // InprocServer32 真实 dll（非 Interop）也算
    return exe;
  }
  return null;
}

/** WPS 常把 Excel.Application 劫持到 et.exe/wps.exe——识别出来，auto 时优先原生引擎 */
function isWpsShim(progId, exePath) {
  return /Excel\.Application/i.test(String(progId || "")) && /\\(et|wps)\.exe$/i.test(String(exePath || ""));
}

/** 沿产品根目录找同名 exe（兼容 WPS 版本升级后 LocalServer32 路径失效） */
function findSiblingExe(exePath) {
  try {
    const name = path.basename(exePath).toLowerCase();
    // 例：...\WPS Office\12.1.0.16704\office6\wps.exe → 产品根 = ...\WPS Office
    const parts = exePath.split(path.sep);
    for (let i = parts.length - 1; i >= 1; i--) {
      const root = parts.slice(0, i).join(path.sep);
      if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) continue;
      // 产品根下 BFS 三层（版本号目录 / office6 / wps.exe）
      let level = [root];
      for (let d = 0; d < 3 && level.length; d++) {
        const next = [];
        for (const dir of level) {
          let ents = [];
          try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
          for (const e of ents) {
            const p = path.join(dir, e.name);
            if (e.isFile() && e.name.toLowerCase() === name) return p;
            if (e.isDirectory()) next.push(p);
          }
        }
        level = next;
      }
      if (/Office|WPS|Kingsoft|Microsoft/i.test(root)) break;
    }
  } catch (_) {}
  return null;
}

async function probeProgId(progId) {
  const hit = probeCache.get(progId);
  if (hit && Date.now() - hit.at < PROBE_TTL) return hit;

  // 纯注册表探测（零进程）：CreateObject 兜底会留下孤立实例，GetObject 会接到错的实例上
  const clsid = regClsid(progId);
  const server = clsid ? regServerExe(clsid) : null;
  const entry = { available: !!server, server: server || "", shim: isWpsShim(progId, server), at: Date.now() };
  probeCache.set(progId, entry);
  return entry;
}

/** 附着到运行中的实例（GetObject）；没有则新建（CreateObject）——仅 launch 用 */
function attachOrNew(progId, body) {
  return `
    On Error Resume Next
    Dim app
    Set app = GetObject(, "${progId}")
    If Err.Number <> 0 Or app Is Nothing Then
      Err.Clear
      Set app = CreateObject("${progId}")
    End If
    If Err.Number <> 0 Or app Is Nothing Then
      WScript.Echo "FAIL:NO_APP"
      WScript.Quit
    End If
    ${body}
  `;
}

/** 只附着已运行实例，绝不新建——launch 之后的读写/打开/保存都用这个，避免多实例接到错的 */
function attachOnly(progId, body) {
  return `
    On Error Resume Next
    Dim app
    Set app = GetObject(, "${progId}")
    If Err.Number <> 0 Or app Is Nothing Then
      WScript.Echo "FAIL:NO_APP"
      WScript.Quit
    End If
    ${body}
  `;
}

function appGet(name) {
  if (name) return appSessions.get(name) || null;
  const keys = [...appSessions.keys()];
  return keys.length ? appSessions.get(keys[keys.length - 1]) : null;
}

const ExcelAppEngine = {
  appGet: (n) => appGet(n),
  hasSession(n) { return appSessions.has(n); },
  getSession(n) { return appSessions.get(n) || null; },
  /** 启动 Excel / WPS（自动探测） */
  async launch(appName, prefer) {
    const name = appName || "xlapp1";
    let order = ["Excel.Application", "KET.Application"];
    if (prefer === "wps") order = ["KET.Application", "Excel.Application"];
    if (prefer === "excel") order = ["Excel.Application", "KET.Application"];
    const probes = [];
    for (const progId of order) {
      try {
        const p = await probeProgId(progId);
        if (p.available) probes.push({ progId, ...p });
      } catch (_) {}
    }
    if (!prefer || prefer === "auto") {
      probes.sort((a, b) => (a.shim ? 1 : 0) - (b.shim ? 1 : 0));
    }
    const list = probes.length ? probes.map((x) => x.progId) : order;
    const errors = [];
    for (const progId of list) {
      try {
        const r = await runVbs(attachOrNew(progId, `
          On Error Resume Next
          app.Visible = True
          ' 关闭启动时自动生成的空白簿（工作簿1/Book1 等）
          Dim li, lnm
          For li = app.Workbooks.Count To 1 Step -1
            Err.Clear
            lnm = app.Workbooks(li).Name
            If InStr(lnm, "工作簿") = 1 Or InStr(lnm, "Book") = 1 Then
              app.Workbooks(li).Close False
            End If
          Next
          WScript.Echo "OK:${progId}"
        `), 20000);
        if (r.ok && r.out && r.out.startsWith("OK:")) {
          appSessions.set(name, { app: progId, wb: null, path: "", kind: progId.indexOf("KET") >= 0 ? "wps" : "excel" });
          return { ok: true, name, app: progId, kind: progId.indexOf("KET") >= 0 ? "wps" : "excel" };
        }
        errors.push(progId + ": " + (r.out || r.error || "未知"));
      } catch (e) {
        errors.push(progId + ": " + (e && e.message || e));
      }
    }
    return { ok: false, error: "未检测到可用的 Excel/WPS 表格引擎。尝试结果：" + errors.join("; ") };
  },

  /** 应用内打开文件 */
  async openApp(appName, filePath) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "请先用 excel.open 打开工作簿（引擎选 WPS/Excel）" };
    const p = String(filePath || "").replace(/\\/g, "\\\\");
    // 1.12.176: 精确绑定目标文件名
    const targetName = require("path").basename(filePath || "");
    const r = await runVbs(attachOrNew(ent.app, `
      Dim wb, i, fso, tName, wbNm
      On Error Resume Next
      Set fso = CreateObject("Scripting.FileSystemObject")
      tName = fso.GetFileName("${p}")
      Set wb = app.ActiveWorkbook
      If wb Is Nothing Or wb.Name <> tName Then
        For i = 1 To app.Workbooks.Count
          If app.Workbooks(i).Name = tName Then
            Set wb = app.Workbooks(i)
            Exit For
          End If
        Next
      End If
      If wb Is Nothing Then
        Err.Clear
        Set wb = app.Workbooks.Open("${p}")
      End If
      If wb Is Nothing Then
        Err.Clear
        Set wb = app.Workbooks.Add
        wb.SaveAs "${p}"
      End If
      If wb Is Nothing Then
        WScript.Echo "FAIL:OPEN_FAILED"
      ElseIf wb.Name <> tName Then
        WScript.Echo "FAIL:MISMATCH:" & wb.Name & " vs " & tName
      Else
        app.Visible = True
        wb.Activate
        For i = app.Workbooks.Count To 1 Step -1
          Err.Clear
          wbNm = app.Workbooks(i).Name
          If wbNm <> tName Then
            If InStr(wbNm, "工作簿") = 1 Or InStr(wbNm, "Book") = 1 Then
              app.Workbooks(i).Close False
            End If
          End If
        Next
        WScript.Echo "OK:" & wb.Name
      End If
    `), 15000);
    if (!r.ok || !String(r.out).startsWith("OK:")) {
      return { ok: false, error: "打开文件失败：" + ((r && r.out) || r.error || "VBS 执行异常") };
    }
    ent.wb = targetName;
    ent.path = filePath;
    // 读取工作表列表
    let sheets = [];
    // 重试 3 次读取工作表（WPS 刚打开时可能未就绪）
    for (let si = 0; si < 3 && (!sheets.length || sheets.length === 1); si++) {
      if (si > 0) await new Promise(r => setTimeout(r, 800));
      try {
        const sr = await runVbs(attachOnly(ent.app, `
          Dim wb, i, sList, cnt
          On Error Resume Next
          Set wb = app.ActiveWorkbook
          If wb Is Nothing Then Set wb = app.Workbooks("${targetName.replace(/"/g, '""')}")
          If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
          sList = ""
          cnt = 0
          On Error Resume Next
          cnt = wb.Worksheets.Count
          If cnt = 0 Then cnt = wb.Sheets.Count
          On Error GoTo 0
          For i = 1 To cnt
            If sList <> "" Then sList = sList & "|"
            On Error Resume Next
            Dim nm: nm = ""
            nm = wb.Worksheets(i).Name
            If Err.Number <> 0 Then Err.Clear: nm = wb.Sheets(i).Name
            On Error GoTo 0
            sList = sList & nm
          Next
          WScript.Echo "OK:" & sList
        `), 10000);
        if (sr.ok && String(sr.out).startsWith("OK:")) {
          const parsed = String(sr.out).slice(3).split("|").filter(Boolean);
          if (parsed.length > sheets.length) sheets = parsed;
        }
      } catch (_) {}
    }
    if (!sheets.length) sheets = ["Sheet1"];
    ent.sheets = sheets;
    return { ok: true, name: ent.wb, path: filePath, kind: ent.kind, sheets };
  },

  /** 读活动工作簿单元格 */
  async readApp(appName, sheet, cell) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "请先用 excel.open 打开工作簿（引擎选 WPS/Excel）" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      On Error Resume Next
      Set wb = app.Workbooks("${wbName}")
      On Error GoTo 0
      If wb Is Nothing Then Set wb = app.ActiveWorkbook
      If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${sheet || "Sheet1"}")
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_SHEET": WScript.Quit
      WScript.Echo "OK:" & ws.Range("${cell || "A1"}").Value2
    `), 15000);
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, value: String(r.out).slice(3), sheet, cell };
  },

  /** 写活动工作簿单元格（= 开头当公式；无工作簿时自动新建，对齐文件引擎默认） */
  async writeApp(appName, sheet, cell, value) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "请先用 excel.open 打开工作簿（引擎选 WPS/Excel）" };
    const v = value == null ? "" : String(value);
    const isFormula = v.startsWith("=");
    const assign = isFormula ? `.Formula = "${v.replace(/"/g, '""')}"` : `.Value = "${v.replace(/"/g, '""')}"`;
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      On Error Resume Next
      Set wb = app.Workbooks("${wbName}")
      On Error GoTo 0
      If wb Is Nothing Then Set wb = app.ActiveWorkbook
      If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${sheet || "Sheet1"}")
      If Err.Number <> 0 Then
        Err.Clear
        Set ws = wb.Worksheets.Add
        ws.Name = "${sheet || "Sheet1"}"
      End If
      ws.Range("${cell || "A1"}")${assign}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 15000);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, sheet, cell, value: v };
  },

  /** 批量写入工作簿（COM 引擎版 writeRows） */
  async writeRowsApp(appName, sheet, rows, start, hasHeader, headers) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "请先用 excel.open 打开工作簿（引擎选 WPS/Excel）" };
    if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "rows 数组为空" };
    // 计算表头
    const firstRow = rows[0];
    let cols;
    if (headers && headers.length) {
      cols = headers;
    } else if (firstRow && typeof firstRow === "object" && !Array.isArray(firstRow)) {
      cols = Object.keys(firstRow);
    } else if (Array.isArray(firstRow)) {
      cols = firstRow.map((_, i) => "列" + (i + 1));
    } else {
      cols = ["值"];
    }
    // 行数据 → 二维数组
    const data = [];
    if (hasHeader) data.push(cols);
    for (const row of rows) {
      if (Array.isArray(row)) {
        data.push(row.map((v) => (v == null ? "" : String(v))));
      } else if (row && typeof row === "object") {
        data.push(cols.map((c) => (row[c] == null ? "" : String(row[c]))));
      } else {
        data.push([row == null ? "" : String(row)]);
      }
    }
    const rowsN = data.length, colsN = cols.length;
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    // 解析起始单元格
    const m = String(start || "A1").match(/^([A-Z]+)(\d+)$/i);
    const startCol = m ? colToNum(m[1]) : 1;
    const startRow = m ? parseInt(m[2]) : 1;
    const endCol = numToCol(startCol + colsN - 1);
    const endRow = startRow + rowsN - 1;
    const rangeStr = `${numToCol(startCol)}${startRow}:${endCol}${endRow}`;
    // VBS 构建二维数组写入
    const cellArr = data.map((row) => row.map((v) => {
      const sv = (v == null || v === "null" || v === "undefined") ? "" : String(v);
      return '"' + sv.replace(/"/g, '""') + '"';
    }).join(",")).map((r) => "Array(" + r + ")").join(",");
    const vbs = `
      Dim wb, ws, arr, r, c
      On Error Resume Next
      Set wb = app.Workbooks("${wbName}")
      On Error GoTo 0
      If wb Is Nothing Then Set wb = app.ActiveWorkbook
      If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet || "Sheet1").replace(/"/g, '""')}")
      If Err.Number <> 0 Then
        Err.Clear
        Set ws = wb.Worksheets.Add
        ws.Name = "${(sheet || "Sheet1").replace(/"/g, '""')}"
      End If
      Dim data(${rowsN - 1}, ${colsN - 1})
      Dim raw: raw = Array(${cellArr})
      For r = 0 To ${rowsN - 1}
        For c = 0 To ${colsN - 1}
          data(r, c) = raw(r)(c)
        Next
      Next
      ws.Range("${rangeStr}").Value = data
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK:${rowsN}"
    `;
    const r = await runVbs(attachOnly(ent.app, vbs), 30000);
    if (!r.ok || !String(r.out || "").startsWith("OK")) return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, sheet: sheet || "Sheet1", rows: rowsN, endRow };
  },

  /** 保存活动工作簿 */
  async saveApp(appName, outPath) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "请先用 excel.open 打开工作簿（引擎选 WPS/Excel）" };
    const p = outPath ? String(outPath).replace(/\\/g, "\\\\") : "";
    // 同路径另存会触发 WPS 覆盖确认框（挂死 cscript）——同路径改用 wb.Save
    const samePath = outPath && ent.path && path.resolve(String(outPath)) === path.resolve(String(ent.path));
    const saveCmd = p && !samePath ? `wb.SaveAs "${p}"` : "wb.Save";
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb
      Set wb = app.ActiveWorkbook
      If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      ${saveCmd}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 15000);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, path: outPath || ent.path };
  },

  /** 关闭 */
  async closeApp(appName, save) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未启动" };
    const r = await runVbs(attachOnly(ent.app, `
      If Not app.ActiveWorkbook Is Nothing Then
        ${save ? "app.ActiveWorkbook.Save" : "app.ActiveWorkbook.Saved = True"}
      End If
      app.Quit
      WScript.Echo "OK"
    `), 15000);
    appSessions.delete(appName || [...appSessions.keys()].pop());
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: r.out };
  },

  /* ═══════════ XL-P1b · 公式重算 / 导出 PDF（COM）═══════════ */

  /** 立即重算全部公式 */
  async calcNow(appName) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "请先用 excel.open 打开工作簿（引擎选 WPS/Excel）" };
    const r = await runVbs(attachOnly(ent.app, `
      app.CalculateFull
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 30000);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, detail: "公式已重算" };
  },

  /** 导出活动工作簿为 PDF */
  async toPdf(appName, outPath) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "请先用 excel.open 打开工作簿（引擎选 WPS/Excel）" };
    const p = String(outPath || "").trim();
    if (!p) return { ok: false, error: "PDF 输出路径为空" };
    const esc = p.replace(/\\/g, "\\\\").replace(/"/g, '""');
    // xlTypePDF = 0；ExportAsFixedFormat 在 WPS/Excel 均可用
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb
      Set wb = app.ActiveWorkbook
      If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      On Error Resume Next
      wb.ExportAsFixedFormat 0, "${esc}"
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `), 60000);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, path: p };
  },


  /** 读区域（返回二维数组） */
  async readRangeApp(appName, sheet, range) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws, rg, rows, cols, r, c, out
      On Error Resume Next
      Set wb = app.Workbooks("${wbName}")
      On Error GoTo 0
      If wb Is Nothing Then Set wb = app.ActiveWorkbook
      If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_SHEET": WScript.Quit
      Set rg = ws.Range("${(range||"A1").replace(/"/g,'""')}")
      rows = rg.Rows.Count: cols = rg.Columns.Count
      ReDim data(rows-1, cols-1)
      For r = 0 To rows-1
        For c = 0 To cols-1
          data(r, c) = rg.Cells(r+1, c+1).Text
        Next
      Next
      out = ""
      For r = 0 To rows-1
        For c = 0 To cols-1
          If c > 0 Then out = out & Chr(1)
          out = out & Replace(data(r, c), Chr(1), " ")
        Next
        out = out & Chr(2)
      Next
      WScript.Echo "OK:" & rows & Chr(3) & cols & Chr(3) & out
    `), 20000);
    if (!r.ok || !String(r.out||"").startsWith("OK:")) return { ok: false, error: (r&&r.out)||r.error };
    const parts = String(r.out).substring(3).split("\x03");
    const nRows = parseInt(parts[0])||0, nCols = parseInt(parts[1])||0;
    const raw = parts.slice(2).join("\x03");
    const rowsData = raw.split("\x02").filter(Boolean).map(row => row.split("\x01"));
    return { ok: true, rows: rowsData, rowCount: nRows, colCount: nCols };
  },

  /** 写区域（二维数组） */
  async writeRangeApp(appName, sheet, range, data) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    if (!Array.isArray(data) || !data.length) return { ok: false, error: "data 为空" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const rowsN = data.length, colsN = Array.isArray(data[0]) ? data[0].length : 1;
    // 解析起始单元格
    const m = String(range || "A1").match(/^([A-Z]+)(\d+)$/i);
    const startCol = m ? colToNum(m[1]) : 1;
    const startRow = m ? parseInt(m[2]) : 1;
    // 逐格写入（WPS 兼容性最好）
    const cellWrites = [];
    for (let r = 0; r < rowsN; r++) {
      const row = Array.isArray(data[r]) ? data[r] : [data[r]];
      for (let c = 0; c < Math.min(row.length, colsN); c++) {
        const v = (row[c] == null || row[c] === "null" || row[c] === "undefined") ? "" : String(row[c]);
        const colName = numToCol(startCol + c);
        const rowNum = startRow + r;
        cellWrites.push(`
        ws.Range("${colName}${rowNum}").Value = "${v.replace(/"/g, '""')}"`);
      }
    }
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      On Error Resume Next
      Set wb = app.ActiveWorkbook
      If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      If Err.Number <> 0 Then
        Err.Clear
        Set ws = wb.Worksheets.Add
        ws.Name = "${(sheet||"Sheet1").replace(/"/g,'""')}"
      End If
      On Error GoTo 0
      ${cellWrites.join('\n')}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 60000);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r&&r.out)||r.error };
    const endAddr = numToCol(startCol + colsN - 1) + (startRow + rowsN - 1);
    return { ok: true, rows: rowsN, cols: colsN, sheet: sheet || "Sheet1", endAddr };
  },

  /** 清除区域 */
  async clearApp(appName, sheet, range) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      ws.Range("${(range||"").replace(/"/g,'""')}").Clear
      WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 新建工作表 */
  async addSheetApp(appName, name) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Dim ws: Set ws = wb.Worksheets.Add
      ws.Name = "${(name||"Sheet").replace(/"/g,'""')}"
      WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true, name } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 重命名工作表 */
  async renameSheetApp(appName, oldName, newName) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      wb.Worksheets("${(oldName||"").replace(/"/g,'""')}").Name = "${(newName||"").replace(/"/g,'""')}"
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 删除工作表 */
  async deleteSheetApp(appName, name) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Application.DisplayAlerts = False
      wb.Worksheets("${(name||"").replace(/"/g,'""')}").Delete
      Application.DisplayAlerts = True
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 列出工作表 */
  async listSheetsApp(appName) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, i, out
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      out = ""
      For i = 1 To wb.Worksheets.Count
        If i > 1 Then out = out & Chr(1)
        out = out & wb.Worksheets(i).Name
      Next
      WScript.Echo "OK:" & out
    `), 10000);
    if (!r.ok || !String(r.out||"").startsWith("OK:")) return { ok: false, error: (r&&r.out)||r.error };
    return { ok: true, sheets: String(r.out).substring(3).split("\x01") };
  },

  /** 查找单元格 */
  async findApp(appName, sheet, what, opts) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const matchCase = opts && opts.matchCase ? "True" : "False";
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws, f, addr, out
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      Set f = ws.Cells.Find("${(what||"").replace(/"/g,'""')}", -4163, 2, ${matchCase})
      If f Is Nothing Then WScript.Echo "OK:": WScript.Quit
      addr = f.Address: out = f.Text & Chr(3) & addr
      WScript.Echo "OK:" & out
    `), 10000);
    if (!r.ok || !String(r.out||"").startsWith("OK:")) return { ok: false, error: (r&&r.out)||r.error };
    const parts = String(r.out).substring(3).split("\x03");
    return { ok: true, found: parts.length > 1, text: parts[0]||"", address: parts[1]||"" };
  },

  /** 查找替换 */
  async findReplaceApp(appName, sheet, find, replace, opts) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const matchCase = opts && opts.matchCase ? "True" : "False";
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws, count
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      count = 0
      ws.Cells.Replace What:="${(find||"").replace(/"/g,'""')}", Replacement:="${(replace||"").replace(/"/g,'""')}", LookAt:=xlPart, MatchCase:=${matchCase}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 30000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 排序 */
  async sortApp(appName, sheet, range, by, order) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const wbName = String(ent.wb || "").replace(/"/g, '""');
    const sortOrder = order === "降序" ? "2" : "1";
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws, rg
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      Set rg = ws.Range("${(range||"").replace(/"/g,'""')}")
      rg.Sort Key1:=rg.Columns("${(by||"A").replace(/"/g,'""')}"), Order1:=${sortOrder}, Header:=xlYes
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 20000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 合并单元格 */
  async mergeApp(appName, sheet, range) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      ws.Range("${(range||"").replace(/"/g,'""')}").Merge
      WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 取消合并 */
  async unmergeApp(appName, sheet, range) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      ws.Range("${(range||"").replace(/"/g,'""')}").UnMerge
      WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 设置样式 */
  async styleApp(appName, sheet, range, opts) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const o = opts || {};
    const cmds = [];
    if (o.bold) cmds.push("rg.Font.Bold = True");
    if (o.italic) cmds.push("rg.Font.Italic = True");
    if (o.size) cmds.push("rg.Font.Size = " + Number(o.size));
    if (o.color) cmds.push("rg.Font.Color = " + (o.color || "0"));
    if (o.fill) cmds.push("rg.Interior.Color = " + (o.fill || "0"));
    if (o.hAlign) { const m = {"左对齐":"-4131","居中":"-4108","右对齐":"-4152"}; if (m[o.hAlign]) cmds.push("rg.HorizontalAlignment = " + m[o.hAlign]); }
    if (o.wrap) cmds.push("rg.WrapText = True");
    if (o.border) cmds.push("rg.Borders.LineStyle = 1");
    if (o.numFmt) cmds.push('rg.NumberFormat = "' + String(o.numFmt).replace(/"/g,'""') + '"');
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws, rg
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      Set rg = ws.Range("${(range||"").replace(/"/g,'""')}")
      ${cmds.join("\n      ")}
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 15000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 读取公式 */
  async readFormulaApp(appName, sheet, cell) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      WScript.Echo "OK:" & ws.Range("${(cell||"A1").replace(/"/g,'""')}").Formula
    `), 10000);
    if (!r.ok || !String(r.out||"").startsWith("OK:")) return { ok: false, error: (r&&r.out)||r.error };
    return { ok: true, formula: String(r.out).substring(3) };
  },

  /** 插入行 */
  async insertRowsApp(appName, sheet, at, count) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      ws.Rows("${at||1}:${(Number(at||1)+Number(count||1)-1)}").Insert
      WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 删除行 */
  async deleteRowsApp(appName, sheet, at, count) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      ws.Rows("${at||1}:${(Number(at||1)+Number(count||1)-1)}").Delete
      WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 行高 */
  async rowHeightApp(appName, sheet, range, height) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      ws.Range("${(range||"").replace(/"/g,'""')}").RowHeight = ${Number(height)||20}
      WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 保护工作表 */
  async protectApp(appName, sheet, password) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      ws.Protect Password:="${(password||"").replace(/"/g,'""')}"
      WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 取消保护 */
  async unprotectApp(appName, sheet, password) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "未打开工作簿" };
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws
      Set wb = app.ActiveWorkbook: If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${(sheet||"Sheet1").replace(/"/g,'""')}")
      ws.Unprotect Password:="${(password||"").replace(/"/g,'""')}"
      WScript.Echo "OK"
    `), 10000);
    return r.ok && r.out === "OK" ? { ok: true } : { ok: false, error: (r&&r.out)||r.error };
  },

  /** 读取行数据（返回对象数组） */
  async readRowsApp(appName, sheet, range, headerRow) {
    const res = await this.readRangeApp(appName, sheet, range);
    if (!res.ok) return res;
    const rows = res.rows || [];
    if (!rows.length) return { ok: true, rows: [], count: 0 };
    const hr = headerRow || 1;
    const headers = rows[hr - 1] || rows[0] || [];
    const dataRows = rows.slice(hr).map(row => {
      const obj = {};
      headers.forEach((h, i) => { obj[String(h||("列"+(i+1)))] = row[i] !== undefined ? row[i] : ""; });
      return obj;
    });
    return { ok: true, rows: dataRows, count: dataRows.length };
  },

  /** CSV 导出 */
  async toCsvApp(appName, sheet, range, outPath) {
    const res = await this.readRangeApp(appName, sheet, range);
    if (!res.ok) return res;
    const csv = (res.rows||[]).map(row => row.map(v => { const s = String(v==null?"":v); return s.includes(",")||s.includes('"')||s.includes("\n") ? '"' + s.replace(/"/g,'""') + '"' : s; }).join(",")).join("\n");
    require("fs").writeFileSync(outPath, "\ufeff" + csv, "utf8");
    return { ok: true, path: outPath, rows: (res.rows||[]).length };
  },

  /** 探测已安装引擎 */
  async detect() {
    const out = [];
    for (const progId of ["Excel.Application", "KET.Application"]) {
      const p = await probeProgId(progId);
      out.push({ progId, available: p.available, server: p.server, shim: p.shim || false });
    }
    return { ok: true, engines: out };
  },

  /** 已启动的应用会话列表（UI 下拉） */
  listApps() {
    return [...appSessions.entries()].map(([k, v]) => ({
      name: k,
      kind: v.kind,
      progId: v.app,
      wb: v.wb || "",
      path: v.path || "",
      sheets: v.sheets || ["Sheet1"],
    }));
  },

  /** 解析应用句柄（显性传参：必须指定 app，不设隐式"当前"兜底） */
  resolveApp(appName) {
    const keys = [...appSessions.keys()];
    const name = String(appName || "").trim();
    if (!name) {
      return {
        ok: false,
        error: keys.length
          ? `请显式指定应用变量（当前：${keys.join(", ")}）`
          : "未启动 Excel/WPS 应用：请先执行「🚀 启动Excel/WPS」",
      };
    }
    const ent = appSessions.get(name);
    if (!ent) {
      return {
        ok: false,
        error: keys.length
          ? `应用「${name}」未启动：请检查「启动Excel/WPS」的应用变量名是否为 ${name}（当前：${keys.join(", ")}）`
          : `应用「${name}」未启动：请先执行「🚀 启动Excel/WPS」并将变量名设为 ${name}`,
      };
    }
    return { ok: true, name, ent };
  },

  /** 清空全部应用会话（进程被杀后句柄失效） */
  clearSessions() {
    const n = appSessions.size;
    appSessions.clear();
    return { ok: true, cleared: n };
  },

  /* ═══════════ E8 · 图表与格式转换（COM）═══════════ */

  /** 在活动工作簿插入图表（柱/条/线/饼/面积/散点） */
  async chart(appName, sheetName, dataRange, type, title, anchorCell) {
    const ent = appGet(appName);
    if (!ent) return { ok: false, error: "请先用 excel.open 打开工作簿（引擎选 WPS/Excel）" };
    // Excel 图表类型常量
    const chartMap = {
      bar: 51,        // xlColumnClustered 柱状
      column: 51,
      columnStacked: 52,
      barHorizontal: 57, // xlBarClustered 条形
      line: 65,       // xlLineMarkers 折线
      linePlain: 4,
      pie: 5,         // xlPie 饼
      area: 78,       // xlArea
      scatter: 74,    // xlXYScatter
      doughnut: -4120,
      radar: -4151,
    };
    const ct = chartMap[type] != null ? chartMap[type] : (Number(type) || 51);
    const rng = String(dataRange || "A1:B4").replace(/"/g, '""');
    const ttl = String(title || "").replace(/"/g, '""');
    const anchor = String(anchorCell || "E2").replace(/"/g, '""');
    const sh = String(sheetName || "Sheet1").replace(/"/g, '""');
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb, ws, co, cht
      Set wb = app.ActiveWorkbook
      If wb Is Nothing Then WScript.Echo "FAIL:NO_WB": WScript.Quit
      Set ws = wb.Worksheets("${sh}")
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_SHEET": WScript.Quit
      Dim anc, L, T
      Set anc = ws.Range("${anchor}")
      L = anc.Left
      T = anc.Top
      Set co = ws.ChartObjects.Add(L, T, 420, 280)
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number: WScript.Quit
      Set cht = co.Chart
      On Error Resume Next
      cht.SetSourceData ws.Range("${rng}")
      cht.ChartType = ${ct}
      ${ttl ? `cht.HasTitle = True: cht.ChartTitle.Text = "${ttl}"` : "cht.HasTitle = False"}
      cht.HasLegend = True
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number Else WScript.Echo "OK"
    `), 20000);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, sheet: sheetName, type, range: dataRange, anchor: anchorCell, title };
  },

  /** 格式转换：xlsx↔xls（COM SaveAs FileFormat） */
  async convert(srcPath, dstPath, format) {
    const src = String(srcPath || "").replace(/\\/g, "\\\\");
    const dst = String(dstPath || "").replace(/\\/g, "\\\\");
    if (!srcPath || !dstPath) return { ok: false, error: "须指定源路径与目标路径" };
    if (!fs.existsSync(String(srcPath))) return { ok: false, error: "源文件不存在: " + srcPath };
    // FileFormat 常量：51=xlsx, 56=xls(97-2003), 5=xls(5.0), 24=csv, 62=xlsb
    const fmtMap = { xlsx: 51, xls: 56, xls5: 5, csv: 24, xlsb: 62 };
    let ff = fmtMap[String(format || "").toLowerCase()] || 0;
    if (!ff) {
      const ext = path.extname(String(dstPath)).toLowerCase();
      ff = ext === ".xls" ? 56 : ext === ".csv" ? 24 : ext === ".xlsb" ? 62 : 51;
    }
    // 用探测到的引擎（无会话时临时起一个，用完关掉）
    let ent = appGet(null);
    let tempApp = false;
    if (!ent) {
      const det = await this.detect();
      const eng = det.engines.find((e) => e.available && !e.shim) || det.engines.find((e) => e.available);
      if (!eng) return { ok: false, error: "未检测到 Excel/WPS，无法转换格式" };
      const lv = await this.launch("xlapp_tmp", eng.progId.indexOf("KET") >= 0 ? "wps" : "excel");
      if (!lv.ok) return { ok: false, error: lv.error };
      ent = appGet("xlapp_tmp");
      tempApp = true;
    }
    const r = await runVbs(attachOnly(ent.app, `
      Dim wb
      Set wb = app.Workbooks.Open("${src}")
      If Err.Number <> 0 Then WScript.Echo "FAIL:OPEN " & Err.Number: WScript.Quit
      wb.SaveAs "${dst}", ${ff}
      If Err.Number <> 0 Then
        WScript.Echo "FAIL:SAVE " & Err.Number
      Else
        wb.Close False
        WScript.Echo "OK"
      End If
    `), 30000);
    if (tempApp) await this.closeApp("xlapp_tmp", false);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error };
    return { ok: true, src: srcPath, dst: dstPath, format: ff };
  },
};

module.exports = { ExcelAppEngine };
