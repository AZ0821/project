/**
 * CYAgent NSIS 组合安装包（仅编辑器 + 执行器并列）
 */
"use strict";
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const VER = process.argv.includes("--version") ? process.argv[process.argv.indexOf("--version") + 1] : require("./package.json").version;
const distDir = path.join(__dirname, "dist");
const releaseDir = path.join(__dirname, "..", "release");

console.log(`╔══════════════════════════════════════════════════════════╗`);
console.log(`║  构建 CYAgent 安装包 v${VER}（编辑器+执行器 并列）           ║`);
console.log(`╚══════════════════════════════════════════════════════════╝`);

// ① 构建编辑器
console.log("\n── ① 构建编辑器 ──");
execSync("npx electron-builder --win portable", { stdio: "pipe", cwd: __dirname });
const editorUnpacked = path.join(distDir, "win-unpacked");
const editorBackup = path.join(distDir, "_editor_backup");
if (fs.existsSync(editorUnpacked)) {
  try { fs.rmSync(editorBackup, { recursive: true, force: true }); } catch (_) {}
  fs.cpSync(editorUnpacked, editorBackup, { recursive: true });
  console.log("  ✅ 编辑器已备份");
}

// ② 构建执行器
console.log("\n── ② 构建执行器 ──");
execSync("npx electron-builder --win portable --config builder-runner.json", { stdio: "pipe", cwd: __dirname });
const runnerUnpacked = path.join(distDir, "win-unpacked");
const runnerBackup = path.join(distDir, "_runner_backup");
if (fs.existsSync(runnerUnpacked)) {
  try { fs.rmSync(runnerBackup, { recursive: true, force: true }); } catch (_) {}
  fs.cpSync(runnerUnpacked, runnerBackup, { recursive: true });
  console.log("  ✅ 执行器已备份");
}

// ③ 恢复编辑器到 win-unpacked
console.log("\n── ③ 准备 NSIS 打包 ──");
try { fs.rmSync(editorUnpacked, { recursive: true, force: true }); } catch (_) {}
fs.cpSync(editorBackup, editorUnpacked, { recursive: true });

// ④ extraFiles 只放执行器
const extraResDir = path.join(__dirname, "_nsis_extra");
try { fs.rmSync(extraResDir, { recursive: true, force: true }); } catch (_) {}
fs.mkdirSync(path.join(extraResDir, "流程执行器"), { recursive: true });
fs.cpSync(runnerBackup, path.join(extraResDir, "流程执行器"), { recursive: true });
console.log("  ✅ 执行器已放入 extraFiles");

// ⑤ 临时 builder 配置
const tempBuilderConfig = {
  appId: "com.flowcraft.rpa",
  productName: "CYAgent流程编辑器",
  artifactName: "CYAgent-Setup-${version}.exe",
  directories: { output: "dist" },
  files: require("./package.json").build.files,
  asarUnpack: ["app/monaco/**", "browser-ext/**"],
  extraFiles: [
    { from: "_nsis_extra/流程执行器", to: "流程执行器", filter: ["**/*"] }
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

// ⑥ 构建 NSIS
console.log("\n── ④ 构建 NSIS 安装包 ──");
execSync(`npx electron-builder --win nsis --config "${tempConfigPath}"`, { stdio: "pipe", cwd: __dirname });

// ⑦ 复制到 release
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

// ⑧ 清理
try { fs.rmSync(extraResDir, { recursive: true, force: true }); } catch (_) {}
try { fs.rmSync(tempConfigPath, { force: true }); } catch (_) {}
try { fs.rmSync(editorBackup, { recursive: true, force: true }); } catch (_) {}
try { fs.rmSync(runnerBackup, { recursive: true, force: true }); } catch (_) {}

console.log("\n══════ 构建完成 ══════");
