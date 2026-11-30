const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execSync } = require('child_process');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CHROME = process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe';
const extDir = path.join(__dirname, 'browser-ext');

async function testExtBridge(exe, label, round) {
  const profile = path.join(os.tmpdir(), `fc-${label}-extbridge-${round}`);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  fs.mkdirSync(profile, { recursive: true });

  const ExtBridge = require('./ext-bridge.js');
  // 用独立端口避免冲突
  const bridgePort = 9400 + round + (label === 'edge' ? 100 : 0);
  try { ExtBridge.start(bridgePort); } catch (_) {}
  // 修改扩展端口（通过环境变量或直接修改）
  // 注意：扩展 PORTS 是硬编码 [9337, 9336]，这里测试的是扩展是否能加载并响应

  const child = spawn(exe, [
    'https://www.baidu.com',
    `--remote-debugging-port=${9300 + round + (label === 'edge' ? 100 : 0)}`,
    `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--new-window',
    `--load-extension,${extDir}`,
  ], { detached: true, stdio: 'ignore' });
  child.unref();

  // 等扩展加载
  await new Promise(r => setTimeout(r, 5000));

  // 检查扩展是否加载
  const port = 9300 + round + (label === 'edge' ? 100 : 0);
  const pages = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).catch(() => []);
  const extPages = pages.filter(t => (t.url || '').startsWith('chrome-extension://'));
  const ourExt = extPages.find(t => (t.url || '').includes('nkeimhogjdpnpccoofpliimaahmaaom'));

  // 检查扩展 SW/背景页
  const sw = pages.find(t => t.type === 'service_worker' && (t.url || '').includes('chrome-extension://'));
  const bg = pages.find(t => t.type === 'background_page' && (t.url || '').includes('nkeimhogjdpnpccoofpliimaahmaaom'));

  // 尝试从扩展 SW 执行 chrome.tabs.query
  let tabsCount = -1, tabsTitle = '';
  const swTarget = sw || bg;
  if (swTarget && swTarget.webSocketDebuggerUrl) {
    const WebSocket = require('ws');
    const ws = new WebSocket(swTarget.webSocketDebuggerUrl, { handshakeTimeout: 5000 });
    const result = await new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), 5000);
      ws.on('open', () => {
        ws.send(JSON.stringify({
          id: 1, method: 'Runtime.evaluate',
          params: {
            expression: `(async () => {
              try {
                const tabs = await chrome.tabs.query({});
                return JSON.stringify({ count: tabs.length, first: tabs[0] ? { title: tabs[0].title, url: (tabs[0].url||'').slice(0,30) } : null });
              } catch(e) { return JSON.stringify({ error: e.message }); }
            })()`,
            awaitPromise: true, returnByValue: true,
          }
        }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw);
        if (msg.id === 1) {
          clearTimeout(t); try { ws.close(); } catch (_) {}
          resolve(msg.result?.result?.value);
        }
      });
      ws.on('error', () => { clearTimeout(t); resolve(null); });
    });
    if (result) {
      try {
        const r = JSON.parse(result);
        tabsCount = r.count ?? -1;
        tabsTitle = r.first?.title || r.error || '';
      } catch (_) {}
    }
  }

  killPid(child.pid);
  await new Promise(r => setTimeout(r, 300));
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}

  return {
    extLoaded: !!ourExt,
    extTargets: extPages.length,
    hasSW: !!sw,
    hasBG: !!bg,
    tabsCount,
    tabsTitle: tabsTitle.slice(0, 20),
  };
}

function killPid(pid) {
  try { execSync(`taskkill /F /T /PID ${pid} 2>nul`, { stdio: 'ignore' }); } catch (_) {}
}

(async () => {
  console.log("╔══════════════════════════════════════════════════════════════╗");
  console.log("║  扩展桥可靠性对比：Chrome vs Edge（多轮）                    ║");
  console.log("╚══════════════════════════════════════════════════════════════╝");

  const ROUNDS = 3;
  for (let r = 1; r <= ROUNDS; r++) {
    console.log(`\n── 第 ${r}/${ROUNDS} 轮 ──`);

    const cr = await testExtBridge(CHROME, "chrome", r);
    console.log(`  Chrome: extLoaded=${cr.extLoaded ? "✅" : "❌"} targets=${cr.extTargets} SW=${cr.hasSW ? "✅" : "❌"} BG=${cr.hasBG ? "✅" : "❌"} tabs=${cr.tabsCount} "${cr.tabsTitle}"`);

    const er = await testExtBridge(EDGE, "edge", r);
    console.log(`  Edge:   extLoaded=${er.extLoaded ? "✅" : "❌"} targets=${er.extTargets} SW=${er.hasSW ? "✅" : "❌"} BG=${er.hasBG ? "✅" : "❌"} tabs=${er.tabsCount} "${er.tabsTitle}"`);
  }

  process.exit(0);
})();
