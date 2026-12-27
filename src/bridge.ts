// The app's bridge (window.ols from the Electron preload). In a plain browser there's no Electron,
// so a mock stands in: it reads the real local catalog and fakes Notion, for designing the interface.

export type Kind = "block" | "page" | "view"
export type Change = { version: string; date: string; notes: string }
export type Item = {
  key: string
  name: string
  kind: Kind
  template: string
  icon: { type: string; emoji?: string } | null
  slash: string
  summary: string
  description: string
  notes: string
  images: string[]
  cover: string | null
  version: string
  released: string
  changelog: Change[]
  definition: { dataSources?: Record<string, { name: string; description?: string; properties: Record<string, { name: string; type: string }> }> }
  optional?: Record<string, string[]>
  package: { path: string; sha256: string; size: number }
}
export type Catalog = { schema: number; name: string; updated: string | null; items: Item[]; source: { type: "dir" | "url"; value: string } | null; error?: string }
export type Plan = { ok: boolean; reason: string; workers: string; customBlocks: string; role: string | null }
export type Me = { workspaceId: string; workspaceName: string; userName: string; avatar: string | null; plan: Plan }
export type Req = { node: { ok: boolean; version: string | null; need: string }; npm: { ok: boolean; version: string | null }; ntn: { ok: boolean; version: string | null } }
export type Installed = Record<string, { version: string; at: string; copy: { id: string; name: string } | null; definitionId: string | null }>
export type Copy = { id: string; name: string; path: string; items: string[]; members: string[] }
export type Binding = { key: string; data_source_id: string; title: string; need: string; alternatives: number; property_ids_by_key: Record<string, string> }
export type ItemPlan = { key: string; ok: boolean; bindings: Binding[]; missing: { key: string; database: string; closest: { title: string; missing: string[] } | null }[]; skipped: string[]; copy: { id: string; name: string } | null }
export type Settings = { theme?: "system" | "light" | "dark"; guideSeen?: boolean; catalog: { type: "dir" | "url"; value: string }; publisher: { on: boolean; catalogDir: string; projects: string[] } }
export type ProjectBlock = { key: string; name: string; description: string; icon: Item["icon"]; slash: string; databases: string[] }
export type Project = { dir: string; name: string; sdk: string; blocks: ProjectBlock[] }
export type Progress = { step: "download" | "prepare" | "deploy" | "link" | "place"; status: "run" | "done"; detail?: string }
export type ScanProgress = { stage: string; done?: number; total?: number; count?: number }

export type TemplateUpdate = { id: string; title: string; date: string; template: string; edition: string; summary: string; changes: { database: string; property: string }[]; views?: { database: string; view: string }[] }
export type TemplateRecord = { id: string; updateId: string; title: string; copy: { id: string; name: string }; at: string; undone: string | null }
export type TemplateChange = { kind?: "view"; database: string; property: string; status: "old" | "edited" | "current" | "newer" | "missing"; current: string | null; next: string }
export type TemplateTarget = { id: string; name: string; path: string; state: "ready" | "current" | "newer" | "blocked"; reason: string; notices: string[]; changes: TemplateChange[] }
export type TemplateProgress = { stage?: string; step?: "check" | "backup" | "write" | "done"; done?: number; total?: number }

export type VersionInfo = { id: string; title: string; template: string; edition: string; date: string; summary: string }
export type VersionRecord = { home: { id: string; name: string }; version: string; title: string; startedAt: string; finishedAt: string | null; left: number; undone: string | null }
export type VersionCheck = { home: { id: string; name: string }; homes: { id: string; name: string }[]; counts: { databases: number; columns: number; formulas: number; renames: number; retypes: number; buttons: number }; steps: number; toBuild: number; minutes: number; byHand: ByHand; notes: string[]; buttons: { db: string; column: string }[] }
export type VersionProgress = { phase: "check" | "write" | "signin" | "undo"; done?: number; total?: number; at?: string; seconds?: number }
export type VersionResult = { done: number; total?: number; failed: { what: string; db: string; column?: string; error: string }[] }

