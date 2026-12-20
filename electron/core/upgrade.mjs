// Finds the customer's copy, says what a whole version would change, and carries it out with both ways in:
// Notion's API, and the Notion window for what the API refuses.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs"
import { dirname, join } from "node:path"
import { api, pool } from "./notion.mjs"
import { readCatalogFile } from "./catalog.mjs"
import { dataDir, save, workspace } from "./state.mjs"
import { assertAllowed, bare, isLocked, pagesAbove, plain } from "./template.mjs"
import { putInPlace } from "./place.mjs"
import { baseTitle, carryOut, collect, match, plan, putBack } from "./version.mjs"

export async function loadVersions() {
  try { return JSON.parse((await readCatalogFile("updates.json")).toString("utf8")).versions ?? [] } catch { return [] }
}
export const tasksOf = async (v) => (v.tasks ? JSON.parse((await readCatalogFile(v.tasks)).toString("utf8")).tasks : [])
const buttonsOf = async (v) => (v.buttons ? JSON.parse((await readCatalogFile(v.buttons)).toString("utf8")).buttons : [])
const snapshotOf = async (v) => JSON.parse((await readCatalogFile(v.file)).toString("utf8"))
const homeOf = (pages) => { const i = pages.findIndex((p) => /^control room$/i.test(p.name.trim())); return pages[i > 0 ? i - 1 : 0] }
const journalFile = (ws, home, version) => join(dataDir(), "backups", bare(ws.workspaceId), `version-${bare(home)}-${version}.jsonl`)
/** Only the automations this version's plan names. The customer's others are never opened. */
const automationsOf = async (v) => (v.automations ? JSON.parse((await readCatalogFile(v.automations)).toString("utf8")).automations : [])
const readJournal = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [])

async function search(query) {
  const out = []; let cursor
  for (let i = 0; i < 3; i++) { const r = await api("v1/search", "POST", { query, filter: { property: "object", value: "data_source" }, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }); out.push(...r.results); if (!r.has_more) break; cursor = r.next_cursor }
  return out.filter((x) => baseTitle(plain(x.title)).toLowerCase() === query.toLowerCase())
}

/** Every copy of the template in this workspace that may be changed. */
export async function findCopies(v, ws) {
  const cache = new Map(), homes = new Map()
  await pool(await search(v.anchor), 8, async (d) => {
    const pages = await pagesAbove(d, cache).catch(() => null)
    if (!pages?.length || isLocked(pages)) return
    const h = homeOf(pages)
    homes.set(h.id, { id: h.id, name: h.name, start: [...(homes.get(h.id)?.start ?? []), d.id] })
  })
  // Databases found in earlier looks, so they don't have to be searched for again.
  const known = workspace(ws.workspaceId).known ?? {}
  return [...homes.values()].map((h) => ({ ...h, start: [...new Set([...h.start, ...(known[h.id] ?? [])])], cache }))
}

