/**
 * CYAgent 编辑器+执行器 安装包构建（7z 自解压）
 * 产出：CYAgent-Setup-{version}.exe（自解压，含编辑器+执行器）
 */
"use strict";
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const VER = process.argv.includes("--version") ? process.argv[process.argv.indexOf("--version") + 1] : "1.12.334";
const distDir = path.join(__dirname, "dist");
const releaseDir = path.join(__dirname, "..", "release");
const buildDir = path.join(__dirname, "_installer_build");
const sevenZip = path.join(__dirname, "node_modules", "7zip-bin", "win", "x64", "7za.exe");

console.log(`╔══════════════════════════════════════════════════════════╗`);
console.log(`║  构建 CYAgent 安装包 v${VER}（编辑器+执行器）               ║`);
console.log(`╚══════════════════════════════════════════════════════════╝`);

// ① 构建两个 portable
console.log("\n── ① 构建编辑器+执行器 ──");
try {
  execSync("npx electron-builder --win portable", { stdio: "pipe", cwd: __dirname });
  console.log("  ✅ 编辑器");
} catch (e) { console.error("  ❌ 编辑器:", e.message.slice(0, 100)); process.exit(1); }
try {
  execSync("npx electron-builder --win portable --config builder-runner.json", { stdio: "pipe", cwd: __dirname });
  console.log("  ✅ 执行器");
} catch (e) { console.error("  ❌ 执行器:", e.message.slice(0, 100)); process.exit(1); }

// ② 准备安装目录结构
console.log("\n── ② 准备安装目录 ──");
try { fs.rmSync(buildDir, { recursive: true, force: true }); } catch (_) {}
fs.mkdirSync(path.join(buildDir, "编辑器"), { recursive: true });
fs.mkdirSync(path.join(buildDir, "执行器"), { recursive: true });

// 解压两个 portable 的 win-unpacked 到安装目录
const editorDist = path.join(distDir, "win-unpacked");
// runner 也输出到 win-unpacked（第二次覆盖第一次），需要先备份编辑器

