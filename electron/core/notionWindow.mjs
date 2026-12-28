// A Notion window inside the app, for the few things Notion's API can't do. The customer signs in there themselves,
// on Notion's own page. The app never reads what they type or the sign-in itself; it only runs page/kit.js.
import { BrowserWindow, screen, session, shell } from "electron"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const KIT = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "page", "kit.js"), "utf8")
const NOTION = /^https:\/\/([\w-]+\.)*(notion\.com|notion\.so)(\/|$)/
const SIGN_IN = /^https:\/\/(accounts\.google\.com|appleid\.apple\.com|login\.microsoftonline\.com|login\.live\.com|auth\.openai\.com)\//
let win = null, at = null, gone = null, english = Promise.resolve()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const halt = (m) => Object.assign(new Error(m), { stop: true })

export function openNotion(parent) {
  if (win && !win.isDestroyed()) { win.show(); return win }
  // A language Notion guessed earlier from the computer's (not one the account chose) is forgotten, so it guesses English now.
  const ses = session.fromPartition("persist:notion")
  ses.setUserAgent(ses.getUserAgent(), "en-US,en")
  english = ses.cookies.get({ name: "notion_locale" }).then((cs) => { for (const c of cs) if (/autodetect/.test(c.value) && !/^en/.test(c.value)) ses.cookies.remove(`https://${c.domain.replace(/^\./, "")}${c.path}`, c.name).catch(() => {}) }).catch(() => {})
  const [x, y] = parent?.getPosition() ?? [80, 80]
  // Small or scaled screens (common on Windows laptops) squeeze the window; Notion then hides the database
  // toolbar the automation needs. So the window takes what fits, and the page zooms out to stay 1180px wide.
  const area = screen.getDisplayMatching(parent?.getBounds() ?? { x, y, width: 1, height: 1 }).workArea
  const width = Math.min(1180, area.width - 20), height = Math.min(820, area.height - 20)
  win = new BrowserWindow({
    width, height, x: Math.max(area.x, Math.min(x + 60, area.x + area.width - width)), y: Math.max(area.y, Math.min(y + 40, area.y + area.height - height)), title: "Notion", backgroundColor: "#191919",
    webPreferences: { partition: "persist:notion", contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  })
  at = null
  win.webContents.setMaxListeners(30)
  const fit = () => { if (win && !win.isDestroyed()) win.webContents.setZoomFactor(Math.min(1, Math.max(0.6, win.getContentBounds().width / 1180))) }
  win.webContents.on("did-finish-load", fit); win.on("resize", fit)
  gone = new Promise((_, no) => win.on("closed", () => { win = null; at = null; no(halt("The Notion window was closed. Start again to continue where it stopped.")) }))
  gone.catch(() => {})
  win.webContents.on("will-navigate", (e, url) => { if (!NOTION.test(url) && !SIGN_IN.test(url)) { e.preventDefault(); shell.openExternal(url) } })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (NOTION.test(url) || SIGN_IN.test(url) || url === "about:blank") return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 680, webPreferences: { partition: "persist:notion", contextIsolation: true, sandbox: true } } }
    if (/^https:/.test(url)) shell.openExternal(url)
    return { action: "deny" }
  })
  return win
}
export const closeNotion = () => { if (win && !win.isDestroyed()) win.close() }

const js = async (code) => {
  if (!win || win.isDestroyed()) throw halt("The Notion window was closed. Start again to continue where it stopped.")
  // Errors come back as data, so their message survives the trip.
  const r = await Promise.race([
    win.webContents.executeJavaScript(`(async()=>{try{return{v:await(${code})}}catch(e){return{e:e.message}}})()`, true),
    gone,
  ])
  if (r?.e) throw new Error(r.e)
  return r?.v
}
const state = async () => { await js(KIT.trim().replace(/;?\s*$/, "")); return js("__ols.state()") }

