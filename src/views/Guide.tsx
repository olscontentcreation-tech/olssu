import { useEffect, useState, type ReactNode } from "react"
import { useApp, type Route } from "../App"
import { Hills } from "../Hills"
import { call, ols } from "../bridge"
import { Button, I } from "../ui"

// Short animated guides. Each step shows a small drawing of the screen, with a pointer doing what the text says.
type Scene = "hello" | "discover" | "copies" | "update" | "run" | "left" | "browser" | "compare" | "fix" | "block" | "undo"
type Step = { title: string; text: string; scene: Scene; at?: [number, number] }
type Guide = { id: string; name: string; about: string; icon: (s: number) => ReactNode; go?: Route; cta?: string; steps: Step[] }

export const GUIDES: Guide[] = [
  { id: "tour", name: "Quick tour", about: "What OLSSU does", icon: (s) => I.spark(s), go: { view: "discover" }, cta: "Start", steps: [
    { title: "Welcome to OLSSU", text: "It brings your own copy of the template to the newest version. Your pages and your data stay where they are.", scene: "hello" },
    { title: "Find what's new", text: "Discover has new versions, small fixes, view filters and blocks.", scene: "discover", at: [57, 34] },
    { title: "Press Update", text: "The app does the databases, formulas, buttons and filters for you. Look at what changes first, if you like.", scene: "update", at: [80, 76] },
    { title: "Finish what's left", text: "Some places and designs are done by hand. The app gives you the list, or a message for your AI.", scene: "left", at: [84, 24] },
    { title: "Changed your mind?", text: "Every change is written down first, so you can undo an update.", scene: "undo", at: [80, 30] },
  ] },
  { id: "version", name: "Get a new version", about: "Like SB7.2, from start to end", icon: (s) => I.arrowUp(s), go: { view: "discover" }, cta: "Open Discover", steps: [
    { title: "Make a backup", text: "Open your template in Notion, press ••• at the top right and choose Duplicate. Wait until the copy is finished.", scene: "copies", at: [76, 78] },
    { title: "Duplicate the new version too", text: "Open the link you got with your purchase and duplicate it into your Notion. It shows how everything should look at the end.", scene: "copies", at: [76, 78] },
    { title: "Update your own copy", text: "Open the version in OLSSU and press Update. Don't move your data to the new copy.", scene: "update", at: [80, 76] },
    { title: "Let it work", text: "A Notion window opens and works by itself. Sign in there once, then leave it open. You can stop and continue later.", scene: "run" },
    { title: "Finish what's left", text: "Go through the list in Updates, or give it to your AI.", scene: "left", at: [84, 24] },
    { title: "Compare and clean up", text: "Put both copies side by side. When you're happy, delete the duplicate.", scene: "compare" },
  ] },
  { id: "fix", name: "Fix a formula or view", about: "Small updates and bug fixes", icon: (s) => I.check(s), go: { view: "discover" }, cta: "Open Discover", steps: [
    { title: "Pick a fix", text: "Fixes are for formulas, View filters are for views that show the wrong pages.", scene: "discover", at: [45, 50] },
    { title: "See what changes", text: "You see the old one and the new one. Your pages aren't touched.", scene: "fix" },
    { title: "Press Update", text: "It takes a few seconds. To go back, press Undo next to the fix.", scene: "update", at: [80, 76] },
  ] },
  { id: "block", name: "Add a block", about: "Put a block on your page", icon: (s) => I.block(s), go: { view: "discover" }, cta: "Open Discover", steps: [
    { title: "Press Get", text: "Choose a block in Discover. Blocks need a Notion Business plan.", scene: "discover", at: [84, 80] },
    { title: "It finds your databases", text: "The app connects the block to your own template. Check the list and say where it should go.", scene: "run" },
    { title: "It's on your page", text: "Open the page in Notion and use it. New versions of the block show up in Updates.", scene: "block" },
  ] },
  { id: "ai", name: "Finish with an AI", about: "It works in your browser", icon: (s) => I.terminal(s), go: { view: "updates" }, cta: "Open Updates", steps: [
    { title: "Show it the new version", text: "In Updates, press Use an AI and paste the link of your duplicate.", scene: "left", at: [84, 24] },
    { title: "Sign in yourself", text: "Open an AI that can use a browser, and sign in to Notion in that browser. Never give it your password.", scene: "browser" },
    { title: "Paste the message", text: "It has every step and the rules. The AI does them one by one.", scene: "browser", at: [32, 30] },
    { title: "It compares both copies", text: "At the end it checks your copy against the new version and fixes what's missing.", scene: "compare" },
  ] },
  { id: "undo", name: "Undo an update", about: "Go back to how it was", icon: (s) => I.back(s), go: { view: "updates" }, cta: "Open Updates", steps: [
    { title: "Open Updates", text: "Every update you did is there, with the name of your copy.", scene: "discover", at: [9, 47] },
    { title: "Press Undo", text: "Old formulas and filters come back. New databases go to the trash, and what you typed in new columns goes with them.", scene: "undo", at: [80, 30] },
  ] },
]

/** The guide icon: opens the list of guides any time. */
export function GuideButton() {
  const { guide } = useApp()
  const [open, setOpen] = useState(false)
  useEffect(() => { if (!open) return; const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.(".g-menu, .g-btn") || (e as KeyboardEvent).key === "Escape") setOpen(false) }; addEventListener("pointerdown", close); addEventListener("keydown", close); return () => { removeEventListener("pointerdown", close); removeEventListener("keydown", close) } }, [open])
  return (
    <>
      <button className={`g-btn ${open ? "on" : ""}`} title="Guide" aria-label="Guide" aria-expanded={open} onClick={() => setOpen(!open)}>{I.guide(17)}</button>
      {open && (
        <div className="g-menu">
          <b>How do I…</b>
          {GUIDES.map((g) => <button key={g.id} onClick={() => { setOpen(false); guide(g.id) }}><i>{g.icon(15)}</i><span>{g.name}<small>{g.about}</small></span></button>)}
        </div>
      )}
    </>
  )
}

