// What the app remembers between launches: settings, and what's installed in each workspace.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

let dir = null
let state = null
const DEFAULT = {
  settings: { theme: "system", catalog: { type: "url", value: "" }, publisher: { on: false, catalogDir: "", projects: [] } },
  workspaces: {},
}

export function initState(dataDir) {
  dir = dataDir
  mkdirSync(dir, { recursive: true })
  const f = join(dir, "state.json")
  state = existsSync(f) ? { ...DEFAULT, ...JSON.parse(readFileSync(f, "utf8")) } : structuredClone(DEFAULT)
  state.settings = { ...DEFAULT.settings, ...state.settings, publisher: { ...DEFAULT.settings.publisher, ...state.settings?.publisher } }
  return state
}
export const dataDir = () => dir
export const getState = () => state
export function save() { writeFileSync(join(dir, "state.json"), JSON.stringify(state, null, 2)) }
export function setSettings(patch) {
  state.settings = { ...state.settings, ...patch, publisher: { ...state.settings.publisher, ...(patch.publisher ?? {}) } }
  save()
  return state.settings
}
export function workspace(id, name) {
  state.workspaces[id] ??= { name, installed: {} }
  if (name) state.workspaces[id].name = name
  return state.workspaces[id]
}
