/* ═══ browser.* 命令模块（浏览器域，状态隔离版）═══ */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawn, exec, execSync } = require("child_process");
const ExtBridge = require("../ext-bridge.js");
const {
  jsFindEl, cdpPersistCall, cdpActivePage, waitCdpReady, cdpListTabs,
  findBrowserExe, browserPrefsFile, allocCdpPort,
  resolveExtDir, resolveExtTab, bindExtSession,
  sendKeysToBrowser, pickLog, enumerateBrowserWindows, cdpRawCall, fetchJson
} = require("./browser-utils.js");
module.exports = {
  "browser.open": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      let url = String(V("url", "")).trim();
      if (!url) return { ok: false, error: "网址为空" };
      // 本地路径（D:\xxx 或 file://）不加 https:// 前缀
      if (!/^https?:\/\//i.test(url) && !/^file:/i.test(url) && !/^[a-zA-Z]:[\\/]/.test(url)) url = "https://" + url;
      // 裸 Windows 路径 → file:// URL（Chrome 不认裸路径，CDP URL 比对也需一致）
      if (/^[a-zA-Z]:[\\/]/.test(url)) {
        try { url = require("url").pathToFileURL(url).href; } catch (_) { url = "file:///" + url.replace(/\\/g, "/"); }
      }
      const browser = String(V("browser", "chrome")).toLowerCase();
      // 无头：显式 是/否 优先（兼容旧流程里的英文 yes/no/global）；「跟随全局」读浏览器偏好（默认有界面）
      const hlRaw = String(V("headless", "跟随全局") || "跟随全局").trim().toLowerCase();
      let headless;
      if (hlRaw === "是" || hlRaw === "yes" || hlRaw === "true") headless = true;
      else if (hlRaw === "否" || hlRaw === "no" || hlRaw === "false") headless = false;
      else {
        try {
          const raw = fs.readFileSync(browserPrefsFile(), "utf8");
          headless = !!(JSON.parse(raw) || {}).headless;
        } catch (_) {
          headless = false;
        }
      }

      // 用 Chrome/Edge + 远程调试端口启动，便于真实网页元素拾取
      // 会话级隔离：每个浏览器变量独立 profile+端口——共享 profile 时新实例会被
      // 存活实例合并（Singleton），无头/端口参数被忽略，CDP 还会连到旧标签页
      try {
        const _la = process.env.LOCALAPPDATA || '';
        require('fs').appendFileSync('D:\\1234\\diag.txt', 'FIND-EXE: type=' + typeof findBrowserExe + ' browser=' + browser + '\\r\n');
        const _p1 = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
        const _p2 = _la + '\\Microsoft\\Edge\\Application\\msedge.exe';
        require('fs').appendFileSync('D:\\1234\\diag.txt', 'FIND-EXE: p1 exists=' + require('fs').existsSync(_p1) + ' p2=' + _p2 + ' exists=' + require('fs').existsSync(_p2) + '\\r\n');
        const _r = findBrowserExe(browser);
        require('fs').appendFileSync('D:\\1234\\diag.txt', 'FIND-EXE: result=' + _r + '\\r\n');
      } catch(_e) { require('fs').appendFileSync('D:\\1234\\diag.txt', 'FIND-EXE ERR: ' + _e.message + '\\r\n'); }
      const exe = findBrowserExe(browser);
      if (exe) {
        const varName = String(V("var", "browser1") || "browser1");
        const key = varName;
        const prev = browserState.sessions.get(key);
        // profile 含浏览器类型（chrome/edge/firefox），避免不同浏览器共享同一 profile
        const browserTag = String(browser || "chrome").replace(/[^\w]/g, "");
        const profile = path.join(app.getPath("temp"), "flowcraft-rpa-profile-" + key + "-" + browserTag);
        // 单例清场：同 profile 存活实例会吞掉 --headless 等启动参数（旧无头实例在时，
        // headless=否 的新进程只是往旧无头实例里开标签——模式不同/无会话/换了浏览器类型时必须先杀残留）
        const sameMode = !!(prev && prev.pid && prev.port && prev.exe === exe && !!prev.headless === !!headless);
        if (!sameMode) {
          try {
            const frag = "flowcraft-rpa-profile-" + String(key).replace(/[^\w-]/g, "_");
            // 杀旧进程：匹配该变量的所有浏览器类型（chrome+msedge）
            const killPs = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -like '*" + frag + "*' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }";
            await runPsCount(killPs);
            await sleep(400);
          } catch (_) {}
          // 清理 CDP 冲突文件（损坏的 profile 会导致 CDP 不启动）
          try {
            const p = profile;
            if (fs.existsSync(p)) {
              for (const f of ["Singleton*", "lockfile", "DevToolsActivePort"]) {
                const glob = require("path").join(p, f);
                try {
                  const files = fs.readdirSync(p).filter(n => n.match(new RegExp(f.replace("*", ".*"))));
                  for (const fn of files) {
                    try { fs.unlinkSync(path.join(p, fn)); } catch (_) {}
                  }
                } catch (_) {}
              }
            }
          } catch (_) {}
          browserState.sessions.delete(key);
        }
        let port;
        if (sameMode && prev) {
          port = Number(prev.port); // 同变量同模式重开：复用实例（开新标签）
        } else {
          port = await allocCdpPort();
        }
        try {
          fs.mkdirSync(profile, { recursive: true });
        } catch (_) {}
        try {
          // CYAgent 浏览器桥扩展：随 browser.open 自动加载到独立 profile
          const extDir = resolveExtDir();
          const loadExt = extDir ? `,${extDir}` : "";
          const args = [
            url,
            `--remote-debugging-port=${port}`,
            "--user-data-dir=" + profile,
            "--no-first-run",
            "--no-default-browser-check",
            "--new-window",
            "--allow-file-access-from-files",
            // Edge 的 --load-extension 不稳定，必须配合 --disable-extensions-except 才可靠
            ...(loadExt ? (/edge|msedge/i.test(String(exe)) ? [`--disable-extensions-except${loadExt}`, `--load-extension${loadExt}`] : [`--load-extension${loadExt}`]) : []),
          ];
          if (headless) {
            args.push("--headless=new");
            // 无头默认视口约 780×580（<768 移动断点）→ 站点回移动版布局，桌面选择器找不到元素
            args.push("--window-size=1440,900");
            // UA 去掉 HeadlessChrome 标记，避免站点按无头返回另一套 DOM
            args.push("--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
            args.push("--hide-scrollbars");
          }
          const child = spawn(exe, args, { detached: true, stdio: "ignore" });
          child.unref();
          browserState.browserInfo = { exe, port, url };
          browserState.sessions.set(key, { url, port, exe, pid: child.pid, headless: !!headless });
          // 连接扩展桥（跨域 iframe 支持）—— 等待扩展连上（最多 5 秒）
          try {
            let _extHit = null;
            for (let _ei = 0; _ei < 20; _ei++) {
              await new Promise(r2 => setTimeout(r2, 500));
              try {
                const _lr = await ExtBridge.listTabs();
                const _tabs = (_lr && _lr.tabs) || [];
                if (_tabs.length > 0) {
                  const _web = _tabs.filter(t => t.url && !/^(chrome|edge|about|chrome-extension):/i.test(t.url));
                  const _needU = String(url || "").replace(/\/$/, "");
                  _extHit = _web.find(t => { const tu = String(t.url || "").replace(/\/$/, ""); let _tu = tu, _nu = _needU; try { _tu = decodeURIComponent(tu); _nu = decodeURIComponent(_needU); } catch(_e) {} return _tu === _nu || _tu.startsWith(_nu) || _nu.startsWith(_tu); }) || _web.find(t => t.active) || _web[0] || _tabs[0];
                }
              } catch (_) {}
            }
            if (_extHit) {
              const _sess2 = browserState.sessions.get(key);
              if (_sess2) {
                _sess2.ext = true;
                _sess2.extTabId = String(_extHit.id);
                _sess2.extClientId = _extHit.clientId != null ? _extHit.clientId : null;
                
              }
            } else {
              
            }
          } catch (_extE) {
            
          }
          try {
            const _lr = await ExtBridge.listTabs();
            const _tabs = (_lr && _lr.tabs) || [];
            const _web = _tabs.filter(t => t.url && !/^(chrome|edge|about|chrome-extension):/i.test(t.url));
            const _hit = _web.find(t => t.active) || _web[0] || _tabs[0];
            if (_hit) {
              const _sess2 = browserState.sessions.get(key);
              if (_sess2) {
                _sess2.ext = true;
                _sess2.extTabId = String(_hit.id);
                _sess2.extClientId = _hit.clientId != null ? _hit.clientId : null;
              }
            }
          } catch (_extE) {}
          browserState.lastKey = key;
          // 确保 ext 桥已连接（163 等页面加载慢）
          for (let _wi = 0; _wi < 10; _wi++) {
            const _chk = browserState.sessions.get(key);
            if (_chk && _chk.ext && _chk.extTabId) break;
            await sleep(500);
          }
          // 等 CDP 就绪（内层超时须小于外层 timeoutMs，否则外层先超时）
          const innerTimeout = Math.min(15000, Math.max(5000, (Number(timeoutMs) || 30000) - 3000));
          let ready = await waitCdpReady(key, innerTimeout);
          // CDP 失败 → profile 可能损坏 → 删除后重建重试
          if (!ready) {
            pickLog("CDP not ready, recreating profile...");
            try { process.kill(Number(child.pid), "SIGKILL"); } catch (_) {}
            await sleep(500);
            try {
              for (const f of fs.readdirSync(profile)) {
                try { fs.rmSync(path.join(profile, f), { recursive: true, force: true }); } catch (_) {}
              }
            } catch (_) {}
            const port2 = await allocCdpPort();
            const retryExtDir = resolveExtDir();
            const retryExt = retryExtDir ? `,${retryExtDir}` : "";
            const child2 = spawn(exe, [url, `--remote-debugging-port=${port2}`, "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--new-window", "--allow-file-access-from-files", ...(retryExt ? [`--load-extension${retryExt}`] : [])], { detached: true, stdio: "ignore" });
            child2.unref();
            browserState.sessions.set(key, { url, port: port2, exe, pid: child2.pid, headless: !!headless });
            ready = await waitCdpReady(key, 8000);
          }
          // Edge 扩展已在启动参数中用 --disable-extensions-except 可靠加载，无需重试
          return {
            ok: true,
            detail: ready
              ? `已打开 ${url}（浏览器变量 ${key} · 已就绪${headless ? " · 无头" : ""}）`
              : `已打开 ${url}（浏览器变量 ${key} · 等待调试连接${headless ? " · 无头" : ""}）`,
            vars: { [varName]: key },
            headless: !!headless,
          };
        } catch (e) {
          pickLog("spawn browser " + (e && e.message));
          return { ok: false, error: "浏览器启动失败: " + ((e && e.message) || e) };
        }
      }

      // 未找到指定浏览器 → 明确报错（不做系统默认降级）
      return { ok: false, error: `未找到 ${browser} 浏览器——请确认已安装。可用浏览器：Chrome / Edge / Firefox / 360` };
  },

  "browser.bind": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 绑定浏览器 = 建立连接，不找标签（标签识别交给 browser.findTab）
      const varName = String(V("var", "browser1") || "browser1");
      const key = varName;
      const brType = String(V("browserType", "") || "").toLowerCase();

      // ── browserType 自动绑定（优先：只绑定浏览器连接，不绑标签）──
      if (brType) {
        // 查找浏览器窗口信息（获取 PID 用于关闭）
        let frontWin = null;
        try {
          const wins = await enumerateBrowserWindows();
          const filtered = (wins || []).filter((w) => String(w.kind || w.name || "").toLowerCase().includes(brType));
          frontWin = filtered.find((w) => Number(w.w) > 40 && Number(w.h) > 40 && w.title) || null;
        } catch (_) {}

        // 1) 扩展桥在线 → 绑定扩展桥连接（不指定标签，按 browserType 过滤）
        if (ExtBridge.connected()) {
          const lr = await ExtBridge.listTabs();
          let tabs = (lr && lr.tabs) || [];
          // 按浏览器类型过滤——kind 为空时不过滤（扩展未发 hello 的降级场景）
          const brTyped = tabs.filter((t) => {
            const kind = String(t.kind || "").toLowerCase();
            return !kind || kind.includes(brType);
          });
          if (brTyped.length) tabs = brTyped;
          const first = tabs.length ? tabs[0] : null;
          // 双通道：扩展桥 + CDP 端口同时存（任一通道失败另一通道兜底）
          browserState.sessions.set(key, {
            url: "", port: frontWin && Number(frontWin.port) > 0 ? Number(frontWin.port) : 0,
            exe: null,
            pid: frontWin?.pid || null,
            tabId: "",
            ext: true,
            extTabId: "",
            extClientId: first?.clientId != null ? first.clientId : null,
            title: "", headless: false, external: true,
            tabLocked: false, browserType: brType,
          });
          browserState.lastKey = key;
          return {
            ok: true, ext: true,
            detail: `已绑定浏览器（${brType} · 扩展桥${frontWin && frontWin.port ? " + CDP " + frontWin.port : ""}）`,
            vars: { [varName]: key },
          };
        }
        // 2) CDP 兜底
        if (frontWin && Number(frontWin.port) > 0) {
          browserState.sessions.set(key, {
            url: "", port: Number(frontWin.port), exe: null,
            pid: frontWin.pid || null,  // 存 PID 用于关闭
            tabId: "", headless: false, external: true,
            tabLocked: false, browserType: brType,
          });
          browserState.lastKey = key;
          return {
            ok: true, ext: false,
            detail: `已绑定浏览器（CDP ${frontWin.port} · ${brType}）`,
            vars: { [varName]: key },
          };
        }
        return { ok: false, error: `未找到 ${brType} 浏览器——请先打开浏览器` };
      }

      // ── 旧参数兼容（ins.browser 显式绑定 / port/tabBy/tabValue）──
      let target = null;
      const rawT = String(ins.browser != null && typeof ins.browser === "object" ? JSON.stringify(ins.browser) : V("browser", "") || "").trim();
      if (rawT) {
        try {
          const j = typeof ins.browser === "object" && ins.browser ? ins.browser : JSON.parse(rawT);
          if (j && j.ext) {
            return await bindExtSession(key, j);
          }
          if (j && j.port) target = j;
        } catch (_) {}
      }
      if (target) {
        let list = null;
        try {
          list = await fetchJson(`http://127.0.0.1:${Number(target.port)}/json`);
        } catch (_) {}
        const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
        const hit = target.tabId ? pages.find((p) => p.id === target.tabId) : pages[0];
        if (!hit) {
          return { ok: false, error: "绑定目标已失效（标签已关闭或浏览器已退出）：请重新点「🖐 拾取浏览器」再选" };
        }
        browserState.sessions.set(key, {
          url: hit.url || target.url || "",
          port: Number(target.port), exe: null, pid: null,
          tabId: hit.id, headless: false, external: true, tabLocked: false,
        });
        browserState.lastKey = key;
        return {
          ok: true,
          detail: `已绑定浏览器（${key} · 标签「${String(hit.title || target.title || "").slice(0, 24)}」）`,
          vars: { [varName]: key, [varName + "_title"]: hit.title || target.title || "", [varName + "_url"]: hit.url || target.url || "" },
          external: true,
        };
      }
      // ── 旧参数静默兼容（port/tabBy/tabValue）──
      const port = Math.max(1, Number(V("port", 9222)) || 9222);
      const tabBy = String(V("tabBy", "active") || "active");
      const tabValue = String(V("tabValue", "") || "").trim();
      const sec = Math.max(2, Number(V("timeout", 10)) || 10);
      const t0 = Date.now();
      let version = null, list = null;
      // 轮询探测调试端点（外部实例可能正在启动）
      while (Date.now() - t0 < sec * 1000) {
        try {
          version = await fetchJson(`http://127.0.0.1:${port}/json/version`);
          list = await fetchJson(`http://127.0.0.1:${port}/json`);
          break;
        } catch (_) {
          await sleep(300);
        }
      }
      if (!version || !list) {
        return {
          ok: false,
          error: `未发现调试端口浏览器（127.0.0.1:${port} 无响应）：请在命令面板点「🖐 选择浏览器」手动绑定，或用 --remote-debugging-port=${port} 启动 Chrome/Edge`,
        };
      }
      const pages = (list || []).filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (!pages.length) {
        return { ok: false, error: `调试端口 ${port} 有响应但没有可绑定的标签页` };
      }
      // 标签选择：active=首个（激活页在列表头）；url/title=模糊匹配
      let hit = null;
      if (tabBy === "url" && tabValue) {
        hit = pages.find((p) => String(p.url || "").toLowerCase().includes(tabValue.toLowerCase()));
      } else if (tabBy === "title" && tabValue) {
        hit = pages.find((p) => String(p.title || "").toLowerCase().includes(tabValue.toLowerCase()));
      } else {
        hit = pages[0];
      }
      if (!hit) {
        const cand = pages.slice(0, 3).map((p) => `「${(p.title || "").slice(0, 20)}」${String(p.url || "").slice(0, 40)}`).join(" · ");
        return {
          ok: false,
          error: `${pages.length} 个标签中未匹配到${tabBy === "url" ? "网址" : "标题"}含「${tabValue}」的标签。候选：${cand}`,
        };
      }
      browserState.sessions.set(key, {
        url: hit.url || "",
        port,
        exe: null,
        pid: null,
        tabId: hit.id,
        headless: false,
        external: true,
      });
      browserState.lastKey = key;
      return {
        ok: true,
        detail: `已绑定调试浏览器（${key} · 端口 ${port} · 标签「${String(hit.title || "").slice(0, 24)}」 · 共 ${pages.length} 个标签）`,
        vars: {
          [varName]: key,
          [varName + "_title"]: hit.title || "",
          [varName + "_url"]: hit.url || "",
          [varName + "_tabs"]: pages.length,
        },
        external: true,
      };
  },

  "browser.findTab": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 标签页识别（Phase browser）：按文字内容匹配已绑定浏览器的标签页
      const brKey = String(V("browser", "browser1") || "browser1");
      const tabText = String(V("tabText", "") || "").trim();
      const matchMode = String(V("matchMode", "contains") || "contains").toLowerCase();
      const outVar = String(V("var", "tab1") || "tab1");
      const sec = Math.max(2, Number(V("timeout", 5)) || 5);
      if (!tabText) return { ok: false, error: "请输入标签页匹配文字" };

      const sess = browserState.sessions.get(brKey) || (browserState.lastKey && browserState.sessions.get(browserState.lastKey));
      if (!sess) return { ok: false, error: `浏览器「${brKey}」未绑定，请先用 browser.bind 绑定` };

      // 获取标签页列表（兼容扩展桥和 CDP 两种格式）
      let list = null;
      if (sess.ext && ExtBridge) {
        try {
          const lr = await ExtBridge.listTabs(sess);
          list = (lr && lr.tabs) || [];  // 提取 tabs 数组
        } catch (_) {}
      }
      if (!list && sess.port) {
        try { list = await fetchJson(`http://127.0.0.1:${sess.port}/json`); } catch (_) {}
      }
      // 扩展桥标签无 type 字段，CDP 标签有 type:"page"——统一过滤
      const pages = (list || []).filter((t) => {
        if (t.type === "page") return true; // CDP 格式
        if (!t.type && t.url) return /^(https?|file):/i.test(String(t.url || "")); // 扩展桥格式
        return false;
      });
      if (!pages.length) return { ok: false, error: "未获取到标签页列表" };

      // 匹配
      const t0 = Date.now();
      while (Date.now() - t0 < sec * 1000) {
        for (const p of pages) {
          const title = String(p.title || "");
          let matched = false;
          if (matchMode === "equals") matched = title === tabText;
          else if (matchMode === "regex") { try { matched = new RegExp(tabText).test(title); } catch (_) { matched = false; } }
          else matched = title.toLowerCase().includes(tabText.toLowerCase());
          if (matched) {
            // 切换到目标标签页并更新会话（关键：必须更新 extTabId/tabId，否则后续命令找不到标签）
            if (sess.ext && ExtBridge) {
              try { await ExtBridge.activateTab(sess, p.id); } catch (_) {}
              // 更新会话的 extTabId + tabLocked 标志，让 resolveExtTab 锁定到正确标签
              browserState.sessions.set(brKey, { ...sess, extTabId: String(p.id), ext: true, tabLocked: true, url: p.url || sess.url });
            } else if (sess.port) {
              browserState.sessions.set(brKey, { ...sess, tabId: p.id, tabLocked: true });
            }
            return {
              ok: true,
              detail: `已找到标签页「${title}」`,
              vars: {
                [outVar]: p.id,
                [outVar + "_tabId"]: p.id,
                [outVar + "_title"]: title,
                [outVar + "_url"]: p.url || "",
              },
            };
          }
        }
        await sleep(500);
      }
      const cand = pages.slice(0, 5).map((p) => `「${String(p.title || "").slice(0, 20)}」`).join(" · ");
      return { ok: false, error: `${sec}秒内未匹配到含「${tabText}」的标签页。候选：${cand}` };
  },

  "browser.pickUI": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 浏览器 UI 元素拾取（扩展优先 + CDP 增强）：标签/地址栏/按钮/菜单
      const brKey = String(V("browser", "browser1") || "browser1");
      const targetType = String(V("targetType", "任意") || "任意");
      const targetText = String(V("targetText", "") || "").trim();
      const outVar = String(V("var", "uiElement") || "uiElement");

      const sess = browserState.sessions.get(brKey) || (browserState.lastKey && browserState.sessions.get(browserState.lastKey));
      if (!sess) return { ok: false, error: `浏览器「${brKey}」未绑定，请先用 browser.bind 绑定` };

      /** 构建统一 ElementRef 结果 */
      const buildUIResult = (hit, source) => {
        const isUrlBar = hit.kind === "urlBar" || hit.isUrlBar || hit.role === "textField";
        const isTab = hit.kind === "tab" || hit.role === "tab" || hit.role === "tabList";
        const label = isUrlBar ? "地址栏" : isTab ? "标签页" : "UI元素";
        return {
          ok: true,
          detail: `已拾取${label}「${hit.name || ""}」（${source}）`,
          vars: {
            [outVar]: JSON.stringify(hit),
            [outVar + "_name"]: hit.name || "",
            [outVar + "_type"]: hit.type || hit.role || "",
            [outVar + "_role"]: hit.role || "",
            [outVar + "_x"]: hit.bbox?.x || 0,
            [outVar + "_y"]: hit.bbox?.y || 0,
          },
          element: hit,
          source,
        };
      };

      /** 按 targetType + targetText 过滤候选 */
      const filterCandidates = (all) => {
        let cands = all;
        if (targetType === "地址栏") cands = cands.filter(e => e.kind === "urlBar" || e.isUrlBar || e.role === "textField");
        else if (targetType === "标签页") cands = cands.filter(e => e.kind === "tab" || e.role === "tab");
        else if (targetType === "按钮") cands = cands.filter(e => e.role === "button" || e.kind === "back" || e.kind === "forward" || e.kind === "reload");
        if (targetText) {
          const matched = cands.filter(e =>
            String(e.name || "").toLowerCase().includes(targetText.toLowerCase()) ||
            String(e.value || "").toLowerCase().includes(targetText.toLowerCase()) ||
            String(e.title || "").toLowerCase().includes(targetText.toLowerCase())
          );
          if (matched.length) cands = matched;
        }
        return cands;
      };

      // ═══ 通道 1：扩展桥优先（装了扩展就能识别）═══
      if (ExtBridge.connected()) {
        try {
          const uiResult = await ExtBridge.listBrowserUI(sess.extClientId);
          if (uiResult && uiResult.ok) {
            const allElements = [];

            // 标签页：扩展优先，title/url 缺失时从 CDP /json 补全
            let extTabs = uiResult.tabs || [];
            if (sess.port) {
              try {
                const cdpList = await fetchJson(`http://127.0.0.1:${Number(sess.port)}/json`);
                const cdpPages = (cdpList || []).filter(t => t.type === "page");
                if (!extTabs.length) {
                  // 扩展无标签 → 全部从 CDP 来
                  extTabs = cdpPages.map(t => ({
                    tabId: t.id, title: t.title || "", url: t.url || "",
                    active: true, role: "tab",
                  }));
                } else {
                  // 扩展有标签但 title/url 为空 → CDP 补全
                  for (const et of extTabs) {
                    if (!et.title || !et.url) {
                      const match = cdpPages.find(p => String(p.id) === String(et.tabId));
                      if (match) { et.title = et.title || match.title; et.url = et.url || match.url; }
                    }
                  }
                  // 扩展标签数 < CDP 标签数 → 补充缺失的
                  const extIds = extTabs.map(t => String(t.tabId));
                  for (const p of cdpPages) {
                    if (!extIds.includes(String(p.id))) {
                      extTabs.push({ tabId: p.id, title: p.title || "", url: p.url || "", active: false, role: "tab" });
                    }
                  }
                }
              } catch (_) {}
            }
            for (const t of extTabs) {
              allElements.push({
                kind: "tab", role: "tab",
                name: t.title || "", value: t.url || "",
                tabId: t.tabId, windowId: t.windowId,
                active: !!t.active, focused: !!t.focused,
                bbox: { x: 0, y: 0, w: 0, h: 0 },
              });
            }

            // 地址栏
            if (uiResult.urlBar) {
              allElements.push({
                kind: "urlBar", role: "textField",
                name: uiResult.urlBar.name || "地址栏",
                value: uiResult.urlBar.value || "",
                bbox: uiResult.urlBar.bbox || { x: 0, y: 0, w: 0, h: 0 },
              });
            }

            // 导航按钮
            for (const b of (uiResult.navButtons || [])) {
              allElements.push({
                kind: b.kind || "button", role: "button",
                name: b.name || "", enabled: !!b.enabled,
                bbox: { x: 0, y: 0, w: 0, h: 0 },
              });
            }

            const cands = filterCandidates(allElements);
            if (cands.length) {
              return buildUIResult(cands[0], "扩展桥");
            }
          }
        } catch (_) {}
      }

      // ═══ 通道 2：CDP 增强（页面级 AX 树，网页元素）═══
      if (sess.port) {
        try {
          const { getPageWsUrl, getBrowserUITree } = require("../ax-picker.js");
          const pageWsUrl = await getPageWsUrl(Number(sess.port), sess.tabId);
          if (pageWsUrl) {
            const axResult = await getBrowserUITree(pageWsUrl);
            let cands = filterCandidates(axResult.elements || []);
            if (cands.length) {
              return buildUIResult(cands[0], "CDP AX树");
            }
          }
        } catch (_) {}
      }

      // ═══ 两通道都失败 → 明确报错 ═══
      const hint = !ExtBridge.connected() && !sess.port
        ? "请安装浏览器扩展或用 browser.open 打开浏览器"
        : `未找到${targetType === "任意" ? "" : targetType}UI元素${targetText ? `「${targetText}」` : ""}`;
      return { ok: false, error: hint };
  },

  "browser.sendKey": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 浏览器快捷键（OS 级 SendKeys 兜底——浏览器级 CDP Input 域不可用）
      const brKey = String(V("browser", "browser1") || "browser1");
      const shortcut = String(V("shortcut", "聚焦地址栏") || "聚焦地址栏");
      const customKey = String(V("customKey", "") || "").trim();
      const waitAfter = Math.max(0, Number(V("waitAfter", 500)) || 500);

      // 快捷键映射
      const keyMap = {
        "聚焦地址栏": "^l", "新建标签": "^t", "关闭标签": "^w",
        "刷新": "{F5}", "强制刷新": "^{F5}", "后退": "%{LEFT}", "前进": "%{RIGHT}",
        "取消": "{ESC}", "查找": "^f", "打印": "^p", "添加书签": "^d",
        "历史记录": "^h", "下载": "^j", "开发者工具": "{F12}",
        "放大": "^{+}", "缩小": "^{-}", "重置缩放": "^0",
      };
      const sendKeys = customKey || keyMap[shortcut];
      if (!sendKeys) return { ok: false, error: `未知快捷键「${shortcut}」` };

      const result = await sendKeysToBrowser(sendKeys);
      if (!result.ok) return { ok: false, error: `发送快捷键失败: ${result.error || result.detail}` };
      if (waitAfter > 0) await sleep(waitAfter);
      return { ok: true, detail: `已发送快捷键「${shortcut || sendKeys}」` };
  },

