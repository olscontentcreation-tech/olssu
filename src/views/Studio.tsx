import { useEffect, useMemo, useRef, useState } from "react"
import { useApp } from "../App"
import { call, isMock, ols, type Item, type Kind, type Project, type ProjectBlock } from "../bridge"
import { Button, Cover, Empty, I, Seg, Spinner, Tag, kindIcon, kindLabel, templateTone } from "../ui"

const bump = (v: string, part: "patch" | "minor" | "major") => {
  const [a, b, c] = (v || "0.0.0").split(".").map((x) => Number(x) || 0)
  return part === "major" ? `${a + 1}.0.0` : part === "patch" ? `${a}.${b}.${c + 1}` : `${a}.${b + 1}.0`
}

type Draft = { name: string; kind: Kind; template: string; summary: string; description: string; notes: string; images: string[]; cover: string | null; part: "patch" | "minor" | "major"; changes: string }

export function Studio() {
  const { settings, setSettings, catalog, reload, toast, go } = useApp()
  const [projects, setProjects] = useState<Record<string, Project | "loading" | { error: string }>>({})
  const [sel, setSel] = useState<{ dir: string; block: ProjectBlock } | null>(null)
  const dirs = settings?.publisher.projects ?? []

  const inspect = async (dir: string) => {
    setProjects((p) => ({ ...p, [dir]: "loading" }))
    try { const pr = await call(ols.inspectProject(dir)); setProjects((p) => ({ ...p, [dir]: pr })) }
    catch (e) { setProjects((p) => ({ ...p, [dir]: { error: (e as Error).message } })) }
  }
  useEffect(() => { for (const d of dirs) if (!projects[d]) inspect(d) }, [dirs.join("|")]) // eslint-disable-line react-hooks/exhaustive-deps

  const addProject = async () => {
    const dir = await call(ols.pickFolder("Choose a worker project folder"))
    if (!dir || dirs.includes(dir)) return
    setSettings(await call(ols.setSettings({ publisher: { projects: [...dirs, dir] } })))
  }
  const removeProject = async (dir: string) => {
    setSettings(await call(ols.setSettings({ publisher: { projects: dirs.filter((d) => d !== dir) } })))
    if (sel?.dir === dir) setSel(null)
  }

  if (!settings?.publisher.catalogDir) {
    return (
      <div className="page">
        <header className="head"><div><h1>Studio</h1><p>Build your blocks and add them to the catalog.</p></div></header>
        <Empty icon={I.folder(22)} title="Choose a catalog folder first" action={<Button kind="primary" onClick={() => go({ view: "settings" })}>Open settings</Button>}>It holds catalog.json, the images and the packages. Later it becomes your GitHub repo.</Empty>
      </div>
    )
  }

  return (
    <div className="studio">
      <aside className="studio-side">
        <div className="studio-side-head"><b>Projects</b><button className="icon-btn" title="Add a worker project" onClick={addProject}>{I.plus(15)}</button></div>
        {dirs.length === 0 && <p className="muted small pad">Add the folder of a worker project (like fb7-finance) to publish its blocks.</p>}
        {dirs.map((dir) => {
          const p = projects[dir]
          return (
            <div key={dir} className="proj">
              <div className="proj-head" title={dir}>
                {I.folder(14)}<span>{typeof p === "object" && "name" in p ? p.name : dir.split("/").pop()}</span>
                {p === "loading" ? <Spinner size={12} /> : <button className="icon-btn xs" title="Rebuild and refresh" onClick={() => inspect(dir)}>{I.updates(12)}</button>}
                <button className="icon-btn xs" title="Remove from Studio" onClick={() => removeProject(dir)}>{I.x(12)}</button>
              </div>
              {typeof p === "object" && "error" in p && <p className="proj-err">{p.error}</p>}
              {typeof p === "object" && "blocks" in p && p.blocks.map((b) => {
                const inCat = catalog?.items.find((i) => i.key === b.key)
                return (
                  <button key={b.key} className={`proj-block ${sel?.block.key === b.key ? "on" : ""}`} onClick={() => setSel({ dir, block: b })}>
                    <span className="pb-ic">{b.icon?.emoji ?? "▣"}</span>
                    <span className="pb-t"><b>{b.name}</b><small>{inCat ? `v${inCat.version} in catalog` : "Not published"}</small></span>
                    {inCat && <i className="dot ok" />}
                  </button>
                )
              })}
            </div>
          )
        })}
      </aside>
      <section className="studio-main">
        {sel ? <Editor key={sel.block.key} dir={sel.dir} block={sel.block} existing={catalog?.items.find((i) => i.key === sel.block.key) ?? null} onPublished={async () => { await reload() }} toast={toast} />
          : <Empty icon={I.studio(22)} title="Pick a block to publish">Each block in your projects shows on the left. Publishing builds it, packs it, and adds it to your catalog with its images and notes.</Empty>}
      </section>
    </div>
  )
}

