import { useCallback, useEffect, useState } from "react"
import { useApp } from "../App"
import { call, ols, type AiState, type LeftTask, type LeftList as List } from "../bridge"
import { Button, I, Sheet, Tag } from "../ui"
import { LinkCheck } from "./LinkCheck"

/** What the app leaves for you or your AI: placement, design, and anything Notion refused. */
export function LeftList({ refresh }: { refresh: number }) {
  const { toast } = useApp()
  const [list, setList] = useState<List | null>(null)
  const [connect, setConnect] = useState(false)
  const load = useCallback(() => call(ols.left()).then(setList).catch(() => setList(null)), [])
  useEffect(() => { load(); return ols.onLeft(load) }, [load, refresh])
  if (!list?.tasks.length) return null

  const open = list.tasks.filter((t) => t.state !== "done"), done = list.tasks.length - open.length
  const mark = async (t: LeftTask) => { await call(ols.markLeft(list.home.id, t.id, t.state === "done" ? "open" : "done")); load() }
  const copy = async () => { try { await call(ols.copyLeft(list.home.id)); toast("Copied. Paste it into an AI that can use your browser", "ok") } catch (e) { toast((e as Error).message, "err") } }
  const group = (who: LeftTask["who"], title: string, sub: string) => {
    const rows = list.tasks.filter((t) => t.who === who)
    return rows.length > 0 && (
      <div className="left-group">
        <div className="left-h"><b>{title}</b><span>{sub}</span></div>
        <div className="tpl-list">{rows.map((t) => <Row key={t.id} t={t} onMark={() => mark(t)} />)}</div>
      </div>
    )
  }
  return (
    <section className="tpl-sec">
      <h2 className="tpl-h">What's left in {list.home.name}</h2>
      <div className="left-card">
        <div className="left-top">
          <div><b>{open.length ? `${open.length} of ${list.tasks.length} to go` : "All done"}</b>
            {open.length > 0 && list.byHand && <span className="left-time">{I.updates(14)} Without an AI, plan up to {list.byHand.user.replace("about ", "")}. An expert needs {list.byHand.expert}.</span>}
            <p>{list.ai ? "Your AI does this update step by step. It can read the steps from here." : "The databases, formulas and buttons are in. This is where things go and how they look. Do it yourself, or hand it to an AI."}</p></div>
          <div className="left-actions"><Button kind="primary" size="sm" onClick={() => setConnect(true)} icon={I.spark(14)}>Use an AI</Button></div>
        </div>
        <div className="ver-bar"><i style={{ width: `${(done / list.tasks.length) * 100}%` }} /></div>
        {group("ai", "Places and design", "for your AI, or by hand")}
        {group("browser", "Buttons and automations", "the app builds most of them. These are for your AI, or by hand")}
        {group("you", "Yours to check", "your own numbers, so no AI here")}
      </div>
      <LinkCheck homeId={list.home.id} name={list.home.name} />
      {connect && <ConnectSheet list={list} onClose={() => { setConnect(false); load() }} onCopy={copy} />}
    </section>
  )
}

function Row({ t, onMark }: { t: LeftTask; onMark: () => void }) {
  const { toast } = useApp()
  const done = t.state === "done"
  const text = `${t.title}\nWhere: ${t.where}\n${t.how}${t.content ? `\n\n${t.content}` : ""}`
  return (
    <details className={`tpl-row left-row ${done ? "off" : ""}`}>
      <summary>
        <button className={`left-check ${done ? "on" : ""}`} aria-label={done ? "Mark as not done" : "Mark as done"} onClick={(e) => { e.preventDefault(); onMark() }}>{done && I.check(12)}</button>
        <b>{t.title}</b><small>{t.where}</small>
        {t.state === "problem" && <Tag tone="amber">Needs you</Tag>}{t.state === "skipped" && <Tag>Skipped</Tag>}{I.right(14)}
      </summary>
      <div className="left-body">
        {t.note && <p className="tpl-note">{I.info(15)}<span>Your AI wrote: {t.note}</span></p>}
        <p className="pre">{t.how}</p>
        {t.content && <div className="tpl-code"><pre>{t.content}</pre></div>}
        <Button size="sm" onClick={() => { navigator.clipboard.writeText(text); toast("Copied", "ok") }}>Copy this step</Button>
      </div>
    </details>
  )
}

/** The AI works in a browser where the customer signed in themselves: that way it can do formulas, buttons and automations too. */
export function ConnectSheet({ list, onClose, onCopy }: { list: List; onClose: () => void; onCopy: () => void }) {
  const { toast } = useApp()
  const [ai, setAi] = useState<AiState | null>(null)
  useEffect(() => { call(ols.aiState()).then(setAi).catch(() => {}) }, [])
  const [ref, setRef] = useState(list.reference ?? "")
  const saveRef = async () => { try { await call(ols.setReference(list.home.id, ref.trim() || null)); if (ref.trim()) toast("Your AI will look at that copy", "ok") } catch (e) { toast((e as Error).message, "err") } }
  const toggle = async () => setAi(await call(ols.setAi(!ai?.on)))
  return (
    <Sheet wide title="Finish it with an AI" sub="It works in your browser, the way you would by hand" onClose={onClose}>
      <div className="ai-way">
        <b>Show it how it should look</b>
        <p>Duplicate {list.title} into your Notion and paste its link. The AI compares it with your copy, so it doesn't have to guess.</p>
        <input className="ai-ref" aria-label="Link of the duplicate" value={ref} placeholder="https://app.notion.com/p/…" onChange={(e) => setRef(e.target.value)} onBlur={saveRef} onKeyDown={(e) => e.key === "Enter" && saveRef()} />
      </div>
      <div className="ai-way best">
        <div className="ai-way-h"><b>Let it use your browser</b><Tag tone="violet">Recommended</Tag></div>
        <p>In the browser an AI can do everything, also formulas, buttons and automations.</p>
        <ol>
          <li><b>Open an AI that can use a browser,</b> like the Claude desktop app or an AI browser.</li>
          <li><b>Sign in to Notion in that browser yourself.</b> Never give the AI your password.</li>
          <li><b>Paste the message,</b> and allow Notion when the AI asks.</li>
        </ol>
        <Button kind="primary" size="sm" onClick={onCopy}>Copy the message</Button>
      </div>
      <details className="ai-more"><summary>Connect Claude Code to this app</summary>
        <div className="ai-way">
          <p>It reads the list from here and ticks things off while it works. It only sees the steps, never your Notion sign-in. It still needs the browser for formulas, buttons and automations.</p>
          <label className="ai-switch"><input type="checkbox" checked={!!ai?.on} onChange={toggle} /><span>Let an AI on this computer connect</span></label>
          {ai?.on && <>
            <pre className="ai-cmd">{ai.command.replace(/Bearer \w+/, "Bearer ••••••••")}</pre>
            <div className="ai-next"><Button size="sm" onClick={() => { call(ols.copyAi()); toast("Copied. Run it once in your terminal", "ok") }}>Copy the command</Button><span>Then ask it: "Finish my OLSSU tasks."</span></div>
          </>}
        </div>
      </details>
    </Sheet>
  )
}
