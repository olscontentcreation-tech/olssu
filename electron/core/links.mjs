// Finds what leads out of a copy: links, linked databases, synced blocks and page buttons that open another copy.
// It happens when a part of the template (like Tarkiz) was duplicated on its own: its buttons keep opening the original.
import { api as realApi, pool } from "./notion.mjs"
import { bare, pagesAbove, plain } from "./template.mjs"

const idOf = (url) => url?.replace(/-/g, "").match(/([0-9a-f]{32})(?:[?#]|$)/)?.[1] ?? null
const titleOf = (p) => plain(Object.values(p.properties ?? {}).find((x) => x.type === "title")?.title).trim() || "Untitled"

/** Reads every page of the copy (not the rows of its databases) and checks where things lead. Changes nothing. */
export async function scanLinks(homeId, { api = realApi, onProgress = () => {}, cache = new Map() } = {}) {
  const home = bare(homeId), seen = new Set(), pages = [], found = [], buttons = [], where = new Map()
  // Where does this page or database live? Inside the copy, in another one, or nowhere we can see.
  const place = (kind, id) => {
    const key = kind + id
    if (!where.has(key)) where.set(key, (async () => {
      try {
        const o = kind === "database" ? await api(`v1/data_sources/${id}`) : await api(`v1/pages/${id}`).catch(() => api(`v1/databases/${id}`))
        const above = await pagesAbove(o, cache)
        return { name: o.properties && o.object === "page" ? titleOf(o) : plain(o.title) || "Untitled", inside: bare(o.id) === home || above.some((p) => bare(p.id) === home), top: above[0]?.name ?? null, child: o.parent }
      } catch { return null }
    })())
    return where.get(key)
  }
  let wave = [{ id: home, name: "" }]
  while (wave.length) {
    const next = new Map()
    await pool(wave, 6, async ({ id }) => {
      if (seen.has(id)) return
      seen.add(id)
      const p = await api(`v1/pages/${id}`).catch(() => null), md = p && (await api(`v1/pages/${id}/markdown`).catch(() => null))
      if (!md) return
      const name = titleOf(p), m = md.markdown; pages.push({ id, name }); onProgress({ pages: pages.length })
      const check = async (kind, what, target) => {
        if (!target || target === id) return
        const t = await place(kind, target)
        if (t && !t.inside) found.push({ page: name, pageId: id, what, target: t.name, targetId: target, from: t.top })
        else if (t?.inside && kind === "page" && !seen.has(target)) next.set(target, { id: target, name: t.name })
      }
      const jobs = []
      for (const [, u] of m.matchAll(/<page url="([^"]+)"/g)) jobs.push(["page", "page link", idOf(u)])
      for (const [, u] of m.matchAll(/<mention-page url="([^"]+)"/g)) jobs.push(["page", "page mention", idOf(u)])
      for (const [, u] of m.matchAll(/\]\((https:\/\/(?:www\.|app\.)?notion\.(?:so|com)\/[^)\s]+)\)/g)) jobs.push(["page", "link", idOf(u.split("#")[0])])
      for (const [, u] of m.matchAll(/<database [^>]*data-source-url="collection:\/\/([^"]+)"/g)) jobs.push(["database", "linked database", u])
      for (const [, u] of m.matchAll(/<synced-block-reference url="([^"]+)"/g)) jobs.push(["page", "synced block", idOf(u.split("#")[0])])
      for (const [, u] of m.matchAll(/<unknown url="[^"]*#([0-9a-f]{32})"[^>]*alt="button"/g)) buttons.push({ page: name, pageId: id, blockId: u })
      await Promise.all([...new Map(jobs.map((j) => [j.join(), j])).values()].map((j) => check(...j)))
    })
    wave = [...next.values()].filter((x) => !seen.has(x.id))
  }
  return { pages, found, buttons }
}

/**
 * Opens the settings of every page button in the Notion window and reports the ones that open a page outside the copy.
 * Notion shows only the name of that page, so a page with the same name in both copies can't be told apart.
 */
export async function scanButtons(scan, homeName, { notion, onProgress = () => {} }) {
  const names = new Set([homeName, ...scan.pages.map((p) => p.name)].map((n) => n.trim().toLowerCase())), seen = new Set(), by = new Map(), out = [], missed = []
  for (const b of scan.buttons) if (!seen.has(b.blockId)) { seen.add(b.blockId); by.set(b.pageId, [...(by.get(b.pageId) ?? []), b]) }
  let done = 0
  for (const [id, list] of by) for (const r of await notion.pageButtons({ id }, list.map((x) => x.blockId), { onEach: () => onProgress({ done: ++done, total: seen.size, at: list[0].page }) })) {
    if (r.error || r.drawn === false) missed.push({ page: list[0].page, why: r.error ?? "inside something closed" })
    for (const o of r.opens ?? []) if (!/^(This page|\d+ Page added|Select page)/i.test(o) && !names.has(o.toLowerCase())) out.push({ page: list[0].page, pageId: id, blockId: r.block, what: "button", name: r.name, target: o })
  }
  return { found: out, checked: done, missed }
}
