import { useEffect, useMemo, useState } from "react"
import { useApp } from "../App"
import { call, ols, type Copy, type ItemPlan, type Progress, type ScanProgress } from "../bridge"
import { Button, I, Seg, Sheet, Spinner, newer } from "../ui"

type Stage = "scan" | "copy" | "review" | "run" | "done" | "error"
const STEPS: [Progress["step"], string, string][] = [
  ["download", "Download", "Getting the latest build"],
  ["prepare", "Prepare", "Getting Notion's worker tools"],
  ["deploy", "Deploy", "Uploading to your workspace"],
  ["link", "Link", "Connecting your databases"],
  ["place", "Place", "Adding it to your page"],
]

export function InstallFlow({ keys, onClose }: { keys: string[]; onClose: () => void }) {
  const { catalog, installed, setInstalled, me, toast, go } = useApp()
  const items = (catalog?.items ?? []).filter((i) => keys.includes(i.key))
  const isUpdate = items.length > 0 && items.every((i) => installed[i.key] && newer(i.version, installed[i.key].version))
  const [stage, setStage] = useState<Stage>(isUpdate ? "review" : "scan")
  const [scanP, setScanP] = useState<ScanProgress | null>(null)
  const [copies, setCopies] = useState<Copy[]>([])
  const [copy, setCopy] = useState<string | null>(null)
  const [plans, setPlans] = useState<ItemPlan[]>([])
  const [place, setPlace] = useState<"none" | "page" | "full">("full")
  const [pageLink, setPageLink] = useState("")
  const [steps, setSteps] = useState<Record<string, { status: string; detail?: string }>>({})
  const [error, setError] = useState("")
  const [result, setResult] = useState<{ url: string | null } | null>(null)
  const [complete, setComplete] = useState(true)

  useEffect(() => ols.onScan(setScanP), [])
  useEffect(() => ols.onInstall((p) => setSteps((s) => ({ ...s, [p.step]: { status: p.status, detail: p.detail ?? s[p.step]?.detail } }))), [])

  const scan = async (full = false) => {
    setStage("scan"); setScanP(null)
    try {
      const r = await call(ols.scan(keys, full))
      setComplete(r.complete)
      const usable = r.copies.filter((c) => keys.some((k) => c.items.includes(k)))
      setCopies(r.copies)
      if (usable.length === 1) { await pick(usable[0].id); return }
      if (!usable.length) { await pick(r.copies[0]?.id ?? null); return }
      setCopy(usable[0].id)
      setStage("copy")
    } catch (e) { setError((e as Error).message); setStage("error") }
  }
  const pick = async (id: string | null) => {
    setCopy(id)
    try { setPlans(await call(ols.plan(keys, id))); setStage("review") }
    catch (e) { setError((e as Error).message); setStage("error") }
  }
  useEffect(() => { if (!isUpdate) scan() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const ready = isUpdate || (plans.length > 0 && plans.every((p) => p.ok))
  const canBuildHere = error.startsWith("Deployment failed (Notion build")
  const run = async (localBuild = false) => {
    setError("")
    setStage("run"); setSteps({})
    try {
      if (isUpdate) {
        const r = await call(ols.update(keys, localBuild))
        setInstalled(r.installed)
        setResult({ url: null })
      } else {
        const page = place === "page" ? pageLink.trim() || null : null
        const r = await call(ols.install({ plans, page, localBuild }))
        setInstalled(r.installed)
        let url = r.placed[0]?.url ?? null
        if (place === "full") { setSteps((s) => ({ ...s, place: { status: "run", detail: "Making a full page" } })); url = await call(ols.makePage(keys[0])); setSteps((s) => ({ ...s, place: { status: "done" } })) }
        setResult({ url })
      }
      setStage("done")
    } catch (e) { setError((e as Error).message); setStage("error") }
  }

  const title = isUpdate ? `Update ${items.map((i) => i.name).join(", ")}` : `Install ${items.map((i) => i.name).join(", ")}`
  const shownSteps = STEPS.filter(([k]) => k !== "place" || (!isUpdate && place !== "none"))
  const copyName = useMemo(() => copies.find((c) => c.id === copy)?.name, [copies, copy])

  return (
    <Sheet title={title} sub={me?.workspaceName} onClose={stage === "run" ? undefined : onClose} wide
      foot={
        stage === "copy" ? <><span /><Button kind="primary" disabled={!copy} onClick={() => pick(copy)}>Continue {I.right(14)}</Button></>
        : stage === "review" ? <>
            {!isUpdate && copies.length > 1 ? <Button kind="ghost" onClick={() => setStage("copy")}>{I.back(14)} Another copy</Button> : <span />}
            <Button kind="primary" size="lg" disabled={!ready || (place === "page" && !pageLink.trim())} icon={isUpdate ? I.arrowUp(15) : I.download(15)} onClick={() => run()}>{isUpdate ? "Update" : "Install"}</Button>
          </>
        : stage === "done" ? <>
            <span />
            <div className="row">
              {result?.url && <Button kind="plain" icon={I.open(14)} onClick={() => ols.open(result.url!)}>Open in Notion</Button>}
              <Button kind="primary" onClick={() => { onClose(); go({ view: "installed" }) }}>Done</Button>
            </div>
          </>
        : stage === "error" ? <><Button kind="ghost" onClick={onClose}>Close</Button><Button kind="primary" onClick={() => (isUpdate ? run() : scan())}>Try again</Button></>
        : null
      }>

      {stage === "scan" && (
        <div className="flow center" key="scan">
          <div className="radar"><span />{I.database(22)}</div>
          <h4>Finding your template databases</h4>
          <p className="muted">{scanP?.stage === "columns" ? `Reading columns · ${scanP.done ?? 0} of ${scanP.total ?? 0}` : scanP?.stage === "copies" ? `Working out your template copies · ${scanP.done ?? 0} of ${scanP.total ?? 0}` : "Searching your workspace…"}</p>
          <div className="bar"><i style={{ width: `${scanP?.total ? Math.round(((scanP.done ?? 0) / scanP.total) * 100) : 8}%` }} /></div>
        </div>
      )}

      {stage === "copy" && (
        <div className="flow" key="copy">
          <h4>Which copy of your template?</h4>
          <p className="muted">You have more than one. The block links to the databases inside the one you pick.</p>
          <div className="copies">
            {copies.filter((c) => keys.some((k) => c.items.includes(k))).map((c) => (
              <button key={c.id} className={`copy ${copy === c.id ? "on" : ""}`} onClick={() => setCopy(c.id)}>
                <span className="radio" />
                <span className="copy-t"><b>{c.name}</b><small>{c.path !== c.name ? c.path : "Top-level page"}</small></span>
                <span className="copy-n">{c.members.length} databases</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {stage === "review" && (
        <div className="flow" key="review">
          {isUpdate ? (
            items.map((it) => (
              <div key={it.key} className="review-update">
                <div className="ver"><span>{installed[it.key]?.version}</span>{I.right(14)}<b>{it.version}</b></div>
                <p className="pre">{it.changelog.filter((c) => newer(c.version, installed[it.key]?.version ?? "0")).map((c) => `${c.version}: ${c.notes}`).join("\n")}</p>
                <small className="muted">Keeps your current database links{installed[it.key]?.copy ? ` in ${installed[it.key].copy!.name}` : ""}.</small>
              </div>
            ))
          ) : (
            <>
              {copyName && <p className="muted">Linking to <b>{copyName}</b></p>}
              {plans.map((p) => {
                const it = items.find((i) => i.key === p.key)!
                return (
                  <div key={p.key} className={`plan ${p.ok ? "" : "bad"}`}>
                    <div className="plan-head"><b>{it.name}</b>{p.ok ? <span className="pill ok">{I.check(11)} Ready</span> : <span className="pill bad">{I.alert(11)} Missing databases</span>}</div>
                    <ul className="links">
                      {p.bindings.map((b) => (
                        <li key={b.key}><span className="need">{b.need}</span><span className="arrow">{I.right(12)}</span><span className="got">{I.database(13)} {b.title}{b.alternatives ? <small> · {b.alternatives} other match{b.alternatives > 1 ? "es" : ""}</small> : null}</span></li>
                      ))}
                      {p.missing.map((m) => (
                        <li key={m.key} className="miss"><span className="need">{m.database}</span><span className="arrow">{I.x(12)}</span><span className="got">{m.closest ? <>Closest is “{m.closest.title}”, missing {m.closest.missing.slice(0, 4).join(", ")}{m.closest.missing.length > 4 ? "…" : ""}</> : "Nothing close in this workspace"}</span></li>
                      ))}
                    </ul>
                    {p.skipped.length > 0 && <small className="muted">Works without: {p.skipped.join(", ")}</small>}
                  </div>
                )
              })}
              {!ready && (
                <div className="note warn small">{I.alert(15)}<div><p>This copy doesn't have everything the block needs. Update your template to the latest version, or pick another copy.{!complete && " I only searched databases by name; a full scan reads every database."}</p>{!complete && <Button kind="soft" size="sm" onClick={() => scan(true)}>Scan everything</Button>}</div></div>
              )}
              {ready && (
                <div className="placement">
                  <h4>Where should it go?</h4>
                  <Seg value={place} options={[["full", "A new full page"], ["page", "On a page I choose"], ["none", "Just install"]]} onChange={setPlace} />
                  {place === "page" && <input className="input" autoFocus placeholder="Paste a Notion page link" value={pageLink} onChange={(e) => setPageLink(e.target.value)} />}
                  <small className="muted">{place === "none" ? `Type /${items[0]?.slash || "…"} on any page to add it later.` : place === "full" ? "A private page in your workspace. Move it wherever you like." : "It's added at the bottom of that page."}</small>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {(stage === "run" || stage === "done") && (
        <div className="flow" key="run">
          {stage === "done" ? (
            <div className="done-screen">
              <div className="done-mark">{I.check(26)}</div>
              <h4>{isUpdate ? "Updated" : "Installed"}</h4>
              <p className="muted">{isUpdate ? "Reload the Notion page to see the new version." : `In ${me?.workspaceName}, type /${items[0]?.slash} on any page.`}</p>
              {!isUpdate && <div className="note small first-open">{I.info(15)}<div><p>The first time you open it, Notion shows <b>Review access</b>. Approve it so the block can read and update your {items[0]?.template || "template"} databases.</p></div></div>}
            </div>
          ) : (
            <ol className="timeline">
              {shownSteps.map(([k, label, hint]) => {
                const s = steps[k]?.status
                return (
                  <li key={k} className={s === "done" ? "done" : s === "run" ? "run" : ""}>
                    <span className="tl-dot">{s === "done" ? I.check(11) : s === "run" ? <Spinner size={12} /> : null}</span>
                    <div><b>{label}</b><small>{s === "run" && steps[k]?.detail ? steps[k].detail : hint}</small></div>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      )}

      {stage === "error" && (
        <div className="flow center" key="err">
          <div className="err-mark">{I.alert(22)}</div>
          <h4>That didn't work</h4>
          {canBuildHere && <>
            <p className="muted">You can build the block on this computer and send it to Notion for deployment.</p>
            <Button kind="primary" onClick={() => run(true)}>Build on this computer</Button>
          </>}
          <p className="muted pre selectable" style={{ overflowWrap: "anywhere", textAlign: "left", maxHeight: 190, overflowY: "auto", width: "100%" }}>{error}</p>
          <Button kind="ghost" size="sm" onClick={() => { navigator.clipboard.writeText(error); toast("Copied", "ok") }}>Copy the message</Button>
        </div>
      )}
    </Sheet>
  )
}