// 先复制编辑器（第一次构建的 win-unpacked）
console.log("  复制编辑器文件...");
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const item of fs.readdirSync(src)) {
    const s = path.join(src, item);
    const d = path.join(dest, item);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

// 编辑器 win-unpacked 在第一次构建后被第二次覆盖了
// 需要重新构建到不同目录。简化：先构建编辑器并保存，再构建执行器。

// 重新构建到独立目录
console.log("  重新构建到独立目录...");
const editorOut = path.join(distDir, "_editor");
const runnerOut = path.join(distDir, "_runner");
try { fs.rmSync(editorOut, { recursive: true, force: true }); } catch (_) {}
try { fs.rmSync(runnerOut, { recursive: true, force: true }); } catch (_) {}

try {
  execSync(`npx electron-builder --win portable --config.directories.output="${editorOut}"`, { stdio: "pipe", cwd: __dirname });
  console.log("  ✅ 编辑器 → _editor/");
} catch (e) { console.error("  ❌ 编辑器:", e.message.slice(0, 80)); }

try {
  execSync(`npx electron-builder --win portable --config builder-runner.json --config.directories.output="${runnerOut}"`, { stdio: "pipe", cwd: __dirname });
  console.log("  ✅ 执行器 → _runner/");
} catch (e) { console.error("  ❌ 执行器:", e.message.slice(0, 80)); }

// 复制到安装目录
const editorUnpacked = path.join(editorOut, "win-unpacked");
const runnerUnpacked = path.join(runnerOut, "win-unpacked");

if (fs.existsSync(editorUnpacked)) {
  copyDir(editorUnpacked, path.join(buildDir, "编辑器"));
  console.log("  ✅ 编辑器文件就绪");
}
if (fs.existsSync(runnerUnpacked)) {
  copyDir(runnerUnpacked, path.join(buildDir, "执行器"));
  console.log("  ✅ 执行器文件就绪");
}

// 创建安装脚本
const installBat = `@echo off
chcp 65001 >nul
echo.
echo ╔══════════════════════════════════════════════╗
echo ║  CYAgent 流程编辑器+执行器 v${VER}            ║
echo ╚══════════════════════════════════════════════╝
echo.
echo 安装目录: %~dp0
echo.
echo 创建桌面快捷方式...

powershell -Command "& {$ws = New-Object -ComObject WScript.Shell; $d = [Environment]::GetFolderPath('Desktop'); $s = $ws.CreateShortcut('$d\\CYAgent 流程编辑器.lnk'); $s.TargetPath = '%~dp0编辑器\\CYAgent流程编辑器.exe'; $s.Save(); $s = $ws.CreateShortcut('$d\\CYAgent 流程执行器.lnk'); $s.TargetPath = '%~dp0执行器\\CYAgent 流程执行器.exe'; $s.Save()}"

echo.
echo ✅ 安装完成！桌面已创建快捷方式。
echo.
pause
`;

const uninstallBat = `@echo off
chcp 65001 >nul
echo 卸载 CYAgent...
del "%USERPROFILE%\\Desktop\\CYAgent 流程编辑器.lnk" 2>nul
del "%USERPROFILE%\\Desktop\\CYAgent 流程执行器.lnk" 2>nul
echo ✅ 已删除桌面快捷方式。如需完全卸载，请删除本目录。
pause
`;

fs.writeFileSync(path.join(buildDir, "安装.bat"), installBat);
fs.writeFileSync(path.join(buildDir, "卸载.bat"), uninstallBat);

const readme = `CYAgent 流程编辑器+执行器 v${VER}
═══════════════════════════════════

包含：
  📁 编辑器/ — 流程编辑器（设计/编辑/调试流程）
  📁 执行器/ — 流程执行器（运行/定时/录制）

安装：
  双击「安装.bat」创建桌面快捷方式

卸载：
  双击「卸载.bat」删除快捷方式
  然后删除本文件夹

浏览器扩展：
  编辑器内「扩展管理」→ 导出安装包 → 浏览器安装
`;
fs.writeFileSync(path.join(buildDir, "使用说明.txt"), readme);

// ③ 打包为自解压 exe
console.log("\n── ③ 打包自解压安装包 ──");
const setupExe = path.join(releaseDir, `CYAgent-Setup-${VER}.exe`);
try {
  // 7z 自解压（-sfx 生成自解压模块）
  execSync(`"${sevenZip}" a -t7z -mx=5 -sfx7z.sfx "${setupExe}" "${buildDir}\\*"` , { stdio: "pipe", cwd: __dirname });
  console.log(`  ✅ ${path.basename(setupExe)}`);
} catch (e) {
  // 7z SFX 可能不可用，改用 zip
  console.log("  7z SFX 不可用，改用 zip 包...");
  const zipPath = path.join(releaseDir, `CYAgent-Setup-${VER}.zip`);
  execSync(`"${sevenZip}" a -tzip -mx=5 "${zipPath}" "${buildDir}\\*"` , { stdio: "pipe", cwd: __dirname });
  console.log(`  ✅ ${path.basename(zipPath)}`);
}

// ④ 产出清单
console.log("\n══════ 构建完成 ══════");
const outputs = fs.readdirSync(releaseDir).filter(f => f.includes(VER) && (f.endsWith(".exe") || f.endsWith(".zip")));
for (const f of outputs) {
  const sz = fs.statSync(path.join(releaseDir, f)).size;
  console.log(`  ${f} (${(sz / 1024 / 1024).toFixed(1)} MB)`);
}

// 清理
try { fs.rmSync(buildDir, { recursive: true, force: true }); } catch (_) {}
try { fs.rmSync(editorOut, { recursive: true, force: true }); } catch (_) {}
try { fs.rmSync(runnerOut, { recursive: true, force: true }); } catch (_) {}
