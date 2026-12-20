// The bridge between the interface and the app. Every call returns { ok, value } or { ok, error }.
const { contextBridge, ipcRenderer, webUtils } = require("electron")
const call = (name) => (...args) => ipcRenderer.invoke(name, ...args)
const on = (channel) => (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on(channel, h); return () => ipcRenderer.removeListener(channel, h) }
contextBridge.exposeInMainWorld("ols", {
  info: call("app:info"), open: call("app:open"),
  checkRequirements: call("req:check"), installCli: call("req:installCli"),
  me: call("auth:me"), loginStart: call("auth:start"), loginPoll: call("auth:poll"), logout: call("auth:logout"),
  getSettings: call("settings:get"), setSettings: call("settings:set"), pickFolder: call("pick:folder"), pickImages: call("pick:images"),
  loadCatalog: call("catalog:load"), installed: call("installed:get"),
  scan: call("scan:run"), plan: call("scan:plan"),
  install: call("install:run"), update: call("update:run"), remove: call("remove:run"), makePage: call("page:make"),
  templateUpdates: call("tpl:list"), findTemplate: call("tpl:find"), applyTemplate: call("tpl:apply"), undoTemplate: call("tpl:undo"), onTemplate: on("tpl:progress"),
  versions: call("ver:list"), checkVersion: call("ver:check"), runVersion: call("ver:run"), undoVersion: call("ver:undo"), stopVersion: call("ver:stop"), onVersion: on("ver:progress"),
  left: call("left:list"), markLeft: call("left:mark"), copyLeft: call("left:copy"), onLeft: on("left:changed"),
  setReference: call("left:reference"), checkLinks: call("links:check"), fixLink: call("links:fix"), onLinks: on("links:progress"),
  handOver: call("ai:handover"), aiState: call("ai:state"), setAi: call("ai:set"), copyAi: call("ai:copy"),
  inspectProject: call("pub:inspect"), publish: call("pub:publish"), updateListing: call("pub:listing"),
  onLog: on("log"), onScan: on("scan:progress"), onInstall: on("install:progress"),
  pathForFile: (file) => webUtils.getPathForFile(file),
  mediaUrl: (rel) => (rel?.startsWith("/") ? "olscat://file/local" + rel : "olscat://file/" + rel),
})
