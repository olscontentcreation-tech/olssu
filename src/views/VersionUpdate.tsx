import { useCallback, useEffect, useState, type ReactNode } from "react"
import { useApp } from "../App"
import { Hills } from "../Hills"
import { LeftList } from "./LeftList"
import { call, ols, type VersionCheck, type VersionInfo, type VersionProgress, type VersionRecord, type VersionResult } from "../bridge"
import { Button, I, Sheet, Spinner, Tag, about, ago, templateTone } from "../ui"

/** A whole new version of the template: what your copy is missing, installed in one go. */
export function VersionUpdates({ discover, tpl = "all", q = "", empty = null }: { discover?: boolean; tpl?: string; q?: string; empty?: ReactNode }) {
  const { toast } = useApp()
  const [data, setData] = useState<{ versions: VersionInfo[]; records: VersionRecord[] } | null>(null)
  const [open, setOpen] = useState<{ v: VersionInfo; undo?: VersionRecord } | null>(null)
  const [changed, setChanged] = useState(0)
  const load = useCallback(() => call(ols.versions()).then(setData).catch((e) => toast(e.message, "err")), [toast])
  useEffect(() => { load() }, [load])
  if (!data) return null
  const shown = data.versions.filter((v) => (tpl === "all" || v.template === tpl) && `${v.title} ${v.summary} ${v.template}`.toLowerCase().includes(q.toLowerCase()))
  if (!shown.length) return <>{empty}</>
  return (
    <><section className="tpl-sec">
      <h2 className="tpl-h">New version</h2>
      <div className="rows">
        {shown.map((v) => {
          const mine = data.records.filter((r) => r.version === v.id && !r.undone)
          return (
            <div key={v.id} className="ver-hero">
              <Hills />
              <div className="ver-hero-t">
                <Tag tone={templateTone(v.template)}>{v.template} {v.edition}</Tag>
                <h3>{v.title}</h3><p>{v.summary}</p>
                {mine.map((r) => (
                  <span key={r.home.id} className={`tpl-done ${r.finishedAt ? "" : "part"}`}>
                    {r.finishedAt ? I.check(13) : I.alert(13)} {r.home.name}{r.finishedAt ? `, updated ${ago(r.finishedAt)}` : `, ${r.left} steps left`}
                    <button onClick={() => setOpen({ v, undo: r })}>Undo</button>
                  </span>
                ))}
                <Button kind="primary" onClick={() => setOpen({ v })}>{mine.some((r) => !r.finishedAt) ? "Continue" : "See what's new"}</Button>
              </div>
            </div>
          )
        })}
      </div>
      {open && <VersionSheet {...open} onClose={() => { setOpen(null); load(); setChanged((n) => n + 1) }} />}
    </section>
    {!discover && <LeftList refresh={changed} />}</>
  )
}

