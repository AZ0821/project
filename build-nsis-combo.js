/**
 * CYAgent NSIS 组合安装包构建（编辑器 + 执行器 + CDKey管理器并列）
 * 结构：安装目录/流程编辑器/ + 流程执行器/ + CDKey管理器/
 * 三个应用并列，各自创建桌面快捷方式
 */
"use strict";
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const VER = process.argv.includes("--version") ? process.argv[process.argv.indexOf("--version") + 1] : "1.12.341";
const distDir = path.join(__dirname, "dist");
const releaseDir = path.join(__dirname, "..", "release");

console.log(`╔══════════════════════════════════════════════════════════╗`);
console.log(`║  构建 CYAgent NSIS 安装包 v${VER}（三应用并列）             ║`);
console.log(`╚══════════════════════════════════════════════════════════╝`);

// ① 构建编辑器
console.log("\n── ① 构建编辑器 ──");
try {
  execSync("npx electron-builder --win portable", { stdio: "pipe", cwd: __dirname });
  console.log("  ✅ 编辑器构建完成");
} catch (e) {
  console.error("  ❌ 编辑器构建失败:", e.message.slice(0, 200));
  process.exit(1);
}
const editorUnpacked = path.join(distDir, "win-unpacked");
const editorBackup = path.join(distDir, "_editor_backup");
if (fs.existsSync(editorUnpacked)) {
  try { fs.rmSync(editorBackup, { recursive: true, force: true }); } catch (_) {}
  fs.cpSync(editorUnpacked, editorBackup, { recursive: true });
  console.log("  ✅ 编辑器已备份");
}

// ② 构建执行器
console.log("\n── ② 构建执行器 ──");
try {
  execSync("npx electron-builder --win portable --config builder-runner.json", { stdio: "pipe", cwd: __dirname });
  console.log("  ✅ 执行器构建完成");
} catch (e) {
  console.error("  ❌ 执行器构建失败:", e.message.slice(0, 200));
  process.exit(1);
}
const runnerUnpacked = path.join(distDir, "win-unpacked");
const runnerBackup = path.join(distDir, "_runner_backup");
if (fs.existsSync(runnerUnpacked)) {
  try { fs.rmSync(runnerBackup, { recursive: true, force: true }); } catch (_) {}
  fs.cpSync(runnerUnpacked, runnerBackup, { recursive: true });
  console.log("  ✅ 执行器已备份");
}

// ③ 构建 CDKey 管理器
console.log("\n── ③ 构建 CDKey 管理器 ──");
try {
  execSync("npx electron-builder --win portable --config builder-licadmin.json", { stdio: "pipe", cwd: __dirname });
  console.log("  ✅ CDKey 管理器构建完成");
} catch (e) {
  console.error("  ❌ CDKey 管理器构建失败:", e.message.slice(0, 200));
  process.exit(1);
}
const licUnpacked = path.join(distDir, "win-unpacked");
const licBackup = path.join(distDir, "_licadmin_backup");
if (fs.existsSync(licUnpacked)) {
  try { fs.rmSync(licBackup, { recursive: true, force: true }); } catch (_) {}
  fs.cpSync(licUnpacked, licBackup, { recursive: true });
  console.log("  ✅ CDKey 管理器已备份");
}

// ④ 恢复编辑器到 win-unpacked
console.log("\n── ④ 准备 NSIS 打包 ──");
try { fs.rmSync(editorUnpacked, { recursive: true, force: true }); } catch (_) {}
fs.cpSync(editorBackup, editorUnpacked, { recursive: true });
console.log("  ✅ 编辑器已恢复到 win-unpacked");

// ⑤ 创建 extraFiles 目录（放入执行器 + CDKey管理器）
const extraResDir = path.join(__dirname, "_nsis_extra");
try { fs.rmSync(extraResDir, { recursive: true, force: true }); } catch (_) {}
fs.mkdirSync(path.join(extraResDir, "流程执行器"), { recursive: true });
fs.cpSync(runnerBackup, path.join(extraResDir, "流程执行器"), { recursive: true });
fs.mkdirSync(path.join(extraResDir, "CDKey管理器"), { recursive: true });
fs.cpSync(licBackup, path.join(extraResDir, "CDKey管理器"), { recursive: true });
console.log("  ✅ 执行器 + CDKey管理器已放入 extraFiles");

// ⑥ 创建临时 builder 配置
const tempBuilderConfig = {
  appId: "com.flowcraft.rpa",
  productName: "CYAgent流程编辑器",
  artifactName: "CYAgent-Setup-${version}.exe",
  directories: { output: "dist" },
  files: require("./package.json").build.files,
  asarUnpack: ["app/monaco/**", "browser-ext/**"],
  extraFiles: [
    { from: "_nsis_extra/流程执行器", to: "流程执行器", filter: ["**/*"] },
    { from: "_nsis_extra/CDKey管理器", to: "CDKey管理器", filter: ["**/*"] }
  ],
  win: {
    target: [{ target: "nsis", arch: ["x64"] }],
    icon: "icon.ico",
    signAndEditExecutable: false
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "CYAgent",
    artifactName: "CYAgent-Setup-${version}.exe",
    include: "nsis-combo.nsh"
  }
};

const tempConfigPath = path.join(__dirname, "_builder_nsis_combo.json");
fs.writeFileSync(tempConfigPath, JSON.stringify(tempBuilderConfig, null, 2));
console.log("  ✅ 临时配置已创建");

// ⑦ 构建 NSIS
console.log("\n── ⑤ 构建 NSIS 安装包 ──");
try {
  execSync(`npx electron-builder --win nsis --config "${tempConfigPath}"`, { stdio: "pipe", cwd: __dirname });
  console.log("  ✅ NSIS 构建完成");
} catch (e) {
  console.error("  ❌ NSIS 构建失败:", e.message.slice(0, 200));
  process.exit(1);
}

// ⑧ 复制到 release
const setupExe = path.join(distDir, `CYAgent-Setup-${VER}.exe`);
if (fs.existsSync(setupExe)) {
  const dst = path.join(releaseDir, `CYAgent-Setup-${VER}.exe`);
  try { fs.rmSync(dst, { force: true }); } catch (_) {}
  fs.copyFileSync(setupExe, dst);
  const sz = (fs.statSync(dst).size / 1024 / 1024).toFixed(1);
  console.log(`\n✅ CYAgent-Setup-${VER}.exe (${sz} MB) → release/`);
} else {
  console.error("  ❌ NSIS 产物未找到");
  process.exit(1);
}

// ⑨ 清理
try { fs.rmSync(extraResDir, { recursive: true, force: true }); } catch (_) {}
try { fs.rmSync(tempConfigPath, { force: true }); } catch (_) {}
try { fs.rmSync(editorBackup, { recursive: true, force: true }); } catch (_) {}
try { fs.rmSync(runnerBackup, { recursive: true, force: true }); } catch (_) {}
try { fs.rmSync(licBackup, { recursive: true, force: true }); } catch (_) {}

console.log("\n══════ 构建完成 ══════");
