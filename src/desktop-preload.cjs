const { contextBridge, ipcRenderer } = require("electron");
const channel = "jp.logicraft.aiworkhub.local:desktop";
contextBridge.exposeInMainWorld("desktop", {
  call: (op, args = {}) => ipcRenderer.invoke(channel, op, args),
  onChange: (cb) => {
    ipcRenderer.on(channel + ":changed", () => cb());
  },
});
