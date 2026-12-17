"use strict";
const fs = require("fs");
const path = require("path");
const { spawn, exec, execSync } = require("child_process");

function jsFindEl(sel) {
  return `
    (function(){
      var s = ${JSON.stringify(sel || {})};
      var tried = [];
      function byXpath(x){
        try {
          var r = document.evaluate(x, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
          return r.singleNodeValue;
        } catch(e){ return null; }
      }
            function pickVisible(els) {
        return Array.from(els).filter(function(el) {
          if (!el || el.nodeType !== 1) return false;
          try { if (el.closest('template, script, style')) return false; } catch(e) {}
          var r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return false;
          try {
            var st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
          } catch(e) {}
          return el.offsetParent !== null || r.width > 0;
        });
      }
      function pickVisibleOrAll(els) {
        var vis = pickVisible(els);
        return vis.length > 0 ? vis : Array.from(els);
      }

function visible(el){
        if (!el) return false;
        var r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        var st = getComputedStyle(el);
        return st.visibility !== 'hidden' && st.display !== 'none' && st.opacity !== '0';
      }
      function isClickable(el){
        if (!el || el.nodeType !== 1) return false;
        var t = el.tagName;
        if (t === 'BUTTON' || t === 'A' || t === 'INPUT' || t === 'SELECT' || t === 'SUMMARY') return true;
        if (el.getAttribute('role') === 'button' || el.getAttribute('role') === 'link') return true;
        if (el.onclick || el.getAttribute('onclick') || el.getAttribute('ng-click') || el.getAttribute('@click') || el.getAttribute('data-click') || el.getAttribute('v-on:click')) return true;
        if (el.getAttribute('tabindex') != null) return true;
        if (el.getAttribute('type') === 'submit' || el.getAttribute('type') === 'button') return true;
        return false;
      }
      function climbClickable(el){
        var p = el, n = 0;
        while (p && n < 6) {
          if (isClickable(p)) return p;
          p = p.parentElement; n++;
        }
        return el;
      }
      function txFind(n){
        if (!n) return '';
        var t = '';
        try { t = n.innerText || ''; } catch(e){ t = ''; }
        if (!t) { try { t = n.value || ''; } catch(e){ t = ''; } }
        if (!t) { try { t = n.textContent || ''; } catch(e){ t = ''; } }
        return String(t).replace(/\\s+/g,' ').trim();
      }

      // ★ 新增: 语义属性选择器（data-*/aria-*/id/name 优先于位置选择器）
      function bySemantic(s){
        // 1) data-id / data-sku / data-item 等唯一标识
        var attrs = ['data-id','data-sku','data-item-id','data-uid','data-key','data-uuid','data-product-id','data-nid'];
        for (var a=0; a<attrs.length; a++) {
          if (s[attrs[a]]) {
            try { var el = document.querySelector('['+attrs[a]+'="'+s[attrs[a]]+'"]'); if (el) return el; } catch(e){}
          }
        }
        // 2) id 属性
        if (s.id) {
          try { var el2 = document.getElementById(s.id); if (el2) return el2; } catch(e){}
        }
        // 3) name 属性
        if (s.name) {
          try { var el3 = document.querySelector('[name="'+s.name+'"]'); if (el3) return el3; } catch(e){}
        }
        return null;
      }

      // ★ 新增: 宽松 CSS 匹配（去掉 :nth-child 等位置限定）
      function byLooseCss(css) {
        if (!css) return null;
        // 去掉 :nth-child(n) / :nth-of-type(n) / :eq(n) 等位置限定
        var loose = css.replace(/:nth-(child|of-type)\\([^)]+\\)/gi, '')
                       .replace(/:eq\\([^)]+\\)/gi, '')
                       .replace(/:first-child/gi, '')
                       .replace(/:last-child/gi, '');
        if (loose !== css) {
          try {
            var els = document.querySelectorAll(loose);
            if (els.length > 0) return els[0];
          } catch(e){}
        }
        return null;
      }

      // ★ 新增: Shadow DOM 穿透查找
      function deepQuery(root, selector) {
        try { var f = root.querySelector(selector); if (f) return f; } catch(e){}
        try {
          var all = root.querySelectorAll('*');
          for (var i = 0; i < all.length; i++) {
            if (all[i].shadowRoot) {
              var r = deepQuery(all[i].shadowRoot, selector);
              if (r) return r;
            }
          }
        } catch(e){}
        return null;
      }

      // ★ 多策略投票查找
      var candidates = [];
      function addCandidate(el, strategy, score) {
        if (el && !candidates.some(function(c){ return c.el === el; })) {
          candidates.push({ el: el, strategy: strategy, score: score });
        }
      }

      // 策略 1: 语义属性（最高优先级）
      var semEl = bySemantic(s);
      if (semEl) addCandidate(semEl, 'semantic', 100);

      // 策略 2: 精确 CSS
      if (s.css) {
        try {
          var cssEl = document.querySelector(s.css);
          if (cssEl) addCandidate(cssEl, 'css-exact', 90);
          // 也尝试 Shadow DOM 穿透
          var deepEl = deepQuery(document, s.css);
          if (deepEl) addCandidate(deepEl, 'css-deep', 85);
        } catch(e){}
        // 宽松 CSS
        var looseEl = byLooseCss(s.css);
        if (looseEl) addCandidate(looseEl, 'css-loose', 70);
      }

      // 策略 3: XPath
      if (s.xpath) {
        var xpEl = byXpath(s.xpath);
        if (xpEl) addCandidate(xpEl, 'xpath', 80);
        // 宽松 XPath（去掉位置索引）
        var looseXp = s.xpath.replace(/\\[\\d+\\]/g, '').replace(/\\[@[^\\]]+\\]/g, '');
        if (looseXp !== s.xpath) {
          try {
            var xr = document.evaluate(looseXp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
            if (xr.singleNodeValue) addCandidate(xr.singleNodeValue, 'xpath-loose', 60);
          } catch(e){}
        }
      }

      // 策略 4: 文本匹配
      if (s.text) {
        var allEls = document.querySelectorAll('button,a,input,textarea,span,div,h1,h2,h3,h4,h5,td,li,label,em,option,p');
        for (var ti=0; ti<allEls.length; ti++) {
          var txt = txFind(allEls[ti]);
          if (txt === s.text) { addCandidate(allEls[ti], 'text-exact', 75); break; }
          if (txt && txt.indexOf(s.text) >= 0 && txt.length <= s.text.length + 10) {
            addCandidate(allEls[ti], 'text-contains', 55);
          }
        }
      }

      // 策略 5: tag + class 组合
      if (s.tag && s.css) {
        var tagCls = s.css.split(/\\s*>\\s*|\\s+/).pop();
        try {
          var tcEls = document.querySelectorAll(s.tag + '.' + tagCls.replace(/^\\./, '').split('\\.')[0]);
          if (tcEls.length === 1) addCandidate(tcEls[0], 'tag-class', 65);
        } catch(e){}
      }

      // ★ 投票决策: 可见元素优先，同可见性取最高分
      if (candidates.length > 0) {
        // pickVisible 优先，然后按分数
        var vis = pickVisibleOrAll(candidates.map(function(c){ return c.el; }));
        if (vis.length > 0) {
          candidates = candidates.filter(function(c){ return vis.indexOf(c.el) >= 0; });
        }
        candidates.sort(function(a,b){ return b.score - a.score; });
        var winner = candidates[0];
        return winner.el;
      }
      return null;
    })()`;
}

