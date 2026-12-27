import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { create, list } from "tar"
import { extractBlock, packBlock } from "../electron/core/blockArchive.mjs"

const cwd = mkdtempSync(join(tmpdir(), "ols-block-"))
try {
  const dirty = join(cwd, "old.tgz"), clean = join(cwd, "new.tgz"), dest = join(cwd, "unpacked")
  mkdirSync(dest)
  for (const f of ["dist/index.html", "dist/assets/app.js", "dist/._assets", "dist/._index.html", "dist/assets/._app.js", "dist/.DS_Store", "__MACOSX/dist/junk", "._dist"]) {
    mkdirSync(join(cwd, f, ".."), { recursive: true })
    writeFileSync(join(cwd, f), "sample")
  }
  await create({ cwd, file: dirty, gzip: true }, ["dist", "__MACOSX", "._dist"])
  await extractBlock(dirty, dest)
  assert.deepEqual(readdirSync(dest, { recursive: true }).map(p => p.replaceAll("\\", "/")).sort(), ["dist", "dist/assets", "dist/assets/app.js", "dist/index.html"])
  await packBlock(clean, cwd, "dist")
  const paths = []
  await list({ file: clean, onReadEntry: e => paths.push(e.path) })
  assert.deepEqual(paths.sort(), ["dist/", "dist/assets/", "dist/assets/app.js", "dist/index.html"])
  console.log("ok  existing and newly published block archives")
} finally { rmSync(cwd, { recursive: true, force: true }) }