/** Opens a page and waits until it's usable. Calls onSignIn while Notion asks for a sign-in. */
export async function visit(databaseId, { parent, onSignIn = () => {}, onReady = () => {} } = {}) {
  const id = databaseId.replace(/-/g, "")
  openNotion(parent)
  const view = win
  const onTarget = () => {
    const url = view.webContents.getURL()
    return NOTION.test(url) && new URL(url).pathname.replace(/-/g, "").includes(id)
  }
  if (at === id && onTarget() && (await state().catch(() => "")) === "ready") return
  at = null
  const url = `https://app.notion.com/p/${id}`
  const load = async () => {
    try { await Promise.race([view.loadURL(url), gone]) }
    catch (e) {
      if (e.stop) throw e
      if (e.code !== "ERR_ABORTED") throw halt("Notion couldn't load the page (" + (String(e.code).match(/^ERR_[A-Z_]+$/)?.[0] || "network error") + "). Check your connection and press Continue.")
    }
  }
  await english
  await load()
  let asked = false, redirected = false, retried = false, noAccess = 0
  let deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    if (view !== win || view.isDestroyed()) throw halt("The Notion window closed. Press Continue to reopen it.")
    const current = view.webContents.getURL()
    const s = SIGN_IN.test(current) ? "login" : NOTION.test(current) ? await state().catch((e) => { if (e.stop) throw e; return "loading" }) : "loading"
    if (s === "ready") {
      const lang = await js("document.documentElement.lang").catch(() => "")
      if (lang && !/^en/i.test(lang)) throw halt(`Notion is showing in another language (${lang}). OLSSU needs Notion in English: in the Notion window open Settings, then Language & region, choose English (US), then press Continue. You can switch back after the update.`)
    }
    if (s === "ready" && onTarget()) {
      await wait(900)
      if (view !== win || view.isDestroyed() || !onTarget()) continue
      at = id
      if (asked) onReady()
      return
    }
    noAccess = s === "noaccess" ? noAccess + 1 : 0
    if (noAccess >= 6) throw halt("The Notion window can't open your template: it says the page isn't there or you have no access. Sign in there with the same account and workspace you picked in OLSSU (Notion's sidebar, top left, switches workspace), then press Continue.")
    if (s === "login" && !asked) {
      asked = true
      deadline = Date.now() + 600000
      onSignIn()
    } else if (s === "ready" && !redirected) {
      // Notion sometimes lands on the workspace home after sign-in.
      redirected = true
      await load()
      deadline = Date.now() + 60000
    } else if (s === "loading" && !asked && !retried && Date.now() >= deadline - 15000 && onTarget()) {
      retried = true
      await load()
      deadline = Date.now() + 60000
    }
    await wait(500)
  }
  // What the window showed, for Copy report. No page names or content.
  const seenAs = await js(`({ w: innerWidth, settings: document.querySelectorAll("[role=button][aria-label=Settings]").length, blocks: document.querySelectorAll(".notion-selectable").length, lang: document.documentElement.lang })`).catch(() => null)
  const why = ` [window: ${seenAs ? `${seenAs.w}px, lang ${seenAs.lang || "?"}, settings ${seenAs.settings}, blocks ${seenAs.blocks}` : "no page"}, on target ${onTarget()}]`
  throw halt((asked && !redirected ? "Finish signing in in the Notion window, then press Continue." : "The Notion page didn't finish opening. Check that the Notion window shows the workspace with your template and that Notion is in English, then press Continue.") + why)
}

/** Goes to a database, without a reload when the window is already on Notion. */
async function reach(db, opts) {
  if (!win || win.isDestroyed() || !at) return visit(db.id, opts)
  const id = db.id.replace(/-/g, "")
  try { await js(`__ols.go(${JSON.stringify(id)}, ${JSON.stringify(db.title)})`); at = id }
  catch (e) { if (e.stop) throw e; at = null; await visit(db.id, opts) }
}
let seen = new Set()

/**
 * Pastes one formula into a column that already exists. `db` is { id, title }. `linked()` lists the databases the formula
 * reads from: Notion's page only knows the columns of databases it has shown, so after a refusal those are shown first.
 */
export async function pasteFormula(db, column, formula, { linked, ...opts }) {
  const paste = async () => {
    await reach(db, opts)
    if (!(await js(`__ols.at(${JSON.stringify(db.id.replace(/-/g, ""))}, ${JSON.stringify(db.title)})`))) throw new Error(`Notion isn't showing ${db.title}.`)
    return js(`${process.env.OLS_DEBUG ? "(window.__olsDebug=1)," : ""}__ols.formula(${JSON.stringify(column)}, ${JSON.stringify(formula)})`)
  }
  if (!win) seen = new Set()
  try { return await paste() }
  catch (e) {
    if (e.stop) throw e
    const unseen = (await linked()).filter((x) => !seen.has(x.id))
    if (/valid property|find property/.test(e.message) && !unseen.length) throw e
    for (const x of unseen) { await reach(x, opts).catch((y) => { if (y.stop) throw y }); seen.add(x.id); await wait(500) }
    return paste()
  }
}

/** Builds one button from its recipe. */
export async function buildButton(db, name, steps, { linked, ...opts }) {
  const build = async () => {
    await reach(db, opts)
    if (!(await js(`__ols.at(${JSON.stringify(db.id.replace(/-/g, ""))}, ${JSON.stringify(db.title)})`))) throw new Error(`Notion isn't showing ${db.title}.`)
    return js(`__ols.button(${JSON.stringify(name)}, ${JSON.stringify(steps)})`)
  }
  try { return await build() }
  catch (e) {
    // Coming back with a fresh page throws away whatever was half built.
    if (e.stop) throw e
    at = null
    if (!/valid property|find property/.test(e.message)) throw e
    for (const x of await linked()) if (!seen.has(x.id)) { await reach(x, opts).catch((y) => { if (y.stop) throw y }); seen.add(x.id); await wait(500) }
    return build()
  }
}

