const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("hub", {
  call: (op, args = {}) =>
    ipcRenderer.invoke("jp.logicraft.aiworkhub.local:request", op, args),
  onSession: (cb) => {
    ipcRenderer.on("jp.logicraft.aiworkhub.local:session", (_event, target) =>
      cb(target),
    );
  },
  onChange: (cb) =>
    ipcRenderer.on("jp.logicraft.aiworkhub.local:changed", () => cb()),
});
