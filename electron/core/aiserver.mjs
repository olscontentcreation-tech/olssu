// Lets an AI on this computer (Claude, for example) read what's left and tick things off, over MCP.
// It listens on this computer only and needs the private key from the app. It can't read or change Notion through here.
import { createServer } from "node:http"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { getState, save } from "./state.mjs"
import { RULES, markTask, recordOf, tasks } from "./handoff.mjs"

export const PORT = 47613
let server = null
export function aiSettings() { const s = getState(); s.ai ??= { on: false, key: randomBytes(24).toString("hex") }; return s.ai }
export const address = () => `http://127.0.0.1:${PORT}/mcp`

const TOOLS = [
  { name: "get_overview", description: "Start here. Says which Notion page is being updated, the rules to follow, and how many tasks are left.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "list_tasks", description: "Lists the update's tasks in the order to do them. Work in a browser where the user signed in to Notion themselves: it can do everything. A Notion connection is fine for 'ai' tasks, but 'browser' tasks (formulas, buttons, automations) need the browser. 'you' tasks belong to the user.", inputSchema: { type: "object", properties: { state: { type: "string", enum: ["open", "all"], description: "open (default) or all" } } }, annotations: { readOnlyHint: true } },
  { name: "get_task", description: "The full instructions of one task, with the formulas and database ids it needs.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] }, annotations: { readOnlyHint: true } },
  { name: "finish_task", description: "Ticks off a task in the app after doing it in Notion. Use 'skipped' or 'problem' with a note when it wasn't done.", inputSchema: { type: "object", properties: { id: { type: "string" }, result: { type: "string", enum: ["done", "skipped", "problem"] }, note: { type: "string", description: "What was changed, or why not. One or two sentences." } }, required: ["id", "result"] } },
]

/** `ctx()` gives { ws, versions } for whoever is signed in, or null. `changed()` refreshes the app's screen. */
export function startAi(ctx, changed = () => {}) {
  if (server) return
  const call = async (name, args = {}) => {
    const c = await ctx(); if (!c) throw new Error("Nobody is signed in to OLSSU. Ask the user to open the app and sign in.")
    const rec = recordOf(c.ws); if (!rec) throw new Error("No update has been started yet. Ask the user to open Updates in the app.")
    const v = c.versions.find((x) => x.id === rec.version); if (!v) throw new Error("This update isn't available anymore.")
    const list = await tasks(rec, v), open = list.filter((t) => t.state === "open")
    if (name === "get_overview") return { updating: rec.title, notion_page: rec.home.name, reference_copy: rec.reference ?? null, notion_page_url: `https://app.notion.com/p/${rec.home.id.replace(/-/g, "")}`, mode: rec.ai ? "You do the whole update, step by step." : "The app installed the databases, properties, formulas and buttons. These tasks are what's left.", tasks_with_your_notion_connection: open.filter((t) => t.who === "ai").length, tasks_in_a_browser: open.filter((t) => t.who === "browser").map((t) => t.title), tasks_for_the_user: open.filter((t) => t.who === "you").map((t) => t.title), rules: RULES(rec), next: "Call list_tasks, then get_task for each one. Make the change with your own Notion connection, or in the browser for browser tasks, then call finish_task. Without a browser, finish those as skipped." }
    if (name === "list_tasks") return (args.state === "all" ? list : open).map(({ id, title, who, where, state }) => ({ id, title, who, where, state }))
    const t = list.find((x) => x.id === args.id); if (!t) throw new Error(`There's no task "${args.id}". Call list_tasks.`)
    if (name === "get_task") return { ...t, databases: Object.fromEntries(Object.entries(rec.where ?? {}).filter(([k]) => `${t.where} ${t.title} ${t.how}`.toLowerCase().includes(k.replace(/ #\d+$/, "")))) }
    if (name === "finish_task") {
      if (!["done", "skipped", "problem"].includes(args.result)) throw new Error("result must be done, skipped or problem.")
      if (t.who === "you" && args.result === "done") throw new Error("That one is for the user to do and tick off.")
      markTask(rec, t.id, args.result, args.note, "ai"); changed()
      const rest = (await tasks(rec, v)).filter((x) => x.state === "open" && x.who !== "you"); return { saved: true, left: rest.length, next: rest[0]?.id ?? null }
    }
    throw new Error("Unknown tool.")
  }
  const answer = async (m) => {
    if (m.method === "initialize") return { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "olssu", title: "OLSSU", version: "0.1.0" }, instructions: "Tells you what's left of the user's Notion template update. Call get_overview first." }
    if (m.method === "ping") return {}
    if (m.method === "tools/list") return { tools: TOOLS }
    if (m.method === "tools/call") { try { return { content: [{ type: "text", text: JSON.stringify(await call(m.params?.name, m.params?.arguments), null, 1) }] } } catch (e) { return { isError: true, content: [{ type: "text", text: e.message }] } } }
    throw Object.assign(new Error("Method not found"), { code: -32601 })
  }
  const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }
  server = createServer((req, res) => {
    const end = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)) }
    // Web pages can't reach this: only this computer's own address, no browser origins, and the key.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "") || (req.headers.origin && !/^(https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?|null)$/.test(req.headers.origin))) return end(403, { error: "Not allowed" })
    if (!same(String(req.headers.authorization ?? ""), `Bearer ${aiSettings().key}`)) return end(401, { error: "Wrong or missing key" })
    if (req.url !== "/mcp") return end(404, { error: "Not found" })
    if (req.method !== "POST") return end(405, { error: "Use POST" })
    let raw = ""; req.on("data", (d) => { raw += d; if (raw.length > 1e6) req.destroy() })
    req.on("end", async () => {
      let m; try { m = JSON.parse(raw) } catch { return end(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) }
      const one = async (x) => { if (x.id === undefined) return null; try { return { jsonrpc: "2.0", id: x.id, result: await answer(x) } } catch (e) { return { jsonrpc: "2.0", id: x.id, error: { code: e.code ?? -32603, message: e.message } } } }
      const out = Array.isArray(m) ? (await Promise.all(m.map(one))).filter(Boolean) : await one(m)
      return !out || (Array.isArray(out) && !out.length) ? end(202) : end(200, out)
    })
  })
  server.on("error", () => { server = null })
  server.listen(PORT, "127.0.0.1")
}
export function stopAi() { server?.close(); server?.closeAllConnections?.(); server = null }
export function setAi(on, ctx, changed) { const a = aiSettings(); a.on = on; save(); if (on) startAi(ctx, changed); else stopAi(); return a }
