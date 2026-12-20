// Page templates of a database. Notion's API can't create one, so the Notion window makes an empty template and this fills
// it: name, icon, cover, preset values, and the page content. Links to other pages are matched by name inside the copy.
import { api as realApi } from "./notion.mjs"
const plain = (rt) => (rt ?? []).map((t) => t.plain_text).join("")
const COMPUTED = new Set(["formula", "rollup", "button", "created_time", "created_by", "last_edited_time", "last_edited_by", "unique_id", "verification"])

export const listTemplates = async (ds, { api = realApi } = {}) => (await api(`v1/data_sources/${ds}/templates`)).templates ?? []
const titleOf = (p) => plain(Object.values(p.properties).find((x) => x.type === "title")?.title)

/** Reads a template of the master without any ids: linked pages become their names. */
export async function readTemplate(id, { api = realApi } = {}) {
  const p = await api(`v1/pages/${id}`), md = await api(`v1/pages/${id}/markdown`), values = {}
  for (const [n, short] of Object.entries(p.properties)) {
    if (COMPUTED.has(short.type) || short.type === "title") continue
    const v = short[short.type]
    if (v === null || v === false || (Array.isArray(v) && !v.length)) continue
    if (short.type === "relation") values[n] = { type: "relation", names: await Promise.all(v.map(async (r) => titleOf(await api(`v1/pages/${r.id}`)))) }
    else if (short.type === "select" || short.type === "status") values[n] = { type: short.type, value: { name: v.name } }
    else if (short.type === "multi_select") values[n] = { type: short.type, value: v.map((o) => ({ name: o.name })) }
    else if (short.type === "rich_text") values[n] = { type: short.type, value: v.map((t) => ({ type: "text", text: { content: t.plain_text } })) }
    else if (["number", "checkbox", "url", "email", "phone_number", "date"].includes(short.type)) values[n] = { type: short.type, value: v }
  }
  return { name: titleOf(p), icon: p.icon, cover: p.cover?.type === "external" ? p.cover : null, values, markdown: md.markdown, incomplete: md.truncated || md.unknown_block_ids?.length > 0 }
}

/** Fills an existing (empty) template page of the copy. */
export async function fillTemplate(pageId, dataSourceId, t, { api = realApi } = {}) {
  const ds = await api(`v1/data_sources/${dataSourceId}`), titleCol = Object.keys(ds.properties).find((n) => ds.properties[n].type === "title")
  const properties = { [titleCol]: { title: [{ type: "text", text: { content: t.name } }] } }, notes = []
  for (const [n, v] of Object.entries(t.values)) {
    const col = ds.properties[n]
    if (!col || col.type !== v.type) { notes.push(`${n} isn't in this copy`); continue }
    if (v.type !== "relation") { properties[n] = { [v.type]: v.value }; continue }
    const to = col.relation.data_source_id, meta = await api(`v1/data_sources/${to}`), tc = Object.keys(meta.properties).find((x) => meta.properties[x].type === "title"), ids = []
    for (const name of v.names) {
      const r = await api(`v1/data_sources/${to}/query`, "POST", { filter: { property: tc, title: { equals: name } }, page_size: 2 })
      // Pages like "Gather Pulse" exist once per copy. If the customer renamed the only one, it's still the right page.
      const only = r.results.length ? r : await api(`v1/data_sources/${to}/query`, "POST", { page_size: 2 })
      if (only.results.length === 1) ids.push({ id: only.results[0].id }); else notes.push(`${n}: no single page called "${name}"`)
    }
    if (ids.length) properties[n] = { relation: ids }
  }
  const icon = t.icon && ["emoji", "icon", "external"].includes(t.icon.type) ? t.icon : undefined
  await api(`v1/pages/${pageId}`, "PATCH", { properties, ...(icon ? { icon } : {}), ...(t.cover ? { cover: t.cover } : {}) })
  // Content goes in as Notion's own markdown, which keeps colours, callouts and columns.
  if (t.markdown?.trim()) await api(`v1/pages/${pageId}/markdown`, "PATCH", { type: "replace_content", replace_content: { new_str: t.markdown } })
  if (t.incomplete) notes.push("some content couldn't be read and wasn't copied")
  return { notes }
}