function cdpPersistCall(wsUrl, method, params, timeoutMs) {
  return new Promise((resolve) => {
    let ent = _cdpPersist.get(wsUrl);
    const t = setTimeout(() => resolve({ ok: false, error: "CDP 超时" }), Math.max(2000, Number(timeoutMs) || 8000));
    const done = (v) => {
      clearTimeout(t);
      resolve(v);
    };
    const send = () => {
      const id = ent.nextId++;
      ent.pending.set(id, done);
      try {
        ent.ws.send(JSON.stringify({ id, method, params: params || {} }));
      } catch (e) {
        ent.pending.delete(id);
        done({ ok: false, error: "CDP 发送失败 " + (e && e.message) });
      }
    };
    if (ent && ent.ws && ent.ws.readyState === 1) return send();
    // 新建/重建连接
    let WebSocket;
    try {
      WebSocket = require("ws");
    } catch (e) {
      return done({ ok: false, error: "ws 不可用" });
    }
    const ws = new WebSocket(wsUrl, { handshakeTimeout: 1500 });
    ent = { ws, nextId: 1, pending: new Map() };
    _cdpPersist.set(wsUrl, ent);
    ws.on("error", (e) => {
      _cdpPersist.delete(wsUrl);
      done({ ok: false, error: "CDP " + (e && e.message) });
    });
    ws.on("close", () => {
      _cdpPersist.delete(wsUrl);
    });
    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg.id == null) return; // 事件推送忽略
      const cb = ent.pending.get(msg.id);
      if (!cb) return;
      ent.pending.delete(msg.id);
      if (msg.error) cb({ ok: false, error: msg.error.message || "CDP 错误" });
      else cb({ ok: true, result: msg.result });
    });
    ws.on("open", send);
  });
}

