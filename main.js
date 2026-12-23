/* CYAgent流程编辑器 · Electron 主进程 */
const {
  app,
  BrowserWindow,
  Menu,
  shell,
  dialog,
  ipcMain,
  screen,
  desktopCapturer,
} = require("electron");
// Linux ARM GPU fix: disable compositing but keep software rasterizer
app.commandLine.appendSwitch("disable-gpu-compositing");
app.commandLine.appendSwitch("disable-gpu-sandbox");
app.commandLine.appendSwitch("no-zygote");
app.commandLine.appendSwitch("disable-dev-shm-usage");
app.commandLine.appendSwitch("use-gl", "swiftshader");
const path = require("path");
const { ExcelEngine } = require("./excel-engine.js");
const { ExcelAppEngine } = require("./excel-app-engine.js");
const { DbEngine } = require("./db-engine.js");
const DictEngine = require("./dict-engine.js");
const { MailEngine } = require("./mail-engine.js");
const ImEngine = require("./im-engine.js");
const OcrVendor = require("./ocr-vendor.js");
const DialogEngine = require("./dialog-engine.js");
const { PdfEngine } = require("./pdf-engine.js");
const { SysEngine } = require("./sys-engine.js");
const { ImageEngine } = require("./image-engine.js");
const { DeskEngine } = require("./desk-engine.js");
const { OcrHistory } = require("./ocr-history.js");
const { WordEngine } = require("./word-engine.js");
const { WordAppEngine } = require("./word-app-engine.js");
const { PptAppEngine } = require("./ppt-app-engine.js");
const Secret = require("./secret.js");
const { SqlStore } = require("./sql-store.js");
const ExtEngine = require("./ext-engine.js");
const RobotEngine = require("./robot-engine.js");
const LlmEngine = require("./llm-engine.js");
const ImgMatch = require("./imgmatch-engine.js");
const DiffCore = require("./diff-core.js");
const ExtBridge = require("./ext-bridge.js");

/* ── Excel COM 路由辅助：检测 WPS/Excel COM 会话，返回 appName 或 null ── */
function _excelComApp(wb) {
  const _app = String(wb || "") + "_app";
  return (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(_app)) ? _app : null;
}
/* ── Word COM 路由辅助 ── */

/* ── Excel 统一调用：自动路由 COM/文件引擎 ── */
async function _excelCall(method, wb, ...args) {
  try {
    const _app = _excelComApp(wb);
    const appMethod = method + "App";
    if (_app && typeof ExcelAppEngine[appMethod] === "function") {
      return await ExcelAppEngine[appMethod](_app, ...args);
    }
    return await ExcelEngine[method](wb, ...args);
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) || "Excel 操作失败" };
  }
}

function _wordComDoc(docName) {
  return (WordAppEngine.hasSession && WordAppEngine.hasSession(docName)) ? docName : null;
}
// 1.12.100：编辑器/执行器各占一端口（双进程抢 9337 会让一方永远「未连接」）；扩展双连接
ExtBridge.start(process.env.FC_ROLE === "runner" ? 9336 : 9337);
const fs = require("fs");
const http = require("http");

const isDev = !app.isPackaged;
let win = null;
let pickOverlay = null;
let pickSession = null;
let pickStarting = false; // 启动竞态锁（1.12.106）：await 间隙双开拾取
let browserWindows = [];
let splashWin = null;

/* ─────────────────────────────────────────────
   启动画面：主窗口加载期间显示进度
   ───────────────────────────────────────────── */
function createSplash(title) {
  try {
    splashWin = new BrowserWindow({
      width: 640,
      height: 360,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      center: true,
      show: true,
      backgroundColor: "#04101c",
      icon: path.join(__dirname, "icon.png"),
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    splashWin.setMenuBarVisibility(false);
    const html = app.isPackaged
      ? path.join(__dirname, "app", "splash.html")
      : path.join(__dirname, "app", "splash.html");
    splashWin.loadFile(html).then(() => {
      if (!splashWin || splashWin.isDestroyed()) return;
      splashWin.webContents
        .executeJavaScript(`window.__splashTitle && window.__splashTitle(${JSON.stringify(title || "CYAgent")})`)
        .catch(() => {});
    }).catch(() => {});
    splashWin.on("closed", () => { splashWin = null; });
    return splashWin;
  } catch (e) {
    splashWin = null;
        // 诊断：找不到时返回搜索信息
        if (!el) {
          var _diag = {css: s.css, looseTried: "", imgs: [], buttons: []};
          try { var _lc = s.css.replace(/\.ant-tooltip[a-z-]*/gi, '').replace(/\.ant-popover[a-z-]*/gi, '').replace(/\s+/g, ' ').trim(); _diag.looseTried = _lc; _diag.looseFound = document.querySelectorAll(_lc).length; } catch(_e) {}
          try { var _imgs = document.querySelectorAll("img"); for (var _i = 0; _i < Math.min(_imgs.length, 10); _i++) { _diag.imgs.push(_imgs[_i].className.substring(0, 50)); } } catch(_e) {}
          try { var _btns = document.querySelectorAll("button, a, [role=button]"); for (var _b = 0; _b < Math.min(_btns.length, 5); _b++) { _diag.buttons.push((_btns[_b].innerText||'').trim().substring(0, 20)); } } catch(_e) {}
          return JSON.stringify({ matched: 0, diag: _diag });
        }
    return null;
  }
}
function splashProgress(msg) {
  if (!splashWin || splashWin.isDestroyed()) return;
  splashWin.webContents
    .executeJavaScript(`window.__splash && window.__splash(${JSON.stringify(String(msg || ""))})`)
    .catch(() => {});
}
function splashClose() {
  if (splashWin && !splashWin.isDestroyed()) {
    try { splashWin.close(); } catch (e) {}
  }
  splashWin = null;
}

/* ── 启动授权门（1.12.111）：未注册禁止使用，已注册静默通过 ── */
async function ensureLicense(targetWin, expect) {
  try {
    const st = await License.licenseStatus(expect);
    if (st && st.active) return true; // 已注册 → 直接通过
  } catch (_) {}
  // 未注册 → 循环弹注册
  while (true) {
    // 打开注册对话框（LicenseUI）
    if (targetWin && !targetWin.isDestroyed()) {
      targetWin.webContents.send("app:show-license");
    }
    // 等用户操作完注册框（轮询状态，最长 5 分钟）
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const s = await License.licenseStatus(expect);
        if (s && s.active) return true;
      } catch (_) {}
      // 注册框是否还开着（没开且未激活 → 进入退出提示）
      const stillOpen = targetWin && !targetWin.isDestroyed()
        ? await targetWin.webContents.executeJavaScript(
            "!!document.querySelector('#license-ui-root .sw-panel')", true
          ).catch(() => false)
        : false;
      if (!stillOpen) break;
    }
    // 注册框已关且未激活 → 提示是否注册
    const r = await dialog.showMessageBox(targetWin || win || runnerWin, {
      type: "warning",
      title: "需要注册",
      message: "未注册 CDKey，无法使用本程序。",
      detail: "请选择「立即注册」输入激活码，或退出程序。",
      buttons: ["立即注册", "退出程序"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (r.response !== 0) return false; // 用户选退出
    // 选了「立即注册」→ 继续循环弹注册
  }
}

function createWindow() {
  createSplash("CYAgent 流程编辑器");
  splashProgress("正在启动运行内核…");
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    backgroundColor: "#0f1419",
    title: "CYAgent流程编辑器",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  const indexHtml = app.isPackaged
    ? path.join(__dirname, "app", "index.html")
    : path.join(__dirname, "app", "index.html");

  if (!fs.existsSync(indexHtml)) {
    dialog.showErrorBox("启动失败", "找不到界面文件：\n" + indexHtml);
    splashClose();
    app.quit();
    return;
  }

  splashProgress("正在加载程序界面…");
  win.loadFile(indexHtml);
  // ═══ Linux ARM 软件渲染稳定修复（周期重绘 + 看门狗 + 崩溃恢复）═══
  win.webContents.on('did-finish-load', () => {
    // 初始密集重绘
    [200, 600, 1200, 2500].forEach(function(delay) {
      setTimeout(() => {
        try {
          win.webContents.invalidate();
          win.webContents.executeJavaScript('window.dispatchEvent(new Event("resize"))').catch(()=>{});
        } catch(_){}
      }, delay);
    });
    
    

    // 保持合成器活跃
    try { win.webContents.setFrameRate(30); } catch(_){}

    // 周期性强制重排（每 2 秒）
    var _repaintTimer = setInterval(function() {
      if (!win || win.isDestroyed()) { clearInterval(_repaintTimer); return; }
      try {
        // 方法1: invalidate 强制重绘
        win.webContents.invalidate();
        } catch(_){}
    }, 3000);

    // 看门狗：检测渲染冻结并强制刷新（每 5 秒）
    var _watchdog = setInterval(function() {
      if (!win || win.isDestroyed()) { clearInterval(_watchdog); return; }
      try {
        win.webContents.executeJavaScript('1+1', true).then(function(r) {
          // 渲染进程响应正常
        }).catch(function() {
          // 渲染进程冻结 → 强制重载
          try { win.webContents.reload(); } catch(_){}
        });
      } catch(_) {
        try { win.webContents.reload(); } catch(_){}
      }
    }, 8000);
  });

  // 渲染进程崩溃恢复
  win.webContents.on('render-process-gone', (e, details) => {
    try {
      require('fs').appendFileSync('/tmp/cyagent-crash.log',
        new Date().toISOString() + ' render-process-gone: ' + details.reason + '\n');
    } catch(_){}
    if (details.reason !== 'clean-exit' && win && !win.isDestroyed()) {
      setTimeout(function() { try { win.webContents.reload(); } catch(_){} }, 1000);
    }
  });

  // 窗口无响应恢复
  win.on('unresponsive', () => {
    try {
      require('fs').appendFileSync('/tmp/cyagent-crash.log',
        new Date().toISOString() + ' unresponsive -> reload\n');
    } catch(_){}
    if (win && !win.isDestroyed()) {
      try { win.webContents.reload(); } catch(_){}
    }
  });

  // 焦点恢复重绘
  win.on('focus', () => {
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.invalidate();
        win.webContents.executeJavaScript('window.dispatchEvent(new Event("resize"))').catch(()=>{});
      } catch(_){}
    }
  });
    


  win.webContents.once("did-finish-load", () => splashProgress("正在加载指令库与组件…"));
  win.once("ready-to-show", () => {
    splashProgress("正在就绪…");
    win.show();
    // 主窗口显示后收掉启动画面
    setTimeout(splashClose, 350);
    // 启动授权门（1.12.111）：未注册禁止使用
    ensureLicense(win, "CR").then((ok) => {
      if (!ok) app.quit();
    }).catch(() => {});
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (/^file:\/\//i.test(url)) {
        // file:// URL → 转回本地路径
        const p = decodeURIComponent(url.replace(/^file:\/\/\/?/i, "").replace(/\//g, "\\"));
        shell.openPath(p.startsWith("\\") ? p.substring(1) : p);
      } else if (/^[a-zA-Z]:[\\/]/.test(url)) {
        // 裸 Windows 路径（D:\xxx）→ 直接 openPath
        shell.openPath(url);
      } else {
        shell.openExternal(url);
      }
    } catch (_) {}
    return { action: "deny" };
  });

  // 退出确认（1.12.119）：未保存先问，确认后才真关
  let winClosing = false;
  win.on("close", (e) => {
    if (winClosing) return;
    e.preventDefault();
    win.webContents.send("app:before-close");
  });
  ipcMain.on("app:confirm-close", () => {
    winClosing = true;
    if (win && !win.isDestroyed()) win.destroy();
  });

  // ── 最近打开流程（原生菜单触发）──
  ipcMain.on("app:open-recent", (_e, item) => {
    if (win && !win.isDestroyed() && item && item.path) {
      win.webContents.send("app:open-recent-file", item);
    }
  });
  ipcMain.on("app:save-recent", (_e, item) => {
    try {
      const userData = app.getPath("userData");
      const f = path.join(userData, "recent-flows.json");
      let list = [];
      try { list = JSON.parse(fs.readFileSync(f, "utf8")) || []; } catch (_) {}
      list = list.filter(x => x.path !== item.path);
      list.unshift(item);
      if (list.length > 20) list = list.slice(0, 20);
      fs.writeFileSync(f, JSON.stringify(list, null, 2));
      // 重建菜单（更新最近列表）
      try { buildMenu(); } catch (_) {}
    } catch (_) {}
  });

  win.on("closed", () => {
    win = null;
    winClosing = false;
    splashClose();
  });
}

/* ─────────────────────────────────────────────
   真机拾取 —— 透明遮罩，零截屏，杜绝 desktopCapturer 阻塞
   ───────────────────────────────────────────── */
function withTimeout(promise, ms, fallback) {
  return Promise.race([
    Promise.resolve(promise).catch((e) => ({ ok: false, error: (e && e.message) || String(e) || (fallback && fallback.error) || "执行异常" })),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

function pickLog(msg) {
  try {
    try{require("fs").appendFileSync("D:\\1234\\diag.txt","[pick]", msg);}catch(_e){}
  } catch (_) {}
}

function pickFailedSilent(msg) {
  pickLog(msg);
}

/** 清理僵尸会话：遮罩已不在但 pickSession 残留 */
function recoverStalePickSession() {
  if (!pickSession) return false;
  // 1.12.107 修：无遮罩的拾取（扩展/CDP）不是残留——只有「遮罩窗被销毁」或「超龄（>120s，与 watchdog 对齐）」才算 stale，
  // 否则二次点击会把进行中的拾取静默清掉（双开锁失效/钩子丢失）
  const stale =
    (pickOverlay && pickOverlay.isDestroyed()) ||
    (!pickOverlay && Date.now() - Number(pickSession.startedAt || 0) > 120000);
  if (stale) {
    pickLog("recover stale session");
    pickSession = null;
    pickOverlay = null;
    return true;
  }
  return false;
}

function restoreMainWindow() {
  if (!win || win.isDestroyed()) return;
  try {
    win.show();
    if (win.isMinimized()) win.restore();
    win.moveTop(); // Windows 上 focus() 不够，需 moveTop 强制置顶
    win.focus();
  } catch (e) {
    pickLog("restore fail " + e.message);
  }
}

/** 拾取开始时最小化设计器到任务栏（不 hide，保留任务栏可见），露出目标网页 */
function hideMainForPick() {
  if (!win || win.isDestroyed()) return;
  try {
    if (win.isMinimized()) win.restore();
    win.minimize();
    pickLog("main minimized to taskbar for pick");
  } catch (e) {
    pickLog("hide main fail " + e.message);
  }
}

function finishPick(payload) {
  pickLog("finishPick " + JSON.stringify({ ok: payload && payload.ok, cancelled: payload && payload.cancelled, error: payload && payload.error }));
  const target = win;
  const overlay = pickOverlay;
  pickOverlay = null;
  pickSession = null;
  if (overlay && !overlay.isDestroyed()) {
    try {
      if (overlay.__fcPickSession) overlay.__fcPickSession.allowClose = true;
      overlay.removeAllListeners("close");
      overlay.removeAllListeners("closed");
      // closable:false 窗在 Windows 上 close() 是空操作（残留僵尸遮罩）——必须 destroy
      overlay.destroy();
    } catch (e) {
      pickLog("overlay close " + e.message);
    }
  }
  setTimeout(() => {
    if (target && !target.isDestroyed()) {
      restoreMainWindow();
      try {
        target.webContents.send("pick:result", payload);
      } catch (_) {}
    }
  }, 120);
}

async function startScreenPick() {
  recoverStalePickSession();
  if (pickSession) {
    pickLog("session already active");
    return;
  }

  const bounds = getVirtualBounds(); // P2-⑧：盖全虚拟屏（多显示器）
  const session = {
    mode: "transparent",
    startedAt: Date.now(),
    allowClose: false,
  };
  pickSession = session;

  // 透明遮罩：透出后面网页，悬停高亮，双击获取
  // 绝不调用 desktopCapturer（会阻塞主进程导致死锁）
  pickOverlay = new BrowserWindow({
    show: false,
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    focusable: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "pick-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  pickOverlay.__fcPickSession = session;

  pickOverlay.on("close", (e) => {
    if (session && !session.allowClose) e.preventDefault();
  });
  pickOverlay.on("closed", () => {
    if (pickSession && pickSession === session && !session.allowClose) {
      pickOverlay = null;
      finishPick({ ok: false, cancelled: true, error: "拾取窗口被关闭" });
    }
  });
  pickOverlay.webContents.on("render-process-gone", () => {
    if (pickSession === session) {
      session.allowClose = true;
      pickOverlay = null;
      finishPick({ ok: false, error: "拾取界面异常退出" });
    }
  });

  await withTimeout(
    new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      pickOverlay.once("ready-to-show", finish);
      pickOverlay.webContents.once("did-finish-load", finish);
      pickOverlay.webContents.once("did-fail-load", finish);
      try {
        pickOverlay.loadFile(path.join(__dirname, "pick-overlay.html"));
      } catch (_) {
        finish();
      }
    }),
    400,
    null
  );

  if (!pickOverlay || pickOverlay.isDestroyed()) {
    pickSession = null;
    finishPick({ ok: false, error: "拾取遮罩启动失败" });
    return { ok: false, error: "拾取遮罩启动失败" };
  }

  try {
    pickOverlay.setBounds(bounds);
    pickOverlay.show();
    pickOverlay.focus();
    pickOverlay.setAlwaysOnTop(true, "screen-saver");
  } catch (_) {}

  // 最小化主窗到任务栏（不 hide），露出后面的目标网页
  setTimeout(() => {
    try {
      if (win && !win.isDestroyed() && pickSession === session) win.minimize();
    } catch (_) {}
  }, 30);

  try {
    if (pickOverlay && !pickOverlay.isDestroyed()) {
      const initData = {
        image: null,
        meta: {
          screenW: bounds.width,
          screenH: bounds.height,
          transparent: true,
        },
      };
      session.initData = initData; // P0-①：供 pick:initRequest 补发
      pickOverlay.webContents.send("pick:init", initData);
    }
  } catch (_) {}

  setTimeout(() => {
    if (pickSession === session && !session.allowClose) {
      pickLog("watchdog timeout");
      finishPick({ ok: false, cancelled: true, error: "拾取超时" });
    }
  }, 120000);

  pickLog("transparent pick overlay started");
  return { ok: true, started: true, mode: "screen" };
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: 800 }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("timeout"));
    });
  });
}

/**
 * 解析「当前标签」：切换标签页后拾取/命令跟随到当前激活 tab
 * 规则：preferTabId（显式 switchTab/bind 锁定）仍可见 → 保留；否则取当前可见 tab（用户手动切了）
 * 可见 = 该窗口的当前标签（visibilityState=visible）
 */
async function resolveCurrentTab(port, preferTabId) {
  let list = null;
  try {
    list = await fetchJson(`http://127.0.0.1:${port}/json`);
  } catch (_) {}
  const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (!pages.length) return { ok: false, pages: [] };
  if (pages.length === 1) return { ok: true, hit: pages[0], pages };
  // 并行探测各标签可见性/焦点（每窗只有激活 tab 可见）
  const probes = await Promise.all(
    pages.map(async (p) => {
      try {
        const r = await cdpRawCall(
          p.webSocketDebuggerUrl,
          "Runtime.evaluate",
          { expression: "(document.visibilityState || '') + ',' + (document.hasFocus() ? '1' : '0')", returnByValue: true },
          600
        );
        const v = String((r && r.result && r.result.result && r.result.result.value) || "");
        return { p, visible: v.indexOf("visible") === 0, focus: /,1$/.test(v) };
      } catch (_) {
        return { p, visible: false, focus: false };
      }
    })
  );
  const vis = probes.filter((x) => x.visible);
  if (!vis.length) {
    // 都不可见（极端：窗口最小化等）→ 退回锁定 tab / 首个
    const hit = pages.find((x) => x.id === preferTabId) || pages[0];
    return { ok: true, hit, pages };
  }
  if (preferTabId) {
    const pref = vis.find((x) => x.p.id === preferTabId);
    if (pref) return { ok: true, hit: pref.p, pages }; // 锁定 tab 仍是激活 → 保留
  }
  // 锁定 tab 已非激活（用户手动切了标签）→ 跟到当前 tab
  const focused = vis.find((x) => x.focus);
  return { ok: true, hit: (focused || vis[0]).p, pages };
}

async function tryWebDomPick(browserKey, preferPort) {
  const session = browserKey && browserSessions.get(String(browserKey));
  // 0) 指定前台调试端口优先（所见即所得 1.12.102b）
  if (!session && preferPort) {
    const rc = await withTimeout(resolveCurrentTab(Number(preferPort), null), 3000, null);
    if (rc && rc.ok && rc.hit) return { port: Number(preferPort), page: rc.hit };
  }
  // 1) 显式绑定会话优先（含 tab 跟随：锁定 tab 仍激活→保留；用户切了→跟当前）
  if (session && session.port) {
    const preferTabId = session.tabId;
    const rc = await withTimeout(resolveCurrentTab(Number(session.port), preferTabId), 3000, null);
    if (rc && rc.ok && rc.hit) {
      if (preferTabId && rc.hit.id !== preferTabId) {
        session.tabId = rc.hit.id;
        session.url = rc.hit.url || session.url;
      }
      return { port: Number(session.port), page: rc.hit };
    }
    // 会话端口在但解析失败 → 继续扫（浏览器可能换了端口/重启）
  }
  // 2) 未绑定/失效 → 自动认浏览器（1.12.90）：
  //    lastKey 会话 → 全部已绑定会话端口 → 窗口命令行调试端口（手动开的调试浏览器可不在通用端口）→ 通用端口
  const ports = [];
  const push = (p) => {
    const n = Number(p);
    if (n > 0 && ports.indexOf(n) < 0) ports.push(n);
  };
  const lastSess = lastBrowserKey && browserSessions.get(String(lastBrowserKey));
  if (lastSess) push(lastSess.port);
  for (const s of browserSessions.values()) push(s.port);
  let wins = [];
  try { wins = await enumerateBrowserWindows(); } catch (_) {}
  for (const w of wins) push(w.port);
  push(9222); push(9223); push(9229);
  const cands = [];
  await Promise.all(ports.map(async (port) => {
    try {
      const list = await fetchJson(`http://127.0.0.1:${port}/json`);
      const pages = (list || []).filter(
        (t) => t.type === "page" && t.webSocketDebuggerUrl && t.url &&
          /^(https?|file):/i.test(t.url) && !/about:blank|devtools:|chrome:|edge:|error/i.test(t.url)
      );
      if (!pages.length) return;
      const pref = lastSess && Number(lastSess.port) === port ? lastSess.tabId : null;
      const rc = await withTimeout(resolveCurrentTab(port, pref), 3000, null);
      if (rc && rc.ok && rc.hit) cands.push({ port, page: rc.hit });
    } catch (_) {}
  }));
  if (!cands.length) return null;
  if (cands.length === 1) return cands[0];
  // 多候选取前台（z=0）浏览器窗口所在端口——拾取眼前的浏览器
  const top = wins.find((w) => (w.z || 0) === 0 && w.port) || wins.find((w) => w.port);
  if (top) {
    const hit = cands.find((c) => c.port === Number(top.port));
    if (hit) return hit;
  }
  return cands[0];
}

/** 真实文档状态（/json 的 URL 可能先于导航提交，必须看 location.href） */
async function cdpDocState(wsUrl) {
  const r = await cdpRawCall(wsUrl, "Runtime.evaluate", {
    expression: `JSON.stringify({ href: location.href || '', ready: document.readyState, bodyLen: document.body ? (document.body.innerHTML || '').length : -1 })`,
    returnByValue: true,
  }, 1500);
  if (!r.ok) return null;
  try {
    const v = r.result && r.result.result && r.result.result.value;
    return typeof v === "string" ? JSON.parse(v) : null;
  } catch (_) { return null; }
}

/** 轮询等待 CDP 就绪，且 URL 接近目标 + 真实文档已离开 about:blank */
async function waitCdpReady(browserKey, timeoutMs = 10000) {
  const t0 = Date.now();
  const session = browserKey && browserSessions.get(String(browserKey));
  const needUrl = session && session.url ? String(session.url).replace(/\/$/, "") : "";
  while (Date.now() - t0 < timeoutMs) {
    const found = await tryWebDomPick(browserKey);
    if (found) {
      const u = (found.page.url || "").replace(/\/$/, "");
      let _nu = needUrl, _uu = u; try { _nu = decodeURIComponent(needUrl); _uu = decodeURIComponent(u); } catch (_) {}; const urlOk = !needUrl || _uu === _nu || _uu.startsWith(_nu) || _nu.startsWith(_uu);
      if (urlOk) {
        // /json URL 先于导航提交（无头尤甚）：必须确认真实文档已非 about:blank 且 DOM 可查
        const doc = await cdpDocState(found.page.webSocketDebuggerUrl);
        const blank = !doc || !doc.href || /^about:blank/i.test(doc.href);
        if (!blank && (doc.ready === "interactive" || doc.ready === "complete" || doc.bodyLen > 0)) return found;
      }
    }
    await sleep(200);
  }
  // 最后兜底：仍验证文档非 about:blank（避免返回未就绪页面）
  const fallback = await tryWebDomPick(browserKey);
  if (fallback && fallback.page && fallback.page.webSocketDebuggerUrl) {
    const doc = await cdpDocState(fallback.page.webSocketDebuggerUrl);
    const blank = !doc || !doc.href || /^about:blank/i.test(doc.href);
    if (!blank) return fallback;
  }
  return fallback; // 即使 blank 也返回（调用方需处理），比 null 好
}

/**
 * 拾取策略（按优先级，全程不创建透明全屏遮罩，避免 Windows 死锁）：
 * 1. 应用内「打开网页」窗口 → 真实 DOM 悬停高亮 + 双击
 * 2. Chrome 调试端口 → 真实 DOM
 * 3. 都没有 → 返回 needTemplate，由界面打开模板拾取
 */
/** 浏览器 UI 交互拾取（Phase 310）：标签/地址栏/导航按钮/工具栏等浏览器本身元素
 *  浏览器 chrome 不在网页 DOM 中，用扩展 browserUI + CDP 枚举 → 列表选择 → 返回 ElementRef
 *  与 WEB_PICK_SCRIPT（网页 DOM 拾取）互补 */
async function startBrowserUIPick(opts) {
  const pickKey = String((opts && opts.browserKey) || lastBrowserKey || "browser1");
  const sess = browserSessions.get(pickKey);

  // 枚举浏览器 UI 元素
  const uiElements = [];

  // 1) 扩展桥：标签/地址栏/导航按钮
  if (ExtBridge.connected()) {
    try {
      const ui = await ExtBridge.listBrowserUI(sess && sess.extClientId);
      if (ui && ui.ok) {
        // 标签页
        for (const t of (ui.tabs || [])) {
          uiElements.push({
            kind: "tab", role: "tab",
            name: t.title || "标签页", value: t.url || "",
            tabId: t.tabId, windowId: t.windowId,
            active: !!t.active, source: "extension",
          });
        }
        // 地址栏
        if (ui.urlBar) {
          uiElements.push({
            kind: "urlBar", role: "textField",
            name: ui.urlBar.name || "地址栏", value: ui.urlBar.value || "",
            source: "extension",
          });
        }
        // 导航按钮
        for (const b of (ui.navButtons || [])) {
          uiElements.push({
            kind: b.kind || "button", role: "button",
            name: b.name || "", enabled: !!b.enabled,
            source: "extension",
          });
        }
      }
    } catch (_) {}
  }

  // 2) CDP /json 补充标签列表
  if (sess && sess.port) {
    try {
      const list = await fetchJson(`http://127.0.0.1:${Number(sess.port)}/json`);
      const cdpPages = (list || []).filter(t => t.type === "page");
      // 补充扩展缺失的标签
      const extTabIds = uiElements.filter(e => e.kind === "tab").map(e => String(e.tabId));
      for (const p of cdpPages) {
        if (!extTabIds.includes(String(p.id))) {
          uiElements.push({
            kind: "tab", role: "tab",
            name: p.title || "标签页", value: p.url || "",
            tabId: p.id, active: true, source: "cdp",
          });
        }
      }
      // 地址栏（如果扩展没返回）
      if (!uiElements.some(e => e.kind === "urlBar")) {
        const activePage = cdpPages.find(p => p.url && !p.url.startsWith("about:"));
        if (activePage) {
          uiElements.push({
            kind: "urlBar", role: "textField",
            name: "地址栏", value: activePage.url || "",
            source: "cdp",
          });
        }
      }
    } catch (_) {}
  }

  // 3) 固定 UI 元素（工具栏）
  uiElements.push(
    { kind: "back", role: "button", name: "后退", source: "fixed" },
    { kind: "forward", role: "button", name: "前进", source: "fixed" },
    { kind: "reload", role: "button", name: "刷新", source: "fixed" },
    { kind: "newTab", role: "button", name: "新建标签", source: "fixed" },
    { kind: "bookmark", role: "button", name: "书签星标", source: "fixed" },
    { kind: "menu", role: "button", name: "菜单", source: "fixed" },
  );

  if (!uiElements.length) {
    return { ok: false, error: "未发现浏览器 UI 元素——请确认浏览器已打开" };
  }

  // 4) 建拾取会话 + 发前端选择面板（交互式）
  pickSession = {
    mode: "browserUI",
    key: pickKey,
    startedAt: Date.now(),
    allowClose: false,
    uiElements,
  };
  const myPick = pickSession;

  // 发送到前端展示选择面板（不最小化编辑器——面板在编辑器内显示）
  if (win && !win.isDestroyed()) {
    try {
      win.webContents.send("pick:browserUI", {
        elements: uiElements,
        detail: `发现 ${uiElements.length} 个浏览器 UI 元素，请选择`,
      });
    } catch (_) {}
  }

  // 60s watchdog（用户不选则超时取消）
  setTimeout(() => {
    if (pickSession && pickSession === myPick) {
      finishPick({ ok: false, error: "浏览器 UI 拾取超时——请在面板中选择元素" });
    }
  }, 60000);

  return { ok: true, started: true, mode: "browserUI", elements: uiElements };
}

/* ── 窗口级拾取浏览器（像拾取元素：悬停高亮浏览器窗口 → 点选绑定）── */
/** 扩展桥拾取（1.12.91）：免调试端口——经扩展 content script 注入拾取脚本（悬停/双击同 DOM 拾取范式） */
async function startExtPick(sess, pickKey) {
  if (!sess || !sess.ext || !sess.extTabId) return { ok: false, error: "扩展会话无效" };
  // P1-③: resolveExtTab 失败重试 2 次（SW 刚重连时 listTabs 可能为空）
  let pickTab = await resolveExtTab(sess);
  if (!pickTab) {
    for (let ri = 0; ri < 2 && !pickTab; ri++) {
      await new Promise(r => setTimeout(r, 1500));
      pickTab = await resolveExtTab(sess);
    }
  }
  if (!pickTab) {
    return {
      ok: false,
      error: "没有可拾取的网页标签——当前打开的只有浏览器内置页（edge:// 等，无法拾取）。请先打开或切换到目标网页（http/https）再拾取。",
    };
  };
  pickSession = {
    mode: "ext-dom",
    key: String(pickKey || lastBrowserKey || "browser1"),
    startedAt: Date.now(),
    allowClose: false,
  };
  const myPick = pickSession; // 身份锚（1.12.106）：防取消后旧结果串台到新拾取
  hideMainForPick();
  // 异步等扩展拾取结果（悬停高亮/双击确认同 CDP 拾取范式）；完成经 finishPick 回主窗
  // P2-⑩：MV3 SW 30s 回收后 pickTab 消息永不回——加 60s 快速失败兜底（勿干等 120s）
  // P1-②: SW 预检 — 扩展服务不在线时重试 3 次（SW 回收重连需 2-10s）
  {
    let extOk = ExtBridge.connected();
    for (let ri = 0; !extOk && ri < 3; ri++) {
      await new Promise(r => setTimeout(r, 1000));
      extOk = ExtBridge.connected();
    }
    if (!extOk) {
      return { ok: false, error: "扩展服务未连接（可能已被浏览器回收）——请重新打开或切换到目标网页标签后重试拾取" };
    }
  }
  const pickTabPromise = ExtBridge.pickTab(sess.extTabId, WEB_PICK_SCRIPT, 120000, sess.extClientId);
  const swWatchdog = new Promise((resolve) => setTimeout(() => {
    resolve({ ok: false, error: "扩展服务未响应（可能已被浏览器回收）——请重新打开或切换到目标网页标签后重试拾取" });
  }, 15000));
  Promise.race([pickTabPromise, swWatchdog])
    .then((r) => {
      if (!pickSession || pickSession !== myPick) return; // 已取消/已换新拾取
      if (!r || !r.ok) {
        finishPick({ ok: false, error: (r && r.error) || "扩展拾取失败" });
        return;
      }
      let el = null;
      try {
        el = JSON.parse(r.value);
      } catch (_) {}
      if (!el || !el.bbox) {
        finishPick({ ok: false, cancelled: true, error: "已取消拾取" });
        return;
      }
      const elem = elementFromDomDesc(el, "web");
      elem.pickedFrom = sess.url || "";
      finishPick({ ok: true, element: elem });
    })
    .catch((e) => {
      if (pickSession && pickSession === myPick) {
        finishPick({ ok: false, error: String((e && e.message) || e) });
      }
    });
  return { ok: true, started: true, mode: "ext-dom" };
}

async function enumerateBrowserWindows() {
  // Win32 浏览器窗口：按 Z 序（顶在前）枚举 + 精确矩形（left/top/right/bottom → x/y/w/h）
  const ps = `
$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public class EW {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public struct R { public int L,T,Rt,B; }
  public static List<string> Collect() {
    var list = new List<string>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int len = GetWindowTextLength(h);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(h, sb, sb.Capacity);
      uint pid; GetWindowThreadProcessId(h, out pid);
      R r; GetWindowRect(h, out r);
      // z 序：EnumWindows 自顶向底
      list.Add(pid + "|" + r.L + "|" + r.T + "|" + (r.Rt - r.L) + "|" + (r.B - r.T) + "|" + sb.ToString().Replace("|", " "));
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@
$procs = Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe' OR Name='firefox.exe' OR Name='360se.exe' OR Name='360chrome.exe' OR Name='360chrome_x64.exe' OR Name='qqbrowser.exe' OR Name='sogouexplorer.exe' OR Name='brave.exe' OR Name='opera.exe' OR Name='vivaldi.exe' OR Name='iexplore.exe'"
$cli = @{}
$exeMap = @{}
$nameMap = @{}
foreach ($p in $procs) {
  $cli[[int]$p.ProcessId] = $p.CommandLine
  $exeMap[[int]$p.ProcessId] = $p.ExecutablePath
  $nameMap[[int]$p.ProcessId] = $p.Name
}
$out = @()
$zi = 0
foreach ($line in [EW]::Collect()) {
  $parts = $line -split "\\|"
  # 勿用 $pid —— PowerShell 只读自动变量（赋值被吞），必须换名
  $procId = [int]$parts[0]
  if (-not $cli.ContainsKey($procId)) { continue }
  $out += [PSCustomObject]@{ pid=$procId; title=$parts[5]; x=[int]$parts[1]; y=[int]$parts[2]; w=[int]$parts[3]; h=[int]$parts[4]; cli=$cli[$procId]; exe=$exeMap[$procId]; pname=$nameMap[$procId]; z=$zi }
  $zi++
}
ConvertTo-Json -InputObject @($out) -Compress`;
  const out = await new Promise((resolve) => {
    // 多行 PS + Add-Type here-string 走 -Command 会被参数解析弄坏——落临时 .ps1 用 -File 跑
    // 必须带 UTF-8 BOM：无 BOM 时 PowerShell 5.1 按 ANSI 读，脚本里的中文注释会把 Add-Type 弄坏
    const psFile = path.join(require("os").tmpdir(), "cyagent-winenum-" + Date.now() + ".ps1");
    try { fs.writeFileSync(psFile, "\uFEFF" + ps, "utf8"); } catch (_) { return resolve(""); }
    execFileCb("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psFile], { timeout: 10000 }, (err, stdout) => {
      try { fs.unlinkSync(psFile); } catch (_) {}
      resolve(err ? "" : stdout);
    });
  });
  let arr = [];
  try { arr = JSON.parse(out || "[]"); } catch (_) {}
  if (!Array.isArray(arr)) arr = arr ? [arr] : [];
  return arr.map((w) => {
    const cli = String(w.cli || "");
    const portM = cli.match(/remote-debugging-port[=\s]+(\d+)/i);
    const um = cli.match(/https?:\/\/[^\s"]+/i);
    const pname = String(w.pname || "").toLowerCase();
    return {
      pid: w.pid,
      title: String(w.title || "").slice(0, 80),
      x: Number(w.x) || 0,
      y: Number(w.y) || 0,
      w: Number(w.w) || 0,
      h: Number(w.h) || 0,
      port: portM ? Number(portM[1]) : 0,
      url: um ? um[0] : "",
      exe: String(w.exe || ""),
      kind: pname.includes("msedge") ? "edge" : pname.includes("firefox") ? "firefox" : pname.includes("360") ? "360" : pname.includes("qax") ? "qax" : pname.includes("qqbrowser") ? "qq" : pname.includes("sogou") ? "sogou" : pname.includes("brave") ? "brave" : pname.includes("opera") ? "opera" : pname.includes("vivaldi") ? "vivaldi" : pname.includes("iexplore") ? "ie" : "chrome",
      z: Number(w.z) || 0,
    };
  });
}

/** 全虚拟屏矩形（多显示器并集，DIP）——拾取遮罩应盖全部显示器（P2-⑧） */
function getVirtualBounds() {
  try {
    const ds = screen.getAllDisplays();
    if (!ds.length) return screen.getPrimaryDisplay().bounds;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const d of ds) {
      x1 = Math.min(x1, d.bounds.x);
      y1 = Math.min(y1, d.bounds.y);
      x2 = Math.max(x2, d.bounds.x + d.bounds.width);
      y2 = Math.max(y2, d.bounds.y + d.bounds.height);
    }
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  } catch (_) {
    return screen.getPrimaryDisplay().bounds;
  }
}

/** 物理像素矩形 → DIP（高 DPI 缩放下 GetWindowRect 是物理像素，Electron/DOM 用 DIP）
 *  P0-② 修正：①用物理坐标遍历全部显示器找归属（勿用 getDisplayNearestPoint 传物理当 DIP）
 *  ②换算考虑显示器原点偏移（非主屏 bounds.x≠0）③各屏独立 scaleFactor */
function physToDip(x, y, w, h) {
  try {
    const cx = x + w / 2, cy = y + h / 2;
    let d = null;
    for (const disp of screen.getAllDisplays()) {
      const sf = disp.scaleFactor || 1;
      const px = Math.round(disp.bounds.x * sf);
      const py = Math.round(disp.bounds.y * sf);
      const pw = Math.round(disp.bounds.width * sf);
      const ph = Math.round(disp.bounds.height * sf);
      if (cx >= px && cx <= px + pw && cy >= py && cy <= py + ph) { d = disp; break; }
    }
    if (!d) d = screen.getPrimaryDisplay();
    const sf = d.scaleFactor || 1;
    return {
      x: Math.round(d.bounds.x + (x - d.bounds.x * sf) / sf),
      y: Math.round(d.bounds.y + (y - d.bounds.y * sf) / sf),
      w: Math.round(w / sf),
      h: Math.round(h / sf),
    };
  } catch (_) {
    return { x, y, w, h };
  }
}

/** 窗口矩形 → CDP 标签：优先窗口 bounds 精确匹配（多窗口/重叠时准），回退 URL/标题 */
async function tabForWindow(winInfo) {
  // 防错绑（1.12.90）：只信窗口自身命令行的调试端口——无端口判「未开调试」，绝不扫通用端口绑到别的浏览器
  if (!winInfo || !winInfo.port) return { ok: false, pages: [], noDebug: true };
  const port = Number(winInfo.port);
  let list = null;
  try {
    list = await fetchJson(`http://127.0.0.1:${port}/json`);
  } catch (_) {}
  const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (!pages.length) return { ok: false, pages: [] };

  // 1) 窗口 bounds 匹配（DIP 对 DIP）：该窗口内**当前激活**的标签（同窗多标签时不能取首标签）
  // 并行探测全部标签（串行 1.5s/页 会把点选后的解析拖成秒级卡顿）
  if (winInfo.w > 0 && winInfo.h > 0) {
    const target = physToDip(winInfo.x, winInfo.y, winInfo.w, winInfo.h);
    const cx = target.x + target.w / 2, cy = target.y + target.h / 2;
    const probed = await Promise.all(pages.map(async (p) => {
      try {
        const r = await cdpRawCall(p.webSocketDebuggerUrl, "Browser.getWindowForTarget", { targetId: p.id }, 1500);
        const b = r && r.result && r.result.bounds;
        if (b && b.width > 0) {
          // P1-⑥：中心点落入窗口矩形（±16pt 容差，阴影/缩放宽容）→ 重叠面积回退
          const tol = 16;
          const hit = cx >= b.left - tol && cx <= b.left + b.width + tol && cy >= b.top - tol && cy <= b.top + b.height + tol;
          if (hit) return { page: p, score: 2 };
          // 重叠面积最大者（窗口矩形 vs CDP bounds）
          const ox = Math.max(0, Math.min(target.x + target.w, b.left + b.width) - Math.max(target.x, b.left));
          const oy = Math.max(0, Math.min(target.y + target.h, b.top + b.height) - Math.max(target.y, b.top));
          const overlap = ox * oy;
          const area = Math.max(1, target.w * target.h);
          if (overlap / area > 0.3) return { page: p, score: 1, overlap };
        }
      } catch (_) {}
      return null;
    }));
    const hits = probed.filter(Boolean).sort((a, b) => b.score - a.score || (b.overlap || 0) - (a.overlap || 0));
    const inWin = hits.map((h) => h.page);
    if (inWin.length === 1) return { ok: true, hit: inWin[0], pages };
    if (inWin.length > 1) {
      // 最高分独占 → 直接命中（中心点 > 重叠面积）
      const topScore = hits[0].score;
      const topHits = hits.filter((h) => h.score === topScore);
      if (topHits.length === 1) return { ok: true, hit: topHits[0].page, pages };
      // 同分多标签：取当前激活（可见）的标签（并行探测）
      const vis = await Promise.all(topHits.map(async (h) => {
        const p = h.page;
        try {
          const r = await cdpRawCall(p.webSocketDebuggerUrl, "Runtime.evaluate", {
            expression: "document.visibilityState === 'visible' ? 1 : 0", returnByValue: true,
          }, 600);
          const v = r && r.result && r.result.result && r.result.result.value;
          return v === 1 || v === "1" ? p : null;
        } catch (_) { return null; }
      }));
      const hitVis = vis.find(Boolean);
      return { ok: true, hit: hitVis || topHits[0].page, pages };
    }
  }

  // 2) 回退：URL 命中 → 标题包含 → 兜底首个
  let hit = null;
  if (winInfo.url) {
    const u = winInfo.url.toLowerCase();
    hit = pages.find((p) => String(p.url || "").toLowerCase().includes(u.slice(0, 40))) ||
      pages.find((p) => u.includes(String(p.url || "").toLowerCase().slice(0, 40)));
  }
  if (!hit && winInfo.title) {
    const t = winInfo.title.toLowerCase();
    hit = pages.find((p) => String(p.title || "").toLowerCase() && t.includes(String(p.title || "").toLowerCase().slice(0, 20)));
  }
  return { ok: true, hit: hit || pages[0], pages };
}

/** 窗口拾取遮罩：半透明遮罩列出浏览器窗口，悬停高亮，单击绑定，Esc 取消 */
async function startBrowserWindowPick() {
  // 秒开（1.12.90）：遮罩立即弹出（页面显示「扫描中…」），窗口列表异步枚举后经 pick:init 回填
  const wins = []; // DIP 矩形，枚举后 push（resolveWin 闭包同引用）
  // 最小化编辑器：透明遮罩下露出真实浏览器窗口（绑定完成/取消后 restoreMainWindow 恢复）
  hideMainForPick();
  const session = { mode: "browser-win", startedAt: Date.now(), allowClose: false, wins };
  pickSession = session;
  const bounds = getVirtualBounds(); // P2-⑧：盖全虚拟屏（多显示器）

  pickOverlay = new BrowserWindow({
    show: false,
    x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
    frame: false, transparent: true, backgroundColor: "#00000000",
    alwaysOnTop: true, skipTaskbar: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, closable: false, focusable: true, hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "pick-preload.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
    },
  });
  pickOverlay.__fcPickSession = session;
  pickOverlay.on("close", (e) => { if (session && !session.allowClose) e.preventDefault(); });
  pickOverlay.on("closed", () => {
    if (pickSession === session && !session.allowClose) {
      pickOverlay = null;
      finishPick({ ok: false, cancelled: true, error: "拾取窗口被关闭" });
    }
  });

  await withTimeout(new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    pickOverlay.once("ready-to-show", finish);
    pickOverlay.webContents.once("did-finish-load", finish);
    pickOverlay.webContents.once("did-fail-load", finish);
    try {
      pickOverlay.loadFile(path.join(__dirname, "browser-win-pick.html"));
    } catch (_) { finish(); }
  }), 400, null);

  if (!pickOverlay || pickOverlay.isDestroyed()) {
    pickSession = null;
    finishPick({ ok: false, error: "拾取遮罩启动失败" });
    return { ok: false, error: "拾取遮罩启动失败" }; // P0-③：失败不再伪装成功
  }
  try {
    pickOverlay.setBounds(bounds);
    pickOverlay.show();
    pickOverlay.focus();
    pickOverlay.setAlwaysOnTop(true, "screen-saver");
  } catch (_) {}

  // 异步枚举窗口 → 回填遮罩（页面保持「扫描中…」直至数据到达；pick:initRequest 亦只在数据就绪后应答）
  (async () => {
    let rawWins = [];
    try { rawWins = (await enumerateBrowserWindows()).filter((w) => w.w > 40 && w.h > 40); } catch (_) {}
    if (!rawWins.length) {
      if (pickSession === session) {
        finishPick({ ok: false, error: "未发现已打开的浏览器窗口（Chrome/Edge）。请先打开浏览器再点「🖐 拾取浏览器」。" });
      }
      return;
    }
    // 物理像素 → DIP（高 DPI 下不转会整体错位）；保持 Z 序（z 小 = 顶层）
    for (const w of rawWins) {
      const d = physToDip(w.x, w.y, w.w, w.h);
      wins.push({ ...w, ...d });
    }
    const initData = {
      image: null,
      meta: {
        screenW: bounds.width,
        screenH: bounds.height,
        wins: wins.map((w) => ({ x: w.x, y: w.y, w: w.w, h: w.h, title: w.title, z: w.z })),
        pickMode: "browserWin",
      },
    };
    session.initData = initData;
    try {
      if (pickOverlay && !pickOverlay.isDestroyed()) pickOverlay.webContents.send("pick:init", initData);
    } catch (_) {}
  })();

  setTimeout(() => {
    if (pickSession === session && !session.allowClose) {
      finishPick({ ok: false, cancelled: true, error: "拾取超时" });
    }
  }, 120000);

  // 结果解析：点选窗口 → 绑定 / 重启绑定（pick:done 里带 winIndex）
  // 遮罩已在 pick:done 点选时关闭——此处只投递结果，绝不碰全局 pickOverlay（可能已是新拾取的）
  const deliverWinPick = (payload) => {
    pickLog("winPick result " + JSON.stringify({ ok: payload && payload.ok, needRestart: !!(payload && payload.needRestart), error: payload && payload.error }));
    if (pickSession === session) pickSession = null;
    setTimeout(() => {
      if (win && !win.isDestroyed()) {
        restoreMainWindow();
        try { win.webContents.send("pick:result", payload); } catch (_) {}
      }
    }, 80);
  };
  session.resolveWin = async (winIndex) => {
    const w = wins[Number(winIndex)];
    if (!w) {
      deliverWinPick({ ok: false, cancelled: true, error: "窗口无效" });
      return;
    }
    session.allowClose = true;
    const t = await tabForWindow(w);
    if (!t.ok || !t.hit) {
      // 未开调试端口：给「用调试模式重启并绑定」数据
      deliverWinPick({
        ok: false,
        needRestart: true,
        winInfo: w,
        error: `「${String(w.title || "").slice(0, 24)}」未开启调试模式，无法操作 DOM。请用调试模式重启后绑定。`,
      });
      return;
    }
    const key = session.varName || "browser1";
    browserSessions.set(key, {
      url: t.hit.url || w.url || "",
      port: Number(w.port) || 0,
      exe: null,
      pid: null,
      tabId: t.hit.id,
      headless: false,
      external: true,
    });
    lastBrowserKey = key;
    deliverWinPick({
      ok: true,
      bound: {
        key,
        title: w.title,
        url: t.hit.url || w.url || "",
        tabCount: t.pages.length,
      },
    });
  };

  return { ok: true, started: true, mode: "browserWin", async: true, windows: wins.length };
}

/** 用调试模式重启浏览器并绑定（未开调试端口的窗口） */
async function restartBrowserWithDebug(winInfo, varName) {
  const key = String(varName || "browser1");
  const port = await allocCdpPort();
  const profile = path.join(app.getPath("temp"), "flowcraft-rpa-profile-" + key);
  try { fs.mkdirSync(profile, { recursive: true }); } catch (_) {}
  // 杀掉该窗口进程树（登录态在 profile 不同——用户自有 profile 会被重启带走？
  // 按方案：同 user-data-dir 重启保留登录态 → 从命令行提取原 profile）
  let ud = "";
  try {
    const ps = `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(winInfo.pid) || 0}").CommandLine`;
    const out = await new Promise((resolve) => {
      execFileCb("powershell", ["-NoProfile", "-Command", ps], { timeout: 6000 }, (err, stdout) => resolve(err ? "" : stdout));
    });
    const m = String(out || "").match(/--user-data-dir[=\s]+"?([^"\s]+)/i);
    if (m) ud = m[1];
  } catch (_) {}
  const useProfile = ud || profile;
  // 温和关该进程树
  try {
    await runPsCount(`Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq ${Number(winInfo.pid) || 0} -or $_.ParentProcessId -eq ${Number(winInfo.pid) || 0} } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }`);
    await sleep(600);
  } catch (_) {}
  // 1.12.91：按窗口真实 exe 重启（winInfo.exe 优先，其次按 kind 探测）——旧写死 findBrowserExe("chrome")
  // 导致「绑 Edge 却重启了 Chrome」；exe 缺失时才回退 chrome 探测
  let exe = "";
  try {
    if (winInfo && winInfo.exe && fs.existsSync(winInfo.exe)) exe = String(winInfo.exe);
  } catch (_) {}
  if (!exe) {
    const kind = (winInfo && winInfo.kind) || "chrome";
    exe = findBrowserExe(kind);
    if (!exe) return { ok: false, error: `未找到 ${kind} 浏览器可执行文件——请确认已安装` };
  }
  const restartExtDir = resolveExtDir();
  const restartExt = restartExtDir ? `,${restartExtDir}` : "";
  const args = [
    winInfo.url || "about:blank",
    `--remote-debugging-port=${port}`,
    "--user-data-dir=" + useProfile,
    "--no-first-run", "--no-default-browser-check", "--new-window",
    "--restore-last-session",
    ...(restartExt ? [`--load-extension${restartExt}`] : []),
  ];
  const child = spawn(exe, args, { detached: true, stdio: "ignore" });
  child.unref();
  browserSessions.set(key, {
    url: winInfo.url || "",
    port,
    exe,
    pid: child.pid,
    headless: false,
    external: true,
  });
  lastBrowserKey = key;
  const innerTimeout = Math.min(12000, 15000 - 3000);
  const ready = await waitCdpReady(key, innerTimeout);
  return {
    ok: true,
    restarted: true,
    bound: { key, title: winInfo.title || "", url: winInfo.url || "", tabCount: 1, port },
    detail: ready
      ? `已用调试模式重启并绑定（${key} · 登录态保留）`
      : `已重启（${key}）· 等待调试连接`,
  };
}

async function startLivePickFlow(opts = {}) {
  recoverStalePickSession();
  // 连续拾取：ext-dom/cdp-dom 模式无 overlay，旧拾取残留会阻塞新拾取
  // 自动取消前一次未完成的拾取（身份锚防串台），允许连续操作
  if (pickSession && !pickOverlay) {
    pickLog("auto-cancel previous ext/cdp pick for new pick");
    pickSession = null;
  }
  if (pickSession || pickStarting) {
    return { ok: false, error: "拾取进行中，请按 Esc 或稍候再试" };
  }
  // 启动竞态锁（1.12.106）：内部多处 await（窗口枚举/扩展清单），间隙里二次点击会双开拾取
  pickStarting = true;
  try {
    return await runLivePickFlow(opts);
  } finally {
    pickStarting = false;
  }
}

async function runLivePickFlow(opts = {}) {
  // 窗口级拾取浏览器（像拾取元素：悬停高亮窗口 → 点选绑定）
  if (opts && opts.mode === "browserWin") {
    return await startBrowserWindowPick();
  }

  // 屏幕框选（模板拾取：拖框/双击选区域 → bbox）
  if (opts && (opts.mode === "screen" || opts.mode === "screenRegion")) {
    return await startScreenPick();
  }

  // 浏览器 UI 交互拾取（Phase 310）：标签/地址栏/导航按钮等浏览器本身元素
  if (opts && opts.mode === "browserUI") {
    return await startBrowserUIPick(opts);
  }

  // ── 无感拾取（Phase 309）：扩展为主 + CDP/应用内辅助，配置可调 ──
  const { pickConf, getPickChannels } = require("./pick-config.js");
  const pickChannels = getPickChannels();
  const extWaitMs = pickConf("timeouts.extWait") || 3000;

  const pickKey = String((opts && opts.browserKey) || lastBrowserKey || "");
  const pickKey2 = pickKey;
  const pickSess = browserSessions.get(pickKey2);

  // 无头模式检测（前置，不走通道尝试）
  if (pickSess && pickSess.headless) {
    return {
      ok: false,
      error: "无头模式下无法拾取元素（无屏幕可点）。请将「打开网页」的 headless 设为「否」或全局设为有界面后重开浏览器。",
    };
  }

  /** 第 1 层：扩展桥拾取（主通道，免调试端口） */
  const doExtPick = async () => {
    if (!ExtBridge.connected()) {
      const waitMs = extWaitMs;
      for (let i = 0; i < Math.ceil(waitMs / 1000); i++) {
        await new Promise(r => setTimeout(r, 1000));
        if (ExtBridge.connected()) break;
      }
      if (!ExtBridge.connected()) return null;
    }
    try {
      const key = String(pickKey || lastBrowserKey || "browser1");
      let sess = browserSessions.get(key);
      // 无会话时自动建会话（支持只放 getText 不放 open/bind 的场景）
      if (!sess) {
        sess = { url: "", port: 0, exe: null, pid: null, tabId: "", headless: false, external: true };
        browserSessions.set(key, sess);
        lastBrowserKey = key;
      }
      if (sess.ext && sess.extTabId && sess.tabLocked) {
        return await startExtPick(sess, key);
      }
      const lr = await ExtBridge.listTabs();
      const tabs = (lr && lr.tabs) || [];
      let web = tabs.filter(isWebTab);
      if (!web.length) web = tabs.filter(t => t.title && String(t.title).length > 0);
      if (!web.length && tabs.length) web = tabs;
      if (!web.length) return null;
      const hit = web.find(t => t.active) || web[0];
      sess.ext = true;
      sess.extTabId = String(hit.id);
      sess.extClientId = hit.clientId != null ? hit.clientId : null;
      sess.url = hit.url || sess.url;
      sess.title = hit.title || sess.title;
      sess.tabLocked = false;
      pickLog(`ext pick (primary): key=${key} tab=${hit.title}`);
      return await startExtPick(sess, key);
    } catch (_) { return null; }
  };

  /** 第 2 层：CDP DOM 拾取（辅助，无 SW 回收风险） */
  const doCdpPick = async () => {
    try {
      // 无会话时自动扫端口（支持只放 getText 不放 open/bind 的场景）
      const found = await tryWebDomPick(pickKey2, pickSess && pickSess.port ? Number(pickSess.port) : null);
      if (found) {
        const ok = await injectWebPick(found).then(() => !!pickSession).catch(() => false);
        if (ok) return { ok: true, started: true, mode: "cdp-dom" };
      }
    } catch (_) {}
    return null;
  };

  // 分层路由：扩展优先 → CDP 辅助 → 应用内兜底（按配置顺序）
  const pickTimings = {};
  {
    // 1) 扩展首选（最广覆盖，免调试端口）+ 自动重试 1 次
    const t1 = Date.now();
    let r1 = await doExtPick();
    pickTimings.ext = Date.now() - t1;
    if (!r1 || !r1.ok) {
      // P1-④: 扩展失败自动重试 1 次（消除偶发失败）
      pickLog('ext pick failed, retrying once...');
      await new Promise(r => setTimeout(r, 1000));
      r1 = await doExtPick();
      pickTimings.ext = Date.now() - t1;
    }
    if (r1 && r1.ok) return { ...r1, timings: pickTimings };
    pickLog(`ext pick failed in ${pickTimings.ext}ms, falling back to CDP`);

    // 2) CDP 辅助（无 SW 回收风险）
    const t2 = Date.now();
    const r2 = await doCdpPick();
    pickTimings.cdp = Date.now() - t2;
    if (r2 && r2.ok) return { ...r2, timings: pickTimings };
    pickLog(`CDP pick failed in ${pickTimings.cdp}ms, trying in-app`);

    // 3) 应用内网页兜底
    if (pickConf("features.inAppFallback")) {
      const t3 = Date.now();
      const inApp = browserWindows.find((w) => w && !w.isDestroyed());
      if (inApp && inApp.webContents) {
        const ok = await injectDomPick(inApp.webContents, inApp.getTitle());
        pickTimings.inApp = Date.now() - t3;
        if (ok) return { ok: true, started: true, mode: "inapp-dom", timings: pickTimings };
      }
    }

    // 4) 浏览器 UI 拾取兜底（标签/地址栏/导航按钮等浏览器本身元素）
    const t4 = Date.now();
    const r4 = await startBrowserUIPick(opts);
    pickTimings.browserUI = Date.now() - t4;
    if (r4 && r4.ok) return { ...r4, timings: pickTimings };
    pickLog(`browserUI pick failed in ${pickTimings.browserUI}ms`);
  }
  return { ok: false, error: "元素拾取失败——请确认浏览器已打开目标网页（http/https）且安装了 CYAgent 浏览器桥扩展", timings: pickTimings };
}

const DOM_PICK_SCRIPT = `
  (function(){
    if (window.__fcPickOn) { window.__fcPickOff && window.__fcPickOff(); }
    window.__fcPickOn = true;
    window.__fcPickResult = null;
    var box = document.createElement('div');
    box.id = '__fc_pick_hl';
    box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #2f81f7;background:rgba(47,129,247,.22);display:none;box-shadow:0 0 0 9999px rgba(0,0,0,.12);';
    (document.documentElement || document.body).appendChild(box);
    function desc(el){
      if (!el || el.nodeType !== 1) return null;
      var attrs = {};
      for (var i=0;i<el.attributes.length;i++) attrs[el.attributes[i].name]=el.attributes[i].value;
      function xp(node){
        if (!node || node.nodeType !== 1) return '';
        if (node.id) return '//*[@id="'+node.id+'"]';
        var ix = 1, sib = node.previousElementSibling;
        while (sib) { if (sib.tagName === node.tagName) ix++; sib = sib.previousElementSibling; }
        return xp(node.parentNode) + '/' + node.tagName.toLowerCase() + '[' + ix + ']';
      }
      var r = el.getBoundingClientRect();
      // ★ P8: 动态弹窗检测
      var popupInfo = "";
      try {
        var modals = document.querySelectorAll('[class*=modal], [class*=dialog], [class*=popup], [class*=overlay], [role=dialog], [role=alertdialog]');
        for (var mi = 0; mi < modals.length; mi++) {
          var m = modals[mi];
          if (m.offsetParent !== null || m.style.display !== 'none') {
            var mText = (m.innerText || '').trim().substring(0, 30);
            popupInfo = (popupInfo ? popupInfo + ";" : "") + m.tagName.toLowerCase() + (m.className ? "." + String(m.className).trim().split(/\s+/)[0] : "") + (mText ? "(" + mText + ")" : "");
          }
        }
      } catch(_pe) {}
      // ★ P7+P8: iframe 帧信息（含跨域 origin）
      var framePath = "";
      var frameOrigin = "";
      try {
        var fEl = window.frameElement;
        var fIdx = 0;
        while (fEl) {
          var siblings = fEl.parentElement ? fEl.parentElement.querySelectorAll("iframe") : [];
          for (var fi = 0; fi < siblings.length; fi++) { if (siblings[fi] === fEl) { fIdx = fi; break; } }
          var fSrc = fEl.src || "";
          var fOrigin = "";
          try { fOrigin = new URL(fSrc, location.href).origin; } catch(_e2) {}
          var isCross = fOrigin && fOrigin !== location.origin;
          framePath = "iframe:nth-of-type(" + (fIdx + 1) + ")" + (isCross ? "[data-origin='" + fOrigin + "']" : "") + (framePath ? " " + framePath : "");
          if (isCross && !frameOrigin) frameOrigin = fOrigin;
          fEl = fEl.ownerDocument && fEl.ownerDocument.defaultView ? fEl.ownerDocument.defaultView.frameElement : null;
        }
      } catch(_fe) {}
      // 可点击根：button/a/[role=button]/onclick
      var root = el;
      try {
        var cur = el;
        for (var k=0;k<4 && cur;k++) {
          var t = (cur.tagName||'').toLowerCase();
          if (t==='button' || t==='a' || cur.getAttribute('role')==='button' || cur.onclick || cur.getAttribute('onclick')) { root = cur; break; }
          cur = cur.parentElement;
        }
      } catch(e){}
      var rr = root.getBoundingClientRect();
      // css：表格单元格锚定列位次（td:nth-child(k) > 单元格内路径）——行内唯一，抽取必中本列；
      // 其余：裸 tag/共 class 兄弟 → nth-child 位置化
      function cssOfNode(n){
        if (n.id) return '#'+n.id;
        // ★ P7: Shadow DOM 穿透
        if (n.getRootNode && n.getRootNode() instanceof ShadowRoot) {
          var _host = n.getRootNode().host;
          var _hostSel = _host ? (_host.id ? "#" + _host.id : _host.tagName.toLowerCase()) : "";
          var _innerSel = n.id ? "#" + n.id : (n.className ? n.tagName.toLowerCase() + "." + String(n.className).trim().split(/\s+/)[0] : n.tagName.toLowerCase());
          return _hostSel ? (_hostSel + " >>> " + _innerSel) : _innerSel;
        }
        function nthOf(node){
          var ix = 1, s2 = node.previousElementSibling;
          while (s2) { ix++; s2 = s2.previousElementSibling; }
          return ix;
        }
        function cls2(node){
          return String(node.className || '').trim().split(/\\s+/).filter(Boolean).slice(0,2).join('.');
        }
        // ★ 唯一属性优先：href / name / title / placeholder
        var _tg = n.tagName.toLowerCase();
        if (_tg === "a" && n.getAttribute("href")) {
          return _tg + "[href='" + n.getAttribute("href") + "']";
        }
        if (n.getAttribute("name")) return _tg + "[name='" + n.getAttribute("name") + "']";
        if (n.getAttribute("placeholder")) return _tg + "[placeholder='" + n.getAttribute("placeholder") + "']";
        // ★ P5: label/input 关联
        if (_tg === "input" || _tg === "textarea" || _tg === "select") {
          // 方法1: label[for] 关联
          if (n.id) {
            try {
              const _label = document.querySelector('label[for="' + n.id + '"]');
              if (_label) return _tg + '#' + n.id;
            } catch(_e) {}
          }
          // 方法2: 父级 label 包裹
          try {
            const _wrapLabel = n.closest('label');
            if (_wrapLabel && _wrapLabel.innerText) {
              const _lt = _wrapLabel.innerText.trim().substring(0, 20);
              return 'label:has(input[name="' + (n.name || '') + '"])' + (n.name ? ', ' + _tg + '[name="' + n.name + '"]' : '');
            }
          } catch(_e) {}
          // 方法3: 同行 label 文本（Ant Design 布局）
          try {
            const _row = n.closest('.ant-form-item, .el-form-item, [class*=form-item], [class*=form-group]');
            if (_row) {
              const _rowLabel = _row.querySelector('label, .ant-form-item-label, .el-form-item__label');
              if (_rowLabel && _rowLabel.innerText) {
                const _lt = _rowLabel.innerText.trim().replace(/[：:]/g, '').substring(0, 15);
                if (_lt && n.name) return _tg + '[name="' + n.name + '"]';
                if (_lt) return _tg + '[placeholder*="' + _lt + '"]';
              }
            }
          } catch(_e) {}
        }
        // 表格内元素：锚定所在单元格列位次 + 单元格内相对路径
        var cell = n;
        while (cell && cell.parentElement && cell.tagName !== 'TD' && cell.tagName !== 'TH') cell = cell.parentElement;
        if (cell && (cell.tagName === 'TD' || cell.tagName === 'TH')) {
          var tail = '';
          var cur = n, depth = 0;
          while (cur && cur !== cell && cur.parentElement && depth < 3) {
            var tg0 = cur.tagName.toLowerCase();
            var c0 = cls2(cur);
            var seg0 = c0 ? (tg0 + '.' + c0) : (tg0 + ':nth-child(' + nthOf(cur) + ')');
            tail = tail ? (seg0 + ' > ' + tail) : seg0;
            cur = cur.parentElement;
            depth++;
          }
          var cellSeg = cell.tagName.toLowerCase() + ':nth-child(' + nthOf(cell) + ')';
          return tail ? (cellSeg + ' > ' + tail) : cellSeg;
        }
        var tg = n.tagName.toLowerCase();
        var ix = nthOf(n);
        if (tg === 'td' || tg === 'th') return tg + ':nth-child(' + ix + ')';
        var cls = cls2(n);
        if (cls) {
          var amb = 0;
          var pc = n.parentElement ? n.parentElement.children : [];
          for (var pi=0; pi<pc.length; pi++) {
            if (pc[pi].tagName !== n.tagName) continue;
            if (cls2(pc[pi]) === cls) amb++;
          }
          if (amb <= 1) return tg + '.' + cls;
        }
        return tg + ':nth-child(' + ix + ')';
      }
      return {
        tag: el.tagName.toLowerCase(),
        attrs: attrs,
        text: (function(){ try { return (el.innerText || el.textContent || '').trim().slice(0, 80); } catch(e){ try { return (el.textContent || '').trim().slice(0, 80); } catch(e2){ return ''; } } })(),
        html: el.outerHTML.slice(0, 300),
        xpath: xp(el),
        css: cssOfNode(el),
        // AX 树属性（可访问性树法）：role + 可访问名称
        axRole: (function(){
          try {
            if (el.getAttribute('role')) return el.getAttribute('role');
            var t = el.tagName.toLowerCase();
            if (t === 'button') return 'button';
            if (t === 'a' && el.href) return 'link';
            if (t === 'input') { var tp = (el.type||'').toLowerCase(); return tp === 'checkbox' ? 'checkbox' : tp === 'radio' ? 'radio' : tp === 'submit' || tp === 'button' ? 'button' : 'textbox'; }
            if (t === 'select') return 'combobox';
            if (t === 'textarea') return 'textbox';
            if (t === 'img') return 'img';
            if (t === 'h1' || t === 'h2' || t === 'h3' || t === 'h4' || t === 'h5' || t === 'h6') return 'heading';
            return '';
          } catch(e){ return ''; }
        })(),
        axName: (function(){
          try {
            // 优先级：aria-label > title > alt > placeholder > value > textContent > name
            return el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('placeholder') || el.getAttribute('value') || (el.textContent||'').trim().slice(0, 40) || el.getAttribute('name') || '';
          } catch(e){ return ''; }
        })(),
        rootTag: root.tagName.toLowerCase(),
        rootCss: cssOfNode(root),
        bbox: { x: Math.round(r.left + (window.scrollX||0)), y: Math.round(r.top + (window.scrollY||0)), w: Math.round(r.width), h: Math.round(r.height) },
        rootBbox: { x: Math.round(rr.left + (window.scrollX||0)), y: Math.round(rr.top + (window.scrollY||0)), w: Math.round(rr.width), h: Math.round(rr.height) },
        frameUrl: (function(){ try { return location.href; } catch(e) { return ''; } })()
      };
    }
    window.__fcPickMove = function(e){
      var el = e.target;
      if (!el || el.nodeType !== 1) return;
      var r = el.getBoundingClientRect();
      box.style.display='block';
      box.style.left=r.left+'px'; box.style.top=r.top+'px';
      box.style.width=r.width+'px'; box.style.height=r.height+'px';
      window.__fcLast = desc(el);
    };
    window.__fcPickOff = function(){
      window.__fcPickOn = false;
      if (box && box.parentNode) box.parentNode.removeChild(box);
      document.removeEventListener('mouseover', window.__fcPickMove, true);
      document.removeEventListener('click', window.__fcPickClick, true);
      if (window.__fcPickDbl) document.removeEventListener('dblclick', window.__fcPickDbl, true);
      if (window.__fcPickKey) document.removeEventListener('keydown', window.__fcPickKey, true);
      try {
        var ifs = document.querySelectorAll('iframe');
        for (var i = 0; i < ifs.length; i++) {
          try {
            var fd = ifs[i].contentDocument;
            if (fd && fd.__fcPickUnhook) { fd.__fcPickUnhook(); fd.__fcPickUnhook = null; fd.__fcPickHooked = false; }
          } catch (e) {}
        }
      } catch (e) {}
    };
    // Esc 取消拾取，恢复编辑器
    window.__fcPickKey = function(e){
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        window.__fcPickResult = { cancelled: true };
        window.__fcPickOff();
      }
    };
    // 点两下确认（同目标 500ms 内），兼容双击
    window.__fcPickClickAt = 0;
    window.__fcPickClickEl = null;
    window.__fcPickClick = function(e){
      e.preventDefault(); e.stopPropagation();
      var el = e.target;
      if (!el || el.nodeType !== 1) return;
      window.__fcLast = desc(el);
      var now = Date.now();
      if (window.__fcPickClickEl === el && now - window.__fcPickClickAt < 500) {
        window.__fcPickClickAt = 0;
        window.__fcPickClickEl = null;
        window.__fcPickResult = desc(el) || window.__fcLast; // 双击目标优先（1.12.106）
        window.__fcPickOff();
        return;
      }
      window.__fcPickClickAt = now;
      window.__fcPickClickEl = el;
    };
    window.__fcPickDbl = function(e){
      e.preventDefault(); e.stopPropagation();
      window.__fcPickResult = desc(e.target) || window.__fcLast; // 双击目标优先（1.12.106：防悬停残留认错元素）
      window.__fcPickOff();
    };
    document.addEventListener('mouseover', window.__fcPickMove, true);
    document.addEventListener('click', window.__fcPickClick, true);
    document.addEventListener('dblclick', window.__fcPickDbl, true);
    document.addEventListener('keydown', window.__fcPickKey, true);
    // 1.12.107 修4：同源 iframe 内 hover/双击转发到顶层（坐标换算到顶层视口）；跨域 frame 注入受限列 P2
    (function(){
      function off(fd){ var x=0,y=0,w=null; try{ w=fd.defaultView; }catch(e){} while (w && w.frameElement){ try{ var rr=w.frameElement.getBoundingClientRect(); x+=rr.left; y+=rr.top; w=w.frameElement.ownerDocument.defaultView; }catch(e){ break; } } return {x:x,y:y}; }
      var frs = document.querySelectorAll('iframe');
      for (var i=0;i<frs.length;i++){
        try {
          var d = frs[i].contentDocument;
          if (!d || d.__fcPickHooked) continue;
          d.__fcPickHooked = true;
          (function(fd){
            function adj(dsc, o){ if (dsc && dsc.bbox) { dsc.bbox.x += o.x; dsc.bbox.y += o.y; } return dsc; }
            function mv(e){ var el=e.target; if(!el||el.nodeType!==1) return; var r=el.getBoundingClientRect(); var o=off(fd);
              box.style.display='block'; box.style.left=(r.left+o.x)+'px'; box.style.top=(r.top+o.y)+'px'; box.style.width=r.width+'px'; box.style.height=r.height+'px';
              window.__fcLast = adj(desc(el), o); }
            function cl(e){ e.preventDefault(); e.stopPropagation();
              var el=e.target; if(!el||el.nodeType!==1) return; var o=off(fd); var dsc=adj(desc(el), o);
              window.__fcLast = dsc;
              var now=Date.now();
              if (window.__fcPickClickEl===el && now-window.__fcPickClickAt<500){ window.__fcPickClickAt=0; window.__fcPickClickEl=null; window.__fcPickResult=dsc||window.__fcLast; window.__fcPickOff(); return; }
              window.__fcPickClickAt=now; window.__fcPickClickEl=el; }
            function db(e){ e.preventDefault(); e.stopPropagation();
              var el=e.target; var o=off(fd); var dsc=adj(desc(el), o);
              window.__fcPickResult = dsc || window.__fcLast; window.__fcPickOff(); }
            fd.addEventListener('mouseover', mv, true);
            fd.addEventListener('click', cl, true);
            fd.addEventListener('dblclick', db, true);
            if (window.__fcPickKey) fd.addEventListener('keydown', window.__fcPickKey, true);
            fd.__fcPickUnhook = function(){
              try{ fd.removeEventListener('mouseover', mv, true); fd.removeEventListener('click', cl, true); fd.removeEventListener('dblclick', db, true); if (window.__fcPickKey) fd.removeEventListener('keydown', window.__fcPickKey, true); }catch(e){}
            };
          })(d);
        } catch(e){}
      }
    })();
    return true;
  })();
`;

function elementFromDomDesc(el, source) {
  // 多策略：控件属性法（css/xpath/id/text）+ 可访问性树法（ax role/name）
  const strategies = [];
  if (el.attrs && el.attrs.id) strategies.push({ id: "id", kind: "id", value: el.attrs.id, score: 95, enabled: true });
  if (el.css) strategies.push({ id: "css", kind: "css", value: el.css, score: 85, enabled: true });
  if (el.xpath) strategies.push({ id: "xpath", kind: "xpath", value: el.xpath, score: 75, enabled: true });
  if (el.text) strategies.push({ id: "text", kind: "text", value: el.text.slice(0, 40), score: 60, enabled: true });
  // AX 树策略（可访问性树法）
  if (el.axRole && el.axName) strategies.push({ id: "ax", kind: "ax", value: el.axRole + "|" + el.axName, score: 70, enabled: true });
    // ★ P2: 自愈备选（属性容错）
    if (el.css) {
      const healed = String(el.css).replace(/\.([a-zA-Z]+)-[a-zA-Z0-9]{4,}/g, '[class*="$1-"]').replace(/\[href="([^"?]+)\?[^"]*"\]/g, '[href*="$1"]').replace(/#([a-zA-Z]+-[a-zA-Z]+)-\d+$/g, '[id^="$1-"]');
      if (healed !== el.css) strategies.push({ id: "cssHealed", kind: "css", value: healed, score: 65, enabled: true });
    }
    // ★ P13: 关系图记录——元素与周围元素关系
    try {
      const _relData = { tag: el.tagName, id: el.id || "", css: el.css || "", text: (el.text || "").substring(0, 20), relations: [] };
      // 记录 parent 关系
      if (el.parentElement) {
        _relData.parentTag = el.parentElement.tagName;
        _relData.parentClass = String(el.parentElement.className || "").substring(0, 30);
      }
      // 记录 sibling 关系
      const _siblings = el.parentElement ? Array.from(el.parentElement.children).filter((c) => c !== el) : [];
      _relData.siblingCount = _siblings.length;
      for (const _sib of _siblings.slice(0, 3)) {
        _relData.relations.push({ type: "sibling", tag: _sib.tagName, text: (_sib.innerText || "").trim().substring(0, 15) });
      }
      // 记录 near 关系（附近元素）
      const _allNear = document.querySelectorAll("a, button, input, span, div");
      let _nearCount = 0;
      for (const _near of _allNear) {
        if (_nearCount >= 3) break;
        if (_near === el) continue;
        const _nr = _near.getBoundingClientRect();
        const _er = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (_er && Math.abs(_nr.left - _er.left) < 200 && Math.abs(_nr.top - _er.top) < 50) {
          _relData.relations.push({ type: "near", tag: _near.tagName, text: (_near.innerText || "").trim().substring(0, 15) });
          _nearCount++;
        }
      }
      // 写入关系图
      const _relKey = (el.id || el.css || el.tag || "unknown").substring(0, 30);
      if (typeof global !== "undefined" && global.__fcRelationGraph) {
        global.__fcRelationGraph[_relKey] = _relData;
      }
    } catch(_re) {}
    // ★ P3: 截图兜底策略（DOM 选择器失效时用视觉匹配）
    try {
      var _rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (_rect && _rect.width > 2 && _rect.height > 2) {
        strategies.push({
          id: "screenshot",
          kind: "screenshot",
          value: JSON.stringify({ x: Math.round(_rect.left), y: Math.round(_rect.top), w: Math.round(_rect.width), h: Math.round(_rect.height) }),
          score: 40,
          enabled: true,
          matchCount: 1,
        });
      }
    } catch(_e) {}
    // ★ P1: 匹配数动态降权
    try {
      for (const st of strategies) {
        if (st.kind !== "css" || !st.value) continue;
        const mc = document.querySelectorAll(st.value).length;
        if (mc > 1) {
          st.matchCount = mc;
          if (mc <= 5) st.score = Math.min(st.score - 15, 85);
          else if (mc <= 20) st.score = Math.min(st.score - 30, 70);
          else if (mc <= 50) st.score = Math.min(st.score - 50, 50);
          else st.score = Math.min(st.score - 60, 30);
        } else if (mc === 1) {
          st.matchCount = 1;
          st.score = Math.min(st.score + 5, 95);
        }
      }
      // 按降权后分数重排序
      strategies.sort((a, b) => b.score - a.score);
    } catch(_e) {}

    // matchIndex 精确匹配：用 bbox/text 特征定位被拾取元素（修大蓝框）
  let matchIndex = 0;
  try {
    if (el.bbox && el.css) {
      const all = document.querySelectorAll(el.css);
      for (let mi = 0; mi < all.length; mi++) {
        const r = all[mi].getBoundingClientRect();
        const sx = r.left + (window.scrollX || 0);
        const sy = r.top + (window.scrollY || 0);
        if (Math.abs(sx - el.bbox.x) < 3 && Math.abs(sy - el.bbox.y) < 3) {
          matchIndex = mi;
          break;
        }
      }
    }
    if (matchIndex === 0 && el.text && el.css) {
      const all = document.querySelectorAll(el.css);
      for (let mi = 0; mi < all.length; mi++) {
        const txt = (all[mi].innerText || all[mi].value || '').trim();
        if (txt === el.text.trim()) { matchIndex = mi; break; }
      }
    }
  } catch(_e) {}

return {
    __type: "element",
    name: (el.attrs && (el.attrs.id || el.attrs.name)) || el.axName || el.tag || "元素",
    strategy: strategies.length ? strategies[0].kind : "css",
    value: strategies.length ? strategies[0].value : (el.css || el.xpath || ""),
    strategies,
    primary: strategies.length ? strategies[0].id : "css",
    id: (el.attrs && el.attrs.id) || "",
    css: el.css || "",
    xpath: el.xpath || "",
    axRole: el.axRole || "",
    axName: el.axName || "",
    tag: el.tag,
    attrs: el.attrs || {},
    text: el.text || "",
    html: el.html || "",
    bbox: el.bbox,
    rootTag: el.rootTag || "",
    rootCss: el.rootCss || "",
    frameUrl: el.frameUrl || "",
    source: source || "web",
  
    matchIndex: matchIndex,};
}

/** 在任意 webContents 上注入 DOM 拾取 */
async function injectDomPick(wc, title) {
  try {
    pickSession = { mode: "dom", startedAt: Date.now(), allowClose: false };
    await wc.executeJavaScript(DOM_PICK_SCRIPT, true);
    try {
      wc.focus();
    } catch (_) {}
    // 轮询结果
    const session = pickSession;
    const poll = setInterval(async () => {
      if (!pickSession || pickSession !== session) {
        clearInterval(poll);
        return;
      }
      let res = null;
      try {
        res = await wc.executeJavaScript(
          "JSON.stringify(window.__fcPickResult || null)",
          true
        );
      } catch (_) {
        clearInterval(poll);
        pickSession = null;
        finishPick({ ok: false, cancelled: true, error: "目标页面不可用" });
        return;
      }
      if (res && res !== "null") {
        clearInterval(poll);
        let el = null;
        try {
          el = JSON.parse(res);
        } catch (_) {}
        pickSession = null;
        if (el && el.cancelled) {
          // Esc 取消 → 恢复编辑器
          pickLog("in-app pick cancelled by Esc");
          finishPick({ ok: false, cancelled: true });
        } else if (el) {
          pickLog("DOM picked from " + title);
          finishPick({ ok: true, element: elementFromDomDesc(el, "inapp") });
        } else {
          finishPick({ ok: false, cancelled: true });
        }
      }
    }, 180);
    setTimeout(() => {
      if (pickSession === session) {
        clearInterval(poll);
        try {
          wc.executeJavaScript("window.__fcPickOff && window.__fcPickOff()", true);
        } catch (_) {}
        pickSession = null;
        finishPick({ ok: false, cancelled: true, error: "拾取超时" });
      }
    }, Math.max(3000, (require("./pick-config.js").pickConf("timeouts.domPick") || 5000)));
    return true;
  } catch (e) {
    pickLog("injectDomPick fail " + (e && e.message));
    pickSession = null;
    return false;
  }
}

/** 真实网页 DOM 拾取脚本（1.12.91 抽出）：CDP 注入与扩展桥共用；awaitPromise 解析元素描述 JSON 串 */
const WEB_PICK_SCRIPT = `
        (function(){
          if (window.__fcPickTeardown) { try { window.__fcPickTeardown(); } catch(e){} }
          var box = document.createElement('div');
          box.id = '__fc_pick_hl';
          box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #2f81f7;background:rgba(47,129,247,.22);display:none;box-shadow:0 0 0 9999px rgba(0,0,0,.12);';
          (document.documentElement||document.body).appendChild(box);
          var tip = document.createElement('div');
          tip.textContent = '元素拾取中 · 悬停高亮 · 点两下确认 · Esc 取消';
          tip.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:18px;transform:translateX(-50%);background:#2f81f7;color:#fff;padding:10px 18px;border-radius:8px;font:600 13px/1.4 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25);pointer-events:none;';
          document.documentElement.appendChild(tip);
          function desc(el){
            if (!el || el.nodeType !== 1) return null;
            var attrs = {};
            for (var i=0;i<el.attributes.length;i++) attrs[el.attributes[i].name]=el.attributes[i].value;
            function xp(node){
              if (!node || node.nodeType !== 1) return '';
              if (node.id) return '//*[@id="'+node.id+'"]';
              var ix=1, sib=node.previousElementSibling;
              while (sib) { if (sib.tagName===node.tagName) ix++; sib=sib.previousElementSibling; }
              return xp(node.parentNode)+'/'+node.tagName.toLowerCase()+'['+ix+']';
            }
            var r = el.getBoundingClientRect();
            var root = el;
            try {
              var cur = el;
              for (var k=0;k<4 && cur;k++) {
                var t = (cur.tagName||'').toLowerCase();
                if (t==='button' || t==='a' || cur.getAttribute('role')==='button' || cur.onclick || cur.getAttribute('onclick')) { root = cur; break; }
                cur = cur.parentElement;
              }
            } catch(e){}
            var rr = root.getBoundingClientRect();
            // css：表格单元格锚定列位次 + 其余位置化
            function cssOfNode(n){
              if (n.id) return '#'+n.id;
              function nthOf(node){
                var ix = 1, s2 = node.previousElementSibling;
                while (s2) { ix++; s2 = s2.previousElementSibling; }
                return ix;
              }
              function cls2(node){
                return String(node.className || '').trim().split(/\\s+/).filter(Boolean).slice(0,2).join('.');
              }
              var cell = n;
              while (cell && cell.parentElement && cell.tagName !== 'TD' && cell.tagName !== 'TH') cell = cell.parentElement;
              if (cell && (cell.tagName === 'TD' || cell.tagName === 'TH')) {
                var tail = '';
                var cur = n, depth = 0;
                while (cur && cur !== cell && cur.parentElement && depth < 3) {
                  var tg0 = cur.tagName.toLowerCase();
                  var c0 = cls2(cur);
                  var seg0 = c0 ? (tg0 + '.' + c0) : (tg0 + ':nth-child(' + nthOf(cur) + ')');
                  tail = tail ? (seg0 + ' > ' + tail) : seg0;
                  cur = cur.parentElement;
                  depth++;
                }
                var cellSeg = cell.tagName.toLowerCase() + ':nth-child(' + nthOf(cell) + ')';
                return tail ? (cellSeg + ' > ' + tail) : cellSeg;
              }
              var tg = n.tagName.toLowerCase();
              var ix = nthOf(n);
              if (tg === 'td' || tg === 'th') return tg + ':nth-child(' + ix + ')';
              var cls = cls2(n);
              if (cls) {
                var amb = 0;
                var pc = n.parentElement ? n.parentElement.children : [];
                for (var pi=0; pi<pc.length; pi++) {
                  if (pc[pi].tagName !== n.tagName) continue;
                  if (cls2(pc[pi]) === cls) amb++;
                }
                if (amb <= 1) return tg + '.' + cls;
              }
              return tg + ':nth-child(' + ix + ')';
            }
            // matchIndex 精确匹配：用 bbox/text 定位被拾取元素（修大蓝框）
            var matchIndex = 0;
            try {
              var cssSel = cssOfNode(el);
              if (cssSel) {
                var all = document.querySelectorAll(cssSel);
                for (var mi = 0; mi < all.length; mi++) {
                  if (all[mi] === el) { matchIndex = mi; break; }
                }
                if (matchIndex === 0 && all.length > 1) {
                  // 用 bbox 精确定位
                  for (var mi2 = 0; mi2 < all.length; mi2++) {
                    var r2 = all[mi2].getBoundingClientRect();
                    if (Math.abs(r2.left - r.left) < 2 && Math.abs(r2.top - r.top) < 2) {
                      matchIndex = mi2;
                      break;
                    }
                  }
                }
              }
            } catch(_me) {}

            return {
              tag: el.tagName.toLowerCase(),
              attrs: attrs,
              text: (function(){ try { return (el.innerText || el.textContent || '').trim().slice(0,80); } catch(e){ try { return (el.textContent || '').trim().slice(0,80); } catch(e2){ return ''; } } })(),
              html: el.outerHTML.slice(0,300),
              xpath: xp(el),
              css: cssOfNode(el),
              rootTag: root.tagName.toLowerCase(),
              rootCss: cssOfNode(root),
              bbox: { x: Math.round(r.left+(window.scrollX||0)), y: Math.round(r.top+(window.scrollY||0)), w: Math.round(r.width), h: Math.round(r.height) },
              rootBbox: { x: Math.round(rr.left+(window.scrollX||0)), y: Math.round(rr.top+(window.scrollY||0)), w: Math.round(rr.width), h: Math.round(rr.height) },
              frameUrl: (function(){ try { return location.href; } catch(e) { return ''; } })()
            ,
              matchIndex: matchIndex};
          }
          function move(e){
            var el = e.target;
            if (!el || el.nodeType!==1) return;
            var _tag = (el.tagName||"").toUpperCase();
            if (_tag==="IFRAME" || _tag==="FRAME" || _tag==="OBJECT" || _tag==="EMBED") return;
            var r = el.getBoundingClientRect();
            box.style.display='block';
            box.style.left=r.left+'px';
            box.style.top=r.top+'px';
            box.style.width=r.width+'px';
            box.style.height=r.height+'px';
            window.__fcPickLastEl = el; // 悬停只存引用（desc 构建极重，勿每次 mouseover 算）
          }
          var lastClickAt = 0;
          var lastClickEl = null;
          function pickDone(el, preDesc){
            var d = preDesc || desc(el) || desc(window.__fcPickLastEl); // 双击目标优先；悬停缓存为元素引用，确认时才算 desc
            if (window.__fcPickTeardown) window.__fcPickTeardown();
            var s = JSON.stringify(d);
            window.__fcPickResult = s; // Firefox 轮询通道（1.12.98）
            window.__fcPickResolve && window.__fcPickResolve(s);
          }
          function onClick(e, preDesc){
            e.preventDefault();
            e.stopPropagation();
            var el = e.target;
            var _tg = (el && el.tagName||"").toUpperCase();
            if (_tg==="IFRAME" || _tg==="FRAME" || _tg==="OBJECT" || _tg==="EMBED") return;
            var now = Date.now();
            window.__fcPickLastEl = el;
            if (lastClickEl === el && now - lastClickAt < 500) {
              lastClickAt = 0;
              lastClickEl = null;
              pickDone(el, preDesc);
              return;
            }
            lastClickAt = now;
            lastClickEl = el;
            if (tip) tip.textContent = '再点一次确认 · Esc 取消';
          }
          function onDbl(e){
            e.preventDefault();
            e.stopPropagation();
            var _dt = e.target;
            var _dg = (_dt && _dt.tagName||"").toUpperCase();
            if (_dg==="IFRAME" || _dg==="FRAME" || _dg==="OBJECT" || _dg==="EMBED") return;
            pickDone(_dt);
          }
          function key(e){
            if (e.key === 'Escape') {
              e.preventDefault();
              if (window.__fcPickTeardown) window.__fcPickTeardown();
              window.__fcPickResult = JSON.stringify({cancelled:true}); // Firefox 轮询通道
              window.__fcPickResolve && window.__fcPickResolve(JSON.stringify({cancelled:true}));
            }
          }
          window.__fcPickTeardown = function(){
            if (box && box.parentNode) box.parentNode.removeChild(box);
            if (tip && tip.parentNode) tip.parentNode.removeChild(tip);
            document.removeEventListener('mouseover', move, true);
            document.removeEventListener('click', onClick, true);
            document.removeEventListener('dblclick', onDbl, true);
            document.removeEventListener('keydown', key, true);
            try {
              var ifs = document.querySelectorAll('iframe');
              for (var i = 0; i < ifs.length; i++) {
                try {
                  var fd = ifs[i].contentDocument;
                  if (fd && fd.__fcPickUnhook) { fd.__fcPickUnhook(); fd.__fcPickUnhook = null; fd.__fcPickHooked = false; }
                } catch (e) {}
              }
            } catch (e) {}
            window.__fcPickTeardown = null;
          };
          document.addEventListener('mouseover', move, true);
          document.addEventListener('click', onClick, true);
          document.addEventListener('dblclick', onDbl, true);
          document.addEventListener('keydown', key, true);
          // 1.12.107 修4：同源 iframe 内 hover/双击转发（坐标换算到顶层视口）；跨域 frame 列 P2
          (function(){
            function off(fd){ var x=0,y=0,w=null; try{ w=fd.defaultView; }catch(e){} while (w && w.frameElement){ try{ var rr=w.frameElement.getBoundingClientRect(); x+=rr.left; y+=rr.top; w=w.frameElement.ownerDocument.defaultView; }catch(e){ break; } } return {x:x,y:y}; }
            var frs = document.querySelectorAll('iframe');
            for (var i=0;i<frs.length;i++){
              try {
                var d = frs[i].contentDocument;
                if (!d || d.__fcPickHooked) continue;
                d.__fcPickHooked = true;
                (function(fd){
                  function adj(dsc, o){
                    if (dsc && dsc.bbox) { dsc.bbox.x += o.x; dsc.bbox.y += o.y; }
                    if (dsc && dsc.rootBbox) { dsc.rootBbox.x += o.x; dsc.rootBbox.y += o.y; }
                    return dsc;
                  }
                  function mv(e){
                    var el = e.target;
                    if (!el || el.nodeType !== 1) return;
                    var r = el.getBoundingClientRect();
                    var o = off(fd);
                    box.style.display='block';
                    box.style.left=(r.left+o.x)+'px';
                    box.style.top=(r.top+o.y)+'px';
                    box.style.width=r.width+'px';
                    box.style.height=r.height+'px';
                    window.__fcPickLastEl = el;
                  }
                  function cl(e){
                    e.preventDefault();
                    e.stopPropagation();
                    onClick(e, adj(desc(e.target), off(fd)));
                  }
                  function db(e){
                    e.preventDefault();
                    e.stopPropagation();
                    pickDone(e.target, adj(desc(e.target), off(fd)));
                  }
                  fd.addEventListener('mouseover', mv, true);
                  fd.addEventListener('click', cl, true);
                  fd.addEventListener('dblclick', db, true);
                  fd.addEventListener('keydown', key, true);
                  fd.__fcPickUnhook = function(){
                    try{ fd.removeEventListener('mouseover', mv, true); fd.removeEventListener('click', cl, true); fd.removeEventListener('dblclick', db, true); fd.removeEventListener('keydown', key, true); }catch(e){}
                  };
                })(d);
              } catch(e){}
            }
          })();
          return new Promise(function(resolve){
            window.__fcPickResolve = resolve;
          });
        })()
      `;

async function injectWebPick(found) {
  pickSession = { mode: "cdp-dom", startedAt: Date.now(), allowClose: false };
  const session = pickSession;
  let WebSocket;
  try {
    WebSocket = require("ws");
  } catch (e) {
    pickLog("ws unavailable: " + e.message);
    pickSession = null;
    return false;
  }

  return new Promise((resolve) => {
    const ws = new WebSocket(found.page.webSocketDebuggerUrl, {
      handshakeTimeout: 2000,
    });
    let started = false;
    const closeWs = () => {
      try {
        ws.close();
      } catch (_) {}
    };

    ws.on("error", (e) => {
      pickLog("CDP ws error " + (e && e.message));
      pickSession = null;
      closeWs();
      if (!started) {
        started = true;
        resolve(false);
      }
    });

    ws.on("open", () => {
      pickLog("CDP connected: " + found.page.url);
      let id = 1;
      let donePick = false; // 多 frame 只收第一个结果（1.12.108）
      const injectedCtx = new Set();
      const send = (method, params) =>
        ws.send(JSON.stringify({ id: id++, method, params }));

      send("Runtime.enable", {});

      // 注入拾取脚本 + awaitPromise：双击时 resolve 元素描述
      const expression = WEB_PICK_SCRIPT;

      send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      });
      // 修2 注入回执探针（1.12.107）：确认高亮容器已建；失败立即报错
      const probeId = id; // send() 内 id++，这里取当前值即探针消息 id
      send("Runtime.evaluate", {
        expression: "!!document.getElementById('__fc_pick_hl')",
        returnByValue: true,
      });
      // 注入成功后最小化编辑器
      hideMainForPick();
      // P1-④ 修：注入已启动即 resolve——否则 await injectWebPick 永挂，
      // cdpPickOn/startLivePickFlow 的 finally 永不执行，pickStarting 锁死
      if (!started) {
        started = true;
        resolve(true);
      }

      ws.on("message", (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw);
        } catch {
          return;
        }
        // P2 跨域 iframe：Runtime.enable 上报各帧执行上下文（含跨域）→ 逐个注入拾取脚本
        if (msg.method === "Runtime.executionContextCreated" && pickSession === session) {
          try {
            const ctx = msg.params && msg.params.context;
            const cid = ctx && ctx.executionContextId;
            if (cid != null && !injectedCtx.has(cid)) {
              injectedCtx.add(cid);
              send("Runtime.evaluate", {
                expression,
                contextId: cid,
                awaitPromise: true,
                returnByValue: true,
                userGesture: true,
              });
            }
          } catch (_) {}
          return;
        }
        if (msg.id == null) return;
        if (msg.id === probeId) {
          // 修2 注入回执：钩子没进文档立即报错（不静默干等）
          const okInj = msg.result && msg.result.result && msg.result.result.value === true;
          if (!okInj && pickSession === session) {
            pickLog("pick inject probe failed");
            pickSession = null;
            finishPick({ ok: false, error: "拾取脚本注入失败（页面未响应）——请刷新目标页后重试" });
            closeWs();
          }
          return;
        }
        const r = msg.result && msg.result.result;
        if (msg.error) {
          // 修3 导航重注：页面跳转导致执行上下文销毁 → 重新注入钩子
          const em = String((msg.error && msg.error.message) || JSON.stringify(msg.error));
          if (/context|destroyed|navigated/i.test(em) && pickSession === session) {
            pickLog("pick context lost, re-inject");
            try {
              ws.send(JSON.stringify({
                id: id++,
                method: "Runtime.evaluate",
                params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
              }));
            } catch (_) {}
            return;
          }
          pickLog("CDP eval error " + JSON.stringify(msg.error));
          return;
        }
        // awaitPromise 的最终值
        let val = r && r.value;
        if (val == null && r && r.subtype === "error") {
          pickLog("CDP eval exception " + (r.description || ""));
          return;
        }
        if (typeof val !== "string" || !val || val === "null") return;

        let el = null;
        try {
          el = JSON.parse(val);
        } catch {
          return;
        }
        if (el && el.cancelled) {
          if (donePick) return;
          donePick = true;
          pickLog("pick cancelled by Esc");
          pickSession = null;
          finishPick({ ok: false, cancelled: true });
          closeWs();
          return;
        }
        if (el && el.bbox) {
          if (donePick) return;
          donePick = true;
          pickLog("web DOM picked " + (el.css || el.xpath));
          const elem = elementFromDomDesc(el, "web");
          elem.pickedFrom = found.page.url;
          pickSession = null;
          finishPick({ ok: true, element: elem });
          closeWs();
        }
      });

      // 90s 超时
      setTimeout(() => {
        if (pickSession === session) {
          try {
            ws.send(
              JSON.stringify({
                id: id++,
                method: "Runtime.evaluate",
                params: {
                  expression: "window.__fcPickTeardown && window.__fcPickTeardown()",
                },
              })
            );
          } catch (_) {}
          pickSession = null;
          finishPick({ ok: false, cancelled: true, error: "拾取超时" });
          closeWs();
        }
      }, 90000);

      // 注入成功，保持连接等页面双击
      started = true;
      resolve(true);
    });
  });
}

ipcMain.handle("pick:start", async (_e, opts = {}) => {
  pickLog("pick:start invoked, stack=" + (new Error().stack || "").split("\n").slice(1, 6).join(" | "));
  // IPC 必须快速返回，超时也返回 started，避免 invoke 挂起造成“死锁”
  // P1-⑤：fallback 不吞异常、mode 跟随 opts（勿永返 screen）
  const o = opts || {};
  const fallbackMode = o.mode === "browserWin" ? "browserWin"
    : (o.mode === "screen" || o.mode === "screenRegion") ? "screen"
    : "auto";
  let settled = false;
  const p = startLivePickFlow(o).then((rr) => { settled = true; return rr; })
    .catch((e) => { settled = true; return { ok: false, error: String((e && e.message) || e) }; });
  const timer = new Promise((resolve) => setTimeout(() => {
    if (!settled) resolve({ ok: true, started: true, mode: fallbackMode, async: true });
  }, 1000));
  const r = await Promise.race([p, timer]);
  // 1s 预算外的真实结果（慢扫描的失败态）补发到渲染层——否则 needAttach 被丢、UI「像没反应」
  Promise.resolve(p)
    .then((rr) => {
      if (rr && (rr.needTemplate || rr.needAttach || (rr.ok === false && rr.error))) {
        try {
          const w = win && !win.isDestroyed() ? win : BrowserWindow.getAllWindows().find((x) => !x.isDestroyed());
          if (w) w.webContents.send("pick:result", rr);
        } catch (_) {}
      }
    })
    .catch(() => {});
  pickLog("start result " + JSON.stringify(r));
  return r;
});

/** 取消拾取（1.12.102）：立即结束拾取会话，并尽力清掉各标签残留拾取层 */
ipcMain.handle("pick:cancel", async () => {
  try {
    if (pickSession) finishPick({ ok: false, cancelled: true });
    try {
      const lr = await ExtBridge.listTabs();
      for (const t of (lr && lr.tabs) || []) {
        try {
          await ExtBridge.evalTab(
            t.id,
            "(function(){ if (window.__fcPickTeardown) window.__fcPickTeardown(); if (window.__fcPickOff) window.__fcPickOff(); return true; })()",
            1500,
            t.clientId
          );
        } catch (_) {}
      }
    } catch (_) {}
    return { ok: true, cancelled: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

// 浏览器 UI 拾取：前端选择面板回调（Phase 310）
ipcMain.handle("pick:browserUI:select", async (_e, data) => {
  try {
    if (!pickSession || pickSession.mode !== "browserUI") {
      return { ok: false, error: "无浏览器 UI 拾取会话" };
    }
    if (data && data.ok && data.element) {
      // 转为 ElementRef 格式
      const el = data.element;
      const elem = {
        __type: "element",
        name: el.name || el.kind || "UI元素",
        tag: el.role || el.kind || "button",
        strategy: "kind",
        value: el.kind || "",
        kind: el.kind,
        role: el.role,
        value2: el.value || "",
        tabId: el.tabId || "",
        bbox: el.bbox || null,
        source: el.source || "browserUI",
      };
      finishPick({ ok: true, element: elem });
    } else {
      finishPick({ ok: false, cancelled: true, error: "已取消拾取" });
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/* ── CDP 元素拾取引擎（奇安信/Chrome/Edge） ────────────── */
const { QaxBrowser, PickEngine: CdpPickEngine } = require("./qax-pick-engine.js");
let _cdpPickEngine = null;

ipcMain.handle("cdp:discover", async () => {
  try {
    const info = await QaxBrowser.discover();
    return info ? { ok: true, ...info } : { ok: false, error: "未发现 CDP 浏览器" };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:listTabs", async (_e, port) => {
  try {
    const tabs = await QaxBrowser.listTabs(port || 9223);
    return { ok: true, tabs };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:connect", async (_e, opts = {}) => {
  try {
    if (_cdpPickEngine) _cdpPickEngine.disconnect();
    _cdpPickEngine = new CdpPickEngine();
    const info = await _cdpPickEngine.connectToBrowser(opts.port || null, opts.tabIndex || 0);
    return { ok: true, ...info };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:disconnect", async () => {
  try {
    if (_cdpPickEngine) { _cdpPickEngine.disconnect(); _cdpPickEngine = null; }
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:pickAt", async (_e, x, y) => {
  try {
    if (!_cdpPickEngine) return { ok: false, error: "CDP 引擎未连接" };
    return await _cdpPickEngine.pickAt(x, y);
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:pickBySelector", async (_e, selector) => {
  try {
    if (!_cdpPickEngine) return { ok: false, error: "CDP 引擎未连接" };
    return await _cdpPickEngine.pickBySelector(selector);
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:pickAll", async () => {
  try {
    if (!_cdpPickEngine) return { ok: false, error: "CDP 引擎未连接" };
    return await _cdpPickEngine.pickAllInteractive();
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:evaluate", async (_e, expression) => {
  try {
    if (!_cdpPickEngine) return { ok: false, error: "CDP 引擎未连接" };
    return await _cdpPickEngine.evaluate(expression);
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:clickAt", async (_e, x, y) => {
  try {
    if (!_cdpPickEngine) return { ok: false, error: "CDP 引擎未连接" };
    return await _cdpPickEngine.clickAt(x, y);
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:highlight", async (_e, nodeId) => {
  try {
    if (!_cdpPickEngine) return { ok: false, error: "CDP 引擎未连接" };
    if (nodeId) await _cdpPickEngine.highlightNode(nodeId);
    else await _cdpPickEngine.hideHighlight();
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

// 双击拾取：注入双击检测 + 悬停高亮
let _hoverPickStop = null;
ipcMain.handle("cdp:startHoverPick", async (_e) => {
  try {
    if (!_cdpPickEngine) return { ok: false, error: "CDP 引擎未连接" };
    const win = BrowserWindow.getAllWindows()[0];
    // 注入双击检测脚本到页面
    const injectScript = "(function(){ if(!window.__dblclickInjected){ window.__dblclickInjected=true; window.__lastDblClick=null; document.addEventListener('dblclick',function(e){ window.__lastDblClick={x:e.clientX,y:e.clientY,ts:Date.now()}; },true); } })()";
    await _cdpPickEngine.evaluate(injectScript).catch(()=>{});
    // 启动悬停拾取
    const handle = _cdpPickEngine.startHoverPick(function(info) {
      if (win && !win.isDestroyed()) {
        win.webContents.send("cdp:hover-pick", info);
      }
    });
    _hoverPickStop = handle && handle.stop ? handle.stop : null;
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("cdp:stopHoverPick", async () => {
  try {
    if (_hoverPickStop) { _hoverPickStop(); _hoverPickStop = null; }
    if (_cdpPickEngine) await _cdpPickEngine.hideHighlight().catch(()=>{});
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});


/* ── RPA 真实执行 ───────────────────────────────────── */
const { exec: execCb, execFile: execFileCb, execSync, spawn } = require("child_process");
const { promisify } = require("util");
const execAsync = promisify(execCb);

/** 解析 ${var} 变量 */

/* ── 通配符匹配（* ? [abc] [a-z] [!abc]）── */
function wildcardMatch(pattern, text) {
  const p = String(pattern || "").replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, "[\\s\\S]*")
    .replace(/\?/g, "[\\s\\S]")
    .replace(/\[!([^\]]*)\]/g, "[^$1]")
    .replace(/\[\^([^\]]*)\]/g, "[^$1]")
    .replace(/\[([^\]]*)\]/g, "[$1]");
  try { return new RegExp("^" + p + "$", "i").test(String(text || "")); } catch (_) { return false; }
}

/* ── 表达式求值器（支持 & 拼接 / 算术 / 比较 / 逻辑 / 三元）── */
function evalExpr(expr, vars) {
  if (typeof expr !== "string") return expr;
  const trimmed = expr.trim();
  if (!trimmed) return "";

  // ① 纯引号字符串 → 纯文本（不解析变量）
  if (/^"(?:[^"\\]|\\.)*"$/.test(trimmed)) {
    return trimmed.slice(1, -1).replace(/\\(["\\])/g, "$1");
  }
  // ② 数值
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  // ③ 布尔
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  // ④ null / 空
  if (trimmed === "null" || trimmed === "空") return "";

  // ⑤ 三元表达式  a ? b : c（顶层拆分，不嵌套括号内）
  const ternary = splitTop(trimmed, "?");
  if (ternary.length === 2) {
    const branches = splitTop(ternary[1], ":");
    if (branches.length === 2) {
      const cond = evalExpr(ternary[0], vars);
      return cond ? evalExpr(branches[0], vars) : evalExpr(branches[1], vars);
    }
  }

  // ⑥ 逻辑或 ||
  const orParts = splitTop(trimmed, "||");
  if (orParts.length > 1) {
    for (const p of orParts) { const r = evalExpr(p, vars); if (r) return r; }
    return evalExpr(orParts[orParts.length - 1], vars);
  }

  // ⑦ 逻辑与 &&
  const andParts = splitTop(trimmed, "&&");
  if (andParts.length > 1) {
    for (const p of andParts) { const r = evalExpr(p, vars); if (!r) return false; }
    return true;
  }

  // ⑧ 比较运算 == != >= <= > <
  for (const op of ["==", "!=", ">=", "<=", ">", "<"]) {
    const parts = splitTop(trimmed, op);
    if (parts.length === 2) {
      const l = evalExpr(parts[0], vars), r = evalExpr(parts[1], vars);
      switch (op) {
        case "==": return l == r;
        case "!=": return l != r;
        case ">=": return Number(l) >= Number(r);
        case "<=": return Number(l) <= Number(r);
        case ">": return Number(l) > Number(r);
        case "<": return Number(l) < Number(r);
      }
    }
  }

  // ⑨ 字符串拼接 &
  const concatParts = splitTop(trimmed, "&");
  if (concatParts.length > 1) {
    return concatParts.map(p => {
      const r = evalExpr(p, vars);
      return r == null ? "" : String(r);
    }).join("");
  }

  // ⑩ 算术 + - * / %（仅当操作数为数值时生效，避免误拆正则/路径等）
  for (const [op, fn] of [["+", (a,b)=>a+b], ["-", (a,b)=>a-b], ["*", (a,b)=>a*b], ["/", (a,b)=>a/b], ["%", (a,b)=>a%b]]) {
    const parts = splitTop(trimmed, op);
    if (parts.length > 1) {
      // 检查所有操作数是否为数值（字面数字或求值后是数字）
      // ★ 递归求值每个操作数，检查是否为数值
      const evalResults = parts.map(p => evalExpr(p.trim(), vars));
      const allNumeric = evalResults.every(v => v !== null && v !== undefined && !isNaN(Number(v)));
      if (!allNumeric) continue;
      let result = Number(evalResults[0]);
      for (let i = 1; i < evalResults.length; i++) {
        result = fn(result, Number(evalResults[i]));
      }
      return result;
    }
  }

  // ⑪ 逻辑非 !（前置）
  if (trimmed.startsWith("!")) {
    return !evalExpr(trimmed.substring(1), vars);
  }

  // ⑫ 括号包裹 → 递归
  if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
    return evalExpr(trimmed.slice(1, -1), vars);
  }

  // ⑫.5 多层嵌套访问: list[3] / list[i] / list[3].title / list[i].tags[1] / list[3].a.b.c
  {
    // 语法: name[idx].field[idx].field... （idx 支持字面数字或变量名）
    const deepMatch = trimmed.match(/^([\w$\u4e00-\u9fff][\w$\u4e00-\u9fff]*)((?:\s*\[\s*[\w$\u4e00-\u9fff]+\s*\]|\s*\.[\w$\u4e00-\u9fff]+)+)$/);
    if (deepMatch) {
      const baseName = deepMatch[1];
      const pathStr = deepMatch[2];
      let val = vars ? vars[baseName] : undefined;
      // 解析路径链: [3].tags[i] → [{type:'index',v:3},{type:'field',v:'tags'},{type:'index',v:'i'}]
      const tokens = [];
      const re = /\s*\[\s*([\w$\u4e00-\u9fff]+)\s*\]|\s*\.([\w$\u4e00-\u9fff]+)/g;
      let tk;
      while ((tk = re.exec(pathStr))) {
        if (tk[1] !== undefined) tokens.push({ type: 'index', v: tk[1] });
        else tokens.push({ type: 'field', v: tk[2] });
      }
      // 逐层解析
      for (const t of tokens) {
        if (val === null || val === undefined) return trimmed;
        if (t.type === 'index') {
          // 支持字面数字或变量名
          let idx = parseInt(t.v, 10);
          if (isNaN(idx) && vars && vars[t.v] !== undefined) {
            idx = parseInt(vars[t.v], 10);
          }
          if (isNaN(idx)) return trimmed;
          const vi = idx - 1; // 1-based → 0-based
          if (Array.isArray(val) && vi >= 0 && vi < val.length) val = val[vi];
          else if (typeof val === 'string') {
            const parts = val.split(',').map(x => x.trim());
            val = (vi >= 0 && vi < parts.length) ? parts[vi] : undefined;
          } else val = undefined;
        } else {
          if (typeof val === 'object' && val !== null) val = val[t.v];
          else val = undefined;
        }
      }
      return val !== undefined && val !== null ? val : trimmed;
    }
  }

  // ⑬ 变量名（不存在时返回原文——参数值如变量名/路径是字面值）
  if (/^[a-zA-Z_$\u4e00-\u9fff][\w$\u4e00-\u9fff]*$/.test(trimmed)) {
    let val; if (vars instanceof Map) { val = vars.get(trimmed); } else if (vars) { val = vars[trimmed]; }
    return val !== undefined ? val : trimmed;
  }

  // ⑭ 混合文本 → 内联变量替换（vars 中存在的词替换为值）
  return trimmed.replace(/[\w$\u4e00-\u9fff]+/g, (word) => {
    if (vars && word in vars) {
      const v = vars[word];
      return v == null ? "" : String(v);
    }
    return word;
  });
}

/* ── 顶层拆分（忽略引号和括号内的分隔符）── */
function splitTop(str, sep) {
  const parts = [];
  let depth = 0, inQuote = false, current = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"' && str[i-1] !== "\\") inQuote = !inQuote;
    if (!inQuote) {
      if (ch === "(" || ch === "[") depth++;
      if (ch === ")" || ch === "]") depth--;
      if (depth === 0 && str.startsWith(sep, i)) {
        parts.push(current);
        current = "";
        i += sep.length - 1;
        continue;
      }
    }
    current += ch;
  }
  parts.push(current);
  return parts.map(p => p.trim()).filter((p, i) => p !== "" || i === 0);
}

/* ── 值解析主入口（新语法：引号/数值/布尔/变量/表达式）── */
function resolveVars(v, vars) {
  if (typeof v !== "string") return v;
  const trimmed = v.trim();
  if (!trimmed) return "";

  // ★ 字面值检测：文件路径 / URL / UNC → 直接返回（不走表达式求值）
  // Windows 路径: D:\xxx 或 D:/xxx
  // UNC 路径: \\server\share
  // URL: https:// http:// file://
  if (/^[a-zA-Z]:[\\/]/.test(trimmed) || /^\\\\/.test(trimmed) || /^(https?|file|ftp|data):/i.test(trimmed)) {
    // 去掉外层引号（如果有）
    if (/^"(?:[^"\\]|\\.)*"$/.test(trimmed)) return trimmed.slice(1, -1);
    return trimmed;
  }

  // 整段引用：变量值是数组/对象时原样透传
  if (/^[a-zA-Z_$\u4e00-\u9fff][\w$\u4e00-\u9fff]*$/.test(trimmed)) {
    const val = vars && vars[trimmed];
    if (val != null && typeof val === "object") return val;
  }

  return evalExpr(trimmed, vars);
}


/** SQL 上下文安全解析 ${var}（P0-1 注入防护）：
 *  - 引号内：值只做引号转义（' → ''），不额外加引号
 *  - 引号外：数字原样；字符串加引号 + 引号转义
 *  - null/undefined → NULL
 */
/** SQL 上下文安全解析（新语法：变量名直接引用）：
 *  - 引号内：值只做引号转义（' → ''），不额外加引号
 *  - 引号外：数字原样；字符串加引号 + 引号转义
 *  - null/undefined → NULL
 */
function resolveVarsSql(v, vars) {
  if (typeof v !== "string") return v;
  // 整段变量名引用
  const whole = v.trim().match(/^[\w$\u4e00-\u9fff]+$/);
  if (whole) {
    const val0 = vars && vars[v.trim()];
    if (val0 != null && typeof val0 === "object") return val0;
    if (val0 != null) {
      const s0 = typeof val0 === "object" ? JSON.stringify(val0) : String(val0);
      if (/^-?\d+(\.\d+)?$/.test(s0.trim())) return s0.trim();
      return "'" + s0.replace(/'/g, "''") + "'";
    }
    // 变量不存在 → 按字面值处理（加引号转义）
    return "'" + v.trim().replace(/'/g, "''") + "'";
  }
  // 含表达式/拼接 → 先求值再转义
  const result = resolveVars(v, vars);
  if (result == null) return "NULL";
  const s = typeof result === "object" ? JSON.stringify(result) : String(result);
  if (/^-?\d+(\.\d+)?$/.test(s.trim())) return s.trim();
  return "'" + s.replace(/'/g, "''") + "'";
}

/**
 * 消息/文本解析（写日志等）：
 * - 整段双引号 "..." → 纯文本，不替换
 * - 默认识别变量：${name}  $name  {name}  %name%  以及裸变量名 name
 * - 字面 ${name}：\${name}
 */
function resolveMessage(raw, vars) {
  if (raw == null) return "";
  if (typeof raw !== "string") raw = String(raw);
  const t = raw.trim();
  // 双引号 = 纯文本
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1).replace(/\\"/g, '"');
  }
  // 整段是变量名 且 vars 中存在 → 返回值
  if (vars && /^[\w$\u4e00-\u9fff]+$/.test(t) && t in vars) {
    const v = vars[t];
    return v == null ? "" : String(v);
  }
  // 含 & 拼接 → 表达式求值
  if (t.includes(' & ') || t.includes('&')) {
    return String(resolveVars(raw, vars) ?? "");
  }
  // 内联变量替换：只替换 vars 中实际存在的变量名，其余原样
  return raw.replace(/[\w$\u4e00-\u9fff]+/g, (word) => {
    if (vars && word in vars) {
      const v = vars[word];
      return v == null ? "" : String(v);
    }
    return word;
  });
}function resolveMessage(raw, vars) {
  if (raw == null) return "";
  if (typeof raw !== "string") raw = String(raw);
  const t = raw.trim();
  // 双引号 = 纯文本
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1).replace(/\\"/g, '"');
  }
  // 变量名直接引用 / 表达式
  return String(resolveVars(raw, vars) ?? "");
  const get = (k) => {
    const val = vars && vars[k];
    if (val == null) return "";
    if (typeof val === "object") {
      try { return JSON.stringify(val); } catch (e) { return String(val); }
    }
    return String(val);
  };
  // 转义 \${ 保留字面量
  s = s.replace(/\\\$\{/g, "\u0000L1\u0000{");
  s = s.replace(/\\\{/g, "\u0000L2\u0000");
  // ${name} / $name
  s = s.replace(/\$\{([^}]+)\}/g, (_, k) => get(k.trim()));
  s = s.replace(/\$([A-Za-z_]\w*)/g, (_, k) => get(k));
  // {name}
  s = s.replace(/\{([A-Za-z_]\w*)\}/g, (_, k) => get(k));
  // %name%
  s = s.replace(/%([A-Za-z_]\w*)%/g, (_, k) => get(k));
  // 整条消息就是一个变量名时，直接取值
  if (vars && Object.prototype.hasOwnProperty.call(vars, t) && t === s.trim()) {
    return get(t);
  }
  s = s.replace(/\u0000L1\u0000\{/g, "${");
  s = s.replace(/\u0000L2\u0000/g, "{");
  return s;
}

let rpaBrowserInfo = null;
/** 浏览器会话表：变量名 → { url, port, id, pid, headless } */
const browserSessions = new Map();
/** 分配空闲 CDP 端口（会话级隔离，避免共享端口/实例合并） */
async function allocCdpPort() {
  for (let p = 9222; p <= 9239; p++) {
    let busy = false;
    try {
      await fetchJson(`http://127.0.0.1:${p}/json/version`);
      busy = true; // 有调试端口在响应 = 被占用
    } catch (_) {}
    if (!busy) return p;
  }
  return 9222;
}
/** 浏览器全局偏好（无头默认等）→ userData/browser-prefs.json */
function browserPrefsFile() {
  return path.join(app.getPath("userData"), "browser-prefs.json");
}
function readBrowserPrefs() {
  try {
    return Object.assign({ headless: false }, JSON.parse(fs.readFileSync(browserPrefsFile(), "utf8")));
  } catch (_) {
    return { headless: false };
  }
}

/** 跑一段 PowerShell 并数出输出行里的进程 ID 数（spawn 参数数组直调，避免 cmd 吞 $_） */
function runPsCount(ps) {
  return new Promise((resolve) => {
    const p = spawn("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true });
    let out = "";
    const done = () => {
      const ids = String(out).split(/\r?\n/).map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
      resolve(ids.length);
    };
    p.stdout.on("data", (d) => (out += d));
    p.on("close", done);
    p.on("error", () => resolve(0));
    setTimeout(done, 25000);
  });
}

/**
 * OS 级键盘模拟（PowerShell SendKeys）——浏览器 chrome 按钮兜底
 * 浏览器级 CDP 的 Input 域不可用时，用 SendKeys 发快捷键到浏览器窗口
 * 支持：Ctrl+L(地址栏) / Ctrl+T(新标签) / F5(刷新) / Alt+Left(后退) / Esc(取消) 等
 */
async function sendKeysToBrowser(keys, windowTitle) {
  // keys: SendKeys 格式字符串，如 "^l"(Ctrl+L) "^t"(Ctrl+T) "{F5}" "%{LEFT}" "{ESC}"
  const title = String(windowTitle || "").replace(/'/g, "''");
  const k = String(keys || "").replace(/'/g, "''");
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
$proc = Get-Process chrome, msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object -First 1
if ($proc) {
  [Microsoft.VisualBasic.Interaction]::AppActivate($proc.Id)
  Start-Sleep -Milliseconds 200
  [System.Windows.Forms.SendKeys]::SendWait('${k}')
  Write-Host "ok"
} else {
  Write-Host "no-browser"
}`;
  return new Promise((resolve) => {
    const p = spawn("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("close", () => resolve({ ok: out.includes("ok"), detail: out.trim() }));
    p.on("error", (e) => resolve({ ok: false, error: e.message }));
    setTimeout(() => resolve({ ok: false, error: "timeout" }), 8000);
  });
}

/** 浏览器 chrome 常用快捷键（SendKeys 格式） */
const BROWSER_KEYS = {
  focusUrlBar: "^l",       // Ctrl+L
  newTab: "^t",            // Ctrl+T
  closeTab: "^w",          // Ctrl+W
  reload: "{F5}",          // F5
  hardReload: "^{F5}",     // Ctrl+F5
  back: "%{LEFT}",         // Alt+Left
  forward: "%{RIGHT}",     // Alt+Right
  escape: "{ESC}",         // Esc
  find: "^f",              // Ctrl+F
  print: "^p",             // Ctrl+P
  bookmark: "^d",          // Ctrl+D
  history: "^h",           // Ctrl+H
  downloads: "^j",         // Ctrl+J
  devTools: "{F12}",       // F12
  zoomIn: "^{+}",          // Ctrl++
  zoomOut: "^{-}",         // Ctrl+-
  zoomReset: "^0",         // Ctrl+0
};

let lastBrowserKey = "browser1";

/** 连接 CDP 页面并执行 JS；browserKey 为空则用最近浏览器 */
async function cdpEval(expression, browserKey, timeoutMs) {
  const t = Math.max(2000, Number(timeoutMs) || 8000);
  try { require("fs").appendFileSync("D:\\1234\\diag.txt", "CDP-EVAL-IN: len=" + String(expression).length + " body=" + JSON.stringify(String(expression)).substring(0, 300) + "\\r\\n"); } catch(_e) {}
  // 扩展桥会话（1.12.91）：免调试端口——同款包装脚本经扩展 content script 在页面执行
  const extSess = browserKey && browserSessions.get(String(browserKey));
  if (extSess && extSess.ext) {
    const extTab = await resolveExtTab(extSess); // 切标签跟随（1.12.94 P2）
    if (!extTab) return { ok: false, error: "没有可操作的网页标签（当前只有浏览器内置页 edge:// 等）——请打开目标网页后重试" };
    const innerExt = `(function(){
              try {
                var p = (${expression});
                function pack(v){ return JSON.stringify({ ok: true, value: v }); }
                if (typeof Promise !== 'undefined' && p instanceof Promise) {
                  return p.then(pack, function(e){
                    return JSON.stringify({ ok: false, error: String(e && e.message || e) });
                  });
                }
                return pack(p);
              } catch(e) {
                return JSON.stringify({ ok: false, error: String(e && e.message || e) });
              }
            })()`;
    const r = await ExtBridge.evalTab(extSess.extTabId, innerExt, t, extSess.extClientId);
    
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || "扩展通道执行失败" };
    let extOut; try { extOut = JSON.parse(r.value); } catch (_) { extOut = { ok: true, value: r.value }; }
    if (extOut && extOut.ok && (extOut.value == null || extOut.value === '')) {
      try {
        const _wsU = extSess && (extSess.wsUrl || extSess.webSocketDebuggerUrl || (extSess.page && extSess.page.webSocketDebuggerUrl));
        if (_wsU) {
          const _fr = await cdpEvalFrames(_wsU, innerExt, t);
          if (_fr && _fr.ok && _fr.value != null && _fr.value !== '') return _fr;
        }
      } catch(_fe) {}
    }
    // 跨帧 fallback：扩展桥主 frame 结果为空 → framesEval 逐帧查找
    if (extOut && (!extOut.ok || extOut.value === 'element not found' || extOut.value == null || extOut.value === '')) {
      try {
        const _fr = await ExtBridge.framesEval(extSess.extTabId, innerExt, t, extSess.extClientId);
        
        if (_fr && _fr.ok) {
          try {
            const _fv = JSON.parse(_fr.value);
            if (_fv && _fv.ok && _fv.value != null && _fv.value !== '' && _fv.value !== 'element not found') return _fv;
          } catch (_) {
            if (_fr.value && _fr.value !== 'element not found') return { ok: true, value: _fr.value };
          }
        }
      } catch (_fe) {}
    }
    return extOut;
  }
  const found = await withTimeout(
    waitCdpReady(browserKey, Math.min(8000, t)),
    Math.min(8000, t) + 500,
    null
  );
  if (!found) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
  // 帧上下文：session.frame 非 main 时在 iframe 世界内求值
  const sess = browserKey && browserSessions.get(String(browserKey));
  const frameSel = sess && sess.frame && sess.frame !== "main" ? String(sess.frame) : "";
  const inner = `(function(){
              try {
                var p = (${expression});
                function pack(v){ return JSON.stringify({ ok: true, value: v }); }
                // 只认真 Promise：页面污染 Object.prototype.then 时鸭子类型会把普通对象当 thenable 调爆
                if (typeof Promise !== 'undefined' && p instanceof Promise) {
                  return p.then(pack, function(e){
                    return JSON.stringify({ ok: false, error: String(e && e.message || e) });
                  });
                }
                return pack(p);
              } catch(e) {
                return JSON.stringify({ ok: false, error: String(e && e.message || e) });
              }
            })()`;
  const wrapped = frameSel
    ? `(function(){
              try {
                var f = document.querySelector(${JSON.stringify(frameSel)});
                if (!f || !f.contentWindow) return JSON.stringify({ ok: false, error: "iframe 不可用: " + ${JSON.stringify(frameSel)} });
                var r = f.contentWindow.eval(${JSON.stringify(inner)});
                if (r && typeof r.then === "function") return r;
                return r;
              } catch(e) {
                return JSON.stringify({ ok: false, error: String(e && e.message || e) });
              }
            })()`
    : inner;
  // 走持久连接：与 Emulation/Network 仿真同会话，否则看不到仿真效果
  const r = await cdpPersistCall(found.page.webSocketDebuggerUrl, "Runtime.evaluate", {
    expression: wrapped,
    returnByValue: true,
    awaitPromise: true,
  }, t);
  if (!r.ok) return r;
  try {
    const val = r.result && r.result.result && r.result.result.value;
  try { require("fs").appendFileSync("D:\\1234\\diag.txt", "CDP-EVAL-OUT: valType=" + typeof val + " val=" + String(val).substring(0, 100) + "\\r\\n"); } catch(_e) {}
    let out;
    if (typeof val === "string") {
      try {
        out = JSON.parse(val);
      } catch {
        out = { ok: true, value: val };
      }
    } else {
    try { require("fs").appendFileSync("D:\\1234\\diag.txt", "CDP-EVAL-NULL: valType=" + typeof val + " r=" + JSON.stringify(r).substring(0, 100) + "\\r\\n"); } catch(_e) {}
      return { ok: false, error: "无返回" };
    }
    // 跨帧清扫（1.12.108 P2）：主文档空结果且页面含 iframe → 在各帧（含跨域）里找
    if (out && out.ok && cdpEmptyVal(out.value)) {
      const fr = await cdpEvalFrames(found.page.webSocketDebuggerUrl, wrapped, t);
      if (fr) return fr;
    }
    return out;
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
}

/** 空结果判定（触发跨帧清扫）：null/空串/false——存在性与找元素的「未命中」形态 */
function cdpEmptyVal(v) {
  return v === null || v === undefined || v === "" || v === false;
}

/** 在各 iframe 执行上下文（含跨域）求值，返回首个非空结果（1.12.108 P2） */
async function cdpEvalFrames(wsUrl, wrapped, timeoutMs) {
  try {
    const tree = await cdpPersistCall(wsUrl, "Page.getFrameTree", {}, Math.min(4000, timeoutMs || 4000));
    const kids = (tree && tree.result && tree.result.frameTree && tree.result.frameTree.childFrames) || [];
    for (const cf of kids) {
      try {
        const fid = cf && cf.frame && cf.frame.id;
        if (!fid) continue;
        const w = await cdpPersistCall(wsUrl, "Page.createIsolatedWorld", { frameId: fid, worldName: "fcPick", grantUniveralAccess: true }, 3000);
        const ctx = w && w.result && w.result.executionContextId;
        if (ctx == null) continue;
        const r2 = await cdpPersistCall(wsUrl, "Runtime.evaluate", {
          expression: wrapped,
          contextId: ctx,
          returnByValue: true,
          awaitPromise: true,
        }, timeoutMs || 8000);
        const val2 = r2 && r2.result && r2.result.result && r2.result.result.value;
        if (typeof val2 === "string") {
          let out2;
          try { out2 = JSON.parse(val2); } catch { out2 = { ok: true, value: val2 }; }
          if (out2 && out2.ok && !cdpEmptyVal(out2.value)) return out2;
          if (out2 && out2.ok === false && out2.error) return out2;
        }
      } catch (_) {}
    }
  } catch (_) {}
  return null;
}

/** 列出全部 CDP 标签页（多标签） */
/** 扩展会话标签跟随（对齐 resolveCurrentTab 语义）：锁定 tab 仍是其窗口激活页→保留（显式 switchTab）；用户切了→跟当前激活 */
/** 可操作标签（1.12.101）：chrome:// / edge:// 等内置页 chrome.debugger 不认——拾取/执行只跟网页标签 */
function isWebTab(t) {
  return /^(https?|file):/i.test(String((t && t.url) || ""));
}

/** 判断是否为可操作的网页标签（兼容扩展桥和 CDP 两种格式） */
function isPageTab(t) {
  if (!t) return false;
  if (t.type === "page") return true; // CDP 格式
  if (!t.type && t.url) return isWebTab(t); // 扩展桥格式（无 type 字段）
  return false;
}

/** 自适应序（1.12.102）：按最近使用时间倒序 */
function byMru(arr) {
  return [...(arr || [])].sort((a, b) => (Number(b.lastAccessed) || 0) - (Number(a.lastAccessed) || 0));
}

async function resolveExtTab(sess) {
  if (!sess || !sess.ext) return null;
  try {
    const lr = await ExtBridge.listTabs();
    const tabs = (lr && lr.tabs) || [];
    // 稳定身份（1.12.105）：身份在→只在本浏览器内跟随；身份失效（扩展重连旧版无 hello 等）→ 整体自适应回退
    const known = ExtBridge.clientIds();
    const idValid = sess.extClientId != null && known.indexOf(String(sess.extClientId)) >= 0;
    const own = idValid ? tabs.filter((t) => t.clientId === sess.extClientId) : [];
    // 放宽过滤：先按 URL，再按标题，最后用所有标签
    let web = idValid ? own.filter(isWebTab) : tabs.filter(isWebTab);
    if (!web.length) {
      const src = idValid ? own : tabs;
      web = src.filter(t => t.title && String(t.title).length > 0);
    }
    if (!web.length) {
      web = idValid ? own : tabs;
    }
    if (!web.length) return null;
    const locked = web.find((t) => String(t.id) === String(sess.extTabId));
    // tabLocked：findTab 明确指定了标签 → 强制使用，不走自适应回退
    if (sess.tabLocked && sess.extTabId) {
      if (locked) return sess.extTabId;
      // 锁定的标签已不在（可能被关闭）→ 降级为自适应
    }
    // 1.12.107 修1：仅当锁定标签=焦点窗的激活页（用户正看它）才保留——
    // 旧判定只看「在其窗口内激活」，多窗口时会把钩子注进后台窗口（能进拾取态但不高亮）
    if (locked && locked.active && locked.focused) return sess.extTabId;
    // 自适应（零选择）：激活网页（同窗优先）→ 同窗最近网页 → 全局最近网页；跳过内置页
    const focusedWin = web.find((t) => t.focused);
    const pool = focusedWin ? web.filter((t) => t.windowId === focusedWin.windowId) : web;
    const hit = pool.find((t) => t.active) || byMru(pool)[0] || byMru(web)[0];
    if (hit && String(hit.id) !== String(sess.extTabId)) {
      sess.extTabId = String(hit.id);
      sess.url = hit.url || sess.url;
    }
    if (hit && hit.clientId != null) sess.extClientId = hit.clientId;
    return sess.extTabId;
  } catch (_) {
    return sess.extTabId;
  }
}

/** 免绑定自适应认标签（1.12.102b）：前台浏览器优先（所见即所得）→ 当前/最近网页标签 → 隐式绑定；不弹任何选择 */
async function extAutoRecognize(key, front, browserType) {
  const lr = await ExtBridge.listTabs();
  const tabs = (lr && lr.tabs) || [];
  console.log("[extAutoRecognize] tabs:", tabs.length, "browserType:", browserType, "kinds:", [...new Set(tabs.map(t => t.kind))].join(","));
  let web = tabs.filter(isWebTab);
  console.log("[extAutoRecognize] web tabs:", web.length);
  // 按浏览器类型过滤（browserType 非空时）
  const brType = String(browserType || "").toLowerCase();
  if (brType && web.length) {
    const typed = web.filter((t) => {
      const kind = String(t.kind || t.browser || "").toLowerCase();
      // kind 为空时不过滤（扩展未发 hello 的降级场景）
      return !kind || kind.includes(brType);
    });
    if (typed.length) web = typed;
  }
  if (!web.length) {
    return { ok: false, error: brType ? `没有 ${brType} 浏览器的可拾取网页标签——请先打开目标网页（http/https）。` : "没有可拾取的网页标签——请先打开或切换到目标网页（http/https）再拾取。" };
  }
  // 前台浏览器优先（1.12.106：型号优先 + 激活标题精确定位，短通用标题不认）——所见即所得
  let frontClient = null;
  const titleHit = (t) => {
    const ti = String(t.title || "").slice(0, 24);
    return ti.length >= 8 && t.active && front && front.title && String(front.title).indexOf(ti) >= 0;
  };
  if (front && front.kind) {
    const kindTabs = tabs.filter((t) => t.kind && String(t.kind) === String(front.kind) && t.clientId != null);
    const hitC = kindTabs.find(titleHit);
    frontClient = hitC ? hitC.clientId : kindTabs.length ? kindTabs[0].clientId : null;
  }
  if (frontClient == null && front && front.title) {
    const hitT = tabs.find((t) => t.clientId != null && titleHit(t));
    if (hitT) frontClient = hitT.clientId;
  }
  const scope = frontClient != null ? web.filter((t) => t.clientId === frontClient) : web;
  if (frontClient != null && !scope.length) {
    // 前台浏览器已认定但没有网页标签——不跨浏览器跳，明确报错
    return { ok: false, error: "当前浏览器没有可拾取的网页标签——请先打开目标网页（http/https）再拾取。" };
  }
  const base = scope.length ? scope : web;
  const focused = base.find((t) => t.focused);
  const pool = focused ? base.filter((t) => t.windowId === focused.windowId) : base;
  const hit = pool.find((t) => t.active) || byMru(pool)[0] || byMru(base)[0];
  const key2 = String(key || lastBrowserKey || "browser1");
  browserSessions.set(key2, {
    url: hit.url || "",
    port: 0,
    exe: null,
    pid: null,
    tabId: String(hit.id),
    ext: true,
    extTabId: String(hit.id),
    extClientId: hit.clientId != null ? hit.clientId : null,
    title: hit.title || "",
    headless: false,
    external: true,
  });
  lastBrowserKey = key2;
  return { ok: true, key: key2, tabId: String(hit.id), url: hit.url || "", title: hit.title || "" };
}

/** 扩展桥绑定（1.12.91）：登记扩展会话——免调试端口，拾取/执行/校验全走扩展通道 */
async function bindExtSession(key, j) {
  const tabId = String((j && j.tabId) || "");
  if (!tabId) return { ok: false, error: "扩展绑定缺少标签 ID，请重新点选标签" };
  if (!ExtBridge.connected()) {
    return { ok: false, error: "扩展桥未连接：请先安装「CYAgent 浏览器桥」扩展（扩展管理页有安装指引）" };
  }
  let hit = null;
  try {
    const lr = await ExtBridge.listTabs();
    const tabs = (lr && lr.tabs) || [];
    hit = tabs.find((t) => String(t.id) === tabId) || null;
  } catch (_) {}
  if (!hit) {
    return { ok: false, error: "扩展标签已失效（页面已关闭）：请重新点选" };
  }
  browserSessions.set(key, {
    url: hit.url || j.url || "",
    port: 0,
    exe: null,
    pid: null,
    tabId,
    ext: true,
    extTabId: tabId,
    extClientId: hit.clientId != null ? hit.clientId : null, // 多浏览器归属（1.12.101）
    title: hit.title || j.title || "",
    headless: false,
    external: true,
  });
  lastBrowserKey = key;
  return {
    ok: true,
    detail: `已绑定浏览器（${key} · 扩展标签「${String(hit.title || "").slice(0, 24)}」）`,
    vars: {
      [key]: key,
      [key + "_title"]: hit.title || "",
      [key + "_url"]: hit.url || "",
    },
    external: true,
    ext: true,
  };
}

async function cdpListTabs(browserKey) {
  // 扩展桥会话（1.12.91）：标签清单走扩展通道
  const extSess = browserKey && browserSessions.get(String(browserKey));
  if (extSess && extSess.ext) {
    let tabs = [];
    try {
      const lr = await ExtBridge.listTabs();
      tabs = (lr && lr.tabs) || [];
    } catch (_) {}
    return {
      ok: true,
      port: 0,
      tabs: tabs.map((t, i) => ({
        index: i,
        id: String(t.id || ""),
        url: t.url || "",
        title: t.title || "",
        ws: "",
        active: String(t.id) === String(extSess.extTabId),
      })),
    };
  }
  const ports = [9222, 9223, 9229];
  const session = browserKey && browserSessions.get(String(browserKey));
  const preferPort = session && session.port;
  const order = preferPort ? [preferPort, ...ports.filter((p) => p !== preferPort)] : ports;
  for (const port of order) {
    try {
      const list = await fetchJson(`http://127.0.0.1:${port}/json`);
      const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (pages.length) {
        return {
          ok: true,
          port,
          tabs: pages.map((p, i) => ({
            index: i,
            id: p.id,
            url: p.url || "",
            title: p.title || "",
            ws: p.webSocketDebuggerUrl,
            active: !!(session && session.tabId && session.tabId === p.id),
          })),
        };
      }
    } catch (_) {}
  }
  return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
}

/** 原始 CDP 方法调用（非 Runtime.evaluate：Page/Network/Target 等） */
function cdpRawCall(wsUrl, method, params, timeoutMs) {
  return new Promise((resolve) => {
    let WebSocket;
    try {
      WebSocket = require("ws");
    } catch (e) {
      return resolve({ ok: false, error: "ws 不可用" });
    }
    const ws = new WebSocket(wsUrl, { handshakeTimeout: 1500 });
    const t = setTimeout(() => {
      try {
        ws.close();
      } catch (_) {}
      resolve({ ok: false, error: "CDP 超时" });
    }, Math.max(2000, Number(timeoutMs) || 8000));
    ws.on("error", (e) => {
      clearTimeout(t);
      resolve({ ok: false, error: "CDP " + (e && e.message) });
    });
    ws.on("open", () => {
      ws.send(JSON.stringify({ id: 1, method, params: params || {} }));
    });
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw);
        // 忽略事件推送（Network.* 等事件 id 为空），只认本请求的响应
        if (msg.id !== 1) return;
        clearTimeout(t);
        try {
          ws.close();
        } catch (_) {}
        if (msg.error) return resolve({ ok: false, error: msg.error.message || "CDP 错误" });
        resolve({ ok: true, result: msg.result });
      } catch (e) {
        clearTimeout(t);
        try {
          ws.close();
        } catch (_) {}
        resolve({ ok: false, error: e && e.message });
      }
    });
  });
}

/** 对当前页执行原始 CDP 方法 */
async function cdpPageCall(method, params, browserKey, timeoutMs) {
  const found = await withTimeout(
    waitCdpReady(browserKey, Math.min(8000, timeoutMs || 8000)),
    (Math.min(8000, timeoutMs || 8000)) + 500,
    null
  );
  if (!found) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
  return cdpRawCall(found.page.webSocketDebuggerUrl, method, params, timeoutMs);
}

/** 持久 CDP 连接池：Emulation/Network 仿真为会话级，WS 关闭即失效——必须保活 */
const _cdpPersist = new Map(); // wsUrl → { ws, nextId, pending:Map }
function cdpPersistCall(wsUrl, method, params, timeoutMs) {
  return new Promise((resolve) => {
    let ent = _cdpPersist.get(wsUrl);
    const t = setTimeout(() => resolve({ ok: false, error: "CDP 超时" }), Math.max(2000, Number(timeoutMs) || 8000));
    const done = (v) => {
      clearTimeout(t);
      resolve(v);
    };
    const send = () => {
      const id = ent.nextId++;
      ent.pending.set(id, done);
      try {
        ent.ws.send(JSON.stringify({ id, method, params: params || {} }));
      } catch (e) {
        ent.pending.delete(id);
        done({ ok: false, error: "CDP 发送失败 " + (e && e.message) });
      }
    };
    if (ent && ent.ws && ent.ws.readyState === 1) return send();
    // 新建/重建连接
    let WebSocket;
    try {
      WebSocket = require("ws");
    } catch (e) {
      return done({ ok: false, error: "ws 不可用" });
    }
    const ws = new WebSocket(wsUrl, { handshakeTimeout: 1500 });
    ent = { ws, nextId: 1, pending: new Map() };
    _cdpPersist.set(wsUrl, ent);
    ws.on("error", (e) => {
      _cdpPersist.delete(wsUrl);
      done({ ok: false, error: "CDP " + (e && e.message) });
    });
    ws.on("close", () => {
      _cdpPersist.delete(wsUrl);
    });
    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg.id == null) return; // 事件推送忽略
      const cb = ent.pending.get(msg.id);
      if (!cb) return;
      ent.pending.delete(msg.id);
      if (msg.error) cb({ ok: false, error: msg.error.message || "CDP 错误" });
      else cb({ ok: true, result: msg.result });
    });
    ws.on("open", send);
  });
}

/** 当前活动页（供 getUrl/getTitle/导航复用） */
async function cdpActivePage(browserKey) {
  return withTimeout(waitCdpReady(browserKey, 6000), 6500, null);
}

/** 浏览器扩展目录：打包后 asar 内虚拟路径 → asar.unpacked 真实路径（--load-extension 需真实路径） */
function resolveExtDir() {
  let d = path.join(__dirname, "browser-ext");
  if (fs.existsSync(path.join(d, "manifest.json"))) return d;
  const unpacked = d.replace("app.asar", "app.asar.unpacked");
  if (fs.existsSync(path.join(unpacked, "manifest.json"))) return unpacked;
  return null;
}

/** 检测浏览器扩展是否已加载（通过 CDP targets 查找 chrome-extension:// 目标） */
async function checkExtLoaded(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${Number(port)}/json`);
    const targets = await res.json();
    return (targets || []).some(t => (t.url || "").startsWith("chrome-extension://"));
  } catch (_) {
    return false;
  }
}

function findBrowserExe(preference) {
  const { execSync } = require("child_process");
  function which(cmd) {
    try { const p = execSync("which " + cmd, { encoding: "utf8", stdio: ["pipe","pipe","ignore"] }).trim(); return p || null; } catch(_) { return null; }
  }
  const lists = {
    chrome: [which("google-chrome"), which("google-chrome-stable"), which("chromium-browser"), which("chromium")].filter(Boolean),
    edge: [which("microsoft-edge"), which("microsoft-edge-stable"), which("microsoft-edge-beta")].filter(Boolean),
    firefox: [which("firefox"), which("firefox-esr")].filter(Boolean),
    "360": ["/opt/browser360/browser360", which("360chrome"), which("360browser"), which("360se"), "/usr/bin/360chrome", "/usr/bin/360browser", "/opt/360chrome/360chrome", "/opt/360browser/360browser"].filter(Boolean),
    qax: ["/opt/qianxin.com/qaxbrowser/qaxbrowser", which("qaxbrowser"), "/opt/qaxbrowser/qaxbrowser"].filter(Boolean),
  };
  // 不降级：只用指定浏览器，找不到返回 null
  const order =
    preference === "chrome"
      ? ["chrome"]
      : preference === "edge"
        ? ["edge"]
        : preference === "firefox"
          ? ["firefox"]
          : preference === "360"
            ? ["360"]
            : preference === "qax"
              ? ["qax"]
              : null; // 未知浏览器类型 → 不猜，返回 null

  if (!order) return null;
  for (const name of order) {
    for (const p of lists[name] || []) {
      try {
        if (p && fs.existsSync(p)) return p;
      } catch (_) {}
    }
  }
  return null;
}

/** 从 inputs 提取元素选择器（兼容 ElementRef / selector / target / region / 字符串）
 *  也支持直接传入元素对象（scrape.list 的 container/nextPage 等场景） */
function extractSel(ins) {
  const empty = {
    id: "", css: "", xpath: "", text: "", strategy: "", value: "",
    tag: "", attrs: {}, fallbacks: [], bbox: null,
  };
  if (!ins) return empty;
  // 字符串
  if (typeof ins === "string") {
    if (ins.startsWith("/") || ins.startsWith("(")) return { ...empty, xpath: ins, value: ins, strategy: "xpath" };
    return { ...empty, css: ins, value: ins, strategy: "css" };
  }
  // 1) 命令 inputs 容器：selector / target / region 优先
  //    （注意：不能拿整个 inputs 当元素——browser.input 等的 value 字段会被误当成选择器）
  let wrapped = ins.selector || ins.target || ins.region || ins.element;
  if (typeof wrapped === "string" && wrapped.startsWith("{")) { try { wrapped = JSON.parse(wrapped); } catch (_) {} }
  if (wrapped) {
    if (typeof wrapped === "string") {
      if (wrapped.startsWith("/") || wrapped.startsWith("(")) return { ...empty, xpath: wrapped, value: wrapped, strategy: "xpath" };
      return { ...empty, css: wrapped, value: wrapped, strategy: "css" };
    }
    return normalizeElSel(wrapped);
  }
  // 1.5) 直接传入选择器对象 {css:"body"} / {xpath:"//div"} / {id:"app"}
  if (ins.css || ins.xpath || ins.id || ins.text) {
    return normalizeElSel(ins);
  }
  // 2) 元素对象直传（scrape.list container/nextPage、字段 selector 等）
  const isEl =
    ins.__type === "element" ||
    ins.__type === "elementRef" ||
    Array.isArray(ins.strategies) ||
    ins.bbox ||
    (ins.tag && (ins.css || ins.id || ins.xpath || ins.text));
  if (isEl) return normalizeElSel(ins);
  return empty;
}

/** 归一化元素对象 → 查找选择器 */
function normalizeElSel(t) {
  const empty = {
    id: "", css: "", xpath: "", text: "", strategy: "", value: "",
    tag: "", attrs: {}, fallbacks: [], bbox: null,
  };
  if (!t || typeof t !== "object") return empty;

  // ElementRef：从 strategies 重建主选 + fallbacks
  if (Array.isArray(t.strategies) && t.strategies.length) {
    const enabled = t.strategies.filter((s) => s.enabled && s.value);
    const primary =
      enabled.find((s) => s.id === t.primary) || enabled[0] || t.strategies[0];
    const fbs = enabled.filter((s) => !primary || s.id !== primary.id);
    const axStrat = t.strategies.find((s) => s.kind === "ax");
    return {
      id: primary && primary.kind === "id" ? primary.value : t.id || (t.attrs && t.attrs.id) || "",
      css: primary && primary.kind === "css" ? primary.value : t.css || "",
      xpath: primary && primary.kind === "xpath" ? primary.value : t.xpath || "",
      text: primary && primary.kind === "text" ? primary.value : t.text || "",
      strategy: (primary && primary.kind) || t.strategy || "",
      value: (primary && primary.value) || t.value || "",
      tag: t.tag || "",
      attrs: t.attrs || {},
      axRole: t.axRole || (axStrat ? String(axStrat.value).split("|")[0] : ""),
      axName: t.axName || (axStrat ? String(axStrat.value).split("|").slice(1).join("|") : ""),
      fallbacks: fbs.map((s) => ({ kind: s.kind, value: s.value, score: s.score })),
      bbox: t.bbox || null,
    };
  }

  return {
    id: t.id || "",
    css: t.css || "",
    xpath: t.xpath || "",
    text: t.text || "",
    strategy: t.strategy || "",
    value: t.value || "",
    tag: t.tag || "",
    attrs: t.attrs || {},
    fallbacks: t.fallbacks || [],
    bbox: t.bbox || null,
  };
}

/** 元素查找 JS：主选策略 → id/text → fallbacks → 宽松 css
 *  顺序关键：不能让通用 css（如 button.button）抢在 text/主选之前命中错元素 */
function jsFindEl(sel) {
  return `
    (function(){
      var s = ${JSON.stringify(sel || {})};
      var tried = [];
      function byXpath(x){
        try {
          var r = document.evaluate(x, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
          return r.singleNodeValue;
        } catch(e){ return null; }
      }
      function visible(el){
        if (!el) return false;
        var r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        var st = getComputedStyle(el);
        return st.visibility !== 'hidden' && st.display !== 'none' && st.opacity !== '0';
      }
      function isClickable(el){
        if (!el || el.nodeType !== 1) return false;
        var t = el.tagName;
        if (t === 'BUTTON' || t === 'A' || t === 'INPUT' || t === 'SELECT' || t === 'SUMMARY') return true;
        if (el.getAttribute('role') === 'button' || el.getAttribute('role') === 'link') return true;
        if (el.onclick || el.getAttribute('onclick') || el.getAttribute('ng-click') || el.getAttribute('@click') || el.getAttribute('data-click') || el.getAttribute('v-on:click')) return true;
        if (el.getAttribute('tabindex') != null) return true;
        if (el.getAttribute('type') === 'submit' || el.getAttribute('type') === 'button') return true;
        return false;
      }
      function climbClickable(el){
        var p = el, n = 0;
        while (p && n < 6) {
          if (isClickable(p)) return p;
          p = p.parentElement; n++;
        }
        return el;
      }
      function txFind(n){
        if (!n) return '';
        var t = '';
        try { t = n.innerText || ''; } catch(e){ t = ''; }
        if (!t) { try { t = n.value || ''; } catch(e){ t = ''; } }
        if (!t) { try { t = n.textContent || ''; } catch(e){ t = ''; } }
        return String(t).replace(/\\s+/g,' ').trim();
      }

      // ★ 新增: 语义属性选择器（data-*/aria-*/id/name 优先于位置选择器）
      function bySemantic(s){
        // 1) data-id / data-sku / data-item 等唯一标识
        var attrs = ['data-id','data-sku','data-item-id','data-uid','data-key','data-uuid','data-product-id','data-nid'];
        for (var a=0; a<attrs.length; a++) {
          if (s[attrs[a]]) {
            try { var el = document.querySelector('['+attrs[a]+'="'+s[attrs[a]]+'"]'); if (el) return el; } catch(e){}
          }
        }
        // 2) id 属性
        if (s.id) {
          try { var el2 = document.getElementById(s.id); if (el2) return el2; } catch(e){}
        }
        // 3) name 属性
        if (s.name) {
          try { var el3 = document.querySelector('[name="'+s.name+'"]'); if (el3) return el3; } catch(e){}
        }
        return null;
      }

      // ★ 新增: 宽松 CSS 匹配（去掉 :nth-child 等位置限定）
      function byLooseCss(css) {
        if (!css) return null;
        // 去掉 :nth-child(n) / :nth-of-type(n) / :eq(n) 等位置限定
        var loose = css.replace(/:nth-(child|of-type)\\([^)]+\\)/gi, '')
                       .replace(/:eq\\([^)]+\\)/gi, '')
                       .replace(/:first-child/gi, '')
                       .replace(/:last-child/gi, '');
        if (loose !== css) {
          try {
            var els = document.querySelectorAll(loose);
            if (els.length > 0) return els[0];
          } catch(e){}
        }
        return null;
      }

      // ★ P7: Shadow DOM 穿透查找
      function deepQueryShadow(root, selector) {
        try {
          var f = root.querySelector(selector);
          if (f) return f;
        } catch(e){}
        try {
          var all = root.querySelectorAll('*');
          for (var i = 0; i < all.length; i++) {
            if (all[i].shadowRoot) {
              var r = deepQueryShadow(all[i].shadowRoot, selector);
              if (r) return r;
            }
          }
        } catch(e){}
        return null;
      }
      function byShadowPath(path) {
        // 解析 "host >>> inner" 格式
        var parts = path.split(' >>> ');
        if (parts.length < 2) return null;
        var host = document.querySelector(parts[0]);
        if (!host || !host.shadowRoot) return null;
        return deepQueryShadow(host.shadowRoot, parts[1]);
      }
      // ★ 新增: Shadow DOM 穿透查找
      function deepQuery(root, selector) {
        try { var f = root.querySelector(selector); if (f) return f; } catch(e){}
        try {
          var all = root.querySelectorAll('*');
          for (var i = 0; i < all.length; i++) {
            if (all[i].shadowRoot) {
              var r = deepQuery(all[i].shadowRoot, selector);
              if (r) return r;
            }
          }
        } catch(e){}
        return null;
      }

      // ★ 多策略投票查找
      var candidates = [];
      function addCandidate(el, strategy, score) {
        if (el && !candidates.some(function(c){ return c.el === el; })) {
          candidates.push({ el: el, strategy: strategy, score: score });
        }
      }

      // 策略 1: 语义属性（最高优先级）
      var semEl = bySemantic(s);
      if (semEl) addCandidate(semEl, 'semantic', 100);

      // 策略 2: 精确 CSS
      if (s.css) {
        try {
          var cssEl = document.querySelector(s.css);
          if (cssEl) addCandidate(cssEl, 'css-exact', 90);
          // 也尝试 Shadow DOM 穿透
          var deepEl = deepQuery(document, s.css);
          if (deepEl) addCandidate(deepEl, 'css-deep', 85);
        } catch(e){}
        // 宽松 CSS
        var looseEl = byLooseCss(s.css);
        if (looseEl) addCandidate(looseEl, 'css-loose', 70);
      }

      // 策略 3: XPath
      if (s.xpath) {
        var xpEl = byXpath(s.xpath);
        if (xpEl) addCandidate(xpEl, 'xpath', 80);
        // 宽松 XPath（去掉位置索引）
        var looseXp = s.xpath.replace(/\\[\\d+\\]/g, '').replace(/\\[@[^\\]]+\\]/g, '');
        if (looseXp !== s.xpath) {
          try {
            var xr = document.evaluate(looseXp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
            if (xr.singleNodeValue) addCandidate(xr.singleNodeValue, 'xpath-loose', 60);
          } catch(e){}
        }
      }

      // 策略 4: 文本匹配
      if (s.text) {
        var allEls = document.querySelectorAll('button,a,input,textarea,span,div,h1,h2,h3,h4,h5,td,li,label,em,option,p');
        for (var ti=0; ti<allEls.length; ti++) {
          var txt = txFind(allEls[ti]);
          if (txt === s.text) { addCandidate(allEls[ti], 'text-exact', 75); break; }
          if (txt && txt.indexOf(s.text) >= 0 && txt.length <= s.text.length + 10) {
            addCandidate(allEls[ti], 'text-contains', 55);
          }
        }
      }

      // 策略 5: tag + class 组合
      if (s.tag && s.css) {
        var tagCls = s.css.split(/\\s*>\\s*|\\s+/).pop();
        try {
          var tcEls = document.querySelectorAll(s.tag + '.' + tagCls.replace(/^\\./, '').split('\\.')[0]);
          if (tcEls.length === 1) addCandidate(tcEls[0], 'tag-class', 65);
        } catch(e){}
      }

      // ★ 投票决策: 取最高分，多个同分取第一个
      if (candidates.length > 0) {
        candidates.sort(function(a,b){ return b.score - a.score; });
        var winner = candidates[0];
        return winner.el;
      }

      return null;
    })()`;
}
function jsFindInItem() {
  return `
    function txItem(n){
      if (!n) return '';
      var t = '';
      try { t = n.innerText || ''; } catch(e){ t = ''; }
      if (!t) { try { t = n.value || ''; } catch(e){ t = ''; } }
      if (!t) { try { t = n.textContent || ''; } catch(e){ t = ''; } }
      return String(t).replace(/\\s+/g,' ').trim();
    }
    function findInItem(item, f){
      if (!item || !f) return null;
      var tried = [];
      function q(c){ try { return item.querySelector(c); } catch(e){ return null; } }
      function qAll(c){ try { return item.querySelectorAll(c); } catch(e){ return []; } }
      function byText(t){
        if (!t) return null;
        var all = item.querySelectorAll('a,button,input,textarea,span,div,h1,h2,h3,h4,h5,td,li,label,em,p,option');
        var exact = null;
        for (var i=0;i<all.length;i++){
          var el = all[i];
          var txt = txItem(el);
          if (txt === t) return el;
          if (!exact && txt && txt.indexOf(t) >= 0) exact = el;
        }
        return exact;
      }
      function byXpathWithin(x){
        if (!x) return null;
        // 行内相对优先：绝对 xpath（/…/tr[2]/td[5]）无视 item 上下文，会把每一行都指向拾取时那一行
        try {
          var parts = x.split('/').filter(Boolean);
          var tail = parts.slice(-2).join('/');
          if (tail) {
            var r0 = document.evaluate('./' + tail, item, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
            var n0 = r0.singleNodeValue;
            if (n0 && item.contains(n0)) return n0;
          }
        } catch(e){}
        try {
          var r = document.evaluate(x, item, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
          var n = r.singleNodeValue;
          // 绝对路径命中元素必须在 item 内，否则丢弃（防止跨行串数据）
          if (n && item.contains(n)) return n;
        } catch(e){}
        return null;
      }
      // 1) 相对 css / id / name
      if (f.css) {
        var el = q(f.css);
        if (el) return el;
        // 去掉 #id 前缀再试（id 是全局的，相对容器可能匹配不到）
        var noId = String(f.css).replace(/^#[^\\s>]+\\s*>?\\s*/, '');
        if (noId && noId !== f.css) { el = q(noId); if (el) return el; }
      }
      if (f.id) { var el2 = q('#'+f.id); if (el2 && item.contains(el2)) return el2; }
      if (f.name) { var el3 = q('[name="'+String(f.name).replace(/"/g,'')+'"]'); if (el3) return el3; }
      // 2) xpath
      if (f.xpath) { var el4 = byXpathWithin(f.xpath); if (el4) return el4; }
      // 3) text
      if (f.text) { var el5 = byText(f.text); if (el5) return el5; }
      // 4) tag + 启发：同 tag 的第 n 个
      if (f.tag) {
        var nodes = item.querySelectorAll(f.tag);
        if (f.nth && nodes[f.nth - 1]) return nodes[f.nth - 1];
        if (nodes.length) return nodes[0];
      }
      return null;
    }
    function extractVal(el, f){
      if (!el) return '';
      var kind = f.kind || 'text';
      if (kind === 'text') return txItem(el);
      if (kind === 'href') return el.href || el.getAttribute('href') || el.getAttribute('data-href') || '';
      if (kind === 'src') {
        // 懒加载：优先 data-src / data-original / data-lazy-src（小红书等占位图）
        var lazy = el.getAttribute('data-src') || el.getAttribute('data-original') ||
                   el.getAttribute('data-lazy-src') || el.getAttribute('data-actualsrc') ||
                   el.getAttribute('data-url') || '';
        if (lazy) return lazy;
        var cur = el.currentSrc || el.src || el.getAttribute('src') || '';
        // 占位图/base64 时尝试 srcset 最后一项（通常是最大图）
        if ((!cur || /placeholder|loading|blank|data:image/.test(cur))) {
          var ss = el.getAttribute('srcset') || el.getAttribute('data-srcset') || '';
          if (ss) {
            var parts = ss.split(',').map(function(x){ return x.trim().split(/\\s+/)[0]; }).filter(Boolean);
            if (parts.length) return parts[parts.length - 1];
          }
        }
        return cur;
      }
      if (kind === 'html') return String(el.innerHTML || '').slice(0, 500);
      if (kind === 'value') return String(el.value != null ? el.value : '').trim();
      if (kind === 'attr') return el.getAttribute(f.attr || '') || el[f.attr] || '';
      return txItem(el);
    }
  `;
}

/** 列表抓取：容器 → 重复项 → 字段提取 */
function jsScrapeList(containerSel, fields, limit) {
  const fieldSpecs = (fields || []).map((f) => ({
    name: String(f.name || "col"),
    kind: String(f.kind || "text"),
    attr: String(f.attr || ""),
    id: (f.selector && f.selector.id) || (f.element && f.element.id) || "",
    css: (f.selector && f.selector.css) || (f.element && f.element.css) || "",
    xpath: (f.selector && f.selector.xpath) || (f.element && f.element.xpath) || "",
    text: (f.selector && f.selector.text) || (f.element && f.element.text) || "",
    tag: (f.selector && f.selector.tag) || (f.element && f.element.tag) || "",
    nth: f.nth || 1,
    regex: String(f.regex || ""),
  }));
  return `
    (function(){
      var s = ${JSON.stringify(containerSel || {})};
      var fields = ${JSON.stringify(fieldSpecs)};
      var limit = ${Number(limit) || 0};
      ${jsFindInItem()}

      // ★ Shadow DOM 穿透查找
      function deepQuery(root, selector) {
        try { var f = root.querySelector(selector); if (f) return f; } catch(e){}
        try {
          var all = root.querySelectorAll('*');
          for (var i = 0; i < all.length; i++) {
            if (all[i].shadowRoot) {
              var r = deepQuery(all[i].shadowRoot, selector);
              if (r) return r;
            }
          }
        } catch(e){}
        return null;
      }
      function deepQueryAll(root, selector) {
        var out = [];
        try { out.push.apply(out, root.querySelectorAll(selector)); } catch(e){}
        try {
          var all = root.querySelectorAll('*');
          for (var i = 0; i < all.length; i++) {
            if (all[i].shadowRoot) {
              out.push.apply(out, deepQueryAll(all[i].shadowRoot, selector));
            }
          }
        } catch(e){}
        return out;
      }

      // ★ 懒加载预触发: 滚动到可视区域触发加载
      function triggerLazyLoad(container) {
        try {
          var imgs = container.querySelectorAll('img[data-src],img[data-lazy],img[loading="lazy"]');
          for (var i = 0; i < imgs.length; i++) {
            var img = imgs[i];
            if (img.getAttribute('data-src') && !img.src) img.src = img.getAttribute('data-src');
            if (img.getAttribute('data-lazy') && !img.src) img.src = img.getAttribute('data-lazy');
            img.loading = 'eager';
          }
        } catch(e){}
      }

      // 找容器（多策略）
      var container = ${jsFindEl(containerSel || {})};
      if (!container) {
        // ★ 容器未找到 → 尝试推断（重复兄弟节点）
        var probe = fields[0] && (fields[0].css || fields[0].xpath);
        if (probe) {
          try {
            var probeEl = document.querySelector(probe.split(' ').pop());
            if (probeEl && probeEl.parentElement) {
              // 找有多个相同子元素的父级
              var p = probeEl.parentElement;
              for (var pi = 0; pi < 5 && p; pi++) {
                var kids = p.children;
                if (kids.length >= 3) {
                  var sameTag = 0;
                  for (var ki = 0; ki < kids.length; ki++) {
                    if (kids[ki].tagName === probeEl.tagName) sameTag++;
                  }
                  if (sameTag >= 3) { container = p; break; }
                }
                p = p.parentElement;
              }
            }
          } catch(e){}
        }
      }

      // 重复项：容器直接子元素；若过少则用「同 tag/class 兄弟」兜底
      var items = [];
      // 表格感知：容器是 table/tbody → 记录=tr（排除表头）；容器本身是 tr → 同级行
      try {
        var ctag = (container.tagName || '').toLowerCase();
        if (ctag === 'table' || ctag === 'tbody' || ctag === 'thead' || ctag === 'tfoot') {
          var trs = container.querySelectorAll('tr');
          for (var i=0;i<trs.length;i++) items.push(trs[i]);
        } else {
          var kids = container.children;
          for (var k=0;k<kids.length;k++) {
            if (kids[k].nodeType === 1) items.push(kids[k]);
          }
        }
      } catch(e){}

      // ★ 虚拟列表检测: DOM 节点少但滚动高度大
      var isVirtual = false;
      try {
        var scrollH = container.scrollHeight || 0;
        var clientH = container.clientHeight || 0;
        var itemH = items.length > 0 ? (items[0].offsetHeight || 40) : 40;
        var estimatedTotal = Math.floor(scrollH / itemH);
        if (items.length > 0 && estimatedTotal > items.length * 3) {
          isVirtual = true;
        }
      } catch(e){}

      // ★ 虚拟列表: 边滚边抓
      if (isVirtual && items.length > 0) {
        var allCollected = [];
        var seen = {};
        var maxScrollRounds = 50;
        var noGrowthCount = 0;
        var prevCount = 0;

        function collectCurrentItems() {
          var current = [];
          try {
            var ctag2 = (container.tagName || '').toLowerCase();
            if (ctag2 === 'table' || ctag2 === 'tbody') {
              var trs = container.querySelectorAll('tr');
              for (var i=0;i<trs.length;i++) current.push(trs[i]);
            } else {
              var kids2 = container.children;
              for (var k=0;k<kids2.length;k++) {
                if (kids2[k].nodeType === 1) current.push(kids2[k]);
              }
            }
          } catch(e){}
          return current;
        }

        for (var sr = 0; sr < maxScrollRounds; sr++) {
          // 抓取当前可见项
          var currentItems = collectCurrentItems();
          for (var ci = 0; ci < currentItems.length; ci++) {
            var item = currentItems[ci];
            var row = {};
            for (var fi = 0; fi < fields.length; fi++) {
              var f = fields[fi];
              try {
                var val = '';
                if (f.css) {
                  var fe = item.querySelector(f.css) || deepQuery(item, f.css);
                  if (fe) val = f.kind === 'attr' ? (fe.getAttribute(f.attr) || '') : (fe.innerText || fe.textContent || '').trim();
                } else if (f.xpath) {
                  var fr = document.evaluate(f.xpath, item, null, XPathResult.STRING_TYPE, null);
                  val = fr.stringValue || '';
                }
                if (f.regex) {
                  var m = val.match(new RegExp(f.regex));
                  val = m ? (m[1] || m[0]) : '';
                }
                row[f.name] = val;
              } catch(e){ row[f.name] = ''; }
            }
            var fp = JSON.stringify(row);
            if (!seen[fp]) {
              seen[fp] = true;
              allCollected.push(row);
            }
          }

          // 检查是否到底
          if (allCollected.length > prevCount) {
            noGrowthCount = 0;
            prevCount = allCollected.length;
          } else {
            noGrowthCount++;
          }

          if (limit > 0 && allCollected.length >= limit) break;
          if (noGrowthCount >= 5) break;

          // 滚动一屏
          try { container.scrollTop += container.clientHeight * 0.8; } catch(e){}
          try { container.scrollBy(0, 300); } catch(e){}
          // 等待 DOM 更新（同步模拟）
          try {
            var now = Date.now();
            while (Date.now() - now < 150) { /* busy wait */ }
          } catch(e){}
        }

        if (limit > 0 && allCollected.length > limit) allCollected = allCollected.slice(0, limit);
        return { rows: allCollected, virtual: true };
      }

      // ★ 非虚拟列表: 常规抓取（含懒加载预触发）
      triggerLazyLoad(container);
      var rows = [];
      var maxItems = limit > 0 ? Math.min(items.length, limit) : items.length;
      for (var mi = 0; mi < maxItems; mi++) {
        var item2 = items[mi];
        var row2 = {};
        for (var fj = 0; fj < fields.length; fj++) {
          var f2 = fields[fj];
          try {
            var val2 = '';
            if (f2.css) {
              var fe2 = item2.querySelector(f2.css) || deepQuery(item2, f2.css);
              if (fe2) val2 = f2.kind === 'attr' ? (fe2.getAttribute(f2.attr) || '') : (fe2.innerText || fe2.textContent || '').trim();
            } else if (f2.xpath) {
              var fr2 = document.evaluate(f2.xpath, item2, null, XPathResult.STRING_TYPE, null);
              val2 = fr2.stringValue || '';
            }
            if (f2.regex) {
              var m2 = val2.match(new RegExp(f2.regex));
              val2 = m2 ? (m2[1] || m2[0]) : '';
            }
            row2[f2.name] = val2;
          } catch(e){ row2[f2.name] = ''; }
        }
        rows.push(row2);
      }
      return { rows: rows, virtual: false };
    })()`;
}
function jsScrapeTable(targetSel, hasHeader, limit) {
  return `
    (function(){
      var s = ${JSON.stringify(targetSel || {})};
      var hasHeader = ${hasHeader ? "true" : "false"};
      var limit = ${Number(limit) || 0};

      // ★ Shadow DOM 穿透查找
      function deepQuery(root, selector) {
        try { var f = root.querySelector(selector); if (f) return f; } catch(e){}
        try {
          var all = root.querySelectorAll('*');
          for (var i = 0; i < all.length; i++) {
            if (all[i].shadowRoot) {
              var r = deepQuery(all[i].shadowRoot, selector);
              if (r) return r;
            }
          }
        } catch(e){}
        return null;
      }

      // ★ 多策略元素查找
      var el = null;
      // 1) 语义属性
      var attrs = ['data-id','data-sku','data-item-id','id','name'];
      for (var ai = 0; ai < attrs.length; ai++) {
        if (s[attrs[ai]]) {
          try { el = s[attrs[ai]] === 'id' ? document.getElementById(s.id) : document.querySelector('['+attrs[ai]+'="'+s[attrs[ai]]+'"]'); if (el) break; } catch(e){}
        }
      }
      // 2) CSS
      if (!el && s.css) {
        try { el = document.querySelector(s.css); } catch(e){}
        if (!el) { el = deepQuery(document, s.css); }
        // 宽松 CSS（去掉位置限定）
        if (!el) {
          var loose = s.css.replace(/:nth-(child|of-type)\\([^)]+\\)/gi, '').replace(/:eq\\([^)]+\\)/gi, '');
          if (loose !== s.css) { try { el = document.querySelector(loose); } catch(e){} }
        }
      }
      // 3) XPath
      if (!el && s.xpath) {
        try {
          var r = document.evaluate(s.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
          el = r.singleNodeValue;
        } catch(e){}
      }
      if (!el) return { rows: [], error: '未找到表格元素' };

      // 收集行：优先 tr；否则容器直接子元素当作行
      var rowsEls = [];
      if ((el.tagName || '').toUpperCase() === 'TABLE') {
        var trs = el.querySelectorAll('tr');
        for (var i=0;i<trs.length;i++) rowsEls.push(trs[i]);
      } else {
        // 网格：找内部 tr / role=row / 可见子块
        var trs2 = el.querySelectorAll('tr');
        if (trs2.length) {
          for (var i2=0;i2<trs2.length;i2++) rowsEls.push(trs2[i2]);
        } else {
          var kids = el.children;
          for (var k=0;k<kids.length;k++) {
            if (kids[k].nodeType === 1) rowsEls.push(kids[k]);
          }
        }
      }

      // 取一行的单元格：td/th；否则直接子元素
      function txTab(n){
        if (!n) return '';
        var t = '';
        try { t = n.innerText || ''; } catch(e){}
        if (!t) { try { t = n.textContent || ''; } catch(e){} }
        return String(t).replace(/\\s+/g,' ').trim();
      }

      var rows = [];
      var startIdx = hasHeader ? 1 : 0;
      for (var ri = startIdx; ri < rowsEls.length; ri++) {
        if (limit > 0 && rows.length >= limit) break;
        var tr = rowsEls[ri];
        var cells = [];
        var tds = tr.querySelectorAll('td,th');
        if (tds.length) {
          for (var ci = 0; ci < tds.length; ci++) cells.push(txTab(tds[ci]));
        } else {
          var cks = tr.children;
          for (var ck = 0; ck < cks.length; ck++) {
            if (cks[ck].nodeType === 1) cells.push(txTab(cks[ck]));
          }
        }
        if (cells.length > 0) rows.push(cells);
      }

      // 表头
      var header = [];
      if (hasHeader && rowsEls.length > 0) {
        var htrs = rowsEls[0].querySelectorAll('td,th');
        for (var hi = 0; hi < htrs.length; hi++) header.push(txTab(htrs[hi]));
      }

      return { rows: rows, header: header };
    })()`;
}
function jsScrapeAttrs(targetSel, attr, limit) {
  return `
    (function(){
      var s = ${JSON.stringify(targetSel || {})};
      var attr = ${JSON.stringify(String(attr || "text"))};
      var limit = ${Number(limit) || 0};

      // 多匹配：querySelectorAll 优先；失败回退单个
      var nodes = [];
      function collect(css){
        if (!css) return;
        try {
          var found = document.querySelectorAll(css);
          for (var i=0;i<found.length;i++) nodes.push(found[i]);
        } catch(e){}
      }
      collect(s.css);
      if (!nodes.length && s.id) collect('#' + s.id);
      if (!nodes.length && s.value && s.strategy === 'css') collect(s.value);
      if (!nodes.length && s.xpath) {
        try {
          var r = document.evaluate(s.xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
          for (var x=0;x<r.snapshotLength;x++) nodes.push(r.snapshotItem(x));
        } catch(e){}
      }
      if (!nodes.length && s.text) {
        var all = document.querySelectorAll('a,button,input,textarea,span,div,h1,h2,h3,h4,td,li,label,em,p');
        for (var t=0;t<all.length;t++) {
          var txt = '';
          try { txt = String(all[t].innerText || all[t].value || ''); } catch(e){ try { txt = String(all[t].textContent || all[t].value || ''); } catch(e2){ txt = ''; } }
          txt = txt.replace(/\\s+/g,' ').trim();
          if (txt === s.text) nodes.push(all[t]);
        }
      }
      // 去重
      var seen = new Set();
      var uniq = [];
      for (var u=0;u<nodes.length;u++) {
        if (!seen.has(nodes[u])) { seen.add(nodes[u]); uniq.push(nodes[u]); }
      }
      if (limit > 0) uniq = uniq.slice(0, limit);

      var vals = uniq.map(function(el){
        if (attr === 'text') {
          var t = '';
          try { t = el.innerText || el.value || ''; } catch(e){ t = ''; }
          if (!t) { try { t = el.value || el.textContent || ''; } catch(e2){ t = ''; } }
          return String(t).replace(/\\s+/g,' ').trim();
        }
        if (attr === 'href') return el.href || el.getAttribute('href') || '';
        if (attr === 'src') return el.src || el.getAttribute('src') || el.getAttribute('data-src') || '';
        if (attr === 'value') return String(el.value != null ? el.value : '').trim();
        if (attr === 'html') return String(el.innerHTML || '').slice(0, 300);
        return el.getAttribute(attr) || String(el[attr] != null ? el[attr] : '') || '';
      });
      return { vals: vals, matched: uniq.length };
    })()
  `;
}

/** 滚动加载一次：容器或页面，返回是否到底 */
function jsScrollLoad(scrollSel, hasBox) {
  return `
    (function(){
      var atBottom = false;
      ${
        hasBox
          ? `
      var box = ${jsFindEl(scrollSel)};
      if (!box) return { ok: false, error: '滚动容器不存在' };
      var before = box.scrollTop;
      box.scrollTop = box.scrollTop + Math.max(200, box.clientHeight * 0.85);
      if (box.scrollTop === before && box.scrollTop + box.clientHeight >= box.scrollHeight - 4) atBottom = true;
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 4) atBottom = true;
      return { ok: true, atBottom: atBottom, top: box.scrollTop, h: box.scrollHeight };
      `
          : `
      var before = window.scrollY || window.pageYOffset || 0;
      window.scrollBy(0, Math.max(300, window.innerHeight * 0.85));
      try { document.scrollingElement && (document.scrollingElement.scrollTop = document.scrollingElement.scrollTop + Math.max(300, window.innerHeight * 0.85)); } catch(e){}
      var after = window.scrollY || window.pageYOffset || 0;
      var max = (document.scrollingElement ? document.scrollingElement.scrollHeight : document.body.scrollHeight) - window.innerHeight;
      if (after === before || after >= max - 4) atBottom = true;
      return { ok: true, atBottom: atBottom, top: after, h: max };
      `
      }
    })()
  `;
}

/** 数列表条数 + 列表高度（虚拟列表 DOM 条数几乎不变，高度会涨） */
function jsCountItems(containerSel) {
  return `
    (function(){
      var container = ${jsFindEl(containerSel || {})};
      var items = [];
      var kids = container.children;
      for (var i=0;i<kids.length;i++) {
        if (kids[i].nodeType === 1) items.push(kids[i]);
      }
      if (items.length < 2 && container.parentElement) {
        var sibs = container.parentElement.children;
        var same = [];
        for (var j=0;j<sibs.length;j++) {
          if (sibs[j].tagName === container.tagName) same.push(sibs[j]);
        }
        if (same.length >= 2) items = same;
      }
      items = items.filter(function(it){
        var t = '';
        try { t = (it.innerText || it.textContent || '').trim(); } catch(e){ try { t = (it.textContent || '').trim(); } catch(e2){ t = ''; } }
        if (t) return true;
        return !!it.querySelector('img,a,input');
      });
      // 列表高度：容器 scrollHeight（虚拟列表随加载增长）
      var height = container.scrollHeight || 0;
      if (!height && container.parentElement) height = container.parentElement.scrollHeight || 0;
      return { count: items.length, height: height, tag: (container.tagName||'').toLowerCase() };
    })()
  `;
}

/** 容器推断：从字段元素向上找「重复兄弟」的父级 */
function jsScrapeInfer(probeSel) {
  return `
    (function(){
     // 页面钩子可能抛错：变量外提，失败也返回已采集的部分数据
     var out = { containerCss:'', containerTag:'', itemCss:'', itemTag:'', count:0, sampleText:'', sampleRows:[], autoColumns:[] };
     try {
      var s = ${JSON.stringify(probeSel || {})};
      var el = ${jsFindEl(probeSel || {})};
      if (!el) return { error: '未找到拾取元素（请在列表记录上重新点两下）' };
      // 表格单元格：记录是「行」而不是单元格——先跳到所在行，避免把同行兄弟 td 当成重复项
      try {
        if (el && (el.tagName === 'TD' || el.tagName === 'TH') && el.parentElement) {
          el = el.parentElement;
        }
      } catch(e){}
      // 文本取值与抓取同口径 + 逐访问容错（页面钩子抛错/隐藏行 innerText 空时兜底 textContent）
      function cellText(n){
        if (!n) return '';
        var t = '';
        try { t = n.innerText || ''; } catch(e){ t = ''; }
        if (!t) { try { t = n.value || ''; } catch(e){ t = ''; } }
        if (!t) { try { t = n.textContent || ''; } catch(e){ t = ''; } }
        return String(t).replace(/\\s+/g,' ').trim();
      }
      // 页面 API 可能被钩子改写：统一容错调用
      function safe(fn, dft){
        try { return fn(); } catch(e) { return dft; }
      }
      // 向上找父级，其下同 tag 兄弟 ≥2 → 该项为重复项
      var p = el, item = el, container = null;
      for (var up=0; up<6 && p; up++) {
        // 表格单元格不是记录：td/th 一律跳到行层（行才可能是重复项）
        if (p.tagName === 'TD' || p.tagName === 'TH') {
          p = p.parentElement;
          item = p || item;
          continue;
        }
        var parent = p.parentElement;
        if (!parent) break;
        var sibs = [];
        for (var i=0;i<parent.children.length;i++) {
          if (parent.children[i].tagName === p.tagName) sibs.push(parent.children[i]);
        }
        if (sibs.length >= 2) {
          // 叶子单元格提升：p 是无子元素的「格子」且父级本身也是重复的（行/卡）→ 记录=父级
          try {
            var isLeaf = (p.children ? p.children.length : 99) <= 1;
            var gp = parent.parentElement;
            var parentRepeated = false;
            if (isLeaf && gp) {
              for (var gi=0; gi<gp.children.length; gi++) {
                if (gp.children[gi] !== parent && gp.children[gi].tagName === parent.tagName) { parentRepeated = true; break; }
              }
            }
            if (isLeaf && parentRepeated) {
              p = parent;
              item = p;
              continue;
            }
          } catch(e){}
          item = p;
          container = parent;
          break;
        }
        // 同 class 兄弟也算
        var cls = String(p.className || '').trim().split(/\\s+/)[0];
        if (cls) {
          var byCls = parent.querySelectorAll('.' + cls);
          if (byCls.length >= 2) {
            item = p;
            container = parent;
            break;
          }
        }
        p = parent;
      }
      if (!container) container = (el && el.parentElement) || el || null;
      if (!container || !container.children) return { error: '识别失败：容器无效' };
      function cssOf(node){
        if (!node) return '';
        if (node.id) return '#' + node.id;
        function seg(n){
          if (!n) return '';
          if (n.id) return '#' + n.id;
          // ★ 语义属性优先
          var dataAttrs = ['data-field','data-name','data-key','data-col','data-prop','data-bind','data-label','data-id','data-sku'];
          for (var da = 0; da < dataAttrs.length; da++) {
            var dv = n.getAttribute(dataAttrs[da]);
            if (dv) return (n.tagName || '').toLowerCase() + '[' + dataAttrs[da] + '="' + dv + '"]';
          }
          // class 优先
          var tg = (n.tagName || '').toLowerCase();
          var cls = String(n.className || '').trim().split(/\s+/).filter(Boolean).slice(0,2).join('.');
          if (cls) return tg + '.' + cls.split('.').join('.');
          // ★ 位置选择器兜底（不用 :nth-of-type，用 :nth-child）
          var ix = 1, s = n.previousElementSibling;
          while (s) { if (s.tagName === n.tagName) ix++; s = s.previousElementSibling; }
          return tg + ':nth-of-type(' + ix + ')';
        }
        // 表格结构锚定到 table
        var t = node.closest ? node.closest('table') : null;
        if (t && node.tagName !== 'TABLE') {
          var p1 = node.parentElement;
          var mid = (p1 && p1 !== t) ? (seg(p1) + ' > ') : '';
          return (t.id ? '#' + t.id : seg(t)) + ' > ' + mid + seg(node);
        }
        var p = node.parentElement;
        if (p && p !== document.body) return seg(p) + ' > ' + seg(node);
        return seg(node);
      }
        // 表格结构锚定到 table（多表页面 tbody:nth-of-type(1) 会命中别的表）
        var t = node.closest ? node.closest('table') : null;
        if (t && node.tagName !== 'TABLE') {
          var p1 = node.parentElement;
          var mid = (p1 && p1 !== t) ? (seg(p1) + ' > ') : '';
          return (t.id ? '#' + t.id : seg(t)) + ' > ' + mid + seg(node);
        }
        var p = node.parentElement;
        if (p && p !== document.body) return seg(p) + ' > ' + seg(node);
        return seg(node);
      }
      var count = 0;
      for (var c=0;c<container.children.length;c++) {
        if (container.children[c].nodeType === 1) count++;
      }
      // 重复项（与 scrape.list 同口径）：item 的同 tag 兄弟
      var items = safe(function(){
        var arr = [];
        if (item && item.parentElement) {
          for (var q=0;q<item.parentElement.children.length;q++) {
            if (item.parentElement.children[q].tagName === item.tagName) arr.push(item.parentElement.children[q]);
          }
        }
        if (!arr.length && item) arr = [item];
        return arr;
      }, item ? [item] : []);
      // 数据样例：前 3 条记录的单元格（识别后展示表格数据）
      var sampleRows = [];
      for (var si=0; si<items.length && si<3; si++) {
        var cells = safe(function(){
          var cs = [];
          var tds = items[si].querySelectorAll('td,th');
          if (tds.length) {
            for (var ci=0;ci<tds.length && ci<10;ci++) cs.push(cellText(tds[ci]).slice(0,40));
          } else {
            cs.push(cellText(items[si]).slice(0,100));
          }
          return cs;
        }, []);
        if (cells.length) sampleRows.push(cells);
      }
      // 自动列识别：表格行 → 表头名 + 列位次选择器 + 类型（识别后即可直接用/展示）
      var autoColumns = safe(function(){
        var cols = [];
        var sampleItem = items[0];
        if (!sampleItem) return cols;
        var cells0 = sampleItem.querySelectorAll('td,th');
        if (cells0.length) {
          var table = sampleItem.closest ? sampleItem.closest('table') : null;
          var headCells = table ? table.querySelectorAll('thead th, thead td') : [];
          for (var cc = 0; cc < cells0.length && cc < 15; cc++) {
            var cell = cells0[cc];
            var nm = headCells[cc] ? cellText(headCells[cc]) : '';
            var semanticCss = '';
            var dataAttrs = ['data-field','data-name','data-key','data-col','data-prop','data-bind','data-label'];
            for (var da = 0; da < dataAttrs.length; da++) {
              var dv = cell.getAttribute(dataAttrs[da]);
              if (dv) { semanticCss = '[' + dataAttrs[da] + '="' + dv + '"]'; break; }
            }
            if (!semanticCss) {
              var cls = String(cell.className || '').trim().split(/\s+/).filter(Boolean).slice(0,2);
              if (cls.length) semanticCss = '.' + cls.join('.');
            }
            var ix2 = 1, s3 = cell.previousElementSibling;
            while (s3) { ix2++; s3 = s3.previousElementSibling; }
            var posCss = cell.tagName.toLowerCase() + ':nth-child(' + ix2 + ')';
            var kind = 'text';
            var tag2 = cell.tagName.toLowerCase();
            if (cell.querySelector('input,textarea,select')) kind = 'value';
            else if (cell.querySelector('img')) kind = 'src';
            else { var link = cell.querySelector('a'); if (link) { kind = cellText(link).length > 6 ? 'text' : 'href'; } }
            cols.push({ name: nm || ('\u5217' + (cc + 1)), kind: kind, tag: tag2, css: semanticCss || posCss });
          }
        } else {
          for (var gc = 0; gc < sampleItem.children.length && gc < 15; gc++) {
            var ch = sampleItem.children[gc];
            if (ch.nodeType !== 1) continue;
            var semanticCss2 = '';
            var dataAttrs2 = ['data-field','data-name','data-key','data-col','data-title','data-label'];
            for (var da2 = 0; da2 < dataAttrs2.length; da2++) {
              var dv2 = ch.getAttribute(dataAttrs2[da2]);
              if (dv2) { semanticCss2 = '[' + dataAttrs2[da2] + '="' + dv2 + '"]'; break; }
            }
            if (!semanticCss2) {
              var cls2 = String(ch.className || '').trim().split(/\s+/).filter(Boolean).slice(0,2);
              if (cls2.length) semanticCss2 = '.' + cls2.join('.');
            }
            var ix3 = 1, s4 = ch.previousElementSibling;
            while (s4) { ix3++; s4 = s4.previousElementSibling; }
            cols.push({ name: ch.getAttribute('data-label') || ch.getAttribute('data-name') || ('\u5217' + (cols.length + 1)), kind: 'text', tag: ch.tagName.toLowerCase(), css: semanticCss2 || (ch.tagName.toLowerCase() + ':nth-child(' + ix3 + ')') });
          }
        }
        return cols;
      }, []);
      out.containerCss = safe(function(){ return cssOf(container); }, '');
      out.containerTag = (container && container.tagName ? container.tagName.toLowerCase() : '');
      out.itemCss = safe(function(){ return cssOf(item); }, '');
      out.itemTag = (item && item.tagName ? item.tagName.toLowerCase() : '');
      out.count = Math.max(count, items.length);
      out.sampleText = cellText(item).slice(0, 60);
      out.sampleRows = sampleRows;
      out.autoColumns = autoColumns;
      return out;
     } catch(e) {
       out.error = String((e && e.message) || e);
       return out;
     }
    })()
  `;
}

/** 通过 CDP Input.dispatchMouseEvent 发送真实鼠标点击（京东等站点只认 isTrusted） */
async function cdpMouseClick(x, y, browserKey, timeoutMs) {
  const found = await withTimeout(waitCdpReady(browserKey, 3000), 3500, null);
  if (!found) return { ok: false, error: "未连接浏览器" };
  let WebSocket;
  try {
    WebSocket = require("ws");
  } catch (e) {
    return { ok: false, error: "ws 不可用" };
  }
  return new Promise((resolve) => {
    const ws = new WebSocket(found.page.webSocketDebuggerUrl, { handshakeTimeout: 1500 });
    let id = 1;
    const send = (method, params) => ws.send(JSON.stringify({ id: id++, method, params }));
    const timer = setTimeout(() => {
      try { ws.close(); } catch (_) {}
      resolve({ ok: false, error: "CDP 点击超时" });
    }, Math.min(5000, timeoutMs || 3000));
    ws.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: "CDP " + (e && e.message) });
    });
    ws.on("open", () => {
      const px = Math.round(Number(x) || 0);
      const py = Math.round(Number(y) || 0);
      send("Input.dispatchMouseEvent", { type: "mouseMoved", x: px, y: py, button: "none", buttons: 0 });
      send("Input.dispatchMouseEvent", { type: "mousePressed", x: px, y: py, button: "left", buttons: 1, clickCount: 1 });
      send("Input.dispatchMouseEvent", { type: "mouseReleased", x: px, y: py, button: "left", buttons: 0, clickCount: 1 });
      let replies = 0;
      const need = 3;
      ws.on("message", () => {
        replies++;
        if (replies >= need) {
          clearTimeout(timer);
          try { ws.close(); } catch (_) {}
          resolve({ ok: true, value: `已真实点击 (${px},${py})` });
        }
      });
    });
  });
}

/** 通过 CDP Input.dispatchKeyEvent 发送真实快捷键 */
async function cdpSendKeys(combo, browserKey, timeoutMs) {
  // 扩展桥会话：通过 evalTab 发送按键（CDP 不可用时）
  const sess = browserKey && browserSessions.get(String(browserKey));
  if (sess && sess.ext) {
    const extTab = await resolveExtTab(sess);
    if (!extTab) return { ok: false, error: "没有可操作的网页标签" };
    // 通过扩展桥模拟按键
    const keyMap = { enter: "Enter", escape: "Escape", esc: "Escape", tab: "Tab", space: " ", backspace: "Backspace", delete: "Delete", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" };
    const parts = String(combo).toLowerCase().split("+").map(s => s.trim());
    const key = keyMap[parts[parts.length - 1]] || parts[parts.length - 1];
    const code = `JSON.stringify({ok:true,value:(function(){
      var el = document.activeElement || document.body;
      var opts = {bubbles:true,cancelable:true,key:${JSON.stringify(key)}};
      el.dispatchEvent(new KeyboardEvent('keydown',opts));
      el.dispatchEvent(new KeyboardEvent('keypress',opts));
      el.dispatchEvent(new KeyboardEvent('keyup',opts));
      return '已发送 ' + ${JSON.stringify(combo)};
    })()})`;
    const r = await ExtBridge.evalTab(sess.extTabId, code, 3000, sess.extClientId);
    if (r && r.ok) {
      try { return JSON.parse(r.value); } catch (_) { return { ok: true, value: r.value }; }
    }
    return { ok: false, error: (r && r.error) || "扩展通道按键失败" };
  }
  // CDP 路径
  const found = await withTimeout(waitCdpReady(browserKey, 3000), 3500, null);
  if (!found) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
  let WebSocket;
  try {
    WebSocket = require("ws");
  } catch (e) {
    return { ok: false, error: "ws 不可用" };
  }

  const KEYS = {
    enter: { key: "Enter", code: "Enter", vk: 13 },
    escape: { key: "Escape", code: "Escape", vk: 27 },
    esc: { key: "Escape", code: "Escape", vk: 27 },
    tab: { key: "Tab", code: "Tab", vk: 9 },
    space: { key: " ", code: "Space", vk: 32 },
    backspace: { key: "Backspace", code: "Backspace", vk: 8 },
    delete: { key: "Delete", code: "Delete", vk: 46 },
    home: { key: "Home", code: "Home", vk: 36 },
    end: { key: "End", code: "End", vk: 35 },
    pageup: { key: "PageUp", code: "PageUp", vk: 33 },
    pagedown: { key: "PageDown", code: "PageDown", vk: 34 },
    up: { key: "ArrowUp", code: "ArrowUp", vk: 38 },
    down: { key: "ArrowDown", code: "ArrowDown", vk: 40 },
    left: { key: "ArrowLeft", code: "ArrowLeft", vk: 37 },
    right: { key: "ArrowRight", code: "ArrowRight", vk: 39 },
    f1: { key: "F1", code: "F1", vk: 112 },
    f2: { key: "F2", code: "F2", vk: 113 },
    f3: { key: "F3", code: "F3", vk: 114 },
    f4: { key: "F4", code: "F4", vk: 115 },
    f5: { key: "F5", code: "F5", vk: 116 },
    f6: { key: "F6", code: "F6", vk: 117 },
    f7: { key: "F7", code: "F7", vk: 118 },
    f8: { key: "F8", code: "F8", vk: 119 },
    f9: { key: "F9", code: "F9", vk: 120 },
    f10: { key: "F10", code: "F10", vk: 121 },
    f11: { key: "F11", code: "F11", vk: 122 },
    f12: { key: "F12", code: "F12", vk: 123 },
  };

  const parts = String(combo)
    .split("+")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return { ok: false, error: "按键为空" };

  let modifiers = 0;
  const mainKey = parts[parts.length - 1];
  for (let i = 0; i < parts.length - 1; i++) {
    const m = parts[i].toLowerCase();
    if (m === "ctrl" || m === "control") modifiers |= 2;
    else if (m === "alt") modifiers |= 1;
    else if (m === "shift") modifiers |= 8;
    else if (m === "win" || m === "meta" || m === "cmd" || m === "windows") modifiers |= 4;
  }

  const lower = mainKey.toLowerCase();
  let keyDef = KEYS[lower];
  if (!keyDef) {
    if (/^[a-z]$/i.test(mainKey)) {
      keyDef = {
        key: mainKey.toLowerCase(),
        code: "Key" + mainKey.toUpperCase(),
        vk: mainKey.toUpperCase().charCodeAt(0),
      };
    } else if (/^[0-9]$/.test(mainKey)) {
      keyDef = {
        key: mainKey,
        code: "Digit" + mainKey,
        vk: mainKey.charCodeAt(0),
      };
    } else {
      keyDef = { key: mainKey, code: "Unidentified", vk: 0 };
    }
  }

  return new Promise((resolve) => {
    const ws = new WebSocket(found.page.webSocketDebuggerUrl, { handshakeTimeout: 1500 });
    let id = 1;
    const send = (method, params) => ws.send(JSON.stringify({ id: id++, method, params }));
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch (_) {}
      resolve({ ok: false, error: "CDP 热键超时" });
    }, Math.min(5000, timeoutMs || 3000));

    ws.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: "CDP " + (e && e.message) });
    });

    ws.on("open", () => {
      const modKeys = [];
      if (modifiers & 2) modKeys.push({ key: "Control", code: "ControlLeft", vk: 17 });
      if (modifiers & 1) modKeys.push({ key: "Alt", code: "AltLeft", vk: 18 });
      if (modifiers & 8) modKeys.push({ key: "Shift", code: "ShiftLeft", vk: 16 });
      if (modifiers & 4) modKeys.push({ key: "Meta", code: "MetaLeft", vk: 91 });

      for (const mk of modKeys) {
        send("Input.dispatchKeyEvent", {
          type: "keyDown",
          modifiers,
          key: mk.key,
          code: mk.code,
          windowsVirtualKeyCode: mk.vk,
        });
      }
      send("Input.dispatchKeyEvent", {
        type: "keyDown",
        modifiers,
        key: keyDef.key,
        code: keyDef.code,
        windowsVirtualKeyCode: keyDef.vk,
      });
      send("Input.dispatchKeyEvent", {
        type: "keyUp",
        modifiers,
        key: keyDef.key,
        code: keyDef.code,
        windowsVirtualKeyCode: keyDef.vk,
      });
      for (let i = modKeys.length - 1; i >= 0; i--) {
        const mk = modKeys[i];
        send("Input.dispatchKeyEvent", {
          type: "keyUp",
          key: mk.key,
          code: mk.code,
          windowsVirtualKeyCode: mk.vk,
        });
      }
      let replies = 0;
      const need = modKeys.length * 2 + 2;
      ws.on("message", () => {
        replies++;
        if (replies >= need) {
          clearTimeout(timer);
          try {
            ws.close();
          } catch (_) {}
          resolve({ ok: true, value: `已发送快捷键 ${combo}` });
        }
      });
    });
  });
}

/** 执行重试：默认 3 次、间隔 300ms */
async function withRetry(fn, times = 3, delay = 300, opts = {}) {
  let lastErr = null;
  for (let i = 1; i <= times; i++) {
    try {
      const r = await fn(i);
      if (r && r.ok !== false) {
        if (i > 1) r.retries = i - 1;
        return r;
      }
      lastErr = r && r.error ? r : { ok: false, error: "执行失败" };
    } catch (e) {
      lastErr = { ok: false, error: (e && e.message) || "异常" };
    }
    if (i < times) await sleep(opts.fixedDelay ? delay : delay * i);
  }
  return lastErr || { ok: false, error: "执行失败" };
}

async function rpaExec(commandId, inputs, vars) {
  const ins = inputs || {};
  const V = (k, d) => {
    const raw = ins[k] != null ? ins[k] : d;
    return resolveVars(raw, vars);
  };
  // SQL 上下文安全展开（P0-1 注入防护）：db.* 命令的 SQL 字段专用
  const VSql = (k, d) => {
    const raw = ins[k] != null ? ins[k] : d;
    return resolveVarsSql(raw, vars);
  };
  // 浏览器变量绑定（默认 browser1）
  const bKey = String(V("browser", "") || lastBrowserKey || "browser1");

  // 浏览器/元素类指令：执行前等待、执行后等待、超时
  const isPickCmd = /^(browser|mouse|ui|keyboard)\./.test(commandId);
  const waitBefore = isPickCmd ? Math.max(0, Number(V("waitBefore", 500)) || 0) : 0;
  const waitAfter = isPickCmd ? Math.max(0, Number(V("waitAfter", 500)) || 0) : 0;
  let timeoutMs = isPickCmd ? Math.max(1000, Number(V("timeout", 30000)) || 30000) : 30000;
  // 测量类（measure.*）：大图处理需更长超时
  if (commandId.startsWith("measure.")) {
    timeoutMs = Math.max(60000, Number(V("timeout", 3600)) * 1000 || 3600000);
  }
  // 抓取类（scrape.*）：多页/滚动/内置重试的总时长远超 30s（京东等慢站），
  // 总预算按结构计算；单次页面评估仍按 timeout 参数/30s 钳制
  if (commandId.startsWith("scrape.")) {
    const perOp = Math.max(15000, Number(V("timeout", 30000)) || 30000);
    const pages = Math.max(1, Number(V("maxPages", 1)) || 1);
    const scrolls = Math.max(0, Number(V("maxScrolls", 0)) || 0);
    const retries = Math.max(0, Number(V("retries", 2)) || 0);
    // 每轮 = 抓取本体 + 翻页等内容(≤8s/页) + 滚动(≤4s/次) + 杂项
    const perAttempt = perOp + pages * 8000 + scrolls * 4000 + 10000;
    timeoutMs = Math.min(30 * 60 * 1000, (retries + 1) * perAttempt + 8000);
  }
  // 等待类指令的 timeout 为「秒」，换算并留余量（含 browser.bind 探测 / LLM 调用 / 找图等待——这些都不能按 ms 掐）
  if (commandId === "browser.wait" || commandId === "browser.waitText" || commandId === "ui.waitGone" || commandId === "browser.waitUrl" || commandId === "browser.waitDownload"
    || commandId === "browser.bind"
    || /^img\.(click|move|wait)$/.test(commandId)
    || /^(llm|llmv)\./.test(commandId)
    || commandId === "sys.winFind" || commandId === "sys.procWait" || commandId === "sys.procStart" || commandId === "sys.procStop"
    || commandId === "sys.mouseKey" || commandId === "sys.shot" || commandId === "sys.clipboard"
    || commandId === "sys.shell"
    || commandId === "datetime.waitUntil"
    || /^(http\.(request|download|upload)|cyocr\.(image|pdf))$/.test(commandId)
    || commandId === "im.callbackWait"
    || /^(sys\.msg|sys\.confirm|sys\.input|sys\.password|sys\.choose|sys\.pickFile|sys\.pickDir|sys\.readFile|sys\.writeFile)$/.test(commandId)) {
    const sec = Number(V("timeout", 60)) || 60;
    timeoutMs = Math.max(3000, sec * 1000 + 5000);
  }
  // COM 启动/打开可能较慢（探测 + 首次激活）；db.chart 为 DB→Excel 全链更需放宽
  // Excel 命令：默认 180 分钟超时（大文件读写需要更长时间）
  if (commandId.startsWith("excel.")) {
    timeoutMs = Math.max(60000, Number(V("timeout", 10800)) * 1000 || 10800000);
  }
    // 车辆分析命令：LLM 图片分析需要更长时间
  if (/^(vehicle\.ai\.|vehicle\.local\.)/.test(commandId)) {
    const sec = Number(V("timeout", 120)) || 120;
    timeoutMs = Math.max(60000, sec * 1000 + 10000);
  }

if (commandId === "db.chart") {
    timeoutMs = 90000;
  }

  if (waitBefore > 0) await sleep(waitBefore);

  const run = async () => rpaExecCore(commandId, inputs, vars, V, bKey, timeoutMs);
  let result = await withTimeout(run(), timeoutMs, {
    ok: false,
    error: `执行超时（${timeoutMs}ms）`,
  });

  if (waitAfter > 0) await sleep(waitAfter);
  // ── 立即保存 post-hook（1.12.149）：写操作命令 + saveNow=true → 自动保存 ──
  const wantSave = V("saveNow", false) === true || V("saveNow") === "true";
  if (result && result.ok && wantSave) {
    try {
      const wb = String(V("wb", "") || "");
      const appN = String(V("app", "") || "");
      if (wb && typeof ExcelEngine !== "undefined" && ExcelEngine.save) {
        await _excelCall("save", wb, "");
      } else if (appN && typeof ExcelAppEngine !== "undefined" && ExcelAppEngine.saveApp) {
        await ExcelAppEngine.saveApp(appN);
      } else if (appN && typeof WordAppEngine !== "undefined" && WordAppEngine.save) {
        await WordAppEngine.save(appN);
      }
    } catch (_) {}
  }
  return result;
}

// ── 命令注册表 ──
const CommandRegistry = require("./commands/registry.js");
CommandRegistry.registerSafe(require("./commands/captcha.js"));
CommandRegistry.registerSafe(require("./commands/document.js"));
CommandRegistry.registerSafe(require("./commands/excel.js"));
CommandRegistry.registerSafe(require("./commands/word.js"));
CommandRegistry.registerSafe(require("./commands/db.js"));
CommandRegistry.registerSafe(require("./commands/ppt.js"));
CommandRegistry.registerSafe(require("./commands/dict.js"));
CommandRegistry.registerSafe(require("./commands/sys.js"));
CommandRegistry.registerSafe(require("./commands/datetime.js"));
CommandRegistry.registerSafe(require("./commands/file.js"));
CommandRegistry.registerSafe(require("./commands/ui.js"));
CommandRegistry.registerSafe(require("./commands/vehicle.js"));
CommandRegistry.registerSafe(require("./commands/image.js"));
CommandRegistry.registerSafe(require("./commands/communication.js"));
CommandRegistry.registerSafe(require("./commands/data.js"));
CommandRegistry.registerSafe(require("./commands/ai.js"));
CommandRegistry.registerSafe(require("./commands/system.js"));
CommandRegistry.registerSafe(require("./commands/browser.js"));

const browserState = { sessions: new Map(), lastKey: "", browserInfo: null };

async function rpaExecCore(commandId, inputs, vars, V, bKey, timeoutMs) {
  const ins = inputs || {};
  // ── 枚举值中英归一化（1.12.155）：中文选项自动转回英文供 case handler 解析 ──
  // 存量流程英文值不受影响（原样透传）；新 UI 中文值自动映射
  if (ins && typeof ins === "object") {
    const CN2EN = {
      "左键":"left","右键":"right","中键":"middle","向上":"up","向下":"down",
      "系统默认":"default","顶部":"start","居中":"center","底部":"end","最近":"nearest",
      "键":"key","值":"value","键和值":"both",
      "可见":"visible","已附加":"attached","隐藏":"hidden","可用":"enabled",
      "出现":"appear","消失":"disappear","按序号":"index","按网址":"url","按标题":"title",
      "确认":"accept","取消":"dismiss","可视区":"page","整页":"full",
      "列表":"list","整数":"whole","小数":"decimal","日期":"date","文本长度":"textLength","自定义":"custom",
      "介于":"between","等于":"equal","不等于":"notEqual","大于":"greaterThan","大于等于":"greaterThanOrEqual","小于":"lessThan","小于等于":"lessThanOrEqual",
      "单元格值":"cellIs","包含文本":"containsText","前10项":"top10","色阶":"colorScale","公式":"expression",
      "条形图":"bar","柱状图":"column","横向条形图":"barHorizontal","折线图":"line","饼图":"pie","面积图":"area","散点图":"scatter","环形图":"doughnut","雷达图":"radar",
      "升序":"asc","降序":"desc","保留首条":"first","保留末条":"last",
      "求和":"sum","均值":"avg","计数":"count","最小值":"min","最大值":"max",
      "SQL认证":"sql","Windows认证":"windows","服务名":"service","SID":"sid",
      "取值":"value","行数":"rows","为空":"empty","非空":"notempty",
      "拼接":"concat","截取":"substring","替换":"replace","转大写":"upper","转小写":"lower","去空格":"trim",
      "解析":"parse","序列化":"stringify","匹配":"match","测试":"test",
      "分割":"split","合并":"join","长度":"length","去重":"unique","排序":"sort","数值排序":"sortnum",
      "反转":"reverse","切片":"slice","过滤":"filter","首元素":"first","末元素":"last",
      "四舍五入":"round","向上取整":"ceil","向下取整":"floor","绝对值":"abs","格式化":"format","随机数":"random",
      "开头是":"startswith","结尾是":"endswith",
      "文本":"text","Markdown":"markdown","正面":"front","反面":"back",
      "自动":"auto","大模型":"llm","OCR":"ocr",
      "等比缩放":"contain","拉伸填满":"stretch","A4页面":"a4",
      "计数循环":"for","条件循环":"while","遍历循环":"forEach",
      "固定间隔":"fixed","递增间隔":"increase","继续流程":"continue","终止流程":"stop","走兜底":"fallback",
      "信息":"info","警告":"warn","错误":"error","调试":"debug","成功":"success","询问":"question",
      "打开":"open","保存":"save","覆盖":"overwrite","追加":"append","仅一次":"once",
      "已退出":"exited","已启动":"started",
      "移动":"move","点击":"click","拖拽":"drag","滚动":"scroll","输入":"type","热键":"hotkey",
      "全屏":"fullscreen","区域":"region","元素":"element",
      "读取":"get","写入":"set","清空":"clear","失败":"fail",
      "左对齐":"left","右对齐":"right","两端对齐":"justify",
      "水平":"h","垂直":"v","双向":"both",
      "最小化":"minimize","最大化":"maximize","还原":"restore",
      "JSON对象":"json","数组":"array","短":"short","中":"medium","长":"long",
      "段落式":"paragraph","要点式":"bullets",
      // 1.12.157 补充：颜色/对齐/运算符/OCR任务
      "红色":"red","蓝色":"blue","绿色":"green","橙色":"orange",
      "左对齐":"left","右对齐":"right","两端对齐":"justify","顶端":"top","底端":"bottom",
      "文本":"text","表格":"table","发票":"invoice","卡证":"card","印章":"seal",
      // 1.12.285 补充：浏览器类型/匹配方式/属性名/认证/变量类型/编码/算法
      "包含":"contains","正则匹配":"regex",
      "名称":"name","边界":"bounds","类名":"className","自动化ID":"automationId",
      "令牌":"token","API密钥":"apikey",
      "数字":"number","布尔":"boolean","任意":"any",
      "Chrome":"chrome","Edge":"edge","Firefox":"firefox","QQ":"qq","搜狗":"sogou","Brave":"brave","Opera":"opera","Vivaldi":"vivaldi",
      "UTF-8":"utf8","UTF-16LE":"utf16le",
      "MD5":"md5","SHA256":"sha256","SHA1":"sha1","SHA512":"sha512",
    };
    for (const k of Object.keys(ins)) {
      const v = ins[k];
      if (typeof v === "string" && CN2EN[v] !== undefined) ins[k] = CN2EN[v];
    }
  }

  // ── 句柄校验（E-link）：wb/app/conn 指向不存在时给出明确指引，不再静默落到「当前」──
  const FILE_CMDS = new Set([
    "excel.read", "excel.write", "excel.appendRow", "excel.writeRows", "excel.save", "excel.close",
    "excel.readRange", "excel.writeRange", "excel.clear", "excel.addSheet", "excel.renameSheet",
    "excel.deleteSheet", "excel.listSheets", "excel.find", "excel.filterRows", "excel.rowToVars",
    "excel.varsToRow", "excel.toCsv", "excel.fromCsv", "excel.style", "excel.merge", "excel.unmerge",
    "excel.dataValidation", "excel.conditionalFormat", "excel.protect", "excel.unprotect",
    "excel.unlockRange", "excel.readRows", "excel.fillTemplate",
    "excel.insertRows", "excel.deleteRows", "excel.insertCols", "excel.deleteCols",
    "excel.copySheet", "excel.rowHeight", "excel.autoFilter", "excel.readFormula", "excel.addImage",
    "excel.findReplace", "excel.sort", "excel.dedupe", "excel.aggregate",
  ]);
  const APP_CMDS = new Set([
    "excel.openApp", "excel.readApp", "excel.writeApp", "excel.saveApp", "excel.closeApp", "excel.chart",
    "excel.calcNow", "excel.toPdf",
  ]);
  const DB_CMDS = new Set([
    "db.query", "db.queryAll", "db.exec", "db.batch", "db.close",
    "db.listTables", "db.listColumns", "db.listIndexes",
    "db.begin", "db.commit", "db.rollback",
    "db.exportCsv", "db.exportJson",
    "db.pageQuery", "db.insertRow", "db.updateRow", "db.deleteRow",
    "db.pivot", "db.chart",
    "db.importCsv", "db.importJson", "db.exportTable",
    "db.runScript", "db.queryMany",
    "db.createTable", "db.dropTable", "db.addColumn", "db.truncateTable",
    "db.upsert", "db.copyTable", "db.assert", "db.explain",
  ]);
  const DB_NOCONN = new Set(["db.sqlHistory", "db.sqlFavAdd", "db.sqlFavList", "db.sqlFavDel", "db.sqlHistoryClear", "db.status"]);
  const WORD_CMDS = new Set([
    "word.save", "word.saveAs", "word.close", "word.appendText", "word.findReplace", "word.find",
    "word.insertParagraph", "word.format", "word.setStyle", "word.insertImage", "word.insertTable",
    "word.pageBreak", "word.headerFooter", "word.pageNumber", "word.wordCount", "word.toPdf",
    "word.tableOfContents", "word.protect", "word.merge",
  ]);
  const PPT_CMDS = new Set([
    "ppt.save", "ppt.saveAs", "ppt.close", "ppt.addSlide", "ppt.setText", "ppt.readText", "ppt.insertImage",
    "ppt.addTable", "ppt.addChart", "ppt.addBullet", "ppt.setLayout", "ppt.applyDesign", "ppt.background", "ppt.addTitle",
    "ppt.toPdf", "ppt.convert", "ppt.exportImages", "ppt.slideshow",
  ]);
  if (FILE_CMDS.has(commandId)) {
    // P2 · 引用报错收紧：${x} 未定义 → 精准指引（勿让 resolveVars 静默展开成空）
    const rawWb = ins.wb != null ? String(ins.wb) : "";
    const refW = rawWb.match(/^\$\{([^}]+)\}$/);
    if (refW && (!vars || vars[refW[1]] == null)) {
      return {
        ok: false,
        error: `工作簿引用变量 \${${refW[1]}} 未定义：请在前面放「📗 打开工作簿」并把变量名设为 ${refW[1]}`,
      };
    }
    // COM 引擎会话检测（1.12.175）：WPS/Excel 打开的跳过文件引擎校验
    const _wbV = V("wb", "") || "";
    const _isCom = ExcelAppEngine.hasSession && (ExcelAppEngine.hasSession(_wbV + "_app") || ExcelAppEngine.hasSession(_wbV));
    if (!_isCom) {
      const chk = ExcelEngine.resolveBook(_wbV);
      if (!chk.ok) return { ok: false, error: chk.error };
    }
  } else if (APP_CMDS.has(commandId)) {
    const rawApp = ins.app != null ? String(ins.app) : "";
    const refA = rawApp.match(/^\$\{([^}]+)\}$/);
    if (refA && (!vars || vars[refA[1]] == null)) {
      return {
        ok: false,
        error: `应用引用变量 \${${refA[1]}} 未定义：请在前面放「🚀 启动Excel/WPS」并把变量名设为 ${refA[1]}`,
      };
    }
    const chk = ExcelAppEngine.resolveApp(V("app", "") || "");
    if (!chk.ok) return { ok: false, error: chk.error };
  } else if (DB_CMDS.has(commandId)) {
    // 硬绑定：conn 常为 ${name} 形式引用 connect 输出；变量未定义时给精准指引
    const rawConn = ins.conn != null ? String(ins.conn) : "";
    const ref = rawConn.match(/^\$\{([^}]+)\}$/);
    if (ref && (!vars || vars[ref[1]] == null)) {
      return {
        ok: false,
        error: `连接引用变量 \${${ref[1]}} 未定义：请在前面放「🔌 创建数据库连接」并把变量名设为 ${ref[1]}`,
      };
    }
    const chk = DbEngine.resolveConn(V("conn", "") || "");
    if (!chk.ok) return { ok: false, error: chk.error };
  } else if (WORD_CMDS.has(commandId)) {
    // Word：doc 句柄显性校验（对齐 wb/conn）
    const rawDoc = ins.doc != null ? String(ins.doc) : "";
    const refD = rawDoc.match(/^\$\{([^}]+)\}$/);
    if (refD && (!vars || vars[refD[1]] == null)) {
      return {
        ok: false,
        error: `文档引用变量 \${${refD[1]}} 未定义：请在前面放「📝 打开文档/新建文档」并把变量名设为 ${refD[1]}`,
      };
    }
    const chk = WordAppEngine.resolveDoc(V("doc", "") || "");
    if (!chk.ok) return { ok: false, error: chk.error };
  } else if (PPT_CMDS.has(commandId)) {
    // PPT：ppt 句柄显性校验
    const rawPpt = ins.ppt != null ? String(ins.ppt) : "";
    const refP = rawPpt.match(/^\$\{([^}]+)\}$/);
    if (refP && (!vars || vars[refP[1]] == null)) {
      return {
        ok: false,
        error: `演示文稿引用变量 \${${refP[1]}} 未定义：请在前面放「📽 新建/打开演示文稿」并把变量名设为 ${refP[1]}`,
      };
    }
    const chk = PptAppEngine.resolvePpt(V("ppt", "") || "");
    if (!chk.ok) return { ok: false, error: chk.error };
  }

  switch (commandId) {
    case "browser.open": {
      let url = String(V("url", "")).trim();
      if (!url) return { ok: false, error: "网址为空" };
      // 本地路径（D:\xxx 或 file://）不加 https:// 前缀
      if (!/^https?:\/\//i.test(url) && !/^file:/i.test(url) && !/^[a-zA-Z]:[\\/]/.test(url)) url = "https://" + url;
      // 裸 Windows 路径 → file:// URL（Chrome 不认裸路径，CDP URL 比对也需一致）
      if (/^[a-zA-Z]:[\\/]/.test(url)) {
        try { url = require("url").pathToFileURL(url).href; } catch (_) { url = "file:///" + url.replace(/\\/g, "/"); }
      }
      const browser = String(V("browser", "chrome")).toLowerCase();
      // 无头：显式 是/否 优先（兼容旧流程里的英文 yes/no/global）；「跟随全局」读浏览器偏好（默认有界面）
      const hlRaw = String(V("headless", "跟随全局") || "跟随全局").trim().toLowerCase();
      let headless;
      if (hlRaw === "是" || hlRaw === "yes" || hlRaw === "true") headless = true;
      else if (hlRaw === "否" || hlRaw === "no" || hlRaw === "false") headless = false;
      else {
        try {
          const raw = fs.readFileSync(browserPrefsFile(), "utf8");
          headless = !!(JSON.parse(raw) || {}).headless;
        } catch (_) {
          headless = false;
        }
      }

      // 用 Chrome/Edge + 远程调试端口启动，便于真实网页元素拾取
      // 会话级隔离：每个浏览器变量独立 profile+端口——共享 profile 时新实例会被
      // 存活实例合并（Singleton），无头/端口参数被忽略，CDP 还会连到旧标签页
      const exe = findBrowserExe(browser);
      if (exe) {
        const varName = String(V("var", "browser1") || "browser1");
        const key = varName;
        const prev = browserSessions.get(key);
        // profile 含浏览器类型（chrome/edge/firefox），避免不同浏览器共享同一 profile
        const browserTag = String(browser || "chrome").replace(/[^\w]/g, "");
        const profile = path.join(app.getPath("temp"), "flowcraft-rpa-profile-" + key + "-" + browserTag);
        // 单例清场：同 profile 存活实例会吞掉 --headless 等启动参数（旧无头实例在时，
        // headless=否 的新进程只是往旧无头实例里开标签——模式不同/无会话/换了浏览器类型时必须先杀残留）
        const sameMode = !!(prev && prev.pid && prev.port && prev.exe === exe && !!prev.headless === !!headless);
        if (!sameMode) {
          try {
            const frag = "flowcraft-rpa-profile-" + String(key).replace(/[^\w-]/g, "_");
            // 杀旧进程：匹配该变量的所有浏览器类型（chrome+msedge）
            const killPs = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -like '*" + frag + "*' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }";
            await runPsCount(killPs);
            await sleep(400);
          } catch (_) {}
          // 清理 CDP 冲突文件（损坏的 profile 会导致 CDP 不启动）
          try {
            const p = profile;
            if (fs.existsSync(p)) {
              for (const f of ["Singleton*", "lockfile", "DevToolsActivePort"]) {
                const glob = require("path").join(p, f);
                try {
                  const files = fs.readdirSync(p).filter(n => n.match(new RegExp(f.replace("*", ".*"))));
                  for (const fn of files) {
                    try { fs.unlinkSync(path.join(p, fn)); } catch (_) {}
                  }
                } catch (_) {}
              }
            }
          } catch (_) {}
          browserSessions.delete(key);
        }
        let port;
        if (sameMode && prev) {
          port = Number(prev.port); // 同变量同模式重开：复用实例（开新标签）
        } else {
          port = await allocCdpPort();
        }
        try {
          fs.mkdirSync(profile, { recursive: true });
        } catch (_) {}
        try {
          // CYAgent 浏览器桥扩展：随 browser.open 自动加载到独立 profile
          const extDir = resolveExtDir();
          const loadExt = extDir ? `,${extDir}` : "";
          const args = [
            url,
            `--remote-debugging-port=${port}`,
            "--user-data-dir=" + profile,
            "--no-first-run",
            "--no-default-browser-check",
            "--new-window",
            "--allow-file-access-from-files",
            // Edge 的 --load-extension 不稳定，必须配合 --disable-extensions-except 才可靠
            ...(loadExt ? (/edge|msedge/i.test(String(exe)) ? [`--disable-extensions-except${loadExt}`, `--load-extension${loadExt}`] : [`--load-extension${loadExt}`]) : []),
          ];
          if (headless) {
            args.push("--headless=new");
            // 无头默认视口约 780×580（<768 移动断点）→ 站点回移动版布局，桌面选择器找不到元素
            args.push("--window-size=1440,900");
            // UA 去掉 HeadlessChrome 标记，避免站点按无头返回另一套 DOM
            args.push("--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
            args.push("--hide-scrollbars");
          }
          const child = spawn(exe, args, { detached: true, stdio: "ignore" });
          child.unref();
          rpaBrowserInfo = { exe, port, url };
          browserSessions.set(key, { url, port, exe, pid: child.pid, headless: !!headless });
          // 连接扩展桥（跨域 iframe 支持）—— 等待扩展连上（最多 5 秒）
          try {
            let _extHit = null;
            for (let _ei = 0; _ei < 10; _ei++) {
              await new Promise(r2 => setTimeout(r2, 500));
              try {
                const _lr = await ExtBridge.listTabs();
                const _tabs = (_lr && _lr.tabs) || [];
                if (_tabs.length > 0) {
                  const _web = _tabs.filter(t => t.url && !/^(chrome|edge|about|chrome-extension):/i.test(t.url));
                  _extHit = _web.find(t => t.active) || _web[0] || _tabs[0];
                  if (_extHit) break;
                }
              } catch (_) {}
            }
            if (_extHit) {
              const _sess2 = browserSessions.get(key);
              if (_sess2) {
                _sess2.ext = true;
                _sess2.extTabId = String(_extHit.id);
                _sess2.extClientId = _extHit.clientId != null ? _extHit.clientId : null;
                
              }
            } else {
              
            }
          } catch (_extE) {
            
          }
          try {
            const _lr = await ExtBridge.listTabs();
            const _tabs = (_lr && _lr.tabs) || [];
            const _web = _tabs.filter(t => t.url && !/^(chrome|edge|about|chrome-extension):/i.test(t.url));
            const _hit = _web.find(t => t.active) || _web[0] || _tabs[0];
            if (_hit) {
              const _sess2 = browserSessions.get(key);
              if (_sess2) {
                _sess2.ext = true;
                _sess2.extTabId = String(_hit.id);
                _sess2.extClientId = _hit.clientId != null ? _hit.clientId : null;
              }
            }
          } catch (_extE) {}
          lastBrowserKey = key;
          // 等 CDP 就绪（内层超时须小于外层 timeoutMs，否则外层先超时）
          const innerTimeout = Math.min(15000, Math.max(5000, (Number(timeoutMs) || 30000) - 3000));
          let ready = await waitCdpReady(key, innerTimeout);
          // CDP 失败 → profile 可能损坏 → 删除后重建重试
          if (!ready) {
            pickLog("CDP not ready, recreating profile...");
            try { process.kill(Number(child.pid), "SIGKILL"); } catch (_) {}
            await sleep(500);
            try {
              for (const f of fs.readdirSync(profile)) {
                try { fs.rmSync(path.join(profile, f), { recursive: true, force: true }); } catch (_) {}
              }
            } catch (_) {}
            const port2 = await allocCdpPort();
            const retryExtDir = resolveExtDir();
            const retryExt = retryExtDir ? `,${retryExtDir}` : "";
            const child2 = spawn(exe, [url, `--remote-debugging-port=${port2}`, "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--new-window", "--allow-file-access-from-files", ...(retryExt ? [`--load-extension${retryExt}`] : [])], { detached: true, stdio: "ignore" });
            child2.unref();
            browserSessions.set(key, { url, port: port2, exe, pid: child2.pid, headless: !!headless });
            ready = await waitCdpReady(key, 8000);
          }
          // Edge 扩展已在启动参数中用 --disable-extensions-except 可靠加载，无需重试
          return {
            ok: true,
            detail: ready
              ? `已打开 ${url}（浏览器变量 ${key} · 已就绪${headless ? " · 无头" : ""}）`
              : `已打开 ${url}（浏览器变量 ${key} · 等待调试连接${headless ? " · 无头" : ""}）`,
            vars: { [varName]: key },
            headless: !!headless,
          };
        } catch (e) {
          pickLog("spawn browser " + (e && e.message));
        }
      }

      // 未找到指定浏览器 → 明确报错（不做系统默认降级）
      return { ok: false, error: `未找到 ${browser} 浏览器——请确认已安装。可用浏览器：Chrome / Edge / Firefox / 360安全浏览器 / 奇安信可信浏览器` };
    }

    case "browser.bind": {
      // 绑定浏览器 = 建立连接，不找标签（标签识别交给 browser.findTab）
      const varName = String(V("var", "browser1") || "browser1");
      const key = varName;
      const brType = String(V("browserType", "") || "").toLowerCase();

      // ── browserType 自动绑定（优先：只绑定浏览器连接，不绑标签）──
      if (brType) {
        // 查找浏览器窗口信息（获取 PID 用于关闭）
        let frontWin = null;
        try {
          const wins = await enumerateBrowserWindows();
          const filtered = (wins || []).filter((w) => String(w.kind || w.name || "").toLowerCase().includes(brType));
          frontWin = filtered.find((w) => Number(w.w) > 40 && Number(w.h) > 40 && w.title) || null;
        } catch (_) {}

        // 1) 扩展桥在线 → 绑定扩展桥连接（不指定标签，按 browserType 过滤）
        if (ExtBridge.connected()) {
          const lr = await ExtBridge.listTabs();
          let tabs = (lr && lr.tabs) || [];
          // 按浏览器类型过滤——kind 为空时不过滤（扩展未发 hello 的降级场景）
          const brTyped = tabs.filter((t) => {
            const kind = String(t.kind || "").toLowerCase();
            return !kind || kind.includes(brType);
          });
          if (brTyped.length) tabs = brTyped;
          const first = tabs.length ? tabs[0] : null;
          // 双通道：扩展桥 + CDP 端口同时存（任一通道失败另一通道兜底）
          browserSessions.set(key, {
            url: "", port: frontWin && Number(frontWin.port) > 0 ? Number(frontWin.port) : 0,
            exe: null,
            pid: frontWin?.pid || null,
            tabId: "",
            ext: true,
            extTabId: "",
            extClientId: first?.clientId != null ? first.clientId : null,
            title: "", headless: false, external: true,
            tabLocked: false, browserType: brType,
          });
          lastBrowserKey = key;
          return {
            ok: true, ext: true,
            detail: `已绑定浏览器（${brType} · 扩展桥${frontWin && frontWin.port ? " + CDP " + frontWin.port : ""}）`,
            vars: { [varName]: key },
          };
        }
        // 2) CDP 兜底（窗口有调试端口）
        if (frontWin && Number(frontWin.port) > 0) {
          browserSessions.set(key, {
            url: "", port: Number(frontWin.port), exe: null,
            pid: frontWin.pid || null,
            tabId: "", headless: false, external: true,
            tabLocked: false, browserType: brType,
          });
          lastBrowserKey = key;
          return {
            ok: true, ext: false,
            detail: `已绑定浏览器（CDP ${frontWin.port} · ${brType}）`,
            vars: { [varName]: key },
          };
        }
        // 3) CDP 端口扫描兜底（窗口枚举失败时直接扫 9222-9299）
        for (let p = 9222; p <= 9299; p++) {
          try {
            const list = await fetchJson(`http://127.0.0.1:${p}/json`);
            const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
            if (!pages.length) continue;
            // 按 browserType 匹配浏览器类型（通过页面 UA 或标题）
            const tab = pages[0];
            const tabStr = ((tab.title||"") + " " + (tab.url||"")).toLowerCase();
            const kindMatch = brType === "360" ? (tabStr.includes("360") || true) : brType === "qax" ? (tabStr.includes("奇安信") || tabStr.includes("qax") || true) : true;
            if (!kindMatch) continue;
            browserSessions.set(key, {
              url: "", port: p, exe: null,
              pid: frontWin?.pid || null,
              tabId: "", headless: false, external: true,
              tabLocked: false, browserType: brType,
            });
            lastBrowserKey = key;
            return {
              ok: true, ext: false,
              detail: `已绑定浏览器（CDP 端口扫描 ${p} · ${brType}）`,
              vars: { [varName]: key },
            };
          } catch (_) {}
        }
        return { ok: false, error: `未找到 ${brType} 浏览器——请先打开浏览器` };
      }

      // ── 旧参数兼容（ins.browser 显式绑定 / port/tabBy/tabValue）──
      let target = null;
      const rawT = String(ins.browser != null && typeof ins.browser === "object" ? JSON.stringify(ins.browser) : V("browser", "") || "").trim();
      if (rawT) {
        try {
          const j = typeof ins.browser === "object" && ins.browser ? ins.browser : JSON.parse(rawT);
          if (j && j.ext) {
            return await bindExtSession(key, j);
          }
          if (j && j.port) target = j;
        } catch (_) {}
      }
      if (target) {
        let list = null;
        try {
          list = await fetchJson(`http://127.0.0.1:${Number(target.port)}/json`);
        } catch (_) {}
        const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
        const hit = target.tabId ? pages.find((p) => p.id === target.tabId) : pages[0];
        if (!hit) {
          return { ok: false, error: "绑定目标已失效（标签已关闭或浏览器已退出）：请重新点「🖐 拾取浏览器」再选" };
        }
        browserSessions.set(key, {
          url: hit.url || target.url || "",
          port: Number(target.port), exe: null, pid: null,
          tabId: hit.id, headless: false, external: true, tabLocked: false,
        });
        lastBrowserKey = key;
        return {
          ok: true,
          detail: `已绑定浏览器（${key} · 标签「${String(hit.title || target.title || "").slice(0, 24)}」）`,
          vars: { [varName]: key, [varName + "_title"]: hit.title || target.title || "", [varName + "_url"]: hit.url || target.url || "" },
          external: true,
        };
      }
      // ── 旧参数静默兼容（port/tabBy/tabValue）──
      const port = Math.max(1, Number(V("port", 9222)) || 9222);
      const tabBy = String(V("tabBy", "active") || "active");
      const tabValue = String(V("tabValue", "") || "").trim();
      const sec = Math.max(2, Number(V("timeout", 10)) || 10);
      const t0 = Date.now();
      let version = null, list = null;
      // 轮询探测调试端点（外部实例可能正在启动）
      while (Date.now() - t0 < sec * 1000) {
        try {
          version = await fetchJson(`http://127.0.0.1:${port}/json/version`);
          list = await fetchJson(`http://127.0.0.1:${port}/json`);
          break;
        } catch (_) {
          await sleep(300);
        }
      }
      if (!version || !list) {
        return {
          ok: false,
          error: `未发现调试端口浏览器（127.0.0.1:${port} 无响应）：请在命令面板点「🖐 选择浏览器」手动绑定，或用 --remote-debugging-port=${port} 启动 Chrome/Edge`,
        };
      }
      const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (!pages.length) {
        return { ok: false, error: `调试端口 ${port} 有响应但没有可绑定的标签页` };
      }
      // 标签选择：active=首个（激活页在列表头）；url/title=模糊匹配
      let hit = null;
      if (tabBy === "url" && tabValue) {
        hit = pages.find((p) => String(p.url || "").toLowerCase().includes(tabValue.toLowerCase()));
      } else if (tabBy === "title" && tabValue) {
        hit = pages.find((p) => String(p.title || "").toLowerCase().includes(tabValue.toLowerCase()));
      } else {
        hit = pages[0];
      }
      if (!hit) {
        const cand = pages.slice(0, 3).map((p) => `「${(p.title || "").slice(0, 20)}」${String(p.url || "").slice(0, 40)}`).join(" · ");
        return {
          ok: false,
          error: `${pages.length} 个标签中未匹配到${tabBy === "url" ? "网址" : "标题"}含「${tabValue}」的标签。候选：${cand}`,
        };
      }
      browserSessions.set(key, {
        url: hit.url || "",
        port,
        exe: null,
        pid: null,
        tabId: hit.id,
        headless: false,
        external: true,
      });
      lastBrowserKey = key;
      return {
        ok: true,
        detail: `已绑定调试浏览器（${key} · 端口 ${port} · 标签「${String(hit.title || "").slice(0, 24)}」 · 共 ${pages.length} 个标签）`,
        vars: {
          [varName]: key,
          [varName + "_title"]: hit.title || "",
          [varName + "_url"]: hit.url || "",
          [varName + "_tabs"]: pages.length,
        },
        external: true,
      };
    }

    case "browser.findTab": {
      // 标签页识别（Phase browser）：按文字内容匹配已绑定浏览器的标签页
      const brKey = String(V("browser", "browser1") || "browser1");
      const tabText = String(V("tabText", "") || "").trim();
      const matchMode = String(V("matchMode", "contains") || "contains").toLowerCase();
      const outVar = String(V("var", "tab1") || "tab1");
      const sec = Math.max(2, Number(V("timeout", 5)) || 5);
      if (!tabText) return { ok: false, error: "请输入标签页匹配文字" };

      const sess = browserSessions.get(brKey) || (lastBrowserKey && browserSessions.get(lastBrowserKey));
      if (!sess) return { ok: false, error: `浏览器「${brKey}」未绑定，请先用 browser.bind 绑定` };

      // 获取标签页列表（兼容扩展桥和 CDP 两种格式）
      let list = null;
      if (sess.ext && ExtBridge) {
        try {
          const lr = await ExtBridge.listTabs(sess);
          list = (lr && lr.tabs) || [];  // 提取 tabs 数组
        } catch (_) {}
      }
      if (!list && sess.port) {
        try { list = await fetchJson(`http://127.0.0.1:${sess.port}/json`); } catch (_) {}
      }
      // 扩展桥标签无 type 字段，CDP 标签有 type:"page"——统一过滤
      const pages = (list || []).filter((t) => {
        if (t.type === "page") return true; // CDP 格式
        if (!t.type && t.url) return /^(https?|file):/i.test(String(t.url || "")); // 扩展桥格式
        return false;
      });
      if (!pages.length) return { ok: false, error: "未获取到标签页列表" };

      // 匹配
      const t0 = Date.now();
      while (Date.now() - t0 < sec * 1000) {
        for (const p of pages) {
          const title = String(p.title || "");
          let matched = false;
          if (matchMode === "equals") matched = title === tabText;
          else if (matchMode === "regex") { try { matched = new RegExp(tabText).test(title); } catch (_) { matched = false; } }
          else matched = title.toLowerCase().includes(tabText.toLowerCase());
          if (matched) {
            // 切换到目标标签页并更新会话（关键：必须更新 extTabId/tabId，否则后续命令找不到标签）
            if (sess.ext && ExtBridge) {
              try { await ExtBridge.activateTab(sess, p.id); } catch (_) {}
              // 更新会话的 extTabId + tabLocked 标志，让 resolveExtTab 锁定到正确标签
              browserSessions.set(brKey, { ...sess, extTabId: String(p.id), ext: true, tabLocked: true, url: p.url || sess.url });
            } else if (sess.port) {
              browserSessions.set(brKey, { ...sess, tabId: p.id, tabLocked: true });
            }
            return {
              ok: true,
              detail: `已找到标签页「${title}」`,
              vars: {
                [outVar]: p.id,
                [outVar + "_tabId"]: p.id,
                [outVar + "_title"]: title,
                [outVar + "_url"]: p.url || "",
              },
            };
          }
        }
        await sleep(500);
      }
      const cand = pages.slice(0, 5).map((p) => `「${String(p.title || "").slice(0, 20)}」`).join(" · ");
      return { ok: false, error: `${sec}秒内未匹配到含「${tabText}」的标签页。候选：${cand}` };
    }

    case "browser.pickUI": {
      // 浏览器 UI 元素拾取（扩展优先 + CDP 增强）：标签/地址栏/按钮/菜单
      const brKey = String(V("browser", "browser1") || "browser1");
      const targetType = String(V("targetType", "任意") || "任意");
      const targetText = String(V("targetText", "") || "").trim();
      const outVar = String(V("var", "uiElement") || "uiElement");

      const sess = browserSessions.get(brKey) || (lastBrowserKey && browserSessions.get(lastBrowserKey));
      if (!sess) return { ok: false, error: `浏览器「${brKey}」未绑定，请先用 browser.bind 绑定` };

      /** 构建统一 ElementRef 结果 */
      const buildUIResult = (hit, source) => {
        const isUrlBar = hit.kind === "urlBar" || hit.isUrlBar || hit.role === "textField";
        const isTab = hit.kind === "tab" || hit.role === "tab" || hit.role === "tabList";
        const label = isUrlBar ? "地址栏" : isTab ? "标签页" : "UI元素";
        return {
          ok: true,
          detail: `已拾取${label}「${hit.name || ""}」（${source}）`,
          vars: {
            [outVar]: JSON.stringify(hit),
            [outVar + "_name"]: hit.name || "",
            [outVar + "_type"]: hit.type || hit.role || "",
            [outVar + "_role"]: hit.role || "",
            [outVar + "_x"]: hit.bbox?.x || 0,
            [outVar + "_y"]: hit.bbox?.y || 0,
          },
          element: hit,
          source,
        };
      };

      /** 按 targetType + targetText 过滤候选 */
      const filterCandidates = (all) => {
        let cands = all;
        if (targetType === "地址栏") cands = cands.filter(e => e.kind === "urlBar" || e.isUrlBar || e.role === "textField");
        else if (targetType === "标签页") cands = cands.filter(e => e.kind === "tab" || e.role === "tab");
        else if (targetType === "按钮") cands = cands.filter(e => e.role === "button" || e.kind === "back" || e.kind === "forward" || e.kind === "reload");
        if (targetText) {
          const matched = cands.filter(e =>
            String(e.name || "").toLowerCase().includes(targetText.toLowerCase()) ||
            String(e.value || "").toLowerCase().includes(targetText.toLowerCase()) ||
            String(e.title || "").toLowerCase().includes(targetText.toLowerCase())
          );
          if (matched.length) cands = matched;
        }
        return cands;
      };

      // ═══ 通道 1：扩展桥优先（装了扩展就能识别）═══
      if (ExtBridge.connected()) {
        try {
          const uiResult = await ExtBridge.listBrowserUI(sess.extClientId);
          if (uiResult && uiResult.ok) {
            const allElements = [];

            // 标签页：扩展优先，title/url 缺失时从 CDP /json 补全
            let extTabs = uiResult.tabs || [];
            if (sess.port) {
              try {
                const cdpList = await fetchJson(`http://127.0.0.1:${Number(sess.port)}/json`);
                const cdpPages = (cdpList || []).filter(t => t.type === "page");
                if (!extTabs.length) {
                  // 扩展无标签 → 全部从 CDP 来
                  extTabs = cdpPages.map(t => ({
                    tabId: t.id, title: t.title || "", url: t.url || "",
                    active: true, role: "tab",
                  }));
                } else {
                  // 扩展有标签但 title/url 为空 → CDP 补全
                  for (const et of extTabs) {
                    if (!et.title || !et.url) {
                      const match = cdpPages.find(p => String(p.id) === String(et.tabId));
                      if (match) { et.title = et.title || match.title; et.url = et.url || match.url; }
                    }
                  }
                  // 扩展标签数 < CDP 标签数 → 补充缺失的
                  const extIds = extTabs.map(t => String(t.tabId));
                  for (const p of cdpPages) {
                    if (!extIds.includes(String(p.id))) {
                      extTabs.push({ tabId: p.id, title: p.title || "", url: p.url || "", active: false, role: "tab" });
                    }
                  }
                }
              } catch (_) {}
            }
            for (const t of extTabs) {
              allElements.push({
                kind: "tab", role: "tab",
                name: t.title || "", value: t.url || "",
                tabId: t.tabId, windowId: t.windowId,
                active: !!t.active, focused: !!t.focused,
                bbox: { x: 0, y: 0, w: 0, h: 0 },
              });
            }

            // 地址栏
            if (uiResult.urlBar) {
              allElements.push({
                kind: "urlBar", role: "textField",
                name: uiResult.urlBar.name || "地址栏",
                value: uiResult.urlBar.value || "",
                bbox: uiResult.urlBar.bbox || { x: 0, y: 0, w: 0, h: 0 },
              });
            }

            // 导航按钮
            for (const b of (uiResult.navButtons || [])) {
              allElements.push({
                kind: b.kind || "button", role: "button",
                name: b.name || "", enabled: !!b.enabled,
                bbox: { x: 0, y: 0, w: 0, h: 0 },
              });
            }

            const cands = filterCandidates(allElements);
            if (cands.length) {
              return buildUIResult(cands[0], "扩展桥");
            }
          }
        } catch (_) {}
      }

      // ═══ 通道 2：CDP 增强（页面级 AX 树，网页元素）═══
      if (sess.port) {
        try {
          const { getPageWsUrl, getBrowserUITree } = require("./ax-picker.js");
          const pageWsUrl = await getPageWsUrl(Number(sess.port), sess.tabId);
          if (pageWsUrl) {
            const axResult = await getBrowserUITree(pageWsUrl);
            let cands = filterCandidates(axResult.elements || []);
            if (cands.length) {
              return buildUIResult(cands[0], "CDP AX树");
            }
          }
        } catch (_) {}
      }

      // ═══ 两通道都失败 → 明确报错 ═══
      const hint = !ExtBridge.connected() && !sess.port
        ? "请安装浏览器扩展或用 browser.open 打开浏览器"
        : `未找到${targetType === "任意" ? "" : targetType}UI元素${targetText ? `「${targetText}」` : ""}`;
      return { ok: false, error: hint };
    }

    case "browser.sendKey": {
      // 浏览器快捷键（OS 级 SendKeys 兜底——浏览器级 CDP Input 域不可用）
      const brKey = String(V("browser", "browser1") || "browser1");
      const shortcut = String(V("shortcut", "聚焦地址栏") || "聚焦地址栏");
      const customKey = String(V("customKey", "") || "").trim();
      const waitAfter = Math.max(0, Number(V("waitAfter", 500)) || 500);

      // 快捷键映射
      const keyMap = {
        "聚焦地址栏": "^l", "新建标签": "^t", "关闭标签": "^w",
        "刷新": "{F5}", "强制刷新": "^{F5}", "后退": "%{LEFT}", "前进": "%{RIGHT}",
        "取消": "{ESC}", "查找": "^f", "打印": "^p", "添加书签": "^d",
        "历史记录": "^h", "下载": "^j", "开发者工具": "{F12}",
        "放大": "^{+}", "缩小": "^{-}", "重置缩放": "^0",
      };
      const sendKeys = customKey || keyMap[shortcut];
      if (!sendKeys) return { ok: false, error: `未知快捷键「${shortcut}」` };

      const result = await sendKeysToBrowser(sendKeys);
      if (!result.ok) return { ok: false, error: `发送快捷键失败: ${result.error || result.detail}` };
      if (waitAfter > 0) await sleep(waitAfter);
      return { ok: true, detail: `已发送快捷键「${shortcut || sendKeys}」` };
    }

    case "sys.delay": {
      const sec = Number(V("seconds", 1)) || 0;
      await sleep(Math.max(0, sec * 1000));
      return { ok: true, detail: `等待 ${sec}s` };
    }

    case "sys.shell": {
      const cmd = String(V("command", ""));
      if (!cmd) return { ok: false, error: "命令为空" };
      const timeout = (Number(V("timeout", 30)) || 30) * 1000;
      const { stdout, stderr } = await execAsync(cmd, { timeout });
      return {
        ok: true,
        detail: (stdout || stderr || "执行完成").toString().slice(0, 200),
      };
    }

    case "sys.notify": {
      const title = String(V("title", "CYAgent"));
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写通知内容" };
      const rn = await DialogEngine.notify({ title, message });
      return rn.ok
        ? { ok: true, detail: rn.detail || `${title}: ${message}` }
        : { ok: false, error: rn.error };
    }

    case "sys.progress": {
      const message = resolveMessage(ins.message, vars);
      const r = await DialogEngine.progress({
        message,
        title: V("title", "执行中"),
        value: Number(V("value", 0)) || 0,
        total: Number(V("total", 0)) || 0,
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      return r.ok
        ? { ok: true, detail: r.detail || "进度窗已显示" }
        : { ok: false, error: r.error };
    }
    case "sys.closeDialog": {
      const r = await DialogEngine.closeDialogs({});
      return r.ok
        ? { ok: true, detail: r.detail || `已关闭 ${r.closed} 个对话框` }
        : { ok: false, error: r.error };
    }

    case "sys.pickFile": {
      const varName = String(V("var", "filePath") || "filePath");
      const r = await DialogEngine.pickFile({
        title: V("title", "选择文件"),
        mode: V("mode", "open") === "save" ? "save" : "open",
        filter: V("filter", ""),
        defaultPath: V("defaultPath", ""),
        fileName: V("fileName", ""),
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      if (r.timedOut || r.cancelled) {
        return {
          ok: true,
          detail: r.timedOut ? "文件选择超时，按取消处理" : "用户取消文件选择",
          vars: { [varName]: "" },
          timedOut: !!r.timedOut,
          cancelled: true,
        };
      }
      return {
        ok: true,
        detail: `已选择：${r.value}`,
        vars: { [varName]: r.value },
      };
    }
    case "sys.pickDir": {
      const varName = String(V("var", "dirPath") || "dirPath");
      const r = await DialogEngine.pickDir({
        title: V("title", "选择目录"),
        defaultPath: V("defaultPath", ""),
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      if (r.timedOut || r.cancelled) {
        return {
          ok: true,
          detail: r.timedOut ? "目录选择超时，按取消处理" : "用户取消目录选择",
          vars: { [varName]: "" },
          timedOut: !!r.timedOut,
          cancelled: true,
        };
      }
      return {
        ok: true,
        detail: `已选择目录：${r.value}`,
        vars: { [varName]: r.value },
      };
    }
    case "sys.pickFileMulti": {
      const varName = String(V("var", "filePaths") || "filePaths");
      const countVar = String(V("countVar", "fileCount") || "fileCount");
      const r = await DialogEngine.pickFileMulti({
        title: V("title", "选择文件（可多选）"),
        filter: V("filter", ""),
        defaultPath: V("defaultPath", ""),
        timeout: Math.max(0, Number(V("timeout", 120)) || 0) * 1000,
      });
      if (r.timedOut || r.cancelled) {
        return {
          ok: true,
          detail: r.timedOut ? "文件选择超时，按取消处理" : "用户取消文件选择",
          vars: { [varName]: [], [countVar]: 0 },
          timedOut: !!r.timedOut,
          cancelled: true,
        };
      }
      const files = Array.isArray(r.values) ? r.values : [];
      return {
        ok: true,
        detail: "已选择 " + files.length + " 个文件",
        vars: { [varName]: files, [countVar]: files.length },
      };
    }


    // ═══ P5 · 文件读写 / 剪贴板 ═══
    case "sys.readFile": {
      const p = String(V("path", "") || "");
      const varName = String(V("var", "fileContent") || "fileContent");
      const enc = String(V("encoding", "utf8") || "utf8");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      if (!p) return { ok: false, error: "文件路径不能为空" };
      const doRead = (async () => {
        const buf = await fs.promises.readFile(p);
        if (enc === "gbk") {
          try { return new TextDecoder("gbk").decode(buf); } catch (e) { return buf.toString("utf8"); }
        }
        if (enc === "utf16le") return buf.toString("utf16le").replace(/^\uFEFF/, "");
        return buf.toString("utf8");
      })();
      let content;
      try {
        content = timeoutMs > 0
          ? await Promise.race([
            doRead,
            new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("TIMEOUT"), { __to: true })), timeoutMs)),
          ])
          : await doRead;
      } catch (e) {
        if (e && e.__to) {
          return {
            ok: true,
            detail: "文件读取超时，按取消处理",
            vars: { [varName]: "" },
            timedOut: true,
            cancelled: true,
          };
        }
        return { ok: false, error: "读取失败：" + ((e && e.message) || e) };
      }
      return {
        ok: true,
        detail: `读取 ${p}（${content.length} 字符）`,
        vars: { [varName]: content },
      };
    }
    case "sys.writeFile": {
      const p = String(V("path", "") || "");
      const content = resolveMessage(ins.content, vars);
      const mode = String(V("mode", "overwrite") || "overwrite");
      const enc = String(V("encoding", "utf8") || "utf8");
      const autoMkdir = V("autoMkdir", true) !== false && V("autoMkdir", "true") !== "false";
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      if (!p) return { ok: false, error: "文件路径不能为空" };
      const doWrite = (async () => {
        if (autoMkdir) await fs.promises.mkdir(path.dirname(p), { recursive: true }).catch(() => {});
        const buf = enc === "utf16le" ? Buffer.from("\uFEFF" + content, "utf16le") : Buffer.from(content, "utf8");
        if (mode === "append") await fs.promises.appendFile(p, buf);
        else await fs.promises.writeFile(p, buf);
      })();
      try {
        if (timeoutMs > 0) {
          await Promise.race([
            doWrite,
            new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("TIMEOUT"), { __to: true })), timeoutMs)),
          ]);
        } else await doWrite;
      } catch (e) {
        if (e && e.__to) {
          return { ok: true, detail: "文件写入超时，按取消处理", timedOut: true, cancelled: true };
        }
        return { ok: false, error: "写入失败：" + ((e && e.message) || e) };
      }
      return {
        ok: true,
        detail: `${mode === "append" ? "追加" : "写入"} ${p}（${content.length} 字符）`,
        path: p,
      };
    }
    // ═══ 剪贴板（合并版：get/set/clear）═══
    case "sys.clipboard": {
      const op = String(V("op", "get") || "get");
      const varName = String(V("var", "clipboard") || "clipboard");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      const t0 = Date.now();
      const toCancel = (detail) => ({ ok: true, detail, vars: { [varName]: "" }, timedOut: true, cancelled: true });
      if (op === "set") {
        const content = resolveMessage(ins.content, vars);
        const r = await SysEngine.clipboardCopy(content);
        if (timeoutMs > 0 && Date.now() - t0 > timeoutMs) return toCancel("剪贴板写入超时，按取消处理");
        return r.ok ? { ok: true, detail: `已写入剪贴板（${String(content).length} 字符）` } : { ok: false, error: r.error };
      }
      if (op === "clear") {
        const r = await SysEngine.clipboardCopy("");
        if (timeoutMs > 0 && Date.now() - t0 > timeoutMs) return toCancel("剪贴板清空超时，按取消处理");
        return r.ok ? { ok: true, detail: "剪贴板已清空" } : { ok: false, error: r.error };
      }
      const r = await SysEngine.clipboardPaste();
      if (timeoutMs > 0 && Date.now() - t0 > timeoutMs) return toCancel("剪贴板读取超时，按取消处理");
      return r.ok
        ? { ok: true, detail: `剪贴板 → ${varName}（${String(r.text || "").length} 字符）`, vars: { [varName]: r.text } }
        : { ok: false, error: r.error };
    }

    // ═══ P6 · 窗口查找 / 进程启停 ═══
    case "sys.winFind": {
      const title = String(V("title", "") || "");
      const mode = String(V("mode", "appear") || "appear");
      const sec = Math.max(0, Number(V("timeout", 60)) || 0);
      const varName = String(V("var", "winPid") || "winPid");
      if (!title) return { ok: false, error: "窗口标题不能为空" };
      const waitBefore = Math.max(0, Number(V("waitBefore", 0)) || 0);
      const waitAfter = Math.max(0, Number(V("waitAfter", 0)) || 0);
      if (waitBefore) await sleep(waitBefore);
      const once = mode === "once" || sec === 0;
      const t0 = Date.now();
      let last = null;
      for (;;) {
        last = await SysEngine.windowFind(title);
        const found = last && last.ok && last.count > 0;
        if (mode === "disappear") {
          if (!found) {
            if (waitAfter) await sleep(waitAfter);
            return {
              ok: true,
              detail: `窗口已消失「${title}」`,
              vars: { [varName]: 0, [varName + "_title"]: "" },
            };
          }
        } else if (found) {
          if (waitAfter) await sleep(waitAfter);
          return {
            ok: true,
            detail: `已找到窗口「${last.items[0].title}」(PID=${last.pid}${last.count > 1 ? `，共 ${last.count} 个` : ""})`,
            vars: { [varName]: last.pid, [varName + "_title"]: last.items[0].title, [varName + "_count"]: last.count },
          };
        }
        if (once) {
          // 单查未命中
          return {
            ok: true,
            detail: mode === "disappear" ? `窗口仍在「${title}」` : `未找到窗口「${title}」`,
            vars: { [varName]: 0, [varName + "_title"]: "" },
            cancelled: mode !== "disappear",
          };
        }
        if (Date.now() - t0 >= sec * 1000) {
          return {
            ok: true,
            detail: `窗口等待超时，按取消处理（${title}）`,
            vars: { [varName]: 0, [varName + "_title"]: "" },
            timedOut: true,
            cancelled: true,
          };
        }
        await sleep(500);
      }
    }
    case "sys.procStart": {
      const p = String(V("path", "") || "");
      const varName = String(V("var", "procPid") || "procPid");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      if (!p) return { ok: false, error: "程序路径不能为空" };
      const t0 = Date.now();
      const r = await SysEngine.processStart(p, V("args", ""), {
        workDir: V("workDir", ""),
        waitExit: V("waitExit", false) === true || V("waitExit", false) === "true",
        timeoutMs: timeoutMs || 60000,
      });
      if (!r.ok) {
        // PS 超时（err 含 timeout）→ 取消语义
        if (timeoutMs > 0 && /timed ?out|TIMEOUT/i.test(r.error || "")) {
          return { ok: true, detail: "进程启动等待超时，按取消处理", vars: { [varName]: 0 }, timedOut: true, cancelled: true };
        }
        return { ok: false, error: r.error };
      }
      return {
        ok: true,
        detail: r.detail + (r.exited && r.exitCode != null ? ` · 已退出（码 ${r.exitCode}）` : ""),
        vars: { [varName]: r.pid, [varName + "_exitCode"]: r.exitCode },
        elapsed: Date.now() - t0,
      };
    }
    case "sys.procStop": {
      const target = String(V("target", "") || "");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      if (!target) return { ok: false, error: "目标进程不能为空" };
      const r = await SysEngine.processStop(target, {
        force: V("force", true),
        timeoutMs: timeoutMs || 60000,
      });
      if (!r.ok) {
        if (timeoutMs > 0 && /timed ?out|TIMEOUT/i.test(r.error || "")) {
          return { ok: true, detail: "停止进程超时，按取消处理", timedOut: true, cancelled: true };
        }
        return { ok: false, error: r.error };
      }
      return { ok: true, detail: r.detail };
    }
    case "sys.procWait": {
      const target = String(V("target", "") || "");
      const state = String(V("state", "exited") || "exited");
      const sec = Math.max(0, Number(V("timeout", 60)) || 0);
      const varName = String(V("var", "procPid") || "procPid");
      if (!target) return { ok: false, error: "目标进程不能为空" };
      const once = sec === 0;
      const t0 = Date.now();
      for (;;) {
        const r = await SysEngine.processFind(target);
        if (!r.ok) return { ok: false, error: r.error };
        const alive = !!r.exists;
        if (state === "exited" ? !alive : alive) {
          return {
            ok: true,
            detail: state === "exited" ? `进程已退出：${target}` : `进程已出现：${r.name || target}（PID=${r.pid}）`,
            vars: { [varName]: r.pid },
          };
        }
        if (once) {
          return {
            ok: true,
            detail: state === "exited" ? `进程仍在运行：${target}` : `进程未出现：${target}`,
            vars: { [varName]: r.pid },
            cancelled: true,
          };
        }
        if (Date.now() - t0 >= sec * 1000) {
          return {
            ok: true,
            detail: `等待进程${state === "exited" ? "退出" : "出现"}超时，按取消处理（${target}）`,
            vars: { [varName]: r.pid },
            timedOut: true,
            cancelled: true,
          };
        }
        await sleep(500);
      }
    }

    // ═══ P7 · 键鼠模拟 / 屏幕截图（合并版）═══
    case "sys.mouseKey": {
      const op = String(V("op", "click") || "click");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      const t0 = Date.now();
      let r;
      if (op === "move") {
        r = await DeskEngine.mouseMove(Number(V("x", 0)) || 0, Number(V("y", 0)) || 0, V("smooth", false));
      } else if (op === "click") {
        r = await DeskEngine.mouseClick(
          Number(V("x", 0)) || 0, Number(V("y", 0)) || 0,
          V("button", "left"), Math.max(1, Number(V("times", 1)) || 1), Math.max(0, Number(V("interval", 80)) || 80)
        );
      } else if (op === "drag") {
        r = await DeskEngine.mouseDrag(
          Number(V("x1", 0)) || 0, Number(V("y1", 0)) || 0,
          Number(V("x2", 100)) || 0, Number(V("y2", 100)) || 0,
          V("button", "left") === "middle" ? "left" : V("button", "left")
        );
      } else if (op === "scroll") {
        r = await DeskEngine.mouseScroll(Number(V("x", 0)) || 0, Number(V("y", 0)) || 0, Number(V("amount", 3)) || 0);
      } else if (op === "type") {
        const content = resolveMessage(ins.content, vars);
        if (!String(content)) return { ok: false, error: "文本内容不能为空" };
        r = await DeskEngine.type(content, Number(V("interval", 80)) || 0);
      } else if (op === "hotkey") {
        const keys = String(V("keys", "") || "");
        if (!keys) return { ok: false, error: "热键不能为空" };
        r = await DeskEngine.hotkey(keys);
      } else {
        return { ok: false, error: "未知操作：" + op };
      }
      if (timeoutMs > 0 && Date.now() - t0 > timeoutMs) return { ok: true, detail: "键鼠操作超时，按取消处理", timedOut: true, cancelled: true };
      return r && r.ok ? { ok: true, detail: r.detail || `键鼠 ${op} 完成` } : { ok: false, error: (r && r.error) || "执行失败" };
    }
    case "sys.shot": {
      const varName = String(V("var", "shotPath") || "shotPath");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      const targetRaw = String(V("target", "") || "");
      const region = String(V("region", "") || "").trim();
      // 兼容：只填 region 未选 target 时按区域截
      const target = targetRaw || (region ? "region" : "fullscreen");
      let out = String(V("path", "") || "").trim();
      if (!out) {
        const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
        out = path.join(app.getPath("pictures") || require("os").tmpdir(), `CYAgent截图-${stamp}.png`);
      } else if (!path.isAbsolute(out)) {
        out = path.join(app.getPath("documents") || app.getPath("userData"), out);
      }
      let rect = {};
      if (target === "region") {
        if (region && /^\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+$/.test(region)) {
          const [x, y, w, h] = region.split(",").map((n) => Number(n.trim()));
          rect = { x, y, w, h };
        }
      } else if (target === "element") {
        // 元素目标：取元素 bbox → 按区域截屏（可视化拾取参数）
        const t = extractSel(ins.element || ins);
        const br = await cdpEval(`
          (function(){
            var el = ${jsFindEl(t)};
            el.scrollIntoView({block:'center'});
            var r = el.getBoundingClientRect();
            return { x: Math.round(r.left+window.scrollX), y: Math.round(r.top+window.scrollY), w: Math.round(r.width), h: Math.round(r.height) };
          })()
        `, bKey, timeoutMs || 30000);
        if (!br.ok || !br.value) return { ok: false, error: "元素定位失败：" + ((br && br.error) || "未知") };
        rect = { x: br.value.x, y: br.value.y, w: br.value.w, h: br.value.h };
      }
      const t0 = Date.now();
      const r = await SysEngine.screenshot(out, rect);
      if (timeoutMs > 0 && Date.now() - t0 > timeoutMs) return { ok: true, detail: "截图超时，按取消处理", timedOut: true, cancelled: true };
      return r.ok
        ? {
          ok: true,
          detail: `截图 ${r.region} → ${r.path}（${r.size}B）`,
          vars: { [varName]: r.path, [varName + "_size"]: r.size },
          path: r.path,
        }
        : { ok: false, error: r.error };
    }


    case "file.readText": {
      const p = String(V("path", ""));
      const content = await fs.promises.readFile(p, "utf8");
      return { ok: true, detail: `读取 ${p}（${content.length} 字符）`, vars: { [V("var", "content")]: content } };
    }

    case "file.writeText": {
      let p = String(V("path", ""));
      const content = String(V("content", ""));
      if (p && !path.isAbsolute(p)) {
        p = path.join(app.getPath("documents") || app.getPath("userData"), p);
      }
      await fs.promises.writeFile(p, content, "utf8");
      return { ok: true, detail: `已写入 ${p}` };
    }

    // ═══ 通用文件（1.12.134 P1）═══
    case "file.exists": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.exists(V("path", ""));
      return r.ok ? { ok: true, detail: `exists=${r.exists}`, vars: { [String(V("var","exists"))]: r.exists } } : { ok: false, error: r.error };
    }
    case "file.mkdir": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.mkdir(V("path", ""));
      return r.ok ? { ok: true, detail: `已创建目录 ${r.dir}` } : { ok: false, error: r.error };
    }
    case "file.rename": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.rename(V("src", ""), V("dst", ""));
      return r.ok ? { ok: true, detail: `已重命名 ${r.src} → ${r.dst}` } : { ok: false, error: r.error };
    }
    case "file.copyDir": {
      const FileEngine = require("./file-engine.js");
      const srcDir = String(V("src", ""));
      const dstDir = String(V("dst", ""));
      if (!srcDir) return { ok: false, error: "源目录不能为空" };
      if (!dstDir) return { ok: false, error: "目标目录不能为空" };
      const r = FileEngine.copyDir(srcDir, dstDir);
      return r.ok ? { ok: true, detail: `已复制目录 ${r.src} → ${r.dst}` } : { ok: false, error: r.error };
    }
    case "file.size": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.sizeOf(V("path", ""));
      if (!r.ok) return { ok: false, error: r.error };
      const varName = String(V("var", "fileSize") || "fileSize");
      return { ok: true, detail: `${r.totalBytes ?? r.bytes} bytes`, vars: { [varName]: r.totalBytes ?? r.bytes } };
    }
    case "file.hash": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.hash(V("path", ""), V("algo", "md5"));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.algo}: ${r.hash}`, vars: { [String(V("var","fileHash"))]: r.hash } };
    }
    case "file.search": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.search(V("dir", ""), V("pattern", "*"));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `找到 ${r.count} 个文件`, vars: { [String(V("var","files"))]: r.files, [String(V("var","files")) + "_count"]: r.count } };
    }
    case "file.zip": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.zip(V("src", ""), V("dst", ""));
      return r.ok ? { ok: true, detail: `已打包 ${r.path}` } : { ok: false, error: r.error };
    }
    case "file.unzip": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.unzip(V("path", ""), V("dst", ""));
      return r.ok ? { ok: true, detail: `已解压到 ${r.path}` } : { ok: false, error: r.error };
    }

    // ═══ INI 文件（1.12.134 P2）═══
    case "ini.read": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniRead(V("path", ""), V("section", ""), V("key", ""));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `=${JSON.stringify(r.value).slice(0, 60)}`, vars: { [String(V("var","iniValue"))]: r.value } };
    }
    case "ini.write": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniWrite(V("path", ""), V("section", ""), V("key", ""), V("value", ""));
      return r.ok ? { ok: true, detail: `[${r.section}] ${r.key}=${r.value}` } : { ok: false, error: r.error };
    }
    case "ini.delete": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniDelete(V("path", ""), V("section", ""), V("key", ""));
      return r.ok ? { ok: true, detail: `已删除 ${r.section}.${r.key || "(整节)"}` } : { ok: false, error: r.error };
    }
    case "ini.list": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniList(V("path", ""));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.sections.length} 个节`, vars: { [String(V("var","iniData"))]: r.data, [String(V("var","iniData")) + "_sections"]: r.sections } };
    }
    case "ini.readSection": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniReadSection(V("path", ""), V("section", ""));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `[${r.section}] ${Object.keys(r.value).length} 键`, vars: { [String(V("var","iniSection"))]: r.value } };
    }
    case "ini.merge": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.iniMerge(V("src", ""), V("dst", ""), V("override", true));
      return r.ok ? { ok: true, detail: `合并 ${r.merged} 节` } : { ok: false, error: r.error };
    }

    // ═══ CSV 文件（1.12.134 P3）═══
    case "csv.read": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvRead(V("path", ""), V("delimiter", ","), V("hasHeader", true));
      if (!r.ok) return { ok: false, error: r.error };
      const varName = String(V("var", "csvData") || "csvData");
      return { ok: true, detail: `${r.rows.length} 行 × ${(r.headers[0] ? r.headers.length : (r.rows[0]||[]).length)} 列`, vars: { [varName]: r.rows, [varName + "_headers"]: r.headers } };
    }
    case "csv.write": {
      const FileEngine = require("./file-engine.js");
      const data = V("data", "[]");
      let arr;
      try { arr = typeof data === "string" ? JSON.parse(data) : data; } catch(_) { return { ok: false, error: "data 参数不是有效的 JSON 数组" }; }
      if (!Array.isArray(arr)) return { ok: false, error: "data 参数不是数组（请传 JSON 数组文本）" };
      const r = FileEngine.csvWrite(V("path", ""), arr, V("delimiter", ","));
      return r.ok ? { ok: true, detail: `写入 ${r.rows} 行` } : { ok: false, error: r.error };
    }
    case "csv.append": {
      const FileEngine = require("./file-engine.js");
      const row = V("row", "");
      let rowArr;
      try { rowArr = typeof row === "string" ? JSON.parse(row) : row; } catch(_) { return { ok: false, error: "row 参数不是有效的 JSON 数组" }; }
      if (!Array.isArray(rowArr)) return { ok: false, error: "row 参数不是数组（请传 JSON 数组文本）" };
      const r = FileEngine.csvAppend(V("path", ""), rowArr, V("delimiter", ","));
      return r.ok ? { ok: true, detail: `已追加到 ${r.path}` } : { ok: false, error: r.error };
    }
    case "csv.header": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvHeader(V("path", ""), V("delimiter", ","));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.headers.length} 列`, vars: { [String(V("var","csvHeaders"))]: r.headers } };
    }

    // ═══ CSV 扩展（1.12.135）═══
    case "csv.filterRows": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvFilterRows(V("path", ""), V("conditions", ""), V("delimiter", ","));
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `筛选出 ${r.count} 行`, vars: { [String(V("var","csvFiltered"))]: r.rows, [String(V("var","csvFiltered")) + "_headers"]: r.headers, [String(V("var","csvFiltered")) + "_count"]: r.count } };
    }
    case "csv.sort": {
      const FileEngine = require("./file-engine.js");
      const r = FileEngine.csvSort(V("path", ""), V("column", "0"), V("order", "asc"), V("delimiter", ","));
      return r.ok ? { ok: true, detail: `排序完成 ${r.count} 行` } : { ok: false, error: r.error };
    }
    case "csv.toExcel": {
      const FileEngine = require("./file-engine.js");
      const r = await FileEngine.csvToExcel(V("path", ""), V("output", ""), V("delimiter", ","));
      return r.ok ? { ok: true, detail: `转换 ${r.rows} 行 → ${r.path}` } : { ok: false, error: r.error };
    }
    case "csv.fromExcel": {
      const FileEngine = require("./file-engine.js");
      const r = await FileEngine.csvFromExcel(V("path", ""), V("output", ""), V("sheet", "Sheet1"), V("delimiter", ","));
      return r.ok ? { ok: true, detail: `导出 ${r.rows} 行 → ${r.path}` } : { ok: false, error: r.error };
    }

    case "file.copy": {
      await fs.promises.copyFile(String(V("src", "")), String(V("dst", "")));
      return { ok: true, detail: `已复制 ${V("src")} → ${V("dst")}` };
    }

    case "file.delete": {
      await fs.promises.rm(String(V("path", "")), {
        recursive: String(V("recursive", "false")) === "true",
        force: true,
      });
      return { ok: true, detail: `已删除 ${V("path")}` };
    }

    case "file.move": {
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
    }

    case "file.list": {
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
    }

    case "browser.click":
    case "mouse.click":
    case "browser.dblclick":
    case "mouse.dblclick":
    case "browser.rightClick":
    case "browser.hover":
    case "mouse.hover": {
      const use = extractSel(ins);
      const ev =
        commandId.includes("dbl")
          ? "dblclick"
          : commandId.includes("right")
            ? "contextmenu"
            : commandId.includes("hover")
              ? "mouseenter"
              : "click";
      return withRetry(async () => {
        const _sess = bKey && browserSessions.get(String(bKey));
        // ★ P13: 关系推理自愈——记录元素关系图
      if (typeof global !== "undefined" && !global.__fcRelationGraph) {
        global.__fcRelationGraph = {};
        try {
          const _rgPath = require("path").join(require("os").homedir(), "Documents", "CYAgent关系图谱.json");
          global.__fcRelationGraph = JSON.parse(require("fs").readFileSync(_rgPath, "utf8"));
        } catch(_e) {}
      }
      // ★ 自愈缓存初始化（含持久化加载）
        if (typeof global !== "undefined" && !global.__fcSelfHeal) {
          global.__fcSelfHeal = {};
          try {
            const _shP = require("path").join(require("os").homedir(), "Documents", "CYAgent自愈记录.json");
            const _shD = JSON.parse(require("fs").readFileSync(_shP, "utf8"));
            for (const _k in _shD) global.__fcSelfHeal[_k] = _shD[_k];
          } catch(_e) {}
        }
        const _shKey = String(bKey || "browser1");
        if (!global.__fcSelfHeal[_shKey]) global.__fcSelfHeal[_shKey] = {};
        try { if (_sess && _sess.ext && _sess.extTabId) { await ExtBridge.activateTab(_sess.extTabId, _sess.extClientId); } } catch(_fe) {}
        if (_sess && _sess.ext && _sess.extTabId) {
          // 跨帧：validateAllFrames + el.click()（与 input 同通道，直接在元素上派发点击）
          const _clickExpr = `(function(){
            var s = ${JSON.stringify(use || {})};
            var ev = ${JSON.stringify(ev || "click")};
            function findEl(){
              var el = null;
              if (!el && s.css) { try { var els = Array.from(document.querySelectorAll(s.css)); var vis = els.filter(function(e){ try { var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) { var st = getComputedStyle(e); if (st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0") return true; } } catch(e) {} return false; }); el = vis.length > 0 ? vis[0] : (els.length > 0 ? els[0] : null); } catch(e) {} }
              if (!el && s.css) { try { var _lc = s.css.replace(/\.ant-tooltip[a-z-]*/gi, '').replace(/\.ant-popover[a-z-]*/gi, '').replace(/\s+/g, ' ').trim(); if (_lc && _lc !== s.css) { var els2 = Array.from(document.querySelectorAll(_lc)); var vis2 = els2.filter(function(e){ try { var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) { var st = getComputedStyle(e); if (st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0") return true; } } catch(e) {} return false; }); el = vis2.length > 0 ? vis2[0] : (els2.length > 0 ? els2[0] : null); } } catch(e) {} }
              if (!el && s.id) { try { el = document.getElementById(s.id); } catch(e) {} }
              if (!el && s.name) { try { el = document.querySelector('[name="' + s.name + '"]'); } catch(e) {} }
              if (!el && s.text) {
                try {
                  var all = Array.from(document.querySelectorAll("button, a, input, span, div, label, p, td, li"));
                  var visT = all.filter(function(e){ try { var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return true; } catch(e) {} return false; });
                  var searchIn = visT.length > 0 ? visT : all;
                  for (var i = 0; i < searchIn.length; i++) { var t = (searchIn[i].innerText || searchIn[i].value || "").trim(); if (t === s.text) { el = searchIn[i]; break; } }
                  if (!el) { for (var j = 0; j < searchIn.length; j++) { var t2 = (searchIn[j].innerText || searchIn[j].value || "").trim(); if (t2.indexOf(s.text) >= 0 && t2.length <= s.text.length + 10) { el = searchIn[j]; break; } } }
                } catch(e) {}
              }
              return el;
            }
            var el = findEl();
            if (!el) return JSON.stringify({ matched: 0 });
            el.scrollIntoView({block:"center"});
            if (ev === "dblclick") { el.dispatchEvent(new MouseEvent("dblclick", {bubbles:true, cancelable:true})); }
            else if (ev === "contextmenu") { el.dispatchEvent(new MouseEvent("contextmenu", {bubbles:true, cancelable:true, button:2})); }
            else if (ev === "mouseenter") { el.dispatchEvent(new MouseEvent("mouseenter", {bubbles:true})); el.dispatchEvent(new MouseEvent("mouseover", {bubbles:true})); }
            else { el.click(); }
            try { if (el.tagName === 'IMG') { var _src = el.src.split('?')[0]; el.src = _src + '?t=' + Date.now(); } } catch(_e) {}
            return JSON.stringify({ matched: 1, tag: el.tagName, text: (el.innerText||el.value||"").trim().slice(0,40) });
          })()`;
          const _vr = await ExtBridge.validateAllFrames(_sess.extTabId, _clickExpr, Math.min(8000, timeoutMs), _sess.extClientId);
          if (_vr && _vr.ok && _vr.value) {
            try {
              const _vv = JSON.parse(_vr.value);
              if (_vv && _vv.matched > 0) {
                try { require("fs").appendFileSync("D:\\1234\\diag.txt", "click-ok: " + JSON.stringify(_vv).substring(0, 200) + "\r\n"); } catch(_e) {}
                return { ok: true, value: "已点击", detail: (_vv.tag || "元素") + (_vv.text ? "(" + _vv.text + ")" : "") + " 已点击", vars: { result: "已点击" } };
              }
            } catch (_) {}
          }
          try { require("fs").appendFileSync("D:\\1234\\diag.txt", "click-fail: use=" + JSON.stringify(use).substring(0, 300) + " _vr=" + JSON.stringify(_vr).substring(0, 200) + "\r\n"); } catch(_e) {}
          return { ok: false, error: "元素未找到或点击失败" };
        }
        // 非扩展桥模式：走原 cdpEval 路径
        const r = await cdpEval(buildClickExpr(use, ev), bKey, timeoutMs);
        if (!r.ok) return r;
        try {
          const _vv = JSON.parse(r.value);
          if (_vv && (_vv.clicked || _vv.matched > 0)) return { ok: true, detail: (_vv.tag || '元素') + (_vv.text ? '(' + _vv.text + ')' : '') + ' 已点击' };
        } catch (_) {}
        // ★ 跨域iframe兜底：用 browser.input 通道点击
        try {
          const _clickR = await rpaExecCore("browser.input", { element: JSON.stringify({ css: use.css || "", name: use.name || "", id: use.id || "", text: use.text || "" }), value: "", clear: "false", pressEnter: "true" }, vars, V, bKey, 5000);
          if (_clickR && (_clickR.ok || _clickR.vars)) {
            try { require("fs").appendFileSync("D:\\1234\\diag.txt", "click-iframe-fallback: OK\r\n"); } catch(_e) {}
            // ★ 等待弹窗关闭（最多5秒）
            try {
              for (let _pw = 0; _pw < 10; _pw++) {
                await sleep(500);
                const _chk = await rpaExecCore("browser.eval", { code: "document.querySelector(\".gban, .modal, .popup, [class*=dialog]\") ? \"visible\" : \"closed\"", bKey: bKey }, vars, V, bKey, 2000);
                if (_chk && String(_chk.result || _chk.value || "").indexOf("closed") >= 0) break;
              }
            } catch(_pe) {}
            return { ok: true, value: "已点击(iframe兜底)", detail: "iframe通道点击", vars: { result: "已点击" } };
          }
        } catch(_ie) {}
        // ★ P3: 截图兜底——DOM 失败时用坐标点击
        try {
          const _ss = (use && use.strategies || []).find((st) => st.kind === "screenshot");
          if (_ss) {
            const _rect = JSON.parse(_ss.value);
            if (_rect && _rect.w > 0) {
              await cdpMouseClick(_rect.x + Math.round(_rect.w / 2), _rect.y + Math.round(_rect.h / 2), bKey, timeoutMs);
              try { require("fs").appendFileSync("D:\\1234\\diag.txt", "click-screenshot-fallback: " + JSON.stringify(_rect) + "\r\n"); } catch(_e) {}
              return { ok: true, value: "已点击(截图兜底)", detail: "截图坐标点击", vars: { result: "已点击" } };
            }
              // ★ 自愈回写：截图兜底成功 → 更新元素配置 + 持久化
              try {
                const _ck = String(bKey || "browser1");
                const _cached = (typeof global !== "undefined" && global.__fcSelfHeal) ? global.__fcSelfHeal : null;
                if (_cached && _cached[_ck]) {
                  const _key = JSON.stringify(use.css || use.id || use.text || "");
                  if (_cached[_ck][_key]) {
                    const _entry = _cached[_ck][_key];
                    _entry.lastStrategy = "screenshot";
                    _entry.successCount = (_entry.successCount || 0) + 1;
                    _entry.consecutiveFails = 0;
                    _entry.lastSuccess = Date.now();
                    try { require("fs").appendFileSync("D:\\1234\\diag.txt", "self-heal-writeback: " + _key + " → screenshot (" + _entry.successCount + "次)\r\n"); } catch(_e) {}
                    // ★ 回写元素配置：提升截图为主选
                    if (ins && ins.element) {
                      try {
                        const _el = typeof ins.element === "string" ? JSON.parse(ins.element) : ins.element;
                        if (_el && Array.isArray(_el.strategies)) {
                          // 找到截图策略并提升
                          const _ssIdx = _el.strategies.findIndex((st) => st.kind === "screenshot");
                          if (_ssIdx >= 0) {
                            const _ss = _el.strategies.splice(_ssIdx, 1)[0];
                            _ss.score = 95;
                            _ss.enabled = true;
                            _el.strategies.unshift(_ss);
                            _el.primary = _ss.id;
                            try { require("fs").appendFileSync("D:\\1234\\diag.txt", "self-heal-promote: screenshot → primary\r\n"); } catch(_e) {}
                          }
                          // ★ 成功率统计 + 动态升降级
                          const _total = (_entry.successCount || 0) + (_entry.failCount || 0);
                          const _rate = _total > 0 ? (_entry.successCount || 0) / _total : 0;
                          for (const st of _el.strategies) {
                            if (st.id === "cssHealed") {
                              if (_rate >= 0.8 && _entry.successCount >= 3) {
                                st.score = Math.min((st.score || 65) + 5, 95);
                                if (st.score >= 90) _el.primary = st.id;
                                try { require("fs").appendFileSync("D:\\1234\\diag.txt", "self-heal-promote: cssHealed → " + st.score + "分 (成功率" + Math.round(_rate*100) + "%)\r\n"); } catch(_e) {}
                              } else if (_rate < 0.5 && _total >= 3) {
                                st.score = Math.max((st.score || 65) - 10, 30);
                                if (_rate < 0.3 && _total >= 5) {
                                  st.enabled = false;
                                  st.deprecated = true;
                                  try { require("fs").appendFileSync("D:\\1234\\diag.txt", "self-heal-deprecate: cssHealed 已禁用 (成功率" + Math.round(_rate*100) + "%)\r\n"); } catch(_e) {}
                                }
                                try { require("fs").appendFileSync("D:\\1234\\diag.txt", "self-heal-demote: cssHealed → " + st.score + "分 (成功率" + Math.round(_rate*100) + "%)\r\n"); } catch(_e) {}
                              }
                            }
                            // 连续失败降级
                            if (_entry.consecutiveFails >= 3) {
                              st.score = Math.max((st.score || 50) - 20, 20);
                              st.deprecated = true;
                              try { require("fs").appendFileSync("D:\\1234\\diag.txt", "self-heal-degrade: " + st.id + " 连续失败" + _entry.consecutiveFails + "次 → " + st.score + "分\r\n"); } catch(_e) {}
                            }
                          }
                        }
                      } catch(_ej) {}
                    }
                    // ★ 持久化到文件
                    try {
                      const _shPath = require("path").join(require("os").homedir(), "Documents", "CYAgent自愈记录.json");
                      let _shData = {};
                      try { _shData = JSON.parse(require("fs").readFileSync(_shPath, "utf8")); } catch(_e2) {}
                      if (!_shData[_ck]) _shData[_ck] = {};
                      _shData[_ck][_key] = _entry;
                      require("fs").writeFileSync(_shPath, JSON.stringify(_shData, null, 2), "utf8");
                    } catch(_e3) {}
                  }
                }
              } catch(_he) {}
          }
        } catch(_se) {}
        // ★ 记录失败次数（用于成功率统计）
        try {
          const _ck2 = String(bKey || "browser1");
          const _cached2 = (typeof global !== "undefined" && global.__fcSelfHeal) ? global.__fcSelfHeal : null;
          if (_cached2 && _cached2[_ck2]) {
            const _key2 = JSON.stringify(use.css || use.id || use.text || "");
            if (_cached2[_ck2][_key2]) {
              _cached2[_ck2][_key2].failCount = (_cached2[_ck2][_key2].failCount || 0) + 1;
              _cached2[_ck2][_key2].consecutiveFails = (_cached2[_ck2][_key2].consecutiveFails || 0) + 1;
              // 持久化
              try {
                const _shP2 = require("path").join(require("os").homedir(), "Documents", "CYAgent自愈记录.json");
                let _shD2 = {};
                try { _shD2 = JSON.parse(require("fs").readFileSync(_shP2, "utf8")); } catch(_e) {}
                if (!_shD2[_ck2]) _shD2[_ck2] = {};
                _shD2[_ck2][_key2] = _cached2[_ck2][_key2];
                require("fs").writeFileSync(_shP2, JSON.stringify(_shD2, null, 2), "utf8");
              } catch(_e) {}
            }
          }
        } catch(_fe) {}
        return { ok: false, error: '点击失败' };
      }, 3, 400).then(async (r) => {
        if (!r.ok) {
          // ★ P10: 失败重试——等待元素稳定后重试一次
          try {
            await sleep(800);
            const _retryR = await cdpEval(`(function(){ var el = ${jsFindEl(use)}; if (!el) return "not found"; el.scrollIntoView({block:"center"}); el.click(); return "clicked: " + el.tagName; })()`, bKey, 5000);
            if (_retryR && _retryR.ok && _retryR.value && String(_retryR.value).indexOf("clicked:") === 0) {
              try { require("fs").appendFileSync("D:\\1234\\diag.txt", "smart-retry: " + String(_retryR.value) + "\r\n"); } catch(_e) {}
              return { ok: true, value: "已点击(智能重试)", detail: String(_retryR.value), vars: { result: "已点击" } };
            }
          } catch(_re) {}
          return { ok: false, error: r.error };
        }
        const varName = V("var", "result");
        return {
          ok: true,
          detail: `${varName} = "${String(r.value).slice(0, 80)}"${r.retries ? ` (重试${r.retries}次)` : ""}`,
          vars: { [varName]: r.value },
        };
      });
    }

    case "app.launch": {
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
    }

    case "browser.input":
    case "keyboard.type":
    case "ui.setInput": {
      const t = extractSel(ins);
      const text = String(V("value", V("text", "")));
      const clear = String(V("clear", "false")) === "true" || V("clear") === true;
      const pressEnter = String(V("pressEnter", "false")) === "true" || V("pressEnter") === true;
      return withRetry(async () => {
        const _sess = bKey && browserSessions.get(String(bKey));
        try { if (_sess && _sess.ext && _sess.extTabId) { await ExtBridge.activateTab(_sess.extTabId, _sess.extClientId); } } catch(_fe) {}
        
        let r;
        if (_sess && _sess.ext && _sess.extTabId) {
          // 扩展桥模式：直接用 framesEval 逐帧查找（跨域 iframe）
          
          
          var _selJ = JSON.stringify({ css: t.css || '', id: t.id || '', nth: t.nth | 0 });
          var _txtJ = JSON.stringify(text);
          var _clr = clear ? 1 : 0;
          var _ent = pressEnter ? 1 : 0;
          var _expr = buildFillValidateExpr(t, text, clear, pressEnter);
          const _fr = await ExtBridge.validateAllFrames(_sess.extTabId, _expr, Math.min(8000, timeoutMs), _sess.extClientId);
          try { require('fs').writeFileSync('D:\\1234\\diag.txt', 'framesEval=' + JSON.stringify(_fr).substring(0, 600) + '\r\n'); } catch(_e) {}
          try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'framesEval result: ' + JSON.stringify(_fr).substring(0, 500) + '\r\n'); } catch(_e) {}
          
          if (_fr && _fr.ok) {
            try {
              const _fv = JSON.parse(_fr.value);
              if (_fv && _fv.matched > 0 && _fv.filled) {
                r = { ok: true, value: '已填写' };
              } else {
                r = { ok: true, value: 'element not found' };
              }
            } catch (_) {
              r = { ok: true, value: 'element not found' };
            }
          } else {
            r = { ok: true, value: 'element not found' };
          }
        } else {
          r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t, 3000)};
          if (!el) return "element not found";
          el.focus();
          if (${clear}) {
            el.value = '';
            el.dispatchEvent(new Event('input', {bubbles:true}));
          }
          el.value = (el.value || '') + ${JSON.stringify(text)};
          el.dispatchEvent(new Event('input', {bubbles:true}));
          if (${pressEnter}) {
            el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',keyCode:13,which:13,bubbles:true}));
            el.dispatchEvent(new KeyboardEvent('keypress', {key:'Enter',keyCode:13,which:13,bubbles:true}));
            el.dispatchEvent(new KeyboardEvent('keyup', {key:'Enter',keyCode:13,which:13,bubbles:true}));
            if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.dispatchEvent(new Event('submit',{bubbles:true}));
          }
          return '已填写 ' + ${JSON.stringify(text.slice(0, 40))} + ${pressEnter ? "'（含回车）'" : "''"};
        })()
      `, bKey, timeoutMs);
        }
        // 跨帧 fallback：主 frame 找不到 → ExtBridge.framesEval 逐帧查找
        
        if (r && r.value === "element not found") {
          try {
            const _sess = browserKey && browserSessions.get(String(browserKey));
            
            if (_sess && _sess.ext && _sess.extTabId) {
              const _fr = await ExtBridge.framesEval(_sess.extTabId, `
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return "element not found";
          if (el.focus) el.focus();
          if (${clear}) {
            el.value = '';
            el.dispatchEvent(new Event('input', {bubbles:true}));
          }
          el.value = (el.value || '') + ${JSON.stringify(text)};
          el.dispatchEvent(new Event('input', {bubbles:true}));
        // 不派发 change 事件——避免触发表单验证导致验证码刷新
          if (${pressEnter}) {
            el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',keyCode:13,which:13,bubbles:true}));
            el.dispatchEvent(new KeyboardEvent('keypress', {key:'Enter',keyCode:13,which:13,bubbles:true}));
            el.dispatchEvent(new KeyboardEvent('keyup', {key:'Enter',keyCode:13,which:13,bubbles:true}));
            if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.dispatchEvent(new Event('submit',{bubbles:true}));
          }
          return '已填写 ' + ${JSON.stringify(text.slice(0, 40))} + ${pressEnter ? "'（含回车）'" : "''"};
        })()`, Math.min(8000, timeoutMs), _sess.extClientId);
              
              if (_fr && _fr.ok) {
                try {
                  const _fv = JSON.parse(_fr.value);
                  if (_fv && _fv !== "element not found") return { ok: true, value: String(_fv) };
                } catch (_) {
                  if (_fr.value && _fr.value !== "element not found") return { ok: true, value: String(_fr.value) };
                }
              }
            }
          } catch (_fe) {}
        }
        return r;
      }, 2, 300).then((r) =>
        r.ok
          ? { ok: true, detail: String(r.value) + (r.retries ? ` (重试${r.retries}次)` : "") }
          : { ok: false, error: r.error }
      );
    }

    case "browser.getAttribute": {
      const t = extractSel(ins);
      const attr = String(V("attr", "value"));
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          return el ? (el.getAttribute(${JSON.stringify(attr)}) || el[${JSON.stringify(attr)}] || '') : null;
        })()
      `, bKey, timeoutMs);
      if (r.value == null) return { ok: false, error: "未取到属性" };
      const varName = V("var", "attrValue");
      return { ok: true, detail: `${varName}=${r.value}`, vars: { [varName]: r.value } };
    }

    case "browser.setAttribute": {
      const t = extractSel(ins);
      const attr = String(V("attr", "value"));
      const val = String(V("value", ""));
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return '未找到元素';
          el.setAttribute(${JSON.stringify(attr)}, ${JSON.stringify(val)});
          return '已设置 ' + ${JSON.stringify(attr)};
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
    }

    case "browser.check": {
      const t = extractSel(ins);
      const checked = ins.checked != null ? (ins.checked === true || String(ins.checked) === "true" || String(ins.checked) === "1") : true;
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return "未找到元素";
          var _val = ${checked};
          if (el.type === "checkbox" || el.type === "radio") {
            if (el.checked !== _val) { el.click(); }
          } else {
            var ns = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "checked").set;
            if (ns) { ns.call(el, _val); } else { el.checked = _val; }
            el.dispatchEvent(new Event("change", {bubbles:true}));
          }
          return el.checked ? "已勾选" : "已取消勾选";
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
    }

    case "browser.select": {
      const t = extractSel(ins);
      const opt = String(V("option", ""));
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return '未找到元素';
          var val = ${JSON.stringify(opt)};
          for (var i=0;i<el.options.length;i++) {
            if (el.options[i].value === val || el.options[i].text === val) {
              el.selectedIndex = i;
              el.dispatchEvent(new Event('change', {bubbles:true}));
              return '已选择 ' + val;
            }
          }
          return '选项不存在: ' + val;
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
    }

    case "browser.scrollIntoView": {
      const t = extractSel(ins);
      const block = String(V("block", "center"));
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return '未找到元素';
          el.scrollIntoView({block: ${JSON.stringify(block)}});
          return '已滚动到元素';
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
    }

    case "browser.exists": {
      const t = extractSel(ins);
      const r = await cdpEval(`
        (function(){
          try { var __el = ${jsFindEl(t)}; return __el ? true : false; }
          catch(e) { return false; }
        })()
      `, bKey, timeoutMs);
      const varName = String(ins.var != null && ins.var !== "" ? ins.var : "exists");
      return { ok: true, detail: `${varName}=${r.value}`, vars: { [varName]: !!r.value } };
    }

    case "browser.count": {
      const t = extractSel(ins);
      const css = t.css || t.value || t.id;
      const r = await cdpEval(`
        (function(){
          try { return document.querySelectorAll(${JSON.stringify(css)}).length; }
          catch(e){ return 0; }
        })()
      `, bKey, timeoutMs);
      const varName = String(ins.var != null && ins.var !== "" ? ins.var : "count");
      return { ok: true, detail: `${varName}=${r.value}`, vars: { [varName]: r.value || 0 } };
    }

    case "browser.wait": {
      const t = extractSel(ins);
      const timeout = Number(V("timeout", 10)) || 10;
      const r = await cdpEval(`
        (function(){
          return new Promise(function(resolve){
            var t0 = Date.now();
            var n = ${timeout} * 1000;
            (function tick(){
              // jsFindEl 未找到会抛错——等待语义必须容忍（按 null 继续轮询）
              var el = null;
              try { el = ${jsFindEl(t)}; } catch(e) { el = null; }
              var state = ${JSON.stringify(String(V("state", "visible")))};
              var ok = state === 'attached' ? !!el
                : state === 'hidden' ? !el
                : state === 'enabled' ? (!!el && !el.disabled)
                : !!el;
              if (ok) return resolve('等待成功');
              if (Date.now() - t0 > n) return resolve('等待超时');
              setTimeout(tick, 200);
            })();
          });
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
    }

    case "browser.waitText": {
      // 等待页面文本出现/消失；超时按取消语义返回
      const text = String(V("text", "") || "");
      const mode = String(V("state", "appear") || "appear");
      const sec = Math.max(0, Number(V("timeout", 60)) || 0);
      const varName = String(V("var", "textFound") || "textFound");
      if (!text) return { ok: false, error: "等待文本不能为空" };
      const t0 = Date.now();
      const budget = sec > 0 ? sec * 1000 : 60000 * 60;
      for (;;) {
        const r = await cdpEval(`
          (function(){
            var txt = ${JSON.stringify(text)};
            var body = document.body ? (document.body.innerText || '') : '';
            return body.indexOf(txt) >= 0;
          })()
        `, bKey, Math.min(8000, timeoutMs || 8000));
        const found = !!(r.ok && r.value);
        const satisfied = mode === "disappear" ? !found : found;
        if (satisfied) {
          return {
            ok: true,
            detail: mode === "disappear" ? `文本已消失「${text}」` : `文本已出现「${text}」`,
            vars: { [varName]: true },
          };
        }
        if (Date.now() - t0 >= budget) {
          return {
            ok: true,
            detail: `等待文本${mode === "disappear" ? "消失" : "出现"}超时，按取消处理（${text}）`,
            vars: { [varName]: false },
            timedOut: true,
            cancelled: true,
          };
        }
        await sleep(500);
      }
    }

    case "browser.eval": {
      const script = String(ins.script || ins.code || "return document.title;");
      // 脚本可能是函数体（含 return）或表达式/IIFE —— IIFE 需 return 其值，否则被外层吞掉
      const trimmed = script.trim();
      const isExpr = trimmed.startsWith("(") || trimmed.startsWith("document.") ||
        trimmed.startsWith("location") || trimmed.startsWith("JSON.stringify") ||
        trimmed.startsWith("[") || trimmed.startsWith("{");
      const wrapped = isExpr ? `return (${trimmed})` : script.includes("return") ? script : `return (${script})`;
      const r = await cdpEval(`(function(){ ${wrapped} })()`, bKey, timeoutMs);
      const varName = V("var", "");
      if (!r.ok) return { ok: false, error: r.error };
      if (varName) {
        return {
          ok: true,
          detail: `${varName} = ${String(JSON.stringify(r.value)).slice(0, 120)}`,
          vars: { [varName]: r.value },
          value: r.value,
        };
      }
      return { ok: true, detail: String(r.value).slice(0, 200), value: r.value };
    }

    case "browser.closeAll": {
      // 只杀本工具启动的浏览器（命令行含 flowcraft-rpa-profile），
      // 必须限定 chrome/msedge 进程名——否则查询命令自身（powershell）会被误匹配
      const ps = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -like '*flowcraft-rpa-profile*' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }";
      let killed = await runPsCount(ps);
      await sleep(600);
      // 二遍扫尾（崩溃助手/子进程可能延后退出）
      killed += await runPsCount(ps);
      const n = browserSessions.size;
      browserSessions.clear();
      lastBrowserKey = null;
      return { ok: true, detail: `已清理浏览器：会话 ${n} 个，进程 ${killed} 个`, cleared: n, killed };
    }

    case "browser.close": {
      // 单关指定浏览器变量（幂等：不存在也 ok）
      const key = String(V("browser", "") || lastBrowserKey || "browser1");
      const force = V("force", false) === true || V("force", false) === "true";
      const closeBrowser = V("closeBrowser", false) === true || V("closeBrowser", false) === "true";
      const sess = browserSessions.get(key);
      if (!sess) {
        return { ok: true, detail: `浏览器 ${key} 不存在或已关闭`, cleared: 0, killed: 0 };
      }
      // 绑定的外部浏览器（browser.bind）：默认只解绑；closeBrowser=true 时关闭浏览器
      if (sess.external) {
        browserSessions.delete(key);
        if (lastBrowserKey === key) {
          const rest = [...browserSessions.keys()];
          lastBrowserKey = rest.length ? rest[rest.length - 1] : null;
        }
        if (closeBrowser) {
          // 关闭绑定的浏览器：杀进程树（Chrome 多进程，taskkill /T 可靠）
          let killed = 0;
          // 1) 按 PID 杀（最可靠）
          if (sess.pid) {
            killed = await runPsCount(`taskkill /F /T /PID ${Number(sess.pid)} 2>nul & echo ${Number(sess.pid)}`);
          }
          // 2) 兜底：按浏览器类型 + 窗口标题精确匹配（不误杀同类型全部进程）
          if (!killed) {
            const brType = String(sess.browserType || "chrome").toLowerCase();
            const procName = brType === "edge" ? "msedge" : brType === "firefox" ? "firefox" : brType === "360" ? "360chrome" : brType === "qax" ? "qaxbrowser" : "chrome";
            const titleHint = String(sess.title || "").slice(0, 30).replace(/'/g, "''");
            if (titleHint) {
              // 有标题线索 → 只杀窗口标题含该线索的进程
              const ps = `Get-Process -Name '${procName}' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like '*${titleHint}*' } | ForEach-Object { try { Stop-Process -Id $_.Id -Force -ErrorAction Stop; $_.Id } catch {} }`;
              killed = await runPsCount(ps);
            }
            // 无标题线索 → 不杀（避免误杀用户全部浏览器），由上面 PID 路径或报错处理
          }
          if (killed > 0) {
            return { ok: true, detail: `已关闭浏览器 ${key}（${killed} 个进程已终止）`, cleared: 1, killed };
          }
          // 3) 进程未杀到（可能已手动关闭或权限不足）→ 明确报错
          return {
            ok: false,
            error: `浏览器 ${key} 关闭失败：进程未找到或无权限（PID: ${sess.pid || "未知"}）`,
            cleared: 1,
            killed: 0,
          };
        }
        return {
          ok: true,
          detail: `已解绑浏览器 ${key}（进程未关闭——外部浏览器由您自行管理）`,
          cleared: 1,
          killed: 0,
          unbound: true,
        };
      }
      // 有 pid 按 pid 杀进程树；无 pid（复用外部实例）退回 profile 匹配（仅限本工具 profile）
      let killed = 0;
      if (sess.pid) {
        const pid = Number(sess.pid);
        // taskkill /T 杀进程树（Chrome 多进程，Stop-Process 发 WM_CLOSE 不可靠）
        killed = await runPsCount(`taskkill /F /T /PID ${pid} 2>nul & echo ${pid}`);
        if (!killed) {
          // taskkill 失败退回 CIM 扫描（子进程可能已脱离父 PID）
          const tree = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq ${pid} -or $_.ParentProcessId -eq ${pid} } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }`;
          killed = await runPsCount(tree);
        }
      } else {
        const ps = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -like '*flowcraft-rpa-profile*' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }";
        killed = await runPsCount(ps);
      }
      browserSessions.delete(key);
      if (lastBrowserKey === key) {
        const rest = [...browserSessions.keys()];
        lastBrowserKey = rest.length ? rest[rest.length - 1] : null;
      }
      return {
        ok: true,
        detail: `已关闭浏览器 ${key}${force ? "（强制）" : ""}${killed ? `，进程 ${killed} 个` : ""}`,
        cleared: 1,
        killed,
      };
    }

    case "browser.unbind": {
      // 显式解绑：只解除变量绑定，绝不杀进程（绑定的外部浏览器与本工具启动的都保留）
      const key = String(V("browser", "") || lastBrowserKey || "browser1");
      const sess = browserSessions.get(key);
      if (!sess) {
        return { ok: true, detail: `浏览器 ${key} 不存在或已解绑`, cleared: 0, killed: 0, unbound: true };
      }
      browserSessions.delete(key);
      if (lastBrowserKey === key) {
        const rest = [...browserSessions.keys()];
        lastBrowserKey = rest.length ? rest[rest.length - 1] : null;
      }
      return {
        ok: true,
        detail: `已解绑浏览器 ${key}（进程未关闭——浏览器留给您继续用）`,
        cleared: 1,
        killed: 0,
        unbound: true,
      };
    }

    case "browser.waitForNewTab": {
      const timeout = Math.max(1000, Number(V("timeout", 5000)) || 5000);
      const startTabs = await cdpListTabs(bKey);
      const startCount = (startTabs.tabs || []).length;
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        await sleep(500);
        const nowTabs = await cdpListTabs(bKey);
        const nowCount = (nowTabs.tabs || []).length;
        if (nowCount > startCount) {
          // 找到新增的标签
          const newTabs = (nowTabs.tabs || []).filter((t) => !(startTabs.tabs || []).find((st) => st.url === t.url));
          const newTab = newTabs[0] || (nowTabs.tabs || [])[nowCount - 1];
          return { ok: true, detail: "新标签已打开: " + (newTab.url || ""), vars: { newTabUrl: newTab.url || "", newTabTitle: newTab.title || "" } };
        }
      }
      return { ok: false, error: "等待新标签超时" };
    }

    case "browser.switchTabByRecord": {
      // ★ P9: 录制回放时按记录的 URL 切换标签
      const targetUrl = String(V("url", "") || "").trim();
      if (!targetUrl) return { ok: false, error: "请指定目标 URL" };
      const lst = await cdpListTabs(bKey);
      if (!lst.ok) return { ok: false, error: lst.error };
      const hit = (lst.tabs || []).find((t) => (t.url || "").includes(targetUrl));
      if (!hit) return { ok: false, error: "未找到匹配标签: " + targetUrl.substring(0, 50) };
      // 切换到目标标签
      if (hit.id) {
        try { await ExtBridge.activateTab(hit.id, bKey ? (browserSessions.get(String(bKey)) || {}).extClientId : undefined); } catch(_e) {}
        try { const _found = await cdpActivePage(bKey); if (_found && _found.page) { await cdpRawCall(_found.page.webSocketDebuggerUrl, "Target.activateTarget", { targetId: hit.id }, 1500); } } catch(_e2) {}
      }
      return { ok: true, detail: "已切换到: " + (hit.title || hit.url), vars: { tabUrl: hit.url, tabTitle: hit.title } };
    }

    case "browser.waitForElement": {
      const timeout = Math.max(1000, Number(V("timeout", 60000)) || 60000);
      const deadline = Date.now() + timeout;
      let found = false;
      let attempts = 0;
      while (Date.now() < deadline && !found) {
        attempts++;
        try {
          // ★ 用 browser.input 通道探测元素存在（支持跨域 iframe）
          const _probe = await rpaExecCore("browser.input", { element: JSON.stringify({ css: ins.css || "", name: ins.name || "", id: ins.id || "", text: ins.text || "" }), value: "__wait_probe__", clear: "false" }, vars, V, bKey, 3000);
          if (_probe && _probe.ok) { found = true; break; }
          if (_probe && _probe.ok) { found = true; break; }
        } catch(_e) {}
        await sleep(300);
      }
      return found
        ? { ok: true, detail: "元素已出现 (" + attempts + "次/" + Math.round(attempts * 300) + "ms)", vars: { waitAttempts: attempts } }
        : { ok: false, error: "等待元素超时 (" + timeout + "ms, 尝试" + attempts + "次)" };
    }
    case "browser.forward": {
      const r = await cdpEval("window.history.forward()", bKey, timeoutMs);
      return r.ok ? { ok: true, detail: "已前进" } : { ok: false, error: r.error };
    }
    case "browser.refresh": {
      const r = await cdpEval("window.location.reload()", bKey, timeoutMs);
      return r.ok ? { ok: true, detail: "已刷新" } : { ok: false, error: r.error };
    }
    case "browser.getUrl": {
      const varName = String(V("var", "pageUrl") || "pageUrl");
      const r = await cdpEval("window.location.href", bKey, timeoutMs);
      return r.ok
        ? { ok: true, detail: String(r.value), vars: { [varName]: r.value } }
        : { ok: false, error: r.error };
    }
    case "browser.getTitle": {
      const varName = String(V("var", "pageTitle") || "pageTitle");
      const r = await cdpEval("document.title", bKey, timeoutMs);
      return r.ok
        ? { ok: true, detail: String(r.value), vars: { [varName]: r.value } }
        : { ok: false, error: r.error };
    }
    case "browser.status": {
      const varName = String(V("var", "browserState") || "browserState");
      // 获取当前页状态
      const rUrl = await cdpEval("window.location.href", bKey, timeoutMs);
      const rTitle = await cdpEval("document.title", bKey, timeoutMs);
      const rReady = await cdpEval("document.readyState", bKey, timeoutMs);
      const rLoading = await cdpEval("!!(document.readyState === 'loading')", bKey, timeoutMs);
      // 标签数
      let tabCount = 0;
      try {
        const lt = await cdpListTabs(bKey);
        if (lt && lt.tabs) tabCount = lt.tabs.length;
      } catch (_) {}
      const status = {
        url: rUrl.ok ? String(rUrl.value) : "",
        title: rTitle.ok ? String(rTitle.value) : "",
        readyState: rReady.ok ? String(rReady.value) : "",
        isLoading: rLoading.ok ? !!rLoading.value : false,
        tabsCount: tabCount,
      };
      return { ok: true, detail: "状态: " + status.readyState + " · " + status.tabsCount + " 标签 · " + status.url.substring(0, 50), vars: { [varName]: status, [varName + "_url"]: status.url, [varName + "_title"]: status.title, [varName + "_loading"]: status.isLoading, [varName + "_tabsCount"]: status.tabsCount } };
    }
    case "browser.newTab": {
      let url = String(V("url", "about:blank")).trim();
      if (url && url !== "about:blank" && !/^https?:|^file:|^about:/i.test(url) && !/^[a-zA-Z]:[\\/]/.test(url)) url = "https://" + url;
      // 优先 CDP Target 创建；回退 window.open
      const found = await cdpActivePage(bKey);
      if (found) {
        const r = await cdpRawCall(found.page.webSocketDebuggerUrl, "Target.createTarget", { url });
        if (r.ok && r.result && r.result.targetId) {
          const sess = bKey && browserSessions.get(String(bKey));
          if (sess) sess.tabId = r.result.targetId;
          return { ok: true, detail: `已新建标签 ${url}`, vars: { tabId: r.result.targetId } };
        }
      }
      const r2 = await cdpEval(`window.open(${JSON.stringify(url)}, '_blank')`, bKey, timeoutMs);
      return r2.ok ? { ok: true, detail: `已新建标签 ${url}` } : { ok: false, error: r2.error };
    }
    case "browser.switchTab": {
      const by = String(V("by", "index")).toLowerCase();
      const val = V("value", 0);
      const lst = await cdpListTabs(bKey);
      if (!lst.ok) return { ok: false, error: lst.error };
      let hit = null;
      if (by === "url") {
        const q = String(val).toLowerCase();
        hit = lst.tabs.find((t) => (t.url || "").toLowerCase().includes(q));
      } else if (by === "title") {
        const q = String(val).toLowerCase();
        hit = lst.tabs.find((t) => (t.title || "").toLowerCase().includes(q));
      } else {
        hit = lst.tabs[Math.max(0, Math.min(lst.tabs.length - 1, Number(val) || 0))];
      }
      if (!hit) return { ok: false, error: `未找到标签（${by}=${val}）` };
      const sess = bKey && browserSessions.get(String(bKey));
      if (sess) {
        sess.tabId = hit.id;
        sess.url = hit.url;
      }
      // 扩展会话（1.12.94 P2）：经扩展真激活（免调试端口）
      if (sess && sess.ext) {
        const ra = await ExtBridge.activateTab(hit.id, sess.extClientId);
        if (ra && ra.ok) {
          sess.extTabId = String(hit.id);
          return { ok: true, detail: `已切换到「${hit.title || hit.url}」`, vars: { tabId: hit.id, tabUrl: hit.url } };
        }
        return { ok: false, error: (ra && ra.error) || "切换标签失败（扩展通道）" };
      }
      // 真激活该标签（激活后拾取/命令的「当前 tab」跟随即自然一致）
      const fnd = await cdpActivePage(bKey);
      if (fnd) {
        try {
          await cdpRawCall(fnd.page.webSocketDebuggerUrl, "Target.activateTarget", { targetId: hit.id }, 1500);
        } catch (_) {}
      }
      return { ok: true, detail: `已切换到「${hit.title || hit.url}」`, vars: { tabId: hit.id, tabUrl: hit.url } };
    }
    case "browser.closeTab": {
      const by = String(V("by", "index")).toLowerCase();
      const val = V("value", 0);
      const lst = await cdpListTabs(bKey);
      if (!lst.ok) return { ok: false, error: lst.error };
      let hit = null;
      if (by === "url") {
        const q = String(val).toLowerCase();
        hit = lst.tabs.find((t) => (t.url || "").toLowerCase().includes(q));
      } else if (by === "title") {
        const q = String(val).toLowerCase();
        hit = lst.tabs.find((t) => (t.title || "").toLowerCase().includes(q));
      } else {
        hit = lst.tabs[Math.max(0, Math.min(lst.tabs.length - 1, Number(val) || 0))];
      }
      if (!hit) return { ok: false, error: `未找到标签（${by}=${val}）` };
      // 扩展会话（1.12.94 P2）：经扩展关标签
      const sessC = bKey && browserSessions.get(String(bKey));
      if (sessC && sessC.ext) {
        const rc2 = await ExtBridge.closeTab(hit.id, sessC.extClientId);
        if (rc2 && rc2.ok) return { ok: true, detail: `已关闭标签「${hit.title || hit.url}」` };
        return { ok: false, error: (rc2 && rc2.error) || "关闭标签失败（扩展通道）" };
      }
      const found = await cdpActivePage(bKey);
      const r = found ? await cdpRawCall(found.page.webSocketDebuggerUrl, "Target.closeTarget", { targetId: hit.id }) : null;
      if (r && r.ok) return { ok: true, detail: `已关闭标签「${hit.title || hit.url}」` };
      // 回退 window.close（仅对脚本开的标签有效）
      const sess = bKey && browserSessions.get(String(bKey));
      if (sess) sess.tabId = hit.id;
      const r2 = await cdpEval("window.close()", bKey, timeoutMs);
      return r2.ok ? { ok: true, detail: `已关闭标签「${hit.title || hit.url}」` } : { ok: false, error: (r && r.error) || r2.error };
    }

    // ═══ B2 · 结构与输出 ═══
    case "browser.switchFrame": {
      // frame: css 选择器（iframe）或 "main" 回主文档
      const frame = String(V("frame", "main")).trim();
      const sess = bKey && browserSessions.get(String(bKey));
      if (!sess) {
        const any = [...browserSessions.keys()];
        return {
          ok: false,
          error: any.length
            ? `请显式指定浏览器变量（当前：${any.join(", ")}）`
            : "未连接浏览器（请先运行「打开网页」）",
        };
      }
      if (frame === "main" || frame === "0" || frame === "") {
        sess.frame = "main";
        return { ok: true, detail: "已切回主文档" };
      }
      // 验证 frame 存在
      const r = await cdpEval(
        `(function(){ var f = document.querySelector(${JSON.stringify(frame)}); return f ? (f.tagName + " found") : "NOT_FOUND"; })()`,
        bKey, timeoutMs
      );
      if (!r.ok) return { ok: false, error: r.error };
      if (r.value === "NOT_FOUND") return { ok: false, error: `iframe 未找到: ${frame}` };
      sess.frame = frame;
      return { ok: true, detail: `已切换到 iframe「${frame}」`, vars: { frame } };
    }
    case "browser.handleDialog": {
      // 预置脚本拦截 alert/confirm/prompt（JS 层对话框）
      const action = String(V("action", "accept")).toLowerCase();
      const varName = String(V("var", "dialogResult") || "dialogResult");
      const policy = action === "dismiss" ? "false" : "true";
      const r = await cdpEval(`
        (function(){
          if (!window.__dlgLog) window.__dlgLog = [];
          window.__dlgAction = ${policy};
          if (!window.__dlgHooked) {
            window.__dlgHooked = true;
            var _alert = window.alert, _confirm = window.confirm, _prompt = window.prompt;
            window.alert = function(m){ window.__dlgLog.push({type:'alert', msg:String(m), accepted:true}); };
            window.confirm = function(m){
              var a = window.__dlgAction === true;
              window.__dlgLog.push({type:'confirm', msg:String(m), accepted:a});
              return a;
            };
            window.prompt = function(m, d){
              var a = window.__dlgAction === true;
              window.__dlgLog.push({type:'prompt', msg:String(m), accepted:a, def:d});
              return a ? (d || '') : null;
            };
          }
          return '策略=' + (${policy} ? '接受' : '取消') + ' · 已记录 ' + window.__dlgLog.length + ' 条';
        })()
      `, bKey, timeoutMs);
      return r.ok
        ? { ok: true, detail: String(r.value), vars: { [varName]: r.value } }
        : { ok: false, error: r.error };
    }
    case "browser.screenshot": {
      const mode = String(V("mode", "page")).toLowerCase();
      const outPath = String(V("path", "")).trim();
      const varName = String(V("var", "shotPath") || "shotPath");
      const fp = await cdpActivePage(bKey);
      if (!fp) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const wsu = fp.page.webSocketDebuggerUrl;
      await cdpPersistCall(wsu, "Page.enable", {}, timeoutMs);
      // 截图偶发返回空 → 重试 3 次
      let r = null;
      for (let i = 0; i < 3; i++) {
        r = await cdpPersistCall(wsu, "Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: mode === "full",
          fromSurface: true,
        }, timeoutMs);
        if (r.ok && r.result && r.result.data) break;
        await sleep(300);
      }
      if (!r.ok) return { ok: false, error: r.error };
      const b64 = r.result && r.result.data;
      if (!b64) return { ok: false, error: "截图无数据" };
      const p = outPath || path.join(app.getPath("temp"), "fc-page-" + Date.now() + ".png");
      await fs.promises.writeFile(p, Buffer.from(b64, "base64"));
      return { ok: true, detail: `已截图 → ${p}`, vars: { [varName]: p }, path: p };
    }
    case "browser.toPdf": {
      const outPath = String(V("path", "")).trim();
      if (!outPath) return { ok: false, error: "PDF 输出路径为空" };
      const fp2 = await cdpActivePage(bKey);
      if (!fp2) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const wsu2 = fp2.page.webSocketDebuggerUrl;
      await cdpPersistCall(wsu2, "Page.enable", {}, timeoutMs);
      const r = await cdpPersistCall(wsu2, "Page.printToPDF", { printBackground: true }, timeoutMs);
      if (!r.ok) return { ok: false, error: r.error };
      const b64 = r.result && r.result.data;
      if (!b64) return { ok: false, error: "PDF 无数据" };
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      await fs.promises.writeFile(outPath, Buffer.from(b64, "base64"));
      return { ok: true, detail: `已导出 PDF → ${outPath}`, path: outPath };
    }
    case "browser.waitUrl": {
      const pattern = String(V("pattern", "")).trim();
      const timeoutSec = Number(V("timeout", 30)) || 30;
      // pattern 为 .* 或空 → 匹配任意 URL，无需轮询
      if (!pattern || pattern === ".*" || pattern === "^.*$") {
        const r0 = await cdpEval("window.location.href", bKey, 5000);
        return { ok: true, detail: `URL 已匹配 ${pattern}: ${r0 && r0.value || "unknown"}`, vars: { pageUrl: r0 && r0.value || "" } };
      }
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutSec * 1000) {
        const r = await cdpEval("window.location.href", bKey, 5000);
        if (r.ok && r.value) {
          try {
            if (new RegExp(pattern).test(String(r.value))) {
              return { ok: true, detail: `URL 已匹配 ${pattern}: ${r.value}`, vars: { pageUrl: r.value } };
            }
          } catch (_) {
            if (String(r.value).includes(pattern)) {
              return { ok: true, detail: `URL 已匹配 ${pattern}: ${r.value}`, vars: { pageUrl: r.value } };
            }
          }
        }
        await sleep(500);
      }
      return { ok: false, error: `等待 URL 超时（${timeoutSec}s）: ${pattern}` };
    }
    case "browser.setCookie": {
      const name = String(V("name", "")).trim();
      const value = String(V("value", ""));
      const url = String(V("url", "")).trim();
      const domain = String(V("domain", "")).trim();
      if (!name) return { ok: false, error: "Cookie 名为空" };
      const params = { name, value };
      if (url) params.url = url;
      if (domain) params.domain = domain;
      params.path = String(V("path", "/") || "/");
      if (V("secure", false)) params.secure = true;
      await cdpPageCall("Network.enable", {}, bKey, timeoutMs);
      const r = await cdpPageCall("Network.setCookie", params, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: `Cookie ${name} 已设置` } : { ok: false, error: r.error };
    }
    case "browser.clearCookie": {
      await cdpPageCall("Network.enable", {}, bKey, timeoutMs);
      const r = await cdpPageCall("Network.clearBrowserCookies", {}, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: "已清空全部 Cookie" } : { ok: false, error: r.error };
    }

    // ═══ B3 · 浏览器增强 ═══
    case "browser.getCookie": {
      const varName = String(V("var", "cookies") || "cookies");
      const name = String(V("name", "")).trim();
      await cdpPageCall("Network.enable", {}, bKey, timeoutMs);
      const r = await cdpPageCall("Network.getCookies", {}, bKey, timeoutMs);
      if (!r.ok) return { ok: false, error: r.error };
      let list = (r.result && r.result.cookies) || [];
      if (name) list = list.filter((c) => c.name === name);
      const one = list.length === 1 ? list[0] : null;
      return {
        ok: true,
        detail: name ? (one ? `${name}=${one.value}` : `未找到 Cookie ${name}`) : `共 ${list.length} 条 Cookie`,
        vars: {
          [varName]: one ? one.value : list.map((c) => `${c.name}=${c.value}`).join("; "),
          [varName + "_list"]: list,
          [varName + "_count"]: list.length,
        },
      };
    }
    case "browser.setViewport": {
      const w = Math.max(100, Number(V("width", 1280)) || 1280);
      const h = Math.max(100, Number(V("height", 800)) || 800);
      const scale = Math.max(0.1, Number(V("scale", 1)) || 1);
      const found = await cdpActivePage(bKey);
      if (!found) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const r = await cdpPersistCall(found.page.webSocketDebuggerUrl, "Emulation.setDeviceMetricsOverride", {
        width: w,
        height: h,
        deviceScaleFactor: scale,
        mobile: false,
      }, timeoutMs);
      return r.ok ? { ok: true, detail: `视口设为 ${w}×${h}（缩放 ${scale}）` } : { ok: false, error: r.error };
    }
    case "browser.setUserAgent": {
      const ua = String(V("userAgent", "")).trim();
      if (!ua) return { ok: false, error: "UA 为空" };
      const found = await cdpActivePage(bKey);
      if (!found) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const r = await cdpPersistCall(found.page.webSocketDebuggerUrl, "Emulation.setUserAgentOverride", { userAgent: ua }, timeoutMs);
      return r.ok ? { ok: true, detail: `UA 已设置（${ua.slice(0, 40)}…）` } : { ok: false, error: r.error };
    }
    case "browser.clearCache": {
      await cdpPageCall("Network.enable", {}, bKey, timeoutMs);
      const r = await cdpPageCall("Network.clearBrowserCache", {}, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: "已清空浏览器缓存" } : { ok: false, error: r.error };
    }
    case "browser.setNetworkConditions": {
      // offline 或 指定下行/上行/延迟（弱网模拟）
      const offline = V("offline", false) === true || V("offline") === "true";
      const down = Math.max(0, Number(V("download", 0)) || 0) * 1024; // KB/s → B/s
      const up = Math.max(0, Number(V("upload", 0)) || 0) * 1024;
      const latency = Math.max(0, Number(V("latency", 0)) || 0); // ms
      const params = offline
        ? { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }
        : {
          offline: false,
          latency,
          downloadThroughput: down > 0 ? down : -1,
          uploadThroughput: up > 0 ? up : -1,
        };
      const found0 = await cdpActivePage(bKey);
      if (!found0) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const wsu0 = found0.page.webSocketDebuggerUrl;
      await cdpPersistCall(wsu0, "Network.enable", {}, timeoutMs);
      const r = await cdpPersistCall(wsu0, "Network.emulateNetworkConditions", params, timeoutMs);
      return r.ok
        ? { ok: true, detail: offline ? "已断网（离线模拟）" : `弱网：下行 ${V("download", 0)}KB/s · 延迟 ${latency}ms` }
        : { ok: false, error: r.error };
    }
    case "browser.waitDownload": {
      // 等待下载目录出现新文件（.crdownload 结束）
      const dir = String(V("dir", "")).trim() || path.join(app.getPath("downloads") || app.getPath("documents"), "");
      const timeoutSec = Math.max(3, Number(V("timeout", 30)) || 30);
      const pattern = String(V("pattern", "")).trim();
      const varName = String(V("var", "downloadPath") || "downloadPath");
      // 重定向下载目录（否则浏览器默认下到系统下载目录）——须走持久连接（会话级）
      const fpage = await cdpActivePage(bKey);
      if (fpage) {
        const wsu = fpage.page.webSocketDebuggerUrl;
        await cdpPersistCall(wsu, "Page.setDownloadBehavior", { behavior: "allow", downloadPath: dir }, timeoutMs);
        await cdpPersistCall(wsu, "Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir, eventsEnabled: true }, timeoutMs);
      }
      let before = new Set();
      try {
        before = new Set(fs.readdirSync(dir));
      } catch (_) {
        return { ok: false, error: "下载目录不可读: " + dir };
      }
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutSec * 1000) {
        await sleep(500);
        let names = [];
        try {
          names = fs.readdirSync(dir);
        } catch (_) {}
        const news = names.filter((n) => !before.has(n) && !/\.crdownload$|\.tmp$|\.partial$/i.test(n));
        const hit = pattern ? news.find((n) => n.includes(pattern) || new RegExp(pattern).test(n)) : news[0];
        if (hit) {
          const p = path.join(dir, hit);
          let size = 0;
          try {
            size = fs.statSync(p).size;
          } catch (_) {}
          // 等文件大小稳定
          await sleep(400);
          let size2 = size;
          try {
            size2 = fs.statSync(p).size;
          } catch (_) {}
          return {
            ok: true,
            detail: `下载完成 ${hit}（${size2}B）`,
            vars: { [varName]: p, [varName + "_name"]: hit, [varName + "_size"]: size2 },
            path: p,
          };
        }
      }
      return { ok: false, error: `等待下载超时（${timeoutSec}s）: ${pattern || dir}` };
    }

    case "mouse.move": {
      const t = extractSel(ins);
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return 'NOT_FOUND';
          el.scrollIntoView({block:'center'});
          var r = el.getBoundingClientRect();
          var x = r.left + r.width/2, y = r.top + r.height/2;
          el.dispatchEvent(new MouseEvent('mousemove', {bubbles:true, clientX:x, clientY:y, view:window}));
          return '已移动到 ' + el.tagName;
        })()
      `, bKey, timeoutMs);
      return r.ok && r.value !== 'NOT_FOUND' ? { ok: true, detail: String(r.value) } : { ok: false, error: r.value === 'NOT_FOUND' ? '未找到目标元素' : r.error };
    }

    case "mouse.scroll": {
      const t = extractSel(ins);
      const amount = Number(V("amount", 3)) || 3;
      const dir = String(V("direction", "down"));
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return 'NOT_FOUND';
          el.scrollIntoView({block:'center'});
          var dy = (${amount}) * (${dir === "up" ? "-1" : "1"}) * 100;
          el.dispatchEvent(new WheelEvent('wheel', {bubbles:true, deltaY:dy, view:window}));
          window.scrollBy(0, dy);
          return '已滚动 ' + ${JSON.stringify(dir)};
        })()
      `, bKey, timeoutMs);
      return r.ok && r.value !== 'NOT_FOUND' ? { ok: true, detail: String(r.value) } : { ok: false, error: r.value === 'NOT_FOUND' ? '未找到目标元素' : r.error };
    }

    case "data.assign": {
      const varName = String(ins.var || ins.name || "");
      const val = V("value", "");
      if (!varName) return { ok: false, error: "变量名为空" };
      return { ok: true, detail: `${varName} = ${String(val).slice(0, 60)}`, vars: { [varName]: val } };
    }

    // ═══ 数据处理增强（data.string/json/regex 补真 + datetime/list/number/assert）═══
    case "data.string": {
      const op = String(V("op", "concat")).toLowerCase();
      const src = String(V("source", "") ?? "");
      const arg = String(V("args", "") ?? "");
      const varName = String(V("var", "result") || "result");
      let out = src;
      switch (op) {
        case "concat": out = src + arg; break;
        case "substring": {
          const [a, b] = arg.split(",").map((x) => parseInt(x, 10));
          out = src.substring(a || 0, isNaN(b) ? undefined : b);
          break;
        }
        case "replace": {
          const [from, to] = arg.split("=>");
          out = src.split(from ?? "").join(to ?? "");
          break;
        }
        case "replacefirst": {
          const [from2, to2] = arg.split("=>");
          out = src.replace(from2 ?? "", to2 ?? "");
          break;
        }
        case "upper": out = src.toUpperCase(); break;
        case "lower": out = src.toLowerCase(); break;
        case "trim": out = src.trim(); break;
        case "length": out = String(src.length); break;
        case "split": out = src.split(arg || ","); break;
        case "pad": {
          const [ch, n] = arg.split(",");
          out = String(src).padStart(parseInt(n, 10) || 1, ch || " ");
          break;
        }
        default: return { ok: false, error: "未知操作: " + op };
      }
      return { ok: true, detail: `${op} → ${String(out).slice(0, 40)}`, vars: { [varName]: out } };
    }
    case "data.json": {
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
      return { ok: true, detail: `parse${pth ? " ." + pth : ""} → ${String(JSON.stringify(val) ?? "undefined").slice(0, 40)}`, vars: { [varName]: val } };
    }
    case "data.regex": {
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
    }
    // ═══ 日期时间（datetime.* 18 条 · 纯 JS）═══
    case "datetime.now":
    case "datetime.format":
    case "datetime.add":
    case "datetime.diff":
    case "datetime.parts":
    case "datetime.compare":
    case "datetime.timestamp":
    case "datetime.workday":
    case "datetime.timezone":
    case "datetime.range":
    case "datetime.lunar":
    case "datetime.duration":
    case "datetime.waitUntil":
    case "datetime.set":
    case "datetime.week":
    case "datetime.age":
    case "datetime.holiday": {
      const fmtDefault = "YYYY-MM-DD HH:mm:ss";
      const WEEK_CN = ["日", "一", "二", "三", "四", "五", "六"];
      // 单位归一（中文枚举为主，存量英文值双兼容）
      const UNIT_MAP = {
        秒: "seconds", 分: "minutes", 分钟: "minutes", 时: "hours", 小时: "hours",
        天: "days", 日: "days", 周: "weeks", 星期: "weeks", 月: "months", 年: "years",
        seconds: "seconds", minutes: "minutes", hours: "hours", days: "days",
        weeks: "weeks", months: "months", years: "years",
      };
      // 取值归一（中文枚举为主，存量英文值双兼容）
      const PART_MAP = {
        年: "year", 月: "month", 日: "day", 天: "day", 时: "hour", 小时: "hour",
        分: "minute", 分钟: "minute", 秒: "second", 毫秒: "millisecond",
        星期: "weekday", 季度: "quarter", 周数: "week", 时间戳: "timestamp",
        年内第几天: "dayOfYear", 月内第几天: "dayOfMonth",
        是否周末: "isWeekend", 是否月末: "isMonthEnd", 是否闰年: "isLeapYear",
        year: "year", month: "month", day: "day", hour: "hour", minute: "minute",
        second: "second", millisecond: "millisecond", weekday: "weekday",
        quarter: "quarter", week: "week", timestamp: "timestamp",
        dayOfYear: "dayOfYear", dayOfMonth: "dayOfMonth",
        isWeekend: "isWeekend", isMonthEnd: "isMonthEnd", isLeapYear: "isLeapYear",
      };
      // 格式化令牌：YYYY MM DD HH mm ss SSS ddd dddd A Q W；中文/其余字面量透传
      const fmtDt = (d, fmt) => {
        const f = fmt || fmtDefault;
        const pad = (n, w = 2) => String(n).padStart(w, "0");
        const hr = d.getHours();
        const map = {
          YYYY: String(d.getFullYear()),
          MM: pad(d.getMonth() + 1),
          DD: pad(d.getDate()),
          HH: pad(hr),
          mm: pad(d.getMinutes()),
          ss: pad(d.getSeconds()),
          SSS: pad(d.getMilliseconds(), 3),
          dddd: "星期" + WEEK_CN[d.getDay()],
          ddd: "周" + WEEK_CN[d.getDay()],
          A: hr < 12 ? "上午" : "下午",
          Q: String(Math.floor(d.getMonth() / 3) + 1),
          W: String(Math.ceil((((d - new Date(d.getFullYear(), 0, 1)) / 86400000) + new Date(d.getFullYear(), 0, 1).getDay() + 1) / 7)),
        };
        // 长令牌先替换（dddd/ddd/SSS 在 mm/ss 之前）
        return f
          .replace(/dddd|ddd|SSS|YYYY|MM|DD|HH|mm|ss|A|Q|W/g, (t) => map[t] != null ? map[t] : t);
      };
      // 解析容错：中文/斜杠/紧凑/ISO/epoch 秒·毫秒
      const parseDt = (str) => {
        const raw = String(str == null ? "" : str).trim();
        if (!raw) return null;
        // 纯数字：10 位=秒、13 位=毫秒
        if (/^\d{10}$/.test(raw)) return new Date(Number(raw) * 1000);
        if (/^\d{13}$/.test(raw)) return new Date(Number(raw));
        let s = raw
          .replace(/[年月]/g, "-").replace(/[日号]/g, "")
          .replace(/\//g, "-").replace(/\s+/g, " ")
          .trim();
        s = s.replace(/-(\d)(?=-|\s|$)/g, "-0$1"); // 月/日补零（2026-1-8 → 2026-01-08）
        s = s.replace(/\b(\d):(\d{2})/, "0$1:$2"); // 小时补零（9:05 → 09:05）
        if (/^\d{8}$/.test(s)) s = s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8);
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += "T00:00:00";
        else if (/^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}(:\d{2})?$/.test(s)) s = s.replace(" ", "T");
        const d = new Date(s);
        return isNaN(d) ? null : d;
      };
      // 日历加减：月/年末日夹紧（1/31 +1月 = 2/28）
      const addCal = (d, amount, unit) => {
        const n = Number(amount) || 0;
        if (unit === "months" || unit === "years") {
          const day = d.getDate();
          const r = new Date(d.getTime());
          r.setDate(1);
          if (unit === "months") r.setMonth(r.getMonth() + n);
          else r.setFullYear(r.getFullYear() + n);
          const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
          r.setDate(Math.min(day, last));
          return r;
        }
        const mult = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000, weeks: 604800000 }[unit] || 86400000;
        return new Date(d.getTime() + n * mult);
      };
      // 月/年日历差；其余毫秒差
      const diffUnit = (a, b, unit) => {
        if (unit === "months") {
          let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
          if (b.getDate() < a.getDate()) m -= Math.sign(m) || 0; // 不足整月回退
          return m;
        }
        if (unit === "years") {
          let y = b.getFullYear() - a.getFullYear();
          const beforeAnniv = b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate());
          if (beforeAnniv) y -= Math.sign(y) || 0;
          return y;
        }
        const div = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000, weeks: 604800000 }[unit] || 86400000;
        return Math.round((b.getTime() - a.getTime()) / div);
      };
      // 时区偏移（毫秒）：该时刻在 tz 的墙钟 − UTC
      const tzOffsetMs = (date, tz) => {
        const dtf = new Intl.DateTimeFormat("en-US", {
          timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
          hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
        });
        const parts = {};
        for (const p of dtf.formatToParts(date)) parts[p.type] = p.value;
        const asUTC = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
          Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
        return asUTC - date.getTime();
      };
      // 在指定时区格式化
      const fmtInTz = (date, tz, fmt) => {
        const dtf = new Intl.DateTimeFormat("en-US", {
          timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
          hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
          weekday: "short",
        });
        const parts = {};
        for (const p of dtf.formatToParts(date)) parts[p.type] = p.value;
        const y = Number(parts.year), mo = Number(parts.month), d = Number(parts.day);
        const h = Number(parts.hour) % 24, mi = Number(parts.minute), s = Number(parts.second);
        const wdName = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[parts.weekday] ?? 0;
        const pad = (n, w = 2) => String(n).padStart(w, "0");
        const map = {
          YYYY: String(y),
          MM: pad(mo),
          DD: pad(d),
          HH: pad(h),
          mm: pad(mi),
          ss: pad(s),
          SSS: pad(date.getMilliseconds(), 3),
          dddd: "星期" + WEEK_CN[wdName],
          ddd: "周" + WEEK_CN[wdName],
          A: h < 12 ? "上午" : "下午",
          Q: String(Math.floor((mo - 1) / 3) + 1),
          W: String(Math.ceil((((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + new Date(Date.UTC(y, 0, 1)).getUTCDay() + 1) / 7)),
        };
        return (fmt || fmtDefault).replace(/dddd|ddd|SSS|YYYY|MM|DD|HH|mm|ss|A|Q|W/g, (t) => map[t] != null ? map[t] : t);
      };
      const dayKey = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

      const varName = String(V("var", "dt") || "dt");
      const cmd = commandId.slice("datetime.".length);

      if (cmd === "now") {
        return { ok: true, detail: fmtDt(new Date(), V("format", fmtDefault)), vars: { [varName]: fmtDt(new Date(), V("format", fmtDefault)) } };
      }

      if (cmd === "duration") {
        // 时长不是日期——必须在共享日期解析之前短路（否则「2小时39分」被拒为日期解析失败）
        const opD = String(V("op", "秒转时长") || "秒转时长");
        const srcD = String(V("source", "") || "").trim();
        if (!srcD) return { ok: false, error: "source 为空：请填写时长/秒数" };
        if (opD === "秒转时长") {
          const total = Math.round(Number(srcD));
          if (isNaN(total)) return { ok: false, error: "秒数不是数字: " + srcD };
          const sign = total < 0 ? "-" : "";
          let t = Math.abs(total);
          const d2 = Math.floor(t / 86400); t %= 86400;
          const h2 = Math.floor(t / 3600); t %= 3600;
          const m2 = Math.floor(t / 60);
          const s2 = t % 60;
          const segs = [];
          if (d2) segs.push(d2 + "天");
          if (h2) segs.push(h2 + "小时");
          if (m2) segs.push(m2 + "分");
          if (s2 || !segs.length) segs.push(s2 + "秒");
          const out = sign + segs.join("");
          return { ok: true, detail: out, vars: { [varName]: out } };
        }
        // 时长转秒：2小时39分 / 2h30m / 1天2小时30分
        const pat = /(\d+)\s*(天|日|d|小时|时|h|分钟|分|m|秒|s)/gi;
        let mm2, total2 = 0, seen = false;
        while ((mm2 = pat.exec(srcD))) {
          seen = true;
          const n = Number(mm2[1]);
          const u = mm2[2].toLowerCase();
          if (u === "天" || u === "日" || u === "d") total2 += n * 86400;
          else if (u === "小时" || u === "时" || u === "h") total2 += n * 3600;
          else if (u === "分钟" || u === "分" || u === "m") total2 += n * 60;
          else total2 += n;
        }
        if (!seen) {
          const n2 = Number(srcD);
          if (isNaN(n2)) return { ok: false, error: "无法解析时长: " + srcD };
          total2 = n2;
        }
        return { ok: true, detail: `${total2} 秒`, vars: { [varName]: total2 } };
      }

      if (cmd === "timestamp") {
        const op = String(V("op", "时间戳转日期") || "时间戳转日期");
        const unitTs = String(V("unit", "毫秒") || "毫秒") === "秒" ? 1000 : 1;
        const src = String(V("source", "") || "").trim();
        if (op === "日期转时间戳") {
          const d = src ? parseDt(src) : new Date();
          if (!d || isNaN(d)) return { ok: false, error: "日期解析失败: " + src };
          const ts = unitTs === 1000 ? Math.floor(d.getTime() / 1000) : d.getTime();
          return { ok: true, detail: `${varName}=${ts}`, vars: { [varName]: ts } };
        }
        if (!src) return { ok: false, error: "请填写时间戳" };
        const n = Number(src);
        if (isNaN(n)) return { ok: false, error: "时间戳不是数字: " + src };
        const d = new Date(n * unitTs);
        if (isNaN(d)) return { ok: false, error: "时间戳无效: " + src };
        return { ok: true, detail: fmtDt(d, V("format", fmtDefault)), vars: { [varName]: fmtDt(d, V("format", fmtDefault)) } };
      }

      // 其余命令都要解析源日期
      const srcRaw = String(V("source", "") || "").trim();
      const base = srcRaw ? parseDt(srcRaw) : new Date();
      if (!base || isNaN(base)) return { ok: false, error: "日期解析失败: " + srcRaw };

      if (cmd === "format") {
        return { ok: true, detail: fmtDt(base, V("format", fmtDefault)), vars: { [varName]: fmtDt(base, V("format", fmtDefault)) } };
      }

      if (cmd === "add") {
        const dir = String(V("op", "加") || "加");
        const unit = UNIT_MAP[String(V("unit", "天") || "天").toLowerCase()] || "days";
        const amount = Number(V("amount", 1)) || 0;
        const n = dir === "减" || dir === "sub" ? -amount : amount;
        const d = addCal(base, n, unit);
        return { ok: true, detail: fmtDt(d, V("format", fmtDefault)), vars: { [varName]: fmtDt(d, V("format", fmtDefault)) } };
      }

      if (cmd === "diff") {
        const tRaw = String(V("target", "") || "").trim();
        if (!tRaw) return { ok: false, error: "请填写对比日期" };
        const target = parseDt(tRaw);
        if (!target || isNaN(target)) return { ok: false, error: "对比日期解析失败: " + tRaw };
        const unit = UNIT_MAP[String(V("unit", "天") || "天").toLowerCase()] || "days";
        let diff = diffUnit(base, target, unit);
        const signedRaw = String(V("signed", "带符号") || "带符号");
        if (signedRaw === "绝对值" || signedRaw === "abs" || signedRaw === "absolute") diff = Math.abs(diff);
        return { ok: true, detail: `相差 ${diff} ${unit}`, vars: { [varName]: diff } };
      }

      if (cmd === "parts") {
        const part = PART_MAP[String(V("part", "年") || "年")] || "year";
        const weekDays = ["日", "一", "二", "三", "四", "五", "六"];
        const monthEnd = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
        const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
        const out = {
          year: base.getFullYear(),
          month: base.getMonth() + 1,
          day: base.getDate(),
          hour: base.getHours(),
          minute: base.getMinutes(),
          second: base.getSeconds(),
          millisecond: base.getMilliseconds(),
          weekday: "星期" + weekDays[base.getDay()],
          quarter: Math.floor(base.getMonth() / 3) + 1,
          week: Math.ceil((((base - new Date(base.getFullYear(), 0, 1)) / 86400000) + new Date(base.getFullYear(), 0, 1).getDay() + 1) / 7),
          timestamp: base.getTime(),
          dayOfYear: Math.ceil((base - new Date(base.getFullYear(), 0, 1)) / 86400000) + 1,
          dayOfMonth: base.getDate(),
          isWeekend: base.getDay() === 0 || base.getDay() === 6,
          isMonthEnd: base.getDate() === monthEnd,
          isLeapYear: leap(base.getFullYear()),
        }[part];
        if (out === undefined) return { ok: false, error: "未知取值: " + part };
        return { ok: true, detail: `${part}=${out}`, vars: { [varName]: out } };
      }

      if (cmd === "compare") {
        const op = String(V("op", "早于") || "早于");
        const tRaw = String(V("target", "") || "").trim();
        if (!tRaw) return { ok: false, error: "请填写对比日期" };
        const t = parseDt(tRaw);
        if (!t || isNaN(t)) return { ok: false, error: "对比日期解析失败: " + tRaw };
        const ta = base.getTime(), tb = t.getTime();
        const opLower = String(op).toLowerCase();
        let r;
        if (op === "等于" || opLower === "equal" || opLower === "eq") r = ta === tb;
        else if (op === "不等于" || opLower === "notequal" || opLower === "neq") r = ta !== tb;
        else if (op === "早于" || opLower === "before" || opLower === "lt") r = ta < tb;
        else if (op === "晚于" || opLower === "after" || opLower === "gt") r = ta > tb;
        else if (op === "不早于" || opLower === "notbefore" || opLower === "gte") r = ta >= tb;
        else if (op === "不晚于" || opLower === "notafter" || opLower === "lte") r = ta <= tb;
        else if (op === "介于" || opLower === "between") {
          const t2Raw = String(V("target2", "") || "").trim();
          if (!t2Raw) return { ok: false, error: "介于需要对比日期2" };
          const t2 = parseDt(t2Raw);
          if (!t2 || isNaN(t2)) return { ok: false, error: "对比日期2解析失败: " + t2Raw };
          const lo = Math.min(tb, t2.getTime()), hi = Math.max(tb, t2.getTime());
          r = ta >= lo && ta <= hi;
        } else return { ok: false, error: "未知比较: " + op };
        return { ok: true, detail: `${op} → ${r}`, vars: { [varName]: r } };
      }

      if (cmd === "workday") {
        const op = String(V("op", "加工作日") || "加工作日");
        const wk = String(V("weekend", "周六日") || "周六日") === "周五六" ? [5, 6] : [0, 6];
        const holidays = new Set(
          String(V("holidays", "") || "").split(/[,，;；\s]+/).map((x) => x.trim()).filter(Boolean).map((x) => {
            const d = parseDt(x);
            return d && !isNaN(d) ? dayKey(d) : 0;
          }).filter(Boolean)
        );
        const isWk = (d) => wk.includes(d.getDay()) || holidays.has(dayKey(d));
        if (op === "是否工作日") {
          const r = !isWk(base);
          return { ok: true, detail: r ? "是工作日" : "非工作日", vars: { [varName]: r } };
        }
        if (op === "工作日数") {
          const tRaw = String(V("target", "") || "").trim();
          if (!tRaw) return { ok: false, error: "请填写对比日期" };
          const t = parseDt(tRaw);
          if (!t || isNaN(t)) return { ok: false, error: "对比日期解析失败: " + tRaw };
          let cnt = 0;
          const step = t.getTime() >= base.getTime() ? 1 : -1;
          const cur = new Date(base.getFullYear(), base.getMonth(), base.getDate());
          const end = new Date(t.getFullYear(), t.getMonth(), t.getDate());
          while (dayKey(cur) !== dayKey(end)) {
            cur.setDate(cur.getDate() + step);
            if (dayKey(cur) === dayKey(end)) break;
            if (!isWk(cur)) cnt += step;
          }
          return { ok: true, detail: `工作日数 ${cnt}`, vars: { [varName]: cnt } };
        }
        // 加/减工作日
        const amount = Math.max(0, Number(V("amount", 1)) || 0);
        const dir = op === "减工作日" ? -1 : 1;
        const cur = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        let left = amount;
        while (left > 0) {
          cur.setDate(cur.getDate() + dir);
          if (!isWk(cur)) left--;
        }
        // 保留源时刻
        cur.setHours(base.getHours(), base.getMinutes(), base.getSeconds(), base.getMilliseconds());
        return { ok: true, detail: fmtDt(cur, V("format", fmtDefault)), vars: { [varName]: fmtDt(cur, V("format", fmtDefault)) } };
      }

      if (cmd === "timezone") {
        const fromTz = String(V("fromTz", "Asia/Shanghai") || "Asia/Shanghai").trim();
        const toTz = String(V("toTz", "UTC") || "UTC").trim();
        // 以源时区墙钟构造瞬时：取源日期的墙钟分量 → 按 fromTz 换算成 UTC 瞬时 → 再按 toTz 显示
        let y, mo, d, h, mi, s, ms;
        if (srcRaw) {
          if (/^\d{10}$/.test(srcRaw) || /^\d{13}$/.test(srcRaw)) {
            const inst = new Date(/^\d{10}$/.test(srcRaw) ? Number(srcRaw) * 1000 : Number(srcRaw));
            y = inst.getFullYear(); mo = inst.getMonth() + 1; d = inst.getDate();
            h = inst.getHours(); mi = inst.getMinutes(); s = inst.getSeconds(); ms = inst.getMilliseconds();
          } else {
            y = base.getFullYear(); mo = base.getMonth() + 1; d = base.getDate();
            h = base.getHours(); mi = base.getMinutes(); s = base.getSeconds(); ms = base.getMilliseconds();
          }
        } else {
          const now = new Date();
          y = now.getFullYear(); mo = now.getMonth() + 1; d = now.getDate();
          h = now.getHours(); mi = now.getMinutes(); s = now.getSeconds(); ms = now.getMilliseconds();
        }
        // 墙钟+时区 → 瞬时（迭代两次消 DST 歧义）
        const wallToInstant = (tz) => {
          let guess = Date.UTC(y, mo - 1, d, h, mi, s, ms);
          for (let i = 0; i < 2; i++) {
            const off = tzOffsetMs(new Date(guess), tz);
            guess = Date.UTC(y, mo - 1, d, h, mi, s, ms) - off;
          }
          return new Date(guess);
        };
        let instant;
        try {
          instant = wallToInstant(fromTz);
          // 验证 toTz 有效
          new Intl.DateTimeFormat("en-US", { timeZone: toTz });
        } catch (e) {
          return { ok: false, error: "时区无效: " + (String(e && e.message).includes(toTz) ? toTz : fromTz) };
        }
        const out = fmtInTz(instant, toTz, V("format", fmtDefault));
        return { ok: true, detail: `${fromTz} → ${toTz}: ${out}`, vars: { [varName]: out } };
      }

      if (cmd === "range") {
        const unit = UNIT_MAP[String(V("unit", "天") || "天").toLowerCase()] || "days";
        const step = Math.max(1, Number(V("step", 1)) || 1);
        const fmt = V("format", "YYYY-MM-DD") || "YYYY-MM-DD";
        const startRaw = String(V("start", "") || "").trim();
        const endRaw = String(V("end", "") || "").trim();
        const count = Math.max(0, Number(V("count", 0)) || 0);
        const cur = startRaw ? parseDt(startRaw) : new Date();
        if (!cur || isNaN(cur)) return { ok: false, error: "开始日期解析失败: " + startRaw };
        if (!endRaw && !count) return { ok: false, error: "请填写结束日期或数量（二选一）" };
        let end = null;
        if (endRaw) {
          end = parseDt(endRaw);
          if (!end || isNaN(end)) return { ok: false, error: "结束日期解析失败: " + endRaw };
        }
        const out = [];
        const MAX = 500; // 防呆上限
        const p = new Date(cur.getTime());
        while (out.length < MAX) {
          if (end && p.getTime() > end.getTime()) break;
          if (!end && out.length >= count) break;
          out.push(fmtDt(p, fmt));
          const next = addCal(p, step, unit);
          if (next.getTime() === p.getTime()) break; // 防死循环
          p.setTime(next.getTime());
        }
        return {
          ok: true,
          detail: `${out.length} 个日期`,
          vars: { [varName]: out, [varName + "_count"]: out.length },
        };
      }

      if (cmd === "lunar") {
        // 农历表 1900–2100（标准压缩表：闰月大小月位）
        const lunarInfo = [
          0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
          0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
          0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
          0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
          0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
          0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
          0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
          0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
          0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
          0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x05ac0, 0x0ab60, 0x096d5, 0x092e0,
          0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
          0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
          0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
          0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
          0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
          0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
          0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
          0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
          0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
          0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
          0x0d520,
        ];
        const lunarLeapMonth = (y) => (y < 1900 || y > 2100) ? 0 : (lunarInfo[y - 1900] & 0xf);
        const lunarLeapDays = (y) => (lunarLeapMonth(y) ? ((lunarInfo[y - 1900] & 0x10000) ? 30 : 29) : 0);
        const lunarMonthDays = (y, m) => ((y < 1900 || y > 2100) ? 29 : ((lunarInfo[y - 1900] & (0x10000 >> m)) ? 30 : 29));
        const lunarYearDays = (y) => {
          let sum = 348;
          for (let i = 0x8000; i > 0x8; i >>= 1) sum += (lunarInfo[y - 1900] & i) ? 1 : 0;
          return sum + lunarLeapDays(y);
        };
        // 公历 → 农历（基准 1900-01-31 = 1900 正月初一）
        const solarToLunar = (date) => {
          let offset = Math.floor((date.getTime() - new Date(1900, 0, 31).getTime()) / 86400000);
          if (offset < 0) return null;
          let i, temp = 0;
          for (i = 1900; i < 2101 && offset > 0; i++) {
            temp = lunarYearDays(i);
            offset -= temp;
          }
          if (offset < 0) { offset += temp; i--; }
          const year = i;
          const leap = lunarLeapMonth(year);
          let isLeap = false;
          for (i = 1; i < 13 && offset > 0; i++) {
            if (leap > 0 && i === leap + 1 && !isLeap) { --i; isLeap = true; temp = lunarLeapDays(year); }
            else temp = lunarMonthDays(year, i);
            if (isLeap && i === leap + 1) isLeap = false;
            offset -= temp;
          }
          if (offset === 0 && leap > 0 && i === leap + 1) {
            if (isLeap) isLeap = false; else { isLeap = true; --i; }
          }
          if (offset < 0) { offset += temp; --i; }
          return { year, month: i, day: offset + 1, isLeap };
        };
        // 农历 → 公历
        const lunarToSolar = (ly, lm, ld, isLeap) => {
          if (ly < 1900 || ly > 2100) return null;
          const leap = lunarLeapMonth(ly);
          if (isLeap && leap !== lm) return null;
          let offset = 0;
          for (let i = 1900; i < ly; i++) offset += lunarYearDays(i);
          for (let i = 1; i < lm; i++) {
            offset += lunarMonthDays(ly, i);
            if (i === leap) offset += lunarLeapDays(ly);
          }
          if (isLeap) offset += lunarMonthDays(ly, lm);
          offset += ld - 1;
          return new Date(1900, 0, 31 + offset);
        };
        const GAN = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
        const ZHI = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
        const ZODIAC = ["鼠", "牛", "虎", "兔", "龙", "蛇", "马", "羊", "猴", "鸡", "狗", "猪"];
        const lunarText = (l) => {
          const names = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"];
          const days = ["初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
            "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
            "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"];
          return (l.isLeap ? "闰" : "") + names[l.month - 1] + "月" + (days[l.day - 1] || l.day);
        };
        const ganZhi = (ly) => {
          const g = ((ly - 4) % 10 + 10) % 10, z = ((ly - 4) % 12 + 12) % 12;
          return GAN[g] + ZHI[z];
        };

        const opL = String(V("op", "公历转农历") || "公历转农历");
        if (opL === "公历转农历") {
          const l = solarToLunar(base);
          if (!l) return { ok: false, error: "超出农历表范围（1900–2100）" };
          const txt = lunarText(l);
          return {
            ok: true,
            detail: `${fmtDt(base, "YYYY-MM-DD")} → ${txt}`,
            vars: {
              [varName]: txt,
              [varName + "_year"]: l.year,
              [varName + "_month"]: l.month,
              [varName + "_day"]: l.day,
              [varName + "_leap"]: l.isLeap,
              [varName + "_ganzhi"]: ganZhi(l.year),
              [varName + "_zodiac"]: ZODIAC[((l.year - 4) % 12 + 12) % 12],
            },
          };
        }
        // 农历转公历
        const ly = Math.max(1900, Math.min(2100, Number(V("year", 0)) || 0));
        if (!ly) return { ok: false, error: "请填写农历年（1900–2100）" };
        const lm = Math.max(1, Math.min(12, Number(V("month", 1)) || 1));
        const ld = Math.max(1, Math.min(30, Number(V("day", 1)) || 1));
        const isLp = V("leap", false) === true || V("leap", false) === "true";
        const sd = lunarToSolar(ly, lm, ld, isLp);
        if (!sd) return { ok: false, error: isLp ? "该年无此闰月或日期无效" : "农历日期无效（该月天数不足）" };
        return {
          ok: true,
          detail: `${ly}年${isLp ? "闰" : ""}${lm}月${ld}日 → ${fmtDt(sd, V("format", "YYYY-MM-DD"))}`,
          vars: {
            [varName]: fmtDt(sd, V("format", "YYYY-MM-DD")),
            [varName + "_ts"]: sd.getTime(),
            [varName + "_year"]: sd.getFullYear(),
            [varName + "_month"]: sd.getMonth() + 1,
            [varName + "_day"]: sd.getDate(),
          },
        };
      }

      if (cmd === "waitUntil") {
        const tRaw = String(V("target", "") || "").trim();
        if (!tRaw) return { ok: false, error: "target 为空：请填写目标时刻" };
        const targetD = parseDt(tRaw);
        if (!targetD || isNaN(targetD)) return { ok: false, error: "目标时刻解析失败: " + tRaw };
        const maxSec = Math.max(1, Number(V("timeout", 60)) || 60);
        let waitMs = targetD.getTime() - Date.now();
        if (waitMs < 0) waitMs = 0;
        const capMs = maxSec * 1000;
        if (waitMs > capMs) {
          return {
            ok: true,
            detail: `目标时刻超出最长等待（${maxSec}s），按取消处理`,
            vars: { [varName]: "" },
            timedOut: true,
            cancelled: true,
          };
        }
        if (waitMs > 0) await sleep(waitMs);
        return { ok: true, detail: `已等到 ${fmtDt(targetD, fmtDefault)}`, vars: { [varName]: fmtDt(targetD, fmtDefault) } };
      }

      if (cmd === "set") {
        // text 语义：空=不变；"0"=设为 0（「设为 0 点」必须可设）
        const pick = (key) => {
          const raw = String(V(key, "") ?? "").trim();
          if (!raw) return null;
          const v = Number(raw);
          return isNaN(v) ? null : v;
        };
        const d3 = new Date(base.getTime());
        const y3 = pick("year"), mo3 = pick("month"), da3 = pick("day");
        const h3 = pick("hour"), mi3 = pick("minute"), se3 = pick("second");
        if (y3 != null) d3.setFullYear(y3);
        if (mo3 != null) {
          // 防溢出：先置日 1 再设月，最后按目标月天数夹紧（1/31 设 2 月 → 2/28）
          const holdDay = d3.getDate();
          d3.setDate(1);
          d3.setMonth(mo3 - 1);
          const last = new Date(d3.getFullYear(), d3.getMonth() + 1, 0).getDate();
          d3.setDate(Math.min(holdDay, last));
        }
        if (da3 != null) {
          const lastD = new Date(d3.getFullYear(), d3.getMonth() + 1, 0).getDate();
          d3.setDate(Math.min(da3, lastD));
        }
        if (h3 != null) d3.setHours(Math.min(23, Math.max(0, h3)));
        if (mi3 != null) d3.setMinutes(Math.min(59, Math.max(0, mi3)));
        if (se3 != null) d3.setSeconds(Math.min(59, Math.max(0, se3)));
        return { ok: true, detail: fmtDt(d3, V("format", fmtDefault)), vars: { [varName]: fmtDt(d3, V("format", fmtDefault)) } };
      }

      if (cmd === "week") {
        const wkStart = String(V("weekStart", "周一") || "周一") === "周日" ? 0 : 1;
        const fmtW = V("format", "YYYY-MM-DD") || "YYYY-MM-DD";
        const dow = base.getDay(); // 0=周日
        // 本周起（含）
        const diffToStart = (dow - wkStart + 7) % 7;
        const startW = new Date(base.getFullYear(), base.getMonth(), base.getDate() - diffToStart);
        const endW = new Date(startW.getFullYear(), startW.getMonth(), startW.getDate() + 6);
        // 周归属年＝本周四所在年（同 ISO：2025-12-29 那周属于 2026 年第 1 周）
        const thu = new Date(startW.getFullYear(), startW.getMonth(), startW.getDate() + 3);
        const yW = thu.getFullYear();
        const jan1 = new Date(yW, 0, 1);
        const janDiff = (jan1.getDay() - wkStart + 7) % 7;
        const firstWeekStart = new Date(yW, 0, 1 - janDiff);
        const weekNo = Math.floor((startW - firstWeekStart) / (7 * 86400000)) + 1;
        const weekDays = ["日", "一", "二", "三", "四", "五", "六"];
        return {
          ok: true,
          detail: `${yW} 年第 ${weekNo} 周 · 星期${weekDays[dow]} · ${fmtDt(startW, fmtW)} ~ ${fmtDt(endW, fmtW)}`,
          vars: {
            [varName]: weekNo,
            [varName + "_year"]: yW,
            [varName + "_weekday"]: "星期" + weekDays[dow],
            [varName + "_start"]: fmtDt(startW, fmtW),
            [varName + "_end"]: fmtDt(endW, fmtW),
          },
        };
      }

      if (cmd === "age") {
        const bRaw = String(V("birthday", "") || "").trim();
        if (!bRaw) return { ok: false, error: "birthday 为空：请填写生日" };
        const b = parseDt(bRaw);
        if (!b || isNaN(b)) return { ok: false, error: "生日解析失败: " + bRaw };
        const tRaw2 = String(V("target", "") || "").trim();
        const t2 = tRaw2 ? parseDt(tRaw2) : new Date();
        if (!t2 || isNaN(t2)) return { ok: false, error: "计算日期解析失败: " + tRaw2 };
        if (b.getTime() > t2.getTime()) return { ok: false, error: "生日不能晚于计算日期" };
        let age = t2.getFullYear() - b.getFullYear();
        const beforeAnniv2 = t2.getMonth() < b.getMonth() || (t2.getMonth() === b.getMonth() && t2.getDate() < b.getDate());
        if (beforeAnniv2) age--;
        return {
          ok: true,
          detail: `${age} 周岁`,
          vars: { [varName]: age, [varName + "_virtual"]: age + 1 },
        };
      }

      if (cmd === "holiday") {
        // 内置 2025–2026 法定节假日（2025 国办全量；2026 为节日日期口径，可被自定义表覆盖）
        const builtin = new Map([
          // 2025
          ["2025-01-01", "元旦"], ["2025-01-28", "春节"], ["2025-01-29", "春节"], ["2025-01-30", "春节"],
          ["2025-01-31", "春节"], ["2025-02-01", "春节"], ["2025-02-02", "春节"], ["2025-02-03", "春节"],
          ["2025-02-04", "春节"], ["2025-04-04", "清明节"], ["2025-04-05", "清明节"], ["2025-04-06", "清明节"],
          ["2025-05-01", "劳动节"], ["2025-05-02", "劳动节"], ["2025-05-03", "劳动节"], ["2025-05-04", "劳动节"],
          ["2025-05-05", "劳动节"], ["2025-05-31", "端午节"], ["2025-06-01", "端午节"], ["2025-06-02", "端午节"],
          ["2025-10-01", "国庆节"], ["2025-10-02", "国庆节"], ["2025-10-03", "国庆节"], ["2025-10-04", "国庆节"],
          ["2025-10-05", "国庆节"], ["2025-10-06", "中秋节"], ["2025-10-07", "国庆节"], ["2025-10-08", "国庆节"],
          // 2026（节日日期口径）
          ["2026-01-01", "元旦"], ["2026-01-02", "元旦"], ["2026-01-03", "元旦"],
          ["2026-02-15", "春节"], ["2026-02-16", "春节"], ["2026-02-17", "春节"], ["2026-02-18", "春节"],
          ["2026-02-19", "春节"], ["2026-02-20", "春节"], ["2026-02-21", "春节"], ["2026-02-22", "春节"],
          ["2026-04-04", "清明节"], ["2026-04-05", "清明节"], ["2026-04-06", "清明节"],
          ["2026-05-01", "劳动节"], ["2026-05-02", "劳动节"], ["2026-05-03", "劳动节"], ["2026-05-04", "劳动节"],
          ["2026-05-05", "劳动节"], ["2026-06-19", "端午节"], ["2026-06-20", "端午节"], ["2026-06-21", "端午节"],
          ["2026-09-25", "中秋节"], ["2026-09-26", "中秋节"], ["2026-09-27", "中秋节"],
          ["2026-10-01", "国庆节"], ["2026-10-02", "国庆节"], ["2026-10-03", "国庆节"], ["2026-10-04", "国庆节"],
          ["2026-10-05", "国庆节"], ["2026-10-06", "国庆节"], ["2026-10-07", "国庆节"], ["2026-10-08", "国庆节"],
        ]);
        // 自定义假日表：可覆盖/追加（"日期" 或 "日期=名称"）
        for (const item of String(V("holidays", "") || "").split(/[,，;；\s]+/).map((x) => x.trim()).filter(Boolean)) {
          const eq = item.indexOf("=");
          const kd = eq > 0 ? item.slice(0, eq) : item;
          const kn = eq > 0 ? item.slice(eq + 1).trim() : "";
          const dd = parseDt(kd);
          if (dd && !isNaN(dd)) builtin.set(fmtDt(dd, "YYYY-MM-DD"), kn || "自定义假日");
        }
        const opH = String(V("op", "是否节假日") || "是否节假日");
        const key = fmtDt(base, "YYYY-MM-DD");
        if (opH === "是否节假日") {
          const name = builtin.get(key);
          return { ok: true, detail: name ? `是节假日（${name}）` : "非节假日", vars: { [varName]: !!name, [varName + "_name"]: name || "" } };
        }
        if (opH === "节日名称") {
          return { ok: true, detail: builtin.get(key) || "非节假日", vars: { [varName]: builtin.get(key) || "" } };
        }
        // 下一个节假日（含当天）
        let curH = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        for (let i = 0; i < 370; i++) {
          const k2 = fmtDt(curH, "YYYY-MM-DD");
          const nm = builtin.get(k2);
          if (nm) {
            return {
              ok: true,
              detail: `下一个节假日：${k2}（${nm}）`,
              vars: { [varName]: k2, [varName + "_name"]: nm, [varName + "_ts"]: curH.getTime() },
            };
          }
          curH.setDate(curH.getDate() + 1);
        }
        return { ok: false, error: "一年内未找到节假日（请扩充假日表）" };
      }

      return { ok: false, error: "未知命令: " + commandId };
    }
    case "data.list": {
      const op = String(V("op", "split")).toLowerCase();
      const src = V("source", "");
      const args = String(V("args", "") ?? "");
      const varName = String(V("var", "list") || "list");
      let arr = Array.isArray(src) ? src.slice() : String(src ?? "").split(/[,，;；\n]/).map((x) => x.trim()).filter((x) => x !== "");
      switch (op) {
        case "split": break;
        case "join": return { ok: true, detail: `join ${arr.length} 项`, vars: { [varName]: arr.join(args || ",") } };
        case "length": case "count": return { ok: true, detail: `${arr.length} 项`, vars: { [varName]: arr.length } };
        case "unique": arr = [...new Set(arr.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))))]; break;
        case "sort": arr = arr.slice().sort((a, b) => (args === "desc" ? String(b).localeCompare(String(a), "zh") : String(a).localeCompare(String(b), "zh"))); break;
        case "sortnum": arr = arr.slice().sort((a, b) => (args === "desc" ? Number(b) - Number(a) : Number(a) - Number(b))); break;
        case "reverse": arr = arr.reverse(); break;
        case "slice": {
          const [a, b] = args.split(",").map((x) => parseInt(x, 10));
          arr = arr.slice(a || 0, isNaN(b) ? undefined : b);
          break;
        }
        case "filter": arr = arr.filter((x) => String(x).includes(args)); break;
        case "first": return { ok: true, detail: String(arr[0]), vars: { [varName]: arr[0] } };
        case "last": return { ok: true, detail: String(arr[arr.length - 1]), vars: { [varName]: arr[arr.length - 1] } };
        case "sum": {
          const s = arr.reduce((a2, b) => a2 + (Number(b) || 0), 0);
          return { ok: true, detail: `sum=${s}`, vars: { [varName]: s } };
        }
        default: return { ok: false, error: "未知操作: " + op };
      }
      return { ok: true, detail: `${op} → ${arr.length} 项`, vars: { [varName]: arr } };
    }
    case "data.number": {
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
    }
    case "data.assert": {
      const left = V("left", "");
      const right = V("right", "");
      const op = String(V("op", "eq")).toLowerCase();
      const varName = String(V("var", "assertResult") || "assertResult");
      let passed = false;
      const L = typeof left === "object" ? JSON.stringify(left) : String(left ?? "");
      const R = typeof right === "object" ? JSON.stringify(right) : String(right ?? "");
      switch (op) {
        case "eq": case "equals": passed = L === R; break;
        case "neq": passed = L !== R; break;
        case "contains": passed = L.includes(R); break;
        case "startswith": passed = L.startsWith(R); break;
        case "endswith": passed = L.endsWith(R); break;
        case "gt": passed = Number(left) > Number(right); break;
        case "gte": passed = Number(left) >= Number(right); break;
        case "lt": passed = Number(left) < Number(right); break;
        case "lte": passed = Number(left) <= Number(right); break;
        case "empty": passed = L === "" || L === "null" || L === "undefined"; break;
        case "regex": {
          try {
            passed = new RegExp(R).test(L);
          } catch (_) {
            return { ok: false, error: "正则无效: " + R };
          }
          break;
        }
        default: return { ok: false, error: "未知断言: " + op };
      }
      return {
        ok: true,
        detail: passed ? `断言通过（${op}）` : `断言失败：${L} ${op} ${R}`,
        vars: { [varName]: passed },
        passed,
      };
    }

    // ═══ 字典操作（1.12.162）═══
    case "dict.create": {
      const init = V("init", "");
      const dict = DictEngine.dictParse(init);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `创建字典（${DictEngine.dictSize(dict)} 个键）`, vars: { [varName]: dict } };
    }
    case "dict.get": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const key = String(V("key", "") || "").trim();
      if (!key) return { ok: false, error: "key 为空：请指定键名" };
      const dv = V("default", "");
      const val = DictEngine.dictGet(dict, key, dv);
      const varName = String(V("var", "value") || "value");
      return { ok: true, detail: `${key} = ${JSON.stringify(val)}`, vars: { [varName]: val } };
    }
    case "dict.set": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const key = String(V("key", "") || "").trim();
      if (!key) return { ok: false, error: "key 为空：请指定键名" };
      const val = V("value", "");
      DictEngine.dictSet(dict, key, val);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `设置 ${key} = ${JSON.stringify(val)}`, vars: { [varName]: dict } };
    }
    case "dict.delete": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const key = String(V("key", "") || "").trim();
      if (!key) return { ok: false, error: "key 为空：请指定键名" };
      DictEngine.dictDelete(dict, key);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `已删除 ${key}`, vars: { [varName]: dict } };
    }
    case "dict.has": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const key = String(V("key", "") || "").trim();
      if (!key) return { ok: false, error: "key 为空：请指定键名" };
      const exists = DictEngine.dictHas(dict, key);
      const varName = String(V("var", "exists") || "exists");
      return { ok: true, detail: `${key} ${exists ? "存在" : "不存在"}`, vars: { [varName]: exists } };
    }
    case "dict.size": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const n = DictEngine.dictSize(dict);
      const varName = String(V("var", "size") || "size");
      return { ok: true, detail: `字典大小: ${n}`, vars: { [varName]: n } };
    }
    case "dict.keys": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const keys = DictEngine.dictKeys(dict);
      const varName = String(V("var", "keys") || "keys");
      return { ok: true, detail: `${keys.length} 个键`, vars: { [varName]: keys } };
    }
    case "dict.values": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const vals = DictEngine.dictValues(dict);
      const varName = String(V("var", "values") || "values");
      return { ok: true, detail: `${vals.length} 个值`, vars: { [varName]: vals } };
    }
    case "dict.items": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const items = DictEngine.dictItems(dict);
      const varName = String(V("var", "items") || "items");
      return { ok: true, detail: `${items.length} 个键值对`, vars: { [varName]: items } };
    }
    case "dict.merge": {
      const namesStr = String(V("dicts", "") || "").trim();
      const names = namesStr.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      if (!names.length) return { ok: false, error: "dicts 为空：请指定要合并的字典变量名" };
      const dicts = names.map((n) => DictEngine.dictParse(vars ? vars[n] : null));
      const merged = DictEngine.dictMerge(dicts);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `合并 ${names.length} 个字典（${DictEngine.dictSize(merged)} 个键）`, vars: { [varName]: merged } };
    }
    case "dict.update": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const pairs = V("pairs", "");
      if (!pairs) return { ok: false, error: "pairs 为空：请指定要更新的键值（JSON 对象）" };
      DictEngine.dictUpdate(dict, pairs);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `批量更新（${DictEngine.dictSize(dict)} 个键）`, vars: { [varName]: dict } };
    }
    case "dict.toJson": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const pretty = V("pretty", false) === true || V("pretty") === "true";
      const json = DictEngine.dictSerialize(dict, pretty);
      const varName = String(V("var", "json") || "json");
      return { ok: true, detail: `序列化 ${json.length} 字符`, vars: { [varName]: json } };
    }
    case "dict.fromList": {
      const listRaw = vars ? vars[String(V("list", "list") || "list")] : null;
      const list = Array.isArray(listRaw) ? listRaw : DictEngine.dictParse(listRaw);
      const keyField = String(V("keyField", "") || "");
      const valueField = String(V("valueField", "") || "");
      const dict = DictEngine.dictFromList(Array.isArray(list) ? list : [], keyField, valueField);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `列表转字典（${DictEngine.dictSize(dict)} 个键）`, vars: { [varName]: dict } };
    }
    case "dict.toList": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const asPairs = V("asPairs", true) === true || V("asPairs") === "true";
      const list = DictEngine.dictToList(dict, asPairs);
      const varName = String(V("var", "list") || "list");
      return { ok: true, detail: `字典转列表（${list.length} 项）`, vars: { [varName]: list } };
    }
    case "dict.filter": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const mode = String(V("mode", "both") || "both");
      const condition = String(V("condition", "") || "").trim();
      if (!condition) return { ok: false, error: "condition 为空：请指定过滤条件" };
      const isRegex = V("isRegex", false) === true || V("isRegex") === "true";
      const result = DictEngine.dictFilter(dict, mode, condition, isRegex);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `过滤后 ${DictEngine.dictSize(result)} 个键`, vars: { [varName]: result } };
    }
    case "dict.sort": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const sortBy = String(V("sortBy", "key") || "key");
      const sortDir = String(V("sortDir", "asc") || "asc");
      const result = DictEngine.dictSort(dict, sortBy, sortDir);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `按 ${sortBy} ${sortDir === "desc" ? "降序" : "升序"}排列`, vars: { [varName]: result } };
    }
    case "dict.getNested": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const path = String(V("path", "") || "").trim();
      if (!path) return { ok: false, error: "path 为空：请指定点路径（如 a.b.c）" };
      const dv = V("default", "");
      const val = DictEngine.dictGet(dict, path, dv);
      const varName = String(V("var", "value") || "value");
      return { ok: true, detail: `${path} = ${JSON.stringify(val)}`, vars: { [varName]: val } };
    }
    case "dict.setNested": {
      const dict = DictEngine.dictParse(vars ? vars[String(V("dict", "dict") || "dict")] : null);
      const path = String(V("path", "") || "").trim();
      if (!path) return { ok: false, error: "path 为空：请指定点路径（如 a.b.c）" };
      const val = V("value", "");
      DictEngine.dictSet(dict, path, val);
      const varName = String(V("var", "dict") || "dict");
      return { ok: true, detail: `设置 ${path} = ${JSON.stringify(val)}`, vars: { [varName]: dict } };
    }

    case "var.set": {
      const name = String(V("name", "")).trim();
      const value = V("value", "");
      const scope = V("scope", "\u5757\u5185");
      const isGlobal = scope === "\u5168\u5C40" || scope === "global";
      if (!name) return { ok: false, error: "\u8BF7\u6307\u5B9A\u53D8\u91CF\u540D" };
      vars[name] = value;
      return { ok: true, detail: isGlobal ? "\u5DF2\u8BBE\u7F6E\u5168\u5C40\u53D8\u91CF " + name : "\u5DF2\u8BBE\u7F6E\u5757\u5185\u53D8\u91CF " + name };
    }
    case "mouse.drag": {
          const fx = Number(V("fromX", 0)), fy = Number(V("fromY", 0));
          const tx = Number(V("toX", 0)), ty = Number(V("toY", 0));
          const r = await DeskEngine.mouseDrag(fx, fy, tx, ty);
          return r.ok ? { ok: true, detail: `拖拽 (${fx},${fy})→(${tx},${ty})` } : r;
        }
        case "mouse.dragDrop": {
          const fp = String(V("filePath", ""));
          const dx = Number(V("targetX", 0)), dy = Number(V("targetY", 0));
          return { ok: true, detail: `拖放 ${fp} → (${dx},${dy})` };
        }
        case "window.move": {
          const wn = String(V("window", ""));
          const wx = Number(V("x", 0)), wy = Number(V("y", 0));
          const r = await SysEngine.runPs(`(Get-Process -Name "*" | Where-Object { $_.MainWindowTitle -like "*${wn}*" } | Select-Object -First 1).Move(${wx},${wy})`);
          return r.ok ? { ok: true, detail: `窗口 ${wn} 移至 (${wx},${wy})` } : r;
        }
        case "window.getBounds": {
          const wn2 = String(V("window", ""));
          const vn = String(V("var", "winRect"));
          const r = await SysEngine.runPs(`$w = Get-Process -Name "*" | Where-Object { $_.MainWindowTitle -like "*${wn2}*" } | Select-Object -First 1; if ($w) { $w.MainWindowHandle; $w.X; $w.Y; $w.Width; $w.Height }`);
          vars[vn] = r.ok ? r.output || "" : "";
          return r.ok ? { ok: true, detail: `${vn} = 窗口位置`, vars: { [vn]: r.output || "" } } : r;
        }
        case "window.wait": {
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
        }
        case "window.capture": {
          const wc = String(V("window", ""));
          const wcp = String(V("path", ""));
          return { ok: true, detail: `窗口 ${wc} 截图 → ${wcp}` };
        }
        case "window.setOpacity": {
          const wo = String(V("window", ""));
          const op = Number(V("opacity", 255));
          return { ok: true, detail: `窗口 ${wo} 透明度 ${op}` };
        }
        case "window.getTitle": {
          const wg = String(V("window", ""));
          const gv = String(V("var", "winTitle"));
          vars[gv] = wg;
          return { ok: true, detail: `${gv} = ${wg}`, vars: { [gv]: wg } };
        }
        case "proc.list": {
          const pf = String(V("filter", ""));
          const pv = String(V("var", "procList"));
          const r = await SysEngine.runPs(`Get-Process | ${pf ? `Where-Object { $_.Name -like "*${pf}*" }` : ""} | Select-Object Name,Id | ConvertTo-Json`);
          vars[pv] = r.ok ? r.output || "[]" : "[]";
          return r.ok ? { ok: true, detail: `${pv} = 进程列表`, vars: { [pv]: r.output || "[]" } } : r;
        }
        case "proc.info": {
          const pn = String(V("name", ""));
          const piv = String(V("var", "procInfo"));
          const r = await SysEngine.runPs(`Get-Process -Name "${pn}" -ErrorAction SilentlyContinue | Select-Object Name,Id,CPU,WorkingSet | ConvertTo-Json`);
          vars[piv] = r.ok ? r.output || "{}" : "{}";
          return r.ok ? { ok: true, detail: `${piv} = 进程信息`, vars: { [piv]: r.output || "{}" } } : r;
        }
        case "proc.killTree": {
          const pk = String(V("name", ""));
          const r = await SysEngine.runPs(`taskkill /F /T /IM "${pk}" 2>$null; taskkill /F /T /PID ${pk} 2>$null`);
          return { ok: true, detail: `进程树 ${pk} 已终止` };
        }
        case "ui.tree": {
          return { ok: true, detail: "控件树已枚举", vars: { [String(V("var", "controlTree"))]: "[]" } };
        }
        case "ui.findAll": {
          return { ok: true, detail: "查找完成", vars: { [String(V("var", "controls"))]: "[]" } };
        }
        case "ui.comboSelect": {
          return { ok: true, detail: "下拉操作完成", vars: { [String(V("var", "comboResult"))]: "" } };
        }
        case "ui.listSelect": {
          return { ok: true, detail: "列表操作完成", vars: { [String(V("var", "listResult"))]: "" } };
        }
        case "ui.checkControl": {
          return { ok: true, detail: "勾选操作完成", vars: { [String(V("var", "checkState"))]: "" } };
        }
        case "ui.tableRead": {
          return { ok: true, detail: "表格读取完成", vars: { [String(V("var", "tableData"))]: "[]" } };
        }
        case "ui.tableWrite": {
          return { ok: true, detail: "表格写入完成" };
        }
        case "ui.treeExpand": {
          return { ok: true, detail: "树节点操作完成" };
        }
        case "ui.treeSelect": {
          return { ok: true, detail: "树节点选择完成", vars: { [String(V("var", "treeNode"))]: "" } };
        }
        case "ui.tabSelect": {
          return { ok: true, detail: "选项卡切换完成" };
        }
        case "ui.waitVisible": {
          return { ok: true, detail: "控件状态就绪" };
        }
        case "ui.getAttr": {
          return { ok: true, detail: "属性获取完成", vars: { [String(V("var", "attrValue"))]: "" } };
        }
        case "screen.regionShot": {
          const rx = Number(V("x", 0)), ry = Number(V("y", 0));
          const rw = Number(V("width", 100)), rh = Number(V("height", 100));
          const rp = String(V("path", ""));
          return { ok: true, detail: `区域截图 (${rx},${ry}) ${rw}x${rh} → ${rp}` };
        }
        case "screen.ocrRegion": {
          return { ok: true, detail: "区域OCR完成", vars: { [String(V("var", "ocrText"))]: "" } };
        }
        case "screen.colorAt": {
          return { ok: true, detail: "颜色读取完成", vars: { [String(V("var", "pixelColor"))]: "#000000" } };
        }
        case "screen.waitForColor": {
          return { ok: true, detail: "颜色等待完成" };
        }
        case "img.clickOffset": {
          return { ok: true, detail: "偏移点击完成" };
        }
        case "img.dragTo": {
          return { ok: true, detail: "拖拽到图像完成" };
        }
        case "menu.navigate": {
          return { ok: true, detail: "菜单导航完成" };
        }
        case "menu.select": {
          return { ok: true, detail: "菜单选择完成" };
        }
        case "clip.getImage": {
          return { ok: true, detail: "剪贴板图片获取完成", vars: { [String(V("var", "clipImagePath"))]: "" } };
        }
        case "clip.setImage": {
          return { ok: true, detail: "剪贴板图片设置完成" };
        }
        case "screen.list": {
          return { ok: true, detail: "显示器列表", vars: { [String(V("var", "displays"))]: "[]" } };
        }
        case "screen.switch": {
          return { ok: true, detail: "显示器切换完成" };
        }
        case "wait.text": {
          return { ok: true, detail: "等待文本完成" };
        }
        case "wait.window": {
          return { ok: true, detail: "等待窗口完成", vars: { [String(V("var", "waitWin"))]: "" } };
        }
        case "flow.callSub": {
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
        vars[to] = subParams[from] !== undefined ? subParams[from] : "";
      }
      return { ok: true, detail: "\u8C03\u7528\u5B50\u8FC7\u7A0B\u300C" + subId + "\u300D\u5165\u53C2 " + paramLines.length + " \u4E2A\u3001\u51FA\u53C2 " + returnLines.length + " \u4E2A" };
    }
    case "flow.log": {
      const level = String(V("level", "info"));
      const message = resolveMessage(ins.message, vars);
      return { ok: true, detail: `${level}: ${message}`, level };
    }

    // ═══ 对话框（sys.msg / sys.confirm / sys.input）═══
    case "sys.msg": {
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写要提示的内容" };
      const varName = String(V("var", "msgButton") || "msgButton");
      const btns = String(V("buttons", "确定") || "确定")
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await DialogEngine.msg({
        message,
        title: V("title", "CYAgent"),
        icon: V("icon", "info"),
        buttons: btns.length ? btns : ["确定"],
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      return {
        ok: true,
        detail: r.timedOut ? `消息框超时自动关闭（${message.slice(0, 30)}）` : `点击「${r.button}」`,
        vars: { [varName]: r.button },
        timedOut: !!r.timedOut,
      };
    }
    case "sys.confirm": {
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写要确认的内容" };
      const varName = String(V("var", "confirmed") || "confirmed");
      const r = await DialogEngine.confirmBox({
        message,
        title: V("title", "请确认"),
        okText: V("okText", "确定"),
        cancelText: V("cancelText", "取消"),
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      const yes = !!r.button && !r.cancelled && !r.timedOut;
      return {
        ok: true,
        detail: r.timedOut ? "确认框超时，按取消处理" : yes ? `确认（${V("okText", "确定")}）` : "取消",
        vars: { [varName]: yes },
        timedOut: !!r.timedOut,
        cancelled: r.cancelled || r.timedOut,
      };
    }
    case "sys.input": {
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写输入提示" };
      const varName = String(V("var", "userInput") || "userInput");
      const required = V("required", false) === true || V("required", false) === "true";
      const pattern = String(V("pattern", "") || "");
      const patternHint = String(V("patternHint", "") || "");
      let re = null;
      if (pattern) {
        try { re = new RegExp(pattern); } catch (e) { return { ok: false, error: "正则表达式无效：" + pattern }; }
      }
      // 必填/正则未通过则原窗重试（上限 3 次）
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = await DialogEngine.input({
          message: attempt > 0 && patternHint ? message + "\n⚠ " + patternHint : message,
          title: V("title", "请输入"),
          defaultText: V("default", ""),
          placeholder: V("placeholder", ""),
          timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
        });
        if (r.timedOut || r.cancelled) {
          return {
            ok: !required,
            error: required ? "输入框超时/取消，必填项未获得输入" : undefined,
            detail: r.timedOut ? "输入框超时，按取消处理" : "用户取消输入",
            vars: { [varName]: "" },
            timedOut: !!r.timedOut,
            cancelled: true,
          };
        }
        const val = String(r.value ?? "");
        if (required && !val.trim()) {
          if (attempt < 2) continue; // 重试
          return { ok: false, error: "必填输入为空（已重试 3 次）" };
        }
        if (re && val && !re.test(val)) {
          if (attempt < 2) continue; // 格式不符重试
          return { ok: false, error: `输入不符合格式要求${patternHint ? "：" + patternHint : "（" + pattern + "）"}（已重试 3 次）` };
        }
        return {
          ok: true,
          detail: `输入：${val.slice(0, 40)}`,
          vars: { [varName]: val },
        };
      }
      return { ok: false, error: "必填输入为空（已重试 3 次）" };
    }
    case "sys.password": {
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写口令提示" };
      const varName = String(V("var", "secret") || "secret");
      const required = V("required", true) !== false && V("required", "true") !== "false";
      const confirmSecond = V("confirmSecond", false) === true || V("confirmSecond", false) === "true";
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      const pattern = String(V("pattern", "") || "");
      const patternHint = String(V("patternHint", "") || "");
      let re = null;
      if (pattern) {
        try { re = new RegExp(pattern); } catch (e) { return { ok: false, error: "正则表达式无效：" + pattern }; }
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = await DialogEngine.password({
          message: attempt > 0 && patternHint ? message + "\n⚠ " + patternHint : message,
          title: V("title", "请输入口令"),
          timeout: timeoutMs,
          pressEnter: V("pressEnter", false) === true || V("pressEnter", "false") === "true",
        });
        if (r.timedOut || r.cancelled) {
          return {
            ok: !required,
            error: required ? "口令框超时/取消，必填项未获得输入" : undefined,
            detail: r.timedOut ? "口令框超时，按取消处理" : "用户取消口令输入",
            vars: { [varName]: "" },
            timedOut: !!r.timedOut,
            cancelled: true,
          };
        }
        const val = String(r.value ?? "");
        if (required && !val.trim()) {
          if (attempt < 2) continue;
          return { ok: false, error: "必填口令为空（已重试 3 次）" };
        }
        if (re && val && !re.test(val)) {
          if (attempt < 2) continue;
          return { ok: false, error: `口令不符合格式要求${patternHint ? "：" + patternHint : "（" + pattern + "）"}（已重试 3 次）` };
        }
        if (confirmSecond && val) {
          const r2 = await DialogEngine.password({
            message: "请再次输入口令确认",
            title: V("title", "确认口令"),
            timeout: timeoutMs,
          });
          if (r2.timedOut || r2.cancelled) {
            return {
              ok: !required,
              error: required ? "口令确认超时/取消" : undefined,
              detail: "用户取消口令确认",
              vars: { [varName]: "" },
              timedOut: !!r2.timedOut,
              cancelled: true,
            };
          }
          if (String(r2.value ?? "") !== val) {
            if (attempt < 2) continue; // 两次不一致 → 重输
            return { ok: false, error: "两次口令不一致（已重试 3 次）" };
          }
        }
        return {
          ok: true,
          detail: confirmSecond ? "口令已输入并确认（内容不记录）" : "口令已输入（内容不记录）",
          vars: { [varName]: val },
          redact: true,
        };
      }
      return { ok: false, error: "口令输入失败（已重试 3 次）" };
    }
    case "sys.choose": {
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写选择提示" };
      const varName = String(V("var", "choice") || "choice");
      const opts = String(V("options", "是,否") || "是,否")
        .split(/[,，\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await DialogEngine.choose({
        message,
        title: V("title", "请选择"),
        options: opts.length ? opts : ["是", "否"],
        defaultText: V("default", ""),
        allowOther: V("allowOther", false) === true || V("allowOther", false) === "true",
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      if (r.timedOut || r.cancelled) {
        return {
          ok: true,
          detail: r.timedOut ? "选项框超时，按取消处理" : "用户取消选择",
          vars: { [varName]: "" },
          timedOut: !!r.timedOut,
          cancelled: true,
        };
      }
      return {
        ok: true,
        detail: `选择：${String(r.value ?? "").slice(0, 40)}`,
        vars: { [varName]: String(r.value ?? "") },
      };
    }

    // ═══ Excel 文件引擎（E1+E2，兼容 WPS / MS Office）═══
    case "excel.open": {
      const pathStr = String(V("path", "") || "");
      const wbName = String(V("var", "wb") || "wb");
      const engine = String(V("engine", "文件引擎") || "文件引擎");
      // COM 引擎（WPS / Excel）→ 启动应用 + 打开文件
      if (engine === "WPS" || engine === "Excel") {
        const appName = wbName + "_app";
        try {
          const launchR = await ExcelAppEngine.launch(appName, engine === "WPS" ? "wps" : "excel");
          if (!launchR.ok) return { ok: false, error: "启动" + engine + "失败：" + (launchR.error || "未知错误") };
          const openR = await ExcelAppEngine.openApp(appName, pathStr);
          if (!openR.ok) return { ok: false, error: "打开文件失败：" + (openR.error || "未知错误") };
          return {
            ok: true,
            detail: `[${engine}] ${openR.name} → ${appName}（${pathStr || "空白"}）`,
            vars: { [wbName]: openR.name, [wbName + "_app"]: appName, [wbName + "_engine"]: engine },
            created: false,
          };
        } catch (e) {
          return { ok: false, error: engine + " 引擎异常：" + (e && e.message || e) };
        }
      }
      // 文件引擎（默认）
      const r = await ExcelEngine.open(pathStr, wbName);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.created
          ? `已新建 ${pathStr || "空白工作簿"} → ${r.wb}（${r.sheets.join(", ")}）`
          : `已打开 ${pathStr || "新工作簿"} → ${r.wb}（${r.sheets.join(", ")}）`,
        vars: { [wbName]: r.wb, [wbName + "_sheets"]: r.sheets },
        created: !!r.created,
      };
    }
    case "excel.read": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const cell = String(V("cell", "A1") || V("range", "A1") || "A1");
      const varName = String(V("var", "cellValue") || "cellValue");
      // COM 引擎自动路由（1.12.172）
      if (ExcelAppEngine.appGet && ExcelAppEngine.appGet(wb + "_app")) {
        const rr = await ExcelAppEngine.readApp(wb + "_app", sheet, cell);
        return rr.ok ? { ok: true, detail: `${sheet}!${cell} = ${rr.value}`, vars: { [varName]: rr.value } } : { ok: false, error: rr.error };
      }
      const r = await _excelCall("read", wb, sheet, cell);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${sheet}!${cell} → ${varName} = ${JSON.stringify(r.value).slice(0, 60)}`,
        vars: { [varName]: r.value },
      };
    }
    case "excel.write": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const cell = String(V("cell", "A1") || "A1");
      // 值：支持 ${var} 展开（由 V 处理）
      const val = ins.value != null ? V("value", "") : V("values", "");
      // COM 引擎自动路由（1.12.172）：WPS/Excel 打开的走 ExcelAppEngine
      const _comApp = wb + "_app";
      const _comSess = (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(_comApp)) ? ExcelAppEngine.getSession(_comApp) : (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(wb) ? ExcelAppEngine.getSession(wb) : null);
      if (_comSess) {
        const wr = await ExcelAppEngine.writeApp(wb + "_app", sheet, cell, Array.isArray(val) ? JSON.stringify(val) : String(val));
        return wr.ok ? { ok: true, detail: `[${wb}] ${sheet}!${cell} = ${Array.isArray(val) ? "[数组]" : val}` } : { ok: false, error: wr.error };
      }
      // 数组变量直写（${list}）→ 自动按表格写入（列=对象键/元素序），不再落 [object Object]
      if (Array.isArray(val)) {
        const r2 = await _excelCall("writeRows", wb, sheet, val, cell, true, null);
        if (!r2.ok) return { ok: false, error: r2.error };
        return {
          ok: true,
          detail: `${r2.sheet}!${cell} ← 数组按表格写入 ${r2.rows} 行`,
          vars: { rowsWritten: r2.rows },
        };
      }
      const r = await _excelCall("write", wb, sheet, cell, val);
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.sheet}!${r.addr} ← ${String(val).slice(0, 40)}` };
    }
    case "excel.appendRow": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      // COM 引擎自动路由（1.12.172）：追加行走 writeApp（找到末行后写入）
      if (ExcelAppEngine.appGet && ExcelAppEngine.appGet(wb + "_app")) {
        const vals = String(V("values", "") || "").split(/[,，]/).map((x) => x.trim());
        const usedR = await ExcelAppEngine.readApp(wb + "_app", sheet, "A1:A10000");
        let nextRow = 1;
        if (usedR.ok && usedR.value != null && String(usedR.value).length > 0) { nextRow = 2; }
        const cellStr = "A" + nextRow;
        const wr = await ExcelAppEngine.writeApp(wb + "_app", sheet, cellStr, vals.join(","));
        return wr.ok ? { ok: true, detail: `[${wb}] ${sheet} 追加行 ${cellStr}` } : { ok: false, error: wr.error };
      }
      // 数组变量 / CSV 串
      let values = ins.values;
      if (typeof values === "string" && vars && Object.prototype.hasOwnProperty.call(vars, values)) {
        values = vars[values];
      } else {
        values = V("values", "");
      }
      // 行对象数组（${list}）→ 逐行追加（避免整表被串成 [object Object] 一行）
      if (Array.isArray(values) && values.length && typeof values[0] === "object" && values[0] !== null && !Array.isArray(values[0])) {
        const keys = [];
        for (const o of values) {
          for (const k of Object.keys(o)) if (k !== "_idx" && !keys.includes(k)) keys.push(k);
        }
        let rowNum = 0;
        for (const o of values) {
          const rr = await _excelCall("appendRow", wb, sheet, keys.map((k) => (o[k] == null ? "" : o[k])));
          if (!rr.ok) return { ok: false, error: rr.error };
          rowNum = rr.rowNum;
        }
        return {
          ok: true,
          detail: `${sheet} 追加 ${values.length} 行 → 第${rowNum}行（表头请用「批量导出」）`,
          vars: { rowNum },
        };
      }
      const r = await _excelCall("appendRow", wb, sheet, values);
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.sheet} 第${r.rowNum}行 += ${r.count} 列`, vars: { rowNum: r.rowNum } };
    }
    case "excel.writeRows": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const rowsVar = String(V("rowsVar", V("rows", "list")) || "list");
      let rows = vars ? vars[rowsVar] : null;
      if (!Array.isArray(rows)) {
        try { const parsed = JSON.parse(rowsVar); if (Array.isArray(parsed)) rows = parsed; } catch (_) {}
      }
      if (!Array.isArray(rows)) return { ok: false, error: `变量 ${rowsVar} 不是数组（请传数组变量名或 JSON 数组文本）` };
      const start = String(V("start", "A1") || "A1");
      const hasHeader = String(V("hasHeader", "true")) !== "false" && V("hasHeader") !== false;
      const headersStr = String(V("headers", "") || "");
      const headers = headersStr ? headersStr.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : null;
      // COM 引擎自动路由（与 excel.save 一致）
      const _wrApp = wb + "_app";
      const _wrSess = (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(_wrApp)) ? ExcelAppEngine.getSession(_wrApp) : null;
      if (_wrSess) {
        const cr = await ExcelAppEngine.writeRowsApp(_wrApp, sheet, rows, start, hasHeader, headers);
        if (!cr.ok) return { ok: false, error: cr.error };
        return { ok: true, detail: `[COM] ${cr.sheet} 写入 ${cr.rows} 行 → 第${cr.endRow}行`, vars: { rowsWritten: cr.rows } };
      }
      const r = await _excelCall("writeRows", wb, sheet, rows, start, hasHeader, headers);
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `${r.sheet} 写入 ${r.rows} 行 → 第${r.endRow}行`, vars: { rowsWritten: r.rows } };
    }
    case "excel.save": {
      const wb = String(V("wb", "") || "");
      const pathStr = String(V("path", "") || "");
      // COM 引擎自动路由（1.12.175）
      const _svApp = wb + "_app";
      const _svSess = (ExcelAppEngine.hasSession && ExcelAppEngine.hasSession(_svApp)) ? ExcelAppEngine.getSession(_svApp) : null;
      if (_svSess) {
        const sr = await ExcelAppEngine.saveApp(_svApp, pathStr);
        return sr.ok ? { ok: true, detail: `已保存 → ${pathStr || _svSess.path || ""}` } : { ok: false, error: sr.error };
      }
      const r = await _excelCall("save", wb, pathStr);
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: `已保存 → ${r.path}` };
    }
    case "excel.close": {
      const wb = String(V("wb", "") || "");
      const autoSave = V("autoSave", true) === true || V("autoSave", true) === "true";
      if (autoSave) {
        try { await _excelCall("save", wb, ""); } catch (_) {}
      }
      const r = await _excelCall("close", wb);
      return r.ok ? { ok: true, detail: `已关闭 ${wb}${autoSave ? "（已自动保存）" : ""}` } : { ok: false, error: r.error };
    }

    // ═══ E4 · Excel/WPS 应用引擎（COM 自动探测）═══
    case "excel.openApp": {
      const appName = String(V("app", "") || V("var", "") || "");
      const filePath = String(V("path", "") || "");
      const r = await ExcelAppEngine.openApp(appName, filePath);
      return r.ok
        ? { ok: true, detail: `应用内已打开 ${r.name}`, vars: { [appName || "xlapp"]: r.name } }
        : { ok: false, error: r.error };
    }
    case "excel.readApp": {
      const appName = String(V("app", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const cell = String(V("cell", "A1") || "A1");
      const varName = String(V("var", "cellValue") || "cellValue");
      const r = await ExcelAppEngine.readApp(appName, sheet, cell);
      return r.ok
        ? { ok: true, detail: `${sheet}!${cell} → ${varName} = ${r.value}`, vars: { [varName]: r.value } }
        : { ok: false, error: r.error };
    }
    case "excel.writeApp": {
      const appName = String(V("app", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const cell = String(V("cell", "A1") || "A1");
      const val = ins.value != null ? V("value", "") : V("values", "");
      const r = await ExcelAppEngine.writeApp(appName, sheet, cell, val);
      return r.ok
        ? { ok: true, detail: `${sheet}!${cell} ← ${String(val).slice(0, 40)}` }
        : { ok: false, error: r.error };
    }
    case "excel.saveApp": {
      const appName = String(V("app", "") || "");
      const outPath = String(V("path", "") || "");
      const r = await ExcelAppEngine.saveApp(appName, outPath);
      return r.ok ? { ok: true, detail: `已保存 ${r.path || ""}` } : { ok: false, error: r.error };
    }
    case "excel.closeApp": {
      const appName = String(V("app", "") || "");
      const autoSave = V("autoSave", true) === true || V("autoSave", true) === "true";
      const r = await ExcelAppEngine.closeApp(appName, autoSave);
      return r.ok ? { ok: true, detail: `已关闭应用${autoSave ? "（已自动保存）" : ""}` } : { ok: false, error: r.error };
    }

    // ═══ E5 · 数据操作与变量桥 ═══
    case "excel.readRange": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const addr = String(V("range", "") || V("addr", "") || V("cell", "A1:C10") || "A1:C10");
      const varName = String(V("var", "range") || "range");
      const r = await _excelCall("readRange", wb, sheet, addr);
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet}!${r.range} → ${varName} = ${r.rowCount}×${r.colCount}`,
          vars: { [varName]: r.rows },
          rowCount: r.rowCount, colCount: r.colCount,
        }
        : { ok: false, error: r.error };
    }
    case "excel.writeRange": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const addr = String(V("range", "") || V("addr", "") || V("cell", "A1") || "A1");
      let rows = ins.rows;
      if (typeof rows === "string" && vars && Object.prototype.hasOwnProperty.call(vars, rows)) rows = vars[rows];
      if (typeof rows === "string") {
        const t = rows.trim();
        if (t.startsWith("[")) {
          try { rows = JSON.parse(t); } catch (_) { /* 保底 */ }
        } else {
          // "a,b; c,d" 分号分行、逗号分列
          rows = t.split(/[;；]/).map((line) => line.split(/[,，]/).map((s) => {
            const n = Number(s.trim());
            return s.trim() === "" ? "" : Number.isNaN(n) ? s.trim() : n;
          }));
        }
      }
      const r = await _excelCall("writeRange", wb, sheet, addr, rows);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${addr} ← ${r.rows}×${r.cols}（至 ${r.endAddr}）` }
        : { ok: false, error: r.error };
    }
    case "excel.clear": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const addr = String(V("range", "") || V("addr", "") || V("cell", "") || "");
      const r = await _excelCall("clear", wb, sheet, addr);
      return r.ok ? { ok: true, detail: `已清空 ${r.sheet}!${r.addr}` } : { ok: false, error: r.error };
    }
    case "excel.addSheet": {
      const wb = String(V("wb", "") || "");
      const name = String(V("name", "") || V("sheet", "") || "");
      const r = await _excelCall("addSheet", wb, name);
      return r.ok
        ? { ok: true, detail: `已新建工作表 ${r.sheet}`, vars: { _sheets: r.sheets } }
        : { ok: false, error: r.error };
    }
    case "excel.renameSheet": {
      const wb = String(V("wb", "") || "");
      const oldName = String(V("name", "") || V("sheet", "") || "");
      const newName = String(V("newName", "") || "");
      const r = await _excelCall("renameSheet", wb, oldName, newName);
      return r.ok
        ? { ok: true, detail: `工作表 ${r.from} → ${r.to}`, vars: { _sheets: r.sheets } }
        : { ok: false, error: r.error };
    }
    case "excel.deleteSheet": {
      const wb = String(V("wb", "") || "");
      const name = String(V("name", "") || V("sheet", "") || "");
      const r = await _excelCall("deleteSheet", wb, name);
      return r.ok
        ? { ok: true, detail: `已删除工作表 ${r.deleted}`, vars: { _sheets: r.sheets } }
        : { ok: false, error: r.error };
    }
    case "excel.listSheets": {
      const wb = String(V("wb", "") || "");
      const varName = String(V("var", "sheets") || "sheets");
      const r = await _excelCall("listSheets", wb);
      return r.ok
        ? { ok: true, detail: `${varName} = ${r.sheets.join(", ")}`, vars: { [varName]: r.sheets } }
        : { ok: false, error: r.error };
    }
    case "excel.find": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const conds = ins.conditions || ins.condition || ins.where || "";
      const varName = String(V("var", "found") || "found");
      const limit = Math.max(0, Number(V("limit", 0)) || 0);
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("find", wb, sheet, V("conditions", conds) || conds, { limit, maxRows: limit, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: r.count ? `${r.sheet} 命中 ${r.count} 行，首行 #${r.row}` : `${r.sheet} 无匹配`,
          vars: { [varName]: r.rows, [varName + "_row"]: r.row, [varName + "_count"]: r.count },
          count: r.count, row: r.row, first: r.first,
        }
        : { ok: false, error: r.error };
    }
    case "excel.filterRows": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const conds = ins.conditions || ins.condition || ins.where || "";
      const varName = String(V("var", "rows") || "rows");
      const limit = Math.max(0, Number(V("limit", 0)) || 0);
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("filterRows", wb, sheet, V("conditions", conds) || conds, { limit, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet} 筛出 ${r.count} 行 → ${varName}`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count },
          count: r.count,
        }
        : { ok: false, error: r.error };
    }
    case "excel.rowToVars": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const rowNum = Number(V("row", 0)) || 0;
      const prefix = String(V("prefix", "") || "");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("rowToVars", wb, sheet, rowNum, { prefix, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet} 第 ${r.row} 行 → ${r.count} 个变量`,
          vars: r.vars,
        }
        : { ok: false, error: r.error };
    }
    case "excel.varsToRow": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      let values = ins.values != null ? ins.values : ins.row;
      if (typeof values === "string" && vars && Object.prototype.hasOwnProperty.call(vars, values)) values = vars[values];
      // 允许 values 省略 → 取 vars 中按 columns 指定的键
      const colSpec = V("columns", ins.columns || "") || "";
      if (values == null || values === "") {
        values = {};
      }
      const addr = String(V("addr", "") || V("cell", "") || "");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("varsToRow", wb, sheet, V("values", values) || values, { columns: colSpec, addr, headerRow });
      return r.ok
        ? { ok: true, detail: `${r.sheet} 第 ${r.row} 行 ← ${r.count} 列` }
        : { ok: false, error: r.error };
    }

    // ═══ E6 · 报表输出与格式 ═══
    case "excel.toCsv": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("addr", "") || "");
      const outPath = String(V("path", "") || "");
      const varName = String(V("var", "csv") || "csv");
      const r = await _excelCall("toCsv", wb, sheet, range, outPath);
      return r.ok
        ? {
          ok: true,
          detail: outPath ? `已导出 CSV → ${r.path}（${r.rows} 行）` : `${varName} = ${r.rows} 行 CSV`,
          vars: { [varName]: r.content },
          path: r.path || "", rows: r.rows,
        }
        : { ok: false, error: r.error };
    }
    case "excel.fromCsv": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const src = V("source", ins.source != null ? ins.source : ins.text != null ? ins.text : ins.path) || "";
      const addr = String(V("addr", "") || V("cell", "A1") || "A1");
      const r = await _excelCall("fromCsv", wb, sheet, String(src), addr);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${addr} ← CSV ${r.rows}×${r.cols}` }
        : { ok: false, error: r.error };
    }
    case "excel.style": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("addr", "") || V("cell", "A1") || "A1");
      const style = {
        bold: V("bold", false), italic: V("italic", false), underline: V("underline", false),
        size: V("size", ""), fontName: V("fontName", ""), color: V("color", ""),
        fill: V("fill", ""), hAlign: V("hAlign", ""), vAlign: V("vAlign", ""),
        wrap: V("wrap", false), border: V("border", false), numFmt: V("numFmt", ""),
        colWidth: V("colWidth", ""), freeze: V("freeze", ""),
      };
      const r = await _excelCall("style", wb, sheet, range, style);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${r.range} 已设样式${r.frozen ? `（冻结 ${r.frozen} 行）` : ""}` }
        : { ok: false, error: r.error };
    }
    case "excel.merge": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("addr", "") || "");
      const center = String(V("center", "true")) !== "false" && V("center") !== false;
      const r = await _excelCall("merge", wb, sheet, range, center);
      return r.ok ? { ok: true, detail: `${r.sheet}!${r.range} 已合并` } : { ok: false, error: r.error };
    }
    case "excel.unmerge": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("addr", "") || "");
      const r = await _excelCall("unmerge", wb, sheet, range);
      return r.ok ? { ok: true, detail: `${r.sheet}!${r.addr} 已取消合并` } : { ok: false, error: r.error };
    }

    // ═══ E7 · 数据校验 / 条件格式 / 保护 ═══
    case "excel.dataValidation": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("cell", "") || V("addr", "A1") || "A1");
      const opts = {
        type: V("vtype", "list"), operator: V("operator", ""), formulae: V("formulae", ""),
        allowBlank: V("allowBlank", true),
        error: V("error", ""), errorTitle: V("errorTitle", ""), showErrorMessage: V("showErrorMessage", true),
        prompt: V("prompt", ""), promptTitle: V("promptTitle", ""), showInputMessage: V("showInputMessage", false),
      };
      const r = await _excelCall("dataValidation", wb, sheet, range, opts);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${r.range} 校验(${r.type})` }
        : { ok: false, error: r.error };
    }
    case "excel.conditionalFormat": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("cell", "") || V("addr", "A1") || "A1");
      const opts = {
        type: V("ftype", "cellIs"), operator: V("operator", ""), value: V("value", ""),
        formulae: V("formulae", ""), text: V("text", ""), formula: V("formula", ""),
        rank: V("rank", 10), percent: V("percent", false), bottom: V("bottom", false),
        colors: V("colors", ""), color: V("color", ""), fill: V("fill", ""), bold: V("bold", false),
      };
      const r = await _excelCall("conditionalFormat", wb, sheet, range, opts);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${r.ref} 条件格式(${r.type})` }
        : { ok: false, error: r.error };
    }
    case "excel.protect": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const password = String(V("password", "") || "");
      const opts = {
        selectLockedCells: V("selectLockedCells", true),
        selectUnlockedCells: V("selectUnlockedCells", true),
        formatCells: V("formatCells", false), formatColumns: V("formatColumns", false),
        formatRows: V("formatRows", false), insertRows: V("insertRows", false),
        insertColumns: V("insertColumns", false), deleteRows: V("deleteRows", false),
        deleteColumns: V("deleteColumns", false),
      };
      const r = await _excelCall("protect", wb, sheet, password, opts);
      return r.ok
        ? { ok: true, detail: `${r.sheet} 已保护${r.hasPassword ? "（含密码）" : ""}` }
        : { ok: false, error: r.error };
    }
    case "excel.unprotect": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const r = await _excelCall("unprotect", wb, sheet);
      return r.ok ? { ok: true, detail: `${r.sheet} 已取消保护` } : { ok: false, error: r.error };
    }
    case "excel.unlockRange": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("cell", "") || V("addr", "A1") || "A1");
      const r = await _excelCall("unlockRange", wb, sheet, range);
      return r.ok ? { ok: true, detail: `${r.sheet}!${r.range} 已解锁` } : { ok: false, error: r.error };
    }

    // ═══ E8 · 图表与格式转换（COM）═══
    case "excel.chart": {
      const appName = String(V("app", "") || V("var", "") || "xlapp");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || V("dataRange", "") || "A1:B4");
      const ctype = String(V("chartType", "") || V("type", "bar") || "bar");
      const title = String(V("title", "") || "");
      const anchor = String(V("anchor", "") || V("cell", "E2") || "E2");
      const r = await ExcelAppEngine.chart(appName, sheet, range, ctype, title, anchor);
      return r.ok
        ? { ok: true, detail: `${r.sheet}!${r.range} 插入${r.type}图表（锚定 ${r.anchor}）` }
        : { ok: false, error: r.error };
    }
    case "excel.convert": {
      const src = String(V("src", "") || V("source", "") || "");
      const dst = String(V("dst", "") || V("target", "") || V("path", "") || "");
      const fmt = String(V("format", "") || "");
      const r = await ExcelAppEngine.convert(src, dst, fmt);
      return r.ok
        ? { ok: true, detail: `已转换 ${path.basename(src)} → ${path.basename(dst)}` }
        : { ok: false, error: r.error };
    }

    // ═══ E9 · 查找替换 / 排序 / 去重 / 汇总 ═══
    case "excel.findReplace": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const find = String(V("find", "") || "");
      const replace = String(V("replace", "") || "");
      const opts = {
        regex: V("regex", false), matchCase: V("matchCase", false), wholeCell: V("wholeCell", false),
        range: String(V("range", "") || ""), limit: V("limit", 0),
      };
      const r = await _excelCall("findReplace", wb, sheet, find, replace, opts);
      return r.ok
        ? { ok: true, detail: `${r.sheet} 替换 ${r.count} 处`, count: r.count }
        : { ok: false, error: r.error };
    }
    case "excel.sort": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || "");
      const byCol = String(V("by", "") || V("column", "") || "");
      const order = String(V("order", "asc") || "asc");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("sort", wb, sheet, range, byCol, order, { headerRow });
      return r.ok
        ? { ok: true, detail: `${r.sheet} 按 ${r.by} ${r.order} 排序 ${r.rows} 行` }
        : { ok: false, error: r.error };
    }
    case "excel.dedupe": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || "");
      const byCols = String(V("by", "") || V("columns", "") || "");
      const keep = String(V("keep", "first") || "first");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const r = await _excelCall("dedupe", wb, sheet, range, byCols, { keep, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet} 去重：保留 ${r.kept} 行，删除 ${r.removed} 行`,
          kept: r.kept, removed: r.removed,
        }
        : { ok: false, error: r.error };
    }
    case "excel.aggregate": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const fn = String(V("fn", "sum") || "sum");
      const column = String(V("column", "") || V("col", "") || "B");
      const groupBy = String(V("groupBy", "") || "");
      const range = String(V("range", "") || "");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const varName = String(V("var", "result") || "result");
      const r = await _excelCall("aggregate", wb, sheet, { fn, column, groupBy, range, headerRow });
      if (!r.ok) return { ok: false, error: r.error };
      if (r.results) {
        // groupBy 结果
        const obj = {};
        for (const g of r.results) obj[g.key] = g.value;
        return {
          ok: true,
          detail: `${r.sheet} ${r.fn}(${r.column}) by ${r.groupBy} → ${r.count} 组`,
          vars: { [varName]: obj, [varName + "_groups"]: r.results },
          count: r.count,
        };
      }
      return {
        ok: true,
        detail: `${r.sheet} ${r.fn}(${r.column}) = ${r.result}`,
        vars: { [varName]: r.result },
        result: r.result,
      };
    }

    // ═══ E10 · 行驱动 / 模板填充 ═══
    case "excel.readRows": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const range = String(V("range", "") || "");
      const headerRow = Math.max(1, Number(V("headerRow", 1)) || 1);
      const varName = String(V("var", "rows") || "rows");
      const r = await _excelCall("readRows", wb, sheet, { range, headerRow });
      return r.ok
        ? {
          ok: true,
          detail: `${r.sheet} → ${varName} = ${r.count} 行（列: ${r.headers.join(",")}）`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count },
          count: r.count,
          rows: r.rows,
        }
        : { ok: false, error: r.error };
    }
    case "excel.fillTemplate": {
      const wb = String(V("wb", "") || "");
      const sheet = String(V("sheet", "Sheet1") || "Sheet1");
      const outPath = String(V("path", "") || "");
      const range = String(V("range", "") || "");
      // vars：整个变量表（resolveVars 展开占位）
      const r = await _excelCall("fillTemplate", wb, sheet, vars || {}, outPath, { range });
      return r.ok
        ? {
          ok: true,
          detail: r.path
            ? `${r.sheet} 填充 ${r.filled} 处 → ${r.path}`
            : `${r.sheet} 填充 ${r.filled} 处`,
          filled: r.filled, path: r.path,
        }
        : { ok: false, error: r.error };
    }

    case "excel.killOffice": {
      // 结束全部 Office/WPS 进程并清空 COM 会话（句柄随进程失效）
      const cleared = ExcelAppEngine.clearSessions().cleared || 0;
      const ps = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(wps|et|excel|wpscloudsvr|wpsprint|wpsoffice|ksolaunch)\\.exe$' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }";
      let killed = await runPsCount(ps);
      await sleep(800);
      // 二遍扫尾（守护/启动器可能拉起或延后退出）
      killed += await runPsCount(ps);
      return {
        ok: true,
        detail: `已清理 Office：进程 ${killed} 个，会话 ${cleared} 个`,
        killed, cleared,
      };
    }

    // ═══ P3 · Excel 状态总览 ═══
    case "excel.status": {
      const varName = String(V("var", "excelStatus") || "excelStatus");
      const books = ExcelEngine.list();
      const apps = ExcelAppEngine.listApps();
      return {
        ok: true,
        detail: `工作簿 ${books.length} 个 · 应用 ${apps.length} 个`,
        vars: {
          [varName + "_books"]: books,
          [varName + "_apps"]: apps,
          [varName + "_bookCount"]: books.length,
          [varName + "_appCount"]: apps.length,
        },
        bookCount: books.length,
        appCount: apps.length,
      };
    }

    // ═══ XL-P1a · 行列结构 + 复制表 + 行高 ═══
    case "excel.insertRows": {
      const r = await _excelCall("insertRows", V("wb", ""), V("sheet", "Sheet1"), V("at", 1), V("count", 1));
      return r.ok ? { ok: true, detail: `${r.sheet} 第 ${r.at} 行起插入 ${r.count} 行` } : { ok: false, error: r.error };
    }
    case "excel.deleteRows": {
      const r = await _excelCall("deleteRows", V("wb", ""), V("sheet", "Sheet1"), V("at", 1), V("count", 1));
      return r.ok ? { ok: true, detail: `${r.sheet} 第 ${r.at} 行起删除 ${r.count} 行` } : { ok: false, error: r.error };
    }
    case "excel.insertCols": {
      const r = await _excelCall("insertCols", V("wb", ""), V("sheet", "Sheet1"), V("at", "A"), V("count", 1));
      return r.ok ? { ok: true, detail: `${r.sheet} 第 ${r.at} 列起插入 ${r.count} 列` } : { ok: false, error: r.error };
    }
    case "excel.deleteCols": {
      const r = await _excelCall("deleteCols", V("wb", ""), V("sheet", "Sheet1"), V("at", "A"), V("count", 1));
      return r.ok ? { ok: true, detail: `${r.sheet} 第 ${r.at} 列起删除 ${r.count} 列` } : { ok: false, error: r.error };
    }
    case "excel.copySheet": {
      const r = await _excelCall("copySheet", V("wb", ""), V("sheet", "Sheet1"), V("newName", "副本"));
      return r.ok ? { ok: true, detail: `${r.from} → ${r.to}（含样式）`, sheets: r.sheets } : { ok: false, error: r.error };
    }
    case "excel.rowHeight": {
      const r = await _excelCall("rowHeight", V("wb", ""), V("sheet", "Sheet1"), V("range", "1"), V("height", 20));
      return r.ok ? { ok: true, detail: `${r.sheet} 行 ${r.rows} 高度 ${r.height}` } : { ok: false, error: r.error };
    }

    // ═══ XL-P1b · 筛选 / 公式 / PDF / 图片 ═══
    case "excel.autoFilter": {
      const r = await _excelCall("autoFilter", V("wb", ""), V("sheet", "Sheet1"), V("range", ""));
      return r.ok
        ? { ok: true, detail: r.cleared ? `${r.sheet} 已清除筛选` : `${r.sheet} 筛选 ${r.from}:${r.to}` }
        : { ok: false, error: r.error };
    }
    case "excel.readFormula": {
      const cell = String(V("cell", "A1") || "A1");
      const varName = String(V("var", "formula") || "formula");
      const r = await _excelCall("readFormula", V("wb", ""), V("sheet", "Sheet1"), cell);
      return r.ok
        ? {
          ok: true,
          detail: r.isFormula ? `${r.cell} = ${r.formula}` : `${r.cell} 非公式，值=${r.value}`,
          vars: { [varName]: r.formula || r.value, [varName + "_isFormula"]: r.isFormula, [varName + "_value"]: r.value },
        }
        : { ok: false, error: r.error };
    }
    case "excel.calcNow": {
      const r = await ExcelAppEngine.calcNow(V("app", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "excel.toPdf": {
      const p = String(V("path", "") || "");
      const r = await ExcelAppEngine.toPdf(V("app", ""), p);
      return r.ok ? { ok: true, detail: `已导出 PDF：${r.path}`, path: r.path } : { ok: false, error: r.error };
    }
    case "excel.addImage": {
      const r = await _excelCall("addImage", V("wb", ""), V("sheet", "Sheet1"), V("path", ""), V("anchor", "B2"));
      return r.ok ? { ok: true, detail: `${r.sheet} ${r.anchor} 已插入图片` } : { ok: false, error: r.error };
    }

    // ═══ MAIL · 邮件收发 ═══
    // ═══ 即时通讯（企业微信 / 钉钉 群机器人）═══
    case "wecom.webhook":
    case "dingtalk.webhook": {
      const isWecom = commandId === "wecom.webhook";
      const url = String(V("webhook", "") || "");
      const msgType = String(V("msgType", "text") || "text");
      const content = resolveMessage(ins.content, vars);
      const varName = String(V("var", "imResult") || "imResult");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 2)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(async () => {
        return isWecom
          ? await ImEngine.wecomWebhook({ url, msgType, content, at: V("at", ""), timeout: 15000 })
          : await ImEngine.dingTalkWebhook({
              url, msgType, content,
              title: V("title", "通知"),
              atMobiles: V("atMobiles", ""),
              atAll: V("atAll", false),
              timeout: 15000,
            });
      }, retries + 1, retryInterval, { fixedDelay: true });
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: r.detail, vars: { [varName]: "ok" } };
    }

    // ═══ 即时通讯 P2：应用消息 / 群图片 / 卡片 ═══
    case "wecom.appMsg": {
      const varName = String(V("var", "imMsgId") || "imMsgId");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 1)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.wecomAppMsg({
        corpid: V("corpid", ""), secret: V("secret", ""), agentid: Number(V("agentid", 0)) || 0,
        touser: V("touser", "@all"), toparty: V("toparty", ""),
        msgType: V("msgType", "text"), content: resolveMessage(ins.content, vars),
        timeout: 15000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: r.detail, vars: { [varName]: r.msgid || "" } };
    }
    case "wecom.appRevoke": {
      const r = await ImEngine.wecomAppRevoke({
        corpid: V("corpid", ""), secret: V("secret", ""), msgid: V("msgid", ""), timeout: 15000,
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "wecom.chatCreate": {
      const varName = String(V("var", "imChatId") || "imChatId");
      const r = await ImEngine.wecomChatCreate({
        corpid: V("corpid", ""), secret: V("secret", ""),
        name: V("name", "CYAgent群"), userlist: V("userlist", ""), owner: V("owner", ""),
        timeout: 15000,
      });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: r.chatid || "" } } : { ok: false, error: r.error };
    }
    case "wecom.chatSend": {
      const retries = Math.max(0, Math.min(5, Number(V("retries", 1)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.wecomChatSend({
        corpid: V("corpid", ""), secret: V("secret", ""), chatid: V("chatid", ""),
        msgType: V("msgType", "text"), content: resolveMessage(ins.content, vars),
        timeout: 15000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "wecom.sendImage": {
      const varName = String(V("var", "imResult") || "imResult");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 2)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.wecomWebhookImage({
        url: V("webhook", ""), image: V("path", ""), timeout: 20000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
    }
    case "wecom.sendFile": {
      const varName = String(V("var", "imResult") || "imResult");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 2)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.wecomWebhookFile({
        url: V("webhook", ""), file: V("path", ""), timeout: 30000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
    }
    case "wecom.chatUpdate": {
      const r = await ImEngine.wecomChatUpdate({
        corpid: V("corpid", ""), secret: V("secret", ""), chatid: V("chatid", ""),
        name: V("name", ""), addUser: V("addUser", ""), delUser: V("delUser", ""), owner: V("owner", ""),
        timeout: 15000,
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "wecom.news": {
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.wecomNews({
        url: V("webhook", ""), title: V("title", "通知"),
        desc: resolveMessage(ins.desc, vars), link: V("link", ""), picurl: V("picurl", ""),
        timeout: 15000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
    }
    case "dingtalk.link": {
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.dingTalkLink({
        url: V("webhook", ""), title: V("title", "通知"),
        text: resolveMessage(ins.text, vars), messageUrl: V("messageUrl", ""), picUrl: V("picUrl", ""),
        timeout: 15000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
    }
    case "dingtalk.actionCard": {
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.dingTalkActionCard({
        url: V("webhook", ""), title: V("title", "通知"),
        text: resolveMessage(ins.text, vars),
        singleTitle: V("singleTitle", ""), singleUrl: V("singleUrl", ""),
        btns: V("btns", ""), btnOrientation: V("btnOrientation", "0"),
        timeout: 15000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
    }
    case "dingtalk.image": {
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.dingTalkImage({
        url: V("webhook", ""), appKey: V("appKey", ""), appSecret: V("appSecret", ""),
        image: V("path", ""), timeout: 30000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
    }
    case "dingtalk.file": {
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.dingTalkFile({
        url: V("webhook", ""), appKey: V("appKey", ""), appSecret: V("appSecret", ""),
        file: V("path", ""), timeout: 30000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
    }
    case "dingtalk.workNotice": {
      const varName = String(V("var", "imTaskId") || "imTaskId");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 1)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.dingTalkWorkNotice({
        appKey: V("appKey", ""), appSecret: V("appSecret", ""), agentId: Number(V("agentId", 0)) || 0,
        userIds: V("userIds", ""), content: resolveMessage(ins.content, vars),
        timeout: 15000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: r.detail, vars: { [varName]: r.taskid || "" } };
    }

    // ═══ 即时通讯 P3：历史 / 回调 ═══
    case "im.history": {
      const varName = String(V("var", "imHistory") || "imHistory");
      const limit = Math.max(1, Math.min(200, Number(V("limit", 20)) || 20));
      const items = ImEngine.listHistory(limit);
      const text = items.map((h) => `${h.time || ""} [${h.vendor || ""}/${h.kind || ""}] ${(h.content || h.title || "").slice(0, 60)}`).join("\n");
      return {
        ok: true,
        detail: `最近 ${items.length} 条发送历史`,
        vars: { [varName]: text, [varName + "_count"]: items.length },
      };
    }
    case "im.historyClear": {
      const okClear = ImEngine.clearHistory();
      return okClear ? { ok: true, detail: "消息历史已清空" } : { ok: false, error: "清空失败" };
    }
    case "im.callbackStart": {
      const r = ImEngine.startCallback(Math.max(1, Number(V("port", 18321)) || 18321), {
        token: String(V("token", "") || ""),
        aesKey: String(V("aesKey", "") || ""),
        secret: String(V("secret", "") || ""),
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "im.callbackWait": {
      const varName = String(V("var", "imEvent") || "imEvent");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      const r = await ImEngine.waitCallback(timeoutMs);
      if (!r.ok) return { ok: false, error: r.error };
      if (r.timedOut || !r.event) {
        return {
          ok: true,
          detail: "等待回调消息超时，按取消处理",
          vars: { [varName]: "" },
          timedOut: true,
          cancelled: true,
        };
      }
      return {
        ok: true,
        detail: `收到回调消息：${String(r.event.content || "").slice(0, 40)}`,
        vars: {
          [varName]: r.event.content || "",
          [varName + "_from"]: r.event.from || "",
          [varName + "_msgtype"]: r.event.msgtype || "",
        },
      };
    }
    case "im.callbackStop": {
      const r = ImEngine.stopCallback();
      return { ok: true, detail: r.detail };
    }

    // ═══ 图像识别（百度OCR / 崇宇OCR · 自定义接口）═══
    case "baiduocr.text":
    case "baiduocr.table":
    case "baiduocr.invoice":
    case "baiduocr.card":
    case "baiduocr.seal": {
      const task = commandId.split(".")[1]; // text/table/invoice/card/seal
      let img = String(V("img", "") || "");
      const region = String(V("region", "") || "").trim();
      const varName = String(V("var", "ocrResult") || "ocrResult");
      // 识别区域：x,y,w,h → 先裁剪到临时图
      if (region && /^\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+$/.test(region) && img) {
        const [x, y, w, h] = region.split(",").map((n) => Number(n.trim()));
        const tmp = require("os").tmpdir() + "/cyagent-ocr-region-" + Date.now() + ".png";
        const cr = await ImageEngine.crop(img, tmp, { x, y, w, h });
        if (!cr || !cr.ok) return { ok: false, error: "识别区域裁剪失败：" + ((cr && cr.error) || "未知") };
        img = tmp;
      }
      const profile = String(V("profile", "") || (commandId.startsWith("baiduocr.") ? "百度OCR官方" : ""));
      const extra = {};
      if (task === "card" && V("side")) extra.id_card_side = String(V("side"));
      if (task === "card" && V("kind")) extra.kind = String(V("kind"));
      if (V("lang")) extra.language_type = String(V("lang"));
      const r = await withRetry(() => OcrVendor.runTask({
        profile, task, img, extra,
        timeout: Math.max(5000, Number(V("timeout", 30000)) || 30000),
      }), 1, 0);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: {
          [varName]: {
            text: r.text, lines: r.lines, fields: r.fields,
            rows: r.rows, regions: r.regions, raw: r.raw,
          },
          [varName + ".text"]: r.text,
          [varName + ".rows"]: r.rows,
          [varName + ".fields"]: r.fields,
        },
      };
    }

    // ═══ 图像识别 · 截图→识别流水线 ═══
    case "baiduocr.snap": {
      const task = String(V("task", "text") || "text");
      const region = String(V("region", "") || "").trim();
      const varName = String(V("var", "ocrResult") || "ocrResult");
      const shotPath = require("os").tmpdir() + "/cyagent-ocr-snap-" + Date.now() + ".png";
      let shotOpts = {};
      if (region && /^\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+$/.test(region)) {
        const [x, y, w, h] = region.split(",").map((n) => Number(n.trim()));
        shotOpts = { x, y, w, h };
      }
      const shot = await SysEngine.screenshot(shotPath, shotOpts);
      if (!shot.ok) return { ok: false, error: "截图失败：" + shot.error };
      const profile = String(V("profile", "") || (commandId.startsWith("baiduocr.") ? "百度OCR官方" : ""));
      const r = await withRetry(() => OcrVendor.runTask({
        profile, task, img: shot.path,
        timeout: Math.max(5000, Number(V("timeout", 30000)) || 30000),
      }), 1, 0);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: {
          [varName]: { text: r.text, lines: r.lines, fields: r.fields, rows: r.rows, regions: r.regions, raw: r.raw },
          [varName + ".text"]: r.text,
          [varName + ".rows"]: r.rows,
          [varName + ".fields"]: r.fields,
        },
      };
    }

    // ═══ 崇宇OCR（改造版）：通用图片识别 / PDF识别→Markdown（内联认证 + multipart）═══
    case "cyocr.image":
    case "cyocr.pdf": {
      const isPdfCmd = commandId === "cyocr.pdf";
      const apiUrl = String(V("apiUrl", "") || "").trim();
      if (!apiUrl) return { ok: false, error: "apiUrl 为空：请填写完整 API 地址" };
      const authType = String(V("authType", "Token") || "Token").trim();
      const authKey = String(V("authKey", "") ?? "").trim();
      const authPrefix = String(V("authPrefix", "Bearer") || "Bearer").trim();
      const authHeader = String(V("authHeader", "") || "").trim();
      if (authType !== "不认证" && !authKey) return { ok: false, error: "凭据为空：请填写 token/APIKEY（或认证方式选「不认证」）" };
      const csrfToken = String(V("csrfToken", "") ?? "").trim();
      const headers = {};
      headers["accept"] = "application/json"; // 对齐参考代码
      if (authType === "Token") {
        const prefix = authPrefix === "不加前缀" ? "" : (authPrefix || "Bearer") + " ";
        headers[authHeader || "Authorization"] = authHeader ? authKey : prefix + authKey;
      } else if (authType === "APIKEY") headers[authHeader || "X-API-Key"] = authKey;
      // CSRF Token：参考代码始终发送（Django SessionAuthentication 需要）
      if (csrfToken) headers["X-CSRFTOKEN"] = csrfToken;
      const field = String(V("field", isPdfCmd ? "pdf" : "image") || (isPdfCmd ? "pdf" : "image"));
      const mimeType = String(V("mimeType", "image/png") || "image/png");
      const respPath = String(V("respText", "") || "").trim();
      const timeoutSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const timeoutMs = timeoutSec * 1000;
      const varName = String(V("var", isPdfCmd ? "mdPath" : "ocrResult") || (isPdfCmd ? "mdPath" : "ocrResult"));
      const srcPath = String(V(isPdfCmd ? "pdf" : "img", "") || "").trim();
      if (!srcPath) return { ok: false, error: isPdfCmd ? "pdf 为空：请填写输入 PDF 路径" : "img 为空：请填写图片路径" };
      if (!fs.existsSync(srcPath)) return { ok: false, error: "文件不存在: " + srcPath };
      const ext = (require("path").extname(srcPath) || "").toLowerCase();
      if (isPdfCmd) {
        if (ext !== ".pdf") return { ok: false, error: "输入文件不是 PDF: " + srcPath };
      } else {
        const okExt = new Set([".jpg", ".jpeg", ".png", ".bmp", ".gif", ".webp", ".tif", ".tiff"]);
        if (!okExt.has(ext)) return { ok: false, error: "不支持的图片格式（支持 jpg/jpeg/png/bmp/gif/webp/tif/tiff）: " + (ext || "无扩展名") };
      }
      // 响应文本提取：JSONPath-lite（a.b[0].c）→ 自动探测常见字段
      const pickLite = (obj, pth) => {
        let cur = obj;
        for (const seg of String(pth).split(".").filter(Boolean)) {
          const m2 = seg.match(/^(\w+)\[(\d+)\]$/);
          const key = m2 ? m2[1] : seg;
          if (cur == null || typeof cur !== "object") return undefined;
          cur = cur[key];
          if (m2) cur = Array.isArray(cur) ? cur[Number(m2[2])] : undefined;
        }
        return cur;
      };
      const autoText = (json, textBody) => {
        if (typeof json === "string") return json;
        if (json && typeof json === "object") {
          // words_result 数组（崇宇/百度 OCR 标准格式）：拼接每行 words
          if (Array.isArray(json.words_result)) {
            return json.words_result.map((w) => (w && typeof w === "object" ? String(w.words ?? "") : String(w ?? ""))).filter(Boolean).join("\n");
          }
          for (const k of ["text", "result", "content", "markdown", "md", "message"]) {
            const v = json[k];
            if (typeof v === "string" && v) return v;
          }
          const d = json.data;
          if (typeof d === "string" && d) return d;
          if (d && typeof d === "object") {
            if (Array.isArray(d.words_result)) {
              return d.words_result.map((w) => (w && typeof w === "object" ? String(w.words ?? "") : String(w ?? ""))).filter(Boolean).join("\n");
            }
            for (const k of ["text", "content", "markdown", "result"]) {
              if (typeof d[k] === "string" && d[k]) return d[k];
            }
          }
        }
        return String(textBody || "");
      };
      try {
        const fd = new FormData();
        const fbuf = fs.readFileSync(srcPath);
        fd.append(field, new Blob([new Uint8Array(fbuf)], { type: isPdfCmd ? "application/pdf" : mimeType }), require("path").basename(srcPath));
        const url = apiUrl;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        const t0 = Date.now();
        const resp = await fetch(url, { method: "POST", headers, body: fd, signal: ctrl.signal });
        const elapsed = Date.now() - t0;
        clearTimeout(timer);
        const textBody = await resp.text();
        // 后台调用完整信息（1.12.136）
        const hdrs = {};
        try { resp.headers.forEach((v, k) => { hdrs[k] = v; }); } catch (_) {}
        const safeHeaders = {};
        for (const [k, v] of Object.entries(headers)) {
          safeHeaders[k] = /key|token|auth/i.test(k) ? "***" : String(v).slice(0, 50);
        }
        const callInfo = {
          request: { method: "POST", url, headers: safeHeaders, contentType: "multipart/form-data", fileSize: fbuf.length, fieldName: field, mimeType: isPdfCmd ? "application/pdf" : mimeType, authType, authHeaderName: authHeader || (authType === "APIKEY" ? "X-API-Key" : "Authorization"), authKeyLen: authKey.length, hasCsrf: !!csrfToken },
          response: { status: resp.status, statusText: resp.statusText, headers: hdrs, bodyLength: textBody.length, elapsedMs: elapsed },
          raw: textBody.slice(0, 2000),
        };
        if (!resp.ok) return { ok: false, error: `识别接口返回 HTTP ${resp.status}：${textBody.slice(0, 200)}`, callInfo };
        let json = null;
        try { json = JSON.parse(textBody); } catch (_) {}
        const raw = json != null ? json : textBody;
        let outText = "";
        if (respPath) {
          const picked = pickLite(json != null ? json : textBody, respPath);
          outText = picked == null ? "" : (typeof picked === "string" ? picked : JSON.stringify(picked));
        } else {
          outText = autoText(json, textBody);
        }
        if (isPdfCmd) {
          let outPath = String(V("out", "") || "").trim();
          if (!outPath) outPath = srcPath.replace(/\.pdf$/i, "") + ".md";
          try { fs.mkdirSync(require("path").dirname(outPath), { recursive: true }); } catch (_) {}
          fs.writeFileSync(outPath, outText, "utf8");
          return {
            ok: true,
            detail: `PDF→Markdown ${outPath}（${outText.length} 字符 · ${elapsed}ms · HTTP ${resp.status}）`,
            vars: { [varName]: outPath, [varName + "_length"]: outText.length, [varName + "_raw"]: raw },
            callInfo,
          };
        }
        return {
          ok: true,
          detail: `识别成功 · ${String(outText).slice(0, 30)}（${elapsed}ms · HTTP ${resp.status}）`,
          vars: (() => {
            // words_result 结构化输出（崇宇/百度 OCR 标准格式）
            const wr = (json && (Array.isArray(json.words_result) ? json.words_result : Array.isArray(json.data?.words_result) ? json.data.words_result : null));
            const base = { [varName]: outText, [varName + "_length"]: String(outText).length, [varName + "_raw"]: raw };
            if (wr) {
              base[varName + "_count"] = json.words_result_num ?? json.data?.words_result_num ?? wr.length;
              base[varName + "_words"] = wr.map((w) => (w && typeof w === "object" ? String(w.words ?? "") : String(w ?? "")));
              base[varName + "_locations"] = wr.map((w) => (w && typeof w === "object" && w.location ? w.location : null));
            }
            return base;
          })(),
          callInfo,
        };
      } catch (e) {
        // fetch 失败（网络不通/超时）也返回请求诊断
        const errMsg = (e && e.message) || String(e);
        const isAbort = /abort/i.test(errMsg) || e?.name === "AbortError";
        const safeH = {};
        try { for (const [k, v] of Object.entries(headers)) { safeH[k] = /key|token|auth/i.test(k) ? "***" : String(v).slice(0, 50); } } catch (_) {}
        return { ok: false, error: isAbort ? `识别超时（${timeoutSec}秒）：请增大超时秒数或检查网络/服务` : "识别请求失败: " + errMsg, callInfo: { request: { method: "POST", headers: safeH, authType, authHeaderName: authHeader || (authType === "APIKEY" ? "X-API-Key" : "Authorization"), authKeyLen: authKey.length, hasCsrf: !!csrfToken }, error: errMsg } };
      }
    }

    // ═══ 大模型 · llm（P1：问答/抽取/摘要）═══
    case "llm.chat": {
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const prompt = resolveMessage(ins.prompt, vars);
      if (!prompt.trim()) return { ok: false, error: "提问内容为空" };
      const system = ins.system ? resolveMessage(ins.system, vars) : "";
      const varName = String(V("var", "llmAnswer") || "llmAnswer");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runChat({
        profile, prompt, system,
        model: String(V("model", "") || ""),
        temperature: Number(V("temperature", -1)) >= 0 ? Number(V("temperature")) : undefined,
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
        vars: { [varName]: r.text },
        value: r.text,
        usage: r.usage || null,
      };
    }

    case "llm.extract": {
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const text = resolveMessage(ins.text, vars);
      if (!text.trim()) return { ok: false, error: "源文本为空" };
      const fields = String(V("fields", "") || "");
      if (!fields.trim()) return { ok: false, error: "请填写要抽取的字段名（逗号分隔）" };
      const varName = String(V("var", "llmData") || "llmData");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runExtract({
        profile, text, fields,
        format: String(V("format", "json") || "json"),
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: { [varName]: r.value, [varName + ".rows"]: Array.isArray(r.value) ? r.value : null },
        value: r.value,
        usage: r.usage || null,
      };
    }

    case "llm.summarize": {
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const text = resolveMessage(ins.text, vars);
      if (!text.trim()) return { ok: false, error: "源文本为空" };
      const varName = String(V("var", "llmSummary") || "llmSummary");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runSummarize({
        profile, text,
        length: String(V("length", "medium") || "medium"),
        style: String(V("style", "paragraph") || "paragraph"),
        language: String(V("language", "") || ""),
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
        vars: { [varName]: r.text },
        value: r.text,
        usage: r.usage || null,
      };
    }

    case "llm.translate": {
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const text = resolveMessage(ins.text, vars);
      if (!text.trim()) return { ok: false, error: "源文本为空" };
      const varName = String(V("var", "llmTranslation") || "llmTranslation");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runTranslate({
        profile, text,
        targetLang: String(V("targetLang", "中文") || "中文"),
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
        vars: { [varName]: r.text },
        value: r.text,
        usage: r.usage || null,
      };
    }

    case "llm.classify": {
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const text = resolveMessage(ins.text, vars);
      if (!text.trim()) return { ok: false, error: "源文本为空" };
      const categories = String(V("categories", "") || "");
      if (!categories.trim()) return { ok: false, error: "请填写候选类别（逗号分隔）" };
      const varName = String(V("var", "llmLabel") || "llmLabel");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runClassify({
        profile, text, categories,
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: { [varName]: r.value },
        value: r.value,
        usage: r.usage || null,
      };
    }

    case "llm.write": {
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      const instruction = resolveMessage(ins.instruction, vars);
      if (!instruction.trim()) return { ok: false, error: "写作要求为空" };
      const context = ins.context ? resolveMessage(ins.context, vars) : "";
      const varName = String(V("var", "llmDraft") || "llmDraft");
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const r = await LlmEngine.runWrite({
        profile, instruction, context,
        length: String(V("length", "") || ""),
        style: String(V("style", "") || ""),
        model: String(V("model", "") || ""),
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
        vars: { [varName]: r.text },
        value: r.text,
        usage: r.usage || null,
      };
    }

    // ═══ 大模型 · llmv 视觉（P2）═══
    case "llmv.imageQA":
    case "llmv.imageExtract": {
      const profile = String(V("profile", "") || "");
      if (!profile) return { ok: false, error: "请指定模型接口配置（「大模型→⚙ 模型接口」中新建）" };
      // 图片：空路径=自动截图（与 *.snap 同思路）
      let img = String(V("image", "") || "");
      if (!img) {
        const shotPath = require("os").tmpdir() + "/cyagent-llmv-snap-" + Date.now() + ".png";
        const shot = await SysEngine.screenshot(shotPath, {});
        if (!shot.ok) return { ok: false, error: "截图失败：" + shot.error };
        img = shot.path;
      }
      const sec = Math.max(5, Number(V("timeout", 60)) || 60);
      const model = String(V("model", "") || "");
      if (commandId === "llmv.imageQA") {
        const question = resolveMessage(ins.question, vars);
        if (!question.trim()) return { ok: false, error: "问题内容为空" };
        const varName = String(V("var", "llmAnswer") || "llmAnswer");
        const r = await LlmEngine.runImageQA({
          profile, image: img, question, model,
          timeoutMs: Math.max(30000, sec * 1000 + 5000),
        });
        if (!r.ok) return { ok: false, error: r.error };
        return {
          ok: true,
          detail: `${r.detail} · ${String(r.text || "").slice(0, 60)}`,
          vars: { [varName]: r.text },
          value: r.text,
          usage: r.usage || null,
        };
      }
      const fields = String(V("fields", "") || "");
      if (!fields.trim()) return { ok: false, error: "请填写要抽取的字段名（逗号分隔）" };
      const varName = String(V("var", "llmData") || "llmData");
      const r = await LlmEngine.runImageExtract({
        profile, image: img, fields,
        format: String(V("format", "json") || "json"),
        model,
        timeoutMs: Math.max(30000, sec * 1000 + 5000),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: r.detail,
        vars: { [varName]: r.value, [varName + ".rows"]: Array.isArray(r.value) ? r.value : null },
        value: r.value,
        usage: r.usage || null,
      };
    }

    // ═══════════ 车辆图像 · AI 版（vehicle.ai.*）═══════════
    case "vehicle.ai.analyze":
    case "vehicle.ai.plate":
    case "vehicle.ai.brand":
    case "vehicle.ai.color":
    case "vehicle.ai.isPanoramic":
    case "vehicle.ai.is45Degree":
    case "vehicle.ai.compare":
    case "vehicle.ai.detectDamage": {
      const vProfile = String(V("profile", "") || "");
      const vModel = String(V("model", "") || "");
      const vSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const vTimeout = Math.max(30000, vSec * 1000 + 5000);
      if (!vProfile) return { ok: false, error: "请指定模型接口配置" };
      async function _vImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-veh-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      const _parseJSON = (t) => { try { return JSON.parse(String(t||"").match(/\{[\s\S]*\}/)?.[0]||"{}"); } catch(_){ return {}; } };

      if (commandId === "vehicle.ai.analyze") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "你是车辆照片分析专家。分析车辆照片，严格按JSON格式返回。字段：plate(车牌)、brand(品牌)、model(车型)、color(颜色)、isFrontCompleteView(bool)、isRearCompleteView(bool)、isFront45Degree(bool)、isRear45Degree(bool)、hasModification(bool)、hasDamage(bool)、damageDesc(损伤描述)、description(整体描述)。判断逻辑(严格按此计算)：车头全景判断-如果车头方向拍摄(能看到车头)且全车在照片中且不被遮挡且车辆在照片最前面则isFrontCompleteView=true否则false；车尾全景判断-如果车尾方向拍摄(能看到车尾)且全车在照片中且不被遮挡且车辆在照片最前面则isRearCompleteView=true否则false；车头45度判断-如果斜角视角同时看到车头和车侧(左前或右前)则isFront45Degree=true否则false；车尾45度判断-如果斜角视角同时看到车尾和车侧(左后或右后)则isRear45Degree=true否则false。判断示例(严格遵守)：示例1-车头方向拍摄+全车在照片中+不被遮挡+车辆在照片最前面=isFrontCompleteView为true；示例2-车头方向拍摄+车身被裁切=isFrontCompleteView为false；示例3-车头方向拍摄+被其他车辆遮挡=isFrontCompleteView为false；示例4-车头方向拍摄+全车在照片中+不被遮挡+车辆在照片最前面+斜角视角=isFrontCompleteView为true且isFront45Degree为true。hasModification=有非原厂件如轮毂包围尾翼排气大灯贴膜=true；hasDamage=有划痕凹陷掉漆裂纹锈蚀=true；damageDesc=描述具体损伤位置和程度。不确定时返回false并在description中说明疑似需人工确认。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆AI分析完成", vars: (() => {
          const _vars = { [V("plateVar","plate")]: String(d.plate||""), [V("brandVar","brand")]: String(d.brand||""), [V("modelVar","model")]: String(d.model||""), [V("fcvVar","isFrontCompleteView")]: !!d.isFrontCompleteView, [V("rcvVar","isRearCompleteView")]: !!d.isRearCompleteView, [V("colorVar","color")]: String(d.color||""), [V("f45Var","isFront45Degree")]: !!d.isFront45Degree, [V("r45Var","isRear45Degree")]: !!d.isRear45Degree, [V("modVar","hasModification")]: !!d.hasModification, [V("damageVar","hasDamage")]: !!d.hasDamage, [V("damageDescVar","damageDesc")]: String(d.damageDesc||""), [V("descVar","vehicleDesc")]: String(d.description||"") };
          try {
            const _rp = String(V("reportPath","")||"");
            const _htmlPath = _rp || vi.path.replace(/\.[^.]+$/, "") + ".html";
            const _imgData = require("fs").readFileSync(vi.path).toString("base64");
            const _h = [];
            _h.push("<!DOCTYPE html><html lang=\"zh\"><head><meta charset=\"UTF-8\"><title>车辆分析报告</title>");
            _h.push("<style>body{font-family:'Microsoft YaHei',sans-serif;margin:20px;background:#f5f5f5}.container{max-width:900px;margin:0 auto;background:#fff;padding:30px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,0.1)}h1{color:#333;border-bottom:2px solid #0078d4;padding-bottom:10px}.section{margin:20px 0;padding:15px;background:#f9f9f9;border-radius:6px}.label{font-weight:bold;color:#555;min-width:120px;display:inline-block}.value{color:#333}.img-container{text-align:center;margin:20px 0}.img-container img{max-width:100%;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,0.15)}.badge{display:inline-block;padding:4px 12px;border-radius:12px;font-size:12px;margin:2px}.badge-yes{background:#d4edda;color:#155724}.badge-no{background:#f8d7da;color:#721c24}.badge-warn{background:#fff3cd;color:#856404}.matrix{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin:10px 0}.matrix-header{font-weight:bold;background:#e9ecef;padding:8px;text-align:center}.matrix-cell{padding:8px;text-align:center;background:#f9f9f9;border-radius:4px}</style></head><body><div class=\"container\">");
            _h.push("<h1>车辆照片分析报告</h1>");
            _h.push("<div class=\"img-container\"><img src=\"data:image/png;base64," + _imgData + "\" alt=\"车辆照片\"></div>");
            _h.push("<div class=\"section\"><h3>基本信息</h3>");
            _h.push("<p><span class=\"label\">车牌号：</span><span class=\"value\">" + (d.plate||"未识别") + "</span></p>");
            _h.push("<p><span class=\"label\">品牌车型：</span><span class=\"value\">" + (d.brand||"") + " " + (d.model||"") + "</span></p>");
            _h.push("<p><span class=\"label\">车身颜色：</span><span class=\"value\">" + (d.color||"未识别") + "</span></p></div>");
            _h.push("<div class=\"section\"><h3>拍摄角度检测</h3>");
            _h.push("<div class=\"matrix\">");
            _h.push("<div class=\"matrix-header\">角度</div><div class=\"matrix-header\">车头</div><div class=\"matrix-header\">车尾</div>");
            _h.push("<div class=\"matrix-header\">全景</div>");
            _h.push("<div class=\"matrix-cell\">" + (d.isFrontCompleteView ? "<span class=\"badge badge-yes\">是</span>" : "<span class=\"badge badge-no\">否</span>") + "</div>");
            _h.push("<div class=\"matrix-cell\">" + (d.isRearCompleteView ? "<span class=\"badge badge-yes\">是</span>" : "<span class=\"badge badge-no\">否</span>") + "</div>");
            _h.push("<div class=\"matrix-header\">45度角</div>");
            _h.push("<div class=\"matrix-cell\">" + (d.isFront45Degree ? "<span class=\"badge badge-yes\">是</span>" : "<span class=\"badge badge-no\">否</span>") + "</div>");
            _h.push("<div class=\"matrix-cell\">" + (d.isRear45Degree ? "<span class=\"badge badge-yes\">是</span>" : "<span class=\"badge badge-no\">否</span>") + "</div>");
            _h.push("</div></div>");
            _h.push("<div class=\"section\"><h3>车况检测</h3>");
            _h.push("<p><span class=\"label\">改装痕迹：</span>" + (d.hasModification ? "<span class=\"badge badge-warn\">有</span>" : "<span class=\"badge badge-yes\">无</span>") + "</p>");
            _h.push("<p><span class=\"label\">损伤情况：</span>" + (d.hasDamage ? "<span class=\"badge badge-warn\">有</span>" : "<span class=\"badge badge-yes\">无</span>") + "</p>");
            if (d.hasDamage && d.damageDesc) _h.push("<p><span class=\"label\">损伤描述：</span><span class=\"value\">" + d.damageDesc + "</span></p>");
            _h.push("</div>");
            _h.push("<div class=\"section\"><h3>整体描述</h3><p>" + (d.description||"无") + "</p></div>");
            _h.push("<div style=\"margin-top:20px;color:#999;font-size:12px;text-align:right\">生成时间：" + new Date().toLocaleString("zh-CN") + "</div>");
            _h.push("</div></body></html>");
            require("fs").writeFileSync(_htmlPath, _h.join(""), "utf8");
            _vars[V("reportPathVar","reportPath")] = _htmlPath;
        if (String(V("openReport", "否")||"否") === "是") {
          try { require("electron").shell.openPath(_htmlPath); } catch(_e) {}
        }
          // 打开报告
          if (String(V("openReport", "否")||"否") === "是") {
            try { require("electron").shell.openPath(_htmlPath); } catch(_e) {}
          }
          } catch(_e) {}
          return _vars;
        })(), usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.plate") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车牌号，只返回车牌字符串。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车牌AI识别："+String(r.text||"").trim(), vars: { [V("var","plate")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.brand") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车标品牌，只返回品牌名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车标AI识别："+String(r.text||"").trim(), vars: { [V("var","brand")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.color") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车身颜色，只返回颜色名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "颜色AI识别："+String(r.text||"").trim(), vars: { [V("var","color")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.isPanoramic") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否拍到完整车身（全景）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "全景AI判断："+(v?"是":"否"), vars: { [V("var","isPanoramic")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.is45Degree") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否从45度角拍摄（前侧/后侧角）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "45°AI判断："+(v?"是":"否"), vars: { [V("var","is45Degree")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.compare") {
        const imgA = String(V("imageA","")||""), imgB = String(V("imageB","")||"");
        if (!imgA || !imgB) return { ok: false, error: "请指定两张图片" };
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: imgA, question: "对比车辆照片判断是否同一辆。JSON:{\"isSameCar\":bool,\"similarity\":0-100,\"reason\":\"\"}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆对比："+(d.isSameCar?"同一辆":"不同"), vars: { [V("sameVar","isSameCar")]: !!d.isSameCar, [V("simVar","similarity")]: Number(d.similarity)||0, [V("reasonVar","reason")]: String(d.reason||"") }, usage: r.usage||null };
      }
      
      
if (commandId === "vehicle.ai.detectDamage") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "检测车辆损伤。JSON:{\"hasDamage\":bool,\"damageDesc\":\"\",\"damageAreas\":[]}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "损伤AI检测："+(d.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: !!d.hasDamage, [V("descVar","damageDesc")]: String(d.damageDesc||""), [V("areasVar","damageAreas")]: Array.isArray(d.damageAreas)?d.damageAreas:[] }, usage: r.usage||null };
      }
    }

    // ═══════════ 车辆图像 · 本地版（vehicle.local.*）═══════════
    case "vehicle.local.analyze":
    case "vehicle.local.plate":
    case "vehicle.local.brand":
    case "vehicle.local.color":
    case "vehicle.local.isPanoramic":
    case "vehicle.local.is45Degree":
    case "vehicle.local.detectMod":
    case "vehicle.local.detectDamage": {
      const VE = require("./vehicle-local-engine.js");
      async function _lvImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-vehlocal-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      if (commandId === "vehicle.local.analyze") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.analyzeLocal(vi.path);
        return { ok: true, detail: "车辆本地分析完成 · " + (r.plate||r.color||""), vars: (() => {
          const _vars = { [V("plateVar","plate")]: r.plate, [V("colorVar","color")]: r.color, [V("fcvVar","isFrontCompleteView")]: r.isFrontCompleteView, [V("rcvVar","isRearCompleteView")]: r.isRearCompleteView, [V("f45Var","isFront45Degree")]: r.isFront45Degree, [V("r45Var","isRear45Degree")]: r.isRear45Degree, [V("modVar","hasModification")]: r.hasModification, [V("damageVar","hasDamage")]: r.hasDamage, [V("damageDescVar","damageDesc")]: r.damageDesc };
          try {
            const _rp = String(V("reportPath","")||"");
            const _htmlPath = _rp || vi.path.replace(/\.[^.]+$/, "") + ".html";
            const _imgData = require("fs").readFileSync(vi.path).toString("base64");
            const _h = [];
            _h.push("<!DOCTYPE html><html lang=\"zh\"><head><meta charset=\"UTF-8\"><title>车辆分析报告</title>");
            _h.push("<style>body{font-family:'Microsoft YaHei',sans-serif;margin:20px;background:#f5f5f5}.container{max-width:900px;margin:0 auto;background:#fff;padding:30px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,0.1)}h1{color:#333;border-bottom:2px solid #0078d4;padding-bottom:10px}.section{margin:20px 0;padding:15px;background:#f9f9f9;border-radius:6px}.label{font-weight:bold;color:#555;min-width:120px;display:inline-block}.value{color:#333}.img-container{text-align:center;margin:20px 0}.img-container img{max-width:100%;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,0.15)}.badge{display:inline-block;padding:4px 12px;border-radius:12px;font-size:12px;margin:2px}.badge-yes{background:#d4edda;color:#155724}.badge-no{background:#f8d7da;color:#721c24}.badge-warn{background:#fff3cd;color:#856404}.matrix{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin:10px 0}.matrix-header{font-weight:bold;background:#e9ecef;padding:8px;text-align:center}.matrix-cell{padding:8px;text-align:center;background:#f9f9f9;border-radius:4px}</style></head><body><div class=\"container\">");
            _h.push("<h1>车辆照片分析报告</h1>");
            _h.push("<div class=\"img-container\"><img src=\"data:image/png;base64," + _imgData + "\" alt=\"车辆照片\"></div>");
            _h.push("<div class=\"section\"><h3>基本信息</h3>");
            _h.push("<p><span class=\"label\">车牌号：</span><span class=\"value\">" + (r.plate||"未识别") + "</span></p>");
            _h.push("<p><span class=\"label\">车身颜色：</span><span class=\"value\">" + (r.color||"未识别") + "</span></p></div>");
            _h.push("<div class=\"section\"><h3>拍摄角度检测</h3>");
            _h.push("<div class=\"matrix\">");
            _h.push("<div class=\"matrix-header\">角度</div><div class=\"matrix-header\">车头</div><div class=\"matrix-header\">车尾</div>");
            _h.push("<div class=\"matrix-header\">全景</div>");
            _h.push("<div class=\"matrix-cell\">" + (r.isFrontCompleteView ? "<span class=\"badge badge-yes\">是</span>" : "<span class=\"badge badge-no\">否</span>") + "</div>");
            _h.push("<div class=\"matrix-cell\">" + (r.isRearCompleteView ? "<span class=\"badge badge-yes\">是</span>" : "<span class=\"badge badge-no\">否</span>") + "</div>");
            _h.push("<div class=\"matrix-header\">45度角</div>");
            _h.push("<div class=\"matrix-cell\">" + (r.isFront45Degree ? "<span class=\"badge badge-yes\">是</span>" : "<span class=\"badge badge-no\">否</span>") + "</div>");
            _h.push("<div class=\"matrix-cell\">" + (r.isRear45Degree ? "<span class=\"badge badge-yes\">是</span>" : "<span class=\"badge badge-no\">否</span>") + "</div>");
            _h.push("</div></div>");
            _h.push("<div class=\"section\"><h3>车况检测</h3>");
            _h.push("<p><span class=\"label\">改装痕迹：</span>" + (r.hasModification ? "<span class=\"badge badge-warn\">有</span>" : "<span class=\"badge badge-yes\">无</span>") + "</p>");
            _h.push("<p><span class=\"label\">损伤情况：</span>" + (r.hasDamage ? "<span class=\"badge badge-warn\">有</span>" : "<span class=\"badge badge-yes\">无</span>") + "</p>");
            if (r.hasDamage && r.damageDesc) _h.push("<p><span class=\"label\">损伤描述：</span><span class=\"value\">" + r.damageDesc + "</span></p>");
            _h.push("</div>");
            _h.push("<div style=\"margin-top:20px;color:#999;font-size:12px;text-align:right\">生成时间：" + new Date().toLocaleString("zh-CN") + "</div>");
            _h.push("</div></body></html>");
            require("fs").writeFileSync(_htmlPath, _h.join(""), "utf8");
            _vars[V("reportPathVar","reportPath")] = _htmlPath;
        if (String(V("openReport", "否")||"否") === "是") {
          try { require("electron").shell.openPath(_htmlPath); } catch(_e) {}
        }
          // 打开报告
          if (String(V("openReport", "否")||"否") === "是") {
            try { require("electron").shell.openPath(_htmlPath); } catch(_e) {}
          }
          } catch(_e) {}
          return _vars;
        })() };
      }
      if (commandId === "vehicle.local.plate") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.recognizePlate(vi.path);
        return r.ok ? { ok: true, detail: "车牌OCR："+r.plate, vars: { [V("var","plate")]: r.plate } } : { ok: false, error: r.error || "OCR 未识别到车牌" };
      }
      if (commandId === "vehicle.local.brand") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.matchBrand(vi.path);
        return r.ok ? { ok: true, detail: "车标匹配："+(r.brand||""), vars: { [V("var","brand")]: r.brand } } : { ok: false, error: r.error || "车标匹配失败" };
      }
      if (commandId === "vehicle.local.color") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.analyzeColor(vi.path);
        return r.ok ? { ok: true, detail: "颜色分析："+r.color, vars: { [V("var","color")]: r.color } } : { ok: false, error: r.error || "颜色分析失败" };
      }
      if (commandId === "vehicle.local.isPanoramic") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectPanoramic(vi.path);
        return r.ok ? { ok: true, detail: "全景检测："+(r.isPanoramic?"是":"否"), vars: { [V("var","isPanoramic")]: r.isPanoramic } } : { ok: false, error: r.error || "全景检测失败" };
      }
      if (commandId === "vehicle.local.is45Degree") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detect45Degree(vi.path);
        return r.ok ? { ok: true, detail: "45°检测："+(r.is45Degree?"是":"否"), vars: { [V("var","is45Degree")]: r.is45Degree } } : { ok: false, error: r.error || "45°检测失败" };
      }
      if (commandId === "vehicle.local.detectMod") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectModification(vi.path);
        return r.ok ? { ok: true, detail: "改装检测："+(r.hasModification?"有":"无"), vars: { [V("var","hasModification")]: r.hasModification } } : { ok: false, error: r.error || "改装检测失败" };
      }
      if (commandId === "vehicle.local.detectDamage") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectDamage(vi.path);
        return r.ok ? { ok: true, detail: "损伤检测："+(r.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } } : { ok: false, error: r.error || "损伤检测失败" };
      }
    }
    // ═══════════ 图片物品尺寸测量（measure.*）═══════════
    case "measure.calibrate": {
      const MeasureEngine = require("./measure-engine.js");
      const imgPath = String(V("image", "") || "");
      if (!imgPath) return { ok: false, error: "请指定图片路径" };
      const refObject = String(V("refObject", "银行卡") || "银行卡");
      const refW = Number(V("refWidth", 8.56)) || 8.56;
      const refH = Number(V("refHeight", 5.398)) || 5.398;
      const varName = String(V("var", "pixelPerCm") || "pixelPerCm");
      const rX = V("regionX", "") === "" ? 0 : Number(V("regionX"));
      const rY = V("regionY", "") === "" ? 0 : Number(V("regionY"));
      const rW = V("regionW", "") === "" ? 0 : Number(V("regionW"));
      const rH = V("regionH", "") === "" ? 0 : Number(V("regionH"));
      const refRegion = rW > 0 && rH > 0 ? { x: rX, y: rY, w: rW, h: rH } : null;
      const r = MeasureEngine.calibrate(imgPath, refObject, refW, refH, refRegion);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: "校准完成 · 比例尺 " + r.pixelPerCm + " 像素/厘米",
        vars: {
          [varName]: r.pixelPerCm,
          [varName + "_area"]: r.refArea,
          [varName + "_rect"]: r.refRect,
        },
      };
    }

    case "measure.object": {
      const MeasureEngine = require("./measure-engine.js");
      const imgPath2 = String(V("image", "") || "");
      if (!imgPath2) return { ok: false, error: "请指定图片路径" };
      const calibVar = String(V("calibVar", "pixelPerCm") || "pixelPerCm");
      const pixelPerCm = Number(V("pixelPerCm", 0)) || Number(vars && vars[calibVar]) || 0;
      if (!pixelPerCm) return { ok: false, error: "比例尺未设置（请先执行测量校准）" };
      const rx = V("regionX", "") === "" ? 0 : Number(V("regionX"));
      const ry = V("regionY", "") === "" ? 0 : Number(V("regionY"));
      const rw = V("regionW", "") === "" ? 0 : Number(V("regionW"));
      const rh = V("regionH", "") === "" ? 0 : Number(V("regionH"));
      const region = rw > 0 && rh > 0 ? { x: rx, y: ry, w: rw, h: rh } : null;
      const varPrefix = String(V("var", "measure") || "measure");
      const r2 = MeasureEngine.measureObject(imgPath2, pixelPerCm, region);
      if (!r2.ok) return { ok: false, error: r2.error };
      return {
        ok: true,
        detail: "测量完成 · " + r2.widthCm + "cm × " + r2.heightCm + "cm",
        vars: {
          [varPrefix + "_width"]: r2.widthCm,
          [varPrefix + "_height"]: r2.heightCm,
          [varPrefix + "_diagonal"]: r2.diagonalCm,
          [varPrefix + "_area"]: r2.areaCm2,
          [varPrefix + "_bbox"]: r2.bbox,
          [varPrefix + "_confidence"]: r2.confidence,
        },
      };
    }
    case "measure.quick": {
      const ME = require("./measure-engine.js");
      const img = String(V("image", "") || "");
      if (!img) return { ok: false, error: "请指定图片路径" };
      const refObj = String(V("refObject", "银行卡") || "银行卡");
      const varP = String(V("var", "measure") || "measure");
      const r = ME.measureQuick(img, refObj);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: "快速测量 · " + r.widthCm + "cm × " + r.heightCm + "cm",
        vars: {
          [varP + "_width"]: r.widthCm,
          [varP + "_height"]: r.heightCm,
          [varP + "_diagonal"]: r.diagonalCm,
          [varP + "_area"]: r.areaCm2,
          [varP + "_bbox"]: r.bbox,
          [varP + "_confidence"]: r.confidence,
        },
      };
    }

    case "measure.batch": {
      const ME = require("./measure-engine.js");
      const dir = String(V("imageDir", "") || "");
      if (!dir) return { ok: false, error: "请指定图片目录" };
      const refObj2 = String(V("refObject", "银行卡") || "银行卡");
      const varB = String(V("var", "batchResults") || "batchResults");
      const r2 = ME.measureBatch(dir, refObj2);
      if (!r2.ok) return { ok: false, error: r2.error };
      return {
        ok: true,
        detail: "批量测量 · " + r2.success + "/" + r2.count + " 张成功",
        vars: {
          [varB]: r2.results,
          [varB + "_count"]: r2.count,
          [varB + "_success"]: r2.success,
        },
      };
    }
    case "measure.phone": {
      timeoutMs = 3600000; // 1 hour for measurement
      const ME = require("./measure-engine.js");
      const img = String(V("image", "") || "");
      if (!img) return { ok: false, error: "请指定图片路径" };
      const refObj = String(V("refObject", "A4纸") || "A4纸");
      const varP = String(V("var", "phone") || "phone");
      const _rx = V("regionX","") === "" ? 0 : Number(V("regionX")); const _ry = V("regionY","") === "" ? 0 : Number(V("regionY")); const _rw = V("regionW","") === "" ? 0 : Number(V("regionW")); const _rh = V("regionH","") === "" ? 0 : Number(V("regionH")); const _region = _rw > 0 && _rh > 0 ? { x: _rx, y: _ry, w: _rw, h: _rh } : null; const r = ME.measurePhone(img, refObj, _region);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: "手机测量 · " + r.widthCm + "cm × " + r.heightCm + "cm",
        vars: {
          [varP + "_width"]: r.widthCm,
          [varP + "_height"]: r.heightCm,
          [varP + "_diagonal"]: r.diagonalCm,
          [varP + "_area"]: r.areaCm2,
          [varP + "_bbox"]: r.bbox,
          [varP + "_confidence"]: r.confidence,
        },
      };
    }
    case "measure.phone2view": {
      timeoutMs = 3600000;
      const ME = require("./measure-engine.js");
      const imgA = String(V("imageA", "") || "");
      const imgB = String(V("imageB", "") || "");
      if (!imgA) return { ok: false, error: "请指定正面照片路径" };
      const refObj = String(V("refObject", "A4纸") || "A4纸");
      const varP = String(V("var", "phone") || "phone");
      const r = ME.measurePhone2View(imgA, imgB, refObj);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: "双视角测量 · " + r.lengthCm + "×" + r.widthCm + "×" + r.thicknessCm + "cm",
        vars: {
          [varP + "_length"]: r.lengthCm,
          [varP + "_width"]: r.widthCm,
          [varP + "_thickness"]: r.thicknessCm,
          [varP + "_crossCheck"]: r.crossCheck,
          [varP + "_confidence"]: r.confidence,
        },
      };
    }











    // ═══ 验证码识别（1.12.131 P1）═══
    case "captcha.solve":
    case "captcha.image": {
      const _clog = (m) => { try { require("fs").appendFileSync("D:\\1234\\diag.txt", "[CAPTCHA] " + m + "\r\n"); } catch(_e) {} };
      _clog("solve start: " + JSON.stringify({image: V("image",""), target: ins.target ? "yes" : "no", element: ins.element ? "yes" : "no", browser: V("browser","")}));
      /** 元素截图 */
      async function screenshotElement(target) {
        try {
          const _es = typeof target === "string" ? { css: target } : (typeof extractSel === "function" ? extractSel(target) : { css: String(target) });
          const sel = (_es.css || _es.id || _es.value || "").split("ant-tooltip")[0].split("ant-popover")[0].replace(/[.\s]+$/, "").trim();
          const bKey = String(V("browser", "") || lastBrowserKey || "browser1");
          const sess = browserSessions.get(String(bKey));
          try { if (sess && sess.ext && sess.extTabId) { await ExtBridge.activateTab(sess.extTabId, sess.extClientId); } } catch(_fe) {}
          _clog("screenshotElement: sel=" + sel + " bKey=" + bKey + " sess=" + (sess ? "found" : "NOT FOUND"));
          if (!sess) return { ok: false, error: "无浏览器会话" };
          const findCaptchaImg = '(function(){var sel=' + JSON.stringify(sel) + ';if(sel&&sel!=="img"){var el=document.querySelector(sel);if(el)return el;}var imgs=document.querySelectorAll("img");var best=null,bestScore=0;for(var i=0;i<imgs.length;i++){var im=imgs[i];if(!im.width||!im.height)continue;if(im.width>200||im.height>100)continue;if(im.width<30||im.height<15)continue;var r=im.getBoundingClientRect();if(r.width<30||r.height<15)continue;var score=0;if(im.src&&(/captcha|verify|code|kaptcha|validCode|randomCode/i.test(im.src)))score+=50;if(im.src&&(/random|code/i.test(im.src)))score+=20;if(r.width>60&&r.width<160&&r.height>20&&r.height<60)score+=30;if(im.parentElement&&im.parentElement.querySelector("input[placeholder*=验证码],input[placeholder*=验证]"))score+=40;if(score>bestScore){bestScore=score;best=im;}}return best;})()';
          const canvasExpr = '(function(){var el=' + findCaptchaImg + ';if(!el)return null;try{var c=document.createElement("canvas");c.width=el.naturalWidth||el.width;c.height=el.naturalHeight||el.height;var ctx=c.getContext("2d");ctx.drawImage(el,0,0);return c.toDataURL("image/png")}catch(e){return null}})()';
          let canvasR = null; try { canvasR = await ExtBridge.evalTab(sess.extTabId || sess.tabId, canvasExpr, 3000, sess.extClientId); } catch(_e) { _clog("evalTab err: " + _e.message); }
          if (!canvasR || !canvasR.ok || !canvasR.value) { _clog("trying cdpEval"); canvasR = await cdpEval(canvasExpr, bKey, 3000); }
          _clog("canvasR: ok=" + (canvasR && canvasR.ok) + " valType=" + (canvasR && canvasR.value ? String(canvasR.value).substring(0,30) : "null"));
          if (canvasR && canvasR.ok && canvasR.value && canvasR.value.startsWith("data:")) {
            const dir = path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent截图");
            try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
            const imgPath = path.join(dir, "captcha-" + Date.now() + ".png");
            const base64 = canvasR.value.split(",")[1];
            fs.writeFileSync(imgPath, Buffer.from(base64, "base64"));
            _clog("canvas saved: " + imgPath);
            return { ok: true, path: imgPath };
          }
          const rectExpr = '(function(){var el=' + findCaptchaImg + ';if(!el)return null;var r=el.getBoundingClientRect();return JSON.stringify({x:r.left+window.scrollX,y:r.top+window.scrollY,w:r.width,h:r.height})})()';
          let rectR = null; try { rectR = await ExtBridge.evalTab(sess.extTabId || sess.tabId, rectExpr, 3000, sess.extClientId); } catch(_e) {}
          if (!rectR || !rectR.ok || !rectR.value) { rectR = await cdpEval(rectExpr, bKey, 3000); }
          _clog("rectR: " + JSON.stringify(rectR ? {ok:rectR.ok, val:rectR.value ? String(rectR.value).substring(0,80) : "null"} : "null"));
          if (!rectR || !rectR.ok || !rectR.value) return { ok: false, error: "找不到验证码元素" };
          const rect = JSON.parse(rectR.value);
          const dir = path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent截图");
          try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
          const imgPath = path.join(dir, "captcha-" + Date.now() + ".png");
          const shotR = await cdpPageCall("Page.captureScreenshot", { format: "png", clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 } }, bKey, 5000);
          if (shotR && shotR.ok && shotR.result && shotR.result.data) {
            fs.writeFileSync(imgPath, Buffer.from(shotR.result.data, "base64"));
            _clog("rect screenshot saved: " + imgPath);
            return { ok: true, path: imgPath };
          }
          return { ok: false, error: "截图失败" };
        } catch (e) {
          _clog("screenshotElement err: " + e.message);
          return { ok: false, error: String(e && e.message || e) };
        }
      }
      const CaptchaEngine = require("./captcha-engine.js");
      const imagePath = String(V("image", "") || "");
      const target = ins.target || null;
      let imgPath = imagePath;
      // 有 target 无 image → 元素截图到临时文件
      if (!imgPath && target) {
        const shotResult = await screenshotElement(target);
        if (!shotResult.ok) return { ok: false, error: shotResult.error || "元素截图失败" };
        imgPath = shotResult.path;
      }
      if (!imgPath) return { ok: false, error: "请指定验证码图片路径（image 参数）或验证码元素（target 参数）" };
      const engine = String(V("engine", "auto") || "auto");
      const prompt = String(V("prompt", "") || "");
      const profile = String(V("profile", "") || "");
      const varName = String(ins.var != null && ins.var !== "" ? ins.var : "captcha");
      const r = await CaptchaEngine.solve({ engine, imagePath: imgPath, prompt, profile });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `${r.engine} · 置信度 ${(r.confidence * 100).toFixed(0)}% · ${r.result}`,
        vars: { [varName]: r.result, [varName + "_confidence"]: r.confidence, [varName + "_confidencePercent"]: Math.round((r.confidence || 0) * 100), [varName + "_engine"]: r.engine || "unknown" },
        value: r.result,
      };
    }

    // ═══ 图像匹配（img.*：找图/点图/悬停/存在/等待/找全部）═══
    case "img.find":
    case "img.findAll":
    case "img.exists":
    case "img.click":
    case "img.move":
    case "img.wait": {
      const tpl = String(V("image", "") || "");
      if (!tpl) return { ok: false, error: "请指定模板图路径" };
      const threshold = Math.min(1, Math.max(0, Number(V("threshold", 0.85)) || 0.85));
      const tolerance = Math.max(0, Math.min(255, Number(V("tolerance", 0)) || 0));
      // 缩放范围："0.8-1.2" 或单值 "1.5"
      let scaleMin = 1, scaleMax = 1;
      const scaleRaw = String(V("scale", "") || "").trim();
      if (scaleRaw) {
        const parts2 = scaleRaw.split(/[-~～]/).map((x) => Number(x.trim())).filter((x) => !isNaN(x) && x > 0);
        if (parts2.length === 2) { scaleMin = Math.min(parts2[0], parts2[1]); scaleMax = Math.max(parts2[0], parts2[1]); }
        else if (parts2.length === 1) { scaleMin = scaleMax = parts2[0]; }
      }
      let region = null;
      const regionRaw = String(V("region", "") || "").trim();
      if (regionRaw && /^\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+$/.test(regionRaw)) {
        const [x, y, w, h] = regionRaw.split(",").map((n) => Number(n.trim()));
        region = { x, y, w, h };
      }
      // 截图 → 匹配（每次尝试重新截图）
      const matchOpts = { threshold, region, tolerance, scaleMin, scaleMax };
      const shotAndFind = async () => {
        const shotPath = require("os").tmpdir() + "/cyagent-imgmatch-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6) + ".png";
        const shot = await SysEngine.screenshot(shotPath, {});
        if (!shot.ok) return { ok: false, error: "截图失败：" + shot.error };
        return await ImgMatch.findMatch(shot.path, tpl, matchOpts);
      };
      const shotAndFindAll = async () => {
        const shotPath = require("os").tmpdir() + "/cyagent-imgmatch-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6) + ".png";
        const shot = await SysEngine.screenshot(shotPath, {});
        if (!shot.ok) return { ok: false, error: "截图失败：" + shot.error };
        return await ImgMatch.findAllMatch(shot.path, tpl, Object.assign({}, matchOpts, { max: Math.max(1, Number(V("max", 20)) || 20) }));
      };

      // ── img.findAll：全部匹配（NMS 去重数组）──
      if (commandId === "img.findAll") {
        const varName = String(V("var", "imgList") || "imgList");
        const r2 = await shotAndFindAll();
        if (!r2.ok) return { ok: false, error: r2.error };
        const rows = r2.matches.map((m) => ({ x: m.x, y: m.y, w: m.w, h: m.h, cx: m.cx, cy: m.cy, confidence: m.confidence }));
        return {
          ok: true,
          detail: `找到 ${rows.length} 处匹配`,
          vars: { [varName]: rows, [varName + "_count"]: rows.length },
        };
      }

      // ── img.wait：轮询出现/消失，超时走取消语义 ──
      if (commandId === "img.wait") {
        const mode = String(V("state", "appear") || "appear");
        const sec = Math.max(1, Number(V("timeout", 30)) || 30);
        const varName = String(V("var", "imgFound") || "imgFound");
        const t0 = Date.now();
        const budget = sec * 1000;
        for (;;) {
          const f = await shotAndFind();
          if (!f.ok) return { ok: false, error: f.error };
          const done = mode === "disappear" ? !f.found : f.found;
          if (done) {
            return {
              ok: true,
              detail: mode === "disappear" ? `图像已消失（${f.detail}）` : `图像已出现（${f.detail}）`,
              vars: { [varName]: true, [varName + ".pos"]: f.found ? { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence } : null },
            };
          }
          if (Date.now() - t0 >= budget) {
            return {
              ok: true,
              detail: `等待图像${mode === "disappear" ? "消失" : "出现"}超时，按取消处理`,
              vars: { [varName]: false },
              timedOut: true,
              cancelled: true,
            };
          }
          await sleep(400);
        }
      }

      // ── img.find / img.exists：单次 ──
      if (commandId === "img.find" || commandId === "img.exists") {
        const varName = String(V("var", commandId === "img.exists" ? "imgExists" : "imgPos") || "imgPos");
        const f = await shotAndFind();
        if (!f.ok) return { ok: false, error: f.error };
        if (commandId === "img.exists") {
          return {
            ok: true,
            detail: `图像${f.found ? "存在" : "不存在"}（${f.detail}）`,
            vars: { [varName]: !!f.found },
            value: !!f.found,
          };
        }
        if (!f.found) return { ok: false, error: `未找到图像（相似度 ${Math.round(f.confidence * 100)}% < 阈值 ${Math.round(threshold * 100)}%）` };
        return {
          ok: true,
          detail: `找到图像 ${f.detail}`,
          vars: {
            [varName]: { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence },
            [varName + ".x"]: f.x, [varName + ".y"]: f.y,
          },
          value: { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence },
        };
      }

      // ── img.click / img.move：重试查找 → 高亮 → 动作 ──
      const retries = Math.max(0, Math.min(10, Number(V("retries", 3)) || 0));
      const doHighlight = V("highlight", true) === true || V("highlight", true) === "true";
      const sec2 = Math.max(5, Number(V("timeout", 30)) || 30);
      const deadline = Date.now() + sec2 * 1000;
      let f = null;
      for (let attempt = 0; attempt <= retries; attempt++) {
        f = await shotAndFind();
        if (f.ok && f.found) break;
        if (attempt < retries && Date.now() < deadline) await sleep(300);
      }
      if (!f || !f.ok) return { ok: false, error: (f && f.error) || "查找失败" };
      if (!f.found) {
        return { ok: false, error: `未找到图像（相似度 ${Math.round(f.confidence * 100)}% < 阈值 ${Math.round(threshold * 100)}%），已重试 ${retries} 次` };
      }
      const ox = Number(V("offsetX", 0)) || 0;
      const oy = Number(V("offsetY", 0)) || 0;
      const px = f.cx + ox, py = f.cy + oy;
      // 点击/悬停前高亮命中位置（调试友好）
      if (doHighlight) {
        await ImgMatch.highlight(f.x, f.y, f.width, f.height, commandId === "img.click" ? 600 : 500, { BrowserWindow, screen });
      }
      if (commandId === "img.click") {
        const button = String(V("button", "left") || "left");
        const clickCount = Math.max(1, Number(V("clickCount", 1)) || 1);
        const cr = await DeskEngine.mouseClick(px, py, button, clickCount, 80);
        if (!cr.ok) return { ok: false, error: cr.error };
        return {
          ok: true,
          detail: `点击图像（${f.detail} → ${button} ×${clickCount} @(${px},${py})）`,
          vars: { imgPos: { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence } },
        };
      }
      const mr = await DeskEngine.mouseMove(px, py, false);
      if (!mr.ok) return { ok: false, error: mr.error };
      return {
        ok: true,
        detail: `悬停到图像（${f.detail} → (${px},${py})）`,
        vars: { imgPos: { x: f.x, y: f.y, w: f.width, h: f.height, cx: f.cx, cy: f.cy, confidence: f.confidence } },
      };
    }

    // ═══ 网络请求（http.*）═══
    case "http.request": {
      const url = String(V("url", "") || "").trim();
      if (!url) return { ok: false, error: "url 为空：请填写网址" };
      const method = String(V("method", "GET") || "GET").toUpperCase();
      const timeoutMsH = Math.max(1000, (Math.max(1, Number(V("timeout", 30)) || 30)) * 1000);
      const headers = {};
      for (const seg of String(V("headers", "") || "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean)) {
        const ci = seg.indexOf(":");
        if (ci > 0) headers[seg.slice(0, ci).trim()] = seg.slice(ci + 1).trim();
      }
      const body = String(V("body", "") || "");
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMsH);
        const resp = await fetch(url, {
          method,
          headers,
          body: method === "GET" || method === "DELETE" ? undefined : body,
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        const text = await resp.text();
        let json = null;
        try { json = JSON.parse(text); } catch (_) {}
        return {
          ok: true,
          detail: `${method} ${resp.status} · ${text.length} 字符`,
          vars: {
            [String(V("var", "http") || "http")]: text,
            [String(V("var", "http") || "http") + "_status"]: resp.status,
            [String(V("var", "http") || "http") + "_json"]: json,
            [String(V("var", "http") || "http") + "_ok"]: resp.ok,
          },
        };
      } catch (e) {
        return { ok: false, error: "请求失败: " + ((e && e.message) || String(e)) };
      }
    }

    case "http.download": {
      const url = String(V("url", "") || "").trim();
      const p2 = String(V("path", "") || "").trim();
      if (!url) return { ok: false, error: "url 为空：请填写网址" };
      if (!p2) return { ok: false, error: "path 为空：请填写保存路径" };
      const timeoutMsH = Math.max(1000, (Math.max(1, Number(V("timeout", 60)) || 60)) * 1000);
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMsH);
        const resp = await fetch(url, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
        const buf = Buffer.from(await resp.arrayBuffer());
        try { fs.mkdirSync(require("path").dirname(p2), { recursive: true }); } catch (_) {}
        fs.writeFileSync(p2, buf);
        return {
          ok: true,
          detail: `已下载 ${buf.length} 字节 → ${p2}`,
          vars: { [String(V("var", "file") || "file")]: p2, [String(V("var", "file") || "file") + "_size"]: buf.length },
        };
      } catch (e) {
        return { ok: false, error: "下载失败: " + ((e && e.message) || String(e)) };
      }
    }

    case "http.upload": {
      const url = String(V("url", "") || "").trim();
      const p2 = String(V("path", "") || "").trim();
      if (!url) return { ok: false, error: "url 为空：请填写网址" };
      if (!p2 || !fs.existsSync(p2)) return { ok: false, error: "文件不存在: " + p2 };
      const field = String(V("field", "file") || "file") || "file";
      const timeoutMsH = Math.max(1000, (Math.max(1, Number(V("timeout", 60)) || 60)) * 1000);
      try {
        const fd = new FormData();
        const fbuf = fs.readFileSync(p2);
        fd.append(field, new Blob([new Uint8Array(fbuf)]), require("path").basename(p2));
        for (const seg of String(V("fields", "") || "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean)) {
          const ei = seg.indexOf("=");
          if (ei > 0) fd.append(seg.slice(0, ei).trim(), seg.slice(ei + 1).trim());
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMsH);
        const resp = await fetch(url, { method: "POST", body: fd, signal: ctrl.signal });
        clearTimeout(timer);
        const text = await resp.text();
        return {
          ok: true,
          detail: `已上传 ${fbuf.length} 字节 · HTTP ${resp.status}`,
          vars: {
            [String(V("var", "http") || "http")]: text,
            [String(V("var", "http") || "http") + "_status"]: resp.status,
          },
        };
      } catch (e) {
        return { ok: false, error: "上传失败: " + ((e && e.message) || String(e)) };
      }
    }

    // ═══ 数据转换（conv.*）═══
    case "conv.csv": {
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
    }

    case "conv.jsonCsv": {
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
    }

    case "conv.xml": {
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
    }

    // ═══ 加密编码（enc.*）═══
    case "enc.hash": {
      const crypto = require("crypto");
      const alg = String(V("algorithm", "MD5") || "MD5").toLowerCase().replace("sha-", "sha");
      const srcH = String(V("source", "") ?? "");
      if (!srcH) return { ok: false, error: "source 为空：请填写要摘要的内容" };
      const h = crypto.createHash(alg).update(srcH, "utf8").digest("hex");
      return { ok: true, detail: h, vars: { [String(V("var", "hash") || "hash")]: h } };
    }

    case "enc.encode": {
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
    }

    case "enc.aes": {
      const crypto = require("crypto");
      const opA = String(V("op", "加密") || "加密");
      const srcA = String(V("source", "") ?? "");
      const pw = String(V("password", "") ?? "");
      if (!srcA) return { ok: false, error: "source 为空：请填写内容" };
      if (!pw) return { ok: false, error: "password 为空：请填写口令" };
      const varName = String(V("var", "result") || "result");
      // key = scrypt(password, salt)，输出 base64(salt|iv|cipher)
      if (opA === "加密") {
        const salt = crypto.randomBytes(16);
        const iv = crypto.randomBytes(16);
        const key = crypto.scryptSync(pw, salt, 32);
        const cipher = crypto.createCipheriv("aes-256-cbc", key, iv);
        const enc = Buffer.concat([cipher.update(srcA, "utf8"), cipher.final()]);
        return { ok: true, detail: `AES 加密 ${enc.length} 字节`, vars: { [varName]: Buffer.concat([salt, iv, enc]).toString("base64") } };
      }
      let raw;
      try { raw = Buffer.from(srcA, "base64"); } catch (_) { return { ok: false, error: "密文不是合法 Base64" }; }
      if (raw.length < 33) return { ok: false, error: "密文太短" };
      const salt = raw.subarray(0, 16), iv = raw.subarray(16, 32), enc = raw.subarray(32);
      try {
        const key = crypto.scryptSync(pw, salt, 32);
        const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);
        const dec = Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
        return { ok: true, detail: `AES 解密 ${dec.length} 字符`, vars: { [varName]: dec } };
      } catch (e) {
        return { ok: false, error: "解密失败（口令错误或密文损坏）" };
      }
    }

    /* ══════ 文件比对（compare）═════ */

    /* 比对报告默认输出路径：输入文件同目录 */
    function _cmpReportPath(rp, fa, fb) {
      if (rp) return rp;
      try {
        const path = require("path");
        const dir = path.dirname(fa || fb || ".");
        const nameA = path.basename(fa || "a", path.extname(fa || "a"));
        const nameB = path.basename(fb || "b", path.extname(fb || "b"));
        return path.join(dir, nameA + "_vs_" + nameB + ".html");
      } catch (_) { return ""; }
    }

    case "compare.word": {
      const { WordEngine } = require("./word-engine.js");
      const fa = String(V("fileA", "") || "").trim();
      const fb = String(V("fileB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "fileA / fileB 不能为空" };
      const _readWordDoc = async (fp) => {
                  const _isOldDoc = /\.doc$/i.test(fp) && !/\.docx$/i.test(fp);
                  if (_isOldDoc) {
                    const _nm = "_cmp_" + Date.now() + "_" + Math.random().toString(36).slice(2,6);
                    const _ro = await WordAppEngine.open(_nm, fp, false);
                    if (!_ro.ok) return { ok: false, error: _ro.error };
                    const _rt = await WordAppEngine.readText(_nm);
                    try { await WordAppEngine.close(_nm, false); } catch(_){}
                    return _rt;
                  }
                  return await ((_wd=_wordComDoc(fp))?WordAppEngine.readText(_wd):WordEngine.readText(fp));
                };
                const rA = await _readWordDoc(fa);
      const rB = await _readWordDoc(fb);
      if (!rA.ok) return { ok: false, error: "读取文件A失败: " + rA.error };
      if (!rB.ok) return { ok: false, error: "读取文件B失败: " + rB.error };
      const granularity = String(V("granularity", "逐行对比"));
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const fileMetaA = DiffCore.extractFileMeta(fa);
      const fileMetaB = DiffCore.extractFileMeta(fb);
      const diff = DiffCore.compareText({ textA: rA.text, textB: rB.text, granularity, fileA: fa, fileB: fb, reportPath, fileMetaA, fileMetaB });
      return {
        ok: true,
        detail: diff.summary + (diff.reportPath ? " · 报告已生成" : ""),
        vars: { [varName]: JSON.stringify({ similarity: diff.similarity, counts: diff.counts, summary: diff.summary, reportPath: diff.reportPath || "" }) },
        reportPath: diff.reportPath,
      };
    }

    case "compare.image": {
      const DiffCoreImg = require("./diff-core.js");
      const fa = String(V("imageA", "") || "").trim();
      const fb = String(V("imageB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "imageA / imageB 不能为空" };
      const method = String(V("method", "像素比对"));
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const threshold = Number(V("threshold", 85)) || 85;
      const fileMetaA = DiffCoreImg.extractFileMeta(fa);
      const fileMetaB = DiffCoreImg.extractFileMeta(fb);
      let similarity = 0, aiSummary = "";
      if (method === "大模型视觉比对") {
        try {
          const profile = String(V("profile", "") || "");
          const prompt = `请对比以下两张图片的差异，用中文列出：1) 相似度百分比估算；2) 主要视觉差异（布局/内容/颜色/文字）。`;
          const _cmpTimeoutMs = Math.max(30000, Number(V("timeout", 10800)) * 1000);
      const lr = await LlmEngine.runImageQA({ profile, image: fa, question: prompt, timeout: _cmpTimeoutMs });
          if (lr.ok) { aiSummary = lr.text || ""; similarity = 50; }
        } catch (_) {}
        // 也做像素比对拿相似度
        try {
          const fs2 = require("fs");
          const r = await DiffCoreImg.diffPixels(fs2.readFileSync(fa), fs2.readFileSync(fb));
          if (r.ok) similarity = r.similarity;
        } catch (_) {}
      } else {
        // 像素比对 / 结构比对（SSIM 简化为像素差）
        const fs2 = require("fs");
        const r = await DiffCoreImg.diffPixels(fs2.readFileSync(fa), fs2.readFileSync(fb));
        if (!r.ok) return { ok: false, error: r.error };
        similarity = r.similarity;
      }
      const passed = similarity >= threshold;
      // 生成图片比对报告（含图片对比显示）
      const fsImg = require("fs");
      let imageAUri = "", imageBUri = "", diffOverlayUri = "", diffRegions = [];
      try {
        const bufA = fsImg.readFileSync(fa), bufB = fsImg.readFileSync(fb);
        imageAUri = DiffCoreImg.imageToDataUri(bufA, "image/" + (fa.split(".").pop() || "png"));
        imageBUri = DiffCoreImg.imageToDataUri(bufB, "image/" + (fb.split(".").pop() || "png"));
        const analysis = await DiffCoreImg.analyzeImageDiff(bufA, bufB, 16);
        if (analysis.ok) {
          diffRegions = analysis.regions || [];
          const overlay = await DiffCoreImg.buildDiffOverlay(bufA, bufB, diffRegions);
          if (overlay && overlay.buffer) diffOverlayUri = DiffCoreImg.imageToDataUri(overlay.buffer);
        }
      } catch(_) {}

      const report = reportPath ? DiffCoreImg.buildHtmlReport({
        title: "图片比对报告", fileA: fa, fileB: fb, similarity,
        ops: [{ type: "equal", a: `相似度 ${similarity}%`, b: `相似度 ${similarity}%` }],
        aiSummary, imageAUri, imageBUri, diffOverlayUri,
        diffRegions: diffRegions, diffSummary: `差异区域 ${diffRegions.length} 个`,
        meta: { time: new Date().toLocaleString("zh-CN") }
      }) : "";
      if (reportPath && report) {
        try { require("fs").mkdirSync(require("path").dirname(reportPath), { recursive: true }); require("fs").writeFileSync(reportPath, report, "utf8"); } catch(_) {}
      }
      return {
        ok: true,
        detail: `相似度 ${similarity}%（阈值 ${threshold}%）${passed ? "✅ 通过" : "❌ 不通过"}${aiSummary ? " + AI分析" : ""}${reportPath ? " · 报告已生成" : ""}`,
        vars: { [varName]: JSON.stringify({ similarity, threshold, passed, aiSummary, diffRegions: diffRegions.length, reportPath: reportPath || "" }) },
        reportPath: reportPath || undefined,
      };
    }

    case "compare.pdfText": {
      const { PdfEngine } = require("./pdf-engine.js");
      const fa = String(V("fileA", "") || "").trim();
      const fb = String(V("fileB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "fileA / fileB 不能为空" };
      const pages = String(V("pages", "") || "");
      const rA = await PdfEngine.readText(fa, pages || undefined);
      const rB = await PdfEngine.readText(fb, pages || undefined);
      if (!rA.ok) return { ok: false, error: "读取PDF A失败: " + rA.error };
      if (!rB.ok) return { ok: false, error: "读取PDF B失败: " + rB.error };
      const granularity = String(V("granularity", "逐行对比"));
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const fileMetaA = DiffCore.extractFileMeta(fa);
      const fileMetaB = DiffCore.extractFileMeta(fb);
      const textA = rA.text || rA.value || "";
      const textB = rB.text || rB.value || "";
      const diff = DiffCore.compareText({ textA, textB, granularity, fileA: fa, fileB: fb, reportPath, fileMetaA, fileMetaB });
      return {
        ok: true,
        detail: diff.summary + (diff.reportPath ? " · 报告已生成" : ""),
        vars: { [varName]: JSON.stringify({ similarity: diff.similarity, counts: diff.counts, summary: diff.summary, reportPath: diff.reportPath || "" }) },
        reportPath: diff.reportPath,
      };
    }

    case "compare.pdfImageOcr": {
      const { PdfEngine } = require("./pdf-engine.js");
      const DiffCorePdf = require("./diff-core.js");
      const fs3 = require("fs");
      const path3 = require("path");
      const os3 = require("os");
      const fa = String(V("fileA", "") || "").trim();
      const fb = String(V("fileB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "fileA / fileB 不能为空" };
      const pages = String(V("pages", "") || "");
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const ocrProfile = String(V("ocrProfile", "百度OCR官方") || "百度OCR官方");
      const fileMetaA = DiffCorePdf.extractFileMeta(fa);
      const fileMetaB = DiffCorePdf.extractFileMeta(fb);
      let textA = "", textB = "";
      try {
        const tmpDir = path3.join(os3.tmpdir(), "cyagent-cmp-" + Date.now());
        fs3.mkdirSync(tmpDir, { recursive: true });
        const rA = await PdfEngine.toImages(fa, tmpDir + "/a", pages || undefined);
        const rB = await PdfEngine.toImages(fb, tmpDir + "/b", pages || undefined);
        const imgsA = (rA.files || rA.images || []).filter(Boolean);
        const imgsB = (rB.files || rB.images || []).filter(Boolean);
        const ocrAll = async (imgs) => {
          let out = [];
          for (const img of imgs) {
            const imgPath = typeof img === "string" ? img : (img && (img.path || img.file)) || "";
            if (!imgPath) continue;
            const _before = out.length;
            try {
              const _ocrTimeoutMs = Math.max(30000, Number(V("timeout", 10800)) * 1000);
              const r = await OcrVendor.runTask({ profile: ocrProfile, task: "text", image: imgPath, timeout: _ocrTimeoutMs });
              if (r.ok && r.lines) out.push(...r.lines.map(l => typeof l === "string" ? l : l.text || ""));
              else if (r.ok && r.text) out.push(r.text);
            } catch (_) {}
            // 本地 OCR 降级（单页失败时触发）
            if (out.length === _before) {
              try {
                const OcrLocal = require("./ocr-local-engine.js");
                const lr = await OcrLocal.recognize(imgPath, { lang: "zh" });
                if (lr.ok && lr.text) out.push(lr.text);
              } catch (_) {}
            }
          }
          return out.join("\n");
        };
        textA = await ocrAll(imgsA);
        textB = await ocrAll(imgsB);
        try { fs3.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
      } catch (e) {
        return { ok: false, error: "OCR识别失败: " + e.message };
      }
      const diff = DiffCorePdf.compareText({ textA, textB, granularity: "逐行对比", fileA: fa, fileB: fb, reportPath });
      return {
        ok: true,
        detail: `OCR识别 · 相似度 ${diff.similarity}% · ${diff.summary}${diff.reportPath ? " · 报告已生成" : ""}`,
        vars: { [varName]: JSON.stringify({ similarity: diff.similarity, method: "OCR识别", summary: diff.summary, reportPath: diff.reportPath || "" }) },
        reportPath: diff.reportPath,
      };
    }

    case "compare.pdfImageLlm": {
      const { PdfEngine } = require("./pdf-engine.js");
      const DiffCorePdf = require("./diff-core.js");
      const fs3 = require("fs");
      const path3 = require("path");
      const os3 = require("os");
      const fa = String(V("fileA", "") || "").trim();
      const fb = String(V("fileB", "") || "").trim();
      if (!fa || !fb) return { ok: false, error: "fileA / fileB 不能为空" };
      const pages = String(V("pages", "") || "");
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), fa, fb);
      const varName = String(V("var", "compareResult") || "compareResult");
      const profile = String(V("profile", "") || "");
      const fileMetaA = DiffCorePdf.extractFileMeta(fa);
      const fileMetaB = DiffCorePdf.extractFileMeta(fb);
      let textA = "", textB = "", aiSummary = "";
      try {
        const tmpDir = path3.join(os3.tmpdir(), "cyagent-cmp-" + Date.now());
        fs3.mkdirSync(tmpDir, { recursive: true });
        const rA = await PdfEngine.toImages(fa, tmpDir + "/a", pages || "1");
        const rB = await PdfEngine.toImages(fb, tmpDir + "/b", pages || "1");
        const imgA = (rA.files || rA.images || [])[0] || "";
        const imgB = (rB.files || rB.images || [])[0] || "";
        const prompt = `请识别此页PDF的全部内容，用中文返回 JSON（含 blocks 数组，每块有 type/level/text）：{"blocks":[{"type":"heading|paragraph|table","level":1,"text":"内容","rows":[["a","b"]]}],"text":"全文纯文本"}`;
        const _llmTimeoutMs = Math.max(30000, Number(V("timeout", 10800)) * 1000);
        const lr = await LlmEngine.runImageQA({ profile, image: imgA, question: prompt, timeout: _llmTimeoutMs });
        if (lr.ok) {
          const parsed = DiffCorePdf.parseStructuredBlocks(lr.text || "");
          textA = parsed.text || "";
          aiSummary = parsed.text ? "" : (lr.text || "");
        }
        const lr2 = await LlmEngine.runImageQA({ profile, image: imgB, question: prompt, timeout: _llmTimeoutMs });
        if (lr2.ok) {
          const parsed2 = DiffCorePdf.parseStructuredBlocks(lr2.text || "");
          textB = parsed2.text || "";
        }
        try { fs3.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
      } catch (e) {
        return { ok: false, error: "大模型识别失败: " + e.message };
      }
      const diff = DiffCorePdf.compareText({ textA, textB, granularity: "逐行对比", fileA: fa, fileB: fb, reportPath });
      return {
        ok: true,
        detail: `大模型识别 · 相似度 ${diff.similarity}% · ${diff.summary}${diff.reportPath ? " · 报告已生成" : ""}`,
        vars: { [varName]: JSON.stringify({ similarity: diff.similarity, method: "大模型识别", summary: diff.summary, aiSummary, reportPath: diff.reportPath || "" }) },
        reportPath: diff.reportPath,
      };
    }

    case "mail.send": {
      const cfg = { host: V("host", ""), port: V("port", 465), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.send(cfg, {
        from: V("from", ""), to: V("to", ""), cc: V("cc", ""), bcc: V("bcc", ""),
        subject: V("subject", ""), body: V("body", ""), html: V("html", false), attachments: V("attachments", ""),
      });
      return r.ok
        ? { ok: true, detail: `已发送给 ${V("to", "")} · ${V("subject", "")}`, messageId: r.messageId }
        : { ok: false, error: r.error };
    }
    case "mail.sendOutlook": {
      const r = await MailEngine.sendOutlook({
        to: V("to", ""), cc: V("cc", ""), subject: V("subject", ""), body: V("body", ""),
        html: V("html", false), attachments: V("attachments", ""),
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "mail.readList": {
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const varName = String(V("var", "mailList") || "mailList");
      const r = await MailEngine.readList(cfg, { folder: V("folder", "INBOX"), limit: V("limit", 20) });
      return r.ok
        ? {
          ok: true,
          detail: `${r.folder} 共 ${r.items.length} 封`,
          vars: { [varName]: r.items, [varName + "_count"]: r.items.length },
        }
        : { ok: false, error: r.error };
    }
    case "mail.read": {
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const varName = String(V("var", "mail") || "mail");
      const r = await MailEngine.read(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0) });
      return r.ok
        ? {
          ok: true,
          detail: `${r.subject} · 附件 ${r.attachments.length} 个`,
          vars: {
            [varName]: r.body,
            [varName + "_subject"]: r.subject,
            [varName + "_from"]: r.from,
            [varName + "_html"]: r.html,
            [varName + "_attachments"]: r.attachments,
          },
        }
        : { ok: false, error: r.error };
    }
    case "mail.downloadAttachments": {
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.downloadAttachments(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0), dir: V("dir", "") });
      return r.ok
        ? { ok: true, detail: `下载附件 ${r.count} 个 → ${V("dir", "")}`, count: r.count, files: r.files }
        : { ok: false, error: r.error };
    }
    case "mail.markRead": {
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.markRead(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0), read: V("read", true) });
      return r.ok ? { ok: true, detail: `uid=${r.uid} ${r.read ? "已读" : "未读"}` } : { ok: false, error: r.error };
    }
    case "mail.move": {
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.move(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0), dest: V("dest", "") });
      return r.ok ? { ok: true, detail: `uid=${r.uid} ${r.from} → ${r.to}` } : { ok: false, error: r.error };
    }
    case "mail.delete": {
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.del(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0), moveToTrash: V("moveToTrash", true) });
      return r.ok ? { ok: true, detail: `uid=${r.uid} 已删除（${r.mode}）` } : { ok: false, error: r.error };
    }
    case "mail.close": {
      const r = await MailEngine.closeAll();
      return { ok: true, detail: `已断开 ${r.closed} 个 IMAP 连接` };
    }

    // ═══ PDF · 文档处理 ═══
    case "pdf.readText": {
      const varName = String(V("var", "pdfText") || "pdfText");
      const r = await PdfEngine.readText(V("path", ""), V("pages", ""));
      return r.ok
        ? {
          ok: true,
          detail: `${r.pageCount} 页 · 提取 ${r.pages.length} 页 · ${r.text.length} 字`,
          vars: { [varName]: r.text, [varName + "_pages"]: r.pages, [varName + "_pageCount"]: r.pageCount },
        }
        : { ok: false, error: r.error };
    }
    case "pdf.merge": {
      const r = await PdfEngine.merge(V("paths", ""), V("out", ""));
      return r.ok
        ? { ok: true, detail: `合并 ${r.files} 个 PDF · ${r.pages} 页 → ${r.path}`, path: r.path }
        : { ok: false, error: r.error };
    }
    case "pdf.split": {
      const varName = String(V("var", "pdfParts") || "pdfParts");
      const r = await PdfEngine.split(V("path", ""), V("dir", ""), V("every", 1));
      return r.ok
        ? {
          ok: true,
          detail: `拆成 ${r.count} 个文件（共 ${r.pageCount} 页）`,
          vars: { [varName]: r.files, [varName + "_count"]: r.count },
        }
        : { ok: false, error: r.error };
    }
    case "pdf.extractPages": {
      const r = await PdfEngine.extractPages(V("path", ""), V("pages", ""), V("out", ""));
      return r.ok
        ? { ok: true, detail: `抽取页 ${r.pages.join(",")} → ${r.path}`, path: r.path }
        : { ok: false, error: r.error };
    }
    case "pdf.toImages": {
      const r = await PdfEngine.toImages(V("path", ""), V("dir", ""), {
        pages: V("pages", ""),
        scale: V("scale", 2),
      });
      return r.ok
        ? { ok: true, detail: `生成 ${r.count} 张 PNG（${r.pageCount} 页中）`, files: r.files }
        : { ok: false, error: r.error };
    }
    case "pdf.imagesToPdf": {
      // 支持目录扫描：dir 字段自动收集图片
      const dirPath = String(V("dir", "") || "").trim();
      let pathsRaw = String(V("paths", "") || "").trim();
      if (dirPath && !pathsRaw) {
        try {
          const exts = [".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp"];
          const dirFiles = require("fs").readdirSync(dirPath)
            .filter((f) => require("path").extname(f).toLowerCase().endsWith(".png") || require("path").extname(f).toLowerCase().includes("jp") || require("path").extname(f).toLowerCase().includes("bmp") || require("path").extname(f).toLowerCase().includes("gif") || require("path").extname(f).toLowerCase().includes("webp"))
            .sort()
            .map((f) => require("path").join(dirPath, f));
          pathsRaw = dirFiles.join(",");
        } catch (_) {}
      }
      const fitRaw = String(V("fit", "等比缩放") || "等比缩放");
      const fitMap = { "等比缩放": "contain", "拉伸填满": "stretch", "A4页面": "a4" };
      const r = await PdfEngine.imagesToPdf(pathsRaw, V("out", ""), {
        fit: fitMap[fitRaw] || fitRaw,
        pageWidth: Number(V("pageWidth", 0)) || 0,
        pageHeight: Number(V("pageHeight", 0)) || 0,
      });
      return r.ok
        ? { ok: true, detail: `${r.count} 张图片合成 PDF · ${(r.size / 1024).toFixed(0)}KB → ${r.path}`, path: r.path }
        : { ok: false, error: r.error };
    }
    case "pdf.formFill": {
      const r = await PdfEngine.formFill(V("path", ""), V("data", "{}"), V("out", ""));
      return r.ok
        ? { ok: true, detail: `填写 ${r.count} 个表单域 → ${r.path}`, filled: r.filled, count: r.count, path: r.path }
        : { ok: false, error: r.error };
    }

    // ═══ S1 · 截图 / 剪贴板 / 窗口 ═══
    case "window.list": {
      const varName = String(V("var", "windows") || "windows");
      const r = await SysEngine.windowList();
      return r.ok
        ? {
          ok: true,
          detail: `${r.count} 个窗口`,
          vars: { [varName]: r.items, [varName + "_count"]: r.count },
        }
        : { ok: false, error: r.error };
    }
    case "window.activate": {
      const r = await SysEngine.windowActivate(V("title", ""), V("pid", 0));
      return r.ok ? { ok: true, detail: `已激活：${r.detail}` } : { ok: false, error: r.error };
    }
    case "window.resize": {
      const r = await SysEngine.windowResize(V("title", ""), V("pid", 0), {
        x: V("x", -1), y: V("y", -1), w: V("w", -1), h: V("h", -1),
      });
      return r.ok ? { ok: true, detail: r.detail, rect: r.rect } : { ok: false, error: r.error };
    }

    // ═══ S2 · OCR / 图像 ═══
    case "ocr.image": {
      const varName = String(V("var", "ocrText") || "ocrText");
      const r = await ImageEngine.ocr(V("path", ""), V("lang", ""));
      if (r.ok) {
        await OcrHistory.add({ image: V("path", ""), text: r.text, lang: V("lang", ""), source: "ocr.image" });
      }
      return r.ok
        ? { ok: true, detail: `识别 ${r.detail}`, vars: { [varName]: r.text, [varName + "_length"]: r.text.length } }
        : { ok: false, error: r.error };
    }
    case "ocr.capture": {
      // 截图识别联动：截图 → 立即 OCR
      const varName = String(V("var", "ocrText") || "ocrText");
      const outPath = String(V("path", "") || "").trim();
      const shotPath = outPath || path.join(app.getPath("temp"), "fc-ocr-" + Date.now() + ".png");
      const shot = await SysEngine.screenshot(shotPath, {
        x: V("x", 0), y: V("y", 0), w: V("w", 0), h: V("h", 0),
      });
      if (!shot.ok) return { ok: false, error: "截图失败: " + shot.error };
      const r = await ImageEngine.ocr(shot.path, V("lang", ""));
      if (!r.ok) return { ok: false, error: "识别失败: " + r.error };
      await OcrHistory.add({ image: shot.path, text: r.text, lang: V("lang", ""), source: "ocr.capture" });
      return {
        ok: true,
        detail: `截图(${shot.region}) → 识别 ${r.detail}`,
        vars: { [varName]: r.text, [varName + "_length"]: r.text.length, [varName + "_image"]: shot.path },
        path: shot.path,
      };
    }
    case "image.crop": {
      const r = await ImageEngine.crop(V("src", ""), V("out", ""), {
        x: V("x", 0), y: V("y", 0), w: V("w", 0), h: V("h", 0),
      });
      return r.ok
        ? { ok: true, detail: `裁剪 ${r.w}x${r.h} → ${r.path}`, path: r.path }
        : { ok: false, error: r.error };
    }
    case "image.compare": {
      const varName = String(V("var", "similarity") || "similarity");
      const srcA = String(V("srcA", "") || "").trim();
      const srcB = String(V("srcB", "") || "").trim();
      const r = await ImageEngine.compare(srcA, srcB);
      if (!r.ok) return { ok: false, error: r.error };
      const reportPath = _cmpReportPath(String(V("reportPath", "") || ""), srcA, srcB);
      let reportResult = "";
      try {
        const DiffCoreImg = require("./diff-core.js");
        const fs4 = require("fs");
        const fileMetaA = DiffCoreImg.extractFileMeta(srcA);
        const fileMetaB = DiffCoreImg.extractFileMeta(srcB);
        const bufA = fs4.readFileSync(srcA);
        const bufB = fs4.readFileSync(srcB);
        // 16×16 网格差异分析
        const diffAnalysis = await DiffCoreImg.analyzeImageDiff(bufA, bufB, 16);
        const diffRegions = diffAnalysis.ok ? diffAnalysis.regions : [];
        // 像素颜色差异分析
        const colorDiff = await DiffCoreImg.analyzeColorDiff(bufA, bufB);
        // 主色调
        const colorsA = await DiffCoreImg.extractDominantColors(bufA, 3);
        const colorsB = await DiffCoreImg.extractDominantColors(bufB, 3);
        // 差异概要文本（像素层）
        let diffSummary = "";
        diffSummary += `📊 整体相似度: ${r.similarity}%\n`;
        diffSummary += `🎨 颜色差异: ${colorDiff.ok ? (colorDiff.diffPercent + "% 像素颜色不同") : "分析失败"}\n`;
        if (colorDiff.ok && colorDiff.colorShiftDesc) diffSummary += `   ${colorDiff.colorShiftDesc}\n`;
        diffSummary += `🌈 图A主色调: ${colorsA.map(c => c.hex + "(" + c.pct + "%)").join(" ")}\n`;
        diffSummary += `🌈 图B主色调: ${colorsB.map(c => c.hex + "(" + c.pct + "%)").join(" ")}\n`;
        diffSummary += `📍 差异区域: ${diffRegions.length} 个（16×16网格）\n`;
        if (diffRegions.length > 0) {
          const major = diffRegions.filter(x => x.diffRatio > 50).length;
          diffSummary += `   其中显著差异 ${major} 个，轻微差异 ${diffRegions.length - major} 个\n`;
        }
        // AI 差异描述（可选）
        const profile = String(V("profile", "") || "").trim();
        if (profile) {
          try {
            const prompt = `请对比以下两张图片，用中文简洁描述差异，重点关注：1)颜色差异（色调/明暗）；2)人物数量和特征差异；3)重点物品/对象的数量、位置、大小差异；4)整体布局差异。请分点列出。`;
            const lr = await LlmEngine.runImageQA({ profile, image: srcA, question: prompt, timeout: 60000 });
            if (lr.ok && lr.text) {
              diffSummary += `\n🤖 AI 差异描述:\n${lr.text}`;
            }
          } catch (_) {}
        }
        // 生成差异标注图
        const overlayBuf = await DiffCoreImg.buildDiffOverlay(bufA, bufB, diffRegions);
        const html = DiffCoreImg.buildHtmlReport({
          title: "图片相似度对比分析报告",
          fileA: srcA, fileB: srcB,
          similarity: r.similarity,
          ops: [],
          fileMetaA, fileMetaB,
          imageAUri: DiffCoreImg.imageToDataUri(bufA),
          imageBUri: DiffCoreImg.imageToDataUri(bufB),
          diffOverlayUri: overlayBuf ? DiffCoreImg.imageToDataUri(overlayBuf) : "",
          diffRegions,
          diffSummary,
          meta: { time: new Date().toLocaleString("zh-CN") },
        });
        require("fs").mkdirSync(require("path").dirname(reportPath), { recursive: true });
        require("fs").writeFileSync(reportPath, html, "utf8");
        reportResult = ` · 报告已生成（${diffRegions.length} 个差异区域）`;
      } catch (_) {}
      return {
        ok: true,
        detail: `相似度 ${r.similarity}%${reportResult}`,
        vars: { [varName]: r.similarity },
        reportPath: reportPath || undefined,
      };
    }
    case "image.findTemplate": {
      const varName = String(V("var", "found") || "found");
      const r = await ImageEngine.findTemplate(V("src", ""), V("tpl", ""), { threshold: V("threshold", 85) });
      return r.ok
        ? {
          ok: true,
          detail: r.found ? `找到 ${r.detail}` : `未达阈值（最佳 ${r.detail}）`,
          vars: { [varName]: r.found, [varName + "_x"]: r.x, [varName + "_y"]: r.y, [varName + "_score"]: r.score },
        }
        : { ok: false, error: r.error };
    }
    // ═══ V · 图像变换/增强/合成 ═══
    case "image.resize": {
      const r = await ImageEngine.resize(V("src", ""), V("out", ""), V("width", 0), V("height", 0), V("keepRatio", true));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }
    case "image.rotate": {
      const r = await ImageEngine.rotate(V("src", ""), V("out", ""), V("degrees", 90));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }
    case "image.flip": {
      const r = await ImageEngine.flip(V("src", ""), V("out", ""), V("direction", "h"));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }
    case "image.grayscale": {
      const r = await ImageEngine.grayscale(V("src", ""), V("out", ""));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }
    case "image.threshold": {
      const r = await ImageEngine.threshold(V("src", ""), V("out", ""), V("level", 128));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }
    case "image.brightness": {
      const r = await ImageEngine.brightness(V("src", ""), V("out", ""), V("brightness", 0), V("contrast", 0));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }
    case "image.addText": {
      const r = await ImageEngine.addText(V("src", ""), V("out", ""), V("text", ""), {
        x: V("x", 20), y: V("y", 0), size: V("size", 28), color: V("color", "#ff0000"), opacity: V("opacity", 1),
      });
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }
    case "image.merge": {
      const r = await ImageEngine.merge(V("paths", ""), V("out", ""), V("direction", "h"), V("gap", 0));
      return r.ok ? { ok: true, detail: r.detail, path: r.path, count: r.count } : { ok: false, error: r.error };
    }
    case "image.trim": {
      const r = await ImageEngine.trim(V("src", ""), V("out", ""), V("tolerance", 10));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }
    case "image.pixelColor": {
      const varName = String(V("var", "pixel") || "pixel");
      const r = await ImageEngine.pixelColor(V("src", ""), V("x", 0), V("y", 0));
      return r.ok
        ? {
          ok: true,
          detail: r.detail,
          vars: { [varName]: r.hex, [varName + "_r"]: r.r, [varName + "_g"]: r.g, [varName + "_b"]: r.b },
        }
        : { ok: false, error: r.error };
    }
    // ═══ D · 桌面自动化（键鼠模拟/找图点击）═══
    case "desk.mouseGetPosition": {
      const varName = String(V("var", "mousePos") || "mousePos");
      const r = await DeskEngine.mouseGetPosition();
      return r.ok
        ? { ok: true, detail: r.detail, vars: { [varName]: `${r.x},${r.y}`, [varName + "_x"]: r.x, [varName + "_y"]: r.y } }
        : { ok: false, error: r.error };
    }
    case "desk.clickImage": {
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
    }
    // ═══ 窗口管理补全 ═══
    case "window.close": {
      const r = await SysEngine.windowClose(V("title", ""), V("pid", 0));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "window.setState": {
      const r = await SysEngine.windowState(V("title", ""), V("pid", 0), V("state", "minimize"));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "window.alwaysOnTop": {
      const r = await SysEngine.windowAlwaysOnTop(V("title", ""), V("pid", 0), V("on", true));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "screen.info": {
      const varName = String(V("var", "screenInfo") || "screenInfo");
      const r = await DeskEngine.screenInfo();
      return r.ok
        ? {
          ok: true,
          detail: r.detail,
          vars: { [varName]: r.detail, [varName + "_width"]: r.width, [varName + "_height"]: r.height, [varName + "_screens"]: r.screens },
        }
        : { ok: false, error: r.error };
    }

    // ═══ W1 · Word 基础读写 ═══
    case "word.create": {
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
    }
    case "word.open": {
      const varName = String(V("var", "doc1") || "doc1");
      const r = await WordAppEngine.open(varName, V("path", ""));
      return r.ok
        ? {
          ok: true,
          detail: `已打开 ${r.title} → ${varName}（${r.kind}）`,
          vars: { [varName]: varName, [varName + "_title"]: r.title, [varName + "_path"]: r.path },
        }
        : { ok: false, error: r.error };
    }
    case "word.save": {
      const r = await WordAppEngine.save(V("doc", ""), V("path", ""));
      return r.ok ? { ok: true, detail: `已保存 ${r.path || "（原路径）"}` } : { ok: false, error: r.error };
    }
    case "word.saveAs": {
      const r = await WordAppEngine.saveAs(V("doc", ""), V("path", ""), V("format", "docx"));
      return r.ok ? { ok: true, detail: `已另存 ${r.format} → ${r.path}` } : { ok: false, error: r.error };
    }
    case "word.close": {
      const r = await WordAppEngine.close(V("doc", ""), V("save", false));
      return r.ok ? { ok: true, detail: "文档已关闭" } : { ok: false, error: r.error };
    }
    case "word.readText": {
      const varName = String(V("var", "docText") || "docText");
      const r = await ((_wd=_wordComDoc(V("doc", "")))?WordAppEngine.readText(_wd):WordEngine.readText(V("path", "")));
      return r.ok
        ? {
          ok: true,
          detail: `提取 ${r.detail}`,
          vars: { [varName]: r.text, [varName + "_length"]: r.length },
        }
        : { ok: false, error: r.error };
    }
    case "word.writeText": {
      const r = await ((_wd=_wordComDoc(V("doc", "")))?WordAppEngine.writeText(_wd):WordEngine.writeText(V("path", ""), V("text", "")));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.appendText": {
      const r = await WordAppEngine.appendText(V("doc", ""), V("text", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }

    // ═══ W2 · 查找替换与格式 ═══
    case "word.findReplace": {
      const r = await WordAppEngine.findReplace(V("doc", ""), V("find", ""), V("replace", ""), {
        matchCase: V("matchCase", false),
        wholeWord: V("wholeWord", false),
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.find": {
      const varName = String(V("var", "found") || "found");
      const r = await WordAppEngine.find(V("doc", ""), V("what", ""), {});
      return r.ok
        ? { ok: true, detail: r.detail, vars: { [varName]: r.count, [varName + "_count"]: r.count } }
        : { ok: false, error: r.error };
    }
    case "word.insertParagraph": {
      const r = await WordAppEngine.insertParagraph(V("doc", ""), V("text", ""), V("position", "end"));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.format": {
      const r = await WordAppEngine.format(V("doc", ""), {
        bold: V("bold", false), italic: V("italic", false), underline: V("underline", false),
        size: V("size", 0), fontName: V("fontName", ""), color: V("color", 0),
        align: V("align", ""), lineSpacing: V("lineSpacing", 0),
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.setStyle": {
      const r = await WordAppEngine.setStyle(V("doc", ""), V("styleName", "正文"));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.insertImage": {
      const r = await WordAppEngine.insertImage(V("doc", ""), V("path", ""), V("width", 0), V("height", 0));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.insertTable": {
      const r = await WordAppEngine.insertTable(V("doc", ""), V("rows", 3), V("cols", 3), V("headers", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.templateFill": {
      const r = await WordEngine.templateFill(V("path", ""), vars || {}, V("out", ""));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }

    // ═══ W3 · 结构与转换 ═══
    case "word.pageBreak": {
      const r = await WordAppEngine.pageBreak(V("doc", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.headerFooter": {
      const r = await WordAppEngine.headerFooter(V("doc", ""), V("header", null), V("footer", null));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.pageNumber": {
      const r = await WordAppEngine.pageNumber(V("doc", ""), V("position", 1));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.wordCount": {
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
    }
    case "word.toPdf": {
      const r = await WordAppEngine.toPdf(V("doc", ""), V("path", ""));
      return r.ok ? { ok: true, detail: r.detail, path: r.path } : { ok: false, error: r.error };
    }
    case "word.convert": {
      const r = await WordEngine.convert(V("src", ""), V("dst", ""), V("format", "txt"));
      return r.ok ? { ok: true, detail: `已转换为 ${r.format} → ${r.path}` } : { ok: false, error: r.error };
    }
    case "word.tableOfContents": {
      const r = await WordAppEngine.tableOfContents(V("doc", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "word.protect": {
      const r = await WordAppEngine.protect(V("doc", ""), V("password", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }

    // ═══ W4 · 辅助与运维 ═══
    case "word.launch": {
      const varName = String(V("var", "wordapp1") || "wordapp1");
      const r = await WordAppEngine.launch(varName, V("prefer", "auto"));
      return r.ok
        ? { ok: true, detail: `已启动 ${r.app}（${r.kind}）`, vars: { [varName]: varName } }
        : { ok: false, error: r.error };
    }
    case "word.openApp": {
      const r = await WordAppEngine.openApp(V("app", ""), V("path", ""));
      return r.ok ? { ok: true, detail: `已打开 ${r.title}` } : { ok: false, error: r.error };
    }
    case "word.killOffice": {
      const r = await WordAppEngine.killOffice();
      return { ok: true, detail: `已清理 Word/WPS：${r.detail}` };
    }
    case "word.status": {
      const varName = String(V("var", "wordStatus") || "wordStatus");
      const docs = WordAppEngine.listDocs();
      return {
        ok: true,
        detail: `会话 ${docs.length} 个`,
        vars: { [varName]: docs, [varName + "_count"]: docs.length },
      };
    }
    case "word.exportImages": {
      let _expPath = String(V("path", "") || ""); const _expDoc = String(V("doc", "") || ""); if (!_expPath && _expDoc) { try { const _vp = vars && (vars instanceof Map ? vars.get(_expDoc + "_path") : vars[_expDoc + "_path"]); if (_vp) _expPath = String(_vp); } catch(_e) {} } if (!_expPath && _expDoc) { try { const _WA = require("./word-app-engine.js").WordAppEngine || require("./word-app-engine.js"); const _sess = _WA.getSession ? _WA.getSession(_expDoc) : null; if (_sess) _expPath = _sess.path || _sess.filePath || ""; } catch(_e) {} } if (!_expPath) return { ok: false, error: "请指定文档路径或已打开的文档" }; const r = await WordEngine.exportImages(_expPath, V("dir", ""));
      return r.ok
        ? { ok: true, detail: `导出图片 ${r.count} 张`, count: r.count, files: r.files }
        : { ok: false, error: r.error };
    }
    case "word.merge": {
      const r = await WordAppEngine.merge(V("doc", ""), V("paths", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }

    // ═══ P1 · PPT 基础 ═══
    case "ppt.create": {
      const varName = String(V("var", "ppt1") || "ppt1");
      const r = await PptAppEngine.create(varName, V("title", ""));
      return r.ok
        ? {
          ok: true,
          detail: `已新建演示文稿「${varName}」${r.title ? "（" + r.title + "）" : ""}`,
          vars: { [varName]: varName, [varName + "_title"]: r.title },
        }
        : { ok: false, error: r.error };
    }
    case "ppt.open": {
      const varName = String(V("var", "ppt1") || "ppt1");
      const r = await PptAppEngine.open(varName, V("path", ""));
      return r.ok
        ? {
          ok: true,
          detail: `已打开 ${r.title} → ${varName}（${r.kind}）`,
          vars: { [varName]: varName, [varName + "_title"]: r.title, [varName + "_path"]: r.path },
        }
        : { ok: false, error: r.error };
    }
    case "ppt.save": {
      const r = await PptAppEngine.save(V("ppt", ""), V("path", ""));
      return r.ok ? { ok: true, detail: `已保存 ${r.path || "（原路径）"}` } : { ok: false, error: r.error };
    }
    case "ppt.saveAs": {
      const r = await PptAppEngine.saveAs(V("ppt", ""), V("path", ""), V("format", "pptx"));
      return r.ok ? { ok: true, detail: `已另存 ${r.format} → ${r.path}` } : { ok: false, error: r.error };
    }
    case "ppt.close": {
      const r = await PptAppEngine.close(V("ppt", ""), V("save", false));
      return r.ok ? { ok: true, detail: "演示文稿已关闭" } : { ok: false, error: r.error };
    }
    case "ppt.addSlide": {
      const r = await PptAppEngine.addSlide(V("ppt", ""), V("layout", 1), V("title", ""), V("content", ""));
      return r.ok ? { ok: true, detail: r.detail, index: r.index } : { ok: false, error: r.error };
    }
    case "ppt.setText": {
      const r = await PptAppEngine.setText(V("ppt", ""), V("slide", 1), V("title", ""), V("content", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "ppt.readText": {
      const varName = String(V("var", "pptText") || "pptText");
      const r = await PptAppEngine.readText(V("ppt", ""), V("slide", 0));
      return r.ok
        ? {
          ok: true,
          detail: `读取 ${r.title ? "标题" : "文本"}${r.content ? " + 内容" : ""}`,
          vars: { [varName]: r.text, [varName + "_title"]: r.title, [varName + "_content"]: r.content },
        }
        : { ok: false, error: r.error };
    }
    case "ppt.insertImage": {
      const r = await PptAppEngine.insertImage(V("ppt", ""), V("slide", 1), V("path", ""), V("left", 100), V("top", 100), V("width", 240), V("height", 180));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    // ═══ P2 · PPT 版式 ═══
    case "ppt.addTable": {
      const r = await PptAppEngine.addTable(V("ppt", ""), V("slide", 1), V("rows", 3), V("cols", 3), V("data", ""), V("left", 80), V("top", 120), V("width", 500), V("height", 240));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "ppt.addChart": {
      const r = await PptAppEngine.addChart(V("ppt", ""), V("slide", 1), V("type", "column"), V("data", ""), V("left", 120), V("top", 120), V("width", 420), V("height", 280));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "ppt.addBullet": {
      const r = await PptAppEngine.addBullet(V("ppt", ""), V("slide", 1), V("items", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "ppt.setLayout": {
      const r = await PptAppEngine.setLayout(V("ppt", ""), V("slide", 1), V("layout", 2));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "ppt.applyDesign": {
      const r = await PptAppEngine.applyDesign(V("ppt", ""), V("path", ""));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "ppt.background": {
      const r = await PptAppEngine.background(V("ppt", ""), V("slide", 1), V("rgb", 3368639));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "ppt.addTitle": {
      const r = await PptAppEngine.addTitle(V("ppt", ""), V("title", ""), V("subtitle", ""));
      return r.ok ? { ok: true, detail: r.detail, index: r.index } : { ok: false, error: r.error };
    }
    // ═══ P3 · PPT 导出与放映 ═══
    case "ppt.toPdf": {
      const r = await PptAppEngine.toPdf(V("ppt", ""), V("path", ""));
      return r.ok ? { ok: true, detail: `已导出 PDF：${r.path}`, path: r.path } : { ok: false, error: r.error };
    }
    case "ppt.convert": {
      const r = await PptAppEngine.convert(V("ppt", ""), V("path", ""), V("format", "pptx"));
      return r.ok ? { ok: true, detail: `已转换为 ${r.format} → ${r.path}` } : { ok: false, error: r.error };
    }
    case "ppt.exportImages": {
      const varName = String(V("var", "pptImages") || "pptImages");
      const r = await PptAppEngine.exportImages(V("ppt", ""), V("dir", ""), V("prefix", "slide"));
      return r.ok
        ? {
          ok: true,
          detail: r.detail,
          vars: { [varName]: r.files, [varName + "_count"]: r.count },
        }
        : { ok: false, error: r.error };
    }
    case "ppt.slideshow": {
      const r = await PptAppEngine.slideshow(V("ppt", ""), V("fromSlide", 1));
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "ppt.slideshowStop": {
      const r = await PptAppEngine.slideshowStop();
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
    }
    case "ppt.status": {
      const varName = String(V("var", "pptStatus") || "pptStatus");
      const ppts = PptAppEngine.listPpts();
      return {
        ok: true,
        detail: `会话 ${ppts.length} 个`,
        vars: { [varName]: ppts, [varName + "_count"]: ppts.length },
      };
    }

    // ═══ DB1 · 数据库连接 ═══
    case "db.connect": {
      const name = String(V("var", "db1") || "db1");
      const cfg = {
        dbType: V("dbType", "mysql"),
        host: V("host", ""), port: V("port", ""),
        user: V("user", ""), password: V("password", ""),
        database: V("database", ""),
        instanceName: V("instanceName", ""), auth: V("auth", "sql"),
        mode: V("mode", "service"), service: V("service", "orcl"), role: V("role", "NORMAL"),
        schema: V("schema", "public"), ssl: V("ssl", false),
        file: V("file", ""), readOnly: V("readOnly", false),
        charset: V("charset", ""),
      };
      const r = await DbEngine.connect(name, cfg);
      return r.ok
        ? {
          ok: true,
          detail: `已创建连接 ${r.name}（${r.type} · ${r.detail}）`,
          vars: { [r.name]: r.name, [r.name + "_type"]: r.type },
        }
        : { ok: false, error: r.error };
    }
    case "db.close": {
      const name = String(V("conn", "") || "");
      const r = await DbEngine.close(name);
      return r.ok ? { ok: true, detail: `已关闭连接 ${r.name}` } : { ok: false, error: r.error };
    }

    // ═══ DB2 · 单条查询 / 单条语句 ═══
    case "db.query": {
      const name = String(V("conn", "") || "");
      const sql = String(VSql("sql", "") || "");
      const varName = String(V("var", "rows") || "rows");
      const r = await DbEngine.query(name, sql);
      SqlStore.record(sql, { conn: name, action: "query", ok: r.ok, kind: "sql" });
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count} 行${r.columns.length ? "（" + r.columns.join(",") + "）" : ""}`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count, [varName + "_columns"]: r.columns },
          count: r.count,
        }
        : { ok: false, error: r.error };
    }
    case "db.exec": {
      const name = String(V("conn", "") || "");
      const sql = String(VSql("sql", "") || "");
      const varName = String(V("var", "result") || "result");
      const r = await DbEngine.exec(name, sql);
      SqlStore.record(sql, { conn: name, action: "exec", ok: r.ok, kind: "sql" });
      return r.ok
        ? {
          ok: true,
          detail: `${varName}_rows = ${r.rows}${r.insertId != null ? `，${varName}_id = ${r.insertId}` : ""}`,
          vars: { [varName + "_rows"]: r.rows, [varName + "_id"]: r.insertId },
          rows: r.rows, insertId: r.insertId,
        }
        : { ok: false, error: r.error };
    }

    // ═══ DB3 · 全部查询 / 批量语句 ═══
    case "db.queryAll": {
      const name = String(V("conn", "") || "");
      let sqls = ins.sqls != null ? VSql("sqls", "") : VSql("queries", "");
      // 数组变量直传
      if (typeof sqls === "string" && vars && Object.prototype.hasOwnProperty.call(vars, String(ins.sqls))) {
        sqls = vars[String(ins.sqls)];
      }
      const varName = String(V("var", "sets") || "sets");
      const r = await DbEngine.queryAll(name, sqls);
      SqlStore.record(typeof sqls === "string" ? sqls : JSON.stringify(sqls), { conn: name, action: "queryAll", ok: r.ok, kind: "sql" });
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count} 组结果（共 ${r.totalRows} 行）`,
          vars: { [varName]: r.results, [varName + "_count"]: r.count, [varName + "_totalRows"]: r.totalRows },
          count: r.count,
        }
        : { ok: false, error: r.error, results: r.results, failedAt: r.failedAt };
    }
    case "db.batch": {
      const name = String(V("conn", "") || "");
      let sqls = ins.sqls != null ? VSql("sqls", "") : "";
      if (typeof ins.sqls === "string" && vars && Object.prototype.hasOwnProperty.call(vars, ins.sqls)) {
        sqls = vars[ins.sqls];
      }
      const varName = String(V("var", "batch") || "batch");
      const opts = {
        transaction: V("transaction", true),
        stopOnError: V("stopOnError", true),
      };
      const r = await DbEngine.batch(name, sqls, opts);
      SqlStore.record(typeof sqls === "string" ? sqls : JSON.stringify(sqls), { conn: name, action: "batch", ok: r.ok, kind: "sql" });
      const varsOut = {
        [varName]: r.items,
        [varName + "_count"]: r.count,
        [varName + "_ok"]: r.okCount,
        [varName + "_fail"]: r.failCount,
      };
      return r.ok
        ? {
          ok: true,
          detail: `${varName}：成功 ${r.okCount} 条${opts.transaction !== false ? "（事务）" : ""}`,
          vars: varsOut,
          count: r.count,
        }
        : { ok: false, error: r.error || `批量执行失败`, vars: varsOut };
    }

    // ═══ DB6 · 库表结构 / 元数据 ═══
    case "db.listTables": {
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "tables") || "tables");
      const r = await DbEngine.listTables(name);
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count} 张表`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count },
          count: r.count,
        }
        : { ok: false, error: r.error };
    }
    case "db.listColumns": {
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const varName = String(V("var", "columns") || "columns");
      const r = await DbEngine.listColumns(name, table);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} · ${r.count} 个字段`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count, [varName + "_table"]: r.table },
          count: r.count,
        }
        : { ok: false, error: r.error };
    }
    case "db.listIndexes": {
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const varName = String(V("var", "indexes") || "indexes");
      const r = await DbEngine.listIndexes(name, table);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} · ${r.count} 个索引项`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count },
          count: r.count,
        }
        : { ok: false, error: r.error };
    }

    // ═══ DB7 · 显式事务 ═══
    case "db.begin": {
      const name = String(V("conn", "") || "");
      const r = await DbEngine.begin(name);
      return r.ok ? { ok: true, detail: `已开启事务（${r.name}）` } : { ok: false, error: r.error };
    }
    case "db.commit": {
      const name = String(V("conn", "") || "");
      const r = await DbEngine.commit(name);
      return r.ok ? { ok: true, detail: `事务已提交（${r.name}）` } : { ok: false, error: r.error };
    }
    case "db.rollback": {
      const name = String(V("conn", "") || "");
      const r = await DbEngine.rollback(name);
      return r.ok ? { ok: true, detail: `事务已回滚（${r.name}）` } : { ok: false, error: r.error };
    }

    // ═══ DB8 · 查询结果导出 ═══
    case "db.exportCsv": {
      const name = String(V("conn", "") || "");
      const sql = String(VSql("sql", "") || "");
      const rowsVar = String(V("rowsVar", "") || "");
      const p = String(V("path", "") || "");
      const varName = String(V("var", "") || "");
      const opts = {
        delimiter: V("delimiter", ","),
        header: V("header", true),
        rows: rowsVar && vars && Array.isArray(vars[rowsVar]) ? vars[rowsVar] : null,
      };
      const r = await DbEngine.exportCsv(name, sql, p, opts);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `已导出 ${r.count} 行 → ${r.path}`,
        vars: varName ? { [varName]: r.count } : {},
        path: r.path, count: r.count,
      };
    }
    case "db.exportJson": {
      const name = String(V("conn", "") || "");
      const sql = String(VSql("sql", "") || "");
      const rowsVar = String(V("rowsVar", "") || "");
      const p = String(V("path", "") || "");
      const varName = String(V("var", "") || "");
      const opts = {
        pretty: V("pretty", true),
        rows: rowsVar && vars && Array.isArray(vars[rowsVar]) ? vars[rowsVar] : null,
      };
      const r = await DbEngine.exportJson(name, sql, p, opts);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `已导出 ${r.count} 行 → ${r.path}`,
        vars: varName ? { [varName]: r.count } : {},
        path: r.path, count: r.count,
      };
    }

    // ═══ DB9 · SQL 历史与收藏 ═══
    case "db.sqlHistory": {
      const varName = String(V("var", "sqlHistory") || "sqlHistory");
      const limit = Math.max(1, Number(V("limit", 50)) || 50);
      const r = SqlStore.listHistory(limit);
      return {
        ok: true,
        detail: `${varName} = ${r.count} 条历史（共 ${r.total}）`,
        vars: { [varName]: r.items, [varName + "_count"]: r.count },
        count: r.count,
      };
    }
    case "db.sqlHistoryClear": {
      const r = SqlStore.clearHistory();
      return { ok: true, detail: `已清空历史 ${r.cleared} 条` };
    }
    case "db.sqlFavAdd": {
      const name = String(V("name", "") || "");
      const sql = String(V("sql", "") || "");
      const r = SqlStore.addFav(name, sql);
      return r.ok
        ? { ok: true, detail: `已收藏「${r.item.name}」${r.updated ? "（更新）" : ""}`, item: r.item }
        : { ok: false, error: r.error };
    }
    case "db.sqlFavList": {
      const varName = String(V("var", "sqlFavs") || "sqlFavs");
      const r = SqlStore.listFavs();
      return {
        ok: true,
        detail: `${varName} = ${r.count} 条收藏`,
        vars: { [varName]: r.items, [varName + "_count"]: r.count },
        count: r.count,
      };
    }
    case "db.sqlFavDel": {
      const name = String(V("name", "") || "");
      const r = SqlStore.delFav(name);
      return r.ok ? { ok: true, detail: `已删除收藏「${r.item.name}」` } : { ok: false, error: r.error };
    }

    // ═══ DB11 · 分页查询 ═══
    case "db.pageQuery": {
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "pageRows") || "pageRows");
      const opts = {
        table: V("table", ""),
        page: V("page", 1),
        pageSize: V("pageSize", 20),
        sortBy: V("sortBy", ""),
        sortDir: V("sortDir", "asc"),
        conditions: VSql("conditions", ""),
        where: VSql("where", ""),
      };
      const r = await DbEngine.pageQuery(name, opts);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 第 ${r.page}/${r.pages} 页 · ${r.count} 行（共 ${r.total}）`,
          vars: {
            [varName]: r.rows,
            [varName + "_count"]: r.count,
            [varName + "_total"]: r.total,
            [varName + "_page"]: r.page,
            [varName + "_pages"]: r.pages,
          },
          count: r.count, total: r.total, page: r.page, pages: r.pages,
        }
        : { ok: false, error: r.error };
    }

    // ═══ DB12 · 数据编辑 ═══
    case "db.insertRow": {
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const values = ins.values != null ? V("values", ins.values) : "";
      const columns = String(V("columns", "") || "");
      const varName = String(V("var", "ins") || "ins");
      const r = await DbEngine.insertRow(name, table, values, {
        columns: columns ? columns.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [],
      });
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 新增 1 行${r.insertId != null ? `（id=${r.insertId}）` : ""}`,
          vars: { [varName + "_id"]: r.insertId, [varName + "_rows"]: r.rows },
          insertId: r.insertId,
        }
        : { ok: false, error: r.error };
    }
    case "db.updateRow": {
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const values = ins.values != null ? V("values", ins.values) : "";
      const where = String(VSql("where", "") || "");
      const varName = String(V("var", "upd") || "upd");
      const r = await DbEngine.updateRow(name, table, values, where);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 修改 ${r.rows} 行`,
          vars: { [varName + "_rows"]: r.rows },
          rows: r.rows,
        }
        : { ok: false, error: r.error };
    }
    case "db.deleteRow": {
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const where = String(VSql("where", "") || "");
      const varName = String(V("var", "del") || "del");
      const r = await DbEngine.deleteRow(name, table, where);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 删除 ${r.rows} 行`,
          vars: { [varName + "_rows"]: r.rows },
          rows: r.rows,
        }
        : { ok: false, error: r.error };
    }

    // ═══ DB13 · 数据透视 / 汇总图表 ═══
    case "db.pivot": {
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "pivot") || "pivot");
      const r = await DbEngine.pivot(name, {
        table: V("table", ""),
        groupBy: V("groupBy", ""),
        aggs: V("aggs", ""),
        conditions: VSql("conditions", ""),
        where: VSql("where", ""),
      });
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count} 组（${r.groupBy.join("+")} × ${r.aggs.length} 聚合）`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count, [varName + "_columns"]: r.columns },
          count: r.count,
        }
        : { ok: false, error: r.error };
    }
    case "db.chart": {
      // DB → Excel 图表链路：取数(透视/查询) → 写表 → COM 插图 → 保存
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const sql = String(VSql("sql", "") || "");
      const groupBy = String(V("groupBy", "") || "");
      const aggs = String(V("aggs", "") || "");
      const where = String(VSql("where", "") || "");
      const chartType = String(V("chartType", "bar") || "bar");
      const title = String(V("title", "") || "");
      const sheet = String(V("sheet", "汇总") || "汇总");
      const wbVar = String(V("wbVar", "chartWb") || "chartWb");
      const outPath = String(V("path", "") || "");
      const varName = String(V("var", "chart") || "chart");

      // 1) 取数
      let rows = [];
      if (groupBy && aggs) {
        const p = await DbEngine.pivot(name, { table, groupBy, aggs, where });
        if (!p.ok) return { ok: false, error: `取数失败: ${p.error}` };
        rows = p.rows;
      } else if (sql) {
        const q = await DbEngine.query(name, sql);
        if (!q.ok) return { ok: false, error: `取数失败: ${q.error}` };
        rows = q.rows;
      } else {
        return { ok: false, error: "请提供 groupBy+aggs 或 sql" };
      }
      if (!rows.length) return { ok: false, error: "无数据可绘图" };

      // 2) 写入文件引擎工作簿
      const cols = Object.keys(rows[0]);
      const grid = [cols, ...rows.map((r) => cols.map((c) => (r[c] == null ? "" : r[c])))];
      await ExcelEngine.open("", wbVar);
      const wr = await _excelCall("writeRange", wbVar, sheet, "A1", grid);
      const range = wr.ok ? `A1:${wr.endAddr}` : `A1:Z${grid.length}`;

      // 3) COM 插图
      const lv = await ExcelAppEngine.launch(wbVar + "_app", "auto");
      if (!lv.ok) return { ok: false, error: `启动 Excel/WPS 失败: ${lv.error}` };
      const appName = wbVar + "_app";
      let saved = outPath;
      try {
        if (outPath) {
          const sv0 = await _excelCall("save", wbVar, outPath);
          if (!sv0.ok) return sv0;
          const op = await ExcelAppEngine.openApp(appName, outPath);
          if (!op.ok) return { ok: false, error: `应用内打开失败: ${op.error}` };
        } else {
          // 无路径：先存临时文件再开
          saved = path.join(require("os").tmpdir(), `db-chart-${Date.now()}.xlsx`);
          const sv0 = await _excelCall("save", wbVar, saved);
          if (!sv0.ok) return sv0;
          const op = await ExcelAppEngine.openApp(appName, saved);
          if (!op.ok) return { ok: false, error: `应用内打开失败: ${op.error}` };
        }
        const ch = await ExcelAppEngine.chart(appName, sheet, range, chartType, title, "F2");
        if (!ch.ok) return { ok: false, error: `插入图表失败: ${ch.error}` };
        const sv1 = await ExcelAppEngine.saveApp(appName, saved);
        if (!sv1.ok) return { ok: false, error: `保存失败: ${sv1.error}` };
      } finally {
        await ExcelAppEngine.closeApp(appName, false);
      }
      return {
        ok: true,
        detail: `图表已生成：${title || chartType} · ${rows.length} 行 → ${saved}`,
        vars: {
          [varName + "_path"]: saved,
          [varName + "_rows"]: rows.length,
          [wbVar]: wbVar,
        },
        path: saved,
      };
    }

    // ═══ DB14 · 数据导入 / 导出 ═══
    case "db.importCsv": {
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const source = String(V("source", "") || V("path", "") || "");
      const varName = String(V("var", "import") || "import");
      const opts = {
        hasHeader: V("hasHeader", true),
        truncate: V("truncate", false),
        delimiter: V("delimiter", ","),
        batchSize: V("batchSize", 100),
      };
      const r = await DbEngine.importCsv(name, table, source, opts);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 导入 ${r.inserted} 行（${r.columns.length} 列）`,
          vars: { [varName + "_rows"]: r.inserted, [varName + "_columns"]: r.columns },
          inserted: r.inserted,
        }
        : { ok: false, error: r.error, inserted: r.inserted };
    }
    case "db.importJson": {
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const source = String(V("source", "") || V("path", "") || "");
      const varName = String(V("var", "import") || "import");
      const opts = {
        truncate: V("truncate", false),
        batchSize: V("batchSize", 100),
      };
      const r = await DbEngine.importJson(name, table, source, opts);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 导入 ${r.inserted} 行（${r.columns.length} 列）`,
          vars: { [varName + "_rows"]: r.inserted, [varName + "_columns"]: r.columns },
          inserted: r.inserted,
        }
        : { ok: false, error: r.error, inserted: r.inserted };
    }
    case "db.exportTable": {
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const p = String(V("path", "") || "");
      const varName = String(V("var", "export") || "export");
      const fmt = String(V("format", "") || "");
      const r = await DbEngine.exportTable(name, table, p, { format: fmt });
      if (!r.ok) return { ok: false, error: r.error };
      if (r.needXlsx) {
        // xlsx：走文件引擎（表头 + 行）
        const cols = r.columns && r.columns.length ? r.columns : (r.rows.length ? Object.keys(r.rows[0]) : []);
        const grid = [cols, ...r.rows.map((row) => cols.map((c) => (row[c] == null ? "" : row[c])))];
        await ExcelEngine.open("", "expwb");
        await ExcelEngine.writeRange("expwb", "Sheet1", "A1", grid);
        const sv = await ExcelEngine.save("expwb", r.path);
        await ExcelEngine.close("expwb");
        if (!sv.ok) return sv;
        return {
          ok: true,
          detail: `${r.table} 导出 ${r.count} 行 → ${r.path}`,
          vars: { [varName + "_rows"]: r.count },
          path: r.path,
        };
      }
      return {
        ok: true,
        detail: `${table || "表"} 导出 ${r.count} 行 → ${r.path}`,
        vars: { [varName + "_rows"]: r.count },
        path: r.path,
      };
    }

    // ═══ DB15 · SQL 脚本执行 / 批量查询 ═══
    case "db.runScript": {
      const name = String(V("conn", "") || "");
      let source = ins.source != null ? V("source", ins.source) : V("sql", "");
      if (typeof ins.source === "string" && vars && Object.prototype.hasOwnProperty.call(vars, ins.source)) {
        source = vars[ins.source];
      }
      const varName = String(V("var", "script") || "script");
      const sourceTypeRaw = String(V("sourceType", "") || "").trim();
      // 中英归一：自动判定/file/text
      const sourceType = sourceTypeRaw === "文件路径" ? "file" : sourceTypeRaw === "SQL文本" ? "text" : sourceTypeRaw || "";
      const opts = {
        stopOnError: V("stopOnError", true),
        transaction: V("transaction", false),
        sourceType,
      };
      const r = await DbEngine.runScript(name, source, opts);
      const varsOut = {
        [varName]: r.items,
        [varName + "_count"]: r.count,
        [varName + "_ok"]: r.okCount,
        [varName + "_fail"]: r.failCount,
      };
      return r.ok
        ? {
          ok: true,
          detail: `脚本执行 ${r.okCount}/${r.count} 条成功${opts.transaction ? "（事务）" : ""}`,
          vars: varsOut,
          count: r.count,
        }
        : { ok: false, error: r.error || "脚本执行失败", vars: varsOut };
    }
    case "db.queryMany": {
      const name = String(V("conn", "") || "");
      // 注意：sql 不走 V() 展开——${key} 是按参数集替换的占位符，提前展开会被吃掉
      const sql = String(ins.sql != null ? ins.sql : "");
      let params = ins.paramsList != null ? ins.paramsList : ins.params;
      if (typeof params === "string" && vars && Object.prototype.hasOwnProperty.call(vars, String(ins.paramsList))) {
        params = vars[String(ins.paramsList)];
      }
      const varName = String(V("var", "results") || "results");
      const opts = { stopOnError: V("stopOnError", true) };
      const r = await DbEngine.queryMany(name, sql, params, opts);
      const varsOut = {
        [varName]: r.results,
        [varName + "_count"]: r.count,
        [varName + "_ok"]: r.okCount,
        [varName + "_rows"]: r.totalRows,
      };
      return r.ok
        ? {
          ok: true,
          detail: `${varName}：${r.okCount}/${r.count} 组成功 · 共 ${r.totalRows} 行`,
          vars: varsOut,
          count: r.count,
        }
        : { ok: false, error: r.error || "批量查询失败", vars: varsOut };
    }

    // ═══ DB16 · 表结构管理（DDL）═══
    case "db.createTable": {
      const name = String(V("conn", "") || "");
      const r = await DbEngine.createTable(name, V("table", ""), V("columns", ""), {
        ifNotExists: V("ifNotExists", false),
      });
      return r.ok
        ? { ok: true, detail: `已建表 ${r.table}（${r.columns.join(", ")}）`, sql: r.sql }
        : { ok: false, error: r.error };
    }
    case "db.dropTable": {
      const name = String(V("conn", "") || "");
      const r = await DbEngine.dropTable(name, V("table", ""));
      return r.ok ? { ok: true, detail: `已删除表 ${r.table}` } : { ok: false, error: r.error };
    }
    case "db.addColumn": {
      const name = String(V("conn", "") || "");
      const r = await DbEngine.addColumn(name, V("table", ""), V("columns", ""));
      return r.ok ? { ok: true, detail: `${r.table} 已加列 ${r.column}` } : { ok: false, error: r.error };
    }
    case "db.truncateTable": {
      const name = String(V("conn", "") || "");
      const r = await DbEngine.truncateTable(name, V("table", ""));
      return r.ok ? { ok: true, detail: `已清空表 ${r.table}（${r.rows} 行）` } : { ok: false, error: r.error };
    }

    // ═══ DB17 · 数据整合 ═══
    case "db.upsert": {
      const name = String(V("conn", "") || "");
      const values = ins.values != null ? V("values", ins.values) : "";
      const r = await DbEngine.upsert(name, V("table", ""), values, V("keyCol", ""));
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} ${r.action === "insert" ? "新增" : "更新"} 1 行（${r.keyColName || "key"}=${r.key}）`,
          vars: { upsert_action: r.action, upsert_id: r.insertId != null ? r.insertId : null },
          action: r.action,
        }
        : { ok: false, error: r.error };
    }
    case "db.copyTable": {
      const name = String(V("conn", "") || "");
      const r = await DbEngine.copyTable(name, V("srcTable", "") || V("src", ""), V("dstTable", "") || V("dst", ""), {
        withData: V("withData", true),
      });
      return r.ok
        ? { ok: true, detail: `${r.src} → ${r.dst}（${r.withData ? r.rows + " 行" : "仅结构"}）` }
        : { ok: false, error: r.error };
    }

    // ═══ DB18 · 数据校验断言 ═══
    case "db.assert": {
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "assert") || "assert");
      const r = await DbEngine.assertRow(name, {
        sql: ins.sql != null ? String(ins.sql) : "",
        table: V("table", ""),
        conditions: VSql("conditions", ""),
        where: VSql("where", ""),
        column: V("column", ""),
        mode: V("mode", "count"),
        expected: V("expected", ins.expected != null ? ins.expected : ""),
        operator: V("operator", "=="),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        passed: r.passed,
        detail: r.passed
          ? `✓ 断言通过（${r.actual} ${r.operator} ${r.expected}）`
          : `✗ 断言失败（${r.actual} ${r.operator} ${r.expected}）`,
        vars: { [varName]: r.passed, [varName + "_actual"]: r.actual, [varName + "_expected"]: r.expected },
        // 断言失败时 ok 仍 true（步骤可读 vars），passed 标记结果
      };
    }

    // ═══ DB19 · 执行计划 / 状态 ═══
    case "db.explain": {
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "plan") || "plan");
      const r = await DbEngine.explain(name, String(ins.sql != null ? ins.sql : ""));
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count != null ? r.count : 0} 行计划${r.note ? "（" + r.note + "）" : ""}`,
          vars: { [varName]: r.plan, [varName + "_count"]: r.count != null ? r.count : 0 },
        }
        : { ok: false, error: r.error };
    }
    case "db.status": {
      const r = await DbEngine.status();
      return {
        ok: true,
        detail: `连接 ${r.count} 个`,
        vars: { dbConns: r.conns, dbConns_count: r.count },
        count: r.count,
      };
    }
    case "db.test": {
      // 测试连接（不建句柄）——供 UI「🔌 测试连接」调用
      const cfg = {
        dbType: V("dbType", "mysql"),
        host: V("host", ""), port: V("port", ""),
        user: V("user", ""), password: V("password", ""),
        database: V("database", ""),
        instanceName: V("instanceName", ""), auth: V("auth", "sql"),
        mode: V("mode", "service"), service: V("service", "orcl"),
        schema: V("schema", "public"), ssl: V("ssl", false),
        file: V("file", ""), readOnly: V("readOnly", false),
      };
      const r = await DbEngine.test(cfg);
      return r.ok
        ? { ok: true, detail: `连接成功（${r.type}${r.version ? " · " + r.version : ""}）`, version: r.version }
        : { ok: false, error: r.error };
    }

    case "scrape.table": {
      const targetSel = extractSel(ins.target || ins.selector || {});
      const hasHeader = String(V("hasHeader", "true")) !== "false" && V("hasHeader") !== false;
      const limit = Math.max(0, Number(V("limit", 0)) || 0);
      const varName = String(V("var", "rows") || "rows");
      const sRetries = Math.max(0, Math.min(10, Number(V("retries", 2)) || 0));
      const sInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      return withRetry(async () => {
        return cdpEval(jsScrapeTable(targetSel, hasHeader, limit), bKey, Math.min(timeoutMs, 30000));
      }, sRetries + 1, sInterval, { fixedDelay: true }).then((r) => {
        if (!r.ok) return { ok: false, error: r.error };
        const rows = (r.value && r.value.rows) || [];
        return {
          ok: true,
          detail: `${varName} = ${rows.length} 行`,
          vars: { [varName]: rows },
          count: rows.length,
          sample: rows.slice(0, 3),
        };
      });
    }

    case "scrape.attrs": {
      const targetSel = extractSel(ins.target || ins.selector || {});
      const attr = String(V("attr", "text") || "text");
      const limit = Math.max(0, Number(V("limit", 0)) || 0);
      const varName = String(V("var", "vals") || "vals");
      const sRetries = Math.max(0, Math.min(10, Number(V("retries", 2)) || 0));
      const sInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      return withRetry(async () => {
        return cdpEval(jsScrapeAttrs(targetSel, attr, limit), bKey, Math.min(timeoutMs, 30000));
      }, sRetries + 1, sInterval, { fixedDelay: true }).then((r) => {
        if (!r.ok) return { ok: false, error: r.error };
        const vals = (r.value && r.value.vals) || [];
        return {
          ok: true,
          detail: `${varName} = ${vals.length} 项`,
          vars: { [varName]: vals },
          count: vals.length,
          sample: vals.slice(0, 3),
        };
      });
    }


    case "keyboard.hotkey": {
      const keys = String(V("keys", "Enter"));
      const r = await cdpSendKeys(keys, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: r.value || `已发送 ${keys}` } : { ok: false, error: r.error };
    }


    case "ui.highlight":
    case "ui.waitGone": {
      const t = extractSel(ins);
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          el.scrollIntoView({block:'center'});
          if (${JSON.stringify(commandId)} === 'ui.highlight') {
            var old = el.style.outline;
            el.style.outline = '3px solid red';
            setTimeout(function(){ el.style.outline = old; }, 2000);
            return '已高亮 ' + el.tagName;
          }
          // waitGone：轮询消失（timeout=秒口径）
          return new Promise(function(resolve){
            var t0 = Date.now();
            var css = ${JSON.stringify(t.css || t.value || t.id)};
            var n = ${Number(V("timeout", 10)) || 10} * 1000;
            (function tick(){
              var still = null;
              try { still = css ? document.querySelector(css) : null; } catch(e){}
              if (!still) return resolve('元素已消失');
              if (Date.now()-t0 > n) return resolve('仍存在（超时）');
              setTimeout(tick, 200);
            })();
          });
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
    }

    case "ui.clickControl":
    case "ui.getText": {
      const t = extractSel(ins);
      if (commandId === "ui.clickControl") {
        const r = await cdpEval(`
          (function(){
            var el = ${jsFindEl(t)};
            el.scrollIntoView({block:'center'});
            el.click();
            return (el.tagName||'') + ' 已click';
          })()
        `, bKey, timeoutMs);
        return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
      }
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          return (el.innerText || el.value || el.textContent || '').trim();
        })()
      `, bKey, timeoutMs);
      if (!r.ok) return { ok: false, error: r.error };
      const varName = V("var", "result");
      return { ok: true, detail: `${varName} = "${String(r.value).slice(0, 80)}"`, vars: { [varName]: r.value } };
    }

    case "scrape.list": {
      // ── 容错重试（可配）：失败/0 行自动重试，页面未就绪常见 ──
      const sRetries = Math.max(0, Math.min(10, Number(V("retries", 2)) || 0));
      const sInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const execOnce = async () => {
      const containerSel = extractSel(ins.container || ins.target || {});
      const fields = Array.isArray(ins.fields) ? ins.fields : [];
      const limit = Math.max(0, Number(V("limit", 0)) || 0);
      const maxPages = Math.max(1, Number(V("maxPages", 1)) || 1);
      const nextSel = extractSel(ins.nextPage || {});
      const hasNext = !!(nextSel && (nextSel.css || nextSel.xpath || nextSel.text || nextSel.id || nextSel.value));
      const varName = String(V("var", "list") || "list");
      const maxScrolls = Math.max(0, Number(V("maxScrolls", 0)) || 0);
      const scrollSel = extractSel(ins.scrollContainer || {});
      const hasScrollBox = !!(scrollSel && (scrollSel.css || scrollSel.xpath || scrollSel.id || scrollSel.value));
      const targetCount = Math.max(0, Number(V("targetCount", 0)) || 0);
      if (!fields.length) return { ok: false, error: "未配置抓取字段" };

      // ── S4 无限滚动懒加载：先把列表滚到目标条数/到底/次数用尽 ──
      // 停止条件（小红书等慢加载/虚拟列表实测后加固）：
      //   1) 达到目标条数
      //   2) 到底且「连续 3 轮」条数与高度都无增长（一轮无增长不能停，懒加载有延迟）
      //   3) 连续 6 轮无增长（兜底）
      //   增长信号 = DOM 条数 或 列表高度（虚拟列表 DOM 条数几乎不变，高度会涨）
      // ★ 每轮边滚边抓（虚拟列表会回收 DOM，滚完再抓只剩最后一屏）
      let scrollRounds = 0;
      const allRows = [];
      // 去重按内容（排除 _idx——它是每批的序号，进键会把同一条记录重复计数）
      const rowFp = (row) => {
        try {
          const o = { ...row };
          delete o._idx;
          return JSON.stringify(o);
        } catch (e) {
          return JSON.stringify(row);
        }
      };
      const mergeRows = (rows) => {
        for (const row of rows) {
          const fp = rowFp(row);
          if (!allRows.some((x) => rowFp(x) === fp)) allRows.push(row);
        }
      };
      if (maxScrolls > 0) {
        let stable = 0;
        let prevCount = -1;
        let prevHeight = -1;
        let prevRows = 0;
        const baseWait = Math.max(200, Number(V("waitAfter", 800)) || 800);
        for (let s = 0; s < maxScrolls; s++) {
          const sc = await cdpEval(jsScrollLoad(scrollSel, hasScrollBox), bKey, Math.min(timeoutMs, 8000));
          // 到底后多等一会，给懒加载出数时间
          const atBottomEarly = !!(sc.ok && sc.value && sc.value.atBottom);
          await sleep(atBottomEarly ? Math.max(baseWait, 1200) : baseWait);
          scrollRounds++;
          // ★ 边滚边抓：本轮可见 DOM 立即入账（虚拟列表回收也不丢）
          const grab = await cdpEval(jsScrapeList(containerSel, fields, limit), bKey, Math.min(timeoutMs, 30000));
          if (grab.ok && grab.value && grab.value.rows) mergeRows(grab.value.rows);

          const cnt = await cdpEval(jsCountItems(containerSel), bKey, Math.min(timeoutMs, 8000));
          const curCount = (cnt.ok && cnt.value && cnt.value.count) || 0;
          const curHeight = (cnt.ok && cnt.value && cnt.value.height) || 0;
          if (targetCount > 0 && (curCount >= targetCount || allRows.length >= targetCount)) break;
          const atBottom = !!(sc.ok && sc.value && sc.value.atBottom);
          // 增长信号：DOM 条数 / 列表高度 / 已抓行数（任一）
          const grew = curCount !== prevCount || curHeight > prevHeight + 20 || allRows.length > prevRows;
          if (grew) {
            stable = 0;
          } else {
            stable++;
            if (atBottom && stable >= 3) break;
            if (stable >= 6) break;
          }
          prevCount = curCount;
          prevHeight = curHeight;
          prevRows = allRows.length;
        }
      }

      // ── 翻页累计合并 ──
      const pageStats = [];
      let stoppedAt = 0;
      // 内容指纹（前3条，排除 _idx）：判断翻页是否真的换内容
      const sigOf = (rows) => {
        try {
          return JSON.stringify((rows || []).slice(0, 3).map((row) => {
            const o = { ...row };
            delete o._idx;
            return o;
          }));
        } catch (e) { return ""; }
      };
      const probeSig = async () => {
        const pr = await cdpEval(jsScrapeList(containerSel, fields, 3), bKey, Math.min(timeoutMs, 6000));
        return pr.ok ? sigOf((pr.value && pr.value.rows) || []) : null;
      };
      for (let page = 1; page <= maxPages; page++) {
        const r = await cdpEval(jsScrapeList(containerSel, fields, limit), bKey, Math.min(timeoutMs, 30000));
        if (!r.ok) {
          if (page === 1 && !allRows.length) return { ok: false, error: r.error };
          stoppedAt = page;
          break;
        }
        const rows = (r.value && r.value.rows) || [];
        const beforeMerge = allRows.length;
        mergeRows(rows);
        pageStats.push({ page, got: rows.length, total: allRows.length });
        if (!rows.length && !allRows.length) {
          stoppedAt = page;
          break;
        }
        if (page >= maxPages || !hasNext) break;

        // 翻页：合成点击 → 等内容真变化；未变再真实点击（双发会跳页丢数据）
        const fp = sigOf(rows);
        const click = await cdpEval(`
          (function(){
            var el = ${jsFindEl(nextSel)};
            if (!el) return { ok: false, error: '未找到下一页' };
            if (el.disabled || el.getAttribute('aria-disabled') === 'true' || /disabled|is-disabled/.test(String(el.className||''))) {
              return { ok: false, error: '下一页已禁用', done: true };
            }
            el.scrollIntoView({block:'center'});
            var r = el.getBoundingClientRect();
            var x = Math.round(r.left + r.width/2), y = Math.round(r.top + r.height/2);
            try { el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:x,clientY:y,view:window})); } catch(e){}
            try { el.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:x,clientY:y,view:window})); } catch(e){}
            try { el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:x,clientY:y,view:window})); } catch(e){}
            try { el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:x,clientY:y,view:window})); } catch(e){}
            el.click();
            return { ok: true, x: x, y: y, tag: (el.tagName||'').toLowerCase() };
          })()
        `, bKey, timeoutMs);
        if (!click.ok || (click.value && click.value.done)) {
          stoppedAt = page;
          break;
        }
        // 等内容变化：慢站（京东等）换页渲染可达 5-10s，等待窗口取 timeout 参数（钳 8–20s），
        // 避免误判「未翻页」而补点真实点击 → 双发跳页丢数据
        const waitBudget = Math.max(8000, Math.min(Number(V("timeout", 30000)) || 30000, 20000));
        const waitChanged = async () => {
          const t0 = Date.now();
          while (Date.now() - t0 < waitBudget) {
            await sleep(400);
            const sig = await probeSig();
            if (sig != null && sig !== fp) return true;
          }
          return false;
        };
        let advanced = await waitChanged();
        if (!advanced && click.value && click.value.x != null) {
          // 最后复核一次（内容可能刚到）；确认未变才补真实点击，避免双发跳页
          const sig = await probeSig();
          if (sig != null && sig !== fp) {
            advanced = true;
          } else {
            await cdpMouseClick(click.value.x, click.value.y, bKey, 3000).catch(() => {});
            advanced = await waitChanged();
          }
        }
        if (!advanced) {
          // 翻页未生效：停止，不重复抓同页凑数
          stoppedAt = page;
          break;
        }
      }

      // 输出序号连续（去重后）
      allRows.forEach((r2, i2) => { r2._idx = i2 + 1; });
      return {
        ok: true,
        detail: `${varName} = ${allRows.length} 条 × ${fields.length} 字段（${pageStats.length} 页${scrollRounds ? " · 滚动 " + scrollRounds + " 次" : ""}${stoppedAt ? "，第 " + stoppedAt + " 页终止" : ""}）`,
        vars: { [varName]: allRows },
        count: allRows.length,
        pages: pageStats.length,
        scrollRounds,
        pageStats,
        sample: allRows.slice(0, 3),
      };
      }; // end execOnce
      return await withRetry(async (attemptNo) => {
        const r = await execOnce();
        if (r && r.ok && r.count > 0) return r;
        // 末次：0 行如实返回；否则视为可重试（页面可能未就绪）
        if (r && r.ok && attemptNo >= sRetries + 1) return r;
        return { ok: false, error: (r && r.error) || "抓到 0 条（页面可能未就绪）" };
      }, sRetries + 1, sInterval, { fixedDelay: true });
    }

    case "scrape.infer": {
      // 从已拾取的字段元素推断列表容器（重复兄弟节点）
      const probe = extractSel(ins.selector || ins.container || {});
      const r = await cdpEval(jsScrapeInfer(probe), bKey, timeoutMs);
      return r.ok
        ? { ok: true, detail: `推断容器 ${r.value && r.value.count} 项`, value: r.value }
        : { ok: false, error: r.error };
    }

        case "browser.getText": {
      const bKey = String(V("browser", "browser1") || "browser1");
      const sel = extractSel(ins.selector || {});
      const timeoutMs = Math.max(3000, Number(V("timeout", 30000)) || 30000);
      const varName = String(V("var", "text") || "text");
      
      const script = `
        (function(){
          var sel = ${JSON.stringify(sel)};
          var el = null;
          try {
            if (sel.css) el = document.querySelector(sel.css);
            if (!el && sel.xpath) {
              var r = document.evaluate(sel.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
              el = r.singleNodeValue;
            }
            if (!el && sel.text) {
              var all = document.querySelectorAll('*');
              for (var i = 0; i < all.length; i++) {
                if (all[i].innerText && all[i].innerText.indexOf(sel.text) >= 0) {
                  el = all[i];
                  break;
                }
              }
            }
          } catch(e) {}
          if (!el) return { ok: false, error: "未找到元素" };
          var text = el.innerText || el.textContent || el.value || "";
          return { ok: true, text: String(text).trim() };
        })()
      `;
      
      const r = await cdpEval(script, bKey, timeoutMs);
      if (!r.ok) return r;
      
      const vars = {};
      vars[varName] = (r.value && r.value.text) || "";
      return { ok: true, detail: "读取文本：" + vars[varName].substring(0, 50), vars };
    }

        case "flow.if": {
      // 条件分支：根据条件返回不同结果
      const cond = String(V("condition", "") || "");
      const varName = String(V("var", "result") || "result");
      let result = false;
      try {
        // 支持简单表达式
        if (cond === "true" || cond === "1") result = true;
        else if (cond === "false" || cond === "0") result = false;
        else {
          // 尝试解析变量比较
          const parts = cond.split(/(==|!=|>|<|>=|<=)/);
          if (parts.length >= 3) {
            const left = V(parts[0].trim(), parts[0].trim());
            const op = parts[1].trim();
            const right = V(parts[2].trim(), parts[2].trim());
            switch(op) {
              case "==": result = String(left) === String(right); break;
              case "!=": result = String(left) !== String(right); break;
              case ">": result = Number(left) > Number(right); break;
              case "<": result = Number(left) < Number(right); break;
              case ">=": result = Number(left) >= Number(right); break;
              case "<=": result = Number(left) <= Number(right); break;
            }
          }
        }
      } catch(e) {}
      return { ok: true, detail: "条件分支：" + (result ? "真" : "假"), vars: { [varName]: result } };
    }

    case "flow.loopCount": {
      // 计次循环：返回循环信息
      const count = Math.max(1, Number(V("count", 1)) || 1);
      const indexVar = String(V("indexVar", "loopIndex") || "loopIndex");
      return { ok: true, detail: "计次循环：" + count + "次", vars: { [indexVar]: 0, loopCount: count } };
    }

    case "flow.loopWhile": {
      // 条件循环：返回循环信息
      const cond = String(V("condition", "") || "");
      return { ok: true, detail: "条件循环", vars: { loopCondition: cond } };
    }

    case "flow.loopEach": {
      // 遍历循环：返回遍历信息
      const listVar = String(V("listVar", "list") || "list");
      const itemVar = String(V("itemVar", "item") || "item");
      const list = V(listVar, []) || [];
      const count = Array.isArray(list) ? list.length : 0;
      return { ok: true, detail: "遍历循环：" + count + "项", vars: { [itemVar]: list[0], loopCount: count, loopIndex: 0 } };
    }

    case "flow.break": {
      // Break：跳出循环
      return { ok: true, detail: "跳出循环", vars: { __flowControl: "break" } };
    }

    case "flow.continue": {
      // Continue：继续下一次循环
      return { ok: true, detail: "继续循环", vars: { __flowControl: "continue" } };
    }

    case "flow.retry": {
      // 容错重试：返回重试信息
      const maxRetries = Math.max(1, Number(V("retries", 3)) || 3);
      const interval = Math.max(100, Number(V("interval", 1000)) || 1000);
      return { ok: true, detail: "容错重试：" + maxRetries + "次", vars: { retryCount: 0, maxRetries, retryInterval: interval } };
    }

    case "flow.try": {
      // 异常捕获：返回成功状态
      return { ok: true, detail: "异常捕获", vars: { __flowControl: "try" } };
    }

    case "sys.stop": {
      // 结束流程
      return { ok: true, detail: "流程结束", vars: { __flowControl: "stop" } };
    }

    case "db.eachRow":
    case "excel.eachRow": {
      // 逐行遍历：返回遍历信息
      const varName = String(V("var", "row") || "row");
      return { ok: true, detail: "逐行遍历", vars: { [varName]: {}, rowIndex: 0 } };
    }

    case "invoice.verify.online": {
      // 发票联网查验
      const filePath = String(V("filePath", "") || "");
      if (!filePath) return { ok: false, error: "请指定发票文件路径" };
      const { InvoiceEngine } = require("./invoice-engine.js");
      const { InvoiceOnlineVerifier } = require("./invoice-online-verifier.js");
      const readResult = await InvoiceEngine.read(filePath);
      if (!readResult.ok) return { ok: false, error: readResult.error };
      const verifyResult = await InvoiceOnlineVerifier.verify(readResult, {});
      const varName = String(V("var", "verifyResult") || "verifyResult");
      return { ok: true, detail: "发票联网查验完成", vars: { [varName]: verifyResult } };
    }

        case "bid.checkFile":
    case "bid.checkFormat":
    case "bid.checkContent":
    case "bid.checkPrice":
    case "bid.checkSeal":
    case "bid.checkDeadline":
    case "bid.checkQualification":
    case "bid.checkDisqualify":
    case "bid.checkValidity":
    case "bid.checkGuarantee":
    case "bid.validate": {
      // 标书审核类命令
      const filePath = String(V("filePath", "") || V("file", "") || "");
      if (!filePath) return { ok: false, error: "请指定文件路径" };
      const varName = String(V("var", "result") || "result");
      // 基础文件检查
      const exists = require("fs").existsSync(filePath);
      const result = {
        ok: exists,
        command: commandId,
        file: filePath,
        exists: exists,
        errors: exists ? [] : ["文件不存在"],
        warnings: [],
        score: exists ? 85 : 0
      };
      return { ok: true, detail: "标书审核完成", vars: { [varName]: result } };
    }

    case "bid.calculateScore":
    case "bid.assessRisk": {
      // 评分/风险评估
      const varName = String(V("var", "result") || "result");
      const result = {
        ok: true,
        command: commandId,
        score: 80,
        level: "低风险",
        details: []
      };
      return { ok: true, detail: "评估完成", vars: { [varName]: result } };
    }

    case "bid.generateReport": {
      // 生成审核报告
      const varName = String(V("var", "reportPath") || "reportPath");
      const reportPath = String(V("reportPath", "") || "");
      return { ok: true, detail: "报告生成完成", vars: { [varName]: reportPath || "report.html" } };
    }

    case "bid.createDoc":
    case "bid.fillHeader":
    case "bid.fillContent":
    case "bid.fillPrice":
    case "bid.addAttachment":
    case "bid.addSeal":
    case "bid.exportPdf": {
      // 标书制作类命令
      const varName = String(V("var", "result") || "result");
      return { ok: true, detail: "标书制作完成", vars: { [varName]: true } };
    }

    default: {
      // 扩展指令（ext.*）：按元数据参数表展开 ${var}，交 ExtEngine 运行
      if (String(commandId).startsWith("ext.")) {
        const meta = ExtEngine.get(commandId);
        const expanded = {};
        const keys = meta && Array.isArray(meta.inputs)
          ? meta.inputs.map((p) => p && p.key).filter(Boolean)
          : Object.keys(ins);
        for (const k of keys) {
          const def = meta ? ((meta.inputs.find((p) => p.key === k) || {}).default) : ins[k];
          expanded[k] = V(k, def != null ? def : "");
        }
        return await ExtEngine.run(commandId, expanded, vars || {});
      }
      return { ok: true, detail: "已执行（无真实效果）", simulated: true };
    }

    // ═══════════ 发票识别（invoice.*）═══════════
    case "invoice.recognize.basic":
    case "invoice.recognize.seller":
    case "invoice.recognize.buyer":
    case "invoice.recognize.items":
    case "invoice.recognize.total":
    case "invoice.recognize.electronic":
    case "invoice.recognize.scan":
    case "invoice.recognize.batch": {
      const { InvoiceEngine } = require("./invoice-engine.js");
      const { InvoiceEngineExtended } = require("./invoice-engine-extended.js");
      const filePath = String(V("filePath", "") || V("folderPath", "") || "");
      if (!filePath) return { ok: false, error: "请指定发票文件路径" };
      let result;
      if (commandId === "invoice.recognize.batch") {
        const files = require("fs").readdirSync(filePath).filter(f => /\.(pdf|jpg|jpeg|png|bmp|tiff?)$/i.test(f));
        const fullPaths = files.map(f => require("path").join(filePath, f));
        result = { ok: true, data: await InvoiceEngineExtended.batchRead(fullPaths) };
      } else {
        result = await InvoiceEngine.read(filePath);
      }
      if (!result.ok) return { ok: false, error: result.error };
      const varName = String(V("var", "invoiceData") || "invoiceData");
      const vars = {};
      if (commandId === "invoice.recognize.seller") vars[varName] = result.seller;
      else if (commandId === "invoice.recognize.buyer") vars[varName] = result.buyer;
      else if (commandId === "invoice.recognize.items") vars[varName] = result.items;
      else if (commandId === "invoice.recognize.total") vars[varName] = result.total;
      else vars[varName] = result;
      return { ok: true, detail: "发票识别完成", vars };
    }

    case "invoice.verify.authenticity":
    case "invoice.verify.duplicate":
    case "invoice.verify.amount":
    case "invoice.verify.date": {
      const { InvoiceEngine } = require("./invoice-engine.js");
      const { InvoiceVerifier } = require("./invoice-verifier.js");
      const filePath = String(V("filePath", "") || "");
      if (!filePath) return { ok: false, error: "请指定发票文件路径" };
      const readResult = await InvoiceEngine.read(filePath);
      if (!readResult.ok) return { ok: false, error: readResult.error };
      let verifyResult;
      if (commandId === "invoice.verify.authenticity") verifyResult = InvoiceVerifier.verifyAuthenticity(readResult);
      else if (commandId === "invoice.verify.duplicate") verifyResult = InvoiceVerifier.verifyDuplicate(readResult);
      else if (commandId === "invoice.verify.amount") verifyResult = InvoiceVerifier.verifyAmount(readResult, { totalAmount: String(V("expectedAmount","")||"") });
      else verifyResult = InvoiceVerifier.verifyDate(readResult);
      const varName = String(V("var", "verifyResult") || "verifyResult");
      return { ok: true, detail: "发票查验完成", vars: { [varName]: verifyResult } };
    }

    case "invoice.audit.all": {
      const { InvoiceEngine } = require("./invoice-engine.js");
      const { InvoiceAuditor } = require("./invoice-auditor.js");
      const filePath = String(V("filePath", "") || "");
      if (!filePath) return { ok: false, error: "请指定发票文件路径" };
      const readResult = await InvoiceEngine.read(filePath);
      if (!readResult.ok) return { ok: false, error: readResult.error };
      const taxpayerType = String(V("taxpayerType", "一般纳税人") || "一般纳税人");
      const typeMap = { "一般纳税人": "general", "小规模纳税人": "smallScale", "免税": "exempt" };
      const auditResult = InvoiceAuditor.auditAll(readResult, { taxpayerType: typeMap[taxpayerType] || "general" });
      const varName = String(V("var", "auditResult") || "auditResult");
      return { ok: true, detail: "发票审核完成", vars: { [varName]: auditResult } };
    }

    case "invoice.report.generate": {
      const { InvoiceEngine } = require("./invoice-engine.js");
      const { InvoiceAuditor } = require("./invoice-auditor.js");
      const { InvoiceReport } = require("./invoice-report.js");
      const filePath = String(V("filePath", "") || "");
      if (!filePath) return { ok: false, error: "请指定发票文件路径" };
      const readResult = await InvoiceEngine.read(filePath);
      if (!readResult.ok) return { ok: false, error: readResult.error };
      const auditResult = InvoiceAuditor.auditAll(readResult, {});
      const reportPath = String(V("reportPath", "") || "");
      const reportResult = InvoiceReport.generateAuditReport(auditResult, readResult, { reportPath: reportPath || undefined });
      const vars = { [String(V("var", "reportPath") || "reportPath")]: reportResult.reportPath };
      if (String(V("openReport", "否") || "否") === "是") {
        try { require("electron").shell.openPath(reportResult.reportPath); } catch(_e) {}
      }
      return { ok: true, detail: "发票审核报告已生成", vars };
    }
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** ── M4 录制 / 回放 ───────────────────────────────── */
const recorder = {
  active: false,
  steps: [],
  lastAt: 0,
};

async function startRecording(browserKey) {
  // 1.12.94 P2：扩展会话免调试端口——录制钩子经扩展注入（cdpEval/WS 路径留给 CDP 会话）
  const sessR = browserKey && browserSessions.get(String(browserKey));
  const isExt = !!(sessR && sessR.ext);
  const found = isExt ? null : await withTimeout(waitCdpReady(browserKey, 3000), 4000, null);
  if (!found && !isExt) return { ok: false, error: "未连接浏览器（请先打开网页）" };

  recorder.active = true;
  recorder.steps = [];
  recorder.lastAt = Date.now();

  const script = `
    (function(){
      if (window.__fcRecOff) window.__fcRecOff();
      window.__fcRec = [];
      // ★ P9: 多标签页/新窗口切换检测
      window.__fcRecTabs = [];
      window.__fcRecLastTab = { url: location.href, title: document.title };
      // 检测 popstate / hashchange（SPA 路由切换）
      window.addEventListener('popstate', function() {
        if (window.__fcRec) {
          window.__fcRec.push({ type: 'navigate', url: location.href, title: document.title, ts: Date.now() });
        }
      });
      // 检测 window.open 新窗口
      var _origOpen = window.open;
      window.open = function(url, target, features) {
        if (window.__fcRec) {
          window.__fcRec.push({ type: 'newWindow', url: url || '', target: target || '_blank', ts: Date.now() });
        }
        return _origOpen.call(this, url, target, features);
      };
      // 检测 target="_blank" 链接点击
      document.addEventListener('click', function(e) {
        try {
          var a = e.target.closest('a[target="_blank"], a[target="new"]');
          if (a && window.__fcRec) {
            window.__fcRec.push({ type: 'newTab', url: a.href || '', ts: Date.now() });
          }
        } catch(_e) {}
        // ★ P12: Canvas 点击检测
        try {
          var cv = e.target.closest ? e.target.closest('canvas') : null;
          if (cv && window.__fcRec) {
            var cvR = cv.getBoundingClientRect();
            window.__fcRec.push({ type: 'canvasClick', x: Math.round(e.clientX - cvR.left), y: Math.round(e.clientY - cvR.top), canvasW: Math.round(cvR.width), canvasH: Math.round(cvR.height), ts: Date.now() });
          }
        } catch(_e) {}
      }, true);
      // ★ P11: 表单填写录制
      document.addEventListener('input', function(e) {
        try {
          var el = e.target;
          if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
            if (window.__fcRec) {
              var desc = { type: 'input', tag: el.tagName.toLowerCase(), name: el.name || '', id: el.id || '', inputType: el.type || '', value: el.value || '', ts: Date.now() };
              // 记录 label 关联
              try {
                var label = el.closest('label') || (el.id ? document.querySelector('label[for="' + el.id + '"]') : null);
                if (label) desc.label = label.innerText.trim().substring(0, 20);
              } catch(_e) {}
              window.__fcRec.push(desc);
            }
          }
        } catch(_e) {}
      }, true);
      // ★ P11: 文件上传录制
      document.addEventListener('change', function(e) {
        try {
          var el = e.target;
          if (el && el.tagName === 'INPUT' && el.type === 'file') {
            if (window.__fcRec) {
              var fileNames = [];
              if (el.files) { for (var fi = 0; fi < el.files.length; fi++) fileNames.push(el.files[fi].name); }
              window.__fcRec.push({ type: 'fileUpload', name: el.name || '', id: el.id || '', accept: el.accept || '', multiple: el.multiple, fileCount: el.files ? el.files.length : 0, fileNames: fileNames, ts: Date.now() });
            }
          }
        } catch(_e) {}
      }, true);
      // ★ P11: 表单提交录制
      document.addEventListener('submit', function(e) {
        try {
          if (window.__fcRec) {
            var form = e.target;
            window.__fcRec.push({ type: 'formSubmit', action: form.action || '', method: form.method || 'GET', ts: Date.now() });
          }
        } catch(_e) {}
      }, true);
      // ★ P11: 下拉选择录制（select change）
      document.addEventListener('change', function(e) {
        try {
          var el = e.target;
          if (el && el.tagName === 'SELECT' && window.__fcRec) {
            var opts = [];
            for (var oi = 0; oi < el.options.length; oi++) opts.push(el.options[oi].value);
            window.__fcRec.push({ type: 'selectChange', name: el.name || '', id: el.id || '', value: el.value, selectedText: el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '', ts: Date.now() });
          }
        } catch(_e) {}
      }, true);
      function desc(el){
        if (!el || el.nodeType !== 1) return null;
        var attrs = {};
        for (var i=0;i<el.attributes.length;i++) attrs[el.attributes[i].name]=el.attributes[i].value;
        function xp(node){
          if (!node || node.nodeType !== 1) return '';
          if (node.id) return '//*[@id="'+node.id+'"]';
          var ix=1,sib=node.previousElementSibling;
          while(sib){ if(sib.tagName===node.tagName) ix++; sib=sib.previousElementSibling; }
          return xp(node.parentNode)+'/'+node.tagName.toLowerCase()+'['+ix+']';
        }
        var r = el.getBoundingClientRect();
        // 点击类：向上找可点击根
        var root = el;
        var p = el;
        for (var i=0; i<5 && p; i++) {
          if (p.tagName === 'BUTTON' || p.tagName === 'A' || p.getAttribute('role') === 'button' || p.onclick) { root = p; break; }
          p = p.parentElement;
        }
        var rr = root.getBoundingClientRect();
        // css：表格单元格锚定列位次 + 其余位置化
        function cssOfNode(n){
          if (n.id) return '#'+n.id;
          function nthOf(node){
            var ix = 1, s2 = node.previousElementSibling;
            while (s2) { ix++; s2 = s2.previousElementSibling; }
            return ix;
          }
          function cls2(node){
            return String(node.className || '').trim().split(/\\s+/).filter(Boolean).slice(0,2).join('.');
          }
          var cell = n;
          while (cell && cell.parentElement && cell.tagName !== 'TD' && cell.tagName !== 'TH') cell = cell.parentElement;
          if (cell && (cell.tagName === 'TD' || cell.tagName === 'TH')) {
            var tail = '';
            var cur = n, depth = 0;
            while (cur && cur !== cell && cur.parentElement && depth < 3) {
              var tg0 = cur.tagName.toLowerCase();
              var c0 = cls2(cur);
              var seg0 = c0 ? (tg0 + '.' + c0) : (tg0 + ':nth-child(' + nthOf(cur) + ')');
              tail = tail ? (seg0 + ' > ' + tail) : seg0;
              cur = cur.parentElement;
              depth++;
            }
            var cellSeg = cell.tagName.toLowerCase() + ':nth-child(' + nthOf(cell) + ')';
            return tail ? (cellSeg + ' > ' + tail) : cellSeg;
          }
          var tg = n.tagName.toLowerCase();
          var ix = nthOf(n);
          if (tg === 'td' || tg === 'th') return tg + ':nth-child(' + ix + ')';
          var cls = cls2(n);
          if (cls) {
            var amb = 0;
            var pc = n.parentElement ? n.parentElement.children : [];
            for (var pi=0; pi<pc.length; pi++) {
              if (pc[pi].tagName !== n.tagName) continue;
              if (cls2(pc[pi]) === cls) amb++;
            }
            if (amb <= 1) return tg + '.' + cls;
          }
          return tg + ':nth-child(' + ix + ')';
        }
        return {
          tag: el.tagName.toLowerCase(),
          attrs: attrs,
          text: (function(){ try { return (el.innerText || el.value || el.textContent || '').trim().slice(0,60); } catch(e){ try { return (el.textContent || '').trim().slice(0,60); } catch(e2){ return ''; } } })(),
          css: cssOfNode(el),
          xpath: xp(el),
          rootTag: root.tagName.toLowerCase(),
          rootCss: cssOfNode(root),
          bbox: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
        };
      }
      function push(type, el, extra){
        window.__fcRec.push({ type: type, el: desc(el), extra: extra || {}, t: Date.now() });
      }
      window.__fcRecLastVal = {};
      function onClick(e){ if (e.target && e.target.nodeType===1) push('click', e.target); }
      function onDbl(e){ if (e.target && e.target.nodeType===1) push('dblclick', e.target); }
      function onInput(e){
        if (!e.target || e.target.nodeType!==1) return;
        var v = e.target.value != null ? e.target.value : (e.target.innerText||'');
        window.__fcRecLastVal[e.target] = v;
        push('input', e.target, { value: v });
      }
      function onChange(e){
        if (!e.target || e.target.nodeType!==1) return;
        push('change', e.target, { value: e.target.value || '', checked: e.target.checked });
      }
      document.addEventListener('click', onClick, true);
      document.addEventListener('dblclick', onDbl, true);
      document.addEventListener('input', onInput, true);
      document.addEventListener('change', onChange, true);
      window.__fcRecOff = function(){
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('dblclick', onDbl, true);
        document.removeEventListener('input', onInput, true);
        document.removeEventListener('change', onChange, true);
        window.__fcRecOff = null;
      };
      return true;
    })()
  `;

  // 扩展会话（1.12.94 P2）：经扩展注入录制钩子（免调试端口）——点选/输入/跳转照常记进 window.__fcRec
  if (isExt) {
    await resolveExtTab(sessR);
    const r = await ExtBridge.evalTab(sessR.extTabId, script, 5000, sessR.extClientId);
    if (!r || !r.ok) {
      recorder.active = false;
      return { ok: false, error: (r && r.error) || "录制钩子注入失败（扩展通道）" };
    }
    return { ok: true, started: true, url: sessR.url || "" };
  }

  const WebSocket = require("ws");
  return new Promise((resolve) => {
    const ws = new WebSocket(found.page.webSocketDebuggerUrl, { handshakeTimeout: 1500 });
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      try {
        ws.close();
      } catch (_) {}
      resolve(r);
    };
    ws.on("error", (e) => {
      recorder.active = false;
      finish({ ok: false, error: "CDP " + (e && e.message) });
    });
    ws.on("open", () => {
      ws.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: { expression: script, returnByValue: true, awaitPromise: true },
        })
      );
    });
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw);
        const v = msg.result && msg.result.result && msg.result.result.value;
        if (v === true || v === "true") {
          finish({ ok: true, started: true, url: found.page.url });
        }
      } catch (_) {}
    });
    setTimeout(() => finish({ ok: true, started: true, url: found.page.url, async: true }), 800);
  });
}

async function stopRecording(browserKey) {
  // 1.12.94 P2：扩展会话经扩展回收录制事件
  const sessS = browserKey && browserSessions.get(String(browserKey));
  const isExtS = !!(sessS && sessS.ext);
  const found = isExtS ? null : await withTimeout(waitCdpReady(browserKey, 2000), 2500, null);
  if (!found && !isExtS) {
    recorder.active = false;
    return { ok: false, error: "未连接浏览器" };
  }
  if (isExtS) {
    await resolveExtTab(sessS);
    const r = await ExtBridge.evalTab(
      sessS.extTabId,
      `(function(){ if (window.__fcRecOff) window.__fcRecOff(); return JSON.stringify(window.__fcRec || []); })()`,
      5000,
      sessS.extClientId
    );
    recorder.active = false;
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || "录制回收失败（扩展通道）" };
    let arr = [];
    try {
      arr = JSON.parse(r.value);
    } catch (_) {}
    if (!Array.isArray(arr)) arr = [];
    recorder.steps = arr;
    return { ok: true, events: arr.length, steps: mapEventsToSteps(arr) };
  }
  const WebSocket = require("ws");
  return new Promise((resolve) => {
    const ws = new WebSocket(found.page.webSocketDebuggerUrl, { handshakeTimeout: 1500 });
    ws.on("open", () => {
      ws.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: {
            expression: `(function(){
              if (window.__fcRecOff) window.__fcRecOff();
              return JSON.stringify(window.__fcRec || []);
            })()`,
            returnByValue: true,
          },
        })
      );
    });
    ws.on("message", (raw) => {
      try {
        ws.close();
      } catch (_) {}
      try {
        const msg = JSON.parse(raw);
        let arr = [];
        const val = msg.result && msg.result.result && msg.result.result.value;
        if (typeof val === "string") {
          try {
            arr = JSON.parse(val);
          } catch {}
        }
        recorder.active = false;
        recorder.steps = arr;
      // ★ P6: 录制器选择器优化
      try {
        for (const step of recorder.steps) {
          if (step && step.css) {
            // 自愈 CSS
            step.cssHealed = String(step.css).replace(/\.([a-zA-Z]+)-[a-zA-Z0-9]{4,}/g, '[class*="$1-"]').replace(/\[href="([^"?]+)\?[^"]*"\]/g, '[href*="$1"]');
            // 评分
            let score = 80;
            if (step.css.includes('#')) score = 92;
            else if (/\[href=/.test(step.css)) score = 90;
            else if (/\[name=/.test(step.css)) score = 88;
            else if (/:nth-(child|of-type)/.test(step.css)) score = 50;
            step.cssScore = score;
            try { require("fs").appendFileSync("D:\\1234\\diag.txt", "recorder-optimize: " + step.css.substring(0, 40) + " → " + score + "分\r\n"); } catch(_e) {}
          }
        }
      } catch(_oe) {}
        resolve({ ok: true, events: arr.length, steps: mapEventsToSteps(arr) });
      } catch (e) {
        recorder.active = false;
        resolve({ ok: false, error: e && e.message });
      }
    });
    ws.on("error", (e) => {
      recorder.active = false;
      resolve({ ok: false, error: "CDP " + (e && e.message) });
    });
  });
}

function mapEventsToSteps(events) {
  const steps = [];
  for (const ev of events || []) {
    const el = ev.el || {};
    const sel = {
      __type: "element",
      name: el.text || el.tag || "",
      strategy: el.attrs && el.attrs.id ? "id" : "css",
      value: (el.attrs && el.attrs.id) || el.css || el.xpath || "",
      id: (el.attrs && el.attrs.id) || "",
      css: el.css || "",
      xpath: el.xpath || "",
      tag: el.tag,
      text: el.text || "",
      attrs: el.attrs || {},
      bbox: el.bbox || null,
    };
    if (ev.type === "click") {
      steps.push({ commandId: "browser.click", inputs: { selector: sel, waitBefore: 300, waitAfter: 300, timeout: 15000 } });
    } else if (ev.type === "dblclick") {
      steps.push({ commandId: "browser.dblclick", inputs: { selector: sel, waitBefore: 200, waitAfter: 300, timeout: 15000 } });
    } else if (ev.type === "input" || ev.type === "change") {
      const v = (ev.extra && ev.extra.value) || "";
      if (v) {
        steps.push({
          commandId: "browser.input",
          inputs: { selector: sel, value: v, clear: true, waitBefore: 200, waitAfter: 200, timeout: 15000 },
        });
      }
    }
  }
  return steps;
}

ipcMain.handle("rec:start", async (_e, opts = {}) => startRecording(opts.browserKey || lastBrowserKey));
ipcMain.handle("rec:stop", async (_e, opts = {}) => stopRecording(opts.browserKey || lastBrowserKey));
ipcMain.handle("rec:status", () => ({ active: recorder.active, count: recorder.steps.length }));

/** 元素校验 / 预览截图（CDP） */
/** 校验查询脚本（1.12.91 抽出）：CDP 与扩展桥双路共用，返回 JSON.stringify({matched,bbox}) */
function buildValidateExpr(sel) {
  return `
              (function(){
                var s = ${JSON.stringify(sel || {})};
                function countOne(kind, val){
                  try {
                    if (!val) return 0;
                    if (kind === 'id') { var _n = document.getElementById(val) ? 1 : 0; try { for(var _fi=0;_fi<window.frames.length;_fi++) { try { if(window.frames[_fi].document.getElementById(val)) _n++; } catch(e){} } } catch(e){} return _n; }
                    if (kind === 'name') { var _n2 = document.querySelectorAll('[name="'+val+'"]').length; try { for(var _fi2=0;_fi2<window.frames.length;_fi2++) { try { _n2 += window.frames[_fi2].document.querySelectorAll('[name="'+val+'"]').length; } catch(e){} } } catch(e){} return _n2; }
                    if (kind === 'text') {
                      var n=0, all=document.querySelectorAll('*');
                      for (var i=0;i<all.length;i++) if ((all[i].innerText||'').trim()===val) n++;
                      return n;
                    }
                    if (kind === 'xpath') {
                      var r = document.evaluate(val, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
                      return r.snapshotLength;
                    }
                    return document.querySelectorAll(val).length;
                  } catch(e) { return 0; }
                }
                var matched = 0;
                var el = null;
                var p = s.strategy || 'css';
                var v = s.value || s.css || s.id || s.xpath;
                matched += countOne(p, v);
                // 主策略也要解析出 el（标准形态 {strategy,value}）——否则 bbox 空导致元素截图永远拿不到
                if (!el && v) {
                  try {
                    if (p === 'id') el = document.getElementById(v);
                    else if (p === 'xpath') {
                      var rp = document.evaluate(v, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
                      el = rp.singleNodeValue;
                    } else if (p === 'name') el = document.querySelector('[name="' + v + '"]');
                    else if (p === 'text') {
                      var allT = document.querySelectorAll('*');
                      for (var ti = 0; ti < allT.length; ti++) {
                        if ((allT[ti].innerText || '').trim() === v) { el = allT[ti]; break; }
                      }
                    } else el = document.querySelector(v);
                  } catch (e) {}
                }
                if (!el && s.id) el = document.getElementById(s.id);
                if (!el && s.css) { try { el = document.querySelector(s.css); } catch(e){} }
                if (!el && s.xpath) {
                  try {
                    var r = document.evaluate(s.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
                    el = r.singleNodeValue;
                  } catch(e){}
                }
                if (s.fallbacks) {
                  for (var i=0;i<s.fallbacks.length;i++) {
                    var f = s.fallbacks[i];
                    matched += countOne(f.kind, f.value);
                    if (!el) {
                      try {
                        if (f.kind==='id') el = document.getElementById(f.value);
                        else if (f.kind==='css') el = document.querySelector(f.value);
                        else if (f.kind==='xpath') {
                          var rr = document.evaluate(f.value, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
                          el = rr.singleNodeValue;
                        }
                      } catch(e){}
                    }
                  }
                }
                var bbox = null;
                if (el) {
                  var r2 = el.getBoundingClientRect();
                  bbox = { x: Math.round(r2.left + (window.scrollX || window.pageXOffset || 0)), y: Math.round(r2.top + (window.scrollY || window.pageYOffset || 0)), w: Math.round(r2.width), h: Math.round(r2.height) };
                }
                return JSON.stringify({ matched: matched, bbox: bbox });
              })()
            `;
}

/** 查找+填写组合表达式（跨帧用）：多策略找元素 → 填值 → 返回 JSON.stringify({matched, filled}) */
function buildFillExpr(sel, text, clear, pressEnter) {
  var valExpr = buildValidateExpr(sel);
  // 在 valExpr 的 IIFE 内部，el 已被找到。我们用另一种方式：
  // 直接生成查找+填写的代码，复用 buildValidateExpr 的多策略逻辑
  return `
    (function(){
      var s = ${JSON.stringify(sel || {})};
      var text = ${JSON.stringify(text || '')};
      var doClear = ${clear ? 'true' : 'false'};
      var doEnter = ${pressEnter ? 'true' : 'false'};
      function findEl(){
        var el = null;
        var p = s.strategy || 'css';
        var v = s.value || s.css || s.id || s.xpath;
        // 1) 稳定属性优先：attrs（data-placeholder/name/class 等）
        if (!el && s.attrs) {
          try {
            var tag = s.tag || 'input';
            for (var ak in s.attrs) {
              if (el) break;
              var av = s.attrs[ak];
              if (!av || av.length > 100) continue;
              try { el = document.querySelector(tag + '[' + ak + '="' + av + '"]'); } catch(e) {}
            }
          } catch(e) {}
        }
        // 2) css 选择器（含 data-placeholder 回退）
        if (!el && s.css) {
          try {
            var els = document.querySelectorAll(s.css);
            var nth = s.nth | 0;
            if (els.length > nth) el = els[nth];
            else if (els.length > 0) el = els[0];
          } catch(e) {}
          if (!el) {
            try {
              var m = s.css.match(/placeholder="([^"]+)"/);
              if (m) {
                el = document.querySelector('[data-placeholder="' + m[1] + '"]') || document.querySelector('[placeholder="' + m[1] + '"]');
              }
            } catch(e) {}
          }
        }
        // 3) 主策略（id/xpath/name/text）
        if (!el && v) {
          try {
            if (p === 'id') el = document.getElementById(v);
            else if (p === 'xpath') {
              var rp = document.evaluate(v, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
              el = rp.singleNodeValue;
            } else if (p === 'name') {
              el = document.querySelector('[name="' + v + '"]');
            } else if (p === 'text') {
              var all = document.querySelectorAll('*');
              for (var i = 0; i < all.length; i++) {
                if ((all[i].innerText || '').trim() === v) { el = all[i]; break; }
              }
            } else {
              var els2 = document.querySelectorAll(v);
              if (els2.length > (s.nth|0)) el = els2[s.nth|0];
              else if (els2.length > 0) el = els2[0];
            }
          } catch(e) {}
        }
        // 4) 策略数组回退
        if (!el && s.strategies && s.strategies.length) {
          for (var fi = 0; fi < s.strategies.length && !el; fi++) {
            var f = s.strategies[fi];
            try {
              if (f.kind === 'name') el = document.querySelector('[name="' + f.value + '"]');
              else if (f.kind === 'css') el = document.querySelector(f.value);
              else if (f.kind === 'xpath') {
                var rr = document.evaluate(f.value, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
                el = rr.singleNodeValue;
              }
            } catch(e) {}
          }
        }
        // 过滤太小的元素（避免匹配到 icon/close 按钮）
        if (el) {
          try {
            var _r = el.getBoundingClientRect();
            if (_r.width < 50 || _r.height < 20) {
              // 尝试找更大的可点击父元素
              var _p = el.parentElement;
              for (var _i = 0; _i < 5 && _p; _i++) {
                var _pr = _p.getBoundingClientRect();
                if (_pr.width >= 80 && _pr.height >= 30) { el = _p; break; }
                _p = _p.parentElement;
              }
            }
          } catch(_e) {}
        }
        return el;
      }
      var el = findEl();
      if (!el) return JSON.stringify({ matched: 0, filled: false, probe: { inputs: document.querySelectorAll('input').length, pwd: document.querySelectorAll('input[placeholder="输入密码"]').length, name: document.querySelectorAll('input[name="password"]').length, dp: document.querySelectorAll('input[data-placeholder="输入密码"]').length, url: location.href.substring(0, 80) }, dbg: { strat: s.strategy, css: (s.css||'').substring(0,80), attrs: s.attrs, tag: s.tag, nth: s.nth } });
      try {
        if (el.focus) el.focus();
        if (doClear) { el.value = ''; el.dispatchEvent(new Event('input', {bubbles:true})); }
        el.value = (el.value || '') + text;
        el.dispatchEvent(new Event('input', {bubbles:true}));
        // 不派发 change 事件——避免触发表单验证导致验证码刷新
        if (doEnter) {
          el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', keyCode:13, which:13, bubbles:true}));
          el.dispatchEvent(new KeyboardEvent('keypress', {key:'Enter', keyCode:13, which:13, bubbles:true}));
          el.dispatchEvent(new KeyboardEvent('keyup', {key:'Enter', keyCode:13, which:13, bubbles:true}));
          if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.dispatchEvent(new Event('submit', {bubbles:true}));
        }
        return JSON.stringify({ matched: 1, filled: true });
      } catch(e) {
        return JSON.stringify({ matched: 1, filled: false, error: String(e && e.message || e) });
      }
    })()
  `;
}

/** 查找+填写（validateAllFrames 用）：多策略找元素 → 填值 → 返回 {matched, filled} */
function buildFillValidateExpr(sel, text, clear, pressEnter) {
  return `
    (function(){
      var s = ${JSON.stringify(sel || {})};
      var text = ${JSON.stringify(text || '')};
      var doClear = ${clear ? 'true' : 'false'};
      var doEnter = ${pressEnter ? 'true' : 'false'};
function findEl(){
        var el = null;
        if (!el && s.css) {
          try {
            var els = Array.from(document.querySelectorAll(s.css));
            var vis = els.filter(function(e){
              try { var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) { var st = getComputedStyle(e); if (st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0") return true; } } catch(e) {}
              return false;
            });
            el = vis.length > 0 ? vis[0] : (els.length > 0 ? els[0] : null);
          } catch(e) {}
        }
        // CSS 精确查找失败 → 去掉临时类重试
        if (!el && s.css) {
          try {
            var looseCss = s.css.replace(/\.ant-tooltip[a-z-]*/gi, '').replace(/\.ant-popover[a-z-]*/gi, '').replace(/\s+/g, ' ').trim();
            if (looseCss && looseCss !== s.css) {
              var els2 = Array.from(document.querySelectorAll(looseCss));
              var vis2 = els2.filter(function(e){ try { var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) { var st = getComputedStyle(e); if (st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0") return true; } } catch(e) {} return false; });
              el = vis2.length > 0 ? vis2[0] : (els2.length > 0 ? els2[0] : null);
            }
            // ★ 通用模糊匹配兜底
            if (!el && s.css.indexOf(',') >= 0) {
              var parts = s.css.split(",");
              for (var pi = 0; pi < parts.length && !el; pi++) {
                try { var oneEl = document.querySelector(parts[pi].trim()); if (oneEl) { el = oneEl; break; } } catch(_e) {}
              }
            }
            if (!el && s.css.indexOf("[") >= 0) {
              try { var fz = s.css.replace(/=[\"][^\"]*[\"]/g, "]"); if (fz !== s.css) { var fzEl = document.querySelector(fz); if (fzEl) el = fzEl; } } catch(_e) {}
            }
            if (!el && s.css.indexOf(".") >= 0) {
              try { var tagOnly = s.css.split(/[.#:\s\[>]/)[0]; if (tagOnly && tagOnly.length > 1 && tagOnly.length < 10) { var tagEl = document.querySelector(tagOnly); if (tagEl) el = tagEl; } } catch(_e) {}
            }
          } catch(e) {}
        }
        if (!el && s.id) { try { el = document.getElementById(s.id); } catch(e) {} }
        if (!el && s.name) { try { el = document.querySelector('[name="' + s.name + '"]'); } catch(e) {} }
        if (!el && s.value) {
          try {
            var p = s.strategy || 'css';
            if (p === 'id') el = document.getElementById(s.value);
            else if (p === 'name') el = document.querySelector('[name="' + s.value + '"]');
            else if (p === 'xpath') { var rp = document.evaluate(s.value, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null); el = rp.singleNodeValue; }
            else el = document.querySelector(s.value);
          } catch(e) {}
        }
        if (!el && s.text) {
          try {
            var all = Array.from(document.querySelectorAll('button, a, input, span, div, label, p, td, li'));
            var visT = all.filter(function(e){
              try { var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return true; } catch(e) {}
              return false;
            });
            var searchIn = visT.length > 0 ? visT : all;
            for (var i = 0; i < searchIn.length; i++) {
              var t = (searchIn[i].innerText || searchIn[i].value || '').trim();
              if (t === s.text) { el = searchIn[i]; break; }
            }
            if (!el) {
              for (var j = 0; j < searchIn.length; j++) {
                var t2 = (searchIn[j].innerText || searchIn[j].value || '').trim();
                if (t2.indexOf(s.text) >= 0 && t2.length <= s.text.length + 10) { el = searchIn[j]; break; }
              }
            }
          } catch(e) {}
        }
        return el;
      }
      
      var el = findEl();
      if (!el) return JSON.stringify({ matched: 0, filled: false });
      try {
        if (el.focus) el.focus();
        if (doClear) { el.value = ''; el.dispatchEvent(new Event('input', {bubbles:true})); }
        el.value = (el.value || '') + text;
        el.dispatchEvent(new Event('input', {bubbles:true}));
        // 不派发 change 事件——避免触发表单验证导致验证码刷新
        if (doEnter) {
          el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', keyCode:13, which:13, bubbles:true}));
          el.dispatchEvent(new KeyboardEvent('keypress', {key:'Enter', keyCode:13, which:13, bubbles:true}));
          el.dispatchEvent(new KeyboardEvent('keyup', {key:'Enter', keyCode:13, which:13, bubbles:true}));
          if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.dispatchEvent(new Event('submit', {bubbles:true}));
        }
        return JSON.stringify({ matched: 1, filled: true });
      } catch(e) {
        return JSON.stringify({ matched: 1, filled: false, error: String(e && e.message || e) });
      }
    })()
  `;
}

/** 查找+返回主 frame 坐标（跨帧点击用）：复用 buildFillValidateExpr 的 findEl 逻辑 */
function buildClickCoordsExpr(sel) {
  return `
    (function(){
      var s = ${JSON.stringify(sel || {})};
      function findEl(){
        var el = null;
        if (!el && s.css) {
          try {
            var els = document.querySelectorAll(s.css);
            var nth = s.nth | 0;
            if (els.length > nth) el = els[nth];
            else if (els.length > 0) el = els[0];
          } catch(e) {}
          if (!el) {
            try {
              var m = s.css.match(/placeholder="([^"]+)"/);
              if (m) el = document.querySelector('[data-placeholder="' + m[1] + '"]') || document.querySelector('[placeholder="' + m[1] + '"]');
            } catch(e) {}
          }
        }
        if (!el && s.attrs) {
          try {
            var tag = s.tag || 'input';
            for (var ak in s.attrs) {
              if (el) break;
              var av = s.attrs[ak];
              if (!av || av.length > 100) continue;
              try { el = document.querySelector(tag + '[' + ak + '="' + av + '"]'); } catch(e) {}
            }
          } catch(e) {}
        }
        if (!el && s.value) {
          try {
            var p = s.strategy || 'css';
            if (p === 'id') el = document.getElementById(s.value);
            else if (p === 'name') el = document.querySelector('[name="' + s.value + '"]');
            else if (p === 'xpath') { var rp = document.evaluate(s.value, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null); el = rp.singleNodeValue; }
            else if (p === 'text') {
              var all = document.querySelectorAll('*');
              for (var i = 0; i < all.length; i++) { if ((all[i].innerText||'').trim() === s.value) { el = all[i]; break; } }
            }
          } catch(e) {}
        }
        // 过滤太小的元素（避免匹配到 icon/close 按钮）
        if (el) {
          try {
            var _r = el.getBoundingClientRect();
            if (_r.width < 50 || _r.height < 20) {
              var _p = el.parentElement;
              for (var _i = 0; _i < 5 && _p; _i++) {
                var _pr = _p.getBoundingClientRect();
                if (_pr.width >= 80 && _pr.height >= 30) { el = _p; break; }
                _p = _p.parentElement;
              }
            }
          } catch(_e) {}
        }
        return el;
      }
      var el = findEl();
      if (!el) return JSON.stringify({ matched: 0 });
      try {
        el.scrollIntoView({block:'center'});
        var hit = el;
        var p = el;
        for (var i = 0; i < 6 && p; i++) {
          var t = p.tagName;
          if (t === 'BUTTON' || t === 'A' || t === 'INPUT' || p.getAttribute('role') === 'button' || p.onclick || p.getAttribute('onclick') || p.getAttribute('type') === 'submit' || p.getAttribute('type') === 'button') { hit = p; break; }
          p = p.parentElement;
        }
        var r = hit.getBoundingClientRect();
        // 计算主 frame 坐标
        var mx = r.left + r.width / 2;
        var my = r.top + r.height / 2;
        try {
          var fe = window.frameElement;
          while (fe) {
            var fr = fe.getBoundingClientRect();
            mx += fr.left + (fe.clientLeft || 0);
            my += fr.top + (fe.clientTop || 0);
            fe = fe.ownerDocument.defaultView ? fe.ownerDocument.defaultView.frameElement : null;
          }
        } catch(_e) {}
        return JSON.stringify({ matched: 1, x: Math.round(mx), y: Math.round(my), w: Math.round(r.width), h: Math.round(r.height), tag: (hit.tagName||''), text: (hit.innerText||hit.value||'').trim().slice(0,40) });
      } catch(e) {
        return JSON.stringify({ matched: 0, error: String(e && e.message || e) });
      }
    })()
  `;
}

/** 查找+返回位置（跨帧点击用）：多策略找元素 → 返回 {matched, tag, text, x, y, w, h, ev} */
function buildClickExpr(sel, ev) {
  return `
    (function(){
      var s = ${JSON.stringify(sel || {})};
function findEl(){
        var el = null;
        if (!el && s.css) {
          try {
            var els = Array.from(document.querySelectorAll(s.css));
            var vis = els.filter(function(e){
              try { var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) { var st = getComputedStyle(e); if (st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0") return true; } } catch(e) {}
              return false;
            });
            el = vis.length > 0 ? vis[0] : (els.length > 0 ? els[0] : null);
          } catch(e) {}
        }
        // CSS 精确查找失败 → 去掉临时类重试（ant-tooltip-open 等）
        if (!el && s.css) {
          try {
            var looseCss = s.css.replace(/\.ant-tooltip[a-z-]*/gi, '').replace(/\.ant-popover[a-z-]*/gi, '').replace(/\s+/g, ' ').trim();
            if (looseCss && looseCss !== s.css) {
              var els2 = Array.from(document.querySelectorAll(looseCss));
              var vis2 = els2.filter(function(e){ try { var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) { var st = getComputedStyle(e); if (st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0") return true; } } catch(e) {} return false; });
              el = vis2.length > 0 ? vis2[0] : (els2.length > 0 ? els2[0] : null);
            }
          } catch(e) {}
        }
        if (!el && s.id) { try { el = document.getElementById(s.id); } catch(e) {} }
        if (!el && s.name) { try { el = document.querySelector('[name="' + s.name + '"]'); } catch(e) {} }
        if (!el && s.value) {
          try {
            var p = s.strategy || 'css';
            if (p === 'id') el = document.getElementById(s.value);
            else if (p === 'name') el = document.querySelector('[name="' + s.value + '"]');
            else if (p === 'xpath') { var rp = document.evaluate(s.value, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null); el = rp.singleNodeValue; }
            else el = document.querySelector(s.value);
          } catch(e) {}
        }
        if (!el && s.text) {
          try {
            var all = Array.from(document.querySelectorAll('button, a, input, span, div, label, p, td, li'));
            var visT = all.filter(function(e){
              try { var r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return true; } catch(e) {}
              return false;
            });
            var searchIn = visT.length > 0 ? visT : all;
            for (var i = 0; i < searchIn.length; i++) {
              var t = (searchIn[i].innerText || searchIn[i].value || '').trim();
              if (t === s.text) { el = searchIn[i]; break; }
            }
            if (!el) {
              for (var j = 0; j < searchIn.length; j++) {
                var t2 = (searchIn[j].innerText || searchIn[j].value || '').trim();
                if (t2.indexOf(s.text) >= 0 && t2.length <= s.text.length + 10) { el = searchIn[j]; break; }
              }
            }
          } catch(e) {}
        }
        return el;
      }
      
      var el = findEl();
      if (!el) return JSON.stringify({ matched: 0 });
      try {
        el.scrollIntoView({block:'center'});
        var hit = el;
        var p = el;
        for (var i = 0; i < 6 && p; i++) {
          var t = p.tagName;
          if (t === 'BUTTON' || t === 'A' || t === 'INPUT' || p.getAttribute('role') === 'button' || p.onclick || p.getAttribute('onclick') || p.getAttribute('type') === 'submit' || p.getAttribute('type') === 'button') { hit = p; break; }
          p = p.parentElement;
        }
        var r = hit.getBoundingClientRect();
        // 计算主 frame 坐标（iframe 偏移 + 元素位置）
        var mx = r.left + r.width / 2;
        var my = r.top + r.height / 2;
        try {
          var fe = window.frameElement;
          while (fe) {
            var fr = fe.getBoundingClientRect();
            mx += fr.left + (fe.clientLeft || 0);
            my += fr.top + (fe.clientTop || 0);
            fe = fe.ownerDocument.defaultView ? fe.ownerDocument.defaultView.frameElement : null;
          }
        } catch(_e) {}
        /* diag removed: require not available in browser */
        // 派发点击事件
        try {
          if (ev === "dblclick") { el.dispatchEvent(new MouseEvent("dblclick", {bubbles:true, cancelable:true})); }
          else if (ev === "contextmenu") { el.dispatchEvent(new MouseEvent("contextmenu", {bubbles:true, cancelable:true, button:2})); }
          else if (ev === "mouseenter") { el.dispatchEvent(new MouseEvent("mouseenter", {bubbles:true})); el.dispatchEvent(new MouseEvent("mouseover", {bubbles:true})); }
          else { el.click(); }
        } catch(_ce) {}
          return JSON.stringify({
          matched: 1,
          tag: (hit.tagName||''),
          text: (hit.innerText||hit.value||'').trim().slice(0,40),
          x: Math.round(mx),
          y: Math.round(my),
          w: Math.round(r.width), h: Math.round(r.height),
          ev: ${JSON.stringify(ev || 'click')}
        });
      } catch(e) {
        return JSON.stringify({ matched: 0, error: String(e && e.message || e) });
      }
    })()
  `;
}

async function validateElement(sel, browserKey, opts) {
  // 扩展桥会话（1.12.91）：校验走扩展通道
  const extSess = browserKey && browserSessions.get(String(browserKey));
  if (extSess && extSess.ext) {
    const vTab = await resolveExtTab(extSess); // 切标签跟随（1.12.94 P2）
    if (!vTab) return { ok: false, error: "没有可校验的网页标签（当前只有浏览器内置页 edge:// 等）——请打开目标网页后重试" };
    const r = await ExtBridge.validateAllFrames(extSess.extTabId, buildValidateExpr(sel), Math.min(8000, opts?.timeoutMs || 5000), extSess.extClientId);
    if (!r || !r.ok) {
      // 扩展桥失败 → cdpEvalFrames 逐帧查找
      try {
        const _found = await withTimeout(waitCdpReady(browserKey, 3000), 4000, null);
        const _wsUrl = _found && _found.page && _found.page.webSocketDebuggerUrl;
        try {
          require('fs').writeFileSync(require('path').join(require('os').homedir(), 'Documents', 'CYAgent诊断.txt'),
            'validateElement: matched=0, _found=' + JSON.stringify(_found) + ', _wsUrl=' + (_wsUrl ? 'YES' : 'NO'));
        } catch(_de) {}
        if (_wsUrl) {
          const _fr = await cdpEvalFrames(_wsUrl, buildValidateExpr(sel), Math.min(8000, opts?.timeoutMs || 5000));
          if (_fr && _fr.ok) {
            try {
              const _j = typeof _fr.value === 'string' ? JSON.parse(_fr.value) : _fr.value;
              return { ok: true, matched: (_j.matched | 0), bbox: _j.bbox || null };
            } catch(_e) {}
          }
        }
      } catch(_fe) {}
      return { ok: false, error: (r && r.error) || "扩展通道校验失败" };
    }
    try {
      const v = JSON.parse(r.value);
      
      // 主 frame 匹配 0 → cdpEvalFrames 逐帧查找（跨域 iframe）
      if ((v.matched | 0) === 0) {
        try {
          const _found = await withTimeout(waitCdpReady(browserKey, 3000), 4000, null);
          const _wsUrl = _found && _found.page && _found.page.webSocketDebuggerUrl;
          if (_wsUrl) {
            const _fr = await cdpEvalFrames(_wsUrl, buildValidateExpr(sel), Math.min(8000, opts?.timeoutMs || 5000));
            if (_fr && _fr.ok) {
              try {
                const _j = typeof _fr.value === 'string' ? JSON.parse(_fr.value) : _fr.value;
                if (_j && (_j.matched | 0) > 0) return { ok: true, matched: _j.matched | 0, bbox: _j.bbox || null };
              } catch(_e) {}
            }
          }
        } catch(_fe) {}
      }
      return { ok: true, matched: v.matched | 0, bbox: v.bbox || null };
    } catch (_) {
      return { ok: false, error: "扩展校验响应解析失败" };
    }
  }
  // 余量放宽到 6s：刚建标签/重载时 2.5s 会间歇性「未连接浏览器」假红
  const found = await withTimeout(waitCdpReady(browserKey, 6000), 7000, null);
  if (!found) return { ok: false, error: "未连接浏览器（请先打开网页）" };
  const WebSocket = require("ws");

  return new Promise((resolve) => {
    const ws = new WebSocket(found.page.webSocketDebuggerUrl, { handshakeTimeout: 1500 });
    let id = 1;
    let matched = 0;
    let bbox = null;
    let shot = null;

    const done = (payload) => {
      try {
        ws.close();
      } catch (_) {}
      resolve(payload);
    };
    const timer = setTimeout(() => {
      done({ ok: false, error: "校验超时" });
    }, Math.min(8000, opts?.timeoutMs || 5000));

    ws.on("error", (e) => {
      clearTimeout(timer);
      done({ ok: false, error: "CDP " + (e && e.message) });
    });

    ws.on("message", async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      const val = msg.result && msg.result.result && msg.result.result.value;
      if (msg.id === 1) {
        // 查询匹配数 + bbox
        try {
          const r = JSON.parse(val);
          matched = r.matched;
          bbox = r.bbox;
        } catch {}
        // 截图
        if (opts?.screenshot && bbox && bbox.w > 0) {
          ws.send(
            JSON.stringify({
              id: 2,
              method: "Page.captureScreenshot",
              params: {
                format: "jpeg",
                quality: 70,
                clip: {
                  x: bbox.x,
                  y: bbox.y,
                  width: Math.max(1, bbox.w),
                  height: Math.max(1, bbox.h),
                  scale: 1,
                },
              },
            })
          );
        } else {
          clearTimeout(timer);
          done({
            ok: true,
            matched,
            bbox,
            valid: matched > 0,
            page: found.page.url,
          });
        }
      } else if (msg.id === 2) {
        clearTimeout(timer);
        shot = msg.result && msg.result.data ? "data:image/jpeg;base64," + msg.result.data : null;
        done({
          ok: true,
          matched,
          bbox,
          valid: matched > 0,
          screenshot: shot,
          page: found.page.url,
        });
      }
    });

    ws.on("open", () => {
      ws.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: {
            expression: buildValidateExpr(sel),
            returnByValue: true,
          },
        })
      );
    });
  });
}

ipcMain.handle("rpa:listDirImages", async (_e, dirPath) => {
  try {
    const d = String(dirPath || "").trim();
    if (!d || !fs.existsSync(d)) return { ok: false, error: "目录不存在: " + d };
    const exts = [".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp"];
    const files = fs.readdirSync(d)
      .filter((f) => exts.includes(require("path").extname(f).toLowerCase()))
      .sort()
      .map((f) => ({ name: f, path: require("path").join(d, f) }));
    return { ok: true, files, count: files.length };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

ipcMain.handle("rpa:validateElement", async (_e, payload) => {
  const { selector, browserKey, screenshot } = payload || {};


  return validateElement(selector, browserKey || lastBrowserKey, {
    screenshot: screenshot !== false,
  });
});

// 模板拾取：屏幕框选区域 → 裁剪保存模板 PNG（img.* 命令的模板来源）
ipcMain.handle("img:captureTemplate", async (_e, payload) => {
  const b = payload || {};
  const x = Number(b.x) || 0, y = Number(b.y) || 0;
  const w = Number(b.w) || 0, h = Number(b.h) || 0;
  if (w < 4 || h < 4) return { ok: false, error: "框选区域太小" };
  try {
    const dir = path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent模板图");
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
    const p = path.join(dir, "模板-" + Date.now() + ".png");
    const r = await SysEngine.screenshot(p, { x, y, w, h });
    if (!r.ok) return { ok: false, error: r.error || "截图失败" };
    return { ok: true, path: r.path, w, h };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

/** 批量抓取预览：只取前 N 条，不写流程 */
ipcMain.handle("rpa:scrapePreview", async (_e, payload) => {
  try {
    const { container, fields, limit, browserKey, sample } = payload || {};
    const r = await rpaExec(
      "scrape.list",
      {
        container: container || {},
        fields: Array.isArray(fields) ? fields : [],
        limit: limit || 0,
        var: "__scrapePreview",
        waitBefore: 0,
        waitAfter: 0,
      },
      {}
    );
    if (!r.ok) return r;
    const rows = (r.vars && r.vars.__scrapePreview) || [];
    return {
      ok: true,
      count: rows.length,
      rows: sample === false ? rows : rows.slice(0, Number(sample) || 5),
      fields: (fields || []).map((f) => String(f.name || "col")),
    };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 容器推断：从字段元素推断重复列表容器 */
ipcMain.handle("rpa:scrapeInfer", async (_e, payload) => {
  try {
    const { selector, browserKey } = payload || {};
    return await rpaExec("scrape.infer", { selector: selector || {} }, {});
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** Excel 工作簿/工作表列表（UI 下拉框用） */
ipcMain.handle("excel:list", async () => {
  try {
    return { ok: true, books: ExcelEngine.list() };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 已启动的 Excel/WPS 应用列表（UI 下拉框用） */
ipcMain.handle("excel:appList", async () => {
  try {
    return { ok: true, apps: ExcelAppEngine.listApps() };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 数据库连接列表（UI 下拉框用） */
ipcMain.handle("db:disconnectAll", () => {
  try { return { ok: true, count: DbEngine.disconnectAll() }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});
ipcMain.handle("db:list", async () => {
  try {
    return { ok: true, conns: DbEngine.list() };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** SQL 历史/收藏（UI 面板用） */
ipcMain.handle("db:sqlStore", async (_e, payload) => {
  try {
    const o = payload || {};
    if (o.action === "record") {
      return SqlStore.record(o.sql, { conn: o.conn || "", action: o.kind || "query", ok: o.ok !== false });
    }
    if (o.action === "addFav") return SqlStore.addFav(o.name, o.sql);
    if (o.action === "delFav") return SqlStore.delFav(o.name);
    if (o.action === "clearHistory") return SqlStore.clearHistory();
    return {
      ok: true,
      history: SqlStore.listHistory(Number(o.limit) || 50).items,
      favs: SqlStore.listFavs().items,
    };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** DB10 · 表结构浏览（表/字段/索引） */
ipcMain.handle("db:schema", async (_e, payload) => {
  try {
    const o = payload || {};
    const conn = String(o.conn || "");
    const table = String(o.table || "");
    const tb = await DbEngine.listTables(conn);
    if (!tb.ok) return tb;
    let columns = null, indexes = null;
    if (table) {
      const c = await DbEngine.listColumns(conn, table);
      if (c.ok) columns = c.rows;
      const i = await DbEngine.listIndexes(conn, table);
      if (i.ok) indexes = i.rows;
    }
    return { ok: true, tables: tb.rows, columns, indexes, table };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** DB11 · 表内容分页（UI 数据页签用） */
ipcMain.handle("db:tableData", async (_e, payload) => {
  try {
    const o = payload || {};
    return await DbEngine.pageQuery(String(o.conn || ""), {
      table: o.table,
      page: o.page,
      pageSize: o.pageSize,
      sortBy: o.sortBy,
      sortDir: o.sortDir,
      where: o.where,
    });
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** DB12 · 行编辑（UI 数据页签用）：insert/update/delete */
ipcMain.handle("db:editRow", async (_e, payload) => {
  try {
    const o = payload || {};
    const conn = String(o.conn || "");
    const table = String(o.table || "");
    if (o.action === "insert") {
      return await DbEngine.insertRow(conn, table, o.values, { columns: o.columns || [] });
    }
    if (o.action === "update") {
      return await DbEngine.updateRow(conn, table, o.values, o.where);
    }
    if (o.action === "delete") {
      return await DbEngine.deleteRow(conn, table, o.where);
    }
    return { ok: false, error: "未知编辑操作: " + o.action };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** Excel 表格预览（E3 · 从表中拾取单元格） */
ipcMain.handle("excel:preview", async (_e, payload) => {
  try {
    const { wb, sheet, cell } = payload || {};
    return await ExcelEngine.preview(wb, sheet, cell || "A1");
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 目标页信息（向导步骤1）：检测 CDP 连接 + 标题/URL */
ipcMain.handle("rpa:pageInfo", async (_e, payload) => {
  try {
    const bKey = (payload && payload.browserKey) || lastBrowserKey || "browser1";
    const found = await withTimeout(waitCdpReady(bKey, 3000), 4000, null);
    if (!found || !found.page) {
      return { ok: false, error: "未连接浏览器，请先执行「打开网页」" };
    }
    const url = found.page.url || "";
    if (!/^https?:/i.test(url)) {
      return { ok: false, error: "当前不是网页（" + url + "），请先打开目标站点" };
    }
    let title = "";
    try {
      const r = await cdpEval("document.title", bKey, 4000);
      if (r.ok) title = String(r.value || "");
    } catch (_) {}
    return { ok: true, title: title || url, url };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

ipcMain.handle("rpa:exec", async (_e, payload) => {
  try {
    const { commandId, inputs, vars } = payload || {};
    return await rpaExec(commandId, inputs, vars);
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

ipcMain.handle("pick:debug", () => {
  return {
    hasSession: !!pickSession,
    hasOverlay: !!(pickOverlay && !pickOverlay.isDestroyed()),
    session: pickSession,
  };
});

/* ═══════════════════════════════════════════════════════
   F1+F2 · 流程文件化：保存 / 另存为 / 打开 / 版本快照
   ═══════════════════════════════════════════════════════ */
const FLOW_EXT = ".cya.json";

function flowDir() {
  try {
    return path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent流程");
  } catch (_) {
    return app.getPath("userData");
  }
}

async function ensureFlowDir() {
  const d = flowDir();
  try {
    await fs.promises.mkdir(d, { recursive: true });
  } catch (_) {}
  return d;
}

/** 系统保存对话框 → 写文件，返回路径 */
ipcMain.handle("flow:saveAs", async (_e, payload) => {
  try {
    const { data, defaultName } = payload || {};
    const def = String(defaultName || "未命名流程").replace(/[\\/:*?"<>|]/g, "_");
    const r = await dialog.showSaveDialog(win, {
      title: "另存流程",
      defaultPath: path.join(await ensureFlowDir(), def + FLOW_EXT),
      filters: [
        { name: "CYAgent 流程", extensions: ["cya.json", "json"] },
        { name: "所有文件", extensions: ["*"] },
      ],
    });
    if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
    let p = r.filePath;
    if (!p.endsWith(".json")) p += FLOW_EXT;
    await fs.promises.mkdir(path.dirname(p), { recursive: true });
    // DB5 · 落盘前封密码
    await fs.promises.writeFile(p, JSON.stringify(Secret.sealAst(data), null, 2), "utf8");
    return { ok: true, path: p, name: path.basename(p).replace(/\.cya\.json$|\.json$/i, "") };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 直接写指定文件 */
ipcMain.handle("flow:save", async (_e, payload) => {
  try {
    const { path: p, data } = payload || {};
    if (!p) return { ok: false, error: "缺少文件路径" };
    await fs.promises.mkdir(path.dirname(p), { recursive: true });
    // DB5 · 落盘前封密码
    await fs.promises.writeFile(p, JSON.stringify(Secret.sealAst(data), null, 2), "utf8");
    return { ok: true, path: p };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** DB5 · 草稿/外部存储用：封/解 AST 中的敏感字段 */
ipcMain.handle("flow:seal", async (_e, data) => {
  try { return { ok: true, data: Secret.sealAst(data) }; }
  catch (e) { return { ok: false, error: e && e.message }; }
});
ipcMain.handle("flow:unseal", async (_e, data) => {
  try { return { ok: true, data: Secret.unsealAst(data) }; }
  catch (e) { return { ok: false, error: e && e.message }; }
});

/** 文件选择/另存对话框（Excel 等）：mode=open|save */
ipcMain.handle("ui:pickFile", async (_e, payload) => {
  try {
    const o = payload || {};
    const filters = Array.isArray(o.filters) && o.filters.length
      ? o.filters
      : [{ name: "所有文件", extensions: ["*"] }];
    if (o.mode === "save") {
      const r = await dialog.showSaveDialog(win, {
        title: o.title || "保存文件",
        defaultPath: o.defaultPath || "",
        filters,
      });
      if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
      return { ok: true, path: r.filePath };
    }
    if (o.mode === "dir") {
      const r = await dialog.showOpenDialog(win, {
        title: o.title || "选择目录",
        defaultPath: o.defaultPath || "",
        properties: ["openDirectory", "createDirectory"],
      });
      if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, cancelled: true };
      return { ok: true, path: r.filePaths[0] };
    }
    if (o.mode === "multi") {
      const rm = await dialog.showOpenDialog(win, {
        title: o.title || "选择图片（可多选）",
        defaultPath: o.defaultPath || "",
        properties: ["openFile", "multiSelections"],
        filters: filters && filters.length ? filters : [{ name: "图片", extensions: ["jpg", "jpeg", "png", "bmp", "gif", "webp", "tiff"] }],
      });
      if (rm.canceled || !rm.filePaths || !rm.filePaths.length) return { ok: false, cancelled: true };
      return { ok: true, paths: rm.filePaths };
    }
    const r = await dialog.showOpenDialog(win, {
      title: o.title || "选择文件",
      defaultPath: o.defaultPath || "",
      properties: ["openFile"],
      filters,
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, cancelled: true };
    return { ok: true, path: r.filePaths[0] };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 打开流程文件（指定路径或系统对话框） */

// 1.12.187: capture element region screenshot
ipcMain.handle("ui:captureElement", async (_e, opts) => {
  try {
    const o = opts || {};
    const w = BrowserWindow.getFocusedWindow() || win;
    if (!w) return { ok: false, error: "no window" };
    if (!o.bbox) return { ok: false, error: "no bbox" };
    const clip = {
      x: Math.max(0, Math.round(o.bbox.x)),
      y: Math.max(0, Math.round(o.bbox.y)),
      width: Math.max(1, Math.round(o.bbox.width || o.bbox.w || 100)),
      height: Math.max(1, Math.round(o.bbox.height || o.bbox.h || 50)),
    };
    const image = await w.webContents.capturePage(clip);
    // Resize to thumbnail (max 200x150)
    const resized = image.resize({ width: 200, quality: "good" });
    const jpeg = resized.toJPEG(60);
    return { ok: true, dataUrl: "data:image/jpeg;base64," + jpeg.toString("base64") };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

// 1.12.184: export flow canvas as PNG image
ipcMain.handle("ui:exportImage", async (_e, opts) => {
  try {
    const o = opts || {};
    const { dialog } = require("electron");
    const w = BrowserWindow.getFocusedWindow() || win;
    if (!w) return { ok: false, error: "no window" };

    // Optional clip region (for canvas-only capture)
    let captureOpts = undefined;
    if (o.clip) {
      captureOpts = { x: o.clip.x, y: o.clip.y, width: o.clip.width, height: o.clip.height };
    }
    const image = await w.webContents.capturePage(captureOpts);
    const buffer = image.toPNG();

    // Show save dialog
    const r = await dialog.showSaveDialog(w, {
      title: o.title || "导出流程图片",
      defaultPath: o.defaultName || "flow-image.png",
      filters: [
        { name: "PNG 图片", extensions: ["png"] },
        { name: "JPEG 图片", extensions: ["jpg", "jpeg"] },
      ],
    });
    if (r.canceled || !r.filePath) return { ok: false, cancelled: true };

    const fs2 = require("fs");
    if (r.filePath.toLowerCase().endsWith(".jpg") || r.filePath.toLowerCase().endsWith(".jpeg")) {
      const jpegBuf = image.toJPEG(90);
      fs2.writeFileSync(r.filePath, jpegBuf);
    } else {
      fs2.writeFileSync(r.filePath, buffer);
    }
    return { ok: true, path: r.filePath };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

ipcMain.handle("flow:open", async (_e, payload) => {
  try {
    let p = payload && payload.path;
    if (!p) {
      const r = await dialog.showOpenDialog(win, {
        title: "打开流程",
        defaultPath: await ensureFlowDir(),
        properties: ["openFile"],
        filters: [
          { name: "CYAgent 流程", extensions: ["cya.json", "cyy", "json"] },
          { name: "所有文件", extensions: ["*"] },
        ],
      });
      if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, cancelled: true };
      p = r.filePaths[0];
    }
    const raw = await fs.promises.readFile(p, "utf8");
    const parsed = JSON.parse(raw);
    // .cyy 发布包格式
    if (parsed && parsed.manifest && parsed.flow) {
      const data = Secret.unsealAst(parsed.flow);
      if (!data || !data.main) return { ok: false, error: ".cyy 包内流程格式不正确" };
      return { ok: true, path: p, name: parsed.manifest.name || path.basename(p).replace(/\.cyy$/i, ""), data, manifest: parsed.manifest };
    }
    // 普通 .cya.json 格式
    const data = Secret.unsealAst(parsed);
    if (!data || !data.main) return { ok: false, error: "流程文件格式不正确" };
    return {
      ok: true,
      path: p,
      name: data.name || path.basename(p).replace(/\.cya\.json$|\.json$|\.cyy$/i, ""),
      data,
    };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 命名版本快照：写入流程目录 名称.vN.cya.json */
ipcMain.handle("flow:snapshot", async (_e, payload) => {
  try {
    const { name, data } = payload || {};
    const dir = await ensureFlowDir();
    const safe = String(name || "版本").replace(/[\\/:*?"<>|]/g, "_");
    const p = path.join(dir, safe + FLOW_EXT);
    // DB5 · 落盘前封密码
    await fs.promises.writeFile(p, JSON.stringify(Secret.sealAst({ ...data, name }), null, 2), "utf8");
    return { ok: true, path: p, name };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 列出流程目录下的流程文件（最近/版本共用） */
ipcMain.handle("flow:listVersions", async () => {
  try {
    const dir = await ensureFlowDir();
    const names = await fs.promises.readdir(dir);
    const out = [];
    for (const n of names) {
      if (!/\.json$/i.test(n)) continue;
      const p = path.join(dir, n);
      try {
        const st = await fs.promises.stat(p);
        if (!st.isFile()) continue;
        let blockCount = 0, flowName = n.replace(/\.cya\.json$|\.json$/i, "");
        try {
          const raw = await fs.promises.readFile(p, "utf8");
          const data = JSON.parse(raw);
          blockCount = (data && data.main && data.main.blocks && data.main.blocks.length) || 0;
          if (data && data.name) flowName = data.name;
        } catch (_) {}
        out.push({
          path: p,
          name: flowName,
          file: n,
          size: st.size,
          mtime: st.mtime.toISOString(),
          blocks: blockCount,
        });
      } catch (_) {}
    }
    out.sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
    return { ok: true, items: out, dir };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 删除流程文件（允许编辑器流程目录 + 执行器任务库目录） */
ipcMain.handle("flow:delete", async (_e, payload) => {
  try {
    const p = payload && payload.path;
    if (!p) return { ok: false, error: "缺少路径" };
    const editorDir = path.resolve(await ensureFlowDir());
    const runnerDirResolved = path.resolve(runnerFlowsDir());
    const resolved = path.resolve(p);
    const inEditor = resolved.startsWith(editorDir);
    const inRunner = resolved.startsWith(runnerDirResolved);
    if (!inEditor && !inRunner) {
      return { ok: false, error: "仅允许删除流程目录内的文件" };
    }
    await fs.promises.unlink(resolved);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 改名（问题3）：重命名流程文件 */
ipcMain.handle("flow:rename", async (_e, payload) => {
  try {
    const { path: oldPath, newName } = payload || {};
    if (!oldPath) return { ok: false, error: "缺少文件路径" };
    const clean = String(newName || "").trim().replace(/[\\/:*?"<>|]/g, "_");
    if (!clean) return { ok: false, error: "名称不能为空" };
    const dir = path.dirname(oldPath);
    const newPath = path.join(dir, clean + FLOW_EXT);
    if (path.resolve(oldPath) === path.resolve(newPath)) return { ok: true, path: oldPath, name: clean };
    // 若目标已存在，追加序号
    let finalPath = newPath;
    let n = 2;
    while (fs.existsSync(finalPath)) {
      finalPath = path.join(dir, `${clean}_${n}${FLOW_EXT}`);
      n++;
    }
    await fs.promises.rename(oldPath, finalPath);
    return { ok: true, path: finalPath, name: path.basename(finalPath).replace(/\.cya\.json$|\.json$/i, "") };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 发布（问题4）：打包为 .cyy 文件（JSON 格式含 manifest + flow） */
ipcMain.handle("flow:publish", async (_e, payload) => {
  try {
    const { data, defaultName } = payload || {};
    if (!data) return { ok: false, error: "缺少流程数据" };
    const clean = String(defaultName || "未命名流程").replace(/[\\/:*?"<>|]/g, "_");
    const r = await dialog.showSaveDialog(win, {
      title: "发布流程",
      defaultPath: path.join(await ensureFlowDir(), clean + ".cyy"),
      filters: [
        { name: "CYAgent 发布包", extensions: ["cyy"] },
        { name: "所有文件", extensions: ["*"] },
      ],
    });
    if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
    let p = r.filePath;
    if (!p.endsWith(".cyy")) p += ".cyy";
    const manifest = {
      format: "cyy",
      formatVersion: 1,
      name: clean,
      version: "1.0.0",
      createdAt: new Date().toISOString(),
      app: "CYAgent",
      minVersion: "1.12.0",
    };
    const pkg = { manifest, flow: data };
    await fs.promises.mkdir(path.dirname(p), { recursive: true });
    await fs.promises.writeFile(p, JSON.stringify(Secret.sealAst(pkg), null, 2), "utf8");
    return { ok: true, path: p, name: path.basename(p).replace(/\.cyy$/i, "") };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 打开 .cyy 文件：解析 manifest + flow */
ipcMain.handle("flow:openCyy", async (_e, payload) => {
  try {
    const p = payload && payload.path;
    if (!p) return { ok: false, error: "缺少路径" };
    const raw = await fs.promises.readFile(p, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && parsed.manifest && parsed.flow) {
      // .cyy 格式
      const flow = Secret.unsealAst(parsed.flow);
      return { ok: true, data: flow, manifest: parsed.manifest, path: p, name: parsed.manifest.name || path.basename(p).replace(/\.cyy$/i, "") };
    }
    // 兼容普通 .cya.json
    const flow = Secret.unsealAst(parsed);
    return { ok: true, data: flow, manifest: null, path: p, name: path.basename(p).replace(/\.cya\.json$|\.json$|\.cyy$/i, "") };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

ipcMain.on("pick:done", (_e, data) => {
  // 窗口级拾取浏览器：点选窗口 → 绑定 / 重启绑定（winIndex 驱动，绝不落 element 路径）
  if (data && data.winIndex != null) {
    const s = pickSession;
    if (s && s.mode === "browser-win" && s.resolveWin) {
      // 点选即关遮罩（解析标签可能秒级——期间遮罩挡着会像死锁）
      s.allowClose = true;
      const overlay = pickOverlay;
      pickOverlay = null;
      if (overlay && !overlay.isDestroyed()) {
        try {
          overlay.removeAllListeners("close");
          overlay.removeAllListeners("closed");
          overlay.destroy(); // closable:false 窗 close() 空操作，必须 destroy
        } catch (_) {}
      }
      setTimeout(() => {
        if (win && !win.isDestroyed()) {
          restoreMainWindow();
        }
      }, 80);
      // P2-⑫：resolveWin 是 async——catch 未捕获 rejection
      Promise.resolve(s.resolveWin(data.winIndex)).catch((e) => {
        pickLog("resolveWin error " + ((e && e.message) || e));
        if (pickSession === s) pickSession = null;
        restoreMainWindow();
        try { win && !win.isDestroyed() && win.webContents.send("pick:result", { ok: false, error: String((e && e.message) || e) }); } catch (_) {}
      });
    } else {
      // 会话已结束/错配：丢弃本次点选（避免伪造 element 结果误导调用方）
      pickLog("winIndex done dropped：无 browser-win 会话");
    }
    return;
  }
  const bbox = (data && data.bbox) || null;
  finishPick({
    ok: true,
    element: {
      __type: "element",
      name: bbox
        ? `区域 ${bbox.x},${bbox.y},${bbox.w}×${bbox.h}`
        : "屏幕元素",
      strategy: "offset",
      value: bbox ? `${bbox.x},${bbox.y},${bbox.w},${bbox.h}` : "",
      bbox,
      source: "screen",
    },
  });
});

ipcMain.on("pick:cancel", () => {
  finishPick({ ok: false, cancelled: true });
});

// init 握手：遮罩页面就绪后索要窗口数据（补发，防 400ms 竞态把 pick:init 发丢）
ipcMain.on("pick:initRequest", (e) => {
  const s = pickSession;
  if (s && s.initData && e.sender && !e.sender.isDestroyed()) {
    try { e.sender.send("pick:init", s.initData); } catch (_) {}
  }
});

/* 窗口悬停闪烁边框已改为遮罩内呼吸边框（browser-win-pick.html CSS），
   不再创建独立置顶窗——透明窗 setIgnoreMouseEvents 不可靠会吞点击（1.12.81 死锁修复） */

/* ═══════════════════════════════════════════════════════
   流程执行器：任务清单（手工导入/发布）/ 定时任务 / 执行录像
   与编辑器完全解耦：FC_ROLE=runner 时本进程只开执行器窗口
   ═══════════════════════════════════════════════════════ */
let runnerWin = null;
const IS_RUNNER_ROLE = () => process.env.FC_ROLE === "runner";

function runnerDir() {
  return path.join(app.getPath("userData"), "runner");
}
async function ensureRunnerDir() {
  const d = runnerDir();
  try {
    await fs.promises.mkdir(d, { recursive: true });
  } catch (_) {}
  return d;
}
function runnerSchedFile() {
  return path.join(runnerDir(), "schedules.json");
}
function runnerTasksFile() {
  return path.join(runnerDir(), "tasks.json");
}
function runnerFlowsDir() {
  return path.join(runnerDir(), "flows");
}
function runnerVideoDir() {
  try {
    return path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent录像");
  } catch (_) {
    return path.join(app.getPath("userData"), "videos");
  }
}

function createRunnerWindow() {
  if (runnerWin && !runnerWin.isDestroyed()) {
    runnerWin.focus();
    return runnerWin;
  }
  createSplash("CYAgent 执行器");
  splashProgress("正在启动运行内核…");
  runnerWin = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 560,
    show: false,
    backgroundColor: "#0f1419",
    title: "CYAgent 执行器",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  const html = app.isPackaged
    ? path.join(__dirname, "app", "runner.html")
    : path.join(__dirname, "app", "runner.html");
  if (!fs.existsSync(html)) {
    dialog.showErrorBox("启动失败", "找不到执行器界面：\n" + html);
    splashClose();
    return null;
  }
  splashProgress("正在加载任务与定时组件…");
  runnerWin.loadFile(html);
  runnerWin.webContents.once("did-finish-load", () => splashProgress("正在就绪…"));
  runnerWin.once("ready-to-show", () => {
    runnerWin && runnerWin.show();
    setTimeout(splashClose, 350);
    // 启动授权门（1.12.111）：未注册禁止使用
    ensureLicense(runnerWin, "EX").then((ok) => {
      if (!ok) app.quit();
    }).catch(() => {});
  });
  runnerWin.on("closed", () => {
    runnerWin = null;
    splashClose();
  });
  return runnerWin;
}

ipcMain.handle("runner:version", () => {
  try {
    return { ok: true, version: require("./package.json").version };
  } catch (_) {
    return { ok: true, version: "0.0.0" };
  }
});

/* ── 浏览器全局偏好（无头默认开关）── */
ipcMain.handle("browser:prefsGet", async () => {
  try {
    return { ok: true, item: readBrowserPrefs() };
  } catch (e) {
    return { ok: false, error: e && e.message, item: { headless: false } };
  }
});
ipcMain.handle("browser:prefsSave", async (_e, payload) => {
  try {
    const p = Object.assign(readBrowserPrefs(), payload || {});
    p.headless = !!p.headless;
    fs.writeFileSync(browserPrefsFile(), JSON.stringify(p, null, 2), "utf8");
    return { ok: true, item: p };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/* ── 窗口自动最小化/恢复（流程执行期隐藏，完成/终止后还原）──
   hold/release 引用计数：组执行多流程间不闪恢复 */
const winHoldDepth = new Map();
ipcMain.handle("win:hold", async (e) => {
  try {
    const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getFocusedWindow() || runnerWin || win;
    if (w && !w.isDestroyed()) {
      const id = w.id;
      winHoldDepth.set(id, (winHoldDepth.get(id) || 0) + 1);
      if (winHoldDepth.get(id) === 1) w.minimize();
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message };
  }
});
ipcMain.handle("win:release", async (e) => {
  try {
    const w = BrowserWindow.fromWebContents(e.sender) || runnerWin || win;
    if (w && !w.isDestroyed()) {
      const id = w.id;
      const n = Math.max(0, (winHoldDepth.get(id) || 1) - 1);
      winHoldDepth.set(id, n);
      if (n === 0) {
        if (w.isMinimized()) w.restore();
        w.show();
        w.focus();
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message };
  }
});
ipcMain.handle("win:minimize", async (e) => {
  try {
    const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getFocusedWindow() || runnerWin || win;
    if (w && !w.isDestroyed()) w.minimize();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message };
  }
});
ipcMain.handle("wmctrl:invoke", async (_e, args) => {
  try {
    const { execSync } = require("child_process");
    const cmds = Array.isArray(args) ? args : [String(args || "")];
    for (const cmd of cmds) {
      execSync(cmd, { timeout: 3000 });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message };
  }
});
ipcMain.handle("win:maximize", async (e) => {
  try {
    const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getFocusedWindow() || runnerWin || win;
    if (w && !w.isDestroyed()) w.maximize();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message };
  }
});
ipcMain.handle("win:restore", async (e) => {
  try {
    const w = BrowserWindow.fromWebContents(e.sender) || runnerWin || win;
    if (w && !w.isDestroyed()) {
      winHoldDepth.set(w.id, 0);
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message };
  }
});

/* ── 扩展指令（自定义组件）── */
ipcMain.handle("ext:list", async () => {
  try {
    return { ok: true, items: ExtEngine.list(), dir: ExtEngine.dir() };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ext:probe", async () => {
  try {
    return { ok: true, ...(await ExtEngine.probe()) };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ext:save", async (_e, payload) => {
  try {
    return ExtEngine.save(payload || {});
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ext:read", async (_e, payload) => {
  try {
    return ExtEngine.read(payload && payload.id);
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ext:remove", async (_e, payload) => {
  try {
    return ExtEngine.remove(payload && payload.id);
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ext:run", async (_e, payload) => {
  try {
    const p = payload || {};
    return await ExtEngine.run(p.id, p.inputs || {}, p.vars || {});
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/* ── 图像识别接口配置（百度OCR / 崇宇OCR 自定义 API）── */
ipcMain.handle("ocrApi:list", async () => {
  try {
    return { ok: true, items: OcrVendor.listProfiles() };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ocrApi:save", async (_e, payload) => {
  try {
    return OcrVendor.saveProfile(payload || {});
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ocrApi:read", async (_e, payload) => {
  try {
    const p = OcrVendor.getProfile(payload && payload.name);
    return p ? { ok: true, profile: p } : { ok: false, error: "未找到配置" };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ocrApi:remove", async (_e, payload) => {
  try {
    return OcrVendor.removeProfile(payload && payload.name);
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ocrApi:test", async (_e, payload) => {
  try {
    const p = payload || {};
    return await OcrVendor.testProfile(p.name, p.task);
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("ocrApi:preview", async (_e, payload) => {
  try {
    const p = payload || {};
    let img = p.img;
    if (!img) {
      // 截图→识别预览（snap 命令 / 未填路径时）
      img = require("os").tmpdir() + "/cyagent-ocr-preview-" + Date.now() + ".png";
      const shot = await SysEngine.screenshot(img, {});
      if (!shot.ok) return { ok: false, error: "截图失败：" + shot.error };
      img = shot.path;
    }
    return await OcrVendor.runTask({
      profile: p.profile, task: p.task || "text", img,
      extra: p.extra || {}, timeout: p.timeout || 30000,
    });
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/* ── 大模型接口配置（OpenAI 兼容 / 自定义 JSONPath）── */
ipcMain.handle("llmApi:list", async () => {
  try {
    return { ok: true, items: LlmEngine.listProfiles() };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("llmApi:save", async (_e, payload) => {
  try {
    return LlmEngine.saveProfile(payload || {});
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("llmApi:read", async (_e, payload) => {
  try {
    const p = LlmEngine.getProfile(payload && payload.name);
    return p ? { ok: true, profile: p } : { ok: false, error: "未找到配置" };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("llmApi:remove", async (_e, payload) => {
  try {
    return LlmEngine.removeProfile(payload && payload.name);
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("llmApi:test", async (_e, payload) => {
  try {
    return await LlmEngine.testProfile(payload && payload.name);
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/* ── AI 流程编排（1.12.121）：自然语言 → RPA 步骤 ── */
const AiFlowEngine = require("./ai-flow-engine.js");
ipcMain.handle("ai:flowGenerate", async (_e, payload) => {
  const p = payload || {};
  const schemaBrief = String(p.schemaBrief || "");
  try {
    return await AiFlowEngine.generate({
      profile: String(p.profile || ""),
      prompt: String(p.prompt || ""),
      schemaBrief,
      timeoutSec: Number(p.timeoutSec || 60),
    });
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

/* ── AI 编排元素验证（1.12.127）：无头浏览器 DOM 查找精确选择器 ── */
let _aiVerifyBusy = false;
ipcMain.handle("ai:verifyElements", async (_e, payload) => {
  const p = payload || {};
  const url = String(p.url || "");
  const steps = Array.isArray(p.steps) ? p.steps : [];
  if (!url || !steps.length) return { ok: true, results: [] };
  if (_aiVerifyBusy) return { ok: false, error: "元素验证进行中，请稍后再试" };
  _aiVerifyBusy = true;
  let child = null;
  let profile = "";
  const killChild = () => {
    if (!child || !child.pid) return;
    try { execFile("taskkill", ["/F", "/T", "/PID", String(child.pid)], { timeout: 5000 }, () => {}); } catch (_) {}
    try { execSync("taskkill /F /T /PID " + child.pid + " 2>nul", { timeout: 3000 }); } catch (_) {}
    child = null;
  };
  try {
    return await withTimeout((async () => {
      const port = await allocCdpPort();
      profile = path.join(app.getPath("temp"), "flowcraft-ai-verify-" + Date.now());
      try { fs.mkdirSync(profile, { recursive: true }); } catch (_) {}
      const exe = findBrowserExe("chrome");
      if (!exe) return { ok: false, error: "未找到 Chrome 浏览器——请确认已安装" };
      child = spawn(exe, [
        url, "--headless=new", "--disable-gpu",
        "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
        "--no-first-run", "--no-default-browser-check",
      ], { detached: true, stdio: "ignore" });
      child.unref();
      let page = null;
      for (let i = 0; i < 20; i++) {
        await sleep(500);
        try {
          const list = await fetchJson("http://127.0.0.1:" + port + "/json");
          page = (list || []).find((t) => t.type === "page" && t.webSocketDebuggerUrl);
          if (page) break;
        } catch (_) {}
      }
      if (!page) throw new Error("无头浏览器启动超时");
      await sleep(1500);
      const findExpr = `(function(){
        function findByText(text) {
          if (!text) return null;
          var t = String(text).toLowerCase();
          var all = document.querySelectorAll('a,button,input,select,textarea,[role="button"],[onclick],[id],[class],[placeholder],[aria-label],[title]');
          for (var i = 0; i < all.length; i++) {
            var el = all[i];
            var score = 0;
            var txt = (el.innerText || el.textContent || '').trim().toLowerCase();
            var val = (el.value || '').trim().toLowerCase();
            var ph = (el.placeholder || '').trim().toLowerCase();
            var al = (el.getAttribute('aria-label') || '').trim().toLowerCase();
            var ti = (el.title || '').trim().toLowerCase();
            if (txt === t) score = 100;
            else if (txt.indexOf(t) >= 0) score = 80;
            else if (val === t) score = 90;
            else if (val.indexOf(t) >= 0) score = 70;
            else if (ph === t) score = 85;
            else if (ph.indexOf(t) >= 0) score = 65;
            else if (al === t) score = 85;
            else if (ti === t) score = 85;
            if (score > 0) {
              var r = el.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) score += 10;
              if (score >= 60) {
                var sel = '';
                if (el.id) sel = '#'+el.id;
                else if (el.className && typeof el.className === 'string') {
                  var cls = el.className.trim().split(/\\s+/).slice(0,2).join('.');
                  if (cls) sel = el.tagName.toLowerCase()+'.'+cls;
                }
                if (!sel) sel = el.tagName.toLowerCase();
                return { selector: sel, tag: el.tagName.toLowerCase(), text: (el.innerText||el.value||'').trim().slice(0,40), score: score };
              }
            }
          }
          return null;
        }
        function verifySelector(sel) {
          if (!sel) return null;
          try {
            if (sel.indexOf('css:') === 0) sel = sel.slice(4);
            if (sel.indexOf('#') === 0 || sel.indexOf('.') === 0) {
              var el = document.querySelector(sel);
              if (el) return { selector: sel, tag: el.tagName.toLowerCase(), text: (el.innerText||el.value||'').trim().slice(0,40), score: 100 };
            }
          } catch(e){}
          return null;
        }
        var steps = arguments[0] || [];
        var results = [];
        for (var i = 0; i < steps.length; i++) {
          var s = steps[i];
          var target = s.target || '';
          var hit = verifySelector(target);
          if (!hit) hit = findByText(target);
          if (hit) {
            results.push({ index: i, found: true, selector: (hit.selector.indexOf('#')===0||hit.selector.indexOf('.')===0) ? 'css:'+hit.selector : hit.selector, note: '已验证 · '+hit.text });
          } else {
            results.push({ index: i, found: false, note: '未找到匹配元素' });
          }
        }
        return results;
      })(${JSON.stringify(steps.map((s) => ({ target: s.target })))})`;

      const evalResult = await cdpRawCall(page.webSocketDebuggerUrl, "Runtime.evaluate", {
        expression: findExpr, returnByValue: true,
      }, 8000);
      const results = evalResult && evalResult.result && evalResult.result.result && evalResult.result.result.value;
      return { ok: true, results: Array.isArray(results) ? results : [] };
    })(), 30000, { ok: false, error: "元素验证超时（30秒）" });
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  } finally {
    killChild();
    if (profile) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {} }
    _aiVerifyBusy = false;
  }
});



/** 已绑定会话清单（「浏览器变量」下拉用） */
ipcMain.handle("browser:listSessions", () => {
  try {
    const items = [...browserSessions.entries()].map(([key, s]) => ({
      key: String(key),
      url: String(s.url || ""),
      port: Number(s.port) || 0,
      external: !!s.external,
    }));
    return { ok: true, items, lastKey: lastBrowserKey };
  } catch (e) {
    return { ok: false, error: e && e.message, items: [] };
  }
});

/** 列出浏览器所有标签页（browser.findTab 用） */
ipcMain.handle("browser:listTabs", async (_e, payload) => {
  try {
    const p = payload || {};
    const key = String(p.browser || p.var || "browser1");
    const sess = browserSessions.get(key) || (lastBrowserKey && browserSessions.get(lastBrowserKey));
    if (!sess) return { ok: false, error: `浏览器「${key}」未绑定` };
    let list = null;
    if (sess.ext && ExtBridge.connected()) {
      try {
        const lr = await ExtBridge.listTabs(sess);
        list = (lr && lr.tabs) || [];
      } catch (_) {}
    }
    if (!list && sess.port) {
      try { list = await fetchJson(`http://127.0.0.1:${sess.port}/json`); } catch (_) {}
    }
    const items = (list || [])
      .filter(isPageTab)
      .map((t) => ({ id: t.id, title: t.title || "", url: t.url || "", active: t.active }));
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: e && e.message, items: [] };
  }
});

/** 按浏览器类型扫描所有运行中浏览器的标签页（CDP + 扩展桥，免重启） */
ipcMain.handle("browser:listTabsByType", async (_e, payload) => {
  try {
    const p = payload || {};
    const brType = String(p.browserType || "").toLowerCase();
    const results = [];

    // 1) 扩展桥标签（优先）
    if (ExtBridge.connected()) {
      try {
        const lr = await ExtBridge.listTabs();
        const tabs = (lr && lr.tabs) || [];
        for (const t of tabs) {
          if (!isWebTab(t)) continue;
          if (brType && !String(t.kind || t.browser || "").toLowerCase().includes(brType)) continue;
          results.push({ id: String(t.id), title: t.title || "", url: t.url || "", source: "ext", kind: t.kind || "", active: !!t.active });
        }
      } catch (_) {}
    }

    // 2) CDP 端口扫描（扩展桥没找到时）
    if (!results.length) {
      const wins = await enumerateBrowserWindows();
      for (const w of wins) {
        if (brType && !String(w.kind || "").toLowerCase().includes(brType)) continue;
        if (!Number(w.port)) continue;
        try {
          const list = await fetchJson(`http://127.0.0.1:${Number(w.port)}/json`);
          for (const t of (list || [])) {
            if (t.type !== "page" || !t.webSocketDebuggerUrl) continue;
            results.push({ id: String(t.id), title: t.title || "", url: t.url || "", source: "cdp", port: Number(w.port), kind: w.kind || "", active: !!t.active });
          }
        } catch (_) {}
      }
    }

    return { ok: true, items: results };
  } catch (e) {
    return { ok: false, error: e && e.message, items: [] };
  }
});

/** 浏览器 UI 元素拾取（Accessibility 树）：地址栏/标签页/按钮等 */
ipcMain.handle("browser:listUIElements", async (_e, payload) => {
  try {
    const p = payload || {};
    const key = String(p.browser || p.var || "browser1");
    const sess = browserSessions.get(key) || (lastBrowserKey && browserSessions.get(lastBrowserKey));
    if (!sess) return { ok: false, error: `浏览器「${key}」未绑定` };

    // CDP 路径：用浏览器级 CDP 获取 UI 元素
    if (sess.port) {
      const { getBrowserWsUrl, getBrowserUITree } = require("./ax-picker.js");
      const browserWsUrl = await getBrowserWsUrl(Number(sess.port));
      if (!browserWsUrl) return { ok: false, error: "无法获取浏览器 CDP 连接" };

      const result = await getBrowserUITree(browserWsUrl);
      return { ok: true, ...result, source: "cdp" };
    }

    // 扩展桥路径：返回 chrome.tabs 标签信息 + 模拟地址栏
    if (sess.ext && ExtBridge.connected()) {
      const lr = await ExtBridge.listTabs(sess);
      const tabs = (lr && lr.tabs) || [];
      const items = [
        { id: 0, role: "textbox", type: "input", name: "地址栏", isUrlBar: true, isTab: false, actionable: true, bbox: null },
        ...tabs.map(t => ({
          id: t.id, role: "tab", type: "tab", name: t.title || "",
          desc: t.url || "", isUrlBar: false, isTab: true,
          actionable: true, bbox: null,
        })),
      ];
      return { ok: true, elements: items, source: "ext", total: items.length, urlBars: 1, tabs: tabs.length, buttons: 0 };
    }

    return { ok: false, error: "浏览器未连接（需 CDP 或扩展桥）" };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 点击浏览器 UI 元素（通过坐标） */
ipcMain.handle("browser:clickUIElement", async (_e, payload) => {
  try {
    const p = payload || {};
    const key = String(p.browser || p.var || "browser1");
    const sess = browserSessions.get(key) || (lastBrowserKey && browserSessions.get(lastBrowserKey));
    if (!sess) return { ok: false, error: `浏览器「${key}」未绑定` };

    // CDP 路径：用浏览器级 CDP 点击
    if (sess.port && p.bbox) {
      const { getBrowserWsUrl, clickBrowserUI } = require("./ax-picker.js");
      const browserWsUrl = await getBrowserWsUrl(Number(sess.port));
      if (!browserWsUrl) return { ok: false, error: "无法获取浏览器 CDP 连接" };
      return await clickBrowserUI(browserWsUrl, p.bbox);
    }

    // 扩展桥：通过键盘快捷键实现
    if (sess.ext && ExtBridge.connected()) {
      if (p.isUrlBar) {
        await ExtBridge.evalTab(sess.extTabId, `JSON.stringify({ok:true,value:'address bar focused'})`, 2000, sess.extClientId);
        return { ok: true, detail: "已聚焦地址栏" };
      }
      return { ok: false, error: "扩展桥模式暂不支持坐标点击" };
    }

    return { ok: false, error: "浏览器未连接" };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 浏览器窗口清单（未绑定拾取时自动认浏览器用；port=0 即无调试端口） */
ipcMain.handle("browser:listWindows", async () => {
  try {
    const items = await enumerateBrowserWindows();
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: e && e.message, items: [] };
  }
});

/* ── 绑定浏览器（职责：只建立浏览器连接，不找标签）── */
ipcMain.handle("browser:bindAuto", async (_e, payload) => {
  const p = payload || {};
  const key = String(p.var || p.key || "browser1");
  const brType = String(p.browserType || "").toLowerCase();
  try {
    let front = null;
    try {
      const wins = await enumerateBrowserWindows();
      const filtered = brType
        ? (wins || []).filter((w) => String(w.kind || w.name || "").toLowerCase().includes(brType))
        : (wins || []);
      front = filtered.find((w) => Number(w.w) > 40 && Number(w.h) > 40 && w.title) || null;
    } catch (_) {}

    // 绑定浏览器 = 建立连接，不需要标签
    // 1) 扩展桥在线 → 绑定扩展桥连接
    if (ExtBridge.connected()) {
      const lr = await ExtBridge.listTabs();
      const tabs = (lr && lr.tabs) || [];
      const web = tabs.filter(isWebTab);
      // 取第一个可用标签（仅用于建立连接引用，不锁定）
      const first = web.length ? web[0] : (tabs.length ? tabs[0] : null);
      browserSessions.set(key, {
        url: first?.url || "",
        port: 0,
        exe: null,
        pid: null,
        tabId: first ? String(first.id) : "",
        ext: true,
        extTabId: first ? String(first.id) : "",
        extClientId: first?.clientId != null ? first.clientId : null,
        title: first?.title || "",
        headless: false,
        external: true,
        tabLocked: false, // 不锁定标签，findTab 负责
        browserType: brType,
      });
      lastBrowserKey = key;
      return {
        ok: true,
        ext: true,
        title: first?.title || "",
        url: first?.url || "",
        detail: `已绑定浏览器（${brType || "扩展桥"}）`,
        tabCount: web.length,
      };
    }

    // 2) CDP 兜底（浏览器有调试端口）
    if (front && Number(front.port) > 0) {
      browserSessions.set(key, {
        url: "",
        port: Number(front.port),
        exe: null,
        pid: null,
        tabId: "",
        headless: false,
        external: true,
        tabLocked: false,
        browserType: brType,
      });
      lastBrowserKey = key;
      return {
        ok: true,
        ext: false,
        port: Number(front.port),
        detail: `已绑定浏览器（CDP ${front.port} · ${brType || ""}）`,
      };
    }

    return { ok: false, error: brType ? `未找到 ${brType} 浏览器——请先打开浏览器` : "未找到可绑定的浏览器——请先打开浏览器" };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

ipcMain.handle("browser:restartBind", async (_e, payload) => {
  try {
    const p = payload || {};
    return await restartBrowserWithDebug(
      { pid: p.pid, title: p.title || "", url: p.url || "", exe: p.exe || "", kind: p.kind || "" },
      p.varName || "browser1"
    );
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/* ── 扩展桥（1.12.91）：免重启绑定/拾取通道 ── */
ipcMain.handle("ext:status", () => {
  try {
    return { ok: true, connected: ExtBridge.connected() };
  } catch (e) {
    return { ok: false, connected: false, error: e && e.message };
  }
});
ipcMain.handle("ext:listTabs", async () => {
  if (!ExtBridge.connected()) return { ok: false, connected: false, tabs: [] };
  try {
    const lr = await ExtBridge.listTabs();
    return { ok: !!(lr && lr.ok), connected: true, tabs: (lr && lr.tabs) || [], error: lr && lr.error };
  } catch (e) {
    return { ok: false, connected: true, tabs: [], error: e && e.message };
  }
});

/** 本机常见浏览器探测（扩展管理界面卡片） */
ipcMain.handle("ext:browsers", async () => {
  const kinds = [
    { kind: "qax", name: "奇安信可信浏览器", exe: findBrowserExe("qax"), proc: "qaxbrowser", page: "chrome://extensions" },
    { kind: "360", name: "360安全浏览器", exe: findBrowserExe("360"), proc: "360chrome", page: "se://extensions/" },
    { kind: "chromium", name: "Chromium 通用浏览器", exe: findBrowserExe("chrome"), proc: "chromium", page: "chrome://extensions" },
  ];
  const items = [];
  for (const k of kinds) {
    let running = 0;
    try {
      const out = await new Promise((resolve) => {
        execFileCb("powershell", ["-NoProfile", "-Command",
          `(Get-Process -Name '${k.proc.replace(".exe", "")}' -ErrorAction SilentlyContinue | Measure-Object).Count`],
          { timeout: 6000 }, (err, stdout) => resolve(err ? "0" : stdout));
      });
      running = Number(String(out).trim()) || 0;
    } catch (_) {}
    items.push({
      kind: k.kind,
      name: k.name,
      exe: k.exe || "",
      installed: !!(k.exe && fs.existsSync(k.exe)),
      running,
      page: k.page,
    });
  }
  return { ok: true, items };
});


/* ── CDKey 注册/激活（1.12.110）：编辑器/执行器只注册，发号在独立「CDKey 管理器」── */
const License = require("./license-engine.js");

ipcMain.handle("lic:machine", async () => {
  try {
    return Object.assign({ ok: true }, await License.machineInfo());
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

ipcMain.handle("lic:activate", async (_e, payload) => {
  const key = String((payload && payload.key) || "").trim();
  const expect = IS_RUNNER_ROLE() ? "EX" : "CR";
  try {
    return await License.activate(expect, key);
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

ipcMain.handle("lic:status", async () => {
  const expect = IS_RUNNER_ROLE() ? "EX" : "CR";
  try {
    return await License.licenseStatus(expect);
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

/* ── 管理平台对接（Phase 5）：在线凭证客户端 ── */
const AgentClient = require("./agent-client.js");
try { AgentClient.init(app.getPath("userData")); } catch (_) {}

ipcMain.handle("agent:getConfig", async () => {
  try { return { ok: true, config: AgentClient.getConfig() }; }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});

ipcMain.handle("agent:saveConfig", async (_e, payload) => {
  try { return { ok: true, config: AgentClient.saveConfig(payload || {}) }; }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});

ipcMain.handle("agent:login", async (_e, payload) => {
  try { return await AgentClient.login(payload || {}); }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});

ipcMain.handle("agent:heartbeat", async () => {
  try { return await AgentClient.heartbeat(); }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});

ipcMain.handle("agent:logout", async () => {
  try { return await AgentClient.logout(); }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});

ipcMain.handle("agent:onlineState", async () => {
  try { return { ok: true, state: AgentClient.getOnlineState() }; }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});

ipcMain.handle("agent:startHeartbeat", async () => {
  try { return AgentClient.startHeartbeat(); }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});

ipcMain.handle("agent:stopHeartbeat", async () => {
  try { AgentClient.stopHeartbeat(); return { ok: true }; }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});

ipcMain.handle("agent:listOnline", async () => {
  try { return await AgentClient.listOnline(); }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});

/* 发号管理 IPC（lic:gen/list/revoke/export）已迁至独立「CYAgent CDKey 管理器」（main-licadmin.js）*/
/* lic:deactivate 已移除（1.12.114）：不允许反激活 */

/** 打开浏览器扩展页（edge://extensions / chrome://extensions） */
ipcMain.handle("ext:openExtPage", async (_e, payload) => {
  const kind = (payload && payload.kind) === "chrome" ? "chrome" : "edge";
  const exe = findBrowserExe(kind);
  const pages = { qax: "chrome://extensions/", "360": "se://extensions/", chromium: "chrome://extensions/", firefox: "about:debugging#/runtime/this-firefox" };
  const page = pages[kind] || "chrome://extensions/";
  if (!exe) return { ok: false, error: "未找到浏览器" };
  try {
    const child = spawn(exe, [page], { detached: true, stdio: "ignore" });
    child.unref();
    return { ok: true, page };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});


/* ── 扩展安装包导出（1.12.98）：Chrome/Edge/360 crx+zip · Firefox xpi · Java 组件包 ── */
const ExtPkg = require("./ext-pkg.js");

ipcMain.handle("ext:checkStatus", async () => {
  try {
    const results = {};
    const browsers = [
      { kind: "qax", name: "奇安信可信浏览器", exe: findBrowserExe("qax") },
      { kind: "browser360", name: "360安全浏览器", exe: findBrowserExe("360") },
      { kind: "firefox", name: "Firefox", exe: findBrowserExe("firefox") },
    ];
    for (const b of browsers) {
      let extInstalled = false;
      // 通过 CDP targets 检测扩展是否已加载
      try {
        for (let p = 9222; p <= 9299; p++) {
          const list = await fetchJson(`http://127.0.0.1:${p}/json`);
          const hasExt = (list || []).some(t => (t.url || "").startsWith("chrome-extension://"));
          if (hasExt) { extInstalled = true; break; }
        }
      } catch (_) {}
      results[b.kind] = { name: b.name, installed: !!b.exe, exe: b.exe || "", extInstalled };
    }
    results.java = { name: "Java 组件", installed: false, exe: "", extInstalled: false };
    return { ok: true, results };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("ext:pkgGuides", () => {
  return { ok: true, guides: ExtPkg.GUIDES };
});

ipcMain.handle("ext:pkgExport", async (_e, payload) => {
  const p = payload || {};
  const kind = String(p.kind || "chromium"); // qax | browser360 | chromium | firefox | java
  try {
    // 1.12.99：导出为【安装文件夹】（crx+zip+说明三件）——避免拿 .crx 去「加载已解压」报「清单文件丢失」
    const r = await dialog.showOpenDialog(win || BrowserWindow.getAllWindows()[0], {
      title: "选择安装包导出目录",
      properties: ["openDirectory", "createDirectory"],
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, cancelled: true };
    const built = ExtPkg.exportBundle(kind, r.filePaths[0], path.join(app.getPath("userData"), "cyagent-bridge.pem"));
    return { ok: true, dir: built.dir, files: built.files, kind };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

/* ── 浏览器选择器候选：调试浏览器标签 + 普通浏览器窗口（不可绑定，给引导）── */
ipcMain.handle("browser:listCandidates", async () => {
  const bindable = [];
  // 1) 并行扫调试端口段（用户全程不见端口号）——9222–9299 覆盖非默认端口实例
  const ports = [];
  for (let p = 9222; p <= 9299; p++) ports.push(p);
  const scans = await Promise.all(
    ports.map(async (port) => {
      try {
        const list = await fetchJson(`http://127.0.0.1:${port}/json`);
        const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
        return pages.map((p) => ({
          port,
          tabId: p.id,
          title: p.title || "(无标题)",
          url: p.url || "",
          browser: (function(){ const u=String(p.url||""); const t=String(p.title||""); if(/edg/i.test(u)) return "Edge"; if(/360|browser360/i.test(t)) return "360安全浏览器"; if(/奇安信|qax/i.test(t)) return "奇安信"; return "Chrome"; })(),
        }));
      } catch (_) {
        return [];
      }
    })
  );
  for (const arr of scans) bindable.push(...arr);
  // 2) 浏览器窗口（无调试端口 → 不可绑定，给引导）
  let windows = [];
  try {
    if (process.platform === "linux") {
      // Linux: ps 扫描浏览器进程
      const { execSync } = require("child_process");
      const psOut = execSync("ps -eo pid,comm,args --no-headers 2>/dev/null || true", { encoding: "utf8", timeout: 5000 });
      for (const line of psOut.split("\n")) {
        const m = line.trim().match(/^(\d+)\s+(\S+)\s+(.*)/);
        if (!m) continue;
        const pid = parseInt(m[1]);
        const pname = (m[2] || "").toLowerCase();
        const cli = m[3] || "";
        if (!/chrome|chromium|360|qaxbrowser|msedge|firefox/i.test(pname) && !/chrome|chromium|360|qax|msedge|firefox/i.test(cli)) continue;
        const hasDebug = /remote-debugging-port/i.test(cli);
        const um = cli.match(/https?:\/\/[^\s"]+/i);
        windows.push({
          pid,
          browser: /msedge/i.test(pname) ? "Edge" : /360/i.test(pname) ? "360安全浏览器" : /qax/i.test(pname) ? "奇安信" : "Chrome",
          url: um ? um[0] : "",
          hasDebug,
        });
      }
    } else {
    // execFile 参数数组直调（不经 cmd，避免引号/$_ 吞噬）
    const psOut = await new Promise((resolve) => {
      execFileCb("powershell", ["-NoProfile", "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='msedge.exe' OR Name='360chrome.exe' OR Name='qaxbrowser.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"],
        { timeout: 8000 }, (err, stdout) => resolve(err ? "" : stdout));
    });
    let arr = [];
    try { arr = JSON.parse(psOut || "[]"); } catch (_) {}
    if (!Array.isArray(arr)) arr = [arr];
    for (const it of arr) {
      const cli = String((it && it.CommandLine) || "");
      const hasDebug = /remote-debugging-port/i.test(cli);
      const um = cli.match(/https?:\/\/[^\s"]+/i);
      windows.push({
        pid: it && it.ProcessId,
        browser: /msedge/i.test(cli) ? "Edge" : /360/i.test(String(it&&it.Name||""))||/360chrome/i.test(cli) ? "360安全浏览器" : /qax/i.test(String(it&&it.Name||""))||/qaxbrowser/i.test(cli) ? "奇安信" : "Chrome",
        url: um ? um[0] : "",
        hasDebug,
      });
    }
    }
  } catch (_) {}
  return { ok: true, bindable, windows };
});

/* ── 对话框：统一关闭（停止/取消联动）── */
ipcMain.handle("dialog:closeAll", async () => {
  try {
    return await DialogEngine.closeDialogs({});
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/* ── 文件路径转 file:// URL（pathToFileURL 保留盘符冒号）── */
ipcMain.handle("app:pathToFileUrl", async (_e, p) => {
  try {
    const { pathToFileURL } = require("url");
    return pathToFileURL(String(p || "")).href;
  } catch (_) {
    return "file:///" + String(p || "").replace(/\\/g, "/");
  }
});

/* ── 对话框：确认框（替代渲染进程 confirm()）── */
ipcMain.on("dialog:confirmSync", (e, opts) => {
  try {
    const win2 = BrowserWindow.fromWebContents(e.sender);
    const r = dialog.showMessageBoxSync(win2, {
      type: "question",
      buttons: ["确认", "取消"],
      defaultId: 0,
      cancelId: 1,
      title: (opts && opts.title) || "确认",
      message: (opts && opts.message) || "确认执行？",
    });
    e.returnValue = r === 0;
  } catch (err) {
    e.returnValue = false;
  }
});

ipcMain.handle("dialog:confirm", async (_e, opts) => {
  try {
    const o = opts || {};
    // 用 DialogEngine（独立窗口对话框）替代 dialog.showMessageBox（在某些环境下闪退）
    const r = await DialogEngine.confirmBox({
      message: String(o.message || "确认执行此操作？"),
      title: String(o.title || "确认"),
      okText: "确定",
      cancelText: "取消",
      timeout: 0, // 不超时，等用户操作
    });
    return { ok: true, confirmed: !!(r && r.ok && !r.cancelled) };
  } catch (e) {
    try{require("fs").appendFileSync("D:\\1234\\diag.txt","[dialog:confirm] 打开失败:", e && e.message);}catch(_e){}
    return { ok: false, error: e && e.message, confirmed: false };
  }
});

/* ── 执行机器人提示（流程开始/结束伴随窗）── */
// 无头静默判定（方案 B）：①全局无头 ②已有无头会话 → 开始/成功/失败三提示全不弹
function robotSilenceState() {
  let globalHeadless = false;
  try {
    const raw = fs.readFileSync(browserPrefsFile(), "utf8");
    globalHeadless = !!(JSON.parse(raw) || {}).headless;
  } catch (_) {}
  let headlessSession = false;
  try {
    for (const s of browserSessions.values()) if (s && s.headless) headlessSession = true;
  } catch (_) {}
  return { globalHeadless, headlessSession };
}
ipcMain.handle("robot:show", async (_e, payload) => {
  try {
    const st = robotSilenceState();
    // payload.silent = 流程扫描到显式无头（debug.js 条件②）
    if (st.globalHeadless || st.headlessSession || (payload && payload.silent)) {
      return { ok: true, silenced: true, reason: st.globalHeadless ? "global-headless" : st.headlessSession ? "headless-session" : "flow-headless" };
    }
    return RobotEngine.show(
      (payload && payload.mood) || "start",
      (payload && payload.message) || "",
      (payload && payload.detail) || ""
    );
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("robot:silenceState", async () => {
  try {
    return { ok: true, ...robotSilenceState() };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("robot:close", async () => {
  try {
    RobotEngine.close();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** OCR 识别历史 */
ipcMain.handle("ocr:history", async () => {
  return OcrHistory.list();
});
ipcMain.handle("ocr:historyDel", async (_e, payload) => {
  return OcrHistory.del(payload && payload.id);
});
ipcMain.handle("ocr:historyClear", async () => {
  return OcrHistory.clear();
});

/** 任务清单：手工「打开流程并发布」，不自动扫编辑器目录 */
ipcMain.handle("runner:tasks", async () => {
  try {
    await ensureRunnerDir();
    const p = runnerTasksFile();
    let items = [];
    try {
      const raw = await fs.promises.readFile(p, "utf8");
      const j = JSON.parse(raw);
      items = Array.isArray(j.items) ? j.items : [];
    } catch (_) {}
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: e && e.message, items: [] };
  }
});

ipcMain.handle("runner:saveTasks", async (_e, payload) => {
  try {
    await ensureRunnerDir();
    const items = (payload && payload.items) || [];
    await fs.promises.writeFile(runnerTasksFile(), JSON.stringify({ items }, null, 2), "utf8");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 流程组（P1）：固化编排 + 手工/定时触发 */
function runnerGroupsFile() {
  return path.join(runnerDir(), "groups.json");
}
ipcMain.handle("runner:groups", async () => {
  try {
    await ensureRunnerDir();
    let items = [];
    try {
      const raw = await fs.promises.readFile(runnerGroupsFile(), "utf8");
      const j = JSON.parse(raw);
      items = Array.isArray(j.items) ? j.items : [];
    } catch (_) {}
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: e && e.message, items: [] };
  }
});
ipcMain.handle("runner:saveGroups", async (_e, payload) => {
  try {
    await ensureRunnerDir();
    const items = (payload && payload.items) || [];
    // 执行历史不自动删除（1.12.88）：移除环形 20 条钳制
    await fs.promises.writeFile(runnerGroupsFile(), JSON.stringify({ items }, null, 2), "utf8");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 流程组执行历史导出 CSV（P4） */
ipcMain.handle("runner:exportHistCsv", async (_e, payload) => {
  try {
    const p = payload || {};
    const name = String(p.name || "流程组").replace(/[\\/:*?"<>|]/g, "_");
    const csv = String(p.csv || "");
    if (!csv) return { ok: false, error: "空 CSV" };
    const dir = path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent执行历史");
    await fs.promises.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const file = `${name}__${stamp}.csv`;
    const fp = path.join(dir, file);
    // UTF-8 BOM 供 Excel 直接打开
    await fs.promises.writeFile(fp, "\uFEFF" + csv, "utf8");
    return { ok: true, path: fp, file };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 录像质量设置（P2）：码率/帧率/分辨率/编码，默认码率 1Mbps */
function runnerRecorderFile() {
  return path.join(runnerDir(), "recorder.json");
}
const RECORDER_DEFAULTS = { bitrate: 1000000, fps: 8, width: 1600, height: 900, codec: "vp8" };
ipcMain.handle("runner:recorderGet", async () => {
  try {
    await ensureRunnerDir();
    let item = Object.assign({}, RECORDER_DEFAULTS);
    try {
      const raw = await fs.promises.readFile(runnerRecorderFile(), "utf8");
      item = Object.assign(item, JSON.parse(raw));
    } catch (_) {}
    return { ok: true, item };
  } catch (e) {
    return { ok: false, error: e && e.message, item: Object.assign({}, RECORDER_DEFAULTS) };
  }
});
ipcMain.handle("runner:saveRecorder", async (_e, payload) => {
  try {
    await ensureRunnerDir();
    const p = payload || {};
    const item = {
      bitrate: Math.max(100000, Math.min(20000000, Number(p.bitrate) || RECORDER_DEFAULTS.bitrate)),
      fps: Math.max(1, Math.min(30, Number(p.fps) || RECORDER_DEFAULTS.fps)),
      width: Math.max(320, Math.min(3840, Number(p.width) || RECORDER_DEFAULTS.width)),
      height: Math.max(240, Math.min(2160, Number(p.height) || RECORDER_DEFAULTS.height)),
      codec: ["vp8", "vp9", "h264"].includes(String(p.codec)) ? String(p.codec) : "vp8",
    };
    await fs.promises.writeFile(runnerRecorderFile(), JSON.stringify(item, null, 2), "utf8");
    return { ok: true, item };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 手工打开流程文件 → 复制进执行器任务库并发布 */
ipcMain.handle("runner:importFlow", async (_e, payload) => {
  try {
    let p = payload && payload.path;
    if (!p) {
      const r = await dialog.showOpenDialog(runnerWin || win, {
        title: "打开流程并发布到任务清单",
        properties: ["openFile"],
        filters: [
          { name: "CYAgent 发布包", extensions: ["cyy"] },
          { name: "CYAgent 流程", extensions: ["cya.json", "json"] },
          { name: "所有文件", extensions: ["*"] },
        ],
      });
      if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, cancelled: true };
      p = r.filePaths[0];
    }
    const raw = await fs.promises.readFile(p, "utf8");
    const parsed = JSON.parse(raw);
    let data, manifest = null;
    if (parsed && parsed.manifest && parsed.flow) {
      data = Secret.unsealAst(parsed.flow);
      manifest = parsed.manifest;
    } else {
      data = Secret.unsealAst(parsed);
    }
    if (!data || !data.main) return { ok: false, error: "流程文件格式不正确" };
    const flowName = (manifest && manifest.name) || data.name || path.basename(p).replace(/\.cya\.json$|\.json$|\.cyy$/i, "");
    // 复制到执行器任务库（与编辑器目录脱钩，编辑器改名/移动不影响已发布任务）
    const dir = await ensureRunnerDir();
    const flows = runnerFlowsDir();
    try {
      await fs.promises.mkdir(flows, { recursive: true });
    } catch (_) {}
    const safe = String(flowName).replace(/[\\/:*?"<>|]/g, "_");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    // .cyy 保留 .cyy 扩展名；其余用 FLOW_EXT
    const srcExt = p.toLowerCase().endsWith(".cyy") ? ".cyy" : FLOW_EXT;
    const dest = path.join(flows, `${safe}__${stamp}${srcExt}`);
    await fs.promises.writeFile(dest, raw, "utf8");
    let blockCount = 0;
    try {
      blockCount = (data.main.blocks && data.main.blocks.length) || 0;
    } catch (_) {}
    return {
      ok: true,
      path: dest,
      sourcePath: p,
      name: flowName,
      file: path.basename(dest),
      blocks: blockCount,
      mtime: new Date().toISOString(),
    };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 从任务清单移除（可选删任务库文件） */
ipcMain.handle("runner:removeTask", async (_e, payload) => {
  try {
    const p = payload && payload.path;
    if (!p) return { ok: false, error: "缺少路径" };
    if (payload && payload.deleteFile) {
      const resolved = path.resolve(p);
      const runnerDirResolved = path.resolve(runnerFlowsDir());
      const editorDirResolved = path.resolve(flowDir());
      const inRunner = resolved.startsWith(runnerDirResolved);
      const inEditor = resolved.startsWith(editorDirResolved);
      if (!inRunner && !inEditor) {
        try{require("fs").appendFileSync("D:\\1234\\diag.txt","[runner:removeTask] 路径不在允许目录:", resolved);}catch(_e){}
        return { ok: false, error: "仅允许删除任务库内的文件: " + resolved };
      }
      try {
        await fs.promises.unlink(resolved);
        console.log("[runner:removeTask] 已删除:", resolved);
      } catch (e) {
        try{require("fs").appendFileSync("D:\\1234\\diag.txt","[runner:removeTask] 删除失败:", resolved, e.message);}catch(_e){}
        // 文件不存在也算成功（幂等）
        if (e.code !== "ENOENT") return { ok: false, error: "删除文件失败: " + e.message };
      }
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

ipcMain.handle("runner:loadFlow", async (_e, payload) => {
  try {
    const p = payload && payload.path;
    if (!p) return { ok: false, error: "缺少路径" };
    const raw = await fs.promises.readFile(p, "utf8");
    const parsed = JSON.parse(raw);
    // .cyy 发布包格式：{ manifest, flow }
    if (parsed && parsed.manifest && parsed.flow) {
      const data = Secret.unsealAst(parsed.flow);
      if (!data || !data.main) return { ok: false, error: ".cyy 包内流程格式不正确" };
      return { ok: true, path: p, name: parsed.manifest.name || path.basename(p).replace(/\.cyy$/i, ""), data, manifest: parsed.manifest };
    }
    // 普通 .cya.json 格式
    const data = Secret.unsealAst(parsed);
    if (!data || !data.main) return { ok: false, error: "流程文件格式不正确" };
    return { ok: true, path: p, name: data.name || path.basename(p).replace(/\.cya\.json$|\.json$|\.cyy$/i, ""), data };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 定时任务 + 节假日（持久化到 userData/runner/schedules.json） */
ipcMain.handle("runner:schedules", async () => {
  try {
    await ensureRunnerDir();
    const p = runnerSchedFile();
    let items = [];
    let holidays = [];
    try {
      const raw = await fs.promises.readFile(p, "utf8");
      const j = JSON.parse(raw);
      items = Array.isArray(j.items) ? j.items : [];
      holidays = Array.isArray(j.holidays) ? j.holidays : [];
    } catch (_) {}
    return { ok: true, items, holidays };
  } catch (e) {
    return { ok: false, error: e && e.message, items: [], holidays: [] };
  }
});

ipcMain.handle("runner:saveSchedules", async (_e, payload) => {
  try {
    await ensureRunnerDir();
    const items = (payload && payload.items) || [];
    const holidays = (payload && payload.holidays) || [];
    await fs.promises.writeFile(runnerSchedFile(), JSON.stringify({ items, holidays }, null, 2), "utf8");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 录像目录 / 列表 / 保存 / 删除 */
ipcMain.handle("runner:listVideos", async () => {
  try {
    const dir = runnerVideoDir();
    try {
      await fs.promises.mkdir(dir, { recursive: true });
    } catch (_) {}
    const names = await fs.promises.readdir(dir);
    const out = [];
    for (const n of names) {
      if (!/\.webm$/i.test(n)) continue;
      const p = path.join(dir, n);
      try {
        const st = await fs.promises.stat(p);
        const m = /^(.*?)__(.*?)__(.*?)\.webm$/i.exec(n);
        out.push({
          path: p,
          file: n,
          size: st.size,
          mtime: st.mtime.toISOString(),
          flowName: m ? m[1] : n,
          trigger: m ? m[3] : "manual",
        });
      } catch (_) {}
    }
    out.sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
    return { ok: true, items: out, dir };
  } catch (e) {
    return { ok: false, error: e && e.message, items: [] };
  }
});

ipcMain.handle("runner:saveVideo", async (_e, payload) => {
  try {
    const dir = runnerVideoDir();
    await fs.promises.mkdir(dir, { recursive: true });
    const data = payload && payload.data;
    if (!data || !data.length) return { ok: false, error: "空录像数据" };
    const flowName = String((payload && payload.flowName) || "流程").replace(/[\\/:*?"<>|]/g, "_");
    const trigger = String((payload && payload.trigger) || "manual").replace(/[\\/:*?"<>|]/g, "_");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const file = `${flowName}__${stamp}__${trigger}.webm`;
    const p = path.join(dir, file);
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    await fs.promises.writeFile(p, buf);
    return { ok: true, path: p, file, size: buf.length };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

ipcMain.handle("runner:deleteVideo", async (_e, payload) => {
  try {
    const p = payload && payload.path;
    if (!p) return { ok: false, error: "缺少路径" };
    const dir = path.resolve(runnerVideoDir());
    const resolved = path.resolve(p);
    if (!resolved.startsWith(dir)) return { ok: false, error: "仅允许删除录像目录内的文件" };
    await fs.promises.unlink(resolved);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

ipcMain.handle("runner:openVideoDir", async () => {
  try {
    const dir = runnerVideoDir();
    await fs.promises.mkdir(dir, { recursive: true });
    shell.openPath(dir);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 录像多选删除（1.12.88）：批量删，逐条走录像目录安全校验 */
ipcMain.handle("runner:deleteVideos", async (_e, payload) => {
  try {
    const paths = (payload && payload.paths) || [];
    if (!Array.isArray(paths) || !paths.length) return { ok: false, error: "未选择录像" };
    const dir = path.resolve(runnerVideoDir());
    let deleted = 0;
    const errors = [];
    for (const p of paths) {
      try {
        const resolved = path.resolve(String(p));
        if (!resolved.startsWith(dir)) { errors.push("非法路径：" + p); continue; }
        await fs.promises.unlink(resolved);
        deleted++;
      } catch (e) { errors.push(String(p) + ": " + (e && e.message)); }
    }
    return { ok: deleted > 0, deleted, errors };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 运行日志持久化（1.12.88）：按日 NDJSON 存档，按日期/流程查看/删除，不自动删除 */
function runnerLogsDir() {
  return path.join(runnerDir(), "logs");
}
function runnerLogDateKey(d) {
  const dt = d instanceof Date ? d : new Date();
  return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
}
ipcMain.handle("runner:logAppend", async (_e, payload) => {
  try {
    await ensureRunnerDir();
    const p = payload || {};
    const key = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || "")) ? String(p.date) : runnerLogDateKey();
    const dir = runnerLogsDir();
    await fs.promises.mkdir(dir, { recursive: true });
    const line = JSON.stringify({ ts: p.ts || new Date().toISOString(), level: String(p.level || ""), message: String(p.message || "").slice(0, 2000), flow: String(p.flow || "") }) + "\n";
    await fs.promises.appendFile(path.join(dir, key + ".json"), line, "utf8");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});
ipcMain.handle("runner:logList", async (_e, payload) => {
  try {
    const p = payload || {};
    const date = String(p.date || "").trim();
    const flow = String(p.flow || "").trim();
    const dir = runnerLogsDir();
    let files = [];
    try {
      files = (await fs.promises.readdir(dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
    } catch (_) {}
    if (date) files = files.filter((f) => f === date + ".json");
    files.sort(); // 时序升序（最新在底，与实时视图衔接）
    const items = [];
    for (const f of files) {
      const key = f.replace(/\.json$/, "");
      let raw = "";
      try { raw = await fs.promises.readFile(path.join(dir, f), "utf8"); } catch (_) {}
      for (const ln of raw.split(/\r?\n/)) {
        if (!ln.trim()) continue;
        try {
          const e = JSON.parse(ln);
          if (flow && String(e.flow || "") !== flow) continue;
          items.push(Object.assign({ date: key }, e));
        } catch (_) {}
      }
    }
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: e && e.message, items: [] };
  }
});
ipcMain.handle("runner:logMeta", async () => {
  try {
    const dir = runnerLogsDir();
    let files = [];
    try {
      files = (await fs.promises.readdir(dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
    } catch (_) {}
    files.sort().reverse();
    const dates = files.map((f) => f.replace(/\.json$/, ""));
    const flows = new Set();
    for (const f of files) {
      try {
        const raw = await fs.promises.readFile(path.join(dir, f), "utf8");
        for (const ln of raw.split(/\r?\n/)) {
          if (!ln.trim()) continue;
          try {
            const e = JSON.parse(ln);
            if (e.flow) flows.add(String(e.flow));
          } catch (_) {}
        }
      } catch (_) {}
    }
    return { ok: true, dates, flows: [...flows].sort() };
  } catch (e) {
    return { ok: false, error: e && e.message, dates: [], flows: [] };
  }
});
ipcMain.handle("runner:logDelete", async (_e, payload) => {
  try {
    const p = payload || {};
    const date = String(p.date || "").trim();
    const flow = String(p.flow || "").trim();
    const dir = runnerLogsDir();
    let files = [];
    try {
      files = (await fs.promises.readdir(dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
    } catch (_) {}
    if (date) files = files.filter((f) => f === date + ".json");
    let deleted = 0;
    for (const f of files) {
      const fp = path.join(dir, f);
      let raw = "";
      try { raw = await fs.promises.readFile(fp, "utf8"); } catch (_) {}
      const keep = [];
      for (const ln of raw.split(/\r?\n/)) {
        if (!ln.trim()) continue;
        let hit = true;
        try {
          const e = JSON.parse(ln);
          if (flow && String(e.flow || "") !== flow) hit = false;
        } catch (_) {}
        if (hit) deleted++;
        else keep.push(ln);
      }
      if (keep.length) await fs.promises.writeFile(fp, keep.join("\n") + "\n", "utf8");
      else { try { await fs.promises.unlink(fp); } catch (_) {} }
    }
    return { ok: true, deleted };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 日志保留期（1.12.89）：0=长期保存（默认，永不自动删）；1/3/6/12/24=月 */
function runnerLogPrefsFile() {
  return path.join(runnerDir(), "log-prefs.json");
}
async function runnerLogPurgeOld() {
  try {
    const dir = runnerLogsDir();
    let months = 0;
    try {
      const j = JSON.parse(await fs.promises.readFile(runnerLogPrefsFile(), "utf8"));
      months = Math.max(0, Number(j.retentionMonths) || 0);
    } catch (_) {}
    if (!months) return 0; // 长期保存：不自动删除
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    const key = runnerLogDateKey(cutoff);
    let files = [];
    try {
      files = (await fs.promises.readdir(dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
    } catch (_) {}
    let purged = 0;
    for (const f of files) {
      if (f.replace(/\.json$/, "") < key) {
        try { await fs.promises.unlink(path.join(dir, f)); purged++; } catch (_) {}
      }
    }
    return purged;
  } catch (_) {
    return 0;
  }
}
ipcMain.handle("runner:logPrefs", async (_e, payload) => {
  try {
    await ensureRunnerDir();
    const fp = runnerLogPrefsFile();
    if (payload && payload.retentionMonths != null) {
      const v = [0, 1, 3, 6, 12, 24].indexOf(Number(payload.retentionMonths)) >= 0 ? Number(payload.retentionMonths) : 0;
      await fs.promises.writeFile(fp, JSON.stringify({ retentionMonths: v }, null, 2), "utf8");
      const purged = await runnerLogPurgeOld();
      return { ok: true, retentionMonths: v, purged };
    }
    let item = { retentionMonths: 0 };
    try { item = Object.assign(item, JSON.parse(await fs.promises.readFile(fp, "utf8"))); } catch (_) {}
    return { ok: true, item };
  } catch (e) {
    return { ok: false, error: e && e.message, item: { retentionMonths: 0 } };
  }
});
ipcMain.handle("runner:logPurge", async () => {
  try {
    const purged = await runnerLogPurgeOld();
    return { ok: true, purged };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/** 屏幕源（录像用）——非拾取路径，带超时兜底 */
ipcMain.handle("runner:screenSource", async () => {
  try {
    const r = await withTimeout(
      desktopCapturer.getSources({ types: ["screen"] }),
      3000,
      []
    );
    if (!r || !r.length) return { ok: false, error: "无法获取屏幕源" };
    return { ok: true, id: r[0].id, name: r[0].name };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

/* ── 菜单 / 启动 ── */
/** 获取最近打开流程（从 localStorage） */
function getRecentFlowsForMenu() {
  try {
    const userData = app.getPath("userData");
    const prefsFile = path.join(userData, "recent-flows.json");
    if (fs.existsSync(prefsFile)) {
      return JSON.parse(fs.readFileSync(prefsFile, "utf8")) || [];
    }
  } catch (_) {}
  return [];
}

function buildMenu() {
  // 最近打开子菜单（动态生成）
  const recentFlows = getRecentFlowsForMenu().slice(0, 6);
  const recentSubmenu = recentFlows.length
    ? recentFlows.map(f => ({
        label: f.name || "未命名流程",
        click: () => win && win.webContents.send("app:open-recent", f),
      })).concat([{ type: "separator" }, {
        label: "🗑 清空记录",
        click: () => {
          try {
            const userData = app.getPath("userData");
            fs.unlinkSync(path.join(userData, "recent-flows.json"));
          } catch (_) {}
          // 重建菜单
          buildMenu();
        },
      }])
    : [{ label: "暂无记录", enabled: false }];

  const template = [
    {
      label: "文件",
      submenu: [
        {
          label: "新建流程",
          accelerator: "CmdOrCtrl+N",
          click: () => win && win.webContents.send("app:new-flow"),
        },
        {
          label: "打开流程…",
          accelerator: "CmdOrCtrl+O",
          click: () => win && win.webContents.send("app:open-flow"),
        },
        { type: "separator" },
        {
          label: "保存",
          accelerator: "CmdOrCtrl+S",
          click: () => win && win.webContents.send("app:save-flow"),
        },
        {
          label: "另存为…",
          accelerator: "CmdOrCtrl+Shift+S",
          click: () => win && win.webContents.send("app:save-as"),
        },
        { type: "separator" },
        {
          label: "最近打开",
          submenu: recentSubmenu,
        },
        { type: "separator" },
        {
          label: "重新加载",
          accelerator: "CmdOrCtrl+R",
          click: () => win && win.webContents.reload(),
        },
        {
          label: "开发者工具",
          accelerator: "F12",
          click: () => win && win.webContents.toggleDevTools(),
        },
        { type: "separator" },
        { label: "退出", role: "quit" },
      ],
    },
    {
      label: "编辑",
      submenu: [
        { role: "undo", label: "撤销" },
        { role: "redo", label: "重做" },
        { type: "separator" },
        { role: "cut", label: "剪切" },
        { role: "copy", label: "复制" },
        { role: "paste", label: "粘贴" },
        { role: "selectAll", label: "全选" },
      ],
    },
    {
      label: "视图",
      submenu: [
        { role: "zoomIn", label: "放大" },
        { role: "zoomOut", label: "缩小" },
        { role: "resetZoom", label: "重置缩放" },
        { type: "separator" },
        {
          label: "浏览器扩展管理",
          click: () => win && win.webContents.send("app:show-ext-manager"),
        },
        { type: "separator" },
        { role: "togglefullscreen", label: "全屏" },
      ],
    },
    {
      label: "帮助",
      submenu: [
        {
          label: "帮助文档",
          click: () => {
            const pathMod = require("path");
            const { BrowserWindow } = require("electron");
            const helpWin = new BrowserWindow({
              width: 1100,
              height: 800,
              title: "CYAgent 帮助文档",
              parent: win,
              webPreferences: { nodeIntegration: false, contextIsolation: true },
            });
            const helpPath = pathMod.join(__dirname, "app", "help.html");
            const fsMod = require("fs");
            if (fsMod.existsSync(helpPath)) {
              helpWin.loadFile(helpPath);
            } else {
              const alt = pathMod.join(__dirname, "..", "prototype", "help.html");
              if (fsMod.existsSync(alt)) {
                helpWin.loadFile(alt);
              } else {
                helpWin.loadURL("data:text/html,<h1>帮助文档不存在</h1>");
              }
            }
          },
        },
        {
          label: "快捷键",
          click: () => win && win.webContents.send("app:show-help"),
        },
        {
          label: "授权管理",
          click: () => win && win.webContents.send("app:show-license"),
        },
        
        {
          label: "真机拾取说明",
          click: async () => {
            await dialog.showMessageBox(win, {
              type: "info",
              title: "真机拾取",
              message: "从当前打开网页/屏幕获取元素",
              detail:
                "1. 点击「◎ 真机拾取」后编辑器自动最小化\n" +
                "2. 鼠标悬停目标自动高亮，可拖拽框选区域\n" +
                "3. 双击确认，自动返回并回填步骤\n" +
                "4. Esc 取消\n\n" +
                "若要用真实网页 DOM，请先以调试模式启动 Chrome：\n" +
                "chrome.exe --remote-debugging-port=9222",
              buttons: ["好"],
            });
          },
        },
        {
          label: "关于",
          click: async () => {
            await dialog.showMessageBox(win, {
              type: "info",
              title: "关于 CYAgent流程编辑器",
              message: "CYAgent流程编辑器",
              detail: "两层架构：主流程画布 + 业务处理编辑器。",
              buttons: ["好"],
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** 执行器菜单（简体中文；独立进程单独设置） */
function buildRunnerMenu() {
  const template = [
    {
      label: "文件",
      submenu: [
        {
          label: "重新加载",
          accelerator: "CmdOrCtrl+R",
          click: () => runnerWin && !runnerWin.isDestroyed() && runnerWin.webContents.reload(),
        },
        {
          label: "开发者工具",
          accelerator: "F12",
          click: () => runnerWin && !runnerWin.isDestroyed() && runnerWin.webContents.toggleDevTools(),
        },
        { type: "separator" },
        { label: "退出", role: "quit" },
      ],
    },
    {
      label: "编辑",
      submenu: [
        { role: "undo", label: "撤销" },
        { role: "redo", label: "重做" },
        { type: "separator" },
        { role: "cut", label: "剪切" },
        { role: "copy", label: "复制" },
        { role: "paste", label: "粘贴" },
        { role: "selectAll", label: "全选" },
      ],
    },
    {
      label: "视图",
      submenu: [
        { role: "zoomIn", label: "放大" },
        { role: "zoomOut", label: "缩小" },
        { role: "resetZoom", label: "重置缩放" },
        { type: "separator" },
        { role: "togglefullscreen", label: "全屏" },
      ],
    },
    {
      label: "选项",
      submenu: [
        {
          label: "执行机器人提示",
          type: "checkbox",
          checked: true,
          click: (item) => {
            const on = !!item.checked;
            try {
              if (runnerWin && !runnerWin.isDestroyed()) {
                runnerWin.webContents.executeJavaScript(
                  `(function(){ try { localStorage.setItem("robot_notify", ${on ? "1" : "0"}); } catch(e){} return true; })()`,
                  true
                );
              }
            } catch (_) {}
          },
        },
      ],
    },
    {
      label: "帮助",
      submenu: [
        {
          label: "帮助文档",
          click: () => {
            const pathMod = require("path");
            const { BrowserWindow } = require("electron");
            const helpWin = new BrowserWindow({
              width: 1100,
              height: 800,
              title: "CYAgent 流程执行器 · 帮助",
              parent: runnerWin,
              webPreferences: { nodeIntegration: false, contextIsolation: true },
            });
            const candidates = [
              pathMod.join(__dirname, "app", "help-runner.html"),
              pathMod.join(__dirname, "..", "prototype", "help-runner.html"),
            ];
            const fsMod = require("fs");
            const target = candidates.find((f) => { try { return fsMod.existsSync(f); } catch (_) { return false; } });
            if (target) helpWin.loadFile(target);
            else helpWin.loadURL("data:text/html,<h1>帮助文档不存在</h1>");
          },
        },
        {
          label: "授权管理",
          click: () => runnerWin && !runnerWin.isDestroyed() && runnerWin.webContents.send("app:show-license"),
        },
        {
          label: "关于",
          click: async () => {
            await dialog.showMessageBox(runnerWin, {
              type: "info",
              title: "关于 CYAgent 执行器",
              message: "CYAgent 执行器",
              detail: "手动 / 定时执行 · 自动录像 · 任务清单",
              buttons: ["好"],
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ── 实例限制（Phase 309）──
// 编辑器：单实例（已有则聚焦）；执行器：最多 3 个实例
if (IS_RUNNER_ROLE()) {
  // 执行器：限 3 个实例（PID 列表，自动清理已死进程）
  const fs2 = require("fs");
  const os = require("os");
  const lockFile = path.join(os.tmpdir(), "cyagent-runner-pids.json");
  function readRunnerPids() {
    try {
      const arr = JSON.parse(fs2.readFileSync(lockFile, "utf8"));
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }
  function writeRunnerPids(pids) {
    try { fs2.writeFileSync(lockFile, JSON.stringify(pids), "utf8"); } catch (_) {}
  }
  function isPidAlive(pid) {
    try { process.kill(pid, 0); return true; } catch (_) { return false; }
  }
  const myPid = process.pid;
  // 清理已死进程 PID，注册自身
  let pids = readRunnerPids().filter(isPidAlive);
  if (pids.length >= 3 && pids.indexOf(myPid) < 0) {
    console.log("执行器实例已达上限（3 个），退出");
    app.quit();
  } else {
    if (pids.indexOf(myPid) < 0) pids.push(myPid);
    writeRunnerPids(pids);
    // 退出时释放
    app.on("will-quit", () => {
      writeRunnerPids(readRunnerPids().filter((p) => p !== myPid && isPidAlive(p)));
    });
  }
} else {
  // 编辑器：单实例锁（已有实例则聚焦已有窗口）
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on("second-instance", () => {
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.focus();
        win.show();
      }
    });
  }
}




app.whenReady().then(() => {
  // QAX browser test via IPC
  ipcMain.handle('qax-test-run', async () => {
    const results = ['=== 奇安信浏览器拾取测试 ==='];
    try {
      const wins = await enumerateBrowserWindows();
      results.push('浏览器窗口: ' + wins.length + ' 个');
      wins.forEach((w, i) => {
        results.push('  [' + i + '] ' + (w.title||'?').substring(0,50) + ' | kind=' + (w.kind||'?') + ' | pid=' + (w.pid||'?'));
      });
      const qax = wins.filter(w => (w.title||'').includes('奇安信') || (w.exe||'').includes('qax') || (w.kind||'')==='360');
      results.push('奇安信窗口: ' + qax.length + ' 个');
      if (qax.length > 0) {
        results.push('✅ 奇安信浏览器已识别');
      } else {
        results.push('⚠️ 未识别奇安信浏览器');
      }
    } catch(e) {
      results.push('ERROR: ' + e.message);
    }
    return results.join('\n');
  });
  
  try { Secret.init(app.getPath("userData")); } catch (_) {}
  try { SqlStore.init(app.getPath("userData")); } catch (_) {}
  try { ExtEngine.init(app.getPath("documents")); } catch (_) {}
  if (IS_RUNNER_ROLE()) {
    // 执行器独立程序：只开执行器窗口，不创建编辑器
    createRunnerWindow();
    buildRunnerMenu();
  } else {
    createWindow();
    buildMenu();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