export type LeftTask = { id: string; who: "ai" | "browser" | "you"; title: string; where: string; how: string; content: string | null; state: "open" | "done" | "skipped" | "problem"; note: string | null }
export type ByHand = { user: string; expert: string } | null
export type LinkItem = { page: string; pageId: string; what: string; target: string; from?: string | null; blockId?: string; name?: string }
export type LinkCheck = { home: { id: string; name: string }; pages: number; buttons: number; checked: number; missed: number; found: LinkItem[] }
export type LeftList = { reference: string | null; byHand: ByHand; home: { id: string; name: string }; title: string; ai: boolean; tasks: LeftTask[] }
export type AiState = { on: boolean; command: string }

type R<T> = Promise<{ ok: true; value: T } | { ok: false; error: string }>
export type Bridge = {
  info(): R<{ version: string; platform: string; dataDir: string }>
  open(url: string): R<void>
  checkRequirements(): R<Req>
  installCli(): R<Req>
  me(): R<Me | null>
  loginStart(): R<{ url: string; code: string }>
  loginPoll(): R<Me | null>
  logout(): R<boolean>
  getSettings(): R<Settings>
  setSettings(patch: Partial<Settings> | { publisher: Partial<Settings["publisher"]> }): R<Settings>
  pickFolder(title: string): R<string | null>
  pickImages(): R<string[]>
  loadCatalog(): R<Catalog>
  installed(): R<Installed>
  scan(keys: string[], full?: boolean): R<{ copies: Copy[]; complete: boolean; count: number }>
  plan(keys: string[], copyId: string | null): R<ItemPlan[]>
  install(a: { localBuild?: boolean; plans: ItemPlan[]; page: string | null }): R<{ placed: { key: string; url: string | null }[]; installed: Installed }>
  update(keys: string[], localBuild?: boolean): R<{ installed: Installed }>
  remove(key: string): R<Installed>
  makePage(key: string): R<string>
  left(homeId?: string): R<LeftList | null>
  markLeft(homeId: string, id: string, state: "done" | "open"): R<boolean>
  copyLeft(homeId: string): R<number>
  setReference(homeId: string, link: string | null): R<string | null>
  checkLinks(homeId: string, deep: boolean): R<LinkCheck>
  fixLink(homeId: string, item: LinkItem): R<boolean>
  onLinks(fn: (p: { pages?: number; done?: number; total?: number; at?: string }) => void): () => void
  onLeft(fn: () => void): () => void
  handOver(id: string, homeId: string): R<boolean>
  aiState(): R<AiState>
  setAi(on: boolean): R<AiState>
  copyAi(): R<boolean>
  versions(): R<{ versions: VersionInfo[]; records: VersionRecord[] }>
  checkVersion(id: string, homeId?: string): R<VersionCheck | null>
  runVersion(id: string, homeId: string): R<VersionResult>
  undoVersion(homeId: string): R<VersionResult>
  stopVersion(): R<boolean>
  onVersion(fn: (p: VersionProgress) => void): () => void
  templateUpdates(): R<{ updates: TemplateUpdate[]; history: TemplateRecord[] }>
  findTemplate(id: string): R<TemplateTarget[]>
  applyTemplate(id: string, copyId: string): R<{ record: TemplateRecord; changed: string[] }>
  undoTemplate(recordId: string): R<TemplateRecord>
  onTemplate(fn: (p: TemplateProgress) => void): () => void
  inspectProject(dir: string): R<Project>
  publish(a: { projectDir: string; key: string; listing: Record<string, unknown> }): R<Item>
  updateListing(a: { key: string; patch: Partial<Item> }): R<Item>
  onLog(fn: (line: string) => void): () => void
  onScan(fn: (p: ScanProgress) => void): () => void
  onInstall(fn: (p: Progress) => void): () => void
  pathForFile?(file: File): string
  mediaUrl(rel: string): string
}

/** Unwraps a bridge call: returns the value or throws the error message. */
export async function call<T>(p: R<T>): Promise<T> {
  const r = await p
  if (!r.ok) throw new Error(r.error)
  return r.value
}

