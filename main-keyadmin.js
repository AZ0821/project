/* CYAgent CDKey 管理器 · 独立入口（与编辑器/执行器互不调用）
 * 发号端：生成/列表/作废/导出 CR/EX 激活码（经 license-engine）
 */
process.env.FC_ROLE = "keyadmin";
const path = require("path");
const fs = require("fs");
const { app, BrowserWindow, Menu, ipcMain, dialog } = require("electron");
app.commandLine.appendSwitch("disable-gpu-compositing");
app.commandLine.appendSwitch("disable-gpu-sandbox");
app.commandLine.appendSwitch("no-zygote");
app.commandLine.appendSwitch("disable-dev-shm-usage");
const License = require("./license-engine.js");

let win = null;

/* ── 发号端 IPC（注册/激活归编辑器·执行器，此处只管发号）── */
ipcMain.handle("lic:machine", async () => {
  try {
    return Object.assign({ ok: true }, await License.machineInfo());
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});
ipcMain.handle("lic:gen", async (_e, payload) => {
  const p = payload || {};
  const product = p.product === "EX" ? "EX" : "CR";
  try {
    return License.genBatch(product, {
      count: p.count,
      expiry: p.expiry || null,
      bound: !!p.bound,
      machineDisplay: p.machineDisplay || "",
    });
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});
ipcMain.handle("lic:list", async (_e, payload) => {
  const product = (payload && payload.product) === "EX" ? "EX" : "CR";
  return License.listKeys(product);
});
ipcMain.handle("lic:revoke", async (_e, payload) => {
  const p = payload || {};
  const product = p.product === "EX" ? "EX" : "CR";
  return License.revokeKey(product, p.key);
});
ipcMain.handle("lic:export", async (_e, payload) => {
  const p = payload || {};
  const product = p.product === "EX" ? "EX" : "CR";
  try {
    const out = License.exportCsv(product);
    if (p.path) {
      fs.writeFileSync(String(p.path), out.csv, "utf8");
      return { ok: true, file: String(p.path), count: out.count };
    }
    const defName = `CYAgent-${product === "EX" ? "执行器" : "编辑器"}授权-${product}.csv`;
    const r = await dialog.showSaveDialog(win || BrowserWindow.getAllWindows()[0], {
      title: "导出激活码列表",
      defaultPath: defName,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
    fs.writeFileSync(r.filePath, out.csv, "utf8");
    return { ok: true, file: r.filePath, count: out.count };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

function createWindow() {
  win = new BrowserWindow({
    width: 920,
    height: 720,
    minWidth: 720,
    minHeight: 520,
    title: "CYAgent CDKey 管理器",
    icon: path.join(__dirname, "icon.ico"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, "..", "prototype", "keyadmin.html"));
  win.on("closed", () => { win = null; });
}

function buildMenu() {
  const template = [
    {
      label: "文件",
      submenu: [
        { label: "重新加载", accelerator: "CmdOrCtrl+R", click: () => win && win.webContents.reload() },
        { label: "开发者工具", accelerator: "F12", click: () => win && win.webContents.toggleDevTools() },
        { type: "separator" },
        { label: "退出", role: "quit" },
      ],
    },
    {
      label: "帮助",
      submenu: [
        {
          label: "关于",
          click: async () => {
            const { dialog } = require("electron");
            await dialog.showMessageBox(win, {
              type: "info",
              title: "关于 CYAgent CDKey 管理器",
              message: "CYAgent CDKey 管理器",
              detail: "发号端独立工具：生成/管理 CR（流程编辑器）与 EX（流程执行器）激活码。\n激活码绑定本机硬盘序列号，供编辑器/执行器注册使用。",
              buttons: ["好"],
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
