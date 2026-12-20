// Grainy hills: each one is a part of the update, as tall as there is of it. Without numbers they're just the picture.
import { useId } from "react"

const TONES = ["plum", "mauve", "clay", "sage", "moss", "sand"]
const bell = (x: number, w: number, h: number, base: number) => `M${x - w},${base} C${x - w * 0.46},${base} ${x - w * 0.42},${base - h} ${x},${base - h} C${x + w * 0.42},${base - h} ${x + w * 0.46},${base} ${x + w},${base} Z`

export function Hills({ items, className = "" }: { items?: [string, number][]; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  const art = !items, W = 560, H = art ? 220 : 214, base = art ? H : H - 14
  const list: [string, number][] = art ? [["", 100], ["", 52], ["", 34], ["", 15]] : [...items].sort((a, b) => b[1] - a[1])
  const top = Math.max(...list.map(([, n]) => n), 1)
  const raw = list.map(([label, n]) => { const h = 20 + (art ? 150 : 122) * Math.sqrt(n / top); return { label, n, h, w: 46 + h * 0.95 } })
  let x = 0; const at = raw.map((r, i) => (x = i ? x + Math.max(art ? 70 : 92, (raw[i - 1].w + r.w) * 0.46) : r.w)), end = at[at.length - 1] + raw[raw.length - 1].w, k = W / end
  const hills = raw.map((r, i) => ({ ...r, x: at[i] * k, w: r.w * k, tone: TONES[i % TONES.length] }))
  return (
    <svg className={`hills ${art ? "art" : ""} ${className}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={art ? "" : list.map(([l, n]) => `${n} ${l}`).join(", ")} aria-hidden={art} preserveAspectRatio="xMidYMax meet">
      <defs>
        {hills.map((h, i) => <linearGradient key={i} id={`${id}g${i}`} x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stopColor={`var(--${h.tone}-a)`} /><stop offset="1" stopColor={`var(--${h.tone}-b)`} /></linearGradient>)}
        {hills.map((h, i) => <clipPath key={i} id={`${id}c${i}`}><path d={bell(h.x, h.w, h.h, base)} /></clipPath>)}
        <filter id={`${id}n`} x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" /><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -2.2 1.35" /></filter>
      </defs>
      {!art && <line className="hills-base" x1="0" x2={W} y1={base} y2={base} />}
      {[...hills].map((h, i) => (
        <g key={i} clipPath={`url(#${id}c${i})`} className="hill" style={{ animationDelay: `${i * 70}ms` }}>
          <path d={bell(h.x, h.w, h.h, base)} fill={`url(#${id}g${i})`} />
          {[0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2].map((s) => <path key={s} d={bell(h.x - h.w * (1 - s) * 0.12, h.w, h.h * s, base)} className="hill-line" />)}
          <rect x={h.x - h.w} y={base - h.h} width={h.w * 2} height={h.h} filter={`url(#${id}n)`} opacity="0.13" />
        </g>
      ))}
      {!art && hills.map((h, i) => <text key={i} x={Math.min(Math.max(h.x, 26), W - 26)} y={base - h.h - 9} textAnchor="middle"><tspan className="hill-n">{h.n}</tspan><tspan x={Math.min(Math.max(h.x, 26), W - 26)} dy="-17" className="hill-l">{h.label}</tspan></text>)}
    </svg>
  )
}