"browser.click": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, extractSel, cdpEval, cdpMouseClick, jsFindEl, withRetry, sleep, browserSessions, ExtBridge, resolveVars, resolveMessage, fs, path, app, browserState } = ctx;
    const use = extractSel(ins);
    const _diag = (m) => { try { require('fs').appendFileSync('D:/1234/diag.txt', '[CLICK] ' + m + '\n'); } catch(_e) {} };
    _diag('use=' + JSON.stringify(use));
    return withRetry(async () => {
      const _sess = bKey && browserSessions.get(String(bKey));
      _diag('sess=' + (_sess ? 'found ext=' + !!_sess.ext + ' extTabId=' + _sess.extTabId : 'NOT FOUND bKey=' + bKey));
      // 路径1：ExtBridge.framesEval + jsFindEl + el.click()（input 同通道）
      if (_sess && _sess.ext && _sess.extTabId) {
        try {
          const _jse = jsFindEl(use);
          _diag('jsFindEl=' + String(_jse).substring(0, 200));
          const _expr = `(function(){ var el = ${_jse}; if (!el) return "not found"; el.scrollIntoView({block:"center"}); el.click(); return "clicked: " + el.tagName; })()`;
          _diag('expr1=' + _expr.substring(0, 300)); try { require('fs').writeFileSync('D:/1234/diag-expr-click.txt', _expr); } catch(_ee) {}
          const _fr = await ExtBridge.framesEval(_sess.extTabId, _expr, Math.min(8000, timeoutMs), _sess.extClientId);
          _diag('extResult=' + JSON.stringify(_fr));
          if (_fr && _fr.ok && _fr.value && String(_fr.value).indexOf("clicked:") === 0) {
            return { ok: true, detail: String(_fr.value), vars: { result: "已点击" } };
          }
        } catch(_ve) { _diag('extErr=' + _ve.message); }
      }
      // 路径2：cdpEval + jsFindEl + el.click()
      try {
        const _jse2 = jsFindEl(use);
        _diag('jsFindEl2=' + String(_jse2).substring(0, 200));
        const _expr2 = `(function(){ var el = ${_jse2}; if (!el) return "not found"; el.scrollIntoView({block:"center"}); el.click(); return "clicked: " + el.tagName; })()`;
        _diag('expr2=' + _expr2.substring(0, 300));
        const _r = await cdpEval(_expr2, bKey, 8000);
        _diag('cdpResult=' + JSON.stringify(_r));
        if (_r && _r.ok && _r.value && String(_r.value).indexOf("clicked:") === 0) {
          return { ok: true, detail: String(_r.value), vars: { result: "已点击" } };
        }
      } catch(_e) { _diag('cdpErr=' + _e.message); }
      _diag('FAILED: 元素未找到或点击失败');
      return { ok: false, error: "元素未找到或点击失败" };
    }, 2, 300);
  },
