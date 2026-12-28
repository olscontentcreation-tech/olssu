import { extractBlock } from "./blockArchive.mjs"
// Customer side: install, update and remove items in the signed-in workspace.
// Each workspace gets one worker ("Ols Blocks") holding every installed item. Installing or
// updating rebuilds that worker from the downloaded packages and deploys it, then saves each
// item's database links as its defaults, so every new copy of the block opens connected.
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync, renameSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fetchPackage } from "./catalog.mjs"
import { deployArgs, deployReport } from "./deployReport.mjs"
import { api } from "./notion.mjs"
import { ntn } from "./ntn.mjs"
import { run, json } from "./run.mjs"
import { dataDir, save, workspace } from "./state.mjs"

const WORKER_NAME = "Ols Blocks"
const workerDir = (wsId) => join(dataDir(), "workspaces", wsId.replace(/[^A-Za-z0-9_-]/g, "-"), "worker")

// Notion builds the worker on its servers from the uploaded source, which leaves out dist/ folders.
// So the entry lives in src/ and the build copies it to dist/, and each block's prebuilt files ship
// in bundle/ with a build command that does nothing.
const COPY_ENTRY = "node -e \"require('fs').mkdirSync('dist',{recursive:true});require('fs').copyFileSync('src/index.js','dist/index.js')\""
function writeWorker(dir, items) {
  mkdirSync(join(dir, "src"), { recursive: true })
  const sdk = items.map((i) => i.sdk).filter(Boolean).sort().pop() ?? ">=0.9.0"
  writeFileSync(join(dir, "package.json"), JSON.stringify({
    name: "ols-blocks", private: true, type: "module", main: "dist/index.js",
    scripts: { build: COPY_ENTRY }, dependencies: { "@notionhq/workers": sdk },
  }, null, 2))
  const defs = items.map((i) => ({ key: i.key, manifest: i.definition }))
  writeFileSync(join(dir, "src", "index.js"), `// Written by OLSSU. Each block is prebuilt; nothing is compiled here.
import { Worker } from "@notionhq/workers"
const worker = new Worker()
export default worker
const ITEMS = ${JSON.stringify(defs, null, 1)}
for (const it of ITEMS) worker.customBlock(it.key, { ...it.manifest, path: "./blocks/" + it.key, command: "node -e 0", output: "bundle" })
`)
  writeFileSync(join(dir, ".gitignore"), "node_modules\ndist\n")
}

async function unpack(file, dir, item) {
  const dest = join(dir, "blocks", item.key)
  rmSync(dest, { recursive: true, force: true })
  mkdirSync(dest, { recursive: true })
  await extractBlock(file, dest)
  const root = item.package.root || "dist"
  if (root !== "bundle" && existsSync(join(dest, root))) renameSync(join(dest, root), join(dest, "bundle"))
  if (!existsSync(join(dest, "bundle", "index.html"))) throw new Error(`${item.name}'s package has no index.html.`)
}

function definitionIds(capsJson) {
  const out = {}
  ;(function walk(n) {
    if (!n || typeof n !== "object") return
    if (Array.isArray(n)) return n.forEach(walk)
    if (n.key && (n.state?.definitionId || n.definitionId || n.definition_id)) out[n.key] = n.state?.definitionId ?? n.definitionId ?? n.definition_id
    for (const v of Object.values(n)) walk(v)
  })(capsJson)
  return out
}

/**
 * Deploys the workspace's worker with `items` (the full set that should be installed), then links
 * each item in `plans` ({ key, bindings, copy }) and optionally places it on a page.
 * progress({ step, status, detail }) drives the install screen.
 */
