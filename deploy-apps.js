/**
 * 免解包应用目录部署：
 *   node deploy-apps.js editor   —— 编辑器构建后执行：win-unpacked → D:\1234\apps\CYAgent-编辑器
 *   node deploy-apps.js runner   —— 执行器构建后执行：win-unpacked → D:\1234\apps\CYAgent-执行器
 *   node deploy-apps.js shortcuts —— 桌面快捷方式指向免解包目录（秒起）
 *
 * 注意：win-unpacked 每次构建会被覆盖，必须「构建完立刻拷贝」：
 *   npx electron-builder --win portable && node deploy-apps.js editor
 *   npx electron-builder --win portable --config builder-runner.json && node deploy-apps.js runner
 */
const fs = require("fs");
const path = require("path");

const UNPACKED = "D:/1234/desktop/dist/win-unpacked";
const APPS = "D:/1234/apps";

function copyDir(src, dst) {
  // maxRetries：杀软扫描/句柄释放的瞬时 EPERM 会自愈（1.12.83 实锤）
  fs.rmSync(dst, { recursive: true, force: true, maxRetries: 8, retryDelay: 1000 });
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function deploy(which) {
  const map = {
    editor: { dir: path.join(APPS, "CYAgent-编辑器"), exe: "CYAgent流程编辑器.exe" },
    runner: { dir: path.join(APPS, "CYAgent-执行器"), exe: "CYAgent 流程执行器.exe" },
    licadmin: { dir: path.join(APPS, "CYAgent-CDKey管理器"), exe: "CYAgent CDKey管理器.exe" },
  };
  const t = map[which];
  if (!t) { console.log("未知目标: " + which); process.exit(1); }
  if (!fs.existsSync(UNPACKED)) { console.log("win-unpacked 不存在，请先构建"); process.exit(1); }
  const exe = path.join(UNPACKED, t.exe);
  if (!fs.existsSync(exe)) { console.log("win-unpacked 中无 " + t.exe + "（当前解包目录属于另一次构建？）"); process.exit(1); }
  console.log("复制 win-unpacked → " + t.dir + " …");
  copyDir(UNPACKED, t.dir);
  console.log("完成：" + path.join(t.dir, t.exe));
}

function shortcuts() {
  const ps = `$desktop = [Environment]::GetFolderPath('Desktop')
$ws = New-Object -ComObject WScript.Shell
$edExe = 'D:\\1234\\apps\\CYAgent-编辑器\\CYAgent流程编辑器.exe'
$rnExe = 'D:\\1234\\apps\\CYAgent-执行器\\CYAgent 流程执行器.exe'
$laExe = 'D:\\1234\\apps\\CYAgent-CDKey管理器\\CYAgent CDKey管理器.exe'
$ed = Join-Path $desktop 'CYAgent 流程编辑器.lnk'
$sc = $ws.CreateShortcut($ed)
$sc.TargetPath = $edExe
$sc.WorkingDirectory = 'D:\\1234\\apps\\CYAgent-编辑器'
$sc.IconLocation = $edExe + ',0'
$sc.Save()
Write-Output ('UPDATED ' + $ed)
$rn = Join-Path $desktop 'CYAgent 流程执行器.lnk'
$sc2 = $ws.CreateShortcut($rn)
$sc2.TargetPath = $rnExe
$sc2.WorkingDirectory = 'D:\\1234\\apps\\CYAgent-执行器'
$sc2.IconLocation = $rnExe + ',0'
$sc2.Save()
Write-Output ('UPDATED ' + $rn)
# 清理旧名快捷方式（RPA执行器 / 执行器）
foreach ($old in @('CYAgent RPA执行器.lnk', 'CYAgent 执行器.lnk')) {
  $op = Join-Path $desktop $old
  if (Test-Path -LiteralPath $op) { Remove-Item -LiteralPath $op -Force; Write-Output ('REMOVED ' + $op) }
}
$la = Join-Path $desktop 'CYAgent CDKey管理器.lnk'
$sc3 = $ws.CreateShortcut($la)
$sc3.TargetPath = $laExe
$sc3.WorkingDirectory = 'D:\\1234\\apps\\CYAgent-CDKey管理器'
$sc3.IconLocation = $laExe + ',0'
$sc3.Save()
Write-Output ('UPDATED ' + $la)
foreach ($n in @('CYAgent 流程编辑器', 'CYAgent 流程执行器', 'CYAgent CDKey管理器')) {
  $p = Join-Path $desktop ($n + '.lnk')
  if (-not (Test-Path -LiteralPath $p)) { Write-Output ('NO_LNK ' + $n); continue }
  $s = $ws.CreateShortcut($p)
  Write-Output ('OK ' + $n + ' -> ' + $s.TargetPath + ' exists=' + (Test-Path -LiteralPath $s.TargetPath))
}
`;
  fs.writeFileSync("C:/Users/18663/Desktop/update-shortcuts.ps1", "\ufeff" + ps, "utf8");
  console.log("wrote Desktop\\update-shortcuts.ps1 —— 执行：");
  console.log("powershell -NoProfile -ExecutionPolicy Bypass -Command \"& 'C:\\Users\\18663\\Desktop\\update-shortcuts.ps1'\"");
}

const arg = process.argv[2] || "";
if (arg === "editor" || arg === "runner" || arg === "licadmin") deploy(arg);
else if (arg === "shortcuts") shortcuts();
else {
  console.log("用法: node deploy-apps.js editor|runner|shortcuts");
  process.exit(1);
}
