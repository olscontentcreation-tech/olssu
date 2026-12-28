// OLSSU — Electron main process. The interface talks to it through window.ols (preload.cjs).
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, net, protocol, shell } from "electron"
import { existsSync } from "node:fs"
import { dirname, extname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import * as N from "./core/ntn.mjs"
import { api, resetApi } from "./core/notion.mjs"
import { findCopies, planItem, scanForItems, scanWorkspace } from "./core/match.mjs"
import { setInside, loadCatalog, readCatalogFile } from "./core/catalog.mjs"
import { loadLock, applyUpdate, findTargets, loadTemplateUpdates, undoUpdate } from "./core/template.mjs"
import * as Up from "./core/upgrade.mjs"
import { scanButtons, scanLinks } from "./core/links.mjs"
import { bare, isLocked, pagesAbove } from "./core/template.mjs"
import * as Hand from "./core/handoff.mjs"
import { address, aiSettings, setAi, startAi } from "./core/aiserver.mjs"
import * as NotionWin from "./core/notionWindow.mjs"
import { deploy, makePage, removeWorker } from "./core/install.mjs"
import { inspectProject, publishItem, updateListing } from "./core/publish.mjs"
import { getState, initState, setSettings, workspace, save } from "./core/state.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const DEV_URL = process.env.OLS_DEV_URL
// The app was called Ols Updates before. Its folder holds the undo files and the Notion sign-in, so it stays where it is.
const oldHome = join(app.getPath("appData"), "Ols Updates")
if (!app.commandLine.hasSwitch("user-data-dir") && existsSync(oldHome)) app.setPath("userData", oldHome)
// Light, dark, or whatever the computer uses.
const useTheme = () => { const t = getState().settings.theme; nativeTheme.themeSource = ["light", "dark"].includes(t) ? t : "system" }
let win = null
let me = null          // { workspaceId, workspaceName, userName, avatar }
let scan = null        // last workspace scan: { wsId, databases, chains, copies }

// The Notion window must show Notion in English (the automation reads its English labels). Notion picks its
// language from the browser's, which follows the computer's: a French Windows got French Notion.
app.commandLine.appendSwitch("lang", "en-US")
protocol.registerSchemesAsPrivileged([{ scheme: "olscat", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp4": "video/mp4" }

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 820, minWidth: 940, minHeight: 640,
    // Mac: the traffic lights sit in the app. Windows: its own buttons on a bar in the app's colours.
    ...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 18, y: 18 } }
      : { titleBarStyle: "hidden", titleBarOverlay: { color: "#00000000", symbolColor: nativeTheme.shouldUseDarkColors ? "#e8e2e6" : "#3a3236", height: 40 }, icon: join(here, "icon", "icon.png"), autoHideMenuBar: true }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#252324" : "#e6dfe3",
    show: false,
    webPreferences: { preload: join(here, "preload.cjs"), contextIsolation: true, sandbox: true },
  })
  win.once("ready-to-show", () => win.show())
  // Windows: a 40px bar on top for the window buttons, so they never cover the panel.
  if (process.platform !== "darwin") {
    win.webContents.on("dom-ready", () => win.webContents.insertCSS(`.app { padding-top: 40px } .side { padding-top: 4px } .side-drag { display: none }
      body::before { content: ""; position: fixed; left: 0; right: 0; top: 0; height: 40px; -webkit-app-region: drag; z-index: 9 } .main-drag { display: none }`))
    nativeTheme.on("updated", () => { try { win?.setTitleBarOverlay({ symbolColor: nativeTheme.shouldUseDarkColors ? "#e8e2e6" : "#3a3236" }) } catch {} })
  }
  // OLS_SNAPSHOT=/path.png: saves a picture of the window after it loads, then quits (for checks).
  if (process.env.OLS_SNAPSHOT) win.webContents.once("did-finish-load", () => setTimeout(async () => {
    const img = await win.webContents.capturePage()
    ;(await import("node:fs")).writeFileSync(process.env.OLS_SNAPSHOT, img.toPNG())
    app.quit()
  }, Number(process.env.OLS_SNAPSHOT_WAIT ?? 3500)))
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" } })
  if (DEV_URL) win.loadURL(DEV_URL)
  else win.loadFile(join(here, "..", "dist", "index.html"))
}

