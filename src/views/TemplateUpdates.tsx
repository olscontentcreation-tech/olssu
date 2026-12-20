import { useCallback, useEffect, useState, type ReactNode } from "react"
import { useApp } from "../App"
import { call, ols, type TemplateChange, type TemplateProgress, type TemplateRecord, type TemplateTarget, type TemplateUpdate } from "../bridge"
import { Button, I, Sheet, Spinner, Tag, ago, templateTone } from "../ui"

const day = (d: string) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })

/** New versions of the template itself (SB7, FB7): what changed, a preview for your copy, and undo. */
export const isView = (u: TemplateUpdate) => !!u.views?.length && !u.changes?.length
export function TemplateUpdates({ kind, tpl = "all", q = "", empty = null }: { kind?: "fix" | "view"; tpl?: string; q?: string; empty?: ReactNode }) {
  const { toast } = useApp()
  const [list, setList] = useState<{ updates: TemplateUpdate[]; history: TemplateRecord[] } | null>(null)
  const [open, setOpen] = useState<TemplateUpdate | null>(null)
  const [undoing, setUndoing] = useState<string | null>(null)
  const load = useCallback(() => call(ols.templateUpdates()).then(setList).catch((e) => toast(e.message, "err")), [toast])
  useEffect(() => { load() }, [load])
  if (!list) return null
  const shown = list.updates.filter((u) => (!kind || (kind === "view") === isView(u)) && (tpl === "all" || u.template === tpl) && `${u.title} ${u.summary} ${u.template}`.toLowerCase().includes(q.toLowerCase()))
  if (!shown.length) return <>{empty}</>

  const undo = async (r: TemplateRecord) => {
    setUndoing(r.id)
    try { await call(ols.undoTemplate(r.id)); toast(`${r.copy.name} is back to how it was`, "ok"); await load() }
    catch (e) { toast((e as Error).message, "err") }
    finally { setUndoing(null) }
  }
  return (
    <section className="tpl-sec">
      <h2 className="tpl-h">{kind === "view" ? "View filters" : "Fixes"}</h2>
      <div className="rows">
        {shown.map((u) => {
          const done = list.history.filter((h) => h.updateId === u.id && !h.undone)
          return (
            <div key={u.id} className="row-card tpl-card">
              <div className="row-t">
                <b>{u.title}</b>
                <small>{day(u.date)} · {u.edition} · {[u.changes?.length && `${u.changes.length} ${u.changes.length === 1 ? "formula" : "formulas"}`, u.views?.length && `${u.views.length} ${u.views.length === 1 ? "view" : "views"}`].filter(Boolean).join(", ")}</small>
                <p>{u.summary}</p>
                {done.map((r) => (
                  <span key={r.id} className="tpl-done">{I.check(13)} {r.copy.name}, updated {ago(r.at)}
                    <button onClick={() => undo(r)} disabled={!!undoing}>{undoing === r.id ? "Undoing…" : "Undo"}</button></span>
                ))}
              </div>
              <div className="row-meta"><Tag tone={templateTone(u.template)}>{u.template}</Tag></div>
              <div className="row-actions"><Button kind={done.length ? "plain" : "primary"} size="sm" onClick={() => setOpen(u)}>{done.length ? "Check again" : "See changes"}</Button></div>
            </div>
          )
        })}
      </div>
      {open && <UpdateSheet update={open} onClose={() => { setOpen(null); load() }} />}
    </section>
  )
}

const STATUS: Record<TemplateChange["status"], [string, string]> = {
  old: ["Will be updated", "amber"], edited: ["You changed this, it will be replaced", "amber"], current: ["Up to date", "green"], newer: ["Newer", "green"], missing: ["Not found", ""],
}
const STEPS: [NonNullable<TemplateProgress["step"]>, string][] = [["check", "Checking your copy again"], ["backup", "Saving how it is now"], ["write", "Updating and checking each one"]]

