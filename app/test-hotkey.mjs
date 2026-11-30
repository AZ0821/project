import { chromium } from "playwright";
import { pathToFileURL } from "url";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("ERR", e.message));
await page.goto(pathToFileURL("D:/1234/prototype/index.html").href);
await page.waitForTimeout(800);
await page.locator(".fnode.type-activity").first().dblclick();
await page.waitForTimeout(400);
await page.evaluate(() => {
  const s = document.querySelector("#cmd-search");
  s.value = "热键";
  s.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.waitForTimeout(200);
await page.locator('.cmd-item[data-cmd="keyboard.hotkey"]').dblclick();
await page.waitForTimeout(300);
const opts = await page.locator('[data-hotkey-select="1"] option').count();
const hasCustom = await page.locator('[data-hotkey-select="1"] option[value="__custom__"]').count();
const selected = await page.locator('[data-hotkey-select="1"]').inputValue();
// 选择 Ctrl+V
await page.locator('[data-hotkey-select="1"]').selectOption("Ctrl+V");
await page.waitForTimeout(200);
const stepSum = await page.locator(".step-item .step-sum").last().innerText();
console.log("options:", opts, "custom:", hasCustom, "selected:", selected);
console.log("stepSum:", stepSum);
console.log(opts > 50 && hasCustom === 1 && stepSum.includes("Ctrl+V") ? "HOTKEY_SELECT_OK" : "HOTKEY_SELECT_FAIL");
await browser.close();
