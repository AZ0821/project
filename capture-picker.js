/* 启动桌面应用并截取元素拾取器效果 */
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
  await new Promise((r) => setTimeout(r, 1500));

  async function shot(name) {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, name), img.toPNG());
    console.log("saved", name);
  }

  // 进入业务处理
  await win.webContents.executeJavaScript(`
    document.querySelector('.fnode.type-activity')?.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true })
    );
  `);
  await new Promise((r) => setTimeout(r, 700));
  await shot("06-editor.png");

  // 选中带元素的步骤，打开拾取器
  await win.webContents.executeJavaScript(`
    const items = document.querySelectorAll('.step-item');
    if (items[1]) items[1].click();
  `);
  await new Promise((r) => setTimeout(r, 300));
  await win.webContents.executeJavaScript(`
    document.querySelector('[data-el-pick]')?.click();
  `);
  await new Promise((r) => setTimeout(r, 800));

  // 在 DOM 树选一个有 id 的节点
  await win.webContents.executeJavaScript(`
    const nodes = [...document.querySelectorAll('#ep-tree .ep-tree-item')];
    const target = nodes.find(n => n.textContent.includes('#username'))
      || nodes.find(n => n.textContent.includes('#submit'))
      || nodes[4];
    target?.click();
  `);
  await new Promise((r) => setTimeout(r, 500));
  await shot("07-element-picker.png");

  // 切换候选策略（点第二个候选）
  await win.webContents.executeJavaScript(`
    document.querySelectorAll('#ep-cands .ep-cand')[1]?.click();
  `);
  await new Promise((r) => setTimeout(r, 300));
  await shot("08-element-candidate.png");

  // 自定义页面导入后的效果已够展示；应用选择器
  await win.webContents.executeJavaScript(`
    document.querySelector('#ep-apply2')?.click();
  `);
  await new Promise((r) => setTimeout(r, 500));
  await shot("09-element-applied.png");

  // 留 6 秒供人工查看
  await new Promise((r) => setTimeout(r, 6000));
  app.quit();
});