function VersionSheet({ v, undo, onClose }: { v: VersionInfo; undo?: VersionRecord; onClose: () => void }) {
  const { toast } = useApp()
  const [info, setInfo] = useState<VersionCheck | null | undefined>(undefined)
  const [p, setP] = useState<VersionProgress | null>(null)
  const [busy, setBusy] = useState(false)
  const [safe, setSafe] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<VersionResult | null>(null)
  useEffect(() => ols.onVersion(setP), [])
  const look = useCallback((home?: string) => { setInfo(undefined); call(ols.checkVersion(v.id, home)).then(setInfo).catch((e) => { setError(e.message); setInfo(null) }) }, [v.id])
  useEffect(() => { if (!undo) look() }, [undo, look])

  const go = async () => {
    setBusy(true); setError(""); setResult(null); setP({ phase: undo ? "undo" : "check" })
    try { setResult(undo ? await call(ols.undoVersion(undo.home.id)) : await call(ols.runVersion(v.id, info!.home.id))) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false); setP(null) }
  }
  const [handing, setHanding] = useState(false)
  const byAi = async () => { setHanding(true); try { await call(ols.handOver(v.id, info!.home.id)); onClose() } catch (e) { setError((e as Error).message) } finally { setHanding(false) } }
  const report = async () => {
    const app = await call(ols.info()).catch(() => null)
    const text = [`OLSSU ${app?.version ?? ""} on ${app?.platform ?? ""}, ${v.title}`, result ? `${result.done} of ${result.total ?? result.done} steps done` : "", error && `Stopped: ${error}`, ...(result?.failed ?? []).map((f) => `- ${f.what}: ${f.db} → ${f.column?.trim() ?? ""}: ${f.error.slice(0, 300)}`)].filter(Boolean).join("\n")
    await navigator.clipboard.writeText(text); toast("Report copied", "ok")
  }
  const c = info?.counts
  const rows: [string, number][] = c ? [["Databases", c.databases], ["Columns", c.columns], ["Formulas", c.formulas], ["Renames", c.renames], ["Types", c.retypes], ["Buttons", info!.toBuild]] : []
  const pct = p?.total ? Math.round(((p.done ?? 0) / p.total) * 100) : 0
  const ready = undo || (info && info.steps > 0)

  return (
    <Sheet wide title={undo ? `Undo ${v.title}?` : v.title} sub={undo ? undo.home.name : info?.home.name} onClose={busy ? undefined : onClose}
      foot={busy ? <><span className="muted">You can stop and continue later.</span><Button onClick={() => { ols.stopVersion() }}>Stop</Button></>
        : result && !error ? <><span /><Button kind="primary" onClick={onClose}>Done</Button></>
        : ready ? <><span className="muted">{undo ? "Your own pages and data stay." : "Every change is written down first, so you can undo it."}</span><span className="foot-two">{!undo && <Button onClick={byAi} busy={handing}>Let an AI do it all</Button>}<Button kind={undo ? "danger" : "primary"} icon={undo ? undefined : I.arrowUp(14)} disabled={!undo && !safe} onClick={go}>{undo ? "Undo update" : error ? "Continue" : "Update"}</Button></span></>
        : undefined}>
      {error && <p className="tpl-note err">{I.alert(15)}<span>{error} <button className="link" onClick={report}>Copy report</button></span></p>}
      {undo && !busy && !result && <p className="muted">New databases move to the trash, new columns are removed, and the old formulas come back. Anything you typed in the new columns goes too.</p>}
      {!undo && info === undefined && <div className="tpl-wait"><Spinner size={18} /><span>Comparing your copy with {v.title}. The first time takes about a minute.</span></div>}
      {!undo && info === null && !error && <p className="muted">No copy with Game Mode was found in this workspace.</p>}
      {busy && (
        <div className="ver-run">
          <div className="ver-bar"><i style={{ width: `${pct}%` }} /></div>
          <div className="ver-line"><Spinner size={14} /><span>{p?.phase === "signin" ? "Sign in to Notion in the window that just opened. It continues by itself." : p?.phase === "check" ? "Comparing your copy again" : p?.phase === "undo" ? "Putting everything back" : p?.at || "Starting"}</span><em>{p?.total ? `${p.done} of ${p.total}` : ""}</em></div>
          <p className="muted">Some formulas need Notion's own page, so a Notion window opens and works by itself. Leave it open, and you can use your other apps meanwhile.</p>
        </div>
      )}
      {result && !error && (
        <>
          <div className={`tpl-wait ${result.failed.length ? "" : "ok"}`}>{result.failed.length ? I.alert(20) : I.check(20)}<span>{result.failed.length ? `${result.done} steps done. ${result.failed.length} couldn't be finished and were left as they were.` : undo ? "Everything is back as it was." : "The databases, formulas and buttons are in. Next, see what's left for the design."}</span></div>
          {result.failed.length > 0 && <div className="rep"><span>Copy this report and send it to whoever gave you this app. It has no pages or data from your Notion.</span><Button size="sm" onClick={report}>Copy report</Button></div>}
          {result.failed.length > 0 && <div className="tpl-list ver-fail">{result.failed.slice(0, 60).map((f, i) => <div key={i}><b>{f.column?.trim()}</b><small>{f.db}</small><p>{f.error}</p></div>)}</div>}
        </>
      )}
      {!undo && info && !busy && !result && (
        <>
          {info.homes.length > 1 && <div className="tpl-copies">{info.homes.map((h) => <button key={h.id} className={h.id === info.home.id ? "on" : ""} onClick={() => look(h.id)}>{h.name}</button>)}</div>}
          {info.steps === 0 ? <p className="tpl-note ok">{I.check(15)}<span>All databases, columns and formulas match {v.title}.</span></p>
            : <div className="ver-picture"><Hills items={rows.filter(([, n]) => n > 0)} /></div>}
          {info.steps > 0 && <p className="tpl-note plain">{I.updates(15)}<span>{info.byHand && `By hand this update takes ${info.byHand.user}, or ${info.byHand.expert} if you know the template inside out. `}The app does the main part in {about(info.minutes)}, by itself.</span></p>}
          {info.steps > 0 && <ol className="ver-how">
            <li><b>Duplicate {v.title} into your Notion.</b> You got its link with your purchase. Keep it next to your own copy: it shows how everything should look at the end.</li>
            <li><b>Update your own copy here.</b> Your pages and data stay where they are. Don't move your data to the new one.</li>
            <li><b>Finish the design.</b> The app lists what's left. Do it by comparing both copies, or let an AI do it.</li>
            <li><b>Delete the duplicate</b> when you're happy.</li>
          </ol>}
          {info.steps > 0 && <label className={`safe ${safe ? "on" : ""}`}><input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} /><span><b>I have a backup of {info.home.name}.</b> In Notion, open the page, press ••• at the top right and choose Duplicate. Wait until the copy is finished.</span></label>}
          {info.notes.map((n) => <p key={n} className="tpl-note">{I.info(15)}<span>{n}</span></p>)}
          {info.buttons.length > 0 && <p className="tpl-note">{I.info(15)}<span>{info.buttons.length} more buttons go on the list for you or your AI: {info.buttons.slice(0, 5).map((b) => `${b.column} (${b.db})`).join(", ")}{info.buttons.length > 5 ? " and more" : ""}.</span></p>}
        </>
      )}
    </Sheet>
  )
}