/** Reads one button's steps without changing anything. Used on the master copy when a version is prepared. */
export async function readButton(db, name, opts = {}) {
  await reach(db, opts)
  if (!(await js(`__ols.at(${JSON.stringify(db.id.replace(/-/g, ""))}, ${JSON.stringify(db.title)})`))) throw new Error(`Notion isn't showing ${db.title}.`)
  try { return await js(`__ols.readButton(${JSON.stringify(name)})`) } catch (e) { at = null; throw e }
}

/** Changes one formula inside one existing button, after checking the whole button is what's expected. */
export async function fixButton(db, args, opts = {}) {
  await reach(db, opts)
  if (!(await js(`__ols.at(${JSON.stringify(db.id.replace(/-/g, ""))}, ${JSON.stringify(db.title)})`))) throw new Error(`Notion isn't showing ${db.title}.`)
  try { return await js(`__ols.fixButton(${args.map((a) => JSON.stringify(a)).join(", ")})`) } finally { at = null }
}

/** Checks (and with `fix`, corrects) buttons on one page. `blocks` are the ids of the buttons. */
export async function pageButtons(page, blocks, { fix, parent, onSignIn, onReady, onEach = () => {} } = {}) {
  await visit(page.id, { parent, onSignIn, onReady }); await wait(1000)
  const out = [], read = async (b) => {
    const id = `${b.slice(0, 8)}-${b.slice(8, 12)}-${b.slice(12, 16)}-${b.slice(16, 20)}-${b.slice(20)}`
    try { return { block: b, ...(await js(`__ols.pageButton(${JSON.stringify(id)}, ${JSON.stringify(fix ?? null)})`)) } } catch (e) { if (e.stop) throw e; at = null; await visit(page.id, { parent }); await wait(900); return { block: b, error: e.message } }
  }
  const pass = async (list) => { const left = []; for (const b of list) { const r = await read(b); if (r.drawn === false) left.push(b); else { out.push(r); onEach() } } return left }
  let left = await pass(blocks)
  if (left.length) { await js("__ols.unfold()"); left = await pass(left) }
  for (let i = 0; left.length && i < 12 && (await js(`__ols.nextTab(${i})`)); i++) { await js("__ols.unfold()"); left = await pass(left) }
  for (const b of left) { out.push({ block: b, drawn: false }); onEach() }
  return out
}

const open = async (db, opts) => {
  await reach(db, opts)
  if (!(await js(`__ols.at(${JSON.stringify(db.id.replace(/-/g, ""))}, ${JSON.stringify(db.title)})`))) throw new Error(`Notion isn't showing ${db.title}.`)
  return (await js("__ols.listAutomations(true)")).map(([name, ...about]) => ({ name, about: about.join(" ") }))
}

/** Every automation of a database, opened, read and cancelled again. `want(item)` limits it. */
export async function readAutomations(db, { want = () => true, ...opts } = {}) {
  let list = await open(db, opts); const out = [], n = list.length
  for (let i = 0; i < n; i++) {
    if (!list[i] || !want(list[i])) continue
    const go = () => js(`__ols.readAutomation(${i}, ${JSON.stringify(list[i].name)})`)
    try { out.push({ ...(await go()), about: list[i].about }) }
    catch (e) {
      if (e.stop || /formula changed/.test(e.message)) throw e
      at = null; list = await open(db, opts)
      try { out.push({ ...(await go()), about: list[i].about }) } catch (x) { if (x.stop || /formula changed/.test(x.message)) throw x; out.push({ ...list[i], error: x.message }); at = null; list = await open(db, opts) }
    }
  }
  at = null
  return out
}

/** Which automation in the list this is: by its name (or the older one it replaces), and by its trigger when names repeat. -1 = not there. */
export function findAutomation(list, a) {
  const hits = list.map((x, i) => [x, i]).filter(([x]) => [a.name, ...[a.replaces ?? []].flat()].includes(x.name)); if (!hits.length) return -1
  const low = (t) => t.toLowerCase(), on = hits.filter(([x]) => a.triggers.every((t) => low(x.about).includes(low(t)))), best = on.length ? on : hits
  if (best.length > 1) throw new Error(`There's more than one automation called "${best[0][0].name}", so none was changed.`)
  return best[0][1]
}

/** Makes one automation, or changes the one that's there. Nothing is saved until every step reads back right. */
export async function buildAutomation(db, a, { linked = async () => [], ...opts } = {}) {
  const go = async () => { const have = await open(db, opts), at = findAutomation(have, a); return at < 0 ? js(`__ols.buildAutomation(${JSON.stringify(a)})`) : js(`__ols.editAutomation(${at}, ${JSON.stringify(have[at].name)}, ${JSON.stringify(a)})`) }
  try { return await go() }
  catch (e) {
    if (e.stop) throw e
    at = null; if (!/valid property|find property/.test(e.message)) throw e
    for (const x of await linked()) if (!seen.has(x.id)) { await reach(x, opts).catch((y) => { if (y.stop) throw y }); seen.add(x.id); await wait(500) }
    return go()
  } finally { at = null }
}

/** Names and summaries of a database's automations, as its list shows them. Opens nothing. */
export const listAutomations = (db, opts = {}) => open(db, opts)
