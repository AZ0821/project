import { chromium } from "playwright";
import { pathToFileURL } from "url";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
await page.goto(pathToFileURL("D:/1234/prototype/index.html").href);
await page.waitForTimeout(800);
await page.locator(".fnode.type-activity").first().dblclick();
await page.waitForTimeout(400);

// 选中步骤，应显示属性（含等待字段）
await page.locator(".step-item").first().click();
await page.waitForTimeout(250);
const labels = await page.locator("#prop-body label").allInnerTexts();
console.log("prop labels:", labels.join(" | "));
const hasWait = labels.some((l) => /执行前等待|超时/.test(l));
const hasTitle = labels.length > 0;

// 可视化 → 源代码
await page.locator('.mode-btn[data-mode="code"]').click();
await page.waitForTimeout(500);
const code = await page.evaluate(() => window.RpaMonaco.getValue());
console.log("code has step:", code.includes("step "));
console.log("code has waitBefore:", code.includes("waitBefore"));

// 改源代码，应回写可视化
await page.evaluate(() => {
  window.RpaMonaco.setUserValue(`# demo
step "sys.delay"(seconds=3)
step "flow.log"(level="info", message="sync-test")
`);
});
await page.waitForTimeout(700);
await page.locator('.mode-btn[data-mode="visual"]').click();
await page.waitForTimeout(400);
const steps = await page.locator(".step-item .step-name").allInnerTexts();
console.log("visual steps:", steps.join(" | "));
const syncOk = steps.some((s) => s.includes("写日志") || s.includes("日志") || s.includes("延时"));
console.log(hasWait && hasTitle && syncOk ? "PROPS_SYNC_OK" : "PROPS_SYNC_FAIL");
await browser.close();
