/* 启动应用并截图（主流程 / 业务处理编辑器 / 源码模式 / 调试） */
const { app, BrowserWindow } = require("electron");
const path = require("path");
const fs = require("fs");

const outDir = path.join(__dirname, "..", "release", "shots");
fs.mkdirSync(outDir, { recursive: true });

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: true,
    backgroundColor: "#0f1419",
    title: "FlowCraft RPA 设计器",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: false,
      spellcheck: false,
    },
  });

  const indexHtml = path.join(__dirname, "app", "index.html");
  await win.loadFile(indexHtml);
  await new Promise((r) => setTimeout(r, 1200));

  async function shot(name) {
    const img = await win.webContents.capturePage();
    const p = path.join(outDir, name);
    fs.writeFileSync(p, img.toPNG());
    console.log("saved", p);
  }

  // 1) 主流程画布
  await shot("01-main-flow.png");

  // 2) 双击业务处理进入第二层
  await win.webContents.executeJavaScript(`
    document.querySelector('.fnode.type-activity')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  `);
  await new Promise((r) => setTimeout(r, 600));
  await shot("02-editor-visual.png");

  // 3) 源代码模式（等 Monaco）
  await win.webContents.executeJavaScript(`
    document.querySelector('.mode-btn[data-mode="code"]')?.click();
  `);
  await new Promise((r) => setTimeout(r, 1500));
  await shot("03-editor-code.png");

  // 4) 回可视化并单步调试
  await win.webContents.executeJavaScript(`
    document.querySelector('.mode-btn[data-mode="visual"]')?.click();
  `);
  await new Promise((r) => setTimeout(r, 400));
  await win.webContents.executeJavaScript(`
    window.RpaDebug && window.RpaDebug.runSteps && window.RpaDebug.stepOver
  `);
  // F10 单步启动
  win.webContents.sendInputEvent({ type: "keyDown", keyCode: "F10" });
  win.webContents.sendInputEvent({ type: "keyUp", keyCode: "F10" });
  await new Promise((r) => setTimeout(r, 800));
  await shot("04-editor-debug.png");

  // 5) 变量页
  await win.webContents.executeJavaScript(`
    document.querySelector('#right-tabs [data-tab="vars"]')?.click();
  `);
  await new Promise((r) => setTimeout(r, 300));
  await shot("05-vars-panel.png");

  console.log("DONE");
  // 保持窗口 8 秒供人工查看
  await new Promise((r) => setTimeout(r, 8000));
  app.quit();
});
