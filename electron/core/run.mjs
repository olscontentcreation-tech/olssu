// Running command-line tools from a desktop app. Apps opened from the Dock get a bare PATH,
// so we add the places Node, npm and the Notion CLI usually live.
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, join } from "node:path"

const WIN = process.platform === "win32"

const bundled = WIN && process.resourcesPath && !process.defaultApp ? join(process.resourcesPath, "tools") : null

function extraPaths() {
  const h = homedir()
  if (WIN) {
    const e = process.env, out = [bundled, e.APPDATA && join(e.APPDATA, "npm"), e.NVM_SYMLINK, e.ProgramFiles && join(e.ProgramFiles, "nodejs"), e.LOCALAPPDATA && join(e.LOCALAPPDATA, "Programs", "nodejs"), join(h, ".local", "bin")]
    return out.filter(Boolean)
  }
  const out = [join(h, ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", join(h, ".volta/bin"), join(h, ".npm-global/bin")]
  const nvm = join(h, ".nvm/versions/node")
  if (existsSync(nvm)) {
    const vs = readdirSync(nvm).filter((v) => /^v\d+/.test(v)).sort((a, b) => Number(b.slice(1).split(".")[0]) - Number(a.slice(1).split(".")[0]))
    for (const v of vs) out.unshift(join(nvm, v, "bin"))
  }
  return out
}

export function toolEnv(extra = {}) {
  const parts = [...extraPaths(), ...(process.env.PATH ?? process.env.Path ?? "").split(delimiter)]
  const base = { ...process.env }; if (WIN) delete base.Path
  return { ...base, PATH: [...new Set(parts.filter(Boolean))].join(delimiter), NO_COLOR: "1", FORCE_COLOR: "0", ...extra }
}

/** Runs a command; resolves with { code, out, err }. onLine gets each output line as it arrives. */
export function run(cmd, args, { cwd, env, onLine, input, timeout = 15 * 60_000 } = {}) {
  return new Promise((resolve) => {
    let out = "", err = "", buf = ""
    if (WIN && cmd === "ntn") {
      env ??= toolEnv()
      // Keep login, polling and later commands on the same per-user CLI profile.
      if (!env.NOTION_HOME && !env.XDG_CACHE_HOME) {
        const home = join(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "OLSSU", "notion")
        mkdirSync(home, { recursive: true })
        env = { ...env, NOTION_HOME: home }
      }
    }
    // Direct executable paths keep spaces and shell characters in arguments intact.
    if (bundled && ["node", "npm", "npx", "ntn"].includes(cmd)) {
      if (cmd === "npm" || cmd === "npx") args = [join(bundled, "node_modules", "npm", "bin", cmd + "-cli.js"), ...args]
      cmd = join(bundled, cmd === "ntn" ? "ntn.exe" : "node.exe")
    }
    // Developer builds can still use system .cmd tools.
    const viaShell = WIN && /^(npm|npx|ntn)$/.test(cmd)
    if (viaShell) args = args.map((a) => /^[\w.:\/=@-]+$/.test(a) ? a : `"${String(a).replace(/"/g, '""')}"`)
    const child = spawn(cmd, args, { shell: viaShell, windowsHide: true, cwd, env: env ?? toolEnv(), stdio: [input != null ? "pipe" : "ignore", "pipe", "pipe"] })
    const timer = setTimeout(() => child.kill("SIGTERM"), timeout)
    const feed = (chunk, isErr) => {
      const s = chunk.toString()
      if (isErr) err += s; else out += s
      if (!onLine) return
      buf += s
      const lines = buf.split(/\r?\n/)
      buf = lines.pop() ?? ""
      for (const l of lines) if (l.trim()) onLine(l.replace(/\x1b\[[0-9;]*m/g, ""))
    }
    child.stdout.on("data", (c) => feed(c, false))
    child.stderr.on("data", (c) => feed(c, true))
    if (input != null) { child.stdin.write(input); child.stdin.end() }
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: e.code === "ENOENT" ? 127 : 1, out, err: err || e.message, missing: e.code === "ENOENT" }) })
    child.on("close", (code) => { clearTimeout(timer); if (buf.trim() && onLine) onLine(buf); resolve({ code: code ?? 1, out, err }) })
  })
}

export const json = (s) => { try { return JSON.parse(s) } catch { return null } }