"browser.rightClick": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, ExtBridge, extractSel, cdpEval, cdpMouseClick, jsFindEl, withRetry, sleep, resolveVars, resolveMessage, buildClickExpr, buildFillValidateExpr } = ctx;
    const use = extractSel(ins);
    return withRetry(async () => {
      const _sess = bKey && browserSessions.get(String(bKey));
      // 路径1：ExtBridge.validateAllFrames + jsFindEl + el.click()
      if (_sess && _sess.ext && _sess.extTabId) {
        try {
          const _expr = `(function(){ var el = ${jsFindEl(use)}; if (!el) return JSON.stringify({ok:false}); try { el.dispatchEvent(new MouseEvent("contextmenu", {bubbles:true, cancelable:true, button:2})); return JSON.stringify({ok:true, tag: el.tagName}); } catch(e) { return JSON.stringify({ok:false}); } })()`;
          const _vr = await ExtBridge.validateAllFrames(_sess.extTabId, _expr, Math.min(8000, timeoutMs), _sess.extClientId);
          if (_vr && _vr.ok && _vr.value) {
            try { const _j = JSON.parse(_vr.value); if (_j && _j.ok) return { ok: true, detail: (_j.tag || "元素") + " 已右键", vars: { result: "已右键" } }; } catch(_e) {}
          }
        } catch(_ve) {}
      }
      // 路径2：cdpEval + jsFindEl + el.click()
      try {
        const _r = await cdpEval(`(function(){ var el = ${jsFindEl(use)}; if (!el) return JSON.stringify({ok:false}); el.dispatchEvent(new MouseEvent("contextmenu", {bubbles:true, cancelable:true, button:2})); return JSON.stringify({ok:true, tag: el.tagName}); })()`, bKey, 8000);
        if (_r && _r.ok && _r.value) {
          const _j = JSON.parse(_r.value);
          if (_j && _j.ok) return { ok: true, detail: (_j.tag || "元素") + " 已右键", vars: { result: "已右键" } };
        }
      } catch(_e2) {}
      // 路径3：cdpMouseClick 坐标点击（穿透跨域 iframe）
      try {
        // 查找 iframe 内的目标元素坐标
        const _coordR = await cdpEval(`(function(){
          var sel = ${JSON.stringify(use.css || use.id ? "#" + use.id : "")};
          // 在主帧找
          var el = sel ? document.querySelector(sel) : null;
          if (el) { var r = el.getBoundingClientRect(); return JSON.stringify({x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2)}); }
          // 在 iframe 里找（跨域会失败，但同域可以）
          var iframes = document.querySelectorAll("iframe");
          for (var i = 0; i < iframes.length; i++) {
            try {
              var doc = iframes[i].contentDocument || iframes[i].contentWindow.document;
              var el2 = sel ? doc.querySelector(sel) : null;
              if (el2) {
                var ir = iframes[i].getBoundingClientRect();
                var er = el2.getBoundingClientRect();
                return JSON.stringify({x: Math.round(ir.left + er.left + er.width/2), y: Math.round(ir.top + er.top + er.height/2)});
              }
            } catch(e) {}
          }
          return JSON.stringify({x:0, y:0});
        })()`, bKey, 8000);
        if (_coordR && _coordR.ok && _coordR.value) {
          const _c = JSON.parse(_coordR.value);
          if (_c && _c.x > 0 && _c.y > 0) {
            await cdpMouseClick(_c.x, _c.y, bKey, 5000);
            return { ok: true, detail: "已右键(坐标)", vars: { result: "已右键" } };
          }
        }
      } catch(_e3) {}
      // 路径4：iframe 坐标估算 + cdpMouseClick（穿透跨域 iframe）
      try {
        const _ifR = await cdpEval(`(function(){
          var iframes = document.querySelectorAll("iframe");
          for (var i = 0; i < iframes.length; i++) {
            var src = iframes[i].src || "";
            if (src && src.indexOf("about:") !== 0) {
              var r = iframes[i].getBoundingClientRect();
              if (r.width > 100 && r.height > 100) {
                return JSON.stringify({x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), src: src.substring(0, 50)});
              }
            }
          }
          return JSON.stringify({x:0, y:0});
        })()`, bKey, 8000);
        if (_ifR && _ifR.ok && _ifR.value) {
          const _if = JSON.parse(_ifR.value);
          if (_if && _if.x > 0) {
            // 估算 iframe 内元素位置（典型登录表单布局）
            const _tx = _if.x + Math.round(_if.w / 2);
            const _ty = _if.y + Math.round(_if.h * 0.35);
            await cdpMouseClick(_tx, _ty, bKey, 5000);
            return { ok: true, detail: "已右键(iframe坐标)", vars: { result: "已右键" } };
          }
        }
      } catch(_e4) {}
      return { ok: false, error: "元素未找到或点击失败" };
    }, 2, 300);
  },
