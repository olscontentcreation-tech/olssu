// Brings a customer's copy to a whole version of the template, whatever version it's on now.
// It doesn't replay old updates. It compares the copy with a snapshot of the newest version and works out
// what's missing and what depends on what, so the order is always right and nothing is done twice.
import { createHash } from "node:crypto"
import { api as realApi, pool } from "./notion.mjs"

const plain = (rt) => (Array.isArray(rt) ? rt.map((t) => t.plain_text ?? "").join("") : "")
export const fp = (s) => createHash("sha256").update(String(s ?? "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, "")).digest("hex").slice(0, 16)
/** What a new column holds until its formula goes in. It counts as missing, also after a restart. */
const EMPTY = '""'
const PLAIN = new Set(["number", "rich_text", "date", "checkbox", "select", "multi_select", "status", "people", "files", "url", "email", "phone_number", "created_time", "last_edited_time", "created_by", "last_edited_by", "unique_id"])
const SUFFIX = /\s*-\s*(SB7\w*|FB7\w*|COPY\s+\w+|DRK(\s*-\s*\w+)?)\s*$/i
export const baseTitle = (t) => t.replace(SUFFIX, "").trim()
const key = (t) => baseTitle(t).toLowerCase().replace("episods", "episodes")

// ---------------- reading ----------------

/** Every database of a copy, found by following relations from a few known ones. */
export async function collect(startIds, { api = realApi } = {}) {
  const got = {}, failed = new Set()
  let wave = [...startIds]
  while (wave.length) {
    const next = new Set()
    await pool(wave, 8, async (id) => {
      try {
        const d = await api(`v1/data_sources/${id}`)
        got[id] = { id, title: plain(d.title), parent: d.parent, properties: d.properties }
        for (const p of Object.values(d.properties)) if (p.type === "relation" && p.relation.data_source_id) next.add(p.relation.data_source_id)
      } catch { failed.add(id) }
    })
    wave = [...next].filter((id) => !got[id] && !failed.has(id))
  }
  return got
}

/** Notion sometimes writes a column as {{notion:block_property:id:database:workspace}}. Those point at the master, so they become names. */
function readable(formula, graph) {
  return formula.replace(/(\.?)\{\{notion:block_property:([^:}]+):([^:}]+):[^}]+\}\}/g, (all, dot, pid, ds) => {
    const hit = Object.entries(graph[ds]?.properties ?? {}).find(([, p]) => p.id === pid || decodeURIComponent(p.id) === decodeURIComponent(pid))
    if (!hit) throw new Error(`A formula points at a column that isn't in the master: ${all}`)
    return `${dot}prop("${hit[0]}")`
  })
}

/** A snapshot of the master: only its structure, never any rows. `older` is an earlier version, to know what's new. */
export function snapshot(graph, meta, older = null) {
  const ids = Object.keys(graph), keys = {}, count = {}
  for (const id of ids) { const k = key(graph[id].title); count[k] = (count[k] ?? 0) + 1; keys[id] = count[k] > 1 ? `${k} #${count[k]}` : k }
  const databases = ids.map((id) => {
    const d = graph[id]
    return {
      key: keys[id], title: baseTitle(d.title), page: d.pages?.at(-1)?.name ?? "",
      columns: Object.entries(d.properties).map(([name, p]) => {
        const c = { id: p.id, name, type: p.type, ...(p.description ? { about: p.description } : {}) }
        if (p.type === "formula") c.formula = readable(p.formula.expression, graph)
        else if (p.type === "relation") { c.to = keys[p.relation.data_source_id] ?? null; if (p.relation.type === "dual_property") c.back = p.relation.dual_property.synced_property_name }
        else if (p.type === "rollup") c.rollup = { relation: p.rollup.relation_property_name, column: p.rollup.rollup_property_name, function: p.rollup.function }
        else if (p.type === "number") c.format = p.number.format
        else if (["select", "multi_select", "status"].includes(p.type)) c.options = p[p.type].options.map((o) => {
          // A status option belongs to To-do, In progress or Complete. Formulas and boards depend on it.
          const group = p.type === "status" && p.status.groups?.find((g) => g.option_ids.includes(o.id))?.name
          return { name: o.name, color: o.color, ...(group ? { group } : {}) }
        })
        else if (p.type === "unique_id") c.prefix = p.unique_id.prefix ?? null
        return c
      }),
    }
  })
  const snap = { ...meta, databases }
  if (older) { const m = match(snap, older); for (const d of databases) if (!m.has(d.key)) d.isNew = true }
  return snap
}

