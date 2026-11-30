const { app, BrowserWindow } = require("electron");
require("./main.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let win;
  for (let i = 0; i < 20; i++) {
    const ws = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
    win = ws.find((w) => (w.getTitle() || "").includes("原型") || (w.getTitle() || "").includes("RPA")) || ws[0];
    if (win && !win.isDestroyed()) break;
    await sleep(250);
  }
  const js = (c) => win.webContents.executeJavaScript(c);
  await js(`window.flowcraft.rpaExec('browser.open', { url: 'https://example.com', browser: 'default', var: 'browser1', waitBefore: 20, waitAfter: 2000, timeout: 20000 }, {})`);
  await sleep(3000);
  const info = await js(`window.flowcraft.rpaExec('browser.eval', {
    script: 'return document.title + "|" + (document.body?document.body.innerText.slice(0,80):"") + "|h1=" + document.querySelectorAll("h1").length + "|url=" + location.href',
    browser: 'browser1', waitBefore: 20, waitAfter: 20
  }, {})`);
  console.log("PAGE", JSON.stringify(info));
  const t = await js(`window.flowcraft.rpaExec('browser.getText', {
    selector: { css: 'h1, .hero h1, [class*=title]', strategy: 'css', value: 'h1, .hero h1', text: 'Example Domain', tag: 'h1' },
    var: 'x', browser: 'browser1', waitBefore: 50, waitAfter: 50
  }, {})`);
  console.log("GET", JSON.stringify(t));
  app.exit(0);
});