/** 当前活动页（供 getUrl/getTitle/导航复用） */

async function cdpActivePage(browserKey) {
  return withTimeout(waitCdpReady(browserKey, 6000), 6500, null);
}

/** 浏览器扩展目录：打包后 asar 内虚拟路径 → asar.unpacked 真实路径（--load-extension 需真实路径） */

async function waitCdpReady(browserKey, timeoutMs = 10000) {
  const t0 = Date.now();
  const session = browserKey && browserSessions.get(String(browserKey));
  const needUrl = session && session.url ? String(session.url).replace(/\/$/, "") : "";
  while (Date.now() - t0 < timeoutMs) {
    const found = await tryWebDomPick(browserKey);
    if (found) {
      const u = (found.page.url || "").replace(/\/$/, "");
      let _nu = needUrl, _uu = u; try { _nu = decodeURIComponent(needUrl); _uu = decodeURIComponent(u); } catch (_) {}; const urlOk = !needUrl || _uu === _nu || _uu.startsWith(_nu) || _nu.startsWith(_uu);
      if (urlOk || !needUrl) {
        // /json URL 先于导航提交（无头尤甚）：必须确认真实文档已非 about:blank 且 DOM 可查
        const doc = await cdpDocState(found.page.webSocketDebuggerUrl);
        const blank = !doc || !doc.href || /^about:blank/i.test(doc.href);
        if (!blank && (doc.ready === "interactive" || doc.ready === "complete" || doc.bodyLen > 0)) return found;
      }
    }
    await sleep(200);
  }
  // 最后兜底：仍验证文档非 about:blank（避免返回未就绪页面）
  const fallback = await tryWebDomPick(browserKey);
  if (fallback && fallback.page && fallback.page.webSocketDebuggerUrl) {
    const doc = await cdpDocState(fallback.page.webSocketDebuggerUrl);
    const blank = !doc || !doc.href || /^about:blank/i.test(doc.href);
    if (!blank) return fallback;
  }
  if (fallback && fallback.page) {
    const fu = (fallback.page.url || "").replace(/\/$/, "");
    let _fu = fu; try { _fu = decodeURIComponent(fu); } catch (_) {}
    if (!needUrl || _fu === needUrl || _fu.startsWith(needUrl) || needUrl.startsWith(_fu)) return fallback;
  }
  return fallback; // 即使 URL 不匹配也返回（调用方需处理），比 null 好
}

