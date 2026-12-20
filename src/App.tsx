import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { call, isMock, ols, type Catalog, type Installed, type Item, type Me, type Settings } from "./bridge"
import { Avatar, I, Spinner, newer } from "./ui"
import { Onboarding } from "./views/Onboarding"
import { Discover } from "./views/Discover"
import { ItemView } from "./views/ItemView"
import { InstalledView } from "./views/Installed"
import { Studio } from "./views/Studio"
import { SettingsView } from "./views/Settings"
import { InstallFlow } from "./views/InstallFlow"
import { GuideButton, GuideView } from "./views/Guide"

export type Route = { view: "discover" | "installed" | "updates" | "studio" | "settings" } | { view: "item"; key: string; from: string }

type Ctx = {
  me: Me | null
  setMe: (m: Me | null) => void
  catalog: Catalog | null
  installed: Installed
  settings: Settings | null
  reload: () => Promise<void>
  setInstalled: (i: Installed) => void
  setSettings: (s: Settings) => void
  route: Route
  go: (r: Route) => void
  toast: (text: string, tone?: "ok" | "err") => void
  install: (keys: string[]) => void
  updates: Item[]
  guide: (id: string) => void
}
const AppCtx = createContext<Ctx>(null as unknown as Ctx)
export const useApp = () => useContext(AppCtx)

export function App() {
  const [booting, setBooting] = useState(true)
  const [me, setMe] = useState<Me | null>(null)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [installed, setInstalled] = useState<Installed>({})
  const [settings, setSettings] = useState<Settings | null>(null)
  const [route, setRoute] = useState<Route>({ view: "discover" })
  const [toastState, setToast] = useState<{ text: string; tone?: string; k: number } | null>(null)
  const [installing, setInstalling] = useState<string[] | null>(null)
  const [skipPlan, setSkipPlan] = useState(false)
  const [guiding, setGuiding] = useState<string | null>(null)
  const [toured, setToured] = useState(false)

  const toast = useCallback((text: string, tone?: "ok" | "err") => setToast({ text, tone, k: Date.now() }), [])
  useEffect(() => { if (!toastState) return; const t = setTimeout(() => setToast(null), 3600); return () => clearTimeout(t) }, [toastState])

  const reload = useCallback(async () => {
    const [c, i, s] = await Promise.all([call(ols.loadCatalog()), call(ols.installed()), call(ols.getSettings())])
    setCatalog(c); setInstalled(i); setSettings(s)
  }, [])

  useEffect(() => {
    ;(async () => {
      try {
        const [m] = await Promise.all([call(ols.me()).catch(() => null), reload()])
        setMe(m)
      } catch (e) { toast((e as Error).message, "err") }
      finally { setBooting(false) }
    })()
  }, [reload, toast])

  const updates = useMemo(() => (catalog?.items ?? []).filter((it) => installed[it.key] && newer(it.version, installed[it.key].version)), [catalog, installed])
  const go = useCallback((r: Route) => { setRoute(r); document.querySelector(".main")?.scrollTo({ top: 0 }) }, [])
  const ctx: Ctx = { me, setMe, catalog, installed, settings, reload, setInstalled, setSettings, route, go, toast, install: setInstalling, updates, guide: setGuiding }

  if (booting) return <div className="boot"><span className="boot-logo">{I.logo(28)}</span><Spinner size={18} /></div>
  if (!me || (!me.plan.ok && !skipPlan)) {
    return (
      <AppCtx.Provider value={ctx}>
        <Onboarding onDone={() => setSkipPlan(true)} />
        {toastState && <div key={toastState.k} className={`toast ${toastState.tone ?? ""}`}>{toastState.text}</div>}
      </AppCtx.Provider>
    )
  }

  const nav: [Route["view"], string, ReactNode, number?][] = [
    ["discover", "Discover", I.discover(17)],
    ["installed", "Installed", I.installed(17), Object.keys(installed).length || undefined],
    ["updates", "Updates", I.updates(17), updates.length || undefined],
  ]
  if (settings?.publisher.on) nav.push(["studio", "Studio", I.studio(17)])
  const current = route.view === "item" ? route.from : route.view

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <aside className="side">
          <div className="side-drag" />
          <div className="brand"><span className="brand-mark">{I.logo(20)}</span><span className="brand-t"><b>OLSSU</b><small>Ols Systems Updates</small></span><GuideButton /></div>
          <nav className="nav">
            {nav.map(([v, label, icon, n]) => (
              <button key={v} className={current === v ? "on" : ""} onClick={() => go({ view: v } as Route)}>
                {icon}<span>{label}</span>{n ? <em className={v === "updates" ? "hot" : ""}>{n}</em> : null}
              </button>
            ))}
          </nav>
          <div className="side-foot">
            {!me.plan.ok && (
              <button className="plan-warn" onClick={() => go({ view: "settings" })}>{I.alert(14)}<span>Blocks need a Business plan</span></button>
            )}
            <button className={`ws ${current === "settings" ? "on" : ""}`} onClick={() => go({ view: "settings" })} title="Account and settings">
              <Avatar name={me.userName || me.workspaceName} src={me.avatar} />
              <span className="ws-t"><b>{me.workspaceName}</b><small><i className={me.plan.ok ? "dot ok" : "dot warn"} />{me.plan.ok ? "Ready" : "Template updates only"}</small></span>
              {I.settings(15)}
            </button>
          </div>
        </aside>
        <main className="main">
          <div className="main-drag" />
          {isMock && <div className="mock-note">Browser preview with sample Notion data. Open the app for the real thing.</div>}
          <div className="view" key={route.view === "item" ? `item-${route.key}` : route.view}>
            {route.view === "item" ? <ItemView itemKey={route.key} />
              : route.view === "installed" ? <InstalledView mode="installed" />
              : route.view === "updates" ? <InstalledView mode="updates" />
              : route.view === "studio" ? <Studio />
              : route.view === "settings" ? <SettingsView />
              : <Discover />}
          </div>
        </main>
      </div>
      {/* The tour plays by itself once, the first time somebody opens the app. */}
      {guiding ? <GuideView key={guiding} id={guiding} onClose={() => setGuiding(null)} /> : settings && !settings.guideSeen && !toured && <GuideView id="tour" first onClose={() => setToured(true)} />}
      {installing && <InstallFlow keys={installing} onClose={() => setInstalling(null)} />}
      {toastState && <div key={toastState.k} className={`toast ${toastState.tone ?? ""}`}>{toastState.tone === "ok" && I.check(14)}{toastState.text}</div>}
    </AppCtx.Provider>
  )
}
