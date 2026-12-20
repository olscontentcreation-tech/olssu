// Template updates: brings the formulas and view filters of a customer's own copy (SB7, FB7…) to the newest version.
//   findTargets  reads the workspace and says, per copy, what an update would change. Never writes.
//   applyUpdate  saves the old formulas, writes the new ones, reads them back, and rolls back if anything differs.
//   undoUpdate   puts the saved formulas back.
import { createHash, randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { api, pool } from "./notion.mjs"
import { readCatalogFile } from "./catalog.mjs"
import { dataDir, save, workspace } from "./state.mjs"
import { localise, rulesOf, rulesText, sameRules, viewsNamed } from "./views.mjs"

// TESTING LOCK. Template updates may only change the Notion pages listed in electron/update-lock.json, whatever the
// interface asks for. It's checked against Notion right before every write. The file isn't shared, and without it
// nothing can be changed. { "onlyThesePages": "all" } releases it. A lock in the app's own data folder wins over the one
// inside the app, so a Mac with copies that must never change stays safe with any build.
const readLock = (f) => { const l = JSON.parse(readFileSync(f, "utf8")).onlyThesePages; return l === "all" ? [] : Array.isArray(l) && l.length ? l : ["locked"] }
export let ONLY_THESE_PAGES = (() => { try { return readLock(new URL("../update-lock.json", import.meta.url)) } catch { return ["locked"] } })()
export function loadLock(dir) { const f = join(dir, "update-lock.json"); if (existsSync(f)) try { ONLY_THESE_PAGES = readLock(f) } catch { ONLY_THESE_PAGES = ["locked"] } }

export const bare = (id) => String(id ?? "").replace(/-/g, "").toLowerCase()
export const plain = (rt) => (Array.isArray(rt) ? rt.map((t) => t.plain_text ?? "").join("") : "")
/** A formula's fingerprint ignores spacing and comments, so only a real difference counts. */
export const fingerprint = (s) => createHash("sha256").update(String(s ?? "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, "")).digest("hex").slice(0, 16)
const same = (a, b) => String(a ?? "").replace(/\r/g, "").trim() === String(b ?? "").replace(/\r/g, "").trim()

export async function loadTemplateUpdates() {
  try { return JSON.parse((await readCatalogFile("updates.json")).toString("utf8")).updates ?? [] }
  catch { return [] }
}

// ---------------- reading ----------------

/** True when the testing lock doesn't cover these pages. */
export const isLocked = (pages) => ONLY_THESE_PAGES.length > 0 && !pages.some((p) => ONLY_THESE_PAGES.some((o) => bare(o) === bare(p.id)))

/** The pages above a database, top page first. Throws if a level can't be read, so a copy is never guessed. */
export async function pagesAbove(ds, cache = new Map()) {
  const read = (ref) => {
    const key = ref.type + ref[ref.type]
    if (!cache.has(key)) cache.set(key, (async () => {
      const kind = { page_id: "pages", database_id: "databases", block_id: "blocks", data_source_id: "data_sources" }[ref.type]
      if (!kind) throw new Error(`Couldn't tell where ${plain(ds.title)} lives.`)
      const o = await api(`v1/${kind}/${ref[ref.type]}`)
      const title = ref.type === "page_id" ? plain(Object.values(o.properties ?? {}).find((p) => p.type === "title")?.title) || "Untitled" : null
      return { next: o.parent, page: title ? { id: o.id, name: title } : null }
    })())
    return cache.get(key)
  }
  const pages = []
  let ref = ds.parent
  for (let i = 0; i < 60 && ref && ref.type !== "workspace"; i++) {
    const s = await read(ref)
    if (s.page) pages.unshift(s.page)
    ref = s.next
  }
  return pages
}

const formulaOf = (ds, name) => { const p = ds.properties?.[name]; return p?.type === "formula" ? p.formula.expression : null }
const fits = (ds, need) => Object.entries(need.properties).every(([n, type]) => ds.properties?.[n]?.type === type)

/** Which copies have the databases this update is about, and what would change in each. */
export async function findTargets(update, onProgress = () => {}, only = null) {
  const found = new Map()
  // `only` is the anchor database of a copy found earlier: read just that one again instead of searching.
  const names = only ? [] : [...new Set(Object.values(update.databases).map((d) => d.name))]
  if (only) found.set(only, { id: only })
  await pool(names, 3, async (query) => {
    let cursor
    for (let i = 0; i < 10; i++) {
      const r = await api("v1/search", "POST", { query, filter: { property: "object", value: "data_source" }, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) })
      for (const x of r.results ?? []) found.set(x.id, x)
      if (!r.has_more) break
      cursor = r.next_cursor
    }
  })
  let n = 0
  const all = (await pool([...found.values()], 6, async (x) => {
    const v = await api(`v1/data_sources/${x.id}`).catch(() => null)
    onProgress({ stage: "columns", done: ++n, total: found.size })
    return v
  })).filter(Boolean)
  const byId = new Map(all.map((d) => [bare(d.id), d]))

  // The anchor database (Ranks) leads to the others through its own relations, so two copies never mix.
  const [anchorKey, anchor] = Object.entries(update.databases).find(([, d]) => !d.through)
  const cache = new Map()
  const sets = []
  for (const a of all.filter((d) => fits(d, anchor))) {
    const set = { [anchorKey]: a }
    let ok = true
    for (const [k, d] of Object.entries(update.databases)) {
      if (!d.through) continue
      const id = a.properties[d.through]?.relation?.data_source_id
      const hit = id && (byId.get(bare(id)) ?? (await api(`v1/data_sources/${id}`).catch(() => null)))
      if (hit && fits(hit, d)) set[k] = hit
      else ok = false
    }
    if (ok) sets.push(set)
  }
  let m = 0
  const out = await pool(sets, 4, async (set) => {
    const pages = await pagesAbove(set[anchorKey], cache).catch(() => null)
    onProgress({ stage: "copies", done: ++m, total: sets.length })
    if (!pages) return null
    const views = update.views?.length && !isLocked(pages) ? await viewChanges(update, set, pages, cache) : []
    return { ...describe(update, set, pages, views), anchorId: set[anchorKey].id }
  })
  const targets = out.filter(Boolean)
  for (const t of targets) anchorOf.set(update.id + t.id, t.anchorId)
  return targets
}
const anchorOf = new Map()

const homeAt = (pages) => { const at = pages.findIndex((p) => /^control room$/i.test(p.name.trim())); return at > 0 ? at - 1 : 0 }

/** The filters and sorts this update sets. A fix names the view: { database, view, filter, sorts, everywhere, was }. */
async function viewChanges(update, set, pages, cache) {
  const out = [], home = pages[homeAt(pages)]
  for (const u of update.views) {
    const ds = set[u.database], base = { kind: "view", database: plain(ds.title), dataSourceId: ds.id, property: u.view, missing: [] }
    let found = await viewsNamed({ databaseId: ds.parent.database_id, dataSourceId: ds.id, name: u.view, everywhere: u.everywhere })
    // A linked view can sit in another copy: only the ones inside this copy count.
    if (u.everywhere) { const inside = await Promise.all(found.map((v) => pagesAbove(v, cache).then((p) => p.some((x) => bare(x.id) === bare(home?.id)), () => false))); found = found.filter((_, i) => inside[i]) }
    const want = { filter: u.filter ?? null, sorts: "sorts" in u ? (u.sorts?.length ? u.sorts : null) : undefined }
    const local = localise({ filter: want.filter ?? {}, sorts: want.sorts ?? [] }, ds.properties)
    if (!found.length) { out.push({ ...base, status: "missing", current: null, next: rulesText({ filter: want.filter, sorts: want.sorts }) }); continue }
    for (const v of found) {
      const now = rulesOf(v, ds.properties), next = { filter: want.filter, sorts: want.sorts === undefined ? now.sorts : want.sorts }
      const known = (u.was ?? []).some((w) => sameRules(w, now.filter))
      // With `was`, views that share the name but do something else are left alone.
      if (u.everywhere && u.was && !known && !sameRules(now, next)) continue
      out.push({ ...base, viewId: v.id, missing: local.missing, status: sameRules(now, next) ? "current" : u.was && !known ? "edited" : "old", current: rulesText(now), next: rulesText(next),
        before: { filter: v.filter ?? null, sorts: v.sorts ?? null }, after: { filter: want.filter ? local.view?.filter : null, sorts: want.sorts === undefined ? v.sorts ?? null : want.sorts ? local.view?.sorts : null } })
    }
  }
  return out
}

function describe(update, set, pages, views = []) {
  const locked = ONLY_THESE_PAGES.length > 0 && !pages.some((p) => ONLY_THESE_PAGES.some((o) => bare(o) === bare(p.id)))
  // The copy's name is the page that holds its Control Room.
  const at = pages.findIndex((p) => /^control room$/i.test(p.name.trim()))
  const home = pages[at > 0 ? at - 1 : 0] ?? { id: "", name: "Untitled" }
  const changes = [...(update.changes ?? []).map((c) => {
    const ds = set[c.database]
    const current = formulaOf(ds, c.property)
    const f = current === null ? null : fingerprint(current)
    const missing = [...new Set([...c.expression.matchAll(/(?<![.\w])prop\("([^"]+)"\)/g)].map((x) => x[1]))].filter((p) => !ds.properties[p])
    const status = current === null ? "missing" : f === fingerprint(c.expression) ? "current" : (c.newer ?? []).includes(f) ? "newer" : (c.older ?? []).includes(f) ? "old" : "edited"
    return { database: plain(ds.title), dataSourceId: ds.id, property: c.property, status, missing, current, next: c.expression }
  }), ...views]
  // One sign of a later update is enough: an older formula must never replace a newer one.
  const newer = changes.some((c) => c.status === "newer") || (update.laterSigns ?? []).some((s) => set[s.database]?.properties?.[s.property])
  const broken = changes.filter((c) => c.status === "missing" || c.missing.length)
  const state = newer ? "newer" : changes.every((c) => c.status === "current") ? "current" : broken.length ? "blocked" : "ready"
  const notices = (update.notices ?? []).filter((x) => changes.some((c) => c.property === x.property && c.current?.includes(x.contains))).map((x) => x.text)
  return {
    id: bare(home.id), name: home.name, path: pages.slice(0, at > 0 ? at : 1).map((p) => p.name).join(" / "), locked, state, notices, changes,
    reason: broken.length ? broken.map((c) => (c.status === "missing" ? `${c.database} has no ${c.kind === "view" ? "view" : "formula"} called "${c.property}".` : `${c.database} is missing ${c.missing.map((x) => `"${x}"`).join(", ")}.`)).join(" ") : "",
  }
}

// ---------------- writing ----------------

/** Reads where a database lives from Notion itself and refuses anything outside the testing lock. */
export async function assertAllowed(dsId, cache) {
  if (!ONLY_THESE_PAGES.length) return
  const ds = await api(`v1/data_sources/${dsId}`)
  const pages = await pagesAbove(ds, cache)
  if (!pages.some((p) => ONLY_THESE_PAGES.some((o) => bare(o) === bare(p.id)))) throw Object.assign(new Error(`${plain(ds.title)} is outside the test copy, so nothing was changed.`), { stop: true })
}

async function writeFormulas(all, key) {
  const groups = new Map(), list = all.filter((c) => c.kind !== "view")
  for (const c of list) groups.set(c.dataSourceId, [...(groups.get(c.dataSourceId) ?? []), c])
  for (const [id, cs] of groups) {
    await api(`v1/data_sources/${id}`, "PATCH", { properties: Object.fromEntries(cs.map((c) => [c.property, { formula: { expression: c[key] } }])) })
    const now = await api(`v1/data_sources/${id}`)
    for (const c of cs) if (!same(formulaOf(now, c.property), c[key])) throw new Error(`Notion didn't keep the ${c.property} formula exactly as sent.`)
  }
  for (const c of all.filter((x) => x.kind === "view")) {
    await api(`v1/views/${c.viewId}`, "PATCH", c[key])
    const now = await api(`v1/views/${c.viewId}`), { properties } = await api(`v1/data_sources/${c.dataSourceId}`)
    if (!sameRules(rulesOf(now, properties), rulesOf(c[key], properties))) throw new Error(`Notion didn't keep the filter of "${c.property}" exactly as sent.`)
  }
}

/** The same check for views: a linked one lives on its own page, away from its database. */
const allowAll = async (list, cache) => {
  await Promise.all([...new Set(list.map((c) => c.dataSourceId))].map((id) => assertAllowed(id, cache)))
  if (ONLY_THESE_PAGES.length) for (const c of list.filter((x) => x.kind === "view")) if (isLocked(await pagesAbove(await api(`v1/views/${c.viewId}`), cache))) throw Object.assign(new Error(`The view "${c.property}" is outside the test copy, so nothing was changed.`), { stop: true })
}

export async function applyUpdate({ ws, update, copyId, onProgress = () => {} }) {
  onProgress({ step: "check" })
  // Look again now: the copy may have changed since the preview.
  const target = (await findTargets(update, undefined, anchorOf.get(update.id + copyId))).find((t) => t.id === copyId && !t.locked)
  if (!target) throw new Error("This copy can't be changed right now.")
  if (target.state !== "ready") throw new Error(target.state === "newer" ? "This copy is already newer than this update." : target.state === "current" ? "This copy already has this update." : target.reason)
  const list = target.changes.filter((c) => c.status !== "current")
  const cache = new Map()
  await allowAll(list, cache)

  onProgress({ step: "backup" })
  const record = { id: randomUUID(), updateId: update.id, title: update.title, copy: { id: target.id, name: target.name }, at: new Date().toISOString(), undone: null, file: "" }
  const dir = join(dataDir(), "backups", bare(ws.workspaceId))
  mkdirSync(dir, { recursive: true })
  record.file = join(dir, `${record.at.replace(/[:.]/g, "-")}-${update.id}.json`)
  const formulas = list.map((c) => c.kind === "view" ? { kind: "view", viewId: c.viewId, dataSourceId: c.dataSourceId, database: c.database, property: c.property, before: c.before, after: c.after } : ({ dataSourceId: c.dataSourceId, database: c.database, property: c.property, before: c.current, after: c.next }))
  writeFileSync(record.file, JSON.stringify({ ...record, formulas }, null, 2))
  if (JSON.parse(readFileSync(record.file, "utf8")).formulas.length !== list.length) throw new Error("The old formulas couldn't be saved, so nothing was changed.")

  onProgress({ step: "write" })
  try { await writeFormulas(formulas, "after") }
  catch (e) {
    try { await writeFormulas(formulas, "before") }
    catch { throw new Error(`${e.message} Putting the old formulas back also failed. They're saved in ${record.file}`) }
    throw new Error(`${e.message} The old formulas were put back.`)
  }
  const w = workspace(ws.workspaceId)
  w.templateUpdates = [record, ...(w.templateUpdates ?? [])]
  save()
  onProgress({ step: "done" })
  return { record, changed: formulas.map((c) => `${c.database} → ${c.property}`) }
}

export async function undoUpdate({ ws, recordId }) {
  const record = (workspace(ws.workspaceId).templateUpdates ?? []).find((r) => r.id === recordId)
  if (!record || record.undone) throw new Error("There's nothing to undo.")
  const { formulas } = JSON.parse(readFileSync(record.file, "utf8"))
  const cache = new Map()
  await allowAll(formulas, cache)
  for (const c of formulas) {
    if (c.kind === "view") {
      const { properties } = await api(`v1/data_sources/${c.dataSourceId}`), now = rulesOf(await api(`v1/views/${c.viewId}`), properties)
      if (!sameRules(now, rulesOf(c.after, properties)) && !sameRules(now, rulesOf(c.before, properties))) throw new Error(`The filter of "${c.property}" was changed after this update, so undo stopped to keep that change.`)
      continue
    }
    const now = formulaOf(await api(`v1/data_sources/${c.dataSourceId}`), c.property)
    if (!same(now, c.after) && !same(now, c.before)) throw new Error(`${c.property} was changed after this update, so undo stopped to keep that change.`)
  }
  await writeFormulas(formulas, "before")
  record.undone = new Date().toISOString()
  save()
  return record
}