"browser.hover": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, ExtBridge, extractSel, cdpEval, cdpMouseClick, jsFindEl, withRetry, sleep, resolveVars, resolveMessage, buildClickExpr, buildFillValidateExpr } = ctx;
    const use = extractSel(ins);
    return withRetry(async () => {
      const _sess = bKey && browserSessions.get(String(bKey));
      // 路径1：ExtBridge.validateAllFrames + jsFindEl + el.click()
      if (_sess && _sess.ext && _sess.extTabId) {
        try {
          const _expr = `(function(){ var el = ${jsFindEl(use)}; if (!el) return JSON.stringify({ok:false}); try { el.dispatchEvent(new MouseEvent("mouseenter", {bubbles:true})); el.dispatchEvent(new MouseEvent("mouseover", {bubbles:true})); return JSON.stringify({ok:true, tag: el.tagName}); } catch(e) { return JSON.stringify({ok:false}); } })()`;
          const _vr = await ExtBridge.validateAllFrames(_sess.extTabId, _expr, Math.min(8000, timeoutMs), _sess.extClientId);
          if (_vr && _vr.ok && _vr.value) {
            try { const _j = JSON.parse(_vr.value); if (_j && _j.ok) return { ok: true, detail: (_j.tag || "元素") + " 已悬停", vars: { result: "已悬停" } }; } catch(_e) {}
          }
        } catch(_ve) {}
      }
      // 路径2：cdpEval + jsFindEl + el.click()
      try {
        const _r = await cdpEval(`(function(){ var el = ${jsFindEl(use)}; if (!el) return JSON.stringify({ok:false}); el.dispatchEvent(new MouseEvent("mouseenter", {bubbles:true})); el.dispatchEvent(new MouseEvent("mouseover", {bubbles:true})); return JSON.stringify({ok:true, tag: el.tagName}); })()`, bKey, 8000);
        if (_r && _r.ok && _r.value) {
          const _j = JSON.parse(_r.value);
          if (_j && _j.ok) return { ok: true, detail: (_j.tag || "元素") + " 已悬停", vars: { result: "已悬停" } };
        }
      } catch(_e2) {}
      // 路径3：cdpMouseClick 坐标点击（穿透跨域 iframe）
      try {
        // 查找 iframe 内的目标元素坐标
        const _coordR = await cdpEval(`(function(){
          var sel = ${JSON.stringify(use.css || use.id ? "#" + use.id : "")};
          // 在主帧找
          var el = sel ? document.querySelector(sel) : null;
          if (el) { var r = el.getBoundingClientRect(); return JSON.stringify({x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2)}); }
          // 在 iframe 里找（跨域会失败，但同域可以）
          var iframes = document.querySelectorAll("iframe");
          for (var i = 0; i < iframes.length; i++) {
            try {
              var doc = iframes[i].contentDocument || iframes[i].contentWindow.document;
              var el2 = sel ? doc.querySelector(sel) : null;
              if (el2) {
                var ir = iframes[i].getBoundingClientRect();
                var er = el2.getBoundingClientRect();
                return JSON.stringify({x: Math.round(ir.left + er.left + er.width/2), y: Math.round(ir.top + er.top + er.height/2)});
              }
            } catch(e) {}
          }
          return JSON.stringify({x:0, y:0});
        })()`, bKey, 8000);
        if (_coordR && _coordR.ok && _coordR.value) {
          const _c = JSON.parse(_coordR.value);
          if (_c && _c.x > 0 && _c.y > 0) {
            await cdpMouseClick(_c.x, _c.y, bKey, 5000);
            return { ok: true, detail: "已悬停(坐标)", vars: { result: "已悬停" } };
          }
        }
      } catch(_e3) {}
      // 路径4：iframe 坐标估算 + cdpMouseClick（穿透跨域 iframe）
      try {
        const _ifR = await cdpEval(`(function(){
          var iframes = document.querySelectorAll("iframe");
          for (var i = 0; i < iframes.length; i++) {
            var src = iframes[i].src || "";
            if (src && src.indexOf("about:") !== 0) {
              var r = iframes[i].getBoundingClientRect();
              if (r.width > 100 && r.height > 100) {
                return JSON.stringify({x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), src: src.substring(0, 50)});
              }
            }
          }
          return JSON.stringify({x:0, y:0});
        })()`, bKey, 8000);
        if (_ifR && _ifR.ok && _ifR.value) {
          const _if = JSON.parse(_ifR.value);
          if (_if && _if.x > 0) {
            // 估算 iframe 内元素位置（典型登录表单布局）
            const _tx = _if.x + Math.round(_if.w / 2);
            const _ty = _if.y + Math.round(_if.h * 0.35);
            await cdpMouseClick(_tx, _ty, bKey, 5000);
            return { ok: true, detail: "已悬停(iframe坐标)", vars: { result: "已悬停" } };
          }
        }
      } catch(_e4) {}
      return { ok: false, error: "元素未找到或点击失败" };
    }, 2, 300);
  },
