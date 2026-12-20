// Finds the user's template databases for each item, the same way kit/setup.mjs does:
// columns by name + type, grouped by the template copy (top page) they live under.
import { api, pool } from "./notion.mjs"

const plain = (rt) => (Array.isArray(rt) ? rt.map((t) => t.plain_text ?? t.text?.content ?? "").join("") : typeof rt === "string" ? rt : "")
const norm = (s) => String(s).trim().toLowerCase()
const words = (t) => norm(t).split(/[^a-z0-9]+/).filter((w) => w.length > 2)

const shape = (x) => ({
  id: x.id,
  title: plain(x.title) || plain(x.name) || "Untitled",
  parent: x.parent ?? null,
  props: Object.entries(x.properties ?? {}).map(([name, p]) => ({ name, id: p.id, type: p.type, target: p.relation?.data_source_id ?? p.relation?.database_id ?? null })),
})

/**
 * The data sources that could fit the items, found fast: one title search per database an item
 * needs ("Workout", "Expenses"…). Only needs that find nothing fall back to reading everything.
 */
export async function scanForItems(items, onProgress = () => {}) {
  const names = [...new Set(items.flatMap((it) => Object.values(it.definition?.dataSources ?? {}).map((d) => d.name)))]
  const byId = new Map()
  let done = 0
  await pool(names, 3, async (name) => {
    let cursor
    for (let page = 0; page < 10; page++) {
      const r = await api("v1/search", "POST", { query: name, filter: { property: "object", value: "data_source" }, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }).catch(() => null)
      for (const x of r?.results ?? []) if (x.object === "data_source" || x.object === "database") byId.set(x.id, x)
      if (!r?.has_more) break
      cursor = r.next_cursor
    }
    onProgress({ stage: "search", done: ++done, total: names.length })
  })
  let n = 0
  const list = await pool([...byId.values()], 4, async (x) => {
    const v = x.properties ? x : await api(`v1/data_sources/${x.id}`).catch(() => null)
    onProgress({ stage: "columns", done: ++n, total: byId.size })
    return v
  })
  const found = list.filter(Boolean).map(shape)
  // Follow relations one step from databases that fit: that's how "Categories" is found from "Expenses".
  const have = new Set(found.map((d) => d.id.replace(/-/g, "")))
  const targets = new Set()
  for (const it of items) for (const [k, decl] of strongNeeds(it)) for (const d of found) {
    if (fit(d, decl, optionalOf(it, k)).missing.length) continue
    for (const pr of d.props) if (pr.type === "relation" && pr.target && !have.has(pr.target.replace(/-/g, ""))) targets.add(pr.target)
  }
  let t = 0
  const extra = await pool([...targets], 4, async (id) => { const v = await api(`v1/data_sources/${id}`).catch(() => null); onProgress({ stage: "related", done: ++t, total: targets.size }); return v })
  for (const x of extra) if (x?.id && !have.has(x.id.replace(/-/g, ""))) { found.push(shape(x)); have.add(x.id.replace(/-/g, "")) }
  const unmet = items.some((it) => Object.entries(it.definition?.dataSources ?? {}).some(([k, decl]) => !found.some((d) => !fit(d, decl, new Set(it.optional?.[k] ?? [])).missing.length)))
  return { databases: found, complete: !unmet }
}

/** Every data source the signed-in user can see, with its columns. Slow on big workspaces. */
export async function scanWorkspace(onProgress = () => {}) {
  const found = []
  let cursor, size = 100
  for (let page = 0; page < 120; page++) {
    let r
    try { r = await api("v1/search", "POST", { filter: { property: "object", value: "data_source" }, page_size: size, ...(cursor ? { start_cursor: cursor } : {}) }) }
    catch (e) { if (size > 25) { size = Math.floor(size / 2); page--; continue } throw e }
    for (const x of r?.results ?? []) if (x.object === "data_source" || x.object === "database") found.push(x)
    onProgress({ stage: "search", count: found.length })
    if (!r?.has_more) break
    cursor = r.next_cursor
  }
  let done = 0
  const full = await pool(found, 4, async (x) => {
    const v = x.properties ? x : await api(`v1/data_sources/${x.id}`).catch(() => null)
    onProgress({ stage: "columns", done: ++done, total: found.length })
    return v
  })
  return full.filter(Boolean).map(shape)
}

/** How well a data source fits one database an item needs. */
export function fit(ds, decl, optional = new Set()) {
  const ids = {}, missing = [], skipped = []
  const cols = Object.entries(decl.properties ?? {})
  for (const [key, p] of cols) {
    const col = ds.props.find((x) => x.name === p.name && x.type === p.type)
      ?? ds.props.find((x) => norm(x.name) === norm(p.name) && x.type === p.type)
      ?? (p.type === "title" ? ds.props.find((x) => x.type === "title") : undefined)
    if (col) ids[key] = col.id
    else if (optional.has(key)) skipped.push(p.name)
    else missing.push({ name: p.name, type: p.type })
  }
  return { ids, missing, skipped, score: cols.length - missing.length - skipped.length, total: cols.length }
}

