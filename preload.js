
// Error capture for debugging
window.__jsErrors = [];
window.addEventListener('error', (e) => {
  const msg = '[ERROR] ' + (e.message || 'unknown') + ' at ' + (e.filename || '') + ':' + (e.lineno || '');
  window.__jsErrors.push(msg);
  try { require('fs').appendFileSync('/tmp/cyagent-errors.log', msg + '\n'); } catch(_){}
});
window.addEventListener('unhandledrejection', (e) => {
  const msg = '[PROMISE] ' + (e.reason && e.reason.message || e.reason || 'unknown');
  window.__jsErrors.push(msg);
  try { require('fs').appendFileSync('/tmp/cyagent-errors.log', msg + '\n'); } catch(_){}
});
const _origConsoleError = console.error;
console.error = function(...args) {
  const msg = '[CONSOLE-ERR] ' + args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
  window.__jsErrors.push(msg);
  try { require('fs').appendFileSync('/tmp/cyagent-errors.log', msg + '\n'); } catch(_){}
  _origConsoleError.apply(console, args);
};
/* CYAgent流程编辑器 · preload
   - 桥接帮助快捷键
   - file:// 下 Monaco worker 兜底（主进程已 loadFile，worker 用 stub）
 */
const { contextBridge, ipcRenderer } = require("electron");

// Monaco Environment：打包后 file:// 无法 importScripts，用空 worker 保底
window.addEventListener("DOMContentLoaded", () => {
  if (typeof window.MonacoEnvironment === "undefined") {
    window.MonacoEnvironment = {
      getWorkerUrl: function () {
        const stub = "self.onmessage=()=>{};";
        return `data:text/javascript;charset=utf-8,${encodeURIComponent(stub)}`;
      },
    };
  }
});

