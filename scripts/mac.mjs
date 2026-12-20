// Makes OLSSU.app. `node scripts/mac.mjs` builds one to share; `--mine` keeps the local testing lock in it.
import { packager } from "@electron/packager"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), mine = process.argv.includes("--mine"), { version } = JSON.parse(readFileSync(join(root, "package.json")))
// Only these go in. Template content, tests and test settings never do.
const inside = /^\/(dist|electron|node_modules|package\.json)(\/|$)/
const [out] = await packager({
  dir: root, out: join(root, "release"), name: "OLSSU", appBundleId: "com.olsnotion.olssu", appVersion: version, icon: join(root, "electron/icon/icon.icns"),
  platform: "darwin", arch: process.arch, overwrite: true, prune: true, asar: false, appCategoryType: "public.app-category.productivity",
  ignore: (p) => p !== "" && (!inside.test(p) || (!mine && p === "/electron/update-lock.json")),
})
const app = join(out, "OLSSU.app")
// Signed for this Mac only. Sharing without a warning needs an Apple Developer account.
execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "ignore" })
console.log(app)
