import { useMemo, useState } from "react"
import { useApp } from "../App"
import type { Item } from "../bridge"
import { Cover, Empty, I, Seg, Tag, kindLabel, newer, templateTone } from "../ui"
import { TemplateUpdates } from "./TemplateUpdates"
import { VersionUpdates } from "./VersionUpdate"

type Kind = "all" | "version" | "fix" | "view" | "block"

/** Everything there is to get: new versions, small fixes, view filters and blocks. */
export function Discover() {
  const { catalog, installed } = useApp()
  const [kind, setKind] = useState<Kind>("all")
  const [tpl, setTpl] = useState("all")
  const [q, setQ] = useState("")
  const blocks = useMemo(() => (catalog?.items ?? []).filter((i) => i.kind === "block"), [catalog])
  const templates = useMemo(() => [...new Set(["SB7", ...blocks.map((i) => i.template)].filter(Boolean))].sort(), [blocks])
  const list = blocks.filter((i) => (tpl === "all" || i.template === tpl) && (!q || `${i.name} ${i.summary} ${i.template}`.toLowerCase().includes(q.toLowerCase())))
  const on = (k: Kind) => kind === "all" || kind === k
  const none = (title: string, text: string) => kind === "all" ? null : <Empty icon={I.check(20)} title={title}>{q ? `Nothing matches “${q}”.` : text}</Empty>

  return (
    <div className="page">
      <header className="head">
        <div><h1>Discover</h1><p>New versions, fixes and blocks for your templates</p></div>
        <div className="search">{I.search(15)}<input aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" /></div>
      </header>

      {catalog?.error && <div className="note warn small">{I.alert(15)}<div><p>{catalog.error}</p></div></div>}

      <div className="filters">
        <Seg small value={kind} options={[["all", "All"], ["version", "New versions"], ["fix", "Fixes"], ["view", "View filters"], ["block", "Blocks"]]} onChange={setKind} />
        {templates.length > 1 && (
          <div className="chips">
            <button className={tpl === "all" ? "on" : ""} onClick={() => setTpl("all")}>All templates</button>
            {templates.map((t) => <button key={t} className={`${tpl === t ? "on" : ""} ${templateTone(t)}`} onClick={() => setTpl(t)}><i />{t}</button>)}
          </div>
        )}
      </div>

      {on("version") && <VersionUpdates discover tpl={tpl} q={q} empty={none("No new version", "New versions of your template show up here.")} />}
      {on("fix") && <TemplateUpdates kind="fix" tpl={tpl} q={q} empty={none("No fixes right now", "Small fixes for formulas and bugs show up here.")} />}
      {on("view") && <TemplateUpdates kind="view" tpl={tpl} q={q} empty={none("No view filters right now", "When a view shows the wrong pages, its fixed filter shows up here.")} />}
      {on("block") && (list.length ? (
        <section className="tpl-sec">
          <h2 className="tpl-h">Blocks</h2>
          <div className="grid">
            {list.map((it, i) => <Card key={it.key} item={it} state={installed[it.key] ? (newer(it.version, installed[it.key].version) ? "update" : "installed") : "new"} delay={i} />)}
          </div>
        </section>
      ) : none("No blocks yet", "Blocks for your template show up here."))}
    </div>
  )
}

function Card({ item, state, delay }: { item: Item; state: "new" | "installed" | "update"; delay: number }) {
  const { go, install, me } = useApp()
  return (
    <article className="card" style={{ animationDelay: `${Math.min(delay, 8) * 40}ms` }} onClick={() => go({ view: "item", key: item.key, from: "discover" })}>
      <Cover item={item} />
      <div className="card-body">
        <div className="card-top">
          <span className="card-icon">{item.icon?.emoji ?? I.block(15)}</span>
          <div className="card-t"><b>{item.name}</b><small>{kindLabel(item.kind)}{item.slash ? ` · /${item.slash}` : ""}</small></div>
        </div>
        <p>{item.summary}</p>
        <div className="card-foot">
          <div className="tags">{item.template && <Tag tone={templateTone(item.template)}>{item.template}</Tag>}<Tag>v{item.version}</Tag></div>
          <button
            className={`get ${state}`}
            disabled={!me?.plan.ok && state !== "installed"}
            title={!me?.plan.ok ? "Needs a Business plan" : undefined}
            onClick={(e) => { e.stopPropagation(); if (state === "installed") go({ view: "item", key: item.key, from: "discover" }); else install([item.key]) }}
          >
            {state === "installed" ? <>{I.check(12)} Installed</> : state === "update" ? <>{I.arrowUp(12)} Update</> : "Get"}
          </button>
        </div>
      </div>
    </article>
  )
}
