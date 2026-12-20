import { useEffect, useState } from "react"
import { useApp } from "../App"
import { call, ols, type LinkCheck as Result, type LinkItem } from "../bridge"
import { Button, I, Spinner } from "../ui"

/** Finds links and buttons that open another copy of the template, like a home button that leads to your old one. */
export function LinkCheck({ homeId, name }: { homeId: string; name: string }) {
  const { toast } = useApp()
  const [busy, setBusy] = useState(false)
  const [p, setP] = useState<{ pages?: number; done?: number; total?: number; at?: string }>({})
  const [r, setR] = useState<Result | null>(null)
  const [fixing, setFixing] = useState<string | null>(null)
  useEffect(() => ols.onLinks(setP), [])
  const go = async (deep: boolean) => {
    setBusy(true); setP({})
    try { setR(await call(ols.checkLinks(homeId, deep))) } catch (e) { toast((e as Error).message, "err") } finally { setBusy(false) }
  }
  const fix = async (x: LinkItem) => {
    setFixing(x.blockId!)
    try { await call(ols.fixLink(homeId, x)); setR((o) => o && { ...o, found: o.found.filter((y) => y !== x) }); toast(`${x.name} now opens ${name}`, "ok") }
    catch (e) { toast((e as Error).message, "err") } finally { setFixing(null) }
  }
  return (
    <div className="lk">
      <div className="left-top">
        <div><b>Links that open another copy</b><p>If you duplicated a part on its own, like Tarkiz, its buttons can still open the old one. This checks every page of {name}.</p></div>
        {!busy && <div className="foot-two">{r && r.checked === 0 && r.buttons > 0 && <Button size="sm" onClick={() => go(true)}>Check the buttons too</Button>}<Button size="sm" onClick={() => go(false)}>{r ? "Check again" : "Check links"}</Button></div>}
      </div>
      {busy && <div className="ver-line"><Spinner size={14} /><span>{p.total ? `Checking buttons${p.at ? ` on ${p.at}` : ""}` : "Reading your pages"}</span><em>{p.total ? `${p.done} of ${p.total}` : p.pages ? `${p.pages} pages` : ""}</em></div>}
      {r && !busy && (r.found.length
        ? <div className="tpl-list">{r.found.map((x, i) => (
            <div key={i} className="lk-row"><div><b>{x.what === "button" ? x.name || "Button" : x.target}</b><small>{x.what === "button" ? `On ${x.page}, opens ${x.target}` : `${x.what} on ${x.page}${x.from ? `, lives in ${x.from}` : ""}`}</small></div>
              {x.what === "button" ? <Button size="sm" busy={fixing === x.blockId} disabled={!!fixing} onClick={() => fix(x)}>Open {name} instead</Button> : <Button size="sm" onClick={() => ols.open(`https://app.notion.com/p/${x.pageId}`)}>Show page</Button>}</div>))}</div>
        : <p className="tpl-note ok">{I.check(15)}<span>{r.checked ? `${r.pages} pages and ${r.checked} buttons checked. Everything stays in ${name}.` : `The links on ${r.pages} pages all stay in ${name}. Notion hides where buttons go, so the ${r.buttons} buttons need a slower check in a Notion window.`}</span></p>)}
      {r && !busy && r.missed > 0 && <p className="muted">{r.missed} buttons sit inside something closed and couldn't be checked.</p>}
    </div>
  )
}
