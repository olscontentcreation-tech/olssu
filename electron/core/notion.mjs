// Notion API calls with the CLI's sign-in. The token stays in memory; on 401/403 we fall back
// to `ntn api`, which signs requests itself.
import { rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { json } from "./run.mjs"
import { ntn, token as cliToken } from "./ntn.mjs"

export const NOTION_VERSION = process.env.NOTION_API_VERSION || "2026-12-01"
const BASE = "https://api.notion.com"
let tok = null, viaCli = false

export function resetApi() { tok = null; viaCli = false }

export async function api(path, method = "GET", body, attempt = 0) {
  if (!viaCli) {
    tok ??= await cliToken()
    if (tok) {
      const r = await fetch(`${BASE}/${path}`, {
        method, body: body ? JSON.stringify(body) : undefined,
        headers: { Authorization: `Bearer ${tok}`, "Notion-Version": NOTION_VERSION, "Content-Type": "application/json" },
      }).catch(() => null)
      if (r?.status === 429) { await new Promise((res) => setTimeout(res, 1200)); return api(path, method, body, attempt) }
      // Notion sometimes times out on big workspaces: wait and try again a few times.
      if (r && r.status >= 500 && attempt < 4) { await new Promise((res) => setTimeout(res, 1500 * (attempt + 1))); return api(path, method, body, attempt + 1) }
      if (r?.ok) return r.json()
      if (r && r.status !== 401 && r.status !== 403) throw new Error(`${method} ${path}: ${r.status} ${(await r.text()).slice(0, 300)}`)
    }
    viaCli = true
  }
  const args = ["api", path, "-X", method, "--notion-version", NOTION_VERSION]
  // The body can hold template content: it lives in a temp file only for this one call.
  const f = body ? join(tmpdir(), `ols-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`) : null
  if (f) { writeFileSync(f, JSON.stringify(body)); args.push("--data", `@${f}`) }
  const r = await ntn(args).finally(() => { if (f) rmSync(f, { force: true }) })
  if (r.code !== 0) throw new Error((r.err || r.out).trim().split("\n").pop())
  return json(r.out)
}

export async function pool(items, n, fn) {
  const out = []; let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k) } }))
  return out
}