// ---------- which template copy a database lives in ----------
function makeTree() {
  const parentCache = new Map(), rootCache = new Map()
  async function parentOf(ref) {
    const key = JSON.stringify(ref)
    if (!parentCache.has(key)) parentCache.set(key, (async () => {
      try {
        if (ref.type === "database_id") return { next: (await api(`v1/databases/${ref.database_id}`))?.parent ?? null, name: null }
        if (ref.type === "data_source_id") return { next: (await api(`v1/data_sources/${ref.data_source_id}`))?.parent ?? null, name: null }
        if (ref.type === "block_id") return { next: (await api(`v1/blocks/${ref.block_id}`))?.parent ?? null, name: null }
        if (ref.type === "page_id") {
          const p = await api(`v1/pages/${ref.page_id}`)
          const t = Object.values(p?.properties ?? {}).find((x) => x.type === "title")
          return { next: p?.parent ?? null, name: plain(t?.title) || "Untitled", id: ref.page_id }
        }
      } catch { /* no access to that level */ }
      return { next: null, name: null }
    })())
    return parentCache.get(key)
  }
  return async function rootOf(ds) {
    if (rootCache.has(ds.id)) return rootCache.get(ds.id)
    const pages = []
    let ref = ds.parent
    for (let i = 0; i < 30 && ref && ref.type !== "workspace"; i++) {
      const s = await parentOf(ref)
      if (s.name) pages.unshift({ id: s.id, name: s.name })
      ref = s.next
    }
    rootCache.set(ds.id, pages)
    return pages
  }
}

const needsOf = (item) => Object.entries(item.definition?.dataSources ?? {})
const optionalOf = (item, key) => new Set(item.optional?.[key] ?? [])
/** A database declared with only a title (or one more column) fits almost anything, so it never
 * decides which copy you have. It's linked afterwards, through a relation from a linked database. */
const strong = (decl) => Object.values(decl.properties ?? {}).filter((p) => p.type !== "title").length >= 2
const strongNeeds = (item) => needsOf(item).filter(([, d]) => strong(d))

/**
 * Groups matching databases into template copies (e.g. "MY SB7", "SB7 Purple") and says which
 * items each copy can run. A page holding several variants is split into those variants.
 */
export async function findCopies(all, items, onProgress = () => {}) {
  const rootOf = makeTree()
  const fits = new Map()
  for (const item of items) for (const [k, decl] of strongNeeds(item)) for (const d of all) if (!fit(d, decl, optionalOf(item, k)).missing.length) fits.set(d.id, d)
  let done = 0
  const chains = new Map(await pool([...fits.values()], 4, async (d) => { const c = await rootOf(d); onProgress({ stage: "copies", done: ++done, total: fits.size }); return [d.id, c] }))
  const named = (decl, d) => words(decl.name).every((w) => words(d.title).includes(w))
  const hits = []
  for (const item of items) for (const [k, decl] of strongNeeds(item)) for (const d of fits.values()) if (!fit(d, decl, optionalOf(item, k)).missing.length) hits.push({ d, tag: `${item.key}.${k}`, named: named(decl, d), chain: chains.get(d.id) ?? [] })
  const copies = new Map()
  ;(function split(list, depth) {
    const groups = new Map()
    for (const h of list) {
      const p = h.chain[depth] ?? { id: `ds:${h.d.id}`, name: h.d.title }
      if (!groups.has(p.id)) groups.set(p.id, { page: p, items: [] })
      groups.get(p.id).items.push(h)
    }
    for (const g of groups.values()) {
      const perTag = new Map()
      for (const tag of new Set(g.items.map((h) => h.tag))) {
        const same = g.items.filter((h) => h.tag === tag)
        const best = same.some((h) => h.named) ? same.filter((h) => h.named) : same
        perTag.set(tag, new Set(best.map((h) => h.d.id)))
      }
      const crowded = [...perTag.values()].some((x) => x.size > 1)
      if (crowded && g.items.some((h) => h.chain.length > depth + 1) && depth < 6) { split(g.items, depth + 1); continue }
      const chain = g.items[0].chain.slice(0, depth + 1)
      copies.set(g.page.id, { id: g.page.id, name: g.page.name, path: chain.map((x) => x.name).join(" / ") || g.page.name, keys: new Set(g.items.map((h) => h.tag)), members: new Set(g.items.map((h) => h.d.id)) })
    }
  })(hits, 0)
  const out = [...copies.values()].map((c) => ({
    id: c.id, path: c.path, segs: c.path.split(" / "), members: [...c.members],
    items: items.filter((it) => strongNeeds(it).every(([k]) => c.keys.has(`${it.key}.${k}`))).map((it) => it.key),
  })).filter((c) => c.items.length).sort((a, b) => b.items.length - a.items.length || b.members.length - a.members.length)
  // Readable names: the top page ("MY SB7"), plus the next page down only when two copies share it
  // ("SB7 Ultra / SB7 Violet" vs "SB7 Ultra / SB7 Dark").
  for (const c of out) {
    let n = 1
    while (n < c.segs.length && out.some((o) => o !== c && o.segs.slice(0, n).join("/") === c.segs.slice(0, n).join("/"))) n++
    c.name = c.segs.slice(0, n).join(" / ")
  }
  for (const c of out) delete c.segs
  return { copies: out, chains: Object.fromEntries(chains) }
}

