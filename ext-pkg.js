/* ═══════════════════════════════════════════════════════
   扩展安装包构建（1.12.98）：多浏览器包分发
   - Chromium（Chrome/Edge/360）：.crx（CRX3）+ .zip 解压包
   - Firefox：.xpi（MV2 适配包）
   - Java：Access Bridge 组件包（jabswitch + 桥源码 + 启动器）
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
const os = require("os");
const ExtCrx = require("./ext-crx.js");

function readDirFiles(dir, names) {
  const out = [];
  for (const n of names) {
    const p = path.join(dir, n);
    if (!fs.existsSync(p)) throw new Error("打包源文件缺失：" + n);
    out.push({ name: n, data: fs.readFileSync(p) });
  }
  return out;
}

/** Chromium 族：.crx + .zip（解压包＝手动「加载已解压」的目录内容） */
function buildChromium(srcDir, pemPath, outDir, baseName) {
  const version = "1.1." + String(Date.now() % 1000000);
  const crxPath = path.join(outDir, baseName + ".crx");
  const r = ExtCrx.packCrx({ extDir: srcDir, pemPath, outPath: crxPath, version });
  const zipPath = path.join(outDir, baseName + ".zip");
  const entries = readDirFiles(srcDir, ["manifest.json", "background.js"]);
  fs.writeFileSync(zipPath, ExtCrx.zipStore(entries));
  return { ok: true, extId: r.extId, version, files: [crxPath, zipPath] };
}

/** Firefox 族：.xpi（zip 包 = MV2 适配目录） */
function buildFirefox(srcDir, outDir, baseName) {
  const xpiPath = path.join(outDir, baseName + ".xpi");
  const entries = readDirFiles(srcDir, ["manifest.json", "background.js"]);
  fs.writeFileSync(xpiPath, ExtCrx.zipStore(entries));
  return { ok: true, files: [xpiPath] };
}

/** Java Access Bridge 组件包：桥源码 + 启动器 + 安装脚本 + （本机有的话）JAB DLL */
function buildJava(srcDir, outDir, baseName) {
  const entries = [];
  for (const n of ["CyAgentJavaBridge.java", "run-bridge.bat", "install-jab.bat", "安装说明.txt"]) {
    const p = path.join(srcDir, n);
    if (!fs.existsSync(p)) throw new Error("Java 组件缺失：" + n);
    entries.push({ name: n, data: fs.readFileSync(p) });
  }
  // 尽力附带本机 JAB（jabswitch + DLL）——JDK 自带
  const jabs = findLocalJab();
  for (const f of jabs) {
    try {
      entries.push({ name: "jab/" + path.basename(f), data: fs.readFileSync(f) });
    } catch (_) {}
  }
  const zipPath = path.join(outDir, baseName + ".zip");
  fs.writeFileSync(zipPath, ExtCrx.zipStore(entries));
  return { ok: true, files: [zipPath], jabFiles: jabs.map((p) => path.basename(p)) };
}

/** 本机 JAB 组件（%JAVA_HOME% 或 PATH 里的 jabswitch.exe 旁） */
function findLocalJab() {
  const out = [];
  const candidates = [];
  const jh = process.env.JAVA_HOME;
  if (jh) candidates.push(path.join(jh, "bin"));
  candidates.push("C:\\Program Files\\Java", "C:\\Program Files (x86)\\Java");
  for (const c of candidates) {
    try {
      if (fs.existsSync(path.join(c, "jabswitch.exe"))) {
        out.push(path.join(c, "jabswitch.exe"));
        for (const d of ["WindowsAccessBridge-32.dll", "WindowsAccessBridge-64.dll", "JavaAccessBridge.dll", "JAWTAccessBridge-32.dll", "JAWTAccessBridge-64.dll"]) {
          if (fs.existsSync(path.join(c, d))) out.push(path.join(c, d));
        }
        break;
      }
      // Java 目录下多版本
      if (c.indexOf("Java") >= 0 && fs.existsSync(c)) {
        for (const ver of fs.readdirSync(c)) {
          const b = path.join(c, ver, "bin");
          if (fs.existsSync(path.join(b, "jabswitch.exe"))) {
            out.push(path.join(b, "jabswitch.exe"));
            for (const d of ["WindowsAccessBridge-32.dll", "WindowsAccessBridge-64.dll", "JavaAccessBridge.dll"]) {
              if (fs.existsSync(path.join(b, d))) out.push(path.join(b, d));
            }
            break;
          }
        }
      }
    } catch (_) {}
  }
  return out;
}

