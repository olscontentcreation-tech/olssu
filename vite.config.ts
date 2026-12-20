import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { createReadStream, existsSync, statSync } from "node:fs"
import { extname, join, resolve } from "node:path"

// In browser preview (no Electron), serve the local catalog folder at /catalog so the mock bridge can read it.
const MIME: Record<string, string> = { ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml" }
function catalogDir(): Plugin {
  const root = resolve(__dirname, "catalog")
  return {
    name: "ols-catalog",
    configureServer(server) {
      server.middlewares.use("/catalog", (req, res, next) => {
        const f = join(root, decodeURIComponent((req.url ?? "/").split("?")[0]))
        if (!f.startsWith(root) || !existsSync(f) || !statSync(f).isFile()) return next()
        res.setHeader("content-type", MIME[extname(f).toLowerCase()] ?? "application/octet-stream")
        createReadStream(f).pipe(res)
      })
    },
  }
}

export default defineConfig({
  base: "./",
  plugins: [react(), catalogDir()],
  server: { host: "127.0.0.1", port: 5188, strictPort: true },
  build: { outDir: "dist", emptyOutDir: true, target: "chrome130" },
})
