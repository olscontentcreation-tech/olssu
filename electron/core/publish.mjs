// Publisher side: read your worker projects, build a block, and add it to the catalog
// (package + images + notes + changelog). Pushing the catalog to GitHub comes later.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { basename, extname, join, resolve } from "node:path"
import { run, json, toolEnv } from "./run.mjs"
import { sha } from "./catalog.mjs"

const READ_MANIFEST = `
const pkg = JSON.parse(require("fs").readFileSync("package.json", "utf8"));
import(require("path").resolve(pkg.main || "dist/index.js")).then(async (m) => {
  const w = m.default;
  const man = typeof w.manifest === "function" ? await w.manifest() : w.manifest;
  process.stdout.write("Ols UpdatesMANIFESTOls Updates" + JSON.stringify({ pkg: { name: pkg.name, workers: pkg.dependencies?.["@notionhq/workers"] ?? null }, man }));
}).catch((e) => { console.error(e.message); process.exit(1) });`

/** The custom blocks, pages and views a worker project declares. Builds the worker first. */
export async function inspectProject(dir, onLine) {
  dir = resolve(dir)
  if (!existsSync(join(dir, "package.json"))) throw new Error("That folder has no package.json. Pick a worker project folder.")
  if (!existsSync(join(dir, "node_modules"))) {
    onLine?.("Installing the project's packages (first time only)…")
    const i = await run("npm", ["install", "--no-audit", "--no-fund"], { cwd: dir, onLine })
    if (i.code !== 0) throw new Error("npm install failed in that project.")
  }
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))
  if (pkg.scripts?.build) {
    const b = await run("npm", ["run", "build"], { cwd: dir, onLine })
    if (b.code !== 0) throw new Error(`The worker didn't build:\n${(b.err || b.out).trim().split("\n").slice(-6).join("\n")}`)
  }
  const r = await run("node", ["-e", READ_MANIFEST], { cwd: dir })
  const at = r.out.indexOf("Ols UpdatesMANIFESTOls Updates")
  if (r.code !== 0 || at < 0) throw new Error(`Couldn't read the worker: ${(r.err || r.out).trim().split("\n").pop()}`)
  const { pkg: info, man } = json(r.out.slice(at + 12))
  const blocks = (man.capabilities ?? []).filter((c) => c._tag === "custom_block").map((c) => ({
    key: c.key,
    name: c.config.manifest.name ?? c.key,
    description: c.config.manifest.description ?? "",
    icon: c.config.manifest.icon ?? null,
    slash: c.config.manifest.slashCommand ?? "",
    databases: Object.values(c.config.manifest.dataSources ?? {}).map((d) => d.name),
    source: c.config.source,
    manifest: c.config.manifest,
  }))
  return { dir, name: info.name ?? basename(dir), sdk: man.sdkVersion, workersRange: info.workers, blocks }
}

const semver = (v) => String(v).split(".").map((x) => Number(x) || 0)
export const newer = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0); return false }
export const bump = (v, part = "minor") => { const [a, b, c] = semver(v || "0.0.0"); return part === "major" ? `${a + 1}.0.0` : part === "patch" ? `${a}.${b}.${c + 1}` : `${a}.${b + 1}.0` }

function readCatalog(catalogDir) {
  const f = join(catalogDir, "catalog.json")
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { schema: 1, name: "OLSSU", updated: null, items: [] }
}

/**
 * Builds one block and writes it into the catalog.
 * listing: { kind, template, summary, description, notes, version, changes, images: [paths], cover, optional }
 */