/** The way in through the Notion window, with what it needs to know about the copy. */
function paster(notion, cache, home, ws, onProgress) {
  const known = workspace(ws.workspaceId).known?.[home.id] ?? [], info = new Map()
  const look = (id) => { if (!info.has(id)) info.set(id, api(`v1/data_sources/${id}`).then((d) => ({ id: d.parent.database_id, title: plain(d.title), properties: d.properties })).catch(() => null)); return info.get(id) }
  const go = async ({ ds, text, act }) => {
    await assertAllowed(ds, cache)
    const db = await look(ds)
    // Every database reached by a relation the formula names, at any depth.
    const linked = async () => {
      const names = new Set([...text.matchAll(/prop\("([^"]+)"\)/g)].map((m) => m[1])), out = new Map(), all = (await pool([...new Set([ds, ...known])], 8, look)).filter(Boolean)
      for (const d of all) for (const [n, p] of Object.entries(d.properties)) if (names.has(n) && p.type === "relation") { const t = await look(p.relation.data_source_id); if (t && t.id !== db.id) out.set(t.id, { id: t.id, title: t.title }) }
      return [...out.values()].slice(0, 25)
    }
    return act({ id: db.id, title: db.title }, { linked, onSignIn: () => onProgress({ phase: "signin" }), onReady: () => onProgress({ phase: "write", at: "Signed in, continuing" }) })
  }
  const paste = ({ ds, column, formula }) => go({ ds, text: formula, act: (db, o) => notion.pasteFormula(db, column, formula, o) })
  paste.button = ({ ds, name, steps }) => go({ ds, text: JSON.stringify(steps).replace(/\\"/g, '"'), act: (db, o) => notion.buildButton(db, name, steps, o) })
  paste.automation = ({ ds, recipe }) => go({ ds, text: JSON.stringify(recipe.steps).replace(/\\"/g, '"'), act: (db, o) => notion.buildAutomation(db, recipe, o) })
  return paste
}

/** Reads one copy completely and compares it with the version. */
async function compare(v, home, ws) {
  const snap = await snapshotOf(v), cache = home.cache
  const copy = await collect(home.start)
  // Databases nothing links to (NPC, Energy store, Lucky Spin) are looked up by name inside this copy.
  const found = match(snap, copy), missing = snap.databases.filter((d) => !found.has(d.key)), extra = []
  await pool(missing, 8, async (d) => { for (const x of await search(d.title)) if (!copy[x.id]) { const p = await pagesAbove(x, cache).catch(() => []); if (p.some((y) => bare(y.id) === bare(home.id))) extra.push(x.id) } })
  if (extra.length) Object.assign(copy, await collect(extra.filter((id) => !copy[id])))
  const w = workspace(ws.workspaceId); (w.known ??= {})[home.id] = Object.keys(copy); save()
  const p = plan(snap, copy), skip = new Set(v.skip ?? [])
  const steps = p.steps
  p.steps = p.steps.filter((s) => !skip.has(`${s.db}→${s.column?.trim()}`))
  // Buttons: those with a recipe can be built; the API can't show what's inside one, so the app remembers what it built.
  const built = w.versions?.[home.id]?.buttons ?? {}, recipes = (await buttonsOf(v)).filter((b) => p.where[b.db] || p.steps.some((s) => s.do === "database" && s.db === b.db))
  const autos = (await automationsOf(v)).filter((a) => !w.versions?.[home.id]?.automations?.[`${a.db}→${a.name}`]).map((a) => ({ ...a, automation: true }))
  const todo = [...recipes.filter((b) => !built[`${b.db}→${b.name}`]), ...autos]
  return { snap, copy, cache, plan: p, steps, todo, waiting: p.later.filter((x) => x.do === "button" && !recipes.some((b) => b.db === x.db && b.name === x.column.trim())) }
}

/** What's left for the customer or their AI, kept with the record so the list opens at once. */
function remember(ws, home, v, c, failed = []) {
  const w = workspace(ws.workspaceId), db = (k) => { const d = c.snap.databases.find((x) => x.key === k); return { title: d?.title ?? k, id: c.plan.where[k] ?? null } }
  const rec = ((w.versions ??= {})[home.id] ??= { home: { id: home.id, name: home.name }, version: v.id, title: v.title, startedAt: null, finishedAt: null, left: 0, undone: null })
  const skipped = new Set(v.skip ?? []), open = [...c.steps.filter((s) => skipped.has(`${s.db}→${s.column?.trim()}`)), ...failed]
  rec.where = c.plan.where
  rec.pending = open.map((s) => ({ db: s.db, title: db(s.db).title, column: s.column?.trim() ?? s.title, what: s.do, formula: s.formula ?? null, error: s.error ?? null }))
  // The whole plan in order, for people who'd rather have an AI do it from the start.
  rec.plan = c.plan.steps.map((s) => ({ do: s.do, db: s.db, title: db(s.db).title, column: s.column ?? s.title, ...(s.formula ? { formula: s.formula } : {}), ...(s.rollup ? { rollup: s.rollup } : {}), ...(s.spec ? { spec: { type: s.spec.type, options: s.spec.options, format: s.spec.format } } : {}), ...(s.to ? { to: s.to.name ? s.to.type : db(s.to).title, back: s.back } : {}), ...(s.from ? { from: s.from } : {}), ...(s.more ? { more: s.more.map((o) => o.name) } : {}) }))
  save()
  return rec
}

/** How long the app needs, from the times measured on a real copy: formulas often go through the Notion window. */
const minutesFor = (c) => { const f = c.plan.steps.filter((s) => s.do === "formula").length; return Math.max(1, Math.round((60 + (c.plan.steps.length - f) + f * 5 + c.todo.length * 85) / 60)) }

export async function check(v, homeId = null, ws) {
  const homes = await findCopies(v, ws)
  const home = homeId ? homes.find((h) => bare(h.id) === bare(homeId)) : homes[0]
  if (!home) return null
  const c = await compare(v, home, ws)
  if (workspace(ws.workspaceId).versions?.[home.id]?.startedAt) remember(ws, home, v, c)
  return { home: { id: home.id, name: home.name }, homes: homes.map(({ id, name }) => ({ id, name })), counts: c.plan.counts, steps: c.plan.steps.length + c.todo.length, notes: c.plan.notes, toBuild: c.todo.length, minutes: minutesFor(c), byHand: v.byHand ?? null, buttons: c.waiting.map((x) => ({ db: c.snap.databases.find((d) => d.key === x.db).title, column: x.column.trim() })) }
}

export async function run({ ws, version: v, homeId, notion, onProgress = () => {} }) {
  onProgress({ phase: "check" })
  const home = (await findCopies(v, ws)).find((h) => bare(h.id) === bare(homeId))
  if (!home) throw new Error("This copy can't be changed right now.")
  const c = await compare(v, home, ws), { snap, copy, cache, plan: p, todo } = c
  // Every page of this copy by name, to put each new database where it belongs.
  const pages = new Map()
  await pool(Object.values(copy), 8, async (d) => { for (const x of await pagesAbove(d, cache)) pages.set(x.name.trim().toLowerCase(), x.id) })
  const pageFor = async (name) => {
    const id = pages.get(name.trim().toLowerCase()) ?? pages.get(name.split("—")[0].trim().toLowerCase()) ?? pages.get("control room") ?? home.id
    const above = await pagesAbove({ parent: { type: "page_id", page_id: id } }, cache)
    if (!above.some((x) => bare(x.id) === bare(home.id)) || isLocked(above)) throw Object.assign(new Error("A new database would have landed outside your template."), { stop: true })
    return id
  }
  const suffixes = {}; for (const d of Object.values(copy)) { const s = d.title.slice(baseTitle(d.title).length); if (s) suffixes[s] = (suffixes[s] ?? 0) + 1 }
  const suffix = Object.entries(suffixes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""

  const file = journalFile(ws, home.id, v.id); mkdirSync(dirname(file), { recursive: true })
  const w = workspace(ws.workspaceId); w.versions ??= {}
  const rec = (w.versions[home.id] ??= { home: { id: home.id, name: home.name }, version: v.id, title: v.title, startedAt: new Date().toISOString() })
  Object.assign(rec, { finishedAt: null, left: p.steps.length + todo.length, undone: null }); save()

  const t0 = Date.now(), paste = paster(notion, cache, home, ws, onProgress)
  const r = await carryOut(p, copy, {
    allow: (id) => assertAllowed(id, cache), pageFor, suffix, paste,
    journal: async (...e) => appendFileSync(file, e.map((x) => JSON.stringify(x) + "\n").join("")),
    onStep: ({ step, done, total, error }) => { if (process.env.OLS_LOG) appendFileSync(process.env.OLS_LOG, `${Math.round((Date.now() - t0) / 1000)}s ${done}/${total} ${error ? "REFUSED " : ""}${step.db} → ${step.column ?? step.title ?? step.items?.length} ${error ? error.replace(/.*"message":"/, "").slice(0, 160) : ""}\n`)
      if (error) return
      rec.left = total - done; onProgress({ phase: "write", done, total, at: `${snap.databases.find((d) => d.key === step.db)?.title ?? ""}${step.column ? ` → ${step.column.trim()}` : ""}`, seconds: Math.round((Date.now() - t0) / 1000) }) },
  })
  // New databases go to their own place, with their icon and views, before the slow part.
  rec.made = [...new Set([...(rec.made ?? []), ...p.steps.filter((s) => s.do === "database" && r.where[s.db]).map((s) => s.db)])]; save()
  const toPlace = rec.made.filter((k) => r.where[k] && !rec.placed?.includes(k))
  if (v.places && toPlace.length) {
    const places = JSON.parse((await readCatalogFile(v.places)).toString("utf8"))
    for (const key of toPlace) {
      try {
        const x = await putInPlace(places, [{ key, ds: r.where[key] }], r.where, { allow: (id) => assertAllowed(id, cache), onStep: () => onProgress({ phase: "write", done: r.done, total: p.steps.length + todo.length, at: `Putting ${snap.databases.find((d) => d.key === key)?.title ?? key} in its place` }) })
        if (!x.notes.length) rec.placed = [...(rec.placed ?? []), key]
        else rec.placeNotes = [...(rec.placeNotes ?? []), ...x.notes]
      } catch (e) { if (e.stop) throw e; rec.placeNotes = [...(rec.placeNotes ?? []), e.message] }
      save()
    }
  }
  // Buttons come last: they read and write the columns and formulas above.
  const title = (k) => snap.databases.find((d) => d.key === k)?.title ?? k
  for (const b of todo) {
    onProgress({ phase: "write", done: r.done, total: p.steps.length + todo.length, at: `${title(b.db)} → ${b.name} ${b.automation ? "automation" : "button"}` })
    try {
      if (b.automation) {
        // Recipes name databases by key; here they get the names they have in this copy.
        const steps = []; for (const s of b.steps) steps.push(s.add && r.where[s.add] ? { ...s, add: plain((await api(`v1/data_sources/${r.where[s.add]}`)).title), home: home.name } : s)
        const out = await paste.automation({ ds: r.where[b.db], recipe: { ...b, steps } })
        ;(rec.automations ??= {})[`${b.db}→${b.name}`] = new Date().toISOString(); r.done++; save()
        if (process.env.OLS_LOG) appendFileSync(process.env.OLS_LOG, `automation ${b.db} → ${b.name} ${JSON.stringify(out)}\n`)
        continue
      }
      const ds = r.where[b.db], key = `${b.db}→${b.name}`
      // Notion keeps half-built steps, so a button this app didn't finish is removed and made again.
      rec.half ??= {}
      if (rec.half[key]) { await assertAllowed(ds, cache); await api(`v1/data_sources/${ds}`, "PATCH", { properties: { [b.name]: null } }); await new Promise((ok) => setTimeout(ok, 1500)) }
      rec.half[key] = true; save()
      appendFileSync(file, JSON.stringify({ undo: "drop", ds, column: b.name }) + "\n")
      const out = await paste.button({ ds, name: b.name, steps: b.steps })
      ;(rec.buttons ??= {})[key] = new Date().toISOString(); delete rec.half[key]; r.done++; save()
      if (process.env.OLS_LOG) appendFileSync(process.env.OLS_LOG, `button ${b.db} → ${b.name} ${JSON.stringify(out)}\n`)
    } catch (e) { if (e.stop) throw e; r.failed.push({ do: b.automation ? "automation" : "button", db: b.db, column: b.name, error: e.message }); if (process.env.OLS_LOG) appendFileSync(process.env.OLS_LOG, `button REFUSED ${b.db} → ${b.name} ${e.message}\n`) }
  }
  c.plan.where = r.where; c.plan.steps = r.failed.filter((f) => f.do !== "button" && f.do !== "automation")
  rec.startedAt ??= new Date().toISOString(); remember(ws, home, v, c, r.failed)
  Object.assign(rec, { left: r.failed.length, finishedAt: r.failed.length ? null : new Date().toISOString() }); save()
  return { done: r.done, total: p.steps.length + todo.length, failed: r.failed.map((f) => ({ what: f.do, db: snap.databases.find((d) => d.key === f.db)?.title ?? f.db, column: f.column ?? f.title, error: f.error.match(/"message":"((?:[^"\\]|\\.)*)/)?.[1] ?? f.error })), record: rec }
}

export async function undo({ ws, homeId, notion, onProgress = () => {} }) {
  const rec = workspace(ws.workspaceId).versions?.[homeId]
  if (!rec || rec.undone) throw new Error("There's nothing to undo.")
  const file = journalFile(ws, homeId, rec.version), cache = new Map()
  const r = await putBack(readJournal(file), {
    allow: async (id, kind) => (kind === "database" ? assertAllowed((await api(`v1/databases/${id}`)).data_sources[0].id, cache) : assertAllowed(id, cache)),
    paste: paster(notion, cache, { id: homeId }, ws, onProgress),
    onStep: (s) => onProgress({ phase: "undo", done: s.done, total: s.total }),
  })
  if (!r.failed.length) { renameSync(file, file.replace(/\.jsonl$/, `-undone-${Date.now()}.jsonl`)); rec.undone = new Date().toISOString(); save() }
  return { done: r.done, failed: r.failed.map((f) => ({ what: f.undo, db: "", column: f.column ?? f.title, error: f.error })) }
}

/** Prepares the hand-off without changing anything in Notion: the AI does the work from the first step. */
export async function handOver(v, homeId, ws) {
  const home = (await findCopies(v, ws)).find((h) => bare(h.id) === bare(homeId))
  if (!home) throw new Error("This copy can't be found right now.")
  const c = await compare(v, home, ws), rec = remember(ws, home, v, c)
  rec.ai = true; rec.startedAt ??= new Date().toISOString(); rec.left = c.plan.steps.length; save()
  return rec
}