/**
 * 拾取策略（按优先级，全程不创建透明全屏遮罩，避免 Windows 死锁）：
 * 1. 应用内「打开网页」窗口 → 真实 DOM 悬停高亮 + 双击
 * 2. Chrome 调试端口 → 真实 DOM
 * 3. 都没有 → 返回 needTemplate，由界面打开模板拾取
 */
/** 浏览器 UI 交互拾取（Phase 310）：标签/地址栏/导航按钮/工具栏等浏览器本身元素
 *  浏览器 chrome 不在网页 DOM 中，用扩展 browserUI + CDP 枚举 → 列表选择 → 返回 ElementRef
 *  与 WEB_PICK_SCRIPT（网页 DOM 拾取）互补 */

async function cdpListTabs(browserKey) {
  // 扩展桥会话（1.12.91）：标签清单走扩展通道
  const extSess = browserKey && browserSessions.get(String(browserKey));
  if (extSess && extSess.ext) {
    let tabs = [];
    try {
      const lr = await ExtBridge.listTabs();
      tabs = (lr && lr.tabs) || [];
    } catch (_) {}
    return {
      ok: true,
      port: 0,
      tabs: tabs.map((t, i) => ({
        index: i,
        id: String(t.id || ""),
        url: t.url || "",
        title: t.title || "",
        ws: "",
        active: String(t.id) === String(extSess.extTabId),
      })),
    };
  }
  const ports = [9222, 9223, 9229];
  const session = browserKey && browserSessions.get(String(browserKey));
  const preferPort = session && session.port;
  const order = preferPort ? [preferPort, ...ports.filter((p) => p !== preferPort)] : ports;
  for (const port of order) {
    try {
      const list = await fetchJson(`http://127.0.0.1:${port}/json`);
      const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (pages.length) {
        return {
          ok: true,
          port,
          tabs: pages.map((p, i) => ({
            index: i,
            id: p.id,
            url: p.url || "",
            title: p.title || "",
            ws: p.webSocketDebuggerUrl,
            active: !!(session && session.tabId && session.tabId === p.id),
          })),
        };
      }
    } catch (_) {}
  }
  return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
}

/** 原始 CDP 方法调用（非 Runtime.evaluate：Page/Network/Target 等） */

function findBrowserExe(preference) {
  const { execSync } = require("child_process");
  function which(cmd) {
    try {
      const p = execSync("which " + cmd, { encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] }).trim();
      return p || null;
    } catch (_) { return null; }
  }
  const lists = {
    chrome: [which("google-chrome"), which("google-chrome-stable"), which("chromium-browser"), which("chromium")].filter(Boolean),
    edge: [which("microsoft-edge"), which("microsoft-edge-stable"), which("microsoft-edge-beta")].filter(Boolean),
    firefox: [which("firefox"), which("firefox-esr")].filter(Boolean),
    "360": ["/opt/browser360/browser360", which("360chrome"), which("360browser"), which("360se"), "/usr/bin/360chrome", "/usr/bin/360browser", "/opt/360chrome/360chrome", "/opt/360browser/360browser"].filter(Boolean),
    qax: ["/opt/qianxin.com/qaxbrowser/qaxbrowser", which("qaxbrowser"), "/opt/qaxbrowser/qaxbrowser"].filter(Boolean),
  };
  // 不降级：只用指定浏览器，找不到返回 null
  const order =
    preference === "chrome"
      ? ["chrome"]
      : preference === "edge"
        ? ["edge"]
        : preference === "firefox"
          ? ["firefox"]
          : preference === "360"
            ? ["360"]
            : preference === "qax"
              ? ["qax"]
              : null; // 未知浏览器类型 → 不猜，返回 null

  if (!order) return null;
  for (const name of order) {
    for (const p of lists[name] || []) {
      try {
        if (p && fs.existsSync(p)) return p;
      } catch (_) {}
    }
  }
  return null;
}