/** 一键导出安装文件夹：<targetDir>/<包名>/ 内含 crx+zip+安装说明.txt（用户不会再拿 crx 去「加载已解压」） */
function exportBundle(kind, targetDir, pemPath) {
  const names = {
    qax: "CYAgent浏览器桥-奇安信可信浏览器",
    browser360: "CYAgent浏览器桥-360安全浏览器",
    chromium: "CYAgent浏览器桥-Chromium通用版",
    firefox: "CYAgent浏览器桥-Firefox",
    java: "CYAgent-Java组件包",
  };
  const base = names[kind] || "CYAgent扩展";
  const dir = path.join(String(targetDir || "."), base);
  fs.mkdirSync(dir, { recursive: true });
  const files = [];
  if (kind === "firefox") {
    const r = buildFirefox(path.join(__dirname, "browser-ext-gecko"), dir, base);
    files.push(...r.files);
  } else if (kind === "java") {
    const r = buildJava(path.join(__dirname, "java-bridge"), dir, base);
    files.push(...r.files);
  } else {
    const r = buildChromium(
      path.join(__dirname, "browser-ext"),
      pemPath || path.join(os.tmpdir(), "cyagent-bridge.pem"),
      dir,
      base
    );
    files.push(...r.files);
  }
  // 说明写进文件夹（与包同级，打开即见）
  const guide = (GUIDES[kind] || []).join("\r\n");
  const txt = `CYAgent 浏览器扩展 · 安装说明（${base}）\r\n====================================\r\n\r\n${guide}\r\n\r\n⚠ 常见错误「清单文件丢失或不可读取」：\r\n   「加载已解压/加载解压缩的扩展」必须选择【解压后的文件夹】（里面有 manifest.json）；\r\n   .crx 文件请在扩展页【拖入】安装，不能用「加载已解压」选择它。\r\n`;
  const txtPath = path.join(dir, "安装说明.txt");
  fs.writeFileSync(txtPath, txt, "utf8");
  files.push(txtPath);
  return { ok: true, dir, files };
}

/** 安装说明（分浏览器） */
const GUIDES = {
  qax: [
    "1. 本文件夹内：.crx（拖入安装）与 .zip（解压后加载）二选一",
    "2. 打开奇安信可信浏览器，地址栏输入 chrome://extensions/",
    "3. 右上角开启「开发者模式」",
    "4a. 【推荐】把 .crx 文件拖进扩展页 → 点「添加扩展程序」；或",
    "4b. 把 .zip 解压成文件夹 → 点「加载已解压的扩展程序」选【解压后的文件夹】",
    "5. 看到「CYAgent 浏览器桥」即完成——永久有效，重启不丢",
    "⚠ 报「清单文件丢失或不可读取」＝ 选错了对象：必须选解压后的文件夹（内有 manifest.json）",
  ],
  browser360: [
    "1. 本文件夹内：.crx（拖入安装）与 .zip（解压后加载）二选一",
    "2. 确保浏览器处于【极速模式】（Chromium 内核；兼容/IE 模式不支持扩展）",
    "3. 打开扩展页（地址栏输入 se://extensions/）开启「开发者模式」",
    "4a. 【推荐】把 .crx 文件拖进扩展页安装；或",
    "4b. 解压 .zip 后「加载已解压」选【解压出的文件夹】",
    "5. 看到「CYAgent 浏览器桥」即完成——永久有效，重启不丢",
    "⚠ 报「清单文件丢失或不可读取」＝ 选错对象：要选解压后的文件夹（内有 manifest.json）",
  ],
  chromium: [
    "1. 本文件夹内：.crx（拖入安装）与 .zip（解压后加载）二选一",
    "2. 打开浏览器扩展页（通常为 chrome://extensions/），开启「开发者模式」",
    "3. 【推荐】把 .crx 文件拖进扩展页安装；或解压 .zip 后「加载已解压」选【解压出的文件夹】",
    "4. 看到「CYAgent 浏览器桥」即完成",
    "⚠ 适用于所有 Chromium 内核浏览器（奇安信/360/百分/紫鸟等）",
  ],
  firefox: [
    "1. 下载 Firefox 安装包（.xpi）",
    "2. 打开 about:debugging#/runtime/this-firefox → 点「临时载入附加组件…」选 .xpi → 可用（重启后需重载）",
    "3. 永久安装：Firefox 115+ 可在 about:config 将 xpinstall.signatures.required 设为 false 后直接打开 .xpi 安装；",
    "   正式环境建议提交 addons.mozilla.org 签名后分发（免费审核）",
  ],
  java: [
    "1. 解压 Java 组件包",
    "2. 以管理员运行 install-jab.bat（启用 Java Access Bridge：jabswitch /install）",
    "3. 重新启动 Java 应用与 CYAgent",
    "4. 运行 run-bridge.bat 启动桥进程（需 JDK 11+）",
    "5. 说明：本组件提供 Java 应用自动化的接入通道（窗口列举/桥接骨架）；元素级拾取操作见后续版本",
  ],
};

module.exports = { buildChromium, buildFirefox, buildJava, findLocalJab, exportBundle, GUIDES };
