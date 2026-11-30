/* ═══════════════════════════════════════════════════════
   系统引擎（S1：截图 / 剪贴板 / 窗口管理）
   - clipboard 用 Electron clipboard（主进程）
   - 截图/窗口走 PowerShell（System.Drawing / Win32 API）
   ═══════════════════════════════════════════════════════ */
"use strict";

const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFile } = require("child_process");
let electronClipboard = null;
try {
  // Electron 主进程才拿得到；纯 node（测试）走 PowerShell fallback
  const el = require("electron");
  if (el && typeof el.clipboard === "object") electronClipboard = el.clipboard;
} catch (_) {}

/** 执行 PowerShell 脚本文件（UTF-16LE + BOM；输出强制 UTF-8 免 GBK 乱码） */
function runPs(script, timeoutMs) {
  return new Promise((resolve) => {
    const tmp = path.join(os.tmpdir(), "fc-sys-" + Date.now() + ".ps1");
    fs.writeFileSync(tmp, "\ufeff" + script, "utf8");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; & '${tmp}'`],
      { timeout: timeoutMs || 30000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        try {
          fs.unlinkSync(tmp);
        } catch (_) {}
        resolve({ ok: !err, out: String(stdout || "").trim(), err: String(stderr || "").trim(), error: err ? String(err.message) : "" });
      }
    );
  });
}

/** PS 单引号字面量（路径含反斜杠/中文安全） */
function q(s) {
  return "'" + String(s == null ? "" : s).replace(/'/g, "''") + "'";
}

const SysEngine = {
  /* ── 剪贴板 ── */

  /** 复制文本到剪贴板 */
  async clipboardCopy(text) {
    try {
      const s = String(text == null ? "" : text);
      if (electronClipboard) {
        electronClipboard.writeText(s);
        return { ok: true, detail: `已复制 ${s.length} 字` };
      }
      // fallback：PowerShell Set-Clipboard
      const tmp = path.join(os.tmpdir(), "fc-clip-" + Date.now() + ".txt");
      fs.writeFileSync(tmp, s, "utf8");
      const r = await runPs(`Get-Content -Raw -Encoding UTF8 ${q(tmp)} | Set-Clipboard\nWrite-Output "OK"`, 15000);
      try {
        fs.unlinkSync(tmp);
      } catch (_) {}
      if (!r.ok || !r.out.includes("OK")) return { ok: false, error: r.out || r.err || r.error };
      return { ok: true, detail: `已复制 ${s.length} 字` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 读剪贴板文本 */
  async clipboardPaste() {
    try {
      if (electronClipboard) {
        const s = electronClipboard.readText() || "";
        return { ok: true, text: s, detail: `${s.length} 字` };
      }
      const r = await runPs(`[Console]::OutputEncoding=[System.Text.Encoding]::UTF8\nGet-Clipboard -Raw`, 15000);
      if (!r.ok) return { ok: false, error: r.out || r.err || r.error };
      const s = r.out || "";
      return { ok: true, text: s, detail: `${s.length} 字` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /* ── 截图 ── */

  /** 全屏或区域截图（x,y,w,h；空=全屏）→ PNG */
  async screenshot(outPath, rect) {
    try {
      const out = String(outPath || "").trim();
      if (!out) return { ok: false, error: "输出路径为空" };
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const r = rect || {};
      const hasRect = r.w > 0 && r.h > 0;
      const x = Number(r.x) || 0;
      const y = Number(r.y) || 0;
      const w = Number(r.w) || 0;
      const h = Number(r.h) || 0;
      const ps = `
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
${hasRect ? `$x=${x}; $y=${y}; $w=${w}; $h=${h}` : `$x=0; $y=0; $w=$b.Width; $h=$b.Height`}
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size($w, $h)))
$bmp.Save(${q(out)}, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Output ("OK " + (Get-Item ${q(out)}).Length)
`;
      const r2 = await runPs(ps, 20000);
      if (!r2.ok || !r2.out.startsWith("OK")) return { ok: false, error: r2.out || r2.err || r2.error };
      const size = parseInt(r2.out.slice(3), 10) || 0;
      return { ok: true, path: out, size, region: hasRect ? `${x},${y},${w},${h}` : "fullscreen" };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /* ── 窗口管理 ── */

  /** 列出顶层可见窗口 */
  async windowList() {
    const ps = `
Get-Process | Where-Object { $_.MainWindowTitle -ne "" } | ForEach-Object {
  Write-Output ($_.Id.ToString() + "|" + $_.MainWindowTitle)
}
`;
    const r = await runPs(ps, 20000);
    if (!r.ok) return { ok: false, error: r.out || r.err || r.error };
    const items = r.out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.indexOf("|");
        return { pid: parseInt(l.slice(0, i), 10), title: l.slice(i + 1) };
      })
      .filter((x) => x.pid && x.title);
    return { ok: true, items, count: items.length };
  },

  /** 激活窗口（按标题模糊匹配或 PID） */
  async windowActivate(title, pid) {
    const ps = `
$ErrorActionPreference = "Stop"
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32Show {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@
$proc = $null
${pid ? `$proc = Get-Process -Id ${Number(pid) || 0} -ErrorAction SilentlyContinue` : ""}
if ($proc -eq $null) {
  $proc = Get-Process | Where-Object { $_.MainWindowTitle -like ${q("*" + (title || "") + "*")} } | Select-Object -First 1
}
if ($proc -eq $null) { Write-Output "FAIL:NOT_FOUND"; exit }
$h = $proc.MainWindowHandle
if ($h -eq [IntPtr]::Zero) { Write-Output "FAIL:NO_HANDLE"; exit }
if ([Win32Show]::IsIconic($h)) { [Win32Show]::ShowWindow($h, 9) | Out-Null }
[Win32Show]::SetForegroundWindow($h) | Out-Null
Write-Output ("OK " + $proc.Id + " " + $proc.MainWindowTitle)
`;
    const r = await runPs(ps, 20000);
    if (!r.ok || !r.out.startsWith("OK")) return { ok: false, error: r.out === "FAIL:NOT_FOUND" ? "窗口未找到: " + (title || pid) : r.out || r.err || r.error };
    return { ok: true, detail: r.out.slice(3) };
  },

  /** 移动/调整窗口（x,y,w,h；-1 表示不改） */
  async windowResize(title, pid, rect) {
    const r0 = rect || {};
    const x = r0.x == null ? -1 : Number(r0.x);
    const y = r0.y == null ? -1 : Number(r0.y);
    const w = r0.w == null ? -1 : Number(r0.w);
    const h = r0.h == null ? -1 : Number(r0.h);
    const ps = `
$ErrorActionPreference = "Stop"
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32Move {
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$proc = $null
${pid ? `$proc = Get-Process -Id ${Number(pid) || 0} -ErrorAction SilentlyContinue` : ""}
if ($proc -eq $null) {
  $proc = Get-Process | Where-Object { $_.MainWindowTitle -like ${q("*" + (title || "") + "*")} } | Select-Object -First 1
}
if ($proc -eq $null) { Write-Output "FAIL:NOT_FOUND"; exit }
$h = $proc.MainWindowHandle
if ($h -eq [IntPtr]::Zero) { Write-Output "FAIL:NO_HANDLE"; exit }
$rect = New-Object Win32Move+RECT
[Win32Move]::GetWindowRect($h, [ref]$rect) | Out-Null
$nx = if (${x} -lt 0) { $rect.Left } else { ${x} }
$ny = if (${y} -lt 0) { $rect.Top } else { ${y} }
$nw = if (${w} -lt 0) { $rect.Right - $rect.Left } else { ${w} }
$nh = if (${h} -lt 0) { $rect.Bottom - $rect.Top } else { ${h} }
[Win32Move]::MoveWindow($h, $nx, $ny, $nw, $nh, $true) | Out-Null
Write-Output ("OK " + $nx + "," + $ny + "," + $nw + "," + $nh)
`;
    const r = await runPs(ps, 20000);
    if (!r.ok || !r.out.startsWith("OK")) return { ok: false, error: r.out === "FAIL:NOT_FOUND" ? "窗口未找到: " + (title || pid) : r.out || r.err || r.error };
    return { ok: true, rect: r.out.slice(3), detail: `窗口调整为 ${r.out.slice(3)}` };
  },
  /** 关闭窗口 */
  async windowClose(title, pid) {
    const ps = `
$ErrorActionPreference = "Stop"
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32Close {
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
}
"@
$proc = $null
${pid ? `$proc = Get-Process -Id ${Number(pid) || 0} -ErrorAction SilentlyContinue` : ""}
if ($proc -eq $null) {
  $proc = Get-Process | Where-Object { $_.MainWindowTitle -like ${q("*" + (title || "") + "*")} } | Select-Object -First 1
}
if ($proc -eq $null) { Write-Output "FAIL:NOT_FOUND"; exit }
$h = $proc.MainWindowHandle
if ($h -eq [IntPtr]::Zero) { Write-Output "FAIL:NO_HANDLE"; exit }
[Win32Close]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
Write-Output ("OK " + $proc.MainWindowTitle)
`;
    const r = await runPs(ps, 15000);
    if (!r.ok || !String(r.out).startsWith("OK")) return { ok: false, error: r.out === "FAIL:NOT_FOUND" ? "窗口未找到: " + (title || pid) : r.out || r.err || r.error };
    return { ok: true, detail: `已关闭「${r.out.slice(3)}」` };
  },

  /** 窗口状态：minimize/maximize/restore */
  async windowState(title, pid, state) {
    const st = String(state || "minimize").toLowerCase();
    const cmdMap = { minimize: 6, maximize: 3, restore: 9 };
    const nCmd = cmdMap[st] != null ? cmdMap[st] : 6;
    const ps = `
$ErrorActionPreference = "Stop"
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32State {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
$proc = $null
${pid ? `$proc = Get-Process -Id ${Number(pid) || 0} -ErrorAction SilentlyContinue` : ""}
if ($proc -eq $null) {
  $proc = Get-Process | Where-Object { $_.MainWindowTitle -like ${q("*" + (title || "") + "*")} } | Select-Object -First 1
}
if ($proc -eq $null) { Write-Output "FAIL:NOT_FOUND"; exit }
$h = $proc.MainWindowHandle
if ($h -eq [IntPtr]::Zero) { Write-Output "FAIL:NO_HANDLE"; exit }
[Win32State]::ShowWindow($h, ${nCmd}) | Out-Null
Write-Output ("OK " + $proc.MainWindowTitle)
`;
    const r = await runPs(ps, 15000);
    if (!r.ok || !String(r.out).startsWith("OK")) return { ok: false, error: r.out === "FAIL:NOT_FOUND" ? "窗口未找到: " + (title || pid) : r.out || r.err || r.error };
    const label = st === "minimize" ? "最小化" : st === "maximize" ? "最大化" : "还原";
    return { ok: true, detail: `「${r.out.slice(3)}」已${label}` };
  },

  /** 查找窗口（模糊标题 → PID/标题） */
  async windowFind(title) {
    const ps = `
Get-Process | Where-Object { $_.MainWindowTitle -ne "" -and $_.MainWindowTitle -like ${q("*" + (title || "") + "*")} } | Select-Object -First 5 | ForEach-Object {
  Write-Output ($_.Id.ToString() + "|" + $_.MainWindowTitle)
}
`;
    const r = await runPs(ps, 15000);
    if (!r.ok) return { ok: false, error: r.out || r.err || r.error };
    const items = r.out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.indexOf("|");
        return { pid: parseInt(l.slice(0, i), 10), title: l.slice(i + 1) };
      })
      .filter((x) => x.pid && x.title);
    return { ok: true, items, count: items.length, pid: items.length ? items[0].pid : 0, detail: items.length ? `找到 ${items.length} 个（首个 PID=${items[0].pid}）` : "未找到" };
  },

  /** 窗口置顶开关 */
  async windowAlwaysOnTop(title, pid, on) {
    const flag = on !== false && on !== "false" ? 1 : 0;
    const ps = `
$ErrorActionPreference = "Stop"
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32Top {
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
}
"@
$proc = $null
${pid ? `$proc = Get-Process -Id ${Number(pid) || 0} -ErrorAction SilentlyContinue` : ""}
if ($proc -eq $null) {
  $proc = Get-Process | Where-Object { $_.MainWindowTitle -like ${q("*" + (title || "") + "*")} } | Select-Object -First 1
}
if ($proc -eq $null) { Write-Output "FAIL:NOT_FOUND"; exit }
$h = $proc.MainWindowHandle
if ($h -eq [IntPtr]::Zero) { Write-Output "FAIL:NO_HANDLE"; exit }
$HWND_TOPMOST = [IntPtr](-1); $HWND_NOTOPMOST = [IntPtr](-2)
$SWP_NOMOVE = 0x0002; $SWP_NOSIZE = 0x0001
$target = if (${flag} -eq 1) { $HWND_TOPMOST } else { $HWND_NOTOPMOST }
[Win32Top]::SetWindowPos($h, $target, 0, 0, 0, 0, ($SWP_NOMOVE -bor $SWP_NOSIZE)) | Out-Null
Write-Output ("OK " + $proc.MainWindowTitle)
`;
    const r = await runPs(ps, 15000);
    if (!r.ok || !String(r.out).startsWith("OK")) return { ok: false, error: r.out === "FAIL:NOT_FOUND" ? "窗口未找到: " + (title || pid) : r.out || r.err || r.error };
    return { ok: true, detail: `「${r.out.slice(3)}」${flag ? "已置顶" : "已取消置顶"}` };
  },

  /* ── 进程启停（P6）── */

  /** 启动进程（waitExit=true 时等待退出并返回退出码） */
  async processStart(exe, args, opts) {
    const o = opts || {};
    const e = String(exe || "").trim();
    if (!e) return { ok: false, error: "程序路径不能为空" };
    const argStr = String(args == null ? "" : args);
    const wd = o.workDir ? String(o.workDir) : "";
    const argPart = argStr ? ` -ArgumentList ${q(argStr)}` : "";
    const ps = `
$ErrorActionPreference = "Stop"
${wd ? `Set-Location -LiteralPath ${q(wd)}` : ""}
$p = Start-Process -FilePath ${q(e)}${argPart} -PassThru${o.waitExit ? " -Wait" : ""} -WindowStyle Normal
$ex = "0"; $ec = ""
if ($p.HasExited) { $ex = "1"; $ec = [string]$p.ExitCode }
Write-Output ("OK|" + $p.Id + "|" + $ex + "|" + $ec)
`;
    const effectiveTimeout = o.timeoutMs === 0 ? 3600000 : Math.max(5000, Number(o.timeoutMs) || 60000);
    const r = await runPs(ps, effectiveTimeout);
    if (!r.ok || !String(r.out).startsWith("OK|")) return { ok: false, error: r.out || r.err || r.error || "启动失败" };
    const parts = String(r.out).trim().split("|");
    return {
      ok: true,
      pid: parseInt(parts[1], 10) || 0,
      exited: parts[2] === "1",
      exitCode: parts[3] !== "" && parts[3] != null ? Number(parts[3]) : null,
      detail: `已启动「${e}」PID=${parts[1]}`,
    };
  },

  /** 停止进程（pid 或 进程名） */
  async processStop(target, opts) {
    const o = opts || {};
    const t = String(target == null ? "" : target).trim();
    if (!t) return { ok: false, error: "目标进程不能为空" };
    const isPid = /^\d+$/.test(t);
    if (isPid && Number(t) <= 0) return { ok: false, error: "PID 无效：" + t };
    const force = o.force !== false && o.force !== "false";
    const ps = isPid
      ? `Stop-Process -Id ${Number(t)}${force ? " -Force" : ""} -ErrorAction Stop\nWrite-Output "OK"`
      : `Stop-Process -Name ${q(t.replace(/\.exe$/i, ""))}${force ? " -Force" : ""} -ErrorAction Stop\nWrite-Output "OK"`;
    const r = await runPs(ps, Math.max(5000, Number(o.timeoutMs) || 60000));
    if (!r.ok || !String(r.out).includes("OK")) return { ok: false, error: r.out || r.err || r.error || `停止进程失败：${t}` };
    return { ok: true, detail: `已停止进程 ${t}` };
  },

  /** 进程是否存在（→ pid 或 0） */
  async processFind(target) {
    const t = String(target == null ? "" : target).trim();
    if (!t) return { ok: false, error: "目标进程不能为空" };
    const isPid = /^\d+$/.test(t);
    if (isPid && Number(t) <= 0) return { ok: true, pid: 0, exists: false, detail: "PID 无效" };
    const ps = isPid
      ? `$p = Get-Process -Id ${Number(t)} -ErrorAction SilentlyContinue\nif ($p) { Write-Output ("OK|" + $p.Id + "|" + $p.ProcessName) } else { Write-Output "NONE" }`
      : `$p = Get-Process -Name ${q(t.replace(/\.exe$/i, ""))} -ErrorAction SilentlyContinue | Select-Object -First 1\nif ($p) { Write-Output ("OK|" + $p.Id + "|" + $p.ProcessName) } else { Write-Output "NONE" }`;
    const r = await runPs(ps, 15000);
    if (!r.ok) return { ok: false, error: r.out || r.err || r.error };
    if (!String(r.out).startsWith("OK|")) return { ok: true, pid: 0, exists: false, detail: `进程不存在：${t}` };
    const parts = String(r.out).trim().split("|");
    return { ok: true, pid: parseInt(parts[1], 10) || 0, name: parts[2] || "", exists: true, detail: `进程 ${parts[2]}（PID=${parts[1]}）` };
  },
};

module.exports = { SysEngine };