contextBridge.exposeInMainWorld("flowcraft", {
  onShowHelp: (cb) => ipcRenderer.on("app:show-help", cb),
  platform: process.platform,
  isDesktop: true,
  /** 真机拾取 */
  startLivePick: (opts) => ipcRenderer.invoke("pick:start", opts || {}),
  pickCancel: () => ipcRenderer.invoke("pick:cancel"),
  onPickResult: (cb) => ipcRenderer.on("pick:result", (_e, data) => cb(data)),
  /** 浏览器 UI 拾取：主进程发元素列表，前端展示选择面板 */
  onPickBrowserUI: (cb) => ipcRenderer.on("pick:browserUI", (_e, data) => cb(data)),
  sendPickBrowserUI: (data) => ipcRenderer.invoke("pick:browserUI:select", data),
  /** CDP 元素拾取（奇安信/Chrome/Edge） */
  cdpDiscover: () => ipcRenderer.invoke("cdp:discover"),
  cdpListTabs: (port) => ipcRenderer.invoke("cdp:listTabs", port),
  cdpConnect: (opts) => ipcRenderer.invoke("cdp:connect", opts || {}),
  cdpDisconnect: () => ipcRenderer.invoke("cdp:disconnect"),
  cdpPickAt: (x, y) => ipcRenderer.invoke("cdp:pickAt", x, y),
  cdpPickBySelector: (selector) => ipcRenderer.invoke("cdp:pickBySelector", selector),
  cdpPickAll: () => ipcRenderer.invoke("cdp:pickAll"),
  cdpEvaluate: (expr) => ipcRenderer.invoke("cdp:evaluate", expr),
  cdpClickAt: (x, y) => ipcRenderer.invoke("cdp:clickAt", x, y),
  cdpHighlight: (nodeId) => ipcRenderer.invoke("cdp:highlight", nodeId),
  cdpStartHoverPick: (onHover) => {
    const channel = 'cdp:hover-pick';
    ipcRenderer.removeAllListeners(channel);
    ipcRenderer.on(channel, (_e, info) => { if (onHover) onHover(info); });
    return ipcRenderer.invoke('cdp:startHoverPick');
  },
  cdpStopHoverPick: () => ipcRenderer.invoke('cdp:stopHoverPick'),
  /** 最近打开文件（原生菜单） */
  onOpenRecentFile: (cb) => ipcRenderer.on("app:open-recent-file", (_e, data) => cb(data)),
  saveRecentFlow: (item) => ipcRenderer.send("app:save-recent", item),
  /** 菜单触发 */
  onMenuNewFlow: (cb) => ipcRenderer.on("app:new-flow", () => cb()),
  onMenuOpenFlow: (cb) => ipcRenderer.on("app:open-flow", () => cb()),
  onMenuSaveFlow: (cb) => ipcRenderer.on("app:save-flow", () => cb()),
  onMenuSaveAs: (cb) => ipcRenderer.on("app:save-as", () => cb()),
  /** 真实执行 RPA 命令 */
  rpaExec: (commandId, inputs, vars) =>
    ipcRenderer.invoke("rpa:exec", { commandId, inputs: inputs || {}, vars: vars || {} }),
  /** 选择器校验 + 元素截图 */
  validateElement: (payload) => ipcRenderer.invoke("rpa:validateElement", payload || {}),
  /** 目录扫描图片列表 */
  listDirImages: (dir) => ipcRenderer.invoke("rpa:listDirImages", dir || ""),
  captureTemplate: (payload) => ipcRenderer.invoke("img:captureTemplate", payload || {}),
  /** 批量抓取：预览 / 容器推断 / 目标页信息 */
  scrapePreview: (payload) => ipcRenderer.invoke("rpa:scrapePreview", payload || {}),
  scrapeInfer: (payload) => ipcRenderer.invoke("rpa:scrapeInfer", payload || {}),
  pageInfo: (payload) => ipcRenderer.invoke("rpa:pageInfo", payload || {}),
  /** 录制 / 回放 */
  recStart: (opts) => ipcRenderer.invoke("rec:start", opts || {}),
  recStop: (opts) => ipcRenderer.invoke("rec:stop", opts || {}),
  recStatus: () => ipcRenderer.invoke("rec:status"),
  /** 流程文件管理（F1+F2） */
  flowSaveAs: (payload) => ipcRenderer.invoke("flow:saveAs", payload || {}),
  flowSave: (payload) => ipcRenderer.invoke("flow:save", payload || {}),
  flowOpen: (payload) => ipcRenderer.invoke("flow:open", payload || {}),
  flowRename: (payload) => ipcRenderer.invoke("flow:rename", payload || {}),
  flowPublish: (payload) => ipcRenderer.invoke("flow:publish", payload || {}),
  flowOpenCyy: (payload) => ipcRenderer.invoke("flow:openCyy", payload || {}),
  flowSnapshot: (payload) => ipcRenderer.invoke("flow:snapshot", payload || {}),
  flowListVersions: () => ipcRenderer.invoke("flow:listVersions"),
  flowDelete: (payload) => ipcRenderer.invoke("flow:delete", payload || {}),
  /** Excel 工作簿列表（下拉框） */
  excelList: () => ipcRenderer.invoke("excel:list"),
  /** 已启动的 Excel/WPS 应用列表（下拉框） */
  excelAppList: () => ipcRenderer.invoke("excel:appList"),
  /** 数据库连接列表（下拉框） */
  dbDisconnectAll: () => ipcRenderer.invoke("db:disconnectAll"),
  dbList: () => ipcRenderer.invoke("db:list"),
  /** SQL 历史/收藏 */
  dbSqlStore: (payload) => ipcRenderer.invoke("db:sqlStore", payload || {}),
  /** 表结构浏览（表/字段/索引） */
  dbSchema: (payload) => ipcRenderer.invoke("db:schema", payload || {}),
  /** 表内容分页 */
  dbTableData: (payload) => ipcRenderer.invoke("db:tableData", payload || {}),
  /** 行编辑（新增/修改/删除） */
  dbEditRow: (payload) => ipcRenderer.invoke("db:editRow", payload || {}),
  excelPreview: (payload) => ipcRenderer.invoke("excel:preview", payload || {}),
  /** 文件选择/另存对话框 */
  pickFile: (payload) => ipcRenderer.invoke("ui:pickFile", payload || {}),
  /** 导出流程画布为图片 */
  exportImage: (opts) => ipcRenderer.invoke("ui:exportImage", opts || {}),
  /** 截取元素区域截图 */
  captureElement: (opts) => ipcRenderer.invoke("ui:captureElement", opts || {}),
  /** RPA 执行器（独立程序，任务清单） */
  runnerVersion: () => ipcRenderer.invoke("runner:version"),
  runnerTasks: () => ipcRenderer.invoke("runner:tasks"),
  runnerSaveTasks: (payload) => ipcRenderer.invoke("runner:saveTasks", payload || {}),
  runnerGroups: () => ipcRenderer.invoke("runner:groups"),
  runnerSaveGroups: (payload) => ipcRenderer.invoke("runner:saveGroups", payload || {}),
  runnerRecorderGet: () => ipcRenderer.invoke("runner:recorderGet"),
  runnerSaveRecorder: (payload) => ipcRenderer.invoke("runner:saveRecorder", payload || {}),
  runnerExportHistCsv: (payload) => ipcRenderer.invoke("runner:exportHistCsv", payload || {}),
  runnerImportFlow: (payload) => ipcRenderer.invoke("runner:importFlow", payload || {}),
  runnerRemoveTask: (payload) => ipcRenderer.invoke("runner:removeTask", payload || {}),
  runnerLoadFlow: (payload) => ipcRenderer.invoke("runner:loadFlow", payload || {}),
  runnerSchedules: () => ipcRenderer.invoke("runner:schedules"),
  runnerSaveSchedules: (payload) => ipcRenderer.invoke("runner:saveSchedules", payload || {}),
  runnerListVideos: () => ipcRenderer.invoke("runner:listVideos"),
  runnerSaveVideo: (payload) => ipcRenderer.invoke("runner:saveVideo", payload || {}),
  runnerDeleteVideo: (payload) => ipcRenderer.invoke("runner:deleteVideo", payload || {}),
  runnerDeleteVideos: (payload) => ipcRenderer.invoke("runner:deleteVideos", payload || {}),
  runnerLogAppend: (payload) => ipcRenderer.invoke("runner:logAppend", payload || {}),
  runnerLogList: (payload) => ipcRenderer.invoke("runner:logList", payload || {}),
  runnerLogMeta: () => ipcRenderer.invoke("runner:logMeta"),
  runnerLogDelete: (payload) => ipcRenderer.invoke("runner:logDelete", payload || {}),
  runnerLogPrefs: (payload) => ipcRenderer.invoke("runner:logPrefs", payload || {}),
  runnerLogPurge: () => ipcRenderer.invoke("runner:logPurge"),
  runnerOpenVideoDir: () => ipcRenderer.invoke("runner:openVideoDir"),
  runnerScreenSource: () => ipcRenderer.invoke("runner:screenSource"),
  /** OCR 识别历史 */
  ocrHistory: () => ipcRenderer.invoke("ocr:history"),
  ocrHistoryDel: (payload) => ipcRenderer.invoke("ocr:historyDel", payload || {}),
  ocrHistoryClear: () => ipcRenderer.invoke("ocr:historyClear"),
  /** 扩展指令（自定义组件） */
  extList: () => ipcRenderer.invoke("ext:list"),
  extProbe: () => ipcRenderer.invoke("ext:probe"),
  extSave: (payload) => ipcRenderer.invoke("ext:save", payload || {}),
  extRead: (payload) => ipcRenderer.invoke("ext:read", payload || {}),
  extRemove: (payload) => ipcRenderer.invoke("ext:remove", payload || {}),
  extRemove: (payload) => ipcRenderer.invoke("ext:remove", payload || {}),
  extRun: (payload) => ipcRenderer.invoke("ext:run", payload || {}),

  ocrApiList: () => ipcRenderer.invoke("ocrApi:list"),
  ocrApiSave: (payload) => ipcRenderer.invoke("ocrApi:save", payload || {}),
  ocrApiRead: (payload) => ipcRenderer.invoke("ocrApi:read", payload || {}),
  ocrApiRemove: (payload) => ipcRenderer.invoke("ocrApi:remove", payload || {}),
  ocrApiTest: (payload) => ipcRenderer.invoke("ocrApi:test", payload || {}),
  ocrApiPreview: (payload) => ipcRenderer.invoke("ocrApi:preview", payload || {}),

  llmApiList: () => ipcRenderer.invoke("llmApi:list"),
  llmApiSave: (payload) => ipcRenderer.invoke("llmApi:save", payload || {}),
  llmApiRead: (payload) => ipcRenderer.invoke("llmApi:read", payload || {}),
  llmApiRemove: (payload) => ipcRenderer.invoke("llmApi:remove", payload || {}),
  llmApiTest: (payload) => ipcRenderer.invoke("llmApi:test", payload || {}),
  llmLibList: () => ipcRenderer.invoke("llmLib:list"),
  llmLibAdd: (config) => ipcRenderer.invoke("llmLib:add", config),
  llmLibRemove: (name) => ipcRenderer.invoke("llmLib:remove", { name }),
  llmLibExport: () => ipcRenderer.invoke("llmLib:export"),
  llmLibImport: () => ipcRenderer.invoke("llmLib:import"),
    llmLibTest: (config) => ipcRenderer.invoke("llmLib:test", config),

  browserListCandidates: () => ipcRenderer.invoke("browser:listCandidates"),
  browserListSessions: () => ipcRenderer.invoke("browser:listSessions"),
  browserListAllTabs: () => ipcRenderer.invoke("browser:listAllTabs"),
  browserListTabs: (payload) => ipcRenderer.invoke("browser:listTabs", payload || {}),
  browserListTabsByType: (payload) => ipcRenderer.invoke("browser:listTabsByType", payload || {}),
  browserListUIElements: (payload) => ipcRenderer.invoke("browser:listUIElements", payload || {}),
  browserClickUIElement: (payload) => ipcRenderer.invoke("browser:clickUIElement", payload || {}),
  extStatus: () => ipcRenderer.invoke("ext:status"),
  extListTabs: () => ipcRenderer.invoke("ext:listTabs"),
  extBrowsers: () => ipcRenderer.invoke("ext:browsers"),
  extOpenExtPage: (payload) => ipcRenderer.invoke("ext:openExtPage", payload || {}),
  extAutoPersist: (payload) => ipcRenderer.invoke("ext:autoPersist", payload || {}),
  licMachine: () => ipcRenderer.invoke("lic:machine"),
  licActivate: (payload) => ipcRenderer.invoke("lic:activate", payload || {}),
  licStatus: () => ipcRenderer.invoke("lic:status"),
  // 管理平台对接（Phase 5）
  agentGetConfig: () => ipcRenderer.invoke("agent:getConfig"),
  agentSaveConfig: (payload) => ipcRenderer.invoke("agent:saveConfig", payload || {}),
  agentLogin: (payload) => ipcRenderer.invoke("agent:login", payload || {}),
  agentHeartbeat: () => ipcRenderer.invoke("agent:heartbeat"),
  agentLogout: () => ipcRenderer.invoke("agent:logout"),
  agentOnlineState: () => ipcRenderer.invoke("agent:onlineState"),
  agentStartHeartbeat: () => ipcRenderer.invoke("agent:startHeartbeat"),
  agentStopHeartbeat: () => ipcRenderer.invoke("agent:stopHeartbeat"),
  agentListOnline: () => ipcRenderer.invoke("agent:listOnline"),
  extCheckStatus: () => ipcRenderer.invoke("ext:checkStatus"),
  extPkgGuides: () => ipcRenderer.invoke("ext:pkgGuides"),
  extPkgExport: (payload) => ipcRenderer.invoke("ext:pkgExport", payload || {}),
  aiFlowGenerate: (payload) => ipcRenderer.invoke("ai:flowGenerate", payload || {}),
  aiVerifyElements: (payload) => ipcRenderer.invoke("ai:verifyElements", payload || {}),
  onShowExtManager: (cb) => ipcRenderer.on("app:show-ext-manager", cb),
  onShowLicense: (cb) => ipcRenderer.on("app:show-license", cb),
  onBeforeClose: (cb) => ipcRenderer.on("app:before-close", cb),
  confirmClose: () => ipcRenderer.send("app:confirm-close"),
  browserListWindows: () => ipcRenderer.invoke("browser:listWindows"),
  browserRestartBind: (payload) => ipcRenderer.invoke("browser:restartBind", payload || {}),
  browserBindAuto: (payload) => ipcRenderer.invoke("browser:bindAuto", payload || {}),

  dialogCloseAll: () => ipcRenderer.invoke("dialog:closeAll"),
  readFileAsDataUrl: (p) => ipcRenderer.invoke("fs:readAsDataUrl", p || ""),
  dialogConfirm: (opts) => ipcRenderer.invoke("dialog:confirm", opts || {}),
  confirmSync: (msg) => ipcRenderer.sendSync("dialog:confirmSync", { message: msg }),
  pathToFileUrl: (p) => ipcRenderer.invoke("app:pathToFileUrl", p || ""),

  winMinimize: () => ipcRenderer.invoke("win:minimize"),
  winMaximize: () => ipcRenderer.invoke("win:maximize"),
  wmctrlInvoke: (args) => ipcRenderer.invoke("wmctrl:invoke", args),
  winRestore: () => ipcRenderer.invoke("win:restore"),
  winHold: () => ipcRenderer.invoke("win:hold"),
  winRelease: () => ipcRenderer.invoke("win:release"),
  robotShow: (payload) => ipcRenderer.invoke("robot:show", payload || {}),
  robotClose: () => ipcRenderer.invoke("robot:close"),
  browserPrefsGet: () => ipcRenderer.invoke("browser:prefsGet"),
  browserPrefsSave: (payload) => ipcRenderer.invoke("browser:prefsSave", payload || {}),
});