export async function deploy({ ws, items, plans = [], page = null, localBuild = false }, progress = () => {}) {
  const dir = workerDir(ws.workspaceId)
  const record = workspace(ws.workspaceId, ws.workspaceName)
  const say = (step, status, detail = "") => progress({ step, status, detail })

  say("download", "run")
  for (const it of items) { const f = await fetchPackage(it); await unpack(f, dir, it); say("download", "run", `${it.name} ${it.version}`) }
  // Blocks no longer installed leave the worker.
  if (existsSync(join(dir, "blocks"))) for (const k of readdirSync(join(dir, "blocks"))) if (!items.some((i) => i.key === k)) rmSync(join(dir, "blocks", k), { recursive: true, force: true })
  writeWorker(dir, items)
  say("download", "done")

  say("prepare", "run", "Getting Notion's worker tools")
  const n = await run("npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: dir, onLine: (l) => say("prepare", "run", l) })
  if (n.code !== 0) throw new Error(`Couldn't get Notion's worker tools (npm install failed): ${(n.err || n.out).trim().split("\n").pop()}`)
  say("prepare", "done")

  say("deploy", "run", `Uploading to ${ws.workspaceName}`)
  // A first try that failed half way can leave the worker in Notion without workers.json here.
  // Reuse it, so a retry never makes a second "Ols Blocks".
  if (!existsSync(join(dir, "workers.json"))) {
    const found = (json((await ntn(["workers", "list", "--json"], { cwd: dir })).out) ?? []).filter?.((w) => w.name === WORKER_NAME && (!w.spaceId || w.spaceId === ws.workspaceId)) ?? []
    if (found.length) writeFileSync(join(dir, "workers.json"), JSON.stringify({ version: "1", environment: "prod", workspaceId: ws.workspaceId, workerId: found[0].workerId }, null, 2))
  }
  const first = !existsSync(join(dir, "workers.json"))
  // This is an app-generated worker directory, never a customer Git checkout.
  const d = await ntn(deployArgs(first, WORKER_NAME, localBuild), { cwd: dir, onLine: (l) => say("deploy", "run", l) })
  if (d.code !== 0) throw new Error(deployReport(d, localBuild))
  say("deploy", "done")

  say("link", "run")
  const caps = json((await ntn(["workers", "capabilities", "list", "--json"], { cwd: dir })).out)
  const defs = definitionIds(caps)
  for (const p of plans) {
    const def = defs[p.key]
    if (!def) throw new Error(`${p.key} deployed, but Notion hasn't listed it yet. Try again in a minute.`)
    await api(`v1/custom_block_definitions/${def}`, "PATCH", { data_sources: p.bindings.map(({ key, data_source_id, property_ids_by_key }) => ({ key, data_source_id, property_ids_by_key })) })
    say("link", "run", p.key)
  }
  say("link", "done")

  const placed = []
  if (page) {
    say("place", "run")
    for (const p of plans) {
      const r = await ntn(["workers", "customblocks", "make", "--key", p.key, "--target", page, "--json"], { cwd: dir })
      const j = json(r.out)
      if (r.code !== 0) throw new Error(`Couldn't add it to that page: ${(r.err || r.out).trim().split("\n").pop()}`)
      placed.push({ key: p.key, url: j?.block_url ?? null })
    }
    say("place", "done")
  }

  const now = new Date().toISOString()
  for (const it of items) {
    const p = plans.find((x) => x.key === it.key)
    const prev = record.installed[it.key] ?? {}
    record.installed[it.key] = { version: it.version, at: now, definitionId: defs[it.key] ?? prev.definitionId ?? null, copy: p?.copy ?? prev.copy ?? null, bindings: p?.bindings ?? prev.bindings ?? [], item: it }
  }
  for (const k of Object.keys(record.installed)) if (!items.some((i) => i.key === k)) delete record.installed[k]
  save()
  return { placed, installed: record.installed }
}

/** A private full page with the item, in the workspace (Notion's "custom page"). */
export async function makePage(ws, key) {
  const r = await ntn(["workers", "customblocks", "make", "--key", key, "--json"], { cwd: workerDir(ws.workspaceId) })
  const j = json(r.out)
  if (r.code !== 0 || !j?.block_url) throw new Error((r.err || r.out).trim().split("\n").pop() || "Couldn't make the page.")
  return j.block_url
}

/** Removes the whole worker from the workspace (used when the last item is removed). */
export async function removeWorker(ws) {
  const dir = workerDir(ws.workspaceId)
  if (!existsSync(join(dir, "workers.json"))) return
  const r = await ntn(["workers", "delete", "--yes"], { cwd: dir })
  if (r.code !== 0) throw new Error((r.err || r.out).trim().split("\n").pop())
  rmSync(join(dir, "workers.json"), { force: true })
  workspace(ws.workspaceId).installed = {}
  save()
}

export { workerDir, copyFileSync }
