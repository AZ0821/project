/* 执行机器人提示窗（编辑器/执行器共用）
 * - 单例透明无边框置顶小窗（右下角、可拖动）
 * - mood: start（开始）| happy（欢快收尾）| wry（苦笑收尾）| stopped
 * - 停留时长：普通提示 2s 自动关；异常提示（wry/stopped 红底）5s 后关（点 X 亦可即关）
 * - 关闭通道：renderer window.close() 主通道 + page-title-updated 事件兜底（无轮询、零报错）
 * - 图片以 base64 data URL 内嵌（asar/portable 下 file:// 直引不可靠）
 */
const { BrowserWindow, screen } = require("electron");
const path = require("path");
const fs = require("fs");

let robotWin = null;
let hideTimer = null;

const MOODS = {
  start: { img: "robot-start.png", title: "开始执行", tail: "", autoclose: 2000, bg: "rgba(22,32,48,.92)", border: "rgba(125,243,255,.25)" },
  happy: { img: "robot-happy.png", title: "执行成功 ✓", tail: "", autoclose: 2000, bg: "rgba(22,32,48,.92)", border: "rgba(125,243,255,.25)" },
  wry: { img: "robot-wry.png", title: "执行失败 ✗", tail: "", autoclose: 5000, bg: "rgba(168,32,38,.94)", border: "rgba(255,120,120,.55)" },
  stopped: { img: "robot-wry.png", title: "已停止 ■", tail: "", autoclose: 5000, bg: "rgba(168,32,38,.94)", border: "rgba(255,120,120,.55)" },
};

/** 图片 → base64 data URL（asar 内 fs 可读；失败返回空） */
const _imgCache = new Map();
function robotImgData(name) {
  if (_imgCache.has(name)) return _imgCache.get(name);
  let out = "";
  try {
    const p = path.join(__dirname, "robot", name);
    const buf = fs.readFileSync(p);
    out = "data:image/png;base64," + buf.toString("base64");
  } catch (_) {}
  _imgCache.set(name, out);
  return out;
}

function buildHtml(mood, message, detail) {
  const m = MOODS[mood] || MOODS.start;
  const img = robotImgData(m.img);
  const red = !!m.bg.includes("168,32,38");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;background:transparent;user-select:none;
      font:13px/1.5 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;}
    .wrap{position:fixed;right:14px;bottom:14px;display:flex;align-items:flex-end;gap:8px;
      padding:8px 12px 8px 8px;border-radius:16px;cursor:move;
      background:${m.bg};box-shadow:0 8px 28px rgba(0,0,0,.35);
      border:1px solid ${m.border};}
    .avatar{width:86px;height:86px;flex:none;border-radius:12px;overflow:hidden;
      background:rgba(125,243,255,.08);}
    .avatar img{width:100%;height:100%;object-fit:contain;display:block;}
    .col{min-width:0;flex:1;cursor:default;}
    .title{font-weight:700;color:${red ? "#ffd7d7" : "#b8f6ff"};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .msg{color:${red ? "#ffe9e9" : "#dce8f2"};opacity:.95;max-width:200px;overflow:hidden;}
    .detail{font-size:11px;color:${red ? "#ffc9c9" : "#8fb4c8"};max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .x{position:absolute;top:4px;right:8px;cursor:pointer;color:${red ? "#ffd0d0" : "#8fb4c8"};font:600 13px system-ui;}
    .x:hover{color:#fff;}
    .pulse{animation:pulse 1.6s ease-in-out infinite;}
    @keyframes pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.035)}}
  </style></head><body>
    <div class="wrap" id="w">
      <div class="avatar ${mood === "start" ? "pulse" : ""}">${img ? `<img src="${img}" draggable="false">` : "🤖"}</div>
      <div class="col">
        <div class="title">${esc(m.title)}</div>
        <div class="msg">${esc(message || "")}${m.tail ? `<span style="opacity:.7"> ${esc(m.tail)}</span>` : ""}</div>
        ${detail ? `<div class="detail" title="${esc(detail)}">${esc(detail)}</div>` : ""}
      </div>
      <div class="x" id="x" title="关闭">✕</div>
    </div>
    <script>
      // 关闭：主通道 window.close()；兜底 title 通道（主进程 page-title-updated 事件监听）
      document.getElementById('x').onclick = function(){
        try { document.title = 'ROBOT:CLOSE'; } catch(e){}
        try { window.close(); } catch(e){}
      };
    </script>
  </body></html>`;
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function close() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  const w = robotWin;
  robotWin = null;
  if (w && !w.isDestroyed()) {
    try {
      w.removeAllListeners("page-title-updated");
      w.close();
    } catch (_) {}
  }
}

/** 显示/更新机器人提示（幂等：复用单例窗） */
function show(mood, message, detail) {
  const m = MOODS[mood] || MOODS.start;
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  const wa = screen.getPrimaryDisplay().workArea;
  const html = buildHtml(mood, message, detail);
  const url = "data:text/html;charset=utf-8," + encodeURIComponent(html);
  if (robotWin && !robotWin.isDestroyed()) {
    robotWin.loadURL(url).catch(() => {});
    robotWin.showInactive();
  } else {
    robotWin = new BrowserWindow({
      width: 320,
      height: 118,
      x: wa.x + wa.width - 340,
      y: wa.y + wa.height - 130,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      hasShadow: false,
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    robotWin.setAlwaysOnTop(true, "screen-saver");
    robotWin.loadURL(url).catch(() => {});
    robotWin.once("ready-to-show", () => {
      try {
        robotWin && !robotWin.isDestroyed() && robotWin.showInactive();
      } catch (_) {}
    });
    // 兜底关闭通道：标题事件驱动（非轮询，零报错）
    robotWin.on("page-title-updated", (e, title) => {
      if (title === "ROBOT:CLOSE") {
        e.preventDefault();
        close();
      }
    });
    robotWin.on("closed", () => {
      robotWin = null;
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
    });
  }
  if (m.autoclose > 0) {
    hideTimer = setTimeout(() => close(), m.autoclose);
  }
  return { ok: true, mood, autoclose: m.autoclose };
}

module.exports = { show, close };
