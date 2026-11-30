/* CDKey 管理器 preload：发号/列表/作废/导出/机器码 IPC 桥 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("licAdmin", {
  machine: () => ipcRenderer.invoke("lic:machine"),
  gen: (payload) => ipcRenderer.invoke("lic:gen", payload || {}),
  list: (payload) => ipcRenderer.invoke("lic:list", payload || {}),
  revoke: (payload) => ipcRenderer.invoke("lic:revoke", payload || {}),
  exportCsv: (payload) => ipcRenderer.invoke("lic:export", payload || {}),
  openRegDir: () => ipcRenderer.invoke("lic:openRegDir"),
});