/** Which database of the copy is which, by hidden column ids, column names and title together. */
export function match(snap, copy) {
  const scored = []
  for (const [id, d] of Object.entries(copy)) {
    const ids = new Set(Object.values(d.properties).map((p) => p.id).filter((x) => x !== "title")), names = new Set(Object.keys(d.properties))
    for (const s of snap.databases) {
      let a = 0, b = 0
      for (const c of s.columns) { if (ids.has(c.id)) a++; if (names.has(c.name)) b++ }
      const size = Math.max(1, Math.min(names.size, s.columns.length))
      const score = (a + b) / (2 * size) + (key(d.title) === s.key.replace(/ #\d+$/, "") ? 0.5 : 0)
      if (score >= 0.6) scored.push([score, s.key, id])
    }
  }
  const out = new Map(), used = new Set()
  for (const [, k, id] of scored.sort((x, y) => y[0] - x[0])) if (!out.has(k) && !used.has(id)) { out.set(k, id); used.add(id) }
  return out
}

// ---------------- planning ----------------

const ownRefs = (f) => [...f.matchAll(/(?<![.\w])prop\("([^"]+)"\)/g)].map((m) => m[1])
const farRefs = (f) => [...f.matchAll(/\.prop\("([^"]+)"\)/g)].map((m) => m[1])

/** The ordered list of steps that turns this copy into the snapshot. Reads nothing and writes nothing. */
export function plan(snap, copy) {
  const where = match(snap, copy)
  const differs = (now, next) => { if (fp(now) === fp(next)) return false; try { return fp(readable(now, copy)) !== fp(next) } catch { return true } }
  const steps = [], later = [], notes = []
  const skipped = new Set(snap.databases.filter((d) => !where.has(d.key) && !d.isNew).map((d) => d.key))
  for (const k of skipped) notes.push(`Your copy has no "${snap.databases.find((d) => d.key === k).title}" database, so anything for it is skipped.`)
  const live = snap.databases.filter((d) => !skipped.has(d.key))
  const add = { databases: [], renames: [], retypes: [], columns: [], options: [], relations: [], computed: [] }
  const missing = new Set() // "db\ncolumn" that this plan writes as a formula or rollup

  for (const d of live) {
    const ds = where.has(d.key) ? copy[where.get(d.key)] : null
    const props = ds?.properties ?? {}
    const byId = Object.fromEntries(Object.entries(props).map(([n, p]) => [p.id, n]))
    if (!ds) add.databases.push({ do: "database", db: d.key, title: d.title, page: d.page, titleColumn: d.columns.find((c) => c.type === "title")?.name ?? "Name" })
    const target = new Set(d.columns.map((c) => c.name))
    for (const c of d.columns) {
      let now = props[c.name]
      if (!now && byId[c.id] && !target.has(byId[c.id]) && c.type !== "title") { add.renames.push({ do: "rename", db: d.key, from: byId[c.id], column: c.name }); now = props[byId[c.id]] }
      if (c.type === "title") { if (ds) { const t = Object.keys(props).find((n) => props[n].type === "title"); if (t !== c.name) add.renames.push({ do: "rename", db: d.key, from: t, column: c.name }) } continue }
      if (now && now.type !== c.type) {
        if (PLAIN.has(now.type) && PLAIN.has(c.type)) add.retypes.push({ do: "retype", db: d.key, column: c.name, from: now.type, to: c })
        else notes.push(`${d.title} → ${c.name} is a ${now.type} here and a ${c.type} in the new version. It's left as it is.`)
        continue
      }
      if (c.type === "button") { if (!now) later.push({ do: "button", db: d.key, column: c.name }); continue }
      if (c.type === "formula") { if (!now || differs(now.formula.expression, c.formula)) { add.computed.push({ do: "formula", db: d.key, column: c.name, formula: c.formula, isNew: !now || now.formula.expression === EMPTY, about: c.about }); missing.add(d.key + "\n" + c.name) } continue }
      if (c.type === "rollup") { if (!now) { add.computed.push({ do: "rollup", db: d.key, column: c.name, rollup: c.rollup, isNew: true, about: c.about }); missing.add(d.key + "\n" + c.name) } continue }
      if (c.type === "relation") {
        if (now || !c.to || skipped.has(c.to)) continue
        // A two-way link is one step: creating one side makes the other.
        if (c.back && add.relations.some((r) => r.db === c.to && r.column === c.back && r.to === d.key)) continue
        add.relations.push({ do: "relation", db: d.key, column: c.name, to: c.to, back: c.back ?? null })
        continue
      }
      if (!PLAIN.has(c.type)) { if (!now) later.push({ do: c.type, db: d.key, column: c.name }); continue }
      if (!now) add.columns.push({ do: "column", db: d.key, column: c.name, spec: c })
      else if (c.options) { const have = new Set(now[c.type].options.map((o) => o.name)); const more = c.options.filter((o) => !have.has(o.name)); if (more.length) add.options.push({ do: "options", db: d.key, column: c.name, type: c.type, more }) }
    }
  }

  // Formulas and rollups in dependency order. A reference through a relation can point to several databases, so it
  // waits for every planned column of that name; loops made by that caution are cut, and Notion checks each one anyway.
  const byName = {}
  for (const s of add.computed) (byName[s.column] ??= []).push(s)
  const ordered = []
  const relTo = (db, name) => snap.databases.find((d) => d.key === db)?.columns.find((c) => c.name === name)?.to
  const needs = new Map(add.computed.map((s) => {
    const list = s.do === "rollup" ? (byName[s.rollup.column] ?? []).filter((x) => x.db === relTo(s.db, s.rollup.relation)) : [...ownRefs(s.formula).flatMap((n) => (byName[n] ?? []).filter((x) => x.db === s.db)), ...farRefs(s.formula).flatMap((n) => byName[n] ?? [])]
    // A formula that only changes already exists, so it isn't a reason to wait for a new one.
    return [s, new Set(list.filter((n) => n !== s && n.isNew))]
  }))
  const own = new Map(add.computed.map((s) => [s, new Set([...needs.get(s)].filter((n) => n.db === s.db))]))
  let rest = [...add.computed.filter((x) => x.isNew), ...add.computed.filter((x) => !x.isNew)], last = null
  while (rest.length) {
    const open = (m) => rest.filter((s) => ![...m.get(s)].some((n) => rest.includes(n)))
    // Same database as the last one when possible, so the Notion window rarely has to change page.
    const ready = open(needs).length ? open(needs) : open(own).length ? open(own) : rest
    const next = ready.find((s) => s.db === last) ?? ready[0]
    ordered.push(next); last = next.db; rest = rest.filter((s) => s !== next)
  }

  steps.push(...add.renames, ...add.databases, ...add.columns, ...add.retypes, ...add.options, ...add.relations, ...ordered)
  return { version: snap.version, where: Object.fromEntries(where), steps, later, notes, counts: { databases: add.databases.length, columns: add.columns.length + add.relations.length + add.computed.filter((x) => x.isNew).length, formulas: add.computed.filter((x) => !x.isNew).length, renames: add.renames.length, retypes: add.retypes.length, buttons: later.filter((x) => x.do === "button").length } }
}

// ---------------- writing ----------------

const specOf = (c) => {
  const body = c.type === "number" ? { number: { format: c.format ?? "number" } } : c.options ? { [c.type]: { options: c.options } } : c.type === "unique_id" ? { unique_id: { prefix: null } } : { [c.type]: {} }
  return c.about ? { ...body, description: c.about } : body
}
async function rowsOf(api, ds) {
  const out = []; let cursor
  do { const r = await api(`v1/data_sources/${ds}/query`, "POST", { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }); out.push(...r.results); cursor = r.has_more ? r.next_cursor : null } while (cursor)
  return out
}

/**
 * Carries out a plan. `allow(dataSourceId)` must confirm a database before its first write. `journal(entry)` is called
 * before each write with what's needed to undo it, so a crash halfway can still be undone. Running again continues.
 */
export async function carryOut(p, copy, { api = realApi, allow, journal, pageFor, suffix = "", onStep = () => {}, paste = null }) {
  const where = { ...p.where }, ours = new Set(), checked = new Set(), failed = []
  const target = async (db) => {
    const id = where[db]
    if (!id) throw new Error(`The ${db} database isn't there yet.`)
    if (!ours.has(id) && !checked.has(id)) { await allow(id); checked.add(id) }
    return id
  }
  const patch = (id, properties) => api(`v1/data_sources/${id}`, "PATCH", { properties })

  const run = async (s) => {
    if (s.do === "database") {
      const parent = await pageFor(s.page)
      const d = await api("v1/databases", "POST", { parent: { type: "page_id", page_id: parent }, title: [{ type: "text", text: { content: s.title + suffix } }], initial_data_source: { properties: { [s.titleColumn]: { title: {} } } } })
      where[s.db] = d.data_sources[0].id
      ours.add(where[s.db])
      await journal({ undo: "trash", database: d.id, title: s.title })
      return
    }
    const id = await target(s.db)
    if (s.do === "columns") { await journal(...s.items.map((c) => ({ undo: "drop", ds: id, column: c.column }))); await patch(id, Object.fromEntries(s.items.map((c) => [c.column, specOf(c.spec)]))) }
    else if (s.do === "rename") { await journal({ undo: "rename", ds: id, column: s.column, to: s.from }); await patch(id, { [s.from]: { name: s.column } }) }
    else if (s.do === "column") { await journal({ undo: "drop", ds: id, column: s.column }); await patch(id, { [s.column]: specOf(s.spec) }) }
    else if (s.do === "options") {
      const now = (await api(`v1/data_sources/${id}`)).properties[s.column][s.type].options
      await journal({ undo: "none", ds: id, column: s.column, added: s.more.map((o) => o.name) })
      await patch(id, { [s.column]: { [s.type]: { options: [...now.map((o) => ({ id: o.id, name: o.name, color: o.color })), ...s.more] } } })
    }
    else if (s.do === "retype") {
      const rows = await rowsOf(api, id)
      const full = await pool(rows, 6, (r) => api(`v1/pages/${r.id}`))
      const values = full.map((r) => ({ page: r.id, value: Object.values(r.properties).length ? r.properties[s.column]?.[s.from] ?? (s.from === "created_time" ? r.created_time : null) : null })).filter((v) => v.value !== null)
      await journal({ undo: "retype", ds: id, column: s.column, to: s.from, values })
      await patch(id, { [s.column]: specOf(s.to) })
      // Turning "Created time" into a date empties it, so every date is written back.
      if (s.from === "created_time" && s.to.type === "date") await pool(values, 3, (v) => api(`v1/pages/${v.page}`, "PATCH", { properties: { [s.column]: { date: { start: v.value.slice(0, 10) } } } }))
    }
    else if (s.do === "relation") {
      const to = await target(s.to)
      await journal({ undo: "drop", ds: id, column: s.column })
      await patch(id, { [s.column]: { relation: s.back ? { data_source_id: to, type: "dual_property", dual_property: { synced_property_name: s.back } } : { data_source_id: to, type: "single_property", single_property: {} } } })
    }
    else if (s.do === "rollup") { await journal({ undo: "drop", ds: id, column: s.column }); await patch(id, { [s.column]: { rollup: { relation_property_name: s.rollup.relation, rollup_property_name: s.rollup.column, function: s.rollup.function } } }) }
    else if (s.do === "formula") {
      const before = s.isNew ? null : (await api(`v1/data_sources/${id}`)).properties[s.column]?.formula?.expression ?? null
      await journal(before === null ? { undo: "drop", ds: id, column: s.column } : { undo: "formula", ds: id, column: s.column, to: before })
      await writeFormula({ api, paste, ds: id, column: s.column, formula: s.formula, exists: !s.isNew })
    }
  }

  // A step Notion refuses because something isn't there yet is tried again after the others.
  // Simple columns of one database go in a single write; if Notion refuses the group, they go one by one.
  let todo = [], done = 0
  for (const s of p.steps) { const g = todo.at(-1); if (s.do !== "column") todo.push(s); else if (g?.do === "columns" && g.db === s.db && g.items.length < 40) g.items.push(s); else todo.push({ do: "columns", db: s.db, items: [s] }) }
  for (let round = 0; round < 4 && todo.length; round++) {
    const again = []
    for (const s of todo) {
      try { await run(s); done += s.items?.length ?? 1; onStep({ step: s, done, total: p.steps.length }) }
      catch (e) { if (e.stop) throw e; onStep({ step: s, done, total: p.steps.length, error: e.message }); if (s.items) again.push(...s.items.map((x) => ({ ...x, error: e.message }))); else again.push({ ...s, error: e.message }) }
    }
    if (again.length === todo.reduce((n, s) => n + (s.items?.length ?? 1), 0)) { failed.push(...again); break }
    todo = again
    if (round === 3) failed.push(...again)
  }
  return { where, done, failed }
}

// Notion's API only checks formulas against part of a big template and refuses good ones ("X is not a valid property").
const tooNarrow = (e) => /not a valid property|Cannot find property/.test(e.message)

/** Writes a formula through the API, or through the Notion window when the API refuses it. Always read back. */
async function writeFormula({ api, paste, ds, column, formula, exists }) {
  const set = (f) => api(`v1/data_sources/${ds}`, "PATCH", { properties: { [column]: { formula: { expression: f } } } })
  const now = async () => (await api(`v1/data_sources/${ds}`)).properties[column]?.formula?.expression
  try { await set(formula) }
  catch (e) {
    if (!paste || !tooNarrow(e)) throw e
    // The window edits a column that's already there, so a new one starts empty.
    if (!exists && (await now()) === undefined) await set(EMPTY)
    // No use opening Notion while this formula still waits for another one of the same database.
    const here = (await api(`v1/data_sources/${ds}`)).properties
    const waits = ownRefs(formula).find((n) => n !== column && (!here[n] || here[n].formula?.expression === EMPTY))
    if (waits) throw new Error(`It needs "${waits.trim()}" first.`)
    await paste({ ds, column, formula })
  }
  // Read it back. Notion may answer with internal codes for some columns, so those are turned into names first.
  const names = {}
  const plainly = async (f) => {
    for (const [, id] of f.matchAll(/\{\{notion:block_property:[^:}]+:([^:}]+):/g)) names[id] ??= await api(`v1/data_sources/${id}`)
    return readable(f, names)
  }
  for (let i = 0; i < 6; i++) {
    const got = await now()
    if (got !== undefined) {
      if (fp(got) === fp(formula)) return
      try { if (fp(await plainly(got)) === fp(await plainly(formula))) return } catch { /* an old formula can point at a database that's gone */ }
    }
    await new Promise((r) => setTimeout(r, i ? 900 : 250))
  }
  throw new Error("Notion didn't keep the formula exactly as sent.")
}

/** Puts a copy back, newest change first. */
export async function putBack(entries, { api = realApi, allow, onStep = () => {}, paste = null }) {
  const ok = new Set(), failed = []
  const list = [...entries].reverse()
  let todo = list, done = 0
  for (let round = 0; round < 4 && todo.length; round++) {
    const again = []
    for (const e of todo) {
      try {
        if (e.undo === "trash") { await allow(e.database, "database"); await api(`v1/databases/${e.database}`, "PATCH", { in_trash: true }) }
        else if (e.undo !== "none") {
          if (!ok.has(e.ds)) { await allow(e.ds); ok.add(e.ds) }
          const now = (await api(`v1/data_sources/${e.ds}`)).properties
          if (e.undo === "drop") { if (now[e.column]) await api(`v1/data_sources/${e.ds}`, "PATCH", { properties: { [e.column]: null } }) }
          else if (e.undo === "rename") { if (now[e.column]) await api(`v1/data_sources/${e.ds}`, "PATCH", { properties: { [e.column]: { name: e.to } } }) }
          else if (e.undo === "formula") { if (now[e.column]) await writeFormula({ api, paste: round ? paste : null, ds: e.ds, column: e.column, formula: e.to, exists: true }) }
          else if (e.undo === "retype") {
            await api(`v1/data_sources/${e.ds}`, "PATCH", { properties: { [e.column]: { [e.to]: {} } } })
            if (e.to === "number") await pool(e.values, 3, (v) => api(`v1/pages/${v.page}`, "PATCH", { properties: { [e.column]: { number: v.value } } }))
          }
        }
        onStep({ done: ++done, total: list.length })
      } catch (x) { if (x.stop) throw x; again.push({ ...e, error: x.message }) }
    }
    if (again.length === todo.length) { failed.push(...again); break }
    todo = again
    if (round === 3) failed.push(...again)
  }
  return { done, failed }
}