const send = (channel, payload) => win?.webContents.send(channel, payload)
const handle = (name, fn) => ipcMain.handle(name, async (_e, ...args) => {
  try { return { ok: true, value: await fn(...args) } }
  catch (e) { return { ok: false, error: e?.message ?? String(e) } }
})

async function refreshMe() {
  me = await N.whoami()
  if (me) { N.setWorkspace(me.workspaceId); workspace(me.workspaceId, me.workspaceName) }
  return me
}

function registerIpc() {
  handle("app:info", () => ({ version: app.getVersion(), platform: process.platform, dataDir: app.getPath("userData") }))
  handle("app:open", (url) => shell.openExternal(url))
  handle("req:check", () => N.requirements())
  handle("req:installCli", () => N.installCli((l) => send("log", l)))

  handle("auth:me", async () => {
    const who = await refreshMe()
    if (!who) return null
    return { ...who, plan: await N.availability() }
  })
  handle("auth:start", () => N.loginStart())
  handle("auth:poll", async () => { await N.loginPoll(); resetApi(); scan = null; const who = await refreshMe(); return who ? { ...who, plan: await N.availability() } : null })
  handle("auth:logout", async () => { await N.logout(); resetApi(); me = null; scan = null; return true })

  handle("settings:get", () => getState().settings)
  handle("settings:set", (patch) => { const s = setSettings(patch); useTheme(); return s })
  handle("pick:folder", async (title) => (await dialog.showOpenDialog(win, { title, properties: ["openDirectory", "createDirectory"] })).filePaths[0] ?? null)
  handle("pick:images", async () => (await dialog.showOpenDialog(win, { title: "Add images", properties: ["openFile", "multiSelections"], filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp"] }] })).filePaths)

  handle("catalog:load", () => loadCatalog())
  handle("installed:get", () => (me ? workspace(me.workspaceId).installed : {}))

  // Finds the template copies in the signed-in workspace, then each item's plan in the chosen copy.
  handle("scan:run", async (keys, full = false) => {
    if (!me) throw new Error("Sign in first.")
    const items = (await loadCatalog()).items.filter((i) => keys.includes(i.key))
    const progress = (p) => send("scan:progress", p)
    let databases, complete = true
    if (full) databases = await scanWorkspace(progress)
    else ({ databases, complete } = await scanForItems(items, progress))
    const { copies, chains } = await findCopies(databases, items, progress)
    scan = { wsId: me.workspaceId, databases, chains, copies }
    return { copies, complete, count: databases.length }
  })
  handle("scan:plan", async (keys, copyId) => {
    if (!scan || scan.wsId !== me?.workspaceId) throw new Error("Scan the workspace first.")
    const items = (await loadCatalog()).items.filter((i) => keys.includes(i.key))
    const copy = scan.copies.find((c) => c.id === copyId) ?? null
    return items.map((it) => ({ ...planItem(it, scan.databases, copy, scan.chains), copy: copy ? { id: copy.id, name: copy.name } : null }))
  })

  // Install or update: deploys every installed item plus these, with these items' new links.
  handle("install:run", async ({ plans, page, localBuild }) => {
    const tools = await N.requirements()
    if (!tools.node.ok || !tools.npm.ok) throw new Error(process.platform === "win32" ? "The bundled block tools could not start. Extract the entire ZIP into a new folder and reopen OLSSU.exe." : "Blocks need Node.js 22 or newer. Get it from nodejs.org, then try again.")
    if (!me) throw new Error("Sign in first.")
    const cat = await loadCatalog()
    const installed = workspace(me.workspaceId).installed
    const keys = new Set([...Object.keys(installed), ...plans.map((p) => p.key)])
    const items = [...keys].map((k) => (plans.some((p) => p.key === k) ? cat.items.find((i) => i.key === k) : installed[k]?.item ?? cat.items.find((i) => i.key === k))).filter(Boolean)
    return deploy({ ws: me, items, plans, page, localBuild }, (p) => send("install:progress", p))
  })
  // Update keeps each item's saved links, re-planned in the same copy in case the new version needs more.
  handle("update:run", async (keys, localBuild) => {
    if (!me) throw new Error("Sign in first.")
    const cat = await loadCatalog()
    const installed = workspace(me.workspaceId).installed
    const plans = keys.map((k) => ({ key: k, bindings: installed[k]?.bindings ?? [], copy: installed[k]?.copy ?? null }))
    const items = Object.keys(installed).map((k) => (keys.includes(k) ? cat.items.find((i) => i.key === k) : installed[k].item)).filter(Boolean)
    return deploy({ ws: me, items, plans, localBuild }, (p) => send("install:progress", p))
  })
  handle("remove:run", async (key) => {
    if (!me) throw new Error("Sign in first.")
    const installed = workspace(me.workspaceId).installed
    const rest = Object.keys(installed).filter((k) => k !== key)
    if (!rest.length) { await removeWorker(me); return {} }
    return (await deploy({ ws: me, items: rest.map((k) => installed[k].item), plans: [] }, (p) => send("install:progress", p))).installed
  })
  handle("page:make", (key) => makePage(me, key))

  // Template updates: new formulas for the customer's own SB7/FB7 copy. They don't need a Business plan.
  handle("tpl:list", async () => ({ updates: await loadTemplateUpdates(), history: me ? workspace(me.workspaceId).templateUpdates ?? [] : [] }))
  handle("tpl:find", async (id) => {
    if (!me) throw new Error("Sign in first.")
    const u = (await loadTemplateUpdates()).find((x) => x.id === id)
    if (!u) throw new Error("This update isn't available anymore.")
    return (await findTargets(u, (p) => send("tpl:progress", p))).filter((t) => !t.locked)
  })
  handle("tpl:apply", async (id, copyId) => {
    if (!me) throw new Error("Sign in first.")
    const u = (await loadTemplateUpdates()).find((x) => x.id === id)
    if (!u) throw new Error("This update isn't available anymore.")
    return applyUpdate({ ws: me, update: u, copyId, onProgress: (p) => send("tpl:progress", p) })
  })
  handle("tpl:undo", (recordId) => { if (!me) throw new Error("Sign in first."); return undoUpdate({ ws: me, recordId }) })

  // Whole versions: everything a copy is missing, in one go.
  const versionOf = async (id) => { if (!me) throw new Error("Sign in first."); const v = (await Up.loadVersions()).find((x) => x.id === id); if (!v) throw new Error("This version isn't available anymore."); return v }
  const notion = { buildAutomation: (db, recipe, o) => NotionWin.buildAutomation(db, recipe, { parent: win, ...o }), buildButton: (db, name, steps, o) => NotionWin.buildButton(db, name, steps, { parent: win, ...o }), pasteFormula: (db, column, formula, o) => NotionWin.pasteFormula(db, column, formula, { parent: win, ...o }) }
  let working = false
  const alone = async (fn) => { if (working) throw new Error("An update is already running."); working = true; try { return await fn() } finally { working = false; NotionWin.closeNotion() } }
  handle("ver:list", async () => ({ versions: await Up.loadVersions(), records: me ? Object.values(workspace(me.workspaceId).versions ?? {}) : [] }))
  handle("ver:check", async (id, homeId) => Up.check(await versionOf(id), homeId, me))
  handle("ver:run", async (id, homeId) => { const version = await versionOf(id); return alone(() => Up.run({ ws: me, version, homeId, notion, onProgress: (p) => send("ver:progress", p) })) })
  handle("ver:undo", (homeId) => { if (!me) throw new Error("Sign in first."); return alone(() => Up.undo({ ws: me, homeId, notion, onProgress: (p) => send("ver:progress", p) })) })
  // What's left, and the AI that can take it over.
  const aiCtx = async () => (me ? { ws: me, versions: await Up.loadVersions() } : null), aiChanged = () => send("left:changed", null)
  const connection = () => { const a = aiSettings(), auth = `Authorization: Bearer ${a.key}`; return { on: a.on, command: `claude mcp add --transport http olssu ${address()} --header "${auth}"` } }
  const leftOf = async (homeId) => { if (!me) throw new Error("Sign in first."); const rec = Hand.recordOf(me, homeId); if (!rec) return null; return { rec, v: await versionOf(rec.version) } }
  handle("left:list", async (homeId) => { const x = await leftOf(homeId); return x && { home: x.rec.home, title: x.rec.title, ai: !!x.rec.ai, reference: x.rec.reference ?? null, byHand: x.v.byHand ?? null, tasks: await Hand.tasks(x.rec, x.v) } })
  handle("left:reference", async (homeId, link) => {
    const x = await leftOf(homeId), id = String(link ?? "").replace(/-/g, "").match(/[0-9a-f]{32}/)?.[0]
    if (link && !id) throw new Error("That isn't a link to a Notion page.")
    if (id && id === bare(x.rec.home.id)) throw new Error("That's the copy you're updating. Paste the link of the new one.")
    x.rec.reference = id ? `https://app.notion.com/p/${id}` : null; save(); return x.rec.reference
  })
  // Anything that opens another copy instead of this one.
  handle("links:check", async (homeId, deep) => {
    const x = await leftOf(homeId), cache = new Map(), scan = await scanLinks(x.rec.home.id, { cache, onProgress: (p) => send("links:progress", p) })
    const b = deep ? await alone(() => scanButtons(scan, x.rec.home.name, { notion: { pageButtons: (page, blocks, o) => NotionWin.pageButtons(page, blocks, { parent: win, ...o }) }, onProgress: (p) => send("links:progress", p) })) : { found: [], checked: 0, missed: [] }
    return { home: x.rec.home, pages: scan.pages.length, buttons: new Set(scan.buttons.map((y) => y.blockId)).size, checked: b.checked, missed: b.missed.length, found: [...scan.found, ...b.found] }
  })
  handle("links:fix", async (homeId, item) => {
    const x = await leftOf(homeId), page = await api(`v1/pages/${item.pageId}`)
    const above = [...(await pagesAbove(page)), { id: page.id }]; if (isLocked(above) || !above.some((p) => bare(p.id) === bare(x.rec.home.id))) throw new Error("That page isn't in the copy you're updating.")
    const [r] = await alone(() => NotionWin.pageButtons({ id: item.pageId }, [item.blockId], { parent: win, fix: { from: item.target, to: x.rec.home.name } }))
    if (!r?.fixed) throw new Error(r?.error ?? "The button couldn't be changed. Open it in Notion and pick the right page.")
    return true
  })
  handle("left:mark", async (homeId, id, state) => { const x = await leftOf(homeId); Hand.markTask(x.rec, id, state); return true })
  handle("left:copy", async (homeId) => { const x = await leftOf(homeId); const t = await Hand.prompt(x.rec, x.v); clipboard.writeText(t); return t.length })
  handle("ai:handover", async (id, homeId) => { await Up.handOver(await versionOf(id), homeId, me); return true })
  handle("ai:state", () => connection())
  handle("ai:set", (on) => { setAi(!!on, aiCtx, aiChanged); return connection() })
  handle("ai:copy", () => { clipboard.writeText(connection().command); return true })
  if (aiSettings().on) startAi(aiCtx, aiChanged)
  handle("ver:stop", () => { NotionWin.closeNotion(); return true })

  handle("pub:inspect", (dir) => inspectProject(dir, (l) => send("log", l)))
  handle("pub:publish", (args) => publishItem({ ...args, catalogDir: getState().settings.publisher.catalogDir }, (l) => send("log", l)))
  handle("pub:listing", (args) => updateListing({ ...args, catalogDir: getState().settings.publisher.catalogDir }))
}

app.whenReady().then(() => {
  if (!app.isPackaged) app.dock?.setIcon(join(dirname(fileURLToPath(import.meta.url)), "icon", "icon.png"))
  initState(app.getPath("userData"))
  loadLock(app.getPath("userData"))
  setInside(join(here, "..", "catalog-inside"))
  useTheme()
  protocol.handle("olscat", async (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname.replace(/^\/+/, ""))
    // Local images picked in the studio show before they're copied into the catalog.
    if (rel.startsWith("local/")) { const f = process.platform === "win32" ? rel.slice(6) : "/" + rel.slice(6); return existsSync(f) ? net.fetch(pathToFileURL(f).href) : new Response("", { status: 404 }) }
    try { return new Response(await readCatalogFile(rel), { headers: { "content-type": MIME[extname(rel).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-cache" } }) }
    catch { return new Response("", { status: 404 }) }
  })
  registerIpc()
  createWindow()
  app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit() })
