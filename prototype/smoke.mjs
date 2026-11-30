import { chromium } from "playwright";
import path from "path";
import { pathToFileURL } from "url";

const file = pathToFileURL("D:/1234/prototype/index.html").href;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});

await page.goto(file);
await page.waitForTimeout(800);

// ── Layer 1 ──
const nodes = await page.locator(".fnode").count();
console.log("main nodes:", nodes);
const dbgBar = await page.locator("#debug-bar").isVisible();
console.log("debug bar:", dbgBar);

// help modal
await page.keyboard.press("?");
await page.waitForTimeout(150);
const helpOpen = await page.locator("#help-modal").isVisible();
console.log("help modal:", helpOpen);
await page.keyboard.press("Escape");
await page.waitForTimeout(100);

// main-layer log tab + search
await page.locator('#main-right-tabs [data-tab="main-log"]').click();
await page.waitForTimeout(100);
console.log("main log tab:", await page.locator("#main-log-body").isVisible());

// block breakpoint
await page.locator(".fnode .bp-flag").first().click();
await page.waitForTimeout(100);
console.log("block bp:", await page.locator(".fnode.block-bp").count());

// ── Layer 2 ──
await page.locator(".fnode.type-activity").first().dblclick();
await page.waitForTimeout(400);
console.log("editor visible:", await page.locator("#layer-editor").isVisible());
const steps = await page.locator(".step-item").count();
console.log("visual steps:", steps);

// step breakpoint
await page.locator(".step-item").nth(1).locator(".bp-dot").click();
await page.waitForTimeout(100);
console.log("step bp:", await page.locator(".step-item.bp").count());

// F10 = step-first debug
await page.keyboard.press("F10");
await page.waitForTimeout(500);
let st = await page.evaluate(() => window.RpaDebug?.status);
console.log("after F10:", st, "cur=", await page.locator(".step-item.dbg-current").count());

// vars tab should be auto-selected on pause
const varsVisible = await page.locator("#vars-body").isVisible();
console.log("vars panel on pause:", varsVisible);

// step a few times to populate vars
for (let i = 0; i < 10; i++) {
  if ((await page.evaluate(() => window.RpaDebug?.status)) !== "paused") break;
  const v = await page.locator("#var-list .var-item").count();
  if (v > 0) break;
  await page.locator("#dbg-step").click();
  await page.waitForTimeout(300);
}
const varCount = await page.locator("#var-list .var-item").count();
console.log("var items:", varCount);

// log search
await page.locator('#right-tabs [data-tab="log"]').click();
await page.waitForTimeout(100);
const logAll = await page.locator("#log-list .log-item").count();
await page.fill("#log-filter", "断点");
await page.waitForTimeout(150);
const logFiltered = await page.locator("#log-list .log-item").count();
console.log("log all/filter:", logAll, "/", logFiltered);

// clear filter
await page.fill("#log-filter", "");
await page.waitForTimeout(100);

// edit lock while debugging
await page.locator('#right-tabs [data-tab="props"]').click();
await page.locator(".step-item").nth(2).click();
await page.waitForTimeout(100);
const delBtn = page.locator("#p-del");
if (await delBtn.count()) {
  await delBtn.click();
  await page.waitForTimeout(150);
}
const stepsAfterLock = await page.locator(".step-item").count();
console.log("steps after locked del:", stepsAfterLock);

// F11 into activity from main
await page.evaluate(() => {
  window.RpaDebug?.stop();
  window.RpaDebug?.clearAllBp();
});
await page.locator("#btn-back").click();
await page.waitForTimeout(300);
// only BP on the activity block
await page.locator(".fnode.type-activity .bp-flag").click();
await page.waitForTimeout(150);
await page.keyboard.press("F5");
await page.waitForTimeout(1000);
st = await page.evaluate(() => window.RpaDebug?.status);
const curType = await page.evaluate(() => window.RpaDebug?.cursor?.item?.type);
const curKind = await page.evaluate(() => window.RpaDebug?.cursor?.kind);
console.log("main debug status/type/kind:", st, curType, curKind);
const canInto = await page.locator("#dbg-into").isEnabled();
console.log("step-into enabled:", canInto);
if (canInto) {
  await page.locator("#dbg-into").click();
  await page.waitForTimeout(500);
  const depth = await page.evaluate(() => window.RpaDebug?.callDepth);
  const kind = await page.evaluate(() => window.RpaDebug?.cursor?.kind);
  console.log("after into depth/kind:", depth, kind);
  if (depth !== 1 || kind !== "steps") {
    console.error("SMOKE FAIL step-into");
    process.exit(1);
  }
} else {
  console.error("SMOKE FAIL step-into not enabled");
  process.exit(1);
}
await page.evaluate(() => window.RpaDebug?.stop());

