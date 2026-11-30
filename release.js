/* ═══════════════════════════════════════════════════════
   一键发布管线：审计门 → 测试门 → bump → sync → 双包构建部署 → release + SHA256
   用法：node release.js [--version 1.13.0] [--skip-tests] [--dry-run]
   任一步失败即中止，不留半成品
   ═══════════════════════════════════════════════════════ */
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : null;
};
const SKIP_TESTS = flag("--skip-tests");
const DRY = flag("--dry-run");
const VER = opt("--version");

function run(cmd, label) {
  console.log("\n── " + label + " ──\n$ " + cmd);
  if (DRY && !/audit|test/i.test(cmd)) {
    console.log("[dry-run] 跳过执行");
    return;
  }
  execSync(cmd, { stdio: "inherit", cwd: __dirname });
}

// 测试门：关键套件（可在 --skip-tests 跳过）
const GATE_TESTS = ["test-cmd-groups.js", "test-sys9.js", "test-dialog.js"];
// Node 测试门：纯 Node.js 回归测试（不依赖 Electron）
const NODE_GATE_TESTS = ["test-browser-stability.js"];

function main() {
  // ① kill
  try { run("node kill-apps.js", "① 停止运行中的双程序"); } catch (_) {}

  // ② 审计门
  run("node audit-commands.js", "② 命令审计（假执行必须为 0）");

  // ③ 测试门
  if (SKIP_TESTS) console.log("\n── ③ 测试门 ──\n[skip] --skip-tests");
  else {
    for (const t of GATE_TESTS) {
      run(`node_modules\\electron\\dist\\electron.exe ${t}`, "③ 测试门 · " + t);
    }
    // Node 回归测试（纯 Node，不需要 Electron）
    for (const t of NODE_GATE_TESTS) {
      run(`node ${t}`, "③ 测试门 · " + t + " (node)");
    }
  }

  if (DRY) {
    console.log("\n[dry-run] 后续步骤已列出，未执行");
    return;
  }

  // ④ 版本
  if (VER) {
    run(`node -e "const fs=require('fs');const p='package.json';const j=JSON.parse(fs.readFileSync(p,'utf8'));j.version='${VER}';fs.writeFileSync(p,JSON.stringify(j,null,2)+'\\n');console.log('bumped to '+j.version)"`, "④ 版本 → " + VER);
  } else {
    run(`node -e "const fs=require('fs');const p='package.json';const j=JSON.parse(fs.readFileSync(p,'utf8'));const a=j.version.split('.');a[2]=Number(a[2]||0)+1;j.version=a.join('.');fs.writeFileSync(p,JSON.stringify(j,null,2)+'\\n');console.log('bumped to '+j.version)"`, "④ 版本 patch+1");
  }
  const ver = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8")).version;
  console.log("当前版本: " + ver);

  // ⑤ sync
  run("node sync-app.js", "⑤ 同步 prototype → app");

  // ⑥ 编辑器
  run("npx electron-builder --win portable", "⑥ 构建编辑器");
  run("node deploy-apps.js editor", "⑥ 部署编辑器 → apps");

  // ⑦ 执行器
  run("npx electron-builder --win portable --config builder-runner.json", "⑦ 构建执行器");
  run("node deploy-apps.js runner", "⑦ 部署执行器 → apps");

  // ⑦.2 CDKey 管理器（独立第三程序）
  run("npx electron-builder --win portable --config builder-licadmin.json", "⑦.2 构建 CDKey 管理器");
  run("node deploy-apps.js licadmin", "⑦.2 部署 CDKey 管理器 → apps");

  // ⑦.5 asar 文件白名单闸（1.12.95 根治：漏打包只在用户启动时炸——构建期即拦）
  run("node check-asar-files.js", "⑦.5 asar 文件白名单核验");

  // ⑧ release + SHA256
  const dist = path.join(__dirname, "dist");
  const rel = "D:/1234/release";
  fs.mkdirSync(rel, { recursive: true });
  const files = fs.readdirSync(dist).filter((f) => f.includes(ver) && /\.exe$/i.test(f));
  if (!files.length) throw new Error("dist 中找不到 " + ver + " 产物");
  const lines = [];
  for (const f of files) {
    const src = path.join(dist, f);
    fs.copyFileSync(src, path.join(rel, f));
    const h = crypto.createHash("sha256").update(fs.readFileSync(src)).digest("hex");
    lines.push(h + "  " + f);
    console.log("copied " + f);
  }
  const sums = path.join(rel, `SHA256SUMS-${ver}.txt`);
  fs.writeFileSync(sums, lines.join("\n") + "\n", "utf8");
  console.log("\n✅ 发布完成 v" + ver + " → " + rel);
  console.log(fs.readFileSync(sums, "utf8"));
}

try {
  main();
} catch (e) {
  console.error("\n❌ 发布中止：" + (e && e.message));
  process.exit(1);
}
