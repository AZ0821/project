/* 启动正式版 UI，截取：主流程 / 命令元素字段 / 拾取器 / 截图区域拾取 */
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

  await win.loadFile(path.join(__dirname, "app", "index.html"));
  await new Promise((r) => setTimeout(r, 1600));

  async function shot(name) {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, name), img.toPNG());
    console.log("saved", name);
  }

  await shot("10-main.png");

  // 进入业务处理
  await win.webContents.executeJavaScript(`
    document.querySelector('.fnode.type-activity')?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
  `);
  await new Promise((r) => setTimeout(r, 700));
  await shot("11-editor.png");

  // 搜「点击」插入 mouse.click，看元素字段
  await win.webContents.executeJavaScript(`
    const s = document.querySelector('#cmd-search');
    if (s) { s.value = '点击'; s.dispatchEvent(new Event('input',{bubbles:true})); }
  `);
  await new Promise((r) => setTimeout(r, 300));
  await win.webContents.executeJavaScript(`
    const item = document.querySelector('.cmd-item[data-cmd="mouse.click"]');
    if (item) item.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
  `);
  await new Promise((r) => setTimeout(r, 400));
  await shot("12-mouse-click-prop.png");

  // 打开拾取器
  await win.webContents.executeJavaScript(`document.querySelector('[data-el-pick]')?.click();`);
  await new Promise((r) => setTimeout(r, 800));
  await win.webContents.executeJavaScript(`
    const nodes = [...document.querySelectorAll('#ep-tree .ep-tree-item')];
    nodes.find(n => n.textContent.includes('#submit'))?.click() || nodes[nodes.length-3]?.click();
  `);
  await new Promise((r) => setTimeout(r, 500));
  await shot("13-picker-click.png");
  await win.webContents.executeJavaScript(`document.querySelector('#ep-apply2')?.click();`);
  await new Promise((r) => setTimeout(r, 400));

  // 插入截图命令
  await win.webContents.executeJavaScript(`
    const s = document.querySelector('#cmd-search');
    if (s) { s.value = '截图'; s.dispatchEvent(new Event('input',{bubbles:true})); }
  `);
  await new Promise((r) => setTimeout(r, 250));
  await win.webContents.executeJavaScript(`
    const item = document.querySelector('.cmd-item[data-cmd="ui.screenshot"]');
    if (item) item.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
  `);
  await new Promise((r) => setTimeout(r, 350));
  await win.webContents.executeJavaScript(`document.querySelector('[data-el-pick]')?.click();`);
  await new Promise((r) => setTimeout(r, 800));
  await win.webContents.executeJavaScript(`
    const nodes = [...document.querySelectorAll('#ep-tree .ep-tree-item')];
    nodes.find(n => n.textContent.includes('#login-form'))?.click()
      || nodes.find(n => n.textContent.includes('.card'))?.click()
      || nodes[5]?.click();
  `);
  await new Promise((r) => setTimeout(r, 500));
  await shot("14-picker-screenshot-region.png");
  await win.webContents.executeJavaScript(`document.querySelector('#ep-apply2')?.click();`);
  await new Promise((r) => setTimeout(r, 400));
  await shot("15-screenshot-applied.png");

  await new Promise((r) => setTimeout(r, 5000));
  app.quit();
});
