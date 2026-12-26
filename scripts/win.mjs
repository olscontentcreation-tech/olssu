// Makes OLSSU for Windows (64-bit, also runs on ARM PCs), from a Mac.
//   node scripts/win.mjs           the plain app: no updates inside, template updates locked
//   node scripts/win.mjs --share   with the updates inside, for any copy of the template, as OLSSU-Windows.zip
// Not signed: Windows shows "Windows protected your PC" the first time. More info > Run anyway.
import { packager } from "@electron/packager"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), share = process.argv.includes("--share"), { version } = JSON.parse(readFileSync(join(root, "package.json")))
const inside = /^\/(dist|electron|node_modules|package\.json)(\/|$)/
const [out] = await packager({
  dir: root, out: join(root, "release"), name: "OLSSU", appVersion: version, icon: join(root, "electron/icon/icon.ico"),
  platform: "win32", arch: "x64", overwrite: true, prune: true, asar: false,
  win32metadata: { CompanyName: "OLSNotion", FileDescription: "OLSSU", ProductName: "OLSSU" },
  ignore: (p) => p !== "" && (!inside.test(p) || p === "/electron/update-lock.json"),
})
if (share) {
  const res = join(out, "resources/app"), from = join(root, "catalog"), to = join(res, "catalog-inside"), cat = JSON.parse(readFileSync(join(from, "catalog.json")))
  cat.items = cat.items.filter((i) => i.template === "SB7")
  mkdirSync(to, { recursive: true }); writeFileSync(join(to, "catalog.json"), JSON.stringify(cat))
  for (const f of ["updates.json", "versions"]) cpSync(join(from, f), join(to, f), { recursive: true })
  for (const i of cat.items) for (const f of [i.package.path, i.cover, ...(i.images ?? [])].filter(Boolean)) cpSync(join(from, f), join(to, f), { recursive: true })
  writeFileSync(join(res, "electron/update-lock.json"), '{ "onlyThesePages": "all" }')
  writeFileSync(join(out, "Read me first.txt"), `OLSSU for Windows (test version)

INSTALL
1. Unzip this folder somewhere, for example Documents. Keep everything in it together.
2. Open OLSSU.exe. Windows says "Windows protected your PC". Press More info, then Run anyway.
3. For custom blocks you also need Node.js 22 or newer from nodejs.org. The app installs the Notion CLI for you.

You need Windows 10 or 11, and Notion set to English.

BEFORE YOU UPDATE
1. In Notion, open your template page, press ... at the top right and choose Duplicate. That's your backup.
2. In OLSSU, check the name of the copy before you press Update.
3. Leave the Notion window that opens alone until it's done.

IF SOMETHING GOES WRONG
Press Copy report in the app and send it to Ols. It has no pages or data from your Notion.
`.replace(/\n/g, "\r\n"))
  const zip = join(root, "release", "OLSSU-Windows.zip")
  rmSync(zip, { force: true }); execFileSync("ditto", ["-c", "-k", "--keepParent", out, zip]); console.log(zip)
}
console.log(out)