function UpdateSheet({ update, onClose }: { update: TemplateUpdate; onClose: () => void }) {
  const [targets, setTargets] = useState<TemplateTarget[] | null>(null)
  const [pick, setPick] = useState(0)
  const [scan, setScan] = useState<TemplateProgress>({})
  const [step, setStep] = useState<TemplateProgress["step"] | null>(null)
  const [error, setError] = useState("")
  const [record, setRecord] = useState<TemplateRecord | null>(null)

  useEffect(() => ols.onTemplate((p) => (p.step ? setStep(p.step) : setScan(p))), [])
  useEffect(() => { call(ols.findTemplate(update.id)).then((t) => { setTargets(t); setPick(Math.max(0, t.findIndex((x) => x.state === "ready"))) }).catch((e) => setError(e.message)) }, [update.id])

  const t = targets?.[pick]
  const busy = !!step && step !== "done" && !error
  const n = t?.changes.filter((c) => c.status !== "current").length ?? 0
  const apply = async () => {
    if (!t) return
    setError(""); setStep("check")
    try { setRecord((await call(ols.applyTemplate(update.id, t.id))).record) }
    catch (e) { setError((e as Error).message); setStep(null) }
  }
  const at = STEPS.findIndex(([s]) => s === step)

  return (
    <Sheet wide title={update.title} sub={t ? t.path : undefined} onClose={busy ? undefined : onClose}
      foot={record ? <><span className="muted">You can undo this from Updates.</span><Button kind="primary" onClick={onClose}>Done</Button></>
        : t?.state === "ready" ? <><span className="muted">Your data isn't touched.</span><Button kind="primary" busy={busy} icon={I.arrowUp(14)} onClick={apply}>{n === 1 ? "Update" : `Update all ${n}`}</Button></>
        : undefined}>
      {error && <p className="tpl-note err">{I.alert(15)}<span>{error}</span></p>}
      {!targets && !error && <div className="tpl-wait"><Spinner size={18} /><span>{scan.stage === "copies" ? "Finding your copy" : "Reading your databases"}{scan.total ? ` ${scan.done} of ${scan.total}` : "…"}</span></div>}
      {targets && !targets.length && <p className="muted">No copy with Game Mode was found in this workspace, so there's nothing to update.</p>}
      {targets && targets.length > 1 && !record && (
        <div className="tpl-copies">{targets.map((x, i) => <button key={x.id} className={i === pick ? "on" : ""} disabled={busy} onClick={() => setPick(i)}>{x.path}</button>)}</div>
      )}
      {record && <div className="tpl-wait ok">{I.check(20)}<span>{record.copy.name} is updated. Everything was read back and matches.</span></div>}
      {busy && <ul className="tpl-steps">{STEPS.map(([s, l], i) => <li key={s} className={i < at ? "done" : i === at ? "run" : ""}>{i < at ? I.check(14) : i === at ? <Spinner size={14} /> : <i />}{l}</li>)}</ul>}
      {t && !record && !busy && (
        <>
          {t.state === "current" && <p className="tpl-note ok">{I.check(15)}<span>This copy already has this update.</span></p>}
          {t.state === "newer" && <p className="tpl-note ok">{I.check(15)}<span>This copy is newer than this update, so it's left alone.</span></p>}
          {t.state === "blocked" && <p className="tpl-note err">{I.alert(15)}<span>{t.reason} An earlier update has to come first.</span></p>}
          {t.notices.map((x) => <p key={x} className="tpl-note">{I.info(15)}<span>{x}</span></p>)}
          <div className="tpl-list">{t.changes.map((c, i) => <ChangeRow key={c.database + c.property + i} c={c} />)}</div>
        </>
      )}
    </Sheet>
  )
}

/** Lines that differ are marked, so a long formula shows what really changes. */
function ChangeRow({ c }: { c: TemplateChange }) {
  const [label, tone] = STATUS[c.status]
  const lines = (s: string | null) => (s ?? "").split("\n")
  const key = (l: string) => l.replace(/\s+/g, "")
  const inOld = new Set(lines(c.current).map(key)), inNew = new Set(lines(c.next).map(key))
  return (
    <details className="tpl-row">
      <summary>{I.right(14)}<b>{c.property}</b><small>{c.database}</small><Tag tone={tone}>{label}</Tag></summary>
      {c.status !== "current" && c.current !== null && (
        <div className="tpl-code"><h5>Now</h5><pre>{lines(c.current).map((l, i) => <span key={i} className={inNew.has(key(l)) ? "" : "out"}>{l || " "}</span>)}</pre></div>
      )}
      <div className="tpl-code"><h5>{c.status === "current" ? (c.kind === "view" ? "Filter" : "Formula") : "After the update"}</h5><pre>{lines(c.next).map((l, i) => <span key={i} className={c.status === "current" || inOld.has(key(l)) ? "" : "in"}>{l || " "}</span>)}</pre></div>
    </details>
  )
}