export async function publishItem({ projectDir, key, catalogDir, listing }, onLine = () => {}) {
  if (!catalogDir) throw new Error("Choose a catalog folder in Settings first.")
  mkdirSync(catalogDir, { recursive: true })
  const project = await inspectProject(projectDir, onLine)
  const block = project.blocks.find((b) => b.key === key)
  if (!block) throw new Error(`No block "${key}" in ${project.name}.`)
  const cat = readCatalog(catalogDir)
  const prev = cat.items.find((i) => i.key === key)
  const version = listing.version || bump(prev?.version ?? "0.0.0")
  if (prev && !newer(version, prev.version)) throw new Error(`Version ${version} isn't newer than ${prev.version}.`)

  onLine(`Building ${block.name}…`)
  const src = resolve(projectDir, block.source.path)
  const b = await run("bash", ["-lc", block.source.command || "npx vite build"], { cwd: src, env: toolEnv(), onLine })
  if (b.code !== 0) throw new Error(`${block.name} didn't build:\n${(b.err || b.out).trim().split("\n").slice(-6).join("\n")}`)
  const out = block.source.output || "dist"
  if (!existsSync(join(src, out, "index.html"))) throw new Error(`The build has no ${out}/index.html.`)

  onLine("Packing…")
  const pkgRel = `packages/${key}/${version}.tgz`
  mkdirSync(join(catalogDir, "packages", key), { recursive: true })
  const t = await run("tar", ["-czf", join(catalogDir, pkgRel), "-C", src, out])
  if (t.code !== 0) throw new Error(`Couldn't pack the build: ${t.err}`)
  const bytes = readFileSync(join(catalogDir, pkgRel))

  onLine("Copying images…")
  mkdirSync(join(catalogDir, "media", key), { recursive: true })
  const images = []
  for (const img of listing.images ?? []) {
    if (img.startsWith("media/")) { images.push(img); continue }
    if (!existsSync(img) || !statSync(img).isFile()) continue
    const name = `${Date.now().toString(36)}-${images.length}${extname(img).toLowerCase() || ".png"}`
    copyFileSync(img, join(catalogDir, "media", key, name))
    images.push(`media/${key}/${name}`)
  }

  const now = new Date().toISOString()
  const item = {
    key,
    name: listing.name || block.name,
    kind: listing.kind || prev?.kind || "block",
    template: listing.template ?? prev?.template ?? "",
    icon: block.icon,
    slash: block.slash,
    summary: listing.summary ?? prev?.summary ?? block.description,
    description: listing.description ?? prev?.description ?? "",
    notes: listing.notes ?? prev?.notes ?? "",
    images,
    cover: images.includes(listing.cover) ? listing.cover : images[0] ?? null,
    version,
    released: now,
    changelog: [{ version, date: now, notes: listing.changes || (prev ? "Improvements" : "First release") }, ...(prev?.changelog ?? [])].slice(0, 30),
    sdk: project.workersRange ?? `^${project.sdk}`,
    definition: block.manifest,
    optional: listing.optional ?? prev?.optional ?? {},
    package: { path: pkgRel, sha256: sha(bytes), size: bytes.length, root: out },
  }
  cat.items = [...cat.items.filter((i) => i.key !== key), item].sort((a, b) => a.name.localeCompare(b.name))
  cat.updated = now
  writeFileSync(join(catalogDir, "catalog.json"), JSON.stringify(cat, null, 2))
  onLine(`${item.name} ${version} is in the catalog.`)
  return item
}

/** Edit an item's listing (text and images) without rebuilding it. */
export function updateListing({ catalogDir, key, patch }) {
  const cat = readCatalog(catalogDir)
  const item = cat.items.find((i) => i.key === key)
  if (!item) throw new Error("That item isn't in the catalog.")
  const images = []
  mkdirSync(join(catalogDir, "media", key), { recursive: true })
  for (const img of patch.images ?? item.images) {
    if (img.startsWith("media/")) { images.push(img); continue }
    if (!existsSync(img)) continue
    const name = `${Date.now().toString(36)}-${images.length}${extname(img).toLowerCase() || ".png"}`
    copyFileSync(img, join(catalogDir, "media", key, name))
    images.push(`media/${key}/${name}`)
  }
  Object.assign(item, { ...patch, images, cover: images.includes(patch.cover) ? patch.cover : images.includes(item.cover) ? item.cover : images[0] ?? null })
  cat.updated = new Date().toISOString()
  writeFileSync(join(catalogDir, "catalog.json"), JSON.stringify(cat, null, 2))
  return item
}
