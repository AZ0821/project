import { chromium } from "playwright";
import { pathToFileURL } from "url";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("PAGEERROR", e.message, e.stack?.slice(0, 200)));
page.on("console", (m) => {
  if (m.type() === "error") console.log("CONSOLE", m.text().slice(0, 300));
});

await page.goto(pathToFileURL("D:/1234/prototype/index.html").href);
await page.waitForTimeout(1000);
await page.locator(".fnode.type-activity").first().dblclick();
await page.waitForTimeout(400);

// insert ui.screenshot
await page.evaluate(() => {
  const s = document.querySelector("#cmd-search");
  s.value = "截图";
  s.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.waitForTimeout(200);
await page.locator('.cmd-item[data-cmd="ui.screenshot"]').dblclick();
await page.waitForTimeout(300);
console.log("steps", await page.locator(".step-item").count());

// select last step (screenshot)
const last = page.locator(".step-item").last();
await last.click();
await page.waitForTimeout(250);

const before = await page.evaluate(() => {
  const s = window.__dbgSteps?.() ;
  return document.querySelector(".el-desc")?.innerText;
});
console.log("before desc:", before);
console.log("pick btns", await page.locator("[data-el-pick]").count());
console.log("pick key", await page.locator("[data-el-pick]").first().getAttribute("data-el-pick"));

await page.locator("[data-el-pick]").first().click();
await page.waitForSelector("#el-picker-root.open");
await page.waitForTimeout(400);

// pick node with region
await page.locator("#ep-tree .ep-tree-item").nth(2).click();
await page.waitForTimeout(300);
console.log("draft", await page.evaluate(() => {
  // access via DOM summary
  return {
    summary: document.querySelector("#ep-summary")?.innerText,
    cands: document.querySelectorAll("#ep-cand .ep-cand").length,
  };
}));

// instrument apply
const applyResult = await page.evaluate(() => {
  return new Promise((resolve) => {
    const orig = window.ElementPicker;
    // click apply and capture
    const btn = document.querySelector("#ep-apply2");
    // wrap console
    const logs = [];
    const old = console.error;
    console.error = (...a) => { logs.push(a.join(" ")); old(...a); };
    btn.click();
    setTimeout(() => {
      console.error = old;
      resolve({
        pickerOpen: document.querySelector("#el-picker-root").classList.contains("open"),
        pickerDisplay: document.querySelector("#el-picker-root").style.display,
        desc: document.querySelector(".el-desc")?.innerText,
        name: document.querySelector(".el-name")?.innerText,
        logs,
      });
    }, 400);
  });
});
console.log("after apply", applyResult);

// check AST
const ast = await page.evaluate(() => {
  // no direct export; infer from step summary DOM
  const items = [...document.querySelectorAll(".step-item")];
  return items.map((i) => i.querySelector(".step-sum")?.innerText);
});
console.log("step sums", ast);

await browser.close();
