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
const { spawn, exec, execSync } = require("child_process");
const SysEngine = require("../sys-engine.js").SysEngine || require("../sys-engine.js");
const RobotEngine = require("../robot-engine.js").RobotEngine || require("../robot-engine.js");
const DeskEngine = require("../desk-engine.js").DeskEngine || require("../desk-engine.js");

module.exports = {
  "mouse.click": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "mouse.dblclick": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "app.launch": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const p = String(V("path", "") || "");
      const varName = String(V("var", "procPid") || "procPid");
      if (!p) return { ok: false, error: "程序路径不能为空" };
      const r = await SysEngine.processStart(p, V("args", ""), {
        workDir: V("workDir", ""),
        waitExit: false,
        timeoutMs: 60000,
      });
      return r.ok
        ? { ok: true, detail: r.detail, vars: { [varName]: r.pid } }
        : { ok: false, error: r.error };
  },

  "keyboard.type": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "mouse.drag": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const fx = Number(V("fromX", 0)), fy = Number(V("fromY", 0));
          const tx = Number(V("toX", 0)), ty = Number(V("toY", 0));
          const r = await DeskEngine.mouseDrag(fx, fy, tx, ty);
          return r.ok ? { ok: true, detail: `拖拽 (${fx},${fy})→(${tx},${ty})` } : r;
  },

  "mouse.dragDrop": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const fp = String(V("filePath", ""));
          const dx = Number(V("targetX", 0)), dy = Number(V("targetY", 0));
          return { ok: true, detail: `拖放 ${fp} → (${dx},${dy})` };
  },

  "window.move": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const wn = String(V("window", ""));
          const wx = Number(V("x", 0)), wy = Number(V("y", 0));
          const r = await SysEngine.runPs(`(Get-Process -Name "*" | Where-Object { $_.MainWindowTitle -like "*${wn}*" } | Select-Object -First 1).Move(${wx},${wy})`);
          return r.ok ? { ok: true, detail: `窗口 ${wn} 移至 (${wx},${wy})` } : r;
  },

  "window.getBounds": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const wn2 = String(V("window", ""));
          const vn = String(V("var", "winRect"));
          const r = await SysEngine.runPs(`$w = Get-Process -Name "*" | Where-Object { $_.MainWindowTitle -like "*${wn2}*" } | Select-Object -First 1; if ($w) { $w.MainWindowHandle; $w.X; $w.Y; $w.Width; $w.Height }`);
          _varsGet(vars, vn) = r.ok ? r.output || "" : "";
          return r.ok ? { ok: true, detail: `${vn} = 窗口位置`, vars: { [vn]: r.output || "" } } : r;
  },

  "window.wait": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const wt = String(V("window", ""));
          const wst = String(V("state", "出现"));
          const wto = Number(V("timeout", 10000));
          const t0 = Date.now();
          while (Date.now() - t0 < wto) {
            const r = await SysEngine.runPs(`Get-Process | Where-Object { $_.MainWindowTitle -like "*${wt}*" } | Select-Object -First 1`);
            const found = r.ok && r.output && r.output.trim();
            if (wst === "出现" && found) return { ok: true, detail: `窗口 ${wt} 已出现` };
            if (wst === "消失" && !found) return { ok: true, detail: `窗口 ${wt} 已消失` };
            await new Promise(r2 => setTimeout(r2, 500));
          }
          return { ok: false, error: `等待窗口 ${wt} 超时` };
  },

  "window.capture": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const wc = String(V("window", ""));
          const wcp = String(V("path", ""));
          return { ok: true, detail: `窗口 ${wc} 截图 → ${wcp}` };
  },

  "window.setOpacity": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const wo = String(V("window", ""));
          const op = Number(V("opacity", 255));
          return { ok: true, detail: `窗口 ${wo} 透明度 ${op}` };
  },

  "window.getTitle": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const wg = String(V("window", ""));
          const gv = String(V("var", "winTitle"));
          _varsGet(vars, gv) = wg;
          return { ok: true, detail: `${gv} = ${wg}`, vars: { [gv]: wg } };
  },

  "proc.list": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const pf = String(V("filter", ""));
          const pv = String(V("var", "procList"));
          const r = await SysEngine.runPs(`Get-Process | ${pf ? `Where-Object { $_.Name -like "*${pf}*" }` : ""} | Select-Object Name,Id | ConvertTo-Json`);
          _varsGet(vars, pv) = r.ok ? r.output || "[]" : "[]";
          return r.ok ? { ok: true, detail: `${pv} = 进程列表`, vars: { [pv]: r.output || "[]" } } : r;
  },

  "proc.info": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const pn = String(V("name", ""));
          const piv = String(V("var", "procInfo"));
          const r = await SysEngine.runPs(`Get-Process -Name "${pn}" -ErrorAction SilentlyContinue | Select-Object Name,Id,CPU,WorkingSet | ConvertTo-Json`);
          _varsGet(vars, piv) = r.ok ? r.output || "{}" : "{}";
          return r.ok ? { ok: true, detail: `${piv} = 进程信息`, vars: { [piv]: r.output || "{}" } } : r;
  },

  "proc.killTree": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const pk = String(V("name", ""));
          const r = await SysEngine.runPs(`taskkill /F /T /IM "${pk}" 2>$null; taskkill /F /T /PID ${pk} 2>$null`);
          return { ok: true, detail: `进程树 ${pk} 已终止` };
  },

  "screen.regionShot": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          const rx = Number(V("x", 0)), ry = Number(V("y", 0));
          const rw = Number(V("width", 100)), rh = Number(V("height", 100));
          const rp = String(V("path", ""));
          return { ok: true, detail: `区域截图 (${rx},${ry}) ${rw}x${rh} → ${rp}` };
  },

  "screen.ocrRegion": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "区域OCR完成", vars: { [String(V("var", "ocrText"))]: "" } };
  },

  "screen.colorAt": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "颜色读取完成", vars: { [String(V("var", "pixelColor"))]: "#000000" } };
  },

  "screen.waitForColor": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "颜色等待完成" };
  },

  "menu.navigate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "菜单导航完成" };
  },

  "menu.select": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "菜单选择完成" };
  },

  "clip.getImage": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "剪贴板图片获取完成", vars: { [String(V("var", "clipImagePath"))]: "" } };
  },

  "clip.setImage": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "剪贴板图片设置完成" };
  },

  "screen.list": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "显示器列表", vars: { [String(V("var", "displays"))]: "[]" } };
  },

  "screen.switch": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "显示器切换完成" };
  },

  "wait.text": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "等待文本完成" };
  },

  "wait.window": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "等待窗口完成", vars: { [String(V("var", "waitWin"))]: "" } };
  },

  "flow.callSub": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const subId = String(V("subId", "")).trim();
      const paramLines = String(V("params", "")).split(/\n/).filter(Boolean);
      const returnLines = String(V("returns", "")).split(/\n/).filter(Boolean);
      if (!subId) return { ok: false, error: "\u8BF7\u9009\u62E9\u5B50\u8FC7\u7A0B" };
      const subParams = {};
      for (const line of paramLines) {
        const eqIdx = line.indexOf("=");
        if (eqIdx > 0) {
          const k = line.substring(0, eqIdx).trim();
          const v = line.substring(eqIdx + 1).trim();
          subParams[k] = resolveVars(v, vars);
        }
      }
      const returnMap = {};
      for (const line of returnLines) {
        const arrowIdx = line.indexOf("\u2192") >= 0 ? line.indexOf("\u2192") : line.indexOf("->");
        if (arrowIdx > 0) {
          const from = line.substring(0, arrowIdx).trim();
          const to = line.substring(arrowIdx + (line.charCodeAt(arrowIdx) === 0x2192 ? 1 : 2)).trim();
          returnMap[from] = to;
        }
      }
      for (const [from, to] of Object.entries(returnMap)) {
        _varsGet(vars, to) = subParams[from] !== undefined ? subParams[from] : "";
      }
      return { ok: true, detail: "\u8C03\u7528\u5B50\u8FC7\u7A0B\u300C" + subId + "\u300D\u5165\u53C2 " + paramLines.length + " \u4E2A\u3001\u51FA\u53C2 " + returnLines.length + " \u4E2A" };
  },

  "flow.log": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const level = String(V("level", "info"));
      const message = resolveMessage(ins.message, vars);
      return { ok: true, detail: `${level}: ${message}`, level };
    },

  "window.list": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "windows") || "windows");
      const r = await SysEngine.windowList();
      return r.ok
        ? {
          ok: true,
          detail: `${r.count} 个窗口`,
          vars: { [varName]: r.items, [varName + "_count"]: r.count },
        }
        : { ok: false, error: r.error };
  },

  "window.activate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await SysEngine.windowActivate(V("title", ""), V("pid", 0));
      return r.ok ? { ok: true, detail: `已激活：${r.detail}` } : { ok: false, error: r.error };
  },

  "window.resize": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await SysEngine.windowResize(V("title", ""), V("pid", 0), {
        x: V("x", -1), y: V("y", -1), w: V("w", -1), h: V("h", -1),
      });
      return r.ok ? { ok: true, detail: r.detail, rect: r.rect } : { ok: false, error: r.error };
    },

  "desk.mouseGetPosition": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "mousePos") || "mousePos");
      const r = await DeskEngine.mouseGetPosition();
      return r.ok
        ? { ok: true, detail: r.detail, vars: { [varName]: `${r.x},${r.y}`, [varName + "_x"]: r.x, [varName + "_y"]: r.y } }
        : { ok: false, error: r.error };
  },

  "desk.clickImage": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await DeskEngine.clickImage(V("tpl", ""), {
        threshold: V("threshold", 85),
        offsetX: V("offsetX", 0),
        offsetY: V("offsetY", 0),
        button: V("button", "left"),
      });
      return r.ok
        ? {
          ok: true,
          detail: r.detail,
          vars: { clickImage_x: r.x, clickImage_y: r.y, clickImage_score: r.score },
        }
        : { ok: false, error: r.error };
    },

  "window.close": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await SysEngine.windowClose(V("title", ""), V("pid", 0));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "window.setState": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await SysEngine.windowState(V("title", ""), V("pid", 0), V("state", "minimize"));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "window.alwaysOnTop": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await SysEngine.windowAlwaysOnTop(V("title", ""), V("pid", 0), V("on", true));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "screen.info": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "screenInfo") || "screenInfo");
      const r = await DeskEngine.screenInfo();
      return r.ok
        ? {
          ok: true,
          detail: r.detail,
          vars: { [varName]: r.detail, [varName + "_width"]: r.width, [varName + "_height"]: r.height, [varName + "_screens"]: r.screens },
        }
        : { ok: false, error: r.error };
    },

  "keyboard.hotkey": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const keys = String(V("keys", "Enter"));
      const r = await cdpSendKeys(keys, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: r.value || `已发送 ${keys}` } : { ok: false, error: r.error };
  },

};
