import { Hills } from "../Hills"
import { useEffect, useState } from "react"
import { useApp } from "../App"
import { call, ols, type Req } from "../bridge"
import { Avatar, Button, I, Spinner } from "../ui"

type Step = "check" | "signin" | "waiting" | "plan"

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { me, setMe, reload, toast } = useApp()
  const [step, setStep] = useState<Step>(me ? "plan" : "check")
  const [req, setReq] = useState<Req | null>(null)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState("")
  const [login, setLogin] = useState<{ url: string; code: string } | null>(null)

  useEffect(() => { if (step === "check") call(ols.checkRequirements()).then(setReq).catch((e) => toast(e.message, "err")) }, [step, toast])
  useEffect(() => ols.onLog((l) => setLog(l)), [])
  useEffect(() => { if (me) setStep("plan") }, [me])

  const ready = !!req && req.node.ok && req.npm.ok && req.ntn.ok

  const installCli = async () => {
    setBusy(true)
    try { setReq(await call(ols.installCli())); toast("Notion CLI installed", "ok") }
    catch (e) { toast((e as Error).message, "err") }
    finally { setBusy(false); setLog("") }
  }

  const signIn = async () => {
    setBusy(true)
    try {
      const l = await call(ols.loginStart())
      setLogin(l)
      setStep("waiting")
      await call(ols.open(l.url))
      const who = await call(ols.loginPoll())
      await reload()
      setMe(who)
    } catch (e) {
      toast((e as Error).message, "err")
      setStep("signin")
    } finally { setBusy(false) }
  }

  const other = async () => { await call(ols.logout()); setMe(null); setStep("signin") }
  const steps: [Step[], string][] = [[["check"], "Your Mac"], [["signin", "waiting"], "Notion"], [["plan"], "Workspace"]]
  const at = steps.findIndex(([s]) => s.includes(step))

  return (
    <div className="onb"><Hills />
      <div className="onb-drag" />
      <div className="onb-card">
        <div className="onb-brand"><span className="brand-mark lg">{I.logo(24)}</span></div>
        <ol className="onb-steps">
          {steps.map(([, label], i) => <li key={label} className={i < at ? "done" : i === at ? "on" : ""}><i>{i < at ? I.check(11) : i + 1}</i>{label}</li>)}
        </ol>

        {step === "check" && (
          <div className="onb-body" key="check">
            <h1>Welcome to OLSSU</h1>
            <p className="lead">Install and update Ols custom blocks in your own Notion workspace, in a couple of clicks.</p>
            <div className="checks">
              <Check label="Node.js" ok={req?.node.ok} detail={req ? req.node.version ? `${req.node.version}${req.node.ok ? "" : ` · needs ${req.node.need}`}` : "Not found" : null} help={req && !req.node.ok ? <Button kind="soft" size="sm" icon={I.open(13)} onClick={() => ols.open("https://nodejs.org/en/download")}>Get Node.js</Button> : null} />
              <Check label="npm" ok={req?.npm.ok} detail={req ? req.npm.version ?? "Comes with Node.js" : null} />
              <Check label="Notion CLI" ok={req?.ntn.ok} detail={req ? req.ntn.version ?? "Not installed yet" : null} help={req && !req.ntn.ok && req.node.ok ? <Button kind="soft" size="sm" busy={busy} icon={I.download(13)} onClick={installCli}>Install</Button> : null} />
            </div>
            {busy && log && <p className="log-line">{log}</p>}
            <div className="onb-actions">
              <Button kind="ghost" icon={I.updates(14)} onClick={() => { setReq(null); call(ols.checkRequirements()).then(setReq) }}>Check again</Button>
              <Button kind="primary" size="lg" disabled={!ready} onClick={() => setStep("signin")}>Continue {I.right(15)}</Button>
            </div>
          </div>
        )}

        {step === "signin" && (
          <div className="onb-body" key="signin">
            <h1>Sign in with Notion</h1>
            <p className="lead">Pick the workspace that has your SB7 or Finance Brain template. Your login stays in Notion's own CLI on this Mac. OLSSU never sees your password.</p>
            <div className="onb-actions">
              <Button kind="ghost" onClick={() => setStep("check")}>{I.back(14)} Back</Button>
              <Button kind="primary" size="lg" busy={busy} onClick={signIn}>Sign in with Notion</Button>
            </div>
          </div>
        )}

        {step === "waiting" && (
          <div className="onb-body" key="waiting">
            <h1>Approve in your browser</h1>
            <p className="lead">A Notion tab opened. Check that it shows this code, choose your workspace, then approve.</p>
            <div className="code">{login?.code.split("").map((c, i) => <span key={i} style={{ animationDelay: `${i * 50}ms` }} className={c === "-" ? "dash" : ""}>{c === "-" ? "" : c}</span>)}</div>
            <div className="waiting"><Spinner size={15} /> Waiting for Notion…</div>
            <div className="onb-actions center">
              <Button kind="ghost" size="sm" icon={I.open(13)} onClick={() => login && ols.open(login.url)}>Open the page again</Button>
            </div>
          </div>
        )}

        {step === "plan" && me && (
          <div className="onb-body" key="plan">
            <div className="ws-hero">
              <Avatar name={me.userName || me.workspaceName} src={me.avatar} size={52} />
              <div><h1>{me.workspaceName}</h1><p className="muted">Signed in as {me.userName || "you"}{me.plan.role ? ` · ${me.plan.role}` : ""}</p></div>
            </div>
            {me.plan.ok ? (
              <div className="note ok">{I.check(16)}<div><b>This workspace can run custom blocks.</b><p>Workers and custom blocks are switched on. You're ready to install.</p></div></div>
            ) : (
              <div className="note warn">{I.alert(16)}<div><b>You need a Notion Business plan</b><p>{me.plan.reason} You can still browse everything, but installing stays off until the workspace is on Business or Enterprise.</p></div></div>
            )}
            <div className="onb-actions">
              <Button kind="ghost" icon={I.user(14)} onClick={other}>Use another workspace</Button>
              <Button kind="primary" size="lg" onClick={onDone}>{me.plan.ok ? "Start" : "Browse anyway"} {I.right(15)}</Button>
            </div>
          </div>
        )}
      </div>
      <p className="onb-foot">OLSSU installs blocks with your own Notion login. Nothing is sent anywhere else.</p>
    </div>
  )
}

function Check({ label, ok, detail, help }: { label: string; ok?: boolean; detail: string | null; help?: React.ReactNode }) {
  return (
    <div className={`check ${ok === undefined ? "" : ok ? "ok" : "bad"}`}>
      <span className="check-ic">{ok === undefined ? <Spinner size={13} /> : ok ? I.check(12) : I.x(12)}</span>
      <span className="check-t"><b>{label}</b><small>{detail ?? "Checking…"}</small></span>
      {help}
    </div>
  )
}