export function GuideView({ id, first, onClose }: { id: string; first?: boolean; onClose: () => void }) {
  const { go } = useApp()
  const g = GUIDES.find((x) => x.id === id) ?? GUIDES[0]
  const [n, setN] = useState(0)
  const s = g.steps[n], last = n === g.steps.length - 1
  const next = () => { if (!last) return setN(n + 1); onClose(); if (g.go) go(g.go) }
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); if (e.key === "ArrowRight" && !last) setN(n + 1); if (e.key === "ArrowLeft" && n) setN(n - 1) }
    addEventListener("keydown", key); return () => removeEventListener("keydown", key)
  })
  useEffect(() => { if (first) call(ols.setSettings({ guideSeen: true })).catch(() => {}) }, [first])
  return (
    <div className="scrim g-scrim">
      <div className="g-card" role="dialog" aria-label={g.name}>
        <button className="icon-btn g-x" aria-label="Close" onClick={onClose}>{I.x(16)}</button>
        <div className="g-stage"><Mini key={n} scene={s.scene} />{s.at && <span key={`p${n}`} className="g-hand" style={{ ["--x" as any]: `${s.at[0]}%`, ["--y" as any]: `${s.at[1]}%` }}><i /><svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 3l14 8-6 1.6L10 19z" /></svg></span>}</div>
        <div className="g-text" key={`t${n}`}><h3>{s.title}</h3><p>{s.text}</p></div>
        <div className="g-foot">
          <div className="g-dots">{g.steps.map((x, i) => <button key={x.title} className={i === n ? "on" : ""} aria-label={`Step ${i + 1}`} onClick={() => setN(i)} />)}</div>
          <div className="row">{n > 0 ? <Button kind="ghost" onClick={() => setN(n - 1)}>Back</Button> : first && <Button kind="ghost" onClick={onClose}>Skip</Button>}<Button kind="primary" onClick={next}>{last ? g.cta ?? "Done" : "Next"}</Button></div>
        </div>
      </div>
    </div>
  )
}

const Lines = ({ n = 3, cls = "" }: { n?: number; cls?: string }) => <>{Array.from({ length: n }, (_, i) => <i key={i} className={`m-line ${cls}`} style={{ width: `${[78, 58, 68, 46, 62][i % 5]}%`, animationDelay: `${i * 90}ms` }} />)}</>

/** A small drawing of the app, or of Notion. */
function Mini({ scene }: { scene: Scene }) {
  if (scene === "hello") return <div className="m-hello"><Hills /><span className="brand-mark lg">{I.logo(26)}</span></div>
  if (scene === "copies" || scene === "compare") return (
    <div className={`m-two ${scene}`}>
      {["Your copy", "New version"].map((t, i) => <div key={t} className={`m-page ${i ? "new" : ""}`}><b>{t}</b><Lines n={5} />{scene === "copies" && i === 1 && <em>Duplicate</em>}</div>)}
      {scene === "compare" && <span className="m-ok">{I.check(18)}</span>}
    </div>
  )
  if (scene === "browser") return (
    <div className="m-browser"><div className="m-bar"><i /><i /><i /><span>notion.com</span></div>
      <div className="m-cols"><div className="m-chat"><p className="me">Update my template</p><p>Step 1 of 4<u /></p></div><div className="m-page flat"><b>Your copy</b><Lines n={5} cls="tick" /></div></div></div>
  )
  if (scene === "block") return <div className="m-page wide"><b>Workout</b><Lines n={2} /><div className="m-drop"><Hills /></div></div>
  return (
    <div className="m-app">
      <div className="m-side"><span className="brand-mark">{I.logo(10)}</span>{[0, 1, 2, 3].map((i) => <i key={i} className={i === (scene === "discover" ? 0 : 2) ? "on" : ""} />)}</div>
      <div className="m-main">
        {scene === "discover" && <><div className="m-hero"><b>SB7.2</b><Hills /></div><div className="m-rows"><u><em>Formula</em></u><u><em>View filter</em></u></div><div className="m-cards"><u /><u /><u><em>Get</em></u></div></>}
        {scene === "update" && <div className="m-sheet"><b>SB7.2</b><Hills /><em>Update</em></div>}
        {scene === "run" && <div className="m-sheet"><b>Working</b><div className="m-prog"><i /></div><ul>{["Databases", "Formulas", "Buttons"].map((t, i) => <li key={t} style={{ animationDelay: `${0.5 + i * 0.8}s` }}>{I.check(11)}{t}</li>)}</ul></div>}
        {scene === "left" && <div className="m-sheet"><b>What's left</b><em className="top">Use an AI</em><ul className="box">{["Places", "Design", "Templates"].map((t, i) => <li key={t} style={{ animationDelay: `${0.9 + i * 0.6}s` }}>{I.check(11)}{t}</li>)}</ul></div>}
        {scene === "fix" && <div className="m-sheet"><b>View filter</b><div className="m-diff"><s>Status is Reading</s><span>Status is Finished</span></div></div>}
        {scene === "undo" && <div className="m-sheet"><b>SB7.2</b><em className="top plain">Undo</em><div className="m-prog back"><i /></div><Lines n={3} /></div>}
      </div>
    </div>
  )
}
