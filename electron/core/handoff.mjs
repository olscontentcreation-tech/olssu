// What the app couldn't (or shouldn't) do itself, as clear tasks: for the customer, or for any AI they like.
// The AI changes Notion with its own Notion connection. This app only tells it what to do and keeps the score.
import { save, workspace } from "./state.mjs"
import { tasksOf } from "./upgrade.mjs"

const url = (id) => (id ? `https://app.notion.com/p/${String(id).replace(/-/g, "")}` : null)
export const recordOf = (ws, homeId) => { const all = Object.values(workspace(ws.workspaceId).versions ?? {}).filter((r) => r.startedAt && !r.undone); return homeId ? all.find((r) => r.home.id === homeId) : all.sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))[0] }

const typeText = (s) => (s?.type ?? "text").replace("rich_text", "text").replace("_", " ") + (s?.options ? ` with options ${s.options.map((o) => `${o.name}${o.group ? ` (${o.group})` : ""}`).join(", ")}` : "")
const stepText = (s) => {
  const n = `"${s.column}"`
  return { database: `Create the database "${s.column}" in Control Room.`, rename: `Rename the property "${s.from}" to ${n}.`, column: `Add the property ${n}: ${typeText(s.spec)}.`, retype: `Change the type of ${n} to ${typeText(s.spec ?? { type: s.to })}, keeping its values.`, options: `Add these options to ${n}: ${(s.more ?? []).join(", ")}.`, relation: `Add the relation ${n} to "${s.to}"${s.back ? `, shown on the other side as "${s.back}"` : ""}.`, rollup: `Add the rollup ${n}: ${s.rollup?.function} of "${s.rollup?.column}" through "${s.rollup?.relation}".`, formula: `Set the formula ${n} to exactly this:` }[s.do] ?? `${s.do} ${n}`
}

