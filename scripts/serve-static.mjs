// Serves apps/web/out with the headers from its _headers file.
// Usage: node scripts/serve-static.mjs [dir] [port]
import { createReadStream } from "node:fs"
import { readFile, stat } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, join, normalize, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(process.argv[2] ?? fileURLToPath(new URL("../apps/web/out", import.meta.url)))
const port = Number(process.argv[3] ?? process.env.PORT ?? 3200)

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
}

const isFile = async (p) => (await stat(p).catch(() => null))?.isFile() ?? false

// apps/web/public/_headers ships in the build, so the static server sends exactly what a static host would.
const headers = await readFile(join(root, "_headers"), "utf8").then(
  (text) => text.split("\n").filter((l) => /^\s+[\w-]+:/.test(l)).map((l) => l.trim().split(/: (.*)/s)),
  () => [],
)

const decode = (s) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return null
  }
}

// Mirrors static-host behaviour: /path, /path/, /path.html and /path/index.html all resolve.
// Returns a file path, null when nothing matches, or 400 for an undecodable path.
async function resolveFile(pathname) {
  const decoded = decode(pathname)
  if (decoded === null || decoded.includes("\0")) return 400
  const clean = normalize(decoded).replace(/[/\\]$/, "")
  for (const candidate of [clean, `${clean}.html`, join(clean, "index.html")]) {
    const file = join(root, candidate)
    if (file.startsWith(root + sep) && (await isFile(file))) return file
  }
  return null
}

function send(res, status, body) {
  if (!res.headersSent) res.writeHead(status, { "Content-Type": "text/plain" })
  res.end(body)
}

createServer(async (req, res) => {
  try {
    for (const [key, value] of headers) res.setHeader(key, value)
    const file = await resolveFile(new URL(req.url ?? "/", "http://localhost").pathname)
    if (file === 400) return send(res, 400, "Bad request")
    if (!file) return send(res, 404, "Not found")
    res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" })
    createReadStream(file)
      .on("error", () => res.destroy())
      .pipe(res)
  } catch {
    send(res, 400, "Bad request")
  }
}).listen(port, () => console.log(`serving ${root} on http://localhost:${port}`))