"browser.dblclick": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, ExtBridge, extractSel, cdpEval, cdpMouseClick, jsFindEl, withRetry, sleep, resolveVars, resolveMessage, buildClickExpr, buildFillValidateExpr } = ctx;
    const use = extractSel(ins);
    return withRetry(async () => {
      const _sess = bKey && browserSessions.get(String(bKey));
      // 路径1：ExtBridge.validateAllFrames + jsFindEl + el.click()
      if (_sess && _sess.ext && _sess.extTabId) {
        try {
          const _expr = `(function(){ var el = ${jsFindEl(use)}; if (!el) return JSON.stringify({ok:false}); try { el.click(); el.click(); return JSON.stringify({ok:true, tag: el.tagName}); } catch(e) { return JSON.stringify({ok:false}); } })()`;
          const _vr = await ExtBridge.validateAllFrames(_sess.extTabId, _expr, Math.min(8000, timeoutMs), _sess.extClientId);
          if (_vr && _vr.ok && _vr.value) {
            try { const _j = JSON.parse(_vr.value); if (_j && _j.ok) return { ok: true, detail: (_j.tag || "元素") + " 已双击", vars: { result: "已双击" } }; } catch(_e) {}
          }
        } catch(_ve) {}
      }
      // 路径2：cdpEval + jsFindEl + el.click()
      try {
        const _r = await cdpEval(`(function(){ var el = ${jsFindEl(use)}; if (!el) return JSON.stringify({ok:false}); el.click(); el.click(); return JSON.stringify({ok:true, tag: el.tagName}); })()`, bKey, 8000);
        if (_r && _r.ok && _r.value) {
          const _j = JSON.parse(_r.value);
          if (_j && _j.ok) return { ok: true, detail: (_j.tag || "元素") + " 已双击", vars: { result: "已双击" } };
        }
      } catch(_e2) {}
      // 路径3：cdpMouseClick 坐标点击（穿透跨域 iframe）
      try {
        // 查找 iframe 内的目标元素坐标
        const _coordR = await cdpEval(`(function(){
          var sel = ${JSON.stringify(use.css || use.id ? "#" + use.id : "")};
          // 在主帧找
          var el = sel ? document.querySelector(sel) : null;
          if (el) { var r = el.getBoundingClientRect(); return JSON.stringify({x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2)}); }
          // 在 iframe 里找（跨域会失败，但同域可以）
          var iframes = document.querySelectorAll("iframe");
          for (var i = 0; i < iframes.length; i++) {
            try {
              var doc = iframes[i].contentDocument || iframes[i].contentWindow.document;
              var el2 = sel ? doc.querySelector(sel) : null;
              if (el2) {
                var ir = iframes[i].getBoundingClientRect();
                var er = el2.getBoundingClientRect();
                return JSON.stringify({x: Math.round(ir.left + er.left + er.width/2), y: Math.round(ir.top + er.top + er.height/2)});
              }
            } catch(e) {}
          }
          return JSON.stringify({x:0, y:0});
        })()`, bKey, 8000);
        if (_coordR && _coordR.ok && _coordR.value) {
          const _c = JSON.parse(_coordR.value);
          if (_c && _c.x > 0 && _c.y > 0) {
            await cdpMouseClick(_c.x, _c.y, bKey, 5000);
            return { ok: true, detail: "已双击(坐标)", vars: { result: "已双击" } };
          }
        }
      } catch(_e3) {}
      // 路径4：iframe 坐标估算 + cdpMouseClick（穿透跨域 iframe）
      try {
        const _ifR = await cdpEval(`(function(){
          var iframes = document.querySelectorAll("iframe");
          for (var i = 0; i < iframes.length; i++) {
            var src = iframes[i].src || "";
            if (src && src.indexOf("about:") !== 0) {
              var r = iframes[i].getBoundingClientRect();
              if (r.width > 100 && r.height > 100) {
                return JSON.stringify({x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), src: src.substring(0, 50)});
              }
            }
          }
          return JSON.stringify({x:0, y:0});
        })()`, bKey, 8000);
        if (_ifR && _ifR.ok && _ifR.value) {
          const _if = JSON.parse(_ifR.value);
          if (_if && _if.x > 0) {
            // 估算 iframe 内元素位置（典型登录表单布局）
            const _tx = _if.x + Math.round(_if.w / 2);
            const _ty = _if.y + Math.round(_if.h * 0.35);
            await cdpMouseClick(_tx, _ty, bKey, 5000);
            return { ok: true, detail: "已双击(iframe坐标)", vars: { result: "已双击" } };
          }
        }
      } catch(_e4) {}
      return { ok: false, error: "元素未找到或点击失败" };
    }, 2, 300);
  },
  "browser.input": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;
    {
      const t = extractSel(ins);
      try { require("fs").appendFileSync("D:\\1234\\diag.txt", "INPUT-USE: css=" + JSON.stringify(t.css) + " val=" + JSON.stringify(t.value) + " id=" + JSON.stringify(t.id) + "\\r\\n"); } catch(_e) {}
      const text = String(V("value", V("text", "")));
      const clear = String(V("clear", "false")) === "true" || V("clear") === true;
      const pressEnter = String(V("pressEnter", "false")) === "true" || V("pressEnter") === true;
      return withRetry(async () => {
        const _sess = bKey && browserSessions.get(String(bKey));
        
        let r;
        if (_sess && _sess.ext && _sess.extTabId) {
          // 扩展桥模式：直接用 framesEval 逐帧查找（跨域 iframe）
          
          
          var _selJ = JSON.stringify({ css: t.css || '', id: t.id || '', nth: t.nth | 0 });
          var _txtJ = JSON.stringify(text);
          var _clr = clear ? 1 : 0;
          var _ent = pressEnter ? 1 : 0;
          var _expr = buildFillValidateExpr(t, text, clear, pressEnter);
          const _fr = await ExtBridge.validateAllFrames(_sess.extTabId, _expr, Math.min(8000, timeoutMs), _sess.extClientId);
          try { require('fs').writeFileSync('D:\\1234\\diag.txt', 'framesEval=' + JSON.stringify(_fr).substring(0, 600) + '\r\n'); } catch(_e) {}
          try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'framesEval result: ' + JSON.stringify(_fr).substring(0, 500) + '\r\n'); } catch(_e) {}
          
          if (_fr && _fr.ok) {
            try {
              const _fv = JSON.parse(_fr.value);
              if (_fv && _fv.matched > 0 && _fv.filled) {
                r = { ok: true, value: '已填写' };
              } else {
                r = { ok: true, value: 'element not found' };
              }
            } catch (_) {
              r = { ok: true, value: 'element not found' };
            }
          } else {
            r = { ok: true, value: 'element not found' };
          }
        } else {
        r = await cdpEval(buildFillValidateExpr(t, text, clear, pressEnter), bKey, timeoutMs);
        }
        // 跨帧 fallback：主 frame 找不到 → ExtBridge.framesEval 逐帧查找
        
        if (r && r.value === "element not found") {
          try {
            const _sess = browserKey && browserSessions.get(String(browserKey));
            
            if (_sess && _sess.ext && _sess.extTabId) {
              const _fr = await ExtBridge.framesEval(_sess.extTabId, `
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return "element not found";
          if (el.focus) el.focus();
          if (${clear}) {
            el.value = '';
            el.dispatchEvent(new Event('input', {bubbles:true}));
          }
          el.value = (el.value || '') + ${JSON.stringify(text)};
          el.dispatchEvent(new Event('input', {bubbles:true}));
          el.dispatchEvent(new Event('change', {bubbles:true}));
          if (${pressEnter}) {
            el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',keyCode:13,which:13,bubbles:true}));
            el.dispatchEvent(new KeyboardEvent('keypress', {key:'Enter',keyCode:13,which:13,bubbles:true}));
            el.dispatchEvent(new KeyboardEvent('keyup', {key:'Enter',keyCode:13,which:13,bubbles:true}));
            if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.dispatchEvent(new Event('submit',{bubbles:true}));
          }
          return '已填写 ' + ${JSON.stringify(text.slice(0, 40))} + ${pressEnter ? "'（含回车）'" : "''"};
        })()`, Math.min(8000, timeoutMs), _sess.extClientId);
              
              if (_fr && _fr.ok) {
                try {
                  const _fv = JSON.parse(_fr.value);
                  if (_fv && _fv !== "element not found") return { ok: true, value: String(_fv) };
                } catch (_) {
                  if (_fr.value && _fr.value !== "element not found") return { ok: true, value: String(_fr.value) };
                }
              }
            }
          } catch (_fe) {}
        }
        return r;
      }, 2, 300).then((r) =>
        r.ok
          ? { ok: true, detail: String(r.value) + (r.retries ? ` (重试${r.retries}次)` : "") }
          : { ok: false, error: r.error }
      );
    }
  
  },