/** The tasks of a copy, in the order they should be done, with what's been ticked off. */
export async function tasks(rec, version) {
  const out = [], mark = rec.tasks ?? {}, has = (k) => !!rec.where?.[k]
  if (rec.ai) {
    // The whole update: neighbouring steps of one database become one task, formulas ten at a time.
    const groups = []
    for (const s of rec.plan ?? []) { const g = groups.at(-1), kind = s.do === "formula" || s.do === "rollup" ? "formulas" : "structure"; if (g && g.db === s.db && g.kind === kind && g.steps.length < (kind === "formulas" ? 10 : 40)) g.steps.push(s); else groups.push({ db: s.db, title: s.title, kind, steps: [s] }) }
    groups.forEach((g, i) => out.push({ id: `step-${i + 1}`, who: "ai", title: `${g.title}: ${g.steps.length} ${g.kind === "formulas" ? "formulas" : g.steps.length === 1 ? "change" : "changes"}`, where: `${g.title} database`, how: "Do these in order.", content: g.steps.map((s, k) => `${k + 1}. ${stepText(s)}${s.formula ? `\n\n${s.formula}\n` : ""}`).join("\n") }))
  }
  for (const p of rec.ai ? [] : rec.pending ?? []) if (p.what === "automation" || p.what === "button") out.push({ id: `left-${p.what}-${p.db}-${p.column}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"), who: "browser", title: `${p.title}: the "${p.column}" ${p.what}`, where: `${p.title} database`, how: `The app couldn't finish this ${p.what}${p.error ? `: ${p.error.slice(0, 200)}` : "."} Open the same ${p.what} in the new version, only to read it, and make yours the same.`, content: null }); else out.push({ id: `left-${p.db}-${p.column}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"), who: "browser", title: `${p.title} → ${p.column}`, where: `${p.title} database`, how: `${p.error ? `The app tried this and Notion refused: ${p.error.slice(0, 200)} ` : ""}Open any page of this database, click the property on the page and choose Edit formula, then paste the formula. If one property stays red, remove it and pick it again from the list.`, content: p.formula })
  for (const t of await tasksOf(version)) if ((t.new.every(has) || rec.ai) && !(t.placed && t.placed.every((k) => rec.placed?.includes(k)))) out.push({ id: t.id, who: t.who, title: t.title, where: t.where, how: t.how, content: t.content ?? null })
  if (out.length) out.push({ id: "compare", who: "ai", title: "Compare both copies at the end", where: "Your copy and the new version, side by side", how: "Open the fresh copy of the new version next to the updated one. Go through the same pages in both: databases and their places, views, page layouts, formulas with errors, and what buttons and automations do. Fix what's missing or different in the updated copy only. Leave the user's own pages, values and anything they added themselves. Then list what you fixed and what you weren't sure about.", content: null })
  return out.map((t) => ({ ...t, state: mark[t.id]?.state ?? "open", note: mark[t.id]?.note ?? null }))
}

export function markTask(rec, id, state, note = null, by = "you") {
  rec.tasks ??= {}
  if (state === "open") delete rec.tasks[id]
  else rec.tasks[id] = { state, note: note ? String(note).slice(0, 600) : null, by, at: new Date().toISOString() }
  save()
}

export const RULES = (rec) => [
  `Work only inside the Notion page "${rec.home.name}" (${url(rec.home.id)}) and the pages and databases in it. Leave every other copy alone.`,
  "Never press a button, tick a checkbox or change a number on the user's own pages. Those hold their progress. Editing the steps inside a button is fine, pressing it isn't.",
  "Never delete anything. Move databases, don't duplicate them: a duplicate loses its links.",
  "Paste formulas whole and unchanged, including the comment at the end.",
  'If Notion says "X is not a valid property" about a property that exists, skip that formula and report it. The app can finish it.',
  "Match the look of what's next to it: same heading level, icon style and colour.",
  ...(rec.reference ? [`A fresh copy of the new version is here: ${rec.reference}. Look at it to see exactly how things should look and where they go. Only read it, never change it.`] : ["If the user has a fresh copy of the new version in their Notion, ask for its link and look there to see how things should look. Only read it."]),
  "If something isn't where the task says, stop and ask the user instead of guessing.",
]

/** One message that works in any AI that can edit Notion. */
export async function prompt(rec, version) {
  const open = (await tasks(rec, version)).filter((t) => t.state === "open"), ai = open.filter((t) => t.who === "ai"), web = open.filter((t) => t.who === "browser"), you = open.filter((t) => t.who === "you")
  const text = (t, i) => `### ${i + 1}. ${t.title}\nWhere: ${t.where}\n${t.how}${t.content ? `\n\n${t.content}` : ""}`
  return [`I'm updating my Notion template to ${rec.title}. The OLSSU app ${rec.ai ? "prepared the steps and you'll do them" : "already installed the databases, properties, formulas and buttons"}. Please do the tasks below in my Notion, one at a time, and tell me after each one what you changed.`,
    `Rules:\n${RULES(rec).map((r) => `- ${r}`).join("\n")}`,
    `Databases in this copy:\n${[...new Map([...(rec.pending ?? []), ...(rec.plan ?? [])].map((p) => [p.db, p.title])).entries(), ...Object.keys(rec.where ?? {}).filter((k) => /articles|yearly|lucky|spin history/.test(k)).map((k) => [k, k.replace(/\b\w/g, (c) => c.toUpperCase())])].filter(([k], i, l) => rec.where?.[k] && l.findIndex(([x]) => x === k) === i).map(([k, t]) => `- ${t}: data source ${rec.where[k]}`).join("\n")}`,
    "## How to work\nUse a browser where I'm signed in to Notion. Work there the way I would by hand: it can do everything, also formulas, buttons and automations. If Notion asks for a sign-in, stop and let me do it, and never ask for my password. If you also have a Notion connection, use it to read and for simple changes, because it can't do buttons and automations. If you can't use a browser, tell me first.",
    ai.length ? `## Places and design\n\n${ai.filter((t) => t.id !== "compare").map(text).join("\n\n")}` : "",
    web.length ? `## Formulas, buttons and automations\nAfter building one, open it again and check every step before you save.\n\n${web.map(text).join("\n\n")}` : "",
    ...ai.filter((t) => t.id === "compare").map((t) => `## Last: compare both copies\n${t.how}`),
    you.length ? `## Leave these to me\n${you.map((t) => `- ${t.title}`).join("\n")}` : "", "When you're finished, list what's done and anything you skipped, with the reason."].filter(Boolean).join("\n\n")
}
