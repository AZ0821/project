/* ═══════════════════════════════════════════════════════
   对话框引擎（P1：msg/confirm/input · P2：password/choose/notify · P3：progress/closeDialog）
   - 自绘模态窗（超时可控，原生 dialog 无法中途关）
   - 超时默认 60s → 走取消语义
   - 测试钩子 autoRespond：脚本化应答，不靠人点
   ═══════════════════════════════════════════════════════ */
const { BrowserWindow, screen } = require("electron");

// ── 测试钩子：设置后不弹真窗，直接按脚本应答 ──
// autoRespond: (opts) => ({ button, value, timedOut? })
let autoRespond = null;
function setAutoRespond(fn) { autoRespond = typeof fn === "function" ? fn : null; }

// ── 打开中的对话框登记（closeDialog 统一关）──
const openWins = new Set();
let progressWin = null;
let progressTimer = null;

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>")
    .replace(/"/g, "&quot;");
}

/**
 * show({ mode, message, title, icon, buttons, okText, cancelText, defaultText, placeholder, password, timeout, required, pattern, options, allowOther, confirmSecond })
 * mode: msg | confirm | input | password | choose
 * 返回 { ok, button, value, timedOut, cancelled }
 */
function show(opts) {
  const o = opts || {};
  const mode = o.mode || "msg";
  const timeoutMs = o.timeout == null ? 60000 : Math.max(0, Number(o.timeout) || 0);

  if (autoRespond) {
    const r = autoRespond(Object.assign({}, o)) || {};
    return Promise.resolve({
      ok: true,
      button: r.button != null ? r.button : mode === "confirm" ? "ok" : "ok",
      value: r.value != null ? r.value : "",
      timedOut: !!r.timedOut,
      cancelled: r.button === "cancel" || r.button === "取消",
    });
  }

  return new Promise((resolve) => {
    const mode2 = mode;
    const buttons = (() => {
      if (mode2 === "confirm") return [String(o.okText || "确定"), String(o.cancelText || "取消")];
      if (mode2 === "input" || mode2 === "password" || mode2 === "choose") return ["确定", "取消"];
      const b = Array.isArray(o.buttons) && o.buttons.length ? o.buttons.map(String) : ["确定"];
      return b;
    })();

    let settled = false;
    let timer = null;
    let win = null;

    const done = (r) => {
      if (settled) return;
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      try { if (win && !win.isDestroyed()) win.destroy(); } catch (e) {}
      if (win) openWins.delete(win);
      resolve(r);
    };

    const disp = screen.getPrimaryDisplay().workArea;
    const width = mode2 === "choose" ? 480 : mode2 === "input" || mode2 === "password" ? 460 : 420;
    const height = mode2 === "choose" ? 320 : mode2 === "input" || mode2 === "password" ? 230 : 180;
    win = new BrowserWindow({
      width,
      height,
      x: Math.round(disp.x + (disp.width - width) / 2),
      y: Math.round(disp.y + (disp.height - height) / 3),
      modal: true,
      alwaysOnTop: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      title: String(o.title || "CYAgent"),
      show: true,
      autoHideMenuBar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true },
    });
    win.setMenuBarVisibility(false);
    openWins.add(win);

    const iconHtml =
      o.icon === "warn" ? "⚠" :
      o.icon === "error" ? "✕" :
      o.icon === "question" ? "❓" :
      o.icon === "success" ? "✓" : "ℹ";
    const iconColor =
      o.icon === "warn" ? "#e6a23c" :
      o.icon === "error" ? "#f56c6c" :
      o.icon === "success" ? "#67c23a" : "#409eff";

    let inputHtml = "";
    if (mode2 === "input" || mode2 === "password") {
      inputHtml = `<input id="dlg-input" type="${mode2 === "password" || o.password ? "password" : "text"}" value="${esc(o.defaultText || "")}" placeholder="${esc(o.placeholder || "")}" autofocus />`;
    } else if (mode2 === "choose") {
      const opts = (Array.isArray(o.options) ? o.options : String(o.options || "").split(/[,，\n]/)).map((s) => String(s).trim()).filter(Boolean);
      const def = String(o.defaultText || (opts[0] || ""));
      inputHtml = `<div class="opts" id="dlg-opts">
        ${opts.map((op, i) => `<label class="opt"><input type="radio" name="dlg-opt" value="${esc(op)}" ${op === def ? "checked" : ""} /> ${esc(op)}</label>`).join("")}
        ${o.allowOther ? `<label class="opt"><input type="radio" name="dlg-opt" value="__other__" ${opts.indexOf(def) < 0 ? "checked" : ""} /> 其他：<input id="dlg-input" type="text" value="${opts.indexOf(def) < 0 ? esc(def) : ""}" placeholder="自定义值" /></label>` : ""}
      </div>`;
    }

    const secText = timeoutMs > 0 ? `<div class="sec" id="dlg-sec"></div>` : "";
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;height:100%;font:12px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;background:#f0f0f0;color:#1a1a1a;user-select:none}
      .wrap{padding:16px 18px 12px;display:flex;flex-direction:column;height:100%;box-sizing:border-box}
      .row{display:flex;gap:10px;align-items:flex-start}
      .ic{font-size:18px;line-height:1.3;color:${iconColor}}
      .msg{white-space:pre-wrap;flex:1;white-space:pre-wrap;word-break:break-all;max-height:110px;overflow:auto;color:#1a1a1a}
      input{width:100%;box-sizing:border-box;margin-top:10px;padding:5px 8px;border:1px solid #ababab;border-radius:2px;background:#fff;color:#1a1a1a;font:12px "Segoe UI","Microsoft YaHei";outline:none}
      input:focus{border-color:#0078d4}
      .opts{margin-top:10px;max-height:150px;overflow:auto;display:flex;flex-direction:column;gap:4px}
      .opt{display:flex;align-items:center;gap:8px;cursor:pointer;padding:3px 4px}
      .opt:hover{background:#e5f3ff}
      .opt input[type=radio]{accent-color:#0078d4}
      .opt input[type=text]{margin-top:0;flex:1}
      .foot{margin-top:auto;display:flex;justify-content:flex-end;align-items:center;gap:6px;padding-top:14px}
      .sec{margin-right:auto;color:#666;font-size:11px}
      button{min-width:80px;padding:5px 16px;border-radius:2px;border:1px solid #adadad;background:#e1e1e1;color:#1a1a1a;cursor:pointer;font:12px "Segoe UI","Microsoft YaHei"}
      button:hover{background:#e5f1fb;border-color:#0078d4}
      button.primary{background:#0078d4;border-color:#0078d4;color:#fff}
      button.primary:hover{background:#106ebe}
    </style></head><body>
      <div class="wrap">
        <div class="row"><div class="ic">${iconHtml}</div><div class="msg" id="dlg-msg">${esc(o.message || "")}</div></div>
        ${inputHtml}
        <div class="foot">${secText}
          ${buttons.map((b, i) => `<button data-b="${esc(b)}" class="${i === 0 ? "primary" : ""}">${esc(b)}</button>`).join("")}
        </div>
      </div>
      <script>
      (function(){
        var inp = document.getElementById('dlg-input');
        if (inp) { inp.focus(); inp.select(); }
        function post(payload){
          // 通过 title 传回：Electron 无 preload，用 executeJavaScript 回收
        }
        document.querySelectorAll('button[data-b]').forEach(function(b){
          b.addEventListener('click', function(){
            var val = '';
            var checked = document.querySelector('input[name="dlg-opt"]:checked');
            if (checked) {
              if (checked.value === '__other__') {
                var oi = document.getElementById('dlg-input');
                val = oi ? oi.value : '';
              } else {
                val = checked.value;
              }
            } else if (inp) {
              val = inp.value;
            }
            document.title = 'RESULT:' + JSON.stringify({ button: b.getAttribute('data-b'), value: val });
          });
        });
        if (inp) inp.addEventListener('keydown', function(e){
          if (e.key === 'Enter') {
            if (${o.pressEnter === false || o.pressEnter === "false" ? "false" : "true"}) {
              var first = document.querySelector('button[data-b].primary');
              if (first) first.click();
            }
          } else if (e.key === 'Escape') {
            var btns = document.querySelectorAll('button[data-b]');
            if (btns.length > 1) btns[btns.length-1].click();
          }
        });
        var sec = document.getElementById('dlg-sec');
        if (sec) {
          var left = ${Math.ceil(timeoutMs / 1000)};
          sec.textContent = left + 's 后自动取消';
          setInterval(function(){
            left--;
            if (left >= 0) sec.textContent = left + 's 后自动取消';
          }, 1000);
        }
      })();
      </script>
    </body></html>`;

    const sid = win.webContents;
    let titleWatch = null;

    win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html)).catch(() => {});

    // 回收：title 变为 RESULT:...
    const pollTitle = () => {
      if (settled || !win || win.isDestroyed()) return;
      const t = win.getTitle();
      if (t && t.indexOf("RESULT:") === 0) {
        let payload = { button: "确定", value: "" };
        try { payload = JSON.parse(t.slice(7)); } catch (e) {}
        const btn = String(payload.button || "");
        const cancelled = /取消|cancel/i.test(btn) && !/确定|ok/i.test(btn);
        done({
          ok: true,
          button: btn,
          value: payload.value != null ? String(payload.value) : "",
          timedOut: false,
          cancelled,
        });
        return;
      }
      titleWatch = setTimeout(pollTitle, 120);
    };
    sid.on("did-finish-load", pollTitle);

    win.on("closed", () => {
      if (titleWatch) clearTimeout(titleWatch);
      // 用户点 X 关窗 = 取消
      done({ ok: true, button: "取消", value: "", timedOut: false, cancelled: true });
    });

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        done({ ok: true, button: "取消", value: "", timedOut: true, cancelled: true });
      }, timeoutMs);
    }
  });
}

function msg(o) { return show(Object.assign({}, o, { mode: "msg" })); }
function confirmBox(o) { return show(Object.assign({}, o, { mode: "confirm" })); }
function input(o) { return show(Object.assign({}, o, { mode: "input" })); }
function password(o) { return show(Object.assign({}, o, { mode: "password" })); }
function choose(o) { return show(Object.assign({}, o, { mode: "choose" })); }

/** 系统通知（托盘 toast，不打断流程） */
async function notify(o) {
  const p = o || {};
  if (autoRespond) {
    const r = autoRespond(Object.assign({}, p, { mode: "notify" })) || {};
    return { ok: true, shown: true, test: true, detail: r.detail };
  }
  try {
    const { Notification } = require("electron");
    if (!Notification.isSupported()) return { ok: false, error: "系统不支持通知" };
    const n = new Notification({
      title: String(p.title || "CYAgent"),
      body: String(p.message || ""),
      silent: false,
    });
    n.show();
    return { ok: true, shown: true, detail: `已通知：${String(p.title || "CYAgent")}` };
  } catch (e) {
    return { ok: false, error: (e && e.message) || "通知失败" };
  }
}

/**
 * 进度窗（P3）：显示/更新进度，可超时自动关（取消语义）
 * progress({ message, title, value, total, timeout, autoClose })
 * - 无 value/total → 不定进度条
 * - timeout 秒后自动关闭（timedOut=true，走取消）
 * - autoClose 秒后自动关闭（正常完成语义）
 * 返回 { ok, timedOut, closed, detail }
 */
async function progress(o) {
  const p = o || {};
  if (autoRespond) {
    const r = autoRespond(Object.assign({}, p, { mode: "progress" })) || {};
    return {
      ok: true, shown: true, test: true,
      timedOut: !!r.timedOut,
      detail: r.detail != null ? r.detail : `进度：${p.message || ""}`,
    };
  }

  // 复用已有进度窗（更新而非重开）
  if (progressWin && !progressWin.isDestroyed()) {
    try {
      await progressWin.webContents.executeJavaScript(`(function(){
        var m = document.getElementById('pg-msg'); if (m) m.textContent = ${JSON.stringify(String(p.message || ""))};
        var t = document.getElementById('pg-title'); if (t) t.textContent = ${JSON.stringify(String(p.title || "执行中"))};
        var bar = document.getElementById('pg-bar');
        var lab = document.getElementById('pg-pct');
        var val = ${p.value == null ? "null" : Number(p.value) || 0};
        var tot = ${p.total == null ? "null" : Number(p.total) || 0};
        if (bar && val != null && tot) {
          var pct = Math.max(0, Math.min(100, Math.round(val / tot * 100)));
          bar.style.width = pct + '%';
          if (lab) lab.textContent = pct + '%';
        } else if (bar && val == null) {
          bar.classList.add('indet');
          if (lab) lab.textContent = '';
        }
        return true;
      })()`);
    } catch (e) {}
  } else {
    const disp = screen.getPrimaryDisplay().workArea;
    const width = 420, height = 150;
    progressWin = new BrowserWindow({
      width, height,
      x: Math.round(disp.x + (disp.width - width) / 2),
      y: Math.round(disp.y + disp.height - height - 40),
      frame: false, transparent: false,
      alwaysOnTop: true, resizable: false,
      minimizable: false, maximizable: false,
      skipTaskbar: true, show: true,
      title: String(p.title || "执行中"),
      webPreferences: { nodeIntegration: false, contextIsolation: true },
    });
    openWins.add(progressWin);
    const v0 = p.value == null ? null : Number(p.value) || 0;
    const t0 = p.total == null ? null : Number(p.total) || 0;
    const pct0 = v0 != null && t0 ? Math.max(0, Math.min(100, Math.round(v0 / t0 * 100))) : null;
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;height:100%;font:13px/1.6 "Microsoft YaHei",sans-serif;background:#1e1e2e;color:#eee;overflow:hidden}
      .wrap{padding:16px 18px}
      .t{font-size:13px;color:#9cf;margin-bottom:6px}
      .m{white-space:pre-wrap;word-break:break-all;max-height:40px;overflow:hidden;color:#ddd}
      .track{margin-top:12px;height:10px;border-radius:5px;background:#2a2a3c;overflow:hidden;position:relative}
      .bar{height:100%;width:${pct0 == null ? "30%" : pct0 + "%"};background:linear-gradient(90deg,#409eff,#67c23a);border-radius:5px;transition:width .3s}
      .bar.indet{width:30%;animation:slide 1.2s infinite}
      @keyframes slide{0%{margin-left:-30%}100%{margin-left:100%}}
      .pct{margin-top:6px;text-align:right;color:#888;font-size:12px}
    </style></head><body>
      <div class="wrap">
        <div class="t" id="pg-title">${esc(p.title || "执行中")}</div>
        <div class="m" id="pg-msg">${esc(p.message || "")}</div>
        <div class="track"><div class="bar${pct0 == null ? " indet" : ""}" id="pg-bar"></div></div>
        <div class="pct" id="pg-pct">${pct0 == null ? "" : pct0 + "%"}</div>
      </div>
    </body></html>`;
    progressWin.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html)).catch(() => {});
    progressWin.on("closed", () => {
      progressWin = null;
      if (progressTimer) { clearTimeout(progressTimer); progressTimer = null; }
    });
  }

  // 重置超时/自动关
  if (progressTimer) { clearTimeout(progressTimer); progressTimer = null; }
  const timeoutMs = p.timeout == null ? 0 : Math.max(0, Number(p.timeout) || 0);
  const autoCloseMs = p.autoClose == null ? 0 : Math.max(0, Number(p.autoClose) || 0);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      if (progressTimer) { clearTimeout(progressTimer); progressTimer = null; }
      resolve(r);
    };
    // 进度窗立即返回（非阻塞），超时/自动关在后台关窗
    finish({
      ok: true,
      shown: true,
      detail: `进度窗已显示：${String(p.message || "").slice(0, 40)}`,
    });
    if (timeoutMs > 0) {
      progressTimer = setTimeout(() => {
        closeProgress();
      }, timeoutMs);
    } else if (autoCloseMs > 0) {
      progressTimer = setTimeout(() => {
        closeProgress();
      }, autoCloseMs);
    }
  });
}

function closeProgress() {
  if (progressTimer) { clearTimeout(progressTimer); progressTimer = null; }
  if (progressWin && !progressWin.isDestroyed()) {
    try { progressWin.destroy(); } catch (e) {}
    openWins.delete(progressWin);
  }
  progressWin = null;
}

/**
 * 关闭全部对话框（P3）：进度窗 + 模态对话框统一关闭（按取消处理）
 * closeDialogs({ all=true })
 * 返回 { ok, closed }
 */
async function closeDialogs(o) {
  const p = o || {};
  if (autoRespond) {
    const r = autoRespond(Object.assign({}, p, { mode: "closeDialog" })) || {};
    return { ok: true, closed: r.closed != null ? r.closed : 0, test: true, detail: r.detail };
  }
  let closed = 0;
  closeProgress();
  closed++;
  for (const w of Array.from(openWins)) {
    try {
      if (w && !w.isDestroyed()) { w.destroy(); closed++; }
    } catch (e) {}
    openWins.delete(w);
  }
  return { ok: true, closed, detail: `已关闭 ${closed} 个对话框/进度窗` };
}

/**
 * 文件/目录选择窗（P4）
 * pickFile({ title, mode: open|save, filter: "xlsx,csv", defaultPath, timeout })
 * pickDir({ title, defaultPath, timeout })
 * 返回 { ok, value, cancelled, timedOut }
 */
const fs = require("fs");
const path = require("path");

function listDirSafe(dir, filterExt, dirOnly) {
  let items = [];
  try {
    const dirents = fs.readdirSync(dir, { withFileTypes: true });
    for (const d of dirents) {
      if (d.name.startsWith(".")) continue;
      if (dirOnly && !d.isDirectory()) continue;
      if (!d.isDirectory() && filterExt && filterExt.length) {
        const ext = path.extname(d.name).replace(/^\./, "").toLowerCase();
        if (!filterExt.includes(ext)) continue;
      }
      items.push({ name: d.name, isDir: d.isDirectory() });
    }
    items.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name, "zh") : a.isDir ? -1 : 1));
  } catch (e) {
    items = [];
  }
  return items;
}

function pickWindow(opts) {
  const o = opts || {};
  const mode = o.mode === "save" ? "save" : o.mode === "dir" ? "dir" : "open";
  const timeoutMs = o.timeout == null ? 60000 : Math.max(0, Number(o.timeout) || 0);
  const dirOnly = mode === "dir";
  const filterExt = String(o.filter || "")
    .split(/[,，;；\s]+/)
    .map((s) => s.replace(/^\*\.?/, "").trim().toLowerCase())
    .filter((s) => s && s !== "*");

  if (autoRespond) {
    const r = autoRespond(Object.assign({}, o, { mode: dirOnly ? "pickDir" : "pickFile" })) || {};
    return Promise.resolve({
      ok: true,
      value: r.value != null ? String(r.value) : "",
      cancelled: r.button === "cancel" || r.button === "取消" || r.cancelled === true,
      timedOut: !!r.timedOut,
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let win = null;
    let titleWatch = null;
    let curDir = String(o.defaultPath || "").trim() || (process.env.HOME || process.env.USERPROFILE || "C:\\");

    const done = (r) => {
      if (settled) return;
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      if (titleWatch) clearTimeout(titleWatch);
      try { if (win && !win.isDestroyed()) win.destroy(); } catch (e) {}
      if (win) openWins.delete(win);
      resolve(r);
    };

    const buildHtml = () => {
      let items = [];
      let dirOk = true;
      try {
        if (!fs.existsSync(curDir) || !fs.statSync(curDir).isDirectory()) dirOk = false;
      } catch (e) { dirOk = false; }
      if (dirOk) items = listDirSafe(curDir, filterExt, dirOnly);
      const disp = screen.getPrimaryDisplay().workArea;
      return {
        width: 640,
        height: 480,
        x: Math.round(disp.x + (disp.width - 640) / 2),
        y: Math.round(disp.y + (disp.height - 480) / 2),
        html: `<!doctype html><html><head><meta charset="utf-8"><style>
          html,body{margin:0;height:100%;font:13px/1.5 "Microsoft YaHei",sans-serif;background:#1e1e2e;color:#eee}
          .wrap{display:flex;flex-direction:column;height:100%;padding:12px 14px;box-sizing:border-box}
          .bar{display:flex;gap:8px;align-items:center;margin-bottom:8px}
          .bar input{flex:1;padding:7px 10px;border:1px solid #444;border-radius:6px;background:#2a2a3c;color:#eee;outline:none;font:12px Consolas,"Microsoft YaHei"}
          .bar button{padding:6px 12px;border-radius:6px;border:1px solid #555;background:#2f2f44;color:#eee;cursor:pointer}
          .bar button:hover{border-color:#409eff}
          .hint{color:#888;font-size:12px;margin-bottom:6px}
          .list{flex:1;overflow:auto;border:1px solid #333;border-radius:6px;background:#232334}
          .it{display:flex;gap:8px;align-items:center;padding:6px 10px;cursor:pointer;border-bottom:1px solid #2a2a3c}
          .it:hover{background:#2a2a3c}
          .it.sel{background:#409eff33;border-left:3px solid #409eff}
          .ic{width:18px;text-align:center}
          .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
          .foot{display:flex;justify-content:flex-end;gap:8px;margin-top:10px;align-items:center}
          .sec{margin-right:auto;color:#888;font-size:12px}
          button{min-width:82px;padding:7px 16px;border-radius:6px;border:1px solid #555;background:#2f2f44;color:#eee;cursor:pointer;font:13px "Microsoft YaHei"}
          button.primary{background:#409eff;border-color:#409eff;color:#fff}
          .fname{width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #444;border-radius:6px;background:#2a2a3c;color:#eee;outline:none;margin-bottom:8px}
        </style></head><body>
          <div class="wrap">
            <div class="bar">
              <button data-nav="up" title="上级目录">↑</button>
              <input id="pk-path" value="${esc(curDir)}" />
              <button data-nav="go">转到</button>
            </div>
            <div class="hint">${dirOnly ? "选择目录（双击进入子目录，点「选择」取当前目录）" : mode === "save" ? "保存位置（可改文件名）" : "选择文件（双击文件夹进入）"}${filterExt.length ? " · 过滤：." + filterExt.join(" .") : ""}${timeoutMs > 0 ? " · " + Math.ceil(timeoutMs / 1000) + "s 后自动取消" : ""}</div>
            ${mode === "save" ? `<input class="fname" id="pk-name" value="${esc(o.fileName || "")}" placeholder="文件名" />` : ""}
            <div class="list" id="pk-list">
              ${dirOk ? items.map((it) => `
                <div class="it" data-name="${esc(it.name)}" data-dir="${it.isDir ? "1" : "0"}">
                  <span class="ic">${it.isDir ? "📁" : "📄"}</span>
                  <span class="nm">${esc(it.name)}</span>
                </div>`).join("") : `<div class="it"><span class="nm">（目录不可读）</span></div>`}
            </div>
            <div class="foot">
              <div class="sec" id="pk-sec">${timeoutMs > 0 ? Math.ceil(timeoutMs / 1000) + "s 后自动取消" : ""}</div>
              <button data-b="取消">取消</button>
              <button data-b="选择" class="primary">${dirOnly ? "选择此目录" : mode === "save" ? "保存" : "打开"}</button>
            </div>
          </div>
          <script>
          (function(){
            var sel = null;
            document.querySelectorAll('.it').forEach(function(el){
              el.addEventListener('click', function(){
                if (!el.getAttribute('data-name')) return;
                document.querySelectorAll('.it').forEach(function(x){ x.classList.remove('sel'); });
                el.classList.add('sel');
                sel = { name: el.getAttribute('data-name'), dir: el.getAttribute('data-dir') === '1' };
                var fn = document.getElementById('pk-name');
                if (fn && sel && !sel.dir) fn.value = sel.name;
              });
              el.addEventListener('dblclick', function(){
                if (!el.getAttribute('data-name')) return;
                if (el.getAttribute('data-dir') === '1') {
                  document.title = 'NAV:' + ${JSON.stringify(curDir)}.replace(/\\\\/g,'/') + '/' + el.getAttribute('data-name');
                } else {
                  var btn = document.querySelector('button[data-b="选择"]');
                  if (btn) btn.click();
                }
              });
            });
            document.querySelectorAll('button[data-nav]').forEach(function(b){
              b.addEventListener('click', function(){
                if (b.getAttribute('data-nav') === 'up') {
                  var cur = document.getElementById('pk-path').value.replace(/[\\\\/]+$/,'');
                  var par = cur.replace(/[\\\\/][^\\\\/]+$/, '');
                  document.title = 'NAV:' + (par || cur);
                } else {
                  document.title = 'NAV:' + document.getElementById('pk-path').value;
                }
              });
            });
            document.querySelectorAll('button[data-b]').forEach(function(b){
              b.addEventListener('click', function(){
                var val = '';
                if (b.getAttribute('data-b') === '选择') {
                  var base = document.getElementById('pk-path').value.replace(/[\\\\/]+$/,'');
                  ${dirOnly
                    ? "val = base;"
                    : mode === "save"
                      ? "var fn = document.getElementById('pk-name').value; if (!fn) { return; } val = base + '/' + fn;"
                      : "if (!sel || sel.dir) { return; } val = base + '/' + sel.name;"}
                }
                document.title = 'RESULT:' + JSON.stringify({ button: b.getAttribute('data-b'), value: val });
              });
            });
            var sec = document.getElementById('pk-sec');
            if (sec && ${timeoutMs}) {
              var left = ${Math.ceil(timeoutMs / 1000)};
              setInterval(function(){ left--; if (left >= 0) sec.textContent = left + 's 后自动取消'; }, 1000);
            }
          })();
          </script>
        </body></html>`,
      };
    };

    const paint = () => {
      const b = buildHtml();
      if (!win) {
        win = new BrowserWindow({
          width: b.width,
          height: b.height,
          x: b.x,
          y: b.y,
          modal: true,
          alwaysOnTop: true,
          resizable: true,
          minimizable: false,
          maximizable: false,
          title: String(o.title || (dirOnly ? "选择目录" : mode === "save" ? "保存文件" : "选择文件")),
          show: true,
          autoHideMenuBar: true,
          webPreferences: { nodeIntegration: false, contextIsolation: true },
        });
        win.setMenuBarVisibility(false);
        openWins.add(win);
        win.on("closed", () => {
          done({ ok: true, value: "", cancelled: true, timedOut: false });
        });
      }
      win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(b.html)).catch(() => {});
    };

    paint();

    const pollTitle = () => {
      if (settled || !win || win.isDestroyed()) return;
      const t = win.getTitle();
      if (t && t.indexOf("NAV:") === 0) {
        const np = t.slice(4);
        if (np && np !== curDir) {
          try {
            if (fs.existsSync(np) && fs.statSync(np).isDirectory()) {
              curDir = np;
              paint();
            }
          } catch (e) {}
        }
        // 标题复位（避免重复触发）
        try { win.setTitle(String(o.title || (dirOnly ? "选择目录" : "选择文件"))); } catch (e) {}
        titleWatch = setTimeout(pollTitle, 150);
        return;
      }
      if (t && t.indexOf("RESULT:") === 0) {
        let payload = { button: "取消", value: "" };
        try { payload = JSON.parse(t.slice(7)); } catch (e) {}
        const btn = String(payload.button || "");
        const cancelled = btn !== "选择";
        done({
          ok: true,
          value: cancelled ? "" : String(payload.value || "").replace(/\\/g, "/"),
          cancelled,
          timedOut: false,
        });
        return;
      }
      titleWatch = setTimeout(pollTitle, 150);
    };
    setTimeout(pollTitle, 250);

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        done({ ok: true, value: "", cancelled: true, timedOut: true });
      }, timeoutMs);
    }
  });
}

