// Makes OLSSU.app.
//   node scripts/mac.mjs           the plain app: no updates inside, template updates locked
//   node scripts/mac.mjs --mine    with this Mac's testing lock
//   node scripts/mac.mjs --share   with the updates inside, for any copy of the template, as OLSSU.dmg
import { packager } from "@electron/packager"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), mine = process.argv.includes("--mine"), share = process.argv.includes("--share"), { version } = JSON.parse(readFileSync(join(root, "package.json")))
// Only these go in. Template content, tests and test settings never do.
const inside = /^\/(dist|electron|node_modules|package\.json)(\/|$)/
const [out] = await packager({
  dir: root, out: join(root, "release"), name: "OLSSU", appBundleId: "com.olsnotion.olssu", appVersion: version, icon: join(root, "electron/icon/icon.icns"),
  platform: "darwin", arch: process.arch, overwrite: true, prune: true, asar: false, appCategoryType: "public.app-category.productivity",
  ignore: (p) => p !== "" && (!inside.test(p) || (!mine && p === "/electron/update-lock.json")),
})
const app = join(out, "OLSSU.app")
if (share) {
  const res = join(app, "Contents/Resources/app"), from = join(root, "catalog"), to = join(res, "catalog-inside"), cat = JSON.parse(readFileSync(join(from, "catalog.json")))
  // Only SB7 goes to SB7 owners. Blocks of other templates stay out.
  cat.items = cat.items.filter((i) => i.template === "SB7")
  mkdirSync(to, { recursive: true }); writeFileSync(join(to, "catalog.json"), JSON.stringify(cat))
  for (const f of ["updates.json", "versions"]) cpSync(join(from, f), join(to, f), { recursive: true })
  for (const i of cat.items) for (const f of [i.package.path, i.cover, ...(i.images ?? [])].filter(Boolean)) cpSync(join(from, f), join(to, f), { recursive: true })
  writeFileSync(join(res, "electron/update-lock.json"), '{ "onlyThesePages": "all" }')
}
// Signed for this Mac only. Sharing without a warning needs an Apple Developer account.
execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "ignore" })
if (share) {
  const d = mkdtempSync(join(tmpdir(), "olssu-dmg-")), dmg = join(root, "release", "OLSSU.dmg")
  execFileSync("ditto", [app, join(d, "OLSSU.app")]); symlinkSync("/Applications", join(d, "Applications"))
  writeFileSync(join(d, "Read me first.txt"), `OLSSU (test version)

INSTALL
1. Drag OLSSU into Applications.
2. Open it. Your Mac says it can't check the app. Press Done.
3. Open System Settings > Privacy & Security, scroll down, and press Open Anyway next to OLSSU.

You need a Mac with an Apple chip (M1 or newer), and Notion set to English.

BEFORE YOU UPDATE
1. In Notion, open your template page, press ... at the top right and choose Duplicate. That's your backup.
2. In OLSSU, check the name of the copy before you press Update.
3. Leave the Notion window that opens alone until it's done.

IF SOMETHING GOES WRONG
Press Copy report in the app and send it to Ols. It has no pages or data from your Notion.
`)
  rmSync(dmg, { force: true }); execFileSync("hdiutil", ["create", "-volname", "OLSSU", "-srcfolder", d, "-ov", "-format", "UDZO", dmg], { stdio: "ignore" }); rmSync(d, { recursive: true, force: true }); console.log(dmg)
}
console.log(app)