"browser.getAttribute": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, ExtBridge, extractSel, cdpEval, jsFindEl, withRetry, sleep, resolveVars, resolveMessage } = ctx;
    const use = extractSel(ins);
    const attr = String(V("attr", "value"));
    // 路径1：ExtBridge.validateAllFrames（与 input 同通道，跨 iframe）
    try {
      const _sess = bKey && browserSessions.get(String(bKey));
      if (_sess && _sess.ext && _sess.extTabId) {
        const _expr = `(function(){ var el = ${jsFindEl(use)}; return el ? (el.getAttribute("${attr}") || el["${attr}"] || "") : ""; })()`;
        const _vr = await ExtBridge.validateAllFrames(_sess.extTabId, _expr, Math.min(8000, timeoutMs), _sess.extClientId);
        if (_vr && _vr.ok && _vr.value !== null && _vr.value !== "") {
          const varName = V("var", "attrValue");
          return { ok: true, detail: varName + " = " + _vr.value, vars: { [varName]: _vr.value } };
        }
      }
    } catch(_ve) {}
    // 路径2：cdpEval + jsFindEl
    const r = await cdpEval(`(function(){ var el = ${jsFindEl(use)}; return el ? (el.getAttribute("${attr}") || el["${attr}"] || "") : null; })()`, bKey, timeoutMs);
    if (r.value == null) return { ok: false, error: "未取到属性" };
    const varName = V("var", "attrValue");
    return { ok: true, detail: varName + " = " + r.value, vars: { [varName]: r.value } };
  },
  "browser.setAttribute": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const t = extractSel(ins);
      const attr = String(V("attr", "value"));
      const val = String(V("value", ""));
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return '未找到元素';
          el.setAttribute(${JSON.stringify(attr)}, ${JSON.stringify(val)});
          return '已设置 ' + ${JSON.stringify(attr)};
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
  },

  "browser.check": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const t = extractSel(ins);
      const checked = V("checked") === true || String(V("checked")) === "true";
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return '未找到元素';
          el.checked = ${checked};
          el.dispatchEvent(new Event('change', {bubbles:true}));
          return el.checked ? '已勾选' : '已取消勾选';
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
  },

  "browser.select": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const t = extractSel(ins);
      const opt = String(V("option", ""));
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return '未找到元素';
          var val = ${JSON.stringify(opt)};
          for (var i=0;i<el.options.length;i++) {
            if (el.options[i].value === val || el.options[i].text === val) {
              el.selectedIndex = i;
              el.dispatchEvent(new Event('change', {bubbles:true}));
              return '已选择 ' + val;
            }
          }
          return '选项不存在: ' + val;
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
  },

  "browser.scrollIntoView": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const t = extractSel(ins);
      const block = String(V("block", "center"));
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return '未找到元素';
          el.scrollIntoView({block: ${JSON.stringify(block)}});
          return '已滚动到元素';
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
  },

  "browser.exists": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const t = extractSel(ins);
      const r = await cdpEval(`
        (function(){
          try { var __el = ${jsFindEl(t)}; return __el ? true : false; }
          catch(e) { return false; }
        })()
      `, bKey, timeoutMs);
      const varName = V("var", "exists");
      return { ok: true, detail: `${varName}=${r.value}`, vars: { [varName]: !!r.value } };
  },

  "browser.count": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const t = extractSel(ins);
      const css = t.css || t.value || t.id;
      const r = await cdpEval(`
        (function(){
          try { return document.querySelectorAll(${JSON.stringify(css)}).length; }
          catch(e){ return 0; }
        })()
      `, bKey, timeoutMs);
      const varName = V("var", "count");
      return { ok: true, detail: `${varName}=${r.value}`, vars: { [varName]: r.value || 0 } };
  },

  "browser.wait": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const t = extractSel(ins);
      const timeout = Number(V("timeout", 10)) || 10;
      const r = await cdpEval(`
        (function(){
          return new Promise(function(resolve){
            var t0 = Date.now();
            var n = ${timeout} * 1000;
            (function tick(){
              // jsFindEl 未找到会抛错——等待语义必须容忍（按 null 继续轮询）
              var el = null;
              try { el = ${jsFindEl(t)}; } catch(e) { el = null; }
              var state = ${JSON.stringify(String(V("state", "visible")))};
              var ok = state === 'attached' ? !!el
                : state === 'hidden' ? !el
                : state === 'enabled' ? (!!el && !el.disabled)
                : !!el;
              if (ok) return resolve('等待成功');
              if (Date.now() - t0 > n) return resolve('等待超时');
              setTimeout(tick, 200);
            })();
          });
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
  },

  "browser.waitText": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 等待页面文本出现/消失；超时按取消语义返回
      const text = String(V("text", "") || "");
      const mode = String(V("state", "appear") || "appear");
      const sec = Math.max(0, Number(V("timeout", 60)) || 0);
      const varName = String(V("var", "textFound") || "textFound");
      if (!text) return { ok: false, error: "等待文本不能为空" };
      const t0 = Date.now();
      const budget = sec > 0 ? sec * 1000 : 60000 * 60;
      for (;;) {
        const r = await cdpEval(`
          (function(){
            var txt = ${JSON.stringify(text)};
            var body = document.body ? (document.body.innerText || '') : '';
            return body.indexOf(txt) >= 0;
          })()
        `, bKey, Math.min(8000, timeoutMs || 8000));
        const found = !!(r.ok && r.value);
        const satisfied = mode === "disappear" ? !found : found;
        if (satisfied) {
          return {
            ok: true,
            detail: mode === "disappear" ? `文本已消失「${text}」` : `文本已出现「${text}」`,
            vars: { [varName]: true },
          };
        }
        if (Date.now() - t0 >= budget) {
          return {
            ok: true,
            detail: `等待文本${mode === "disappear" ? "消失" : "出现"}超时，按取消处理（${text}）`,
            vars: { [varName]: false },
            timedOut: true,
            cancelled: true,
          };
        }
        await sleep(500);
      }
  },

  "browser.eval": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const script = String(ins.script || ins.code || "return document.title;");
      // 脚本可能是函数体（含 return）或表达式/IIFE —— IIFE 需 return 其值，否则被外层吞掉
      const trimmed = script.trim();
      const isExpr = trimmed.startsWith("(") || trimmed.startsWith("document.") ||
        trimmed.startsWith("location") || trimmed.startsWith("JSON.stringify") ||
        trimmed.startsWith("[") || trimmed.startsWith("{");
      const wrapped = isExpr ? `return (${trimmed})` : script.includes("return") ? script : `return (${script})`;
      const r = await cdpEval(`(function(){ ${wrapped} })()`, bKey, timeoutMs);
      const varName = V("var", "");
      if (!r.ok) return { ok: false, error: r.error };
      if (varName) {
        return {
          ok: true,
          detail: `${varName} = ${String(JSON.stringify(r.value)).slice(0, 120)}`,
          vars: { [varName]: r.value },
          value: r.value,
        };
      }
      return { ok: true, detail: String(r.value).slice(0, 200), value: r.value };
  },

  "browser.closeAll": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 只杀本工具启动的浏览器（命令行含 flowcraft-rpa-profile），
      // 必须限定 chrome/msedge 进程名——否则查询命令自身（powershell）会被误匹配
      const ps = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -like '*flowcraft-rpa-profile*' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }";
      let killed = await runPsCount(ps);
      await sleep(600);
      // 二遍扫尾（崩溃助手/子进程可能延后退出）
      killed += await runPsCount(ps);
      const n = browserState.sessions.size;
      browserState.sessions.clear();
      browserState.lastKey = null;
      return { ok: true, detail: `已清理浏览器：会话 ${n} 个，进程 ${killed} 个`, cleared: n, killed };
  },

  "browser.close": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 单关指定浏览器变量（幂等：不存在也 ok）
      const key = String(V("browser", "") || browserState.lastKey || "browser1");
      const force = V("force", false) === true || V("force", false) === "true";
      const closeBrowser = V("closeBrowser", false) === true || V("closeBrowser", false) === "true";
      const sess = browserState.sessions.get(key);
      if (!sess) {
        return { ok: true, detail: `浏览器 ${key} 不存在或已关闭`, cleared: 0, killed: 0 };
      }
      // 绑定的外部浏览器（browser.bind）：默认只解绑；closeBrowser=true 时关闭浏览器
      if (sess.external) {
        browserState.sessions.delete(key);
        if (browserState.lastKey === key) {
          const rest = [...browserState.sessions.keys()];
          browserState.lastKey = rest.length ? rest[rest.length - 1] : null;
        }
        if (closeBrowser) {
          // 关闭绑定的浏览器：杀进程树（Chrome 多进程，taskkill /T 可靠）
          let killed = 0;
          // 1) 按 PID 杀（最可靠）
          if (sess.pid) {
            killed = await runPsCount(`taskkill /F /T /PID ${Number(sess.pid)} 2>nul & echo ${Number(sess.pid)}`);
          }
          // 2) 兜底：按浏览器类型 + 窗口标题精确匹配（不误杀同类型全部进程）
          if (!killed) {
            const brType = String(sess.browserType || "chrome").toLowerCase();
            const procName = brType === "edge" ? "msedge" : brType === "firefox" ? "firefox" : brType === "360" ? "360chrome" : "chrome";
            const titleHint = String(sess.title || "").slice(0, 30).replace(/'/g, "''");
            if (titleHint) {
              // 有标题线索 → 只杀窗口标题含该线索的进程
              const ps = `Get-Process -Name '${procName}' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like '*${titleHint}*' } | ForEach-Object { try { Stop-Process -Id $_.Id -Force -ErrorAction Stop; $_.Id } catch {} }`;
              killed = await runPsCount(ps);
            }
            // 无标题线索 → 不杀（避免误杀用户全部浏览器），由上面 PID 路径或报错处理
          }
          if (killed > 0) {
            return { ok: true, detail: `已关闭浏览器 ${key}（${killed} 个进程已终止）`, cleared: 1, killed };
          }
          // 3) 进程未杀到（可能已手动关闭或权限不足）→ 明确报错
          return {
            ok: false,
            error: `浏览器 ${key} 关闭失败：进程未找到或无权限（PID: ${sess.pid || "未知"}）`,
            cleared: 1,
            killed: 0,
          };
        }
        return {
          ok: true,
          detail: `已解绑浏览器 ${key}（进程未关闭——外部浏览器由您自行管理）`,
          cleared: 1,
          killed: 0,
          unbound: true,
        };
      }
      // 有 pid 按 pid 杀进程树；无 pid（复用外部实例）退回 profile 匹配（仅限本工具 profile）
      let killed = 0;
      if (sess.pid) {
        const pid = Number(sess.pid);
        // taskkill /T 杀进程树（Chrome 多进程，Stop-Process 发 WM_CLOSE 不可靠）
        killed = await runPsCount(`taskkill /F /T /PID ${pid} 2>nul & echo ${pid}`);
        if (!killed) {
          // taskkill 失败退回 CIM 扫描（子进程可能已脱离父 PID）
          const tree = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq ${pid} -or $_.ParentProcessId -eq ${pid} } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }`;
          killed = await runPsCount(tree);
        }
      } else {
        const ps = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -like '*flowcraft-rpa-profile*' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $_.ProcessId } catch {} }";
        killed = await runPsCount(ps);
      }
      browserState.sessions.delete(key);
      if (browserState.lastKey === key) {
        const rest = [...browserState.sessions.keys()];
        browserState.lastKey = rest.length ? rest[rest.length - 1] : null;
      }
      return {
        ok: true,
        detail: `已关闭浏览器 ${key}${force ? "（强制）" : ""}${killed ? `，进程 ${killed} 个` : ""}`,
        cleared: 1,
        killed,
      };
  },

  "browser.unbind": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 显式解绑：只解除变量绑定，绝不杀进程（绑定的外部浏览器与本工具启动的都保留）
      const key = String(V("browser", "") || browserState.lastKey || "browser1");
      const sess = browserState.sessions.get(key);
      if (!sess) {
        return { ok: true, detail: `浏览器 ${key} 不存在或已解绑`, cleared: 0, killed: 0, unbound: true };
      }
      browserState.sessions.delete(key);
      if (browserState.lastKey === key) {
        const rest = [...browserState.sessions.keys()];
        browserState.lastKey = rest.length ? rest[rest.length - 1] : null;
      }
      return {
        ok: true,
        detail: `已解绑浏览器 ${key}（进程未关闭——浏览器留给您继续用）`,
        cleared: 1,
        killed: 0,
        unbound: true,
      };
  },

  "browser.listTabs": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const varName = String(V("var", "tabs") || "tabs");
      const lst = await cdpListTabs(bKey);
      if (!lst.ok) return { ok: false, error: lst.error };
      const rows = lst.tabs.map((t) => ({
        index: t.index,
        title: t.title || "",
        url: t.url || "",
        active: !!t.active,
      }));
      return {
        ok: true,
        detail: `${rows.length} 个标签`,
        vars: {
          [varName]: rows,
          [varName + "_count"]: rows.length,
          [varName + "_active"]: rows.findIndex((r) => r.active),
        },
      };
  },

  "browser.back": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const r = await cdpEval("window.history.back()", bKey, timeoutMs);
      return r.ok ? { ok: true, detail: "已后退" } : { ok: false, error: r.error };
  },

  "browser.forward": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const r = await cdpEval("window.history.forward()", bKey, timeoutMs);
      return r.ok ? { ok: true, detail: "已前进" } : { ok: false, error: r.error };
  },

  "browser.refresh": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const r = await cdpEval("window.location.reload()", bKey, timeoutMs);
      return r.ok ? { ok: true, detail: "已刷新" } : { ok: false, error: r.error };
  },

  "browser.getUrl": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const varName = String(V("var", "pageUrl") || "pageUrl");
      const r = await cdpEval("window.location.href", bKey, timeoutMs);
      return r.ok
        ? { ok: true, detail: String(r.value), vars: { [varName]: r.value } }
        : { ok: false, error: r.error };
  },

  "browser.getTitle": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const varName = String(V("var", "pageTitle") || "pageTitle");
      const r = await cdpEval("document.title", bKey, timeoutMs);
      return r.ok
        ? { ok: true, detail: String(r.value), vars: { [varName]: r.value } }
        : { ok: false, error: r.error };
  },

  "browser.status": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const varName = String(V("var", "browserState") || "browserState");
      // 获取当前页状态
      const rUrl = await cdpEval("window.location.href", bKey, timeoutMs);
      const rTitle = await cdpEval("document.title", bKey, timeoutMs);
      const rReady = await cdpEval("document.readyState", bKey, timeoutMs);
      const rLoading = await cdpEval("!!(document.readyState === 'loading')", bKey, timeoutMs);
      // 标签数
      let tabCount = 0;
      try {
        const lt = await cdpListTabs(bKey);
        if (lt && lt.tabs) tabCount = lt.tabs.length;
      } catch (_) {}
      const status = {
        url: rUrl.ok ? String(rUrl.value) : "",
        title: rTitle.ok ? String(rTitle.value) : "",
        readyState: rReady.ok ? String(rReady.value) : "",
        isLoading: rLoading.ok ? !!rLoading.value : false,
        tabsCount: tabCount,
      };
      return { ok: true, detail: "状态: " + status.readyState + " · " + status.tabsCount + " 标签 · " + status.url.substring(0, 50), vars: { [varName]: status, [varName + "_url"]: status.url, [varName + "_title"]: status.title, [varName + "_loading"]: status.isLoading, [varName + "_tabsCount"]: status.tabsCount } };
  },

  "browser.newTab": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      let url = String(V("url", "about:blank")).trim();
      if (url && url !== "about:blank" && !/^https?:|^file:|^about:/i.test(url) && !/^[a-zA-Z]:[\\/]/.test(url)) url = "https://" + url;
      // 优先 CDP Target 创建；回退 window.open
      const found = await cdpActivePage(bKey);
      if (found) {
        const r = await cdpRawCall(found.page.webSocketDebuggerUrl, "Target.createTarget", { url });
        if (r.ok && r.result && r.result.targetId) {
          const sess = bKey && browserState.sessions.get(String(bKey));
          if (sess) sess.tabId = r.result.targetId;
          return { ok: true, detail: `已新建标签 ${url}`, vars: { tabId: r.result.targetId } };
        }
      }
      const r2 = await cdpEval(`window.open(${JSON.stringify(url)}, '_blank')`, bKey, timeoutMs);
      return r2.ok ? { ok: true, detail: `已新建标签 ${url}` } : { ok: false, error: r2.error };
  },

  "browser.switchTab": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const by = String(V("by", "index")).toLowerCase();
      const val = V("value", 0);
      const lst = await cdpListTabs(bKey);
      if (!lst.ok) return { ok: false, error: lst.error };
      let hit = null;
      if (by === "url") {
        const q = String(val).toLowerCase();
        hit = lst.tabs.find((t) => (t.url || "").toLowerCase().includes(q));
      } else if (by === "title") {
        const q = String(val).toLowerCase();
        hit = lst.tabs.find((t) => (t.title || "").toLowerCase().includes(q));
      } else {
        hit = lst.tabs[Math.max(0, Math.min(lst.tabs.length - 1, Number(val) || 0))];
      }
      if (!hit) return { ok: false, error: `未找到标签（${by}=${val}）` };
      const sess = bKey && browserState.sessions.get(String(bKey));
      if (sess) {
        sess.tabId = hit.id;
        sess.url = hit.url;
      }
      // 扩展会话（1.12.94 P2）：经扩展真激活（免调试端口）
      if (sess && sess.ext) {
        const ra = await ExtBridge.activateTab(hit.id, sess.extClientId);
        if (ra && ra.ok) {
          sess.extTabId = String(hit.id);
          return { ok: true, detail: `已切换到「${hit.title || hit.url}」`, vars: { tabId: hit.id, tabUrl: hit.url } };
        }
        return { ok: false, error: (ra && ra.error) || "切换标签失败（扩展通道）" };
      }
      // 真激活该标签（激活后拾取/命令的「当前 tab」跟随即自然一致）
      const fnd = await cdpActivePage(bKey);
      if (fnd) {
        try {
          await cdpRawCall(fnd.page.webSocketDebuggerUrl, "Target.activateTarget", { targetId: hit.id }, 1500);
        } catch (_) {}
      }
      return { ok: true, detail: `已切换到「${hit.title || hit.url}」`, vars: { tabId: hit.id, tabUrl: hit.url } };
  },

  "browser.switchFrame": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // frame: css 选择器（iframe）或 "main" 回主文档
      const frame = String(V("frame", "main")).trim();
      const sess = bKey && browserState.sessions.get(String(bKey));
      if (!sess) {
        const any = [...browserState.sessions.keys()];
        return {
          ok: false,
          error: any.length
            ? `请显式指定浏览器变量（当前：${any.join(", ")}）`
            : "未连接浏览器（请先运行「打开网页」）",
        };
      }
      if (frame === "main" || frame === "0" || frame === "") {
        sess.frame = "main";
        return { ok: true, detail: "已切回主文档" };
      }
      // 验证 frame 存在
      const r = await cdpEval(
        `(function(){ var f = document.querySelector(${JSON.stringify(frame)}); return f ? (f.tagName + " found") : "NOT_FOUND"; })()`,
        bKey, timeoutMs
      );
      if (!r.ok) return { ok: false, error: r.error };
      if (r.value === "NOT_FOUND") return { ok: false, error: `iframe 未找到: ${frame}` };
      sess.frame = frame;
      return { ok: true, detail: `已切换到 iframe「${frame}」`, vars: { frame } };
  },

  "browser.handleDialog": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 预置脚本拦截 alert/confirm/prompt（JS 层对话框）
      const action = String(V("action", "accept")).toLowerCase();
      const varName = String(V("var", "dialogResult") || "dialogResult");
      const policy = action === "dismiss" ? "false" : "true";
      const r = await cdpEval(`
        (function(){
          if (!window.__dlgLog) window.__dlgLog = [];
          window.__dlgAction = ${policy};
          if (!window.__dlgHooked) {
            window.__dlgHooked = true;
            var _alert = window.alert, _confirm = window.confirm, _prompt = window.prompt;
            window.alert = function(m){ window.__dlgLog.push({type:'alert', msg:String(m), accepted:true}); };
            window.confirm = function(m){
              var a = window.__dlgAction === true;
              window.__dlgLog.push({type:'confirm', msg:String(m), accepted:a});
              return a;
            };
            window.prompt = function(m, d){
              var a = window.__dlgAction === true;
              window.__dlgLog.push({type:'prompt', msg:String(m), accepted:a, def:d});
              return a ? (d || '') : null;
            };
          }
          return '策略=' + (${policy} ? '接受' : '取消') + ' · 已记录 ' + window.__dlgLog.length + ' 条';
        })()
      `, bKey, timeoutMs);
      return r.ok
        ? { ok: true, detail: String(r.value), vars: { [varName]: r.value } }
        : { ok: false, error: r.error };
  },

  "browser.screenshot": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const mode = String(V("mode", "page")).toLowerCase();
      const outPath = String(V("path", "")).trim();
      const varName = String(V("var", "shotPath") || "shotPath");
      const fp = await cdpActivePage(bKey);
      if (!fp) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const wsu = fp.page.webSocketDebuggerUrl;
      await cdpPersistCall(wsu, "Page.enable", {}, timeoutMs);
      // 截图偶发返回空 → 重试 3 次
      let r = null;
      for (let i = 0; i < 3; i++) {
        r = await cdpPersistCall(wsu, "Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: mode === "full",
          fromSurface: true,
        }, timeoutMs);
        if (r.ok && r.result && r.result.data) break;
        await sleep(300);
      }
      if (!r.ok) return { ok: false, error: r.error };
      const b64 = r.result && r.result.data;
      if (!b64) return { ok: false, error: "截图无数据" };
      const p = outPath || path.join(app.getPath("temp"), "fc-page-" + Date.now() + ".png");
      await fs.promises.writeFile(p, Buffer.from(b64, "base64"));
      return { ok: true, detail: `已截图 → ${p}`, vars: { [varName]: p }, path: p };
  },

  "browser.toPdf": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const outPath = String(V("path", "")).trim();
      if (!outPath) return { ok: false, error: "PDF 输出路径为空" };
      const fp2 = await cdpActivePage(bKey);
      if (!fp2) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const wsu2 = fp2.page.webSocketDebuggerUrl;
      await cdpPersistCall(wsu2, "Page.enable", {}, timeoutMs);
      const r = await cdpPersistCall(wsu2, "Page.printToPDF", { printBackground: true }, timeoutMs);
      if (!r.ok) return { ok: false, error: r.error };
      const b64 = r.result && r.result.data;
      if (!b64) return { ok: false, error: "PDF 无数据" };
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      await fs.promises.writeFile(outPath, Buffer.from(b64, "base64"));
      return { ok: true, detail: `已导出 PDF → ${outPath}`, path: outPath };
  },

  "browser.waitUrl": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const pattern = String(V("pattern", "")).trim();
      const timeoutSec = Number(V("timeout", 30)) || 30;
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutSec * 1000) {
        const r = await cdpEval("window.location.href", bKey, 5000);
        if (r.ok && r.value) {
          try {
            if (new RegExp(pattern).test(String(r.value))) {
              return { ok: true, detail: `URL 已匹配 ${pattern}: ${r.value}`, vars: { pageUrl: r.value } };
            }
          } catch (_) {
            if (String(r.value).includes(pattern)) {
              return { ok: true, detail: `URL 已匹配 ${pattern}: ${r.value}`, vars: { pageUrl: r.value } };
            }
          }
        }
        await sleep(500);
      }
      return { ok: false, error: `等待 URL 超时（${timeoutSec}s）: ${pattern}` };
  },

  "browser.setCookie": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const name = String(V("name", "")).trim();
      const value = String(V("value", ""));
      const url = String(V("url", "")).trim();
      const domain = String(V("domain", "")).trim();
      if (!name) return { ok: false, error: "Cookie 名为空" };
      const params = { name, value };
      if (url) params.url = url;
      if (domain) params.domain = domain;
      params.path = String(V("path", "/") || "/");
      if (V("secure", false)) params.secure = true;
      await cdpPageCall("Network.enable", {}, bKey, timeoutMs);
      const r = await cdpPageCall("Network.setCookie", params, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: `Cookie ${name} 已设置` } : { ok: false, error: r.error };
  },

  "browser.getCookie": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const varName = String(V("var", "cookies") || "cookies");
      const name = String(V("name", "")).trim();
      await cdpPageCall("Network.enable", {}, bKey, timeoutMs);
      const r = await cdpPageCall("Network.getCookies", {}, bKey, timeoutMs);
      if (!r.ok) return { ok: false, error: r.error };
      let list = (r.result && r.result.cookies) || [];
      if (name) list = list.filter((c) => c.name === name);
      const one = list.length === 1 ? list[0] : null;
      return {
        ok: true,
        detail: name ? (one ? `${name}=${one.value}` : `未找到 Cookie ${name}`) : `共 ${list.length} 条 Cookie`,
        vars: {
          [varName]: one ? one.value : list.map((c) => `${c.name}=${c.value}`).join("; "),
          [varName + "_list"]: list,
          [varName + "_count"]: list.length,
        },
      };
  },

  "browser.setViewport": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const w = Math.max(100, Number(V("width", 1280)) || 1280);
      const h = Math.max(100, Number(V("height", 800)) || 800);
      const scale = Math.max(0.1, Number(V("scale", 1)) || 1);
      const found = await cdpActivePage(bKey);
      if (!found) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const r = await cdpPersistCall(found.page.webSocketDebuggerUrl, "Emulation.setDeviceMetricsOverride", {
        width: w,
        height: h,
        deviceScaleFactor: scale,
        mobile: false,
      }, timeoutMs);
      return r.ok ? { ok: true, detail: `视口设为 ${w}×${h}（缩放 ${scale}）` } : { ok: false, error: r.error };
  },

  "browser.setUserAgent": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      const ua = String(V("userAgent", "")).trim();
      if (!ua) return { ok: false, error: "UA 为空" };
      const found = await cdpActivePage(bKey);
      if (!found) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const r = await cdpPersistCall(found.page.webSocketDebuggerUrl, "Emulation.setUserAgentOverride", { userAgent: ua }, timeoutMs);
      return r.ok ? { ok: true, detail: `UA 已设置（${ua.slice(0, 40)}…）` } : { ok: false, error: r.error };
  },

  "browser.clearCache": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      await cdpPageCall("Network.enable", {}, bKey, timeoutMs);
      const r = await cdpPageCall("Network.clearBrowserCache", {}, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: "已清空浏览器缓存" } : { ok: false, error: r.error };
  },

  "browser.setNetworkConditions": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // offline 或 指定下行/上行/延迟（弱网模拟）
      const offline = V("offline", false) === true || V("offline") === "true";
      const down = Math.max(0, Number(V("download", 0)) || 0) * 1024; // KB/s → B/s
      const up = Math.max(0, Number(V("upload", 0)) || 0) * 1024;
      const latency = Math.max(0, Number(V("latency", 0)) || 0); // ms
      const params = offline
        ? { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }
        : {
          offline: false,
          latency,
          downloadThroughput: down > 0 ? down : -1,
          uploadThroughput: up > 0 ? up : -1,
        };
      const found0 = await cdpActivePage(bKey);
      if (!found0) return { ok: false, error: "未连接浏览器（请先运行「打开网页」）" };
      const wsu0 = found0.page.webSocketDebuggerUrl;
      await cdpPersistCall(wsu0, "Network.enable", {}, timeoutMs);
      const r = await cdpPersistCall(wsu0, "Network.emulateNetworkConditions", params, timeoutMs);
      return r.ok
        ? { ok: true, detail: offline ? "已断网（离线模拟）" : `弱网：下行 ${V("download", 0)}KB/s · 延迟 ${latency}ms` }
        : { ok: false, error: r.error };
  },

  "browser.waitDownload": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpListTabs, cdpActivePage, cdpRawCall, cdpPersistCall, allocCdpPort, waitCdpReady, enumerateBrowserWindows, bindExtSession, fetchJson, sendKeysToBrowser, runPsCount, withRetry, sleep, resolveVars, resolveMessage, buildValidateExpr, buildFillValidateExpr, buildClickExpr, buildClickCoordsExpr, _cmpReportPath } = ctx;


    
      // 等待下载目录出现新文件（.crdownload 结束）
      const dir = String(V("dir", "")).trim() || path.join(app.getPath("downloads") || app.getPath("documents"), "");
      const timeoutSec = Math.max(3, Number(V("timeout", 30)) || 30);
      const pattern = String(V("pattern", "")).trim();
      const varName = String(V("var", "downloadPath") || "downloadPath");
      // 重定向下载目录（否则浏览器默认下到系统下载目录）——须走持久连接（会话级）
      const fpage = await cdpActivePage(bKey);
      if (fpage) {
        const wsu = fpage.page.webSocketDebuggerUrl;
        await cdpPersistCall(wsu, "Page.setDownloadBehavior", { behavior: "allow", downloadPath: dir }, timeoutMs);
        await cdpPersistCall(wsu, "Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir, eventsEnabled: true }, timeoutMs);
      }
      let before = new Set();
      try {
        before = new Set(fs.readdirSync(dir));
      } catch (_) {
        return { ok: false, error: "下载目录不可读: " + dir };
      }
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutSec * 1000) {
        await sleep(500);
        let names = [];
        try {
          names = fs.readdirSync(dir);
        } catch (_) {}
        const news = names.filter((n) => !before.has(n) && !/\.crdownload$|\.tmp$|\.partial$/i.test(n));
        const hit = pattern ? news.find((n) => n.includes(pattern) || new RegExp(pattern).test(n)) : news[0];
        if (hit) {
          const p = path.join(dir, hit);
          let size = 0;
          try {
            size = fs.statSync(p).size;
          } catch (_) {}
          // 等文件大小稳定
          await sleep(400);
          let size2 = size;
          try {
            size2 = fs.statSync(p).size;
          } catch (_) {}
          return {
            ok: true,
            detail: `下载完成 ${hit}（${size2}B）`,
            vars: { [varName]: p, [varName + "_name"]: hit, [varName + "_size"]: size2 },
            path: p,
          };
        }
      }
      return { ok: false, error: `等待下载超时（${timeoutSec}s）: ${pattern || dir}` };
  },


  "browser.getText": async function (ins, ctx) {
    const { V, vars, app, ExtBridge, browserState, withRetry, sleep, buildValidateExpr } = ctx;
    const use = ctx.extractSel ? ctx.extractSel(ins) : ins;
    const varName = String(V("var", "text") || "text");
    return await withRetry(async () => {
      const _sess = browserState.sessions.get(String(V("browser", "") || browserState.lastKey || "browser1"));
      if (!_sess) return { ok: false, error: "无浏览器会话" };
      const _expr = '(function(){var s=JSON.parse(decodeURIComponent("' + encodeURIComponent(JSON.stringify(use)) + '"));var el=null;if(!el&&s.css){try{var els=document.querySelectorAll(s.css);var vis=[];for(var i=0;i<els.length;i++){try{if(els[i].offsetParent!==null||els[i].getClientRects().length>0)vis.push(els[i])}catch(e){}}var pool=vis.length?vis:els;if(pool.length>0)el=pool[s.nth|0||0]}catch(e){}}if(!el&&s.value){try{var p=s.strategy||"css";if(p==="id")el=document.getElementById(s.value);else if(p==="name")el=document.querySelector("[name=\\\""+s.value+"\\\""]");else if(p==="text"){var all=document.querySelectorAll("*");for(var i=0;i<all.length;i++){if((all[i].innerText||"").trim()===s.value){el=all[i];break}}}}catch(e){}}if(!el)return JSON.stringify({found:0,text:""});return JSON.stringify({found:1,text:(el.innerText||el.textContent||"").trim().slice(0,10000)})})()';
      let _fr = null;
      try { _fr = await ExtBridge.validateAllFrames(_sess.extTabId, _expr, 5000, _sess.extClientId); } catch(_e) {}
      if (!_fr || !_fr.ok) {
        try { _fr = await ExtBridge.evalTab(_sess.extTabId, _expr, 5000, _sess.extClientId); } catch(_e2) {}
      }
      if (_fr && _fr.ok && _fr.value) {
        try {
          const _j = JSON.parse(_fr.value);
          if (_j.found > 0) return { ok: true, detail: "读取 " + _j.text.length + " 字", vars: { [varName]: _j.text } };
        } catch(_e) {}
      }
      return { ok: false, error: "元素未找到或读取失败" };
    }, 3, 400);
  },