// ---------------- mock (browser preview only) ----------------
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value })
function mock(): Bridge {
  const listeners: Record<string, ((p: any) => void)[]> = { log: [], scan: [], install: [], tpl: [], ver: [], left: [], links: [] }
  const emit = (ch: string, p: unknown) => listeners[ch].forEach((f) => f(p))
  const sub = (ch: string) => (fn: (p: any) => void) => { listeners[ch].push(fn); return () => { listeners[ch] = listeners[ch].filter((x) => x !== fn) } }
  const q = new URLSearchParams(location.search)
  let signedIn = q.get("signed") !== "0"
  const plan: Plan = q.get("plan") === "free"
    ? { ok: false, reason: "This workspace isn't on a Business or Enterprise plan. Custom blocks need one of those plans.", workers: "not_eligible", customBlocks: "enabled", role: "owner" }
    : { ok: true, reason: "", workers: "enabled", customBlocks: "enabled", role: "owner" }
  const meV: Me = { workspaceId: "ws-demo", workspaceName: "My Notion", userName: "Ols", avatar: null, plan }
  let settings: Settings = { guideSeen: q.get("guide") !== "1", catalog: { type: "dir", value: "~/Documents/ols-updates/catalog" }, publisher: { on: q.get("pub") !== "0", catalogDir: "~/Documents/ols-updates/catalog", projects: ["~/Documents/notion custom blocks/fb7-finance", "~/Documents/lucky-spin-packs"] } }
  let history: TemplateRecord[] = [], aiOn = false
  const marks: Record<string, "done" | "open"> = {}
  const mockUpdates = async () => ((await (await fetch("/catalog/updates.json")).json()).updates as (Omit<TemplateUpdate, "changes"> & { changes: { database: string; property: string; expression: string }[] })[])
  let installed: Installed = q.get("installed") === "0" ? {} : { sb7Workout: { version: "0.0.9", at: "2026-12-10T10:00:00Z", copy: { id: "c1", name: "MY SB7" }, definitionId: "d1" } }
  return {
    info: () => ok({ version: "0.1.0", platform: "darwin", dataDir: "~/Library/Application Support/Ols Updates" }),
    open: (url) => { console.info("[preview] would open", url); return ok(undefined) },
    checkRequirements: () => ok({ node: { ok: true, version: "v24.18.0", need: "22 or newer" }, npm: { ok: true, version: "11.16.0" }, ntn: { ok: q.get("cli") !== "0", version: q.get("cli") === "0" ? null : "0.23.38" } }),
    installCli: async () => { for (const l of ["Downloading ntn…", "Installing to ~/.local/bin", "Done"]) { emit("log", l); await wait(500) } return ok({ node: { ok: true, version: "v24.18.0", need: "22 or newer" }, npm: { ok: true, version: "11.16.0" }, ntn: { ok: true, version: "0.23.38" } }) },
    me: () => ok(signedIn ? meV : null),
    loginStart: () => ok({ url: "https://app.notion.com/workers/cli-login?verificationCode=LYR-AK2", code: "LYR-AK2" }),
    loginPoll: async () => { await wait(2500); signedIn = true; return ok(meV) },
    logout: () => { signedIn = false; return ok(true) },
    getSettings: () => ok(settings),
    setSettings: (patch: any) => { settings = { ...settings, ...patch, publisher: { ...settings.publisher, ...(patch.publisher ?? {}) } }; return ok(settings) },
    pickFolder: () => ok("~/Documents/new-block-project"),
    pickImages: () => ok([]),
    loadCatalog: async () => { const r = await fetch("/catalog/catalog.json").catch(() => null); const c = r?.ok ? await r.json() : { schema: 1, name: "OLSSU", updated: null, items: [] }; return { ok: true as const, value: { ...c, source: settings.catalog } } },
    installed: () => ok(installed),
    scan: async (keys) => {
      for (let i = 1; i <= 6; i++) { emit("scan", { stage: "search", done: i, total: 6 }); await wait(220) }
      for (let i = 1; i <= 14; i++) { emit("scan", { stage: "columns", done: i, total: 14 }); await wait(70) }
      const copies: Copy[] = [
        { id: "c1", name: "MY SB7", path: "MY SB7", items: keys, members: [] },
        { id: "c2", name: "SB7 Purple", path: "SB7 Ultra / SB7 Purple", items: keys.filter((k) => k === "sb7Workout"), members: [] },
      ]
      return ok({ copies, complete: true, count: 214 })
    },
    plan: async (keys, copyId) => {
      const cat = (await (await fetch("/catalog/catalog.json")).json()) as Catalog
      return ok(keys.map((k) => {
        const it = cat.items.find((i) => i.key === k)!
        const dbs = Object.entries(it.definition.dataSources ?? {})
        const bad = copyId === "c2" && k !== "sb7Workout"
        return {
          key: k, ok: !bad, skipped: [], copy: { id: copyId ?? "", name: copyId === "c2" ? "SB7 Purple" : "MY SB7" },
          bindings: bad ? [] : dbs.map(([key, d], i) => ({ key, data_source_id: `ds${i}`, title: `${d.name} - SB7OLS`, need: d.name, alternatives: i === 1 ? 1 : 0, property_ids_by_key: {} })),
          missing: bad ? [{ key: dbs[0][0], database: dbs[0][1].name, closest: { title: `${dbs[0][1].name} (old)`, missing: ["Next Due", "Pulse"] } }] : [],
        }
      }))
    },
    install: async ({ plans, page }) => {
      const steps: Progress["step"][] = ["download", "prepare", "deploy", "link", ...(page ? (["place"] as const) : [])]
      for (const s of steps) { emit("install", { step: s, status: "run", detail: s === "deploy" ? "Uploading custom block bundles…" : "" }); await wait(s === "deploy" ? 1800 : 700); emit("install", { step: s, status: "done" }) }
      for (const p of plans) installed = { ...installed, [p.key]: { version: "0.1.0", at: new Date().toISOString(), copy: p.copy, definitionId: "x" } }
      return ok({ placed: page ? plans.map((p) => ({ key: p.key, url: "https://app.notion.com/p/demo" })) : [], installed })
    },
    update: async (keys) => {
      for (const s of ["download", "prepare", "deploy", "link"] as const) { emit("install", { step: s, status: "run" }); await wait(600); emit("install", { step: s, status: "done" }) }
      for (const k of keys) installed = { ...installed, [k]: { ...installed[k], version: "0.1.0" } }
      return ok({ installed })
    },
    remove: async (key) => { await wait(1200); const n = { ...installed }; delete n[key]; installed = n; return ok(installed) },
    makePage: async () => { await wait(900); return ok("https://app.notion.com/p/demo") },
    left: async () => { const t = (await (await fetch("/catalog/versions/sb7-7.2-tasks.json")).json()).tasks; return ok({ home: { id: "demo", name: "SB7 Demo" }, title: "SB7.2", ai: false, reference: null, byHand: { user: "about a week", expert: "a full day" }, tasks: t.map((x: any, i: number) => ({ ...x, content: x.content ?? null, state: marks[x.id] ?? (i === 1 ? "problem" : "open"), note: i === 1 ? "I couldn't find a page named Podcasts in Gather." : null })) }) },
    markLeft: async (_h, id, s) => { marks[id] = s; return ok(true) },
    copyLeft: () => ok(5000),
    setReference: (_h, l) => ok(l),
    checkLinks: async (_h, deep) => { for (let i = 1; i < 8; i++) { emit("links", deep && i > 4 ? { done: i * 60, total: 481, at: "Tarkiz" } : { pages: i * 28 }); await wait(250) } return ok({ home: { id: "demo", name: "SB7 Demo" }, pages: 207, buttons: 481, checked: deep ? 481 : 0, missed: 0, found: deep ? [{ page: "TARKIZ", pageId: "p", blockId: "b", what: "button", name: "Main Dashboard", target: "MY SB7" }] : [] }) },
    fixLink: async () => { await wait(1200); return ok(true) },
    onLinks: sub("links"),
    onLeft: sub("left"),
    handOver: async () => { await wait(800); return ok(true) },
    aiState: () => ok({ on: aiOn, command: 'claude mcp add --transport http olssu http://127.0.0.1:47613/mcp --header "Authorization: Bearer abc123"' }),
    setAi: (on) => { aiOn = on; return ok({ on, command: 'claude mcp add --transport http olssu http://127.0.0.1:47613/mcp --header "Authorization: Bearer abc123"' }) },
    copyAi: () => ok(true),
    versions: async () => ok({ versions: (await (await fetch("/catalog/updates.json")).json()).versions, records: q.get("part") ? [{ home: { id: "demo", name: "SB7 Demo" }, version: "sb7-7.2", title: "SB7.2", startedAt: "2026-12-20T09:00:00Z", finishedAt: null, left: 174, undone: null }] : [] }),
    checkVersion: async () => { await wait(900); return ok({ home: { id: "demo", name: "SB7 Demo" }, homes: [{ id: "demo", name: "SB7 Demo" }], counts: { databases: 7, columns: 353, formulas: 72, renames: 5, retypes: 2, buttons: 17 }, steps: 446, toBuild: 14, minutes: 50, byHand: { user: "about a week", expert: "a full day" }, notes: [], buttons: [{ db: "Good Habits", column: "Streak Shield" }, { db: "Projects", column: "Deep Work" }, { db: "Articles", column: "Collect" }, { db: "Articles", column: "Review" }, { db: "Lucky Spin", column: "Spin" }, { db: "Yearly Grind", column: "Claim Tokens" }] }) },
    runVersion: async () => { emit("ver", { phase: "signin", done: 120, total: 442 }); await wait(1800); for (let i = 130; i <= 442; i += 26) { emit("ver", { phase: "write", done: i, total: 442, at: "Yearly Grind → Goal Progress" }); await wait(250) } return ok({ done: 442, total: 442, failed: [] }) },
    undoVersion: async () => { await wait(1500); return ok({ done: 442, failed: [] }) },
    stopVersion: async () => ok(true),
    onVersion: sub("ver"),
    templateUpdates: async () => ok({ updates: await mockUpdates(), history }),
    findTemplate: async (id) => {
      for (let i = 1; i <= 12; i++) { emit("tpl", { stage: "columns", done: i, total: 12 }); await wait(60) }
      const u = (await mockUpdates()).find((x) => x.id === id)!
      const now = history.some((h) => h.updateId === id && !h.undone)
      return ok([{ id: "demo", name: "SB7 Demo", path: "SB7 Demo", state: now ? "current" as const : "ready" as const, reason: "", notices: now ? [] : ["This copy counts claimed companion tokens in an older way."], changes: u.changes.map((c, i) => ({ database: c.database === "ranks" ? "Ranks -SB70" : "Character - SB70", property: c.property, status: now ? "current" as const : i === 1 ? "edited" as const : "old" as const, current: c.expression.replace(/ \+ if\(empty\([^\n]*Tide Gems[^\n]*/g, ","), next: c.expression })) }])
    },
    applyTemplate: async (id) => {
      for (const step of ["check", "backup", "write", "done"] as const) { emit("tpl", { step }); await wait(700) }
      const u = (await mockUpdates()).find((x) => x.id === id)!
      const record: TemplateRecord = { id: String(Date.now()), updateId: id, title: u.title, copy: { id: "demo", name: "SB7 Demo" }, at: new Date().toISOString(), undone: null }
      history = [record, ...history]
      return ok({ record, changed: u.changes.map((c) => c.property) })
    },
    undoTemplate: async (rid) => { await wait(900); history = history.map((h) => (h.id === rid ? { ...h, undone: new Date().toISOString() } : h)); return ok(history.find((h) => h.id === rid)!) },
    onTemplate: sub("tpl"),
    inspectProject: async (dir) => {
      const cat = (await (await fetch("/catalog/catalog.json")).json()) as Catalog
      const pick = dir.includes("fb7") ? cat.items.filter((i) => i.template === "FB7") : cat.items.filter((i) => i.template !== "FB7")
      return ok({ dir, name: dir.split("/").pop() ?? dir, sdk: "0.9.15", blocks: pick.map((i) => ({ key: i.key, name: i.name, description: i.summary, icon: i.icon, slash: i.slash, databases: Object.values(i.definition.dataSources ?? {}).map((d) => d.name) })) })
    },
    publish: async ({ key }) => {
      for (const l of ["Building…", "vite v8 building for production…", "✓ built in 0.3s", "Packing…", "Copying images…", "Published"]) { emit("log", l); await wait(450) }
      const cat = (await (await fetch("/catalog/catalog.json")).json()) as Catalog
      return ok(cat.items.find((i) => i.key === key)!)
    },
    updateListing: async ({ key, patch }) => { const cat = (await (await fetch("/catalog/catalog.json")).json()) as Catalog; return ok({ ...cat.items.find((i) => i.key === key)!, ...patch }) },
    onLog: sub("log"), onScan: sub("scan"), onInstall: sub("install"),
    mediaUrl: (rel) => (rel.startsWith("/") || rel.startsWith("~") ? "" : `/catalog/${rel}`),
  }
}

export const ols: Bridge = (window as any).ols ?? mock()
export const isMock = !(window as any).ols
