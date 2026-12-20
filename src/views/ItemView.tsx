import { useEffect, useState } from "react"
import { useApp } from "../App"
import { call, ols } from "../bridge"
import { Button, Cover, Empty, I, Tag, ago, kb, kindIcon, kindLabel, newer, templateTone } from "../ui"

export function ItemView({ itemKey }: { itemKey: string }) {
  const { catalog, installed, go, route, install, me, toast } = useApp()
  const item = catalog?.items.find((i) => i.key === itemKey)
  const [shot, setShot] = useState(0)
  const [zoom, setZoom] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!zoom || !item) return
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoom(false)
      if (e.key === "ArrowRight") setShot((s) => (s + 1) % item.images.length)
      if (e.key === "ArrowLeft") setShot((s) => (s - 1 + item.images.length) % item.images.length)
    }
    window.addEventListener("keydown", k)
    return () => window.removeEventListener("keydown", k)
  }, [zoom, item])
  if (!item) return <div className="page"><Empty icon={I.alert(20)} title="This item isn't in the catalog anymore" /></div>

  const inst = installed[item.key]
  const update = inst && newer(item.version, inst.version)
  const from = route.view === "item" ? route.from : "discover"
  const dbs = Object.entries(item.definition.dataSources ?? {})
  const images = item.images.length ? item.images : []

  const makePage = async () => {
    setBusy(true)
    try { const url = await call(ols.makePage(item.key)); toast("Full page created in your workspace", "ok"); ols.open(url) }
    catch (e) { toast((e as Error).message, "err") }
    finally { setBusy(false) }
  }

  return (
    <div className="page item">
      <button className="crumb" onClick={() => go({ view: from } as never)}>{I.back(14)} {from === "installed" ? "Installed" : from === "updates" ? "Updates" : "Discover"}</button>

      <header className="item-head">
        <span className="item-icon">{item.icon?.emoji ?? kindIcon(item.kind, 22)}</span>
        <div className="item-t">
          <h1>{item.name}</h1>
          <p>{item.summary}</p>
          <div className="tags">
            {item.template && <Tag tone={templateTone(item.template)}>{item.template}</Tag>}
            <Tag>{kindIcon(item.kind, 12)} {kindLabel(item.kind)}</Tag>
            {item.slash && <Tag>/{item.slash}</Tag>}
            <Tag>v{item.version}</Tag>
          </div>
        </div>
        <div className="item-actions">
          {!inst && <Button kind="primary" size="lg" icon={I.download(15)} disabled={!me?.plan.ok} title={!me?.plan.ok ? "Needs a Business plan" : undefined} onClick={() => install([item.key])}>Install</Button>}
          {update && <Button kind="primary" size="lg" icon={I.arrowUp(15)} disabled={!me?.plan.ok} onClick={() => install([item.key])}>Update to {item.version}</Button>}
          {inst && !update && <span className="installed-pill">{I.check(13)} Installed · v{inst.version}</span>}
          {inst && <Button kind="plain" icon={I.page(14)} busy={busy} onClick={makePage}>Open as full page</Button>}
        </div>
      </header>

      {images.length > 0 ? (
        <section className="gallery">
          <button className="gallery-main" onClick={() => setZoom(true)} title="View larger">
            <img key={images[shot]} src={ols.mediaUrl(images[shot])} alt="" draggable={false} />
          </button>
          {images.length > 1 && (
            <div className="thumbs">
              {images.map((src, i) => (
                <button key={src} className={i === shot ? "on" : ""} onClick={() => setShot(i)}><img src={ols.mediaUrl(src)} alt="" draggable={false} /></button>
              ))}
            </div>
          )}
        </section>
      ) : (
        <Cover item={item} className="item-cover" />
      )}

      <div className="item-cols">
        <div className="item-main">
          {item.changelog[0] && (
            <section className="block whatsnew">
              <h3>{I.spark(14)} What's new in {item.changelog[0].version}</h3>
              <p className="pre">{item.changelog[0].notes}</p>
              <small className="muted">{ago(item.changelog[0].date)}</small>
            </section>
          )}
          {item.description && <section className="block"><h3>About</h3><p className="pre">{item.description}</p></section>}
          {item.notes && <section className="block callout">{I.info(15)}<div><h3>Before you install</h3><p className="pre">{item.notes}</p></div></section>}
          {item.changelog.length > 1 && (
            <section className="block">
              <h3>Version history</h3>
              <ol className="history">
                {item.changelog.map((c) => <li key={c.version}><b>{c.version}</b><span className="pre">{c.notes}</span><small>{new Date(c.date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</small></li>)}
              </ol>
            </section>
          )}
        </div>
        <aside className="item-side">
          <section className="block">
            <h3>{I.database(14)} Uses {dbs.length} {dbs.length === 1 ? "database" : "databases"}</h3>
            <ul className="dbs">
              {dbs.map(([k, d]) => (
                <li key={k}><b>{d.name}</b><small>{Object.keys(d.properties).length - (item.optional?.[k]?.length ?? 0)} columns needed{item.optional?.[k]?.length ? ` · ${item.optional[k].length} optional` : ""}</small></li>
              ))}
            </ul>
          </section>
          <section className="block facts">
            <div><span>Version</span><b>{item.version}</b></div>
            <div><span>Released</span><b>{ago(item.released)}</b></div>
            <div><span>Size</span><b>{kb(item.package.size)}</b></div>
            {inst?.copy && <div><span>Linked to</span><b>{inst.copy.name}</b></div>}
          </section>
        </aside>
      </div>

      {zoom && images.length > 0 && (
        <div className="lightbox" onClick={() => setZoom(false)}>
          <img src={ols.mediaUrl(images[shot])} alt="" onClick={(e) => e.stopPropagation()} />
          {images.length > 1 && <>
            <button className="lb-nav l" onClick={(e) => { e.stopPropagation(); setShot((shot - 1 + images.length) % images.length) }}>{I.left(20)}</button>
            <button className="lb-nav r" onClick={(e) => { e.stopPropagation(); setShot((shot + 1) % images.length) }}>{I.right(20)}</button>
          </>}
        </div>
      )}
    </div>
  )
}
