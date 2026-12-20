// The catalog: catalog.json plus images and packages, from a folder (while you build) or a URL
// (a public GitHub repo, once it's pushed).
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { getState, dataDir } from "./state.mjs"

export const EMPTY = { schema: 1, name: "OLSSU", updated: null, items: [] }

// The share version carries its updates inside the app.
let inside = null
export const setInside = (dir) => { inside = existsSync(join(dir, "updates.json")) ? dir : null }

function source() {
  const c = getState().settings.catalog
  if (c?.value) return c
  const pub = getState().settings.publisher
  if (pub.on && pub.catalogDir) return { type: "dir", value: pub.catalogDir }
  if (inside) return { type: "dir", value: inside, inside: true }
  return null
}

export async function loadCatalog() {
  const src = source()
  if (!src) return { ...EMPTY, source: null }
  try {
    if (src.type === "dir") {
      const f = join(src.value, "catalog.json")
      if (!existsSync(f)) return { ...EMPTY, source: src }
      return { ...JSON.parse(readFileSync(f, "utf8")), source: src }
    }
    const url = src.value.replace(/\/?$/, "/") + "catalog.json"
    const r = await fetch(url, { cache: "no-store" })
    if (!r.ok) throw new Error(`${r.status} from ${url}`)
    return { ...(await r.json()), source: src }
  } catch (e) {
    return { ...EMPTY, source: src, error: `Couldn't load the catalog: ${e.message}` }
  }
}

/** Reads one file of the catalog (an image or a package) as bytes. */
export async function readCatalogFile(rel) {
  const src = source()
  if (!src) throw new Error("No catalog is set.")
  if (src.type === "dir") return readFileSync(join(src.value, rel))
  const r = await fetch(src.value.replace(/\/?$/, "/") + rel)
  if (!r.ok) throw new Error(`${r.status} for ${rel}`)
  return Buffer.from(await r.arrayBuffer())
}

/** Downloads an item's package once, checks its fingerprint, and keeps it for later deploys. */
export async function fetchPackage(item) {
  const cache = join(dataDir(), "packages", item.key)
  mkdirSync(cache, { recursive: true })
  const file = join(cache, `${item.version}.tgz`)
  if (existsSync(file) && sha(readFileSync(file)) === item.package.sha256) return file
  const bytes = await readCatalogFile(item.package.path)
  if (sha(bytes) !== item.package.sha256) throw new Error(`${item.name} ${item.version} didn't download correctly (fingerprint mismatch). Try again.`)
  writeFileSync(file, bytes)
  return file
}

export const sha = (buf) => createHash("sha256").update(buf).digest("hex")
