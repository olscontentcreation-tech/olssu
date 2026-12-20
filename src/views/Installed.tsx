import { useState } from "react"
import { useApp } from "../App"
import { call, ols } from "../bridge"
import { VersionUpdates } from "./VersionUpdate"
import { TemplateUpdates } from "./TemplateUpdates"
import { Button, Cover, Empty, I, Sheet, Tag, ago, kindLabel, newer, templateTone } from "../ui"

export function InstalledView({ mode }: { mode: "installed" | "updates" }) {
  const { catalog, installed, setInstalled, go, install, updates, toast, me } = useApp()
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const keys = mode === "updates" ? updates.map((u) => u.key) : Object.keys(installed)
  const rows = keys.map((k) => ({ key: k, rec: installed[k], item: catalog?.items.find((i) => i.key === k) ?? null }))

  const remove = async () => {
    if (!removing) return
    setBusy(true)
    try { setInstalled(await call(ols.remove(removing))); toast("Removed from your workspace", "ok"); setRemoving(null) }
    catch (e) { toast((e as Error).message, "err") }
    finally { setBusy(false) }
  }
  const removingName = rows.find((r) => r.key === removing)?.item?.name ?? removing

  return (
    <div className="page">
      <header className="head">
        <div>
          <h1>{mode === "updates" ? "Updates" : "Installed"}</h1>
          <p>{mode === "updates" ? "New versions of your template and blocks" : `In ${me?.workspaceName}`}</p>
        </div>
        {mode === "updates" && updates.length > 1 && <Button kind="primary" icon={I.arrowUp(14)} disabled={!me?.plan.ok} onClick={() => install(updates.map((u) => u.key))}>Update all</Button>}
      </header>

      {mode === "updates" && <VersionUpdates />}
      {mode === "updates" && <TemplateUpdates />}
      {mode === "updates" && <h2 className="tpl-h">Blocks</h2>}

      {rows.length === 0 ? (
        mode === "updates"
          ? <Empty icon={I.check(22)} title="Your blocks are up to date">New versions show up here, and in the block itself, as soon as they're published.</Empty>
          : <Empty icon={I.installed(22)} title="Nothing installed yet" action={<Button kind="primary" onClick={() => go({ view: "discover" })}>Browse Discover</Button>}>Pick a block in Discover to add it to your workspace.</Empty>
      ) : (
        <div className="rows">
          {rows.map(({ key, rec, item }, i) => {
            const hasUpdate = item && newer(item.version, rec.version)
            return (
              <div key={key} className="row-card" style={{ animationDelay: `${i * 40}ms` }}>
                {item ? <Cover item={item} className="thumb" /> : <div className="cover empty thumb"><span className="cover-mark">?</span></div>}
                <button className="row-t" onClick={() => item && go({ view: "item", key, from: mode })}>
                  <b>{item?.name ?? key}</b>
                  <small>{item ? kindLabel(item.kind) : "No longer in the catalog"}{rec.copy ? ` · linked to ${rec.copy.name}` : ""} · installed {ago(rec.at)}</small>
                  {mode === "updates" && item?.changelog[0] && <p className="pre">{item.changelog[0].notes}</p>}
                </button>
                <div className="row-meta">
                  {item?.template && <Tag tone={templateTone(item.template)}>{item.template}</Tag>}
                  <span className="ver">{hasUpdate ? <><s>v{rec.version}</s> {I.right(11)} <b>v{item!.version}</b></> : <>v{rec.version}</>}</span>
                </div>
                <div className="row-actions">
                  {hasUpdate && <Button kind="primary" size="sm" icon={I.arrowUp(13)} disabled={!me?.plan.ok} onClick={() => install([key])}>Update</Button>}
                  {mode === "installed" && <button className="icon-btn" title="Remove" onClick={() => setRemoving(key)}>{I.trash(15)}</button>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {removing && (
        <Sheet title={`Remove ${removingName}?`} onClose={busy ? undefined : () => setRemoving(null)}
          foot={<><Button kind="ghost" onClick={() => setRemoving(null)} disabled={busy}>Cancel</Button><Button kind="danger" busy={busy} icon={I.trash(14)} onClick={remove}>Remove</Button></>}>
          <p className="muted">It's removed from {me?.workspaceName}. Pages where you added it keep their content, but the block stops working there. Your databases aren't touched. You can install it again anytime.</p>
        </Sheet>
      )}
    </div>
  )
}