/**
 * The bindings for one item inside one copy, or what's missing. No questions asked: ties go to
 * the database whose title names it, then the one nearest (by relations) to what's been picked.
 */
export function planItem(item, all, copy, chains = {}) {
  const inCopy = (d) => !copy || copy.members.includes(d.id) || (chains[d.id] ?? []).some((p) => p.id === copy.id)
  const byId = new Map(all.map((d) => [d.id.replace(/-/g, ""), d]))
  const edges = new Map(all.map((d) => [d.id, new Set()]))
  for (const d of all) for (const p of d.props) {
    if (p.type !== "relation" || !p.target) continue
    const t = byId.get(p.target.replace(/-/g, ""))
    if (t) { edges.get(d.id).add(t.id); edges.get(t.id)?.add(d.id) }
  }
  const chosen = new Set()
  const distance = (id) => {
    if (!chosen.size) return 99
    const seen = new Set([id]); let frontier = [id]
    for (let dpt = 0; dpt <= 6; dpt++) {
      if (frontier.some((x) => chosen.has(x))) return dpt
      const next = []
      for (const x of frontier) for (const y of edges.get(x) ?? []) if (!seen.has(y)) { seen.add(y); next.push(y) }
      frontier = next
    }
    return 99
  }
  const keys = needsOf(item)
  const result = { key: item.key, ok: true, bindings: [], missing: [], skipped: [] }
  const near = new Set((copy?.members ?? []).flatMap((id) => [...(edges.get(id) ?? [])]))
  const cands = Object.fromEntries(keys.map(([k, decl]) => [k, all.map((d) => ({ d, f: fit(d, decl, optionalOf(item, k)) })).filter((x) => !x.f.missing.length && (inCopy(x.d) || (!strong(decl) && near.has(x.d.id))))]))
  for (const [k, decl] of keys) {
    if (cands[k].length) continue
    result.ok = false
    const near = all.map((d) => ({ d, f: fit(d, decl, optionalOf(item, k)) })).sort((a, b) => (inCopy(b.d) - inCopy(a.d)) || b.f.score - a.f.score)[0]
    result.missing.push({ key: k, database: decl.name, closest: near && near.f.score > 0 ? { title: near.d.title, missing: near.f.missing.map((m) => m.name) } : null })
  }
  if (!result.ok) return result
  // Words shared between what the item calls a database and its title ("Income categories" ↔ "Income Categories - FB").
  const overlap = (name, title) => { const t = new Set(words(title)); return words(name).filter((w) => t.has(w)).length }
  const bestOverlap = (k, decl) => Math.max(0, ...cands[k].map((x) => overlap(decl.name, x.d.title)))
  const order = [...keys].sort((a, b) => Number(strong(b[1])) - Number(strong(a[1])) || bestOverlap(b[0], b[1]) - bestOverlap(a[0], a[1]) || cands[a[0]].length - cands[b[0]].length)
  const picked = {}
  for (const [k, decl] of order) {
    const used = new Set(Object.values(picked).map((x) => x.data_source_id))
    // A database that a linked one points at directly (Expenses → Category) beats one that only shares a name.
    const rank = (x) => [used.has(x.d.id) ? 1 : 0, distance(x.d.id) <= 1 ? 0 : 1, -overlap(decl.name, x.d.title), distance(x.d.id), -x.f.score]
    const cmp = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0 }
    const best = cands[k].map((x) => ({ ...x, r: rank(x) })).sort((a, b) => cmp(a.r, b.r))[0]
    chosen.add(best.d.id)
    picked[k] = { key: k, data_source_id: best.d.id, property_ids_by_key: best.f.ids, title: best.d.title, need: decl.name, alternatives: cands[k].length - 1 }
    if (best.f.skipped.length) result.skipped.push(...best.f.skipped)
  }
  result.bindings = keys.map(([k]) => picked[k])
  return result
}
