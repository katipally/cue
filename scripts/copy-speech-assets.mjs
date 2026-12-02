// Copies the speech runtimes' workers, wasm and model files into apps/web/public/speech so
// no bundler has to emit them and nothing loads from a CDN. Folder names carry the package
// version; @cue/core (src/assets.ts) builds the same names.
import { cp, mkdir, readdir, readFile, realpath, rm } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const coreModules = join(root, "packages/core/node_modules")
const out = join(root, "apps/web/public/speech")

const version = async (dir) => JSON.parse(await readFile(join(dir, "package.json"), "utf8")).version
const runtimeFile = (src) => !/\.(map|d\.ts)$/.test(src) && !src.endsWith("README.md")

// transformers.js bundles its own onnxruntime-web, built from a different version than ours.
const transformersOrt = join(await realpath(join(coreModules, "@huggingface/transformers")), "../../onnxruntime-web")

// `match` picks single files out of a folder; without it the whole folder is copied.
const jobs = [
  { name: "phonon-tts", dir: join(coreModules, "phonon-tts"), from: "." },
  { name: "onnxruntime-web", dir: join(coreModules, "onnxruntime-web"), from: "dist", match: /^ort-wasm-simd-threaded\.(mjs|wasm)$/ },
  { name: "onnxruntime-web", dir: transformersOrt, from: "dist", match: /^ort-wasm-simd-threaded(\.asyncify)?\.(mjs|wasm)$/ },
  { name: "vad-web", dir: join(coreModules, "@ricky0123/vad-web"), from: "dist", match: /^silero_vad_v5\.onnx$/ },
  { name: "web-noise-suppressor", dir: join(coreModules, "@sapphi-red/web-noise-suppressor"), from: "dist", match: /^rnnoise(_simd)?\.wasm$/ },
  { name: "web-noise-suppressor", dir: join(coreModules, "@sapphi-red/web-noise-suppressor"), from: "dist/rnnoise", match: /^workletProcessor\.js$/ },
]

await rm(out, { recursive: true, force: true })
for (const { name, dir, from, match } of jobs) {
  const dest = join(out, `${name}-${await version(dir)}`)
  await mkdir(dest, { recursive: true })
  const src = join(dir, from)
  if (match) {
    for (const file of (await readdir(src)).filter((f) => match.test(f))) await cp(join(src, file), join(dest, file))
  } else {
    await cp(src, dest, { recursive: true, dereference: true, filter: runtimeFile })
  }
}
