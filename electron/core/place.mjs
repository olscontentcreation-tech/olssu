// Puts new databases where they belong, the way the master has them: same toggle, right after the same neighbour,
// with the same icon and the same views. Nothing that was already in the copy is moved or changed.
import { api as realApi, pool } from "./notion.mjs"
import { createView, localise, portable, readViews } from "./views.mjs"

const DB = /<database [^>]*data-source-url="collection:\/\/([^"]+)"[^>]*>\n[^\n]*\n<\/database>/g
/** The top-level blocks of a page's markdown, with the databases each one holds. */
function blocks(md) {
  const out = []; let depth = 0, start = 0, pos = 0
  for (const line of md.split("\n")) {
    const open = (line.match(/<(toggle|callout|columns|column|database|page|synced-block|synced-block-reference|table)\b[^>]*[^/]>/g) ?? []).length, close = (line.match(/<\/(toggle|callout|columns|column|database|page|synced-block|synced-block-reference|table)>/g) ?? []).length
    depth += open - close; pos += line.length + 1
    if (depth <= 0 && line.trim() === "") { const text = md.slice(start, pos).trim(); if (text) out.push(text); start = pos; depth = 0 }
  }
  const last = md.slice(start).trim(); if (last) out.push(last)
  return out.map((text) => ({ text, dbs: [...text.matchAll(DB)].map((m) => m[1]) }))
}

/** From the master: for each new database its toggle, its neighbour before it, its icon and its views. */
export async function readPlaces(graph, keys, isNew, { api = realApi } = {}) {
  const byDs = Object.fromEntries(Object.keys(graph).map((id, i) => [id, keys[i]])), out = {}, pages = new Map()
  for (const [id, key] of Object.entries(byDs)) if (isNew.has(key)) { const p = graph[id].pages?.at(-1); if (p) pages.set(p.id, p.name) }
  for (const [pid, name] of pages) {
    const list = blocks((await api(`v1/pages/${pid}/markdown`)).markdown); let before = null
    for (const b of list) {
      if (b.dbs.length === 1 && isNew.has(byDs[b.dbs[0]]) && b.text.startsWith("<toggle")) out[byDs[b.dbs[0]]] = { page: name, after: before, wrap: b.text.replace(DB, "{{database}}") }
      if (b.dbs.length) before = byDs[b.dbs.at(-1)] ?? before
    }
  }
  await pool(Object.keys(byDs).filter((id) => isNew.has(byDs[id])), 3, async (id) => {
    const d = await api(`v1/data_sources/${id}`), db = await api(`v1/databases/${d.parent.database_id}`), views = (await readViews(d.parent.database_id)).map((v) => portable(v, d.properties))
    // A filter on one certain page only makes sense in the master.
    out[byDs[id]] = { ...(out[byDs[id]] ?? { page: null }), icon: db.icon?.type === "icon" || db.icon?.type === "emoji" ? db.icon : null, views: views.filter((v) => !/"contains":"[0-9a-f-]{32,36}"/.test(JSON.stringify(v.filter ?? {}))) }
  })
  return out
}

/** In the copy. `made` lists databases this update created: { key, ds }. `allow` confirms each one first. */
export async function putInPlace(places, made, where, { api = realApi, allow, onStep = () => {} }) {
  const notes = [], done = []
  for (const m of made) {
    const p = places[m.key]; if (!p) continue
    onStep(m); await allow(m.ds)
    const d = await api(`v1/data_sources/${m.ds}`), dbId = d.parent.database_id, db = await api(`v1/databases/${dbId}`), title = d.title.map((t) => t.plain_text).join("")
    if (p.icon && !db.icon) await api(`v1/databases/${dbId}`, "PATCH", { icon: p.icon }).catch(() => notes.push(`${title}: the icon wasn't set`))
    const had = await readViews(dbId, { api })
    // Only a database that still has just Notion's empty view gets its views.
    if (p.views?.length && had.length === 1 && !had[0].filter && had[0].type === "table") {
      let ok = 0
      for (const v of p.views) { const { view } = localise(v, d.properties); if (!view?.name) { notes.push(`${title}: the view "${v.name}" needs a column that isn't there`); continue } try { await createView({ databaseId: dbId, dataSourceId: m.ds, view }, { api }); ok++ } catch (e) { notes.push(`${title}: the view "${v.name}" wasn't made`) } }
      if (ok) await api(`v1/views/${had[0].id}`, "DELETE")
    }
    if (p.wrap && db.parent.type === "page_id") {
      const page = db.parent.page_id, md = (await api(`v1/pages/${page}/markdown`)).markdown, list = blocks(md), me = list.find((b) => b.dbs.length === 1 && b.dbs[0] === m.ds), near = p.after && where[p.after] ? list.find((b) => b.dbs.includes(where[p.after])) : null
      if (me && near && me.text.startsWith("<database") && md.split(near.text).length === 2) {
        const wrapped = p.wrap.replace("{{database}}", me.text.replace('inline="false"', 'inline="true"'))
        // Both changes go in one request, so the database is moved and never removed.
        await api(`v1/pages/${page}/markdown`, "PATCH", { type: "update_content", update_content: { content_updates: [{ old_str: me.text, new_str: "" }, { old_str: near.text, new_str: `${near.text}\n\n${wrapped}` }] } })
        if ((await api(`v1/databases/${dbId}`)).in_trash) throw new Error(`${title} ended up in the trash. Restore it from Notion's trash.`)
      } else notes.push(`${title}: no toggle to put it after, so it's at the bottom of its page`)
    }
    done.push(m.key)
  }
  return { done, notes }
}
