// Copies the views of a database (tables, galleries, boards, calendars, charts…) with their filters, sorts, shown columns
// and settings. Views refer to columns by hidden id, so every id is translated from the master's to the copy's, by name.
import { api as realApi } from "./notion.mjs"

const READ_ONLY = new Set(["object", "id", "parent", "data_source_id", "created_time", "created_by", "last_edited_time", "last_edited_by", "url", "request_id", "property_name"])

export async function readViews(databaseId, { api = realApi } = {}) {
  const ids = []; let cursor
  do { const r = await api(`v1/views?database_id=${databaseId}${cursor ? `&start_cursor=${cursor}` : ""}`); ids.push(...r.results.map((x) => x.id)); cursor = r.has_more ? r.next_cursor : null } while (cursor)
  const out = []
  for (const id of ids) out.push(await api(`v1/views/${id}`))
  return out
}

/** A view without ids of its own, with every column written as its name. `columns` is the data source's properties. */
export function portable(view, columns) {
  const name = new Map(Object.entries(columns).flatMap(([n, p]) => [[p.id, n], [decodeURIComponent(p.id), n]]))
  const walk = (v, k) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, k))
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([q, x]) => !READ_ONLY.has(q) && x !== null).map(([q, x]) => [q, walk(x, q)]))
    if (typeof v === "string" && /(^|_)property(_id)?$/.test(k ?? "")) return { column: name.get(v) ?? name.get(decodeURIComponent(v)) ?? null, was: v }
    return v
  }
  return walk(view)
}

/** The same view for another copy. Columns the copy doesn't have are left out and reported. */
export function localise(view, columns) {
  const missing = new Set()
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk).filter((x) => x !== undefined)
    if (v && typeof v === "object") {
      if ("column" in v && "was" in v) { const p = columns[v.column]; if (!p) { missing.add(v.column ?? v.was); return undefined } return p.id === "title" ? "title" : decodeURIComponent(p.id) }
      const o = {}
      for (const [k, x] of Object.entries(v)) { const y = walk(x); if (y === undefined) return undefined; o[k] = y }
      return o
    }
    return v
  }
  return { view: walk(view), missing: [...missing] }
}

export async function createView({ databaseId, dataSourceId, view }, { api = realApi } = {}) {
  return api("v1/views", "POST", { database_id: databaseId, data_source_id: dataSourceId, ...view })
}

// ---------------- fixing the filter or sort of a view that's already there ----------------
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).filter((k) => k !== "was").sort().map((k) => [k, sorted(v[k])])) : v)
/** Filter and sorts written with column names, so two copies can be compared. */
export const rulesOf = (view, columns) => { const p = portable({ filter: view.filter ?? null, sorts: view.sorts ?? null }, columns); return { filter: p.filter ?? null, sorts: p.sorts?.length ? p.sorts : null } }
export const sameRules = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))

const OPS = { equals: "is", does_not_equal: "is not", contains: "contains", does_not_contain: "doesn't contain", starts_with: "starts with", ends_with: "ends with", greater_than: "is more than", less_than: "is less than", greater_than_or_equal_to: "is at least", less_than_or_equal_to: "is at most", before: "is before", after: "is after", on_or_before: "is on or before", on_or_after: "is on or after", is_empty: "is empty", is_not_empty: "is not empty", past_week: "is in the past week", past_month: "is in the past month", past_year: "is in the past year", this_week: "is this week", next_week: "is in the next week", next_month: "is in the next month", next_year: "is in the next year" }
const rule = (x) => {
  let [kind, v] = Object.entries(x).find(([k]) => k !== "property") ?? ["", {}]
  while (v && typeof v === "object" && Object.keys(v).length === 1 && v[Object.keys(v)[0]] && typeof v[Object.keys(v)[0]] === "object" && !(Object.keys(v)[0] in OPS)) v = v[Object.keys(v)[0]]
  const name = x.property?.column ?? x.property ?? "?", [op, to] = Object.entries(v ?? {})[0] ?? ["", ""]
  if (typeof to === "boolean" && op === "equals") return `${name} is ${to ? "checked" : "unchecked"}`
  return `${name} ${OPS[op] ?? op.replace(/_/g, " ")}${to === true || (to && typeof to === "object" && !Object.keys(to).length) ? "" : ` ${typeof to === "object" ? JSON.stringify(to) : to}`}`
}
/** The rules in plain words, one per line. */
export function rulesText({ filter, sorts }) {
  const out = [], walk = (f, pad) => { const k = f.and ? "and" : f.or ? "or" : null; if (!k) return out.push(pad + rule(f)); if (pad || f[k].length > 1) out.push(`${pad}${k === "and" ? "All of these:" : "Any of these:"}`); f[k].forEach((x) => walk(x, f[k].length > 1 || pad ? pad + "  " : pad)) }
  if (filter) walk(filter, ""); else out.push("No filter")
  for (const s of sorts ?? []) out.push(`Sorted by ${s.property?.column ?? s.property ?? s.timestamp}, ${s.direction}`)
  return out.join("\n")
}

/** Every view called `name`: in the database itself, or with `everywhere` also the linked ones on other pages. */
export async function viewsNamed({ databaseId, dataSourceId, name, everywhere }, { api = realApi } = {}) {
  const ids = []; let cursor
  do { const r = await api(`v1/views?${everywhere ? `data_source_id=${dataSourceId}` : `database_id=${databaseId}`}&page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`); ids.push(...r.results.map((x) => x.id)); cursor = r.has_more ? r.next_cursor : null } while (cursor)
  const out = []; for (let i = 0; i < ids.length; i += 6) out.push(...(await Promise.all(ids.slice(i, i + 6).map((id) => api(`v1/views/${id}`).catch(() => null)))))
  return out.filter((v) => v?.name?.trim() === name.trim() && v.data_source_id === dataSourceId)
}