function _filterToNative(filter) {
  const exts = String(filter || "").split(/[,，;；\s]+/).map(s => s.replace(/^\*\.?/, "").trim().toLowerCase()).filter(Boolean);
  if (!exts.length) return [{ name: "所有文件", extensions: ["*"] }];
  const label = exts.map(e => e.toUpperCase()).join("/") + " 文件";
  return [{ name: label, extensions: exts }, { name: "所有文件", extensions: ["*"] }];
}

function pickFile(o) {
  o = o || {};
  if (autoRespond) {
    const r = autoRespond(Object.assign({}, o, { mode: (o.mode === "save" ? "save" : "pickFile") })) || {};
    return Promise.resolve({ ok: true, value: r.value != null ? String(r.value) : "", cancelled: r.button === "cancel" || r.button === "取消" || r.cancelled === true, timedOut: !!r.timedOut });
  }
  const { BrowserWindow } = require("electron");
  const parent = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
  const isSave = (o.mode === "save");
  const opts = {
    title: (() => { const _e = String(o.filter||"").split(/[,;\s]+/).map(x=>x.replace(/^\*\.?/,"").trim().toLowerCase()).filter(Boolean); const _l = _e.length ? _e.map(x=>x.toUpperCase()).join("/") : ""; const _d = _l ? (isSave ? "保存 "+_l+" 文件" : "选择 "+_l+" 文件") : (isSave ? "保存文件" : "选择文件"); return String(o.title && o.title !== "选择文件" && o.title !== "保存文件" ? o.title : _d); })(),
    defaultPath: String(o.defaultPath || "") || undefined,
    filters: _filterToNative(o.filter),
    properties: isSave ? ["createDirectory", "showOverwriteConfirmation"] : ["openFile"],
  };
  const timeoutMs = o.timeout == null ? 0 : Math.max(0, Number(o.timeout) || 0);
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const done = (r) => { if (settled) return; settled = true; if (timer) { clearTimeout(timer); timer = null; } resolve(r); };
    if (timeoutMs > 0) timer = setTimeout(() => done({ ok: true, value: "", cancelled: true, timedOut: true }), timeoutMs);
    const p = isSave ? (parent ? require("electron").dialog.showSaveDialog(parent, opts) : require("electron").dialog.showSaveDialog(opts))
                     : (parent ? require("electron").dialog.showOpenDialog(parent, opts) : require("electron").dialog.showOpenDialog(opts));
    p.then((r) => {
      if (r.canceled) done({ ok: true, value: "", cancelled: true, timedOut: false });
      else done({ ok: true, value: isSave ? (r.filePath || "") : ((r.filePaths && r.filePaths[0]) || ""), cancelled: false, timedOut: false });
    }).catch(() => done({ ok: true, value: "", cancelled: true, timedOut: false }));
  });
}

