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

  // Updating a template only needs the Notion CLI. Node.js is for blocks.
  const windows = navigator.platform.startsWith("Win")
  const ready = !!req && req.ntn.ok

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
  const steps: [Step[], string][] = [[["check"], windows ? "Windows" : "Your computer"], [["signin", "waiting"], "Notion"], [["plan"], "Workspace"]]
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
            <p className="lead">Bring your own copy of the template to the newest version. Your pages and data stay where they are.</p>
            {windows ? <>
              <div className="checks">
                <Check label="Notion sign-in" ok={req?.ntn.ok} detail={req ? req.ntn.ok ? "Notion CLI included and ready" : "The included Notion CLI could not start" : null} />
                <Check label="Custom blocks" soft ok={req ? req.node.ok && req.npm.ok : undefined} detail={req ? req.node.ok && req.npm.ok ? "Node.js and npm included and ready" : "Block tools unavailable. You can still update SB7." : null} />
              </div>
              {req && (!ready || !req.node.ok || !req.npm.ok) ?
                <p className="lead">Close OLSSU. Right-click the ZIP, choose Extract All (Extraire tout), then open OLSSU.exe in the new folder. Keep the resources folder beside it.</p> :
                <p className="lead">Nothing else to install. Choose Continue, sign in through your browser, then select the workspace that contains your template. Return here when Notion confirms.</p>}
            </> : (
            <div className="checks">
              <Check label="Notion CLI" ok={req?.ntn.ok} detail={req ? req.ntn.version ?? "Notion's own tool, not installed yet" : null} help={req && !req.ntn.ok ? <Button kind="soft" size="sm" busy={busy} icon={I.download(13)} onClick={installCli}>Install</Button> : null} />
              <Check label="Node.js" soft ok={req?.node.ok} detail={req ? req.node.version ? `${req.node.version}${req.node.ok ? "" : ` · needs ${req.node.need}`}` : "Only needed for blocks" : null} help={req && !req.node.ok ? <Button kind="soft" size="sm" icon={I.open(13)} onClick={() => ols.open("https://nodejs.org/en/download")}>Get Node.js</Button> : null} />
            </div>
            )}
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
            <p className="lead">Pick the workspace that has your SB7 or Finance Brain template. Your login stays in Notion's own CLI on this computer. OLSSU never sees your password.</p>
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
              <div className="note ok">{I.check(16)}<div><b>This workspace can run custom blocks.</b><p>Workers and custom blocks are switched on. You're ready to start.</p></div></div>
            ) : (
              <div className="note warn">{I.alert(16)}<div><b>You can update your template.</b><p>Only blocks stay off. {me.plan.reason}</p></div></div>
            )}
            <div className="onb-actions">
              <Button kind="ghost" icon={I.user(14)} onClick={other}>Use another workspace</Button>
              <Button kind="primary" size="lg" onClick={onDone}>Start {I.right(15)}</Button>
            </div>
          </div>
        )}
      </div>
      <p className="onb-foot">OLSSU works with your own Notion login. Nothing is sent anywhere else.</p>
    </div>
  )
}

function Check({ label, ok, detail, help, soft }: { label: string; ok?: boolean; soft?: boolean; detail: string | null; help?: React.ReactNode }) {
  return (
    <div className={`check ${ok === undefined ? "" : ok ? "ok" : soft ? "" : "bad"}`}>
      <span className="check-ic">{ok === undefined ? <Spinner size={13} /> : ok ? I.check(12) : soft ? I.info(12) : I.x(12)}</span>
      <span className="check-t"><b>{label}</b><small>{detail ?? "Checking…"}</small></span>
      {help}
    </div>
  )
}
