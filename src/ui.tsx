import { useEffect, useState, type ReactNode } from "react"
import { ols, type Item } from "./bridge"

const S = (d: ReactNode, size = 16, sw = 1.7) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
)
type Ic = (s?: number) => ReactNode
export const I: Record<string, Ic> = {
  logo: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden><path fill="currentColor" fillRule="evenodd" d="M2.8 12a9.2 9.2 0 1 0 18.4 0a9.2 9.2 0 1 0 -18.4 0zM7.7 10.95a5.35 5.35 0 1 0 10.7 0a5.35 5.35 0 1 0 -10.7 0z" /></svg>,
  discover: (s) => S(<><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></>, s),
  installed: (s) => S(<><path d="M4 7.5L12 3.5l8 4v9l-8 4-8-4z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></>, s),
  updates: (s) => S(<><path d="M20 12a8 8 0 1 1-2.6-5.9" /><path d="M20 4.5v4h-4" /><path d="M12 8v4.5l3 1.5" /></>, s),
  studio: (s) => S(<><path d="M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10z" /><path d="M13.5 7.5l3 3" /><path d="M14 20h6" /></>, s),
  settings: (s) => S(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>, s, 1.5),
  search: (s) => S(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.3-4.3" /></>, s),
  back: (s) => S(<path d="M15 6l-6 6 6 6" />, s),
  right: (s) => S(<path d="M9 6l6 6-6 6" />, s),
  left: (s) => S(<path d="M15 6l-6 6 6 6" />, s),
  x: (s) => S(<path d="M6 6l12 12M18 6L6 18" />, s),
  check: (s) => S(<path d="M5 12.5l4.5 4.5L19 7.5" />, s, 2),
  plus: (s) => S(<path d="M12 5v14M5 12h14" />, s),
  download: (s) => S(<><path d="M12 4v11M7 10.5l5 5 5-5" /><path d="M5 19.5h14" /></>, s),
  arrowUp: (s) => S(<><path d="M12 19V6M6.5 11.5L12 6l5.5 5.5" /></>, s),
  block: (s) => S(<><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="M3.5 9.5h17" /></>, s),
  page: (s) => S(<><path d="M6.5 3.5h8l4 4v13h-12z" /><path d="M14.5 3.5v4h4M9.5 12.5h5M9.5 16h5" /></>, s),
  view: (s) => S(<><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M3.5 9.5h17M9.5 9.5v10" /></>, s),
  database: (s) => S(<><ellipse cx="12" cy="6" rx="7" ry="2.7" /><path d="M5 6v6c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7V6M5 12v6c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7v-6" /></>, s),
  folder: (s) => S(<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />, s),
  image: (s) => S(<><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="M20.5 16l-5-5-8 8.5" /></>, s),
  trash: (s) => S(<><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" /></>, s),
  open: (s) => S(<><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" /></>, s),
  alert: (s) => S(<><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17h.01" /></>, s),
  guide: (s) => S(<><circle cx="12" cy="12" r="8.5" /><path d="M9.7 9.6a2.4 2.4 0 1 1 3.4 2.3c-.8.4-1.1.9-1.1 1.7M12 16.4h.01" /></>, s),
  info: (s) => S(<><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8h.01" /></>, s),
  spark: (s) => S(<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18" />, s),
  link: (s) => S(<><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>, s),
  terminal: (s) => S(<><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M7.5 9.5l3 2.5-3 2.5M12.5 15h4" /></>, s),
  cloud: (s) => S(<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.6 1.6 3.8 3.8 0 0 1-.8 7.4z" />, s),
  user: (s) => S(<><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></>, s),
  logout: (s) => S(<><path d="M14 4.5h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-4" /><path d="M10 16.5L5.5 12 10 7.5M5.5 12H15" /></>, s),
  github: (s) => S(<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />, s),
}
export const kindIcon = (k: string, s = 14) => (k === "page" ? I.page(s) : k === "view" ? I.view(s) : I.block(s))
export const kindLabel = (k: string) => (k === "page" ? "Custom page" : k === "view" ? "Custom view" : "Custom block")

export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="spin" style={{ width: size, height: size }} aria-label="Working" />
}

export function Button({ children, kind = "plain", size, onClick, disabled, busy, title, icon, className = "" }: {
  children?: ReactNode; kind?: "primary" | "plain" | "ghost" | "danger" | "soft"; size?: "sm" | "lg"; onClick?: () => void; disabled?: boolean; busy?: boolean; title?: string; icon?: ReactNode; className?: string
}) {
  return (
    <button type="button" className={`btn ${kind} ${size ?? ""} ${className}`} onClick={onClick} disabled={disabled || busy} title={title}>
      {busy ? <Spinner size={14} /> : icon}{children && <span>{children}</span>}
    </button>
  )
}

export function Tag({ children, tone = "" }: { children: ReactNode; tone?: string }) {
  return <span className={`tag ${tone}`}>{children}</span>
}

/** Template colour, so SB7 and FB7 items are told apart at a glance. */
export function templateTone(t: string) {
  const s = t.toUpperCase()
  if (s.startsWith("FB")) return "green"
  if (s.startsWith("SB")) return "violet"
  if (s.startsWith("CB")) return "amber"
  return ""
}

export function Seg<T extends string>({ value, options, onChange, small }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; small?: boolean }) {
  const i = Math.max(0, options.findIndex(([v]) => v === value))
  return (
    <div className={`seg ${small ? "sm" : ""}`} style={{ ["--n" as any]: options.length, ["--i" as any]: i }}>
      <i className="seg-pill" aria-hidden />
      {options.map(([v, l]) => <button type="button" key={v} className={v === value ? "on" : ""} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  )
}

/** An item's cover: its first image, or an icon on a soft tinted backdrop. */
export function Cover({ item, className = "" }: { item: Pick<Item, "cover" | "images" | "icon" | "template" | "name">; className?: string }) {
  const src = item.cover ?? item.images?.[0]
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  if (src && !failed) return <div className={`cover ${className}`}><img src={ols.mediaUrl(src)} alt="" onError={() => setFailed(true)} draggable={false} /></div>
  return (
    <div className={`cover empty ${templateTone(item.template)} ${className}`}>
      <span className="cover-mark">{item.icon?.emoji ?? item.name.slice(0, 1)}</span>
    </div>
  )
}

export function Sheet({ title, sub, onClose, children, wide, foot }: { title: ReactNode; sub?: ReactNode; onClose?: () => void; children: ReactNode; wide?: boolean; foot?: ReactNode }) {
  useEffect(() => {
    if (!onClose) return
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", k)
    return () => window.removeEventListener("keydown", k)
  }, [onClose])
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className={`sheet ${wide ? "wide" : ""}`} role="dialog" aria-modal>
        <header className="sheet-head">
          <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
          {onClose && <button className="icon-btn" onClick={onClose} aria-label="Close">{I.x(16)}</button>}
        </header>
        <div className="sheet-body">{children}</div>
        {foot && <footer className="sheet-foot">{foot}</footer>}
      </div>
    </div>
  )
}

export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-ic">{icon}</span>
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

export function Avatar({ name, src, size = 26 }: { name: string; src?: string | null; size?: number }) {
  const [bad, setBad] = useState(false)
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {src && !bad ? <img src={src} alt="" onError={() => setBad(true)} /> : (name || "?").slice(0, 1).toUpperCase()}
    </span>
  )
}

export const ago = (iso: string) => {
  const d = (Date.now() - Date.parse(iso)) / 864e5
  if (d < 1) return "today"
  if (d < 2) return "yesterday"
  if (d < 30) return `${Math.floor(d)} days ago`
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}
export const newer = (a: string, b: string) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
export const kb = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`)
/** "about 45 minutes", "about 3 hours": rounded, because it's an estimate. */
export const about = (min: number) => {
  if (min < 10) return `about ${min} ${min === 1 ? "minute" : "minutes"}`
  if (min < 60) return `about ${Math.round(min / 5) * 5} minutes`
  const h = Math.round((min / 60) * 2) / 2
  return `about ${h % 1 ? `${Math.floor(h)}½` : h} ${h === 1 ? "hour" : "hours"}`
}