"browser.closeTab": async function (ins, ctx) {
const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, lastBrowserKey, ExtBridge, extractSel, cdpEval, cdpListTabs, cdpActivePage, cdpRawCall, cdpPageCall, cdpMouseClick, jsFindEl, withRetry, sleep, resolveVars, resolveMessage, buildClickExpr, buildFillValidateExpr } = ctx;
    {
      const by = String(V("by", "index")).toLowerCase();
      const val = V("value", 0);
      const lst = await cdpListTabs(bKey);
      if (!lst.ok) return { ok: false, error: lst.error };
      let hit = null;
      if (by === "url") {
        const q = String(val).toLowerCase();
        hit = lst.tabs.find((t) => (t.url || "").toLowerCase().includes(q));
      } else if (by === "title") {
        const q = String(val).toLowerCase();
        hit = lst.tabs.find((t) => (t.title || "").toLowerCase().includes(q));
      } else {
        hit = lst.tabs[Math.max(0, Math.min(lst.tabs.length - 1, Number(val) || 0))];
      }
      if (!hit) return { ok: false, error: `未找到标签（${by}=${val}）` };
      // 扩展会话（1.12.94 P2）：经扩展关标签
      const sessC = bKey && browserSessions.get(String(bKey));
      if (sessC && sessC.ext) {
        const rc2 = await ExtBridge.closeTab(hit.id, sessC.extClientId);
        if (rc2 && rc2.ok) return { ok: true, detail: `已关闭标签「${hit.title || hit.url}」` };
        return { ok: false, error: (rc2 && rc2.error) || "关闭标签失败（扩展通道）" };
      }
      const found = await cdpActivePage(bKey);
      const r = found ? await cdpRawCall(found.page.webSocketDebuggerUrl, "Target.closeTarget", { targetId: hit.id }) : null;
      if (r && r.ok) return { ok: true, detail: `已关闭标签「${hit.title || hit.url}」` };
      // 回退 window.close（仅对脚本开的标签有效）
      const sess = bKey && browserSessions.get(String(bKey));
      if (sess) sess.tabId = hit.id;
      const r2 = await cdpEval("window.close()", bKey, timeoutMs);
      return r2.ok ? { ok: true, detail: `已关闭标签「${hit.title || hit.url}」` } : { ok: false, error: (r && r.error) || r2.error };
    }
  },

