/* ═══════════════════════════════════════════════════════
   CDKey 管理器 · 独立桌面程序（与编辑器/执行器完全独立）
   职责：发号（CR/EX）· 列表 · 作废 · 导出 CSV · 机器码查询
   引擎：license-engine.js（与编辑器/执行器共用）
   ═══════════════════════════════════════════════════════ */
process.env.FC_ROLE = "licadmin";
const { app, BrowserWindow, ipcMain, Menu, dialog, shell } = require("electron");
// Linux ARM: fix GPU rendering
app.commandLine.appendSwitch("disable-gpu-compositing");
app.commandLine.appendSwitch("disable-gpu-sandbox");
app.commandLine.appendSwitch("no-zygote");
app.commandLine.appendSwitch("disable-dev-shm-usage");
const path = require("path");
const fs = require("fs");
const License = require("./license-engine.js");

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 860,
    height: 640,
    minWidth: 640,
    minHeight: 480,
    title: "CYAgent CDKey 管理器",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload-licadmin.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, "app", "lic-admin.html"));
  // Force repaint for Linux
  win.webContents.on('did-finish-load', () => {
    setTimeout(() => {
      win.webContents.executeJavaScript('document.body.style.display="block"').catch(()=>{});
    }, 500);
  });
  win.on("closed", () => { win = null; });
}

/* ── IPC：发号 / 列表 / 作废 / 导出 / 机器码 ── */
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
    return License.genBatch(product, p);
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

ipcMain.handle("lic:list", async (_e, payload) => {
  const p = payload || {};
  const product = p.product === "EX" ? "EX" : "CR";
  try {
    return License.listKeys(product);
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

ipcMain.handle("lic:revoke", async (_e, payload) => {
  const p = payload || {};
  const product = p.product === "EX" ? "EX" : "CR";
  try {
    return License.revokeKey(product, String(p.key || ""));
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

ipcMain.handle("lic:export", async (_e, payload) => {
  const p = payload || {};
  const product = p.product === "EX" ? "EX" : "CR";
  try {
    const r = License.exportCsv(product);
    if (r.ok && p.path) {
      fs.writeFileSync(String(p.path), r.csv, "utf8");
      return { ok: true, path: String(p.path), count: r.count };
    }
    if (r.ok && win) {
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: "导出 CSV",
        defaultPath: `CYAgent-${product}-激活码.csv`,
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (canceled || !filePath) return { ok: false, error: "已取消" };
      fs.writeFileSync(filePath, r.csv, "utf8");
      return { ok: true, path: filePath, count: r.count };
    }
    return r;
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

ipcMain.handle("lic:openRegDir", async () => {
  const dir = path.join(require("os").homedir(), "Documents", "CYAgent授权");
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  shell.openPath(dir);
  return { ok: true, dir };
});

/* ── 菜单 ── */
function buildMenu() {
  const tpl = [
    {
      label: "文件",
      submenu: [
        {
          label: "打开注册目录",
          click: () => {
            const dir = path.join(require("os").homedir(), "Documents", "CYAgent授权");
            try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
            shell.openPath(dir);
          },
        },
        { type: "separator" },
        { role: "quit", label: "退出" },
      ],
    },
    {
      label: "帮助",
      submenu: [
        {
          label: "关于",
          click: () => {
            dialog.showMessageBox(win, {
              type: "info",
              title: "关于 CYAgent CDKey 管理器",
              message: "CYAgent CDKey 管理器\n版本 " + app.getVersion(),
              detail: "发号 · 绑定 · 作废 · 导出\n编辑器（CR-）/ 执行器（EX-）双产品分离",
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

app.whenReady().then(() => {
  createWindow();
  buildMenu();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  app.quit();
});
