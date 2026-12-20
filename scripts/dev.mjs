// npm run dev: starts the interface with hot reload, then opens it in Electron.
import { spawn } from "node:child_process"
const vite = spawn("npx", ["vite"], { stdio: "inherit" })
setTimeout(() => {
  const el = spawn("npx", ["electron", "."], { stdio: "inherit", env: { ...process.env, OLS_DEV_URL: "http://127.0.0.1:5188" } })
  el.on("close", () => { vite.kill(); process.exit(0) })
}, 2500)
