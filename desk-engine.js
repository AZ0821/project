/* ═══════════════════════════════════════════════════════
   桌面自动化引擎（D 系列：键鼠模拟 / 屏幕信息 / 找图点击）
   - 桌面级鼠标：Win32 mouse_event（不走浏览器 CDP）
   - 桌面级键盘：SendKeys + 剪贴板粘贴（中文可靠）
   - 找图点击：ImageEngine.findTemplate + 鼠标点击中心
   ═══════════════════════════════════════════════════════ */
"use strict";

const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFile } = require("child_process");

function runPs(script, timeoutMs) {
  return new Promise((resolve) => {
    const tmp = path.join(os.tmpdir(), "fc-desk-" + Date.now() + ".ps1");
    fs.writeFileSync(tmp, "\ufeff" + script, "utf8");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; & '${tmp}'`],
      { timeout: timeoutMs || 30000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        try {
          fs.unlinkSync(tmp);
        } catch (_) {}
        resolve({ ok: !err, out: String(stdout || "").trim(), err: String(stderr || "").trim(), error: err ? String(err.message) : "" });
      }
    );
  });
}

function q(s) {
  return "'" + String(s == null ? "" : s).replace(/'/g, "''") + "'";
}

/** Win32 鼠标/键盘前置声明（每个脚本注入一次） */
const WIN32_PRELUDE = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class DeskInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, IntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
  public struct POINT { public int X; public int Y; }
}
"@
$LEFTDOWN = 0x0002; $LEFTUP = 0x0004; $RIGHTDOWN = 0x0008; $RIGHTUP = 0x0010
$MIDDLEDOWN = 0x0020; $MIDDLEUP = 0x0040; $WHEEL = 0x0800
`;

const DeskEngine = {
  /* ── 鼠标 ── */

  /** 移动鼠标 */
  async mouseMove(x, y, smooth) {
    const px = Number(x) || 0;
    const py = Number(y) || 0;
    const sm = smooth === true || smooth === "true";
    const body = sm
      ? `
        $cur = New-Object System.Drawing.Point
        [DeskInput]::GetCursorPos([ref]$cur) | Out-Null
        $steps = 20
        for ($i = 1; $i -le $steps; $i++) {
          $nx = [int]($cur.X + (${px} - $cur.X) * $i / $steps)
          $ny = [int]($cur.Y + (${py} - $cur.Y) * $i / $steps)
          [DeskInput]::SetCursorPos($nx, $ny) | Out-Null
          Start-Sleep -Milliseconds 10
        }
      `
      : `[DeskInput]::SetCursorPos(${px}, ${py}) | Out-Null`;
    const r = await runPs(WIN32_PRELUDE + body + "\nWrite-Output \"OK\"", 15000);
    if (!r.ok || !r.out.includes("OK")) return { ok: false, error: r.out || r.err || r.error };
    return { ok: true, x: px, y: py, detail: `鼠标移到 (${px},${py})` };
  },

  /** 桌面点击（left/right/middle，可连点） */
  async mouseClick(x, y, button, times, interval) {
    const px = Number(x) || 0;
    const py = Number(y) || 0;
    const btn = String(button || "left").toLowerCase();
    const n = Math.max(1, Number(times) || 1);
    const gap = Math.max(0, Number(interval) || 80);
    const flags =
      btn === "right" ? ["$RIGHTDOWN", "$RIGHTUP"] : btn === "middle" ? ["$MIDDLEDOWN", "$MIDDLEUP"] : ["$LEFTDOWN", "$LEFTUP"];
    const body = `
      [DeskInput]::SetCursorPos(${px}, ${py}) | Out-Null
      Start-Sleep -Milliseconds 50
      for ($i = 0; $i -lt ${n}; $i++) {
        [DeskInput]::mouse_event(${flags[0]}, 0, 0, 0, [IntPtr]::Zero)
        Start-Sleep -Milliseconds 30
        [DeskInput]::mouse_event(${flags[1]}, 0, 0, 0, [IntPtr]::Zero)
        Start-Sleep -Milliseconds ${gap}
      }
    `;
    const r = await runPs(WIN32_PRELUDE + body + `Write-Output "OK"`, 15000);
    if (!r.ok || !r.out.includes("OK")) return { ok: false, error: r.out || r.err || r.error };
    return { ok: true, detail: `${btn} 点击 (${px},${py}) ×${n}` };
  },

  /** 拖拽（按住→移动→释放） */
  async mouseDrag(x1, y1, x2, y2, button) {
    const btn = String(button || "left").toLowerCase();
    const down = btn === "right" ? "$RIGHTDOWN" : "$LEFTDOWN";
    const up = btn === "right" ? "$RIGHTUP" : "$LEFTUP";
    const body = `
      [DeskInput]::SetCursorPos(${Number(x1) || 0}, ${Number(y1) || 0}) | Out-Null
      Start-Sleep -Milliseconds 80
      [DeskInput]::mouse_event(${down}, 0, 0, 0, [IntPtr]::Zero)
      Start-Sleep -Milliseconds 60
      $x1 = ${Number(x1) || 0}; $y1 = ${Number(y1) || 0}; $x2 = ${Number(x2) || 0}; $y2 = ${Number(y2) || 0}
      for ($i = 1; $i -le 15; $i++) {
        [DeskInput]::SetCursorPos([int]($x1 + ($x2 - $x1) * $i / 15), [int]($y1 + ($y2 - $y1) * $i / 15)) | Out-Null
        Start-Sleep -Milliseconds 15
      }
      Start-Sleep -Milliseconds 60
      [DeskInput]::mouse_event(${up}, 0, 0, 0, [IntPtr]::Zero)
    `;
    const r = await runPs(WIN32_PRELUDE + body + `Write-Output "OK"`, 15000);
    if (!r.ok || !r.out.includes("OK")) return { ok: false, error: r.out || r.err || r.error };
    return { ok: true, detail: `拖拽 (${x1},${y1})→(${x2},${y2})` };
  },

  /** 滚轮（amount 正=上滚） */
  async mouseScroll(x, y, amount) {
    const px = Number(x) || 0;
    const py = Number(y) || 0;
    const amt = (Number(amount) || 0) * 120;
    const body = `
      [DeskInput]::SetCursorPos(${px}, ${py}) | Out-Null
      Start-Sleep -Milliseconds 50
      [DeskInput]::mouse_event($WHEEL, 0, 0, ${amt}, [IntPtr]::Zero)
    `;
    const r = await runPs(WIN32_PRELUDE + body + `Write-Output "OK"`, 15000);
    if (!r.ok || !r.out.includes("OK")) return { ok: false, error: r.out || r.err || r.error };
    return { ok: true, detail: `滚轮 ${amount > 0 ? "上" : "下"}滚 ${Math.abs(amount)} 格` };
  },

  /** 读取鼠标位置 */
  async mouseGetPosition() {
    const r = await runPs(WIN32_PRELUDE + `
      $p = New-Object DeskInput+POINT
      [DeskInput]::GetCursorPos([ref]$p) | Out-Null
      Write-Output ("OK:" + $p.X + "," + $p.Y)
    `, 10000);
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: r.out || r.err || r.error };
    const [x, y] = String(r.out).slice(3).split(",").map((v) => parseInt(v, 10) || 0);
    return { ok: true, x, y, detail: `鼠标位于 (${x},${y})` };
  },

  /* ── 键盘 ── */

  /** 桌面输入文本（含中文 → 剪贴板粘贴；纯英文 → SendKeys） */
  async type(text, interval) {
    const t = String(text == null ? "" : text);
    if (!t) return { ok: false, error: "文本为空" };
    const gap = Math.max(0, Number(interval) || 0);
    // 含非 ASCII → 剪贴板 + Ctrl+V（SendKeys 中文不可靠）
    const hasNonAscii = /[^\x00-\x7F]/.test(t);
    if (hasNonAscii) {
      const r = await runPs(`
        Set-Clipboard -Value ${q(t)}
        Start-Sleep -Milliseconds 80
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.SendKeys]::SendWait("^v")
        Start-Sleep -Milliseconds 150
        Write-Output "OK"
      `, 15000);
      if (!r.ok || !r.out.includes("OK")) return { ok: false, error: r.out || r.err || r.error };
      return { ok: true, detail: `已输入 ${t.length} 字（粘贴模式）` };
    }
    // SendKeys 特殊字符转义：{ } + ^ % ~ ( ) [ ] 空格
    const escaped = t.replace(/([{}+^%~()[\]])/g, "{$1}").replace(/\r?\n/g, "~{ENTER}");
    const r = await runPs(`
      Add-Type -AssemblyName System.Windows.Forms
      [System.Windows.Forms.SendKeys]::SendWait(${q(escaped)})
      Start-Sleep -Milliseconds ${50 + gap}
      Write-Output "OK"
    `, 15000);
    if (!r.ok || !r.out.includes("OK")) return { ok: false, error: r.out || r.err || r.error };
    return { ok: true, detail: `已输入 ${t.length} 字` };
  },

  /** 桌面热键（如 Ctrl+Shift+S → "^+s"，或传 SendKeys 语法） */
  async hotkey(keys) {
    let k = String(keys == null ? "" : keys).trim();
    if (!k) return { ok: false, error: "热键为空" };
    // "Ctrl+Shift+S" 形式 → SendKeys 语法
    if (/[A-Za-z]/.test(k) && /\+/.test(k) && !/^[\^%~+(){}\[\]]/.test(k)) {
      const parts = k.split("+").map((x) => x.trim());
      let out = "";
      for (const p of parts) {
        const low = p.toLowerCase();
        if (low === "ctrl" || low === "control") out += "^";
        else if (low === "shift") out += "+";
        else if (low === "alt") out += "%";
        else if (low === "win" || low === "windows") out += "^({ESC})"; // Win 键用近似
        else if (low === "enter" || low === "return") out += "{ENTER}";
        else if (low === "tab") out += "{TAB}";
        else if (low === "esc" || low === "escape") out += "{ESC}";
        else if (low === "space") out += " ";
        else if (low === "backspace") out += "{BACKSPACE}";
        else if (low === "delete") out += "{DELETE}";
        else if (low === "up") out += "{UP}";
        else if (low === "down") out += "{DOWN}";
        else if (low === "left") out += "{LEFT}";
        else if (low === "right") out += "{RIGHT}";
        else out += p.length === 1 ? p.toLowerCase() : "{" + p.toUpperCase() + "}";
      }
      k = out;
    }
    const r = await runPs(`
      Add-Type -AssemblyName System.Windows.Forms
      [System.Windows.Forms.SendKeys]::SendWait(${q(k)})
      Start-Sleep -Milliseconds 120
      Write-Output "OK"
    `, 15000);
    if (!r.ok || !r.out.includes("OK")) return { ok: false, error: r.out || r.err || r.error };
    return { ok: true, detail: `已发送热键 ${keys}` };
  },

  /* ── 屏幕 ── */

  /** 屏幕信息（主屏分辨率/多屏数量） */
  async screenInfo() {
    const r = await runPs(`
      Add-Type -AssemblyName System.Windows.Forms
      $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $all = [System.Windows.Forms.Screen]::AllScreens
      Write-Output ("OK:" + $b.Width + "," + $b.Height + "," + $all.Count)
    `, 10000);
    if (!r.ok || !String(r.out).startsWith("OK:")) return { ok: false, error: r.out || r.err || r.error };
    const [w, h, n] = String(r.out).slice(3).split(",").map((v) => parseInt(v, 10) || 0);
    return { ok: true, width: w, height: h, screens: n, detail: `主屏 ${w}×${h} · ${n} 块屏幕` };
  },
  /* ── 找图点击 ── */

  /** 找图点击：模板匹配定位 → 点击中心（视觉+鼠标联动） */
  async clickImage(tplPath, opts) {
    const o = opts || {};
    try {
      // 动态 require 避免循环
      const { ImageEngine } = require("./image-engine.js");
      const { SysEngine } = require("./sys-engine.js");
      // 1) 截全屏
      const shotPath = path.join(os.tmpdir(), "fc-clickimg-" + Date.now() + ".png");
      const shot = await SysEngine.screenshot(shotPath, {});
      if (!shot.ok) return { ok: false, error: "截图失败: " + shot.error };
      // 2) 模板匹配
      const found = await ImageEngine.findTemplate(shot.path, tplPath, {
        threshold: Number(o.threshold) || 85,
        scale: 1,
      });
      try {
        fs.unlinkSync(shot.path);
      } catch (_) {}
      if (!found.ok) return { ok: false, error: found.error };
      if (!found.found) {
        return { ok: false, error: `未找到目标（最佳相似度 ${found.score}% < 阈值 ${o.threshold || 85}%）` };
      }
      // 3) 点击中心（+偏移）
      const cx = found.x + Math.round(found.width / 2) + (Number(o.offsetX) || 0);
      const cy = found.y + Math.round(found.height / 2) + (Number(o.offsetY) || 0);
      const btn = o.button || "left";
      const click = await this.mouseClick(cx, cy, btn, o.times || 1, o.interval || 80);
      if (!click.ok) return click;
      return {
        ok: true,
        x: cx,
        y: cy,
        score: found.score,
        detail: `找到(${found.x},${found.y}) ${found.score}% → 点击(${cx},${cy})`,
      };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },
};

module.exports = { DeskEngine };