function pickDir(o) {
  o = o || {};
  if (autoRespond) {
    const r = autoRespond(Object.assign({}, o, { mode: "pickDir" })) || {};
    return Promise.resolve({ ok: true, value: r.value != null ? String(r.value) : "", cancelled: r.button === "cancel" || r.button === "取消" || r.cancelled === true, timedOut: !!r.timedOut });
  }
  const { BrowserWindow } = require("electron");
  const parent = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
  const opts = {
    title: String(o.title || "选择目录"),
    defaultPath: String(o.defaultPath || "") || undefined,
    properties: ["openDirectory", "createDirectory"],
  };
  const timeoutMs = o.timeout == null ? 0 : Math.max(0, Number(o.timeout) || 0);
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const done = (r) => { if (settled) return; settled = true; if (timer) { clearTimeout(timer); timer = null; } resolve(r); };
    if (timeoutMs > 0) timer = setTimeout(() => done({ ok: true, value: "", cancelled: true, timedOut: true }), timeoutMs);
    const p = parent ? require("electron").dialog.showOpenDialog(parent, opts) : require("electron").dialog.showOpenDialog(opts);
    p.then((r) => {
      if (r.canceled) done({ ok: true, value: "", cancelled: true, timedOut: false });
      else done({ ok: true, value: (r.filePaths && r.filePaths[0]) || "", cancelled: false, timedOut: false });
    }).catch(() => done({ ok: true, value: "", cancelled: true, timedOut: false }));
  });
}