/** 从 inputs 提取元素选择器（兼容 ElementRef / selector / target / region / 字符串）
 *  也支持直接传入元素对象（scrape.list 的 container/nextPage 等场景） */

function browserPrefsFile() {
  return path.join(app.getPath("userData"), "browser-prefs.json");
}

async function allocCdpPort() {
  for (let p = 9222; p <= 9239; p++) {
    let busy = false;
    try {
      await fetchJson(`http://127.0.0.1:${p}/json/version`);
      busy = true; // 有调试端口在响应 = 被占用
    } catch (_) {}
    if (!busy) return p;
  }
  return 9222;
}
/** 浏览器全局偏好（无头默认等）→ userData/browser-prefs.json */

function resolveExtDir() {
  let d = path.join(__dirname, "browser-ext");
  if (fs.existsSync(path.join(d, "manifest.json"))) return d;
  const unpacked = d.replace("app.asar", "app.asar.unpacked");
  if (fs.existsSync(path.join(unpacked, "manifest.json"))) return unpacked;
  return null;
}

/** 检测浏览器扩展是否已加载（通过 CDP targets 查找 chrome-extension:// 目标） */

async function resolveExtTab(sess) {
  if (!sess || !sess.ext) return null;
  try {
    const lr = await ExtBridge.listTabs();
    const tabs = (lr && lr.tabs) || [];
    // 稳定身份（1.12.105）：身份在→只在本浏览器内跟随；身份失效（扩展重连旧版无 hello 等）→ 整体自适应回退
    const known = ExtBridge.clientIds();
    const idValid = sess.extClientId != null && known.indexOf(String(sess.extClientId)) >= 0;
    const own = idValid ? tabs.filter((t) => t.clientId === sess.extClientId) : [];
    // 放宽过滤：先按 URL，再按标题，最后用所有标签
    let web = idValid ? own.filter(isWebTab) : tabs.filter(isWebTab);
    if (!web.length) {
      const src = idValid ? own : tabs;
      web = src.filter(t => t.title && String(t.title).length > 0);
    }
    if (!web.length) {
      web = idValid ? own : tabs;
    }
    if (!web.length) return null;
    const locked = web.find((t) => String(t.id) === String(sess.extTabId));
    // tabLocked：findTab 明确指定了标签 → 强制使用，不走自适应回退
    if (sess.tabLocked && sess.extTabId) {
      if (locked) return sess.extTabId;
      // 锁定的标签已不在（可能被关闭）→ 降级为自适应
    }
    // 1.12.107 修1：仅当锁定标签=焦点窗的激活页（用户正看它）才保留——
    // 旧判定只看「在其窗口内激活」，多窗口时会把钩子注进后台窗口（能进拾取态但不高亮）
    if (locked && locked.active && locked.focused) return sess.extTabId;
    // 自适应（零选择）：激活网页（同窗优先）→ 同窗最近网页 → 全局最近网页；跳过内置页
    const focusedWin = web.find((t) => t.focused);
    const pool = focusedWin ? web.filter((t) => t.windowId === focusedWin.windowId) : web;
    const hit = pool.find((t) => t.active) || byMru(pool)[0] || byMru(web)[0];
    if (hit && String(hit.id) !== String(sess.extTabId)) {
      sess.extTabId = String(hit.id);
      sess.url = hit.url || sess.url;
    }
    if (hit && hit.clientId != null) sess.extClientId = hit.clientId;
    return sess.extTabId;
  } catch (_) {
    return sess.extTabId;
  }
}

/** 免绑定自适应认标签（1.12.102b）：前台浏览器优先（所见即所得）→ 当前/最近网页标签 → 隐式绑定；不弹任何选择 */