"browser.upload": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpMouseClick, jsFindEl, withRetry, sleep, resolveVars, resolveMessage, buildClickExpr, buildFillValidateExpr } = ctx;
    {
      const t = extractSel(ins);
      const filePath = String(V("path", ""));
      const r = await cdpEval(`
        (function(){
          var el = ${jsFindEl(t)};
          if (!el) return '未找到元素';
          el.value = ${JSON.stringify(filePath)};
          el.dispatchEvent(new Event('change', {bubbles:true}));
          return '已设置文件路径';
        })()
      `, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: String(r.value) } : { ok: false, error: r.error };
    }
  },

"browser.clearCookie": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, ExtBridge, extractSel, cdpEval, cdpPageCall, cdpMouseClick, jsFindEl, withRetry, sleep, resolveVars, resolveMessage, buildClickExpr, buildFillValidateExpr } = ctx;
    {
      await cdpPageCall("Network.enable", {}, bKey, timeoutMs);
      const r = await cdpPageCall("Network.clearBrowserCookies", {}, bKey, timeoutMs);
      return r.ok ? { ok: true, detail: "已清空全部 Cookie" } : { ok: false, error: r.error };
    }
  },

"element.find": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, ExtBridge, extractSel, cdpEval, jsFindEl, withRetry, sleep, resolveVars, resolveMessage } = ctx;
    const use = extractSel(ins);
    const varName = String(V("var", "element") || "element");
    // 用 jsFindEl 查找元素并返回引用信息
    try {
      const _r = await cdpEval(`(function(){
        var el = ${jsFindEl(use)};
        if (!el) return JSON.stringify({ok:false});
        var r = el.getBoundingClientRect();
        return JSON.stringify({
          ok: true, tag: el.tagName, id: el.id || "", cls: (el.className || "").substring(0, 50),
          text: (el.innerText || "").trim().substring(0, 50),
          x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2),
          w: Math.round(r.width), h: Math.round(r.height),
          visible: r.width > 0 && r.height > 0
        });
      })()`, bKey, 8000);
      if (_r && _r.ok && _r.value) {
        const _j = JSON.parse(_r.value);
        if (_j && _j.ok) {
          return { ok: true, detail: `找到 ${_j.tag} at (${_j.x},${_j.y})`, vars: { [varName]: _j } };
        }
      }
    } catch (_e) {}
    return { ok: false, error: "元素未找到" };
  },

  "element.parent": async function (ins, ctx) {
    const { V, vars, bKey, timeoutMs, fs, path, app, browserState, browserSessions, ExtBridge, extractSel, cdpEval, jsFindEl, withRetry, sleep, resolveVars, resolveMessage } = ctx;
    const use = extractSel(ins);
    const varName = String(V("var", "parent") || "parent");
    try {
      const _r = await cdpEval(`(function(){
        var el = ${jsFindEl(use)};
        if (!el) return JSON.stringify({ok:false});
        var p = el.parentElement;
        if (!p) return JSON.stringify({ok:false, reason:"no parent"});
        var r = p.getBoundingClientRect();
        return JSON.stringify({
          ok: true, tag: p.tagName, id: p.id || "", cls: (p.className || "").substring(0, 50),
          text: (p.innerText || "").trim().substring(0, 50),
          x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2),
          w: Math.round(r.width), h: Math.round(r.height)
        });
      })()`, bKey, 8000);
      if (_r && _r.ok && _r.value) {
        const _j = JSON.parse(_r.value);
        if (_j && _j.ok) {
          return { ok: true, detail: `父级 ${_j.tag} at (${_j.x},${_j.y})`, vars: { [varName]: _j } };
        }
      }
    } catch (_e) {}
    return { ok: false, error: "元素未找到或无父级" };
  },
};