// ── Element Picker ──
await page.locator(".fnode.type-activity").first().dblclick();
await page.waitForTimeout(300);
await page.locator(".step-item").nth(1).click();
await page.waitForTimeout(250);
const pickBtns = await page.locator("[data-el-pick]").count();
console.log("element pick buttons:", pickBtns);
let pickerOk = false;
if (pickBtns > 0) {
  // 先清空，验证应用后确实回填
  await page.locator("[data-el-clear]").first().click();
  await page.waitForTimeout(250);
  let desc = await page.locator(".el-desc").first().innerText();
  console.log("after clear desc:", desc);

  await page.locator("[data-el-pick]").first().click();
  await page.waitForSelector("#el-picker-root.open", { timeout: 5000 });
  await page.waitForTimeout(400);
  const treeItems = await page.locator("#ep-tree .ep-tree-item").count();
  console.log("tree nodes:", treeItems);
  await page.locator("#ep-tree .ep-tree-item").nth(3).click();
  await page.waitForTimeout(250);
  const cands = await page.locator("#ep-cands .ep-cand").count();
  console.log("selector candidates:", cands);
  await page.fill("#ep-name", "回填测试按钮");
  await page.waitForTimeout(100);
  // 选第一个候选确保 value 有值
  await page.locator("#ep-cands .ep-cand").first().click();
  await page.waitForTimeout(150);
  await page.fill("#ep-custom-value", "button.primary");
  await page.locator("#ep-custom-add-btn").click();
  await page.waitForTimeout(150);
  const customs = await page.locator("#ep-custom-list .ep-custom-item").count();
  console.log("custom strategies:", customs);

  await page.locator("#ep-apply2").click();
  await page.waitForTimeout(400);
  const pickerClosed = await page.locator("#el-picker-root.open").count();
  console.log("picker closed after apply:", pickerClosed === 0);
  desc = await page.locator(".el-desc").first().innerText();
  const nameTxt = await page.locator(".el-name").first().innerText();
  console.log("filled desc:", desc);
  console.log("filled name:", nameTxt);
  const filled = nameTxt.includes("回填测试") && !desc.includes("未拾取");
  console.log("apply filled back:", filled);

  // 再次编辑应保留名称
  await page.locator("[data-el-edit]").first().click();
  await page.waitForTimeout(400);
  const nameVal = await page.locator("#ep-name").inputValue();
  console.log("edit preserves name:", nameVal);
  await page.locator("#ep-cancel").click();
  await page.waitForTimeout(200);
  pickerOk = pickerClosed === 0 && treeItems > 3 && cands > 0 && customs > 0 && filled && nameVal === "回填测试按钮";
}

await page.screenshot({ path: "D:/1234/prototype/screenshot-element-picker.png", fullPage: true });

const fatal = errors.filter(
  (e) => !/importScripts|Worker|monaco-colors|Failed to load resource.*worker|ResizeObserver/i.test(String(e))
);
console.log("page errors:", fatal.length ? fatal : "none");
await browser.close();

if (fatal.length) process.exit(1);
if (nodes < 5 || !dbgBar || !helpOpen) {
  console.error("SMOKE FAIL basic");
  process.exit(1);
}
if (logAll < 3 || varCount < 1) {
  console.error("SMOKE FAIL log/vars", logAll, varCount);
  process.exit(1);
}
if (stepsAfterLock !== steps) {
  console.error("SMOKE FAIL edit lock", stepsAfterLock, steps);
  process.exit(1);
}
if (pickBtns > 0 && !pickerOk) {
  console.error("SMOKE FAIL element picker");
  process.exit(1);
}
console.log("SMOKE OK");