function Editor({ dir, block, existing, onPublished, toast }: { dir: string; block: ProjectBlock; existing: Item | null; onPublished: () => Promise<void>; toast: (t: string, tone?: "ok" | "err") => void }) {
  const [d, setD] = useState<Draft>({
    name: existing?.name ?? block.name, kind: existing?.kind ?? "block", template: existing?.template ?? "",
    summary: existing?.summary ?? block.description, description: existing?.description ?? "", notes: existing?.notes ?? "",
    images: existing?.images ?? [], cover: existing?.cover ?? null, part: existing ? "minor" : "minor", changes: "",
  })
  const [busy, setBusy] = useState<"" | "publish" | "save">("")
  const [log, setLog] = useState<string[]>([])
  const [drag, setDrag] = useState(false)
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const logRef = useRef<HTMLDivElement>(null)
  useEffect(() => ols.onLog((l) => setLog((x) => [...x.slice(-200), l])), [])
  useEffect(() => { logRef.current?.scrollTo({ top: 1e9 }) }, [log])

  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const version = existing ? bump(existing.version, d.part) : "0.1.0"
  const imgUrl = (src: string) => previews[src] ?? ols.mediaUrl(src)

  const addFiles = (files: FileList | File[]) => {
    const add: string[] = []
    const prev: Record<string, string> = {}
    for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/")) continue
      const p = ols.pathForFile?.(f) || `/mock/${f.name}`
      add.push(p)
      if (isMock) prev[p] = URL.createObjectURL(f)
    }
    if (!add.length) return
    setPreviews((x) => ({ ...x, ...prev }))
    setD((x) => ({ ...x, images: [...x.images, ...add], cover: x.cover ?? add[0] }))
  }
  const pick = async () => { const files = await call(ols.pickImages()); if (files.length) setD((x) => ({ ...x, images: [...x.images, ...files], cover: x.cover ?? files[0] })) }
  const move = (i: number, by: number) => setD((x) => { const a = [...x.images]; const j = i + by; if (j < 0 || j >= a.length) return x; [a[i], a[j]] = [a[j], a[i]]; return { ...x, images: a } })
  const drop = (src: string) => setD((x) => ({ ...x, images: x.images.filter((i) => i !== src), cover: x.cover === src ? x.images.find((i) => i !== src) ?? null : x.cover }))

  const listing = () => ({ name: d.name, kind: d.kind, template: d.template.trim(), summary: d.summary, description: d.description, notes: d.notes, images: d.images, cover: d.cover })
  const publish = async () => {
    setBusy("publish"); setLog([])
    try {
      const it = await call(ols.publish({ projectDir: dir, key: block.key, listing: { ...listing(), version, changes: d.changes.trim() || (existing ? "Improvements" : "First release") } }))
      await onPublished()
      set({ images: it.images, cover: it.cover, changes: "" })
      toast(`${it.name} ${it.version} published to the catalog`, "ok")
    } catch (e) { toast((e as Error).message, "err") }
    finally { setBusy("") }
  }
  const saveListing = async () => {
    setBusy("save")
    try { const it = await call(ols.updateListing({ key: block.key, patch: listing() as Partial<Item> })); await onPublished(); set({ images: it.images, cover: it.cover }); toast("Listing saved", "ok") }
    catch (e) { toast((e as Error).message, "err") }
    finally { setBusy("") }
  }

  const preview = useMemo(() => ({ ...listing(), icon: block.icon, cover: d.cover, images: d.images }), [d, block.icon]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="editor">
      <div className="editor-form">
        <header className="editor-head">
          <span className="item-icon sm">{block.icon?.emoji ?? kindIcon(d.kind, 18)}</span>
          <div><h2>{block.name}</h2><small className="muted">{block.key}{block.slash ? ` · /${block.slash}` : ""} · {block.databases.length} databases</small></div>
        </header>

        <div className="form-grid">
          <label className="fld"><span>Type</span>
            <Seg small value={d.kind} options={[["block", <>{I.block(13)} Block</>], ["page", <>{I.page(13)} Page</>], ["view", <>{I.view(13)} View</>]]} onChange={(k) => set({ kind: k })} />
          </label>
          <label className="fld"><span>Template</span>
            <div className="tpl">
              <input className="input" value={d.template} placeholder="SB7, FB7…" onChange={(e) => set({ template: e.target.value })} />
              {["SB7", "FB7", "CB4"].map((t) => <button key={t} type="button" className={`mini-chip ${templateTone(t)} ${d.template === t ? "on" : ""}`} onClick={() => set({ template: t })}>{t}</button>)}
            </div>
          </label>
          <label className="fld wide"><span>Name</span><input className="input" value={d.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label className="fld wide"><span>One-line summary</span><input className="input" value={d.summary} maxLength={160} onChange={(e) => set({ summary: e.target.value })} /></label>
          <label className="fld wide"><span>About <em>shown on its page</em></span><textarea className="input" rows={5} value={d.description} placeholder="What it does, what's inside, how people use it." onChange={(e) => set({ description: e.target.value })} /></label>
          <label className="fld wide"><span>Before you install <em>optional</em></span><textarea className="input" rows={3} value={d.notes} placeholder="Anything people should know first: which SB7 version, settings to turn on…" onChange={(e) => set({ notes: e.target.value })} /></label>
        </div>

        <div className="fld wide">
          <span>Images <em>drag to add · first star is the cover</em></span>
          <div className={`drop ${drag ? "on" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files) }}>
            {d.images.map((src, i) => (
              <div key={src} className={`shot ${d.cover === src ? "cover-on" : ""}`}>
                <img src={imgUrl(src)} alt="" draggable={false} />
                <div className="shot-tools">
                  <button title="Use as cover" onClick={() => set({ cover: src })}>★</button>
                  <button title="Move left" onClick={() => move(i, -1)}>{I.left(12)}</button>
                  <button title="Move right" onClick={() => move(i, 1)}>{I.right(12)}</button>
                  <button title="Remove" onClick={() => drop(src)}>{I.x(12)}</button>
                </div>
              </div>
            ))}
            <button className="shot add" onClick={pick}>{I.image(20)}<span>Add images</span></button>
          </div>
        </div>

        <div className="release">
          <div className="release-head">
            <div><span className="lbl">Version</span><div className="ver-big">{existing ? <><s>{existing.version}</s>{I.right(14)}</> : null}<b>{version}</b></div></div>
            {existing && <Seg small value={d.part} options={[["patch", "Fix"], ["minor", "Feature"], ["major", "Big change"]]} onChange={(p) => set({ part: p })} />}
          </div>
          <label className="fld wide"><span>What changed <em>shown as “What's new”</em></span><textarea className="input" rows={3} value={d.changes} placeholder={existing ? "New budget view, faster loading, fixed…" : "First release"} onChange={(e) => set({ changes: e.target.value })} /></label>
          <div className="release-actions">
            {existing && <Button kind="plain" busy={busy === "save"} disabled={!!busy} onClick={saveListing}>Save listing only</Button>}
            <Button kind="primary" size="lg" icon={I.cloud(15)} busy={busy === "publish"} disabled={!!busy || !d.name.trim()} onClick={publish}>Publish {version}</Button>
          </div>
          {(busy === "publish" || log.length > 0) && <div className="console" ref={logRef}>{log.map((l, i) => <div key={i}>{l}</div>)}{busy === "publish" && <div className="cursor">▍</div>}</div>}
        </div>
      </div>

      <aside className="editor-preview">
        <span className="lbl">Preview</span>
        <article className="card static">
          {d.cover && previews[d.cover] ? <div className="cover"><img src={previews[d.cover]} alt="" /></div> : <Cover item={{ ...preview, name: d.name, template: d.template } as Item} />}
          <div className="card-body">
            <div className="card-top">
              <span className="card-icon">{block.icon?.emoji ?? kindIcon(d.kind, 15)}</span>
              <div className="card-t"><b>{d.name || "Untitled"}</b><small>{kindLabel(d.kind)}{block.slash ? ` · /${block.slash}` : ""}</small></div>
            </div>
            <p>{d.summary || "One line about what it does."}</p>
            <div className="card-foot">
              <div className="tags">{d.template && <Tag tone={templateTone(d.template)}>{d.template}</Tag>}<Tag>v{version}</Tag></div>
              <span className="get new">Get</span>
            </div>
          </div>
        </article>
        <p className="muted small">This is how it looks in Discover. Customers see the update in the app, and in the block itself once update notices are added to it.</p>
      </aside>
    </div>
  )
}
