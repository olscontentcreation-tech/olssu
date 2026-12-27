// Makes OLSSU for Windows (64-bit, also runs on ARM PCs), from a Mac.
//   node scripts/win.mjs           the plain app: no updates inside, template updates locked
//   node scripts/win.mjs --share   with the updates inside, for any copy of the template, as OLSSU-Windows.zip
// Not signed: Windows shows "Windows protected your PC" the first time. More info > Run anyway.
import { packager } from "@electron/packager"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { existsSync, renameSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), share = process.argv.includes("--share"), { version } = JSON.parse(readFileSync(join(root, "package.json")))
const inside = /^\/(dist|electron|node_modules|package\.json)(\/|$)/
const [out] = await packager({
  dir: root, out: join(root, "release"), name: "OLSSU", appVersion: version, icon: join(root, "electron/icon/icon.ico"),
  platform: "win32", arch: "x64", overwrite: true, prune: true, asar: false,
  win32metadata: { CompanyName: "OLSNotion", FileDescription: "OLSSU", ProductName: "OLSSU" },
  ignore: (p) => p !== "" && (!inside.test(p) || p === "/electron/update-lock.json"),
})
// Ship the official runtimes privately. Never run npm lifecycle scripts on the build host.
const cache = join(root, "release", "tools-cache")
mkdirSync(cache, { recursive: true })
function archive(url, sha) {
  const file = join(cache, basename(url))
  if (!existsSync(file)) execFileSync("curl", ["-fsSL", "--retry", "2", url, "-o", file])
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== sha) throw new Error("Checksum mismatch: " + file)
  return file
}
const node = archive("https://nodejs.org/dist/v22.24.0/node-v22.24.0-win-x64.zip", "4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366")
const cli = archive("https://registry.npmjs.org/ntn/-/ntn-0.23.38.tgz", "85a337d9640f9dcef20e21ada90f6651764238ccdb69619c9b1e893ce205bc4f")
const tools = join(out, "resources", "tools")
execFileSync("unzip", ["-q", node, "-d", join(out, "resources")])
renameSync(join(out, "resources", "node-v22.24.0-win-x64"), tools)
execFileSync("tar", ["-xzf", cli, "-C", tools, "--strip-components", "3", "package/dist/ntn-win32-x64/ntn.exe"])
writeFileSync(join(tools, "LICENSE-ntn.md"), execFileSync("tar", ["-xzOf", cli, "package/LICENSE.md"]))
for (const f of ["node.exe", "ntn.exe", "node_modules/npm/bin/npm-cli.js"]) {
  if (!existsSync(join(tools, f))) throw new Error("Missing Windows tool: " + f)
}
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
3. Node.js, npm and the Notion CLI are included. You do not need to install anything else.
4. Choose Continue, sign in with Notion in your browser and select the workspace with your template.
5. Return to OLSSU. For SB7 choose Updates. For custom blocks choose Discover.
If setup fails, extract the whole ZIP to a new short path, such as C:\\OLSSU, and open OLSSU.exe there.

You need Windows 10 or 11, and Notion set to English.

BEFORE YOU UPDATE
1. In Notion, open your template page, press ... at the top right and choose Duplicate. That's your backup.
2. In OLSSU, check the name of the copy before you press Update.
3. Leave the Notion window that opens alone until it's done.

IF SOMETHING GOES WRONG
Press Copy report in the app and send it to Ols. It has no pages or data from your Notion.
`.replace(/\n/g, "\r\n"))
  const zip = join(root, "release", "OLSSU-Windows.zip")
  rmSync(zip, { force: true }); execFileSync("zip", ["-q", "-X", "-r", zip, basename(out), "-x", "*/._*", "*/.DS_Store", "*/__MACOSX/*"], { cwd: dirname(out) }); console.log(zip)
}
console.log(out)