function pickFileMulti(o) {
  o = o || {};
  if (autoRespond) {
    const r = autoRespond(Object.assign({}, o, { mode: "pickFileMulti" })) || {};
    return Promise.resolve({
      ok: true,
      values: Array.isArray(r.values) ? r.values.map(String) : (r.value ? [String(r.value)] : []),
      cancelled: r.button === "cancel" || r.button === "取消" || r.cancelled === true,
      timedOut: !!r.timedOut,
    });
  }
  const { BrowserWindow, dialog } = require("electron");
  const parent = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
  const _exts = String(o.filter || "").split(/[,;s]+/).map(x => x.replace(/^\*\.?/,"").trim().toLowerCase()).filter(Boolean);
  const _label = _exts.length ? _exts.map(e => e.toUpperCase()).join("/") + " 文件" : "所有文件";
  const _autoTitle = _exts.length ? "选择 " + _label + "（可多选）" : "选择文件（可多选）";
  const opts = {
    title: String(o.title && o.title !== "选择文件" ? o.title : _autoTitle),
    defaultPath: String(o.defaultPath || "") || undefined,
    filters: _filterToNative(o.filter),
    properties: ["openFile", "multiSelections"],
  };
  const timeoutMs = o.timeout == null ? 0 : Math.max(0, Number(o.timeout) || 0);
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const done = (r) => { if (settled) return; settled = true; if (timer) { clearTimeout(timer); timer = null; } resolve(r); };
    if (timeoutMs > 0) timer = setTimeout(() => done({ ok: true, values: [], cancelled: true, timedOut: true }), timeoutMs);
    const p = parent ? dialog.showOpenDialog(parent, opts) : dialog.showOpenDialog(opts);
    p.then((r) => {
      if (r.canceled) done({ ok: true, values: [], cancelled: true, timedOut: false });
      else done({ ok: true, values: r.filePaths || [], cancelled: false, timedOut: false });
    }).catch(() => done({ ok: true, values: [], cancelled: true, timedOut: false }));
  });
}

module.exports = {
  pickFileMulti, show, msg, confirmBox, input, password, choose, notify, progress, closeDialogs, pickFile, pickDir, setAutoRespond };