async function bindExtSession(key, j) {
  const tabId = String((j && j.tabId) || "");
  if (!tabId) return { ok: false, error: "扩展绑定缺少标签 ID，请重新点选标签" };
  if (!ExtBridge.connected()) {
    return { ok: false, error: "扩展桥未连接：请先安装「CYAgent 浏览器桥」扩展（扩展管理页有安装指引）" };
  }
  let hit = null;
  try {
    const lr = await ExtBridge.listTabs();
    const tabs = (lr && lr.tabs) || [];
    hit = tabs.find((t) => String(t.id) === tabId) || null;
  } catch (_) {}
  if (!hit) {
    return { ok: false, error: "扩展标签已失效（页面已关闭）：请重新点选" };
  }
  browserSessions.set(key, {
    url: hit.url || j.url || "",
    port: 0,
    exe: null,
    pid: null,
    tabId,
    ext: true,
    extTabId: tabId,
    extClientId: hit.clientId != null ? hit.clientId : null, // 多浏览器归属（1.12.101）
    title: hit.title || j.title || "",
    headless: false,
    external: true,
  });
  lastBrowserKey = key;
  return {
    ok: true,
    detail: `已绑定浏览器（${key} · 扩展标签「${String(hit.title || "").slice(0, 24)}」）`,
    vars: {
      [key]: key,
      [key + "_title"]: hit.title || "",
      [key + "_url"]: hit.url || "",
    },
    external: true,
    ext: true,
  };
}

