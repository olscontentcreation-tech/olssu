// The Notion CLI (ntn): requirements, sign-in, workspace and plan checks.
import { run, json, toolEnv } from "./run.mjs"

let active = null // workspace id we act on (ntn supports several logins)
export const setWorkspace = (id) => { active = id || null }
const env = () => toolEnv(active ? { NOTION_WORKSPACE_ID: active } : {})
export const ntn = (args, opts = {}) => run("ntn", args, { env: env(), ...opts })

/** Node, npm and the Notion CLI, with versions. */
export async function requirements() {
  const [node, npm, cli] = await Promise.all([run("node", ["-v"]), run("npm", ["-v"]), run("ntn", ["--version"])])
  const nodeV = node.code === 0 ? node.out.trim() : null
  const major = nodeV ? Number(nodeV.replace(/^v/, "").split(".")[0]) : 0
  return {
    node: { ok: major >= 22, version: nodeV, need: "22 or newer" },
    npm: { ok: npm.code === 0, version: npm.code === 0 ? npm.out.trim() : null },
    ntn: { ok: cli.code === 0, version: cli.code === 0 ? cli.out.trim().replace(/^ntn\s*/, "") : null },
  }
}

/** Installs the Notion CLI for this user only (no admin password), with Notion's own installer. */
export async function installCli(onLine) {
  // Notion's installer script has no Windows version; there the CLI comes from npm.
  const r = process.platform === "win32" ? await run("npm", ["install", "-g", "ntn"], { onLine }) : await run("bash", ["-c", 'curl -fsSL https://ntn.dev | NTN_INSTALL_DIR="$HOME/.local/bin" bash'], { onLine })
  if (r.code !== 0) throw new Error((r.err || r.out).trim().split("\n").pop() || "The Notion CLI didn't install.")
  return requirements()
}

/** Who's signed in, or null. */
export async function whoami() {
  const r = await ntn(["whoami", "--json"])
  const me = r.code === 0 ? json(r.out) : null
  if (!me?.bot) return null
  const owner = me.bot.owner?.user ?? {}
  return { workspaceId: me.bot.workspace_id, workspaceName: me.bot.workspace_name ?? "Your workspace", userName: owner.name ?? "", avatar: owner.avatar_url ?? null }
}

/** Whether this workspace can run custom blocks. `plan` explains a "no" in plain words. */
export async function availability() {
  const r = await ntn(["workers", "availability", "--json"])
  const a = json(r.out) ?? {}
  const pick = (k) => a[k] ?? a.data?.[k] ?? a.availability?.[k]
  const workers = pick("workersAvailability"), blocks = pick("customBlocksAvailability"), canCreate = pick("canCreateWorker"), role = pick("membershipType")
  let ok = true, reason = ""
  if (r.code !== 0) { ok = false; reason = "Couldn't check this workspace's plan. Check your internet connection." }
  else if (workers && workers !== "enabled") { ok = false; reason = workers === "not_eligible" ? "This workspace isn't on a Business or Enterprise plan. Custom blocks need one of those plans." : `Notion Workers aren't switched on here (${workers}).` }
  else if (canCreate === false) { ok = false; reason = "Your account can't add Workers in this workspace. Ask a workspace owner to allow it." }
  else if (blocks && blocks !== "enabled") { ok = false; reason = `Custom blocks aren't switched on in this workspace yet (${blocks}).` }
  return { ok, reason, workers: workers ?? "unknown", customBlocks: blocks ?? "unknown", role: role ?? null }
}

/** Sign-in, step 1: Notion gives a link and a code to confirm in the browser. */
export async function loginStart() {
  const r = await ntn(["login", "--no-browser"], { timeout: 60_000 })
  const text = r.out + "\n" + r.err
  const url = text.match(/https:\/\/\S+cli-login\S*/)?.[0]
  const code = text.match(/verificationCode=([A-Z0-9-]+)/)?.[1] ?? text.match(/\b[A-Z0-9]{3}-[A-Z0-9]{3}\b/)?.[0]
  if (!url) throw new Error((r.err || r.out).trim() || "Notion didn't return a sign-in link.")
  return { url, code }
}

/** Sign-in, step 2: waits until you approve in the browser. */
export async function loginPoll() {
  const r = await ntn(["login", "poll"], { timeout: 10 * 60_000 })
  if (r.code !== 0) throw new Error((r.err || r.out).trim().split("\n").pop() || "Sign-in didn't finish.")
  active = null
  return whoami()
}

export async function logout() {
  await ntn(["logout"])
  active = null
}

/** The CLI's token, kept in memory only, for read-heavy API calls. */
export async function token() {
  const r = await ntn(["auth", "token"])
  return r.code === 0 ? r.out.trim() : null
}
