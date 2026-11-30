/* 拾取遮罩 preload：暴露安全 IPC */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pickApi", {
  init: (cb) => ipcRenderer.on("pick:init", (_e, data) => cb(data)),
  done: (payload) => ipcRenderer.send("pick:done", payload),
  cancel: () => ipcRenderer.send("pick:cancel"),
  requestInit: () => ipcRenderer.send("pick:initRequest"),
});