async function sendKeysToBrowser(keys, windowTitle) {
  // keys: SendKeys 格式字符串，如 "^l"(Ctrl+L) "^t"(Ctrl+T) "{F5}" "%{LEFT}" "{ESC}"
  const title = String(windowTitle || "").replace(/'/g, "''");
  const k = String(keys || "").replace(/'/g, "''");
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
$proc = Get-Process chrome, msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object -First 1
if ($proc) {
  [Microsoft.VisualBasic.Interaction]::AppActivate($proc.Id)
  Start-Sleep -Milliseconds 200
  [System.Windows.Forms.SendKeys]::SendWait('${k}')
  Write-Host "ok"
} else {
  Write-Host "no-browser"
}`;
  return new Promise((resolve) => {
    const p = spawn("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("close", () => resolve({ ok: out.includes("ok"), detail: out.trim() }));
    p.on("error", (e) => resolve({ ok: false, error: e.message }));
    setTimeout(() => resolve({ ok: false, error: "timeout" }), 8000);
  });
}

/** 浏览器 chrome 常用快捷键（SendKeys 格式） */
const BROWSER_KEYS = {
  focusUrlBar: "^l",       // Ctrl+L
  newTab: "^t",            // Ctrl+T
  closeTab: "^w",          // Ctrl+W
  reload: "{F5}",          // F5
  hardReload: "^{F5}",     // Ctrl+F5
  back: "%{LEFT}",         // Alt+Left
  forward: "%{RIGHT}",     // Alt+Right
  escape: "{ESC}",         // Esc
  find: "^f",              // Ctrl+F
  print: "^p",             // Ctrl+P
  bookmark: "^d",          // Ctrl+D
  history: "^h",           // Ctrl+H
  downloads: "^j",         // Ctrl+J
  devTools: "{F12}",       // F12
  zoomIn: "^{+}",          // Ctrl++
  zoomOut: "^{-}",         // Ctrl+-
  zoomReset: "^0",         // Ctrl+0
};

let lastBrowserKey = "browser1";

/** 连接 CDP 页面并执行 JS；browserKey 为空则用最近浏览器 */

function pickLog(msg) {
  try {
    console.warn("[pick]", msg);
  } catch (_) {}
}

async function enumerateBrowserWindows() {
  // Linux: wmctrl 枚举浏览器窗口
  if (process.platform === "linux") {
    try {
      const { execSync } = require("child_process");
      const wmOut = execSync("wmctrl -lpG 2>/dev/null || true", { encoding: "utf8", timeout: 5000 });
      const lines = (wmOut || "").trim().split("\n").filter(Boolean);
      let procMap = {};
      try {
        const psOut = execSync("ps -eo pid,comm,args --no-headers 2>/dev/null || true", { encoding: "utf8", timeout: 5000 });
        for (const line of psOut.split("\n")) {
          const m = line.trim().match(/^(\d+)\s+(\S+)\s+(.*)/);
          if (!m) continue;
          const pid = parseInt(m[1]);
          const pname = (m[2] || "").toLowerCase();
          const args = m[3] || "";
          if (/chrome|chromium|360|qaxbrowser|msedge|firefox/i.test(pname) || /chrome|chromium|360|qax|msedge|firefox/i.test(args)) {
            procMap[pid] = { pname, args };
          }
        }
      } catch (_) {}
      const out = [];
      let zi = 0;
      for (const line of lines) {
        const m = line.match(/^(0x[0-9a-f]+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)/);
        if (!m) continue;
        const pid = parseInt(m[3]);
        const proc = procMap[pid];
        if (!proc) continue;
        const title = m[9] || "";
        const cli = proc.args;
        const portM = cli.match(/remote-debugging-port[=\s]+(\d+)/i);
        const um = cli.match(/https?:\/\/[^\s"]+/i);
        const pname = proc.pname;
        out.push({
          pid,
          title: String(title).slice(0, 80),
          x: parseInt(m[4]) || 0,
          y: parseInt(m[5]) || 0,
          w: parseInt(m[6]) || 0,
          h: parseInt(m[7]) || 0,
          port: portM ? parseInt(portM[1]) : 0,
          url: um ? um[0] : "",
          exe: cli.split(/\s+/)[0] || "",
          kind: pname.includes("msedge") ? "edge" : pname.includes("firefox") ? "firefox" : pname.includes("360") ? "360" : pname.includes("qax") ? "qax" : "chrome",
          z: zi++,
        });
      }
      return out;
    } catch (e) {
      return [];
    }
  }
  // Win32 浏览器窗口：按 Z 序（顶在前）枚举 + 精确矩形（left/top/right/bottom → x/y/w/h）
  const ps = `
$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public class EW {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public struct R { public int L,T,Rt,B; }
  public static List<string> Collect() {
    var list = new List<string>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int len = GetWindowTextLength(h);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(h, sb, sb.Capacity);
      uint pid; GetWindowThreadProcessId(h, out pid);
      R r; GetWindowRect(h, out r);
      // z 序：EnumWindows 自顶向底
      list.Add(pid + "|" + r.L + "|" + r.T + "|" + (r.Rt - r.L) + "|" + (r.B - r.T) + "|" + sb.ToString().Replace("|", " "));
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@
$procs = Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe' OR Name='firefox.exe' OR Name='360se.exe' OR Name='360chrome.exe' OR Name='360chrome_x64.exe' OR Name='qqbrowser.exe' OR Name='sogouexplorer.exe' OR Name='brave.exe' OR Name='opera.exe' OR Name='vivaldi.exe' OR Name='iexplore.exe'"
$cli = @{}
$exeMap = @{}
$nameMap = @{}
foreach ($p in $procs) {
  $cli[[int]$p.ProcessId] = $p.CommandLine
  $exeMap[[int]$p.ProcessId] = $p.ExecutablePath
  $nameMap[[int]$p.ProcessId] = $p.Name
}
$out = @()
$zi = 0
foreach ($line in [EW]::Collect()) {
  $parts = $line -split "\\|"
  # 勿用 $pid —— PowerShell 只读自动变量（赋值被吞），必须换名
  $procId = [int]$parts[0]
  if (-not $cli.ContainsKey($procId)) { continue }
  $out += [PSCustomObject]@{ pid=$procId; title=$parts[5]; x=[int]$parts[1]; y=[int]$parts[2]; w=[int]$parts[3]; h=[int]$parts[4]; cli=$cli[$procId]; exe=$exeMap[$procId]; pname=$nameMap[$procId]; z=$zi }
  $zi++
}
ConvertTo-Json -InputObject @($out) -Compress`;
  const out = await new Promise((resolve) => {
    // 多行 PS + Add-Type here-string 走 -Command 会被参数解析弄坏——落临时 .ps1 用 -File 跑
    // 必须带 UTF-8 BOM：无 BOM 时 PowerShell 5.1 按 ANSI 读，脚本里的中文注释会把 Add-Type 弄坏
    const psFile = path.join(require("os").tmpdir(), "cyagent-winenum-" + Date.now() + ".ps1");
    try { fs.writeFileSync(psFile, "\uFEFF" + ps, "utf8"); } catch (_) { return resolve(""); }
    execFileCb("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psFile], { timeout: 10000 }, (err, stdout) => {
      try { fs.unlinkSync(psFile); } catch (_) {}
      resolve(err ? "" : stdout);
    });
  });
  let arr = [];
  try { arr = JSON.parse(out || "[]"); } catch (_) {}
  if (!Array.isArray(arr)) arr = arr ? [arr] : [];
  return arr.map((w) => {
    const cli = String(w.cli || "");
    const portM = cli.match(/remote-debugging-port[=\s]+(\d+)/i);
    const um = cli.match(/https?:\/\/[^\s"]+/i);
    const pname = String(w.pname || "").toLowerCase();
    return {
      pid: w.pid,
      title: String(w.title || "").slice(0, 80),
      x: Number(w.x) || 0,
      y: Number(w.y) || 0,
      w: Number(w.w) || 0,
      h: Number(w.h) || 0,
      port: portM ? Number(portM[1]) : 0,
      url: um ? um[0] : "",
      exe: String(w.exe || ""),
      kind: pname.includes("msedge") ? "edge" : pname.includes("firefox") ? "firefox" : pname.includes("360") ? "360" : pname.includes("qax") ? "qax" : pname.includes("qqbrowser") ? "qq" : pname.includes("sogou") ? "sogou" : pname.includes("brave") ? "brave" : pname.includes("opera") ? "opera" : pname.includes("vivaldi") ? "vivaldi" : pname.includes("iexplore") ? "ie" : "chrome",
      z: Number(w.z) || 0,
    };
  });
}

/** 全虚拟屏矩形（多显示器并集，DIP）——拾取遮罩应盖全部显示器（P2-⑧） */

function cdpRawCall(wsUrl, method, params, timeoutMs) {
  return new Promise((resolve) => {
    let WebSocket;
    try {
      WebSocket = require("ws");
    } catch (e) {
      return resolve({ ok: false, error: "ws 不可用" });
    }
    const ws = new WebSocket(wsUrl, { handshakeTimeout: 1500 });
    const t = setTimeout(() => {
      try {
        ws.close();
      } catch (_) {}
      resolve({ ok: false, error: "CDP 超时" });
    }, Math.max(2000, Number(timeoutMs) || 8000));
    ws.on("error", (e) => {
      clearTimeout(t);
      resolve({ ok: false, error: "CDP " + (e && e.message) });
    });
    ws.on("open", () => {
      ws.send(JSON.stringify({ id: 1, method, params: params || {} }));
    });
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw);
        // 忽略事件推送（Network.* 等事件 id 为空），只认本请求的响应
        if (msg.id !== 1) return;
        clearTimeout(t);
        try {
          ws.close();
        } catch (_) {}
        if (msg.error) return resolve({ ok: false, error: msg.error.message || "CDP 错误" });
        resolve({ ok: true, result: msg.result });
      } catch (e) {
        clearTimeout(t);
        try {
          ws.close();
        } catch (_) {}
        resolve({ ok: false, error: e && e.message });
      }
    });
  });
}

/** 对当前页执行原始 CDP 方法 */

module.exports = { jsFindEl, cdpPersistCall, cdpActivePage, waitCdpReady, cdpListTabs, findBrowserExe, browserPrefsFile, allocCdpPort, resolveExtDir, resolveExtTab, bindExtSession, sendKeysToBrowser, pickLog, enumerateBrowserWindows, cdpRawCall };
