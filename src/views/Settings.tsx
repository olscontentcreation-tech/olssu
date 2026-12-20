import { useEffect, useState } from "react"
import { useApp } from "../App"
import { call, ols } from "../bridge"
import { Avatar, Button, I, Seg } from "../ui"

export function SettingsView() {
  const { me, setMe, settings, setSettings, reload, toast } = useApp()
  const [info, setInfo] = useState<{ version: string; dataDir: string } | null>(null)
  const [src, setSrc] = useState(settings?.catalog ?? { type: "url" as const, value: "" })
  useEffect(() => { call(ols.info()).then(setInfo).catch(() => {}) }, [])
  if (!settings || !me) return null

  const saveSettings = async (patch: Parameters<typeof ols.setSettings>[0]) => {
    try { setSettings(await call(ols.setSettings(patch))); await reload() }
    catch (e) { toast((e as Error).message, "err") }
  }
  const chooseCatalogFolder = async () => {
    const dir = await call(ols.pickFolder("Choose your catalog folder"))
    if (dir) await saveSettings({ publisher: { catalogDir: dir } })
  }

  return (
    <div className="page narrow">
      <header className="head"><div><h1>Settings</h1><p>Account, catalog and publishing.</p></div></header>

      <section className="panel">
        <h3>Notion account</h3>
        <div className="acct">
          <Avatar name={me.userName || me.workspaceName} src={me.avatar} size={40} />
          <div className="acct-t"><b>{me.workspaceName}</b><small>{me.userName}{me.plan.role ? ` · ${me.plan.role}` : ""}</small></div>
          <Button kind="plain" size="sm" icon={I.logout(13)} onClick={async () => { await call(ols.logout()); setMe(null) }}>Switch workspace</Button>
        </div>
        {me.plan.ok
          ? <div className="note ok small">{I.check(15)}<div><p>Workers and custom blocks are switched on in this workspace.</p></div></div>
          : <div className="note warn small">{I.alert(15)}<div><p><b>Installing is off.</b> {me.plan.reason}</p></div></div>}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div><h3>Appearance</h3><p className="muted small">Auto follows your computer.</p></div>
          <Seg small value={settings.theme ?? "system"} options={[["system", "Auto"], ["light", "Light"], ["dark", "Dark"]]} onChange={(theme) => saveSettings({ theme })} />
        </div>
      </section>

      <section className="panel">
        <h3>Catalog</h3>
        <p className="muted small">Where OLSSU finds blocks and their updates.</p>
        <Seg small value={src.type} options={[["url", "Online link"], ["dir", "Folder on this Mac"]]} onChange={(t) => setSrc({ type: t, value: "" })} />
        <div className="field-row">
          <input className="input" value={src.value} placeholder={src.type === "url" ? "https://raw.githubusercontent.com/…/main/" : "Choose a folder"} onChange={(e) => setSrc({ ...src, value: e.target.value })} readOnly={src.type === "dir"} />
          {src.type === "dir" && <Button kind="plain" icon={I.folder(14)} onClick={async () => { const d = await call(ols.pickFolder("Choose a catalog folder")); if (d) setSrc({ type: "dir", value: d }) }}>Choose</Button>}
          <Button kind="primary" onClick={() => saveSettings({ catalog: src }).then(() => toast("Catalog saved", "ok"))}>Save</Button>
        </div>
        {!settings.catalog.value && settings.publisher.on && settings.publisher.catalogDir && <small className="muted">Empty: using your Studio catalog folder.</small>}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div><h3>Publisher mode</h3><p className="muted small">Shows Studio, where you build blocks and add them to the catalog. Customers leave this off.</p></div>
          <button className={`switch ${settings.publisher.on ? "on" : ""}`} onClick={() => saveSettings({ publisher: { on: !settings.publisher.on } })} aria-pressed={settings.publisher.on}><i /></button>
        </div>
        {settings.publisher.on && (
          <>
            <div className="field-row">
              <input className="input" readOnly value={settings.publisher.catalogDir} placeholder="Catalog folder (this becomes your GitHub repo)" />
              <Button kind="plain" icon={I.folder(14)} onClick={chooseCatalogFolder}>Choose</Button>
            </div>
            <div className="github">
              <span className="gh-ic">{I.github(18)}</span>
              <div><b>GitHub</b><small>Push the catalog to a public repo so customers get updates. Not connected yet.</small></div>
              <Button kind="plain" size="sm" disabled>Connect</Button>
            </div>
          </>
        )}
      </section>

      <section className="panel about">
        <span className="brand-mark">{I.logo(16)}</span>
        <div><b>OLSSU</b><small>Ols Systems Updates · Version {info?.version ?? "…"}</small></div>
      </section>
    </div>
  )
}
